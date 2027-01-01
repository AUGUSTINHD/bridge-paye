import type { CorridorConfig, CountryConfig } from '../types/brige.ts';

export interface PaymentMethodDefinition {
  id: string;
  label: string;
  shortLabel: string;
  category: 'MOBILE_MONEY' | 'BANK' | 'CARD';
  description: string;
}

export const PAYMENT_METHOD_DEFINITIONS: PaymentMethodDefinition[] = [
  {
    id: 'MTN_MOMO',
    label: 'MTN Mobile Money',
    shortLabel: 'MTN MoMo',
    category: 'MOBILE_MONEY',
    description: 'Paiement et retrait instantanés MTN Mobile Money',
  },
  {
    id: 'ORANGE_MONEY',
    label: 'Orange Money',
    shortLabel: 'Orange Money',
    category: 'MOBILE_MONEY',
    description: 'Paiement et retrait instantanés Orange Money',
  },
  {
    id: 'WAVE',
    label: 'Wave Mobile Money',
    shortLabel: 'Wave',
    category: 'MOBILE_MONEY',
    description: 'Transfert et dépôt instantanés via Wave',
  },
  {
    id: 'MOOV_MONEY',
    label: 'Moov Money / Flooz',
    shortLabel: 'Moov Money',
    category: 'MOBILE_MONEY',
    description: 'Portefeuille mobile Moov Africa / Flooz',
  },
  {
    id: 'MPESA',
    label: 'M-Pesa',
    shortLabel: 'M-Pesa',
    category: 'MOBILE_MONEY',
    description: 'Paiement mobile M-Pesa (Safaricom / Vodacom)',
  },
  {
    id: 'AIRTEL_MONEY',
    label: 'Airtel Money',
    shortLabel: 'Airtel Money',
    category: 'MOBILE_MONEY',
    description: 'Paiement et retrait via Airtel Money',
  },
  {
    id: 'TELEBIRR',
    label: 'Telebirr',
    shortLabel: 'Telebirr',
    category: 'MOBILE_MONEY',
    description: 'Portefeuille mobile Telebirr (Éthiopie)',
  },
  {
    id: 'ECOCASH',
    label: 'EcoCash / M-Pesa Lesotho',
    shortLabel: 'EcoCash',
    category: 'MOBILE_MONEY',
    description: 'Portefeuille mobile local Lesotho',
  },
  {
    id: 'BANK_TRANSFER',
    label: 'Virement bancaire',
    shortLabel: 'Banque',
    category: 'BANK',
    description: 'Virement bancaire local ou international',
  },
  {
    id: 'CARD',
    label: 'Carte bancaire (Visa / Mastercard)',
    shortLabel: 'Carte',
    category: 'CARD',
    description: 'Paiement sécurisé 3D-Secure Visa / Mastercard',
  },
];

export interface CurrencyMeta {
  code: string;
  name: string;
  symbol: string;
  decimals: 0 | 2;
  zoneLabel: string;
}

/**
 * Strictly distinct ISO-4217 currency definitions for all 24 supported African countries
 * (+ reference base currencies USD / EUR).
 * XAF (CEMAC / BEAC) and XOF (UEMOA / BCEAO) are strictly separated.
 */
export const CURRENCY_METADATA: Record<string, CurrencyMeta> = {
  XAF: { code: 'XAF', name: 'Franc CFA BEAC (CEMAC)', symbol: 'FCFA', decimals: 0, zoneLabel: 'CEMAC' },
  XOF: { code: 'XOF', name: 'Franc CFA BCEAO (UEMOA)', symbol: 'CFA', decimals: 0, zoneLabel: 'UEMOA' },
  KES: { code: 'KES', name: 'Shilling kényan', symbol: 'KSh', decimals: 2, zoneLabel: 'Kenya' },
  TZS: { code: 'TZS', name: 'Shilling tanzanien', symbol: 'TSh', decimals: 0, zoneLabel: 'Tanzanie' },
  ETB: { code: 'ETB', name: 'Birr éthiopien', symbol: 'Br', decimals: 2, zoneLabel: 'Éthiopie' },
  GHS: { code: 'GHS', name: 'Cedi ghanéen', symbol: 'GH₵', decimals: 2, zoneLabel: 'Ghana' },
  LSL: { code: 'LSL', name: 'Loti', symbol: 'L', decimals: 2, zoneLabel: 'Lesotho' },
  NGN: { code: 'NGN', name: 'Naira nigérian', symbol: '₦', decimals: 2, zoneLabel: 'Nigéria' },
  UGX: { code: 'UGX', name: 'Shilling ougandais', symbol: 'USh', decimals: 0, zoneLabel: 'Ouganda' },
  RWF: { code: 'RWF', name: 'Franc rwandais', symbol: 'RF', decimals: 0, zoneLabel: 'Rwanda' },
  CDF: { code: 'CDF', name: 'Franc congolais', symbol: 'FC', decimals: 0, zoneLabel: 'RD Congo' },
  SLE: { code: 'SLE', name: 'Leone sierra-léonais', symbol: 'Le', decimals: 2, zoneLabel: 'Sierra Leone' },
  MWK: { code: 'MWK', name: 'Kwacha malawien', symbol: 'MK', decimals: 2, zoneLabel: 'Malawi' },
  MZN: { code: 'MZN', name: 'Metical mozambicain', symbol: 'MT', decimals: 2, zoneLabel: 'Mozambique' },
  ZMW: { code: 'ZMW', name: 'Kwacha zambien', symbol: 'ZK', decimals: 2, zoneLabel: 'Zambie' },
  GNF: { code: 'GNF', name: 'Franc guinéen', symbol: 'GNF', decimals: 0, zoneLabel: 'Guinée' },
  USD: { code: 'USD', name: 'Dollar américain', symbol: '$', decimals: 2, zoneLabel: 'International' },
  EUR: { code: 'EUR', name: 'Euro', symbol: '€', decimals: 2, zoneLabel: 'Zone Euro' },
};

