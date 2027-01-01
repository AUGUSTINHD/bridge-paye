import type {
  DepositMethodFeeConfig,
  SystemSettings,
  UserProfile,
} from '../types/brige.ts';

export const MIN_DEPOSIT_AMOUNT_FCFA = 500;
export const MIN_WITHDRAWAL_AMOUNT_FCFA = 500;
export const DEFAULT_WITHDRAWAL_COMMISSION_PERCENT = 7;
export const DEFAULT_PROVIDER_DEPOSIT_FEE_PERCENT = 5;

export const DEPOSIT_FEE_METHODS = [
  { id: 'MTN_MOMO', label: 'MTN Mobile Money' },
  { id: 'ORANGE_MONEY', label: 'Orange Money' },
  { id: 'CARD', label: 'Carte bancaire (Visa / Mastercard)' },
  { id: 'PAYMENT_LINK', label: 'Lien de paiement' },
  { id: 'BANK_TRANSFER', label: 'Virement bancaire' },
] as const;

export type FeeRuleSource = 'USER_CUSTOM' | 'USER_DISABLED' | 'METHOD' | 'GLOBAL' | 'DISABLED';

export interface ResolvedWithdrawalCommissionRule {
  enabled: boolean;
  ratePercent: number;
  source: FeeRuleSource;
}

export interface WithdrawalFeeBreakdown {
  requestedAmount: number;
  feePercent: number;
  /** BRIDGE platform commission deducted from the withdrawal and credited to Admin revenue */
  fee: number;
  /** Alias for fee (backward compatibility / explicit naming) */
  bridgeCommission: number;
  /** Aggregator/provider estimated cost tracked separately (never double-charged to client) */
  providerFee: number;
  /** Legacy alias kept equal to bridgeCommission */
  platformFee: number;
  /** Total debited from user wallet (requestedAmount) */
  totalDebit: number;
  /** Net amount dispatched to the beneficiary via the payment aggregator */
  netPayout: number;
  commissionEnabled: boolean;
  source: FeeRuleSource;
  minAllowed: number;
  belowMinimum: boolean;
}

export interface ResolvedDepositFeeRule {
  enabled: boolean;
  mode: 'PERCENT' | 'FIXED';
  percent: number;
  fixed: number;
  providerFeePercent: number;
  source: FeeRuleSource;
}

export interface DepositFeeBreakdown {
  grossAmount: number;
  /** BRIDGE deposit fee percent (when mode === 'PERCENT') */
  feePercent: number;
  feeMode: 'PERCENT' | 'FIXED';
  feeFixed: number;
  /** BRIDGE platform fee deducted from deposit and credited to Admin revenue */
  bridgeFee: number;
  /** Aggregator/provider estimated cost tracked strictly separately (never double-charged) */
  providerFee: number;
  providerFeePercent: number;
  /** Amount remaining after BRIDGE platform fee (before debt recovery) */
  netAfterFee: number;
  debtDeducted: number;
  /** Final amount credited to the user's BRIDGE wallet */
  netCreditedToWallet: number;
  feeEnabled: boolean;
  source: FeeRuleSource;
  minAllowed: number;
  belowMinimum: boolean;
}

function clampPercent(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(100, Math.round(val * 100) / 100));
}

function clampFixed(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.round(val * 100) / 100);
}

export function normalizeMethodKey(method?: string): string {
  const raw = (method || '').trim().toUpperCase();
  if (!raw) return 'MTN_MOMO';
  if (raw.includes('MTN') || raw === 'MOMO') return 'MTN_MOMO';
  if (raw.includes('ORANGE') || raw === 'OM') return 'ORANGE_MONEY';
  if (raw.includes('CARD') || raw.includes('CARTE') || raw.includes('VISA') || raw.includes('MASTERCARD')) {
    return 'CARD';
  }
  if (raw.includes('LINK') || raw.includes('LIEN')) return 'PAYMENT_LINK';
  if (raw.includes('BANK') || raw.includes('VIREMENT')) return 'BANK_TRANSFER';
  return raw;
}

export function getMinDepositAmount(settings?: Pick<SystemSettings, 'minDepositAmount'> | null): number {
  const configured = Number(settings?.minDepositAmount);
  if (Number.isFinite(configured) && configured >= MIN_DEPOSIT_AMOUNT_FCFA) {
    return Math.round(configured);
  }
  return MIN_DEPOSIT_AMOUNT_FCFA;
}

