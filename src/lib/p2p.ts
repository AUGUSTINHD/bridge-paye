import { collection, doc, getDoc, getDocs, limit, query, setDoc, where } from 'firebase/firestore';
import { db } from './firebase.ts';
import { DEFAULT_CORRIDORS } from '../data/catalog.ts';
import type {
  PublicPayProfile,
  SystemSettings,
  TransactionRecord,
  UserProfile,
  Wallet,
} from '../types/brige.ts';

export const DEFAULT_GLOBAL_WITHDRAWAL_BLOCKED_MSG =
  'DÉSOLÉ LES RETRAITS SONT NOTAMMENT INDISPONIBLES';
export const UNVERIFIED_KYC_MAX_WITHDRAWALS = 2;

export async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generatePayCode(uid: string): string {
  const clean = uid.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  return `BRG-U-${clean.slice(0, 6).padEnd(6, 'X')}`;
}

export function buildUserQrPayload(uid: string, payCode: string): string {
  return `BRIDGE_PAY:${uid}:${payCode}`;
}

export function parseUserQrPayload(raw: string): { uid?: string; payCode?: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('BRIDGE_PAY:')) {
    const parts = trimmed.split(':');
    const uid = parts[1]?.trim();
    const payCode = parts[2]?.trim();
    if (uid || payCode) return { uid, payCode };
  }

  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as { uid?: string; payCode?: string };
      if (parsed.uid || parsed.payCode) {
        return { uid: parsed.uid?.trim(), payCode: parsed.payCode?.trim() };
      }
    } catch {
      // Ignore malformed JSON
    }
  }

  if (/^BRG-U-[A-Z0-9]{4,16}$/i.test(trimmed)) {
    return { payCode: trimmed.toUpperCase() };
  }

  return null;
}

export async function syncPublicPayProfile(
  profile: UserProfile,
  wallet?: Wallet | null,
): Promise<PublicPayProfile | null> {
  if (!profile.uid || !profile.email) return null;
  const payCode = profile.payCode || generatePayCode(profile.uid);
  const emailHash = await sha256Hex(profile.email.trim().toLowerCase());
  const normalizedPhone = (profile.phone || '').replace(/[^\d+]/g, '').trim();
  const phoneHash = normalizedPhone.length >= 6 ? await sha256Hex(normalizedPhone) : undefined;
  const displayName =
    `${profile.firstName || ''} ${profile.lastName || ''}`.trim().slice(0, 120) || 'Client BRIDGE';

  const payload: PublicPayProfile = {
    uid: profile.uid,
    displayName,
    payCode,
    emailHash,
    ...(phoneHash ? { phoneHash } : {}),
    country: (profile.country || 'CM').slice(0, 8),
    primaryCurrency: (wallet?.primaryCurrency || 'XAF').slice(0, 8),
    updatedAt: new Date().toISOString(),
  };

  await setDoc(doc(db, 'public_pay_profiles', profile.uid), payload, { merge: true });
  return payload;
}

export async function lookupBridgeRecipient(input: string): Promise<PublicPayProfile | null> {
  const clean = input.trim();
  if (!clean) return null;

  const qrParsed = parseUserQrPayload(clean);
  if (qrParsed?.uid) {
    const snap = await getDoc(doc(db, 'public_pay_profiles', qrParsed.uid));
    if (snap.exists()) return snap.data() as PublicPayProfile;
  }
  if (qrParsed?.payCode) {
    const q = query(
      collection(db, 'public_pay_profiles'),
      where('payCode', '==', qrParsed.payCode.toUpperCase()),
      limit(1),
    );
    const snap = await getDocs(q);
    if (!snap.empty) return snap.docs[0].data() as PublicPayProfile;
  }

  if (clean.includes('@')) {
    const hash = await sha256Hex(clean.toLowerCase());
    const q = query(collection(db, 'public_pay_profiles'), where('emailHash', '==', hash), limit(1));
    const snap = await getDocs(q);
    if (!snap.empty) return snap.docs[0].data() as PublicPayProfile;
  }

  const normalizedPhone = clean.replace(/[^\d+]/g, '');
  if (normalizedPhone.length >= 6) {
    const hash = await sha256Hex(normalizedPhone);
    const q = query(collection(db, 'public_pay_profiles'), where('phoneHash', '==', hash), limit(1));
    const snap = await getDocs(q);
    if (!snap.empty) return snap.docs[0].data() as PublicPayProfile;
  }

  if (/^[a-zA-Z0-9_-]{12,128}$/.test(clean)) {
    const snap = await getDoc(doc(db, 'public_pay_profiles', clean));
    if (snap.exists()) return snap.data() as PublicPayProfile;
  }

  return null;
}

export function calculateEffectiveDepositSummary(
  grossAmount: number,
  profile: Pick<UserProfile, 'customDepositFeePercent'> | null | undefined,
  settings: SystemSettings | null | undefined,
  totalOpenDebt: number,
): {
  feePercent: number;
  providerFee: number;
  netAfterFee: number;
  debtDeducted: number;
  netCreditedToWallet: number;
} {
  const rawPct =
    typeof profile?.customDepositFeePercent === 'number'
      ? profile.customDepositFeePercent
      : typeof settings?.depositProviderFeePercent === 'number'
        ? settings.depositProviderFeePercent
        : typeof settings?.globalDepositFeePercent === 'number'
          ? settings.globalDepositFeePercent
          : 5;
  const feePercent = Math.max(0, Math.min(100, rawPct));
  const safeAmount = Number.isFinite(grossAmount) && grossAmount > 0 ? grossAmount : 0;
  // Estimated provider fee absorbed by the platform (not deducted from client balance)
  const providerFee = safeAmount > 0 ? Math.round((safeAmount * feePercent) / 100) : 0;
  const netAfterFee = Math.max(0, Math.round(safeAmount * 100) / 100);
  const safeDebt = Number.isFinite(totalOpenDebt) && totalOpenDebt > 0 ? totalOpenDebt : 0;
  const debtDeducted = Math.min(netAfterFee, safeDebt);
  const netCreditedToWallet = Math.max(0, Math.round((netAfterFee - debtDeducted) * 100) / 100);

  return {
    feePercent,
    providerFee,
    netAfterFee,
    debtDeducted,
    netCreditedToWallet,
  };
}

