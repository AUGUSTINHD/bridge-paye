import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import {
  getEnvFileVarPresence,
  getEnvLoadDiagnostics,
  getProcessEnvVarPresence,
  syncProjectEnvIfChanged,
} from '../config/loadEnv.ts';
import { getPaymentConfig } from '../config/payment.ts';
import {
  adminDb,
  getFirebaseAdminStatus,
  isAdminDbConfigured,
  isFirebaseCredentialError,
  requireAdmin,
  requireAuth,
  rateLimit,
  type AuthRequest,
} from '../middleware/auth.ts';
import { renderEmailTemplate, renderWelcomeEmail, type EmailTemplateKey } from '../services/email/EmailTemplateService.ts';
import { emailDispatchService } from '../services/email/EmailDispatchService.ts';
import { otpService, type OtpPurpose } from '../services/otp/OtpService.ts';
import {
  paymentService,
  type DepositSessionRecord,
  type PayoutSessionRecord,
} from '../services/payments/PaymentService.ts';
import { BridgePayProvider, verifyBridgePayWebhookPayload } from '../services/payments/BridgePayProvider.ts';
import { ProviderGatewayError, sanitizeBridgeErrorMessage } from '../services/payments/PaymentProviderInterface.ts';
import { detectOutboundIp } from '../services/payments/proxyFetch.ts';
import { providerManager } from '../services/payments/ProviderManager.ts';
import { evaluateTransactionRisk } from '../services/risk/RiskScoringService.ts';
import { telegramBotService, type TelegramEventType } from '../services/telegram/TelegramBotService.ts';
import { telegramDirectoryStore } from '../services/telegram/TelegramDirectoryStore.ts';
import {
  calculateDepositBreakdown,
  calculateWithdrawalBreakdown,
  validateMinimumFcfaAmount,
} from '../../src/lib/fees.ts';
import { getCountryByCode } from '../../src/lib/fx.ts';
import { exchangeRateService } from '../services/fx/ExchangeRateService.ts';
import { authDirectoryService } from '../services/auth/AuthDirectoryService.ts';
import type { CorridorConfig, SystemSettings, UserProfile } from '../../src/types/brige.ts';

export interface RawBodyRequest extends Request {
  rawBody?: string;
}

export const apiRouter = Router();
export const webhookRouter = Router();

export interface PublicLinkValidationResult {
  valid: boolean;
  error?: string;
  unitAmount?: number;
  totalAmount?: number;
  currency?: string;
}

export function validatePaymentLinkForCheckout(
  link: Record<string, unknown> | null | undefined,
  requestedAmount: number,
  quantity: number,
  nowMs = Date.now(),
): PublicLinkValidationResult {
  if (!link) {
    return { valid: false, error: 'Lien de paiement BRIDGE introuvable.' };
  }
  const status = String(link.status || 'INACTIVE').toUpperCase();
  if (status !== 'ACTIVE') {
    return {
      valid: false,
      error:
        status === 'COMPLETED'
          ? 'Ce lien de paiement à usage unique a déjà été réglé.'
          : status === 'EXPIRED'
            ? 'Ce lien de paiement a expiré.'
            : 'Ce lien de paiement n’est plus actif.',
    };
  }
  if (link.expiresAt) {
    const expMs = new Date(String(link.expiresAt)).getTime();
    if (Number.isFinite(expMs) && expMs <= nowMs) {
      return { valid: false, error: 'Ce lien de paiement a expiré.' };
    }
  }
  const usageType = String(link.usageType || 'MULTIPLE').toUpperCase();
  const paymentsCount = Number(link.paymentsCount || 0);
  if (usageType === 'SINGLE' && paymentsCount > 0) {
    return { valid: false, error: 'Ce lien de paiement à usage unique a déjà été utilisé.' };
  }
  const qty = Math.max(1, Math.min(100, Math.floor(Number(quantity) || 1)));
  const amountType = String(link.amountMode || link.amountType || 'FLEXIBLE').toUpperCase();
  const currency = String(link.currency || 'XAF').toUpperCase();
  const fixedAmount = Number(link.amount ?? link.fixedAmount ?? 0);

  let unitAmount = Number(requestedAmount);
  if (amountType === 'FIXED') {
    if (!Number.isFinite(fixedAmount) || fixedAmount <= 0) {
      return { valid: false, error: 'Montant du lien de paiement invalide.' };
    }
    unitAmount = fixedAmount;
  } else if (!Number.isFinite(unitAmount) || unitAmount < 100 || unitAmount > 100_000_000) {
    return { valid: false, error: 'Veuillez saisir un montant valide (minimum 100 XAF).' };
  }

  return {
    valid: true,
    unitAmount: Math.round(unitAmount * 100) / 100,
    totalAmount: Math.round(unitAmount * qty * 100) / 100,
    currency,
  };
}

const RBAC_MATRIX = [
  {
    role: 'SUPER_ADMIN',
    label: 'Super Administrateur',
    permissions: ['ALL_ACCESS', 'MANAGE_ADMINS', 'MANAGE_PROVIDERS', 'MANAGE_COUNTRIES', 'MANAGE_DEBTS', 'REVIEW_KYC', 'VIEW_AUDIT_LOGS', 'RISK_OVERRIDE'],
  },
  {
    role: 'FINANCE',
    label: 'Finance & Trésorerie',
    permissions: ['VIEW_FINANCES', 'APPROVE_WITHDRAWALS', 'ISSUE_REFUNDS', 'MANAGE_DEBTS', 'MANAGE_FEES', 'EXPORT_LEDGER'],
  },
  {
    role: 'KYC',
    label: 'Conformité & KYC',
    permissions: ['VIEW_USERS', 'REVIEW_KYC', 'REQUEST_KYC_INFO', 'UPDATE_KYC_LIMITS'],
  },
  {
    role: 'SUPPORT',
    label: 'Support Client',
    permissions: ['VIEW_USERS', 'VIEW_TRANSACTIONS', 'REPLY_TICKETS', 'CLOSE_TICKETS'],
  },
  {
    role: 'RISK_SECURITY',
    label: 'Risques & Sécurité',
    permissions: ['VIEW_SECURITY_CENTER', 'FREEZE_ACCOUNTS', 'BLOCK_TRANSACTIONS', 'MANAGE_FRAUD_CASES', 'VIEW_AUDIT_LOGS'],
  },
  {
    role: 'ANALYST',
    label: 'Analyste Financier',
    permissions: ['VIEW_DASHBOARD', 'VIEW_REPORTS', 'VIEW_PAYMENT_LINKS_STATS', 'READ_ONLY_TRANSACTIONS'],
  },
];

apiRouter.get('/health', (_req: Request, res: Response) => {
  const cfg = getPaymentConfig();
  const fb = getFirebaseAdminStatus();
  res.json({
    ok: true,
    service: cfg.appName,
    environment: cfg.isProd ? 'production' : 'development',
    defaultProvider: 'bridgepay',
    paymentMode: cfg.bridgePay.isLiveReady ? 'LIVE' : cfg.bridgePay.env,
    liveReady: cfg.bridgePay.isLiveReady,
    firebaseAdmin: {
      mode: fb.mode,
      credentialsReady: fb.credentialsReady,
      firestoreVerified: fb.firestoreVerified,
      projectId: fb.projectId,
      databaseId: fb.databaseId,
      envPresence: fb.envPresence,
    },
    timestamp: new Date().toISOString(),
  });
});

function isStalePreviewOrigin(origin: string): boolean {
  try {
    const h = new URL(origin).hostname.toLowerCase();
    return h.endsWith('.run.app') || h.endsWith('.ai.studio') || h.endsWith('.aistudio.google.com');
  } catch {
    return false;
  }
}

function resolveTrustedReturnOrigin(req: Request): string | undefined {
  const cfg = getPaymentConfig();
  if (cfg.isAppUrlConfigured && !(cfg.isProd && isStalePreviewOrigin(cfg.appUrl))) {
    return cfg.appUrl.replace(/\/+$/, '');
  }
  const trusted = new Set<string>(['https://bridge-paye.com', 'https://www.bridge-paye.com']);
  for (const item of (process.env.CORS_ALLOWED_ORIGINS || '').split(',')) {
    const cleaned = item.trim().replace(/\/+$/, '');
    if (!cleaned) continue;
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol === 'https:') trusted.add(parsed.origin.toLowerCase());
    } catch {
      // Ignore malformed origin
    }
  }
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim().toLowerCase();
  const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
  const host = rawHost.replace(/:(443|80)$/, '');
  if (host && (proto === 'https' || (!cfg.isProd && proto === 'http'))) {
    const candidate = `${proto}://${host}`;
    if (trusted.has(candidate) || !cfg.isProd) {
      return candidate;
    }
  }
  return cfg.isProd ? 'https://bridge-paye.com' : undefined;
}

apiRouter.get('/providers/status', (req: Request, res: Response) => {
  syncProjectEnvIfChanged(true);
  const cfg = getPaymentConfig();
  const envDiag = getEnvLoadDiagnostics();
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
  const trustedOrigin = resolveTrustedReturnOrigin(req);
  const baseOrigin =
    trustedOrigin ||
    (cfg.isAppUrlConfigured && !(cfg.isProd && isStalePreviewOrigin(cfg.appUrl))
      ? cfg.appUrl.replace(/\/+$/, '')
      : host
        ? `${proto}://${host}`
        : cfg.isProd
          ? 'https://bridge-paye.com'
          : cfg.appUrl.replace(/\/+$/, ''));

  res.json({
    providers: providerManager.listProviders(),
    defaultProvider: 'bridgepay',
    environment: cfg.isProd ? 'production' : 'development',
    isProd: cfg.isProd,
    isAppUrlConfigured: cfg.isAppUrlConfigured,
    keyModeMismatch: cfg.bridgePay.keyModeMismatch,
    urlModeMismatch: cfg.bridgePay.urlModeMismatch,
    isPaymentUrlValid: cfg.bridgePay.apiUrlValid,
    paymentUrlIssue: cfg.bridgePay.apiUrlIssue,
    isLiveConfigured: cfg.bridgePay.isLiveReady,
    isWebhookSecretConfigured: cfg.bridgePay.isWebhookSecretConfigured,
    isOtpSecretConfigured: cfg.isOtpSecretConfigured,
    envDiagnostics: {
      envFileFound: envDiag.envFileFound,
      envFileReadable: envDiag.envFileReadable,
      envFilePermissionError: envDiag.envFilePermissionError,
      processUidMatchesEnvOwner: envDiag.processUidMatchesEnvOwner,
      envFileMtimeIso: envDiag.envFileMtimeIso,
      serverStartedAt: envDiag.serverStartedAt,
      runningUnderPm2: envDiag.runningUnderPm2,
      bridgeEnvFileConfigured: envDiag.bridgeEnvFileConfigured,
      loadedFilesCount: envDiag.loadedFilesCount,
      loadedFileNames: envDiag.loadedFileNames,
      cwdMatchesProjectRoot: envDiag.cwdMatchesProjectRoot,
      parseError: envDiag.parseError,
      unparsedLinesDetected: envDiag.unparsedLinesDetected,
      recoveredUnparsedKeysCount: envDiag.recoveredUnparsedKeysCount,
      duplicateEmptyOverwritePrevented: envDiag.duplicateEmptyOverwritePrevented,
      reloadedFromDiskCount: envDiag.reloadedFromDiskCount,
      variables: {
        NODE_ENV: cfg.isProd ? 'PRESENT' : process.env.NODE_ENV ? 'PRESENT' : 'MISSING',
        APP_URL: cfg.isAppUrlConfigured ? 'PRESENT' : 'MISSING',
        BRIDGE_PAY_ENV: cfg.bridgePay.envPresence.BRIDGE_PAY_ENV === 'MISSING' ? 'MISSING' : 'PRESENT',
        BRIDGE_PAY_API_KEY: cfg.bridgePay.envPresence.BRIDGE_PAY_API_KEY === 'MISSING' ? 'MISSING' : 'PRESENT',
        BRIDGE_PAY_WEBHOOK_SECRET:
          cfg.bridgePay.envPresence.BRIDGE_PAY_WEBHOOK_SECRET === 'MISSING' ? 'MISSING' : 'PRESENT',
        BRIDGE_PAY_API_URL: cfg.bridgePay.envPresence.BRIDGE_PAY_API_URL === 'MISSING' ? 'MISSING' : 'PRESENT',
        OTP_SECRET: cfg.isOtpSecretConfigured ? 'PRESENT' : 'MISSING',
      },
      envFileVariables: {
        APP_URL: getEnvFileVarPresence('APP_URL'),
        BRIDGE_PAY_ENV: getEnvFileVarPresence('BRIDGE_PAY_ENV'),
        BRIDGE_PAY_API_KEY: getEnvFileVarPresence('BRIDGE_PAY_API_KEY'),
        BRIDGE_PAY_WEBHOOK_SECRET: getEnvFileVarPresence('BRIDGE_PAY_WEBHOOK_SECRET'),
        BRIDGE_PAY_API_URL: getEnvFileVarPresence('BRIDGE_PAY_API_URL'),
      },
      processEnvVariables: {
        BRIDGE_PAY_ENV: getProcessEnvVarPresence('BRIDGE_PAY_ENV'),
        BRIDGE_PAY_API_KEY: getProcessEnvVarPresence('BRIDGE_PAY_API_KEY'),
        BRIDGE_PAY_WEBHOOK_SECRET: getProcessEnvVarPresence('BRIDGE_PAY_WEBHOOK_SECRET'),
      },
      sources: {
        BRIDGE_PAY_ENV: cfg.bridgePay.envPresence.BRIDGE_PAY_ENV,
        BRIDGE_PAY_API_KEY: cfg.bridgePay.envPresence.BRIDGE_PAY_API_KEY,
        BRIDGE_PAY_WEBHOOK_SECRET: cfg.bridgePay.envPresence.BRIDGE_PAY_WEBHOOK_SECRET,
      },
      aliasFallbackActive: cfg.bridgePay.envPresence.aliasFallbackActive,
    },
    bridgePay: {
      env: cfg.bridgePay.env,
      configured: cfg.bridgePay.isConfigured,
      liveReady: cfg.bridgePay.isLiveReady,
      apiKeyMode: cfg.bridgePay.apiKeyMode,
      apiKeyFormatValid: cfg.bridgePay.apiKeyFormatValid,
      apiKeyHasWhitespace: cfg.bridgePay.apiKeyHasWhitespace,
      apiKeyHasNonAscii: cfg.bridgePay.apiKeyHasNonAscii,
      keyModeMismatch: cfg.bridgePay.keyModeMismatch,
      urlModeMismatch: cfg.bridgePay.urlModeMismatch,
      apiUrlSource:
        cfg.bridgePay.envPresence.BRIDGE_PAY_API_URL !== 'MISSING'
          ? 'CUSTOM_ENV'
          : cfg.bridgePay.env === 'LIVE'
            ? 'DEFAULT_LIVE'
            : 'DEFAULT_TEST',
      webhookSecretConfigured: cfg.bridgePay.isWebhookSecretConfigured,
      proxyConfigured: cfg.bridgePay.isProxyConfigured,
      missingParams: cfg.bridgePay.missingParams,
      liveReadinessIssues: cfg.bridgePay.liveReadinessIssues,
      supportedCurrency: cfg.bridgePay.supportedCurrency,
      supportedChannels: cfg.bridgePay.supportedChannels,
      webhookUrlHint: `${baseOrigin}/webhooks/bridgepay`,
    },
    checklist: cfg.checklist,
  });
});