export function getMinWithdrawalAmount(settings?: Pick<SystemSettings, 'minWithdrawalAmount'> | null): number {
  const configured = Number(settings?.minWithdrawalAmount);
  if (Number.isFinite(configured) && configured >= MIN_WITHDRAWAL_AMOUNT_FCFA) {
    return Math.round(configured);
  }
  return MIN_WITHDRAWAL_AMOUNT_FCFA;
}

export const resolveMinDepositAmount = getMinDepositAmount;
export const resolveMinWithdrawalAmount = getMinWithdrawalAmount;

export function resolveEffectiveWithdrawalCommissionPercent(
  settings?: Pick<SystemSettings, 'withdrawalCommissionEnabled' | 'globalWithdrawalFeePercent'> | null,
): number {
  return resolveWithdrawalCommissionRule(null, settings).ratePercent;
}

/**
 * Priority order for user withdrawal commissions:
 * 1. Per-user explicit disable (`customWithdrawalCommissionEnabled === false`) -> 0%
 * 2. Per-user custom rate (`typeof customWithdrawalFeePercent === 'number'`) -> custom rate
 * 3. Global commission disabled (`settings.withdrawalCommissionEnabled === false`) -> 0%
 * 4. Global configured rate (`settings.globalWithdrawalFeePercent`), defaulting to 7%
 */
export function resolveWithdrawalCommissionRule(
  profile?: Pick<UserProfile, 'customWithdrawalFeePercent' | 'customWithdrawalCommissionEnabled'> | null,
  settings?: Pick<SystemSettings, 'withdrawalCommissionEnabled' | 'globalWithdrawalFeePercent'> | null,
): ResolvedWithdrawalCommissionRule {
  if (profile?.customWithdrawalCommissionEnabled === false) {
    return { enabled: false, ratePercent: 0, source: 'USER_DISABLED' };
  }

  if (typeof profile?.customWithdrawalFeePercent === 'number' && Number.isFinite(profile.customWithdrawalFeePercent)) {
    const rate = clampPercent(profile.customWithdrawalFeePercent);
    return {
      enabled: rate > 0,
      ratePercent: rate,
      source: 'USER_CUSTOM',
    };
  }

  if (settings?.withdrawalCommissionEnabled === false) {
    return { enabled: false, ratePercent: 0, source: 'DISABLED' };
  }

  // Handle legacy pre-upgrade Firestore settings where globalWithdrawalFeePercent was seeded at 1.5
  // without withdrawalCommissionEnabled ever being explicitly configured.
  const isLegacyUnmigratedDefault =
    settings?.withdrawalCommissionEnabled === undefined &&
    settings?.globalWithdrawalFeePercent === 1.5;

  const rawGlobal =
    !isLegacyUnmigratedDefault &&
    typeof settings?.globalWithdrawalFeePercent === 'number' &&
    Number.isFinite(settings.globalWithdrawalFeePercent)
      ? settings.globalWithdrawalFeePercent
      : DEFAULT_WITHDRAWAL_COMMISSION_PERCENT;

  const rate = clampPercent(rawGlobal);
  return {
    enabled: rate > 0,
    ratePercent: rate,
    source: rate > 0 ? 'GLOBAL' : 'DISABLED',
  };
}

export function calculateWithdrawalBreakdown(
  requestedAmount: number,
  profile?: Pick<UserProfile, 'customWithdrawalFeePercent' | 'customWithdrawalCommissionEnabled'> | null,
  settings?: Pick<
    SystemSettings,
    'withdrawalCommissionEnabled' | 'globalWithdrawalFeePercent' | 'minWithdrawalAmount'
  > | null,
  estimatedProviderFeePercent = 0,
): WithdrawalFeeBreakdown {
  const safeAmount = Number.isFinite(requestedAmount) && requestedAmount > 0
    ? Math.round(requestedAmount * 100) / 100
    : 0;
  const minAllowed = getMinWithdrawalAmount(settings);
  const rule = resolveWithdrawalCommissionRule(profile, settings);

  const bridgeCommission =
    safeAmount > 0 && rule.enabled && rule.ratePercent > 0
      ? Math.round((safeAmount * rule.ratePercent) / 100)
      : 0;

  const cappedCommission = Math.min(safeAmount, Math.max(0, bridgeCommission));
  const netPayout = Math.max(0, Math.round((safeAmount - cappedCommission) * 100) / 100);
  const providerFee =
    safeAmount > 0 && estimatedProviderFeePercent > 0
      ? Math.round((netPayout * clampPercent(estimatedProviderFeePercent)) / 100)
      : 0;

  return {
    requestedAmount: safeAmount,
    feePercent: rule.ratePercent,
    fee: cappedCommission,
    bridgeCommission: cappedCommission,
    providerFee,
    platformFee: cappedCommission,
    totalDebit: safeAmount,
    netPayout,
    commissionEnabled: rule.enabled,
    source: rule.source,
    minAllowed,
    belowMinimum: safeAmount > 0 && safeAmount < minAllowed,
  };
}

