import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import {
  initializeApp,
  getApps,
  getApp,
  cert,
  applicationDefault,
  type App,
  type ServiceAccount,
} from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };

export type FirebaseAdminCredentialMode =
  | 'SERVICE_ACCOUNT_FILE'
  | 'CLOUD_ADC'
  | 'UNCONFIGURED';

export interface FirebaseAdminStatus {
  mode: FirebaseAdminCredentialMode;
  credentialsReady: boolean;
  firestoreVerified: boolean | null;
  projectId: string;
  databaseId: string;
  reason?: string;
}

function cleanEnv(value: string | undefined): string {
  return (value || '').trim().replace(/^["']+|["']+$/g, '').trim();
}

function isGoogleCloudManagedRuntime(): boolean {
  return Boolean(
    process.env.K_SERVICE ||
      process.env.CLOUD_RUN_JOB ||
      process.env.GOOGLE_CLOUD_PROJECT ||
      process.env.GCLOUD_PROJECT ||
      process.env.FUNCTION_TARGET ||
      process.env.GAE_ENV,
  );
}

interface ServiceAccountLoadResult {
  ok: boolean;
  serviceAccount?: ServiceAccount & { project_id?: string; client_email?: string; private_key?: string };
  projectId?: string;
  reason?: string;
}

function loadServiceAccountFromPath(rawPath: string): ServiceAccountLoadResult {
  const resolved = path.resolve(rawPath);
  if (!fs.existsSync(resolved)) {
    return {
      ok: false,
      reason: `Fichier GOOGLE_APPLICATION_CREDENTIALS introuvable : ${resolved}`,
    };
  }
  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolved);
  } catch {
    return {
      ok: false,
      reason: `Impossible d’accéder au fichier GOOGLE_APPLICATION_CREDENTIALS : ${resolved}`,
    };
  }
  if (!stat.isFile()) {
    return {
      ok: false,
      reason: `GOOGLE_APPLICATION_CREDENTIALS doit pointer vers un fichier JSON (pas un dossier) : ${resolved}`,
    };
  }

  let parsed: Record<string, unknown>;
  try {
    const raw = fs.readFileSync(resolved, 'utf8');
    parsed = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {
      ok: false,
      reason: 'Le fichier GOOGLE_APPLICATION_CREDENTIALS n’est pas un JSON valide ou n’est pas lisible.',
    };
  }

  const projectId = typeof parsed.project_id === 'string' ? parsed.project_id.trim() : '';
  const clientEmail = typeof parsed.client_email === 'string' ? parsed.client_email.trim() : '';
  const privateKey = typeof parsed.private_key === 'string' ? parsed.private_key : '';
  const accountType = typeof parsed.type === 'string' ? parsed.type.trim() : '';

  if (
    accountType !== 'service_account' ||
    !projectId ||
    !clientEmail ||
    !privateKey.includes('BEGIN PRIVATE KEY')
  ) {
    return {
      ok: false,
      reason:
        'Le fichier GOOGLE_APPLICATION_CREDENTIALS ne contient pas une clé de compte de service Firebase valide (type, project_id, client_email, private_key requis).',
    };
  }

  return {
    ok: true,
    projectId,
    serviceAccount: {
      projectId,
      clientEmail,
      privateKey,
      project_id: projectId,
      client_email: clientEmail,
      private_key: privateKey,
    },
  };
}

const configuredProjectId = cleanEnv(process.env.FIREBASE_PROJECT_ID) || firebaseConfig.projectId;
const configuredDatabaseId =
  cleanEnv(process.env.FIREBASE_DATABASE_ID) || firebaseConfig.firestoreDatabaseId || '(default)';

const status: FirebaseAdminStatus = {
  mode: 'UNCONFIGURED',
  credentialsReady: false,
  firestoreVerified: null,
  projectId: configuredProjectId,
  databaseId: configuredDatabaseId,
};

