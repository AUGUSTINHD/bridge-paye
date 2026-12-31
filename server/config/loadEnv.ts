import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');

export type EnvValueSource = 'EXTERNAL_ENV' | 'DOTENV_FILE' | 'MISSING';

export interface EnvLoadDiagnostics {
  projectRoot: string;
  envFileFound: boolean;
  loadedFilesCount: number;
  loadedKeysCount: number;
  filledEmptyKeysCount: number;
  parseError: boolean;
  unparsedLinesDetected: boolean;
  duplicateEmptyOverwritePrevented: boolean;
}

const diagnostics: EnvLoadDiagnostics = {
  projectRoot: PROJECT_ROOT,
  envFileFound: false,
  loadedFilesCount: 0,
  loadedKeysCount: 0,
  filledEmptyKeysCount: 0,
  parseError: false,
  unparsedLinesDetected: false,
  duplicateEmptyOverwritePrevented: false,
};

const dotenvLoadedKeys = new Set<string>();
let initialized = false;

function sanitizeEnvContent(raw: string): string {
  // Strip UTF-8 BOM and normalize invisible spaces around KEY= assignments (common with mobile editors)
  return raw
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) =>
      line.replace(
        /^([\s\u00A0\u200B-\u200D]*)(?:export[\s\u00A0]+)?([A-Za-z_][A-Za-z0-9_]*)([\s\u00A0\u200B-\u200D]*=)/,
        (_m, _lead, key) => `${key}=`,
      ),
    )
    .join('\n');
}

function parseEnvSafely(rawContent: string): {
  parsed: Record<string, string>;
  unparsedLinesDetected: boolean;
  duplicateEmptyOverwritePrevented: boolean;
} {
  const sanitized = sanitizeEnvContent(rawContent);
  const parsed = dotenv.parse(sanitized);

  let unparsedLinesDetected = false;
  let duplicateEmptyOverwritePrevented = false;

  const lines = sanitized.split('\n');
  const firstNonEmptyLineByKey = new Map<string, string>();
  const declaredKeys = new Set<string>();

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = trimmed.match(/^([A-Z][A-Z0-9_]*)=(.*)$/);
    if (!match) continue;
    const key = match[1];
    const rhs = match[2].trim();
    declaredKeys.add(key);
    if (rhs && !rhs.startsWith('#') && !firstNonEmptyLineByKey.has(key)) {
      firstNonEmptyLineByKey.set(key, trimmed);
    }
  }

  for (const key of declaredKeys) {
    if (!(key in parsed)) {
      // Typically happens when an unclosed quote on an earlier line swallowed subsequent variables
      unparsedLinesDetected = true;
    } else if (parsed[key].trim() === '' && firstNonEmptyLineByKey.has(key)) {
      // Prevent a trailing empty duplicate (e.g. `BRIDGE_PAY_API_KEY=`) from wiping out an earlier populated value
      const singleParsed = dotenv.parse(firstNonEmptyLineByKey.get(key)!);
      const recovered = (singleParsed[key] || '').trim();
      if (recovered) {
        parsed[key] = singleParsed[key];
        duplicateEmptyOverwritePrevented = true;
      }
    }
  }

  return { parsed, unparsedLinesDetected, duplicateEmptyOverwritePrevented };
}

function resolveCandidateEnvFiles(explicitPath?: string, targetEnv: NodeJS.ProcessEnv = process.env): string[] {
  if (explicitPath) {
    return [path.resolve(explicitPath)];
  }

  const isProd = (targetEnv.NODE_ENV || '').trim().toLowerCase() === 'production';
  const fileOrder = isProd
    ? ['.env.production.local', '.env.local', '.env.production', '.env']
    : ['.env.local', '.env'];

  const roots = Array.from(new Set([PROJECT_ROOT, path.resolve(process.cwd())]));
  const candidates: string[] = [];

  for (const root of roots) {
    for (const filename of fileOrder) {
      const fullPath = path.resolve(root, filename);
      try {
        if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
          candidates.push(fullPath);
        }
      } catch {
        // Ignore inaccessible paths
      }
    }
  }

  return candidates;
}