/**
 * Priority order for BRIDGE deposit / incoming money fees:
 * 1. Per-user explicit disable (`customDepositFeeEnabled === false`) -> 0
 * 2. Per-user custom fee (`customDepositFeeEnabled === true` or numeric `customDepositFeePercent`/`customDepositFeeFixed`)
 * 3. Per-method/provider rule (`settings.depositMethodFees[normalizedMethod]`)
 * 4. Global BRIDGE deposit fee (`settings.depositFeeEnabled` + mode + percent/fixed)
 *
 * Strictly separates BRIDGE platform fees from Aggregator fees (`providerFeePercent`).
 */
export function resolveDepositFeeRule(
  method?: string,
  profile?: Pick<
    UserProfile,
    'customDepositFeeEnabled' | 'customDepositFeeMode' | 'customDepositFeePercent' | 'customDepositFeeFixed'
  > | null,
  settings?: Pick<
    SystemSettings,
    | 'depositFeeEnabled'
    | 'depositFeeMode'
    | 'globalDepositFeePercent'
    | 'globalDepositFeeFixed'
    | 'depositMethodFees'
    | 'depositProviderFeePercent'
  > | null,
): ResolvedDepositFeeRule {
  const methodKey = normalizeMethodKey(method);
  const methodRule: DepositMethodFeeConfig | undefined = settings?.depositMethodFees?.[methodKey];
  const providerFeePercent = clampPercent(
    typeof methodRule?.providerFeePercent === 'number'
      ? methodRule.providerFeePercent
      : typeof settings?.depositProviderFeePercent === 'number'
        ? settings.depositProviderFeePercent
        : DEFAULT_PROVIDER_DEPOSIT_FEE_PERCENT,
  );

  // 1. Per-user explicit disable
  if (profile?.customDepositFeeEnabled === false) {
    return {
      enabled: false,
      mode: 'PERCENT',
      percent: 0,
      fixed: 0,
      providerFeePercent,
      source: 'USER_DISABLED',
    };
  }

  // 2. Per-user custom override
  const hasUserCustomFee =
    profile?.customDepositFeeEnabled === true ||
    typeof profile?.customDepositFeePercent === 'number' ||
    typeof profile?.customDepositFeeFixed === 'number';

  if (hasUserCustomFee) {
    const mode: 'PERCENT' | 'FIXED' =
      profile?.customDepositFeeMode === 'FIXED' ||
      (profile?.customDepositFeeMode === undefined &&
        typeof profile?.customDepositFeeFixed === 'number' &&
        profile?.customDepositFeePercent === undefined)
        ? 'FIXED'
        : 'PERCENT';
    const percent = mode === 'PERCENT' ? clampPercent(profile?.customDepositFeePercent ?? 0) : 0;
    const fixed = mode === 'FIXED' ? clampFixed(profile?.customDepositFeeFixed ?? 0) : 0;
    const active = mode === 'FIXED' ? fixed > 0 : percent > 0;
    return {
      enabled: active,
      mode,
      percent,
      fixed,
      providerFeePercent,
      source: 'USER_CUSTOM',
    };
  }

  // 3. Per-method BRIDGE deposit fee rule (when explicitly defined for this method)
  if (methodRule) {
    if (!methodRule.enabled) {
      return {
        enabled: false,
        mode: methodRule.mode || 'PERCENT',
        percent: 0,
        fixed: 0,
        providerFeePercent,
        source: 'METHOD',
      };
    }
    const mode: 'PERCENT' | 'FIXED' = methodRule.mode === 'FIXED' ? 'FIXED' : 'PERCENT';
    const percent = mode === 'PERCENT' ? clampPercent(methodRule.percent) : 0;
    const fixed = mode === 'FIXED' ? clampFixed(methodRule.fixed) : 0;
    return {
      enabled: mode === 'FIXED' ? fixed > 0 : percent > 0,
      mode,
      percent,
      fixed,
      providerFeePercent,
      source: 'METHOD',
    };
  }

  // 4. Global BRIDGE deposit fee (disabled by default unless explicitly enabled by admin)
  if (settings?.depositFeeEnabled === true) {
    const mode: 'PERCENT' | 'FIXED' = settings.depositFeeMode === 'FIXED' ? 'FIXED' : 'PERCENT';
    const percent = mode === 'PERCENT' ? clampPercent(settings.globalDepositFeePercent ?? 0) : 0;
    const fixed = mode === 'FIXED' ? clampFixed(settings.globalDepositFeeFixed ?? 0) : 0;
    const active = mode === 'FIXED' ? fixed > 0 : percent > 0;
    return {
      enabled: active,
      mode,
      percent,
      fixed,
      providerFeePercent,
      source: active ? 'GLOBAL' : 'DISABLED',
    };
  }

  return {
    enabled: false,
    mode: 'PERCENT',
    percent: 0,
    fixed: 0,
    providerFeePercent,
    source: 'DISABLED',
  };
}

