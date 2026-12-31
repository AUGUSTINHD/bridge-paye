#!/usr/bin/env node
/**
 * BRIDGE PAY — Utilitaire sécurisé de configuration et de diagnostic des secrets serveur dans .env (VPS Linux).
 *
 * Usage :
 *   node scripts/configure-vps-secrets.mjs                 # saisie masquée interactive dans .env
 *   node scripts/configure-vps-secrets.mjs --check         # diagnostic lecture seule (.env vs serveur local)
 *
 * Garanties de sécurité :
 * - Saisie masquée (aucun affichage des secrets à l’écran ni dans ~/.bash_history).
 * - Ne journalise jamais aucune clé API ni aucun secret webhook.
 * - Nettoie les séquences ANSI (bracketed paste mobile/SSH) et caractères invisibles sans altérer les secrets.
 * - Normalise les fins de ligne CRLF et CR seul (\r) afin d’éviter la fusion de lignes dans dotenv.
 * - Préserve toutes les autres variables existantes de .env (Firebase, APP_URL, etc.).
 * - Supprime les doublons vides éventuels pour BRIDGE_PAY_API_KEY / BRIDGE_PAY_WEBHOOK_SECRET.
 * - Place les nouvelles variables en haut (ou sous BRIDGE_PAY_ENV) afin qu’un guillemet mal fermé plus bas ne puisse jamais les masquer.
 * - Écrit .env de façon atomique avec permissions strictes 0600 tout en préservant/alignant le propriétaire du dossier projet.
 * - Vérifie immédiatement le fichier écrit avec dotenv et compare avec le serveur local (affiche uniquement PRESENT / MISSING).
 */

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { Writable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ENV_PATH = path.resolve(__dirname, '../.env');

const ANSI_ESCAPE_RE = /\x1B\[[0-9;?]*[ -/]*[@-~]/g;
const INVISIBLE_CHARS_RE = /[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g;
const CONTROL_CHARS_RE = /[\x00-\x1F\x7F]/g;

function cleanInput(raw) {
  return String(raw || '')
    .replace(ANSI_ESCAPE_RE, '')
    .replace(INVISIBLE_CHARS_RE, '')
    .replace(CONTROL_CHARS_RE, '')
    .replace(/^[\s\u00A0]+|[\s\u00A0]+$/g, '')
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .replace(/^[\s\u00A0]+|[\s\u00A0]+$/g, '');
}

function cleanApiKey(raw) {
  return cleanInput(raw)
    .replace(
      /^(?:export[\s\u00A0]+)?(?:BRIDGE_PAY_API_KEY|BRIDGE_PAY_SECRET_KEY|SASPAY_API_KEY|SASPAY_SECRET_KEY)\s*=\s*/i,
      '',
    )
    .replace(/^(X-Public-Key|X-Secret-Key|X-API-Key|Api-Key|Authorization|Bearer)\s*[:=]\s*/i, '')
    .replace(/^Bearer\s+/i, '')
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .trim();
}

function cleanWebhookSecret(raw) {
  return cleanInput(raw)
    .replace(/^(?:export[\s\u00A0]+)?(?:BRIDGE_PAY_WEBHOOK_SECRET|SASPAY_WEBHOOK_SECRET)\s*=\s*/i, '')
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .trim();
}

function formatEnvLine(key, value) {
  // Keep clean unquoted single-line format when completely safe for dotenv
  const needsQuotes = /[\s#"'`\\$]/.test(value);
  if (!needsQuotes) {
    return `${key}=${value}`;
  }
  // Prefer single quotes when value has no single quote so dotenv treats `\`, `#`, `$`, `"` 100% literally
  if (!value.includes("'")) {
    return `${key}='${value}'`;
  }
  const escaped = value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `${key}="${escaped}"`;
}

function normalizeRawEnvForDotenv(raw) {
  return String(raw || '')
    .replace(/^\uFEFF/, '')
    .replace(ANSI_ESCAPE_RE, '')
    .split(/\r\n|\r|\n/)
    .map((line) =>
      line
        .replace(/^[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]+/, '')
        .replace(
          /^([\s\u00A0\u200B-\u200F\u202A-\u202E\u2060\uFEFF]*)(?:export[\s\u00A0]+)?([A-Za-z_][A-Za-z0-9_]*)([\s\u00A0\u200B-\u200F\u202A-\u202E\u2060\uFEFF]*=)/,
          (_m, _lead, key) => `${key}=`,
        ),
    )
    .join('\n');
}

/**
 * Verifies non-sensitive presence (PRESENT / MISSING) of keys inside a `.env` file using dotenv.
 * Never returns or logs secret values.
 */
export function verifyEnvFilePresence(
  envFilePath,
  keys = ['BRIDGE_PAY_ENV', 'BRIDGE_PAY_API_KEY', 'BRIDGE_PAY_WEBHOOK_SECRET'],
) {
  const resolvedPath = path.resolve(envFilePath);
  const status = {};
  for (const k of keys) {
    status[k] = 'MISSING';
  }
  if (!fs.existsSync(resolvedPath)) {
    return { envFileExists: false, readable: false, modeOctal: null, status };
  }
  let modeOctal = null;
  try {
    modeOctal = (fs.statSync(resolvedPath).mode & 0o777).toString(8);
  } catch {
    // Ignore stat errors
  }
  try {
    const raw = normalizeRawEnvForDotenv(fs.readFileSync(resolvedPath, 'utf8'));
    const parsed = dotenv.parse(raw);
    for (const k of keys) {
      const val = cleanInput(parsed[k] || '');
      status[k] = val.length > 0 ? 'PRESENT' : 'MISSING';
    }
    return { envFileExists: true, readable: true, modeOctal, status };
  } catch {
    return { envFileExists: true, readable: false, modeOctal, status };
  }
}

/**
 * Updates or inserts specific keys in an existing .env file atomically (chmod 0600),
 * preserving existing non-root file/directory ownership (uid/gid) and all other variables/comments,
 * normalizing CRLF/CR line endings, eliminating duplicate lines for updated keys,
 * and placing new keys safely near the top.
 */
export function upsertEnvSecretsFile(envFilePath, updates) {
  const resolvedPath = path.resolve(envFilePath);
  let targetUid = null;
  let targetGid = null;
  let existingRaw = '';

  if (fs.existsSync(resolvedPath)) {
    try {
      const st = fs.statSync(resolvedPath);
      targetUid = st.uid;
      targetGid = st.gid;
    } catch {
      // Ignore stat errors
    }
    existingRaw = fs.readFileSync(resolvedPath, 'utf8').replace(/^\uFEFF/, '');
  }

  // If executed via sudo/root while the project directory belongs to a non-root user (e.g. ubuntu/node/bridge),
  // align .env ownership with the project directory so non-root PM2 does not hit EACCES on mode 0600.
  const runningAsRoot = typeof process.getuid === 'function' && process.getuid() === 0;
  if (runningAsRoot && (targetUid === null || targetUid === 0)) {
    try {
      const dirStat = fs.statSync(path.dirname(resolvedPath));
      if (dirStat.uid > 0) {
        targetUid = dirStat.uid;
        targetGid = dirStat.gid;
      }
    } catch {
      // Ignore stat errors
    }
  }

  const normalizedUpdates = new Map();
  for (const [k, v] of Object.entries(updates)) {
    const cleanVal =
      k === 'BRIDGE_PAY_API_KEY'
        ? cleanApiKey(v)
        : k === 'BRIDGE_PAY_WEBHOOK_SECRET'
          ? cleanWebhookSecret(v)
          : cleanInput(v);
    if (cleanVal) {
      normalizedUpdates.set(k, cleanVal);
    }
  }

  const lines = existingRaw ? existingRaw.split(/\r\n|\r|\n/) : [];
  const writtenKeys = new Set();
  const nextLines = [];
  let bridgePayEnvLineIndex = -1;

  const KEY_LINE_RE =
    /^[\s\u00A0\u200B-\u200F\u202A-\u202E\u2060\uFEFF]*(?:export[\s\u00A0]+)?([A-Za-z_][A-Za-z0-9_]*)[\s\u00A0\u200B-\u200F\u202A-\u202E\u2060\uFEFF]*=/;

  for (const line of lines) {
    const match = line.match(KEY_LINE_RE);
    if (match) {
      const key = match[1];
      if (normalizedUpdates.has(key)) {
        if (!writtenKeys.has(key)) {
          nextLines.push(formatEnvLine(key, normalizedUpdates.get(key)));
          writtenKeys.add(key);
        }
        // Drop any duplicate line for the same key (including empty template duplicates)
        continue;
      }
      if (key === 'BRIDGE_PAY_ENV' && bridgePayEnvLineIndex === -1) {
        bridgePayEnvLineIndex = nextLines.length;
      }
    }
    nextLines.push(line);
  }

  const newEntries = [];
  for (const [key, value] of normalizedUpdates.entries()) {
    if (!writtenKeys.has(key)) {
      newEntries.push(formatEnvLine(key, value));
      writtenKeys.add(key);
    }
  }

  if (newEntries.length > 0) {
    // Insert right after BRIDGE_PAY_ENV if found, otherwise at the top of .env so an unclosed quote
    // lower down (e.g. FIREBASE_PRIVATE_KEY) cannot swallow these secrets during dotenv parsing.
    if (bridgePayEnvLineIndex >= 0) {
      nextLines.splice(bridgePayEnvLineIndex + 1, 0, ...newEntries);
    } else {
      nextLines.unshift(...newEntries);
    }
  }

  const finalContent = `${nextLines.join('\n').replace(/\n+$/, '')}\n`;
  const tmpPath = `${resolvedPath}.tmp.${process.pid}`;
  fs.writeFileSync(tmpPath, finalContent, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, resolvedPath);
  try {
    fs.chmodSync(resolvedPath, 0o600);
  } catch {
    // Non-POSIX filesystems may ignore chmod
  }
  if (targetUid !== null && targetGid !== null) {
    try {
      fs.chownSync(resolvedPath, targetUid, targetGid);
    } catch {
      // Non-root users cannot chown; safe to ignore
    }
  }

  const verification = verifyEnvFilePresence(resolvedPath, [
    'BRIDGE_PAY_ENV',
    'BRIDGE_PAY_API_KEY',
    'BRIDGE_PAY_WEBHOOK_SECRET',
  ]);

  return {
    envFilePath: resolvedPath,
    updatedKeys: Array.from(writtenKeys),
    verification,
  };
}

function promptHidden(question) {
  return new Promise((resolve) => {
    let muted = false;
    const mutableStdout = new Writable({
      write(chunk, encoding, callback) {
        if (!muted) {
          process.stdout.write(chunk, encoding);
        }
        callback();
      },
    });

    const rl = readline.createInterface({
      input: process.stdin,
      output: mutableStdout,
      terminal: true,
    });

    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
    muted = true;
  });
}

function detectKeyKind(apiKey) {
  const lower = apiKey.toLowerCase();
  if (lower.startsWith('sk_live_')) return 'LIVE';
  if (lower.startsWith('sk_test_')) return 'TEST';
  return 'AUTRE';
}

function detectConflictingEnvFiles(envFilePath) {
  const dir = path.dirname(envFilePath);
  const base = path.basename(envFilePath);
  const overrides = ['.env.production.local', '.env.local', '.env.production'].filter((f) => f !== base);
  return overrides.filter((f) => {
    const full = path.join(dir, f);
    try {
      return fs.existsSync(full) && fs.statSync(full).isFile();
    } catch {
      return false;
    }
  });
}

async function probeLocalServerStatus(port = Number(process.env.PORT || 3000)) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/providers/status`, {
      signal: controller.signal,
    });
    if (!res.ok) return { reachable: false, httpStatus: res.status };
    const data = await res.json();
    return { reachable: true, data };
  } catch {
    return { reachable: false };
  } finally {
    clearTimeout(timer);
  }
}

async function printDiagnosticComparison(targetEnvPath) {
  const disk = verifyEnvFilePresence(targetEnvPath);
  console.log('\nVérification dotenv immédiate du fichier .env (sur disque) :');
  console.log(`- Fichier présent          : ${disk.envFileExists ? 'OUI' : 'NON'}${disk.modeOctal ? ` (chmod ${disk.modeOctal})` : ''}`);
  console.log(`- BRIDGE_PAY_ENV           : ${disk.status.BRIDGE_PAY_ENV}`);
  console.log(`- BRIDGE_PAY_API_KEY       : ${disk.status.BRIDGE_PAY_API_KEY}`);
  console.log(`- BRIDGE_PAY_WEBHOOK_SECRET: ${disk.status.BRIDGE_PAY_WEBHOOK_SECRET}`);

  const conflicts = detectConflictingEnvFiles(targetEnvPath);
  if (conflicts.length > 0) {
    console.warn(
      `\n[Avertissement] Fichiers prioritaires détectés dans le même dossier : ${conflicts.join(', ')}. Vérifiez qu’ils ne contiennent pas de valeurs obsolètes.`,
    );
  }

  const probe = await probeLocalServerStatus();
  if (!probe.reachable || !probe.data) {
    console.log('\nServeur local (127.0.0.1:3000) : non joignable actuellement (normal avant démarrage PM2).');
    return;
  }

  const envDiag = probe.data.envDiagnostics || {};
  const vars = envDiag.variables || {};
  const bp = probe.data.bridgePay || {};

  console.log('\nComparaison avec le serveur actif sur 127.0.0.1:3000 :');
  console.log(`- envFileFound             : ${Boolean(envDiag.envFileFound)}`);
  console.log(`- envFileReadable          : ${envDiag.envFileReadable ?? 'N/A (ancien processus)'}`);
  console.log(`- envFilePermissionError   : ${envDiag.envFilePermissionError ?? 'N/A'}`);
  console.log(`- BRIDGE_PAY_API_KEY       : ${vars.BRIDGE_PAY_API_KEY || 'MISSING'}`);
  console.log(`- BRIDGE_PAY_WEBHOOK_SECRET: ${vars.BRIDGE_PAY_WEBHOOK_SECRET || 'MISSING'}`);
  console.log(`- liveReady                : ${Boolean(bp.liveReady)}`);

  if (
    disk.status.BRIDGE_PAY_API_KEY === 'PRESENT' &&
    vars.BRIDGE_PAY_API_KEY !== 'PRESENT'
  ) {
    if (envDiag.envFilePermissionError) {
      console.warn(
        '\n[DIAGNOSTIC] Le fichier .env contient les secrets mais le processus serveur a reçu EACCES (permissions 600 / propriétaire différent de PM2).',
      );
    } else if (envDiag.envFileReadable === undefined) {
      console.warn(
        '\n[DIAGNOSTIC] Le processus qui répond sur le port 3000 est un ANCIEN processus Node/PM2 (orphelin ou non redémarré). Arrêtez tous les anciens processus avant de relancer PM2.',
      );
    } else {
      console.warn(
        '\n[DIAGNOSTIC] Décalage détecté entre .env sur disque et le serveur actif : vérifiez `pm2 list` et redémarrez proprement via `ecosystem.config.cjs`.',
      );
    }
  }
}

async function runCli() {
  const args = process.argv.slice(2);
  const checkOnly = args.includes('--check');
  const explicitPathArg = args.find((a) => !a.startsWith('-'));
  const targetEnvPath = explicitPathArg ? path.resolve(explicitPathArg) : DEFAULT_ENV_PATH;

  if (checkOnly) {
    console.log('=== Diagnostic BRIDGE PAY (.env vs serveur actif) ===');
    console.log(`Fichier vérifié : ${targetEnvPath}`);
    await printDiagnosticComparison(targetEnvPath);
    process.exit(0);
  }

  if (!process.stdin.isTTY) {
    console.error(
      '[BRIDGE] Ce script doit être exécuté dans un terminal interactif afin de masquer la saisie des secrets.',
    );
    process.exit(1);
  }

  console.log('=== Configuration sécurisée des secrets BRIDGE PAY (.env) ===');
  console.log(`Fichier cible : ${targetEnvPath}`);
  console.log('La saisie est masquée : aucun secret ne sera affiché ni enregistré dans l’historique bash.\n');

  const rawApiKey = await promptHidden('1) Collez BRIDGE_PAY_API_KEY (laissez vide pour conserver l’existant) : ');
  const rawWebhookSecret = await promptHidden(
    '2) Collez BRIDGE_PAY_WEBHOOK_SECRET (laissez vide pour conserver l’existant) : ',
  );

  const apiKey = cleanApiKey(rawApiKey);
  const webhookSecret = cleanWebhookSecret(rawWebhookSecret);

  const updates = {};
  if (apiKey) {
    const kind = detectKeyKind(apiKey);
    if (kind === 'TEST') {
      console.warn(
        '[Avertissement] La clé saisie commence par un préfixe TEST (sk_test_). En mode BRIDGE_PAY_ENV=LIVE, liveReady restera false.',
      );
    } else if (kind === 'AUTRE') {
      console.warn(
        '[Avertissement] Le préfixe de la clé saisie ne correspond pas à sk_live_ / sk_test_. Vérifiez votre clé dans votre tableau de bord de paiement.',
      );
    }
    updates.BRIDGE_PAY_API_KEY = apiKey;
  }

  if (webhookSecret) {
    updates.BRIDGE_PAY_WEBHOOK_SECRET = webhookSecret;
  }

  if (Object.keys(updates).length === 0) {
    console.log('\nAucune modification effectuée (les deux champs étaient vides).');
    await printDiagnosticComparison(targetEnvPath);
    process.exit(0);
  }

  const result = upsertEnvSecretsFile(targetEnvPath, updates);

  console.log('\nMise à jour terminée (permissions 600 appliquées) :');
  console.log(
    `- BRIDGE_PAY_API_KEY (écriture)        : ${result.updatedKeys.includes('BRIDGE_PAY_API_KEY') ? 'ENREGISTRÉ' : 'INCHANGÉ'}`,
  );
  console.log(
    `- BRIDGE_PAY_WEBHOOK_SECRET (écriture) : ${result.updatedKeys.includes('BRIDGE_PAY_WEBHOOK_SECRET') ? 'ENREGISTRÉ' : 'INCHANGÉ'}`,
  );

  await printDiagnosticComparison(targetEnvPath);

  console.log('\nÉtapes suivantes sur votre VPS :');
  console.log('  pm2 list');
  console.log('  pm2 delete bridge 2>/dev/null || true');
  console.log('  pm2 start ecosystem.config.cjs --update-env');
  console.log('  pm2 save');
  console.log('  node scripts/configure-vps-secrets.mjs --check');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCli().catch((err) => {
    console.error('[BRIDGE] Erreur lors de la mise à jour de .env :', err instanceof Error ? err.message : 'erreur');
    process.exit(1);
  });
}
