import {
  getEnvVarSource,
  stripInvisibleEnvNoise,
  syncProjectEnvIfChanged,
  type EnvValueSource,
} from './loadEnv.ts';
import crypto from 'node:crypto';
import { validateProxyUrl } from '../services/payments/proxyFetch.ts';

// In-memory ephemeral signing secret fallback when persistent secret is not yet set in the server environment
const EPHEMERAL_OTP_SECRET = crypto.randomBytes(32).toString('hex');

export type PaymentUrlIssue =
  | 'MISSING'
  | 'INVALID_FORMAT'
  | 'HTTPS_REQUIRED'
  | 'PRIVATE_HOST_BLOCKED'
  | null;

export interface EnvChecklistItem {
  key:
    | 'NODE_ENV'
    | 'APP_URL'
    | 'BRIDGE_PAY_ENV'
    | 'BRIDGE_PAY_API_KEY'
    | 'BRIDGE_PAY_WEBHOOK_SECRET'
    | 'OTP_SECRET';
  category: 'SECURITY' | 'BRIDGE_PAY' | 'WEBHOOK' | 'OTP';
  configured: boolean;
  requiredForLive: boolean;
  description: string;
  source: string;
}

export type GatewayKeyMode = 'live' | 'test' | 'other' | 'missing';
export type BridgePayEnvMode = 'TEST' | 'LIVE';

export interface BridgePayConfig {
  env: BridgePayEnvMode;
  apiUrl: string;
  apiUrlValid: boolean;
  apiUrlIssue: PaymentUrlIssue;
  apiKey: string;
  webhookSecret: string;
  apiKeyMode: GatewayKeyMode;
  apiKeyFormatValid: boolean;
  apiKeyHasWhitespace: boolean;
  apiKeyHasNonAscii: boolean;
  keyModeMismatch: boolean;
  urlModeMismatch: boolean;
  isConfigured: boolean;
  isWebhookSecretConfigured: boolean;
  /** Optional server-only static IP proxy URL (never exposed to clients or logs). */
  proxyUrl: string;
  isProxyConfigured: boolean;
  /** Strictly true ONLY when real LIVE credentials, HTTPS endpoint, no mismatch, and webhook secret are all configured. */
  isLiveReady: boolean;
  /** Non-sensitive diagnostic codes explaining why isLiveReady is false (never contains secret values). */
  liveReadinessIssues: string[];
  /** Non-sensitive presence/source status for core payment env vars (never contains secret values). */
  envPresence: {
    BRIDGE_PAY_ENV: EnvValueSource;
    BRIDGE_PAY_API_KEY: EnvValueSource;
    BRIDGE_PAY_WEBHOOK_SECRET: EnvValueSource;
    BRIDGE_PAY_API_URL: EnvValueSource;
    aliasFallbackActive: {
      env: boolean;
      apiKey: boolean;
      webhookSecret: boolean;
      apiUrl: boolean;
    };
  };
  missingParams: string[];
  /** Email sent to the upstream gateway as customer.email so end-users never receive upstream-branded emails. */
  customerNotificationEmail: string;
  supportedCurrency: 'XAF';
  supportedChannels: Array<'MTN_MOMO' | 'ORANGE_MONEY' | 'BANK_CARD'>;
}

export interface PaymentConfig {
  isProd: boolean;
  appName: string;
  appUrl: string;
  isAppUrlConfigured: boolean;
  defaultProvider: 'bridgepay';
  apiUrl: string;
  apiKey: string;
  publicKey: string;
  secretKey: string;
  webhookSecret: string;
  isPublicKeyConfigured: boolean;
  isSecretKeyConfigured: boolean;
  publicKeyMode: GatewayKeyMode;
  secretKeyMode: GatewayKeyMode;
  keyModeMismatch: boolean;
  isPaymentUrlValid: boolean;
  paymentUrlIssue: PaymentUrlIssue;
  isLiveConfigured: boolean;
  isWebhookSecretConfigured: boolean;
  otpSecret: string;
  isOtpSecretConfigured: boolean;
  bridgePay: BridgePayConfig;
  checklist: EnvChecklistItem[];
}

function cleanEnvString(value: string | undefined): string {
  return stripInvisibleEnvNoise(value || '')
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .trim();
}

