import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { doc, setDoc, runTransaction } from 'firebase/firestore';
import {
  ArrowLeft,
  Download,
  CheckCircle2,
  XCircle,
  ListOrdered,
  Landmark,
  Wallet as WalletIcon,
  Clock,
  BookOpen,
  Coins,
  AlertTriangle,
  ArrowUpRight,
  FileDown,
  Smartphone,
  Percent,
  RefreshCw,
} from 'lucide-react';
import { authFetch, db, handleFirestoreError, OperationType } from '../../lib/firebase.ts';
import { notifyTelegramEvent } from '../../lib/telegram.ts';
import { PAYMENT_METHODS, formatMoney } from '../../data/catalog.ts';
import {
  finalizeAdminWithdrawalSuccess,
  releaseFailedAdminWithdrawal,
  reserveAdminWithdrawal,
} from '../../lib/ledger.ts';
import { calculateAdminWithdrawalSummary, resolveAdminTreasuryUid } from '../../lib/p2p.ts';
import { resolveMinWithdrawalAmount } from '../../lib/fees.ts';
import { downloadTransactionReceiptPdf } from '../../lib/receiptPdf.ts';
import { downloadCsvFile } from '../../lib/csvExport.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { StatusText } from '../../components/StatusText.tsx';
import {
  AdminEmptyState,
  AdminFilterBar,
  AdminKpiStrip,
  AdminPageHeader,
  AdminPanelCard,
  type AdminKpiItem,
} from '../../components/admin/AdminUi.tsx';
import type {
  LedgerEntry,
  SystemSettings,
  TransactionRecord,
  UserProfile,
  Wallet,
} from '../../types/brige.ts';

interface AdminTransactionsProps {
  transactions: TransactionRecord[];
  wallets: Wallet[];
  ledgerEntries: LedgerEntry[];
  mode: 'transactions' | 'finances';
  subMode?: 'overview' | 'withdraw';
  systemSettings?: SystemSettings | null;
  onNavigate?: (path: string) => void;
}

