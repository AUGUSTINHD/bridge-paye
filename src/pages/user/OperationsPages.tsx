import React, { useEffect, useMemo, useState } from 'react';
import { doc, setDoc } from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Calculator,
  CheckCircle2,
  Clock,
  FileDown,
  Globe2,
  ListOrdered,
  QrCode,
  RefreshCw,
  ScanLine,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Star,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import {
  DEFAULT_CORRIDORS,
  PAYMENT_METHODS,
  formatMoney,
} from '../../data/catalog.ts';
import {
  CURRENCY_METADATA,
  MARKET_FALLBACK_USD_RATES,
  calculateMultiCurrencyTransferQuote,
  formatExchangeRate,
  getAvailableMethodsForCountry,
  getCountryByCode,
  getCurrencyMeta,
  isValidInternationalPhone,
  mergeCountriesWithDefaults,
  normalizeInternationalPhone,
} from '../../lib/fx.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { authFetch, db, handleFirestoreError, OperationType } from '../../lib/firebase.ts';
import {
  executeDeposit,
  executeP2PTransfer,
  executeTransfer,
  finalizeWithdrawalSuccess,
  generateReference,
  releaseFailedWithdrawal,
  reserveWithdrawal,
} from '../../lib/ledger.ts';
import {
  DEFAULT_GLOBAL_WITHDRAWAL_BLOCKED_MSG,
  calculateEffectiveDepositSummary,
  calculateEffectiveWithdrawalSummary,
  getUnverifiedKycWithdrawalStatus,
  lookupBridgeRecipient,
} from '../../lib/p2p.ts';
import {
  getMinDepositAmount,
  getMinWithdrawalAmount,
  validateMinimumFcfaAmount,
} from '../../lib/fees.ts';
import { downloadTransactionReceiptPdf } from '../../lib/receiptPdf.ts';
import { notifyTelegramEvent } from '../../lib/telegram.ts';
import { OtpModal } from '../../components/OtpModal.tsx';
import { QrScannerModal } from '../../components/QrScannerModal.tsx';
import {
  DashboardKpiStrip,
  DashboardPageHeader,
  DashboardPanelCard,
} from '../../components/DashboardUi.tsx';
import {
  AnimatedMoney,
  PaymentProgressSteps,
  PaymentStatusBanner,
} from '../../components/FintechMotion.tsx';
import type {
  Beneficiary,
  CorridorConfig,
  CountryConfig,
  DebtRecord,
  PublicPayProfile,
  TransactionRecord,
} from '../../types/brige.ts';

interface OperationsPagesProps {
  mode: 'deposit' | 'send-money' | 'withdraw';
  beneficiaries: Beneficiary[];
  corridors: CorridorConfig[];
  countries?: CountryConfig[];
  debts?: DebtRecord[];
  transactions?: TransactionRecord[];
  onNavigate: (path: string) => void;
}