function cleanKeyValue(value: string | undefined): string {
  return cleanEnvString(value)
    .replace(/^(X-Public-Key|X-Secret-Key|X-API-Key|Api-Key|Authorization|Bearer)\s*[:=]\s*/i, '')
    .replace(/^Bearer(?:\s+|$)/i, '')
    .trim();
}

function detectKeyMode(key: string, expectedPrefix: 'pk_' | 'sk_'): GatewayKeyMode {
  if (!key) return 'missing';
  const lower = key.toLowerCase();
  if (lower.startsWith(`${expectedPrefix}live_`)) return 'live';
  if (lower.startsWith(`${expectedPrefix}test_`)) return 'test';
  return 'other';
}

export function validateExternalPaymentUrl(
  rawUrl: string,
  requireHttps: boolean,
): { valid: boolean; reason: PaymentUrlIssue } {
  const cleaned = cleanEnvString(rawUrl);
  if (!cleaned) {
    return { valid: false, reason: 'MISSING' };
  }
  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    return { valid: false, reason: 'INVALID_FORMAT' };
  }

  if (requireHttps) {
    if (parsed.protocol !== 'https:') {
      return { valid: false, reason: 'HTTPS_REQUIRED' };
    }
  } else if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, reason: 'INVALID_FORMAT' };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    return { valid: false, reason: 'PRIVATE_HOST_BLOCKED' };
  }

  return { valid: true, reason: null };
}

function detectUrlModeMismatch(env: BridgePayEnvMode, rawApiUrl: string): boolean {
  try {
    const host = new URL(rawApiUrl).hostname.toLowerCase();
    if (env === 'LIVE' && host.includes('sandbox')) return true;
    if (env === 'TEST' && host === 'api.saspay.me') return true;
    return false;
  } catch {
    return false;
  }
}

function resolveWithAliases(
  primaryKey: string,
  aliasKeys: string[],
  cleaner: (val: string | undefined) => string = cleanEnvString,
): { value: string; matchedKey: string | null; usedAlias: boolean; source: EnvValueSource } {
  const primaryVal = cleaner(process.env[primaryKey]);
  if (primaryVal) {
    return {
      value: primaryVal,
      matchedKey: primaryKey,
      usedAlias: false,
      source: getEnvVarSource(primaryKey),
    };
  }
  for (const aliasKey of aliasKeys) {
    const aliasVal = cleaner(process.env[aliasKey]);
    if (aliasVal) {
      return {
        value: aliasVal,
        matchedKey: aliasKey,
        usedAlias: true,
        source: getEnvVarSource(aliasKey),
      };
    }
  }
  return {
    value: '',
    matchedKey: null,
    usedAlias: false,
    source: 'MISSING',
  };
}

