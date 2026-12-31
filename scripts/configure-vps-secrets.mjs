#!/usr/bin/env node
/**
 * BRIDGE PAY — Utilitaire sécurisé de configuration des secrets serveur dans .env (VPS Linux).
 *
 * Garanties de sécurité :
 * - Saisie masquée (aucun affichage des secrets à l’écran ni dans ~/.bash_history).
 * - Ne journalise jamais aucune clé API ni aucun secret webhook.
 * - Nettoie les séquences ANSI (bracketed paste mobile/SSH) et caractères invisibles sans altérer les secrets.
 * - Préserve toutes les autres variables existantes de .env (Firebase, APP_URL, etc.).
 * - Supprime les doublons vides éventuels pour BRIDGE_PAY_API_KEY / BRIDGE_PAY_WEBHOOK_SECRET.
 * - Place les nouvelles variables en haut (ou sous BRIDGE_PAY_ENV) afin qu’un guillemet mal fermé plus bas ne puisse jamais les masquer.
 * - Écrit .env de façon atomique avec permissions strictes 0600 en préservant le propriétaire (uid/gid).
 * - Vérifie immédiatement le fichier écrit avec dotenv (affiche uniquement PRESENT / MISSING).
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
    .replace(/^(?:export[\s\u00A0]+)?(?:BRIDGE_PAY_API_KEY|BRIDGE_PAY_SECRET_KEY|SASPAY_API_KEY|SASPAY_SECRET_KEY)\s*=\s*/i, '')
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

/**
 * Verifies non-sensitive presence (PRESENT / MISSING) of keys inside a `.env` file using dotenv.
 * Never returns or logs secret values.
 */
export function verifyEnvFilePresence(envFilePath, keys = ['BRIDGE_PAY_API_KEY', 'BRIDGE_PAY_WEBHOOK_SECRET']) {
  const resolvedPath = path.resolve(envFilePath);
  const status = {};
  for (const k of keys) {
    status[k] = 'MISSING';
  }
  if (!fs.existsSync(resolvedPath)) {
    return { envFileExists: false, readable: false, status };
  }
  try {
    const raw = fs.readFileSync(resolvedPath, 'utf8').replace(/^\uFEFF/, '');
    const parsed = dotenv.parse(raw);
    for (const k of keys) {
      const val = cleanInput(parsed[k] || '');
      status[k] = val.length > 0 ? 'PRESENT' : 'MISSING';
    }
    return { envFileExists: true, readable: true, status };
  } catch {
    return { envFileExists: true, readable: false, status };
  }
}

/**
 * Updates or inserts specific keys in an existing .env file atomically (chmod 0600),
 * preserving existing file ownership (uid/gid) and all other variables/comments,
 * eliminating duplicate lines for updated keys, and placing new keys safely near the top.
 */
export function upsertEnvSecretsFile(envFilePath, updates) {
  const resolvedPath = path.resolve(envFilePath);
  let origUid = null;
  let origGid = null;
  let existingRaw = '';

  if (fs.existsSync(resolvedPath)) {
    try {
      const st = fs.statSync(resolvedPath);
      origUid = st.uid;
      origGid = st.gid;
    } catch {
      // Ignore stat errors
    }
    existingRaw = fs.readFileSync(resolvedPath, 'utf8').replace(/^\uFEFF/, '');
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

  const lines = existingRaw ? existingRaw.split(/\r?\n/) : [];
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
  if (origUid !== null && origGid !== null) {
    try {
      fs.chownSync(resolvedPath, origUid, origGid);
    } catch {
      // Non-root users cannot chown; safe to ignore
    }
  }

  const verification = verifyEnvFilePresence(resolvedPath, [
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

async function runCli() {
  const targetEnvPath = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_ENV_PATH;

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
    process.exit(0);
  }

  const result = upsertEnvSecretsFile(targetEnvPath, updates);

  console.log('\nMise à jour terminée (permissions 600 appliquées) :');
  console.log(`- BRIDGE_PAY_API_KEY (écriture)        : ${result.updatedKeys.includes('BRIDGE_PAY_API_KEY') ? 'ENREGISTRÉ' : 'INCHANGÉ'}`);
  console.log(`- BRIDGE_PAY_WEBHOOK_SECRET (écriture) : ${result.updatedKeys.includes('BRIDGE_PAY_WEBHOOK_SECRET') ? 'ENREGISTRÉ' : 'INCHANGÉ'}`);

  console.log('\nVérification dotenv immédiate du fichier .env :');
  console.log(`- BRIDGE_PAY_API_KEY        : ${result.verification.status.BRIDGE_PAY_API_KEY}`);
  console.log(`- BRIDGE_PAY_WEBHOOK_SECRET : ${result.verification.status.BRIDGE_PAY_WEBHOOK_SECRET}`);

  const conflicts = detectConflictingEnvFiles(targetEnvPath);
  if (conflicts.length > 0) {
    console.warn(
      `\n[Avertissement] Fichiers prioritaires détectés dans le même dossier : ${conflicts.join(', ')}. Vérifiez qu’ils ne contiennent pas de valeurs obsolètes.`,
    );
  }

  console.log('\nÉtapes suivantes sur votre VPS :');
  console.log('  pm2 list');
  console.log('  pm2 delete all 2>/dev/null || true   # uniquement si un ancien processus occupe le port 3000');
  console.log('  pm2 start ecosystem.config.cjs --update-env');
  console.log('  pm2 save');
  console.log('  curl -s http://127.0.0.1:3000/api/providers/status');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCli().catch((err) => {
    console.error('[BRIDGE] Erreur lors de la mise à jour de .env :', err instanceof Error ? err.message : 'erreur');
    process.exit(1);
  });
}