/**
 * Loads environment variables from the project root `.env` files regardless of process.cwd().
 * Priority order:
 *   1. Non-empty external runtime environment variables (AI Studio, Docker, PM2, systemd)
 *   2. .env.production.local / .env.local / .env.production (when present)
 *   3. .env at project root (or process.cwd() fallback)
 *
 * - Never overwrites a non-empty external variable.
 * - Recovers variables that are missing OR present as empty/whitespace strings in process.env (PM2 pitfall).
 * - Never logs or exposes any secret values.
 */
export function loadProjectEnv(options?: {
  envFilePath?: string;
  targetEnv?: NodeJS.ProcessEnv;
  force?: boolean;
}): EnvLoadDiagnostics {
  const targetEnv = options?.targetEnv ?? process.env;
  const isCustomTarget = Boolean(options?.envFilePath || options?.targetEnv);

  if (!isCustomTarget && initialized && !options?.force) {
    return { ...diagnostics };
  }

  const existingFiles = resolveCandidateEnvFiles(options?.envFilePath, targetEnv);

  const result: EnvLoadDiagnostics = {
    projectRoot: PROJECT_ROOT,
    envFileFound: existingFiles.length > 0,
    loadedFilesCount: 0,
    loadedKeysCount: 0,
    filledEmptyKeysCount: 0,
    parseError: false,
    unparsedLinesDetected: false,
    duplicateEmptyOverwritePrevented: false,
  };

  if (!isCustomTarget && options?.force) {
    dotenvLoadedKeys.clear();
  }

  for (const envPath of existingFiles) {
    try {
      const rawContent = fs.readFileSync(envPath, 'utf8');
      const { parsed, unparsedLinesDetected, duplicateEmptyOverwritePrevented } = parseEnvSafely(rawContent);
      result.loadedFilesCount += 1;

      if (unparsedLinesDetected) {
        result.unparsedLinesDetected = true;
        console.warn(
          '[BRIDGE Env] Certaines lignes de .env n’ont pas pu être analysées (vérifiez qu’aucun guillemet n’est resté ouvert dans le fichier).',
        );
      }
      if (duplicateEmptyOverwritePrevented) {
        result.duplicateEmptyOverwritePrevented = true;
      }

      for (const [key, value] of Object.entries(parsed)) {
        const cleanKey = key.trim();
        if (!cleanKey) continue;

        const existing = targetEnv[cleanKey];
        const hasExistingNonEmpty = typeof existing === 'string' && existing.trim().length > 0;
        if (hasExistingNonEmpty) {
          continue;
        }

        if (value.trim().length > 0) {
          if (typeof existing === 'string') {
            result.filledEmptyKeysCount += 1;
          }
          targetEnv[cleanKey] = value;
          result.loadedKeysCount += 1;
          if (!isCustomTarget) {
            dotenvLoadedKeys.add(cleanKey);
          }
        }
      }
    } catch {
      result.parseError = true;
      console.warn('[BRIDGE Env] Impossible de lire ou d’analyser le fichier .env à la racine du projet.');
    }
  }

  if (!isCustomTarget) {
    Object.assign(diagnostics, result);
    initialized = true;
  }

  return result;
}

export function getEnvLoadDiagnostics(): EnvLoadDiagnostics {
  if (!initialized) {
    loadProjectEnv();
  }
  return { ...diagnostics };
}

/**
 * Returns strictly non-sensitive presence/source status for a variable name (never its value).
 */
export function getEnvVarSource(key: string, targetEnv: NodeJS.ProcessEnv = process.env): EnvValueSource {
  if (!initialized && targetEnv === process.env) {
    loadProjectEnv();
  }
  const val = targetEnv[key];
  if (typeof val !== 'string' || val.trim().length === 0) {
    return 'MISSING';
  }
  if (targetEnv === process.env && dotenvLoadedKeys.has(key)) {
    return 'DOTENV_FILE';
  }
  return 'EXTERNAL_ENV';
}

// Auto-execute once on module import
loadProjectEnv();