/**
 * Exact 24 supported African countries in the requested order.
 * XAF (CM, GA, CG) and XOF (CI, SN, TG, BJ, BF, ML, NE) are strictly distinct.
 */
export const SUPPORTED_COUNTRIES: CountryConfig[] = [
  {
    code: 'CM',
    name: 'Cameroun',
    currencyCode: 'XAF',
    currencyName: 'Franc CFA (BEAC)',
    dialCode: '+237',
    active: true,
    minDeposit: 500,
    maxDeposit: 5_000_000,
    minWithdrawal: 500,
    maxWithdrawal: 3_000_000,
    minTransfer: 500,
    maxTransfer: 5_000_000,
    dailyLimit: 2_500_000,
    monthlyLimit: 15_000_000,
    depositMethods: ['MTN_MOMO', 'ORANGE_MONEY', 'CARD', 'BANK_TRANSFER'],
    withdrawalMethods: ['MTN_MOMO', 'ORANGE_MONEY', 'BANK_TRANSFER'],
    receiveMethods: ['MTN_MOMO', 'ORANGE_MONEY', 'BANK_TRANSFER'],
    sendMethods: ['MTN_MOMO', 'ORANGE_MONEY', 'BANK_TRANSFER', 'CARD'],
    allowedCurrencies: ['XAF'],
  },
  {
    code: 'CI',
    name: 'Côte d’Ivoire',
    currencyCode: 'XOF',
    currencyName: 'Franc CFA (BCEAO)',
    dialCode: '+225',
    active: true,
    minDeposit: 500,
    maxDeposit: 5_000_000,
    minWithdrawal: 500,
    maxWithdrawal: 3_000_000,
    minTransfer: 500,
    maxTransfer: 5_000_000,
    dailyLimit: 2_500_000,
    monthlyLimit: 15_000_000,
    depositMethods: ['ORANGE_MONEY', 'MTN_MOMO', 'WAVE', 'MOOV_MONEY', 'CARD'],
    withdrawalMethods: ['ORANGE_MONEY', 'MTN_MOMO', 'WAVE', 'MOOV_MONEY', 'BANK_TRANSFER'],
    receiveMethods: ['ORANGE_MONEY', 'MTN_MOMO', 'WAVE', 'MOOV_MONEY', 'BANK_TRANSFER'],
    sendMethods: ['ORANGE_MONEY', 'MTN_MOMO', 'WAVE', 'MOOV_MONEY', 'CARD'],
    allowedCurrencies: ['XOF'],
  },
  {
    code: 'SN',
    name: 'Sénégal',
    currencyCode: 'XOF',
    currencyName: 'Franc CFA (BCEAO)',
    dialCode: '+221',
    active: true,
    minDeposit: 500,
    maxDeposit: 5_000_000,
    minWithdrawal: 500,
    maxWithdrawal: 3_000_000,
    minTransfer: 500,
    maxTransfer: 5_000_000,
    dailyLimit: 2_500_000,
    monthlyLimit: 15_000_000,
    depositMethods: ['WAVE', 'ORANGE_MONEY', 'CARD', 'BANK_TRANSFER'],
    withdrawalMethods: ['WAVE', 'ORANGE_MONEY', 'BANK_TRANSFER'],
    receiveMethods: ['WAVE', 'ORANGE_MONEY', 'BANK_TRANSFER'],
    sendMethods: ['WAVE', 'ORANGE_MONEY', 'CARD', 'BANK_TRANSFER'],
    allowedCurrencies: ['XOF'],
  },
  {
    code: 'TG',
    name: 'Togo',
    currencyCode: 'XOF',
    currencyName: 'Franc CFA (BCEAO)',
    dialCode: '+228',
    active: true,
    minDeposit: 500,
    maxDeposit: 3_000_000,
    minWithdrawal: 500,
    maxWithdrawal: 2_000_000,
    minTransfer: 500,
    maxTransfer: 3_000_000,
    dailyLimit: 1_500_000,
    monthlyLimit: 10_000_000,
    depositMethods: ['MOOV_MONEY', 'CARD', 'BANK_TRANSFER'],
    withdrawalMethods: ['MOOV_MONEY', 'BANK_TRANSFER'],
    receiveMethods: ['MOOV_MONEY', 'BANK_TRANSFER'],
    sendMethods: ['MOOV_MONEY', 'CARD', 'BANK_TRANSFER'],
    allowedCurrencies: ['XOF'],
  },
  {
    code: 'BJ',
    name: 'Bénin',
    currencyCode: 'XOF',
    currencyName: 'Franc CFA (BCEAO)',
    dialCode: '+229',
    active: true,
    minDeposit: 500,
    maxDeposit: 3_500_000,
    minWithdrawal: 500,
    maxWithdrawal: 2_500_000,
    minTransfer: 500,
    maxTransfer: 3_500_000,
    dailyLimit: 2_000_000,
    monthlyLimit: 12_000_000,
    depositMethods: ['MTN_MOMO', 'MOOV_MONEY', 'CARD', 'BANK_TRANSFER'],
    withdrawalMethods: ['MTN_MOMO', 'MOOV_MONEY', 'BANK_TRANSFER'],
    receiveMethods: ['MTN_MOMO', 'MOOV_MONEY', 'BANK_TRANSFER'],
    sendMethods: ['MTN_MOMO', 'MOOV_MONEY', 'CARD', 'BANK_TRANSFER'],
    allowedCurrencies: ['XOF'],
  },
  {
    code: 'BF',
    name: 'Burkina Faso',
    currencyCode: 'XOF',
    currencyName: 'Franc CFA (BCEAO)',
    dialCode: '+226',
    active: true,
    minDeposit: 500,
    maxDeposit: 3_000_000,
    minWithdrawal: 500,
    maxWithdrawal: 2_000_000,
    minTransfer: 500,
    maxTransfer: 3_000_000,
    dailyLimit: 1_500_000,
    monthlyLimit: 10_000_000,
    depositMethods: ['ORANGE_MONEY', 'MOOV_MONEY', 'WAVE', 'CARD'],
    withdrawalMethods: ['ORANGE_MONEY', 'MOOV_MONEY', 'WAVE', 'BANK_TRANSFER'],
    receiveMethods: ['ORANGE_MONEY', 'MOOV_MONEY', 'WAVE', 'BANK_TRANSFER'],
    sendMethods: ['ORANGE_MONEY', 'MOOV_MONEY', 'WAVE', 'CARD'],
    allowedCurrencies: ['XOF'],
  },
  {
    code: 'ML',
    name: 'Mali',
    currencyCode: 'XOF',
    currencyName: 'Franc CFA (BCEAO)',
    dialCode: '+223',
    active: true,
    minDeposit: 500,
    maxDeposit: 3_000_000,
    minWithdrawal: 500,
    maxWithdrawal: 2_000_000,
    minTransfer: 500,
    maxTransfer: 3_000_000,
    dailyLimit: 1_500_000,
    monthlyLimit: 10_000_000,
    depositMethods: ['ORANGE_MONEY', 'MOOV_MONEY', 'WAVE', 'CARD'],
    withdrawalMethods: ['ORANGE_MONEY', 'MOOV_MONEY', 'WAVE', 'BANK_TRANSFER'],
    receiveMethods: ['ORANGE_MONEY', 'MOOV_MONEY', 'WAVE', 'BANK_TRANSFER'],
    sendMethods: ['ORANGE_MONEY', 'MOOV_MONEY', 'WAVE', 'CARD'],
    allowedCurrencies: ['XOF'],
  },
  {
    code: 'KE',
    name: 'Kenya',
    currencyCode: 'KES',
    currencyName: 'Shilling kényan',
    dialCode: '+254',
    active: true,
    minDeposit: 100,
    maxDeposit: 1_000_000,
    minWithdrawal: 100,
    maxWithdrawal: 500_000,
    minTransfer: 100,
    maxTransfer: 1_000_000,
    dailyLimit: 500_000,
    monthlyLimit: 3_000_000,
    depositMethods: ['MPESA', 'AIRTEL_MONEY', 'CARD', 'BANK_TRANSFER'],
    withdrawalMethods: ['MPESA', 'AIRTEL_MONEY', 'BANK_TRANSFER'],
    receiveMethods: ['MPESA', 'AIRTEL_MONEY', 'BANK_TRANSFER'],
    sendMethods: ['MPESA', 'AIRTEL_MONEY', 'CARD', 'BANK_TRANSFER'],
    allowedCurrencies: ['KES'],
  },
  {
    code: 'TZ',
    name: 'Tanzanie',
    currencyCode: 'TZS',
    currencyName: 'Shilling tanzanien',
    dialCode: '+255',
    active: true,
    minDeposit: 2_000,
    maxDeposit: 20_000_000,
    minWithdrawal: 2_000,
    maxWithdrawal: 10_000_000,
    minTransfer: 2_000,
    maxTransfer: 20_000_000,
    dailyLimit: 10_000_000,
    monthlyLimit: 60_000_000,
    depositMethods: ['MPESA', 'AIRTEL_MONEY', 'CARD', 'BANK_TRANSFER'],
    withdrawalMethods: ['MPESA', 'AIRTEL_MONEY', 'BANK_TRANSFER'],
    receiveMethods: ['MPESA', 'AIRTEL_MONEY', 'BANK_TRANSFER'],
    sendMethods: ['MPESA', 'AIRTEL_MONEY', 'CARD', 'BANK_TRANSFER'],
    allowedCurrencies: ['TZS'],
  },
  {
    code: 'ET',
    name: 'Éthiopie',
    currencyCode: 'ETB',
    currencyName: 'Birr éthiopien',
    dialCode: '+251',
    active: true,
    minDeposit: 100,
    maxDeposit: 1_000_000,
    minWithdrawal: 100,
    maxWithdrawal: 500_000,
    minTransfer: 100,
    maxTransfer: 1_000_000,
    dailyLimit: 500_000,
    monthlyLimit: 3_000_000,
    depositMethods: ['TELEBIRR', 'MPESA', 'BANK_TRANSFER', 'CARD'],
    withdrawalMethods: ['TELEBIRR', 'MPESA', 'BANK_TRANSFER'],
    receiveMethods: ['TELEBIRR', 'MPESA', 'BANK_TRANSFER'],
    sendMethods: ['TELEBIRR', 'MPESA', 'BANK_TRANSFER', 'CARD'],
    allowedCurrencies: ['ETB'],
  },
  {
    code: 'GA',
    name: 'Gabon',
    currencyCode: 'XAF',
    currencyName: 'Franc CFA (BEAC)',
    dialCode: '+241',
    active: true,
    minDeposit: 500,
    maxDeposit: 4_000_000,
    minWithdrawal: 500,
    maxWithdrawal: 2_500_000,
    minTransfer: 500,
    maxTransfer: 4_000_000,
    dailyLimit: 2_000_000,
    monthlyLimit: 12_000_000,
    depositMethods: ['AIRTEL_MONEY', 'MOOV_MONEY', 'CARD', 'BANK_TRANSFER'],
    withdrawalMethods: ['AIRTEL_MONEY', 'MOOV_MONEY', 'BANK_TRANSFER'],
    receiveMethods: ['AIRTEL_MONEY', 'MOOV_MONEY', 'BANK_TRANSFER'],
    sendMethods: ['AIRTEL_MONEY', 'MOOV_MONEY', 'CARD', 'BANK_TRANSFER'],
    allowedCurrencies: ['XAF'],
  },
  {
    code: 'GH',
    name: 'Ghana',
    currencyCode: 'GHS',
    currencyName: 'Cedi ghanéen',
    dialCode: '+233',
    active: true,
    minDeposit: 15,
    maxDeposit: 120_000,
    minWithdrawal: 15,
    maxWithdrawal: 80_000,
    minTransfer: 15,
    maxTransfer: 120_000,
    dailyLimit: 60_000,
    monthlyLimit: 350_000,
    depositMethods: ['MTN_MOMO', 'AIRTEL_MONEY', 'CARD', 'BANK_TRANSFER'],
    withdrawalMethods: ['MTN_MOMO', 'AIRTEL_MONEY', 'BANK_TRANSFER'],
    receiveMethods: ['MTN_MOMO', 'AIRTEL_MONEY', 'BANK_TRANSFER'],
    sendMethods: ['MTN_MOMO', 'AIRTEL_MONEY', 'CARD', 'BANK_TRANSFER'],
    allowedCurrencies: ['GHS'],
  },
  {
    code: 'LS',
    name: 'Lesotho',
    currencyCode: 'LSL',
    currencyName: 'Loti',
    dialCode: '+266',
    active: true,
    minDeposit: 20,
    maxDeposit: 150_000,
    minWithdrawal: 20,
    maxWithdrawal: 100_000,
    minTransfer: 20,
    maxTransfer: 150_000,
    dailyLimit: 75_000,
    monthlyLimit: 400_000,
    depositMethods: ['MPESA', 'ECOCASH', 'CARD', 'BANK_TRANSFER'],
    withdrawalMethods: ['MPESA', 'ECOCASH', 'BANK_TRANSFER'],
    receiveMethods: ['MPESA', 'ECOCASH', 'BANK_TRANSFER'],
    sendMethods: ['MPESA', 'ECOCASH', 'CARD', 'BANK_TRANSFER'],
    allowedCurrencies: ['LSL'],
  },
  {
    code: 'NG',
    name: 'Nigéria',
    currencyCode: 'NGN',
    currencyName: 'Naira nigérian',
    dialCode: '+234',
    active: true,
    minDeposit: 1_500,
    maxDeposit: 10_000_000,
    minWithdrawal: 1_500,
    maxWithdrawal: 5_000_000,
    minTransfer: 1_500,
    maxTransfer: 10_000_000,
    dailyLimit: 5_000_000,
    monthlyLimit: 30_000_000,
    depositMethods: ['BANK_TRANSFER', 'CARD', 'MTN_MOMO'],
    withdrawalMethods: ['BANK_TRANSFER', 'MTN_MOMO'],
    receiveMethods: ['BANK_TRANSFER', 'MTN_MOMO'],
    sendMethods: ['BANK_TRANSFER', 'CARD', 'MTN_MOMO'],
    allowedCurrencies: ['NGN'],
  },
  {
    code: 'UG',
    name: 'Ouganda',
    currencyCode: 'UGX',
    currencyName: 'Shilling ougandais',
    dialCode: '+256',
    active: true,
    minDeposit: 3_500,
    maxDeposit: 25_000_000,
    minWithdrawal: 3_500,
    maxWithdrawal: 15_000_000,
    minTransfer: 3_500,
    maxTransfer: 25_000_000,
    dailyLimit: 12_000_000,
    monthlyLimit: 75_000_000,
    depositMethods: ['MTN_MOMO', 'AIRTEL_MONEY', 'CARD', 'BANK_TRANSFER'],
    withdrawalMethods: ['MTN_MOMO', 'AIRTEL_MONEY', 'BANK_TRANSFER'],
    receiveMethods: ['MTN_MOMO', 'AIRTEL_MONEY', 'BANK_TRANSFER'],
    sendMethods: ['MTN_MOMO', 'AIRTEL_MONEY', 'CARD', 'BANK_TRANSFER'],
    allowedCurrencies: ['UGX'],
  },
  {
    code: 'RW',
    name: 'Rwanda',
    currencyCode: 'RWF',
    currencyName: 'Franc rwandais',
    dialCode: '+250',
    active: true,
    minDeposit: 1_000,
    maxDeposit: 10_000_000,
    minWithdrawal: 1_000,
    maxWithdrawal: 5_000_000,
    minTransfer: 1_000,
    maxTransfer: 10_000_000,
    dailyLimit: 5_000_000,
    monthlyLimit: 30_000_000,
    depositMethods: ['MTN_MOMO', 'AIRTEL_MONEY', 'CARD', 'BANK_TRANSFER'],
    withdrawalMethods: ['MTN_MOMO', 'AIRTEL_MONEY', 'BANK_TRANSFER'],
    receiveMethods: ['MTN_MOMO', 'AIRTEL_MONEY', 'BANK_TRANSFER'],
    sendMethods: ['MTN_MOMO', 'AIRTEL_MONEY', 'CARD', 'BANK_TRANSFER'],
    allowedCurrencies: ['RWF'],
  },
  {
    code: 'CD',
    name: 'RD Congo',
    currencyCode: 'CDF',
    currencyName: 'Franc congolais',
    dialCode: '+243',
    active: true,
    minDeposit: 2_500,
    maxDeposit: 20_000_000,
    minWithdrawal: 2_500,
    maxWithdrawal: 12_000_000,
    minTransfer: 2_500,
    maxTransfer: 20_000_000,
    dailyLimit: 10_000_000,
    monthlyLimit: 60_000_000,
    depositMethods: ['ORANGE_MONEY', 'MPESA', 'AIRTEL_MONEY', 'CARD', 'BANK_TRANSFER'],
    withdrawalMethods: ['ORANGE_MONEY', 'MPESA', 'AIRTEL_MONEY', 'BANK_TRANSFER'],
    receiveMethods: ['ORANGE_MONEY', 'MPESA', 'AIRTEL_MONEY', 'BANK_TRANSFER'],
    sendMethods: ['ORANGE_MONEY', 'MPESA', 'AIRTEL_MONEY', 'CARD'],
    allowedCurrencies: ['CDF'],
  },
  {
    code: 'SL',
    name: 'Sierra Leone',
    currencyCode: 'SLE',
    currencyName: 'Leone',
    dialCode: '+232',
    active: true,
    minDeposit: 20,
    maxDeposit: 180_000,
    minWithdrawal: 20,
    maxWithdrawal: 100_000,
    minTransfer: 20,
    maxTransfer: 180_000,
    dailyLimit: 90_000,
    monthlyLimit: 500_000,
    depositMethods: ['ORANGE_MONEY', 'CARD', 'BANK_TRANSFER'],
    withdrawalMethods: ['ORANGE_MONEY', 'BANK_TRANSFER'],
    receiveMethods: ['ORANGE_MONEY', 'BANK_TRANSFER'],
    sendMethods: ['ORANGE_MONEY', 'CARD', 'BANK_TRANSFER'],
    allowedCurrencies: ['SLE'],
  },
  {
    code: 'MW',
    name: 'Malawi',
    currencyCode: 'MWK',
    currencyName: 'Kwacha malawien',
    dialCode: '+265',
    active: true,
    minDeposit: 1_500,
    maxDeposit: 12_000_000,
    minWithdrawal: 1_500,
    maxWithdrawal: 8_000_000,
    minTransfer: 1_500,
    maxTransfer: 12_000_000,
    dailyLimit: 6_000_000,
    monthlyLimit: 35_000_000,
    depositMethods: ['AIRTEL_MONEY', 'CARD', 'BANK_TRANSFER'],
    withdrawalMethods: ['AIRTEL_MONEY', 'BANK_TRANSFER'],
    receiveMethods: ['AIRTEL_MONEY', 'BANK_TRANSFER'],
    sendMethods: ['AIRTEL_MONEY', 'CARD', 'BANK_TRANSFER'],
    allowedCurrencies: ['MWK'],
  },
  {
    code: 'CG',
    name: 'Congo-Brazzaville',
    currencyCode: 'XAF',
    currencyName: 'Franc CFA (BEAC)',
    dialCode: '+242',
    active: true,
    minDeposit: 500,
    maxDeposit: 4_000_000,
    minWithdrawal: 500,
    maxWithdrawal: 2_500_000,
    minTransfer: 500,
    maxTransfer: 4_000_000,
    dailyLimit: 2_000_000,
    monthlyLimit: 12_000_000,
    depositMethods: ['MTN_MOMO', 'AIRTEL_MONEY', 'CARD', 'BANK_TRANSFER'],
    withdrawalMethods: ['MTN_MOMO', 'AIRTEL_MONEY', 'BANK_TRANSFER'],
    receiveMethods: ['MTN_MOMO', 'AIRTEL_MONEY', 'BANK_TRANSFER'],
    sendMethods: ['MTN_MOMO', 'AIRTEL_MONEY', 'CARD', 'BANK_TRANSFER'],
    allowedCurrencies: ['XAF'],
  },
  {
    code: 'MZ',
    name: 'Mozambique',
    currencyCode: 'MZN',
    currencyName: 'Metical',
    dialCode: '+258',
    active: true,
    minDeposit: 60,
    maxDeposit: 500_000,
    minWithdrawal: 60,
    maxWithdrawal: 300_000,
    minTransfer: 60,
    maxTransfer: 500_000,
    dailyLimit: 250_000,
    monthlyLimit: 1_500_000,
    depositMethods: ['MPESA', 'CARD', 'BANK_TRANSFER'],
    withdrawalMethods: ['MPESA', 'BANK_TRANSFER'],
    receiveMethods: ['MPESA', 'BANK_TRANSFER'],
    sendMethods: ['MPESA', 'CARD', 'BANK_TRANSFER'],
    allowedCurrencies: ['MZN'],
  },
  {
    code: 'NE',
    name: 'Niger',
    currencyCode: 'XOF',
    currencyName: 'Franc CFA (BCEAO)',
    dialCode: '+227',
    active: true,
    minDeposit: 500,
    maxDeposit: 3_000_000,
    minWithdrawal: 500,
    maxWithdrawal: 2_000_000,
    minTransfer: 500,
    maxTransfer: 3_000_000,
    dailyLimit: 1_500_000,
    monthlyLimit: 10_000_000,
    depositMethods: ['AIRTEL_MONEY', 'MOOV_MONEY', 'CARD', 'BANK_TRANSFER'],
    withdrawalMethods: ['AIRTEL_MONEY', 'MOOV_MONEY', 'BANK_TRANSFER'],
    receiveMethods: ['AIRTEL_MONEY', 'MOOV_MONEY', 'BANK_TRANSFER'],
    sendMethods: ['AIRTEL_MONEY', 'MOOV_MONEY', 'CARD', 'BANK_TRANSFER'],
    allowedCurrencies: ['XOF'],
  },
  {
    code: 'ZM',
    name: 'Zambie',
    currencyCode: 'ZMW',
    currencyName: 'Kwacha zambien',
    dialCode: '+260',
    active: true,
    minDeposit: 25,
    maxDeposit: 200_000,
    minWithdrawal: 25,
    maxWithdrawal: 120_000,
    minTransfer: 25,
    maxTransfer: 200_000,
    dailyLimit: 100_000,
    monthlyLimit: 600_000,
    depositMethods: ['MTN_MOMO', 'AIRTEL_MONEY', 'CARD', 'BANK_TRANSFER'],
    withdrawalMethods: ['MTN_MOMO', 'AIRTEL_MONEY', 'BANK_TRANSFER'],
    receiveMethods: ['MTN_MOMO', 'AIRTEL_MONEY', 'BANK_TRANSFER'],
    sendMethods: ['MTN_MOMO', 'AIRTEL_MONEY', 'CARD', 'BANK_TRANSFER'],
    allowedCurrencies: ['ZMW'],
  },
  {
    code: 'GN',
    name: 'Guinée',
    currencyCode: 'GNF',
    currencyName: 'Franc guinéen',
    dialCode: '+224',
    active: true,
    minDeposit: 10_000,
    maxDeposit: 60_000_000,
    minWithdrawal: 10_000,
    maxWithdrawal: 40_000_000,
    minTransfer: 10_000,
    maxTransfer: 60_000_000,
    dailyLimit: 30_000_000,
    monthlyLimit: 180_000_000,
    depositMethods: ['ORANGE_MONEY', 'MTN_MOMO', 'CARD', 'BANK_TRANSFER'],
    withdrawalMethods: ['ORANGE_MONEY', 'MTN_MOMO', 'BANK_TRANSFER'],
    receiveMethods: ['ORANGE_MONEY', 'MTN_MOMO', 'BANK_TRANSFER'],
    sendMethods: ['ORANGE_MONEY', 'MTN_MOMO', 'CARD', 'BANK_TRANSFER'],
    allowedCurrencies: ['GNF'],
  },
];

