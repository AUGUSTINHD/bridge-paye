export interface RiskEvaluationInput {
  amountUsdEquivalent: number;
  kycLevel: number;
  operationType: 'DEPOSIT' | 'TRANSFER' | 'WITHDRAWAL' | 'PAYMENT_LINK' | 'DEBT_REPAYMENT';
  countryChangedRecently?: boolean;
  recentAttemptsCount?: number;
  isNewDevice?: boolean;
}

export interface RiskEvaluationResult {
  score: number;
  level: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  requiresOtp: boolean;
  requiresManualReview: boolean;
  triggeredRules: string[];
}

export function evaluateTransactionRisk(input: RiskEvaluationInput): RiskEvaluationResult {
  let score = 5;
  const triggeredRules: string[] = [];

  if (input.amountUsdEquivalent >= 5000) {
    score += 35;
    triggeredRules.push('HIGH_AMOUNT_THRESHOLD');
  } else if (input.amountUsdEquivalent >= 1500) {
    score += 18;
    triggeredRules.push('MEDIUM_AMOUNT_THRESHOLD');
  }

  if (input.kycLevel === 0 && input.amountUsdEquivalent > 250) {
    score += 25;
    triggeredRules.push('UNVERIFIED_KYC_LIMIT_EXCEEDED');
  }

  if (input.operationType === 'WITHDRAWAL' && input.amountUsdEquivalent >= 1000) {
    score += 15;
    triggeredRules.push('ELEVATED_WITHDRAWAL_CHECK');
  }

  if (input.countryChangedRecently) {
    score += 25;
    triggeredRules.push('RAPID_COUNTRY_CHANGE');
  }

  if ((input.recentAttemptsCount || 0) >= 4) {
    score += 20;
    triggeredRules.push('HIGH_VELOCITY_ATTEMPTS');
  }

  if (input.isNewDevice) {
    score += 12;
    triggeredRules.push('NEW_DEVICE_SESSION');
  }

  score = Math.min(100, Math.max(0, score));

  let level: RiskEvaluationResult['level'] = 'LOW';
  if (score >= 80) level = 'CRITICAL';
  else if (score >= 55) level = 'HIGH';
  else if (score >= 30) level = 'MEDIUM';

  return {
    score,
    level,
    requiresOtp: score >= 25 || input.operationType === 'WITHDRAWAL' || input.operationType === 'TRANSFER',
    requiresManualReview: score >= 60 || (input.operationType === 'WITHDRAWAL' && input.amountUsdEquivalent >= 2500),
    triggeredRules,
  };
}
