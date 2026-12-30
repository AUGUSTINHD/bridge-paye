import { ProviderGatewayError } from './PaymentProviderInterface.ts';
import type {
  PaymentInitRequest,
  PaymentInitResponse,
  PaymentProviderInterface,
  PaymentVerifyResponse,
  PayoutRequest,
  PayoutResponse,
} from './PaymentProviderInterface.ts';

export { ProviderGatewayError };

/**
 * Legacy fallback placeholder retained only so historical imports stay type-safe.
 * Always fails closed — never simulates or fakes a completed payment or payout.
 */
export class CustomPaymentProvider implements PaymentProviderInterface {
  public readonly name: string;
  public readonly displayName: string;

  constructor(name = 'bridgepay', displayName = 'BRIDGE PAY') {
    this.name = name;
    this.displayName = displayName;
  }

  public isConfigured(): boolean {
    return false;
  }

  public async initiatePayment(_payload: PaymentInitRequest): Promise<PaymentInitResponse> {
    throw new ProviderGatewayError(
      'Ce canal de paiement n’est pas disponible sur BRIDGE. Utilisez BRIDGE PAY.',
      503,
    );
  }

  public async verifyTransaction(_providerReference: string): Promise<PaymentVerifyResponse> {
    throw new ProviderGatewayError(
      'Vérification impossible : utilisez la passerelle officielle BRIDGE PAY.',
      503,
    );
  }

  public async processPayout(_payload: PayoutRequest): Promise<PayoutResponse> {
    throw new ProviderGatewayError(
      'Décaissement indisponible sur ce canal. Utilisez BRIDGE PAY.',
      503,
    );
  }

  public verifyWebhookSignature(_rawBody: string, _signatureHeader: string): boolean {
    return false;
  }
}
