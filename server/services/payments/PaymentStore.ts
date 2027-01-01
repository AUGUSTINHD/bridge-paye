import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../../..');

export interface PersistedPaymentState<
  TInitResponse,
  TPayoutResponse,
  TWebhookRecord,
  TDepositSession,
  TPayoutSession,
> {
  version: 1;
  updatedAt: string;
  idempotencyCache: Array<[string, TInitResponse]>;
  payoutIdempotencyCache: Array<[string, TPayoutResponse]>;
  processedWebhooks: Array<[string, TWebhookRecord]>;
  verifiedWebhookRefs: string[];
  depositSessions: Array<[string, TDepositSession]>;
  payoutSessions: Array<[string, TPayoutSession]>;
  payoutAliasToRef: Array<[string, string]>;
  guestReceipts: Array<[string, Record<string, unknown>]>;
}

const MAX_MAP_ENTRIES = 500;
const MAX_VERIFIED_REFS = 1000;

function pruneEntries<T>(entries: Array<[string, T]>, maxEntries = MAX_MAP_ENTRIES): Array<[string, T]> {
  if (entries.length <= maxEntries) return entries;
  return entries.slice(entries.length - maxEntries);
}

/**
 * Durable, atomic JSON file-backed state store for payment/payout sessions,
 * idempotency keys, and webhook logs so server restarts never lose pending operations.
 * API credentials and plaintext notify tokens are never written to disk.
 */
export class PaymentStore {
  private readonly filePath: string;
  private readonly dirPath: string;
  private readonly enabled: boolean;

  constructor(customFilePath?: string) {
    // Skip disk persistence during isolated unit test runs unless explicitly configured
    this.enabled =
      Boolean(customFilePath) ||
      process.env.NODE_ENV !== 'test';
    const configuredDataDir = (process.env.BRIDGE_DATA_DIR || '').trim();
    const baseDir = configuredDataDir
      ? path.resolve(configuredDataDir)
      : path.resolve(PROJECT_ROOT, '.data');
    this.filePath = customFilePath
      ? path.resolve(customFilePath)
      : path.join(baseDir, 'payment-state.json');
    this.dirPath = path.dirname(this.filePath);
  }

  public load<
    TInitResponse,
    TPayoutResponse,
    TWebhookRecord,
    TDepositSession,
    TPayoutSession,
  >(): PersistedPaymentState<
    TInitResponse,
    TPayoutResponse,
    TWebhookRecord,
    TDepositSession,
    TPayoutSession
  > | null {
    if (!this.enabled) return null;
    try {
      if (!fs.existsSync(this.filePath)) return null;
      const raw = fs.readFileSync(this.filePath, 'utf8');
      if (!raw.trim()) return null;
      const parsed = JSON.parse(raw) as Partial<
        PersistedPaymentState<
          TInitResponse,
          TPayoutResponse,
          TWebhookRecord,
          TDepositSession,
          TPayoutSession
        >
      >;
      if (!parsed || parsed.version !== 1) return null;
      return {
        version: 1,
        updatedAt: String(parsed.updatedAt || new Date().toISOString()),
        idempotencyCache: Array.isArray(parsed.idempotencyCache) ? parsed.idempotencyCache : [],
        payoutIdempotencyCache: Array.isArray(parsed.payoutIdempotencyCache)
          ? parsed.payoutIdempotencyCache
          : [],
        processedWebhooks: Array.isArray(parsed.processedWebhooks) ? parsed.processedWebhooks : [],
        verifiedWebhookRefs: Array.isArray(parsed.verifiedWebhookRefs) ? parsed.verifiedWebhookRefs : [],
        depositSessions: Array.isArray(parsed.depositSessions) ? parsed.depositSessions : [],
        payoutSessions: Array.isArray(parsed.payoutSessions) ? parsed.payoutSessions : [],
        payoutAliasToRef: Array.isArray(parsed.payoutAliasToRef) ? parsed.payoutAliasToRef : [],
        guestReceipts: Array.isArray(parsed.guestReceipts) ? parsed.guestReceipts : [],
      };
    } catch (err) {
      console.warn('PaymentStore load warning:', err instanceof Error ? err.message : 'invalid state');
      return null;
    }
  }

  public save<
    TInitResponse,
    TPayoutResponse,
    TWebhookRecord,
    TDepositSession,
    TPayoutSession,
  >(state: {
    idempotencyCache: Map<string, TInitResponse>;
    payoutIdempotencyCache: Map<string, TPayoutResponse>;
    processedWebhooks: Map<string, TWebhookRecord>;
    verifiedWebhookRefs: Set<string>;
    depositSessions: Map<string, TDepositSession>;
    payoutSessions: Map<string, TPayoutSession>;
    payoutAliasToRef: Map<string, string>;
    guestReceipts: Map<string, Record<string, unknown>>;
  }): void {
    if (!this.enabled) return;
    try {
      fs.mkdirSync(this.dirPath, { recursive: true, mode: 0o700 });
      const payload: PersistedPaymentState<
        TInitResponse,
        TPayoutResponse,
        TWebhookRecord,
        TDepositSession,
        TPayoutSession
      > = {
        version: 1,
        updatedAt: new Date().toISOString(),
        idempotencyCache: pruneEntries(Array.from(state.idempotencyCache.entries())),
        payoutIdempotencyCache: pruneEntries(Array.from(state.payoutIdempotencyCache.entries())),
        processedWebhooks: pruneEntries(Array.from(state.processedWebhooks.entries())),
        verifiedWebhookRefs: Array.from(state.verifiedWebhookRefs).slice(-MAX_VERIFIED_REFS),
        depositSessions: pruneEntries(Array.from(state.depositSessions.entries())),
        payoutSessions: pruneEntries(Array.from(state.payoutSessions.entries())),
        payoutAliasToRef: pruneEntries(Array.from(state.payoutAliasToRef.entries()), MAX_MAP_ENTRIES * 2),
        guestReceipts: pruneEntries(Array.from(state.guestReceipts.entries())),
      };

      const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(payload), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmpPath, this.filePath);
    } catch (err) {
      console.warn('PaymentStore save warning:', err instanceof Error ? err.message : 'write failed');
    }
  }
}
