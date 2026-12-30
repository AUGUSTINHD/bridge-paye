import React, { useMemo, useState } from 'react';
import { collection, doc, getDocs, setDoc, updateDoc, runTransaction } from 'firebase/firestore';
import {
  Plus,
  Download,
  CheckCircle2,
  XCircle,
  ListOrdered,
  Landmark,
  Wallet as WalletIcon,
  Clock,
  BookOpen,
  FileWarning,
  ShieldCheck,
  QrCode,
  Coins,
  AlertTriangle,
  Eye,
  User,
  Camera,
  X,
  ZoomIn,
  ArrowUpRight,
  FileDown,
  Smartphone,
} from 'lucide-react';
import { authFetch, db, handleFirestoreError, OperationType } from '../../lib/firebase.ts';
import { notifyTelegramEvent } from '../../lib/telegram.ts';
import { PAYMENT_METHODS, formatMoney } from '../../data/catalog.ts';
import { executeAdminWithdrawal, generateReference } from '../../lib/ledger.ts';
import { calculateAdminWithdrawalSummary, resolveAdminTreasuryUid } from '../../lib/p2p.ts';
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
  DebtRecord,
  KycPhoto,
  KycSubmission,
  LedgerEntry,
  PaymentLink,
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
  systemSettings?: SystemSettings | null;
}

