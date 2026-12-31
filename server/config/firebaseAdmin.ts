import './loadEnv.ts';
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
  | 'ENV_VARIABLES'
  | 'ENV_BASE64'
  | 'ENV_JSON'
  | 'SERVICE_ACCOUNT_FILE'
  | 'CLOUD_ADC'
  | 'UNCONFIGURED';

export type EnvVarPresence = 'PRESENT' | 'MISSING';

export interface FirebaseAdminEnvPresence {
  FIREBASE_SERVICE_ACCOUNT_BASE64: EnvVarPresence;
  FIREBASE_CLIENT_EMAIL: EnvVarPresence;
  FIREBASE_PRIVATE_KEY: EnvVarPresence;
  FIREBASE_SERVICE_ACCOUNT_JSON: EnvVarPresence;
  GOOGLE_APPLICATION_CREDENTIALS: EnvVarPresence;
}

export interface FirebaseAdminStatus {
  mode: FirebaseAdminCredentialMode;
  credentialsReady: boolean;
  firestoreVerified: boolean | null;
  projectId: string;
  databaseId: string;
  reason?: string;
  envPresence?: FirebaseAdminEnvPresence;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanEnv(value: string | undefined): string {
  const trimmed = (value || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('“') && trimmed.endsWith('”')) ||
    (trimmed.startsWith('‘') && trimmed.endsWith('’'))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function normalizePrivateKey(raw: string): string {
  const unwrapped = cleanEnv(raw);
  return unwrapped
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n')
    .trim();
}

function isValidPrivateKey(key: string): boolean {
  const hasPemHeader =
    key.includes('-----BEGIN PRIVATE KEY-----') ||
    key.includes('-----BEGIN RSA PRIVATE KEY-----');
  const hasPemFooter =
    key.includes('-----END PRIVATE KEY-----') ||
    key.includes('-----END RSA PRIVATE KEY-----');
  return hasPemHeader && hasPemFooter;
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

function validateServiceAccountObject(
  parsed: Record<string, unknown>,
  sourceLabel: string,
): ServiceAccountLoadResult {
  const accountType = typeof parsed.type === 'string' ? parsed.type.trim() : '';
  const projectId = typeof parsed.project_id === 'string' ? parsed.project_id.trim() : '';
  const clientEmail = typeof parsed.client_email === 'string' ? parsed.client_email.trim() : '';
  const privateKey = typeof parsed.private_key === 'string' ? normalizePrivateKey(parsed.private_key) : '';

  if (
    accountType !== 'service_account' ||
    !projectId ||
    !EMAIL_RE.test(clientEmail) ||
    !isValidPrivateKey(privateKey)
  ) {
    return {
      ok: false,
      reason: `${sourceLabel} ne contient pas un compte de service Firebase valide (type, project_id, client_email et private_key PEM requis).`,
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

function loadServiceAccountFromBase64(rawBase64: string): ServiceAccountLoadResult {
  const compact = cleanEnv(rawBase64).replace(/\s+/g, '');
  let decoded: string;
  try {
    decoded = Buffer.from(compact, 'base64').toString('utf8');
  } catch {
    return {
      ok: false,
      reason: 'FIREBASE_SERVICE_ACCOUNT_BASE64 n’est pas une chaîne Base64 valide.',
    };
  }
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(decoded) as Record<string, unknown>;
  } catch {
    return {
      ok: false,
      reason: 'FIREBASE_SERVICE_ACCOUNT_BASE64 ne contient pas un JSON de compte de service valide après décodage.',
    };
  }
  return validateServiceAccountObject(parsed, 'FIREBASE_SERVICE_ACCOUNT_BASE64');
}

function loadServiceAccountFromRawJson(rawJson: string): ServiceAccountLoadResult {
  const cleaned = cleanEnv(rawJson);
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    return {
      ok: false,
      reason: 'FIREBASE_SERVICE_ACCOUNT_JSON n’est pas un JSON valide.',
    };
  }
  return validateServiceAccountObject(parsed, 'FIREBASE_SERVICE_ACCOUNT_JSON');
}

function loadServiceAccountFromEnvVars(
  projectId: string,
  rawClientEmail: string,
  rawPrivateKey: string,
): ServiceAccountLoadResult {
  const clientEmail = cleanEnv(rawClientEmail);
  const privateKey = normalizePrivateKey(rawPrivateKey);

  if (!clientEmail || !privateKey) {
    return {
      ok: false,
      reason:
        'Configuration incomplète : FIREBASE_CLIENT_EMAIL et FIREBASE_PRIVATE_KEY doivent toutes deux être définies dans .env.',
    };
  }

  if (!EMAIL_RE.test(clientEmail)) {
    return {
      ok: false,
      reason: 'FIREBASE_CLIENT_EMAIL n’est pas une adresse de compte de service valide.',
    };
  }

  if (!isValidPrivateKey(privateKey)) {
    return {
      ok: false,
      reason:
        'FIREBASE_PRIVATE_KEY est invalide : la clé doit inclure -----BEGIN PRIVATE KEY----- et -----END PRIVATE KEY----- (avec \\n pour les retours à la ligne).',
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

  return validateServiceAccountObject(parsed, 'Le fichier GOOGLE_APPLICATION_CREDENTIALS');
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

function initWithValidatedAccount(
  mode: Exclude<FirebaseAdminCredentialMode, 'CLOUD_ADC' | 'UNCONFIGURED'>,
  loaded: ServiceAccountLoadResult,
  sourceDescription: string,
): App {
  if (loaded.ok && loaded.serviceAccount) {
    if (loaded.projectId && loaded.projectId !== configuredProjectId) {
      console.warn(
        `[Firebase Admin] Attention : le compte de service appartient au projet "${loaded.projectId}" mais le projet configuré est "${configuredProjectId}".`,
      );
    }
    status.mode = mode;
    status.credentialsReady = true;
    status.projectId = configuredProjectId;
    status.reason = undefined;
    console.info(
      `[Firebase Admin] Initialisé via ${sourceDescription} pour le projet "${configuredProjectId}" (base: ${configuredDatabaseId}).`,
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
    '[Firebase Admin] Démarrage en mode dégradé : la vérification des jetons Auth reste active, mais Firestore côté serveur attend des identifiants Firebase Admin valides.',
  );
  return initializeApp({
    projectId: configuredProjectId,
  });
}

function createAdminApp(): App {
  if (getApps().length > 0) {
    return getApp();
  }

  // 1. Variable d’environnement Base64 en 1 ligne (idéale pour VPS Hostinger / copier-coller depuis mobile)
  const rawBase64 = cleanEnv(process.env.FIREBASE_SERVICE_ACCOUNT_BASE64);
  if (rawBase64) {
    return initWithValidatedAccount(
      'ENV_BASE64',
      loadServiceAccountFromBase64(rawBase64),
      'variables d’environnement (FIREBASE_SERVICE_ACCOUNT_BASE64)',
    );
  }

  // 2. Variables d’environnement séparées standard (FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY)
  const rawClientEmail = cleanEnv(process.env.FIREBASE_CLIENT_EMAIL);
  const rawPrivateKey = process.env.FIREBASE_PRIVATE_KEY || '';
  if (rawClientEmail || rawPrivateKey.trim()) {
    return initWithValidatedAccount(
      'ENV_VARIABLES',
      loadServiceAccountFromEnvVars(configuredProjectId, rawClientEmail, rawPrivateKey),
      'variables d’environnement (FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY)',
    );
  }

  // 3. Variable d’environnement JSON brut (FIREBASE_SERVICE_ACCOUNT_JSON)
  const rawJson = cleanEnv(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
  if (rawJson) {
    return initWithValidatedAccount(
      'ENV_JSON',
      loadServiceAccountFromRawJson(rawJson),
      'variables d’environnement (FIREBASE_SERVICE_ACCOUNT_JSON)',
    );
  }

  // 4. Chemin vers fichier JSON (GOOGLE_APPLICATION_CREDENTIALS)
  const rawCredPath = cleanEnv(process.env.GOOGLE_APPLICATION_CREDENTIALS);
  if (rawCredPath) {
    return initWithValidatedAccount(
      'SERVICE_ACCOUNT_FILE',
      loadServiceAccountFromPath(rawCredPath),
      'fichier de compte de service (GOOGLE_APPLICATION_CREDENTIALS)',
    );
  }

  // 5. Environnement Google Cloud managé (Cloud Run, Cloud Functions, App Engine)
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

  // 6. VPS Linux autonome sans identifiants configurés : démarrage propre sans erreur NO_ADC_FOUND
  status.mode = 'UNCONFIGURED';
  status.credentialsReady = false;
  status.reason =
    'Identifiants Firebase Admin non configurés sur ce serveur Linux. Définissez FIREBASE_CLIENT_EMAIL et FIREBASE_PRIVATE_KEY (ou FIREBASE_SERVICE_ACCOUNT_BASE64) dans .env pour activer Firestore côté serveur.';
  console.warn(`[Firebase Admin] ${status.reason}`);
  console.warn(
    '[Firebase Admin] Express démarre sans erreur bloquante : configurez vos variables Firebase Admin dans .env avant d’utiliser les paiements serveur.',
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

function getFirebaseAdminEnvPresence(): FirebaseAdminEnvPresence {
  return {
    FIREBASE_SERVICE_ACCOUNT_BASE64: cleanEnv(process.env.FIREBASE_SERVICE_ACCOUNT_BASE64) ? 'PRESENT' : 'MISSING',
    FIREBASE_CLIENT_EMAIL: cleanEnv(process.env.FIREBASE_CLIENT_EMAIL) ? 'PRESENT' : 'MISSING',
    FIREBASE_PRIVATE_KEY: cleanEnv(process.env.FIREBASE_PRIVATE_KEY) ? 'PRESENT' : 'MISSING',
    FIREBASE_SERVICE_ACCOUNT_JSON: cleanEnv(process.env.FIREBASE_SERVICE_ACCOUNT_JSON) ? 'PRESENT' : 'MISSING',
    GOOGLE_APPLICATION_CREDENTIALS: cleanEnv(process.env.GOOGLE_APPLICATION_CREDENTIALS) ? 'PRESENT' : 'MISSING',
  };
}

export function getFirebaseAdminStatus(): FirebaseAdminStatus {
  return {
    ...status,
    envPresence: getFirebaseAdminEnvPresence(),
  };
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
      error: status.reason || 'Identifiants Firebase Admin non configurés.',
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
      ? 'Identifiants Firebase Admin introuvables (NO_ADC_FOUND). Configurez FIREBASE_CLIENT_EMAIL et FIREBASE_PRIVATE_KEY dans .env.'
      : rawMsg.includes('PERMISSION_DENIED')
        ? 'Accès Firestore refusé (PERMISSION_DENIED). Vérifiez le rôle IAM roles/datastore.user du compte de service.'
        : rawMsg.includes('invalid_grant') || rawMsg.includes('Invalid JWT') || rawMsg.includes('DECODER routines')
          ? 'Clé privée Firebase Admin rejetée par Google. Vérifiez FIREBASE_CLIENT_EMAIL et FIREBASE_PRIVATE_KEY (ou FIREBASE_SERVICE_ACCOUNT_BASE64).'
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