function resolveBridgePayConfig(isProd: boolean): BridgePayConfig {
  const apiKeyRes = resolveWithAliases(
    'BRIDGE_PAY_API_KEY',
    ['BRIDGE_PAY_SECRET_KEY', 'SASPAY_API_KEY', 'SASPAY_SECRET_KEY'],
    cleanKeyValue,
  );
  const apiKey = apiKeyRes.value;
  const apiKeyMode = detectKeyMode(apiKey, 'sk_');

  const envRes = resolveWithAliases('BRIDGE_PAY_ENV', ['SASPAY_ENV']);
  const rawEnv = envRes.value.toUpperCase();
  const env: BridgePayEnvMode =
    rawEnv === 'LIVE' || rawEnv === 'PRODUCTION' || rawEnv === 'PROD'
      ? 'LIVE'
      : rawEnv === 'TEST' || rawEnv === 'SANDBOX' || rawEnv === 'DEV' || rawEnv === 'DEVELOPMENT'
        ? 'TEST'
        : apiKeyMode === 'live'
          ? 'LIVE'
          : 'TEST';

  // Server-only default upstream gateway endpoints (overridable via BRIDGE_PAY_API_URL).
  // Never exposed to client bundles, API responses, or user-facing error messages.
  const defaultBaseUrl =
    env === 'LIVE'
      ? 'https://api.saspay.me/api/v1'
      : 'https://sandbox-api.saspay.me/api/v1';

  const apiUrlRes = resolveWithAliases('BRIDGE_PAY_API_URL', ['SASPAY_API_URL']);
  const rawApiUrl = apiUrlRes.value || defaultBaseUrl;
  const urlCheck = validateExternalPaymentUrl(rawApiUrl, isProd || rawApiUrl.startsWith('https://'));
  const urlModeMismatch = urlCheck.valid ? detectUrlModeMismatch(env, rawApiUrl) : false;

  const webhookRes = resolveWithAliases('BRIDGE_PAY_WEBHOOK_SECRET', ['SASPAY_WEBHOOK_SECRET']);
  const webhookSecret = webhookRes.value;

  const keyModeMismatch =
    (env === 'TEST' && apiKeyMode === 'live') || (env === 'LIVE' && apiKeyMode === 'test');

  const missingParams: string[] = [];
  if (!apiKey) {
    missingParams.push('BRIDGE_PAY_API_KEY');
  }
  if (!webhookSecret) {
    missingParams.push('BRIDGE_PAY_WEBHOOK_SECRET');
  }

  const rawProxyUrl = cleanEnvString(process.env.BRIDGE_PAY_PROXY_URL);
  const proxyCheck = validateProxyUrl(rawProxyUrl);
  const proxyUrl = proxyCheck.valid ? rawProxyUrl : '';
  const isProxyConfigured = Boolean(proxyUrl);

  const apiKeyHasWhitespace = /\s/.test(apiKey);
  const apiKeyHasNonAscii = /[^\x21-\x7E]/.test(apiKey);
  const apiKeyLooksMasked = apiKey.includes('*') || apiKey.includes('...') || apiKey.includes('…');
  const apiKeyFormatValid =
    Boolean(apiKey) && !apiKeyHasWhitespace && !apiKeyHasNonAscii && !apiKeyLooksMasked;

  const isConfigured = urlCheck.valid && !keyModeMismatch && Boolean(apiKey) && apiKeyFormatValid;
  const isWebhookSecretConfigured = Boolean(webhookSecret);

  const liveReadinessIssues: string[] = [];
  if (env !== 'LIVE') {
    liveReadinessIssues.push('ENV_NOT_LIVE');
  }
  if (!apiKey) {
    liveReadinessIssues.push('API_KEY_MISSING');
  } else if (!apiKeyFormatValid) {
    liveReadinessIssues.push('API_KEY_INVALID_CHARS');
  } else if (keyModeMismatch) {
    liveReadinessIssues.push('KEY_MODE_MISMATCH');
  } else if (env === 'LIVE' && apiKeyMode !== 'live') {
    liveReadinessIssues.push('API_KEY_PREFIX_UNRECOGNIZED');
  }
  if (!isWebhookSecretConfigured) {
    liveReadinessIssues.push('WEBHOOK_SECRET_MISSING');
  }
  if (!urlCheck.valid) {
    liveReadinessIssues.push(urlCheck.reason === 'HTTPS_REQUIRED' ? 'HTTPS_REQUIRED' : 'INVALID_API_URL');
  } else if (!rawApiUrl.startsWith('https://')) {
    liveReadinessIssues.push('HTTPS_REQUIRED');
  }
  if (urlModeMismatch) {
    liveReadinessIssues.push(env === 'LIVE' ? 'SANDBOX_URL_IN_LIVE' : 'LIVE_URL_IN_TEST');
  }

  const isLiveReady =
    env === 'LIVE' &&
    isConfigured &&
    apiKeyFormatValid &&
    urlCheck.valid &&
    rawApiUrl.startsWith('https://') &&
    !urlModeMismatch &&
    apiKeyMode === 'live' &&
    !keyModeMismatch &&
    isWebhookSecretConfigured;

  return {
    env,
    apiUrl: rawApiUrl.replace(/\/+$/, ''),
    apiUrlValid: urlCheck.valid,
    apiUrlIssue: urlCheck.reason,
    apiKey,
    webhookSecret,
    apiKeyMode,
    apiKeyFormatValid,
    apiKeyHasWhitespace,
    apiKeyHasNonAscii,
    keyModeMismatch,
    urlModeMismatch,
    isConfigured,
    isWebhookSecretConfigured,
    proxyUrl,
    isProxyConfigured,
    isLiveReady,
    liveReadinessIssues,
    envPresence: {
      BRIDGE_PAY_ENV: envRes.source,
      BRIDGE_PAY_API_KEY: apiKeyRes.source,
      BRIDGE_PAY_WEBHOOK_SECRET: webhookRes.source,
      BRIDGE_PAY_API_URL: apiUrlRes.source,
      aliasFallbackActive: {
        env: envRes.usedAlias,
        apiKey: apiKeyRes.usedAlias,
        webhookSecret: webhookRes.usedAlias,
        apiUrl: apiUrlRes.usedAlias,
      },
    },
    missingParams,
    customerNotificationEmail:
      resolveWithAliases('BRIDGE_PAY_CUSTOMER_EMAIL', ['SASPAY_CUSTOMER_EMAIL', 'EMAIL_SUPPORT']).value ||
      'entcheuaugustin@gmail.com',
    supportedCurrency: 'XAF',
    supportedChannels: ['MTN_MOMO', 'ORANGE_MONEY', 'BANK_CARD'],
  };
}

