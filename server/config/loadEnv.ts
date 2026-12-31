import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const SERVER_STARTED_AT = new Date().toISOString();

export type EnvValueSource = 'EXTERNAL_ENV' | 'DOTENV_FILE' | 'MISSING';
export type EnvPresenceFlag = 'PRESENT' | 'MISSING';

export interface EnvLoadDiagnostics {
  projectRoot: string;
  cwdMatchesProjectRoot: boolean;
  envFileFound: boolean;
  envFileReadable: boolean;
  envFilePermissionError: boolean;
  processUidMatchesEnvOwner: boolean | null;
  envFileMtimeIso: string | null;
  serverStartedAt: string;
  runningUnderPm2: boolean;
  bridgeEnvFileConfigured: boolean;
  loadedFilesCount: number;
  loadedFileNames: string[];
  loadedKeysCount: number;
  filledEmptyKeysCount: number;
  parseError: boolean;
  unparsedLinesDetected: boolean;
  recoveredUnparsedKeysCount: number;
  duplicateEmptyOverwritePrevented: boolean;
  reloadedFromDiskCount: number;
}

const INVISIBLE_CHARS_RE = /[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g;
const ANSI_ESCAPE_RE = /\x1B\[[0-9;?]*[ -/]*[@-~]/g;
const CONTROL_CHARS_EXCEPT_NEWLINE_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;

/**
 * Strips terminal ANSI escape codes, UTF-8 BOM, zero-width/bidi invisible chars,
 * and stray non-newline control characters without mutating real secret content.
 */
export function stripInvisibleEnvNoise(value: string): string {
  return value
    .replace(ANSI_ESCAPE_RE, '')
    .replace(INVISIBLE_CHARS_RE, '')
    .replace(CONTROL_CHARS_EXCEPT_NEWLINE_RE, '')
    .replace(/^[\s\u00A0]+|[\s\u00A0]+$/g, '');
}

/**
 * Returns true if an env value is missing, whitespace-only, invisible-chars-only,
 * empty quotes (`""`, `''`, `“”`), or a bare header prefix (`Bearer `, `Authorization:`)
 * that would evaluate to empty after payment config normalization.
 */
export function isEffectivelyEmptyEnvValue(value: string | undefined): boolean {
  if (typeof value !== 'string') return true;
  const cleaned = stripInvisibleEnvNoise(value)
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .trim()
    .replace(/^(X-Public-Key|X-Secret-Key|X-API-Key|Api-Key|Authorization|Bearer)\s*[:=]\s*/i, '')
    .replace(/^Bearer(?:\s+|$)/i, '')
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .trim();
  return cleaned.length === 0;
}

function safeRealpath(dirPath: string): string {
  try {
    return fs.realpathSync(dirPath);
  } catch {
    return path.resolve(dirPath);
  }
}

const diagnostics: EnvLoadDiagnostics = {
  projectRoot: PROJECT_ROOT,
  cwdMatchesProjectRoot: safeRealpath(process.cwd()) === safeRealpath(PROJECT_ROOT),
  envFileFound: false,
  envFileReadable: false,
  envFilePermissionError: false,
  processUidMatchesEnvOwner: null,
  envFileMtimeIso: null,
  serverStartedAt: SERVER_STARTED_AT,
  runningUnderPm2: Boolean(process.env.pm_id || process.env.PM2_HOME),
  bridgeEnvFileConfigured: !isEffectivelyEmptyEnvValue(process.env.BRIDGE_ENV_FILE),
  loadedFilesCount: 0,
  loadedFileNames: [],
  loadedKeysCount: 0,
  filledEmptyKeysCount: 0,
  parseError: false,
  unparsedLinesDetected: false,
  recoveredUnparsedKeysCount: 0,
  duplicateEmptyOverwritePrevented: false,
  reloadedFromDiskCount: 0,
};

const dotenvLoadedKeys = new Set<string>();
const envFilePresentKeys = new Set<string>();
let initialized = false;
let lastFileSignature = '';
let lastSignatureCheckAt = 0;

function sanitizeEnvContent(raw: string): string {
  // Normalize CRLF and standalone CR (\r) line endings, strip UTF-8 BOM, ANSI escapes,
  // zero-width chars, and normalize `export KEY =` lines so dotenv parses every line cleanly.
  return raw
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

function cleanParsedValue(value: string): string {
  return value.replace(ANSI_ESCAPE_RE, '').replace(INVISIBLE_CHARS_RE, '');
}

export function parseEnvSafely(rawContent: string): {
  parsed: Record<string, string>;
  unparsedLinesDetected: boolean;
  recoveredUnparsedKeysCount: number;
  duplicateEmptyOverwritePrevented: boolean;
} {
  const sanitized = sanitizeEnvContent(rawContent);
  const rawParsed = dotenv.parse(sanitized);
  const parsed: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawParsed)) {
    parsed[k] = cleanParsedValue(v);
  }

  let unparsedLinesDetected = false;
  let recoveredUnparsedKeysCount = 0;
  let duplicateEmptyOverwritePrevented = false;

  const lines = sanitized.split('\n');
  const lastNonEmptyValueByKey = new Map<string, string>();
  const declaredKeys = new Set<string>();

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!match) continue;
    const key = match[1];
    const rhs = match[2].trim();
    declaredKeys.add(key);

    if (rhs && !rhs.startsWith('#')) {
      const singleParsed = dotenv.parse(trimmed);
      const singleVal = cleanParsedValue(singleParsed[key] ?? '');
      if (!isEffectivelyEmptyEnvValue(singleVal)) {
        lastNonEmptyValueByKey.set(key, singleVal);
      }
    }
  }

  for (const key of declaredKeys) {
    if (!(key in parsed)) {
      // Typically happens when an unclosed quote on an earlier line swallowed subsequent variables
      unparsedLinesDetected = true;
      if (lastNonEmptyValueByKey.has(key)) {
        parsed[key] = lastNonEmptyValueByKey.get(key)!;
        recoveredUnparsedKeysCount += 1;
      }
    } else if (isEffectivelyEmptyEnvValue(parsed[key]) && lastNonEmptyValueByKey.has(key)) {
      // Prevent a trailing empty duplicate (e.g. `BRIDGE_PAY_API_KEY=` or `BRIDGE_PAY_API_KEY=""`)
      // from wiping out an earlier populated value
      parsed[key] = lastNonEmptyValueByKey.get(key)!;
      duplicateEmptyOverwritePrevented = true;
    }
  }

  return {
    parsed,
    unparsedLinesDetected,
    recoveredUnparsedKeysCount,
    duplicateEmptyOverwritePrevented,
  };
}

