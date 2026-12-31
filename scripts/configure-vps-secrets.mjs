#!/usr/bin/env node
/**
 * BRIDGE PAY — Utilitaire sécurisé de configuration des secrets serveur dans .env (VPS Linux).
 *
 * Garanties de sécurité :
 * - Saisie masquée (aucun affichage des secrets à l’écran ni dans ~/.bash_history).
 * - Ne journalise jamais aucune clé API ni aucun secret webhook.
 * - Préserve toutes les autres variables existantes de .env (Firebase, APP_URL, etc.).
 * - Supprime les doublons vides éventuels pour BRIDGE_PAY_API_KEY / BRIDGE_PAY_WEBHOOK_SECRET.
 * - Écrit .env de façon atomique avec permissions strictes 0600.
 */

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { Writable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ENV_PATH = path.resolve(__dirname, '../.env');

function cleanInput(raw) {
  return String(raw || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim()
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .trim();
}

function cleanApiKey(raw) {
  return cleanInput(raw)
    .replace(/^(X-Public-Key|X-Secret-Key|X-API-Key|Api-Key|Authorization|Bearer)\s*[:=]\s*/i, '')
    .replace(/^Bearer\s+/i, '')
    .trim();
}

function formatEnvLine(key, value) {
  // Quote safely if whitespace or `#` is present, otherwise keep clean single-line format
  const needsQuotes = /[\s#"'`]/.test(value);
  if (!needsQuotes) {
    return `${key}=${value}`;
  }
  const escaped = value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `${key}="${escaped}"`;
}

/**
 * Updates or inserts specific keys in an existing .env file atomically (chmod 0600),
 * preserving all other variables/comments and eliminating duplicate lines for updated keys.
 */
export function upsertEnvSecretsFile(envFilePath, updates) {
  const resolvedPath = path.resolve(envFilePath);
  const existingRaw = fs.existsSync(resolvedPath)
    ? fs.readFileSync(resolvedPath, 'utf8').replace(/^\uFEFF/, '')
    : '';

  const normalizedUpdates = new Map();
  for (const [k, v] of Object.entries(updates)) {
    const cleanVal = k === 'BRIDGE_PAY_API_KEY' ? cleanApiKey(v) : cleanInput(v);
    if (cleanVal) {
      normalizedUpdates.set(k, cleanVal);
    }
  }

  const lines = existingRaw ? existingRaw.split(/\r?\n/) : [];
  const writtenKeys = new Set();
  const nextLines = [];

  for (const line of lines) {
    const match = line.match(/^[\s\u00A0]*(?:export[\s\u00A0]+)?([A-Za-z_][A-Za-z0-9_]*)[\s\u00A0]*=/);
    if (match && normalizedUpdates.has(match[1])) {
      const key = match[1];
      if (!writtenKeys.has(key)) {
        nextLines.push(formatEnvLine(key, normalizedUpdates.get(key)));
        writtenKeys.add(key);
      }
      // Drop any duplicate line for the same key (including empty template duplicates)
      continue;
    }
    nextLines.push(line);
  }

  for (const [key, value] of normalizedUpdates.entries()) {
    if (!writtenKeys.has(key)) {
      nextLines.push(formatEnvLine(key, value));
      writtenKeys.add(key);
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

  return {
    envFilePath: resolvedPath,
    updatedKeys: Array.from(writtenKeys),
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
  const webhookSecret = cleanInput(rawWebhookSecret);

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

  console.log('\nMise à jour terminée avec succès (permissions 600 appliquées) :');
  console.log(`- BRIDGE_PAY_API_KEY : ${result.updatedKeys.includes('BRIDGE_PAY_API_KEY') ? 'ENREGISTRÉ' : 'INCHANGÉ'}`);
  console.log(
    `- BRIDGE_PAY_WEBHOOK_SECRET : ${result.updatedKeys.includes('BRIDGE_PAY_WEBHOOK_SECRET') ? 'ENREGISTRÉ' : 'INCHANGÉ'}`,
  );
  console.log('\nÉtapes suivantes sur votre VPS :');
  console.log('  pm2 delete bridge 2>/dev/null || true');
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
