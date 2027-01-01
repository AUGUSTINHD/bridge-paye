import type { CorridorConfig, CountryConfig } from '../types/brige.ts';
import {
  PAYMENT_METHOD_DEFINITIONS,
  SUPPORTED_COUNTRIES,
  convertCurrencyAmount,
  getCurrencyMeta,
} from '../lib/fx.ts';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'entcheuaugustin@gmail.com';

export const DEFAULT_COUNTRIES: CountryConfig[] = SUPPORTED_COUNTRIES;

export const DEFAULT_CORRIDORS: CorridorConfig[] = [
  {
    id: 'CM_CI',
    fromCountry: 'CM',
    toCountry: 'CI',
    fromCurrency: 'XAF',
    toCurrency: 'XOF',
    exchangeRate: 1.0,
    fixedFee: 250,
    percentFee: 1.2,
    minFee: 250,
    maxFee: 25000,
    active: true,
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 'CM_SN',
    fromCountry: 'CM',
    toCountry: 'SN',
    fromCurrency: 'XAF',
    toCurrency: 'XOF',
    exchangeRate: 1.0,
    fixedFee: 300,
    percentFee: 1.3,
    minFee: 300,
    maxFee: 25000,
    active: true,
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 'CM_NG',
    fromCountry: 'CM',
    toCountry: 'NG',
    fromCurrency: 'XAF',
    toCurrency: 'NGN',
    exchangeRate: 2.585,
    fixedFee: 500,
    percentFee: 1.8,
    minFee: 500,
    maxFee: 35000,
    active: true,
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 'CI_CM',
    fromCountry: 'CI',
    toCountry: 'CM',
    fromCurrency: 'XOF',
    toCurrency: 'XAF',
    exchangeRate: 1.0,
    fixedFee: 250,
    percentFee: 1.2,
    minFee: 250,
    maxFee: 25000,
    active: true,
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 'SN_CI',
    fromCountry: 'SN',
    toCountry: 'CI',
    fromCurrency: 'XOF',
    toCurrency: 'XOF',
    exchangeRate: 1.0,
    fixedFee: 150,
    percentFee: 0.9,
    minFee: 150,
    maxFee: 15000,
    active: true,
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 'CM_GH',
    fromCountry: 'CM',
    toCountry: 'GH',
    fromCurrency: 'XAF',
    toCurrency: 'GHS',
    exchangeRate: 0.025519,
    fixedFee: 450,
    percentFee: 1.6,
    minFee: 450,
    maxFee: 30000,
    active: true,
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 'CM_KE',
    fromCountry: 'CM',
    toCountry: 'KE',
    fromCurrency: 'XAF',
    toCurrency: 'KES',
    exchangeRate: 0.214092,
    fixedFee: 500,
    percentFee: 1.7,
    minFee: 500,
    maxFee: 35000,
    active: true,
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 'NG_CM',
    fromCountry: 'NG',
    toCountry: 'CM',
    fromCurrency: 'NGN',
    toCurrency: 'XAF',
    exchangeRate: 0.386846,
    fixedFee: 400,
    percentFee: 1.8,
    minFee: 400,
    maxFee: 40000,
    active: true,
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 'GN_CM',
    fromCountry: 'GN',
    toCountry: 'CM',
    fromCurrency: 'GNF',
    toCurrency: 'XAF',
    exchangeRate: 0.070009,
    fixedFee: 2500,
    percentFee: 1.5,
    minFee: 2500,
    maxFee: 250000,
    active: true,
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
];

export const PAYMENT_METHODS = PAYMENT_METHOD_DEFINITIONS.map((m) => ({
  id: m.id,
  label: m.label,
  channel:
    m.category === 'MOBILE_MONEY'
      ? 'Mobile Money'
      : m.category === 'CARD'
        ? 'Carte bancaire'
        : 'Banque',
}));

export function formatMoney(amount: number, currency = 'XAF'): string {
  const code = (currency || 'XAF').trim().toUpperCase();
  const meta = getCurrencyMeta(code);
  const safeValue = Number.isFinite(amount) ? amount : 0;
  const formatted = new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: meta.decimals,
    maximumFractionDigits: meta.decimals,
  }).format(safeValue);
  return `${formatted} ${code}`;
}

export function calculateCorridorFee(
  amount: number,
  corridor?: CorridorConfig,
  fromCurrency?: string,
  toCurrency?: string,
  usdRates?: Record<string, number>,
): { fee: number; netReceived: number; rate: number } {
  const resolvedFrom = (fromCurrency || corridor?.fromCurrency || 'XAF').toUpperCase();
  const resolvedTo = (toCurrency || corridor?.toCurrency || resolvedFrom).toUpperCase();
  if (amount <= 0) {
    const conv = convertCurrencyAmount(0, resolvedFrom, resolvedTo, usdRates, corridor?.exchangeRate);
    return { fee: 0, netReceived: 0, rate: conv.exchangeRate };
  }

  const overrideRate =
    corridor &&
    corridor.active &&
    corridor.fromCurrency === resolvedFrom &&
    corridor.toCurrency === resolvedTo &&
    corridor.exchangeRate > 0
      ? corridor.exchangeRate
      : undefined;

  const conv = convertCurrencyAmount(amount, resolvedFrom, resolvedTo, usdRates, overrideRate);

  if (!corridor) {
    const fee = Math.max(0, Math.round(amount * 0.015));
    return {
      fee,
      netReceived: conv.convertedAmount,
      rate: conv.exchangeRate,
    };
  }
  const rawFee = corridor.fixedFee + (amount * corridor.percentFee) / 100;
  const clampedFee = Math.min(corridor.maxFee, Math.max(corridor.minFee, Math.round(rawFee)));
  return {
    fee: clampedFee,
    netReceived: conv.convertedAmount,
    rate: conv.exchangeRate,
  };
}

export function calculatePaymentLinkFee(amount: number, feePercent = 1.5): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  const clamped = Math.max(0, Math.min(100, Number.isFinite(feePercent) ? feePercent : 1.5));
  return Math.round(((amount * clamped) / 100) * 100) / 100;
}
