import crypto from 'node:crypto';
import { syncProjectEnvIfChanged } from '../../config/loadEnv.ts';
import { getPaymentConfig, type BridgePayConfig } from '../../config/payment.ts';
import {
  ProviderGatewayError,
  sanitizeBridgeErrorMessage,
  type PaymentInitRequest,
  type PaymentInitResponse,
  type PaymentProviderInterface,
  type PaymentVerifyResponse,
  type PayoutRequest,
  type PayoutResponse,
} from './PaymentProviderInterface.ts';
import { paymentHttpRequest } from './proxyFetch.ts';

const WEBHOOK_TOLERANCE_SECONDS = 300;

export function scrubSecretsForLog(text: string): string {
  if (!text) return '';
  return text
    .replace(/\b(?:sk|pk)_(?:live|test)_[A-Za-z0-9_\-]{6,}/gi, '[REDACTED_KEY]')
    .replace(/\bwhsec_[A-Za-z0-9_\-]{6,}/gi, '[REDACTED_SECRET]')
    .replace(/\bBearer\s+[A-Za-z0-9._\-+/=]{8,}/gi, 'Bearer [REDACTED]')
    .replace(/\bBasic\s+[A-Za-z0-9._\-+/=]{8,}/gi, 'Basic [REDACTED]')
    .replace(/(https?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi, '$1[REDACTED_PROXY_AUTH]@')
    .replace(
      /("(?:api[_-]?key|secret[_-]?key|webhook[_-]?secret|authorization|password|client_secret|access_token|private_key)"\s*:\s*")([^"]*)(")/gi,
      '$1[REDACTED]$3',
    );
}

function scrubPotentialSecrets(text: string): string {
  return scrubSecretsForLog(text);
}

function getSafeHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).host;
  } catch {
    return 'invalid_url';
  }
}

function logSasPayFailure(params: {
  action: string;
  endpoint: string;
  status: number;
  bp: BridgePayConfig;
  ref?: string;
  rawText: string;
  extra?: Record<string, unknown>;
}): void {
  const extracted = extractSafeErrorMessage(params.rawText);
  const scrubbedRaw = scrubSecretsForLog(params.rawText).slice(0, 1500);
  console.error(
    `[SasPay ERROR] ${params.action}`,
    JSON.stringify({
      endpoint: params.endpoint,
      apiHost: getSafeHost(params.bp.apiUrl),
      httpStatus: params.status,
      env: params.bp.env,
      keyMode: params.bp.apiKeyMode,
      proxyConfigured: params.bp.isProxyConfigured,
      ref: params.ref || null,
      extractedError: extracted || null,
      rawResponse: scrubbedRaw || '(empty body)',
      ...(params.extra ? { context: params.extra } : {}),
    }),
  );
}

export function extractSafeErrorMessage(rawText: string): string {
  if (!rawText) return '';
  const clean = (s: string) => scrubPotentialSecrets(s.replace(/[\r\n\t]+/g, ' ').trim());
  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    const parts: string[] = [];

    const errObj =
      typeof parsed.error === 'object' && parsed.error !== null && !Array.isArray(parsed.error)
        ? (parsed.error as Record<string, unknown>)
        : null;
    if (errObj) {
      if (typeof errObj.code === 'string' && errObj.code.trim()) {
        parts.push(`[${clean(errObj.code)}]`);
      }
      if (typeof errObj.message === 'string' && errObj.message.trim()) {
        parts.push(clean(errObj.message));
      }
      // SasPay / DRF wraps auth & gateway errors as { success: false, error: { detail: "..." }, code: 401 }
      if (typeof errObj.detail === 'string' && errObj.detail.trim()) {
        parts.push(clean(errObj.detail));
      } else if (Array.isArray(errObj.detail) && errObj.detail.length > 0) {
        parts.push(clean(errObj.detail.map(String).join(', ')));
      }
      if (Array.isArray(errObj.non_field_errors) && errObj.non_field_errors.length > 0) {
        parts.push(clean(errObj.non_field_errors.map(String).join(', ')));
      } else if (typeof errObj.non_field_errors === 'string' && errObj.non_field_errors.trim()) {
        parts.push(clean(errObj.non_field_errors));
      }
      if (errObj.details && typeof errObj.details === 'object') {
        const detailEntries = Object.entries(errObj.details as Record<string, unknown>)
          .slice(0, 5)
          .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`);
        if (detailEntries.length > 0) parts.push(clean(detailEntries.join(' ; ')));
      }
      if (parts.length === 0) {
        const subEntries: string[] = [];
        for (const [k, v] of Object.entries(errObj)) {
          if (['code', 'status', 'success'].includes(k)) continue;
          if (typeof v === 'string' && v.trim()) {
            subEntries.push(`${k}: ${v}`);
          } else if (Array.isArray(v) && v.length > 0) {
            subEntries.push(`${k}: ${v.map(String).join(', ')}`);
          }
        }
        if (subEntries.length > 0) {
          parts.push(clean(subEntries.slice(0, 5).join(' ; ')));
        }
      }
    }

    if (parts.length === 0) {
      for (const key of ['detail', 'non_field_errors', 'message', 'error', 'description']) {
        const val = parsed[key];
        if (typeof val === 'string' && val.trim()) {
          parts.push(clean(val));
          break;
        }
        if (Array.isArray(val) && val.length > 0) {
          parts.push(clean(val.map(String).join(', ')));
          break;
        }
      }
    }

    if (parts.length === 0 && parsed.data && typeof parsed.data === 'object') {
      const dataObj = parsed.data as Record<string, unknown>;
      for (const key of ['detail', 'non_field_errors', 'message', 'error']) {
        const val = dataObj[key];
        if (typeof val === 'string' && val.trim()) {
          parts.push(clean(val));
          break;
        }
        if (Array.isArray(val) && val.length > 0) {
          parts.push(clean(val.map(String).join(', ')));
          break;
        }
      }
    }

    if (parts.length === 0 && parsed.errors && typeof parsed.errors === 'object') {
      const errEntries = Object.entries(parsed.errors as Record<string, unknown>)
        .slice(0, 5)
        .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`);
      if (errEntries.length > 0) parts.push(clean(errEntries.join(' ; ')));
    }

    // Handle flat Django REST Framework validation error maps: { field: ["msg"] }
    if (parts.length === 0) {
      const fieldErrors: string[] = [];
      for (const [k, v] of Object.entries(parsed)) {
        if (['success', 'code', 'status'].includes(k)) continue;
        if (Array.isArray(v) && v.length > 0) {
          fieldErrors.push(`${k}: ${v.map(String).join(', ')}`);
        } else if (typeof v === 'string' && v.trim()) {
          fieldErrors.push(`${k}: ${v}`);
        }
      }
      if (fieldErrors.length > 0) {
        parts.push(clean(fieldErrors.slice(0, 5).join(' ; ')));
      }
    }

    return parts.join(' ').slice(0, 260);
  } catch {
    const trimmed = clean(rawText);
    if (!trimmed || /^<!doctype|^<html/i.test(trimmed)) {
      return '';
    }
    return trimmed.slice(0, 180);
  }
}