apiRouter.get('/fx/rates', rateLimit(60_000, 60, 'fx_rates'), async (_req: Request, res: Response) => {
  try {
    const snapshot = await exchangeRateService.ensureFreshRates(false);
    res.json({
      base: snapshot.base,
      rates: snapshot.rates,
      source: snapshot.source,
      isLive: snapshot.isLive,
      stale: snapshot.stale,
      lastUpdatedAt: snapshot.lastUpdatedAt,
      nextRefreshAt: snapshot.nextRefreshAt,
      supportedCurrencies: snapshot.supportedCurrencies,
    });
  } catch (err) {
    res.status(503).json({
      error: err instanceof Error ? err.message : 'Service de taux de change temporairement indisponible.',
    });
  }
});

apiRouter.post('/fx/quote', rateLimit(60_000, 60, 'fx_quote'), async (req: Request, res: Response) => {
  try {
    const {
      amount,
      fromCountry,
      toCountry,
      fromCurrency,
      toCurrency,
      feePercent,
      fixedFee,
      corridorId,
    } = req.body || {};

    const numAmount = Number(amount);
    if (!Number.isFinite(numAmount) || numAmount < 0 || numAmount > 1_000_000_000) {
      res.status(400).json({ error: 'Montant invalide pour le calcul de conversion.' });
      return;
    }

    const srcCountry = getCountryByCode(typeof fromCountry === 'string' ? fromCountry : 'CM');
    const dstCountry = getCountryByCode(typeof toCountry === 'string' ? toCountry : srcCountry.code);
    const resolvedFromCurr =
      typeof fromCurrency === 'string' && /^[A-Z]{3}$/.test(fromCurrency.trim().toUpperCase())
        ? fromCurrency.trim().toUpperCase()
        : srcCountry.currencyCode;
    const resolvedToCurr =
      typeof toCurrency === 'string' && /^[A-Z]{3}$/.test(toCurrency.trim().toUpperCase())
        ? toCurrency.trim().toUpperCase()
        : dstCountry.currencyCode;

    let corridor: CorridorConfig | null = null;
    if (isAdminDbConfigured()) {
      try {
        const lookupId =
          typeof corridorId === 'string' && corridorId.trim()
            ? corridorId.trim()
            : `${srcCountry.code}_${dstCountry.code}`;
        const snap = await adminDb.collection('corridors').doc(lookupId).get();
        if (snap.exists) {
          corridor = snap.data() as CorridorConfig;
        }
      } catch {
        // Non-blocking fallback to live FX rates
      }
    }

    const quote = await exchangeRateService.quoteTransfer({
      amount: numAmount,
      fromCountry: srcCountry.code,
      toCountry: dstCountry.code,
      fromCurrency: resolvedFromCurr,
      toCurrency: resolvedToCurr,
      feePercent: typeof feePercent === 'number' && Number.isFinite(feePercent) ? feePercent : 0,
      fixedFee: typeof fixedFee === 'number' && Number.isFinite(fixedFee) ? fixedFee : 0,
      corridor,
    });

    res.json(quote);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Impossible de calculer la conversion pour cette paire.',
    });
  }
});

apiRouter.get('/admin/fx-status', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const snapshot = await exchangeRateService.ensureFreshRates(false);
    res.json(snapshot);
  } catch (err) {
    res.status(503).json({
      error: err instanceof Error ? err.message : 'Impossible de lire le statut FX.',
    });
  }
});

apiRouter.post('/admin/fx/refresh', requireAuth, requireAdmin, rateLimit(60_000, 10, 'admin_fx_refresh'), async (_req: AuthRequest, res: Response) => {
  try {
    const snapshot = await exchangeRateService.ensureFreshRates(true);
    res.json(snapshot);
  } catch (err) {
    res.status(503).json({
      error: err instanceof Error ? err.message : 'Échec de l’actualisation des taux FX.',
    });
  }
});

apiRouter.post('/auth/check-availability', rateLimit(60_000, 20, 'auth_check_avail'), async (req: Request, res: Response) => {
  try {
    const { email, phone, country } = req.body || {};
    const result = await authDirectoryService.checkAvailability({
      email: typeof email === 'string' ? email : '',
      phone: typeof phone === 'string' ? phone : '',
      country: typeof country === 'string' ? country : 'CM',
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({
      valid: false,
      error: err instanceof Error ? err.message : 'Impossible de vérifier la disponibilité du compte.',
    });
  }
});

apiRouter.post('/auth/resolve-identifier', rateLimit(60_000, 25, 'auth_resolve_id'), async (req: Request, res: Response) => {
  try {
    const { identifier, countryHint } = req.body || {};
    if (typeof identifier !== 'string' || identifier.trim().length < 3) {
      res.status(400).json({ error: 'Veuillez saisir votre adresse e-mail ou numéro de téléphone.' });
      return;
    }
    const resolved = await authDirectoryService.resolveIdentifier(
      identifier,
      typeof countryHint === 'string' ? countryHint : 'CM',
    );
    res.json(resolved);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Impossible de vérifier l’identifiant de connexion.',
    });
  }
});

apiRouter.post('/auth/sync-directory', requireAuth, rateLimit(60_000, 20, 'auth_sync_dir'), async (req: AuthRequest, res: Response) => {
  const { phone, country } = req.body || {};
  if (req.user?.uid && req.user?.email) {
    authDirectoryService.rememberUser({
      uid: req.user.uid,
      email: req.user.email,
      phone: typeof phone === 'string' ? phone : undefined,
      country: typeof country === 'string' ? country : 'CM',
      updatedAt: new Date().toISOString(),
    });
  }
  res.json({ ok: true });
});

apiRouter.post('/otp/send', rateLimit(60_000, 10), (req: Request, res: Response) => {
  const { target, channel, purpose } = req.body || {};
  if (typeof target !== 'string' || target.trim().length < 3) {
    res.status(400).json({ error: 'Destinataire OTP invalide.' });
    return;
  }
  const safeChannel = channel === 'SMS' ? 'SMS' : 'EMAIL';
  const allowedPurposes: OtpPurpose[] = [
    'REGISTER',
    'LOGIN',
    'TRANSFER',
    'WITHDRAWAL',
    'PHONE_CHANGE',
    'EMAIL_CHANGE',
    'PASSWORD_RESET',
  ];
  const safePurpose: OtpPurpose = allowedPurposes.includes(purpose) ? purpose : 'LOGIN';

  const result = otpService.issueChallenge({
    target,
    channel: safeChannel,
    purpose: safePurpose,
  });
  res.json(result);
});

apiRouter.post('/otp/verify', rateLimit(60_000, 15), (req: Request, res: Response) => {
  const { challengeId, code } = req.body || {};
  if (typeof challengeId !== 'string' || typeof code !== 'string') {
    res.status(400).json({ error: 'Identifiant de vérification et code requis.' });
    return;
  }
  const result = otpService.verifyChallenge(challengeId, code);
  if (!result.valid) {
    res.status(400).json({ valid: false, error: result.reason });
    return;
  }
  res.json(result);
});

apiRouter.post('/risk/evaluate', requireAuth, (req: AuthRequest, res: Response) => {
  const { amountUsdEquivalent, kycLevel, operationType, countryChangedRecently, recentAttemptsCount, isNewDevice } = req.body || {};
  const amount = Number(amountUsdEquivalent);
  if (!Number.isFinite(amount) || amount <= 0) {
    res.status(400).json({ error: 'Montant invalide pour l’évaluation du risque.' });
    return;
  }
  const evaluation = evaluateTransactionRisk({
    amountUsdEquivalent: amount,
    kycLevel: Number(kycLevel) || 0,
    operationType: operationType || 'TRANSFER',
    countryChangedRecently: Boolean(countryChangedRecently),
    recentAttemptsCount: Number(recentAttemptsCount) || 0,
    isNewDevice: Boolean(isNewDevice),
  });
  if (evaluation.score >= 70 || evaluation.requiresManualReview || evaluation.level === 'CRITICAL') {
    void telegramBotService
      .notify({
        type: 'RISK_ALERT',
        title: `Alerte risque (${evaluation.level})`,
        userId: req.user?.uid,
        userEmail: req.user?.email,
        userName: req.user?.name,
        amount,
        currency: 'USD',
        riskScore: evaluation.score,
        method: String(operationType || 'TRANSFER'),
        details: evaluation.triggeredRules.join(', ') || 'Vérification manuelle recommandée',
      })
      .catch(() => {});
  }
  res.json(evaluation);
});

apiRouter.post('/payments/initiate', requireAuth, rateLimit(60_000, 20), async (req: AuthRequest, res: Response) => {
  try {
    const { reference, idempotencyKey, amount, currency, method, description, customerPhone } = req.body || {};
    const numAmount = Number(amount);
    const cleanRef = typeof reference === 'string' ? reference.trim() : '';
    const cleanIdem = typeof idempotencyKey === 'string' ? idempotencyKey.trim() : '';
    const cleanCurrency = typeof currency === 'string' && /^[A-Z]{3,8}$/.test(currency.trim()) ? currency.trim() : 'XAF';
    const cleanMethod = String(method || 'MTN_MOMO').slice(0, 64);
    if (
      cleanRef.length < 3 ||
      cleanRef.length > 64 ||
      cleanIdem.length < 6 ||
      cleanIdem.length > 128 ||
      !Number.isFinite(numAmount) ||
      numAmount <= 0 ||
      numAmount > 100_000_000
    ) {
      res.status(400).json({ error: 'Paramètres de paiement invalides.' });
      return;
    }

    let settingsData: SystemSettings | null = null;
    let userData: UserProfile | null = null;
    if (isAdminDbConfigured() && req.user?.uid) {
      try {
        const [settingsSnap, userSnap] = await Promise.all([
          adminDb.collection('system_settings').doc('global').get(),
          adminDb.collection('users').doc(req.user.uid).get(),
        ]);
        if (settingsSnap.exists) settingsData = settingsSnap.data() as SystemSettings;
        if (userSnap.exists) userData = userSnap.data() as UserProfile;
      } catch {
        // Non-blocking: continue with default policy checks
      }
    }

    const minCheck = validateMinimumFcfaAmount(numAmount, cleanCurrency, 'DEPOSIT', settingsData);
    if (!minCheck.valid) {
      res.status(400).json({ error: minCheck.error || 'Le montant minimum de dépôt est de 500 FCFA.' });
      return;
    }

    const depositCalc = calculateDepositBreakdown(numAmount, cleanMethod, userData, settingsData, 0);
    const safeIdem = cleanIdem.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    const firestoreTxId = `tx_dep_${safeIdem}`;

    const reqOrigin = resolveTrustedReturnOrigin(req);

    const result = await paymentService.initiate(
      'bridgepay',
      {
        reference: cleanRef,
        idempotencyKey: cleanIdem,
        amount: Math.round(numAmount * 100) / 100,
        currency: cleanCurrency,
        method: cleanMethod,
        customerEmail: req.user?.email || '',
        customerPhone: typeof customerPhone === 'string' ? customerPhone.trim().slice(0, 32) : undefined,
        customerName: req.user?.name || req.user?.email || 'Client BRIDGE',
        description: String(description || 'Dépôt BRIDGE').slice(0, 200),
        callbackUrl: reqOrigin,
      },
      req.user?.uid,
      {
        firestoreTxId,
        bridgeFee: depositCalc.bridgeFee,
        providerFee: depositCalc.providerFee,
        commissionRate: depositCalc.feePercent,
        commissionSource: depositCalc.source,
        treasuryUid: settingsData?.adminTreasuryUid,
      },
    );

    void telegramBotService
      .notify({
        type: 'DEPOSIT_INITIATED',
        title: 'Dépôt initié',
        userId: req.user?.uid,
        userEmail: req.user?.email,
        userName: req.user?.name,
        reference: result.providerReference || cleanRef,
        amount: Math.round(numAmount * 100) / 100,
        currency: cleanCurrency,
        method: cleanMethod,
        status: result.status,
      })
      .catch(() => {});

    res.json({
      ...result,
      provider: 'bridgepay',
      idempotencyKey: cleanIdem,
      firestoreTxId,
      bridgeFee: depositCalc.bridgeFee,
      providerFee: depositCalc.providerFee,
      netAfterFee: depositCalc.netAfterFee,
      minDepositAmount: minCheck.minAmount,
      message: sanitizeBridgeErrorMessage(result.message, 'Paiement initié via BRIDGE PAY.'),
    });
  } catch (error) {
    if (error instanceof ProviderGatewayError) {
      console.warn('Payment gateway notice:', error.diagnosticCode || error.httpStatus);
      res.status(error.httpStatus).json({
        error: sanitizeBridgeErrorMessage(error.message),
        ...(error.diagnosticCode ? { code: error.diagnosticCode } : {}),
      });
      return;
    }
    console.error('Payment initiation error:', error);
    res.status(502).json({ error: 'Le service de paiement BRIDGE est temporairement indisponible. Veuillez réessayer.' });
  }
});