export function calculateDepositBreakdown(
  grossAmount: number,
  method?: string,
  profile?: Pick<
    UserProfile,
    'customDepositFeeEnabled' | 'customDepositFeeMode' | 'customDepositFeePercent' | 'customDepositFeeFixed'
  > | null,
  settings?: Pick<
    SystemSettings,
    | 'depositFeeEnabled'
    | 'depositFeeMode'
    | 'globalDepositFeePercent'
    | 'globalDepositFeeFixed'
    | 'depositMethodFees'
    | 'depositProviderFeePercent'
    | 'minDepositAmount'
  > | null,
  totalOpenDebt = 0,
): DepositFeeBreakdown {
  const safeAmount = Number.isFinite(grossAmount) && grossAmount > 0
    ? Math.round(grossAmount * 100) / 100
    : 0;
  const minAllowed = getMinDepositAmount(settings);
  const rule = resolveDepositFeeRule(method, profile, settings);

  // BRIDGE platform fee (strictly separate from aggregator provider fee — never double-charged)
  let rawBridgeFee = 0;
  if (safeAmount > 0 && rule.enabled) {
    rawBridgeFee =
      rule.mode === 'FIXED'
        ? rule.fixed
        : Math.round((safeAmount * rule.percent) / 100);
  }
  const bridgeFee = Math.min(safeAmount, Math.max(0, rawBridgeFee));

  // Aggregator/provider estimated fee tracked separately for financial reporting
  const providerFee =
    safeAmount > 0 && rule.providerFeePercent > 0
      ? Math.round((safeAmount * rule.providerFeePercent) / 100)
      : 0;

  const netAfterFee = Math.max(0, Math.round((safeAmount - bridgeFee) * 100) / 100);
  const safeDebt = Number.isFinite(totalOpenDebt) && totalOpenDebt > 0 ? totalOpenDebt : 0;
  const debtDeducted = Math.min(netAfterFee, safeDebt);
  const netCreditedToWallet = Math.max(0, Math.round((netAfterFee - debtDeducted) * 100) / 100);

  return {
    grossAmount: safeAmount,
    feePercent: rule.percent,
    feeMode: rule.mode,
    feeFixed: rule.fixed,
    bridgeFee,
    providerFee,
    providerFeePercent: rule.providerFeePercent,
    netAfterFee,
    debtDeducted,
    netCreditedToWallet,
    feeEnabled: rule.enabled,
    source: rule.source,
    minAllowed,
    belowMinimum: safeAmount > 0 && safeAmount < minAllowed,
  };
}

export function validateMinimumFcfaAmount(
  amount: number,
  currency: string,
  operation: 'DEPOSIT' | 'WITHDRAWAL',
  settings?: Pick<SystemSettings, 'minDepositAmount' | 'minWithdrawalAmount'> | null,
): { valid: boolean; minAmount: number; error?: string } {
  const normalizedCurrency = (currency || 'XAF').trim().toUpperCase();
  const minAmount =
    operation === 'DEPOSIT'
      ? getMinDepositAmount(settings)
      : getMinWithdrawalAmount(settings);

  if (!Number.isFinite(amount) || amount <= 0) {
    return {
      valid: false,
      minAmount,
      error: `Veuillez saisir un montant valide (minimum ${minAmount} FCFA).`,
    };
  }

  // Strictly enforce minimum 500 FCFA for XAF / XOF (and default FCFA wallets)
  if ((normalizedCurrency === 'XAF' || normalizedCurrency === 'XOF') && amount < minAmount) {
    return {
      valid: false,
      minAmount,
      error:
        operation === 'DEPOSIT'
          ? `Le montant minimum de dépôt est de ${minAmount} FCFA.`
          : `Le montant minimum de retrait est de ${minAmount} FCFA.`,
    };
  }

  return { valid: true, minAmount };
}