/**
 * Documented market reference rates relative to 1 USD (used ONLY when live FX feed is offline/unreachable).
 * Live FX rates fetched by ExchangeRateService (open.er-api.com) supersede these in runtime.
 */
export const MARKET_FALLBACK_USD_RATES: Record<string, number> = {
  USD: 1,
  EUR: 0.92,
  XAF: 603.48,
  XOF: 603.48,
  KES: 129.2,
  TZS: 2635,
  ETB: 126.5,
  GHS: 15.4,
  LSL: 18.4,
  NGN: 1560,
  UGX: 3680,
  RWF: 1385,
  CDF: 2850,
  SLE: 22.7,
  MWK: 1735,
  MZN: 63.9,
  ZMW: 27.6,
  GNF: 8620,
};

export function getCurrencyMeta(currencyCode: string): CurrencyMeta {
  const code = (currencyCode || 'XAF').trim().toUpperCase();
  return (
    CURRENCY_METADATA[code] || {
      code,
      name: code,
      symbol: code,
      decimals: 2,
      zoneLabel: 'International',
    }
  );
}

export function getCountryByCode(
  countryCode: string | undefined | null,
  customCountries?: CountryConfig[],
): CountryConfig {
  const code = (countryCode || 'CM').trim().toUpperCase();
  const base = SUPPORTED_COUNTRIES.find((c) => c.code === code) || SUPPORTED_COUNTRIES[0];
  const custom = customCountries?.find((c) => c.code.toUpperCase() === code);
  if (!custom) return base;
  return {
    ...base,
    ...custom,
    depositMethods:
      custom.depositMethods && custom.depositMethods.length > 0
        ? custom.depositMethods
        : base.depositMethods,
    withdrawalMethods:
      custom.withdrawalMethods && custom.withdrawalMethods.length > 0
        ? custom.withdrawalMethods
        : base.withdrawalMethods,
    receiveMethods:
      custom.receiveMethods && custom.receiveMethods.length > 0
        ? custom.receiveMethods
        : base.receiveMethods,
    sendMethods:
      custom.sendMethods && custom.sendMethods.length > 0
        ? custom.sendMethods
        : base.sendMethods,
    allowedCurrencies:
      custom.allowedCurrencies && custom.allowedCurrencies.length > 0
        ? custom.allowedCurrencies
        : base.allowedCurrencies,
  };
}

