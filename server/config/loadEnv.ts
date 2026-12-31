import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');

export interface EnvLoadDiagnostics {
  projectRoot: string;
  envFileFound: boolean;
  loadedKeysCount: number;
  filledEmptyKeysCount: number;
  parseError: boolean;
}

const diagnostics: EnvLoadDiagnostics = {
  projectRoot: PROJECT_ROOT,
  envFileFound: false,
  loadedKeysCount: 0,
  filledEmptyKeysCount: 0,
  parseError: false,
};

let initialized = false;

/**
 * Loads environment variables from the project root `.env` file regardless of process.cwd().
 * - Preserves non-empty variables already injected by external runtimes (AI Studio, Docker, PM2, systemd).
 * - Fills variables that are missing OR present as empty/whitespace strings in process.env (common PM2 pitfall).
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

  const candidatePaths = options?.envFilePath
    ? [path.resolve(options.envFilePath)]
    : [
        path.resolve(PROJECT_ROOT, '.env'),
        path.resolve(process.cwd(), '.env'),
      ];

  const uniquePaths = Array.from(new Set(candidatePaths));
  const resolvedEnvPath = uniquePaths.find((candidate) => {
    try {
      return fs.existsSync(candidate) && fs.statSync(candidate).isFile();
    } catch {
      return false;
    }
  });

  const result: EnvLoadDiagnostics = {
    projectRoot: PROJECT_ROOT,
    envFileFound: Boolean(resolvedEnvPath),
    loadedKeysCount: 0,
    filledEmptyKeysCount: 0,
    parseError: false,
  };

  if (resolvedEnvPath) {
    try {
      // Strip optional UTF-8 BOM so the first key in .env is never corrupted
      const rawContent = fs.readFileSync(resolvedEnvPath, 'utf8').replace(/^\uFEFF/, '');
      const parsed = dotenv.parse(rawContent);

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

// Auto-execute once on module import
loadProjectEnv();