export const OperationsPages: React.FC<OperationsPagesProps> = ({
  mode,
  beneficiaries,
  corridors,
  countries = [],
  debts = [],
  transactions = [],
  onNavigate,
}) => {
  const { profile, wallet, systemSettings } = useAuth();
  const allCountries = useMemo(() => mergeCountriesWithDefaults(countries), [countries]);
  const userCountryConfig = useMemo(
    () => getCountryByCode(profile?.country, countries),
    [profile?.country, countries],
  );
  const primaryCurrency = wallet?.primaryCurrency || profile?.currency || userCountryConfig.currencyCode || 'XAF';
  const activeCorridors = corridors.length > 0 ? corridors : DEFAULT_CORRIDORS;

  const depositMethods = useMemo(
    () => getAvailableMethodsForCountry(userCountryConfig.code, 'DEPOSIT', countries),
    [userCountryConfig.code, countries],
  );
  const withdrawalMethods = useMemo(
    () => getAvailableMethodsForCountry(userCountryConfig.code, 'WITHDRAWAL', countries),
    [userCountryConfig.code, countries],
  );

  const [amount, setAmount] = useState('25000');
  const [currency, setCurrency] = useState(primaryCurrency);
  const [method, setMethod] = useState(PAYMENT_METHODS[0].id);
  const provider = 'bridgepay';
  const [phoneInput, setPhoneInput] = useState(
    profile?.phone && profile.phone !== '+237600000000' ? profile.phone : '',
  );
  const [liveFx, setLiveFx] = useState<{
    rates: Record<string, number>;
    source: string;
    fetchedAt: string;
  }>({
    rates: MARKET_FALLBACK_USD_RATES,
    source: 'BRIDGE_MARKET_FX',
    fetchedAt: new Date().toISOString(),
  });
  const [depositSearch, setDepositSearch] = useState('');
  const [depositStatusFilter, setDepositStatusFilter] = useState<'ALL' | 'COMPLETED' | 'PENDING' | 'FAILED'>('ALL');
  const [infoNotice, setInfoNotice] = useState<string | null>(null);
  const [savingFavorite, setSavingFavorite] = useState(false);
  const [favoriteSavedMsg, setFavoriteSavedMsg] = useState<string | null>(null);

  // Send money tabs: BRIDGE P2P (email/phone/PayCode/QR) vs International Corridor
  const [sendTab, setSendTab] = useState<'p2p' | 'corridor'>('p2p');
  const [p2pQuery, setP2pQuery] = useState('');
  const [p2pSearching, setP2pSearching] = useState(false);
  const [p2pRecipient, setP2pRecipient] = useState<PublicPayProfile | null>(null);
  const [p2pLookupError, setP2pLookupError] = useState<string | null>(null);
  const [qrScannerOpen, setQrScannerOpen] = useState(false);

  const [destCountry, setDestCountry] = useState('CI');
  const [selectedBeneficiaryId, setSelectedBeneficiaryId] = useState('');
  const [recipientManual, setRecipientManual] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [completedTx, setCompletedTx] = useState<TransactionRecord | null>(null);
  const [completedMode, setCompletedMode] = useState<'LIVE' | 'TEST' | null>(null);
  const [failedWithdrawal, setFailedWithdrawal] = useState<{
    reference: string;
    amount: number;
    currency: string;
    reason: string;
  } | null>(null);
  const [pendingCheckout, setPendingCheckout] = useState<{
    checkoutUrl?: string;
    instructions?: string;
    phone?: string;
    providerReference: string;
    provider: string;
    mode?: 'LIVE' | 'TEST';
    amount: number;
    fee: number;
    providerFee?: number;
    commissionRate?: number;
    commissionSource?: string;
    currency: string;
    method: string;
    idempotencyKey: string;
  } | null>(() => {
    try {
      const saved = sessionStorage.getItem('brige_pending_checkout');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [pendingPayout, setPendingPayout] = useState<{
    txId: string;
    reference: string;
    providerReference: string;
    provider: string;
    mode?: 'LIVE' | 'TEST';
    amount: number;
    netAmount: number;
    fee: number;
    currency: string;
    methodLabel: string;
    recipientAccount: string;
    createdAt: string;
  } | null>(() => {
    try {
      const saved = sessionStorage.getItem('brige_pending_payout');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [payoutChecking, setPayoutChecking] = useState(false);
  const [payoutCapability, setPayoutCapability] = useState<{
    authorized: boolean;
    requiresActivation: boolean;
    message: string;
  } | null>(null);
  const [providerStatus, setProviderStatus] = useState<{
    isLiveConfigured: boolean;
    paymentUrlIssue: string | null;
    bridgePay?: {
      env: 'TEST' | 'LIVE';
      configured: boolean;
      liveReady?: boolean;
      webhookSecretConfigured: boolean;
      missingParams: string[];
    };
  } | null>(null);

  const [otpOpen, setOtpOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<(() => Promise<void>) | null>(null);

  useEffect(() => {
    setCurrency(primaryCurrency);
  }, [primaryCurrency]);

  useEffect(() => {
    if (profile?.phone && profile.phone !== '+237600000000' && !phoneInput) {
      setPhoneInput(profile.phone);
    }
  }, [profile?.phone]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (mode === 'send-money' && params.get('scan') === '1') {
      setSendTab('p2p');
      setQrScannerOpen(true);
    }
    if (mode === 'send-money') {
      const preselectedBen = params.get('beneficiary');
      if (preselectedBen) {
        const match = beneficiaries.find((b) => b.id === preselectedBen);
        if (match) {
          setSendTab('corridor');
          setSelectedBeneficiaryId(match.id);
          setDestCountry(match.country || 'CI');
        }
      }
    }
    setError(null);
  }, [mode, beneficiaries]);

  const corridorReceiveMethods = useMemo(
    () => getAvailableMethodsForCountry(destCountry, 'RECEIVE', countries),
    [destCountry, countries],
  );

  // Keep selected payment method strictly within the allowed methods for the active country & operation
  useEffect(() => {
    const allowed =
      mode === 'deposit'
        ? depositMethods
        : mode === 'withdraw'
          ? withdrawalMethods
          : corridorReceiveMethods;
    if (allowed.length > 0 && !allowed.some((m) => m.id === method)) {
      setMethod(allowed[0].id);
    }
  }, [mode, depositMethods, withdrawalMethods, corridorReceiveMethods, method]);

  // Fetch live multi-currency FX rates from BRIDGE server
  useEffect(() => {
    let active = true;
    fetch('/api/fx/rates')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data && data.rates && typeof data.rates === 'object') {
          setLiveFx({
            rates: { ...MARKET_FALLBACK_USD_RATES, ...data.rates },
            source: String(data.source || 'BRIDGE_LIVE_FX'),
            fetchedAt: String(data.lastUpdatedAt || data.fetchedAt || new Date().toISOString()),
          });
        }
      })
      .catch(() => {
        // Fallback rates already initialized
      });
    return () => {
      active = false;
    };
  }, [mode]);

  useEffect(() => {
    let active = true;
    fetch('/api/providers/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) {
          setProviderStatus({
            isLiveConfigured: Boolean(data.isLiveConfigured),
            paymentUrlIssue: data.paymentUrlIssue ?? null,
            bridgePay: data.bridgePay,
          });
        }
      })
      .catch(() => {
        // Ignore transient status fetch failure
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (mode !== 'withdraw' || !profile) return;
    let active = true;
    authFetch('/api/payments/payout/capability')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data && typeof data.authorized === 'boolean') {
          setPayoutCapability({
            authorized: Boolean(data.authorized),
            requiresActivation: Boolean(data.requiresActivation),
            message: String(data.message || ''),
          });
        }
      })
      .catch(() => {
        // Ignore background probe error
      });
    return () => {
      active = false;
    };
  }, [mode, profile?.uid]);

  const numericAmount = Math.max(0, Number(amount) || 0);

  const openDebtsTotal = useMemo(
    () =>
      debts
        .filter((d) => ['PENDING', 'PARTIAL', 'OVERDUE'].includes(d.status) && d.remainingAmount > 0)
        .reduce((sum, d) => sum + d.remainingAmount, 0),
    [debts],
  );

  // Real deduplicated deposit history (excludes any synthetic/demo identifiers)
  const verifiedDepositHistory = useMemo(() => {
    const seen = new Set<string>();
    return transactions
      .filter((tx) => {
        if (tx.type !== 'DEPOSIT') return false;
        const ref = String(tx.reference || '').toUpperCase();
        if (ref.startsWith('DEMO-') || ref.startsWith('MOCK-') || ref.startsWith('SIM-')) return false;
        const key = tx.idempotencyKey || tx.reference || tx.id;
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [transactions]);

  const filteredDepositHistory = useMemo(() => {
    const q = depositSearch.trim().toLowerCase();
    return verifiedDepositHistory.filter((tx) => {
      if (depositStatusFilter !== 'ALL' && tx.status !== depositStatusFilter) return false;
      if (q && !`${tx.reference} ${tx.method} ${tx.senderName || ''} ${tx.recipientName || ''}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [verifiedDepositHistory, depositSearch, depositStatusFilter]);

  const isBridgePayLiveReady = Boolean(providerStatus?.bridgePay?.liveReady);

  const minDepositAmount = useMemo(() => {
    if (currency === 'XAF' || currency === 'XOF') {
      return Math.max(getMinDepositAmount(systemSettings), userCountryConfig.minDeposit || 500);
    }
    return Math.max(1, userCountryConfig.minDeposit || 1);
  }, [currency, systemSettings, userCountryConfig.minDeposit]);

  const minWithdrawalAmount = useMemo(() => {
    if (primaryCurrency === 'XAF' || primaryCurrency === 'XOF') {
      return Math.max(getMinWithdrawalAmount(systemSettings), userCountryConfig.minWithdrawal || 500);
    }
    return Math.max(1, userCountryConfig.minWithdrawal || 1);
  }, [primaryCurrency, systemSettings, userCountryConfig.minWithdrawal]);

  const allowedDepositCurrencies = useMemo(() => {
    const set = new Set<string>([primaryCurrency, userCountryConfig.currencyCode]);
    for (const c of userCountryConfig.allowedCurrencies || []) {
      set.add(c.toUpperCase());
    }
    return Array.from(set).filter(Boolean);
  }, [primaryCurrency, userCountryConfig]);

  // Deposit calculation: optional BRIDGE deposit fee (strictly separate from aggregator providerFee) + active debt recovery
  const depositCalc = useMemo(
    () => calculateEffectiveDepositSummary(numericAmount, profile, systemSettings, openDebtsTotal, method),
    [numericAmount, profile, systemSettings, openDebtsTotal, method],
  );

  // P2P transfer calculation using exact live FX engine (platform absorbs fees: 0 charged to the client)
  const p2pFee = 0;
  const p2pTargetCurrency = p2pRecipient?.primaryCurrency || primaryCurrency;
  const p2pQuote = useMemo(
    () =>
      calculateMultiCurrencyTransferQuote({
        amount: numericAmount,
        fromCountry: userCountryConfig.code,
        toCountry: p2pRecipient?.country || userCountryConfig.code,
        fromCurrency: primaryCurrency,
        toCurrency: p2pTargetCurrency,
        feePercent: 0,
        fixedFee: 0,
        usdRates: liveFx.rates,
        rateSource: liveFx.source,
        rateTimestamp: liveFx.fetchedAt,
      }),
    [
      numericAmount,
      userCountryConfig.code,
      p2pRecipient?.country,
      primaryCurrency,
      p2pTargetCurrency,
      liveFx,
    ],
  );
  const p2pRate = p2pQuote.exchangeRate;
  const p2pNetReceived = p2pQuote.convertedAmount;

  // Corridor calculation using exact live FX engine
  const fromCountry = userCountryConfig.code;
  const targetCountryObj = useMemo(
    () => getCountryByCode(destCountry, countries),
    [destCountry, countries],
  );
  const matchedCorridor =
    activeCorridors.find((c) => c.fromCountry === fromCountry && c.toCountry === destCountry) ||
    activeCorridors.find((c) => c.fromCurrency === primaryCurrency && c.toCurrency === targetCountryObj.currencyCode) ||
    null;
  const corridorQuote = useMemo(
    () =>
      calculateMultiCurrencyTransferQuote({
        amount: numericAmount,
        fromCountry,
        toCountry: targetCountryObj.code,
        fromCurrency: primaryCurrency,
        toCurrency: targetCountryObj.currencyCode,
        feePercent: matchedCorridor?.percentFee ?? 0,
        fixedFee: matchedCorridor?.fixedFee ?? 0,
        usdRates: liveFx.rates,
        corridor: matchedCorridor,
        rateSource: liveFx.source,
        rateTimestamp: liveFx.fetchedAt,
      }),
    [numericAmount, fromCountry, targetCountryObj, primaryCurrency, matchedCorridor, liveFx],
  );
  const transferCalc = {
    fee: corridorQuote.fee,
    rate: corridorQuote.exchangeRate,
    netReceived: corridorQuote.convertedAmount,
    rateSource: corridorQuote.rateSource,
    rateTimestamp: corridorQuote.rateTimestamp,
  };

  // Withdrawal commission calculation: per-user custom/exempt -> global % (default 7%) -> disabled
  const withdrawCalc = useMemo(
    () => calculateEffectiveWithdrawalSummary(numericAmount, profile, systemSettings),
    [numericAmount, profile, systemSettings],
  );

  const kycWithdrawStatus = useMemo(
    () => getUnverifiedKycWithdrawalStatus(profile, transactions),
    [profile, transactions],
  );
  const isKycWithdrawLimitReached = kycWithdrawStatus.limitReached;

  const isGlobalWithdrawBlocked = Boolean(systemSettings?.withdrawalsGloballyBlocked);
  const globalWithdrawBlockedMessage =
    systemSettings?.globalWithdrawalBlockedMessage || DEFAULT_GLOBAL_WITHDRAWAL_BLOCKED_MSG;
  const isAccountWithdrawBlocked = Boolean(
    profile?.withdrawalsDisabled || profile?.balanceFrozen || profile?.accountStatus !== 'ACTIVE',
  );
  const isWithdrawFormLocked =
    isGlobalWithdrawBlocked || isAccountWithdrawBlocked || isKycWithdrawLimitReached;
  const isSendBlocked = Boolean(profile?.balanceFrozen || profile?.accountStatus !== 'ACTIVE');

  const chosenBeneficiary = beneficiaries.find((b) => b.id === selectedBeneficiaryId);

  const handleLookupP2PRecipient = async (rawQuery: string) => {
    const q = rawQuery.trim();
    if (!q) return;
    setP2pSearching(true);
    setP2pLookupError(null);
    setP2pRecipient(null);
    try {
      const found = await lookupBridgeRecipient(q);
      if (!found) {
        setP2pLookupError(
          'Aucun utilisateur BRIDGE trouvé pour cet identifiant (e-mail, téléphone, PayCode ou QR Code).',
        );
        return;
      }
      if (profile && found.uid === profile.uid) {
        setP2pLookupError('Ce QR Code / identifiant correspond à votre propre compte BRIDGE.');
        return;
      }
      setP2pRecipient(found);
    } catch (err) {
      setP2pLookupError(
        err instanceof Error ? err.message : 'Erreur lors de la recherche du destinataire.',
      );
    } finally {
      setP2pSearching(false);
    }
  };

  const handleDepositSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const minCheck = validateMinimumFcfaAmount(numericAmount, currency, 'DEPOSIT', systemSettings);
    if (!minCheck.valid) {
      setError(minCheck.error || `Le montant minimum de dépôt est de ${minDepositAmount} ${currency}.`);
      return;
    }
    if (numericAmount < minDepositAmount) {
      setError(`Le montant minimum de dépôt pour ${userCountryConfig.name} est de ${formatMoney(minDepositAmount, currency)}.`);
      return;
    }
    if (userCountryConfig.maxDeposit && numericAmount > userCountryConfig.maxDeposit) {
      setError(`Le montant maximum par dépôt pour ${userCountryConfig.name} est de ${formatMoney(userCountryConfig.maxDeposit, currency)}.`);
      return;
    }

    setLoading(true);
    setError(null);
    setInfoNotice(null);
    setCompletedTx(null);
    try {
      const idempotencyKey = `dep_${profile.uid}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const res = await authFetch('/api/payments/initiate', {
        method: 'POST',
        body: JSON.stringify({
          provider,
          reference: `DEP-${Date.now()}`,
          idempotencyKey,
          amount: numericAmount,
          currency,
          method,
          customerPhone: phoneInput,
          description: `Dépôt portefeuille BRIDGE (${currency})`,
        }),
      });
      const initData = await res.json();
      if (!res.ok) throw new Error(initData.error || 'Échec du prestataire de paiement.');

      const resolvedProvider = String(initData.provider || provider);
      const isPending = initData.status === 'PENDING' || Boolean(initData.checkoutUrl);
      if (isPending) {
        const refStr = String(initData.providerReference);
        const pending = {
          checkoutUrl: typeof initData.checkoutUrl === 'string' && initData.checkoutUrl ? initData.checkoutUrl : undefined,
          instructions: typeof initData.instructions === 'string' && initData.instructions ? initData.instructions : undefined,
          phone: phoneInput.trim() || undefined,
          providerReference: refStr,
          provider: resolvedProvider,
          mode: (initData.mode === 'LIVE' ? 'LIVE' : 'TEST') as 'LIVE' | 'TEST',
          amount: numericAmount,
          fee: depositCalc.bridgeFee,
          providerFee: depositCalc.providerFee,
          commissionRate: depositCalc.feePercent,
          commissionSource: depositCalc.source,
          currency,
          method,
          idempotencyKey:
            typeof initData.idempotencyKey === 'string' && initData.idempotencyKey
              ? initData.idempotencyKey
              : idempotencyKey,
        };
        setPendingCheckout(pending);
        try {
          sessionStorage.setItem('brige_pending_checkout', JSON.stringify(pending));
        } catch {
          // Ignore storage failure
        }
        return;
      }

      if (initData.status === 'FAILED') {
        throw new Error(initData.message || 'Le prestataire a refusé la transaction.');
      }

      const tx = await executeDeposit({
        profile,
        amount: numericAmount,
        fee: depositCalc.bridgeFee,
        providerFee: depositCalc.providerFee,
        commissionRate: depositCalc.feePercent,
        commissionSource: depositCalc.source,
        currency,
        method,
        providerReference: initData.providerReference,
        idempotencyKey,
        adminTreasuryUid: systemSettings?.adminTreasuryUid,
        systemSettings,
      });
      setCompletedMode(initData.mode === 'LIVE' ? 'LIVE' : 'TEST');
      setCompletedTx(tx);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du dépôt.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyPendingCheckout = async () => {
    if (!profile || !pendingCheckout) return;
    setLoading(true);
    setError(null);
    let lockClaimed = false;
    try {
      const res = await authFetch('/api/payments/verify', {
        method: 'POST',
        body: JSON.stringify({
          provider: pendingCheckout.provider,
          providerReference: pendingCheckout.providerReference,
          claimCredit: true,
        }),
      });
      const verifyData = await res.json();
      if (!res.ok) throw new Error(verifyData.error || 'Échec de vérification du paiement.');

      if (verifyData.alreadyCredited) {
        const settledMatch = transactions.find(
          (t) =>
            t.type === 'DEPOSIT' &&
            (t.providerReference === pendingCheckout.providerReference ||
              t.idempotencyKey === pendingCheckout.idempotencyKey ||
              (t.method && t.method.includes(pendingCheckout.providerReference))),
        );
        const verifiedMode =
          verifyData.mode === 'LIVE' || pendingCheckout.mode === 'LIVE' ? 'LIVE' : 'TEST';
        setPendingCheckout(null);
        try {
          sessionStorage.removeItem('brige_pending_checkout');
        } catch {
          // Ignore storage failure
        }
        setError(null);
        if (settledMatch) {
          setCompletedMode(verifiedMode);
          setCompletedTx(settledMatch);
          setInfoNotice(null);
        } else {
          setInfoNotice(
            `Dépôt de ${formatMoney(pendingCheckout.amount, pendingCheckout.currency)} confirmé et crédité automatiquement sur votre portefeuille BRIDGE.`,
          );
        }
        return;
      }

      if (verifyData.status === 'FAILED') {
        setPendingCheckout(null);
        try {
          sessionStorage.removeItem('brige_pending_checkout');
        } catch {
          // Ignore storage failure
        }
        setError(
          verifyData.failureReason ||
            verifyData.message ||
            'La transaction Mobile Money a échoué ou a été refusée. Aucun montant n’a été crédité.',
        );
        return;
      }

      if (!verifyData.verified || !verifyData.creditAuthorized) {
        setInfoNotice(
          verifyData.message ||
            'Le paiement est toujours en attente de confirmation définitive sur votre téléphone.',
        );
        return;
      }

      setInfoNotice(null);

      lockClaimed = true;
      const tx = await executeDeposit({
        profile,
        amount: pendingCheckout.amount,
        fee: pendingCheckout.fee,
        providerFee: pendingCheckout.providerFee ?? 0,
        commissionRate: pendingCheckout.commissionRate,
        commissionSource: pendingCheckout.commissionSource,
        currency: pendingCheckout.currency,
        method: pendingCheckout.method,
        providerReference: pendingCheckout.providerReference,
        idempotencyKey: pendingCheckout.idempotencyKey,
        adminTreasuryUid: systemSettings?.adminTreasuryUid,
        systemSettings,
      });

      await authFetch('/api/payments/confirm-credit', {
        method: 'POST',
        body: JSON.stringify({
          providerReference: pendingCheckout.providerReference,
          firestoreTxId: tx.id,
        }),
      });

      setPendingCheckout(null);
      try {
        sessionStorage.removeItem('brige_pending_checkout');
      } catch {
        // Ignore storage failure
      }
      const verifiedMode =
        verifyData.mode === 'LIVE' || pendingCheckout.mode === 'LIVE' ? 'LIVE' : 'TEST';
      setCompletedMode(verifiedMode);
      setCompletedTx(tx);
    } catch (err) {
      if (lockClaimed && pendingCheckout) {
        await authFetch('/api/payments/release-credit-lock', {
          method: 'POST',
          body: JSON.stringify({ providerReference: pendingCheckout.providerReference }),
        }).catch(() => {});
      }
      setError(err instanceof Error ? err.message : 'Erreur lors de la vérification.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (mode !== 'deposit' || !profile || !pendingCheckout) return;
    const params = new URLSearchParams(window.location.search);
    const refParam = params.get('bridgepay_ref') || params.get('checkout_ref');
    const statusParam = params.get('status');
    if (!refParam) return;
    if (
      refParam !== pendingCheckout.providerReference &&
      !pendingCheckout.idempotencyKey.includes(refParam)
    ) {
      return;
    }

    window.history.replaceState({}, '', window.location.pathname);
    if (statusParam === 'failed') {
      setError('Paiement annulé ou échoué chez le prestataire. Aucun montant n’a été crédité.');
      return;
    }
    void handleVerifyPendingCheckout();
  }, [mode, profile?.uid]);

  // Automatic status check every 5s when waiting for a direct Mobile Money push (no redirect URL)
  useEffect(() => {
    if (mode !== 'deposit' || !profile || !pendingCheckout || pendingCheckout.checkoutUrl) return;
    let cancelled = false;
    let attempts = 0;
    const maxAttempts = 36; // 3 minutes

    const timer = window.setInterval(async () => {
      if (cancelled || attempts >= maxAttempts) {
        window.clearInterval(timer);
        return;
      }
      attempts += 1;
      try {
        const res = await authFetch('/api/payments/verify', {
          method: 'POST',
          body: JSON.stringify({
            provider: pendingCheckout.provider,
            providerReference: pendingCheckout.providerReference,
            claimCredit: true,
          }),
        });
        const verifyData = await res.json();
        if (cancelled || !res.ok) return;

        if (verifyData.alreadyCredited) {
          window.clearInterval(timer);
          const settledMatch = transactions.find(
            (t) =>
              t.type === 'DEPOSIT' &&
              (t.providerReference === pendingCheckout.providerReference ||
                t.idempotencyKey === pendingCheckout.idempotencyKey ||
                (t.method && t.method.includes(pendingCheckout.providerReference))),
          );
          const verifiedMode =
            verifyData.mode === 'LIVE' || pendingCheckout.mode === 'LIVE' ? 'LIVE' : 'TEST';
          setPendingCheckout(null);
          try {
            sessionStorage.removeItem('brige_pending_checkout');
          } catch {
            // Ignore
          }
          setError(null);
          if (settledMatch) {
            setCompletedMode(verifiedMode);
            setCompletedTx(settledMatch);
            setInfoNotice(null);
          } else {
            setInfoNotice(
              `Dépôt de ${formatMoney(pendingCheckout.amount, pendingCheckout.currency)} confirmé et crédité automatiquement sur votre portefeuille BRIDGE.`,
            );
          }
          return;
        }

        if (verifyData.status === 'FAILED') {
          window.clearInterval(timer);
          setPendingCheckout(null);
          try {
            sessionStorage.removeItem('brige_pending_checkout');
          } catch {
            // Ignore
          }
          setError(
            verifyData.failureReason ||
              verifyData.message ||
              'La transaction a échoué ou a été annulée sur le téléphone.',
          );
          return;
        }

        if (verifyData.verified && verifyData.creditAuthorized) {
          window.clearInterval(timer);
          try {
            const tx = await executeDeposit({
              profile,
              amount: pendingCheckout.amount,
              fee: pendingCheckout.fee,
              providerFee: pendingCheckout.providerFee ?? 0,
              commissionRate: pendingCheckout.commissionRate,
              commissionSource: pendingCheckout.commissionSource,
              currency: pendingCheckout.currency,
              method: pendingCheckout.method,
              providerReference: pendingCheckout.providerReference,
              idempotencyKey: pendingCheckout.idempotencyKey,
              adminTreasuryUid: systemSettings?.adminTreasuryUid,
              systemSettings,
            });
            await authFetch('/api/payments/confirm-credit', {
              method: 'POST',
              body: JSON.stringify({
                providerReference: pendingCheckout.providerReference,
                firestoreTxId: tx.id,
              }),
            });
            setPendingCheckout(null);
            try {
              sessionStorage.removeItem('brige_pending_checkout');
            } catch {
              // Ignore
            }
            setCompletedMode(
              verifyData.mode === 'LIVE' || pendingCheckout.mode === 'LIVE' ? 'LIVE' : 'TEST',
            );
            setCompletedTx(tx);
            setError(null);
          } catch (creditErr) {
            await authFetch('/api/payments/release-credit-lock', {
              method: 'POST',
              body: JSON.stringify({ providerReference: pendingCheckout.providerReference }),
            }).catch(() => {});
            setError(
              creditErr instanceof Error
                ? creditErr.message
                : 'Paiement confirmé mais erreur lors du crédit.',
            );
          }
        }
      } catch {
        // Ignore transient network poll error
      }
    }, 5000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [mode, profile?.uid, pendingCheckout?.providerReference, pendingCheckout?.checkoutUrl]);

  const runP2PExecution = async () => {
    if (!profile || !p2pRecipient) return;
    setLoading(true);
    setError(null);
    setCompletedTx(null);
    try {
      // Request authoritative server FX quote before debiting/crediting wallets
      let authoritativeRate = p2pQuote.exchangeRate;
      let authoritativeTargetAmount = p2pQuote.convertedAmount;
      let authoritativeSource = p2pQuote.rateSource;
      let authoritativeTimestamp = p2pQuote.rateTimestamp;

      try {
        const quoteRes = await authFetch('/api/fx/quote', {
          method: 'POST',
          body: JSON.stringify({
            amount: numericAmount,
            fromCountry: userCountryConfig.code,
            toCountry: p2pRecipient.country || userCountryConfig.code,
            fromCurrency: primaryCurrency,
            toCurrency: p2pTargetCurrency,
            feePercent: 0,
            fixedFee: 0,
          }),
        });
        if (quoteRes.ok) {
          const serverQuote = await quoteRes.json();
          if (typeof serverQuote.exchangeRate === 'number' && serverQuote.exchangeRate > 0) {
            authoritativeRate = serverQuote.exchangeRate;
            authoritativeTargetAmount = serverQuote.convertedAmount;
            authoritativeSource = serverQuote.rateSource || authoritativeSource;
            authoritativeTimestamp = serverQuote.rateTimestamp || authoritativeTimestamp;
          }
        }
      } catch {
        // Fallback to live client-fetched FX quote
      }

      const idempotencyKey = `p2p_${profile.uid}_${p2pRecipient.uid}_${Date.now()}`;
      const tx = await executeP2PTransfer({
        senderProfile: profile,
        recipient: p2pRecipient,
        amount: numericAmount,
        feePercent: 0,
        currency: primaryCurrency,
        exchangeRate: authoritativeRate,
        targetAmount: authoritativeTargetAmount,
        fxSource: authoritativeSource,
        fxRateTimestamp: authoritativeTimestamp,
        methodLabel: `BRIDGE P2P (${p2pRecipient.payCode})`,
        adminTreasuryUid: systemSettings?.adminTreasuryUid,
        idempotencyKey,
      });
      setCompletedMode('LIVE');
      setCompletedTx(tx);
      notifyTelegramEvent({
        type: 'TRANSFER_COMPLETED',
        title: 'Transfert P2P BRIDGE effectué',
        reference: tx.reference,
        amount: numericAmount,
        currency: primaryCurrency,
        method: `P2P (${p2pRecipient.payCode})`,
        status: tx.status,
        recipientUserId: p2pRecipient.uid,
        details: `Vers : ${p2pRecipient.displayName} (${formatMoney(authoritativeTargetAmount, p2pTargetCurrency)} @ ${formatExchangeRate(authoritativeRate)})`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du transfert P2P.');
    } finally {
      setLoading(false);
    }
  };

  const runCorridorTransferExecution = async () => {
    if (!profile) return;
    setLoading(true);
    setError(null);
    setCompletedTx(null);
    setCompletedMode(null);
    try {
      const recipientName = chosenBeneficiary
        ? `${chosenBeneficiary.firstName} ${chosenBeneficiary.lastName} (${chosenBeneficiary.receptionAccount})`
        : recipientManual.trim();
      const recipientAccount = chosenBeneficiary?.receptionAccount || recipientManual.trim();

      // Request authoritative server FX quote for international corridor
      let authoritativeRate = transferCalc.rate;
      let authoritativeNetReceived = transferCalc.netReceived;
      let authoritativeFee = transferCalc.fee;
      let authoritativeSource = transferCalc.rateSource;
      let authoritativeTimestamp = transferCalc.rateTimestamp;

      try {
        const quoteRes = await authFetch('/api/fx/quote', {
          method: 'POST',
          body: JSON.stringify({
            amount: numericAmount,
            fromCountry,
            toCountry: targetCountryObj.code,
            fromCurrency: primaryCurrency,
            toCurrency: targetCountryObj.currencyCode,
            feePercent: matchedCorridor?.percentFee ?? 0,
            fixedFee: matchedCorridor?.fixedFee ?? 0,
          }),
        });
        if (quoteRes.ok) {
          const serverQuote = await quoteRes.json();
          if (typeof serverQuote.exchangeRate === 'number' && serverQuote.exchangeRate > 0) {
            authoritativeRate = serverQuote.exchangeRate;
            authoritativeNetReceived = serverQuote.convertedAmount;
            authoritativeFee = serverQuote.fee ?? authoritativeFee;
            authoritativeSource = serverQuote.rateSource || authoritativeSource;
            authoritativeTimestamp = serverQuote.rateTimestamp || authoritativeTimestamp;
          }
        }
      } catch {
        // Fallback to live client-fetched FX quote
      }

      const usdRateForSource = liveFx.rates[primaryCurrency] || MARKET_FALLBACK_USD_RATES[primaryCurrency] || 600;
      const riskRes = await authFetch('/api/risk/evaluate', {
        method: 'POST',
        body: JSON.stringify({
          amountUsdEquivalent: numericAmount / usdRateForSource,
          kycLevel: profile.kycLevel,
          operationType: 'TRANSFER',
        }),
      });
      const riskData = await riskRes.json();

      const idempotencyKey = `trf_${profile.uid}_${Date.now()}`;
      let providerReference: string | undefined;
      let opMode: 'LIVE' | 'TEST' = 'TEST';

      if (!riskData.requiresManualReview) {
        const payRes = await authFetch('/api/payments/payout', {
          method: 'POST',
          body: JSON.stringify({
            provider,
            reference: `TRF-${Date.now()}`,
            idempotencyKey,
            amount: authoritativeNetReceived,
            currency: targetCountryObj.currencyCode,
            recipientAccount,
            recipientName,
            channel: method,
            country: destCountry,
          }),
        });
        const payData = await payRes.json();
        if (!payRes.ok) {
          throw new Error(payData.error || 'Échec de l’envoi auprès du prestataire.');
        }
        providerReference = payData.providerReference;
        opMode = payData.mode === 'LIVE' ? 'LIVE' : 'TEST';
      }

      const tx = await executeTransfer({
        profile,
        amount: numericAmount,
        fee: 0,
        providerFee: authoritativeFee,
        currency: primaryCurrency,
        targetAmount: authoritativeNetReceived,
        targetCurrency: targetCountryObj.currencyCode,
        exchangeRate: authoritativeRate,
        fxSource: authoritativeSource,
        fxRateTimestamp: authoritativeTimestamp,
        recipientName,
        countryTo: destCountry,
        method,
        providerReference,
        riskScore: riskData.score ?? 10,
        idempotencyKey,
      });
      setCompletedMode(opMode);
      setCompletedTx(tx);
      notifyTelegramEvent({
        type: 'TRANSFER_COMPLETED',
        title: 'Transfert international effectué',
        reference: tx.reference,
        amount: numericAmount,
        currency: primaryCurrency,
        method,
        country: destCountry,
        status: tx.status,
        details: `Bénéficiaire : ${recipientName} (${formatMoney(authoritativeNetReceived, targetCountryObj.currencyCode)} @ ${formatExchangeRate(authoritativeRate)})`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du transfert.');
    } finally {
      setLoading(false);
    }
  };

  const handleTransferSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (isSendBlocked) {
      setError(
        profile?.balanceFrozen
          ? 'Votre solde est actuellement gelé par l’administration.'
          : 'Votre compte est suspendu : les envois sont désactivés.',
      );
      return;
    }
    if (numericAmount <= 0) {
      setError('Veuillez saisir un montant supérieur à zéro.');
      return;
    }

    if (sendTab === 'p2p') {
      if (!p2pRecipient) {
        setError('Veuillez sélectionner ou scanner un utilisateur BRIDGE destinataire.');
        return;
      }
      if ((wallet?.availableBalance || 0) < numericAmount + p2pFee) {
        setError('Solde disponible insuffisant pour couvrir le transfert BRIDGE et les frais.');
        return;
      }
      setPendingAction(() => runP2PExecution);
      setOtpOpen(true);
      return;
    }

    if (!chosenBeneficiary && recipientManual.trim().length < 3) {
      setError('Sélectionnez un bénéficiaire ou renseignez un destinataire.');
      return;
    }
    if ((wallet?.availableBalance || 0) < numericAmount + transferCalc.fee) {
      setError('Solde disponible insuffisant pour couvrir le transfert et les frais.');
      return;
    }
    setPendingAction(() => runCorridorTransferExecution);
    setOtpOpen(true);
  };

  const isValidCameroonMobileInput = (raw: string): boolean => {
    let digits = raw.replace(/[^\d]/g, '');
    if (digits.startsWith('00') && digits.length > 4) digits = digits.slice(2);
    if (digits.startsWith('237') && digits.length === 12) {
      digits = digits.slice(3);
    }
    return /^6[256789]\d{7}$/.test(digits);
  };

  const clearPendingPayout = () => {
    setPendingPayout(null);
    try {
      sessionStorage.removeItem('brige_pending_payout');
    } catch {
      // Ignore storage error
    }
  };

  const savePendingPayout = (record: NonNullable<typeof pendingPayout>) => {
    setPendingPayout(record);
    try {
      sessionStorage.setItem('brige_pending_payout', JSON.stringify(record));
    } catch {
      // Ignore storage error
    }
  };

  const handleVerifyPendingPayout = async (silent = false) => {
    if (!profile || !pendingPayout || payoutChecking) return;
    setPayoutChecking(true);
    if (!silent) setError(null);
    let lockClaimed = false;
    try {
      const res = await authFetch('/api/payments/payout/verify', {
        method: 'POST',
        body: JSON.stringify({
          provider: 'bridgepay',
          providerReference: pendingPayout.providerReference,
          claimSettlement: true,
        }),
      });
      const verifyData = await res.json();
      if (!res.ok) {
        throw new Error(verifyData.error || 'Vérification du transfert indisponible.');
      }

      if (verifyData.alreadySettled) {
        const settledMatch = transactions.find(
          (t) =>
            t.id === pendingPayout.txId ||
            (t.providerReference && t.providerReference === pendingPayout.providerReference),
        );
        const verifiedMode =
          verifyData.mode === 'LIVE' || pendingPayout.mode === 'LIVE' ? 'LIVE' : 'TEST';
        clearPendingPayout();
        if (settledMatch?.status === 'FAILED' || verifyData.status === 'FAILED') {
          const reason = String(
            verifyData.failureReason || verifyData.message || 'Transfert rejeté par le réseau Mobile Money',
          );
          setFailedWithdrawal({
            reference: pendingPayout.reference,
            amount: pendingPayout.amount,
            currency: pendingPayout.currency,
            reason,
          });
          setError(`Retrait échoué : ${reason}. Le montant réservé a été recrédité sur votre solde disponible.`);
        } else if (settledMatch) {
          setFailedWithdrawal(null);
          setError(null);
          setCompletedMode(verifiedMode);
          setCompletedTx(settledMatch);
        } else {
          setFailedWithdrawal(null);
          setError(null);
          setInfoNotice(
            `Retrait ${pendingPayout.reference} confirmé et transféré automatiquement (${formatMoney(pendingPayout.netAmount, pendingPayout.currency)} net).`,
          );
        }
        return;
      }

      if (verifyData.status === 'COMPLETED' && verifyData.verified && verifyData.settlementAuthorized) {
        lockClaimed = true;
        const settledTx = await finalizeWithdrawalSuccess({
          profile,
          systemSettings,
          txId: pendingPayout.txId,
          providerReference: pendingPayout.providerReference,
        });
        await authFetch('/api/payments/payout/confirm-settlement', {
          method: 'POST',
          body: JSON.stringify({
            providerReference: pendingPayout.providerReference,
            outcome: 'COMPLETED',
            firestoreTxId: settledTx.id,
          }),
        });
        clearPendingPayout();
        setFailedWithdrawal(null);
        setCompletedMode(
          verifyData.mode === 'LIVE' || pendingPayout.mode === 'LIVE' ? 'LIVE' : 'TEST',
        );
        setCompletedTx(settledTx);
        return;
      }

      if (verifyData.status === 'FAILED' && verifyData.settlementAuthorized) {
        lockClaimed = true;
        const reason =
          String(verifyData.failureReason || verifyData.message || 'Transfert rejeté par le réseau Mobile Money');
        await releaseFailedWithdrawal({
          profile,
          txId: pendingPayout.txId,
          failureReason: reason,
          providerReference: pendingPayout.providerReference,
        });
        await authFetch('/api/payments/payout/confirm-settlement', {
          method: 'POST',
          body: JSON.stringify({
            providerReference: pendingPayout.providerReference,
            outcome: 'FAILED',
            firestoreTxId: pendingPayout.txId,
          }),
        });
        clearPendingPayout();
        setFailedWithdrawal({
          reference: pendingPayout.reference,
          amount: pendingPayout.amount,
          currency: pendingPayout.currency,
          reason,
        });
        setError(`Retrait échoué : ${reason}. Le montant réservé a été recrédité sur votre solde disponible.`);
        return;
      }

      if (!silent && verifyData.message) {
        setError(null);
      }
    } catch (err) {
      if (lockClaimed && pendingPayout) {
        await authFetch('/api/payments/payout/release-settlement-lock', {
          method: 'POST',
          body: JSON.stringify({ providerReference: pendingPayout.providerReference }),
        }).catch(() => {});
      }
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Impossible d’actualiser le statut du retrait.');
      }
    } finally {
      setPayoutChecking(false);
    }
  };

  useEffect(() => {
    if (mode !== 'withdraw' || !profile || !pendingPayout) return;
    let attempts = 0;
    const maxAttempts = 15;
    const timer = window.setInterval(() => {
      attempts += 1;
      if (attempts > maxAttempts) {
        window.clearInterval(timer);
        return;
      }
      void handleVerifyPendingPayout(true);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [mode, profile?.uid, pendingPayout?.providerReference]);

  const runWithdrawExecution = async () => {
    if (!profile) return;
    setLoading(true);
    setError(null);
    setInfoNotice(null);
    setCompletedTx(null);
    setFailedWithdrawal(null);

    const targetAccount = (chosenBeneficiary?.receptionAccount || phoneInput).trim();
    const selectedMethodDef = withdrawalMethods.find((m) => m.id === method);
    const operatorLabel = selectedMethodDef?.label || method;
    const recipientName = chosenBeneficiary
      ? `${chosenBeneficiary.firstName} ${chosenBeneficiary.lastName} (${chosenBeneficiary.receptionAccount})`
      : `${profile.firstName} ${profile.lastName} (${targetAccount})`;
    const merchantReference = generateReference('WDR');
    const idempotencyKey = `wdr_${profile.uid}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    let reservedTx: TransactionRecord | null = null;
    try {
      const usdRateForWithdraw = liveFx.rates[primaryCurrency] || MARKET_FALLBACK_USD_RATES[primaryCurrency] || 600;
      const riskRes = await authFetch('/api/risk/evaluate', {
        method: 'POST',
        body: JSON.stringify({
          amountUsdEquivalent: numericAmount / usdRateForWithdraw,
          kycLevel: profile.kycLevel,
          operationType: 'WITHDRAWAL',
        }),
      });
      const riskData = await riskRes.json();
      const requiresManualReview = Boolean(riskData?.requiresManualReview);

      // Step 1: Reserve balance immediately (availableBalance -> pendingBalance) to prevent double-spend
      reservedTx = await reserveWithdrawal({
        profile,
        systemSettings,
        amount: numericAmount,
        fee: withdrawCalc.fee,
        providerFee: withdrawCalc.providerFee,
        commissionRate: withdrawCalc.feePercent,
        commissionSource: withdrawCalc.source,
        adminTreasuryUid: systemSettings?.adminTreasuryUid,
        currency: primaryCurrency,
        recipientName,
        method: operatorLabel,
        reference: merchantReference,
        riskScore: riskData?.score ?? 15,
        requiresManualReview,
        idempotencyKey,
      });

      if (requiresManualReview) {
        setCompletedMode('TEST');
        setCompletedTx(reservedTx);
        return;
      }

      // Step 2: Execute automated Mobile Money payout on BRIDGE server
      const payRes = await authFetch('/api/payments/payout', {
        method: 'POST',
        body: JSON.stringify({
          provider: 'bridgepay',
          reference: merchantReference,
          idempotencyKey,
          amount: withdrawCalc.netPayout,
          requestedAmount: numericAmount,
          firestoreTxId: reservedTx.id,
          currency: primaryCurrency,
          recipientAccount: targetAccount,
          recipientName,
          channel: method,
          country: profile.country || 'CM',
        }),
      });
      const payData = await payRes.json();
      if (!payRes.ok) {
        throw new Error(payData.error || 'Le transfert Mobile Money n’a pas pu être initié.');
      }

      const providerRef = String(payData.providerReference || merchantReference);
      const opMode: 'LIVE' | 'TEST' = payData.mode === 'LIVE' ? 'LIVE' : 'TEST';

      if (payData.status === 'COMPLETED') {
        let lockClaimed = false;
        try {
          const verifyRes = await authFetch('/api/payments/payout/verify', {
            method: 'POST',
            body: JSON.stringify({
              provider: 'bridgepay',
              providerReference: providerRef,
              claimSettlement: true,
            }),
          });
          const verifyData = await verifyRes.json();

          if (verifyRes.ok && verifyData.alreadySettled) {
            if (verifyData.status === 'FAILED') {
              throw new Error(String(verifyData.failureReason || verifyData.message || 'Transfert refusé'));
            }
            setCompletedMode(opMode);
            setCompletedTx({
              ...reservedTx,
              status: 'COMPLETED',
              providerReference: providerRef,
              updatedAt: new Date().toISOString(),
            });
            return;
          }

          if (verifyRes.ok && verifyData.verified && verifyData.settlementAuthorized) {
            lockClaimed = true;
            const settledTx = await finalizeWithdrawalSuccess({
              profile,
              systemSettings,
              txId: reservedTx.id,
              providerReference: providerRef,
            });
            await authFetch('/api/payments/payout/confirm-settlement', {
              method: 'POST',
              body: JSON.stringify({
                providerReference: providerRef,
                outcome: 'COMPLETED',
                firestoreTxId: settledTx.id,
              }),
            });
            setCompletedMode(opMode);
            setCompletedTx(settledTx);
            return;
          }

          if (verifyRes.ok && verifyData.status === 'FAILED' && verifyData.settlementAuthorized) {
            lockClaimed = true;
            const failReason = String(verifyData.failureReason || verifyData.message || 'Transfert refusé');
            await releaseFailedWithdrawal({
              profile,
              txId: reservedTx.id,
              failureReason: failReason,
              providerReference: providerRef,
            });
            await authFetch('/api/payments/payout/confirm-settlement', {
              method: 'POST',
              body: JSON.stringify({
                providerReference: providerRef,
                outcome: 'FAILED',
                firestoreTxId: reservedTx.id,
              }),
            });
            throw new Error(failReason);
          }
        } catch (verifyErr) {
          if (lockClaimed) {
            await authFetch('/api/payments/payout/release-settlement-lock', {
              method: 'POST',
              body: JSON.stringify({ providerReference: providerRef }),
            }).catch(() => {});
          }
          if (verifyErr instanceof Error && verifyErr.message) {
            throw verifyErr;
          }
        }
      }

      // Async transfer in progress -> track inside BRIDGE without external redirection
      savePendingPayout({
        txId: reservedTx.id,
        reference: reservedTx.reference,
        providerReference: providerRef,
        provider: 'bridgepay',
        mode: opMode,
        amount: reservedTx.amount,
        netAmount: reservedTx.netAmount,
        fee: reservedTx.fee,
        currency: reservedTx.currency,
        methodLabel: operatorLabel,
        recipientAccount: targetAccount,
        createdAt: reservedTx.createdAt,
      });
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Erreur lors du décaissement Mobile Money.';
      if (reservedTx) {
        try {
          await releaseFailedWithdrawal({
            profile,
            txId: reservedTx.id,
            failureReason: reason,
          });
          setFailedWithdrawal({
            reference: reservedTx.reference,
            amount: reservedTx.amount,
            currency: reservedTx.currency,
            reason,
          });
        } catch {
          // Keep user notified even if secondary release fails
        }
      }
      setError(reason);
    } finally {
      setLoading(false);
    }
  };

  const handleWithdrawSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoNotice(null);
    setFailedWithdrawal(null);
    if (isGlobalWithdrawBlocked) {
      setError(globalWithdrawBlockedMessage);
      return;
    }
    if (isAccountWithdrawBlocked) {
      setError(
        profile?.balanceFrozen
          ? 'Votre solde est gelé : aucun retrait possible jusqu’au dégel.'
          : profile?.withdrawalsDisabled
            ? 'Les retraits sont désactivés sur ce compte par l’administration.'
            : 'Votre compte est suspendu.',
      );
      return;
    }
    if (isKycWithdrawLimitReached) {
      setError(
        'Limite atteinte : sans vérification KYC confirmée, vous avez droit à un maximum de 2 retraits. Veuillez valider votre KYC.',
      );
      return;
    }
    const minCheck = validateMinimumFcfaAmount(
      numericAmount,
      primaryCurrency,
      'WITHDRAWAL',
      systemSettings,
    );
    if (!minCheck.valid) {
      setError(minCheck.error || `Le montant minimum de retrait est de ${formatMoney(minWithdrawalAmount, primaryCurrency)}.`);
      return;
    }
    if (numericAmount < minWithdrawalAmount) {
      setError(`Le montant minimum de retrait pour ${userCountryConfig.name} est de ${formatMoney(minWithdrawalAmount, primaryCurrency)}.`);
      return;
    }
    if (userCountryConfig.maxWithdrawal && numericAmount > userCountryConfig.maxWithdrawal) {
      setError(`Le montant maximum par retrait pour ${userCountryConfig.name} est de ${formatMoney(userCountryConfig.maxWithdrawal, primaryCurrency)}.`);
      return;
    }
    if ((wallet?.availableBalance || 0) < numericAmount) {
      setError('Solde disponible insuffisant pour effectuer ce retrait.');
      return;
    }
    if (!withdrawalMethods.some((m) => m.id === method)) {
      setError(`Méthode de retrait non disponible pour ${userCountryConfig.name}.`);
      return;
    }
    const targetAccount = (chosenBeneficiary?.receptionAccount || phoneInput).trim();
    if (method === 'BANK_TRANSFER') {
      if (targetAccount.length < 6) {
        setError('Veuillez renseigner un numéro de compte bancaire / IBAN valide.');
        return;
      }
    } else if (userCountryConfig.code === 'CM') {
      if (!isValidCameroonMobileInput(targetAccount)) {
        setError(
          'Veuillez renseigner un numéro Mobile Money Cameroun valide (+237 65x, 66x, 67x, 68x, 69x ou 62x).',
        );
        return;
      }
    } else {
      const normalized = normalizeInternationalPhone(targetAccount, userCountryConfig.code);
      if (!isValidInternationalPhone(normalized, userCountryConfig.code)) {
        setError(
          `Veuillez renseigner un numéro valide pour ${userCountryConfig.name} (${userCountryConfig.dialCode}).`,
        );
        return;
      }
    }
    setPendingAction(() => runWithdrawExecution);
    setOtpOpen(true);
  };

  const depositFeeRuleBadge =
    depositCalc.source === 'USER_CUSTOM'
      ? 'Tarif personnalisé'
      : depositCalc.source === 'USER_DISABLED'
        ? 'Exonéré'
        : depositCalc.source === 'METHOD'
          ? 'Règle canal'
          : depositCalc.feeEnabled
            ? 'Tarif BRIDGE'
            : 'Désactivés';

  const withdrawCommissionBadge =
    withdrawCalc.source === 'USER_CUSTOM'
      ? 'Taux personnalisé'
      : withdrawCalc.source === 'USER_DISABLED'
        ? 'Exonéré'
        : withdrawCalc.commissionEnabled
          ? 'Commission BRIDGE'
          : 'Désactivée';

  const headerMeta =
    mode === 'deposit'
      ? {
          icon: ArrowDownLeft,
          title: 'Déposer des fonds',
          subtitle: `${userCountryConfig.name} (${primaryCurrency}) · Crédit automatique instantané · Minimum ${formatMoney(minDepositAmount, currency)}`,
          cumulLabel: 'Total déposé',
          cumulValue: formatMoney(wallet?.totalDeposited || 0, primaryCurrency),
          estLabel: 'Frais BRIDGE',
          estValue: depositCalc.feeEnabled
            ? formatMoney(depositCalc.bridgeFee, currency)
            : formatMoney(0, currency),
          estSub: depositCalc.feeEnabled
            ? `${depositCalc.feeMode === 'FIXED' ? `Fixe ${formatMoney(depositCalc.feeFixed, currency)}` : `${depositCalc.feePercent}%`} (${depositFeeRuleBadge}) · Crédité : ${formatMoney(depositCalc.netCreditedToWallet, currency)}`
            : depositCalc.debtDeducted > 0
              ? `Aucun frais BRIDGE · Dette : -${formatMoney(depositCalc.debtDeducted, currency)}`
              : `Aucun frais BRIDGE · Crédité : ${formatMoney(depositCalc.netCreditedToWallet, currency)}`,
        }
      : mode === 'send-money'
        ? {
            icon: Send,
            title: 'Envoyer de l’argent',
            subtitle:
              'Transferts instantanés multi-devises entre utilisateurs BRIDGE et corridors internationaux avec taux réel transparent.',
            cumulLabel: 'Total envoyé',
            cumulValue: formatMoney(wallet?.totalSent || 0, primaryCurrency),
            estLabel: sendTab === 'p2p' ? 'Montant exact reçu' : 'Montant exact reçu',
            estValue:
              sendTab === 'p2p'
                ? formatMoney(p2pNetReceived, p2pTargetCurrency)
                : formatMoney(transferCalc.netReceived, targetCountryObj.currencyCode),
            estSub:
              sendTab === 'p2p'
                ? `Taux : 1 ${primaryCurrency} = ${formatExchangeRate(p2pRate)} ${p2pTargetCurrency} · Frais offerts`
                : `Taux : 1 ${primaryCurrency} = ${formatExchangeRate(transferCalc.rate)} ${targetCountryObj.currencyCode} · Frais offerts`,
          }
        : {
            icon: ArrowUpRight,
            title: 'Retirer des fonds',
            subtitle: `${userCountryConfig.name} (${primaryCurrency}) · Retrait automatisé · Minimum ${formatMoney(minWithdrawalAmount, primaryCurrency)}${
              withdrawCalc.commissionEnabled ? ` · Commission BRIDGE ${withdrawCalc.feePercent}%` : ''
            }`,
            cumulLabel: 'Total retiré',
            cumulValue: formatMoney(wallet?.totalWithdrawn || 0, primaryCurrency),
            estLabel: 'Montant net envoyé',
            estValue: formatMoney(withdrawCalc.netPayout, primaryCurrency),
            estSub: withdrawCalc.commissionEnabled
              ? `Commission BRIDGE : -${formatMoney(withdrawCalc.fee, primaryCurrency)} (${withdrawCalc.feePercent}%)`
              : `Commission BRIDGE : ${formatMoney(0, primaryCurrency)} (${withdrawCommissionBadge})`,
          };

  const remainingAfterOp =
    mode === 'deposit'
      ? (wallet?.availableBalance || 0) + depositCalc.netCreditedToWallet
      : mode === 'send-money'
        ? Math.max(0, (wallet?.availableBalance || 0) - numericAmount)
        : Math.max(0, (wallet?.availableBalance || 0) - numericAmount);

  return (
    <div className="space-y-5">
      <DashboardPageHeader
        icon={headerMeta.icon}
        title={headerMeta.title}
        subtitle={`${headerMeta.subtitle} · Solde disponible : ${formatMoney(wallet?.availableBalance || 0, primaryCurrency)}`}
        actions={
          <button
            type="button"
            onClick={() => onNavigate('/app/transactions')}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#1B2F52] bg-white dark:bg-[#0D1A30] night:bg-[#081226] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] rounded-[12px] hover:bg-[#F4F7FB] dark:hover:bg-slate-800 night:hover:bg-[#0E1C38] cursor-pointer"
          >
            <ListOrdered className="w-4 h-4" />
            <span>Historique</span>
          </button>
        }
      />

      {mode === 'withdraw' && isGlobalWithdrawBlocked && (
        <div
          role="alert"
          className="bg-red-600 text-white rounded-[24px] p-5 shadow-sm flex items-center gap-3.5"
        >
          <ShieldAlert className="w-6 h-6 shrink-0" />
          <div>
            <p className="font-display text-sm sm:text-base font-semibold tracking-tight">
              {globalWithdrawBlockedMessage}
            </p>
            <p className="text-xs text-red-100 mt-0.5">
              L’administration a temporairement suspendu les demandes de retrait pour tous les comptes.
            </p>
          </div>
        </div>
      )}

      {mode === 'withdraw' && !isGlobalWithdrawBlocked && isAccountWithdrawBlocked && (
        <div
          role="alert"
          className="bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-900/60 text-red-900 dark:text-red-200 rounded-2xl p-4 flex items-start gap-3 text-xs"
        >
          <ShieldAlert className="w-5 h-5 text-red-700 dark:text-red-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Retraits bloqués sur votre compte</p>
            <p className="mt-0.5">
              {profile?.balanceFrozen
                ? 'Votre solde est actuellement gelé par l’administration. Vous ne pouvez pas effectuer de retrait jusqu’au dégel.'
                : profile?.withdrawalsDisabled
                  ? 'Les retraits ont été désactivés spécifiquement sur votre compte par un administrateur.'
                  : 'Votre compte est suspendu.'}
            </p>
          </div>
        </div>
      )}

      {mode === 'withdraw' && !isGlobalWithdrawBlocked && !isAccountWithdrawBlocked && kycWithdrawStatus.requiresKycVerification && (
        <div
          role={isKycWithdrawLimitReached ? 'alert' : undefined}
          className={`rounded-2xl p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
            isKycWithdrawLimitReached
              ? 'bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-900/60 text-red-900 dark:text-red-200'
              : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900/60 text-amber-900 dark:text-amber-200'
          }`}
        >
          <div className="flex items-start gap-3">
            <ShieldAlert
              className={`w-5 h-5 shrink-0 mt-0.5 ${
                isKycWithdrawLimitReached
                  ? 'text-red-700 dark:text-red-400'
                  : 'text-amber-700 dark:text-amber-400'
              }`}
            />
            <div>
              <p className="font-bold">
                {isKycWithdrawLimitReached
                  ? 'Limite de 2 retraits atteinte — Vérification KYC requise'
                  : `Retraits sans vérification KYC confirmée : ${kycWithdrawStatus.used} / 2 utilisé(s) (${kycWithdrawStatus.remaining} restant)`}
              </p>
              <p className="mt-0.5">
                {isKycWithdrawLimitReached
                  ? 'Vous avez utilisé vos 2 retraits autorisés avant confirmation de votre identité. Soumettez vos documents KYC (ou attendez leur validation) pour débloquer les retraits.'
                  : 'Tant que votre dossier KYC n’est pas confirmé par l’administration, votre compte est limité à 2 retraits au total.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/app/kyc')}
            className={`px-4 py-2 text-xs font-bold rounded-xl shrink-0 cursor-pointer ${
              isKycWithdrawLimitReached
                ? 'bg-red-600 hover:bg-red-700 text-white'
                : 'bg-[#061224] dark:bg-[#1565FF] hover:bg-[#1565FF] text-white'
            }`}
          >
            {profile?.kycStatus === 'PENDING' ? 'Suivre mon KYC' : 'Vérifier mon KYC'}
          </button>
        </div>
      )}

      {mode === 'send-money' && isSendBlocked && (
        <div
          role="alert"
          className="bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-900/60 text-red-900 dark:text-red-200 rounded-2xl p-4 flex items-start gap-3 text-xs"
        >
          <ShieldAlert className="w-5 h-5 text-red-700 dark:text-red-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Transferts temporairement bloqués</p>
            <p className="mt-0.5">
              {profile?.balanceFrozen
                ? 'Votre solde est actuellement gelé par l’administration.'
                : 'Votre compte est suspendu.'}
            </p>
          </div>
        </div>
      )}

      {mode === 'deposit' && openDebtsTotal > 0 && (
        <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-2xl p-3.5 text-xs text-red-900 dark:text-red-200 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">
              Coupure automatique de dette ({formatMoney(openDebtsTotal, primaryCurrency)}) :
            </span>{' '}
            lors de votre dépôt (frais pris en charge par BRIDGE), le système prélèvera automatiquement votre dette et l’enverra sur le compte administrateur BRIDGE.
          </div>
        </div>
      )}

      {mode === 'deposit' && pendingCheckout && (() => {
        const isLiveCheckout = pendingCheckout.mode === 'LIVE';
        const isDirectPush = !pendingCheckout.checkoutUrl;
        const cancelPending = () => {
          setPendingCheckout(null);
          try {
            sessionStorage.removeItem('brige_pending_checkout');
          } catch {
            // Ignore
          }
        };
        return (
          <div className="bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/60 rounded-2xl p-5 space-y-4 bridge-fade-up">
            <PaymentProgressSteps
              activeStep={2}
              labels={['Initialisation', 'Validation téléphone', 'Crédit automatique']}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#1565FF] bridge-pulse-soft" />
                <h2 className="font-display font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                  {isDirectPush
                    ? 'Validation Mobile Money en cours'
                    : 'Session de paiement BRIDGE PAY prête'}
                </h2>
              </div>
              <span className="text-[11px] font-mono font-semibold text-blue-800 dark:text-blue-300">
                Réf : {pendingCheckout.providerReference}
              </span>
            </div>
            <p className="text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
              {isDirectPush ? (
                <>
                  Une demande de dépôt {isLiveCheckout ? 'sécurisée' : 'en environnement de test'} de{' '}
                  <span className="font-mono font-bold">
                    {formatMoney(pendingCheckout.amount, pendingCheckout.currency)}
                  </span>{' '}
                  a été envoyée au numéro{' '}
                  <span className="font-mono font-bold">{pendingCheckout.phone || 'indiqué'}</span>.
                  Validez avec votre code PIN Mobile Money : le crédit s’effectue automatiquement dès confirmation serveur BRIDGE.
                </>
              ) : (
                <>
                  Finalisez le règlement {isLiveCheckout ? 'sécurisé' : 'de test'} de{' '}
                  <span className="font-mono font-bold">
                    {formatMoney(pendingCheckout.amount, pendingCheckout.currency)}
                  </span>
                  , puis cliquez sur « Vérifier et créditer ». Aucun crédit n’est appliqué sans confirmation serveur authentifiée.
                </>
              )}
            </p>
            {pendingCheckout.instructions && (
              <p className="text-xs font-mono bg-white/80 dark:bg-slate-900/70 border border-blue-200 dark:border-blue-800 rounded-xl px-3 py-2 text-[#061224] dark:text-blue-200">
                {pendingCheckout.instructions}
              </p>
            )}
            {isDirectPush && (
              <p className="text-[11px] text-blue-900/80 dark:text-blue-200/80">
                Si la fenêtre ne s’affiche pas automatiquement :{' '}
                {pendingCheckout.method === 'MTN_MOMO'
                  ? 'composez *126# sur le téléphone pour approuver la demande MTN MoMo.'
                  : pendingCheckout.method === 'ORANGE_MONEY'
                    ? 'composez #150*50# ou ouvrez l’application Orange Money pour valider.'
                    : 'vérifiez les notifications Mobile Money sur le téléphone.'}
              </p>
            )}
            {infoNotice && (
              <p className="text-[11px] font-medium text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-xl px-3 py-2">
                {infoNotice}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-3">
              {pendingCheckout.checkoutUrl && (
                <a
                  href={pendingCheckout.checkoutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 text-xs font-bold bg-[#1565FF] text-white rounded-full shadow-[0_6px_16px_rgba(21,101,255,0.22)] hover:bg-[#061224] dark:hover:bg-blue-500 transition-colors"
                >
                  Ouvrir le paiement sécurisé
                </a>
              )}
              <button
                type="button"
                onClick={handleVerifyPendingCheckout}
                disabled={loading}
                className="px-4 py-2 text-xs font-bold bg-emerald-700 text-white rounded-xl hover:bg-emerald-800 transition-colors cursor-pointer disabled:opacity-50"
              >
                {loading ? 'Vérification serveur BRIDGE...' : 'Vérifier et créditer'}
              </button>
              <button
                type="button"
                onClick={cancelPending}
                disabled={loading}
                className="px-3 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-xl hover:bg-white/60 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
              >
                Fermer
              </button>
            </div>
          </div>
        );
      })()}

      {mode === 'withdraw' && pendingPayout && (
        <div className="bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/60 rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Clock className="w-5 h-5 text-[#1565FF] dark:text-blue-400 shrink-0" />
              <h2 className="font-display font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                Traitement du retrait BRIDGE en cours
              </h2>
            </div>
            <span className="text-[11px] font-mono font-semibold text-blue-800 dark:text-blue-300">
              Réf : {pendingPayout.reference}
            </span>
          </div>
          <p className="text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
            Transfert de{' '}
            <span className="font-mono font-bold tabular-nums">
              {formatMoney(pendingPayout.netAmount, pendingPayout.currency)}
            </span>{' '}
            vers <span className="font-semibold">{pendingPayout.methodLabel}</span> (
            <span className="font-mono">{pendingPayout.recipientAccount}</span>). Votre montant total de{' '}
            <span className="font-mono font-semibold tabular-nums">
              {formatMoney(pendingPayout.amount, pendingPayout.currency)}
            </span>{' '}
            est sécurisé en attente de confirmation définitive ; en cas d’échec, il sera automatiquement recrédité.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => handleVerifyPendingPayout(false)}
              disabled={payoutChecking}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold bg-[#1565FF] text-white rounded-full shadow-[0_6px_16px_rgba(21,101,255,0.22)] hover:bg-[#061224] dark:hover:bg-blue-500 transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${payoutChecking ? 'animate-spin' : ''}`} />
              <span>{payoutChecking ? 'Vérification en cours...' : 'Actualiser le statut'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate(`/app/transactions/${pendingPayout.txId}`)}
              className="px-3.5 py-2 text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#061224] dark:text-slate-100 rounded-xl cursor-pointer"
            >
              Voir l’opération
            </button>
          </div>
        </div>
      )}

      {mode === 'withdraw' && failedWithdrawal && (
        <div
          role="alert"
          className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-2xl p-5 flex items-start gap-3 text-xs text-red-900 dark:text-red-200"
        >
          <ShieldAlert className="w-5 h-5 text-red-700 dark:text-red-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold text-sm">
              Retrait non abouti ({failedWithdrawal.reference}) — Fonds libérés
            </p>
            <p>
              Motif : {failedWithdrawal.reason}. Le montant réservé de{' '}
              <span className="font-mono font-bold tabular-nums">
                {formatMoney(failedWithdrawal.amount, failedWithdrawal.currency)}
              </span>{' '}
              a été automatiquement recrédité sur votre solde disponible BRIDGE.
            </p>
          </div>
        </div>
      )}

      {completedTx && (
        <div className="space-y-3 bridge-fade-up">
          <PaymentStatusBanner
            status={completedTx.status === 'PENDING' ? 'PENDING' : 'COMPLETED'}
            reference={completedTx.reference}
            title={
              completedTx.status === 'PENDING'
                ? 'Demande enregistrée (validation manuelle requise)'
                : completedTx.type === 'WITHDRAWAL'
                  ? 'Retrait confirmé et transféré vers votre Mobile Money'
                  : completedMode === 'LIVE'
                    ? 'Opération validée et créditée par BRIDGE'
                    : 'Opération validée en environnement de test'
            }
            message={`Montant : ${formatMoney(completedTx.amount, completedTx.currency)}${
              completedTx.type === 'WITHDRAWAL' && completedTx.status === 'COMPLETED'
                ? ` · Net versé : ${formatMoney(completedTx.netAmount, completedTx.currency)}`
                : ''
            }${
              (completedTx.debtDeducted || 0) > 0
                ? ` · Dette déduite : -${formatMoney(completedTx.debtDeducted || 0, completedTx.currency)}`
                : ''
            }`}
          />
          <div className="flex flex-wrap items-center gap-2 justify-end">
            <button
              type="button"
              onClick={() => downloadTransactionReceiptPdf(completedTx)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#061224] dark:bg-[#1565FF] text-white rounded-full shadow-[0_6px_16px_rgba(21,101,255,0.22)] cursor-pointer"
            >
              <FileDown className="w-4 h-4" />
              Reçu PDF
            </button>
            <button
              type="button"
              onClick={() => onNavigate(`/app/transactions/${completedTx.id}`)}
              className="px-3.5 py-2 text-xs font-semibold border border-slate-300 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-800 night:bg-[#0E1C38] text-[#061224] dark:text-slate-100 rounded-xl cursor-pointer"
            >
              Détails
            </button>
          </div>
        </div>
      )}

      {infoNotice && !pendingCheckout && !completedTx && (
        <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 rounded-2xl p-4 flex items-start gap-3 text-xs text-emerald-900 dark:text-emerald-200 bridge-fade-up">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          <p className="font-semibold">{infoNotice}</p>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7">
          {mode === 'deposit' && (
            <DashboardPanelCard
              title="Paramètres du dépôt"
              subtitle={`Pays : ${userCountryConfig.name} · Crédit automatique dès confirmation · Min. ${formatMoney(minDepositAmount, currency)}`}
            >
              <form onSubmit={handleDepositSubmit} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                        Montant
                      </label>
                      <span className="text-[11px] font-semibold text-[#1565FF] dark:text-blue-400">
                        Min. {formatMoney(minDepositAmount, currency)}
                      </span>
                    </div>
                    <input
                      type="number"
                      min={minDepositAmount}
                      required
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-slate-50/50 dark:bg-slate-950 night:bg-[#050C1B] focus:bg-white dark:focus:bg-slate-900 focus:border-[#1565FF] focus:outline-none"
                    />
                    {numericAmount > 0 && numericAmount < minDepositAmount && (
                      <p className="mt-1 text-[11px] font-semibold text-red-600 dark:text-red-400">
                        Le montant minimum de dépôt est de {formatMoney(minDepositAmount, currency)}.
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                      Devise ({userCountryConfig.name})
                    </label>
                    <select
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-slate-50/50 dark:bg-slate-950 night:bg-[#050C1B] focus:bg-white dark:focus:bg-slate-900 focus:border-[#1565FF] focus:outline-none"
                    >
                      {allowedDepositCurrencies.map((code) => {
                        const meta = CURRENCY_METADATA[code] || getCurrencyMeta(code);
                        return (
                          <option key={code} value={code}>
                            {code} — {meta.name}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                    Méthode de dépôt disponible ({userCountryConfig.name})
                  </label>
                  <select
                    value={method}
                    onChange={(e) => setMethod(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-slate-50/50 dark:bg-slate-950 night:bg-[#050C1B] focus:bg-white dark:focus:bg-slate-900 focus:border-[#1565FF] focus:outline-none"
                  >
                    {depositMethods.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                    Numéro Mobile Money ({userCountryConfig.name}) ou référence émetteur
                  </label>
                  <input
                    type="tel"
                    required
                    placeholder={`Ex: ${userCountryConfig.dialCode}XXXXXXXX`}
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-slate-50/50 dark:bg-slate-950 night:bg-[#050C1B] focus:bg-white dark:focus:bg-slate-900 focus:border-[#1565FF] focus:outline-none"
                  />
                  {userCountryConfig.code === 'CM' && (() => {
                    const digits = phoneInput.replace(/[^\d]/g, '').replace(/^237/, '');
                    if (digits.length < 3 || !digits.startsWith('6')) return null;
                    const prefix = Number(digits.slice(0, 3));
                    const detected: 'MTN_MOMO' | 'ORANGE_MONEY' | null =
                      (prefix >= 650 && prefix <= 654) ||
                      (prefix >= 670 && prefix <= 679) ||
                      (prefix >= 680 && prefix <= 683)
                        ? 'MTN_MOMO'
                        : (prefix >= 655 && prefix <= 659) ||
                            (prefix >= 686 && prefix <= 689) ||
                            (prefix >= 690 && prefix <= 699)
                          ? 'ORANGE_MONEY'
                          : null;
                    if (!detected || detected === method) return null;
                    const detectedLabel =
                      detected === 'MTN_MOMO' ? 'MTN Mobile Money (*126#)' : 'Orange Money (#150#)';
                    return (
                      <div className="mt-2 p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 text-[11px] text-amber-950 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
                        <span>
                          Attention : le préfixe <span className="font-mono font-bold">{digits.slice(0, 3)}</span> correspond à{' '}
                          <span className="font-bold">{detectedLabel}</span>, pas à la méthode sélectionnée.
                        </span>
                        <button
                          type="button"
                          onClick={() => setMethod(detected)}
                          className="px-2.5 py-1 rounded-lg bg-amber-600 text-white font-bold hover:bg-amber-700 cursor-pointer shrink-0"
                        >
                          Passer à {detected === 'MTN_MOMO' ? 'MTN MoMo' : 'Orange Money'}
                        </button>
                      </div>
                    );
                  })()}
                </div>

                {error && (
                  <p className="text-xs text-red-700 dark:text-red-200 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 p-3 rounded-xl">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 text-sm font-semibold bg-[#1565FF] text-white rounded-full shadow-[0_8px_20px_rgba(21,101,255,0.24)] hover:bg-[#0D4FD6] transition-colors cursor-pointer disabled:opacity-60"
                >
                  {loading ? 'Initialisation sécurisée BRIDGE PAY...' : 'Lancer la recharge'}
                </button>
              </form>
            </DashboardPanelCard>
          )}

          {mode === 'send-money' && (
            <DashboardPanelCard
              title="Paramètres du transfert"
              subtitle="Envoyez à un autre utilisateur BRIDGE (bidirectionnel / QR Code) ou à l’international"
              rightAction={
                <div className="inline-flex bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] border border-slate-200/70 dark:border-slate-800 night:border-[#152647] p-1 rounded-[12px]">
                  <button
                    type="button"
                    onClick={() => {
                      setSendTab('p2p');
                      setError(null);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-[9px] transition-colors cursor-pointer ${
                      sendTab === 'p2p'
                        ? 'bg-white dark:bg-[#162038] night:bg-[#142243] text-[#1565FF] dark:text-blue-400 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Entre utilisateurs BRIDGE</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSendTab('corridor');
                      setError(null);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-[9px] transition-colors cursor-pointer ${
                      sendTab === 'corridor'
                        ? 'bg-white dark:bg-[#162038] night:bg-[#142243] text-[#1565FF] dark:text-blue-400 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]'
                    }`}
                  >
                    <Globe2 className="w-3.5 h-3.5" />
                    <span>Corridor externe</span>
                  </button>
                </div>
              }
            >
              <form onSubmit={handleTransferSubmit} className="space-y-4">
                {sendTab === 'p2p' ? (
                  <>
                    <div className="rounded-xl bg-blue-50/70 dark:bg-blue-950/35 night:bg-[#101C38] border border-blue-100 dark:border-blue-900/50 night:border-[#1B2F52] p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                          Destinataire BRIDGE (bidirectionnel)
                        </span>
                        <button
                          type="button"
                          onClick={() => setQrScannerOpen(true)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-[#061224] dark:bg-[#1565FF] hover:bg-[#1565FF] dark:hover:bg-blue-500 text-white rounded-xl transition-colors cursor-pointer"
                        >
                          <ScanLine className="w-3.5 h-3.5" />
                          <span>Scanner un QR Code</span>
                        </button>
                      </div>

                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={p2pQuery}
                          onChange={(e) => setP2pQuery(e.target.value)}
                          placeholder="E-mail, téléphone ou PayCode (ex: BRG-U-XXXXXX)"
                          className="flex-1 px-3.5 py-2.5 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-white dark:bg-slate-950 night:bg-[#050C1B] focus:border-[#1565FF] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleLookupP2PRecipient(p2pQuery)}
                          disabled={p2pSearching}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold bg-[#1565FF] text-white rounded-full shadow-[0_6px_16px_rgba(21,101,255,0.22)] hover:bg-[#061224] dark:hover:bg-blue-500 cursor-pointer"
                        >
                          <Search className="w-3.5 h-3.5" />
                          <span>{p2pSearching ? 'Recherche...' : 'Trouver'}</span>
                        </button>
                      </div>

                      {p2pLookupError && (
                        <p className="text-xs text-red-700 dark:text-red-200 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 p-2.5 rounded-xl">
                          {p2pLookupError}
                        </p>
                      )}

                      {p2pRecipient && (
                        <div className="flex items-center justify-between gap-3 bg-white dark:bg-slate-900 night:bg-[#081226] border border-emerald-200 dark:border-emerald-900/60 rounded-xl p-3">
                          <div className="flex items-center gap-3">
                            <span className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
                              <UserCheck className="w-4 h-4" />
                            </span>
                            <div>
                              <p className="text-sm font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                                {p2pRecipient.displayName}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] font-mono">
                                {p2pRecipient.payCode} · {p2pRecipient.country} ·{' '}
                                {p2pRecipient.primaryCurrency}
                              </p>
                            </div>
                          </div>
                          <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 px-2.5 py-1 rounded-lg">
                            Compte vérifié
                          </span>
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                        Montant à envoyer ({primaryCurrency})
                      </label>
                      <input
                        type="number"
                        min={100}
                        required
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-slate-50/50 dark:bg-slate-950 night:bg-[#050C1B] focus:bg-white dark:focus:bg-slate-900 focus:border-[#1565FF] focus:outline-none"
                      />
                    </div>
                  </>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                          Pays destinataire
                        </label>
                        <select
                          value={destCountry}
                          onChange={(e) => setDestCountry(e.target.value)}
                          className="w-full px-3.5 py-2.5 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-slate-50/50 dark:bg-slate-950 night:bg-[#050C1B] focus:bg-white dark:focus:bg-slate-900 focus:border-[#1565FF] focus:outline-none"
                        >
                          {allCountries.filter((c) => c.active).map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.name} ({c.currencyCode} · {c.dialCode})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                          Bénéficiaire enregistré
                        </label>
                        <select
                          value={selectedBeneficiaryId}
                          onChange={(e) => setSelectedBeneficiaryId(e.target.value)}
                          className="w-full px-3.5 py-2.5 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-slate-50/50 dark:bg-slate-950 night:bg-[#050C1B] focus:bg-white dark:focus:bg-slate-900 focus:border-[#1565FF] focus:outline-none"
                        >
                          <option value="">-- Saisie manuelle --</option>
                          {beneficiaries.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.firstName} {b.lastName} ({b.country} · {b.phone})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {!selectedBeneficiaryId && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                          Nom et numéro du destinataire ({targetCountryObj.name})
                        </label>
                        <input
                          type="text"
                          required
                          value={recipientManual}
                          onChange={(e) => setRecipientManual(e.target.value)}
                          placeholder={`Ex: Nom complet · ${targetCountryObj.dialCode}XXXXXXXX`}
                          className="w-full px-3.5 py-2.5 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-slate-50/50 dark:bg-slate-950 night:bg-[#050C1B] focus:bg-white dark:focus:bg-slate-900 focus:border-[#1565FF] focus:outline-none"
                        />
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                          Montant à envoyer ({primaryCurrency})
                        </label>
                        <input
                          type="number"
                          min={1}
                          required
                          value={amount}
                          onChange={(e) => setAmount(e.target.value)}
                          className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-slate-50/50 dark:bg-slate-950 night:bg-[#050C1B] focus:bg-white dark:focus:bg-slate-900 focus:border-[#1565FF] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                          Canal de réception ({targetCountryObj.name})
                        </label>
                        <select
                          value={method}
                          onChange={(e) => setMethod(e.target.value)}
                          className="w-full px-3.5 py-2.5 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-slate-50/50 dark:bg-slate-950 night:bg-[#050C1B] focus:bg-white dark:focus:bg-slate-900 focus:border-[#1565FF] focus:outline-none"
                        >
                          {corridorReceiveMethods.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </>
                )}

                {error && (
                  <p className="text-xs text-red-700 dark:text-red-200 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 p-3 rounded-xl">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={loading || isSendBlocked}
                  className="w-full py-3 text-sm font-semibold bg-[#1565FF] text-white rounded-full shadow-[0_8px_20px_rgba(21,101,255,0.24)] hover:bg-[#0D4FD6] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {loading ? 'Exécution...' : 'Valider par OTP et envoyer'}
                </button>
              </form>
            </DashboardPanelCard>
          )}

          {mode === 'withdraw' && (
            <DashboardPanelCard
              title={`Retrait (${userCountryConfig.name})`}
              subtitle={`Traitement automatique instantané · Minimum : ${formatMoney(minWithdrawalAmount, primaryCurrency)}`}
            >
              <form onSubmit={handleWithdrawSubmit} className="space-y-4">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                      Montant à retirer ({primaryCurrency})
                    </label>
                    <span className="text-[11px] font-semibold text-[#1565FF] dark:text-blue-400">
                      Min. {formatMoney(minWithdrawalAmount, primaryCurrency)}
                    </span>
                  </div>
                  <input
                    type="number"
                    min={minWithdrawalAmount}
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    disabled={isWithdrawFormLocked || loading}
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-slate-50/50 dark:bg-slate-950 night:bg-[#050C1B] focus:bg-white dark:focus:bg-slate-900 focus:border-[#1565FF] focus:outline-none disabled:opacity-60"
                  />
                  {numericAmount > 0 && numericAmount < minWithdrawalAmount && (
                    <p className="mt-1 text-[11px] font-semibold text-red-600 dark:text-red-400">
                      Le montant minimum de retrait est de {formatMoney(minWithdrawalAmount, primaryCurrency)}.
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                    Méthode de retrait disponible ({userCountryConfig.name})
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {withdrawalMethods.map((op) => {
                      const active = method === op.id;
                      return (
                        <button
                          key={op.id}
                          type="button"
                          disabled={isWithdrawFormLocked || loading}
                          onClick={() => setMethod(op.id)}
                          className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer disabled:opacity-60 ${
                            active
                              ? 'border-[#1565FF] bg-blue-50/70 dark:bg-blue-950/40 night:bg-[#101C38]'
                              : 'border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] hover:border-slate-300 dark:hover:border-slate-600'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                              {op.label}
                            </span>
                            <span
                              className={`w-3.5 h-3.5 rounded-full border-2 ${
                                active
                                  ? 'border-[#1565FF] bg-[#1565FF]'
                                  : 'border-slate-300 dark:border-slate-600'
                              }`}
                            />
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] mt-0.5">
                            {userCountryConfig.name} · {op.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {(() => {
                  const allowedIds = new Set(withdrawalMethods.map((m) => m.id));
                  const momoFavorites = beneficiaries.filter((b) => allowedIds.has(b.channel));
                  if (momoFavorites.length === 0) return null;
                  return (
                    <div>
                      <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 night:text-[#8DA2CB] mb-1.5 flex items-center gap-1.5">
                        <Star className="w-3 h-3 text-amber-500" />
                        <span>Mes comptes favoris ({userCountryConfig.name})</span>
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {momoFavorites.slice(0, 6).map((fav) => {
                          const isSelected = selectedBeneficiaryId === fav.id;
                          return (
                            <button
                              key={fav.id}
                              type="button"
                              disabled={isWithdrawFormLocked || loading}
                              onClick={() => {
                                setSelectedBeneficiaryId(isSelected ? '' : fav.id);
                                if (allowedIds.has(fav.channel)) {
                                  setMethod(fav.channel);
                                }
                                setFavoriteSavedMsg(null);
                              }}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer disabled:opacity-60 ${
                                isSelected
                                  ? 'border-[#1565FF] bg-blue-50 dark:bg-blue-950/50 text-[#1565FF] dark:text-blue-300'
                                  : 'border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-slate-700 dark:text-slate-200 hover:border-[#1565FF]'
                              }`}
                            >
                              <Smartphone className="w-3 h-3 shrink-0" />
                              <span className="font-mono">{fav.receptionAccount}</span>
                              <span className="opacity-70">({fav.channel})</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                      Compte bénéficiaire
                    </label>
                    <select
                      value={selectedBeneficiaryId}
                      onChange={(e) => {
                        setSelectedBeneficiaryId(e.target.value);
                        setFavoriteSavedMsg(null);
                      }}
                      disabled={isWithdrawFormLocked || loading}
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-slate-50/50 dark:bg-slate-950 night:bg-[#050C1B] focus:bg-white dark:focus:bg-slate-900 focus:border-[#1565FF] focus:outline-none disabled:opacity-60"
                    >
                      <option value="">-- Mon numéro personnel --</option>
                      {beneficiaries.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.firstName} {b.lastName} ({b.receptionAccount})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                      {method === 'BANK_TRANSFER'
                        ? 'Numéro de compte bancaire / IBAN'
                        : `Numéro de réception (${userCountryConfig.name})`}
                    </label>
                    <div className="relative">
                      <Smartphone className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                      <input
                        type={method === 'BANK_TRANSFER' ? 'text' : 'tel'}
                        required
                        placeholder={
                          method === 'BANK_TRANSFER'
                            ? 'IBAN / RIB / Compte bancaire'
                            : `${userCountryConfig.dialCode}XXXXXXXX`
                        }
                        value={chosenBeneficiary ? chosenBeneficiary.receptionAccount : phoneInput}
                        onChange={(e) => {
                          setPhoneInput(e.target.value);
                          setFavoriteSavedMsg(null);
                        }}
                        disabled={Boolean(chosenBeneficiary) || isWithdrawFormLocked || loading}
                        className="w-full pl-9 pr-3.5 py-2.5 text-sm font-mono border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-slate-50/50 dark:bg-slate-950 night:bg-[#050C1B] focus:bg-white dark:focus:bg-slate-900 focus:border-[#1565FF] focus:outline-none disabled:opacity-60"
                      />
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                        {method === 'BANK_TRANSFER'
                          ? `Compte bancaire valide (${userCountryConfig.name}).`
                          : userCountryConfig.code === 'CM'
                            ? 'Format Cameroun requis : +237 65x, 66x, 67x, 68x, 69x ou 62x.'
                            : `Format international requis (${userCountryConfig.name}) : ${userCountryConfig.dialCode}XXXXXXXX.`}
                      </p>
                      {!chosenBeneficiary &&
                        profile &&
                        phoneInput.trim().length >= 8 &&
                        !beneficiaries.some(
                          (b) => b.receptionAccount.replace(/\s+/g, '') === phoneInput.replace(/\s+/g, ''),
                        ) && (
                          <button
                            type="button"
                            disabled={savingFavorite}
                            onClick={async () => {
                              setSavingFavorite(true);
                              setFavoriteSavedMsg(null);
                              try {
                                const cleanPhone = phoneInput.trim().slice(0, 32);
                                const id = `ben_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
                                const mDef = withdrawalMethods.find((m) => m.id === method);
                                await setDoc(doc(db, 'beneficiaries', id), {
                                  id,
                                  userId: profile.uid,
                                  firstName: (profile.firstName || 'Mon').slice(0, 80),
                                  lastName: (mDef?.shortLabel || method).slice(0, 80),
                                  phone: cleanPhone,
                                  country: userCountryConfig.code,
                                  currency: primaryCurrency,
                                  receptionAccount: cleanPhone,
                                  channel: method,
                                  createdAt: new Date().toISOString(),
                                });
                                setFavoriteSavedMsg('Compte ajouté à vos favoris.');
                              } catch (err) {
                                handleFirestoreError(err, OperationType.WRITE, 'beneficiaries');
                              } finally {
                                setSavingFavorite(false);
                              }
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1565FF] dark:text-blue-400 hover:underline cursor-pointer disabled:opacity-60"
                          >
                            <Star className="w-3 h-3" />
                            <span>{savingFavorite ? 'Ajout...' : 'Enregistrer en favori'}</span>
                          </button>
                        )}
                    </div>
                    {favoriteSavedMsg && (
                      <p className="mt-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                        {favoriteSavedMsg}
                      </p>
                    )}
                  </div>
                </div>

                {error && (
                  <p className="text-xs text-red-700 dark:text-red-200 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 p-3 rounded-xl">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={loading || isWithdrawFormLocked}
                  className="w-full py-3 text-sm font-semibold bg-[#1565FF] text-white rounded-full shadow-[0_8px_20px_rgba(21,101,255,0.24)] hover:bg-[#0D4FD6] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isGlobalWithdrawBlocked
                    ? globalWithdrawBlockedMessage
                    : isKycWithdrawLimitReached
                      ? 'Vérification KYC requise (2/2 retraits utilisés)'
                      : loading
                        ? 'Traitement du retrait...'
                        : 'Confirmer le retrait'}
                </button>
              </form>
            </DashboardPanelCard>
          )}
        </div>

        <div className="lg:col-span-5">
          <DashboardPanelCard
            title="Récapitulatif en temps réel"
            subtitle="Transparence des frais, dettes et contrôle de sécurité"
          >
            <div className="space-y-3 text-sm">
              {mode === 'deposit' && (
                <>
                  <div className="flex justify-between py-1.5 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
                    <span className="text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">Montant du dépôt</span>
                    <span className="font-mono font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] tabular-nums">
                      {formatMoney(numericAmount, currency)}
                    </span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
                    <span className="text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                      Frais BRIDGE ({depositFeeRuleBadge})
                    </span>
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        depositCalc.feeEnabled
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {depositCalc.feeEnabled
                        ? `-${formatMoney(depositCalc.bridgeFee, currency)}${
                            depositCalc.feeMode === 'PERCENT' ? ` (${depositCalc.feePercent}%)` : ''
                          }`
                        : `${formatMoney(0, currency)} · Aucun`}
                    </span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52] text-xs">
                    <span className="text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                      Frais agrégateur (suivi séparé, non cumulé)
                    </span>
                    <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {formatMoney(depositCalc.providerFee, currency)} ({depositCalc.providerFeePercent}%)
                    </span>
                  </div>
                  {depositCalc.debtDeducted > 0 && (
                    <div className="flex justify-between py-1.5 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52] text-red-700 dark:text-red-400">
                      <span className="font-semibold">Dette coupée → Compte Admin</span>
                      <span className="font-mono font-bold tabular-nums">
                        -{formatMoney(depositCalc.debtDeducted, currency)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between py-1.5 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
                    <span className="font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      Net crédité au portefeuille
                    </span>
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {formatMoney(depositCalc.netCreditedToWallet, currency)}
                    </span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
                    <span className="text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">Minimum autorisé</span>
                    <span className="font-mono font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      {minDepositAmount} FCFA
                    </span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
                    <span className="text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">Canal sélectionné</span>
                    <span className="font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      {method}
                    </span>
                  </div>
                </>
              )}

              {mode === 'send-money' && sendTab === 'p2p' && (
                <>
                  <div className="flex justify-between py-1.5 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
                    <span className="text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                      Destinataire BRIDGE
                    </span>
                    <span className="font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      {p2pRecipient
                        ? `${p2pRecipient.displayName} (${p2pRecipient.country} · ${p2pTargetCurrency})`
                        : 'Non sélectionné'}
                    </span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
                    <span className="text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                      Montant envoyé
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      {formatMoney(numericAmount, primaryCurrency)}
                    </span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
                    <span className="text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                      Taux de conversion réel
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      1 {primaryCurrency} = {formatExchangeRate(p2pRate)} {p2pTargetCurrency}
                    </span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
                    <span className="text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                      Frais applicables
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatMoney(p2pFee, primaryCurrency)} · Offerts
                    </span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
                    <span className="text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">Total débité</span>
                    <span className="font-mono font-semibold tabular-nums text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      {formatMoney(numericAmount, primaryCurrency)}
                    </span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
                    <span className="font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      Montant exact reçu par le bénéficiaire
                    </span>
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {formatMoney(p2pNetReceived, p2pTargetCurrency)}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                    Source FX : {p2pQuote.rateSource} · Maj {new Date(p2pQuote.rateTimestamp).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                  </p>
                </>
              )}

              {mode === 'send-money' && sendTab === 'corridor' && (
                <>
                  <div className="flex justify-between py-1.5 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
                    <span className="text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                      Montant envoyé
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      {formatMoney(numericAmount, primaryCurrency)}
                    </span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
                    <span className="text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                      Taux réel ({fromCountry} → {destCountry})
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      1 {primaryCurrency} = {formatExchangeRate(transferCalc.rate)} {targetCountryObj.currencyCode}
                    </span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
                    <span className="text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                      Frais applicables
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatMoney(0, primaryCurrency)} · Offerts
                    </span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
                    <span className="text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">Total débité</span>
                    <span className="font-mono font-semibold tabular-nums text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      {formatMoney(numericAmount, primaryCurrency)}
                    </span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
                    <span className="font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      Montant exact reçu par le bénéficiaire
                    </span>
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {formatMoney(transferCalc.netReceived, targetCountryObj.currencyCode)}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                    Source FX : {transferCalc.rateSource} · Maj {new Date(transferCalc.rateTimestamp).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                  </p>
                </>
              )}

              {mode === 'withdraw' && (
                <>
                  <div className="flex justify-between py-1.5 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
                    <span className="text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                      Montant demandé
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      {formatMoney(numericAmount, primaryCurrency)}
                    </span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
                    <span className="text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                      Commission BRIDGE ({withdrawCommissionBadge})
                    </span>
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        withdrawCalc.commissionEnabled
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {withdrawCalc.commissionEnabled
                        ? `-${formatMoney(withdrawCalc.fee, primaryCurrency)} (${withdrawCalc.feePercent}%)`
                        : `${formatMoney(0, primaryCurrency)} · 0%`}
                    </span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
                    <span className="text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                      Total débité du portefeuille
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      {formatMoney(withdrawCalc.totalDebit, primaryCurrency)}
                    </span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
                    <span className="font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      Montant net envoyé au bénéficiaire
                    </span>
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {formatMoney(withdrawCalc.netPayout, primaryCurrency)}
                    </span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
                    <span className="text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                      Minimum autorisé ({userCountryConfig.name})
                    </span>
                    <span className="font-mono font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      {formatMoney(minWithdrawalAmount, primaryCurrency)}
                    </span>
                  </div>
                </>
              )}

              <div className="flex justify-between py-1.5">
                <span className="text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                  Solde estimé après opération
                </span>
                <span className="font-mono font-bold text-[#1565FF] dark:text-blue-400 tabular-nums">
                  {formatMoney(remainingAfterOp, primaryCurrency)}
                </span>
              </div>

              <div className="mt-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 night:bg-[#050C1B] border border-slate-200/80 dark:border-slate-700 night:border-[#1B2F52] p-3.5 text-xs text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] flex items-start gap-2.5">
                {mode === 'send-money' && sendTab === 'p2p' ? (
                  <QrCode className="w-4 h-4 text-[#1565FF] dark:text-blue-400 shrink-0 mt-0.5" />
                ) : (
                  <ShieldCheck className="w-4 h-4 text-[#1565FF] dark:text-blue-400 shrink-0 mt-0.5" />
                )}
                <span>
                  {mode === 'deposit'
                    ? depositCalc.feeEnabled
                      ? `Crédit instantané dès confirmation serveur BRIDGE. Les frais BRIDGE (${depositCalc.feeMode === 'FIXED' ? formatMoney(depositCalc.feeFixed, currency) : `${depositCalc.feePercent}%`}) sont séparés des frais agrégateur (jamais facturés en double).`
                      : `Crédit instantané dès confirmation serveur BRIDGE (minimum ${minDepositAmount} FCFA). Aucun frais BRIDGE appliqué (hors éventuelle dette active).`
                    : mode === 'send-money'
                      ? sendTab === 'p2p'
                        ? 'Transfert instantané sans frais client entre utilisateurs BRIDGE (les frais sont pris en charge par la plateforme).'
                        : 'Validation par code OTP à usage unique. Les frais de transfert sont pris en charge par BRIDGE.'
                      : withdrawCalc.commissionEnabled
                        ? `Retrait automatisé vers Mobile Money (minimum ${minWithdrawalAmount} FCFA). Commission BRIDGE de ${withdrawCalc.feePercent}% prélevée uniquement si le transfert est confirmé ; remboursement intégral en cas d’échec.`
                        : `Retrait automatisé vers Mobile Money (minimum ${minWithdrawalAmount} FCFA). Aucune commission BRIDGE appliquée sur votre compte.`}
                </span>
              </div>
            </div>
          </DashboardPanelCard>
        </div>
      </div>

      <DashboardKpiStrip
        items={[
          {
            label: `Solde disponible (${primaryCurrency})`,
            value: formatMoney(wallet?.availableBalance || 0, primaryCurrency),
            subtext:
              openDebtsTotal > 0 ? (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-red-600 text-white font-mono font-extrabold text-[10px]">
                  Dette : -{formatMoney(openDebtsTotal, primaryCurrency)}
                </span>
              ) : (
                'Disponible immédiatement'
              ),
            tone: 'blue',
            icon: Wallet,
          },
          {
            label: headerMeta.cumulLabel,
            value: headerMeta.cumulValue,
            subtext: 'Cumul validé sur le compte',
            tone: 'emerald',
            icon: TrendingUp,
          },
          {
            label: headerMeta.estLabel,
            value: headerMeta.estValue,
            subtext: headerMeta.estSub,
            tone: 'violet',
            icon: Calculator,
          },
          {
            label: `Solde en attente (${primaryCurrency})`,
            value: formatMoney(wallet?.pendingBalance || 0, primaryCurrency),
            subtext:
              mode === 'withdraw'
                ? kycWithdrawStatus.requiresKycVerification
                  ? `Sans KYC : ${kycWithdrawStatus.used}/2 utilisé(s) · ${kycWithdrawStatus.remaining} restant(s)`
                  : `KYC vérifié (${profile?.kycLevel ?? 0}/3) · Retraits illimités`
                : `Niveau KYC ${profile?.kycLevel ?? 0}/3`,
            tone: 'amber',
            icon: Clock,
          },
        ]}
      />

      {mode === 'deposit' && (
        <div
          className={`rounded-[24px] p-5 border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            isBridgePayLiveReady
              ? 'bg-gradient-to-r from-[#061224] via-[#0A1E3D] to-[#0E316A] text-white border-white/10 shadow-[0_8px_24px_rgba(11,31,58,0.12)] dark:shadow-none'
              : 'bg-amber-50/80 dark:bg-amber-950/35 border-amber-200 dark:border-amber-900/60 text-amber-950 dark:text-amber-200'
          }`}
        >
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <ShieldCheck className={`w-4 h-4 shrink-0 ${isBridgePayLiveReady ? 'text-emerald-300' : 'text-amber-700 dark:text-amber-400'}`} />
              <p className="font-display font-semibold text-sm tracking-tight">
                BRIDGE PAY
              </p>
              <span
                className={`text-xs font-medium ${
                  isBridgePayLiveReady
                    ? 'text-emerald-300'
                    : 'text-amber-800 dark:text-amber-300'
                }`}
              >
                ·{' '}
                {isBridgePayLiveReady
                  ? 'Mode LIVE · Mobile Money & Cartes'
                  : providerStatus?.bridgePay?.env === 'LIVE'
                    ? 'Configuration LIVE incomplète'
                    : 'Mode Sandbox · Vérification serveur'}
              </span>
            </div>
            <p className={`text-xs leading-relaxed max-w-2xl ${isBridgePayLiveReady ? 'text-blue-100/85' : 'opacity-90'}`}>
              {isBridgePayLiveReady
                ? 'Chaque dépôt génère une référence unique et est crédité automatiquement uniquement après confirmation serveur authentifiée. Frais pris en charge par BRIDGE.'
                : 'Le crédit automatique reste strictement vérifié côté serveur avant toute mise à jour de votre solde.'}
            </p>
          </div>
          <div className={`shrink-0 sm:text-right ${isBridgePayLiveReady ? 'text-white' : ''}`}>
            <p className={`text-xs font-medium ${isBridgePayLiveReady ? 'text-blue-100/80' : 'opacity-75'}`}>
              Solde disponible
            </p>
            <p className="mt-0.5 font-display text-lg sm:text-xl font-semibold tabular-nums">
              <AnimatedMoney amount={wallet?.availableBalance || 0} currency={primaryCurrency} />
            </p>
          </div>
        </div>
      )}

      {mode === 'withdraw' && payoutCapability && !payoutCapability.authorized && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 rounded-2xl p-4 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">
              Décaissement automatique Mobile Money en attente d’activation partenaire
            </p>
            <p className="mt-0.5">
              Le transfert direct vers votre numéro Mobile Money nécessite l’activation du service de décaissement côté prestataire. Si un transfert ne peut pas aboutir, votre montant réservé est automatiquement libéré sur votre solde disponible.
            </p>
          </div>
        </div>
      )}

      {mode === 'deposit' && (
        <DashboardPanelCard
          title="Historique des dépôts BRIDGE PAY"
          subtitle={`${verifiedDepositHistory.length} dépôt(s) réel(s) vérifié(s) (sans doublons ni démonstration)`}
          rightAction={
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={depositSearch}
                onChange={(e) => setDepositSearch(e.target.value)}
                placeholder="Rechercher réf..."
                className="px-3 py-1.5 text-xs border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-lg bg-slate-50 dark:bg-slate-950 night:bg-[#050C1B] focus:outline-none focus:border-[#1565FF]"
              />
              <select
                value={depositStatusFilter}
                onChange={(e) =>
                  setDepositStatusFilter(e.target.value as 'ALL' | 'COMPLETED' | 'PENDING' | 'FAILED')
                }
                className="px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-lg bg-slate-50 dark:bg-slate-950 night:bg-[#050C1B]"
              >
                <option value="ALL">Tous</option>
                <option value="COMPLETED">Validés</option>
                <option value="PENDING">En attente</option>
                <option value="FAILED">Échoués</option>
              </select>
            </div>
          }
          noPadding
        >
          {filteredDepositHistory.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
              Aucun dépôt vérifié ne correspond à ce filtre pour le moment.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] text-xs font-medium text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                  <tr>
                    <th className="px-4 py-3">Référence</th>
                    <th className="px-4 py-3">Canal</th>
                    <th className="px-4 py-3 text-right">Montant</th>
                    <th className="px-4 py-3">Statut</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3 text-right">Reçu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] night:divide-[#152647]">
                  {filteredDepositHistory.slice(0, 20).map((tx) => (
                    <tr
                      key={tx.id}
                      className="hover:bg-[#F4F7FB] dark:hover:bg-slate-800/50 night:hover:bg-[#0E1C38] transition-colors"
                    >
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]">
                        {tx.reference}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                        {tx.method}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]">
                        {formatMoney(tx.amount, tx.currency)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`text-xs font-semibold ${
                            tx.status === 'COMPLETED'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : tx.status === 'PENDING'
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-red-700 dark:text-red-400'
                          }`}
                        >
                          {tx.status === 'COMPLETED'
                            ? 'Réussi'
                            : tx.status === 'PENDING'
                              ? 'En attente'
                              : 'Échoué'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] tabular-nums">
                        {new Date(tx.createdAt).toLocaleString('fr-FR', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => downloadTransactionReceiptPdf(tx)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <FileDown className="w-3 h-3" />
                          PDF
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </DashboardPanelCard>
      )}

      <QrScannerModal
        open={qrScannerOpen}
        onDetected={async (payload) => {
          setQrScannerOpen(false);
          setP2pQuery(payload);
          await handleLookupP2PRecipient(payload);
        }}
        onClose={() => setQrScannerOpen(false)}
      />

      <OtpModal
        open={otpOpen}
        target={profile?.email || ''}
        channel="EMAIL"
        purpose={mode === 'withdraw' ? 'WITHDRAWAL' : 'TRANSFER'}
        title={mode === 'withdraw' ? 'Confirmation OTP de retrait' : 'Confirmation OTP de transfert'}
        onVerified={async () => {
          setOtpOpen(false);
          if (pendingAction) {
            await pendingAction();
            setPendingAction(null);
          }
        }}
        onClose={() => setOtpOpen(false)}
      />
    </div>
  );
};