export function getPaymentConfig(): PaymentConfig {
  syncProjectEnvIfChanged();
  const isProd = process.env.NODE_ENV === 'production';
  const rawAppUrl = cleanEnvString(process.env.APP_URL);
  const appUrl = rawAppUrl || 'http://localhost:3000';
  const rawOtpSecret =
    cleanEnvString(process.env.OTP_SECRET) || cleanEnvString(process.env.OTP_HMAC_SECRET);
  const isAppUrlConfigured = Boolean(rawAppUrl && rawAppUrl.startsWith('https://'));
  const isOtpSecretConfigured = Boolean(rawOtpSecret);

  const bridgePay = resolveBridgePayConfig(isProd);

  const checklist: EnvChecklistItem[] = [
    {
      key: 'BRIDGE_PAY_ENV',
      category: 'BRIDGE_PAY',
      configured: true,
      requiredForLive: false,
      description: `Mode BRIDGE PAY actif : ${bridgePay.env} (${bridgePay.env === 'TEST' ? 'Sandbox' : 'Production'}).`,
      source: 'Variable serveur : TEST ou LIVE (Production).',
    },
    {
      key: 'BRIDGE_PAY_API_KEY',
      category: 'BRIDGE_PAY',
      configured: Boolean(bridgePay.apiKey),
      requiredForLive: true,
      description: 'Clé API secrète BRIDGE PAY conservée exclusivement côté serveur.',
      source: 'Variables d’environnement serveur (secrets).',
    },
    {
      key: 'BRIDGE_PAY_WEBHOOK_SECRET',
      category: 'BRIDGE_PAY',
      configured: bridgePay.isWebhookSecretConfigured,
      requiredForLive: true,
      description: 'Secret de signature HMAC-SHA256 utilisé pour vérifier les confirmations serveur sur /webhooks/bridgepay.',
      source: 'Variables d’environnement serveur (secrets).',
    },
    {
      key: 'APP_URL',
      category: 'SECURITY',
      configured: isAppUrlConfigured,
      requiredForLive: true,
      description: 'URL publique HTTPS utilisée pour les redirections de retour et les webhooks (/webhooks/bridgepay).',
      source: 'URL publique de déploiement BRIDGE.',
    },
    {
      key: 'NODE_ENV',
      category: 'SECURITY',
      configured: isProd,
      requiredForLive: true,
      description: 'Active le mode production (fichiers compilés, redirection HTTPS et en-têtes stricts).',
      source: 'Variable système serveur : production.',
    },
  ];

  return {
    isProd,
    appName: 'BRIDGE',
    appUrl,
    isAppUrlConfigured,
    defaultProvider: 'bridgepay',
    apiUrl: '',
    apiKey: '',
    publicKey: '',
    secretKey: '',
    webhookSecret: bridgePay.webhookSecret,
    isPublicKeyConfigured: false,
    isSecretKeyConfigured: Boolean(bridgePay.apiKey),
    publicKeyMode: 'missing',
    secretKeyMode: bridgePay.apiKeyMode,
    keyModeMismatch: bridgePay.keyModeMismatch,
    isPaymentUrlValid: bridgePay.apiUrlValid,
    paymentUrlIssue: bridgePay.apiUrlIssue,
    isLiveConfigured: bridgePay.isLiveReady,
    isWebhookSecretConfigured: bridgePay.isWebhookSecretConfigured,
    otpSecret: rawOtpSecret || EPHEMERAL_OTP_SECRET,
    isOtpSecretConfigured,
    bridgePay,
    checklist,
  };
}