function splitCustomerName(fullName: string): { firstName: string; lastName: string } {
  const parts = (fullName || 'Client BRIDGE').trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) {
    return { firstName: (parts[0] || 'Client').slice(0, 60), lastName: 'BRIDGE' };
  }
  return {
    firstName: parts[0].slice(0, 60),
    lastName: parts.slice(1).join(' ').slice(0, 60),
  };
}

function normalizePhone(rawPhone?: string): string | undefined {
  if (!rawPhone) return undefined;
  let digits = rawPhone.replace(/[^\d]/g, '');
  if (!digits) return undefined;
  if (digits.startsWith('00') && digits.length > 4) {
    digits = digits.slice(2);
  }
  if (digits.length === 9 && digits.startsWith('6')) {
    return `+237${digits}`;
  }
  return `+${digits}`;
}

export function inferBridgePayCountry(phone?: string, fallback = 'CM'): string {
  const normalized = (phone || '').replace(/[^\d]/g, '');
  const prefixes: Array<[string, string]> = [
    ['237', 'CM'],
    ['225', 'CI'],
    ['221', 'SN'],
    ['229', 'BJ'],
    ['228', 'TG'],
    ['226', 'BF'],
    ['223', 'ML'],
    ['227', 'NE'],
    ['241', 'GA'],
    ['242', 'CG'],
    ['243', 'CD'],
    ['233', 'GH'],
    ['234', 'NG'],
    ['254', 'KE'],
    ['255', 'TZ'],
    ['251', 'ET'],
    ['266', 'LS'],
    ['256', 'UG'],
    ['250', 'RW'],
    ['232', 'SL'],
    ['265', 'MW'],
    ['258', 'MZ'],
    ['260', 'ZM'],
    ['224', 'GN'],
  ];
  for (const [prefix, iso] of prefixes) {
    if (normalized.startsWith(prefix)) return iso;
  }
  return (fallback || 'CM').toUpperCase().slice(0, 2);
}

function alignCurrencyWithCountry(requestedCurrency: string, country: string, network: string): string {
  const cleanCurrency = (requestedCurrency || 'XAF').toUpperCase();
  if (network === 'card') return cleanCurrency;
  const cemacCountries = new Set(['CM', 'GA', 'CG', 'TD', 'CF', 'GQ']);
  const uemoaCountries = new Set(['BJ', 'BF', 'CI', 'ML', 'NE', 'SN', 'TG', 'GW']);
  if (cemacCountries.has(country) && (cleanCurrency === 'XOF' || cleanCurrency === 'XAF')) {
    return 'XAF';
  }
  if (uemoaCountries.has(country) && (cleanCurrency === 'XAF' || cleanCurrency === 'XOF')) {
    return 'XOF';
  }
  return cleanCurrency;
}

export function mapBridgePayNetwork(method: string, country: string): string | undefined {
  const norm = (method || '').toUpperCase();
  const iso = (country || 'CM').toLowerCase();
  if (norm.includes('ORANGE') || norm === 'OM' || norm === 'OM_CM') {
    return `orange_${iso}`;
  }
  if (norm.includes('MTN') || norm.includes('MOMO') || norm === 'MOMO_CM') {
    return `mtn_${iso}`;
  }
  if (norm.includes('MOOV')) {
    return `moov_${iso}`;
  }
  if (norm.includes('WAVE')) {
    return `wave_${iso}`;
  }
  if (norm.includes('CARD') || norm.includes('VISA') || norm.includes('MASTERCARD')) {
    return 'card';
  }
  return undefined;
}

function pickString(objects: Array<Record<string, unknown>>, keys: string[]): string | undefined {
  for (const obj of objects) {
    for (const key of keys) {
      const val = obj[key];
      if (typeof val === 'string' && val.trim().length > 0) {
        return val.trim();
      }
    }
  }
  return undefined;
}

function pickNumber(objects: Array<Record<string, unknown>>, keys: string[]): number | undefined {
  for (const obj of objects) {
    for (const key of keys) {
      const val = obj[key];
      if (val === undefined || val === null || val === '') continue;
      const num = Number(val);
      if (Number.isFinite(num)) return num;
    }
  }
  return undefined;
}

