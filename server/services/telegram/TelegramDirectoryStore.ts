import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { adminDb, isAdminDbConfigured } from '../../middleware/auth.ts';

export interface TelegramLinkRecord {
  uid: string;
  chatId: string;
  telegramUserId: string;
  telegramFirstName?: string;
  linkedAt: string;
  lastCommandAt?: string;
}

export interface PendingLinkCode {
  codeHash: string;
  uid: string;
  email: string;
  displayName: string;
  expiresAt: string;
  createdAt: string;
}

export interface SyncedTransactionSummary {
  id: string;
  userId: string;
  relatedUserId?: string;
  userName?: string;
  reference: string;
  type: string;
  status: string;
  amount: number;
  fee?: number;
  netAmount?: number;
  currency: string;
  method?: string;
  recipientName?: string;
  createdAt: string;
}

export interface SyncedNotificationSummary {
  id: string;
  title: string;
  message: string;
  category: string;
  read: boolean;
  createdAt: string;
}

export interface SyncedUserSnapshot {
  uid: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  country: string;
  city?: string;
  payCode?: string;
  kycStatus: string;
  kycLevel: number;
  accountStatus: string;
  availableBalance: number;
  pendingBalance: number;
  blockedBalance: number;
  primaryCurrency: string;
  totalDeposited: number;
  totalWithdrawn: number;
  totalSent: number;
  totalReceived: number;
  createdAt: string;
  lastActivityAt: string;
  syncedAt: string;
  transactions: SyncedTransactionSummary[];
  notifications: SyncedNotificationSummary[];
}

export interface SyncedAdminUserSummary {
  uid: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  country: string;
  payCode?: string;
  kycStatus: string;
  kycLevel: number;
  accountStatus: string;
  availableBalance: number;
  pendingBalance: number;
  blockedBalance: number;
  primaryCurrency: string;
  createdAt: string;
  lastActivityAt: string;
}

export interface SyncedRiskAlertSummary {
  id: string;
  userId?: string;
  severity: string;
  title: string;
  status: string;
  riskScore?: number;
  createdAt: string;
}

export interface SyncedAdminSnapshot {
  syncedAt: string;
  syncedByUid: string;
  users: SyncedAdminUserSummary[];
  transactions: SyncedTransactionSummary[];
  alerts: SyncedRiskAlertSummary[];
  pendingKycCount: number;
  openTicketsCount: number;
}

export interface TelegramAuditEntry {
  id: string;
  actorType: 'ADMIN' | 'USER' | 'UNKNOWN';
  chatId: string;
  uid?: string;
  action: string;
  target?: string;
  allowed: boolean;
  details?: string;
  createdAt: string;
}

export interface PlatformStatsSummary {
  syncedAt: string;
  totalUsers: number;
  activeUsers: number;
  verifiedKycUsers: number;
  pendingKycUsers: number;
  totalAvailableByCurrency: Record<string, number>;
  totalPendingByCurrency: Record<string, number>;
  totalTransactions: number;
  depositsCount: number;
  withdrawalsCount: number;
  transfersCount: number;
  pendingTransactions: number;
  failedTransactions: number;
  openAlertsCount: number;
  openTicketsCount: number;
  linkedTelegramUsers: number;
}

