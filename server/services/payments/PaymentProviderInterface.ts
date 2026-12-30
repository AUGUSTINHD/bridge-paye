export interface PaymentInitRequest {
  reference: string;
  idempotencyKey: string;
  amount: number;
  currency: string;
  method: string;
  customerEmail?: string;
  customerPhone?: string;
  customerName: string;
  description: string;
  callbackUrl?: string;
}

export interface PaymentInitResponse {
  provider: string;
  providerReference: string;
  status: 'PENDING' | 'COMPLETED' | 'FAILED';
  mode: 'LIVE' | 'TEST';
  checkoutUrl?: string;
  paymentToken?: string;
  instructions?: string;
  message: string;
}

export interface PaymentVerifyResponse {
  provider: string;
  providerReference: string;
  merchantReference?: string;
  status: 'PENDING' | 'COMPLETED' | 'FAILED';
  verified: boolean;
  amount?: number;
  currency?: string;
  paymentMethod?: string;
  rawStatus?: string;
  failureReason?: string;
  mode?: 'LIVE' | 'TEST';
  alreadyCredited?: boolean;
  creditAuthorized?: boolean;
  alreadySettled?: boolean;
  settlementAuthorized?: boolean;
  message: string;
}

export interface PayoutRequest {
  reference: string;
  idempotencyKey: string;
  amount: number;
  currency: string;
  recipientAccount: string;
  recipientName: string;
  channel: string;
  country: string;
}

export interface PayoutResponse {
  provider: string;
  providerReference: string;
  merchantReference?: string;
  status: 'PENDING' | 'COMPLETED' | 'FAILED';
  mode: 'LIVE' | 'TEST';
  rawStatus?: string;
  notifyToken?: string;
  operatorCode?: string;
  message: string;
}

export interface PayoutCapabilityResult {
  supported: boolean;
  authorized: boolean;
  env: 'TEST' | 'LIVE';
  apiVersion: 'v1' | 'v2';
  requiresSeparateCredentials: boolean;
  requiresActivation: boolean;
  availableBalance?: number;
  currency?: string;
  jwtScopes?: string[];
  endpointChecked: string;
  httpStatus?: number;
  reasonCode?: string;
  message: string;
  checkedAt: string;
}

export interface PaymentProviderInterface {
  readonly name: string;
  readonly displayName: string;
  isConfigured(): boolean;
  initiatePayment(payload: PaymentInitRequest): Promise<PaymentInitResponse>;
  verifyTransaction(providerReference: string): Promise<PaymentVerifyResponse>;
  processPayout(payload: PayoutRequest): Promise<PayoutResponse>;
  verifyPayout?(providerReference: string): Promise<PaymentVerifyResponse>;
  checkPayoutCapability?(): Promise<PayoutCapabilityResult>;
  verifyWebhookSignature(rawBody: string, signatureHeader: string): boolean;
}

export class ProviderGatewayError extends Error {
  public readonly httpStatus: number;
  public readonly providerStatus?: number;
  public readonly diagnosticCode?: string;

  constructor(
    message: string,
    httpStatus = 502,
    providerStatus?: number,
    diagnosticCode?: string,
  ) {
    super(message);
    this.name = 'ProviderGatewayError';
    this.httpStatus = httpStatus;
    this.providerStatus = providerStatus;
    this.diagnosticCode = diagnosticCode;
  }
}

/**
 * Removes any internal upstream aggregator identifier or raw HTTP trace before sending
 * error or status copy to public/client callers.
 */
export function sanitizeBridgeErrorMessage(
  rawMessage: string,
  fallback = 'Le service de paiement BRIDGE est temporairement indisponible. Veuillez réessayer dans un instant.',
): string {
  const cleaned = (rawMessage || '').trim();
  if (!cleaned) return fallback;
  const mentionsInternal =
    /\b(saspay|sebpay|cinetpay)\b/i.test(cleaned) ||
    /https?:\/\//i.test(cleaned) ||
    /HTTP\s*[45]\d\d/i.test(cleaned) ||
    /\/api\/v\d/i.test(cleaned);
  if (mentionsInternal) {
    return fallback;
  }
  return cleaned.slice(0, 260);
}