apiRouter.post('/payments/payout', requireAuth, rateLimit(60_000, 15), async (req: AuthRequest, res: Response) => {
  try {
    const {
      reference,
      idempotencyKey,
      amount,
      requestedAmount,
      currency,
      recipientAccount,
      recipientName,
      channel,
      country,
      firestoreTxId,
      isAdminPayout,
    } = req.body || {};
    const numAmount = Number(amount);
    const numRequested = requestedAmount !== undefined ? Number(requestedAmount) : numAmount;
    const cleanRef = typeof reference === 'string' ? reference.trim() : '';
    const cleanIdem = typeof idempotencyKey === 'string' ? idempotencyKey.trim() : '';
    const cleanAccount = typeof recipientAccount === 'string' ? recipientAccount.trim() : '';
    const cleanCurrency = typeof currency === 'string' && /^[A-Z]{3,8}$/.test(currency.trim()) ? currency.trim() : 'XAF';
    const cleanTxId = typeof firestoreTxId === 'string' && /^[a-zA-Z0-9_-]{4,128}$/.test(firestoreTxId.trim())
      ? firestoreTxId.trim()
      : undefined;

    if (
      cleanRef.length < 3 ||
      cleanRef.length > 64 ||
      cleanIdem.length < 6 ||
      cleanIdem.length > 128 ||
      cleanAccount.length < 4 ||
      cleanAccount.length > 120 ||
      !Number.isFinite(numAmount) ||
      numAmount <= 0 ||
      numAmount > 100_000_000 ||
      !Number.isFinite(numRequested) ||
      numRequested <= 0 ||
      numRequested > 100_000_000
    ) {
      res.status(400).json({ error: 'Paramètres de retrait invalides.' });
      return;
    }

    const email = (req.user?.email || '').toLowerCase();
    let requesterIsAdmin = Boolean(req.user?.email_verified && email === 'entcheuaugustin@gmail.com');
    let settingsData: SystemSettings | null = null;
    let userData: UserProfile | null = null;
    if (isAdminDbConfigured() && req.user?.uid) {
      try {
        const [settingsSnap, userSnap, adminSnap] = await Promise.all([
          adminDb.collection('system_settings').doc('global').get(),
          adminDb.collection('users').doc(req.user.uid).get(),
          adminDb.collection('admins').doc(req.user.uid).get(),
        ]);
        if (settingsSnap.exists) settingsData = settingsSnap.data() as SystemSettings;
        if (userSnap.exists) userData = userSnap.data() as UserProfile;
        if (adminSnap.exists && (adminSnap.data() as { active?: boolean })?.active) {
          requesterIsAdmin = true;
        }
      } catch {
        // Continue with safe defaults
      }
    }

    if (Boolean(isAdminPayout) && !requesterIsAdmin) {
      res.status(403).json({ error: 'Privilèges administrateur requis pour un retrait de trésorerie.' });
      return;
    }

    const minCheck = validateMinimumFcfaAmount(numRequested, cleanCurrency, 'WITHDRAWAL', settingsData);
    if (!minCheck.valid) {
      res.status(400).json({ error: minCheck.error || 'Le montant minimum de retrait est de 500 FCFA.' });
      return;
    }

    // Enforce server-side commission integrity so a client cannot bypass the BRIDGE withdrawal commission
    const adminPayoutFlag = Boolean(isAdminPayout && requesterIsAdmin);
    let payoutNetAmount = Math.round(numAmount * 100) / 100;
    let bridgeCommission = 0;
    let commissionRate = 0;
    let commissionSource = 'DISABLED';

    if (!adminPayoutFlag) {
      const breakdown = calculateWithdrawalBreakdown(numRequested, userData, settingsData);
      bridgeCommission = breakdown.bridgeCommission;
      commissionRate = breakdown.feePercent;
      commissionSource = breakdown.source;
      // Never send more than the authoritative net payout (after BRIDGE commission)
      if (payoutNetAmount > breakdown.netPayout + 1) {
        payoutNetAmount = breakdown.netPayout;
      }
    }

    if (payoutNetAmount <= 0) {
      res.status(400).json({ error: 'Montant net à verser invalide après commission.' });
      return;
    }

    const result = await paymentService.payout(
      'bridgepay',
      {
        reference: cleanRef,
        idempotencyKey: cleanIdem,
        amount: payoutNetAmount,
        currency: cleanCurrency,
        recipientAccount: cleanAccount,
        recipientName: String(recipientName || 'Bénéficiaire').slice(0, 120),
        channel: String(channel || 'MTN_MOMO').slice(0, 64),
        country: String(country || 'CM').slice(0, 8),
      },
      req.user?.uid,
      {
        firestoreTxId: cleanTxId,
        grossAmount: Math.round(numRequested * 100) / 100,
        bridgeCommission,
        commissionRate,
        commissionSource,
        treasuryUid: settingsData?.adminTreasuryUid,
        isAdminPayout: adminPayoutFlag,
      },
    );

    void telegramBotService
      .notify({
        type: 'WITHDRAWAL_REQUESTED',
        title: adminPayoutFlag ? 'Retrait revenus Admin demandé' : 'Retrait demandé',
        userId: req.user?.uid,
        userEmail: req.user?.email,
        userName: req.user?.name,
        reference: result.providerReference || cleanRef,
        amount: payoutNetAmount,
        currency: cleanCurrency,
        method: String(channel || 'MTN_MOMO').slice(0, 64),
        country: String(country || 'CM').slice(0, 8),
        status: result.status,
      })
      .catch(() => {});

    res.json({
      ...result,
      provider: 'bridgepay',
      grossAmount: Math.round(numRequested * 100) / 100,
      bridgeCommission,
      commissionRate,
      netPayout: payoutNetAmount,
      message: sanitizeBridgeErrorMessage(result.message, 'Retrait initié via BRIDGE PAY.'),
    });
  } catch (error) {
    if (error instanceof ProviderGatewayError) {
      console.warn('Payout gateway notice:', error.diagnosticCode || error.httpStatus);
      res.status(error.httpStatus).json({ error: sanitizeBridgeErrorMessage(error.message) });
      return;
    }
    console.error('Payout error:', error);
    res.status(502).json({ error: 'Le service de retrait BRIDGE est temporairement indisponible.' });
  }
});

apiRouter.post('/payments/payout/verify', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { providerReference, claimSettlement } = req.body || {};
    if (typeof providerReference !== 'string' || !providerReference.trim()) {
      res.status(400).json({ error: 'Référence de retrait requise.' });
      return;
    }
    const cleanRef = providerReference.trim();
    const result = await paymentService.verifyPayout(
      'bridgepay',
      cleanRef,
      {
        requesterUid: req.user?.uid,
        claimSettlement: Boolean(claimSettlement),
      },
    );

    let settledByServer = false;
    if ((result.status === 'COMPLETED' || result.status === 'FAILED') && isAdminDbConfigured()) {
      const payoutSess = paymentService.getPayoutSession(cleanRef);
      if (payoutSess && !payoutSess.settled && payoutSess.firestoreTxId) {
        try {
          const settled = await settlePayoutInFirestore(
            payoutSess.providerReference,
            result.status,
            payoutSess,
            result.failureReason,
          );
          if (settled.settledNow || settled.alreadySettled) {
            settledByServer = true;
          }
        } catch (settleErr) {
          console.warn(
            'Server payout auto-settlement fallback to client:',
            settleErr instanceof Error ? settleErr.message : 'failed',
          );
        }
      }
    }

    if (result.status === 'COMPLETED' || result.status === 'FAILED') {
      void telegramBotService
        .notify({
          type: result.status === 'COMPLETED' ? 'WITHDRAWAL_COMPLETED' : 'WITHDRAWAL_FAILED',
          title: result.status === 'COMPLETED' ? 'Retrait confirmé' : 'Retrait échoué',
          userId: req.user?.uid,
          userEmail: req.user?.email,
          userName: req.user?.name,
          reference: result.providerReference,
          amount: result.amount,
          currency: result.currency,
          status: result.status,
          details: result.status === 'FAILED' ? result.failureReason || undefined : undefined,
          dedupKey: `wdr_term_${result.providerReference}`,
        })
        .catch(() => {});
    }
    res.json({
      ...result,
      alreadySettled: Boolean(result.alreadySettled || settledByServer),
      settlementAuthorized: settledByServer ? false : Boolean(result.settlementAuthorized),
      provider: 'bridgepay',
      message: sanitizeBridgeErrorMessage(result.message, 'Vérification effectuée.'),
    });
  } catch (error) {
    if (error instanceof ProviderGatewayError) {
      console.warn('Verify payout notice:', error.diagnosticCode || error.httpStatus);
      res.status(error.httpStatus).json({ error: sanitizeBridgeErrorMessage(error.message) });
      return;
    }
    console.error('Verify payout error:', error);
    res.status(502).json({ error: 'Échec de la vérification du retrait.' });
  }
});

apiRouter.post('/payments/payout/confirm-settlement', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const { providerReference, outcome, firestoreTxId } = req.body || {};
    if (typeof providerReference !== 'string' || !providerReference.trim()) {
      res.status(400).json({ error: 'Référence de retrait requise.' });
      return;
    }
    if (outcome !== 'COMPLETED' && outcome !== 'FAILED') {
      res.status(400).json({ error: 'Statut final de règlement invalide.' });
      return;
    }
    const result = paymentService.confirmPayoutSettlement(
      providerReference.trim(),
      outcome,
      req.user?.uid,
      typeof firestoreTxId === 'string' ? firestoreTxId.trim() : undefined,
    );
    res.json(result);
  } catch (error) {
    if (error instanceof ProviderGatewayError) {
      res.status(error.httpStatus).json({ error: sanitizeBridgeErrorMessage(error.message) });
      return;
    }
    res.status(500).json({ error: 'Impossible de finaliser le règlement du retrait.' });
  }
});

apiRouter.post('/payments/payout/release-settlement-lock', requireAuth, (req: AuthRequest, res: Response) => {
  const { providerReference } = req.body || {};
  if (typeof providerReference === 'string' && providerReference.trim()) {
    paymentService.releasePayoutLock(providerReference.trim(), req.user?.uid);
  }
  res.json({ released: true });
});

apiRouter.get('/payments/payout/capability', requireAuth, (_req: AuthRequest, res: Response) => {
  const cfg = getPaymentConfig();
  res.json({
    supported: true,
    authorized: cfg.bridgePay.isConfigured,
    env: cfg.bridgePay.env,
    liveReady: cfg.bridgePay.isLiveReady,
    currency: 'XAF',
    checkedAt: new Date().toISOString(),
    message: cfg.bridgePay.isLiveReady
      ? 'Service de décaissement BRIDGE PAY actif.'
      : 'Service de décaissement BRIDGE PAY en attente de configuration complète.',
  });
});

apiRouter.get('/payments/payout/status/:reference', requireAuth, (req: AuthRequest, res: Response) => {
  const ref = String(req.params.reference || '').trim();
  const session = paymentService.getPayoutSession(ref);
  if (!session) {
    res.status(404).json({ error: 'Session de retrait introuvable.' });
    return;
  }
  if (session.userId && req.user?.uid && session.userId !== req.user.uid) {
    res.status(403).json({ error: 'Accès non autorisé à cette session de retrait.' });
    return;
  }
  res.json({
    providerReference: session.providerReference,
    merchantReference: session.merchantReference,
    provider: session.provider,
    mode: session.mode,
    status: session.status,
    settled: session.settled,
    settlementOutcome: session.settlementOutcome || null,
    amount: session.expectedAmount,
    currency: session.expectedCurrency,
    failureReason: session.failureReason || null,
    verifiedAt: session.verifiedAt || null,
  });
});

async function loadOrHydratePaymentLinkSession(
  reference: string,
): Promise<DepositSessionRecord | undefined> {
  const existing = paymentService.findDepositSession(reference);
  if (existing) return existing;
  if (!isAdminDbConfigured()) return undefined;
  try {
    const snap = await adminDb.collection('payment_link_sessions').doc(reference).get();
    if (!snap.exists) return undefined;
    const data = snap.data() as Record<string, unknown>;
    const hydrated: DepositSessionRecord = {
      providerReference: String(data.providerReference || reference),
      merchantReference: data.merchantReference ? String(data.merchantReference) : undefined,
      idempotencyKey: String(data.idempotencyKey || `hydrated_${reference}`),
      provider: String(data.provider || 'bridgepay'),
      mode: data.mode === 'TEST' ? 'TEST' : 'LIVE',
      expectedAmount: Number(data.expectedAmount || 0),
      expectedCurrency: String(data.expectedCurrency || 'XAF').toUpperCase(),
      method: String(data.method || 'MOBILE_MONEY'),
      status:
        data.status === 'COMPLETED' || data.status === 'FAILED'
          ? (data.status as 'COMPLETED' | 'FAILED')
          : 'PENDING',
      credited: Boolean(data.credited),
      creditLock: false,
      linkToken: data.linkToken ? String(data.linkToken) : undefined,
      sellerUid: data.sellerUid ? String(data.sellerUid) : undefined,
      sellerName: data.sellerName ? String(data.sellerName) : undefined,
      payerName: data.payerName ? String(data.payerName) : undefined,
      payerEmail: data.payerEmail ? String(data.payerEmail) : undefined,
      payerPhone: data.payerPhone ? String(data.payerPhone) : undefined,
      title: data.title ? String(data.title) : undefined,
      quantity: data.quantity ? Number(data.quantity) : undefined,
      createdAt: String(data.createdAt || new Date().toISOString()),
    };
    return paymentService.hydrateDepositSession(hydrated);
  } catch (err) {
    console.warn('Payment link session hydration warning:', err instanceof Error ? err.message : 'lookup_failed');
    return undefined;
  }
}

const settlingPaymentLinks = new Map<string, Promise<{ settledNow: boolean; sellerUid: string }>>();

function buildLinkReceiptFallback(
  providerReference: string,
  session: DepositSessionRecord,
): Record<string, unknown> {
  return {
    reference: session.merchantReference || providerReference,
    providerReference,
    token: session.linkToken || '',
    sellerUid: session.sellerUid || '',
    sellerName: session.sellerName || 'Marchand BRIDGE',
    title: session.title || 'Paiement BRIDGE',
    payerName: session.payerName || 'Client BRIDGE',
    payerEmail: session.payerEmail || '',
    payerPhone: session.payerPhone || '',
    amount: session.expectedAmount,
    currency: session.expectedCurrency,
    quantity: session.quantity || 1,
    method: session.method,
    ...(paymentService.getGuestReceipt(providerReference) || {}),
  };
}

async function settlePaymentLinkSession(
  providerReference: string,
  session: DepositSessionRecord,
  receipt: Record<string, unknown>,
): Promise<{ settledNow: boolean; sellerUid: string }> {
  const inflight = settlingPaymentLinks.get(providerReference);
  if (inflight) {
    return inflight;
  }
  const runPromise = runSettlePaymentLinkTransaction(providerReference, session, receipt).finally(() => {
    settlingPaymentLinks.delete(providerReference);
  });
  settlingPaymentLinks.set(providerReference, runPromise);
  return runPromise;
}

