import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getPaymentConfig } from '../../config/payment.ts';
import { emailDispatchService } from '../email/EmailDispatchService.ts';
import { paymentService } from '../payments/PaymentService.ts';
import {
  maskEmail,
  maskPhone,
  telegramDirectoryStore,
  type SyncedTransactionSummary,
} from './TelegramDirectoryStore.ts';

export type TelegramEventType =
  | 'USER_REGISTERED'
  | 'USER_LOGIN'
  | 'DEPOSIT_INITIATED'
  | 'DEPOSIT_COMPLETED'
  | 'DEPOSIT_FAILED'
  | 'WITHDRAWAL_REQUESTED'
  | 'WITHDRAWAL_APPROVED'
  | 'WITHDRAWAL_REJECTED'
  | 'WITHDRAWAL_COMPLETED'
  | 'WITHDRAWAL_FAILED'
  | 'TRANSFER_COMPLETED'
  | 'TRANSFER_RECEIVED'
  | 'PAYMENT_LINK_CREATED'
  | 'PAYMENT_LINK_PAID'
  | 'DEBT_CREATED'
  | 'DEBT_REPAYMENT'
  | 'KYC_SUBMITTED'
  | 'KYC_APPROVED'
  | 'KYC_REJECTED'
  | 'KYC_DECISION'
  | 'SUPPORT_TICKET'
  | 'CONTACT_MESSAGE'
  | 'RISK_ALERT'
  | 'WEBHOOK_REJECTED'
  | 'LOW_BALANCE_ALERT'
  | 'SYSTEM_ERROR'
  | 'ADMIN_TEST';

export interface TelegramEventInput {
  type: TelegramEventType;
  title: string;
  userName?: string;
  userEmail?: string;
  userId?: string;
  recipientUserId?: string;
  reference?: string;
  amount?: number;
  currency?: string;
  method?: string;
  status?: string;
  country?: string;
  riskScore?: number;
  details?: string;
  dedupKey?: string;
  /** When true, skips sending to admin chats (used for strictly personal notifications). */
  userOnly?: boolean;
}

export interface TelegramLogRecord {
  id: string;
  type: TelegramEventType;
  title: string;
  reference?: string;
  amount?: number;
  currency?: string;
  userEmail?: string;
  sent: boolean;
  configured: boolean;
  userNotified?: boolean;
  error?: string;
  createdAt: string;
}

export interface TelegramConfigStatus {
  configured: boolean;
  hasBotToken: boolean;
  hasChatId: boolean;
  hasWebhookSecret: boolean;
  adminCount: number;
  chatIdPreview: string | null;
  missingVars: string[];
  totalLogged: number;
  webhookUrlHint: string;
  directory: ReturnType<typeof telegramDirectoryStore.getDirectoryCounts>;
}

export interface TelegramInlineButton {
  text: string;
  callback_data: string;
}

export interface TelegramReplyMarkup {
  inline_keyboard: TelegramInlineButton[][];
}

export interface TelegramUpdate {
  update_id?: number;
  message?: {
    message_id?: number;
    text?: string;
    chat?: {
      id?: number | string;
      type?: string;
    };
    from?: {
      id?: number | string;
      username?: string;
      first_name?: string;
    };
  };
  callback_query?: {
    id?: string;
    data?: string;
    from?: {
      id?: number | string;
      username?: string;
      first_name?: string;
    };
    message?: {
      message_id?: number;
      chat?: {
        id?: number | string;
        type?: string;
      };
    };
  };
}

