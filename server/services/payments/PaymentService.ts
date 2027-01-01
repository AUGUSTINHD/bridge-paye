import crypto from 'node:crypto';
import { BridgePayProvider } from './BridgePayProvider.ts';
import { PaymentStore } from './PaymentStore.ts';
import { providerManager } from './ProviderManager.ts';
import {
  ProviderGatewayError,
  sanitizeBridgeErrorMessage,
  type PaymentInitRequest,
  type PaymentInitResponse,
  type PaymentVerifyResponse,
  type PayoutRequest,
  type PayoutResponse,
} from './PaymentProviderInterface.ts';

export interface WebhookEventRecord {
  id: string;
  eventId: string;
  provider: string;
  reference: string;
  status: string;
  verifiedStatus?: 'PENDING' | 'COMPLETED' | 'FAILED';
  verifiedRemotely?: boolean;
  amount: number;
  currency: string;
  signatureValid: boolean;
  processed: boolean;
  receivedAt: string;
}

export interface DepositSessionRecord {
  providerReference: string;
  merchantReference?: string;
  idempotencyKey: string;
  userId?: string;
  provider: string;
  mode: 'LIVE' | 'TEST';
  expectedAmount: number;
  expectedCurrency: string;
  method: string;
  status: 'PENDING' | 'COMPLETED' | 'FAILED';
  verifiedAt?: string;
  credited: boolean;
  creditLock: boolean;
  creditTxId?: string;
  linkToken?: string;
  sellerUid?: string;
  sellerName?: string;
  payerName?: string;
  payerEmail?: string;
  payerPhone?: string;
  title?: string;
  quantity?: number;
  firestoreTxId?: string;
  bridgeFee?: number;
  providerFee?: number;
  commissionRate?: number;
  commissionSource?: string;
  treasuryUid?: string;
  createdAt: string;
}

export interface PayoutSessionRecord {
  providerReference: string;
  merchantReference: string;
  /** SHA-256 hex hash of provider notify_token (plaintext token is never persisted) */
  notifyTokenHash?: string;
  idempotencyKey: string;
  userId?: string;
  provider: string;
  mode: 'LIVE' | 'TEST';
  expectedAmount: number;
  expectedCurrency: string;
  grossAmount?: number;
  bridgeCommission?: number;
  commissionRate?: number;
  commissionSource?: string;
  treasuryUid?: string;
  isAdminPayout?: boolean;
  channel: string;
  recipientAccount: string;
  status: 'PENDING' | 'COMPLETED' | 'FAILED';
  rawStatus?: string;
  failureReason?: string;
  verifiedAt?: string;
  settled: boolean;
  settlementOutcome?: 'COMPLETED' | 'FAILED';
  settlementLock: boolean;
  firestoreTxId?: string;
  createdAt: string;
}

export interface ReconciledSessionResult {
  kind: 'DEPOSIT' | 'PAYOUT';
  providerReference: string;
  merchantReference?: string;
  provider: string;
  mode: 'LIVE' | 'TEST';
  previousStatus: 'PENDING' | 'COMPLETED' | 'FAILED';
  status: 'PENDING' | 'COMPLETED' | 'FAILED';
  amount: number;
  currency: string;
  settled: boolean;
  failureReason?: string;
  error?: string;
  checkedAt: string;
}

