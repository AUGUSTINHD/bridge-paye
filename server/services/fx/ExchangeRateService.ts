import {
  CURRENCY_METADATA,
  MARKET_FALLBACK_USD_RATES,
  calculateMultiCurrencyTransferQuote,
  computeCrossRate,
  type MultiCurrencyTransferQuote,
} from '../../../src/lib/fx.ts';
import type { CorridorConfig } from '../../../src/types/brige.ts';

export interface FxErrorLogEntry {
  id: string;
  pair: string;
  message: string;
  source: string;
  timestamp: string;
}

export interface FxRatesSnapshot {
  base: 'USD';
  rates: Record<string, number>;
  source: string;
  isLive: boolean;
  stale: boolean;
  lastUpdatedAt: string;
  nextRefreshAt: string;
  supportedCurrencies: string[];
  recentErrors: FxErrorLogEntry[];
}

const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const FETCH_TIMEOUT_MS = 8_000;

const SUPPORTED_FX_CODES = Object.keys(CURRENCY_METADATA);

const FX_PROVIDERS: Array<{ name: string; url: string; extract: (json: Record<string, unknown>) => Record<string, number> | null }> = [
  {
    name: 'Open ExchangeRate API (open.er-api.com)',
    url: 'https://open.er-api.com/v6/latest/USD',
    extract: (json) => {
      if (json && typeof json.rates === 'object' && json.rates !== null) {
        return json.rates as Record<string, number>;
      }
      return null;
    },
  },
  {
    name: 'ExchangeRate-API v4 (api.exchangerate-api.com)',
    url: 'https://api.exchangerate-api.com/v4/latest/USD',
    extract: (json) => {
      if (json && typeof json.rates === 'object' && json.rates !== null) {
        return json.rates as Record<string, number>;
      }
      return null;
    },
  },
];

class ExchangeRateService {
  private rates: Record<string, number> = { ...MARKET_FALLBACK_USD_RATES };
  private source = 'BRIDGE_MARKET_BASELINE';
  private isLive = false;
  private lastUpdatedMs = 0;
  private lastUpdatedIso = new Date().toISOString();
  private inflightFetch: Promise<void> | null = null;
  private recentErrors: FxErrorLogEntry[] = [];

  recordError(pair: string, message: string, source = 'FX_SERVICE'): void {
    this.recentErrors.unshift({
      id: `fxerr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      pair: pair.slice(0, 24),
      message: message.slice(0, 240),
      source: source.slice(0, 64),
      timestamp: new Date().toISOString(),
    });
    if (this.recentErrors.length > 50) {
      this.recentErrors.length = 50;
    }
  }

  private async fetchLiveRates(): Promise<void> {
    let lastErr = 'Source FX indisponible';

    for (const provider of FX_PROVIDERS) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
      try {
        const res = await fetch(provider.url, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const json = (await res.json()) as Record<string, unknown>;
        const rawRates = provider.extract(json);
        if (!rawRates || typeof rawRates.XAF !== 'number' || typeof rawRates.NGN !== 'number') {
          throw new Error('Réponse FX incomplète');
        }

        const sanitized: Record<string, number> = { ...this.rates };
        for (const code of SUPPORTED_FX_CODES) {
          const val = Number(rawRates[code]);
          if (Number.isFinite(val) && val > 0) {
            sanitized[code] = val;
          }
        }
        // Enforce official EUR peg parity between XAF and XOF while keeping them distinct codes
        if (sanitized.XAF && !rawRates.XOF) {
          sanitized.XOF = sanitized.XAF;
        } else if (sanitized.XOF && !rawRates.XAF) {
          sanitized.XAF = sanitized.XOF;
        } else if (sanitized.XAF && sanitized.XOF) {
          sanitized.XOF = sanitized.XAF;
        }
        sanitized.USD = 1;

        this.rates = sanitized;
        this.source = provider.name;
        this.isLive = true;
        this.lastUpdatedMs = Date.now();
        this.lastUpdatedIso = new Date(this.lastUpdatedMs).toISOString();
        return;
      } catch (err) {
        lastErr = err instanceof Error ? err.message : 'Erreur réseau FX';
        this.recordError('USD/ALL', `${provider.name}: ${lastErr}`, 'FX_FEED');
      } finally {
        clearTimeout(timeout);
      }
    }

    // Keep last known valid rates (never invent random values)
    this.isLive = false;
  }

  async ensureFreshRates(forceRefresh = false): Promise<FxRatesSnapshot> {
    const now = Date.now();
    const expired = this.lastUpdatedMs === 0 || now - this.lastUpdatedMs >= CACHE_TTL_MS;

    if (forceRefresh || expired) {
      if (!this.inflightFetch) {
        this.inflightFetch = this.fetchLiveRates().finally(() => {
          this.inflightFetch = null;
        });
      }
      await this.inflightFetch;
    }

    return this.getSnapshotSync();
  }

  getSnapshotSync(): FxRatesSnapshot {
    const stale = !this.isLive || Date.now() - this.lastUpdatedMs > CACHE_TTL_MS * 2;
    return {
      base: 'USD',
      rates: { ...this.rates },
      source: this.source,
      isLive: this.isLive,
      stale,
      lastUpdatedAt: this.lastUpdatedIso,
      nextRefreshAt: new Date(
        (this.lastUpdatedMs || Date.now()) + CACHE_TTL_MS,
      ).toISOString(),
      supportedCurrencies: SUPPORTED_FX_CODES,
      recentErrors: [...this.recentErrors],
    };
  }

  async getRate(fromCurrency: string, toCurrency: string): Promise<{
    rate: number;
    source: string;
    isLive: boolean;
    timestamp: string;
  }> {
    const snap = await this.ensureFreshRates(false);
    try {
      const rate = computeCrossRate(fromCurrency, toCurrency, snap.rates);
      return {
        rate,
        source: snap.source,
        isLive: snap.isLive,
        timestamp: snap.lastUpdatedAt,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Paire de devises non prise en charge';
      this.recordError(`${fromCurrency}/${toCurrency}`, message, 'FX_QUOTE');
      throw err;
    }
  }

  async quoteTransfer(params: {
    amount: number;
    fromCountry: string;
    toCountry: string;
    fromCurrency: string;
    toCurrency: string;
    feePercent?: number;
    fixedFee?: number;
    corridor?: CorridorConfig | null;
  }): Promise<MultiCurrencyTransferQuote & { isLive: boolean }> {
    const snap = await this.ensureFreshRates(false);
    try {
      const quote = calculateMultiCurrencyTransferQuote({
        ...params,
        usdRates: snap.rates,
        rateSource: snap.source,
        rateTimestamp: snap.lastUpdatedAt,
      });
      return {
        ...quote,
        isLive: snap.isLive,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Échec du calcul de conversion';
      this.recordError(
        `${params.fromCurrency}/${params.toCurrency}`,
        message,
        'FX_QUOTE',
      );
      throw err;
    }
  }
}

export const exchangeRateService = new ExchangeRateService();