function cleanEnv(value: string | undefined): string {
  return (value || '').trim().replace(/^["']+|["']+$/g, '').trim();
}

export function escapeTelegramHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatAmount(amount: number | undefined, currency: string | undefined): string | null {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return null;
  const formatted = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(amount);
  return `${formatted} ${escapeTelegramHtml((currency || 'XAF').toUpperCase())}`;
}

function formatTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      dateStyle: 'short',
      timeStyle: 'short',
      timeZone: 'Africa/Douala',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function statusBadge(status: string): string {
  const s = (status || '').toUpperCase();
  if (s === 'COMPLETED' || s === 'VERIFIED' || s === 'APPROVED' || s === 'ACTIVE') return '✅';
  if (s === 'PENDING' || s === 'PROCESSING' || s === 'MORE_INFO' || s === 'OPEN') return '⏳';
  if (s === 'FAILED' || s === 'REJECTED' || s === 'BLOCKED' || s === 'SUSPENDED') return '❌';
  return 'ℹ️';
}

function txTypeLabel(type: string): string {
  switch ((type || '').toUpperCase()) {
    case 'DEPOSIT':
      return 'Dépôt';
    case 'WITHDRAWAL':
      return 'Retrait';
    case 'TRANSFER':
      return 'Transfert';
    case 'PAYMENT_LINK':
      return 'Lien de paiement';
    case 'DEBT_REPAYMENT':
      return 'Remboursement dette';
    default:
      return type || 'Opération';
  }
}

function formatTxLines(txs: SyncedTransactionSummary[], includeUser = false): string[] {
  return txs.map((tx) => {
    const icon = statusBadge(tx.status);
    const amt = formatAmount(tx.amount, tx.currency) || `${tx.amount} ${tx.currency}`;
    const who = includeUser && tx.userName ? ` — ${escapeTelegramHtml(tx.userName)}` : '';
    const recipient = !includeUser && tx.recipientName ? ` → ${escapeTelegramHtml(tx.recipientName.slice(0, 40))}` : '';
    return `${icon} <b>${escapeTelegramHtml(txTypeLabel(tx.type))}</b> ${amt}${who}${recipient}\n   <code>${escapeTelegramHtml(tx.reference)}</code> · ${escapeTelegramHtml(tx.status)} · ${escapeTelegramHtml(formatTimestamp(tx.createdAt))}`;
  });
}

const EVENT_ICONS: Record<TelegramEventType, string> = {
  USER_REGISTERED: '👤',
  USER_LOGIN: '🔐',
  DEPOSIT_INITIATED: '📥',
  DEPOSIT_COMPLETED: '💰',
  DEPOSIT_FAILED: '❌',
  WITHDRAWAL_REQUESTED: '📤',
  WITHDRAWAL_APPROVED: '✅',
  WITHDRAWAL_REJECTED: '🚫',
  WITHDRAWAL_COMPLETED: '💸',
  WITHDRAWAL_FAILED: '⚠️',
  TRANSFER_COMPLETED: '🔁',
  TRANSFER_RECEIVED: '📩',
  PAYMENT_LINK_CREATED: '🔗',
  PAYMENT_LINK_PAID: '✅',
  DEBT_CREATED: '📋',
  DEBT_REPAYMENT: '🧾',
  KYC_SUBMITTED: '🪪',
  KYC_APPROVED: '🛡️',
  KYC_REJECTED: '🚫',
  KYC_DECISION: '🛡️',
  SUPPORT_TICKET: '🎫',
  CONTACT_MESSAGE: '📩',
  RISK_ALERT: '🚨',
  WEBHOOK_REJECTED: '🛑',
  LOW_BALANCE_ALERT: '⛽',
  SYSTEM_ERROR: '🔥',
  ADMIN_TEST: '🤖',
};

const USER_MENU_KEYBOARD: TelegramReplyMarkup = {
  inline_keyboard: [
    [
      { text: '💰 Solde', callback_data: 'u:balance' },
      { text: '👤 Mon compte', callback_data: 'u:account' },
    ],
    [
      { text: '📜 Transactions', callback_data: 'u:transactions' },
      { text: '🪪 Statut KYC', callback_data: 'u:kyc' },
    ],
    [
      { text: '📥 Dépôts', callback_data: 'u:deposits' },
      { text: '📤 Retraits', callback_data: 'u:withdrawals' },
      { text: '🔁 Transferts', callback_data: 'u:transfers' },
    ],
    [
      { text: '🔔 Activités', callback_data: 'u:activities' },
      { text: '⚙️ Statut', callback_data: 'u:status' },
    ],
  ],
};

const ADMIN_MENU_KEYBOARD: TelegramReplyMarkup = {
  inline_keyboard: [
    [
      { text: '📊 Statistiques', callback_data: 'a:statistics' },
      { text: '👥 Utilisateurs', callback_data: 'a:users:1' },
    ],
    [
      { text: '📜 Transactions', callback_data: 'a:alltx:1' },
      { text: '⏳ En attente', callback_data: 'a:pending' },
    ],
    [
      { text: '📥 Dépôts', callback_data: 'a:alldep:1' },
      { text: '📤 Retraits', callback_data: 'a:allwdr:1' },
    ],
    [
      { text: '🚨 Alertes', callback_data: 'a:alerts' },
      { text: '💳 Solde marchand', callback_data: 'a:merchant_balance' },
    ],
    [
      { text: '🔄 Réconcilier', callback_data: 'a:reconcile' },
      { text: '⚙️ État système', callback_data: 'a:status' },
    ],
  ],
};

const MAX_LOG_RECORDS = 100;
const MAX_DEDUP_KEYS = 500;
const PAGE_SIZE = 6;

class TelegramBotService {
  private readonly storePath = path.resolve(process.cwd(), '.data', 'telegram-events.json');
  private readonly persistenceEnabled = process.env.NODE_ENV !== 'test';
  private readonly logs: TelegramLogRecord[] = [];
  private readonly dedupTimestamps = new Map<string, number>();
  private webhookCallbacksCheckedAt = 0;
  private webhookCallbacksEnsured = false;
  private webhookInfoCache: {
    fetchedAt: number;
    data: {
      url: string | null;
      allowedUpdates: string[];
      callbacksEnabled: boolean;
      pendingUpdateCount: number;
      lastErrorMessage: string | null;
    };
  } | null = null;

  constructor() {
    this.loadState();
  }

  private getCredentials(): {
    botToken: string;
    primaryAdminChatId: string;
    adminChatIds: string[];
    webhookSecret: string;
  } {
    const botToken = cleanEnv(process.env.TELEGRAM_BOT_TOKEN);
    const primaryAdminChatId = cleanEnv(process.env.TELEGRAM_CHAT_ID);
    const extraRaw = cleanEnv(process.env.TELEGRAM_ADMIN_CHAT_IDS);
    const set = new Set<string>();
    if (primaryAdminChatId) set.add(primaryAdminChatId);
    if (extraRaw) {
      for (const id of extraRaw.split(/[\s,;]+/)) {
        const clean = id.trim();
        if (clean) set.add(clean);
      }
    }
    return {
      botToken,
      primaryAdminChatId,
      adminChatIds: Array.from(set),
      webhookSecret: cleanEnv(process.env.TELEGRAM_WEBHOOK_SECRET),
    };
  }

  private isAdminChatId(chatId: string): boolean {
    if (!chatId) return false;
    return this.getCredentials().adminChatIds.includes(chatId);
  }

  private loadState(): void {
    if (!this.persistenceEnabled) return;
    try {
      if (!fs.existsSync(this.storePath)) return;
      const raw = JSON.parse(fs.readFileSync(this.storePath, 'utf8')) as {
        logs?: TelegramLogRecord[];
        dedup?: Array<[string, number]>;
      };
      if (Array.isArray(raw?.logs)) {
        this.logs.push(...raw.logs.slice(-MAX_LOG_RECORDS));
      }
      if (Array.isArray(raw?.dedup)) {
        for (const [k, ts] of raw.dedup.slice(-MAX_DEDUP_KEYS)) {
          if (typeof k === 'string' && typeof ts === 'number') {
            this.dedupTimestamps.set(k, ts);
          }
        }
      }
    } catch {
      // Ignore corrupt state safely
    }
  }

  private persistState(): void {
    if (!this.persistenceEnabled) return;
    try {
      const dir = path.dirname(this.storePath);
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const tmpPath = `${this.storePath}.${process.pid}.${Date.now()}.tmp`;
      const dedupEntries = Array.from(this.dedupTimestamps.entries()).slice(-MAX_DEDUP_KEYS);
      fs.writeFileSync(
        tmpPath,
        JSON.stringify({
          updatedAt: new Date().toISOString(),
          logs: this.logs.slice(-MAX_LOG_RECORDS),
          dedup: dedupEntries,
        }),
        { encoding: 'utf8', mode: 0o600 },
      );
      fs.renameSync(tmpPath, this.storePath);
    } catch (err) {
      console.warn('Telegram state save warning:', err instanceof Error ? err.message : 'write failed');
    }
  }

  public getStatus(requestOrigin?: string): TelegramConfigStatus {
    const { botToken, primaryAdminChatId, adminChatIds, webhookSecret } = this.getCredentials();
    const paymentCfg = getPaymentConfig();
    const baseUrl =
      (cleanEnv(process.env.APP_URL) && /^https?:\/\//i.test(cleanEnv(process.env.APP_URL))
        ? cleanEnv(process.env.APP_URL)
        : requestOrigin && /^https?:\/\//i.test(requestOrigin)
          ? requestOrigin
          : paymentCfg.appUrl
      ).replace(/\/+$/, '');

    const missingVars: string[] = [];
    if (!botToken) missingVars.push('TELEGRAM_BOT_TOKEN');
    if (!primaryAdminChatId) missingVars.push('TELEGRAM_CHAT_ID');

    const chatIdPreview = primaryAdminChatId
      ? primaryAdminChatId.length > 4
        ? `${primaryAdminChatId.slice(0, 2)}••••${primaryAdminChatId.slice(-2)}`
        : '••••'
      : null;

    return {
      configured: Boolean(botToken && primaryAdminChatId),
      hasBotToken: Boolean(botToken),
      hasChatId: Boolean(primaryAdminChatId),
      hasWebhookSecret: Boolean(webhookSecret),
      adminCount: adminChatIds.length,
      chatIdPreview,
      missingVars,
      totalLogged: this.logs.length,
      webhookUrlHint: `${baseUrl}/webhooks/telegram`,
      directory: telegramDirectoryStore.getDirectoryCounts(),
    };
  }

  public listRecentEvents(limit = 20): TelegramLogRecord[] {
    return this.logs.slice(-Math.max(1, Math.min(100, limit))).reverse();
  }

  public formatMessage(
    event: TelegramEventInput,
    timestampIso = new Date().toISOString(),
    options?: { userView?: boolean },
  ): string {
    const icon = EVENT_ICONS[event.type] || '🔔';
    const prefix = options?.userView ? 'BRIDGE' : 'BRIDGE PAY CONTROL';
    const lines: string[] = [`${icon} <b>${prefix} — ${escapeTelegramHtml(event.title)}</b>`];

    const amt = formatAmount(event.amount, event.currency);
    if (amt) lines.push(`• <b>Montant :</b> <code>${amt}</code>`);
    if (event.status) lines.push(`• <b>Statut :</b> ${statusBadge(event.status)} ${escapeTelegramHtml(event.status)}`);
    if (event.reference) lines.push(`• <b>Référence :</b> <code>${escapeTelegramHtml(event.reference)}</code>`);
    if (event.method) lines.push(`• <b>Canal :</b> ${escapeTelegramHtml(event.method)}`);
    if (!options?.userView && event.userName) {
      lines.push(`• <b>Utilisateur :</b> ${escapeTelegramHtml(event.userName)}`);
    }
    if (!options?.userView && event.userEmail) {
      lines.push(`• <b>E-mail :</b> ${escapeTelegramHtml(maskEmail(event.userEmail))}`);
    }
    if (event.country) lines.push(`• <b>Pays :</b> ${escapeTelegramHtml(event.country)}`);
    if (!options?.userView && typeof event.riskScore === 'number' && Number.isFinite(event.riskScore)) {
      lines.push(`• <b>Score risque :</b> ${Math.round(event.riskScore)}/100`);
    }
    if (event.details) {
      const safeDetails = escapeTelegramHtml(String(event.details).slice(0, 500));
      lines.push(`• <b>Détails :</b> ${safeDetails}`);
    }

    lines.push(`<i>${escapeTelegramHtml(formatTimestamp(timestampIso))} (Douala)</i>`);
    return lines.join('\n');
  }

  private async callTelegramApi<T = Record<string, unknown>>(
    method: string,
    payload: Record<string, unknown>,
  ): Promise<{ ok: boolean; result?: T; description?: string }> {
    const { botToken } = this.getCredentials();
    if (!botToken) {
      return { ok: false, description: 'TELEGRAM_BOT_TOKEN manquant.' };
    }
    const url = `https://api.telegram.org/bot${encodeURIComponent(botToken)}/${method}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      result?: T;
      description?: string;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, description: data.description || `Telegram HTTP ${res.status}` };
    }
    return { ok: true, result: data.result };
  }

  public async sendMessageToChat(
    chatId: string,
    htmlText: string,
    replyMarkup?: TelegramReplyMarkup,
  ): Promise<{ ok: boolean; error?: string }> {
    try {
      const payload: Record<string, unknown> = {
        chat_id: chatId,
        text: htmlText,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      };
      const res = await this.callTelegramApi('sendMessage', payload);
      if (!res.ok) {
        console.warn('Telegram sendMessage warning:', res.description || 'unknown error');
        return { ok: false, error: res.description };
      }
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur réseau Telegram.';
      console.warn('Telegram sendMessage error:', msg);
      return { ok: false, error: msg };
    }
  }

  private async answerCallback(
    callbackQueryId: string | undefined,
    text?: string,
    showAlert = false,
  ): Promise<void> {
    if (!callbackQueryId) return;
    const res = await this.callTelegramApi('answerCallbackQuery', {
      callback_query_id: callbackQueryId,
      ...(text ? { text: text.slice(0, 180), show_alert: showAlert } : {}),
    }).catch(() => ({ ok: false, description: 'network error' }));
    if (!res.ok && res.description) {
      console.warn('Telegram answerCallbackQuery warning:', res.description);
    }
  }

  public async getWebhookDiagnostics(force = false): Promise<{
    url: string | null;
    allowedUpdates: string[];
    callbacksEnabled: boolean;
    pendingUpdateCount: number;
    lastErrorMessage: string | null;
  } | null> {
    const { botToken } = this.getCredentials();
    if (!botToken) return null;
    if (!force && this.webhookInfoCache && Date.now() - this.webhookInfoCache.fetchedAt < 25_000) {
      return this.webhookInfoCache.data;
    }
    try {
      const info = await this.callTelegramApi<{
        url?: string;
        allowed_updates?: string[];
        pending_update_count?: number;
        last_error_message?: string;
      }>('getWebhookInfo', {});
      if (!info.ok || !info.result) return null;
      const allowedUpdates = Array.isArray(info.result.allowed_updates)
        ? info.result.allowed_updates
        : [];
      // In Telegram API, omitting allowed_updates receives all updates except chat_member;
      // explicitly listing ["message"] silently drops callback_query button clicks.
      const callbacksEnabled =
        Boolean(info.result.url) &&
        (allowedUpdates.length === 0 || allowedUpdates.includes('callback_query'));
      const data = {
        url: info.result.url || null,
        allowedUpdates,
        callbacksEnabled,
        pendingUpdateCount: Number(info.result.pending_update_count || 0),
        lastErrorMessage: info.result.last_error_message || null,
      };
      this.webhookInfoCache = { fetchedAt: Date.now(), data };
      return data;
    } catch {
      return null;
    }
  }

  public async ensureCallbackQueriesEnabled(): Promise<{
    checked: boolean;
    updated: boolean;
    callbacksEnabled: boolean;
  }> {
    if (this.webhookCallbacksEnsured) {
      return { checked: false, updated: false, callbacksEnabled: true };
    }
    if (Date.now() - this.webhookCallbacksCheckedAt < 60_000) {
      return { checked: false, updated: false, callbacksEnabled: false };
    }
    this.webhookCallbacksCheckedAt = Date.now();

    const { botToken, webhookSecret } = this.getCredentials();
    if (!botToken || !webhookSecret) {
      return { checked: false, updated: false, callbacksEnabled: false };
    }

    const diag = await this.getWebhookDiagnostics(true);
    if (!diag || !diag.url) {
      return { checked: true, updated: false, callbacksEnabled: false };
    }
    if (diag.callbacksEnabled) {
      this.webhookCallbacksEnsured = true;
      return { checked: true, updated: false, callbacksEnabled: true };
    }

    const res = await this.callTelegramApi('setWebhook', {
      url: diag.url,
      secret_token: webhookSecret,
      allowed_updates: ['message', 'callback_query'],
    }).catch(() => ({ ok: false, description: 'network error' }));

    if (res.ok) {
      this.webhookCallbacksEnsured = true;
      this.webhookInfoCache = null;
      return { checked: true, updated: true, callbacksEnabled: true };
    }
    console.warn('Telegram auto-refresh webhook warning:', res.description || 'unknown error');
    return { checked: true, updated: false, callbacksEnabled: false };
  }

  public async notify(
    event: TelegramEventInput,
    options?: { cooldownMs?: number },
  ): Promise<{
    sent: boolean;
    configured: boolean;
    skipped?: boolean;
    userNotified?: boolean;
    error?: string;
    record: TelegramLogRecord;
  }> {
    const now = Date.now();
    const iso = new Date(now).toISOString();

    if (event.dedupKey) {
      const last = this.dedupTimestamps.get(event.dedupKey);
      const cooldown = options?.cooldownMs ?? 24 * 60 * 60 * 1000;
      if (last && now - last < cooldown) {
        return {
          sent: false,
          configured: this.getStatus().configured,
          skipped: true,
          record: {
            id: `tg_${crypto.randomBytes(4).toString('hex')}`,
            type: event.type,
            title: event.title,
            reference: event.reference,
            amount: event.amount,
            currency: event.currency,
            userEmail: event.userEmail ? maskEmail(event.userEmail) : undefined,
            sent: false,
            configured: this.getStatus().configured,
            error: 'Ignoré (doublon récent)',
            createdAt: iso,
          },
        };
      }
    }

    const { botToken, adminChatIds } = this.getCredentials();
    const configured = Boolean(botToken && adminChatIds.length > 0);

    let sent = false;
    let userNotified = false;
    let error: string | undefined;

    if (!botToken) {
      error = 'Bot Telegram non configuré (TELEGRAM_BOT_TOKEN requis).';
    } else {
      // 1. Admin alerts (unless strictly userOnly)
      if (!event.userOnly && adminChatIds.length > 0) {
        const adminText = this.formatMessage(event, iso, { userView: false });
        for (const adminChatId of adminChatIds) {
          const delivery = await this.sendMessageToChat(adminChatId, adminText);
          if (delivery.ok) sent = true;
          else if (!error) error = delivery.error;
        }
      } else if (!event.userOnly && adminChatIds.length === 0) {
        error = 'TELEGRAM_CHAT_ID manquant pour les alertes administrateur.';
      }

      // 2. Private notification to the affected linked user (strictly isolated)
      if (event.userId && event.type !== 'RISK_ALERT' && event.type !== 'WEBHOOK_REJECTED' && event.type !== 'LOW_BALANCE_ALERT' && event.type !== 'SYSTEM_ERROR') {
        const userLink = telegramDirectoryStore.getLinkByUid(event.userId);
        if (userLink && !adminChatIds.includes(userLink.chatId)) {
          const userText = this.formatMessage(event, iso, { userView: true });
          const userDelivery = await this.sendMessageToChat(userLink.chatId, userText);
          if (userDelivery.ok) userNotified = true;
        }
      }

      // 3. Private notification to recipient for received transfers
      if (event.recipientUserId && event.recipientUserId !== event.userId) {
        const recipLink = telegramDirectoryStore.getLinkByUid(event.recipientUserId);
        if (recipLink) {
          const recipText = this.formatMessage(
            {
              ...event,
              type: 'TRANSFER_RECEIVED',
              title: 'Transfert reçu sur votre compte',
              details: event.userName ? `De : ${event.userName}` : undefined,
            },
            iso,
            { userView: true },
          );
          const recipDelivery = await this.sendMessageToChat(recipLink.chatId, recipText);
          if (recipDelivery.ok) userNotified = true;
        }
      }

      if ((sent || userNotified) && event.dedupKey) {
        this.dedupTimestamps.set(event.dedupKey, now);
      }
    }

    const record: TelegramLogRecord = {
      id: `tg_${crypto.randomBytes(5).toString('hex')}`,
      type: event.type,
      title: event.title,
      reference: event.reference,
      amount: event.amount,
      currency: event.currency,
      userEmail: event.userEmail ? maskEmail(event.userEmail) : undefined,
      sent: sent || userNotified,
      configured,
      ...(userNotified ? { userNotified: true } : {}),
      ...(error && !(sent || userNotified) ? { error } : {}),
      createdAt: iso,
    };

    this.logs.push(record);
    if (this.logs.length > MAX_LOG_RECORDS) {
      this.logs.splice(0, this.logs.length - MAX_LOG_RECORDS);
    }
    this.persistState();

    return {
      sent: sent || userNotified,
      configured,
      userNotified,
      ...(error && !(sent || userNotified) ? { error } : {}),
      record,
    };
  }

  public async registerWebhook(webhookUrl: string): Promise<{ ok: boolean; message: string }> {
    const { botToken, webhookSecret } = this.getCredentials();
    if (!botToken) {
      return { ok: false, message: 'TELEGRAM_BOT_TOKEN manquant dans les secrets serveur.' };
    }
    if (!webhookSecret) {
      return {
        ok: false,
        message: 'TELEGRAM_WEBHOOK_SECRET manquant : définissez un secret aléatoire avant d’activer les commandes Telegram.',
      };
    }
    let parsed: URL;
    try {
      parsed = new URL(webhookUrl);
    } catch {
      return { ok: false, message: 'URL webhook invalide.' };
    }
    if (parsed.protocol !== 'https:') {
      return { ok: false, message: 'Telegram exige une URL webhook HTTPS publique.' };
    }
    const res = await this.callTelegramApi('setWebhook', {
      url: parsed.toString(),
      secret_token: webhookSecret,
      allowed_updates: ['message', 'callback_query'],
    });
    if (res.ok) {
      this.webhookCallbacksEnsured = true;
      this.webhookInfoCache = null;
    }
    return res.ok
      ? { ok: true, message: `Webhook et boutons interactifs activés sur ${parsed.toString()}` }
      : { ok: false, message: res.description || 'Échec de l’enregistrement du webhook Telegram.' };
  }

  public verifyWebhookSecret(incomingSecretHeader: string | undefined): boolean {
    const { webhookSecret } = this.getCredentials();
    if (!webhookSecret || !incomingSecretHeader) return false;
    const a = Buffer.from(webhookSecret, 'utf8');
    const b = Buffer.from(incomingSecretHeader.trim(), 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  // ---- Renderers for User Space ----
  private renderUnlinkedMessage(): { text: string; markup?: TelegramReplyMarkup } {
    return {
      text: [
        '🤖 <b>BRIDGE PAY CONTROL</b>',
        '',
        'Votre compte Telegram n’est pas encore associé à un compte BRIDGE.',
        '',
        '<b>Pour connecter votre compte en toute sécurité :</b>',
        '1. Connectez-vous sur <b>BRIDGE</b>.',
        '2. Ouvrez <b>Sécurité → Bot Telegram BRIDGE</b>.',
        '3. Cliquez sur <b>Générer un code de liaison</b>.',
        '4. Envoyez ici : <code>/link BRG-TG-XXXXXXXX</code>',
        '',
        '<i>Pour votre sécurité, un code unique expirant en 15 min est requis (le pseudo Telegram n’est jamais utilisé comme preuve d’identité).</i>',
      ].join('\n'),
    };
  }

  private renderUserView(
    action: string,
    uid: string,
  ): { text: string; markup: TelegramReplyMarkup } {
    const snap = telegramDirectoryStore.getUserSnapshot(uid);
    if (!snap) {
      return {
        text: [
          'ℹ️ <b>Données en attente de synchronisation</b>',
          '',
          'Aucune donnée réelle n’a encore été synchronisée pour votre compte.',
          'Ouvrez votre tableau de bord <b>BRIDGE</b> quelques secondes puis réessayez.',
        ].join('\n'),
        markup: USER_MENU_KEYBOARD,
      };
    }

    if (action === 'account') {
      return {
        text: [
          '👤 <b>Mon profil BRIDGE</b>',
          `• <b>Nom :</b> ${escapeTelegramHtml(`${snap.firstName} ${snap.lastName}`.trim())}`,
          `• <b>ID BRIDGE :</b> <code>${escapeTelegramHtml(snap.payCode || snap.uid)}</code>`,
          `• <b>UID :</b> <code>${escapeTelegramHtml(snap.uid)}</code>`,
          `• <b>E-mail :</b> ${escapeTelegramHtml(maskEmail(snap.email))}`,
          `• <b>Téléphone :</b> ${escapeTelegramHtml(maskPhone(snap.phone))}`,
          `• <b>Pays :</b> ${escapeTelegramHtml(snap.country)}${snap.city ? ` (${escapeTelegramHtml(snap.city)})` : ''}`,
          `• <b>Statut compte :</b> ${statusBadge(snap.accountStatus)} ${escapeTelegramHtml(snap.accountStatus)}`,
          `• <b>KYC :</b> ${statusBadge(snap.kycStatus)} ${escapeTelegramHtml(snap.kycStatus)} (Niveau ${snap.kycLevel}/3)`,
          `• <b>Inscription :</b> ${escapeTelegramHtml(formatTimestamp(snap.createdAt))}`,
          `<i>Synchro : ${escapeTelegramHtml(formatTimestamp(snap.syncedAt))}</i>`,
        ].join('\n'),
        markup: USER_MENU_KEYBOARD,
      };
    }

    if (action === 'balance') {
      return {
        text: [
          '💰 <b>Mon solde BRIDGE</b>',
          `• <b>Disponible :</b> <code>${formatAmount(snap.availableBalance, snap.primaryCurrency)}</code>`,
          `• <b>En attente :</b> <code>${formatAmount(snap.pendingBalance, snap.primaryCurrency)}</code>`,
          `• <b>Réservé / bloqué :</b> <code>${formatAmount(snap.blockedBalance, snap.primaryCurrency)}</code>`,
          '',
          `• Total déposé : ${formatAmount(snap.totalDeposited, snap.primaryCurrency)}`,
          `• Total retiré : ${formatAmount(snap.totalWithdrawn, snap.primaryCurrency)}`,
          `• Total envoyé : ${formatAmount(snap.totalSent, snap.primaryCurrency)}`,
          `• Total reçu : ${formatAmount(snap.totalReceived, snap.primaryCurrency)}`,
          `<i>Synchro réelle : ${escapeTelegramHtml(formatTimestamp(snap.syncedAt))}</i>`,
        ].join('\n'),
        markup: USER_MENU_KEYBOARD,
      };
    }

    if (action === 'kyc') {
      return {
        text: [
          '🪪 <b>Statut de vérification KYC</b>',
          `• <b>Statut actuel :</b> ${statusBadge(snap.kycStatus)} ${escapeTelegramHtml(snap.kycStatus)}`,
          `• <b>Niveau :</b> ${snap.kycLevel}/3`,
          snap.kycStatus === 'VERIFIED'
            ? '• Votre identité est vérifiée : vos retraits ne sont plus limités.'
            : '• Complétez votre dossier dans <b>BRIDGE → KYC</b> pour lever la limite de retraits.',
          `<i>Synchro : ${escapeTelegramHtml(formatTimestamp(snap.syncedAt))}</i>`,
        ].join('\n'),
        markup: USER_MENU_KEYBOARD,
      };
    }

    if (action === 'activities') {
      const notifs = snap.notifications.slice(0, 8);
      if (notifs.length === 0) {
        return {
          text: '🔔 <b>Mes activités récentes</b>\n\nAucune notification enregistrée pour le moment.',
          markup: USER_MENU_KEYBOARD,
        };
      }
      const lines = notifs.map(
        (n) =>
          `• <b>${escapeTelegramHtml(n.title)}</b>\n   ${escapeTelegramHtml(n.message.slice(0, 120))}\n   <i>${escapeTelegramHtml(formatTimestamp(n.createdAt))}</i>`,
      );
      return {
        text: ['🔔 <b>Mes activités récentes</b>', '', ...lines].join('\n'),
        markup: USER_MENU_KEYBOARD,
      };
    }

    if (action === 'deposits' || action === 'withdrawals' || action === 'transfers' || action === 'transactions') {
      const filterMap: Record<string, string | null> = {
        deposits: 'DEPOSIT',
        withdrawals: 'WITHDRAWAL',
        transfers: 'TRANSFER',
        transactions: null,
      };
      const targetType = filterMap[action];
      const filtered = targetType
        ? snap.transactions.filter((t) => t.type.toUpperCase() === targetType)
        : snap.transactions;
      const titleMap: Record<string, string> = {
        deposits: '📥 Historique de mes dépôts',
        withdrawals: '📤 Historique de mes retraits',
        transfers: '🔁 Historique de mes transferts',
        transactions: '📜 Mes dernières transactions',
      };
      if (filtered.length === 0) {
        return {
          text: `<b>${titleMap[action]}</b>\n\nAucune opération enregistrée dans cette catégorie.`,
          markup: USER_MENU_KEYBOARD,
        };
      }
      const lines = formatTxLines(filtered.slice(0, 8), false);
      return {
        text: [
          `<b>${titleMap[action]} (${filtered.length})</b>`,
          '',
          ...lines,
          `<i>Synchro : ${escapeTelegramHtml(formatTimestamp(snap.syncedAt))}</i>`,
        ].join('\n'),
        markup: USER_MENU_KEYBOARD,
      };
    }

    if (action === 'status') {
      const link = telegramDirectoryStore.getLinkByUid(uid);
      return {
        text: [
          '⚙️ <b>Statut de mon espace Telegram BRIDGE</b>',
          `• <b>Liaison :</b> ✅ Compte associé`,
          `• <b>ID BRIDGE :</b> <code>${escapeTelegramHtml(snap.payCode || snap.uid)}</code>`,
          `• <b>Statut compte :</b> ${statusBadge(snap.accountStatus)} ${escapeTelegramHtml(snap.accountStatus)}`,
          `• <b>Statut KYC :</b> ${statusBadge(snap.kycStatus)} ${escapeTelegramHtml(snap.kycStatus)}`,
          `• <b>Lié le :</b> ${link ? escapeTelegramHtml(formatTimestamp(link.linkedAt)) : '—'}`,
          `• <b>Dernière synchro :</b> ${escapeTelegramHtml(formatTimestamp(snap.syncedAt))}`,
          ...(link ? [`• <b>Mon Chat ID Telegram :</b> <code>${escapeTelegramHtml(link.chatId)}</code>`] : []),
        ].join('\n'),
        markup: USER_MENU_KEYBOARD,
      };
    }

    return {
      text: [
        '✅ <b>Espace BRIDGE connecté</b>',
        `Compte : <b>${escapeTelegramHtml(`${snap.firstName} ${snap.lastName}`.trim())}</b>`,
        `ID : <code>${escapeTelegramHtml(snap.payCode || snap.uid)}</code>`,
        `Solde disponible : <code>${formatAmount(snap.availableBalance, snap.primaryCurrency)}</code>`,
        '',
        'Choisissez une option ci-dessous :',
      ].join('\n'),
      markup: USER_MENU_KEYBOARD,
    };
  }

  // ---- Renderers for Admin Space (Strictly Whitelisted) ----
  private renderAdminPaginationButtons(prefix: string, page: number, totalItems: number): TelegramReplyMarkup {
    const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
    const navRow: TelegramInlineButton[] = [];
    if (page > 1) navRow.push({ text: '◀ Précédent', callback_data: `${prefix}:${page - 1}` });
    if (page < totalPages) navRow.push({ text: 'Suivant ▶', callback_data: `${prefix}:${page + 1}` });
    return {
      inline_keyboard: [
        ...(navRow.length > 0 ? [navRow] : []),
        [{ text: '⬅ Menu Admin', callback_data: 'a:menu' }],
      ],
    };
  }

  private async renderAdminView(
    action: string,
    chatId: string,
    arg?: string,
  ): Promise<{ text: string; markup: TelegramReplyMarkup }> {
    const backAdmin: TelegramReplyMarkup = {
      inline_keyboard: [
        [
          { text: '🔄 Actualiser', callback_data: action === 'menu' ? 'a:menu' : `a:${action}` },
          { text: '⬅ Menu Admin', callback_data: 'a:menu' },
        ],
      ],
    };

    if (action === 'menu') {
      const stats = telegramDirectoryStore.computePlatformStats();
      return {
        text: [
          '🛡️ <b>BRIDGE PAY CONTROL — Console Admin</b>',
          stats
            ? `• Utilisateurs : <b>${stats.totalUsers}</b> (${stats.verifiedKycUsers} KYC vérifiés)\n• Transactions : <b>${stats.totalTransactions}</b> (${stats.pendingTransactions} en attente)\n• Alertes ouvertes : <b>${stats.openAlertsCount}</b>\n• Comptes Telegram liés : <b>${stats.linkedTelegramUsers}</b>`
            : '• Aucune synchronisation admin reçue pour le moment. Ouvrez l’espace Admin BRIDGE pour synchroniser les données réelles.',
          '',
          '<i>Recherche rapide :</i> <code>/user nom_ou_email_ou_id</code>',
        ].join('\n'),
        markup: ADMIN_MENU_KEYBOARD,
      };
    }

    if (action === 'status') {
      const cfg = getPaymentConfig();
      const emailStatus = emailDispatchService.getStatus();
      const pendingCount = paymentService.listPendingSessions(undefined, true).length;
      const dir = telegramDirectoryStore.getDirectoryCounts();
      return {
        text: [
          '⚙️ <b>BRIDGE — État système</b>',
          `• <b>Environnement :</b> ${cfg.isProd ? 'PRODUCTION' : 'DÉVELOPPEMENT'}`,
          `• <b>Passerelle paiement :</b> BRIDGE PAY (${cfg.bridgePay.isLiveReady ? 'LIVE' : cfg.bridgePay.env})`,
          `• <b>API BRIDGE PAY :</b> ${cfg.bridgePay.isConfigured ? '✅ Configurée' : '⚠️ Incomplète'}`,
          `• <b>Webhook signé :</b> ${cfg.bridgePay.isWebhookSecretConfigured ? '✅ Configuré' : '⚠️ Secret manquant'}`,
          `• <b>E-mail bienvenue :</b> ${emailStatus.configured ? `✅ ${emailStatus.provider}` : '⚠️ Non configuré'}`,
          `• <b>Sessions paiement en attente :</b> ${pendingCount}`,
          `• <b>Utilisateurs Telegram liés :</b> ${dir.linkedUsers}`,
          `• <b>Synchro admin :</b> ${dir.adminSnapshotSyncedAt ? escapeTelegramHtml(formatTimestamp(dir.adminSnapshotSyncedAt)) : 'Non reçue'}`,
          `• <b>Entrées d’audit Telegram :</b> ${dir.auditLogsCount}`,
        ].join('\n'),
        markup: backAdmin,
      };
    }

    if (action === 'merchant_balance') {
      const cfg = getPaymentConfig();
      return {
        text: [
          '💳 <b>BRIDGE PAY — État de la passerelle</b>',
          `• <b>Mode :</b> ${cfg.bridgePay.isLiveReady ? 'LIVE (actif)' : `${cfg.bridgePay.env} (configuration requise)`}`,
          `• <b>Clé API serveur :</b> ${cfg.bridgePay.isConfigured ? '✅ Configurée' : '⚠️ Manquante'}`,
          `• <b>Webhook HMAC-SHA256 :</b> ${cfg.bridgePay.isWebhookSecretConfigured ? '✅ Actif' : '⚠️ Secret manquant'}`,
          `• <b>Canaux :</b> MTN MoMo, Orange Money, Cartes`,
        ].join('\n'),
        markup: backAdmin,
      };
    }

    if (action === 'reconcile') {
      telegramDirectoryStore.recordAudit({
        actorType: 'ADMIN',
        chatId,
        action: 'ADMIN_RECONCILE',
        allowed: true,
        details: 'Réconciliation manuelle des sessions de paiement en attente.',
      });
      const results = await paymentService.reconcilePending({ isAdmin: true, limit: 15 });
      const completed = results.filter((r) => r.status === 'COMPLETED').length;
      const failed = results.filter((r) => r.status === 'FAILED').length;
      const pending = results.filter((r) => r.status === 'PENDING').length;
      return {
        text: [
          '🔄 <b>Réconciliation terminée</b>',
          `• Vérifiées : <b>${results.length}</b>`,
          `• Confirmées : <b>${completed}</b>`,
          `• Échouées : <b>${failed}</b>`,
          `• Toujours en attente : <b>${pending}</b>`,
        ].join('\n'),
        markup: backAdmin,
      };
    }

    const adminSnap = telegramDirectoryStore.getAdminSnapshot();
    if (!adminSnap) {
      return {
        text: [
          'ℹ️ <b>Données administrateur non synchronisées</b>',
          '',
          'Pour garantir des informations 100% réelles (sans simulation), ouvrez une fois votre console <b>BRIDGE Administration</b> dans le navigateur.',
          'Les utilisateurs, soldes, transactions, alertes et statistiques seront immédiatement disponibles ici.',
        ].join('\n'),
        markup: backAdmin,
      };
    }

    if (action === 'statistics') {
      const stats = telegramDirectoryStore.computePlatformStats()!;
      const availLines = Object.entries(stats.totalAvailableByCurrency).map(
        ([cur, val]) => `   • ${formatAmount(val, cur)}`,
      );
      const pendLines = Object.entries(stats.totalPendingByCurrency).map(
        ([cur, val]) => `   • ${formatAmount(val, cur)}`,
      );
      return {
        text: [
          '📊 <b>Statistiques globales BRIDGE</b>',
          `• <b>Utilisateurs inscrits :</b> ${stats.totalUsers} (${stats.activeUsers} actifs)`,
          `• <b>KYC vérifiés :</b> ${stats.verifiedKycUsers} · En attente : ${stats.pendingKycUsers}`,
          `• <b>Comptes Telegram liés :</b> ${stats.linkedTelegramUsers}`,
          '',
          '<b>Soldes disponibles cumulés :</b>',
          ...(availLines.length > 0 ? availLines : ['   • 0 XAF']),
          '<b>Soldes en attente cumulés :</b>',
          ...(pendLines.length > 0 ? pendLines : ['   • 0 XAF']),
          '',
          `• <b>Transactions (synchro) :</b> ${stats.totalTransactions}`,
          `   Dépôts : ${stats.depositsCount} · Retraits : ${stats.withdrawalsCount} · Transferts : ${stats.transfersCount}`,
          `   En attente : ${stats.pendingTransactions} · Échouées : ${stats.failedTransactions}`,
          `• <b>Alertes sécurité ouvertes :</b> ${stats.openAlertsCount}`,
          `• <b>Tickets support ouverts :</b> ${stats.openTicketsCount}`,
          `<i>Synchro : ${escapeTelegramHtml(formatTimestamp(stats.syncedAt))}</i>`,
        ].join('\n'),
        markup: backAdmin,
      };
    }

    if (action === 'users') {
      const page = Math.max(1, Number(arg) || 1);
      const total = adminSnap.users.length;
      if (total === 0) {
        return { text: '👥 Aucun utilisateur enregistré dans la synchronisation.', markup: backAdmin };
      }
      const slice = adminSnap.users.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
      const lines = slice.map(
        (u) =>
          `${statusBadge(u.accountStatus)} <b>${escapeTelegramHtml(`${u.firstName} ${u.lastName}`.trim() || 'Client')}</b>\n   ID : <code>${escapeTelegramHtml(u.payCode || u.uid)}</code> · ${escapeTelegramHtml(maskEmail(u.email))}\n   Solde : <code>${formatAmount(u.availableBalance, u.primaryCurrency)}</code> · KYC : ${escapeTelegramHtml(u.kycStatus)}`,
      );
      const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
      return {
        text: [
          `👥 <b>Utilisateurs BRIDGE (${total}) — Page ${page}/${totalPages}</b>`,
          '',
          ...lines,
          '',
          '<i>Détail :</i> <code>/user email_ou_id_ou_nom</code>',
        ].join('\n'),
        markup: this.renderAdminPaginationButtons('a:users', page, total),
      };
    }

    if (action === 'user_search') {
      const query = (arg || '').trim();
      if (!query) {
        return {
          text: '🔎 Utilisez : <code>/user nom_ou_email_ou_uid</code>',
          markup: backAdmin,
        };
      }
      const matches = telegramDirectoryStore.searchAdminUsers(query);
      if (matches.length === 0) {
        return {
          text: `🔎 Aucun utilisateur trouvé pour « ${escapeTelegramHtml(query)} ».`,
          markup: backAdmin,
        };
      }
      if (matches.length > 1) {
        const lines = matches.slice(0, 8).map(
          (u) =>
            `• <b>${escapeTelegramHtml(`${u.firstName} ${u.lastName}`.trim())}</b> (${escapeTelegramHtml(maskEmail(u.email))})\n  <code>/user ${escapeTelegramHtml(u.uid)}</code>`,
        );
        return {
          text: [
            `🔎 <b>${matches.length} comptes trouvés pour « ${escapeTelegramHtml(query)} »</b>`,
            '',
            ...lines,
          ].join('\n'),
          markup: backAdmin,
        };
      }
      const u = matches[0];
      const txs = telegramDirectoryStore.getUserTransactionsForAdmin(u.uid, 5);
      const link = telegramDirectoryStore.getLinkByUid(u.uid);
      return {
        text: [
          `👤 <b>Fiche utilisateur — ${escapeTelegramHtml(`${u.firstName} ${u.lastName}`.trim())}</b>`,
          `• <b>UID :</b> <code>${escapeTelegramHtml(u.uid)}</code>`,
          `• <b>PayCode :</b> <code>${escapeTelegramHtml(u.payCode || '—')}</code>`,
          `• <b>E-mail :</b> ${escapeTelegramHtml(maskEmail(u.email))}`,
          `• <b>Téléphone :</b> ${escapeTelegramHtml(maskPhone(u.phone))}`,
          `• <b>Pays :</b> ${escapeTelegramHtml(u.country)}`,
          `• <b>Statut :</b> ${statusBadge(u.accountStatus)} ${escapeTelegramHtml(u.accountStatus)}`,
          `• <b>KYC :</b> ${statusBadge(u.kycStatus)} ${escapeTelegramHtml(u.kycStatus)} (Niv. ${u.kycLevel}/3)`,
          `• <b>Disponible :</b> <code>${formatAmount(u.availableBalance, u.primaryCurrency)}</code>`,
          `• <b>En attente :</b> <code>${formatAmount(u.pendingBalance, u.primaryCurrency)}</code>`,
          `• <b>Telegram lié :</b> ${link ? '✅ Oui' : '❌ Non'}`,
          `• <b>Inscription :</b> ${escapeTelegramHtml(formatTimestamp(u.createdAt))}`,
          `• <b>Dernière activité :</b> ${escapeTelegramHtml(formatTimestamp(u.lastActivityAt))}`,
          '',
          `<b>Dernières opérations (${txs.length}) :</b>`,
          ...(txs.length > 0 ? formatTxLines(txs, false) : ['Aucune opération enregistrée.']),
        ].join('\n'),
        markup: backAdmin,
      };
    }

    if (action === 'alltx' || action === 'alldep' || action === 'allwdr') {
      const page = Math.max(1, Number(arg) || 1);
      const filterType = action === 'alldep' ? 'DEPOSIT' : action === 'allwdr' ? 'WITHDRAWAL' : null;
      const list = filterType
        ? adminSnap.transactions.filter((t) => t.type.toUpperCase() === filterType)
        : adminSnap.transactions;
      const label =
        action === 'alldep' ? '📥 Dépôts' : action === 'allwdr' ? '📤 Retraits' : '📜 Toutes les transactions';
      if (list.length === 0) {
        return { text: `<b>${label}</b>\n\nAucune transaction trouvée.`, markup: backAdmin };
      }
      const slice = list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
      const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
      return {
        text: [
          `<b>${label} (${list.length}) — Page ${page}/${totalPages}</b>`,
          '',
          ...formatTxLines(slice, true),
        ].join('\n'),
        markup: this.renderAdminPaginationButtons(`a:${action}`, page, list.length),
      };
    }

    if (action === 'pending') {
      const pendingSessions = paymentService.listPendingSessions(undefined, true).slice(0, 6);
      const pendingTxs = adminSnap.transactions
        .filter((t) => ['PENDING', 'PROCESSING', 'FAILED', 'REJECTED'].includes(t.status.toUpperCase()))
        .slice(0, 6);
      const sessionLines = pendingSessions.map(
        (p) =>
          `• <b>${escapeTelegramHtml(p.kind)}</b> <code>${escapeTelegramHtml(p.providerReference)}</code> — ${formatAmount(p.amount, p.currency)} (${escapeTelegramHtml(p.status)})`,
      );
      const txLines = formatTxLines(pendingTxs, true);
      if (sessionLines.length === 0 && txLines.length === 0) {
        return { text: '✅ Aucune transaction en attente ou échouée.', markup: backAdmin };
      }
      return {
        text: [
          '⏳ <b>Transactions en attente & échouées</b>',
          ...(sessionLines.length > 0 ? ['', '<b>Sessions prestataire :</b>', ...sessionLines] : []),
          ...(txLines.length > 0 ? ['', '<b>Opérations plateforme :</b>', ...txLines] : []),
        ].join('\n'),
        markup: backAdmin,
      };
    }

    if (action === 'alerts') {
      const alerts = adminSnap.alerts.slice(0, 10);
      if (alerts.length === 0) {
        return { text: '✅ Aucune alerte de sécurité ouverte.', markup: backAdmin };
      }
      const lines = alerts.map(
        (a) =>
          `🚨 <b>${escapeTelegramHtml(a.title)}</b>\n   Gravité : ${escapeTelegramHtml(a.severity)} · Statut : ${escapeTelegramHtml(a.status)}${typeof a.riskScore === 'number' ? ` · Score : ${a.riskScore}/100` : ''}\n   <i>${escapeTelegramHtml(formatTimestamp(a.createdAt))}</i>`,
      );
      return {
        text: [`🚨 <b>Alertes de sécurité (${alerts.length})</b>`, '', ...lines].join('\n'),
        markup: backAdmin,
      };
    }

    return { text: 'Action administrateur inconnue.', markup: ADMIN_MENU_KEYBOARD };
  }

  public async handleWebhookUpdate(
    update: TelegramUpdate,
    secretHeader: string | undefined,
  ): Promise<{ accepted: boolean; reason?: string; reply?: string }> {
    if (!this.verifyWebhookSecret(secretHeader)) {
      return { accepted: false, reason: 'Invalid webhook secret token' };
    }

    const cb = update?.callback_query;
    const msg = update?.message;
    const incomingChatId = cb?.message?.chat?.id !== undefined
      ? String(cb.message.chat.id)
      : msg?.chat?.id !== undefined
        ? String(msg.chat.id)
        : '';
    const telegramUserId = cb?.from?.id !== undefined
      ? String(cb.from.id)
      : msg?.from?.id !== undefined
        ? String(msg.from.id)
        : incomingChatId;
    const firstName = cb?.from?.first_name || msg?.from?.first_name || '';

    if (!incomingChatId) {
      return { accepted: true, reply: '' };
    }

    const isAdmin = this.isAdminChatId(incomingChatId);
    const linked = await telegramDirectoryStore.getLinkByChatIdAsync(incomingChatId);

    // Lazily ensure Telegram webhook allows callback_query button clicks on existing deployments
    if (msg && !this.webhookCallbacksEnsured && process.env.NODE_ENV !== 'test') {
      void this.ensureCallbackQueriesEnabled();
    }

    // Handle inline button callbacks
    if (cb && typeof cb.data === 'string') {
      const data = cb.data.trim();
      if (data.startsWith('a:')) {
        if (!isAdmin) {
          await this.answerCallback(cb.id, 'Accès réservé aux administrateurs BRIDGE.', true);
          telegramDirectoryStore.recordAudit({
            actorType: linked ? 'USER' : 'UNKNOWN',
            chatId: incomingChatId,
            uid: linked?.uid,
            action: `CALLBACK_${data}`,
            allowed: false,
            details: 'Tentative d’accès non autorisée à un bouton administrateur.',
          });
          const denied = '🛑 Accès refusé : cette action est strictement réservée aux administrateurs BRIDGE.';
          await this.sendMessageToChat(incomingChatId, denied);
          return { accepted: true, reply: denied };
        }
        await this.answerCallback(cb.id);
        const [, action, arg] = data.split(':');
        telegramDirectoryStore.recordAudit({
          actorType: 'ADMIN',
          chatId: incomingChatId,
          action: `ADMIN_${(action || 'menu').toUpperCase()}`,
          target: arg,
          allowed: true,
        });
        const view = await this.renderAdminView(action || 'menu', incomingChatId, arg);
        await this.sendMessageToChat(incomingChatId, view.text, view.markup);
        return { accepted: true, reply: view.text };
      }

      if (data.startsWith('u:')) {
        if (!linked) {
          await this.answerCallback(cb.id, 'Associez votre compte via /link CODE.', true);
          const view = this.renderUnlinkedMessage();
          await this.sendMessageToChat(incomingChatId, view.text);
          return { accepted: true, reply: view.text };
        }
        await this.answerCallback(cb.id);
        telegramDirectoryStore.touchLinkActivity(incomingChatId);
        const action = data.slice(2);
        const view = this.renderUserView(action, linked.uid);
        await this.sendMessageToChat(incomingChatId, view.text, view.markup);
        return { accepted: true, reply: view.text };
      }
      await this.answerCallback(cb.id);
      return { accepted: true };
    }

    // Handle slash commands
    const rawText = (msg?.text || '').trim();
    const parts = rawText.split(/\s+/);
    const command = (parts[0] || '').split('@')[0].toLowerCase();
    const argText = parts.slice(1).join(' ').trim();

    let reply = '';
    let markup: TelegramReplyMarkup | undefined;

    if (command === '/myid') {
      reply = [
        '🆔 <b>Votre identifiant Telegram</b>',
        `• <b>Chat ID :</b> <code>${escapeTelegramHtml(incomingChatId)}</code>`,
        `• <b>Rôle actuel :</b> ${isAdmin ? '🛡️ Administrateur autorisé' : linked ? '👤 Utilisateur lié' : 'ℹ️ Non lié'}`,
        ...(isAdmin
          ? []
          : ['<i>Pour activer l’accès admin sur cette discussion, ajoutez ce Chat ID dans TELEGRAM_CHAT_ID ou TELEGRAM_ADMIN_CHAT_IDS.</i>']),
      ].join('\n');
    } else if (command === '/link') {
      if (!argText) {
        reply = '🔑 Utilisez : <code>/link BRG-TG-XXXXXXXX</code>\nGénérez d’abord votre code dans <b>BRIDGE → Sécurité → Bot Telegram BRIDGE</b>.';
      } else {
        const res = telegramDirectoryStore.redeemLinkCode(argText, incomingChatId, telegramUserId, firstName);
        if (!res.ok) {
          reply = `❌ ${escapeTelegramHtml(res.error || 'Code invalide.')}`;
        } else {
          reply = [
            `✅ <b>Compte BRIDGE associé avec succès !</b>`,
            `Bienvenue <b>${escapeTelegramHtml(res.displayName || 'Client BRIDGE')}</b>.`,
            '',
            'Vous recevrez désormais ici vos notifications personnelles et pouvez consulter vos informations exclusives.',
          ].join('\n');
          markup = USER_MENU_KEYBOARD;
        }
      }
    } else if (command === '/unlink') {
      const res = telegramDirectoryStore.unlinkByChatId(incomingChatId);
      reply = res.unlinked
        ? '🔓 Votre compte Telegram a été dissocié de votre compte BRIDGE.'
        : 'ℹ️ Aucun compte BRIDGE n’est actuellement associé à cette discussion.';
    } else if (command === '/start' || command === '/help') {
      if (isAdmin) {
        const view = await this.renderAdminView('menu', incomingChatId);
        reply = [
          view.text,
          '',
          '<b>Commandes Admin :</b> /admin /users /user /alltransactions /allwithdrawals /alldeposits /pending /statistics /alerts /reconcile /status',
          '<b>Commandes Utilisateur :</b> /link /unlink /account /balance /transactions /deposits /withdrawals /transfers /kyc',
        ].join('\n');
        markup = ADMIN_MENU_KEYBOARD;
      } else if (linked) {
        const view = this.renderUserView('menu', linked.uid);
        reply = view.text;
        markup = view.markup;
      } else {
        const view = this.renderUnlinkedMessage();
        reply = view.text;
      }
    } else if (
      [
        '/admin',
        '/users',
        '/user',
        '/alltransactions',
        '/allwithdrawals',
        '/alldeposits',
        '/pending',
        '/statistics',
        '/alerts',
        '/reconcile',
      ].includes(command)
    ) {
      if (!isAdmin) {
        telegramDirectoryStore.recordAudit({
          actorType: linked ? 'USER' : 'UNKNOWN',
          chatId: incomingChatId,
          uid: linked?.uid,
          action: `CMD_${command.slice(1).toUpperCase()}`,
          target: argText || undefined,
          allowed: false,
          details: 'Tentative d’exécution non autorisée d’une commande administrateur.',
        });
        reply = '🛑 Accès refusé : cette commande est strictement réservée aux administrateurs autorisés de BRIDGE.';
      } else {
        telegramDirectoryStore.recordAudit({
          actorType: 'ADMIN',
          chatId: incomingChatId,
          action: `CMD_${command.slice(1).toUpperCase()}`,
          target: argText || undefined,
          allowed: true,
        });
        const map: Record<string, string> = {
          '/admin': 'menu',
          '/users': 'users',
          '/user': 'user_search',
          '/alltransactions': 'alltx',
          '/allwithdrawals': 'allwdr',
          '/alldeposits': 'alldep',
          '/pending': 'pending',
          '/statistics': 'statistics',
          '/alerts': 'alerts',
          '/reconcile': 'reconcile',
        };
        const view = await this.renderAdminView(map[command], incomingChatId, argText);
        reply = view.text;
        markup = view.markup;
      }
    } else if (
      ['/account', '/balance', '/transactions', '/deposits', '/withdrawals', '/transfers', '/kyc'].includes(command)
    ) {
      if (command === '/balance' && isAdmin && !linked) {
        const view = await this.renderAdminView('merchant_balance', incomingChatId);
        reply = view.text;
        markup = view.markup;
      } else if (!linked) {
        const view = this.renderUnlinkedMessage();
        reply = view.text;
      } else {
        telegramDirectoryStore.touchLinkActivity(incomingChatId);
        const view = this.renderUserView(command.slice(1), linked.uid);
        reply = view.text;
        markup = view.markup;
      }
    } else if (command === '/status') {
      if (isAdmin) {
        const view = await this.renderAdminView('status', incomingChatId);
        reply = view.text;
        markup = view.markup;
      } else if (linked) {
        const view = this.renderUserView('menu', linked.uid);
        reply = view.text;
        markup = view.markup;
      } else {
        const view = this.renderUnlinkedMessage();
        reply = view.text;
      }
    } else if (!isAdmin && !linked) {
      const view = this.renderUnlinkedMessage();
      reply = view.text;
    } else {
      reply = isAdmin
        ? 'Commande inconnue. Envoyez /admin ou /help pour afficher le menu.'
        : 'Commande inconnue. Envoyez /help pour afficher votre menu BRIDGE.';
      markup = isAdmin ? ADMIN_MENU_KEYBOARD : USER_MENU_KEYBOARD;
    }

    await this.sendMessageToChat(incomingChatId, reply, markup);
    return { accepted: true, reply };
  }
}

export const telegramBotService = new TelegramBotService();
