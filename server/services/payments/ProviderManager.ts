import { BridgePayProvider } from './BridgePayProvider.ts';
import type { PaymentProviderInterface } from './PaymentProviderInterface.ts';

export class ProviderManager {
  private readonly providers = new Map<string, PaymentProviderInterface>();

  constructor() {
    this.register(new BridgePayProvider());
  }

  public register(provider: PaymentProviderInterface): void {
    this.providers.set(provider.name, provider);
  }

  public driver(name = 'bridgepay'): PaymentProviderInterface {
    const normalized = (name || 'bridgepay').toLowerCase().trim();
    const provider = this.providers.get(normalized);
    if (!provider) {
      // All payment operations route through the official BRIDGE PAY abstraction
      return this.providers.get('bridgepay')!;
    }
    return provider;
  }

  public listProviders() {
    return Array.from(this.providers.values()).map((provider) => {
      if (provider instanceof BridgePayProvider) {
        const diag = provider.getDiagnostics();
        return {
          name: provider.name,
          displayName: 'BRIDGE PAY',
          configured: provider.isConfigured(),
          liveReady: diag.isLiveReady,
          mode: diag.isLiveReady ? 'LIVE' : diag.env === 'LIVE' ? 'INCOMPLETE' : 'TEST',
          apiVersion: 'v1',
          webhookSecretConfigured: diag.webhookSecretConfigured,
          missingParams: diag.missingParams,
        };
      }
      return {
        name: provider.name,
        displayName: 'BRIDGE PAY',
        configured: provider.isConfigured(),
        liveReady: false,
        mode: 'TEST',
      };
    });
  }
}

export const providerManager = new ProviderManager();