export function mergeCountriesWithDefaults(customCountries?: CountryConfig[]): CountryConfig[] {
  const byCode = new Map<string, CountryConfig>();
  for (const c of customCountries || []) {
    byCode.set(c.code.toUpperCase(), c);
  }
  return SUPPORTED_COUNTRIES.map((base) => getCountryByCode(base.code, Array.from(byCode.values())));
}

export type CountryOperationKind = 'DEPOSIT' | 'WITHDRAWAL' | 'RECEIVE' | 'SEND';

export function getAvailableMethodsForCountry(
  countryCode: string | undefined | null,
  operation: CountryOperationKind,
  customCountries?: CountryConfig[],
): PaymentMethodDefinition[] {
  const country = getCountryByCode(countryCode, customCountries);
  const allowedIds =
    operation === 'DEPOSIT'
      ? country.depositMethods || []
      : operation === 'WITHDRAWAL'
        ? country.withdrawalMethods || []
        : operation === 'RECEIVE'
          ? country.receiveMethods || []
          : country.sendMethods || [];

  const set = new Set(allowedIds);
  const filtered = PAYMENT_METHOD_DEFINITIONS.filter((m) => set.has(m.id));
  if (filtered.length > 0) return filtered;
  return PAYMENT_METHOD_DEFINITIONS.filter((m) => m.id === 'BANK_TRANSFER' || m.id === 'CARD');
}