async function runSettlePaymentLinkTransaction(
  providerReference: string,
  session: DepositSessionRecord,
  receipt: Record<string, unknown>,
): Promise<{ settledNow: boolean; sellerUid: string }> {
  if (!isAdminDbConfigured()) {
    throw new Error('Firebase Admin Firestore non configuré (GOOGLE_APPLICATION_CREDENTIALS manquant).');
  }
  const token = session.linkToken || String(receipt.token || '');
  const initialSellerUid = session.sellerUid || String(receipt.sellerUid || '');
  const settleRef = adminDb.collection('payment_link_payments').doc(providerReference);
  let settledNow = false;
  let finalSellerUid = initialSellerUid;

  await adminDb.runTransaction(async (tx) => {
    // ── PHASE 1: ALL READS FIRST (Firestore strictly forbids reads after writes) ──
    const existingPay = await tx.get(settleRef);
    if (existingPay.exists) {
      return; // Already settled — block double credit
    }

    const publicLinkRef = token ? adminDb.collection('public_payment_links').doc(token) : null;
    const publicLinkSnap = publicLinkRef ? await tx.get(publicLinkRef) : null;
    const publicLink =
      publicLinkSnap && publicLinkSnap.exists ? (publicLinkSnap.data() as Record<string, unknown>) : null;

    const privateLinkRef =
      publicLink && publicLink.linkId
        ? adminDb.collection('payment_links').doc(String(publicLink.linkId))
        : null;
    const privateSnap = privateLinkRef ? await tx.get(privateLinkRef) : null;

    const resolvedSellerUid = initialSellerUid || String(publicLink?.sellerId || publicLink?.userId || '');
    finalSellerUid = resolvedSellerUid;
    const walletRef = resolvedSellerUid ? adminDb.collection('wallets').doc(resolvedSellerUid) : null;
    const walletSnap = walletRef ? await tx.get(walletRef) : null;

    // ── PHASE 2: COMPUTE VALUES ──
    const nowIso = new Date().toISOString();
    const verifiedAmount = Number(session.expectedAmount || receipt.amount || 0);
    const verifiedCurrency = String(session.expectedCurrency || receipt.currency || 'XAF').toUpperCase();
    const merchantRef = String(
      receipt.reference || session.merchantReference || providerReference,
    ).slice(0, 64);
    const payerName = String(receipt.payerName || session.payerName || 'Client BRIDGE').slice(0, 120);
    const payerEmail = String(receipt.payerEmail || session.payerEmail || '').slice(0, 160);
    const sellerName = String(
      receipt.sellerName || session.sellerName || publicLink?.sellerName || 'Marchand BRIDGE',
    ).slice(0, 120);
    const method = String(receipt.method || session.method || 'MOBILE_MONEY').slice(0, 64);
    const linkTitle = String(receipt.title || session.title || publicLink?.title || token || 'Paiement BRIDGE').slice(
      0,
      140,
    );

    // ── PHASE 3: ALL WRITES AFTER ALL READS ──
    const paymentDoc: Record<string, unknown> = {
      id: providerReference,
      linkId: String(publicLink?.linkId || ''),
      token,
      sellerId: resolvedSellerUid,
      payerName,
      amount: verifiedAmount,
      currency: verifiedCurrency,
      method,
      status: 'COMPLETED',
      reference: merchantRef,
      createdAt: nowIso,
    };
    if (payerEmail) paymentDoc.payerEmail = payerEmail;
    tx.set(settleRef, paymentDoc);

    if (publicLinkRef && publicLinkSnap && publicLinkSnap.exists && publicLink) {
      const nextCount = Number(publicLink.paymentsCount || 0) + 1;
      const nextSuccess = Number(publicLink.successfulPayments || publicLink.paymentsCount || 0) + 1;
      const prevCollected = Number(publicLink.totalCollected ?? publicLink.collectedAmount ?? 0);
      const nextCollected = Math.round((prevCollected + verifiedAmount) * 100) / 100;
      const usageType = String(publicLink.usageType || 'MULTIPLE').toUpperCase();
      const nextStatus = usageType === 'SINGLE' ? 'COMPLETED' : String(publicLink.status || 'ACTIVE');

      tx.update(publicLinkRef, {
        paymentsCount: nextCount,
        successfulPayments: nextSuccess,
        totalCollected: nextCollected,
        collectedAmount: nextCollected,
        status: nextStatus,
        updatedAt: nowIso,
      });

      if (privateLinkRef && privateSnap && privateSnap.exists) {
        const priv = privateSnap.data() as Record<string, unknown>;
        const pCount = Number(priv.paymentsCount || 0) + 1;
        const pSuccess = Number(priv.successfulPayments || 0) + 1;
        const pCollected =
          Math.round((Number(priv.totalCollected ?? priv.collectedAmount ?? 0) + verifiedAmount) * 100) / 100;
        tx.update(privateLinkRef, {
          paymentsCount: pCount,
          successfulPayments: pSuccess,
          totalCollected: pCollected,
          collectedAmount: pCollected,
          status: nextStatus,
          updatedAt: nowIso,
        });
      }
    }

    if (resolvedSellerUid && walletRef) {
      const wData = walletSnap && walletSnap.exists ? (walletSnap.data() as Record<string, unknown>) : {};
      const prevAvail = Number(wData.availableBalance || 0);
      const prevTotalDep = Number(wData.totalDeposited || 0);
      const prevTotalRec = Number(wData.totalReceived || 0);
      const nextAvail = Math.round((prevAvail + verifiedAmount) * 100) / 100;

      tx.set(
        walletRef,
        {
          userId: resolvedSellerUid,
          primaryCurrency: String(wData.primaryCurrency || verifiedCurrency),
          availableBalance: nextAvail,
          pendingBalance: Number(wData.pendingBalance || 0),
          blockedBalance: Number(wData.blockedBalance || 0),
          totalSent: Number(wData.totalSent || 0),
          totalReceived: Math.round((prevTotalRec + verifiedAmount) * 100) / 100,
          totalDeposited: Math.round((prevTotalDep + verifiedAmount) * 100) / 100,
          totalWithdrawn: Number(wData.totalWithdrawn || 0),
          totalFees: Number(wData.totalFees || 0),
          createdAt: String(wData.createdAt || nowIso),
          updatedAt: nowIso,
        },
        { merge: true },
      );

      const txId = `pl_${providerReference}`;
      tx.set(adminDb.collection('transactions').doc(txId), {
        id: txId,
        reference: merchantRef,
        userId: resolvedSellerUid,
        type: 'DEPOSIT',
        amount: verifiedAmount,
        fee: 0,
        netAmount: verifiedAmount,
        currency: verifiedCurrency,
        senderName: payerName,
        recipientName: sellerName,
        method,
        status: 'COMPLETED',
        riskScore: 0,
        idempotencyKey: `pl_settle_${providerReference}`,
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      tx.set(adminDb.collection('ledger_entries').doc(`led_${txId}`), {
        id: `led_${txId}`,
        userId: resolvedSellerUid,
        transactionId: txId,
        reference: merchantRef,
        entryType: 'CREDIT',
        accountBucket: 'AVAILABLE',
        amount: verifiedAmount,
        currency: verifiedCurrency,
        balanceBefore: prevAvail,
        balanceAfter: nextAvail,
        description: `Paiement lien BRIDGE — ${linkTitle}`.slice(0, 240),
        createdAt: nowIso,
      });

      tx.set(adminDb.collection('notifications').doc(`notif_${txId}`), {
        id: `notif_${txId}`,
        userId: resolvedSellerUid,
        category: 'PAYMENT',
        title: 'Paiement reçu sur votre lien BRIDGE',
        message: `${verifiedAmount.toLocaleString('fr-FR')} ${verifiedCurrency} confirmés et crédités sur votre portefeuille.`,
        read: false,
        createdAt: nowIso,
      });
    }

    tx.set(
      adminDb.collection('payment_link_sessions').doc(providerReference),
      {
        status: 'COMPLETED',
        credited: true,
        settledAt: nowIso,
      },
      { merge: true },
    );

    settledNow = true;
  });

  if (settledNow) {
    try {
      paymentService.confirmCredit(providerReference, undefined, `pl_${providerReference}`);
    } catch {
      // Session already marked credited in Firestore transaction
    }
    void telegramBotService
      .notify({
        type: 'PAYMENT_LINK_PAID',
        title: 'Paiement par lien confirmé',
        userId: finalSellerUid || undefined,
        userName: String(receipt.payerName || session.payerName || 'Client BRIDGE'),
        reference: String(receipt.reference || session.merchantReference || providerReference),
        amount: session.expectedAmount,
        currency: session.expectedCurrency,
        method: session.method,
        status: 'COMPLETED',
        details: `Lien : ${String(receipt.title || session.title || token).slice(0, 80)}`,
        dedupKey: `pl_paid_${providerReference}`,
      })
      .catch(() => {});
  }

  return { settledNow, sellerUid: finalSellerUid };
}

apiRouter.post('/payments/guest-checkout', rateLimit(60_000, 15, 'guest_checkout'), async (req: Request, res: Response) => {
  try {
    const { token, amount, quantity, method, payerName, payerEmail, payerPhone } = req.body || {};
    const cleanToken = typeof token === 'string' ? token.trim() : '';
    if (!cleanToken || typeof payerName !== 'string' || payerName.trim().length < 2) {
      res.status(400).json({ error: 'Lien invalide ou nom du payeur manquant.' });
      return;
    }

    const safeMethod = String(method || 'MTN_MOMO').toUpperCase();
    const isCard = safeMethod.includes('CARD') || safeMethod.includes('VISA') || safeMethod.includes('MASTERCARD');
    const cleanPhone = typeof payerPhone === 'string' ? payerPhone.trim().slice(0, 32) : '';
    if (!isCard && cleanPhone.replace(/[^\d]/g, '').length < 8) {
      res.status(400).json({ error: 'Veuillez saisir votre numéro Mobile Money pour recevoir la demande de validation.' });
      return;
    }

    if (!isAdminDbConfigured()) {
      res.status(503).json({
        error: 'Service de paiement temporairement indisponible (configuration Firebase serveur requise).',
      });
      return;
    }

    // Always validate link state server-side from Firestore (never trust browser price/status)
    const linkSnap = await adminDb.collection('public_payment_links').doc(cleanToken).get();
    const linkData = linkSnap.exists ? (linkSnap.data() as Record<string, unknown>) : null;
    const numQty = Math.max(1, Math.min(100, Math.floor(Number(quantity) || 1)));
    const check = validatePaymentLinkForCheckout(linkData, Number(amount), numQty);
    if (!check.valid || !check.totalAmount || !check.currency || !linkData) {
      res.status(400).json({ error: check.error || 'Lien de paiement indisponible.' });
      return;
    }

    const reference = `BRG-PL-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
    const idempotencyKey = `guest_${cleanToken}_${reference}`;

    const sellerUid = String(linkData.sellerId || linkData.userId || '');
    const sellerName = String(linkData.sellerName || 'Marchand BRIDGE');
    const linkTitle = String(linkData.title || 'Paiement BRIDGE');
    const cleanPayerName = payerName.trim().slice(0, 120);
    const cleanPayerEmail = typeof payerEmail === 'string' ? payerEmail.trim().slice(0, 160) : '';

    const reqOrigin = resolveTrustedReturnOrigin(req);

    const init = await paymentService.initiate(
      'bridgepay',
      {
        reference,
        idempotencyKey,
        amount: check.totalAmount,
        currency: check.currency,
        method: safeMethod,
        customerName: cleanPayerName,
        customerEmail: cleanPayerEmail || undefined,
        customerPhone: cleanPhone || undefined,
        description: `Lien BRIDGE — ${String(linkData.title || cleanToken).slice(0, 120)}`,
        callbackUrl: reqOrigin ? `${reqOrigin}/pay/${encodeURIComponent(cleanToken)}` : undefined,
      },
      undefined,
      {
        linkToken: cleanToken,
        sellerUid,
        sellerName,
        payerName: cleanPayerName,
        payerEmail: cleanPayerEmail,
        payerPhone: cleanPhone,
        title: linkTitle,
        quantity: numQty,
      },
    );

    // Never expose COMPLETED from checkout initiation — verification happens strictly via /guest-verify or webhook
    const safeStatus = init.status === 'FAILED' ? 'FAILED' : 'PENDING';
    const createdAt = new Date().toISOString();
    const receipt = {
      reference,
      providerReference: init.providerReference,
      token: cleanToken,
      sellerUid,
      sellerName,
      title: linkTitle,
      payerName: cleanPayerName,
      payerEmail: cleanPayerEmail,
      payerPhone: cleanPhone,
      amount: check.totalAmount,
      currency: check.currency,
      quantity: numQty,
      feePaidBy: 'MERCHANT',
      feeAmount: 0,
      method: safeMethod,
      status: safeStatus,
      mode: init.mode,
      checkoutUrl: init.checkoutUrl,
      createdAt,
    };

    // Persist pending payment link session in Firestore so Cloud Run restarts/scaling never lose settlement metadata
    try {
      await adminDb.collection('payment_link_sessions').doc(init.providerReference).set({
        providerReference: init.providerReference,
        merchantReference: reference,
        idempotencyKey,
        provider: 'bridgepay',
        mode: init.mode,
        expectedAmount: check.totalAmount,
        expectedCurrency: check.currency,
        method: safeMethod,
        status: safeStatus,
        credited: false,
        linkToken: cleanToken,
        sellerUid,
        sellerName,
        payerName: cleanPayerName,
        payerEmail: cleanPayerEmail,
        payerPhone: cleanPhone,
        title: linkTitle,
        quantity: numQty,
        createdAt,
      });
    } catch (persistErr) {
      console.warn(
        'Payment link session Firestore persist warning:',
        persistErr instanceof Error ? persistErr.message : 'write_failed',
      );
    }

    paymentService.saveGuestReceipt(init.providerReference, receipt);
    res.json({
      receipt,
      providerReference: init.providerReference,
      status: safeStatus,
      checkoutUrl: init.checkoutUrl,
      message: sanitizeBridgeErrorMessage(
        init.message,
        'Demande de paiement initialisée. Votre confirmation BRIDGE s’affichera automatiquement dès validation.',
      ),
    });
  } catch (error) {
    if (error instanceof ProviderGatewayError) {
      console.warn('Guest checkout gateway notice:', error.diagnosticCode || error.httpStatus);
      res.status(error.httpStatus).json({ error: sanitizeBridgeErrorMessage(error.message) });
      return;
    }
    console.error('Guest checkout error:', error);
    res.status(502).json({ error: 'Impossible d’initialiser ce paiement BRIDGE pour le moment.' });
  }
});

apiRouter.post('/payments/guest-verify', rateLimit(60_000, 60, 'guest_verify'), async (req: Request, res: Response) => {
  try {
    const providerReference = typeof req.body?.providerReference === 'string' ? req.body.providerReference.trim() : '';
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    if (!providerReference || !token) {
      res.status(400).json({ error: 'Référence et identifiant du lien requis.' });
      return;
    }

    const session = await loadOrHydratePaymentLinkSession(providerReference);
    if (!session || session.linkToken !== token) {
      res.status(404).json({ error: 'Transaction introuvable pour ce lien de paiement.' });
      return;
    }

    // Server-to-server verification directly against BRIDGE PAY gateway
    const verification = await paymentService.verify('bridgepay', providerReference);
    const storedReceipt: Record<string, unknown> = {
      reference: session.merchantReference || providerReference,
      providerReference,
      token: session.linkToken,
      sellerUid: session.sellerUid || '',
      sellerName: session.sellerName || 'Marchand BRIDGE',
      title: session.title || 'Paiement BRIDGE',
      payerName: session.payerName || 'Client BRIDGE',
      payerEmail: session.payerEmail || '',
      payerPhone: session.payerPhone || '',
      amount: session.expectedAmount,
      currency: session.expectedCurrency,
      quantity: session.quantity || 1,
      method: session.method,
      ...(paymentService.getGuestReceipt(providerReference) || {}),
    };

    if (verification.status !== 'COMPLETED' || !verification.verified) {
      res.json({
        status: verification.status,
        verified: false,
        receipt: {
          ...storedReceipt,
          status: verification.status,
        },
        message: sanitizeBridgeErrorMessage(verification.message, 'Paiement en attente de confirmation opérateur.'),
      });
      return;
    }

    // Atomically settle payment link & credit seller wallet once (idempotent!)
    const { settledNow } = await settlePaymentLinkSession(providerReference, session, storedReceipt);

    const updatedReceipt = {
      ...storedReceipt,
      status: 'COMPLETED',
      verified: true,
      paidAt: new Date().toISOString(),
    };
    paymentService.saveGuestReceipt(providerReference, updatedReceipt);

    res.json({
      status: 'COMPLETED',
      verified: true,
      settledNow,
      receipt: updatedReceipt,
      message: 'Paiement vérifié et confirmé par BRIDGE.',
    });
  } catch (error) {
    if (error instanceof ProviderGatewayError) {
      res.status(error.httpStatus).json({ error: sanitizeBridgeErrorMessage(error.message) });
      return;
    }
    console.error('Guest verify error:', error);
    res.status(502).json({ error: 'Vérification momentanément indisponible. Réessayez dans quelques secondes.' });
  }
});

apiRouter.post('/payments/verify', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { providerReference, claimCredit } = req.body || {};
    if (!providerReference) {
      res.status(400).json({ error: 'Référence de transaction requise.' });
      return;
    }
    const cleanRef = String(providerReference).trim();
    const result = await paymentService.verify(
      'bridgepay',
      cleanRef,
      {
        requesterUid: req.user?.uid,
        claimCredit: Boolean(claimCredit),
      },
    );

    let creditedByServer = false;
    if (result.status === 'COMPLETED' && result.verified && isAdminDbConfigured()) {
      const depSession = paymentService.getSession(cleanRef);
      if (depSession && !depSession.linkToken && depSession.userId && !depSession.credited) {
        try {
          const settled = await settleDirectDepositInFirestore(cleanRef, depSession);
          if (settled.settledNow || settled.alreadyCredited) {
            creditedByServer = true;
          }
        } catch (settleErr) {
          console.warn(
            'Server deposit auto-settlement fallback to client:',
            settleErr instanceof Error ? settleErr.message : 'failed',
          );
        }
      }
    }

    if (result.status === 'COMPLETED' || result.status === 'FAILED') {
      void telegramBotService
        .notify({
          type: result.status === 'COMPLETED' ? 'DEPOSIT_COMPLETED' : 'DEPOSIT_FAILED',
          title: result.status === 'COMPLETED' ? 'Dépôt confirmé' : 'Dépôt échoué',
          userId: req.user?.uid,
          userEmail: req.user?.email,
          userName: req.user?.name,
          reference: result.providerReference,
          amount: result.amount,
          currency: result.currency,
          status: result.status,
          dedupKey: `dep_term_${result.providerReference}`,
        })
        .catch(() => {});
    }
    res.json({
      ...result,
      alreadyCredited: Boolean(result.alreadyCredited || creditedByServer),
      creditAuthorized: creditedByServer ? false : Boolean(result.creditAuthorized),
      provider: 'bridgepay',
      message: sanitizeBridgeErrorMessage(result.message, 'Vérification effectuée.'),
    });
  } catch (error) {
    if (error instanceof ProviderGatewayError) {
      console.warn('Verify gateway notice:', error.diagnosticCode || error.httpStatus);
      res.status(error.httpStatus).json({ error: sanitizeBridgeErrorMessage(error.message) });
      return;
    }
    console.error('Verify transaction error:', error);
    res.status(502).json({ error: 'Échec de la vérification serveur.' });
  }
});

apiRouter.post('/payments/confirm-credit', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const { providerReference, firestoreTxId } = req.body || {};
    if (typeof providerReference !== 'string' || !providerReference.trim()) {
      res.status(400).json({ error: 'Référence de transaction requise.' });
      return;
    }
    const status = paymentService.confirmCredit(
      providerReference.trim(),
      req.user?.uid,
      typeof firestoreTxId === 'string' ? firestoreTxId.trim() : undefined,
    );
    res.json(status);
  } catch (error) {
    if (error instanceof ProviderGatewayError) {
      res.status(error.httpStatus).json({ error: sanitizeBridgeErrorMessage(error.message) });
      return;
    }
    res.status(500).json({ error: 'Impossible de confirmer le crédit.' });
  }
});

apiRouter.post('/payments/release-credit-lock', requireAuth, (req: AuthRequest, res: Response) => {
  const { providerReference } = req.body || {};
  if (typeof providerReference === 'string' && providerReference.trim()) {
    paymentService.releaseCreditLock(providerReference.trim(), req.user?.uid);
  }
  res.json({ released: true });
});

apiRouter.get('/payments/status/:reference', requireAuth, (req: AuthRequest, res: Response) => {
  const ref = String(req.params.reference || '').trim();
  const session = paymentService.getSession(ref);
  if (!session) {
    res.status(404).json({ error: 'Session de paiement introuvable.' });
    return;
  }
  if (session.userId && req.user?.uid && session.userId !== req.user.uid) {
    res.status(403).json({ error: 'Accès non autorisé à cette session.' });
    return;
  }
  res.json({
    providerReference: session.providerReference,
    provider: session.provider,
    mode: session.mode,
    status: session.status,
    credited: session.credited,
    amount: session.expectedAmount,
    currency: session.expectedCurrency,
    verifiedAt: session.verifiedAt || null,
  });
});

apiRouter.post('/email/render', requireAuth, (req: AuthRequest, res: Response) => {
  const { template, data } = req.body || {};
  if (!template) {
    res.status(400).json({ error: 'Modèle d’e-mail requis.' });
    return;
  }
  const rendered = renderEmailTemplate(template as EmailTemplateKey, data || {});
  res.json(rendered);
});

apiRouter.post('/email/welcome', requireAuth, rateLimit(60_000, 10), async (req: AuthRequest, res: Response) => {
  const email = (req.user?.email || '').trim();
  const uid = req.user?.uid || '';
  if (!uid || !email) {
    res.status(400).json({ error: 'Adresse e-mail du compte introuvable.' });
    return;
  }
  const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const userName = (rawName || req.user?.name || email.split('@')[0] || 'Client BRIDGE').slice(0, 120);
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
  const requestOrigin = host ? `${proto}://${host}` : undefined;

  const result = await emailDispatchService.sendWelcomeEmail({
    userId: uid,
    email,
    userName,
    requestOrigin,
  });
  if (!result.duplicate) {
    void telegramBotService
      .notify({
        type: 'USER_REGISTERED',
        title: 'Nouveau compte créé',
        userId: uid,
        userName,
        userEmail: email,
        details: result.sent
          ? 'E-mail de bienvenue envoyé'
          : result.configured
            ? 'Échec envoi e-mail de bienvenue'
            : 'Inscription validée (service e-mail non configuré)',
        dedupKey: `user_reg_${uid}`,
      })
      .catch(() => {});
  }
  res.json(result);
});

apiRouter.get('/email/welcome/preview', requireAuth, rateLimit(60_000, 20), (req: AuthRequest, res: Response) => {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
  const requestOrigin = host ? `${proto}://${host}` : undefined;
  const status = emailDispatchService.getStatus(requestOrigin);
  const rawName = typeof req.query.name === 'string' ? req.query.name.trim() : '';
  const userName = (rawName || req.user?.name || req.user?.email?.split('@')[0] || 'Client BRIDGE').slice(0, 120);
  const rendered = renderWelcomeEmail({
    userName,
    supportEmail: status.supportEmail,
    dashboardUrl: status.dashboardUrl,
  });
  res.json({
    ...rendered,
    configured: status.configured,
    provider: status.provider,
    supportEmail: status.supportEmail,
    dashboardUrl: status.dashboardUrl,
  });
});

apiRouter.get('/admin/email-status', requireAuth, requireAdmin, (req: AuthRequest, res: Response) => {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
  const requestOrigin = host ? `${proto}://${host}` : undefined;
  res.json(emailDispatchService.getStatus(requestOrigin));
});

apiRouter.post('/admin/email/test-welcome', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const targetEmail =
    typeof req.body?.to === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(req.body.to.trim())
      ? req.body.to.trim()
      : req.user?.email || '';
  const targetName =
    typeof req.body?.name === 'string' && req.body.name.trim()
      ? req.body.name.trim().slice(0, 120)
      : req.user?.name || 'Administrateur BRIDGE';
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
  const requestOrigin = host ? `${proto}://${host}` : undefined;

  const result = await emailDispatchService.sendWelcomeEmail({
    userId: req.user?.uid || 'admin_test',
    email: targetEmail,
    userName: targetName,
    requestOrigin,
    force: true,
  });
  res.json(result);
});

apiRouter.post('/contact', rateLimit(60_000, 10), (req: Request, res: Response) => {
  const { name, email, subject, message } = req.body || {};
  if (
    typeof name !== 'string' ||
    name.trim().length < 2 ||
    typeof email !== 'string' ||
    !email.includes('@') ||
    typeof message !== 'string' ||
    message.trim().length < 10
  ) {
    res.status(400).json({ error: 'Veuillez remplir tous les champs avec des informations valides.' });
    return;
  }
  const ticketRef = `BRG-MSG-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  void telegramBotService
    .notify({
      type: 'CONTACT_MESSAGE',
      title: 'Nouveau message de contact',
      reference: ticketRef,
      userName: name.trim().slice(0, 120),
      userEmail: email.trim().slice(0, 160),
      details: `${String(subject || 'Demande de contact').slice(0, 80)} — ${message.trim().slice(0, 300)}`,
    })
    .catch(() => {});
  res.json({
    ok: true,
    reference: ticketRef,
    subject: String(subject || 'Demande de contact'),
    receivedAt: new Date().toISOString(),
  });
});

apiRouter.get('/admin/rbac-matrix', requireAuth, requireAdmin, (_req: AuthRequest, res: Response) => {
  res.json({ roles: RBAC_MATRIX });
});

apiRouter.get('/admin/outbound-ip', requireAuth, requireAdmin, rateLimit(60_000, 12, 'admin_outbound_ip'), async (_req: AuthRequest, res: Response) => {
  const cfg = getPaymentConfig();
  const detection = await detectOutboundIp(cfg.bridgePay.proxyUrl || undefined);
  res.json({
    ip: detection.ip,
    viaProxy: detection.viaProxy,
    proxyConfigured: cfg.bridgePay.isProxyConfigured,
    bridgePayMode: cfg.bridgePay.env,
    liveReady: cfg.bridgePay.isLiveReady,
    checkedAt: new Date().toISOString(),
    error: detection.error || null,
  });
});

apiRouter.post('/admin/bridgepay/test-auth', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  const driver = providerManager.driver('bridgepay');
  if (!(driver instanceof BridgePayProvider)) {
    res.status(400).json({ ok: false, message: 'Service BRIDGE PAY introuvable.' });
    return;
  }
  const result = await driver.testAuthentication();
  res.json(result);
});

apiRouter.post('/admin/bridgepay/test-webhook', requireAuth, requireAdmin, (req: AuthRequest, res: Response) => {
  const cfg = getPaymentConfig();
  if (!cfg.bridgePay.isWebhookSecretConfigured) {
    res.status(400).json({
      ok: false,
      message: 'BRIDGE_PAY_WEBHOOK_SECRET n’est pas encore configuré côté serveur.',
    });
    return;
  }

  const timestamp = String(Math.floor(Date.now() / 1000));
  const eventId = `evt_check_${crypto.randomBytes(5).toString('hex')}`;
  const reference = String(req.body?.reference || `BRG-CHK-${crypto.randomBytes(3).toString('hex').toUpperCase()}`);
  const payload = {
    event: 'transaction.success',
    event_id: eventId,
    data: {
      payment_id: reference,
      external_reference: reference,
      amount: Number(req.body?.amount || 2500),
      currency: String(req.body?.currency || 'XAF'),
      status: 'SUCCESS',
    },
  };
  const rawBody = JSON.stringify(payload);
  const signature = crypto
    .createHmac('sha256', cfg.bridgePay.webhookSecret)
    .update(`${timestamp}.${rawBody}`, 'utf8')
    .digest('hex');

  const verifyCheck = verifyBridgePayWebhookPayload(
    rawBody,
    {
      'x-webhook-signature': signature,
      'x-webhook-timestamp': timestamp,
      'x-webhook-event': 'transaction.success',
    },
    cfg.bridgePay.webhookSecret,
  );

  res.json({
    ok: verifyCheck.valid,
    eventId,
    reference,
    timestamp,
    signaturePrefix: signature.slice(0, 12),
    message: verifyCheck.valid
      ? 'Auto-vérification de signature HMAC-SHA256 réussie (aucune transaction fictive enregistrée).'
      : verifyCheck.reason || 'Échec de validation HMAC.',
  });
});

apiRouter.post('/payments/reconcile-pending', requireAuth, rateLimit(60_000, 12), async (req: AuthRequest, res: Response) => {
  try {
    const email = (req.user?.email || '').toLowerCase();
    const isAdmin = Boolean(req.user?.email_verified && email === 'entcheuaugustin@gmail.com');
    const results = await paymentService.reconcilePending({
      requesterUid: req.user?.uid,
      isAdmin,
      limit: isAdmin ? 20 : 10,
    });
    for (const r of results) {
      if (r.kind === 'DEPOSIT' && r.status === 'COMPLETED' && !r.settled) {
        const linkSession = await loadOrHydratePaymentLinkSession(r.providerReference);
        if (linkSession?.linkToken) {
          try {
            const receiptFallback = buildLinkReceiptFallback(r.providerReference, linkSession);
            await settlePaymentLinkSession(r.providerReference, linkSession, receiptFallback);
            paymentService.saveGuestReceipt(r.providerReference, {
              ...receiptFallback,
              status: 'COMPLETED',
              verified: true,
              paidAt: new Date().toISOString(),
            });
            r.settled = true;
          } catch (settleErr) {
            console.warn(
              'Reconcile payment link settlement warning:',
              settleErr instanceof Error ? settleErr.message : 'settlement_failed',
            );
          }
        }
      }
    }
    res.json({
      checkedCount: results.length,
      completedCount: results.filter((r) => r.status === 'COMPLETED').length,
      failedCount: results.filter((r) => r.status === 'FAILED').length,
      pendingCount: results.filter((r) => r.status === 'PENDING').length,
      results,
    });
  } catch (err) {
    console.error('Reconcile pending error:', err);
    res.status(502).json({ error: 'Impossible de réconcilier les opérations en attente.' });
  }
});

apiRouter.get('/admin/pending-sessions', requireAuth, requireAdmin, (_req: AuthRequest, res: Response) => {
  const sessions = paymentService.listPendingSessions(undefined, true);
  res.json({ sessions });
});

apiRouter.get('/admin/webhooks', requireAuth, requireAdmin, (_req: AuthRequest, res: Response) => {
  res.json({ events: paymentService.listWebhookEvents() });
});

const CLIENT_ALLOWED_TELEGRAM_EVENTS = new Set<TelegramEventType>([
  'USER_REGISTERED',
  'USER_LOGIN',
  'DEPOSIT_COMPLETED',
  'WITHDRAWAL_APPROVED',
  'WITHDRAWAL_REJECTED',
  'WITHDRAWAL_COMPLETED',
  'WITHDRAWAL_FAILED',
  'TRANSFER_COMPLETED',
  'TRANSFER_RECEIVED',
  'PAYMENT_LINK_CREATED',
  'DEBT_CREATED',
  'DEBT_REPAYMENT',
  'KYC_SUBMITTED',
  'KYC_APPROVED',
  'KYC_REJECTED',
  'KYC_DECISION',
  'SUPPORT_TICKET',
  'SYSTEM_ERROR',
]);

apiRouter.post('/telegram/event', requireAuth, rateLimit(60_000, 30), async (req: AuthRequest, res: Response) => {
  const body = req.body || {};
  const type = String(body.type || '') as TelegramEventType;
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : '';
  if (!CLIENT_ALLOWED_TELEGRAM_EVENTS.has(type) || !title) {
    res.status(400).json({ error: 'Événement Telegram invalide.' });
    return;
  }
  const isVerifiedAdmin =
    Boolean(req.user?.email_verified) &&
    (req.user?.email || '').toLowerCase() === 'entcheuaugustin@gmail.com';
  const adminOnlyTypes = new Set<TelegramEventType>([
    'KYC_APPROVED',
    'KYC_REJECTED',
    'KYC_DECISION',
    'WITHDRAWAL_APPROVED',
    'WITHDRAWAL_REJECTED',
  ]);
  if (adminOnlyTypes.has(type) && !isVerifiedAdmin) {
    res.status(403).json({ error: 'Privilèges administrateur requis pour cet événement.' });
    return;
  }
  const targetUserId =
    isVerifiedAdmin && typeof body.targetUserId === 'string' && body.targetUserId.trim()
      ? body.targetUserId.trim().slice(0, 128)
      : req.user?.uid;
  const recipientUserId =
    type === 'TRANSFER_COMPLETED' && typeof body.recipientUserId === 'string' && body.recipientUserId.trim()
      ? body.recipientUserId.trim().slice(0, 128)
      : undefined;

  const numAmount = body.amount !== undefined ? Number(body.amount) : undefined;
  const outcome = await telegramBotService.notify({
    type,
    title,
    userId: targetUserId,
    recipientUserId,
    userEmail: isVerifiedAdmin && typeof body.targetUserEmail === 'string'
      ? body.targetUserEmail.trim().slice(0, 160)
      : req.user?.email,
    userName: isVerifiedAdmin && typeof body.targetUserName === 'string'
      ? body.targetUserName.trim().slice(0, 120)
      : req.user?.name || req.user?.email?.split('@')[0],
    reference: typeof body.reference === 'string' ? body.reference.trim().slice(0, 80) : undefined,
    amount: numAmount !== undefined && Number.isFinite(numAmount) ? numAmount : undefined,
    currency: typeof body.currency === 'string' ? body.currency.trim().slice(0, 10) : undefined,
    method: typeof body.method === 'string' ? body.method.trim().slice(0, 64) : undefined,
    status: typeof body.status === 'string' ? body.status.trim().slice(0, 40) : undefined,
    country: typeof body.country === 'string' ? body.country.trim().slice(0, 12) : undefined,
    details: typeof body.details === 'string' ? body.details.trim().slice(0, 400) : undefined,
    dedupKey:
      typeof body.dedupKey === 'string' && body.dedupKey.trim()
        ? `${targetUserId || 'u'}_${body.dedupKey.trim().slice(0, 80)}`
        : undefined,
  });
  res.json({
    ok: true,
    sent: outcome.sent,
    configured: outcome.configured,
    userNotified: Boolean(outcome.userNotified),
    skipped: Boolean(outcome.skipped),
  });
});

apiRouter.get('/telegram/link/status', requireAuth, async (req: AuthRequest, res: Response) => {
  const uid = req.user?.uid || '';
  const link = uid ? await telegramDirectoryStore.getLinkByUidAsync(uid) : null;
  const status = telegramBotService.getStatus();
  res.json({
    linked: Boolean(link),
    botConfigured: status.configured,
    linkedAt: link?.linkedAt || null,
    lastCommandAt: link?.lastCommandAt || null,
    telegramFirstName: link?.telegramFirstName || null,
  });
});

apiRouter.post('/telegram/link/create', requireAuth, rateLimit(60_000, 10), async (req: AuthRequest, res: Response) => {
  const uid = req.user?.uid;
  if (!uid) {
    res.status(401).json({ error: 'Utilisateur non authentifié.' });
    return;
  }
  const existing = await telegramDirectoryStore.getLinkByUidAsync(uid);
  const displayName =
    typeof req.body?.displayName === 'string' && req.body.displayName.trim()
      ? req.body.displayName.trim().slice(0, 120)
      : req.user?.name || req.user?.email?.split('@')[0] || 'Client BRIDGE';
  // Creating a code NEVER deletes or resets an existing binding until /link CODE is explicitly redeemed
  const result = telegramDirectoryStore.createLinkCode(uid, req.user?.email || '', displayName);
  res.json({ ...result, currentlyLinked: Boolean(existing) });
});

apiRouter.post('/telegram/link/unlink', requireAuth, async (req: AuthRequest, res: Response) => {
  const uid = req.user?.uid;
  if (!uid) {
    res.status(401).json({ error: 'Utilisateur non authentifié.' });
    return;
  }
  const unlinked = await telegramDirectoryStore.unlinkByUidAsync(uid);
  res.json({ ok: true, unlinked });
});

apiRouter.post('/telegram/sync/user', requireAuth, rateLimit(60_000, 20), (req: AuthRequest, res: Response) => {
  const uid = req.user?.uid;
  if (!uid) {
    res.status(401).json({ error: 'Utilisateur non authentifié.' });
    return;
  }
  const payload = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const snap = telegramDirectoryStore.saveUserSnapshot(uid, {
    ...payload,
    email: req.user?.email || payload.email,
  });
  res.json({ ok: true, syncedAt: snap.syncedAt });
});

apiRouter.post('/telegram/sync/admin', requireAuth, requireAdmin, rateLimit(60_000, 20), (req: AuthRequest, res: Response) => {
  const adminUid = req.user?.uid || 'admin';
  const payload = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const snap = telegramDirectoryStore.saveAdminSnapshot(adminUid, payload);
  res.json({
    ok: true,
    syncedAt: snap.syncedAt,
    usersCount: snap.users.length,
    transactionsCount: snap.transactions.length,
  });
});

apiRouter.get('/admin/telegram/status', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
  const requestOrigin = host ? `${proto}://${host}` : undefined;
  const status = telegramBotService.getStatus(requestOrigin);
  const webhookInfo = status.configured ? await telegramBotService.getWebhookDiagnostics(false) : null;
  res.json({ ...status, webhookInfo });
});

apiRouter.get('/admin/telegram/events', requireAuth, requireAdmin, (req: AuthRequest, res: Response) => {
  const limit = Number(req.query.limit) || 20;
  res.json({ events: telegramBotService.listRecentEvents(limit) });
});

apiRouter.get('/admin/telegram/audit', requireAuth, requireAdmin, (req: AuthRequest, res: Response) => {
  const limit = Number(req.query.limit) || 30;
  res.json({ logs: telegramDirectoryStore.listAuditLogs(limit) });
});

apiRouter.post('/admin/telegram/test', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const outcome = await telegramBotService.notify({
    type: 'ADMIN_TEST',
    title: 'Test de connexion réussi',
    userId: req.user?.uid,
    userEmail: req.user?.email,
    userName: req.user?.name || 'Administrateur BRIDGE',
    details: 'BRIDGE PAY CONTROL est connecté et prêt à superviser les comptes et opérations.',
  });
  res.json(outcome);
});

apiRouter.post('/admin/telegram/register-webhook', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
  const requestOrigin = host ? `${proto}://${host}` : undefined;
  const status = telegramBotService.getStatus(requestOrigin);
  const webhookUrl =
    typeof req.body?.webhookUrl === 'string' && req.body.webhookUrl.trim()
      ? req.body.webhookUrl.trim()
      : status.webhookUrlHint;
  const result = await telegramBotService.registerWebhook(webhookUrl);
  res.status(result.ok ? 200 : 400).json({ ...result, webhookUrl });
});