function createAdminApp(): App {
  if (getApps().length > 0) {
    return getApp();
  }

  const rawCredPath = cleanEnv(process.env.GOOGLE_APPLICATION_CREDENTIALS);

  if (rawCredPath) {
    const loaded = loadServiceAccountFromPath(rawCredPath);
    if (loaded.ok && loaded.serviceAccount) {
      if (loaded.projectId && loaded.projectId !== configuredProjectId) {
        console.warn(
          `[Firebase Admin] Attention : le compte de service appartient au projet "${loaded.projectId}" mais le projet configuré est "${configuredProjectId}".`,
        );
      }
      status.mode = 'SERVICE_ACCOUNT_FILE';
      status.credentialsReady = true;
      status.projectId = configuredProjectId;
      status.reason = undefined;
      console.info(
        `[Firebase Admin] Initialisé via compte de service (GOOGLE_APPLICATION_CREDENTIALS) pour le projet "${configuredProjectId}" (base: ${configuredDatabaseId}).`,
      );
      return initializeApp({
        credential: cert(loaded.serviceAccount),
        projectId: configuredProjectId,
      });
    }

    status.mode = 'UNCONFIGURED';
    status.credentialsReady = false;
    status.reason = loaded.reason;
    console.warn(`[Firebase Admin] ${loaded.reason}`);
    console.warn(
      '[Firebase Admin] Démarrage en mode dégradé : la vérification des jetons Auth reste active, mais les lectures/écritures Firestore serveur nécessitent un fichier GOOGLE_APPLICATION_CREDENTIALS valide.',
    );
    return initializeApp({
      projectId: configuredProjectId,
    });
  }

  if (isGoogleCloudManagedRuntime()) {
    status.mode = 'CLOUD_ADC';
    status.credentialsReady = true;
    status.reason = undefined;
    console.info(
      `[Firebase Admin] Initialisé via Application Default Credentials (Google Cloud) pour le projet "${configuredProjectId}" (base: ${configuredDatabaseId}).`,
    );
    return initializeApp({
      credential: applicationDefault(),
      projectId: configuredProjectId,
    });
  }

  // Standalone Linux VPS / local environment without GOOGLE_APPLICATION_CREDENTIALS
  status.mode = 'UNCONFIGURED';
  status.credentialsReady = false;
  status.reason =
    'Variable GOOGLE_APPLICATION_CREDENTIALS non définie sur ce serveur Linux. Définissez GOOGLE_APPLICATION_CREDENTIALS=/chemin/vers/firebase-adminsdk.json dans .env pour activer Firestore côté serveur.';
  console.warn(`[Firebase Admin] ${status.reason}`);
  console.warn(
    '[Firebase Admin] Express démarre sans erreur bloquante : vérifiez votre clé de compte de service Firebase avant d’utiliser les paiements serveur.',
  );
  return initializeApp({
    projectId: configuredProjectId,
  });
}

export const adminApp: App = createAdminApp();
export const adminAuth: Auth = getAuth(adminApp);
export const adminDb: Firestore =
  configuredDatabaseId && configuredDatabaseId !== '(default)'
    ? getFirestore(adminApp, configuredDatabaseId)
    : getFirestore(adminApp);

export function isAdminDbConfigured(): boolean {
  return status.credentialsReady;
}

export function getFirebaseAdminStatus(): FirebaseAdminStatus {
  return { ...status };
}

export function isFirebaseCredentialError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    msg.includes('NO_ADC_FOUND') ||
    msg.includes('Could not load the default credentials') ||
    msg.includes('Unable to detect a Project Id') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('insufficient permissions') ||
    msg.includes('UNAUTHENTICATED')
  );
}

/**
 * Performs a real, non-simulated Firestore Admin connectivity probe.
 * Returns ok: false whenever credentials are missing, invalid, or lack IAM permissions.
 */
export async function verifyFirebaseAdminConnection(): Promise<{
  ok: boolean;
  mode: FirebaseAdminCredentialMode;
  projectId: string;
  databaseId: string;
  error?: string;
}> {
  if (!status.credentialsReady) {
    status.firestoreVerified = false;
    return {
      ok: false,
      mode: status.mode,
      projectId: status.projectId,
      databaseId: status.databaseId,
      error: status.reason || 'GOOGLE_APPLICATION_CREDENTIALS non configuré.',
    };
  }

  try {
    await Promise.race([
      adminDb.collection('test').doc('connection').get(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Délai d’attente dépassé lors de la vérification Firestore Admin.')), 8_000),
      ),
    ]);
    status.firestoreVerified = true;
    status.reason = undefined;
    console.info(
      `[Firebase Admin] Connexion Firestore vérifiée avec succès (${status.mode} · projet ${status.projectId} · base ${status.databaseId}).`,
    );
    return {
      ok: true,
      mode: status.mode,
      projectId: status.projectId,
      databaseId: status.databaseId,
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Erreur inconnue Firestore Admin';
    status.firestoreVerified = false;
    status.reason = rawMsg.includes('Could not load the default credentials')
      ? 'Identifiants Firebase Admin introuvables (NO_ADC_FOUND). Configurez GOOGLE_APPLICATION_CREDENTIALS.'
      : rawMsg.includes('PERMISSION_DENIED')
        ? 'Accès Firestore refusé (PERMISSION_DENIED). Vérifiez le rôle IAM roles/datastore.user du compte de service.'
        : 'Impossible de joindre Firestore côté serveur.';
    console.warn(`[Firebase Admin] Vérification Firestore échouée (${status.mode}): ${status.reason}`);
    return {
      ok: false,
      mode: status.mode,
      projectId: status.projectId,
      databaseId: status.databaseId,
      error: status.reason,
    };
  }
}