/**
 * Splits a full name string into firstName and lastName for UserProfile storage
 * while keeping full name intact.
 */
export function splitFullName(fullName: string): { firstName: string; lastName: string; normalizedFullName: string } {
  const clean = fullName.replace(/\s+/g, ' ').trim();
  if (!clean) {
    return { firstName: 'Client', lastName: 'BRIDGE', normalizedFullName: 'Client BRIDGE' };
  }
  const parts = clean.split(' ');
  if (parts.length === 1) {
    return {
      firstName: parts[0].slice(0, 80),
      lastName: parts[0].slice(0, 80),
      normalizedFullName: clean.slice(0, 160),
    };
  }
  const firstName = parts[0].slice(0, 80);
  const lastName = parts.slice(1).join(' ').slice(0, 80);
  return { firstName, lastName, normalizedFullName: clean.slice(0, 160) };
}

/**
 * Normalizes a local or international phone number to strict E.164 format using the selected country's dial code.
 * Example: normalizeInternationalPhone("677 12 34 56", "CM") -> "+237677123456"
 * Example: normalizeInternationalPhone("+224 622 11 22 33", "GN") -> "+224622112233"
 */
export function normalizeInternationalPhone(rawPhone: string, countryCode: string): string {
  const country = getCountryByCode(countryCode);
  const dialDigits = country.dialCode.replace(/[^\d]/g, '');
  let digits = (rawPhone || '').replace(/[^\d]/g, '');

  if (!digits) return '';

  // Strip international 00 prefix if entered
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }

  // Strip duplicate country dial code if user pasted full number into local field
  if (digits.startsWith(dialDigits) && digits.length >= dialDigits.length + 7) {
    digits = digits.slice(dialDigits.length);
  }

  // Strip national leading trunk 0 for countries where local dialing uses trunk 0 (e.g., NG 080..., KE 07..., GH 024..., UG 07..., TZ 07..., ET 09..., CD 08..., RW 07..., ZM 09..., SL 07...)
  const countriesWithTrunkZero = new Set(['KE', 'TZ', 'ET', 'GH', 'NG', 'UG', 'RW', 'CD', 'SL', 'MW', 'ZM']);
  if (countriesWithTrunkZero.has(country.code) && digits.startsWith('0') && digits.length >= 9) {
    digits = digits.slice(1);
  }

  return `+${dialDigits}${digits}`;
}