async function settleDirectDepositInFirestore(
  providerReference: string,
  session: DepositSessionRecord,
): Promise<{ settledNow: boolean; alreadyCredited: boolean; txId?: string }> {
  if (!isAdminDbConfigured() || !session.userId || session.linkToken) {
    return { settledNow: false, alreadyCredited: Boolean(session.credited) };
  }
  const uid = session.userId;
  const safeIdem = (session.idempotencyKey || providerReference).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  const safeProviderRef = providerReference.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 96);
  const txId = session.firestoreTxId || `tx_dep_${safeIdem}`;
  const reference = (session.merchantReference || `DEP-${safeIdem.slice(0, 10).toUpperCase()}`).slice(0, 64);

  // Secondary cross-ID idempotency guard: block double credit even if a legacy client wrote a different doc ID for the same providerReference
  const existingByProviderRef = await adminDb
    .collection('transactions')
    .where('userId', '==', uid)
    .where('providerReference', '==', providerReference)
    .limit(1)
    .get();
  if (!existingByProviderRef.empty) {
    try {
      paymentService.confirmCredit(providerReference, uid, existingByProviderRef.docs[0].id);
    } catch {
      // Ignore if session expired in memory
    }
    return { settledNow: false, alreadyCredited: true, txId: existingByProviderRef.docs[0].id };
  }

  let settledNow = false;
  let alreadyCredited = false;

  await adminDb.runTransaction(async (tx) => {
    const txRef = adminDb.collection('transactions').doc(txId);
    const legacyClientTxRef = adminDb.collection('transactions').doc(`tx_dep_bridgepay_${safeProviderRef}`.slice(0, 128));
    const [existingTx, existingLegacyTx] = await Promise.all([
      tx.get(txRef),
      tx.get(legacyClientTxRef),
    ]);
    if (existingTx.exists || existingLegacyTx.exists) {
      alreadyCredited = true;
      return;
    }

    const userRef = adminDb.collection('users').doc(uid);
    const walletRef = adminDb.collection('wallets').doc(uid);
    const settingsRef = adminDb.collection('system_settings').doc('global');
    const [userSnap, walletSnap, settingsSnap] = await Promise.all([
      tx.get(userRef),
      tx.get(walletRef),
      tx.get(settingsRef),
    ]);
    if (!walletSnap.exists) return;

    const userData = userSnap.exists ? (userSnap.data() as UserProfile) : null;
    const walletData = walletSnap.data() as Record<string, unknown>;
    const settingsData = settingsSnap.exists ? (settingsSnap.data() as SystemSettings) : null;
    const treasuryUid =
      settingsData?.adminTreasuryUid && settingsData.adminTreasuryUid !== uid
        ? settingsData.adminTreasuryUid
        : undefined;
    const treasuryRef = treasuryUid ? adminDb.collection('wallets').doc(treasuryUid) : null;
    const treasurySnap = treasuryRef ? await tx.get(treasuryRef) : null;

    // Fetch open debts outside or via query
    const debtsQuerySnap = await adminDb
      .collection('debts')
      .where('userId', '==', uid)
      .get();
    const openDebts = debtsQuerySnap.docs
      .map((d) => ({ ref: d.ref, data: d.data() as Record<string, unknown> }))
      .filter((d) => ['PENDING', 'PARTIAL', 'OVERDUE'].includes(String(d.data.status || '')) && Number(d.data.remainingAmount || 0) > 0)
      .sort((a, b) => String(a.data.createdAt || '').localeCompare(String(b.data.createdAt || '')));

    const totalOpenDebt = openDebts.reduce((sum, d) => sum + Number(d.data.remainingAmount || 0), 0);
    const breakdown = calculateDepositBreakdown(
      session.expectedAmount,
      session.method,
      userData,
      settingsData,
      totalOpenDebt,
    );

    const now = new Date().toISOString();
    const currency = session.expectedCurrency || String(walletData.primaryCurrency || 'XAF');
    const userFullName = userData
      ? `${userData.firstName || ''} ${userData.lastName || ''}`.trim() || 'Client BRIDGE'
      : 'Client BRIDGE';

    const beforeBalance = Number(walletData.availableBalance || 0);
    const afterBalance = Math.round((beforeBalance + breakdown.netCreditedToWallet) * 100) / 100;

    tx.update(walletRef, {
      availableBalance: afterBalance,
      totalDeposited: Math.round((Number(walletData.totalDeposited || 0) + breakdown.netCreditedToWallet) * 100) / 100,
      totalFees: Math.round((Number(walletData.totalFees || 0) + breakdown.bridgeFee) * 100) / 100,
      updatedAt: now,
    });

    let treasuryRunningBal = treasurySnap?.exists ? Number((treasurySnap.data() as Record<string, unknown>).availableBalance || 0) : 0;
    let treasuryTotalReceived = treasurySnap?.exists ? Number((treasurySnap.data() as Record<string, unknown>).totalReceived || 0) : 0;
    let treasuryTotalFees = treasurySnap?.exists ? Number((treasurySnap.data() as Record<string, unknown>).totalFees || 0) : 0;

    // Credit BRIDGE deposit fee to admin revenue wallet if enabled
    if (breakdown.bridgeFee > 0 && treasuryRef && treasurySnap?.exists && treasuryUid) {
      const feeBefore = treasuryRunningBal;
      treasuryRunningBal = Math.round((feeBefore + breakdown.bridgeFee) * 100) / 100;
      treasuryTotalReceived = Math.round((treasuryTotalReceived + breakdown.bridgeFee) * 100) / 100;
      treasuryTotalFees = Math.round((treasuryTotalFees + breakdown.bridgeFee) * 100) / 100;

      const feeTxId = `tx_dep_fee_${txId}`.slice(0, 128);
      tx.set(adminDb.collection('transactions').doc(feeTxId), {
        id: feeTxId,
        reference: `FEE-${reference.slice(0, 40)}`,
        userId: treasuryUid,
        type: 'DEPOSIT',
        amount: breakdown.bridgeFee,
        fee: 0,
        netAmount: breakdown.bridgeFee,
        currency,
        senderName: userFullName.slice(0, 120),
        recipientName: 'Revenus Commissions BRIDGE',
        method: 'Commission BRIDGE Dépôt',
        status: 'COMPLETED',
        riskScore: 0,
        idempotencyKey: `dep_fee_${txId}`.slice(0, 128),
        relatedUserId: uid,
        adminFeeRecipientId: treasuryUid,
        commissionRate: breakdown.feePercent,
        commissionSource: breakdown.source,
        bridgeFeeType: 'DEPOSIT_FEE',
        providerReference,
        createdAt: now,
        updatedAt: now,
      });

      const feeLedId = `led_dfee_${txId}`.slice(0, 128);
      tx.set(adminDb.collection('ledger_entries').doc(feeLedId), {
        id: feeLedId,
        userId: treasuryUid,
        transactionId: feeTxId,
        reference: `FEE-${reference.slice(0, 40)}`,
        entryType: 'CREDIT',
        accountBucket: 'AVAILABLE',
        amount: breakdown.bridgeFee,
        currency,
        balanceBefore: feeBefore,
        balanceAfter: treasuryRunningBal,
        description: `Frais BRIDGE dépôt (${session.method}) - ${userFullName}`.slice(0, 240),
        createdAt: now,
      });
    }

    // Deduct active debts in FIFO order
    let debtToApply = breakdown.debtDeducted;
    let totalDebtApplied = 0;
    for (const d of openDebts) {
      if (debtToApply <= 0) break;
      const curRem = Number(d.data.remainingAmount || 0);
      const cut = Math.min(curRem, debtToApply);
      const nextPaid = Math.round((Number(d.data.paidAmount || 0) + cut) * 100) / 100;
      const nextRem = Math.max(0, Math.round((curRem - cut) * 100) / 100);
      tx.update(d.ref, {
        paidAmount: nextPaid,
        remainingAmount: nextRem,
        status: nextRem <= 0 ? 'PAID' : 'PARTIAL',
        updatedAt: now,
      });
      const dpId = `dp_${txId}_${String(d.data.id || '').slice(0, 16)}`.slice(0, 128);
      tx.set(adminDb.collection('debt_payments').doc(dpId), {
        id: dpId,
        debtId: String(d.data.id || d.ref.id),
        userId: uid,
        amount: cut,
        currency,
        reference: `RCV-${reference.slice(0, 40)}`,
        note: `Recouvrement automatique sur dépôt ${reference}`.slice(0, 240),
        createdAt: now,
      });
      debtToApply = Math.max(0, Math.round((debtToApply - cut) * 100) / 100);
      totalDebtApplied = Math.round((totalDebtApplied + cut) * 100) / 100;
    }

    if (totalDebtApplied > 0 && treasuryRef && treasurySnap?.exists && treasuryUid) {
      const debtBefore = treasuryRunningBal;
      treasuryRunningBal = Math.round((debtBefore + totalDebtApplied) * 100) / 100;
      treasuryTotalReceived = Math.round((treasuryTotalReceived + totalDebtApplied) * 100) / 100;
      const rcvTxId = `tx_rcv_${txId}`.slice(0, 128);
      tx.set(adminDb.collection('transactions').doc(rcvTxId), {
        id: rcvTxId,
        reference: `RCV-${reference.slice(0, 40)}`,
        userId: treasuryUid,
        type: 'DEBT_REPAYMENT',
        amount: totalDebtApplied,
        fee: 0,
        netAmount: totalDebtApplied,
        currency,
        senderName: userFullName.slice(0, 120),
        recipientName: 'Trésorerie Admin BRIDGE',
        method: 'Coupure dette auto',
        status: 'COMPLETED',
        riskScore: 0,
        idempotencyKey: `rcv_${txId}`.slice(0, 128),
        relatedUserId: uid,
        createdAt: now,
        updatedAt: now,
      });
    }

    if (
      (breakdown.bridgeFee > 0 || totalDebtApplied > 0) &&
      treasuryRef &&
      treasurySnap?.exists
    ) {
      tx.update(treasuryRef, {
        availableBalance: treasuryRunningBal,
        totalReceived: treasuryTotalReceived,
        totalFees: treasuryTotalFees,
        updatedAt: now,
      });
    }

    tx.set(txRef, {
      id: txId,
      reference,
      userId: uid,
      type: 'DEPOSIT',
      amount: breakdown.grossAmount,
      fee: breakdown.bridgeFee,
      netAmount: breakdown.netCreditedToWallet,
      currency,
      senderName: session.method.slice(0, 120),
      recipientName: userFullName.slice(0, 120),
      countryFrom: userData?.country || 'CM',
      countryTo: userData?.country || 'CM',
      method: session.method.slice(0, 64),
      status: 'COMPLETED',
      riskScore: 4,
      idempotencyKey: (session.idempotencyKey || providerReference).slice(0, 128),
      ...(totalDebtApplied > 0 ? { debtDeducted: totalDebtApplied } : {}),
      providerFee: breakdown.providerFee,
      ...(breakdown.bridgeFee > 0 && treasuryUid ? { adminFeeRecipientId: treasuryUid } : {}),
      ...(breakdown.bridgeFee > 0 ? { commissionRate: breakdown.feePercent, commissionSource: breakdown.source, bridgeFeeType: 'DEPOSIT_FEE' } : {}),
      providerReference,
      createdAt: now,
      updatedAt: now,
    });

    const ledId = `led_dep_${safeIdem}`.slice(0, 128);
    tx.set(adminDb.collection('ledger_entries').doc(ledId), {
      id: ledId,
      userId: uid,
      transactionId: txId,
      reference,
      entryType: 'CREDIT',
      accountBucket: 'AVAILABLE',
      amount: breakdown.netCreditedToWallet,
      currency,
      balanceBefore: beforeBalance,
      balanceAfter: afterBalance,
      description: `Dépôt automatique confirmé via ${session.method} (${reference})`.slice(0, 240),
      createdAt: now,
    });

    const notifId = `ntf_dep_${safeIdem}`.slice(0, 128);
    tx.set(adminDb.collection('notifications').doc(notifId), {
      id: notifId,
      userId: uid,
      category: 'TRANSACTION',
      title: 'Dépôt confirmé automatiquement',
      message: `Votre dépôt de ${breakdown.grossAmount} ${currency} (${reference}) a été confirmé. Crédit net : ${breakdown.netCreditedToWallet} ${currency}.`.slice(0, 400),
      read: false,
      createdAt: now,
    });

    settledNow = true;
  });

  if (settledNow || alreadyCredited) {
    try {
      paymentService.confirmCredit(providerReference, uid, txId);
    } catch {
      // Ignore if session expired in memory
    }
  }

  return { settledNow, alreadyCredited, txId };
}