function isSafeRedirectUrl(candidate?: string): boolean {
  if (!candidate) return false;
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function normalizeBridgePayStatus(rawStatus: string): 'PENDING' | 'COMPLETED' | 'FAILED' {
  const s = (rawStatus || '').trim().toUpperCase();
  if (
    [
      'SUCCESS',
      'SUCCESSFUL',
      'SUCCEEDED',
      'PAID',
      'COMPLETED',
      'COMPLETE',
      'ACCEPTED',
      'SETTLED',
      'APPROVED',
      'CONFIRMED',
      'VERIFIED',
      'CAPTURED',
      'DONE',
      'PROCESSED',
      'FINISHED',
    ].includes(s)
  ) {
    return 'COMPLETED';
  }
  if (
    [
      'FAILED',
      'FAIL',
      'REFUSED',
      'DECLINED',
      'CANCELLED',
      'CANCELED',
      'EXPIRED',
      'ERROR',
      'REJECTED',
      'TIMEOUT',
      'ABORTED',
    ].includes(s)
  ) {
    return 'FAILED';
  }
  return 'PENDING';
}

function getHeaderValue(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string {
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      return Array.isArray(v) ? String(v[0] || '').trim() : String(v || '').trim();
    }
  }
  return '';
}

export function verifyBridgePayWebhookPayload(
  rawBody: string,
  headers: Record<string, string | string[] | undefined>,
  webhookSecret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): { valid: boolean; reason?: string; event?: string; timestamp?: number } {
  const cleanSecret = (webhookSecret || '').trim();
  if (!cleanSecret) {
    return { valid: false, reason: 'BRIDGE_PAY_WEBHOOK_SECRET non configuré.' };
  }

  const rawSignature = getHeaderValue(headers, 'x-webhook-signature');
  const rawTimestamp = getHeaderValue(headers, 'x-webhook-timestamp');
  const eventName = getHeaderValue(headers, 'x-webhook-event');

  if (!rawSignature || !rawTimestamp) {
    return { valid: false, reason: 'En-têtes X-Webhook-Signature ou X-Webhook-Timestamp manquants.' };
  }

  const eventTimestamp = Number.parseInt(rawTimestamp, 10);
  if (!Number.isFinite(eventTimestamp) || String(eventTimestamp) !== rawTimestamp) {
    return { valid: false, reason: 'X-Webhook-Timestamp invalide.' };
  }

  if (Math.abs(nowSeconds - eventTimestamp) > WEBHOOK_TOLERANCE_SECONDS) {
    return { valid: false, reason: 'Webhook expiré (horodatage hors fenêtre de 300s).' };
  }

  const normalizedSig = rawSignature.replace(/^sha256=/i, '').trim().toLowerCase();
  const signedPayload = `${rawTimestamp}.${rawBody}`;
  const expectedSig = crypto
    .createHmac('sha256', cleanSecret)
    .update(signedPayload, 'utf8')
    .digest('hex');

  const incomingBuf = Buffer.from(normalizedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (incomingBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(incomingBuf, expectedBuf)) {
    return { valid: false, reason: 'Signature HMAC-SHA256 invalide.' };
  }

  return { valid: true, event: eventName || undefined, timestamp: eventTimestamp };
}

export class BridgePayProvider implements PaymentProviderInterface {
  public readonly name = 'bridgepay';
  public readonly displayName = 'BRIDGE PAY';

  public isConfigured(): boolean {
    return getPaymentConfig().bridgePay.isConfigured;
  }

  public isLiveReady(): boolean {
    return getPaymentConfig().bridgePay.isLiveReady;
  }

  public getDiagnostics() {
    const bp = getPaymentConfig().bridgePay;
    return {
      env: bp.env,
      configured: bp.isConfigured,
      isLiveReady: bp.isLiveReady,
      apiKeyMode: bp.apiKeyMode,
      apiKeyFormatValid: bp.apiKeyFormatValid,
      apiKeyHasWhitespace: bp.apiKeyHasWhitespace,
      apiKeyHasNonAscii: bp.apiKeyHasNonAscii,
      keyModeMismatch: bp.keyModeMismatch,
      webhookSecretConfigured: bp.isWebhookSecretConfigured,
      proxyConfigured: bp.isProxyConfigured,
      missingParams: bp.missingParams,
      supportedCurrency: bp.supportedCurrency,
      supportedChannels: bp.supportedChannels,
    };
  }

  private assertConfigReady(initialBp: BridgePayConfig): BridgePayConfig {
    let bp = initialBp;
    if (!bp.apiKey) {
      // Force an immediate disk re-check once before failing so a freshly updated .env is never missed
      syncProjectEnvIfChanged(true);
      bp = getPaymentConfig().bridgePay;
    }
    if (bp.keyModeMismatch) {
      console.warn('[BRIDGE PAY] Configuration mismatch: API key mode does not match BRIDGE_PAY_ENV');
      throw new ProviderGatewayError(
        'Le service de paiement BRIDGE est temporairement indisponible (configuration en cours de vérification).',
        503,
        undefined,
        'KEY_MODE_MISMATCH',
      );
    }
    if (!bp.apiUrlValid) {
      console.warn('[BRIDGE PAY] Configuration error: invalid gateway endpoint URL');
      throw new ProviderGatewayError(
        'Le service de paiement BRIDGE est temporairement indisponible.',
        503,
        undefined,
        'INVALID_GATEWAY_URL',
      );
    }
    if (!bp.apiKey) {
      console.warn('[BRIDGE PAY] Configuration error: BRIDGE_PAY_API_KEY missing');
      throw new ProviderGatewayError(
        'Le service de paiement BRIDGE n’est pas encore activé pour cette opération.',
        503,
        undefined,
        'MISSING_API_KEY',
      );
    }
    if (!bp.apiKeyFormatValid) {
      console.warn('[BRIDGE PAY] Configuration error: BRIDGE_PAY_API_KEY contains invalid characters or whitespace');
      throw new ProviderGatewayError(
        'Le service de paiement BRIDGE est temporairement indisponible (clé serveur mal formatée).',
        503,
        undefined,
        'INVALID_API_KEY_FORMAT',
      );
    }
    return bp;
  }

  private buildAuthHeaders(bp: BridgePayConfig, extra?: Record<string, string>): Record<string, string> {
    return {
      Accept: 'application/json',
      Authorization: `Bearer ${bp.apiKey}`,
      ...(extra || {}),
    };
  }

  private async requestJson(
    url: string,
    options: RequestInit,
    endpointLabel: string,
  ): Promise<{ ok: boolean; status: number; rawText: string; parsed: Record<string, unknown> | null }> {
    const bp = getPaymentConfig().bridgePay;
    const flatHeaders: Record<string, string> = {};
    if (options.headers && typeof options.headers === 'object' && !Array.isArray(options.headers)) {
      for (const [k, v] of Object.entries(options.headers as Record<string, string>)) {
        if (typeof v === 'string') flatHeaders[k] = v;
      }
    }

    let response: { ok: boolean; status: number; rawText: string };
    try {
      response = await paymentHttpRequest(
        url,
        {
          method: options.method || 'GET',
          headers: flatHeaders,
          body: typeof options.body === 'string' ? options.body : undefined,
          timeoutMs: 15_000,
        },
        bp.proxyUrl || undefined,
      );
    } catch (err) {
      const errObj = err instanceof Error ? err : null;
      const name = errObj?.name || 'Error';
      const causeObj = errObj && 'cause' in errObj ? (errObj as Error & { cause?: unknown }).cause : undefined;
      const errCode =
        (errObj as NodeJS.ErrnoException | null)?.code ||
        (causeObj && typeof causeObj === 'object' && 'code' in causeObj ? String((causeObj as { code?: unknown }).code) : undefined);
      const causeMessage =
        causeObj instanceof Error
          ? scrubSecretsForLog(causeObj.message)
          : typeof causeObj === 'string'
            ? scrubSecretsForLog(causeObj)
            : undefined;
      console.error(
        '[SasPay NETWORK ERROR]',
        JSON.stringify({
          endpoint: endpointLabel,
          apiHost: getSafeHost(url),
          env: bp.env,
          keyMode: bp.apiKeyMode,
          proxyConfigured: bp.isProxyConfigured,
          errorName: name,
          errorCode: errCode || null,
          errorMessage: scrubSecretsForLog(errObj?.message || String(err)).slice(0, 400),
          cause: causeMessage ? causeMessage.slice(0, 300) : null,
        }),
      );
      if (name === 'TimeoutError' || name === 'AbortError') {
        throw new ProviderGatewayError(
          'Le délai de traitement BRIDGE a expiré. Veuillez vérifier le statut de votre opération avant de réessayer.',
          504,
          undefined,
          'TIMEOUT',
        );
      }
      throw new ProviderGatewayError(
        'Connexion momentanément indisponible avec le service de paiement BRIDGE. Veuillez réessayer.',
        502,
        undefined,
        'NETWORK_ERROR',
      );
    }

    const rawText = response.rawText;
    let parsed: Record<string, unknown> | null = null;
    try {
      const candidate = JSON.parse(rawText);
      if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
        parsed = candidate as Record<string, unknown>;
      }
    } catch {
      parsed = null;
    }

    return { ok: response.ok, status: response.status, rawText, parsed };
  }

  public async testAuthentication(): Promise<{
    ok: boolean;
    env: string;
    isLiveReady: boolean;
    apiKeyMode: string;
    apiKeyFormatValid: boolean;
    apiKeyHasWhitespace: boolean;
    apiKeyHasNonAscii: boolean;
    proxyConfigured: boolean;
    webhookSecretConfigured: boolean;
    httpStatus?: number;
    gatewayDetail?: string;
    message: string;
  }> {
    syncProjectEnvIfChanged(true);
    let bp = getPaymentConfig().bridgePay;
    const buildMeta = (current: BridgePayConfig) => ({
      env: current.env,
      isLiveReady: current.isLiveReady,
      apiKeyMode: current.apiKeyMode,
      apiKeyFormatValid: current.apiKeyFormatValid,
      apiKeyHasWhitespace: current.apiKeyHasWhitespace,
      apiKeyHasNonAscii: current.apiKeyHasNonAscii,
      proxyConfigured: current.isProxyConfigured,
      webhookSecretConfigured: current.isWebhookSecretConfigured,
    });

    try {
      bp = this.assertConfigReady(bp);
      let res = await this.requestJson(
        `${bp.apiUrl}/checkout-sessions/?limit=1`,
        {
          method: 'GET',
          headers: this.buildAuthHeaders(bp),
        },
        '/checkout-sessions/',
      );

      if (res.status === 404) {
        res = await this.requestJson(
          `${bp.apiUrl}/transactions/?limit=1`,
          {
            method: 'GET',
            headers: this.buildAuthHeaders(bp),
          },
          '/transactions/',
        );
      }

      if (res.ok) {
        return {
          ...buildMeta(bp),
          ok: true,
          httpStatus: res.status,
          message: `Connexion BRIDGE PAY (${bp.env}) réussie : les identifiants serveur sont valides et opérationnels.`,
        };
      }

      const detail = extractSafeErrorMessage(res.rawText);
      const safeDetail = detail ? sanitizeBridgeErrorMessage(detail, 'rejected') : 'rejected';
      logSasPayFailure({
        action: 'testAuthentication',
        endpoint: '/checkout-sessions/',
        status: res.status,
        bp,
        rawText: res.rawText,
      });
      return {
        ...buildMeta(bp),
        ok: false,
        httpStatus: res.status,
        gatewayDetail: safeDetail,
        message:
          res.status === 401
            ? `Clé API rejetée en mode ${bp.env} (${safeDetail}). Vérifiez que la clé sk_${bp.env.toLowerCase()}_ enregistrée dans .env est active, complète et non révoquée.`
            : res.status === 403
              ? `Accès refusé en mode ${bp.env} (${safeDetail}). Vérifiez les permissions de la clé API et la liste blanche IP.`
              : `La passerelle BRIDGE PAY a retourné un statut inattendu (${res.status}).`,
      };
    } catch (err) {
      return {
        ...buildMeta(bp),
        ok: false,
        message: err instanceof Error ? sanitizeBridgeErrorMessage(err.message) : 'Échec du test de connexion BRIDGE PAY.',
      };
    }
  }

  public async initiatePayment(payload: PaymentInitRequest): Promise<PaymentInitResponse> {
    const cfg = getPaymentConfig();
    const bp = this.assertConfigReady(cfg.bridgePay);

    const isStalePreviewHost = (urlStr: string): boolean => {
      try {
        const h = new URL(urlStr).hostname.toLowerCase();
        return h.endsWith('.run.app') || h.endsWith('.ai.studio') || h.endsWith('.aistudio.google.com');
      } catch {
        return false;
      }
    };

    let returnBase = cfg.isAppUrlConfigured && !(cfg.isProd && isStalePreviewHost(cfg.appUrl)) ? cfg.appUrl : '';
    let returnPath = '/app/deposit';
    if (payload.callbackUrl) {
      try {
        const parsedCb = new URL(payload.callbackUrl);
        const cbAllowed =
          (parsedCb.protocol === 'https:' || (!cfg.isProd && parsedCb.protocol === 'http:')) &&
          !(cfg.isProd && isStalePreviewHost(parsedCb.origin));
        if (cbAllowed) {
          if (!returnBase) {
            returnBase = parsedCb.origin;
          }
          if (parsedCb.pathname && parsedCb.pathname !== '/' && parsedCb.pathname.startsWith('/')) {
            returnPath = parsedCb.pathname.replace(/\/+$/, '');
          }
        }
      } catch {
        // Ignore invalid callbackUrl
      }
    }
    if (!returnBase) {
      returnBase = cfg.isProd ? 'https://bridge-paye.com' : cfg.appUrl;
    }
    const cleanAppUrl = returnBase.replace(/\/+$/, '');
    const refEncoded = encodeURIComponent(payload.reference);
    const returnUrl = `${cleanAppUrl}${returnPath}?bridgepay_ref=${refEncoded}&status=return`;

    const phone = normalizePhone(payload.customerPhone);
    const country = inferBridgePayCountry(phone, 'CM');
    const network = mapBridgePayNetwork(payload.method, country);
    if (!network) {
      throw new ProviderGatewayError(
        'Moyen de paiement non pris en charge. Choisissez MTN Mobile Money, Orange Money ou Carte bancaire.',
        400,
      );
    }

    if (network !== 'card' && !phone) {
      throw new ProviderGatewayError(
        'Veuillez saisir le numéro Mobile Money à débiter (ex. 659214154).',
        400,
      );
    }

    const { firstName, lastName } = splitCustomerName(payload.customerName);
    const amountFormatted = (Math.round(payload.amount * 100) / 100).toFixed(2);
    const resolvedCurrency = alignCurrencyWithCountry(payload.currency || 'XAF', country, network);

    const body: Record<string, unknown> = {
      amount: amountFormatted,
      currency: resolvedCurrency,
      country,
      network,
      description: payload.description.slice(0, 180),
      customer: {
        // Always route upstream gateway customer emails to the merchant/admin address so end-users never receive upstream-branded emails.
        email: bp.customerNotificationEmail,
        first_name: firstName,
        last_name: lastName,
        ...(phone ? { phone } : {}),
      },
      ...(network === 'card' ? { return_url: returnUrl } : {}),
    };

    const res = await this.requestJson(
      `${bp.apiUrl}/payments/softpay/`,
      {
        method: 'POST',
        headers: this.buildAuthHeaders(bp, {
          'Content-Type': 'application/json',
          'Idempotency-Key': payload.idempotencyKey,
        }),
        body: JSON.stringify(body),
      },
      '/payments/softpay/',
    );

    if (!res.ok) {
      const detail = extractSafeErrorMessage(res.rawText);
      const lower = `${detail} ${res.rawText}`.toLowerCase();
      logSasPayFailure({
        action: 'initiatePayment',
        endpoint: '/payments/softpay/',
        status: res.status,
        bp,
        ref: payload.reference,
        rawText: res.rawText,
        extra: {
          amount: amountFormatted,
          currency: resolvedCurrency,
          country,
          network,
          returnUrl: network === 'card' ? returnUrl : null,
        },
      });
      if (lower.includes('whitelist') || lower.includes('ip_not_whitelisted') || lower.includes('not whitelisted')) {
        throw new ProviderGatewayError(
          'L’adresse IP fixe du serveur doit être autorisée pour cette opération de paiement.',
          403,
          res.status,
          'IP_NOT_ALLOWED',
        );
      }
      if (res.status === 401 || res.status === 403) {
        throw new ProviderGatewayError(
          'BRIDGE ne peut pas initialiser ce paiement pour le moment (authentification ou permissions passerelle refusées).',
          502,
          res.status,
          'AUTH_ERROR',
        );
      }
      if (res.status === 400 || res.status === 422) {
        const httpOut = res.status === 422 ? 422 : 400;
        if (lower.includes('currency_country_mismatch') || (lower.includes('currency') && lower.includes('country'))) {
          throw new ProviderGatewayError(
            'La devise choisie ne correspond pas au pays du numéro Mobile Money renseigné.',
            httpOut,
            res.status,
            'CURRENCY_COUNTRY_MISMATCH',
          );
        }
        if (lower.includes('unsupported_network') || lower.includes('network') || lower.includes('operator')) {
          throw new ProviderGatewayError(
            'Cet opérateur Mobile Money n’est pas disponible pour le pays de ce numéro.',
            httpOut,
            res.status,
            'UNSUPPORTED_NETWORK',
          );
        }
        if (lower.includes('kyc') || lower.includes('not verified') || lower.includes('suspended')) {
          throw new ProviderGatewayError(
            'Le compte marchand de paiement nécessite une vérification supplémentaire avant de traiter cette opération.',
            httpOut,
            res.status,
            'MERCHANT_ACCOUNT_RESTRICTED',
          );
        }
        const friendly =
          lower.includes('phone') || lower.includes('number') || lower.includes('msisdn')
            ? 'Numéro Mobile Money invalide ou non éligible pour cet opérateur.'
            : lower.includes('amount') || lower.includes('minimum') || lower.includes('limit')
              ? 'Le montant saisi n’est pas accepté pour ce moyen de paiement.'
              : 'La demande de paiement a été refusée par la passerelle (422/400). Vérifiez le numéro, l’opérateur, la devise et le montant.';
        throw new ProviderGatewayError(friendly, httpOut, res.status, res.status === 422 ? 'UNPROCESSABLE_ENTITY' : 'VALIDATION_ERROR');
      }
      throw new ProviderGatewayError(
        'Le service de paiement BRIDGE rencontre une difficulté temporaire. Veuillez réessayer dans quelques instants.',
        502,
        res.status,
        'UPSTREAM_ERROR',
      );
    }

    const raw = res.parsed || {};
    const dataObj =
      typeof raw.data === 'object' && raw.data !== null
        ? (raw.data as Record<string, unknown>)
        : raw;
    const candidates = [dataObj, raw];

    const rawCheckoutUrl = pickString(candidates, [
      'checkout_url',
      'payment_url',
      'redirect_url',
      'url',
    ]);
    const checkoutUrl = isSafeRedirectUrl(rawCheckoutUrl) ? rawCheckoutUrl : undefined;
    const instructions = pickString(candidates, ['instructions', 'ussd_code', 'message']);
    const providerReference =
      pickString(candidates, ['payment_id', 'transaction_id', 'checkout_session_id', 'id', 'reference']) ||
      payload.reference;
    const rawStatus =
      pickString(candidates, ['status', 'payment_status', 'transaction_status', 'state']) || 'PENDING';
    const normalizedStatus = normalizeBridgePayStatus(rawStatus);

    return {
      provider: 'bridgepay',
      providerReference,
      status: normalizedStatus,
      mode: bp.env,
      checkoutUrl,
      paymentToken: pickString(candidates, ['token', 'client_secret']),
      instructions:
        instructions && instructions !== 'Payment pushed successfully' ? instructions : undefined,
      message: checkoutUrl
        ? 'Votre session de paiement sécurisée BRIDGE est prête. Finalisez le règlement pour créditer automatiquement votre portefeuille.'
        : `Une demande de validation a été envoyée sur le ${phone || 'numéro renseigné'}. Confirmez avec votre code PIN Mobile Money ; votre solde BRIDGE sera actualisé automatiquement dès confirmation.`,
    };
  }

  public async verifyTransaction(providerReference: string): Promise<PaymentVerifyResponse> {
    const bp = this.assertConfigReady(getPaymentConfig().bridgePay);

    const encodedRef = encodeURIComponent(providerReference);
    let res = await this.requestJson(
      `${bp.apiUrl}/payments/${encodedRef}/verify/`,
      {
        method: 'GET',
        headers: this.buildAuthHeaders(bp),
      },
      '/payments/:id/verify/',
    );

    // Hosted checkout session IDs or generic transaction IDs may resolve on alternate endpoints
    if (res.status === 404) {
      res = await this.requestJson(
        `${bp.apiUrl}/checkout-sessions/${encodedRef}/`,
        {
          method: 'GET',
          headers: this.buildAuthHeaders(bp),
        },
        '/checkout-sessions/:id/',
      );
    }

    if (res.status === 404) {
      res = await this.requestJson(
        `${bp.apiUrl}/transactions/${encodedRef}/`,
        {
          method: 'GET',
          headers: this.buildAuthHeaders(bp),
        },
        '/transactions/:id/',
      );
    }

    if (!res.ok) {
      logSasPayFailure({
        action: 'verifyTransaction',
        endpoint: '/payments/:id/verify/',
        status: res.status,
        bp,
        ref: providerReference,
        rawText: res.rawText,
      });
      throw new ProviderGatewayError(
        'Vérification de la transaction momentanément indisponible. Réessayez dans quelques secondes.',
        res.status >= 400 && res.status < 500 ? 400 : 502,
        res.status,
        'VERIFY_ERROR',
      );
    }

    const raw = res.parsed || {};
    const dataObj =
      typeof raw.data === 'object' && raw.data !== null && !Array.isArray(raw.data)
        ? (raw.data as Record<string, unknown>)
        : raw;
    const nestedObjs = [
      dataObj.payment,
      dataObj.transaction,
      dataObj.checkout_session,
      dataObj,
      raw.payment,
      raw.transaction,
      raw,
    ].filter((obj): obj is Record<string, unknown> => typeof obj === 'object' && obj !== null && !Array.isArray(obj));

    const rawStatus =
      pickString(nestedObjs, [
        'status',
        'payment_status',
        'transaction_status',
        'tx_status',
        'state',
        'payment_state',
        'result',
      ]) || 'PENDING';
    const normalizedStatus = normalizeBridgePayStatus(rawStatus);
    const amount = pickNumber(nestedObjs, ['amount', 'total_amount', 'gross_amount']);
    const currency = pickString(nestedObjs, ['currency'])?.toUpperCase();
    const merchantReference = pickString(nestedObjs, ['external_reference', 'reference']);

    console.info('[BRIDGE PAY] Verify result:', {
      ref: providerReference,
      http: res.status,
      rawStatus: rawStatus.toUpperCase(),
      normalizedStatus,
      amount: amount ?? null,
      currency: currency ?? null,
      keys: Object.keys(dataObj).slice(0, 12),
    });

    return {
      provider: 'bridgepay',
      providerReference,
      merchantReference,
      status: normalizedStatus,
      verified: normalizedStatus === 'COMPLETED',
      amount,
      currency,
      paymentMethod: pickString(nestedObjs, ['network', 'payment_method', 'channel']),
      rawStatus: rawStatus.toUpperCase(),
      failureReason:
        normalizedStatus === 'FAILED'
          ? pickString(nestedObjs, ['failure_reason', 'reason', 'error_message'])
          : undefined,
      mode: bp.env,
      message:
        normalizedStatus === 'COMPLETED'
          ? 'Paiement confirmé par BRIDGE.'
          : normalizedStatus === 'FAILED'
            ? 'Ce paiement a été refusé, annulé ou a expiré.'
            : 'Paiement en attente de confirmation opérateur.',
    };
  }

  public async processPayout(payload: PayoutRequest): Promise<PayoutResponse> {
    const bp = this.assertConfigReady(getPaymentConfig().bridgePay);

    const phone = normalizePhone(payload.recipientAccount);
    if (!phone) {
      throw new ProviderGatewayError(
        'Veuillez renseigner un numéro Mobile Money bénéficiaire valide.',
        400,
      );
    }

    const country = inferBridgePayCountry(phone, payload.country || 'CM').toUpperCase().slice(0, 2);
    const network = mapBridgePayNetwork(payload.channel, country);
    if (!network || network === 'card') {
      throw new ProviderGatewayError(
        'Sélectionnez un opérateur Mobile Money valide pour ce retrait (MTN MoMo ou Orange Money).',
        400,
      );
    }

    const cemacCountries = new Set(['CM', 'GA', 'CG', 'TD', 'CF', 'GQ']);
    const uemoaCountries = new Set(['BJ', 'BF', 'CI', 'ML', 'NE', 'SN', 'TG', 'GW']);
    const requestedCurrency = (payload.currency || 'XAF').toUpperCase();
    const currency = cemacCountries.has(country)
      ? 'XAF'
      : uemoaCountries.has(country)
        ? 'XOF'
        : requestedCurrency;

    const { firstName, lastName } = splitCustomerName(payload.recipientName);
    const amountFormatted = (Math.round(payload.amount * 100) / 100).toFixed(2);
    const res = await this.requestJson(
      `${bp.apiUrl}/payouts/initialize/`,
      {
        method: 'POST',
        headers: this.buildAuthHeaders(bp, {
          'Content-Type': 'application/json',
          'Idempotency-Key': payload.idempotencyKey,
        }),
        body: JSON.stringify({
          amount: amountFormatted,
          currency,
          country,
          network,
          description: `Retrait BRIDGE ${payload.reference}`.slice(0, 120),
          recipient: {
            first_name: firstName,
            last_name: lastName,
            phone,
          },
        }),
      },
      '/payouts/initialize/',
    );

    if (!res.ok) {
      const detail = extractSafeErrorMessage(res.rawText);
      const lower = `${detail} ${res.rawText}`.toLowerCase();
      logSasPayFailure({
        action: 'processPayout',
        endpoint: '/payouts/initialize/',
        status: res.status,
        bp,
        ref: payload.reference,
        rawText: res.rawText,
        extra: {
          amount: amountFormatted,
          currency,
          country,
          network,
        },
      });
      if (lower.includes('whitelist') || lower.includes('ip_not_whitelisted') || lower.includes('not whitelisted')) {
        throw new ProviderGatewayError(
          'Les retraits automatiques nécessitent l’autorisation de l’adresse IP fixe du serveur (vérifiez votre IP dans Admin → Passerelles).',
          422,
          res.status,
          'IP_NOT_ALLOWED',
        );
      }
      if (lower.includes('insufficient') || lower.includes('balance')) {
        throw new ProviderGatewayError(
          'Solde de trésorerie insuffisant pour exécuter ce retrait automatique pour le moment.',
          422,
          res.status,
          'INSUFFICIENT_TREASURY',
        );
      }
      if (lower.includes('currency_country_mismatch')) {
        throw new ProviderGatewayError(
          'La devise demandée ne correspond pas au pays du numéro Mobile Money bénéficiaire.',
          res.status === 422 ? 422 : 400,
          res.status,
          'CURRENCY_COUNTRY_MISMATCH',
        );
      }
      if (res.status === 401) {
        throw new ProviderGatewayError(
          'Authentification du service de retrait refusée (clé API serveur invalide, expirée ou révoquée).',
          502,
          res.status,
          'PAYOUT_AUTH_ERROR',
        );
      }
      if (res.status === 403) {
        throw new ProviderGatewayError(
          'Les retraits automatiques ne sont pas autorisés pour cette clé ou cette adresse IP (vérifiez les permissions PAYOUT et la liste blanche IP).',
          403,
          res.status,
          'PAYOUT_PERMISSION_ERROR',
        );
      }
      if (res.status === 400 || res.status === 422) {
        const friendly =
          lower.includes('phone') || lower.includes('recipient') || lower.includes('msisdn')
            ? 'Numéro Mobile Money bénéficiaire invalide ou non éligible pour cet opérateur.'
            : lower.includes('amount') || lower.includes('minimum') || lower.includes('limit')
              ? 'Le montant du retrait n’est pas accepté pour cet opérateur.'
              : 'Le retrait n’a pas pu être initialisé. Vérifiez le numéro bénéficiaire, l’opérateur et le montant.';
        throw new ProviderGatewayError(
          friendly,
          res.status === 422 ? 422 : 400,
          res.status,
          'PAYOUT_VALIDATION_ERROR',
        );
      }
      throw new ProviderGatewayError(
        'Le retrait n’a pas pu être initialisé pour le moment. Veuillez réessayer plus tard.',
        502,
        res.status,
        'PAYOUT_ERROR',
      );
    }

    const raw = res.parsed || {};
    const dataObj =
      typeof raw.data === 'object' && raw.data !== null && !Array.isArray(raw.data)
        ? (raw.data as Record<string, unknown>)
        : raw;
    const candidates = [dataObj.payout, dataObj.transaction, dataObj, raw.payout, raw].filter(
      (obj): obj is Record<string, unknown> => typeof obj === 'object' && obj !== null && !Array.isArray(obj),
    );

    const providerReference =
      pickString(candidates, ['payout_id', 'transaction_id', 'id', 'reference']) || payload.reference;
    const rawStatus = pickString(candidates, ['status', 'payout_status', 'transaction_status', 'state']) || 'PENDING';

    return {
      provider: 'bridgepay',
      providerReference,
      merchantReference: payload.reference,
      status: normalizeBridgePayStatus(rawStatus),
      mode: bp.env,
      rawStatus: rawStatus.toUpperCase(),
      operatorCode: network,
      message: 'Demande de retrait transmise via BRIDGE PAY.',
    };
  }

  public async verifyPayout(providerReference: string): Promise<PaymentVerifyResponse> {
    const bp = this.assertConfigReady(getPaymentConfig().bridgePay);

    const encodedRef = encodeURIComponent(providerReference);
    let res = await this.requestJson(
      `${bp.apiUrl}/payouts/${encodedRef}/verify/`,
      {
        method: 'GET',
        headers: this.buildAuthHeaders(bp),
      },
      '/payouts/:id/verify/',
    );

    if (res.status === 404) {
      res = await this.requestJson(
        `${bp.apiUrl}/payouts/${encodedRef}/`,
        {
          method: 'GET',
          headers: this.buildAuthHeaders(bp),
        },
        '/payouts/:id/',
      );
    }

    if (res.status === 404) {
      res = await this.requestJson(
        `${bp.apiUrl}/transactions/${encodedRef}/`,
        {
          method: 'GET',
          headers: this.buildAuthHeaders(bp),
        },
        '/transactions/:id/',
      );
    }

    if (!res.ok) {
      logSasPayFailure({
        action: 'verifyPayout',
        endpoint: '/payouts/:id/verify/',
        status: res.status,
        bp,
        ref: providerReference,
        rawText: res.rawText,
      });
      throw new ProviderGatewayError(
        'Vérification du retrait momentanément indisponible. Réessayez dans quelques secondes.',
        res.status >= 400 && res.status < 500 ? 400 : 502,
        res.status,
        'VERIFY_PAYOUT_ERROR',
      );
    }

    const raw = res.parsed || {};
    const dataObj =
      typeof raw.data === 'object' && raw.data !== null && !Array.isArray(raw.data)
        ? (raw.data as Record<string, unknown>)
        : raw;
    const candidates = [dataObj.payout, dataObj.transaction, dataObj, raw.payout, raw.transaction, raw].filter(
      (obj): obj is Record<string, unknown> => typeof obj === 'object' && obj !== null && !Array.isArray(obj),
    );

    const rawStatus =
      pickString(candidates, ['status', 'payout_status', 'transaction_status', 'state']) || 'PENDING';
    const normalizedStatus = normalizeBridgePayStatus(rawStatus);

    return {
      provider: 'bridgepay',
      providerReference,
      merchantReference: pickString(candidates, ['external_reference', 'reference']),
      status: normalizedStatus,
      verified: normalizedStatus === 'COMPLETED',
      amount: pickNumber(candidates, ['amount', 'net_amount']),
      currency: pickString(candidates, ['currency'])?.toUpperCase(),
      paymentMethod: pickString(candidates, ['network', 'payment_method']),
      rawStatus: rawStatus.toUpperCase(),
      failureReason:
        normalizedStatus === 'FAILED'
          ? pickString(candidates, ['failure_reason', 'reason', 'error_message']) ||
            'Le retrait n’a pas pu aboutir auprès de l’opérateur Mobile Money.'
          : undefined,
      mode: bp.env,
      message:
        normalizedStatus === 'COMPLETED'
          ? 'Retrait confirmé par BRIDGE.'
          : normalizedStatus === 'FAILED'
            ? 'Ce retrait a échoué et le montant réservé a été libéré.'
            : 'Retrait en cours de traitement par BRIDGE.',
    };
  }

  public verifyWebhookRequest(
    rawBody: string,
    headers: Record<string, string | string[] | undefined>,
  ): { valid: boolean; reason?: string; event?: string; timestamp?: number } {
    const bp = getPaymentConfig().bridgePay;
    return verifyBridgePayWebhookPayload(rawBody, headers, bp.webhookSecret);
  }

  public verifyWebhookSignature(_rawBody: string, _signatureHeader: string): boolean {
    // Bridge Pay requires X-Webhook-Timestamp + rawBody HMAC verification via verifyWebhookRequest.
    return false;
  }
}