export function isValidInternationalPhone(e164Phone: string, countryCode?: string): boolean {
  const clean = (e164Phone || '').trim();
  if (!/^\+[1-9]\d{7,14}$/.test(clean)) return false;
  if (countryCode) {
    const country = getCountryByCode(countryCode);
    if (!clean.startsWith(country.dialCode)) return false;
    const localDigits = clean.slice(country.dialCode.length);
    return localDigits.length >= 7 && localDigits.length <= 11;
  }
  return true;
}

export function detectIdentifierType(rawIdentifier: string): 'EMAIL' | 'PHONE' {
  const trimmed = (rawIdentifier || '').trim();
  if (trimmed.includes('@')) return 'EMAIL';
  return 'PHONE';
}

/**
 * Generates normalized E.164 lookup candidates from a user-entered login phone string.
 * Supports "+237677...", "00237677...", "237677...", or local number with optional country hint.
 */
export function buildPhoneLookupCandidates(rawInput: string, fallbackCountryCode = 'CM'): string[] {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) return [];
  const candidates = new Set<string>();

  const stripped = trimmed.replace(/[\s().-]/g, '');
  const digitsOnly = stripped.replace(/[^\d]/g, '');

  if (stripped.startsWith('+') && digitsOnly.length >= 8) {
    candidates.add(`+${digitsOnly}`);
  } else if (digitsOnly.startsWith('00') && digitsOnly.length >= 10) {
    candidates.add(`+${digitsOnly.slice(2)}`);
  } else if (digitsOnly.length >= 8) {
    // Check if digits already start with one of the 24 supported dial codes
    for (const c of SUPPORTED_COUNTRIES) {
      const dc = c.dialCode.replace(/[^\d]/g, '');
      if (digitsOnly.startsWith(dc) && digitsOnly.length >= dc.length + 7 && digitsOnly.length <= dc.length + 11) {
        candidates.add(`+${digitsOnly}`);
        break;
      }
    }
    // Also add normalized candidate using fallback country
    const withFallback = normalizeInternationalPhone(digitsOnly, fallbackCountryCode);
    if (withFallback) candidates.add(withFallback);
  }

  return Array.from(candidates);
}