export const AdminTransactionsAndFinancesPage: React.FC<AdminTransactionsProps> = ({
  transactions,
  wallets,
  ledgerEntries,
  mode,
  systemSettings,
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
  const treasuryWithdrawn = Number(treasuryWallet?.totalWithdrawn || 0);

  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawMethod, setWithdrawMethod] = useState(PAYMENT_METHODS[0].id);
  const [recipientAccount, setRecipientAccount] = useState(() => adminProfile?.phone || '+237600000000');
  const [recipientName, setRecipientName] = useState(() =>
    adminProfile ? `${adminProfile.firstName} ${adminProfile.lastName}`.trim() : 'Administrateur BRIDGE',
  );
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  const [completedAdminTx, setCompletedAdminTx] = useState<TransactionRecord | null>(null);
  const [completedAdminMode, setCompletedAdminMode] = useState<'LIVE' | 'TEST' | null>(null);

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

  const totalAvailable = useMemo(
    () => wallets.reduce((s, w) => s + w.availableBalance, 0),
    [wallets],
  );
  const totalPending = useMemo(
    () => wallets.reduce((s, w) => s + w.pendingBalance, 0),
    [wallets],
  );
  const totalFees = useMemo(
    () => transactions.reduce((s, t) => s + t.fee, 0),
    [transactions],
  );

  const treasuryTransactions = useMemo(
    () => transactions.filter((t) => effectiveTreasuryUid && t.userId === effectiveTreasuryUid),
    [transactions, effectiveTreasuryUid],
  );
  const recoveredFromClientsTotal = useMemo(
    () =>
      treasuryTransactions
        .filter(
          (t) =>
            t.type === 'DEPOSIT' &&
            (t.method === 'Vidage compte client' || t.method === 'Prélèvement solde client'),
        )
        .reduce((s, t) => s + t.amount, 0),
    [treasuryTransactions],
  );
  const generatedRevenueTotal = useMemo(
    () =>
      treasuryTransactions
        .filter(
          (t) =>
            t.type !== 'WITHDRAWAL' &&
            t.method !== 'Vidage compte client' &&
            t.method !== 'Prélèvement solde client',
        )
        .reduce((s, t) => s + t.amount, 0),
    [treasuryTransactions],
  );

  const kpis: AdminKpiItem[] =
    mode === 'finances'
      ? [
          {
            label: 'Soldes disponibles clients',
            value: formatMoney(totalAvailable, 'XAF'),
            subtext: `${wallets.length} portefeuilles actifs`,
            tone: 'blue',
            icon: WalletIcon,
          },
          {
            label: 'Compte Admin (Retirable)',
            value: formatMoney(treasuryAvail, treasuryCurrency),
            subtext: `Frais/dettes : ${formatMoney(generatedRevenueTotal, treasuryCurrency)} · Vidés : ${formatMoney(recoveredFromClientsTotal, treasuryCurrency)}`,
            tone: 'emerald',
            icon: Coins,
          },
          {
            label: 'Soldes en attente',
            value: formatMoney(totalPending, 'XAF'),
            subtext: `Frais plateforme totaux : ${formatMoney(totalFees, 'XAF')}`,
            tone: 'amber',
            icon: Clock,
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

  const handleAdminWithdrawSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminProfile || !effectiveTreasuryUid) return;
    setWithdrawError(null);
    setCompletedAdminTx(null);

    const parsedAmt = Number(withdrawAmount);
    const summary = calculateAdminWithdrawalSummary(parsedAmt, treasuryAvail);
    if (!summary.valid) {
      setWithdrawError(summary.error || 'Montant invalide.');
      return;
    }
    if (recipientAccount.trim().length < 4) {
      setWithdrawError('Veuillez indiquer le numéro ou compte de réception administrateur.');
      return;
    }

    setWithdrawing(true);
    try {
      const idempotencyKey = `admw_${effectiveTreasuryUid}_${Date.now()}`;
      const payRes = await authFetch('/api/payments/payout', {
        method: 'POST',
        body: JSON.stringify({
          provider: systemSettings?.defaultPaymentProvider && systemSettings.defaultPaymentProvider !== 'custom' ? systemSettings.defaultPaymentProvider : 'bridgepay',
          reference: `ADMW-${Date.now()}`,
          idempotencyKey,
          amount: summary.netPayout,
          currency: treasuryCurrency,
          recipientAccount: recipientAccount.trim(),
          recipientName: recipientName.trim() || 'Administrateur BRIDGE',
          channel: withdrawMethod,
          country: adminProfile.country || 'CM',
        }),
      });
      const payData = await payRes.json();
      if (!payRes.ok) {
        throw new Error(payData.error || 'Échec du décaissement administrateur.');
      }

      const tx = await executeAdminWithdrawal({
        adminProfile,
        treasuryUid: effectiveTreasuryUid,
        amount: summary.amount,
        currency: treasuryCurrency,
        recipientName: recipientName.trim() || `${adminProfile.firstName} ${adminProfile.lastName}`.trim(),
        recipientAccount: recipientAccount.trim(),
        method: withdrawMethod,
        providerReference: payData.providerReference,
        idempotencyKey,
      });

      setCompletedAdminMode(payData.mode === 'LIVE' ? 'LIVE' : 'TEST');
      setCompletedAdminTx(tx);
      setWithdrawAmount('');
    } catch (err) {
      setWithdrawError(
        err instanceof Error ? err.message : 'Erreur lors du retrait du compte administrateur.',
      );
    } finally {
      setWithdrawing(false);
    }
  };

  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon={mode === 'finances' ? Landmark : ListOrdered}
        title={mode === 'finances' ? 'Finances, Trésorerie Admin & Grand Livre' : 'Supervision des Transactions'}
        subtitle={
          mode === 'finances'
            ? 'Retrait des fonds générés, fonds clients récupérés, écritures comptables et export CSV'
            : 'Validation des retraits, remboursements, écritures comptables et export CSV'
        }
        actions={
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold bg-[#0B1F3A] dark:bg-[#1D63ED] night:bg-[#1D63ED] text-white rounded-xl hover:bg-[#1D63ED] dark:hover:bg-blue-500 night:hover:bg-blue-500 transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Exporter CSV</span>
          </button>
        }
      />

      <AdminKpiStrip items={kpis} />

      {mode === 'finances' && (
        <AdminPanelCard
          title="Retrait du Compte Administrateur (Fonds générés & récupérés)"
          subtitle="Retirez directement les commissions collectées, les dettes recouvrées et les soldes prélevés ou vidés depuis les comptes clients"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 space-y-3">
              <div className="rounded-2xl bg-gradient-to-br from-[#0B1F3A] via-[#0F2A50] to-[#1D63ED] dark:from-slate-950 dark:via-[#0F1E3A] dark:to-[#1D63ED]/80 night:from-[#060C1B] night:via-[#0A1733] night:to-[#1D63ED]/70 text-white p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-blue-100">
                    Solde retirable Administrateur
                  </span>
                  <button
                    type="button"
                    disabled={treasuryAvail <= 0}
                    onClick={() => {
                      setWithdrawAmount(String(treasuryAvail));
                      setWithdrawError(null);
                    }}
                    className="px-2.5 py-1 text-[11px] font-bold bg-white/15 hover:bg-white/25 disabled:opacity-40 text-white rounded-lg cursor-pointer transition-colors"
                  >
                    Tout retirer
                  </button>
                </div>
                <p className="text-2xl sm:text-3xl font-mono font-extrabold tabular-nums">
                  {formatMoney(treasuryAvail, treasuryCurrency)}
                </p>
                <div className="grid grid-cols-3 gap-2 pt-3 border-t border-white/15 text-[11px]">
                  <div>
                    <p className="text-blue-200">Frais & dettes</p>
                    <p className="font-mono font-bold tabular-nums mt-0.5">
                      {formatMoney(generatedRevenueTotal, treasuryCurrency)}
                    </p>
                  </div>
                  <div>
                    <p className="text-blue-200">Comptes vidés</p>
                    <p className="font-mono font-bold tabular-nums mt-0.5">
                      {formatMoney(recoveredFromClientsTotal, treasuryCurrency)}
                    </p>
                  </div>
                  <div>
                    <p className="text-blue-200">Déjà retiré</p>
                    <p className="font-mono font-bold tabular-nums mt-0.5">
                      {formatMoney(treasuryWithdrawn, treasuryCurrency)}
                    </p>
                  </div>
                </div>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                Compte récepteur actif : <span className="font-mono font-semibold">{effectiveTreasuryUid || '—'}</span> · Frais de retrait admin : <span className="font-bold text-emerald-700 dark:text-emerald-400">0%</span>.
              </p>
            </div>

            <form onSubmit={handleAdminWithdrawSubmit} className="lg:col-span-7 space-y-3">
              {withdrawError && (
                <div className="p-3 rounded-xl text-xs font-semibold bg-red-50 dark:bg-red-950/50 night:bg-red-950/50 text-red-800 dark:text-red-300 night:text-red-300 border border-red-200 dark:border-red-800/70">
                  {withdrawError}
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
                      {formatMoney(completedAdminTx.amount, completedAdminTx.currency)} versés vers{' '}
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
                    Montant à retirer ({treasuryCurrency})
                  </label>
                  <input
                    type="number"
                    min={1}
                    step="any"
                    required
                    value={withdrawAmount}
                    onChange={(e) => setWithdrawAmount(e.target.value)}
                    placeholder={`Max : ${treasuryAvail}`}
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">
                    Canal de décaissement
                  </label>
                  <select
                    value={withdrawMethod}
                    onChange={(e) => setWithdrawMethod(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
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
                    Compte / Téléphone récepteur
                  </label>
                  <div className="relative">
                    <Smartphone className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                    <input
                      type="text"
                      required
                      value={recipientAccount}
                      onChange={(e) => setRecipientAccount(e.target.value)}
                      placeholder="+2376..."
                      className="w-full pl-9 pr-3.5 py-2.5 text-sm font-mono border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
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
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                  Décaissement direct sans plafond KYC client ni frais supplémentaires.
                </span>
                <button
                  type="submit"
                  disabled={withdrawing || treasuryAvail <= 0}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold bg-[#1D63ED] hover:bg-[#0B1F3A] dark:hover:bg-blue-500 night:hover:bg-blue-500 disabled:opacity-50 text-white rounded-xl transition-colors cursor-pointer"
                >
                  <ArrowUpRight className="w-4 h-4" />
                  <span>{withdrawing ? 'Décaissement en cours...' : 'Retirer les fonds générés'}</span>
                </button>
              </div>
            </form>
          </div>
        </AdminPanelCard>
      )}

      <AdminFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher une référence, un expéditeur, un bénéficiaire..."
        filters={
          <>
            {mode === 'finances' && (
              <div className="inline-flex bg-slate-100 dark:bg-slate-800 night:bg-[#070D1B] p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => setFinanceTab('transactions')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                    financeTab === 'transactions'
                      ? 'bg-white dark:bg-slate-900 night:bg-[#101A33] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 night:text-[#8DA2CB]'
                  }`}
                >
                  Opérations
                </button>
                <button
                  type="button"
                  onClick={() => setFinanceTab('treasury')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                    financeTab === 'treasury'
                      ? 'bg-white dark:bg-slate-900 night:bg-[#101A33] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 night:text-[#8DA2CB]'
                  }`}
                >
                  Trésorerie Admin ({treasuryTransactions.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFinanceTab('ledger')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                    financeTab === 'ledger'
                      ? 'bg-white dark:bg-slate-900 night:bg-[#101A33] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 night:text-[#8DA2CB]'
                  }`}
                >
                  Grand Livre ({ledgerEntries.length})
                </button>
              </div>
            )}
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-3 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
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
              className="px-3 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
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
                <thead className="bg-slate-50 dark:bg-slate-800/70 night:bg-[#070D1B] border-b border-slate-100 dark:border-slate-800 night:border-[#1E2E4F] text-xs font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                  <tr>
                    <th className="px-4 py-3">Référence</th>
                    <th className="px-4 py-3">Opération</th>
                    <th className="px-4 py-3">Origine / Destination</th>
                    <th className="px-4 py-3 text-right">Montant</th>
                    <th className="px-4 py-3">Statut</th>
                    <th className="px-4 py-3">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 night:divide-[#1E2E4F]">
                  {treasuryTransactions.map((tx) => (
                    <tr
                      key={tx.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 night:hover:bg-[#101A33]"
                    >
                      <td className="px-4 py-3 font-mono text-xs font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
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
                <thead className="bg-slate-50 dark:bg-slate-800/70 night:bg-[#070D1B] border-b border-slate-100 dark:border-slate-800 night:border-[#1E2E4F] text-xs font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                  <tr>
                    <th className="px-4 py-3">Référence</th>
                    <th className="px-4 py-3">Sens / Compte</th>
                    <th className="px-4 py-3">Description</th>
                    <th className="px-4 py-3 text-right">Montant</th>
                    <th className="px-4 py-3 text-right">Solde après</th>
                    <th className="px-4 py-3">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 night:divide-[#1E2E4F]">
                  {filteredLedger.map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 night:hover:bg-[#101A33]">
                      <td className="px-4 py-3 font-mono text-xs font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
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
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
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
                <thead className="bg-slate-50 dark:bg-slate-800/70 night:bg-[#070D1B] border-b border-slate-100 dark:border-slate-800 night:border-[#1E2E4F] text-xs font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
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
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 night:divide-[#1E2E4F]">
                  {filteredTransactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 night:hover:bg-[#101A33]">
                      <td className="px-4 py-3 font-mono text-xs font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                        {tx.reference}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                        {tx.type}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                        {tx.senderName} → {tx.recipientName}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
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
                            className="px-2.5 py-1.5 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#25365C] text-[#0B1F3A] dark:text-slate-200 night:text-[#E6EEFF] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 night:hover:bg-[#101A33] cursor-pointer"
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

interface AdminDebtsProps {
  debts: DebtRecord[];
  users: UserProfile[];
}

export const AdminDebtsPage: React.FC<AdminDebtsProps> = ({ debts, users }) => {
  const { profile: adminProfile } = useAuth();
  const [showForm, setShowForm] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [form, setForm] = useState({
    userId: '',
    amount: '50000',
    currency: 'XAF',
    reason: '',
    description: '',
    dueDate: '',
    reference: '',
    attachmentName: '',
  });
  const [saving, setSaving] = useState(false);

  const filteredDebts = debts.filter((d) => {
    if (statusFilter !== 'ALL' && d.status !== statusFilter) return false;
    return `${d.reference} ${d.userName || ''} ${d.userEmail || ''} ${d.reason}`
      .toLowerCase()
      .includes(search.toLowerCase());
  });

  const totalInitial = debts.reduce((s, d) => s + d.initialAmount, 0);
  const totalPaid = debts.reduce((s, d) => s + d.paidAmount, 0);
  const totalRemaining = debts.reduce((s, d) => s + d.remainingAmount, 0);
  const overdueCount = debts.filter((d) => d.status === 'OVERDUE' || d.status === 'DISPUTED').length;

  const kpis: AdminKpiItem[] = [
    {
      label: 'Créances émises',
      value: formatMoney(totalInitial, 'XAF'),
      subtext: `${debts.length} dossiers enregistrés`,
      tone: 'blue',
      icon: FileWarning,
    },
    {
      label: 'Montant recouvré',
      value: formatMoney(totalPaid, 'XAF'),
      subtext: `${debts.filter((d) => d.status === 'PAID').length} créances soldées`,
      tone: 'emerald',
      icon: CheckCircle2,
    },
    {
      label: 'Restant à recouvrer',
      value: formatMoney(totalRemaining, 'XAF'),
      subtext: 'Encours client actif',
      tone: 'violet',
      icon: Coins,
    },
    {
      label: 'En retard / Litiges',
      value: overdueCount,
      subtext: 'Nécessitent une relance',
      tone: 'amber',
      icon: AlertTriangle,
    },
  ];

  const handleCreateDebt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminProfile) return;
    const targetUser = users.find((u) => u.uid === form.userId);
    if (!targetUser) return;

    setSaving(true);
    try {
      const now = new Date().toISOString();
      const debtId = `dbt_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      const amountNum = Number(form.amount);
      const reference = form.reference.trim() || generateReference('DBT');

      const newDebt: DebtRecord = {
        id: debtId,
        userId: targetUser.uid,
        userEmail: targetUser.email,
        userName: `${targetUser.firstName} ${targetUser.lastName}`.trim(),
        reference,
        initialAmount: amountNum,
        paidAmount: 0,
        remainingAmount: amountNum,
        currency: form.currency,
        reason: form.reason.trim(),
        description: form.description.trim(),
        dueDate: form.dueDate || now.slice(0, 10),
        status: 'PENDING',
        attachmentName: form.attachmentName.trim(),
        createdByAdminId: adminProfile.uid,
        createdAt: now,
        updatedAt: now,
      };

      await setDoc(doc(db, 'debts', debtId), newDebt);

      const notifId = `ntf_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      await setDoc(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: targetUser.uid,
        category: 'DEBT',
        title: 'Nouvelle dette enregistrée',
        message: `Une dette de ${amountNum} ${form.currency} (${reference}) : ${form.reason.trim()}.`,
        read: false,
        createdAt: now,
      });

      const auditId = `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      await setDoc(doc(db, 'audit_logs', auditId), {
        id: auditId,
        actorId: adminProfile.uid,
        actorEmail: adminProfile.email,
        actorRole: 'FINANCE',
        action: 'ADMIN_CREATE_DEBT',
        targetType: 'DEBT',
        targetId: debtId,
        oldValue: 'aucune',
        newValue: `${amountNum} ${form.currency}`,
        reason: form.reason.trim(),
        createdAt: now,
      });

      setShowForm(false);
      setForm({
        userId: '',
        amount: '50000',
        currency: 'XAF',
        reason: '',
        description: '',
        dueDate: '',
        reference: '',
        attachmentName: '',
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'debts');
    } finally {
      setSaving(false);
    }
  };

  const handleCancelDebt = async (debt: DebtRecord) => {
    if (!adminProfile) return;
    const now = new Date().toISOString();
    try {
      await updateDoc(doc(db, 'debts', debt.id), {
        status: 'CANCELLED',
        remainingAmount: 0,
        updatedAt: now,
      });
      const auditId = `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      await setDoc(doc(db, 'audit_logs', auditId), {
        id: auditId,
        actorId: adminProfile.uid,
        actorEmail: adminProfile.email,
        actorRole: 'FINANCE',
        action: 'ADMIN_CANCEL_DEBT',
        targetType: 'DEBT',
        targetId: debt.id,
        oldValue: debt.status,
        newValue: 'CANCELLED',
        reason: 'Annulation administrative de la créance',
        createdAt: now,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `debts/${debt.id}`);
    }
  };

  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon={FileWarning}
        title="Gestion des dettes clients"
        subtitle="Attribuez une créance, suivez les remboursements et auditez chaque ajustement"
        actions={
          <button
            type="button"
            onClick={() => setShowForm((p) => !p)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold bg-[#1D63ED] text-white rounded-xl hover:bg-[#0B1F3A] transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{showForm ? 'Fermer le formulaire' : 'Créer une dette'}</span>
          </button>
        }
      />

      <AdminKpiStrip items={kpis} />

      {showForm && (
        <AdminPanelCard title="Nouvelle créance client" subtitle="Notification automatique envoyée au client">
          <form onSubmit={handleCreateDebt} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">
                  Client *
                </label>
                <select
                  required
                  value={form.userId}
                  onChange={(e) => setForm({ ...form, userId: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
                >
                  <option value="">-- Sélectionner un client --</option>
                  {users.map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.firstName} {u.lastName} ({u.email})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">
                  Montant *
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">
                  Devise
                </label>
                <select
                  value={form.currency}
                  onChange={(e) => setForm({ ...form, currency: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
                >
                  <option value="XAF">XAF</option>
                  <option value="XOF">XOF</option>
                  <option value="NGN">NGN</option>
                  <option value="GHS">GHS</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">
                  Motif *
                </label>
                <input
                  type="text"
                  required
                  value={form.reason}
                  onChange={(e) => setForm({ ...form, reason: e.target.value })}
                  placeholder="Ex: Avance de trésorerie"
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">
                  Échéance *
                </label>
                <input
                  type="date"
                  required
                  value={form.dueDate}
                  onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">
                  Référence
                </label>
                <input
                  type="text"
                  value={form.reference}
                  onChange={(e) => setForm({ ...form, reference: e.target.value })}
                  placeholder="Auto-générée si vide"
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">
                Description
              </label>
              <textarea
                rows={2}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-4 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#25365C] text-[#0B1F3A] dark:text-slate-200 night:text-[#E6EEFF] rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#101A33] cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 text-xs font-bold bg-[#0B1F3A] dark:bg-[#1D63ED] night:bg-[#1D63ED] hover:bg-[#1D63ED] dark:hover:bg-blue-500 night:hover:bg-blue-500 text-white rounded-xl cursor-pointer"
              >
                {saving ? 'Enregistrement...' : 'Créer la dette'}
              </button>
            </div>
          </form>
        </AdminPanelCard>
      )}

      <AdminFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher une créance par référence, client ou motif..."
        filters={
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
          >
            <option value="ALL">Tous statuts</option>
            <option value="PENDING">En attente</option>
            <option value="PARTIAL">Partielles</option>
            <option value="OVERDUE">En retard</option>
            <option value="PAID">Soldées</option>
            <option value="CANCELLED">Annulées</option>
          </select>
        }
      />

      <AdminPanelCard title={`Portefeuille des dettes (${filteredDebts.length})`} noPadding>
        {filteredDebts.length === 0 ? (
          <AdminEmptyState icon={FileWarning} message="Aucune dette client enregistrée." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/70 night:bg-[#070D1B] border-b border-slate-100 dark:border-slate-800 night:border-[#1E2E4F] text-xs font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                <tr>
                  <th className="px-4 py-3">Référence / Client</th>
                  <th className="px-4 py-3">Motif</th>
                  <th className="px-4 py-3 text-right">Initial</th>
                  <th className="px-4 py-3 text-right">Restant</th>
                  <th className="px-4 py-3">Échéance</th>
                  <th className="px-4 py-3">Statut</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 night:divide-[#1E2E4F]">
                {filteredDebts.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 night:hover:bg-[#101A33]">
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                        {d.reference}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                        {d.userName || d.userEmail || d.userId}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                      {d.reason}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-[#0B1F3A] dark:text-slate-200 night:text-[#E6EEFF]">
                      {formatMoney(d.initialAmount, d.currency)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-red-700 dark:text-red-400 night:text-red-400">
                      {formatMoney(d.remainingAmount, d.currency)}
                    </td>
                    <td className="px-4 py-3 text-xs tabular-nums text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                      {d.dueDate}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText status={d.status} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      {d.status !== 'PAID' && d.status !== 'CANCELLED' && (
                        <button
                          type="button"
                          onClick={() => handleCancelDebt(d)}
                          className="px-2.5 py-1.5 text-xs font-semibold text-red-700 dark:text-red-400 night:text-red-400 border border-red-200 dark:border-red-800/70 night:border-red-800/70 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/50 night:hover:bg-red-950/50 cursor-pointer"
                        >
                          Annuler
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
    </div>
  );
};

export const AdminKycPage: React.FC<{
  submissions: KycSubmission[];
  users?: UserProfile[];
}> = ({ submissions, users = [] }) => {
  const { profile: adminProfile } = useAuth();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const [inspectingSub, setInspectingSub] = useState<KycSubmission | null>(null);
  const [loadedPhotos, setLoadedPhotos] = useState<KycPhoto[]>([]);
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [photosError, setPhotosError] = useState<string | null>(null);
  const [decisionNote, setDecisionNote] = useState('');
  const [zoomedPhoto, setZoomedPhoto] = useState<KycPhoto | null>(null);
  const [submittingDecision, setSubmittingDecision] = useState(false);

  const filtered = submissions.filter((s) => {
    if (statusFilter !== 'ALL' && s.status !== statusFilter) return false;
    return `${s.userName} ${s.documentType} ${s.documentNumber} ${s.country}`
      .toLowerCase()
      .includes(search.toLowerCase());
  });

  const kpis: AdminKpiItem[] = [
    {
      label: 'Total dossiers KYC',
      value: submissions.length,
      subtext: 'Demandes d’identité reçues',
      tone: 'blue',
      icon: ShieldCheck,
    },
    {
      label: 'Dossiers validés',
      value: submissions.filter((s) => s.status === 'VERIFIED').length,
      subtext: 'Plafonds niveau 2 activés',
      tone: 'emerald',
      icon: CheckCircle2,
    },
    {
      label: 'En attente de revue',
      value: submissions.filter((s) => s.status === 'PENDING').length,
      subtext: 'À traiter par conformité',
      tone: 'violet',
      icon: Clock,
    },
    {
      label: 'Compléments / Refusés',
      value: submissions.filter((s) => s.status === 'MORE_INFO' || s.status === 'REJECTED').length,
      subtext: 'Justificatifs invalides ou requis',
      tone: 'amber',
      icon: XCircle,
    },
  ];

  const openInspection = async (sub: KycSubmission) => {
    setInspectingSub(sub);
    setDecisionNote(sub.reviewNotes || '');
    setLoadedPhotos([]);
    setPhotosError(null);
    setZoomedPhoto(null);
    setLoadingPhotos(true);
    try {
      const snap = await getDocs(collection(db, 'kyc_submissions', sub.id, 'photos'));
      const order: Record<string, number> = { front: 0, back: 1, selfie: 2 };
      const photos = snap.docs
        .map((d) => d.data() as KycPhoto)
        .sort((a, b) => (order[a.id] ?? 9) - (order[b.id] ?? 9));
      setLoadedPhotos(photos);
    } catch (err) {
      setPhotosError('Impossible de charger les pièces jointes photographiques de ce dossier.');
      handleFirestoreError(err, OperationType.LIST, `kyc_submissions/${sub.id}/photos`);
    } finally {
      setLoadingPhotos(false);
    }
  };

  const reviewKyc = async (
    sub: KycSubmission,
    decision: 'VERIFIED' | 'REJECTED' | 'MORE_INFO',
    customNote?: string,
  ) => {
    if (!adminProfile) return;
    const now = new Date().toISOString();
    const defaultNote =
      decision === 'VERIFIED'
        ? 'Document et identité approuvés par conformité BRIDGE'
        : decision === 'MORE_INFO'
          ? 'Merci de fournir un justificatif complémentaire plus lisible'
          : 'Document non lisible, expiré ou non conforme';
    const finalNote = (customNote ?? '').trim() || defaultNote;

    setSubmittingDecision(true);
    try {
      await updateDoc(doc(db, 'kyc_submissions', sub.id), {
        status: decision,
        reviewedBy: adminProfile.uid,
        reviewNotes: finalNote,
        updatedAt: now,
      });

      await updateDoc(doc(db, 'users', sub.userId), {
        kycStatus: decision,
        kycLevel: decision === 'VERIFIED' ? 2 : 0,
        updatedAt: now,
      });

      const notifId = `ntf_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      await setDoc(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: sub.userId,
        category: 'KYC',
        title: 'Décision KYC',
        message: `Votre dossier KYC (${sub.documentType}) a reçu le statut : ${decision}. ${finalNote}`,
        read: false,
        createdAt: now,
      });

      const auditId = `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      await setDoc(doc(db, 'audit_logs', auditId), {
        id: auditId,
        actorId: adminProfile.uid,
        actorEmail: adminProfile.email,
        actorRole: 'KYC',
        action: `KYC_${decision}`,
        targetType: 'KYC_SUBMISSION',
        targetId: sub.id,
        oldValue: sub.status,
        newValue: decision,
        reason: `Revue KYC client ${sub.userName} : ${finalNote}`,
        createdAt: now,
      });

      notifyTelegramEvent({
        type:
          decision === 'VERIFIED'
            ? 'KYC_APPROVED'
            : decision === 'REJECTED'
              ? 'KYC_REJECTED'
              : 'KYC_DECISION',
        title:
          decision === 'VERIFIED'
            ? 'Dossier KYC approuvé'
            : decision === 'REJECTED'
              ? 'Dossier KYC refusé'
              : 'Complément KYC demandé',
        reference: sub.id,
        method: sub.documentType,
        status: decision,
        targetUserId: sub.userId,
        targetUserName: sub.userName,
        details: finalNote.slice(0, 200),
      });

      setInspectingSub(null);
      setZoomedPhoto(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `kyc_submissions/${sub.id}`);
    } finally {
      setSubmittingDecision(false);
    }
  };

  const matchedUser = useMemo(
    () => (inspectingSub ? users.find((u) => u.uid === inspectingSub.userId) : undefined),
    [inspectingSub, users],
  );

  const renderAttachmentSummary = (s: KycSubmission) => {
    const parts = [
      s.hasFrontPhoto && 'Recto',
      s.hasBackPhoto && 'Verso',
      s.hasSelfiePhoto && 'Visage',
    ].filter(Boolean) as string[];
    if (parts.length > 0) return parts.join(' · ');
    return s.selfieAttached ? 'Selfie déclaré' : 'Sans photo';
  };

  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon={ShieldCheck}
        title="Revue des dossiers KYC"
        subtitle="Visualisez l’identité du client, ses pièces et son selfie avant toute décision"
      />

      <AdminKpiStrip items={kpis} />

      <AdminFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher par client, numéro de pièce ou pays..."
        filters={
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
          >
            <option value="ALL">Tous statuts</option>
            <option value="PENDING">En attente</option>
            <option value="VERIFIED">Vérifiés</option>
            <option value="MORE_INFO">Complément requis</option>
            <option value="REJECTED">Refusés</option>
          </select>
        }
      />

      <AdminPanelCard title={`Dossiers soumis (${filtered.length})`} noPadding>
        {filtered.length === 0 ? (
          <AdminEmptyState icon={ShieldCheck} message="Aucun dossier KYC soumis pour ces critères." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/70 night:bg-[#070D1B] border-b border-slate-100 dark:border-slate-800 night:border-[#1E2E4F] text-xs font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                <tr>
                  <th className="px-4 py-3">Client</th>
                  <th className="px-4 py-3">Document</th>
                  <th className="px-4 py-3">Pièces jointes</th>
                  <th className="px-4 py-3">Pays</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Statut</th>
                  <th className="px-4 py-3 text-right">Inspection & décision</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 night:divide-[#1E2E4F]">
                {filtered.map((s) => (
                  <tr
                    key={s.id}
                    onClick={() => openInspection(s)}
                    className="hover:bg-slate-50/90 dark:hover:bg-slate-800/50 night:hover:bg-[#101A33] cursor-pointer transition-colors"
                  >
                    <td className="px-4 py-3 font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                      {s.userName}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                      {s.documentType} · {s.documentNumber}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <Camera className="w-3.5 h-3.5 text-[#1D63ED] dark:text-blue-400 night:text-blue-400" />
                        {renderAttachmentSummary(s)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-[#0B1F3A] dark:text-slate-200 night:text-[#E6EEFF]">
                      {s.country}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] tabular-nums">
                      {new Date(s.createdAt).toLocaleDateString('fr-FR')}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText status={s.status} />
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openInspection(s);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-[#1D63ED] text-white rounded-lg hover:bg-[#0B1F3A] dark:hover:bg-blue-500 night:hover:bg-blue-500 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Examiner & décider</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </AdminPanelCard>

      {inspectingSub && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
          <div className="w-full max-w-4xl max-h-[92vh] overflow-y-auto bg-white dark:bg-slate-900 night:bg-[#0B1224] rounded-2xl border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] shadow-2xl">
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 night:border-[#1E2E4F] flex items-center justify-between sticky top-0 bg-white dark:bg-slate-900 night:bg-[#0B1224] z-10">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/70 night:bg-blue-950/70 text-[#1D63ED] dark:text-blue-400 night:text-blue-400 flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] text-base">
                    Vérification KYC — {inspectingSub.userName}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                    Dossier {inspectingSub.id} · soumis le{' '}
                    {new Date(inspectingSub.createdAt).toLocaleString('fr-FR')}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <StatusText status={inspectingSub.status} />
                <button
                  type="button"
                  onClick={() => {
                    setInspectingSub(null);
                    setZoomedPhoto(null);
                  }}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 night:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 night:hover:bg-[#101A33] cursor-pointer"
                  aria-label="Fermer la fenêtre d’examen"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-6 space-y-6">
              {/* 1. Profil complet du client */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] bg-slate-50/60 dark:bg-slate-800/50 night:bg-[#070D1B] p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] uppercase tracking-wide">
                  <User className="w-4 h-4 text-[#1D63ED] dark:text-blue-400 night:text-blue-400" />
                  <span>Informations du profil client</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 night:text-[#6E85B3] block">Nom complet</span>
                    <span className="font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                      {matchedUser
                        ? `${matchedUser.firstName} ${matchedUser.lastName}`.trim()
                        : inspectingSub.userName}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 night:text-[#6E85B3] block">E-mail</span>
                    <span className="font-medium text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] break-all">
                      {matchedUser?.email || 'Non renseigné'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 night:text-[#6E85B3] block">Téléphone</span>
                    <span className="font-mono font-medium text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                      {matchedUser?.phone || 'Non renseigné'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 night:text-[#6E85B3] block">Pays & Ville</span>
                    <span className="font-medium text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                      {matchedUser?.country || inspectingSub.country}
                      {matchedUser?.city ? ` · ${matchedUser.city}` : ''}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 night:text-[#6E85B3] block">Date de naissance</span>
                    <span className="font-medium text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                      {matchedUser?.birthDate || 'Non renseignée'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 night:text-[#6E85B3] block">Statut du compte</span>
                    <span className="font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                      {matchedUser?.accountStatus || 'ACTIVE'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 night:text-[#6E85B3] block">Niveau KYC actuel</span>
                    <span className="font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                      Niveau {matchedUser?.kycLevel ?? 0} ({matchedUser?.kycStatus || 'UNVERIFIED'})
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 night:text-[#6E85B3] block">Score de risque</span>
                    <span className="font-mono font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                      {matchedUser ? `${matchedUser.riskScore} / 100` : 'N/A'}
                    </span>
                  </div>
                </div>
              </div>

              {/* 2. Détails de la pièce soumise */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] bg-white dark:bg-slate-950/60 night:bg-[#070D1B] p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] uppercase tracking-wide">
                  <ShieldCheck className="w-4 h-4 text-[#1D63ED] dark:text-blue-400 night:text-blue-400" />
                  <span>Données déclarées sur la pièce</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 night:text-[#6E85B3] block">Type de pièce</span>
                    <span className="font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                      {inspectingSub.documentType}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 night:text-[#6E85B3] block">Numéro de pièce</span>
                    <span className="font-mono font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                      {inspectingSub.documentNumber}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 night:text-[#6E85B3] block">Pays d’émission</span>
                    <span className="font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                      {inspectingSub.country}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 night:text-[#6E85B3] block">Dernière mise à jour</span>
                    <span className="font-medium text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] tabular-nums">
                      {new Date(inspectingSub.updatedAt).toLocaleString('fr-FR')}
                    </span>
                  </div>
                </div>
                {inspectingSub.notes && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 night:border-[#1E2E4F] text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                    <span className="font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                      Précisions du client :{' '}
                    </span>
                    {inspectingSub.notes}
                  </div>
                )}
              </div>

              {/* 3. Photos de la pièce et du visage */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] uppercase tracking-wide">
                    <Camera className="w-4 h-4 text-[#1D63ED] dark:text-blue-400 night:text-blue-400" />
                    <span>Pièces photographiques & selfie visage</span>
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                    Cliquez sur une photo pour l’agrandir
                  </span>
                </div>

                {loadingPhotos ? (
                  <div className="p-8 rounded-xl border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] bg-slate-50 dark:bg-slate-800/50 night:bg-[#070D1B] text-center text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                    Chargement des photos de la pièce et du visage...
                  </div>
                ) : photosError ? (
                  <div className="p-4 rounded-xl border border-red-200 dark:border-red-800/70 night:border-red-800/70 bg-red-50 dark:bg-red-950/50 night:bg-red-950/50 text-xs text-red-700 dark:text-red-300 night:text-red-300">
                    {photosError}
                  </div>
                ) : loadedPhotos.length === 0 ? (
                  <div className="p-5 rounded-xl border border-amber-200 dark:border-amber-800/70 night:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/40 night:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200 night:text-amber-200">
                    Aucune photo n’a été jointe à cet ancien dossier déclaratif. Demandez un complément
                    d’information (« Infos+ ») si vous souhaitez recevoir les photos de la pièce et du visage.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {loadedPhotos.map((ph) => (
                      <button
                        key={ph.id}
                        type="button"
                        onClick={() => setZoomedPhoto(ph)}
                        className="group text-left rounded-xl border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] overflow-hidden bg-slate-50 dark:bg-slate-950 night:bg-[#070D1B] hover:border-[#1D63ED] transition-colors cursor-pointer"
                      >
                        <div className="relative aspect-[4/3] bg-slate-900/5 dark:bg-slate-950 night:bg-[#060B17]">
                          <img
                            src={ph.dataUrl}
                            alt={ph.label}
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-950/75 text-white text-[11px] font-semibold opacity-90 group-hover:opacity-100">
                            <ZoomIn className="w-3 h-3" />
                            Agrandir
                          </span>
                        </div>
                        <div className="px-3.5 py-2.5 flex items-center justify-between text-xs bg-white dark:bg-slate-900 night:bg-[#0B1224] border-t border-slate-100 dark:border-slate-800 night:border-[#1E2E4F]">
                          <span className="font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                            {ph.label}
                          </span>
                          <span className="text-[11px] text-slate-400 dark:text-slate-500 night:text-[#6E85B3] tabular-nums">
                            {Math.round(ph.sizeBytes / 1024)} Ko
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* 4. Note de conformité & confirmation */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] bg-slate-50/70 dark:bg-slate-800/50 night:bg-[#070D1B] p-4 space-y-4">
                <div>
                  <label className="block text-xs font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] mb-1.5">
                    Note de décision conformité (transmise au client et journalisée)
                  </label>
                  <textarea
                    rows={2}
                    value={decisionNote}
                    onChange={(e) => setDecisionNote(e.target.value)}
                    placeholder="Ex. Pièce valide et selfie conforme à la photo d’identité."
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-white dark:bg-slate-950 night:bg-[#0B1224] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2.5">
                  <button
                    type="button"
                    disabled={submittingDecision}
                    onClick={() => {
                      setInspectingSub(null);
                      setZoomedPhoto(null);
                    }}
                    className="px-4 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-900 night:bg-[#0B1224] text-slate-700 dark:text-slate-200 night:text-[#E6EEFF] rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 night:hover:bg-[#101A33] cursor-pointer"
                  >
                    Fermer sans modifier
                  </button>
                  <button
                    type="button"
                    disabled={submittingDecision}
                    onClick={() => reviewKyc(inspectingSub, 'REJECTED', decisionNote)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-red-700 dark:text-red-300 night:text-red-300 bg-white dark:bg-red-950/40 night:bg-red-950/40 border border-red-200 dark:border-red-800/70 night:border-red-800/70 rounded-xl hover:bg-red-50 dark:hover:bg-red-950/70 night:hover:bg-red-950/70 disabled:opacity-50 cursor-pointer"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>Refuser le dossier</span>
                  </button>
                  <button
                    type="button"
                    disabled={submittingDecision}
                    onClick={() => reviewKyc(inspectingSub, 'MORE_INFO', decisionNote)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold border border-amber-300 dark:border-amber-800/70 night:border-amber-800/70 bg-amber-50 dark:bg-amber-950/50 night:bg-amber-950/50 text-amber-900 dark:text-amber-300 night:text-amber-300 rounded-xl hover:bg-amber-100 dark:hover:bg-amber-900/50 night:hover:bg-amber-900/50 disabled:opacity-50 cursor-pointer"
                  >
                    <Clock className="w-4 h-4" />
                    <span>Demander Infos+</span>
                  </button>
                  <button
                    type="button"
                    disabled={submittingDecision}
                    onClick={() => reviewKyc(inspectingSub, 'VERIFIED', decisionNote)}
                    className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold bg-emerald-700 text-white rounded-xl hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{submittingDecision ? 'Enregistrement...' : 'Confirmer & valider le KYC'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {zoomedPhoto && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/85 p-4"
          onClick={() => setZoomedPhoto(null)}
        >
          <div
            className="relative max-w-4xl w-full bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 night:border-[#1E2E4F] flex items-center justify-between">
              <p className="text-sm font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                {zoomedPhoto.label}
              </p>
              <button
                type="button"
                onClick={() => setZoomedPhoto(null)}
                className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] hover:bg-slate-100 dark:hover:bg-slate-800 night:hover:bg-[#101A33] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-slate-950 flex items-center justify-center max-h-[78vh]">
              <img
                src={zoomedPhoto.dataUrl}
                alt={zoomedPhoto.label}
                className="max-h-[78vh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const AdminPaymentLinksPage: React.FC<{ paymentLinks: PaymentLink[] }> = ({
  paymentLinks,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const filtered = paymentLinks.filter((l) => {
    if (statusFilter !== 'ALL' && l.status !== statusFilter) return false;
    return `${l.sellerName} ${l.title} ${l.token} ${l.reference}`
      .toLowerCase()
      .includes(search.toLowerCase());
  });

  const totalCollected = paymentLinks.reduce((s, l) => s + l.totalCollected, 0);
  const totalSuccessful = paymentLinks.reduce((s, l) => s + l.successfulPayments, 0);

  const kpis: AdminKpiItem[] = [
    {
      label: 'Liens créés',
      value: paymentLinks.length,
      subtext: 'Checkout & QR marchands',
      tone: 'blue',
      icon: QrCode,
    },
    {
      label: 'Liens actifs',
      value: paymentLinks.filter((l) => l.status === 'ACTIVE').length,
      subtext: 'Prêts à recevoir des paiements',
      tone: 'emerald',
      icon: CheckCircle2,
    },
    {
      label: 'Volume encaissé',
      value: formatMoney(totalCollected, 'XAF'),
      subtext: 'Total collecté via liens',
      tone: 'violet',
      icon: Coins,
    },
    {
      label: 'Paiements réussis',
      value: totalSuccessful,
      subtext: `${paymentLinks.reduce((s, l) => s + l.visits, 0)} visites cumulées`,
      tone: 'amber',
      icon: WalletIcon,
    },
  ];

  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon={QrCode}
        title="Supervision des Payment Links"
        subtitle="Suivi des liens marchands, QR codes publics et conversions"
      />

      <AdminKpiStrip items={kpis} />

      <AdminFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher un vendeur, un produit ou un token..."
        filters={
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
          >
            <option value="ALL">Tous statuts</option>
            <option value="ACTIVE">Actifs</option>
            <option value="COMPLETED">Terminés</option>
            <option value="EXPIRED">Expirés</option>
            <option value="DISABLED">Désactivés</option>
          </select>
        }
      />

      <AdminPanelCard title={`Catalogue Payment Links (${filtered.length})`} noPadding>
        {filtered.length === 0 ? (
          <AdminEmptyState icon={QrCode} message="Aucun lien de paiement trouvé." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/70 night:bg-[#070D1B] border-b border-slate-100 dark:border-slate-800 night:border-[#1E2E4F] text-xs font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                <tr>
                  <th className="px-4 py-3">Vendeur</th>
                  <th className="px-4 py-3">Produit / Service</th>
                  <th className="px-4 py-3">Token</th>
                  <th className="px-4 py-3 text-right">Montant</th>
                  <th className="px-4 py-3 text-right">Encaissé</th>
                  <th className="px-4 py-3">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 night:divide-[#1E2E4F]">
                {filtered.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 night:hover:bg-[#101A33]">
                    <td className="px-4 py-3 font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                      {l.sellerName}
                    </td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                      {l.title}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                      {l.token}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#0B1F3A] dark:text-slate-200 night:text-[#E6EEFF]">
                      {formatMoney(l.amount, l.currency)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 night:text-emerald-400">
                      {formatMoney(l.totalCollected, l.currency)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText status={l.status} />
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
};