function resolveCandidateEnvFiles(explicitPath?: string, targetEnv: NodeJS.ProcessEnv = process.env): string[] {
  if (explicitPath) {
    const resolved = path.resolve(explicitPath);
    try {
      return fs.existsSync(resolved) && fs.statSync(resolved).isFile() ? [resolved] : [];
    } catch {
      return [];
    }
  }

  const candidates: string[] = [];
  const seenRealPaths = new Set<string>();
  const addCandidateIfFile = (fullPath: string) => {
    const resolved = path.resolve(fullPath);
    try {
      if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
        const canonical = safeRealpath(resolved);
        if (!seenRealPaths.has(canonical)) {
          seenRealPaths.add(canonical);
          candidates.push(resolved);
        }
      }
    } catch {
      // Ignore inaccessible paths during discovery
    }
  };

  // Explicit env file pointer (e.g., passed by PM2 ecosystem.config.cjs or isolated test runner).
  // When BRIDGE_ENV_FILE is explicitly configured, treat it as the sole authoritative .env source
  // and do NOT fall back to or merge other .env files from PROJECT_ROOT / process.cwd().
  const configuredEnvFile = stripInvisibleEnvNoise(targetEnv.BRIDGE_ENV_FILE || '');
  if (configuredEnvFile) {
    addCandidateIfFile(configuredEnvFile);
    return candidates;
  }

  const isProd = stripInvisibleEnvNoise(targetEnv.NODE_ENV || '').toLowerCase() === 'production';
  const fileOrder = isProd
    ? ['.env.production.local', '.env.local', '.env.production', '.env']
    : ['.env.local', '.env'];

  const roots = Array.from(new Set([PROJECT_ROOT, path.resolve(process.cwd())]));
  for (const root of roots) {
    for (const filename of fileOrder) {
      addCandidateIfFile(path.resolve(root, filename));
    }
  }

  return candidates;
}

function computeFilesSignature(files: string[]): string {
  if (files.length === 0) return 'NONE';
  return files
    .map((filePath) => {
      try {
        const st = fs.statSync(filePath);
        // Include ctimeMs, mode, uid, gid so chmod/chown fixes trigger an automatic reload
        return `${filePath}:${st.ino}:${st.mtimeMs}:${st.ctimeMs}:${st.size}:${st.mode}:${st.uid}:${st.gid}`;
      } catch {
        return `${filePath}:ERR`;
      }
    })
    .join('|');
}