// ---------------------------------------------------------------------------
// High-Precision Fixed-Point / BigInt Multi-Currency FX Engine
// ---------------------------------------------------------------------------

const RATE_SCALE_DIGITS = 8;
const RATE_SCALE = 100_000_000n; // 10^8 fixed-point precision for FX rates

function toScaledBigInt(value: number, scaleDigits: number): bigint {
  if (!Number.isFinite(value) || value <= 0) return 0n;
  const fixed = value.toFixed(scaleDigits);
  const [intPart, fracPart = ''] = fixed.split('.');
  const padded = fracPart.padEnd(scaleDigits, '0').slice(0, scaleDigits);
  return BigInt(`${intPart}${padded}`);
}

function divRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) return 0n;
  return (numerator + denominator / 2n) / denominator;
}

/**
 * Computes exact cross exchange rate from `fromCurrency` to `toCurrency` using USD base rates.
 * Guarantees:
 * - Same currency -> exact 1
 * - XAF <-> XOF -> exact 1 (strictly distinct currencies, pegged to EUR at 655.957)
 * - Deterministic 6-to-8 decimal precision without float drift
 */
export function computeCrossRate(
  fromCurrency: string,
  toCurrency: string,
  usdRates: Record<string, number> = MARKET_FALLBACK_USD_RATES,
  overrideRate?: number,
): number {
  const from = (fromCurrency || 'XAF').trim().toUpperCase();
  const to = (toCurrency || from).trim().toUpperCase();

  if (from === to) return 1;
  if (typeof overrideRate === 'number' && Number.isFinite(overrideRate) && overrideRate > 0) {
    return Math.round(overrideRate * 1_000_000) / 1_000_000;
  }
  // XAF and XOF remain strictly distinct currency codes with exact official 1:1 EUR-peg parity
  if ((from === 'XAF' && to === 'XOF') || (from === 'XOF' && to === 'XAF')) {
    return 1;
  }

  const usdToFrom = usdRates[from] ?? MARKET_FALLBACK_USD_RATES[from];
  const usdToTo = usdRates[to] ?? MARKET_FALLBACK_USD_RATES[to];
  if (!usdToFrom || !usdToTo || usdToFrom <= 0 || usdToTo <= 0) {
    throw new Error(`Taux de change introuvable pour la paire ${from} -> ${to}.`);
  }

  // Use BigInt division for exact cross rate at 10^8 scale
  const fromScaled = toScaledBigInt(usdToFrom, 6);
  const toScaled = toScaledBigInt(usdToTo, 6);
  const crossScaled = divRoundHalfUp(toScaled * RATE_SCALE, fromScaled);
  return Number(crossScaled) / Number(RATE_SCALE);
}

/**
 * Converts `amount` from `fromCurrency` to `toCurrency` using exact BigInt fixed-point math.
 * Rounds to the target currency's official decimal places (0 for XAF/XOF/GNF/RWF/UGX/TZS/CDF, 2 for NGN/GHS/KES/...).
 */