function hashToken(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

class PaymentService {
  private readonly store = new PaymentStore();
  private readonly idempotencyCache: Map<string, PaymentInitResponse>;
  private readonly payoutIdempotencyCache: Map<string, PayoutResponse>;
  private readonly processedWebhooks: Map<string, WebhookEventRecord>;
  private readonly verifiedWebhookRefs: Set<string>;
  private readonly depositSessions: Map<string, DepositSessionRecord>;
  private readonly payoutSessions: Map<string, PayoutSessionRecord>;
  private readonly payoutAliasToRef: Map<string, string>;
  private readonly guestReceipts: Map<string, Record<string, unknown>>;

  constructor() {
    const loaded = this.store.load<
      PaymentInitResponse,
      PayoutResponse,
      WebhookEventRecord,
      DepositSessionRecord,
      PayoutSessionRecord & { notifyToken?: string }
    >();

    this.idempotencyCache = new Map(loaded?.idempotencyCache || []);
    this.payoutIdempotencyCache = new Map(loaded?.payoutIdempotencyCache || []);
    this.processedWebhooks = new Map(loaded?.processedWebhooks || []);
    this.verifiedWebhookRefs = new Set(loaded?.verifiedWebhookRefs || []);
    this.depositSessions = new Map(
      (loaded?.depositSessions || []).map(([k, v]) => [k, { ...v, creditLock: false }]),
    );
    this.payoutSessions = new Map(
      (loaded?.payoutSessions || []).map(([k, v]) => {
        const { notifyToken, ...rest } = v;
        return [
          k,
          {
            ...rest,
            notifyTokenHash: rest.notifyTokenHash || (notifyToken ? hashToken(notifyToken) : undefined),
            settlementLock: false,
          },
        ];
      }),
    );
    this.payoutAliasToRef = new Map(loaded?.payoutAliasToRef || []);
    this.guestReceipts = new Map(loaded?.guestReceipts || []);
  }

  private persist(): void {
    this.store.save({
      idempotencyCache: this.idempotencyCache,
      payoutIdempotencyCache: this.payoutIdempotencyCache,
      processedWebhooks: this.processedWebhooks,
      verifiedWebhookRefs: this.verifiedWebhookRefs,
      depositSessions: this.depositSessions,
      payoutSessions: this.payoutSessions,
      payoutAliasToRef: this.payoutAliasToRef,
      guestReceipts: this.guestReceipts,
    });
  }

  public async initiate(
    providerName: string,
    payload: PaymentInitRequest,
    ownerUserId?: string,
    extraMeta?: {
      linkToken?: string;
      sellerUid?: string;
      sellerName?: string;
      payerName?: string;
      payerEmail?: string;
      payerPhone?: string;
      title?: string;
      quantity?: number;
      firestoreTxId?: string;
      bridgeFee?: number;
      providerFee?: number;
      commissionRate?: number;
      commissionSource?: string;
      treasuryUid?: string;
    },
  ): Promise<PaymentInitResponse> {
    const existing = this.idempotencyCache.get(payload.idempotencyKey);
    if (existing) {
      return existing;
    }
    const driver = providerManager.driver(providerName || 'bridgepay');
    const result = await driver.initiatePayment(payload);
    this.idempotencyCache.set(payload.idempotencyKey, result);

    this.depositSessions.set(result.providerReference, {
      providerReference: result.providerReference,
      merchantReference: payload.reference,
      idempotencyKey: payload.idempotencyKey,
      userId: ownerUserId,
      provider: result.provider || 'bridgepay',
      mode: result.mode,
      expectedAmount: payload.amount,
      expectedCurrency: payload.currency,
      method: payload.method,
      status: result.status,
      credited: false,
      creditLock: false,
      ...(extraMeta?.linkToken ? { linkToken: extraMeta.linkToken } : {}),
      ...(extraMeta?.sellerUid ? { sellerUid: extraMeta.sellerUid } : {}),
      ...(extraMeta?.sellerName ? { sellerName: extraMeta.sellerName } : {}),
      ...(extraMeta?.payerName ? { payerName: extraMeta.payerName } : {}),
      ...(extraMeta?.payerEmail ? { payerEmail: extraMeta.payerEmail } : {}),
      ...(extraMeta?.payerPhone ? { payerPhone: extraMeta.payerPhone } : {}),
      ...(extraMeta?.title ? { title: extraMeta.title } : {}),
      ...(extraMeta?.quantity ? { quantity: extraMeta.quantity } : {}),
      ...(extraMeta?.firestoreTxId ? { firestoreTxId: extraMeta.firestoreTxId } : {}),
      ...(typeof extraMeta?.bridgeFee === 'number' ? { bridgeFee: extraMeta.bridgeFee } : {}),
      ...(typeof extraMeta?.providerFee === 'number' ? { providerFee: extraMeta.providerFee } : {}),
      ...(typeof extraMeta?.commissionRate === 'number' ? { commissionRate: extraMeta.commissionRate } : {}),
      ...(extraMeta?.commissionSource ? { commissionSource: extraMeta.commissionSource } : {}),
      ...(extraMeta?.treasuryUid ? { treasuryUid: extraMeta.treasuryUid } : {}),
      createdAt: new Date().toISOString(),
    });
    this.persist();

    return result;
  }

  public getSession(providerReference: string): DepositSessionRecord | undefined {
    return this.depositSessions.get(providerReference);
  }

  public findDepositSession(reference: string): DepositSessionRecord | undefined {
    const direct = this.depositSessions.get(reference);
    if (direct) return direct;
    return Array.from(this.depositSessions.values()).find(
      (s) => s.merchantReference === reference || s.providerReference === reference,
    );
  }

  public hydrateDepositSession(session: DepositSessionRecord): DepositSessionRecord {
    const existing = this.depositSessions.get(session.providerReference);
    if (existing) return existing;
    this.depositSessions.set(session.providerReference, { ...session, creditLock: false });
    this.persist();
    return this.depositSessions.get(session.providerReference)!;
  }

  public async verify(
    providerName: string,
    providerReference: string,
    options?: { requesterUid?: string; claimCredit?: boolean },
  ): Promise<PaymentVerifyResponse> {
    const session = this.findDepositSession(providerReference);
    const canonicalRef = session?.providerReference || providerReference;
    if (session?.userId && options?.requesterUid && session.userId !== options.requesterUid) {
      throw new ProviderGatewayError('Vous n’êtes pas autorisé à vérifier cette transaction.', 403);
    }

    if (session?.credited) {
      return {
        provider: session.provider,
        providerReference: canonicalRef,
        merchantReference: session.merchantReference,
        status: 'COMPLETED',
        verified: true,
        amount: session.expectedAmount,
        currency: session.expectedCurrency,
        mode: session.mode,
        alreadyCredited: true,
        creditAuthorized: false,
        message: 'Transaction déjà vérifiée et créditée sur votre portefeuille (double crédit bloqué).',
      };
    }

    const driver = providerManager.driver(session?.provider || providerName);
    const verification = await driver.verifyTransaction(canonicalRef);

    // Cross-check amount and currency against initiated session if available
    if (session && verification.verified) {
      if (
        typeof verification.amount === 'number' &&
        Math.abs(verification.amount - session.expectedAmount) > 0.01
      ) {
        throw new ProviderGatewayError(
          `Incohérence de montant détectée : attendu ${session.expectedAmount} ${session.expectedCurrency}, reçu ${verification.amount} ${verification.currency || ''}.`,
          400,
        );
      }
      if (
        verification.currency &&
        verification.currency.toUpperCase() !== session.expectedCurrency.toUpperCase()
      ) {
        throw new ProviderGatewayError(
          `Incohérence de devise détectée : attendu ${session.expectedCurrency}, reçu ${verification.currency}.`,
          400,
        );
      }
    }

    if (session) {
      session.status = verification.status;
      if (verification.verified && !session.verifiedAt) {
        session.verifiedAt = new Date().toISOString();
      }
      this.persist();
    }

    let creditAuthorized = false;
    if (options?.claimCredit && verification.verified) {
      if (session) {
        if (session.credited) {
          return {
            ...verification,
            alreadyCredited: true,
            creditAuthorized: false,
            message: 'Transaction déjà créditée (double crédit bloqué).',
          };
        }
        if (session.creditLock) {
          return {
            ...verification,
            alreadyCredited: false,
            creditAuthorized: false,
            message: 'Crédit en cours d’enregistrement. Patientez quelques secondes.',
          };
        }
        session.creditLock = true;
      }
      creditAuthorized = true;
    }

    return {
      ...verification,
      alreadyCredited: Boolean(session?.credited),
      creditAuthorized,
    };
  }

  public confirmCredit(
    providerReference: string,
    requesterUid?: string,
    creditTxId?: string,
  ): { confirmed: boolean; alreadyCredited: boolean } {
    const session = this.findDepositSession(providerReference);
    if (!session) {
      throw new ProviderGatewayError(
        'Session de dépôt introuvable ou expirée. Aucun crédit automatique n’a été autorisé.',
        404,
      );
    }
    if (session.userId && requesterUid && session.userId !== requesterUid) {
      throw new ProviderGatewayError('Action non autorisée sur cette session de dépôt.', 403);
    }
    if (session.credited) {
      return { confirmed: true, alreadyCredited: true };
    }
    session.credited = true;
    session.creditLock = false;
    session.status = 'COMPLETED';
    if (creditTxId) session.creditTxId = creditTxId;
    this.persist();
    return { confirmed: true, alreadyCredited: false };
  }

  public releaseCreditLock(providerReference: string, requesterUid?: string): void {
    const session = this.findDepositSession(providerReference);
    if (!session) return;
    if (session.userId && requesterUid && session.userId !== requesterUid) return;
    if (!session.credited) {
      session.creditLock = false;
    }
  }

  public async payout(
    providerName: string,
    payload: PayoutRequest,
    ownerUserId?: string,
    extraMeta?: {
      firestoreTxId?: string;
      grossAmount?: number;
      bridgeCommission?: number;
      commissionRate?: number;
      commissionSource?: string;
      treasuryUid?: string;
      isAdminPayout?: boolean;
    },
  ): Promise<PayoutResponse> {
    const existing = this.payoutIdempotencyCache.get(payload.idempotencyKey);
    if (existing) {
      return existing;
    }
    const driver = providerManager.driver(providerName);
    const result = await driver.processPayout(payload);
    this.payoutIdempotencyCache.set(payload.idempotencyKey, result);

    const canonicalRef = result.providerReference;
    const merchantRef = result.merchantReference || payload.reference;
    const session: PayoutSessionRecord = {
      providerReference: canonicalRef,
      merchantReference: merchantRef,
      notifyTokenHash: result.notifyToken ? hashToken(result.notifyToken) : undefined,
      idempotencyKey: payload.idempotencyKey,
      userId: ownerUserId,
      provider: result.provider || providerName,
      mode: result.mode,
      expectedAmount: payload.amount,
      expectedCurrency: payload.currency,
      ...(typeof extraMeta?.grossAmount === 'number' ? { grossAmount: extraMeta.grossAmount } : {}),
      ...(typeof extraMeta?.bridgeCommission === 'number' ? { bridgeCommission: extraMeta.bridgeCommission } : {}),
      ...(typeof extraMeta?.commissionRate === 'number' ? { commissionRate: extraMeta.commissionRate } : {}),
      ...(extraMeta?.commissionSource ? { commissionSource: extraMeta.commissionSource } : {}),
      ...(extraMeta?.treasuryUid ? { treasuryUid: extraMeta.treasuryUid } : {}),
      ...(typeof extraMeta?.isAdminPayout === 'boolean' ? { isAdminPayout: extraMeta.isAdminPayout } : {}),
      ...(extraMeta?.firestoreTxId ? { firestoreTxId: extraMeta.firestoreTxId } : {}),
      channel: payload.channel,
      recipientAccount: payload.recipientAccount,
      status: result.status,
      rawStatus: result.rawStatus,
      settled: false,
      settlementLock: false,
      createdAt: new Date().toISOString(),
    };

    this.payoutSessions.set(canonicalRef, session);
    if (merchantRef && merchantRef !== canonicalRef) {
      this.payoutAliasToRef.set(merchantRef, canonicalRef);
    }
    this.persist();
    return result;
  }

  public getPayoutSession(reference: string): PayoutSessionRecord | undefined {
    const direct = this.payoutSessions.get(reference);
    if (direct) return direct;
    const mapped = this.payoutAliasToRef.get(reference);
    return mapped ? this.payoutSessions.get(mapped) : undefined;
  }

  public async verifyPayout(
    providerName: string,
    reference: string,
    options?: { requesterUid?: string; claimSettlement?: boolean },
  ): Promise<PaymentVerifyResponse> {
    const session = this.getPayoutSession(reference);
    if (session?.userId && options?.requesterUid && session.userId !== options.requesterUid) {
      throw new ProviderGatewayError('Vous n’êtes pas autorisé à vérifier ce retrait.', 403);
    }

    if (session?.settled) {
      return {
        provider: session.provider,
        providerReference: session.providerReference,
        merchantReference: session.merchantReference,
        status: session.settlementOutcome || session.status,
        verified: session.settlementOutcome === 'COMPLETED',
        amount: session.expectedAmount,
        currency: session.expectedCurrency,
        rawStatus: session.rawStatus,
        failureReason: session.failureReason,
        mode: session.mode,
        alreadySettled: true,
        settlementAuthorized: false,
        message:
          session.settlementOutcome === 'COMPLETED'
            ? 'Retrait déjà confirmé et débité définitivement (double débit bloqué).'
            : 'Retrait déjà annulé et montant libéré sur votre portefeuille.',
      };
    }

    const driver = providerManager.driver(session?.provider || providerName);
    const lookupRef = session?.providerReference || reference;
    const verification =
      typeof driver.verifyPayout === 'function'
        ? await driver.verifyPayout(lookupRef)
        : await driver.verifyTransaction(lookupRef);

    if (session && verification.status === 'COMPLETED') {
      if (
        typeof verification.amount === 'number' &&
        Math.abs(verification.amount - session.expectedAmount) > 1
      ) {
        throw new ProviderGatewayError(
          `Incohérence de montant détectée sur le retrait : attendu ${session.expectedAmount} ${session.expectedCurrency}, reçu ${verification.amount} ${verification.currency || ''}.`,
          400,
        );
      }
      if (
        verification.currency &&
        verification.currency.toUpperCase() !== session.expectedCurrency.toUpperCase()
      ) {
        throw new ProviderGatewayError(
          `Incohérence de devise détectée sur le retrait : attendu ${session.expectedCurrency}, reçu ${verification.currency}.`,
          400,
        );
      }
    }

    if (session) {
      session.status = verification.status;
      session.rawStatus = verification.rawStatus;
      session.failureReason = verification.failureReason;
      if (verification.status !== 'PENDING' && !session.verifiedAt) {
        session.verifiedAt = new Date().toISOString();
      }
      this.persist();
    }

    const isTerminal = verification.status === 'COMPLETED' || verification.status === 'FAILED';
    let settlementAuthorized = false;
    if (options?.claimSettlement && isTerminal) {
      if (session) {
        if (session.settled) {
          return {
            ...verification,
            alreadySettled: true,
            settlementAuthorized: false,
            message: 'Retrait déjà clôturé (double écriture bloquée).',
          };
        }
        if (session.settlementLock) {
          return {
            ...verification,
            alreadySettled: false,
            settlementAuthorized: false,
            message: 'Finalisation du retrait déjà en cours. Patientez quelques secondes.',
          };
        }
        session.settlementLock = true;
      }
      settlementAuthorized = true;
    }

    return {
      ...verification,
      alreadySettled: Boolean(session?.settled),
      settlementAuthorized,
    };
  }

  public confirmPayoutSettlement(
    reference: string,
    outcome: 'COMPLETED' | 'FAILED',
    requesterUid?: string,
    firestoreTxId?: string,
  ): { confirmed: boolean; alreadySettled: boolean } {
    const session = this.getPayoutSession(reference);
    if (!session) {
      throw new ProviderGatewayError(
        'Session de retrait introuvable ou expirée. Aucune clôture automatique n’a été autorisée.',
        404,
      );
    }
    if (session.userId && requesterUid && session.userId !== requesterUid) {
      throw new ProviderGatewayError('Action non autorisée sur cette session de retrait.', 403);
    }
    if (session.settled) {
      return { confirmed: true, alreadySettled: true };
    }
    session.settled = true;
    session.settlementOutcome = outcome;
    session.settlementLock = false;
    session.status = outcome;
    if (firestoreTxId) session.firestoreTxId = firestoreTxId;
    this.persist();
    return { confirmed: true, alreadySettled: false };
  }

  public releasePayoutLock(reference: string, requesterUid?: string): void {
    const session = this.getPayoutSession(reference);
    if (!session) return;
    if (session.userId && requesterUid && session.userId !== requesterUid) return;
    if (!session.settled) {
      session.settlementLock = false;
    }
  }

  public handleWebhook(
    providerName: string,
    rawBody: string,
    signatureHeader: string,
    parsedBody: Record<string, unknown>,
  ): { accepted: boolean; duplicate: boolean; record: WebhookEventRecord } {
    const driver = providerManager.driver(providerName);
    const signatureValid = driver.verifyWebhookSignature(rawBody, signatureHeader);
    const eventId = String(parsedBody.eventId || parsedBody.id || crypto.randomUUID());
    const reference = String(
      parsedBody.merchant_transaction_id ||
        parsedBody.cpm_trans_id ||
        parsedBody.transaction_id ||
        parsedBody.reference ||
        '',
    );
    const status = String(parsedBody.status || 'UNKNOWN');
    const amount = Number(parsedBody.amount || parsedBody.cpm_amount || 0);
    const currency = String(parsedBody.currency || parsedBody.cpm_currency || 'XAF');

    if (!signatureValid) {
      const rejected: WebhookEventRecord = {
        id: `wh_${crypto.randomBytes(6).toString('hex')}`,
        eventId,
        provider: providerName,
        reference,
        status: 'REJECTED_INVALID_SIGNATURE',
        amount,
        currency,
        signatureValid: false,
        processed: false,
        receivedAt: new Date().toISOString(),
      };
      this.processedWebhooks.set(`rejected_${rejected.id}`, rejected);
      this.persist();
      return { accepted: false, duplicate: false, record: rejected };
    }

    const existing = this.processedWebhooks.get(eventId);
    if (existing) {
      return { accepted: true, duplicate: true, record: existing };
    }

    const record: WebhookEventRecord = {
      id: `wh_${crypto.randomBytes(6).toString('hex')}`,
      eventId,
      provider: providerName,
      reference,
      status,
      amount,
      currency,
      signatureValid: true,
      processed: true,
      receivedAt: new Date().toISOString(),
    };
    this.processedWebhooks.set(eventId, record);
    this.persist();
    return { accepted: true, duplicate: false, record };
  }

  public async handleWebhookAsync(
    providerName: string,
    rawBody: string,
    headers: Record<string, string | string[] | undefined>,
    parsedBody: Record<string, unknown>,
    webhookType?: string,
  ): Promise<{
    accepted: boolean;
    duplicate: boolean;
    alreadyVerified: boolean;
    testEvent?: boolean;
    verifiedTransaction?: PaymentVerifyResponse;
    depositSession?: DepositSessionRecord;
    payoutSession?: PayoutSessionRecord;
    record: WebhookEventRecord;
  }> {
    const driver = providerManager.driver(providerName);
    let signatureValid = false;
    let webhookEventHeader = '';
    let rejectionReason = '';

    if (driver instanceof BridgePayProvider) {
      const check = driver.verifyWebhookRequest(rawBody, headers);
      signatureValid = check.valid;
      webhookEventHeader = check.event || '';
      rejectionReason = check.reason || '';
    } else {
      const sigRaw =
        headers['x-bridge-signature'] ||
        headers['x-webhook-signature'] ||
        '';
      const sig = Array.isArray(sigRaw) ? sigRaw[0] || '' : String(sigRaw || '');
      signatureValid = driver.verifyWebhookSignature(rawBody, sig);
      if (!signatureValid) rejectionReason = 'Signature webhook invalide.';
    }

    const nestedData =
      typeof parsedBody.data === 'object' && parsedBody.data !== null && !Array.isArray(parsedBody.data)
        ? (parsedBody.data as Record<string, unknown>)
        : {};
    const nestedPayment =
      typeof nestedData.payment === 'object' && nestedData.payment !== null && !Array.isArray(nestedData.payment)
        ? (nestedData.payment as Record<string, unknown>)
        : {};
    const nestedPayout =
      typeof nestedData.payout === 'object' && nestedData.payout !== null && !Array.isArray(nestedData.payout)
        ? (nestedData.payout as Record<string, unknown>)
        : {};
    const nestedTx =
      typeof nestedData.transaction === 'object' && nestedData.transaction !== null && !Array.isArray(nestedData.transaction)
        ? (nestedData.transaction as Record<string, unknown>)
        : {};
    const nestedMeta =
      typeof nestedData.metadata === 'object' && nestedData.metadata !== null && !Array.isArray(nestedData.metadata)
        ? (nestedData.metadata as Record<string, unknown>)
        : typeof parsedBody.metadata === 'object' && parsedBody.metadata !== null && !Array.isArray(parsedBody.metadata)
          ? (parsedBody.metadata as Record<string, unknown>)
          : {};

    const referenceCandidates = Array.from(
      new Set(
        [
          nestedData.payment_id,
          nestedData.payout_id,
          nestedData.transaction_id,
          nestedData.checkout_session_id,
          nestedPayment.payment_id,
          nestedPayment.id,
          nestedPayout.payout_id,
          nestedPayout.id,
          nestedTx.id,
          nestedData.id,
          parsedBody.payment_id,
          parsedBody.payout_id,
          parsedBody.merchant_transaction_id,
          parsedBody.cpm_trans_id,
          parsedBody.transaction_id,
          nestedData.external_reference,
          nestedPayment.external_reference,
          nestedPayout.external_reference,
          parsedBody.external_reference,
          nestedData.reference,
          parsedBody.reference,
          nestedMeta.bridge_reference,
        ]
          .map((v) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : ''))
          .filter(Boolean),
      ),
    );

    const rawReference = referenceCandidates[0] || '';

    let matchedDeposit: DepositSessionRecord | undefined;
    let payoutSession: PayoutSessionRecord | undefined;
    for (const candidate of referenceCandidates) {
      if (!matchedDeposit) {
        matchedDeposit = this.findDepositSession(candidate);
      }
      if (!payoutSession) {
        payoutSession = this.getPayoutSession(candidate);
      }
      if (matchedDeposit || payoutSession) break;
    }

    const reference =
      payoutSession?.providerReference ||
      matchedDeposit?.providerReference ||
      rawReference;
    const rawStatus = String(
      nestedData.status ||
        nestedPayment.status ||
        nestedPayout.status ||
        nestedTx.status ||
        parsedBody.status ||
        parsedBody.cpm_result ||
        'UNKNOWN',
    ).toUpperCase();
    const amount = Number(
      nestedData.amount ??
        nestedPayment.amount ??
        nestedPayout.amount ??
        nestedTx.amount ??
        parsedBody.amount ??
        parsedBody.cpm_amount ??
        0,
    );
    const currency = String(
      nestedData.currency ||
        nestedPayment.currency ||
        nestedPayout.currency ||
        nestedTx.currency ||
        parsedBody.currency ||
        parsedBody.cpm_currency ||
        'XAF',
    ).toUpperCase();
    const eventName = String(
      webhookEventHeader || parsedBody.event || parsedBody.type || '',
    ).toLowerCase();
    const eventId = String(
      parsedBody.eventId ||
        parsedBody.event_id ||
        parsedBody.id ||
        (reference ? `${providerName}:${reference}:${eventName || rawStatus}` : crypto.randomUUID()),
    );

    const isPayoutWebhook = Boolean(
      payoutSession ||
        webhookType === 'transfer' ||
        webhookType === 'payout' ||
        eventName.startsWith('transfer.') ||
        eventName.startsWith('payout.') ||
        reference.startsWith('WDR-') ||
        reference.startsWith('BRG-WDR-') ||
        reference.startsWith('ADMW-'),
    );

    if (
      signatureValid &&
      payoutSession?.notifyTokenHash &&
      typeof parsedBody.notify_token === 'string' &&
      parsedBody.notify_token.trim()
    ) {
      const expectedBuf = Buffer.from(payoutSession.notifyTokenHash, 'hex');
      const incomingBuf = Buffer.from(hashToken(parsedBody.notify_token.trim()), 'hex');
      if (
        expectedBuf.length !== incomingBuf.length ||
        !crypto.timingSafeEqual(expectedBuf, incomingBuf)
      ) {
        signatureValid = false;
        rejectionReason = 'notify_token invalide sur webhook payout.';
      }
    }

    if (!signatureValid) {
      console.warn(
        '[SasPay WEBHOOK REJECTED]',
        JSON.stringify({
          provider: providerName,
          event: eventName || null,
          reference: reference || null,
          reason: rejectionReason || 'signature_invalid',
          hasSignatureHeader: Boolean(headers['x-webhook-signature'] || headers['x-bridge-signature']),
          hasTimestampHeader: Boolean(headers['x-webhook-timestamp']),
          rawBodyBytes: Buffer.byteLength(rawBody, 'utf8'),
        }),
      );
      const rejected: WebhookEventRecord = {
        id: `wh_${crypto.randomBytes(6).toString('hex')}`,
        eventId,
        provider: providerName,
        reference,
        status: 'REJECTED_INVALID_SIGNATURE',
        amount,
        currency,
        signatureValid: false,
        processed: false,
        receivedAt: new Date().toISOString(),
      };
      this.processedWebhooks.set(`rejected_${rejected.id}`, rejected);
      this.persist();
      return {
        accepted: false,
        duplicate: false,
        alreadyVerified: false,
        record: rejected,
      };
    }

    // Handle signed provider test/ping events (e.g. SasPay "webhook.test") cleanly without hitting verify endpoints
    if (
      eventName === 'webhook.test' ||
      eventName === 'webhook.ping' ||
      eventName === 'test' ||
      eventName === 'ping'
    ) {
      const testRecord: WebhookEventRecord = {
        id: `wh_${crypto.randomBytes(6).toString('hex')}`,
        eventId: `test_${eventId}_${Date.now()}`,
        provider: providerName,
        reference: reference || 'webhook.test',
        status: 'TEST_EVENT_VERIFIED',
        verifiedRemotely: false,
        amount: 0,
        currency,
        signatureValid: true,
        processed: true,
        receivedAt: new Date().toISOString(),
      };
      this.processedWebhooks.set(testRecord.eventId, testRecord);
      this.persist();
      console.info(
        '[SasPay WEBHOOK TEST OK]',
        JSON.stringify({
          provider: providerName,
          event: eventName,
          reference: testRecord.reference,
        }),
      );
      return {
        accepted: true,
        duplicate: false,
        alreadyVerified: false,
        testEvent: true,
        record: testRecord,
      };
    }

    // Idempotency check: prevent duplicate webhook processing or double-crediting/double-debiting
    const existingEvent = this.processedWebhooks.get(eventId);
    const depositSession = matchedDeposit || (reference ? this.depositSessions.get(reference) : undefined);
    const refAlreadySettled = Boolean(
      reference &&
        (this.verifiedWebhookRefs.has(reference) ||
          depositSession?.credited ||
          payoutSession?.settled),
    );

    if (existingEvent || refAlreadySettled) {
      const dedupRecord: WebhookEventRecord = existingEvent || {
        id: `wh_${crypto.randomBytes(6).toString('hex')}`,
        eventId,
        provider: providerName,
        reference,
        status: 'DUPLICATE_IGNORED',
        verifiedStatus: payoutSession?.status || depositSession?.status || 'COMPLETED',
        verifiedRemotely: true,
        amount,
        currency,
        signatureValid: true,
        processed: false,
        receivedAt: new Date().toISOString(),
      };
      return {
        accepted: true,
        duplicate: true,
        alreadyVerified: true,
        record: dedupRecord,
      };
    }

    // Always query the provider's real status API before trusting any webhook payload
    let verifiedTransaction: PaymentVerifyResponse | undefined;
    let verifiedRemotely = false;
    let finalStatus = 'PENDING_REMOTE_VERIFICATION';

    if (reference) {
      try {
        verifiedTransaction = isPayoutWebhook
          ? await this.verifyPayout(providerName, reference)
          : await this.verify(providerName, reference);
        verifiedRemotely = true;
        finalStatus = verifiedTransaction.status;
        if (verifiedTransaction.status === 'COMPLETED' || verifiedTransaction.status === 'FAILED') {
          this.verifiedWebhookRefs.add(reference);
        }
      } catch (verifyErr) {
        finalStatus = 'VERIFY_FAILED';
        console.error('[SasPay WEBHOOK VERIFY_FAILED]', {
          provider: providerName,
          event: eventName || null,
          reference,
          isPayoutWebhook,
          error: verifyErr instanceof Error ? verifyErr.message : 'verify_error',
        });
      }
    }

    const record: WebhookEventRecord = {
      id: `wh_${crypto.randomBytes(6).toString('hex')}`,
      eventId,
      provider: providerName,
      reference,
      status: finalStatus,
      verifiedStatus: verifiedTransaction?.status,
      verifiedRemotely,
      amount: verifiedTransaction?.amount ?? amount,
      currency: verifiedTransaction?.currency || currency,
      signatureValid: true,
      processed: verifiedRemotely && (finalStatus === 'COMPLETED' || finalStatus === 'FAILED'),
      receivedAt: new Date().toISOString(),
    };
    // Only lock eventId as processed once remote verification reaches a terminal state (COMPLETED/FAILED).
    // Never cache VERIFY_FAILED or PENDING so SasPay webhook retries are not falsely dropped as duplicates.
    if (verifiedRemotely && (finalStatus === 'COMPLETED' || finalStatus === 'FAILED')) {
      this.processedWebhooks.set(eventId, record);
      this.persist();
    }

    return {
      accepted: true,
      duplicate: false,
      alreadyVerified: Boolean(verifiedTransaction?.verified),
      verifiedTransaction,
      depositSession,
      payoutSession,
      record,
    };
  }

  public listPendingSessions(requesterUid?: string, isAdmin = false): Array<{
    kind: 'DEPOSIT' | 'PAYOUT';
    providerReference: string;
    merchantReference?: string;
    provider: string;
    mode: 'LIVE' | 'TEST';
    status: 'PENDING' | 'COMPLETED' | 'FAILED';
    amount: number;
    currency: string;
    settled: boolean;
    createdAt: string;
    verifiedAt?: string;
  }> {
    const items: Array<{
      kind: 'DEPOSIT' | 'PAYOUT';
      providerReference: string;
      merchantReference?: string;
      provider: string;
      mode: 'LIVE' | 'TEST';
      status: 'PENDING' | 'COMPLETED' | 'FAILED';
      amount: number;
      currency: string;
      settled: boolean;
      createdAt: string;
      verifiedAt?: string;
    }> = [];

    for (const s of this.depositSessions.values()) {
      if (s.credited) continue;
      if (!isAdmin && s.userId !== requesterUid) continue;
      items.push({
        kind: 'DEPOSIT',
        providerReference: s.providerReference,
        provider: s.provider,
        mode: s.mode,
        status: s.status,
        amount: s.expectedAmount,
        currency: s.expectedCurrency,
        settled: s.credited,
        createdAt: s.createdAt,
        verifiedAt: s.verifiedAt,
      });
    }

    for (const s of this.payoutSessions.values()) {
      if (s.settled) continue;
      if (!isAdmin && s.userId !== requesterUid) continue;
      items.push({
        kind: 'PAYOUT',
        providerReference: s.providerReference,
        merchantReference: s.merchantReference,
        provider: s.provider,
        mode: s.mode,
        status: s.status,
        amount: s.expectedAmount,
        currency: s.expectedCurrency,
        settled: s.settled,
        createdAt: s.createdAt,
        verifiedAt: s.verifiedAt,
      });
    }

    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public async reconcilePending(options?: {
    requesterUid?: string;
    isAdmin?: boolean;
    limit?: number;
  }): Promise<ReconciledSessionResult[]> {
    const isAdmin = Boolean(options?.isAdmin);
    const requesterUid = options?.requesterUid;
    const maxItems = Math.max(1, Math.min(20, options?.limit || 10));
    const candidates = this.listPendingSessions(requesterUid, isAdmin).slice(0, maxItems);
    const results: ReconciledSessionResult[] = [];

    for (const c of candidates) {
      const checkedAt = new Date().toISOString();
      try {
        const scopedUid = isAdmin ? undefined : requesterUid;
        const verified =
          c.kind === 'PAYOUT'
            ? await this.verifyPayout(c.provider, c.providerReference, { requesterUid: scopedUid })
            : await this.verify(c.provider, c.providerReference, { requesterUid: scopedUid });
        if (verified.status === 'COMPLETED' || verified.status === 'FAILED') {
          this.verifiedWebhookRefs.add(c.providerReference);
          if (c.merchantReference) this.verifiedWebhookRefs.add(c.merchantReference);
          this.persist();
        }
        results.push({
          kind: c.kind,
          providerReference: c.providerReference,
          merchantReference: c.merchantReference,
          provider: c.provider,
          mode: c.mode,
          previousStatus: c.status,
          status: verified.status,
          amount: c.amount,
          currency: c.currency,
          settled: Boolean(verified.alreadySettled || verified.alreadyCredited),
          failureReason: verified.failureReason,
          checkedAt,
        });
      } catch (err) {
        results.push({
          kind: c.kind,
          providerReference: c.providerReference,
          merchantReference: c.merchantReference,
          provider: c.provider,
          mode: c.mode,
          previousStatus: c.status,
          status: c.status,
          amount: c.amount,
          currency: c.currency,
          settled: false,
          error: err instanceof Error ? sanitizeBridgeErrorMessage(err.message, 'Vérification impossible.') : 'Vérification impossible.',
          checkedAt,
        });
      }
    }

    return results;
  }

  public listPendingPaymentLinkSessions(maxAgeMs = 45 * 60_000): DepositSessionRecord[] {
    const now = Date.now();
    const list: DepositSessionRecord[] = [];
    for (const s of this.depositSessions.values()) {
      if (!s.linkToken || s.credited || s.status !== 'PENDING') continue;
      const createdMs = new Date(s.createdAt).getTime();
      if (Number.isFinite(createdMs) && now - createdMs > maxAgeMs) continue;
      list.push(s);
    }
    return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public listPendingDirectDepositSessions(maxAgeMs = 45 * 60_000): DepositSessionRecord[] {
    const now = Date.now();
    const list: DepositSessionRecord[] = [];
    for (const s of this.depositSessions.values()) {
      if (s.linkToken || !s.userId || s.credited || s.status !== 'PENDING') continue;
      const createdMs = new Date(s.createdAt).getTime();
      if (Number.isFinite(createdMs) && now - createdMs > maxAgeMs) continue;
      list.push(s);
    }
    return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public listPendingPayoutSessions(maxAgeMs = 90 * 60_000): PayoutSessionRecord[] {
    const now = Date.now();
    const list: PayoutSessionRecord[] = [];
    for (const s of this.payoutSessions.values()) {
      if (!s.userId || s.settled || s.status !== 'PENDING') continue;
      const createdMs = new Date(s.createdAt).getTime();
      if (Number.isFinite(createdMs) && now - createdMs > maxAgeMs) continue;
      list.push(s);
    }
    return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public markDepositSessionFailed(providerReference: string): void {
    const session = this.depositSessions.get(providerReference);
    if (!session || session.credited) return;
    session.status = 'FAILED';
    session.creditLock = false;
    this.persist();
  }

  public markWebhookUnsettled(reference: string): void {
    if (!reference) return;
    this.verifiedWebhookRefs.delete(reference);
    for (const [eventId, rec] of this.processedWebhooks.entries()) {
      if (rec.reference === reference && (rec.status === 'COMPLETED' || rec.status === 'FAILED')) {
        this.processedWebhooks.delete(eventId);
      }
    }
    this.persist();
  }

  public listWebhookEvents(): WebhookEventRecord[] {
    return Array.from(this.processedWebhooks.values()).slice(-50).reverse();
  }

  public saveGuestReceipt(reference: string, receipt: Record<string, unknown>): void {
    this.guestReceipts.set(reference, receipt);
    this.persist();
  }

  public getGuestReceipt(reference: string): Record<string, unknown> | undefined {
    return this.guestReceipts.get(reference);
  }
}

export const paymentService = new PaymentService();