export function calculateEffectiveWithdrawalSummary(
  amount: number,
  profile: Pick<UserProfile, 'customWithdrawalFeePercent'> | null | undefined,
  settings: SystemSettings | null | undefined,
): {
  feePercent: number;
  fee: number;
  platformFee: number;
  netPayout: number;
} {
  const rawPct =
    typeof profile?.customWithdrawalFeePercent === 'number'
      ? profile.customWithdrawalFeePercent
      : typeof settings?.globalWithdrawalFeePercent === 'number'
        ? settings.globalWithdrawalFeePercent
        : 1.5;
  const feePercent = Math.max(0, Math.min(100, rawPct));
  const safeAmount = Number.isFinite(amount) && amount > 0 ? amount : 0;
  // Estimated fee absorbed by the platform (0 charged to the client)
  const platformFee = safeAmount > 0 ? Math.round((safeAmount * feePercent) / 100) : 0;
  const netPayout = Math.max(0, Math.round(safeAmount * 100) / 100);

  return { feePercent, fee: 0, platformFee, netPayout };
}

export function resolveP2PRate(fromCurrency: string, toCurrency: string): number {
  if (!fromCurrency || !toCurrency || fromCurrency === toCurrency) return 1;
  const direct = DEFAULT_CORRIDORS.find(
    (c) => c.fromCurrency === fromCurrency && c.toCurrency === toCurrency,
  );
  if (direct) return direct.exchangeRate;
  const inverse = DEFAULT_CORRIDORS.find(
    (c) => c.fromCurrency === toCurrency && c.toCurrency === fromCurrency,
  );
  if (inverse && inverse.exchangeRate > 0) {
    return Math.round((1 / inverse.exchangeRate) * 10000) / 10000;
  }
  return 1;
}

const ADMIN_INTERNAL_DEBIT_METHODS = new Set([
  'Ajustement manuel Admin',
  'Prélèvement manuel Admin',
  'Vidage compte vers Admin',
]);

export function countValidWithdrawals(
  transactions: Pick<TransactionRecord, 'type' | 'status' | 'method'>[],
): number {
  return transactions.filter(
    (t) =>
      t.type === 'WITHDRAWAL' &&
      t.status !== 'FAILED' &&
      t.status !== 'REFUNDED' &&
      !ADMIN_INTERNAL_DEBIT_METHODS.has(t.method),
  ).length;
}

export function resolveAdminTreasuryUid(
  settings: Pick<SystemSettings, 'adminTreasuryUid'> | null | undefined,
  fallbackAdminUid: string | undefined,
): string {
  const configured = settings?.adminTreasuryUid?.trim();
  return configured || fallbackAdminUid || '';
}

export function calculateAdminWithdrawalSummary(
  amount: number,
  availableBalance: number,
): {
  valid: boolean;
  error?: string;
  amount: number;
  fee: number;
  netPayout: number;
  remainingBalance: number;
} {
  const safeAvail = Number.isFinite(availableBalance) ? Math.max(0, availableBalance) : 0;
  const safeAmount = Number.isFinite(amount) ? Math.round(amount * 100) / 100 : 0;

  if (safeAmount <= 0) {
    return {
      valid: false,
      error: 'Veuillez saisir un montant de retrait valide.',
      amount: 0,
      fee: 0,
      netPayout: 0,
      remainingBalance: safeAvail,
    };
  }
  if (safeAmount > safeAvail) {
    return {
      valid: false,
      error: 'Le montant demandé dépasse le solde disponible du compte administrateur.',
      amount: safeAmount,
      fee: 0,
      netPayout: safeAmount,
      remainingBalance: safeAvail,
    };
  }

  return {
    valid: true,
    amount: safeAmount,
    fee: 0,
    netPayout: safeAmount,
    remainingBalance: Math.max(0, Math.round((safeAvail - safeAmount) * 100) / 100),
  };
}

export function getUnverifiedKycWithdrawalStatus(
  profile: Pick<UserProfile, 'kycStatus' | 'unverifiedWithdrawalsCount'> | null | undefined,
  transactions: Pick<TransactionRecord, 'type' | 'status' | 'method'>[] = [],
): {
  requiresKycVerification: boolean;
  limit: number;
  used: number;
  remaining: number;
  limitReached: boolean;
} {
  if (profile?.kycStatus === 'VERIFIED') {
    return {
      requiresKycVerification: false,
      limit: Number.POSITIVE_INFINITY,
      used: 0,
      remaining: Number.POSITIVE_INFINITY,
      limitReached: false,
    };
  }
  const historyCount = countValidWithdrawals(transactions);
  const profileCount = Number(profile?.unverifiedWithdrawalsCount || 0);
  const used = Math.max(historyCount, Number.isFinite(profileCount) ? profileCount : 0);
  const remaining = Math.max(0, UNVERIFIED_KYC_MAX_WITHDRAWALS - used);
  return {
    requiresKycVerification: true,
    limit: UNVERIFIED_KYC_MAX_WITHDRAWALS,
    used,
    remaining,
    limitReached: used >= UNVERIFIED_KYC_MAX_WITHDRAWALS,
  };
}