export function convertCurrencyAmount(
  amount: number,
  fromCurrency: string,
  toCurrency: string,
  usdRates: Record<string, number> = MARKET_FALLBACK_USD_RATES,
  overrideRate?: number,
): {
  sourceAmount: number;
  exchangeRate: number;
  convertedAmount: number;
  fromCurrency: string;
  toCurrency: string;
  targetDecimals: 0 | 2;
} {
  const from = (fromCurrency || 'XAF').trim().toUpperCase();
  const to = (toCurrency || from).trim().toUpperCase();
  const fromMeta = getCurrencyMeta(from);
  const toMeta = getCurrencyMeta(to);

  if (!Number.isFinite(amount) || amount <= 0) {
    return {
      sourceAmount: 0,
      exchangeRate: computeCrossRate(from, to, usdRates, overrideRate),
      convertedAmount: 0,
      fromCurrency: from,
      toCurrency: to,
      targetDecimals: toMeta.decimals,
    };
  }

  const exchangeRate = computeCrossRate(from, to, usdRates, overrideRate);
  const fromMinorFactor = fromMeta.decimals === 0 ? 1n : 100n;
  const toMinorFactor = toMeta.decimals === 0 ? 1n : 100n;

  const sourceMinor = toScaledBigInt(amount, fromMeta.decimals);
  const rateScaled = toScaledBigInt(exchangeRate, RATE_SCALE_DIGITS);

  // convertedMinor = round( (sourceMinor / fromMinorFactor) * (rateScaled / RATE_SCALE) * toMinorFactor )
  const numerator = sourceMinor * rateScaled * toMinorFactor;
  const denominator = fromMinorFactor * RATE_SCALE;
  const convertedMinor = divRoundHalfUp(numerator, denominator);

  const convertedAmount =
    toMeta.decimals === 0 ? Number(convertedMinor) : Number(convertedMinor) / 100;
  const normalizedSource =
    fromMeta.decimals === 0 ? Number(sourceMinor) : Number(sourceMinor) / 100;

  return {
    sourceAmount: normalizedSource,
    exchangeRate,
    convertedAmount,
    fromCurrency: from,
    toCurrency: to,
    targetDecimals: toMeta.decimals,
  };
}

export interface MultiCurrencyTransferQuote {
  fromCountry: string;
  toCountry: string;
  fromCurrency: string;
  toCurrency: string;
  sendAmount: number;
  feePercent: number;
  fee: number;
  totalDebit: number;
  exchangeRate: number;
  convertedAmount: number;
  rateSource: string;
  rateTimestamp: string;
  corridorActive: boolean;
}

/**
 * Calculates a complete, auditable international transfer quote.
 * Guarantees exact financial reconciliation:
 * - totalDebit = sendAmount + fee (in source currency)
 * - convertedAmount = exact fixed-point conversion of sendAmount at exchangeRate (in target currency)
 */
export function calculateMultiCurrencyTransferQuote(params: {
  amount: number;
  fromCountry: string;
  toCountry: string;
  fromCurrency: string;
  toCurrency: string;
  feePercent?: number;
  fixedFee?: number;
  usdRates?: Record<string, number>;
  corridor?: CorridorConfig | null;
  rateSource?: string;
  rateTimestamp?: string;
}): MultiCurrencyTransferQuote {
  const fromCurr = (params.fromCurrency || 'XAF').trim().toUpperCase();
  const toCurr = (params.toCurrency || fromCurr).trim().toUpperCase();
  const fromMeta = getCurrencyMeta(fromCurr);

  const safeAmount =
    Number.isFinite(params.amount) && params.amount > 0
      ? fromMeta.decimals === 0
        ? Math.round(params.amount)
        : Math.round(params.amount * 100) / 100
      : 0;

  const feePercent = Math.max(0, Number(params.feePercent ?? 0));
  const fixedFee = Math.max(0, Number(params.fixedFee ?? 0));
  const rawFee = (safeAmount * feePercent) / 100 + fixedFee;
  const fee =
    fromMeta.decimals === 0
      ? Math.round(rawFee)
      : Math.round(rawFee * 100) / 100;

  const totalDebit =
    fromMeta.decimals === 0
      ? safeAmount + fee
      : Math.round((safeAmount + fee) * 100) / 100;

  // Use admin corridor rate override only if corridor matches the exact currency pair and is active
  const corridorOverride =
    params.corridor &&
    params.corridor.active &&
    params.corridor.fromCurrency === fromCurr &&
    params.corridor.toCurrency === toCurr &&
    params.corridor.exchangeRate > 0 &&
    !(fromCurr !== toCurr && params.corridor.exchangeRate === 1 && !((fromCurr === 'XAF' && toCurr === 'XOF') || (fromCurr === 'XOF' && toCurr === 'XAF')))
      ? params.corridor.exchangeRate
      : undefined;

  const conversion = convertCurrencyAmount(
    safeAmount,
    fromCurr,
    toCurr,
    params.usdRates || MARKET_FALLBACK_USD_RATES,
    corridorOverride,
  );

  return {
    fromCountry: (params.fromCountry || 'CM').toUpperCase(),
    toCountry: (params.toCountry || params.fromCountry || 'CM').toUpperCase(),
    fromCurrency: fromCurr,
    toCurrency: toCurr,
    sendAmount: conversion.sourceAmount,
    feePercent,
    fee,
    totalDebit,
    exchangeRate: conversion.exchangeRate,
    convertedAmount: conversion.convertedAmount,
    rateSource: corridorOverride
      ? 'CORRIDOR_ADMIN'
      : params.rateSource || 'BRIDGE_MARKET_FX',
    rateTimestamp: params.rateTimestamp || new Date().toISOString(),
    corridorActive: params.corridor ? Boolean(params.corridor.active) : true,
  };
}

export function formatExchangeRate(rate: number): string {
  if (!Number.isFinite(rate) || rate <= 0) return '1';
  if (rate >= 100) return rate.toFixed(2);
  if (rate >= 1) return rate.toFixed(4);
  return rate.toFixed(6);
}