/**
 * Loads environment variables from the project root `.env` files regardless of process.cwd().
 * Priority order:
 *   1. Non-empty external runtime environment variables (AI Studio, Docker, PM2, systemd)
 *   2. Explicit BRIDGE_ENV_FILE (when provided)
 *   3. .env.production.local / .env.local / .env.production (when present)
 *   4. .env at project root (or process.cwd() fallback)
 *
 * - Never overwrites a non-empty external variable.
 * - Recovers variables that are missing OR present as empty/whitespace/empty-quote strings in process.env (PM2 pitfall).
 * - Recovers valid single-line variables even if an unrelated earlier line has an unclosed quote.
 * - Handles CRLF and bare CR (\r) line endings safely.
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
    return { ...diagnostics, loadedFileNames: [...diagnostics.loadedFileNames] };
  }

  const existingFiles = resolveCandidateEnvFiles(options?.envFilePath, targetEnv);
  const currentUid = typeof process.getuid === 'function' ? process.getuid() : null;

  const result: EnvLoadDiagnostics = {
    projectRoot: PROJECT_ROOT,
    cwdMatchesProjectRoot: safeRealpath(process.cwd()) === safeRealpath(PROJECT_ROOT),
    envFileFound: existingFiles.length > 0,
    envFileReadable: false,
    envFilePermissionError: false,
    processUidMatchesEnvOwner: null,
    envFileMtimeIso: null,
    serverStartedAt: SERVER_STARTED_AT,
    runningUnderPm2: Boolean(targetEnv.pm_id || targetEnv.PM2_HOME),
    bridgeEnvFileConfigured: !isEffectivelyEmptyEnvValue(targetEnv.BRIDGE_ENV_FILE),
    loadedFilesCount: 0,
    loadedFileNames: [],
    loadedKeysCount: 0,
    filledEmptyKeysCount: 0,
    parseError: false,
    unparsedLinesDetected: false,
    recoveredUnparsedKeysCount: 0,
    duplicateEmptyOverwritePrevented: false,
    reloadedFromDiskCount: isCustomTarget ? 0 : diagnostics.reloadedFromDiskCount,
  };

  const stagedValues = new Map<string, string>();
  const stagedPresentKeys = new Set<string>();

  for (const envPath of existingFiles) {
    try {
      const st = fs.statSync(envPath);
      if (!result.envFileMtimeIso) {
        result.envFileMtimeIso = new Date(st.mtimeMs).toISOString();
      }
      if (currentUid !== null && result.processUidMatchesEnvOwner === null) {
        result.processUidMatchesEnvOwner = st.uid === currentUid || currentUid === 0;
      }
    } catch {
      // Ignore stat errors here; readFileSync below will report exact error
    }

    try {
      const rawContent = fs.readFileSync(envPath, 'utf8');
      result.envFileReadable = true;
      const {
        parsed,
        unparsedLinesDetected,
        recoveredUnparsedKeysCount,
        duplicateEmptyOverwritePrevented,
      } = parseEnvSafely(rawContent);
      result.loadedFilesCount += 1;
      result.loadedFileNames.push(path.basename(envPath));

      if (unparsedLinesDetected) {
        result.unparsedLinesDetected = true;
        result.recoveredUnparsedKeysCount += recoveredUnparsedKeysCount;
        console.warn(
          '[BRIDGE Env] Certaines lignes de .env n’ont pas pu être analysées normalement (vérifiez qu’aucun guillemet n’est resté ouvert dans le fichier).',
        );
      }
      if (duplicateEmptyOverwritePrevented) {
        result.duplicateEmptyOverwritePrevented = true;
      }

      for (const [key, value] of Object.entries(parsed)) {
        const cleanKey = key.trim();
        if (!cleanKey) continue;

        const valueIsNonEmpty = !isEffectivelyEmptyEnvValue(value);
        if (!valueIsNonEmpty) continue;

        stagedPresentKeys.add(cleanKey);
        // Preserve higher-priority file precedence (first file wins for non-empty values)
        if (!stagedValues.has(cleanKey)) {
          stagedValues.set(cleanKey, value);
        }
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | null)?.code;
      if (code === 'EACCES' || code === 'EPERM') {
        result.envFilePermissionError = true;
        console.warn(
          '[BRIDGE Env] Accès refusé lors de la lecture du fichier .env (vérifiez le propriétaire et les permissions chmod 600 pour l’utilisateur PM2/Node).',
        );
      } else {
        result.parseError = true;
        console.warn('[BRIDGE Env] Impossible de lire ou d’analyser le fichier .env à la racine du projet.');
      }
    }
  }

  // Atomic swap on force reload: ONLY remove old dotenv-sourced keys if at least one .env file
  // was successfully read and parsed without any read/permission error. Never wipe live process.env
  // secrets on a transient read/EACCES/missing-file window.
  const canSafelyReplaceDotenvKeys =
    result.loadedFilesCount > 0 && !result.parseError && !result.envFilePermissionError;

  if (!isCustomTarget && options?.force && canSafelyReplaceDotenvKeys) {
    for (const prevKey of Array.from(dotenvLoadedKeys)) {
      if (!stagedValues.has(prevKey)) {
        delete targetEnv[prevKey];
        dotenvLoadedKeys.delete(prevKey);
      }
    }
    envFilePresentKeys.clear();
  }

  if (!isCustomTarget && canSafelyReplaceDotenvKeys) {
    for (const k of stagedPresentKeys) {
      envFilePresentKeys.add(k);
    }
  }

  for (const [cleanKey, value] of stagedValues.entries()) {
    const existing = targetEnv[cleanKey];
    const wasLoadedFromDotenv = !isCustomTarget && dotenvLoadedKeys.has(cleanKey);
    const hasExternalNonEmpty = !wasLoadedFromDotenv && !isEffectivelyEmptyEnvValue(existing);
    if (hasExternalNonEmpty) {
      continue;
    }

    if (typeof existing === 'string' && isEffectivelyEmptyEnvValue(existing)) {
      result.filledEmptyKeysCount += 1;
    }
    targetEnv[cleanKey] = value;
    result.loadedKeysCount += 1;
    if (!isCustomTarget) {
      dotenvLoadedKeys.add(cleanKey);
    }
  }

  if (!isCustomTarget) {
    Object.assign(diagnostics, result);
    lastFileSignature = computeFilesSignature(existingFiles);
    lastSignatureCheckAt = Date.now();
    initialized = true;
  }

  return { ...result, loadedFileNames: [...result.loadedFileNames] };
}

/**
 * Lightweight, throttled check that reloads `.env` automatically if the file on disk
 * was created, modified, or had its permissions/ownership changed after process startup.
 * Never overwrites non-empty external environment variables and never logs secret values.
 */