export function maskEmail(email: string | undefined): string {
  if (!email || !email.includes('@')) return 'Non renseigné';
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  const visible = local.length <= 2 ? local[0] || '*' : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

export function maskPhone(phone: string | undefined): string {
  const digits = (phone || '').replace(/[^\d+]/g, '');
  if (!digits) return 'Non renseigné';
  if (digits.length <= 4) return '••••';
  return `${digits.slice(0, Math.min(4, digits.length - 4))} •••• ${digits.slice(-4)}`;
}

export function hashLinkCode(code: string): string {
  return crypto.createHash('sha256').update(code.trim().toUpperCase(), 'utf8').digest('hex');
}

function sanitizeNumber(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function sanitizeStr(val: unknown, maxLen: number): string {
  return typeof val === 'string' ? val.trim().slice(0, maxLen) : '';
}

function sanitizeTxList(raw: unknown, maxCount: number): SyncedTransactionSummary[] {
  if (!Array.isArray(raw)) return [];
  const result: SyncedTransactionSummary[] = [];
  for (const item of raw.slice(0, maxCount)) {
    if (!item || typeof item !== 'object') continue;
    const t = item as Record<string, unknown>;
    const id = sanitizeStr(t.id, 128);
    const userId = sanitizeStr(t.userId, 128);
    if (!id || !userId) continue;
    result.push({
      id,
      userId,
      ...(typeof t.relatedUserId === 'string' && t.relatedUserId.trim()
        ? { relatedUserId: sanitizeStr(t.relatedUserId, 128) }
        : {}),
      ...(typeof t.userName === 'string' && t.userName.trim()
        ? { userName: sanitizeStr(t.userName, 120) }
        : {}),
      reference: sanitizeStr(t.reference, 80) || id,
      type: sanitizeStr(t.type, 40) || 'TRANSACTION',
      status: sanitizeStr(t.status, 40) || 'UNKNOWN',
      amount: sanitizeNumber(t.amount),
      ...(t.fee !== undefined ? { fee: sanitizeNumber(t.fee) } : {}),
      ...(t.netAmount !== undefined ? { netAmount: sanitizeNumber(t.netAmount) } : {}),
      currency: (sanitizeStr(t.currency, 10) || 'XAF').toUpperCase(),
      ...(typeof t.method === 'string' && t.method.trim()
        ? { method: sanitizeStr(t.method, 80) }
        : {}),
      ...(typeof t.recipientName === 'string' && t.recipientName.trim()
        ? { recipientName: sanitizeStr(t.recipientName, 120) }
        : {}),
      createdAt: sanitizeStr(t.createdAt, 40) || new Date().toISOString(),
    });
  }
  return result.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

const MAX_AUDIT_LOGS = 300;
const LINK_CODE_TTL_MS = 15 * 60 * 1000;
const TELEGRAM_LINKS_COLLECTION = 'telegram_links';

class TelegramDirectoryStore {
  private readonly storePath = path.resolve(process.cwd(), '.data', 'telegram-directory.json');
  private readonly persistenceEnabled = process.env.NODE_ENV !== 'test';

  private linksByUid = new Map<string, TelegramLinkRecord>();
  private uidByChatId = new Map<string, string>();
  private pendingCodes = new Map<string, PendingLinkCode>(); // key = codeHash
  private userSnapshots = new Map<string, SyncedUserSnapshot>();
  private adminSnapshot: SyncedAdminSnapshot | null = null;
  private auditLogs: TelegramAuditEntry[] = [];
  private hydratedFromDb = false;

  constructor() {
    this.loadState();
  }

  private getDbEnabled(): boolean {
    return this.persistenceEnabled && isAdminDbConfigured();
  }

  /**
   * Loads existing persistent Telegram links from Firestore into memory without ever
   * overwriting or resetting valid bindings.
   */
  public async hydrateLinksFromDb(): Promise<number> {
    if (!this.getDbEnabled()) return this.linksByUid.size;
    try {
      const snap = await adminDb.collection(TELEGRAM_LINKS_COLLECTION).limit(1000).get();
      let loaded = 0;
      for (const doc of snap.docs) {
        const data = doc.data() as Partial<TelegramLinkRecord>;
        const uid = sanitizeStr(data.uid || doc.id, 128);
        const chatId = sanitizeStr(data.chatId, 64);
        const telegramUserId = sanitizeStr(data.telegramUserId, 64) || chatId;
        if (!uid || !chatId) continue;
        const record: TelegramLinkRecord = {
          uid,
          chatId,
          telegramUserId,
          telegramFirstName: sanitizeStr(data.telegramFirstName, 80) || undefined,
          linkedAt: sanitizeStr(data.linkedAt, 40) || new Date().toISOString(),
          lastCommandAt: sanitizeStr(data.lastCommandAt, 40) || undefined,
        };
        this.linksByUid.set(uid, record);
        this.uidByChatId.set(chatId, uid);
        loaded++;
      }
      this.hydratedFromDb = true;
      if (loaded > 0) this.persistState();
      return loaded;
    } catch (err) {
      console.warn(
        '[TelegramDirectoryStore] Firestore link hydration unavailable:',
        err instanceof Error ? err.message : 'unknown_error',
      );
      return this.linksByUid.size;
    }
  }

  private async persistLinkToDb(link: TelegramLinkRecord): Promise<void> {
    if (!this.getDbEnabled()) return;
    try {
      await adminDb.collection(TELEGRAM_LINKS_COLLECTION).doc(link.uid).set(
        {
          uid: link.uid,
          chatId: link.chatId,
          telegramUserId: link.telegramUserId,
          ...(link.telegramFirstName ? { telegramFirstName: link.telegramFirstName } : {}),
          linkedAt: link.linkedAt,
          ...(link.lastCommandAt ? { lastCommandAt: link.lastCommandAt } : {}),
          updatedAt: new Date().toISOString(),
        },
        { merge: true },
      );
    } catch (err) {
      console.warn(
        '[TelegramDirectoryStore] Failed to persist Telegram link to Firestore:',
        err instanceof Error ? err.message : 'write_failed',
      );
    }
  }

  private async deleteLinkFromDb(uid: string): Promise<void> {
    if (!this.getDbEnabled()) return;
    try {
      await adminDb.collection(TELEGRAM_LINKS_COLLECTION).doc(uid).delete();
    } catch (err) {
      console.warn(
        '[TelegramDirectoryStore] Failed to delete Telegram link from Firestore:',
        err instanceof Error ? err.message : 'delete_failed',
      );
    }
  }

  public async getLinkByUidAsync(uid: string): Promise<TelegramLinkRecord | null> {
    const cached = this.linksByUid.get(uid);
    if (cached) return cached;
    if (!this.getDbEnabled()) return null;
    try {
      const doc = await adminDb.collection(TELEGRAM_LINKS_COLLECTION).doc(uid).get();
      if (!doc.exists) return null;
      const data = doc.data() as Partial<TelegramLinkRecord>;
      const chatId = sanitizeStr(data.chatId, 64);
      if (!chatId) return null;
      const record: TelegramLinkRecord = {
        uid,
        chatId,
        telegramUserId: sanitizeStr(data.telegramUserId, 64) || chatId,
        telegramFirstName: sanitizeStr(data.telegramFirstName, 80) || undefined,
        linkedAt: sanitizeStr(data.linkedAt, 40) || new Date().toISOString(),
        lastCommandAt: sanitizeStr(data.lastCommandAt, 40) || undefined,
      };
      this.linksByUid.set(uid, record);
      this.uidByChatId.set(chatId, uid);
      this.persistState();
      return record;
    } catch {
      return null;
    }
  }

  public async getLinkByChatIdAsync(chatId: string): Promise<TelegramLinkRecord | null> {
    const cachedUid = this.uidByChatId.get(chatId);
    if (cachedUid) {
      const link = this.linksByUid.get(cachedUid);
      if (link) return link;
    }
    if (!this.getDbEnabled()) return null;
    if (!this.hydratedFromDb) {
      await this.hydrateLinksFromDb();
      const afterHydrate = this.uidByChatId.get(chatId);
      if (afterHydrate) return this.linksByUid.get(afterHydrate) || null;
    }
    try {
      const snap = await adminDb
        .collection(TELEGRAM_LINKS_COLLECTION)
        .where('chatId', '==', chatId)
        .limit(1)
        .get();
      if (snap.empty) return null;
      const doc = snap.docs[0];
      const data = doc.data() as Partial<TelegramLinkRecord>;
      const uid = sanitizeStr(data.uid || doc.id, 128);
      if (!uid) return null;
      const record: TelegramLinkRecord = {
        uid,
        chatId,
        telegramUserId: sanitizeStr(data.telegramUserId, 64) || chatId,
        telegramFirstName: sanitizeStr(data.telegramFirstName, 80) || undefined,
        linkedAt: sanitizeStr(data.linkedAt, 40) || new Date().toISOString(),
        lastCommandAt: sanitizeStr(data.lastCommandAt, 40) || undefined,
      };
      this.linksByUid.set(uid, record);
      this.uidByChatId.set(chatId, uid);
      this.persistState();
      return record;
    } catch {
      return null;
    }
  }

  private loadState(): void {
    if (!this.persistenceEnabled) return;
    try {
      if (!fs.existsSync(this.storePath)) return;
      const raw = JSON.parse(fs.readFileSync(this.storePath, 'utf8')) as {
        links?: TelegramLinkRecord[];
        pendingCodes?: PendingLinkCode[];
        userSnapshots?: SyncedUserSnapshot[];
        adminSnapshot?: SyncedAdminSnapshot | null;
        auditLogs?: TelegramAuditEntry[];
      };
      if (Array.isArray(raw.links)) {
        for (const l of raw.links) {
          if (l && typeof l.uid === 'string' && typeof l.chatId === 'string') {
            this.linksByUid.set(l.uid, l);
            this.uidByChatId.set(l.chatId, l.uid);
          }
        }
      }
      if (Array.isArray(raw.pendingCodes)) {
        const now = Date.now();
        for (const c of raw.pendingCodes) {
          if (c && c.codeHash && new Date(c.expiresAt).getTime() > now) {
            this.pendingCodes.set(c.codeHash, c);
          }
        }
      }
      if (Array.isArray(raw.userSnapshots)) {
        for (const s of raw.userSnapshots) {
          if (s && typeof s.uid === 'string') {
            this.userSnapshots.set(s.uid, s);
          }
        }
      }
      if (raw.adminSnapshot && typeof raw.adminSnapshot === 'object') {
        this.adminSnapshot = raw.adminSnapshot;
      }
      if (Array.isArray(raw.auditLogs)) {
        this.auditLogs = raw.auditLogs.slice(-MAX_AUDIT_LOGS);
      }
    } catch {
      // Ignore corrupt file safely
    }
  }

  private persistState(): void {
    if (!this.persistenceEnabled) return;
    try {
      const dir = path.dirname(this.storePath);
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const tmpPath = `${this.storePath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(
        tmpPath,
        JSON.stringify({
          updatedAt: new Date().toISOString(),
          links: Array.from(this.linksByUid.values()),
          pendingCodes: Array.from(this.pendingCodes.values()),
          userSnapshots: Array.from(this.userSnapshots.values()).slice(-300),
          adminSnapshot: this.adminSnapshot,
          auditLogs: this.auditLogs.slice(-MAX_AUDIT_LOGS),
        }),
        { encoding: 'utf8', mode: 0o600 },
      );
      fs.renameSync(tmpPath, this.storePath);
    } catch (err) {
      console.warn('Telegram directory save warning:', err instanceof Error ? err.message : 'write failed');
    }
  }

  private pruneExpiredCodes(): void {
    const now = Date.now();
    for (const [hash, entry] of this.pendingCodes.entries()) {
      if (new Date(entry.expiresAt).getTime() <= now) {
        this.pendingCodes.delete(hash);
      }
    }
  }

  public recordAudit(entry: Omit<TelegramAuditEntry, 'id' | 'createdAt'>): TelegramAuditEntry {
    const record: TelegramAuditEntry = {
      id: `tga_${crypto.randomBytes(5).toString('hex')}`,
      ...entry,
      createdAt: new Date().toISOString(),
    };
    this.auditLogs.push(record);
    if (this.auditLogs.length > MAX_AUDIT_LOGS) {
      this.auditLogs.splice(0, this.auditLogs.length - MAX_AUDIT_LOGS);
    }
    this.persistState();
    return record;
  }

  public listAuditLogs(limit = 30): TelegramAuditEntry[] {
    return this.auditLogs.slice(-Math.max(1, Math.min(200, limit))).reverse();
  }

  public createLinkCode(uid: string, email: string, displayName: string): { code: string; expiresAt: string } {
    this.pruneExpiredCodes();
    // Remove previous pending codes for this same uid
    for (const [hash, entry] of this.pendingCodes.entries()) {
      if (entry.uid === uid) this.pendingCodes.delete(hash);
    }
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = crypto.randomBytes(8);
    let suffix = '';
    for (let i = 0; i < 8; i++) {
      suffix += alphabet[bytes[i] % alphabet.length];
    }
    const code = `BRG-TG-${suffix}`;
    const codeHash = hashLinkCode(code);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + LINK_CODE_TTL_MS).toISOString();

    this.pendingCodes.set(codeHash, {
      codeHash,
      uid,
      email: sanitizeStr(email, 160),
      displayName: sanitizeStr(displayName, 120) || 'Client BRIDGE',
      createdAt: now.toISOString(),
      expiresAt,
    });
    this.persistState();
    return { code, expiresAt };
  }

  public redeemLinkCode(
    rawCode: string,
    chatId: string,
    telegramUserId: string,
    telegramFirstName?: string,
  ): { ok: boolean; error?: string; link?: TelegramLinkRecord; displayName?: string } {
    this.pruneExpiredCodes();
    const cleanCode = rawCode.trim().toUpperCase();
    if (!/^BRG-TG-[A-Z0-9]{6,12}$/.test(cleanCode)) {
      return { ok: false, error: 'Format du code invalide. Exemple : BRG-TG-XXXXYYYY' };
    }
    const codeHash = hashLinkCode(cleanCode);
    const entry = this.pendingCodes.get(codeHash);
    if (!entry) {
      return { ok: false, error: 'Code introuvable, déjà utilisé ou expiré. Générez un nouveau code dans BRIDGE.' };
    }
    // Single-use consumption
    this.pendingCodes.delete(codeHash);

    // Detach any old link on this chatId or uid to prevent stale mappings
    const previousUid = this.uidByChatId.get(chatId);
    if (previousUid && previousUid !== entry.uid) {
      this.linksByUid.delete(previousUid);
    }
    const previousLink = this.linksByUid.get(entry.uid);
    if (previousLink && previousLink.chatId !== chatId) {
      this.uidByChatId.delete(previousLink.chatId);
    }

    const link: TelegramLinkRecord = {
      uid: entry.uid,
      chatId,
      telegramUserId,
      telegramFirstName: sanitizeStr(telegramFirstName, 80) || undefined,
      linkedAt: new Date().toISOString(),
      lastCommandAt: new Date().toISOString(),
    };
    this.linksByUid.set(entry.uid, link);
    this.uidByChatId.set(chatId, entry.uid);

    // Persist durably in Firestore (only modified by explicit /link CODE redemption)
    if (previousUid && previousUid !== entry.uid) {
      void this.deleteLinkFromDb(previousUid);
    }
    void this.persistLinkToDb(link);

    this.recordAudit({
      actorType: 'USER',
      chatId,
      uid: entry.uid,
      action: 'LINK_ACCOUNT',
      target: entry.uid,
      allowed: true,
      details: 'Compte Telegram associé via code à usage unique vérifié.',
    });

    return { ok: true, link, displayName: entry.displayName };
  }

  public async unlinkByUidAsync(uid: string): Promise<boolean> {
    const existing = this.linksByUid.get(uid) || (await this.getLinkByUidAsync(uid));
    if (!existing) return false;
    this.linksByUid.delete(uid);
    this.uidByChatId.delete(existing.chatId);
    await this.deleteLinkFromDb(uid);
    this.recordAudit({
      actorType: 'USER',
      chatId: existing.chatId,
      uid,
      action: 'UNLINK_ACCOUNT',
      target: uid,
      allowed: true,
      details: 'Association Telegram révoquée volontairement depuis BRIDGE.',
    });
    return true;
  }

  public unlinkByUid(uid: string): boolean {
    const existing = this.linksByUid.get(uid);
    if (!existing) return false;
    this.linksByUid.delete(uid);
    this.uidByChatId.delete(existing.chatId);
    void this.deleteLinkFromDb(uid);
    this.recordAudit({
      actorType: 'USER',
      chatId: existing.chatId,
      uid,
      action: 'UNLINK_ACCOUNT',
      target: uid,
      allowed: true,
      details: 'Association Telegram révoquée volontairement depuis l’application BRIDGE.',
    });
    return true;
  }

  public unlinkByChatId(chatId: string): { unlinked: boolean; uid?: string } {
    const uid = this.uidByChatId.get(chatId);
    if (!uid) return { unlinked: false };
    this.uidByChatId.delete(chatId);
    this.linksByUid.delete(uid);
    void this.deleteLinkFromDb(uid);
    this.recordAudit({
      actorType: 'USER',
      chatId,
      uid,
      action: 'UNLINK_ACCOUNT',
      target: uid,
      allowed: true,
      details: 'Association Telegram révoquée volontairement via /unlink.',
    });
    return { unlinked: true, uid };
  }

  public getLinkByUid(uid: string): TelegramLinkRecord | null {
    return this.linksByUid.get(uid) || null;
  }

  public getLinkByChatId(chatId: string): TelegramLinkRecord | null {
    const uid = this.uidByChatId.get(chatId);
    if (!uid) return null;
    return this.linksByUid.get(uid) || null;
  }

  public touchLinkActivity(chatId: string): void {
    const uid = this.uidByChatId.get(chatId);
    if (!uid) return;
    const link = this.linksByUid.get(uid);
    if (!link) return;
    link.lastCommandAt = new Date().toISOString();
    this.persistState();
  }

  public saveUserSnapshot(uid: string, raw: Record<string, unknown>): SyncedUserSnapshot {
    const now = new Date().toISOString();
    const transactions = sanitizeTxList(raw.transactions, 50);
    const notifications: SyncedNotificationSummary[] = [];
    if (Array.isArray(raw.notifications)) {
      for (const n of raw.notifications.slice(0, 20)) {
        if (!n || typeof n !== 'object') continue;
        const item = n as Record<string, unknown>;
        const id = sanitizeStr(item.id, 128);
        if (!id) continue;
        notifications.push({
          id,
          title: sanitizeStr(item.title, 120),
          message: sanitizeStr(item.message, 300),
          category: sanitizeStr(item.category, 40) || 'SYSTEM',
          read: Boolean(item.read),
          createdAt: sanitizeStr(item.createdAt, 40) || now,
        });
      }
    }

    const snap: SyncedUserSnapshot = {
      uid,
      firstName: sanitizeStr(raw.firstName, 80) || 'Client',
      lastName: sanitizeStr(raw.lastName, 80) || 'BRIDGE',
      email: sanitizeStr(raw.email, 160),
      phone: sanitizeStr(raw.phone, 32) || undefined,
      country: sanitizeStr(raw.country, 8) || 'CM',
      city: sanitizeStr(raw.city, 80) || undefined,
      payCode: sanitizeStr(raw.payCode, 32) || undefined,
      kycStatus: sanitizeStr(raw.kycStatus, 32) || 'UNVERIFIED',
      kycLevel: Math.max(0, Math.min(3, Math.floor(sanitizeNumber(raw.kycLevel)))),
      accountStatus: sanitizeStr(raw.accountStatus, 32) || 'ACTIVE',
      availableBalance: sanitizeNumber(raw.availableBalance),
      pendingBalance: sanitizeNumber(raw.pendingBalance),
      blockedBalance: sanitizeNumber(raw.blockedBalance),
      primaryCurrency: (sanitizeStr(raw.primaryCurrency, 10) || 'XAF').toUpperCase(),
      totalDeposited: sanitizeNumber(raw.totalDeposited),
      totalWithdrawn: sanitizeNumber(raw.totalWithdrawn),
      totalSent: sanitizeNumber(raw.totalSent),
      totalReceived: sanitizeNumber(raw.totalReceived),
      createdAt: sanitizeStr(raw.createdAt, 40) || now,
      lastActivityAt: sanitizeStr(raw.lastActivityAt, 40) || now,
      syncedAt: now,
      transactions,
      notifications,
    };

    this.userSnapshots.set(uid, snap);
    this.persistState();
    return snap;
  }

  public getUserSnapshot(uid: string): SyncedUserSnapshot | null {
    return this.userSnapshots.get(uid) || null;
  }

  public saveAdminSnapshot(adminUid: string, raw: Record<string, unknown>): SyncedAdminSnapshot {
    const now = new Date().toISOString();
    const users: SyncedAdminUserSummary[] = [];
    if (Array.isArray(raw.users)) {
      for (const u of raw.users.slice(0, 300)) {
        if (!u || typeof u !== 'object') continue;
        const item = u as Record<string, unknown>;
        const uid = sanitizeStr(item.uid, 128);
        if (!uid) continue;
        users.push({
          uid,
          firstName: sanitizeStr(item.firstName, 80),
          lastName: sanitizeStr(item.lastName, 80),
          email: sanitizeStr(item.email, 160),
          phone: sanitizeStr(item.phone, 32) || undefined,
          country: sanitizeStr(item.country, 8) || 'CM',
          payCode: sanitizeStr(item.payCode, 32) || undefined,
          kycStatus: sanitizeStr(item.kycStatus, 32) || 'UNVERIFIED',
          kycLevel: Math.max(0, Math.min(3, Math.floor(sanitizeNumber(item.kycLevel)))),
          accountStatus: sanitizeStr(item.accountStatus, 32) || 'ACTIVE',
          availableBalance: sanitizeNumber(item.availableBalance),
          pendingBalance: sanitizeNumber(item.pendingBalance),
          blockedBalance: sanitizeNumber(item.blockedBalance),
          primaryCurrency: (sanitizeStr(item.primaryCurrency, 10) || 'XAF').toUpperCase(),
          createdAt: sanitizeStr(item.createdAt, 40) || now,
          lastActivityAt: sanitizeStr(item.lastActivityAt, 40) || now,
        });
      }
    }

    const alerts: SyncedRiskAlertSummary[] = [];
    if (Array.isArray(raw.alerts)) {
      for (const a of raw.alerts.slice(0, 50)) {
        if (!a || typeof a !== 'object') continue;
        const item = a as Record<string, unknown>;
        const id = sanitizeStr(item.id, 128);
        if (!id) continue;
        alerts.push({
          id,
          userId: sanitizeStr(item.userId, 128) || undefined,
          severity: sanitizeStr(item.severity, 32) || 'MEDIUM',
          title: sanitizeStr(item.title, 160),
          status: sanitizeStr(item.status, 32) || 'OPEN',
          ...(item.riskScore !== undefined ? { riskScore: sanitizeNumber(item.riskScore) } : {}),
          createdAt: sanitizeStr(item.createdAt, 40) || now,
        });
      }
    }

    const snap: SyncedAdminSnapshot = {
      syncedAt: now,
      syncedByUid: adminUid,
      users: users.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
      transactions: sanitizeTxList(raw.transactions, 200),
      alerts: alerts.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
      pendingKycCount: Math.max(0, Math.floor(sanitizeNumber(raw.pendingKycCount))),
      openTicketsCount: Math.max(0, Math.floor(sanitizeNumber(raw.openTicketsCount))),
    };

    this.adminSnapshot = snap;
    this.persistState();
    return snap;
  }

  public getAdminSnapshot(): SyncedAdminSnapshot | null {
    return this.adminSnapshot;
  }

  public searchAdminUsers(query: string): SyncedAdminUserSummary[] {
    const users = this.adminSnapshot?.users || [];
    const q = query.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) =>
      `${u.uid} ${u.firstName} ${u.lastName} ${u.email} ${u.payCode || ''}`
        .toLowerCase()
        .includes(q),
    );
  }

  public getUserTransactionsForAdmin(uid: string, limit = 10): SyncedTransactionSummary[] {
    const adminTxs = (this.adminSnapshot?.transactions || []).filter(
      (t) => t.userId === uid || t.relatedUserId === uid,
    );
    if (adminTxs.length > 0) return adminTxs.slice(0, limit);
    return (this.userSnapshots.get(uid)?.transactions || []).slice(0, limit);
  }

  public computePlatformStats(): PlatformStatsSummary | null {
    const snap = this.adminSnapshot;
    if (!snap) return null;

    const totalAvailableByCurrency: Record<string, number> = {};
    const totalPendingByCurrency: Record<string, number> = {};
    let activeUsers = 0;
    let verifiedKycUsers = 0;
    let pendingKycUsers = 0;

    for (const u of snap.users) {
      if (u.accountStatus === 'ACTIVE') activeUsers++;
      if (u.kycStatus === 'VERIFIED') verifiedKycUsers++;
      if (u.kycStatus === 'PENDING' || u.kycStatus === 'MORE_INFO') pendingKycUsers++;
      const cur = u.primaryCurrency || 'XAF';
      totalAvailableByCurrency[cur] = Math.round(((totalAvailableByCurrency[cur] || 0) + u.availableBalance) * 100) / 100;
      totalPendingByCurrency[cur] = Math.round(((totalPendingByCurrency[cur] || 0) + u.pendingBalance) * 100) / 100;
    }

    let depositsCount = 0;
    let withdrawalsCount = 0;
    let transfersCount = 0;
    let pendingTransactions = 0;
    let failedTransactions = 0;

    for (const tx of snap.transactions) {
      if (tx.type === 'DEPOSIT') depositsCount++;
      else if (tx.type === 'WITHDRAWAL') withdrawalsCount++;
      else if (tx.type === 'TRANSFER') transfersCount++;
      if (tx.status === 'PENDING' || tx.status === 'PROCESSING') pendingTransactions++;
      if (tx.status === 'FAILED' || tx.status === 'REJECTED') failedTransactions++;
    }

    return {
      syncedAt: snap.syncedAt,
      totalUsers: snap.users.length,
      activeUsers,
      verifiedKycUsers,
      pendingKycUsers: Math.max(pendingKycUsers, snap.pendingKycCount),
      totalAvailableByCurrency,
      totalPendingByCurrency,
      totalTransactions: snap.transactions.length,
      depositsCount,
      withdrawalsCount,
      transfersCount,
      pendingTransactions,
      failedTransactions,
      openAlertsCount: snap.alerts.filter((a) => a.status === 'OPEN').length,
      openTicketsCount: snap.openTicketsCount,
      linkedTelegramUsers: this.linksByUid.size,
    };
  }

  public getDirectoryCounts(): {
    linkedUsers: number;
    syncedUsers: number;
    adminSnapshotSyncedAt: string | null;
    adminUsersCount: number;
    adminTransactionsCount: number;
    auditLogsCount: number;
  } {
    return {
      linkedUsers: this.linksByUid.size,
      syncedUsers: this.userSnapshots.size,
      adminSnapshotSyncedAt: this.adminSnapshot?.syncedAt || null,
      adminUsersCount: this.adminSnapshot?.users.length || 0,
      adminTransactionsCount: this.adminSnapshot?.transactions.length || 0,
      auditLogsCount: this.auditLogs.length,
    };
  }

  public resetForTests(): void {
    if (process.env.NODE_ENV !== 'test') return;
    this.linksByUid.clear();
    this.uidByChatId.clear();
    this.pendingCodes.clear();
    this.userSnapshots.clear();
    this.adminSnapshot = null;
    this.auditLogs = [];
  }
}

export const telegramDirectoryStore = new TelegramDirectoryStore();
