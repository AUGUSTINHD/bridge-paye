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
import { paymentService, type DepositSessionRecord } from '../services/payments/PaymentService.ts';
import { BridgePayProvider, verifyBridgePayWebhookPayload } from '../services/payments/BridgePayProvider.ts';
import { ProviderGatewayError, sanitizeBridgeErrorMessage } from '../services/payments/PaymentProviderInterface.ts';
import { detectOutboundIp } from '../services/payments/proxyFetch.ts';
import { providerManager } from '../services/payments/ProviderManager.ts';
import { evaluateTransactionRisk } from '../services/risk/RiskScoringService.ts';
import { telegramBotService, type TelegramEventType } from '../services/telegram/TelegramBotService.ts';
import { telegramDirectoryStore } from '../services/telegram/TelegramDirectoryStore.ts';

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

apiRouter.get('/providers/status', (req: Request, res: Response) => {
  syncProjectEnvIfChanged(true);
  const cfg = getPaymentConfig();
  const envDiag = getEnvLoadDiagnostics();
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
  const baseOrigin = cfg.isAppUrlConfigured
    ? cfg.appUrl.replace(/\/+$/, '')
    : host
      ? `${proto}://${host}`
      : cfg.appUrl.replace(/\/+$/, '');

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
    const { provider, reference, idempotencyKey, amount, currency, method, description, customerPhone } = req.body || {};
    const numAmount = Number(amount);
    const cleanRef = typeof reference === 'string' ? reference.trim() : '';
    const cleanIdem = typeof idempotencyKey === 'string' ? idempotencyKey.trim() : '';
    const cleanCurrency = typeof currency === 'string' && /^[A-Z]{3,8}$/.test(currency.trim()) ? currency.trim() : 'XAF';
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

    const result = await paymentService.initiate(
      'bridgepay',
      {
        reference: cleanRef,
        idempotencyKey: cleanIdem,
        amount: Math.round(numAmount * 100) / 100,
        currency: cleanCurrency,
        method: String(method || 'MTN_MOMO').slice(0, 64),
        customerEmail: req.user?.email || '',
        customerPhone: typeof customerPhone === 'string' ? customerPhone.trim().slice(0, 32) : undefined,
        customerName: req.user?.name || req.user?.email || 'Client BRIDGE',
        description: String(description || 'Dépôt BRIDGE').slice(0, 200),
      },
      req.user?.uid,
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
        method: String(method || 'MTN_MOMO').slice(0, 64),
        status: result.status,
      })
      .catch(() => {});

    res.json({
      ...result,
      provider: 'bridgepay',
      message: sanitizeBridgeErrorMessage(result.message, 'Paiement initié via BRIDGE PAY.'),
    });
  } catch (error) {
    if (error instanceof ProviderGatewayError) {
      console.warn('Payment gateway notice:', error.diagnosticCode || error.httpStatus);
      res.status(error.httpStatus).json({ error: sanitizeBridgeErrorMessage(error.message) });
      return;
    }
    console.error('Payment initiation error:', error);
    res.status(502).json({ error: 'Le service de paiement BRIDGE est temporairement indisponible. Veuillez réessayer.' });
  }
});

apiRouter.post('/payments/payout', requireAuth, rateLimit(60_000, 15), async (req: AuthRequest, res: Response) => {
  try {
    const { provider, reference, idempotencyKey, amount, currency, recipientAccount, recipientName, channel, country } = req.body || {};
    const numAmount = Number(amount);
    const cleanRef = typeof reference === 'string' ? reference.trim() : '';
    const cleanIdem = typeof idempotencyKey === 'string' ? idempotencyKey.trim() : '';
    const cleanAccount = typeof recipientAccount === 'string' ? recipientAccount.trim() : '';
    const cleanCurrency = typeof currency === 'string' && /^[A-Z]{3,8}$/.test(currency.trim()) ? currency.trim() : 'XAF';
    if (
      cleanRef.length < 3 ||
      cleanRef.length > 64 ||
      cleanIdem.length < 6 ||
      cleanIdem.length > 128 ||
      cleanAccount.length < 4 ||
      cleanAccount.length > 120 ||
      !Number.isFinite(numAmount) ||
      numAmount <= 0 ||
      numAmount > 100_000_000
    ) {
      res.status(400).json({ error: 'Paramètres de retrait invalides.' });
      return;
    }

    const result = await paymentService.payout(
      'bridgepay',
      {
        reference: cleanRef,
        idempotencyKey: cleanIdem,
        amount: Math.round(numAmount * 100) / 100,
        currency: cleanCurrency,
        recipientAccount: cleanAccount,
        recipientName: String(recipientName || 'Bénéficiaire').slice(0, 120),
        channel: String(channel || 'MTN_MOMO').slice(0, 64),
        country: String(country || 'CM').slice(0, 8),
      },
      req.user?.uid,
    );

    void telegramBotService
      .notify({
        type: 'WITHDRAWAL_REQUESTED',
        title: 'Retrait demandé',
        userId: req.user?.uid,
        userEmail: req.user?.email,
        userName: req.user?.name,
        reference: result.providerReference || cleanRef,
        amount: Math.round(numAmount * 100) / 100,
        currency: cleanCurrency,
        method: String(channel || 'MTN_MOMO').slice(0, 64),
        country: String(country || 'CM').slice(0, 8),
        status: result.status,
      })
      .catch(() => {});

    res.json({
      ...result,
      provider: 'bridgepay',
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
    const result = await paymentService.verifyPayout(
      'bridgepay',
      providerReference.trim(),
      {
        requesterUid: req.user?.uid,
        claimSettlement: Boolean(claimSettlement),
      },
    );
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
    const result = await paymentService.verify(
      'bridgepay',
      String(providerReference),
      {
        requesterUid: req.user?.uid,
        claimCredit: Boolean(claimCredit),
      },
    );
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
    const isPayout = webhookType === 'payout' || webhookType === 'transfer';
    const vt = result.verifiedTransaction;
    const isOk = vt.status === 'COMPLETED';
    let paymentLinkSettledViaWebhook = false;

    if (!isPayout && isOk && vt.verified) {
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
      }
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
      } finally {
        autoSettlementRunning = false;
      }
    })();
  }, 5_000);
  autoSettlementTimer.unref();
}