async function settlePayoutInFirestore(
  providerReference: string,
  outcome: 'COMPLETED' | 'FAILED',
  session: PayoutSessionRecord,
  failureReason?: string,
): Promise<{ settledNow: boolean; alreadySettled: boolean; txId?: string }> {
  if (!isAdminDbConfigured() || !session.userId) {
    return { settledNow: false, alreadySettled: Boolean(session.settled) };
  }
  const uid = session.userId;
  let txId = session.firestoreTxId;
  if (!txId && session.idempotencyKey) {
    const safeIdem = session.idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
    const candidateId = session.isAdminPayout ? `tx_admw_${safeIdem}` : `tx_wdr_${safeIdem}`;
    const snap = await adminDb.collection('transactions').doc(candidateId).get();
    if (snap.exists) txId = candidateId;
  }
  if (!txId) {
    return { settledNow: false, alreadySettled: Boolean(session.settled) };
  }

  let settledNow = false;
  let alreadySettled = false;

  await adminDb.runTransaction(async (tx) => {
    const txRef = adminDb.collection('transactions').doc(txId!);
    const walletRef = adminDb.collection('wallets').doc(uid);
    const [txSnap, walletSnap] = await Promise.all([tx.get(txRef), tx.get(walletRef)]);
    if (!txSnap.exists || !walletSnap.exists) return;

    const currentTx = txSnap.data() as Record<string, unknown>;
    const currentStatus = String(currentTx.status || '');
    if (currentStatus !== 'PENDING') {
      alreadySettled = true;
      return;
    }

    const walletData = walletSnap.data() as Record<string, unknown>;
    const now = new Date().toISOString();
    const txAmount = Number(currentTx.amount || 0);
    const txFee = Number(currentTx.fee || 0);
    const txNet = Number(currentTx.netAmount || 0);
    const currency = String(currentTx.currency || session.expectedCurrency || 'XAF');
    const reference = String(currentTx.reference || session.merchantReference);
    const pendingBefore = Number(walletData.pendingBalance || 0);
    const pendingAfter = Math.max(0, Math.round((pendingBefore - txAmount) * 100) / 100);

    if (outcome === 'COMPLETED') {
      const treasuryUid =
        typeof currentTx.adminFeeRecipientId === 'string' && currentTx.adminFeeRecipientId !== uid
          ? currentTx.adminFeeRecipientId
          : session.treasuryUid && session.treasuryUid !== uid
            ? session.treasuryUid
            : undefined;
      const treasuryRef = txFee > 0 && treasuryUid ? adminDb.collection('wallets').doc(treasuryUid) : null;
      const treasurySnap = treasuryRef ? await tx.get(treasuryRef) : null;

      tx.update(walletRef, {
        pendingBalance: pendingAfter,
        totalWithdrawn: Math.round((Number(walletData.totalWithdrawn || 0) + txNet) * 100) / 100,
        totalFees: Math.round((Number(walletData.totalFees || 0) + txFee) * 100) / 100,
        updatedAt: now,
      });

      tx.update(txRef, {
        status: 'COMPLETED',
        providerReference,
        updatedAt: now,
      });

      const ledId = `led_wdr_ok_${txId}`.slice(0, 128);
      tx.set(adminDb.collection('ledger_entries').doc(ledId), {
        id: ledId,
        userId: uid,
        transactionId: txId,
        reference,
        entryType: 'DEBIT',
        accountBucket: 'PENDING',
        amount: txAmount,
        currency,
        balanceBefore: pendingBefore,
        balanceAfter: pendingAfter,
        description: `Retrait confirmé vers ${String(currentTx.recipientName || '')} (${reference})`.slice(0, 240),
        createdAt: now,
      });

      // Automatically credit BRIDGE withdrawal commission to Admin revenue wallet
      if (txFee > 0 && treasuryRef && treasurySnap?.exists && treasuryUid) {
        const feeTxId = `tx_fee_${txId}`.slice(0, 128);
        const existingFee = await tx.get(adminDb.collection('transactions').doc(feeTxId));
        if (!existingFee.exists) {
          const tData = treasurySnap.data() as Record<string, unknown>;
          const tBefore = Number(tData.availableBalance || 0);
          const tAfter = Math.round((tBefore + txFee) * 100) / 100;
          tx.update(treasuryRef, {
            availableBalance: tAfter,
            totalReceived: Math.round((Number(tData.totalReceived || 0) + txFee) * 100) / 100,
            totalFees: Math.round((Number(tData.totalFees || 0) + txFee) * 100) / 100,
            updatedAt: now,
          });
          tx.set(adminDb.collection('transactions').doc(feeTxId), {
            id: feeTxId,
            reference: `COM-${reference.slice(0, 40)}`,
            userId: treasuryUid,
            type: 'DEPOSIT',
            amount: txFee,
            fee: 0,
            netAmount: txFee,
            currency,
            senderName: String(currentTx.senderName || 'Client BRIDGE').slice(0, 120),
            recipientName: 'Revenus Commissions BRIDGE',
            method: 'Commission BRIDGE Retrait',
            status: 'COMPLETED',
            riskScore: 0,
            idempotencyKey: `wdr_com_${txId}`.slice(0, 128),
            relatedUserId: uid,
            adminFeeRecipientId: treasuryUid,
            ...(typeof currentTx.commissionRate === 'number' ? { commissionRate: currentTx.commissionRate } : {}),
            ...(typeof currentTx.commissionSource === 'string' ? { commissionSource: currentTx.commissionSource } : {}),
            bridgeFeeType: 'WITHDRAWAL_COMMISSION',
            providerReference,
            createdAt: now,
            updatedAt: now,
          });
          const feeLedId = `led_fee_${txId}`.slice(0, 128);
          tx.set(adminDb.collection('ledger_entries').doc(feeLedId), {
            id: feeLedId,
            userId: treasuryUid,
            transactionId: feeTxId,
            reference: `COM-${reference.slice(0, 40)}`,
            entryType: 'CREDIT',
            accountBucket: 'AVAILABLE',
            amount: txFee,
            currency,
            balanceBefore: tBefore,
            balanceAfter: tAfter,
            description: `Commission BRIDGE retrait (${reference})`.slice(0, 240),
            createdAt: now,
          });
        }
      }

      const notifId = `ntf_wdr_ok_${txId}`.slice(0, 128);
      tx.set(adminDb.collection('notifications').doc(notifId), {
        id: notifId,
        userId: uid,
        category: 'TRANSACTION',
        title: 'Retrait confirmé et transféré',
        message: `Votre retrait de ${txNet} ${currency} (${reference}) a été transféré avec succès.`.slice(0, 400),
        read: false,
        createdAt: now,
      });
    } else {
      const availBefore = Number(walletData.availableBalance || 0);
      const availAfter = Math.round((availBefore + txAmount) * 100) / 100;
      tx.update(walletRef, {
        availableBalance: availAfter,
        pendingBalance: pendingAfter,
        updatedAt: now,
      });
      tx.update(txRef, {
        status: 'FAILED',
        providerReference,
        updatedAt: now,
      });
      const ledId = `led_wdr_fail_${txId}`.slice(0, 128);
      tx.set(adminDb.collection('ledger_entries').doc(ledId), {
        id: ledId,
        userId: uid,
        transactionId: txId,
        reference,
        entryType: 'CREDIT',
        accountBucket: 'AVAILABLE',
        amount: txAmount,
        currency,
        balanceBefore: availBefore,
        balanceAfter: availAfter,
        description: `Libération automatique suite échec retrait (${reference}) : ${failureReason || 'Transfert refusé'}`.slice(0, 240),
        createdAt: now,
      });
      const notifId = `ntf_wdr_fail_${txId}`.slice(0, 128);
      tx.set(adminDb.collection('notifications').doc(notifId), {
        id: notifId,
        userId: uid,
        category: 'TRANSACTION',
        title: 'Retrait non abouti — Fonds recrédités',
        message: `Le retrait ${reference} n'a pas abouti. ${txAmount} ${currency} ont été recrédités sur votre solde disponible.`.slice(0, 400),
        read: false,
        createdAt: now,
      });
    }

    settledNow = true;
  });

  if (settledNow || alreadySettled) {
    try {
      paymentService.confirmPayoutSettlement(providerReference, outcome, uid, txId);
    } catch {
      // Ignore if session expired in memory
    }
  }

  return { settledNow, alreadySettled, txId };
}

