import crypto from 'node:crypto';
import { getPaymentConfig } from '../../config/payment.ts';

export type OtpPurpose =
  | 'REGISTER'
  | 'LOGIN'
  | 'TRANSFER'
  | 'WITHDRAWAL'
  | 'PHONE_CHANGE'
  | 'EMAIL_CHANGE'
  | 'PASSWORD_RESET';

interface OtpChallengeRecord {
  challengeId: string;
  target: string;
  channel: 'SMS' | 'EMAIL';
  purpose: OtpPurpose;
  codeHash: string;
  attempts: number;
  maxAttempts: number;
  expiresAt: number;
  used: boolean;
}

class OtpService {
  private readonly challenges = new Map<string, OtpChallengeRecord>();

  private hashCode(challengeId: string, code: string): string {
    const cfg = getPaymentConfig();
    return crypto
      .createHmac('sha256', cfg.otpSecret)
      .update(`${challengeId}:${code.trim()}`)
      .digest('hex');
  }

  public issueChallenge(params: {
    target: string;
    channel: 'SMS' | 'EMAIL';
    purpose: OtpPurpose;
  }): {
    challengeId: string;
    expiresInSeconds: number;
    channel: 'SMS' | 'EMAIL';
    provider: string;
    testMode: boolean;
    demoHintCode?: string;
  } {
    const cfg = getPaymentConfig();
    const challengeId = `otp_${crypto.randomBytes(12).toString('hex')}`;
    const rawCode = String(crypto.randomInt(100000, 999999));
    const expiresInSeconds = 300;

    const record: OtpChallengeRecord = {
      challengeId,
      target: params.target.trim().toLowerCase(),
      channel: params.channel,
      purpose: params.purpose,
      codeHash: this.hashCode(challengeId, rawCode),
      attempts: 0,
      maxAttempts: 5,
      expiresAt: Date.now() + expiresInSeconds * 1000,
      used: false,
    };

    this.challenges.set(challengeId, record);
    const isTestMode = true;

    return {
      challengeId,
      expiresInSeconds,
      channel: params.channel,
      provider: 'console_hmac',
      testMode: isTestMode,
      ...(isTestMode ? { demoHintCode: rawCode } : {}),
    };
  }

  public verifyChallenge(challengeId: string, code: string): {
    valid: boolean;
    reason?: string;
    purpose?: OtpPurpose;
    target?: string;
  } {
    const record = this.challenges.get(challengeId);
    if (!record) {
      return { valid: false, reason: 'Code de vérification introuvable ou expiré.' };
    }
    if (record.used) {
      return { valid: false, reason: 'Ce code OTP a déjà été utilisé.' };
    }
    if (Date.now() > record.expiresAt) {
      this.challenges.delete(challengeId);
      return { valid: false, reason: 'Ce code OTP a expiré.' };
    }
    if (record.attempts >= record.maxAttempts) {
      this.challenges.delete(challengeId);
      return { valid: false, reason: 'Nombre maximal de tentatives atteint. Demandez un nouveau code.' };
    }

    record.attempts += 1;
    const candidateHash = this.hashCode(challengeId, code);
    const match = crypto.timingSafeEqual(
      Buffer.from(candidateHash, 'hex'),
      Buffer.from(record.codeHash, 'hex'),
    );

    if (!match) {
      const remaining = Math.max(0, record.maxAttempts - record.attempts);
      return {
        valid: false,
        reason: remaining > 0
          ? `Code OTP invalide. ${remaining} tentative(s) restante(s).`
          : 'Code OTP bloqué après trop de tentatives.',
      };
    }

    // Single-use invalidation
    record.used = true;
    this.challenges.delete(challengeId);

    return {
      valid: true,
      purpose: record.purpose,
      target: record.target,
    };
  }
}

export const otpService = new OtpService();