export function syncProjectEnvIfChanged(forceCheck = false): boolean {
  if (!initialized) {
    loadProjectEnv();
    return true;
  }
  const now = Date.now();
  if (!forceCheck && now - lastSignatureCheckAt < 1500) {
    return false;
  }
  lastSignatureCheckAt = now;

  const existingFiles = resolveCandidateEnvFiles(undefined, process.env);
  const nextSignature = computeFilesSignature(existingFiles);
  if (nextSignature === lastFileSignature && !diagnostics.envFilePermissionError) {
    return false;
  }

  diagnostics.reloadedFromDiskCount += 1;
  loadProjectEnv({ force: true });
  return true;
}

export function getEnvLoadDiagnostics(): EnvLoadDiagnostics {
  if (!initialized) {
    loadProjectEnv();
  }
  return { ...diagnostics, loadedFileNames: [...diagnostics.loadedFileNames] };
}

/**
 * Returns strictly non-sensitive presence/source status for a variable name (never its value).
 */
export function getEnvVarSource(key: string, targetEnv: NodeJS.ProcessEnv = process.env): EnvValueSource {
  if (!initialized && targetEnv === process.env) {
    loadProjectEnv();
  }
  const val = targetEnv[key];
  if (isEffectivelyEmptyEnvValue(val)) {
    return 'MISSING';
  }
  if (targetEnv === process.env && dotenvLoadedKeys.has(key)) {
    return 'DOTENV_FILE';
  }
  return 'EXTERNAL_ENV';
}

/**
 * Reports strictly PRESENT or MISSING for a key in the loaded `.env` file(s) on disk (never its value).
 */
export function getEnvFileVarPresence(key: string): EnvPresenceFlag {
  if (!initialized) {
    loadProjectEnv();
  }
  return envFilePresentKeys.has(key) ? 'PRESENT' : 'MISSING';
}

/**
 * Reports strictly PRESENT or MISSING for a key in `process.env` right now (never its value).
 */
export function getProcessEnvVarPresence(key: string, targetEnv: NodeJS.ProcessEnv = process.env): EnvPresenceFlag {
  if (!initialized && targetEnv === process.env) {
    loadProjectEnv();
  }
  return isEffectivelyEmptyEnvValue(targetEnv[key]) ? 'MISSING' : 'PRESENT';
}

// Auto-execute once on module import
loadProjectEnv();