async function processIncomingWebhook(providerDefault: string, req: RawBodyRequest, res: Response) {
  const rawBody =
    typeof req.rawBody === 'string' && req.rawBody.length > 0
      ? req.rawBody
      : typeof req.body === 'string'
        ? req.body
        : JSON.stringify(req.body || {});
  let parsed: Record<string, unknown> = {};
  try {
    parsed =
      typeof req.body === 'object' && req.body !== null
        ? (req.body as Record<string, unknown>)
        : JSON.parse(rawBody || '{}');
  } catch {
    res.status(400).json({ error: 'Payload webhook invalide.' });
    return;
  }

  const provider = String(req.query.provider || providerDefault);
  const webhookType = typeof req.query.type === 'string' ? req.query.type : undefined;
  const result = await paymentService.handleWebhookAsync(
    provider,
    rawBody,
    req.headers as Record<string, string | string[] | undefined>,
    parsed,
    webhookType,
  );
  if (!result.accepted) {
    void telegramBotService
      .notify({
        type: 'WEBHOOK_REJECTED',
        title: 'Signature webhook rejetée',
        method: provider,
        details: `Webhook ${webhookType || 'payment'} bloqué (signature invalide).`,
        dedupKey: `wh_rej_${provider}_${Math.floor(Date.now() / 60_000)}`,
      }, { cooldownMs: 60_000 })
      .catch(() => {});
    res.status(401).json({ error: 'Signature webhook invalide.', event: result.record });
    return;
  }

  if (result.verifiedTransaction && (result.verifiedTransaction.status === 'COMPLETED' || result.verifiedTransaction.status === 'FAILED')) {
    const isPayout = Boolean(result.payoutSession) || webhookType === 'payout' || webhookType === 'transfer';
    const vt = result.verifiedTransaction;
    const isOk = vt.status === 'COMPLETED';
    let paymentLinkSettledViaWebhook = false;

    if (isPayout && result.payoutSession) {
      if (!isAdminDbConfigured()) {
        paymentService.markWebhookUnsettled(vt.providerReference);
        console.error('[SasPay WEBHOOK] Règlement retrait impossible : Firebase Admin non configuré.', {
          providerReference: vt.providerReference,
          status: vt.status,
        });
      } else {
        try {
          await settlePayoutInFirestore(
            result.payoutSession.providerReference,
            isOk ? 'COMPLETED' : 'FAILED',
            result.payoutSession,
            vt.failureReason,
          );
        } catch (settleErr) {
          paymentService.markWebhookUnsettled(vt.providerReference);
          console.error(
            'Webhook payout settlement failed (will retry):',
            settleErr instanceof Error ? settleErr.message : 'settlement_error',
          );
        }
      }
    } else if (!isPayout && isOk && vt.verified) {
      const linkSession =
        (result.depositSession?.linkToken ? result.depositSession : undefined) ||
        (await loadOrHydratePaymentLinkSession(vt.providerReference));
      if (linkSession && linkSession.linkToken) {
        try {
          const receiptFallback: Record<string, unknown> = {
            reference: linkSession.merchantReference || vt.providerReference,
            providerReference: vt.providerReference,
            token: linkSession.linkToken,
            sellerUid: linkSession.sellerUid || '',
            sellerName: linkSession.sellerName || 'Marchand BRIDGE',
            title: linkSession.title || 'Paiement BRIDGE',
            payerName: linkSession.payerName || 'Client BRIDGE',
            payerEmail: linkSession.payerEmail || '',
            payerPhone: linkSession.payerPhone || '',
            amount: linkSession.expectedAmount,
            currency: linkSession.expectedCurrency,
            method: linkSession.method,
            ...(paymentService.getGuestReceipt(vt.providerReference) || {}),
          };
          await settlePaymentLinkSession(vt.providerReference, linkSession, receiptFallback);
          paymentService.saveGuestReceipt(vt.providerReference, {
            ...receiptFallback,
            status: 'COMPLETED',
            verified: true,
            paidAt: new Date().toISOString(),
          });
          paymentLinkSettledViaWebhook = true;
        } catch (settleErr) {
          paymentService.markWebhookUnsettled(vt.providerReference);
          console.error(
            'Webhook payment link settlement failed (will retry):',
            settleErr instanceof Error ? settleErr.message : 'settlement_error',
          );
        }
      } else if (result.depositSession && result.depositSession.userId) {
        if (!isAdminDbConfigured()) {
          paymentService.markWebhookUnsettled(vt.providerReference);
          console.error('[SasPay WEBHOOK] Crédit dépôt impossible : Firebase Admin non configuré.', {
            providerReference: vt.providerReference,
            userId: result.depositSession.userId,
          });
        } else {
          try {
            await settleDirectDepositInFirestore(vt.providerReference, result.depositSession);
          } catch (settleErr) {
            paymentService.markWebhookUnsettled(vt.providerReference);
            console.error(
              'Webhook direct deposit settlement failed (will retry):',
              settleErr instanceof Error ? settleErr.message : 'settlement_error',
            );
          }
        }
      } else {
        console.warn('[SasPay WEBHOOK UNMATCHED] Transaction vérifiée sans session locale correspondante.', {
          providerReference: vt.providerReference,
          status: vt.status,
          amount: vt.amount,
          currency: vt.currency,
        });
      }
    } else if (isPayout && !result.payoutSession) {
      console.warn('[SasPay WEBHOOK UNMATCHED] Retrait reçu sans session payout locale correspondante.', {
        providerReference: vt.providerReference,
        status: vt.status,
      });
    }

    if (!paymentLinkSettledViaWebhook) {
      void telegramBotService
        .notify({
          type: isPayout
            ? isOk
              ? 'WITHDRAWAL_COMPLETED'
              : 'WITHDRAWAL_FAILED'
            : isOk
              ? 'DEPOSIT_COMPLETED'
              : 'DEPOSIT_FAILED',
          title: isPayout
            ? isOk
              ? 'Retrait confirmé (webhook)'
              : 'Retrait échoué (webhook)'
            : isOk
              ? 'Dépôt confirmé (webhook)'
              : 'Dépôt échoué (webhook)',
          reference: vt.providerReference,
          amount: vt.amount,
          currency: vt.currency,
          method: provider,
          status: vt.status,
          dedupKey: `${isPayout ? 'wdr' : 'dep'}_term_${vt.providerReference}`,
        })
        .catch(() => {});
    }
  }

  res.status(200).json({
    received: true,
    duplicate: result.duplicate,
    alreadyVerified: result.alreadyVerified,
    ...(result.testEvent ? { testEvent: true } : {}),
    verifiedTransaction: result.verifiedTransaction
      ? {
          providerReference: result.verifiedTransaction.providerReference,
          status: result.verifiedTransaction.status,
          verified: result.verifiedTransaction.verified,
        }
      : undefined,
    event: result.record,
  });
}