export const AdminTransactionsAndFinancesPage: React.FC<AdminTransactionsProps> = ({
  transactions,
  wallets,
  ledgerEntries,
  mode,
  subMode = 'overview',
  systemSettings,
  onNavigate,
}) => {
  const { profile: adminProfile } = useAuth();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [financeTab, setFinanceTab] = useState<'transactions' | 'ledger' | 'treasury'>('transactions');

  // Admin Treasury withdrawal form state
  const treasuryUid = resolveAdminTreasuryUid(systemSettings, adminProfile?.uid);
  const treasuryWallet = useMemo(
    () =>
      wallets.find((w) => w.userId === treasuryUid) ||
      (adminProfile ? wallets.find((w) => w.userId === adminProfile.uid) : undefined),
    [wallets, treasuryUid, adminProfile],
  );
  const effectiveTreasuryUid = treasuryWallet?.userId || treasuryUid;
  const treasuryCurrency = treasuryWallet?.primaryCurrency || 'XAF';
  const treasuryAvail = Number(treasuryWallet?.availableBalance || 0);
  const treasuryPending = Number(treasuryWallet?.pendingBalance || 0);
  const treasuryWithdrawn = Number(treasuryWallet?.totalWithdrawn || 0);
  const minAdminWithdrawal = resolveMinWithdrawalAmount(systemSettings);

  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawMethod, setWithdrawMethod] = useState(PAYMENT_METHODS[0].id);
  const [recipientAccount, setRecipientAccount] = useState(() => adminProfile?.phone || '+237600000000');
  const [recipientName, setRecipientName] = useState(() =>
    adminProfile ? `${adminProfile.firstName} ${adminProfile.lastName}`.trim() : 'Administrateur BRIDGE',
  );
  const [withdrawing, setWithdrawing] = useState(false);
  const [checkingPayout, setCheckingPayout] = useState(false);
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  const [completedAdminTx, setCompletedAdminTx] = useState<TransactionRecord | null>(null);
  const [completedAdminMode, setCompletedAdminMode] = useState<'LIVE' | 'TEST' | null>(null);
  const [pendingAdminPayout, setPendingAdminPayout] = useState<{
    txId: string;
    reference: string;
    providerReference: string;
    amount: number;
    currency: string;
    recipientName: string;
    mode: 'LIVE' | 'TEST';
  } | null>(null);
  const settlingAdminRef = useRef<string | null>(null);

  const filteredTransactions = useMemo(
    () =>
      transactions.filter((tx) => {
        if (statusFilter !== 'ALL' && tx.status !== statusFilter) return false;
        if (typeFilter !== 'ALL' && tx.type !== typeFilter) return false;
        return `${tx.reference} ${tx.senderName} ${tx.recipientName} ${tx.method}`
          .toLowerCase()
          .includes(search.toLowerCase());
      }),
    [transactions, statusFilter, typeFilter, search],
  );

  const filteredLedger = useMemo(
    () =>
      ledgerEntries.filter((e) =>
        `${e.reference} ${e.description} ${e.entryType} ${e.accountBucket}`
          .toLowerCase()
          .includes(search.toLowerCase()),
      ),
    [ledgerEntries, search],
  );

  // Strictly separate Client Wallets from Admin Revenue Treasury Wallet
  const clientWallets = useMemo(
    () => wallets.filter((w) => !effectiveTreasuryUid || w.userId !== effectiveTreasuryUid),
    [wallets, effectiveTreasuryUid],
  );
  const totalClientAvailable = useMemo(
    () => clientWallets.reduce((s, w) => s + Number(w.availableBalance || 0), 0),
    [clientWallets],
  );
  const totalClientPending = useMemo(
    () => clientWallets.reduce((s, w) => s + Number(w.pendingBalance || 0), 0),
    [clientWallets],
  );
  const totalFees = useMemo(
    () => transactions.filter((t) => t.status === 'COMPLETED').reduce((s, t) => s + Number(t.fee || 0), 0),
    [transactions],
  );

  const treasuryTransactions = useMemo(
    () => transactions.filter((t) => effectiveTreasuryUid && t.userId === effectiveTreasuryUid),
    [transactions, effectiveTreasuryUid],
  );
  const adminWithdrawalHistory = useMemo(
    () => treasuryTransactions.filter((t) => t.type === 'WITHDRAWAL'),
    [treasuryTransactions],
  );
  const withdrawalCommissionsTotal = useMemo(
    () =>
      treasuryTransactions
        .filter(
          (t) =>
            t.status === 'COMPLETED' &&
            t.type === 'DEPOSIT' &&
            (t.bridgeFeeType === 'WITHDRAWAL_COMMISSION' ||
              (t.bridgeFeeType !== 'DEPOSIT_FEE' &&
                (t.method || '').toLowerCase().includes('retrait'))),
        )
        .reduce((s, t) => s + Number(t.amount || 0), 0),
    [treasuryTransactions],
  );
  const depositFeesTotal = useMemo(
    () =>
      treasuryTransactions
        .filter(
          (t) =>
            t.status === 'COMPLETED' &&
            t.type === 'DEPOSIT' &&
            (t.bridgeFeeType === 'DEPOSIT_FEE' || (t.method || '').toLowerCase().includes('dépôt')),
        )
        .reduce((s, t) => s + Number(t.amount || 0), 0),
    [treasuryTransactions],
  );
  const recoveredFromClientsTotal = useMemo(
    () =>
      treasuryTransactions
        .filter(
          (t) =>
            t.status === 'COMPLETED' &&
            t.type === 'DEPOSIT' &&
            (t.method === 'Vidage compte client' || t.method === 'Prélèvement solde client'),
        )
        .reduce((s, t) => s + Number(t.amount || 0), 0),
    [treasuryTransactions],
  );
  const generatedRevenueTotal = useMemo(
    () =>
      treasuryTransactions
        .filter(
          (t) =>
            t.status === 'COMPLETED' &&
            t.type !== 'WITHDRAWAL' &&
            t.method !== 'Vidage compte client' &&
            t.method !== 'Prélèvement solde client',
        )
        .reduce((s, t) => s + Number(t.amount || 0), 0),
    [treasuryTransactions],
  );

  const kpis: AdminKpiItem[] =
    mode === 'finances'
      ? [
          {
            label: 'Soldes clients (Séparés)',
            value: formatMoney(totalClientAvailable, 'XAF'),
            subtext: `${clientWallets.length} portefeuilles clients · En attente : ${formatMoney(totalClientPending, 'XAF')}`,
            tone: 'blue',
            icon: WalletIcon,
          },
          {
            label: 'Revenus Admin (Retirables)',
            value: formatMoney(treasuryAvail, treasuryCurrency),
            subtext: `Commissions retraits : ${formatMoney(withdrawalCommissionsTotal, treasuryCurrency)} · Dépôts : ${formatMoney(depositFeesTotal, treasuryCurrency)}`,
            tone: 'emerald',
            icon: Coins,
          },
          {
            label: 'Revenus Commissions BRIDGE',
            value: formatMoney(withdrawalCommissionsTotal + depositFeesTotal, treasuryCurrency),
            subtext: `Total frais plateforme : ${formatMoney(totalFees, 'XAF')}`,
            tone: 'amber',
            icon: Percent,
          },
          {
            label: 'Écritures Grand Livre',
            value: ledgerEntries.length,
            subtext: 'Journal comptable double-entrée',
            tone: 'violet',
            icon: BookOpen,
          },
        ]
      : [
          {
            label: 'Total transactions',
            value: transactions.length,
            subtext: 'Volume global multi-devises',
            tone: 'blue',
            icon: ListOrdered,
          },
          {
            label: 'Opérations réussies',
            value: transactions.filter((t) => t.status === 'COMPLETED').length,
            subtext: 'Confirmées & soldées',
            tone: 'emerald',
            icon: CheckCircle2,
          },
          {
            label: 'En attente validation',
            value: transactions.filter((t) => t.status === 'PENDING').length,
            subtext: 'Dont retraits à approuver',
            tone: 'violet',
            icon: Clock,
          },
          {
            label: 'Échouées / Bloquées',
            value: transactions.filter((t) => t.status === 'FAILED' || t.status === 'BLOCKED').length,
            subtext: 'Contrôle antifraude & passerelle',
            tone: 'amber',
            icon: AlertTriangle,
          },
        ];

  const handleApproveWithdrawal = async (tx: TransactionRecord) => {
    if (!adminProfile) return;
    const now = new Date().toISOString();
    try {
      await runTransaction(db, async (transaction) => {
        const txRef = doc(db, 'transactions', tx.id);
        const txSnap = await transaction.get(txRef);
        if (!txSnap.exists()) return;
        const currentTx = txSnap.data() as TransactionRecord;
        if (currentTx.status !== 'PENDING') return;

        const walletRef = doc(db, 'wallets', currentTx.userId);
        const userRef = doc(db, 'users', currentTx.userId);
        const feeRecipientUid =
          currentTx.fee > 0
            ? currentTx.adminFeeRecipientId ||
              (effectiveTreasuryUid && effectiveTreasuryUid !== currentTx.userId
                ? effectiveTreasuryUid
                : undefined)
            : undefined;
        const treasuryRef = feeRecipientUid ? doc(db, 'wallets', feeRecipientUid) : null;
        const adminFeeTxId = `tx_fee_${currentTx.id}`.slice(0, 128);
        const adminFeeTxRef = feeRecipientUid ? doc(db, 'transactions', adminFeeTxId) : null;

        const [wSnap, uSnap, tSnap, fSnap] = await Promise.all([
          transaction.get(walletRef),
          transaction.get(userRef),
          treasuryRef ? transaction.get(treasuryRef) : Promise.resolve(null),
          adminFeeTxRef ? transaction.get(adminFeeTxRef) : Promise.resolve(null),
        ]);

        if (wSnap.exists()) {
          const w = wSnap.data() as Wallet;
          const nextPending = Math.max(
            0,
            Math.round((Number(w.pendingBalance || 0) - currentTx.amount) * 100) / 100,
          );
          const nextWithdrawn =
            Math.round((Number(w.totalWithdrawn || 0) + Number(currentTx.netAmount || currentTx.amount)) * 100) /
            100;
          const nextFees =
            Math.round((Number(w.totalFees || 0) + Number(currentTx.fee || 0)) * 100) / 100;
          transaction.update(walletRef, {
            pendingBalance: nextPending,
            totalWithdrawn: nextWithdrawn,
            totalFees: nextFees,
            updatedAt: now,
          });
        }

        if (uSnap.exists()) {
          const targetProfile = uSnap.data() as UserProfile;
          if (targetProfile.kycStatus !== 'VERIFIED') {
            const curCount = Number(targetProfile.unverifiedWithdrawalsCount || 0);
            if (curCount < 2) {
              transaction.update(userRef, {
                unverifiedWithdrawalsCount: Math.min(2, curCount + 1),
                updatedAt: now,
              });
            }
          }
        }

        if (
          currentTx.fee > 0 &&
          treasuryRef &&
          tSnap?.exists() &&
          feeRecipientUid &&
          adminFeeTxRef &&
          !fSnap?.exists()
        ) {
          const tw = tSnap.data() as Wallet;
          const tBefore = Number(tw.availableBalance || 0);
          const tAfter = Math.round((tBefore + currentTx.fee) * 100) / 100;
          transaction.update(treasuryRef, {
            availableBalance: tAfter,
            totalReceived: Math.round((Number(tw.totalReceived || 0) + currentTx.fee) * 100) / 100,
            updatedAt: now,
          });
          transaction.set(adminFeeTxRef, {
            id: adminFeeTxId,
            reference: `${currentTx.reference}-FEE`.slice(0, 64),
            userId: feeRecipientUid,
            relatedUserId: currentTx.userId,
            type: 'DEPOSIT',
            amount: currentTx.fee,
            fee: 0,
            netAmount: currentTx.fee,
            currency: currentTx.currency,
            senderName: currentTx.senderName.slice(0, 120),
            recipientName: 'Commission Admin Retrait',
            countryFrom: currentTx.countryFrom || 'CM',
            countryTo: currentTx.countryTo || 'CM',
            method: 'Frais retrait validé',
            status: 'COMPLETED',
            riskScore: 0,
            idempotencyKey: `${currentTx.idempotencyKey}_admin_fee`.slice(0, 128),
            createdAt: now,
            updatedAt: now,
          });
        }

        transaction.update(txRef, {
          status: 'COMPLETED',
          updatedAt: now,
        });
      });

      const auditId = `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      await setDoc(doc(db, 'audit_logs', auditId), {
        id: auditId,
        actorId: adminProfile.uid,
        actorEmail: adminProfile.email,
        actorRole: 'FINANCE',
        action: 'APPROVE_WITHDRAWAL',
        targetType: 'TRANSACTION',
        targetId: tx.id,
        oldValue: 'PENDING',
        newValue: 'COMPLETED',
        reason: `Validation manuelle retrait ${tx.reference}`,
        createdAt: now,
      });
      notifyTelegramEvent({
        type: 'WITHDRAWAL_APPROVED',
        title: 'Retrait approuvé par l’administrateur',
        reference: tx.reference,
        amount: tx.amount,
        currency: tx.currency,
        method: tx.method,
        status: 'COMPLETED',
        targetUserId: tx.userId,
        targetUserName: tx.senderName,
        dedupKey: `wdr_app_${tx.id}`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `transactions/${tx.id}`);
    }
  };

  const handleRejectWithdrawal = async (tx: TransactionRecord) => {
    if (!adminProfile) return;
    const now = new Date().toISOString();
    try {
      await runTransaction(db, async (transaction) => {
        const txRef = doc(db, 'transactions', tx.id);
        const txSnap = await transaction.get(txRef);
        if (!txSnap.exists()) return;
        const currentTx = txSnap.data() as TransactionRecord;
        if (currentTx.status !== 'PENDING') return;

        const walletRef = doc(db, 'wallets', currentTx.userId);
        const wSnap = await transaction.get(walletRef);
        if (wSnap.exists()) {
          const w = wSnap.data() as Wallet;
          const before = Number(w.availableBalance || 0);
          const after = Math.round((before + currentTx.amount) * 100) / 100;
          const nextPending = Math.max(
            0,
            Math.round((Number(w.pendingBalance || 0) - currentTx.amount) * 100) / 100,
          );
          transaction.update(walletRef, {
            availableBalance: after,
            pendingBalance: nextPending,
            updatedAt: now,
          });
          const ledgerId = `ldg_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
          transaction.set(doc(db, 'ledger_entries', ledgerId), {
            id: ledgerId,
            userId: currentTx.userId,
            transactionId: currentTx.id,
            reference: currentTx.reference,
            entryType: 'CREDIT',
            accountBucket: 'AVAILABLE',
            amount: currentTx.amount,
            currency: currentTx.currency,
            balanceBefore: before,
            balanceAfter: after,
            description: `Libération fonds après rejet retrait ${currentTx.reference}`.slice(0, 240),
            createdAt: now,
          });
        }

        transaction.update(txRef, {
          status: 'FAILED',
          updatedAt: now,
        });
      });

      const auditId = `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      await setDoc(doc(db, 'audit_logs', auditId), {
        id: auditId,
        actorId: adminProfile.uid,
        actorEmail: adminProfile.email,
        actorRole: 'FINANCE',
        action: 'REJECT_WITHDRAWAL',
        targetType: 'TRANSACTION',
        targetId: tx.id,
        oldValue: 'PENDING',
        newValue: 'FAILED',
        reason: `Rejet manuel et libération solde ${tx.reference}`,
        createdAt: now,
      });
      notifyTelegramEvent({
        type: 'WITHDRAWAL_REJECTED',
        title: 'Retrait rejeté (fonds libérés)',
        reference: tx.reference,
        amount: tx.amount,
        currency: tx.currency,
        method: tx.method,
        status: 'FAILED',
        targetUserId: tx.userId,
        targetUserName: tx.senderName,
        dedupKey: `wdr_rej_${tx.id}`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `transactions/${tx.id}`);
    }
  };

  const handleRefundTransaction = async (tx: TransactionRecord) => {
    if (!adminProfile) return;
    const now = new Date().toISOString();
    try {
      await runTransaction(db, async (transaction) => {
        const walletRef = doc(db, 'wallets', tx.userId);
        const wSnap = await transaction.get(walletRef);
        if (wSnap.exists()) {
          const w = wSnap.data() as Wallet;
          const before = w.availableBalance;
          const after = Math.round((before + tx.amount) * 100) / 100;
          transaction.update(walletRef, {
            availableBalance: after,
            updatedAt: now,
          });
          const ledgerId = `ldg_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
          transaction.set(doc(db, 'ledger_entries', ledgerId), {
            id: ledgerId,
            userId: tx.userId,
            transactionId: tx.id,
            reference: tx.reference,
            entryType: 'CREDIT',
            accountBucket: 'AVAILABLE',
            amount: tx.amount,
            currency: tx.currency,
            balanceBefore: before,
            balanceAfter: after,
            description: `Remboursement admin ${tx.reference}`,
            createdAt: now,
          });
        }
        transaction.update(doc(db, 'transactions', tx.id), {
          status: 'REFUNDED',
          updatedAt: now,
        });
      });

      const auditId = `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      await setDoc(doc(db, 'audit_logs', auditId), {
        id: auditId,
        actorId: adminProfile.uid,
        actorEmail: adminProfile.email,
        actorRole: 'FINANCE',
        action: 'REFUND_TRANSACTION',
        targetType: 'TRANSACTION',
        targetId: tx.id,
        oldValue: tx.status,
        newValue: 'REFUNDED',
        reason: 'Remboursement crédité au portefeuille',
        createdAt: now,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `transactions/${tx.id}`);
    }
  };

  const exportCsv = () => {
    downloadCsvFile(
      `BRIDGE-Rapport-Financier-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Reference', 'Type', 'Montant', 'Frais', 'Devise', 'Statut', 'Expediteur', 'Destinataire', 'Methode', 'Date'],
      filteredTransactions.map((t) => [
        t.reference,
        t.type,
        t.amount,
        t.fee,
        t.currency,
        t.status,
        t.senderName || '',
        t.recipientName || '',
        t.method || '',
        t.createdAt,
      ]),
    );
  };

  const verifyPendingAdminPayout = useCallback(
    async (silent = false) => {
      if (!pendingAdminPayout || !adminProfile) return;
      if (settlingAdminRef.current === pendingAdminPayout.txId) return;
      if (!silent) setCheckingPayout(true);
      try {
        const res = await authFetch('/api/payments/payout/verify', {
          method: 'POST',
          body: JSON.stringify({
            provider:
              systemSettings?.defaultPaymentProvider &&
              systemSettings.defaultPaymentProvider !== 'custom'
                ? systemSettings.defaultPaymentProvider
                : 'bridgepay',
            providerReference: pendingAdminPayout.providerReference,
            claimSettlement: true,
          }),
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data.status === 'COMPLETED') {
          settlingAdminRef.current = pendingAdminPayout.txId;
          const settled = await finalizeAdminWithdrawalSuccess({
            adminProfile,
            txId: pendingAdminPayout.txId,
            providerReference: data.providerReference || pendingAdminPayout.providerReference,
          });
          await authFetch('/api/payments/payout/confirm-settlement', {
            method: 'POST',
            body: JSON.stringify({
              providerReference: data.providerReference || pendingAdminPayout.providerReference,
              outcome: 'COMPLETED',
              firestoreTxId: pendingAdminPayout.txId,
            }),
          }).catch(() => {});
          setCompletedAdminMode(pendingAdminPayout.mode);
          setCompletedAdminTx(settled);
          setPendingAdminPayout(null);
          settlingAdminRef.current = null;
        } else if (data.status === 'FAILED') {
          settlingAdminRef.current = pendingAdminPayout.txId;
          const reason = String(
            data.failureReason || data.message || 'Décaissement administrateur refusé par l’agrégateur.',
          );
          await releaseFailedAdminWithdrawal({
            adminProfile,
            txId: pendingAdminPayout.txId,
            failureReason: reason,
            providerReference: data.providerReference || pendingAdminPayout.providerReference,
          });
          await authFetch('/api/payments/payout/confirm-settlement', {
            method: 'POST',
            body: JSON.stringify({
              providerReference: data.providerReference || pendingAdminPayout.providerReference,
              outcome: 'FAILED',
              firestoreTxId: pendingAdminPayout.txId,
            }),
          }).catch(() => {});
          setWithdrawError(`${reason} Votre solde administrateur réservé a été intégralement libéré.`);
          setPendingAdminPayout(null);
          settlingAdminRef.current = null;
        }
      } catch {
        // Keep polling on transient network errors
      } finally {
        if (!silent) setCheckingPayout(false);
      }
    },
    [pendingAdminPayout, adminProfile, systemSettings?.defaultPaymentProvider],
  );

  useEffect(() => {
    if (!pendingAdminPayout) return;
    const timer = window.setInterval(() => {
      void verifyPendingAdminPayout(true);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [pendingAdminPayout, verifyPendingAdminPayout]);

  const handleAdminWithdrawSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminProfile || !effectiveTreasuryUid) return;
    setWithdrawError(null);
    setCompletedAdminTx(null);
    setPendingAdminPayout(null);

    const parsedAmt = Number(withdrawAmount);
    const summary = calculateAdminWithdrawalSummary(parsedAmt, treasuryAvail, systemSettings);
    if (!summary.valid) {
      setWithdrawError(summary.error || 'Montant invalide.');
      return;
    }
    if (recipientAccount.trim().length < 4) {
      setWithdrawError('Veuillez indiquer le numéro Mobile Money ou compte bancaire de réception.');
      return;
    }

    setWithdrawing(true);
    let reservedTx: TransactionRecord | null = null;
    try {
      const idempotencyKey = `admw_${effectiveTreasuryUid}_${Date.now()}`;
      const merchantReference = `ADMW-${Date.now()}`;

      // 1. Atomically reserve admin funds BEFORE dispatching to aggregator (prevents double withdrawal)
      reservedTx = await reserveAdminWithdrawal({
        adminProfile,
        treasuryUid: effectiveTreasuryUid,
        amount: summary.amount,
        currency: treasuryCurrency,
        recipientName: recipientName.trim() || `${adminProfile.firstName} ${adminProfile.lastName}`.trim(),
        recipientAccount: recipientAccount.trim(),
        method: withdrawMethod,
        reference: merchantReference,
        idempotencyKey,
        systemSettings,
      });

      // 2. Dispatch real payout via BRIDGE PAY aggregator
      const payRes = await authFetch('/api/payments/payout', {
        method: 'POST',
        body: JSON.stringify({
          provider:
            systemSettings?.defaultPaymentProvider &&
            systemSettings.defaultPaymentProvider !== 'custom'
              ? systemSettings.defaultPaymentProvider
              : 'bridgepay',
          reference: reservedTx.reference,
          idempotencyKey,
          amount: summary.netPayout,
          requestedAmount: summary.amount,
          firestoreTxId: reservedTx.id,
          isAdminPayout: true,
          currency: treasuryCurrency,
          recipientAccount: recipientAccount.trim(),
          recipientName: recipientName.trim() || 'Administrateur BRIDGE',
          channel: withdrawMethod,
          country: adminProfile.country || 'CM',
        }),
      });
      const payData = await payRes.json();
      if (!payRes.ok || payData.status === 'FAILED') {
        const failMsg = String(payData.error || payData.message || 'Échec du décaissement administrateur.');
        await releaseFailedAdminWithdrawal({
          adminProfile,
          txId: reservedTx.id,
          failureReason: failMsg,
          providerReference: payData.providerReference,
        });
        throw new Error(`${failMsg} Le montant réservé a été remis sur votre solde disponible.`);
      }

      const modeResolved: 'LIVE' | 'TEST' = payData.mode === 'LIVE' ? 'LIVE' : 'TEST';
      const provRef = String(payData.providerReference || reservedTx.reference);

      // 3. Only finalize COMPLETED if aggregator explicitly confirmed execution; otherwise keep PENDING & poll
      if (payData.status === 'COMPLETED') {
        const finalized = await finalizeAdminWithdrawalSuccess({
          adminProfile,
          txId: reservedTx.id,
          providerReference: provRef,
        });
        await authFetch('/api/payments/payout/confirm-settlement', {
          method: 'POST',
          body: JSON.stringify({
            providerReference: provRef,
            outcome: 'COMPLETED',
            firestoreTxId: reservedTx.id,
          }),
        }).catch(() => {});
        setCompletedAdminMode(modeResolved);
        setCompletedAdminTx(finalized);
        setWithdrawAmount('');
      } else {
        setPendingAdminPayout({
          txId: reservedTx.id,
          reference: reservedTx.reference,
          providerReference: provRef,
          amount: summary.amount,
          currency: treasuryCurrency,
          recipientName: reservedTx.recipientName,
          mode: modeResolved,
        });
        setWithdrawAmount('');
      }
    } catch (err) {
      if (reservedTx && reservedTx.status === 'PENDING') {
        await releaseFailedAdminWithdrawal({
          adminProfile,
          txId: reservedTx.id,
          failureReason: err instanceof Error ? err.message : 'Erreur réseau agrégateur',
        }).catch(() => {});
      }
      setWithdrawError(
        err instanceof Error ? err.message : 'Erreur lors du retrait du compte administrateur.',
      );
    } finally {
      setWithdrawing(false);
    }
  };

  // Dedicated Admin Treasury Withdrawal Page (/admin/finances/withdraw)
  if (mode === 'finances' && subMode === 'withdraw') {
    return (
      <div className="space-y-5">
        <AdminPageHeader
          icon={Landmark}
          title="Retrait des Revenus Administrateur"
          subtitle="Décaissez vos commissions retraits, frais dépôts BRIDGE et recouvrements directement vers Mobile Money ou compte bancaire"
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate?.('/admin/commissions')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1A30] text-[#061224] dark:text-slate-100 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Percent className="w-3.5 h-3.5" />
                <span>Gérer les commissions</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate?.('/admin/finances')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#1B2F52] bg-white dark:bg-[#0D1A30] night:bg-[#081226] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Retour aux finances</span>
              </button>
            </div>
          }
        />

        <AdminPanelCard
          title="Décaissement instantané des revenus plateforme (0 % commission BRIDGE)"
          subtitle={`Montant minimum : ${formatMoney(minAdminWithdrawal, treasuryCurrency)} · Solde strictement isolé des portefeuilles clients`}
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="order-2 lg:order-1 lg:col-span-5 space-y-3">
              <div className="relative overflow-hidden rounded-[26px] bg-gradient-to-br from-[#050E1E] via-[#091E3F] to-[#0E316A] text-white p-6 space-y-3 border border-white/10 shadow-[0_18px_42px_rgba(6,18,36,0.22)] dark:shadow-none">
                <div className="pointer-events-none absolute -top-14 -right-14 w-44 h-44 rounded-full bg-[#1565FF]/35 blur-3xl" />
                <div className="pointer-events-none absolute -bottom-16 -left-10 w-36 h-36 rounded-full bg-[#0EA5E9]/25 blur-3xl" />
                <div className="relative flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-blue-200/85">
                    Revenus disponibles Administrateur
                  </span>
                  <button
                    type="button"
                    disabled={treasuryAvail < minAdminWithdrawal}
                    onClick={() => {
                      setWithdrawAmount(String(treasuryAvail));
                      setWithdrawError(null);
                    }}
                    className="px-3 py-1 text-[11px] font-bold bg-white/15 hover:bg-white/25 disabled:opacity-40 text-white rounded-full cursor-pointer transition-colors"
                  >
                    Tout retirer
                  </button>
                </div>
                <p className="relative font-display text-2xl sm:text-3xl font-extrabold tabular-nums">
                  {formatMoney(treasuryAvail, treasuryCurrency)}
                </p>
                {treasuryPending > 0 && (
                  <p className="relative text-[11px] text-amber-300 font-semibold tabular-nums">
                    En cours de décaissement : {formatMoney(treasuryPending, treasuryCurrency)}
                  </p>
                )}
                <div className="relative grid grid-cols-3 gap-2 pt-3 border-t border-white/15 text-[11px]">
                  <div>
                    <p className="text-blue-200/80">Comm. Retraits</p>
                    <p className="font-mono font-bold tabular-nums mt-0.5">
                      {formatMoney(withdrawalCommissionsTotal, treasuryCurrency)}
                    </p>
                  </div>
                  <div>
                    <p className="text-blue-200/80">Frais Dépôts</p>
                    <p className="font-mono font-bold tabular-nums mt-0.5">
                      {formatMoney(depositFeesTotal, treasuryCurrency)}
                    </p>
                  </div>
                  <div>
                    <p className="text-blue-200/80">Déjà retiré</p>
                    <p className="font-mono font-bold tabular-nums mt-0.5">
                      {formatMoney(treasuryWithdrawn, treasuryCurrency)}
                    </p>
                  </div>
                </div>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                Portefeuille revenus : <span className="font-mono font-semibold">{effectiveTreasuryUid || '—'}</span> · Commission BRIDGE : <span className="font-bold text-emerald-700 dark:text-emerald-400">0 %</span> · Minimum : <span className="font-mono font-semibold">{minAdminWithdrawal} FCFA</span>.
              </p>
            </div>

            <form onSubmit={handleAdminWithdrawSubmit} className="order-1 lg:order-2 lg:col-span-7 space-y-3">
              {withdrawError && (
                <div className="p-3 rounded-xl text-xs font-semibold bg-red-50 dark:bg-red-950/50 night:bg-red-950/50 text-red-800 dark:text-red-300 night:text-red-300 border border-red-200 dark:border-red-800/70">
                  {withdrawError}
                </div>
              )}

              {pendingAdminPayout && (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-amber-900 dark:text-amber-200">
                    <p className="font-bold">
                      Retrait transmis à l’agrégateur ({pendingAdminPayout.reference}) · Mode {pendingAdminPayout.mode}
                    </p>
                    <p className="mt-0.5">
                      {formatMoney(pendingAdminPayout.amount, pendingAdminPayout.currency)} réservés en attente de confirmation définitive vers {pendingAdminPayout.recipientName}.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={checkingPayout}
                    onClick={() => void verifyPendingAdminPayout(false)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-amber-700 hover:bg-amber-600 disabled:opacity-50 text-white rounded-lg shrink-0 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${checkingPayout ? 'animate-spin' : ''}`} />
                    <span>{checkingPayout ? 'Vérification...' : 'Vérifier statut'}</span>
                  </button>
                </div>
              )}

              {completedAdminTx && (
                <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 night:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-emerald-900 dark:text-emerald-200 night:text-emerald-200">
                    <p className="font-bold">
                      Retrait administrateur confirmé ({completedAdminTx.reference}) · Mode{' '}
                      {completedAdminMode}
                    </p>
                    <p className="mt-0.5">
                      {formatMoney(completedAdminTx.amount, completedAdminTx.currency)} transférés avec succès vers{' '}
                      {completedAdminTx.recipientName}.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => downloadTransactionReceiptPdf(completedAdminTx)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-emerald-700 hover:bg-emerald-600 text-white rounded-lg shrink-0 cursor-pointer"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    <span>Reçu PDF</span>
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">
                    Montant à retirer ({treasuryCurrency}) — Min. {minAdminWithdrawal}
                  </label>
                  <input
                    type="number"
                    min={minAdminWithdrawal}
                    step="any"
                    required
                    value={withdrawAmount}
                    onChange={(e) => setWithdrawAmount(e.target.value)}
                    placeholder={`Min ${minAdminWithdrawal} · Max ${treasuryAvail}`}
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">
                    Canal de décaissement
                  </label>
                  <select
                    value={withdrawMethod}
                    onChange={(e) => setWithdrawMethod(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
                  >
                    {PAYMENT_METHODS.map((pm) => (
                      <option key={pm.id} value={pm.id}>
                        {pm.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">
                    Numéro Mobile Money / RIB bancaire
                  </label>
                  <div className="relative">
                    <Smartphone className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                    <input
                      type="text"
                      required
                      value={recipientAccount}
                      onChange={(e) => setRecipientAccount(e.target.value)}
                      placeholder="+2376... ou IBAN / RIB"
                      className="w-full pl-9 pr-3.5 py-2.5 text-sm font-mono border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">
                    Titulaire du compte
                  </label>
                  <input
                    type="text"
                    required
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    placeholder="Nom complet"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                  Validation automatique via agrégateur · En cas d’échec, les fonds réservés sont libérés automatiquement.
                </span>
                <button
                  type="submit"
                  disabled={withdrawing || treasuryAvail < minAdminWithdrawal}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-[#1565FF] hover:bg-[#0D4FD6] disabled:opacity-50 text-white rounded-[12px] transition-colors cursor-pointer"
                >
                  <ArrowUpRight className="w-4 h-4" />
                  <span>{withdrawing ? 'Transmission...' : 'Retirer les revenus'}</span>
                </button>
              </div>
            </form>
          </div>
        </AdminPanelCard>

        {/* Dedicated Admin Withdrawal History Table */}
        <AdminPanelCard
          title={`Historique des retraits administrateur (${adminWithdrawalHistory.length})`}
          subtitle="Suivi en temps réel des décaissements effectués depuis le portefeuille revenus administrateur"
          noPadding
        >
          {adminWithdrawalHistory.length === 0 ? (
            <AdminEmptyState
              icon={Landmark}
              message="Aucun retrait administrateur effectué pour le moment."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F4F7FB] dark:bg-[#091426] border-b border-[#E2E9F5] dark:border-[#1B2F52] text-[11px] text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5">Référence</th>
                    <th className="px-4 py-2.5">Destination</th>
                    <th className="px-4 py-2.5">Canal</th>
                    <th className="px-4 py-2.5 text-right">Montant</th>
                    <th className="px-4 py-2.5">Statut</th>
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-4 py-2.5 text-right">Reçu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52]">
                  {adminWithdrawalHistory.map((tx) => (
                    <tr key={tx.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 font-mono font-bold text-[#061224] dark:text-slate-100">
                        {tx.reference}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300">
                        {tx.recipientName}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{tx.method}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold text-[#061224] dark:text-slate-100">
                        {formatMoney(tx.amount, tx.currency)}
                      </td>
                      <td className="px-4 py-2.5">
                        <StatusText status={tx.status} />
                      </td>
                      <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {new Date(tx.createdAt).toLocaleString('fr-FR')}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => downloadTransactionReceiptPdf(tx)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#1565FF] hover:underline cursor-pointer"
                        >
                          <FileDown className="w-3.5 h-3.5" />
                          <span>PDF</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </AdminPanelCard>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon={mode === 'finances' ? Landmark : ListOrdered}
        title={mode === 'finances' ? 'Finances, Trésorerie Admin & Grand Livre' : 'Supervision des Transactions'}
        subtitle={
          mode === 'finances'
            ? 'Pilotage des fonds générés, écritures comptables du Grand Livre et export CSV'
            : 'Validation des retraits, remboursements, écritures comptables et export CSV'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {mode === 'finances' && (
              <button
                type="button"
                onClick={() => onNavigate?.('/admin/finances/withdraw')}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-emerald-600 text-white rounded-full shadow-[0_8px_20px_rgba(5,150,105,0.24)] hover:bg-emerald-700 transition-colors cursor-pointer"
              >
                <ArrowUpRight className="w-4 h-4" />
                <span>Retirer la trésorerie</span>
              </button>
            )}
            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-[#1565FF] text-white rounded-full shadow-[0_8px_20px_rgba(21,101,255,0.24)] hover:bg-[#0D4FD6] transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Exporter CSV</span>
            </button>
          </div>
        }
      />

      <AdminKpiStrip items={kpis} />

      {mode === 'finances' && (
        <div className="relative overflow-hidden rounded-[24px] bg-gradient-to-br from-[#050E1E] via-[#091E3F] to-[#0E316A] text-white p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 border border-white/10 shadow-[0_18px_42px_rgba(6,18,36,0.22)] dark:shadow-none">
          <div className="pointer-events-none absolute -top-14 -right-14 w-44 h-44 rounded-full bg-[#1565FF]/35 blur-3xl" />
          <div className="relative space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-blue-200/85">
              Portefeuille Revenus Administrateur (Séparé des clients · 0 % commission)
            </p>
            <p className="font-display text-2xl sm:text-3xl font-extrabold tabular-nums">
              {formatMoney(treasuryAvail, treasuryCurrency)}
            </p>
            <p className="text-xs text-blue-100/80 tabular-nums">
              Commissions retraits : {formatMoney(withdrawalCommissionsTotal, treasuryCurrency)} · Frais dépôts :{' '}
              {formatMoney(depositFeesTotal, treasuryCurrency)} · Autres/dettes :{' '}
              {formatMoney(Math.max(0, generatedRevenueTotal - withdrawalCommissionsTotal - depositFeesTotal), treasuryCurrency)} · Déjà retiré :{' '}
              {formatMoney(treasuryWithdrawn, treasuryCurrency)}
            </p>
          </div>
          <div className="relative flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate?.('/admin/commissions')}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold bg-white/15 hover:bg-white/25 text-white rounded-full transition-colors cursor-pointer"
            >
              <Percent className="w-3.5 h-3.5" />
              <span>Commissions & Frais</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate?.('/admin/finances/withdraw')}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-bold bg-white text-[#061224] hover:bg-[#EEF4FF] rounded-full transition-colors cursor-pointer shadow-sm"
            >
              <ArrowUpRight className="w-4 h-4" />
              <span>Retirer les revenus</span>
            </button>
          </div>
        </div>
      )}

      <AdminFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher une référence, un expéditeur, un bénéficiaire..."
        filters={
          <>
            {mode === 'finances' && (
              <div className="inline-flex bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] border border-slate-200/70 dark:border-slate-800 night:border-[#152647] p-1 rounded-[12px]">
                <button
                  type="button"
                  onClick={() => setFinanceTab('transactions')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-[9px] cursor-pointer ${
                    financeTab === 'transactions'
                      ? 'bg-white dark:bg-[#132544] night:bg-[#102247] text-[#1565FF] dark:text-blue-400 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]'
                  }`}
                >
                  Opérations
                </button>
                <button
                  type="button"
                  onClick={() => setFinanceTab('treasury')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-[9px] cursor-pointer ${
                    financeTab === 'treasury'
                      ? 'bg-white dark:bg-[#132544] night:bg-[#102247] text-[#1565FF] dark:text-blue-400 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]'
                  }`}
                >
                  Trésorerie Admin ({treasuryTransactions.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFinanceTab('ledger')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-[9px] cursor-pointer ${
                    financeTab === 'ledger'
                      ? 'bg-white dark:bg-[#132544] night:bg-[#102247] text-[#1565FF] dark:text-blue-400 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]'
                  }`}
                >
                  Grand Livre ({ledgerEntries.length})
                </button>
              </div>
            )}
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-3.5 py-2.5 text-xs font-medium border border-slate-200 dark:border-slate-700 night:border-[#1B2F52] rounded-[12px] bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]"
            >
              <option value="ALL">Tous types</option>
              <option value="DEPOSIT">Dépôts</option>
              <option value="TRANSFER">Transferts</option>
              <option value="WITHDRAWAL">Retraits</option>
              <option value="PAYMENT_LINK">Liens de paiement</option>
              <option value="DEBT_REPAYMENT">Remboursements dettes</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3.5 py-2.5 text-xs font-medium border border-slate-200 dark:border-slate-700 night:border-[#1B2F52] rounded-[12px] bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]"
            >
              <option value="ALL">Tous statuts</option>
              <option value="COMPLETED">Réussies</option>
              <option value="PENDING">En attente</option>
              <option value="FAILED">Échouées</option>
              <option value="BLOCKED">Bloquées</option>
              <option value="REFUNDED">Remboursées</option>
            </select>
          </>
        }
      />

      {mode === 'finances' && financeTab === 'treasury' ? (
        <AdminPanelCard
          title={`Mouvements du Compte Administrateur (${treasuryTransactions.length})`}
          subtitle="Frais perçus, dettes recouvrées, comptes clients vidés et retraits administrateur"
          noPadding
        >
          {treasuryTransactions.length === 0 ? (
            <AdminEmptyState
              icon={Coins}
              message="Aucun mouvement enregistré sur le compte administrateur pour le moment."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] text-xs font-medium text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                  <tr>
                    <th className="px-4 py-3">Référence</th>
                    <th className="px-4 py-3">Opération</th>
                    <th className="px-4 py-3">Origine / Destination</th>
                    <th className="px-4 py-3 text-right">Montant</th>
                    <th className="px-4 py-3">Statut</th>
                    <th className="px-4 py-3">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] night:divide-[#1B2F52]">
                  {treasuryTransactions.map((tx) => (
                    <tr
                      key={tx.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 night:hover:bg-[#0E1C38]"
                    >
                      <td className="px-4 py-3 font-mono text-xs font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                        {tx.reference}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                        {tx.method}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                        {tx.senderName} → {tx.recipientName}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono tabular-nums font-bold ${
                          tx.type === 'WITHDRAWAL'
                            ? 'text-red-700 dark:text-red-400 night:text-red-400'
                            : 'text-emerald-700 dark:text-emerald-400 night:text-emerald-400'
                        }`}
                      >
                        {tx.type === 'WITHDRAWAL' ? '-' : '+'}
                        {formatMoney(tx.amount, tx.currency)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusText status={tx.status} />
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] tabular-nums">
                        {new Date(tx.createdAt).toLocaleString('fr-FR')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </AdminPanelCard>
      ) : mode === 'finances' && financeTab === 'ledger' ? (
        <AdminPanelCard title={`Écritures du Grand Livre (${filteredLedger.length})`} noPadding>
          {filteredLedger.length === 0 ? (
            <AdminEmptyState icon={BookOpen} message="Aucune écriture comptable enregistrée." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] text-xs font-medium text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                  <tr>
                    <th className="px-4 py-3">Référence</th>
                    <th className="px-4 py-3">Sens / Compte</th>
                    <th className="px-4 py-3">Description</th>
                    <th className="px-4 py-3 text-right">Montant</th>
                    <th className="px-4 py-3 text-right">Solde après</th>
                    <th className="px-4 py-3">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] night:divide-[#1B2F52]">
                  {filteredLedger.map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 night:hover:bg-[#0E1C38]">
                      <td className="px-4 py-3 font-mono text-xs font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                        {entry.reference}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <span
                          className={`font-bold ${
                            entry.entryType === 'CREDIT'
                              ? 'text-emerald-700 dark:text-emerald-400 night:text-emerald-400'
                              : 'text-red-700 dark:text-red-400 night:text-red-400'
                          }`}
                        >
                          {entry.entryType}
                        </span>
                        <span className="text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                          {' '}
                          · {entry.accountBucket}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                        {entry.description}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                        {formatMoney(entry.amount, entry.currency)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                        {formatMoney(entry.balanceAfter, entry.currency)}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] tabular-nums">
                        {new Date(entry.createdAt).toLocaleString('fr-FR')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </AdminPanelCard>
      ) : (
        <AdminPanelCard title={`Transactions (${filteredTransactions.length})`} noPadding>
          {filteredTransactions.length === 0 ? (
            <AdminEmptyState icon={ListOrdered} message="Aucune transaction ne correspond à vos filtres." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] text-xs font-medium text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                  <tr>
                    <th className="px-4 py-3">Référence</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Expéditeur / Destinataire</th>
                    <th className="px-4 py-3 text-right">Montant</th>
                    <th className="px-4 py-3 text-right">Frais</th>
                    <th className="px-4 py-3">Statut</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] night:divide-[#1B2F52]">
                  {filteredTransactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 night:hover:bg-[#0E1C38]">
                      <td className="px-4 py-3 font-mono text-xs font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                        {tx.reference}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                        {tx.type}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                        {tx.senderName} → {tx.recipientName}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                        {formatMoney(tx.amount, tx.currency)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                        {formatMoney(tx.fee, tx.currency)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusText status={tx.status} />
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                        {tx.status === 'PENDING' && tx.type === 'WITHDRAWAL' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleApproveWithdrawal(tx)}
                              className="px-2.5 py-1.5 text-xs font-bold bg-emerald-700 hover:bg-emerald-600 text-white rounded-lg cursor-pointer"
                            >
                              Approuver
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRejectWithdrawal(tx)}
                              className="px-2.5 py-1.5 text-xs font-semibold border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                            >
                              Rejeter
                            </button>
                          </>
                        )}
                        {tx.status === 'COMPLETED' && (
                          <button
                            type="button"
                            onClick={() => handleRefundTransaction(tx)}
                            className="px-2.5 py-1.5 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#1E3354] text-[#061224] dark:text-slate-200 night:text-[#E6EEFF] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 night:hover:bg-[#0E1C38] cursor-pointer"
                          >
                            Rembourser
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </AdminPanelCard>
      )}
    </div>
  );
};