// Generic Webhook Endpoint (/webhooks/payment)
webhookRouter.post('/payment', rateLimit(60_000, 120, 'wh_payment'), async (req: RawBodyRequest, res: Response) => {
  await processIncomingWebhook('bridgepay', req, res);
});

// Dedicated BRIDGE PAY Webhook Endpoint (/webhooks/bridgepay)
webhookRouter.get('/bridgepay', (_req: Request, res: Response) => {
  const cfg = getPaymentConfig();
  res.status(200).json({
    ok: true,
    provider: 'bridgepay',
    mode: cfg.bridgePay.isLiveReady ? 'LIVE' : cfg.bridgePay.env,
    apiConfigured: cfg.bridgePay.isConfigured,
    webhookSecretConfigured: cfg.bridgePay.isWebhookSecretConfigured,
    liveReady: cfg.bridgePay.isLiveReady,
    message: 'Endpoint webhook BRIDGE PAY actif.',
  });
});

webhookRouter.post('/bridgepay', rateLimit(60_000, 120, 'wh_bridgepay'), async (req: RawBodyRequest, res: Response) => {
  await processIncomingWebhook('bridgepay', req, res);
});

// Dedicated Telegram Bot Webhook Endpoint (/webhooks/telegram)
webhookRouter.post('/telegram', rateLimit(60_000, 120, 'wh_telegram'), async (req: Request, res: Response) => {
  const secretHeader = String(req.headers['x-telegram-bot-api-secret-token'] || '');
  const result = await telegramBotService.handleWebhookUpdate(req.body || {}, secretHeader);
  if (!result.accepted) {
    res.status(result.reason === 'Unauthorized chat' ? 403 : 401).json({ ok: false, error: result.reason });
    return;
  }
  res.status(200).json({ ok: true });
});

let autoSettlementTimer: NodeJS.Timeout | null = null;
let autoSettlementRunning = false;
let lastFirestoreHydrateAt = 0;
let firestoreBackoffUntil = 0;

async function hydratePendingLinkSessionsFromFirestore(): Promise<void> {
  if (!isAdminDbConfigured()) return;
  const now = Date.now();
  if (now < firestoreBackoffUntil || now - lastFirestoreHydrateAt < 30_000) {
    return;
  }
  lastFirestoreHydrateAt = now;
  try {
    const snap = await adminDb
      .collection('payment_link_sessions')
      .where('status', '==', 'PENDING')
      .limit(25)
      .get();
    const maxAgeMs = 45 * 60_000;
    for (const docSnap of snap.docs) {
      const data = docSnap.data() as Record<string, unknown>;
      const ref = String(data.providerReference || docSnap.id);
      if (data.credited) continue;
      const createdAt = String(data.createdAt || '');
      const createdMs = new Date(createdAt).getTime();
      if (Number.isFinite(createdMs) && now - createdMs > maxAgeMs) continue;
      if (!data.linkToken) continue;
      paymentService.hydrateDepositSession({
        providerReference: ref,
        merchantReference: data.merchantReference ? String(data.merchantReference) : undefined,
        idempotencyKey: String(data.idempotencyKey || `hydrated_${ref}`),
        provider: String(data.provider || 'bridgepay'),
        mode: data.mode === 'TEST' ? 'TEST' : 'LIVE',
        expectedAmount: Number(data.expectedAmount || 0),
        expectedCurrency: String(data.expectedCurrency || 'XAF').toUpperCase(),
        method: String(data.method || 'MOBILE_MONEY'),
        status: 'PENDING',
        credited: false,
        creditLock: false,
        linkToken: String(data.linkToken),
        sellerUid: data.sellerUid ? String(data.sellerUid) : undefined,
        sellerName: data.sellerName ? String(data.sellerName) : undefined,
        payerName: data.payerName ? String(data.payerName) : undefined,
        payerEmail: data.payerEmail ? String(data.payerEmail) : undefined,
        payerPhone: data.payerPhone ? String(data.payerPhone) : undefined,
        title: data.title ? String(data.title) : undefined,
        quantity: data.quantity ? Number(data.quantity) : undefined,
        createdAt: createdAt || new Date().toISOString(),
      });
    }
  } catch (err) {
    if (isFirebaseCredentialError(err)) {
      firestoreBackoffUntil = now + 5 * 60_000;
    }
  }
}

export function startPaymentLinkAutoSettlementWorker(): void {
  if (autoSettlementTimer) return;
  autoSettlementTimer = setInterval(() => {
    if (autoSettlementRunning) return;
    if (!isAdminDbConfigured()) return;
    autoSettlementRunning = true;
    void (async () => {
      try {
        await hydratePendingLinkSessionsFromFirestore();
        const pending = paymentService.listPendingPaymentLinkSessions(45 * 60_000).slice(0, 10);
        for (const session of pending) {
          if (session.credited) continue;
          try {
            const verification = await paymentService.verify('bridgepay', session.providerReference);
            if (verification.status === 'COMPLETED' && verification.verified) {
              const receiptFallback = buildLinkReceiptFallback(session.providerReference, session);
              await settlePaymentLinkSession(session.providerReference, session, receiptFallback);
              paymentService.saveGuestReceipt(session.providerReference, {
                ...receiptFallback,
                status: 'COMPLETED',
                verified: true,
                paidAt: new Date().toISOString(),
              });
            } else if (verification.status === 'FAILED') {
              paymentService.markDepositSessionFailed(session.providerReference);
              await adminDb
                .collection('payment_link_sessions')
                .doc(session.providerReference)
                .set({ status: 'FAILED', updatedAt: new Date().toISOString() }, { merge: true })
                .catch(() => {});
            }
          } catch (err) {
            if (isFirebaseCredentialError(err)) {
              firestoreBackoffUntil = Date.now() + 5 * 60_000;
              break;
            }
          }
        }

        // Also auto-settle pending direct user deposits
        const pendingDirectDeposits = paymentService.listPendingDirectDepositSessions(45 * 60_000).slice(0, 8);
        for (const depSess of pendingDirectDeposits) {
          if (depSess.credited) continue;
          try {
            const verification = await paymentService.verify('bridgepay', depSess.providerReference);
            if (verification.status === 'COMPLETED' && verification.verified) {
              await settleDirectDepositInFirestore(depSess.providerReference, depSess);
            } else if (verification.status === 'FAILED') {
              paymentService.markDepositSessionFailed(depSess.providerReference);
            }
          } catch (err) {
            if (isFirebaseCredentialError(err)) {
              firestoreBackoffUntil = Date.now() + 5 * 60_000;
              break;
            }
          }
        }

        // Also auto-settle pending user and admin payouts
        const pendingPayouts = paymentService.listPendingPayoutSessions(90 * 60_000).slice(0, 8);
        for (const paySess of pendingPayouts) {
          if (paySess.settled) continue;
          try {
            const verification = await paymentService.verifyPayout('bridgepay', paySess.providerReference);
            if (verification.status === 'COMPLETED' || verification.status === 'FAILED') {
              await settlePayoutInFirestore(
                paySess.providerReference,
                verification.status,
                paySess,
                verification.failureReason,
              );
            }
          } catch (err) {
            if (isFirebaseCredentialError(err)) {
              firestoreBackoffUntil = Date.now() + 5 * 60_000;
              break;
            }
          }
        }
      } finally {
        autoSettlementRunning = false;
      }
    })();
  }, 5_000);
  autoSettlementTimer.unref();
}
