import React, { useEffect, useMemo, useState } from 'react';
import { deleteField, doc, setDoc, updateDoc } from 'firebase/firestore';
import {
  ArrowLeft,
  Eye,
  ShieldOff,
  ShieldCheck,
  Users,
  Wallet as WalletIcon,
  Shield,
  UserCheck,
  UserX,
  Snowflake,
  Lock,
  Percent,
  Trash2,
  PlusCircle,
  MinusCircle,
  FileWarning,
  ArrowUpRight,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase.ts';
import { formatMoney } from '../../data/catalog.ts';
import {
  adminAdjustWalletBalance,
  adminDeleteUserAccount,
  generateReference,
} from '../../lib/ledger.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { getUnverifiedKycWithdrawalStatus } from '../../lib/p2p.ts';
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
  PaymentLink,
  SystemSettings,
  TransactionRecord,
  UserProfile,
  Wallet,
} from '../../types/brige.ts';

interface AdminUsersProps {
  users: UserProfile[];
  wallets: Wallet[];
  transactions: TransactionRecord[];
  debts: DebtRecord[];
  paymentLinks: PaymentLink[];
  systemSettings?: SystemSettings | null;
  selectedUserId?: string;
  onNavigate?: (path: string) => void;
}

export const AdminUsersPage: React.FC<AdminUsersProps> = ({
  users,
  wallets,
  transactions,
  debts,
  paymentLinks,
  systemSettings,
  selectedUserId,
  onNavigate,
}) => {
  const { profile: adminProfile } = useAuth();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [kycFilter, setKycFilter] = useState('ALL');
  const inspectedUid = selectedUserId || null;

  const [adminActionMsg, setAdminActionMsg] = useState<{
    type: 'ok' | 'err';
    text: string;
    showWithdrawCta?: boolean;
  } | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  // Manual wallet credit/debit state
  const [balanceDirection, setBalanceDirection] = useState<'CREDIT' | 'DEBIT'>('CREDIT');
  const [balanceAmount, setBalanceAmount] = useState('10000');
  const [balanceReason, setBalanceReason] = useState('');
  const [confirmEmptyUid, setConfirmEmptyUid] = useState<string | null>(null);

  // Quick debt creation / removal state
  const [debtDirection, setDebtDirection] = useState<'ADD' | 'REMOVE'>('ADD');
  const [debtAmount, setDebtAmount] = useState('25000');
  const [debtReason, setDebtReason] = useState('');
  const [debtDueDate, setDebtDueDate] = useState('');
  const [confirmClearDebtsUid, setConfirmClearDebtsUid] = useState<string | null>(null);

  // Custom fee percentages per user
  const [customDepositPct, setCustomDepositPct] = useState('');
  const [customWithdrawPct, setCustomWithdrawPct] = useState('');

  // Delete confirmation state
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);

  const filtered = users.filter((u) => {
    if (statusFilter !== 'ALL' && u.accountStatus !== statusFilter) return false;
    if (kycFilter !== 'ALL' && u.kycStatus !== kycFilter) return false;
    return `${u.firstName} ${u.lastName} ${u.email} ${u.country} ${u.phone || ''} ${u.payCode || ''}`
      .toLowerCase()
      .includes(search.toLowerCase());
  });

  const kpis: AdminKpiItem[] = [
    {
      label: 'Total utilisateurs',
      value: users.length,
      subtext: `${new Set(users.map((u) => u.country)).size} pays représentés`,
      tone: 'blue',
      icon: Users,
    },
    {
      label: 'Comptes actifs',
      value: users.filter((u) => u.accountStatus === 'ACTIVE').length,
      subtext: `${users.filter((u) => u.balanceFrozen).length} solde(s) gelé(s)`,
      tone: 'emerald',
      icon: UserCheck,
    },
    {
      label: 'KYC vérifiés',
      value: users.filter((u) => u.kycStatus === 'VERIFIED').length,
      subtext: `${users.filter((u) => u.kycStatus === 'PENDING').length} dossiers en attente`,
      tone: 'violet',
      icon: ShieldCheck,
    },
    {
      label: 'Suspendus / Bloqués',
      value: users.filter((u) => u.accountStatus !== 'ACTIVE' || u.withdrawalsDisabled).length,
      subtext: `${users.filter((u) => u.withdrawalsDisabled).length} retraits désactivés`,
      tone: 'amber',
      icon: UserX,
    },
  ];

  const inspectedUser = users.find((u) => u.uid === inspectedUid);
  const inspectedWallet = wallets.find((w) => w.userId === inspectedUid);
  const inspectedTxs = transactions.filter((t) => t.userId === inspectedUid);
  const inspectedDebts = debts.filter((d) => d.userId === inspectedUid);
  const inspectedOpenDebts = inspectedDebts
    .filter((d) => ['PENDING', 'PARTIAL', 'OVERDUE'].includes(d.status) && d.remainingAmount > 0)
    .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  const inspectedOpenDebt = inspectedOpenDebts.reduce((sum, d) => sum + d.remainingAmount, 0);
  const inspectedLinks = paymentLinks.filter((l) => l.userId === inspectedUid);
  const inspectedQuota = inspectedUser
    ? getUnverifiedKycWithdrawalStatus(inspectedUser, inspectedTxs)
    : null;

  useEffect(() => {
    if (!inspectedUser) return;
    setCustomDepositPct(
      typeof inspectedUser.customDepositFeePercent === 'number'
        ? String(inspectedUser.customDepositFeePercent)
        : '',
    );
    setCustomWithdrawPct(
      typeof inspectedUser.customWithdrawalFeePercent === 'number'
        ? String(inspectedUser.customWithdrawalFeePercent)
        : '',
    );
    setConfirmDeleteUid(null);
    setConfirmEmptyUid(null);
    setConfirmClearDebtsUid(null);
    setDebtDirection('ADD');
    setAdminActionMsg(null);
  }, [inspectedUser?.uid]);

  const logAdminAudit = async (
    action: string,
    targetId: string,
    oldValue: string,
    newValue: string,
    reason: string,
  ) => {
    if (!adminProfile) return;
    const auditId = `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    await setDoc(doc(db, 'audit_logs', auditId), {
      id: auditId,
      actorId: adminProfile.uid,
      actorEmail: adminProfile.email,
      actorRole: 'SUPER_ADMIN',
      action,
      targetType: 'USER',
      targetId,
      ipAddress: 'Admin Console',
      device: navigator.platform || 'Web',
      oldValue,
      newValue,
      reason,
      createdAt: new Date().toISOString(),
    });
  };

  const updateAccountStatus = async (user: UserProfile, nextStatus: 'ACTIVE' | 'SUSPENDED' | 'BLOCKED') => {
    if (!adminProfile) return;
    const now = new Date().toISOString();
    setActionLoading(true);
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        accountStatus: nextStatus,
        updatedAt: now,
      });
      await logAdminAudit(
        `USER_STATUS_${nextStatus}`,
        user.uid,
        user.accountStatus,
        nextStatus,
        'Modification statut utilisateur par administrateur',
      );
      setAdminActionMsg({
        type: 'ok',
        text: `Compte ${user.firstName} ${user.lastName} passé à ${nextStatus}.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
    } finally {
      setActionLoading(false);
    }
  };

  const toggleBalanceFrozen = async (user: UserProfile) => {
    if (!adminProfile) return;
    const nextFrozen = !user.balanceFrozen;
    setActionLoading(true);
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        balanceFrozen: nextFrozen,
        updatedAt: new Date().toISOString(),
      });
      await logAdminAudit(
        nextFrozen ? 'ADMIN_FREEZE_BALANCE' : 'ADMIN_UNFREEZE_BALANCE',
        user.uid,
        user.balanceFrozen ? 'FROZEN' : 'UNFROZEN',
        nextFrozen ? 'FROZEN' : 'UNFROZEN',
        nextFrozen ? 'Gel administratif du solde' : 'Dégel administratif du solde',
      );
      setAdminActionMsg({
        type: 'ok',
        text: nextFrozen ? 'Solde du client gelé (retraits bloqués).' : 'Solde du client dégelé.',
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
    } finally {
      setActionLoading(false);
    }
  };

  const toggleWithdrawalsDisabled = async (user: UserProfile) => {
    if (!adminProfile) return;
    const nextDisabled = !user.withdrawalsDisabled;
    setActionLoading(true);
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        withdrawalsDisabled: nextDisabled,
        updatedAt: new Date().toISOString(),
      });
      await logAdminAudit(
        nextDisabled ? 'ADMIN_DISABLE_WITHDRAWALS' : 'ADMIN_ENABLE_WITHDRAWALS',
        user.uid,
        user.withdrawalsDisabled ? 'DISABLED' : 'ENABLED',
        nextDisabled ? 'DISABLED' : 'ENABLED',
        nextDisabled
          ? 'Désactivation ciblée des retraits sur ce compte'
          : 'Réactivation des retraits sur ce compte',
      );
      setAdminActionMsg({
        type: 'ok',
        text: nextDisabled
          ? 'Retraits désactivés uniquement pour ce client.'
          : 'Retraits réactivés pour ce client.',
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
    } finally {
      setActionLoading(false);
    }
  };

  const handleManualBalanceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminProfile || !inspectedUser) return;
    setActionLoading(true);
    setAdminActionMsg(null);
    try {
      const amt = Number(balanceAmount);
      const res = await adminAdjustWalletBalance({
        adminProfile,
        targetUser: inspectedUser,
        direction: balanceDirection,
        amount: amt,
        reason:
          balanceReason ||
          (balanceDirection === 'CREDIT' ? 'Crédit manuel admin' : 'Prélèvement manuel admin'),
        adminTreasuryUid: systemSettings?.adminTreasuryUid || adminProfile.uid,
      });
      const currency = inspectedWallet?.primaryCurrency || 'XAF';
      setAdminActionMsg({
        type: 'ok',
        text:
          balanceDirection === 'CREDIT'
            ? `Ajout de ${formatMoney(res.adjustedAmount, currency)} effectué avec succès.`
            : res.creditedTreasuryUid
              ? `Prélèvement de ${formatMoney(res.adjustedAmount, currency)} effectué et transféré sur le compte administrateur (retirable depuis Finances).`
              : `Retrait de ${formatMoney(res.adjustedAmount, currency)} effectué avec succès.`,
        showWithdrawCta: balanceDirection === 'DEBIT' && Boolean(res.creditedTreasuryUid),
      });
      setBalanceReason('');
    } catch (err) {
      setAdminActionMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erreur lors de l’ajustement du solde.',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleEmptyClientWallet = async () => {
    if (!adminProfile || !inspectedUser) return;
    setActionLoading(true);
    setAdminActionMsg(null);
    try {
      const res = await adminAdjustWalletBalance({
        adminProfile,
        targetUser: inspectedUser,
        direction: 'DEBIT',
        emptyAccount: true,
        reason: balanceReason.trim() || 'Vidage du compte client vers le compte administrateur',
        adminTreasuryUid: systemSettings?.adminTreasuryUid || adminProfile.uid,
      });
      const currency = inspectedWallet?.primaryCurrency || 'XAF';
      setConfirmEmptyUid(null);
      setBalanceReason('');
      setAdminActionMsg({
        type: 'ok',
        text: `Compte client vidé : ${formatMoney(res.adjustedAmount, currency)} ont été transférés sur le compte administrateur et sont retirables immédiatement.`,
        showWithdrawCta: Boolean(res.creditedTreasuryUid),
      });
    } catch (err) {
      setAdminActionMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erreur lors du vidage du compte client.',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleQuickDebtSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminProfile || !inspectedUser) return;
    const amt = Number(debtAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setAdminActionMsg({ type: 'err', text: 'Montant de dette invalide.' });
      return;
    }

    const currency = inspectedWallet?.primaryCurrency || 'XAF';
    const now = new Date().toISOString();

    if (debtDirection === 'REMOVE') {
      if (inspectedOpenDebt <= 0 || inspectedOpenDebts.length === 0) {
        setAdminActionMsg({ type: 'err', text: 'Ce client n’a aucune dette ouverte à retirer.' });
        return;
      }
      if (amt > inspectedOpenDebt) {
        setAdminActionMsg({
          type: 'err',
          text: `Le montant à retirer dépasse la dette ouverte (${formatMoney(inspectedOpenDebt, currency)}).`,
        });
        return;
      }

      setActionLoading(true);
      setAdminActionMsg(null);
      try {
        let remainingToRemove = amt;
        let totalRemoved = 0;
        const touchedRefs: string[] = [];

        for (const d of inspectedOpenDebts) {
          if (remainingToRemove <= 0) break;
          const deduct = Math.min(d.remainingAmount, remainingToRemove);
          const nextRemaining = Math.max(0, Math.round((d.remainingAmount - deduct) * 100) / 100);
          const nextStatus = nextRemaining <= 0 ? 'CANCELLED' : d.status;
          await updateDoc(doc(db, 'debts', d.id), {
            remainingAmount: nextRemaining,
            status: nextStatus,
            updatedAt: now,
          });
          remainingToRemove = Math.max(0, Math.round((remainingToRemove - deduct) * 100) / 100);
          totalRemoved = Math.round((totalRemoved + deduct) * 100) / 100;
          touchedRefs.push(d.reference);
        }

        const remainingAfter = Math.max(0, Math.round((inspectedOpenDebt - totalRemoved) * 100) / 100);
        const reasonText = (debtReason.trim() || 'Retrait administratif de dette').slice(0, 140);

        const notifId = `ntf_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
        await setDoc(doc(db, 'notifications', notifId), {
          id: notifId,
          userId: inspectedUser.uid,
          category: 'DEBT',
          title:
            remainingAfter <= 0
              ? 'Dette retirée de votre compte'
              : 'Dette réduite par l’administration',
          message:
            remainingAfter <= 0
              ? `Votre dette de ${totalRemoved} ${currency} a été intégralement retirée (${reasonText}).`
              : `Une remise de ${totalRemoved} ${currency} a été appliquée sur votre dette. Reste dû : ${remainingAfter} ${currency}.`,
          read: false,
          createdAt: now,
        });

        await logAdminAudit(
          remainingAfter <= 0 ? 'ADMIN_REMOVE_DEBT' : 'ADMIN_REDUCE_DEBT',
          inspectedUser.uid,
          `${inspectedOpenDebt} ${currency}`,
          `${remainingAfter} ${currency}`,
          `${reasonText} (${touchedRefs.join(', ')})`.slice(0, 220),
        );

        setAdminActionMsg({
          type: 'ok',
          text:
            remainingAfter <= 0
              ? `Dette de ${formatMoney(totalRemoved, currency)} retirée intégralement du compte client.`
              : `${formatMoney(totalRemoved, currency)} retirés de la dette client. Reste dû : ${formatMoney(remainingAfter, currency)}.`,
        });
        setDebtReason('');
      } catch (err) {
        setAdminActionMsg({
          type: 'err',
          text: err instanceof Error ? err.message : 'Impossible de retirer la dette.',
        });
      } finally {
        setActionLoading(false);
      }
      return;
    }

    setActionLoading(true);
    setAdminActionMsg(null);
    try {
      const debtId = `dbt_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      const reference = generateReference('DBT');
      const newDebt: DebtRecord = {
        id: debtId,
        userId: inspectedUser.uid,
        userEmail: inspectedUser.email,
        userName: `${inspectedUser.firstName} ${inspectedUser.lastName}`.trim(),
        reference,
        initialAmount: amt,
        paidAmount: 0,
        remainingAmount: amt,
        currency,
        reason: debtReason.trim() || 'Dette ajoutée par l’administration',
        description: 'Coupure automatique dès la prochaine recharge vers le compte administrateur.',
        dueDate: debtDueDate || now.slice(0, 10),
        status: 'PENDING',
        createdByAdminId: adminProfile.uid,
        createdAt: now,
        updatedAt: now,
      };
      await setDoc(doc(db, 'debts', debtId), newDebt);

      const notifId = `ntf_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      await setDoc(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: inspectedUser.uid,
        category: 'DEBT',
        title: 'Nouvelle dette enregistrée',
        message: `Une dette de ${amt} ${currency} (${reference}) a été ajoutée à votre compte.`,
        read: false,
        createdAt: now,
      });

      await logAdminAudit('ADMIN_CREATE_DEBT', debtId, '0', `${amt} ${currency}`, newDebt.reason);
      setAdminActionMsg({
        type: 'ok',
        text: `Dette de ${formatMoney(amt, currency)} créée (${reference}). Elle s’affiche en rouge sur le solde du client et sera coupée au prochain dépôt.`,
      });
      setDebtReason('');
    } catch (err) {
      setAdminActionMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible de créer la dette.',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleClearAllClientDebts = async () => {
    if (!adminProfile || !inspectedUser || inspectedOpenDebts.length === 0) return;
    setActionLoading(true);
    setAdminActionMsg(null);
    const now = new Date().toISOString();
    const currency = inspectedWallet?.primaryCurrency || 'XAF';
    const previousTotal = inspectedOpenDebt;
    const reasonText = (debtReason.trim() || 'Annulation intégrale des dettes par l’administration').slice(0, 140);
    try {
      for (const d of inspectedOpenDebts) {
        await updateDoc(doc(db, 'debts', d.id), {
          remainingAmount: 0,
          status: 'CANCELLED',
          updatedAt: now,
        });
      }

      const notifId = `ntf_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      await setDoc(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: inspectedUser.uid,
        category: 'DEBT',
        title: 'Dettes retirées de votre compte',
        message: `L’ensemble de vos dettes (${previousTotal} ${currency}) a été retiré par l’administration (${reasonText}).`,
        read: false,
        createdAt: now,
      });

      await logAdminAudit(
        'ADMIN_CLEAR_ALL_DEBTS',
        inspectedUser.uid,
        `${previousTotal} ${currency}`,
        `0 ${currency}`,
        reasonText,
      );

      setConfirmClearDebtsUid(null);
      setDebtReason('');
      setAdminActionMsg({
        type: 'ok',
        text: `Toutes les dettes ouvertes (${formatMoney(previousTotal, currency)}) ont été retirées du compte de ${inspectedUser.firstName} ${inspectedUser.lastName}.`,
      });
    } catch (err) {
      setAdminActionMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible de retirer toutes les dettes.',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleRemoveSingleDebt = async (debt: DebtRecord) => {
    if (!adminProfile || !inspectedUser) return;
    setActionLoading(true);
    setAdminActionMsg(null);
    const now = new Date().toISOString();
    try {
      await updateDoc(doc(db, 'debts', debt.id), {
        remainingAmount: 0,
        status: 'CANCELLED',
        updatedAt: now,
      });

      const notifId = `ntf_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      await setDoc(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: inspectedUser.uid,
        category: 'DEBT',
        title: 'Dette retirée de votre compte',
        message: `La dette ${debt.reference} (${debt.remainingAmount} ${debt.currency}) a été retirée par l’administration.`,
        read: false,
        createdAt: now,
      });

      await logAdminAudit(
        'ADMIN_REMOVE_DEBT',
        debt.id,
        `${debt.remainingAmount} ${debt.currency}`,
        `0 ${debt.currency}`,
        `Retrait administratif de la dette ${debt.reference}`,
      );

      setAdminActionMsg({
        type: 'ok',
        text: `La dette ${debt.reference} (${formatMoney(debt.remainingAmount, debt.currency)}) a été retirée du compte client.`,
      });
    } catch (err) {
      setAdminActionMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible de retirer cette dette.',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleSaveCustomFees = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminProfile || !inspectedUser) return;
    setActionLoading(true);
    setAdminActionMsg(null);
    try {
      const depVal = customDepositPct.trim() === '' ? null : Number(customDepositPct);
      const wdrVal = customWithdrawPct.trim() === '' ? null : Number(customWithdrawPct);
      if (depVal !== null && (!Number.isFinite(depVal) || depVal < 0 || depVal > 100)) {
        throw new Error('Pourcentage de dépôt invalide (0 à 100).');
      }
      if (wdrVal !== null && (!Number.isFinite(wdrVal) || wdrVal < 0 || wdrVal > 100)) {
        throw new Error('Pourcentage de retrait invalide (0 à 100).');
      }

      await updateDoc(doc(db, 'users', inspectedUser.uid), {
        customDepositFeeEnabled: depVal === null ? deleteField() : depVal > 0,
        customDepositFeeMode: depVal === null ? deleteField() : 'PERCENT',
        customDepositFeePercent: depVal === null ? deleteField() : depVal,
        customDepositFeeFixed: deleteField(),
        customWithdrawalCommissionEnabled: wdrVal === null ? deleteField() : wdrVal > 0,
        customWithdrawalFeePercent: wdrVal === null ? deleteField() : wdrVal,
        updatedAt: new Date().toISOString(),
      });
      await logAdminAudit(
        'ADMIN_UPDATE_USER_FEES',
        inspectedUser.uid,
        `${inspectedUser.customDepositFeePercent ?? 'global'}% / ${inspectedUser.customWithdrawalFeePercent ?? 'global'}%`,
        `${depVal ?? 'global'}% / ${wdrVal ?? 'global'}%`,
        'Mise à jour des frais personnalisés du client',
      );
      setAdminActionMsg({
        type: 'ok',
        text: 'Pourcentages de frais personnalisés mis à jour pour ce client.',
      });
    } catch (err) {
      setAdminActionMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erreur lors de la mise à jour des frais.',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeleteUserAccount = async (user: UserProfile) => {
    if (!adminProfile) return;
    setActionLoading(true);
    setAdminActionMsg(null);
    try {
      await adminDeleteUserAccount({ adminProfile, targetUser: user });
      setConfirmDeleteUid(null);
      onNavigate?.('/admin/users');
    } catch (err) {
      setAdminActionMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erreur lors de la suppression du compte.',
      });
    } finally {
      setActionLoading(false);
    }
  };

  // Dedicated Client Management View (/admin/users/:uid)
  if (selectedUserId) {
    if (!inspectedUser) {
      return (
        <div className="space-y-5">
          <AdminPageHeader
            icon={Users}
            title="Dossier utilisateur introuvable"
            subtitle="Cet utilisateur n’existe plus ou l’identifiant est invalide."
            actions={
              <button
                type="button"
                onClick={() => onNavigate?.('/admin/users')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#1B2F52] bg-white dark:bg-[#0D1A30] night:bg-[#081226] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Retour aux utilisateurs</span>
              </button>
            }
          />
          <AdminPanelCard title="Utilisateur">
            <AdminEmptyState icon={Users} message="Aucun compte client trouvé pour cet identifiant." />
          </AdminPanelCard>
        </div>
      );
    }

    return (
      <div className="space-y-5">
        <AdminPageHeader
          icon={Users}
          title={`Pilotage client : ${inspectedUser.firstName} ${inspectedUser.lastName}`}
          subtitle={`${inspectedUser.email} · ${inspectedUser.country} · PayCode : ${inspectedUser.payCode || '—'}`}
          actions={
            <button
              type="button"
              onClick={() => onNavigate?.('/admin/users')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#1B2F52] bg-white dark:bg-[#0D1A30] night:bg-[#081226] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Retour aux utilisateurs</span>
            </button>
          }
        />

        <AdminPanelCard
          title="Actions, soldes, conformité & sécurité du compte"
          subtitle="Modifications appliquées instantanément avec journal d’audit"
        >
          <div className="space-y-5">
            {adminActionMsg && (
              <div
                className={`p-3 rounded-xl text-xs font-semibold border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                  adminActionMsg.type === 'ok'
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 night:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 night:text-emerald-300 border-emerald-200 dark:border-emerald-800/70 night:border-emerald-800/70'
                    : 'bg-red-50 dark:bg-red-950/50 night:bg-red-950/50 text-red-800 dark:text-red-300 night:text-red-300 border-red-200 dark:border-red-800/70 night:border-red-800/70'
                }`}
              >
                <span>{adminActionMsg.text}</span>
                {adminActionMsg.showWithdrawCta && onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('/admin/finances/withdraw')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#061224] dark:bg-[#1565FF] text-white font-bold shrink-0 cursor-pointer hover:opacity-90"
                  >
                    <span>Retirer depuis Finances</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 text-sm bg-slate-50/80 dark:bg-slate-800/60 night:bg-[#050C1B] border border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52] rounded-xl p-4">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">Solde disponible</p>
                <div className="mt-1 flex flex-wrap items-baseline gap-2">
                  <p className="font-mono font-bold tabular-nums text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                    {formatMoney(inspectedWallet?.availableBalance || 0, inspectedWallet?.primaryCurrency || 'XAF')}
                  </p>
                  {inspectedOpenDebt > 0 && (
                    <span className="text-[11px] font-mono font-extrabold text-red-600 dark:text-red-400 night:text-red-400">
                      -{formatMoney(inspectedOpenDebt, inspectedWallet?.primaryCurrency || 'XAF')}
                    </span>
                  )}
                </div>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">Dettes ouvertes</p>
                <p className="mt-1 font-mono font-bold tabular-nums text-red-700 dark:text-red-400 night:text-red-400">
                  {formatMoney(inspectedOpenDebt, inspectedWallet?.primaryCurrency || 'XAF')}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">Transactions / Liens</p>
                <p className="mt-1 font-mono font-bold tabular-nums text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                  {inspectedTxs.length} ops · {inspectedLinks.length} liens
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">Frais appliqués</p>
                <p className="mt-1 font-mono text-xs font-bold text-[#1565FF] dark:text-blue-400 night:text-blue-400">
                  Dépôt {inspectedUser.customDepositFeePercent ?? 'Global'}% · Retrait{' '}
                  {inspectedUser.customWithdrawalFeePercent ?? 'Global'}%
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">Quota retraits KYC</p>
                {inspectedQuota && !inspectedQuota.requiresKycVerification ? (
                  <p className="mt-1 text-xs font-bold text-emerald-700 dark:text-emerald-400 night:text-emerald-400">
                    Illimité (KYC vérifié)
                  </p>
                ) : (
                  <p
                    className={`mt-1 font-mono text-xs font-bold ${
                      inspectedQuota?.limitReached
                        ? 'text-red-700 dark:text-red-400 night:text-red-400'
                        : 'text-amber-700 dark:text-amber-400 night:text-amber-400'
                    }`}
                  >
                    {inspectedQuota?.used ?? 0} / {inspectedQuota?.limit ?? 2} sans KYC
                  </p>
                )}
              </div>
            </div>

            {/* Quick Security & Restriction Buttons */}
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                disabled={actionLoading}
                onClick={() => toggleBalanceFrozen(inspectedUser)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl border transition-colors cursor-pointer ${
                  inspectedUser.balanceFrozen
                    ? 'bg-blue-600 text-white border-blue-600 hover:bg-blue-700'
                    : 'bg-white dark:bg-slate-950 night:bg-[#050C1B] text-slate-800 dark:text-slate-200 night:text-[#E6EEFF] border-slate-200 dark:border-slate-700 night:border-[#1E3354] hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#0E1C38]'
                }`}
              >
                <Snowflake className="w-3.5 h-3.5" />
                <span>{inspectedUser.balanceFrozen ? 'Dégeler le solde' : 'Geler le solde'}</span>
              </button>

              <button
                type="button"
                disabled={actionLoading}
                onClick={() => toggleWithdrawalsDisabled(inspectedUser)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl border transition-colors cursor-pointer ${
                  inspectedUser.withdrawalsDisabled
                    ? 'bg-amber-600 text-white border-amber-600 hover:bg-amber-700'
                    : 'bg-white dark:bg-slate-950 night:bg-[#050C1B] text-slate-800 dark:text-slate-200 night:text-[#E6EEFF] border-slate-200 dark:border-slate-700 night:border-[#1E3354] hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#0E1C38]'
                }`}
              >
                <Lock className="w-3.5 h-3.5" />
                <span>
                  {inspectedUser.withdrawalsDisabled
                    ? 'Réactiver les retraits (ce compte)'
                    : 'Désactiver les retraits (ce compte)'}
                </span>
              </button>

              {inspectedUser.accountStatus === 'ACTIVE' ? (
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => updateAccountStatus(inspectedUser, 'SUSPENDED')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-red-700 dark:text-red-300 night:text-red-300 bg-red-50 dark:bg-red-950/50 night:bg-red-950/50 border border-red-200 dark:border-red-800/70 night:border-red-800/70 rounded-xl hover:bg-red-100 dark:hover:bg-red-900/50 night:hover:bg-red-900/50 cursor-pointer"
                >
                  <ShieldOff className="w-3.5 h-3.5" />
                  <span>Suspendre le compte</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => updateAccountStatus(inspectedUser, 'ACTIVE')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-300 night:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 night:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 night:border-emerald-800/70 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-900/50 night:hover:bg-emerald-900/50 cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Réactiver le compte</span>
                </button>
              )}

              {inspectedUser.uid !== adminProfile?.uid && (
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => setConfirmDeleteUid(inspectedUser.uid)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-red-800 dark:text-red-300 night:text-red-300 border border-red-300 dark:border-red-800/70 night:border-red-800/70 bg-white dark:bg-red-950/30 night:bg-red-950/30 rounded-xl hover:bg-red-50 dark:hover:bg-red-950/60 night:hover:bg-red-950/60 cursor-pointer ml-auto"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Supprimer le compte</span>
                </button>
              )}
            </div>

            {confirmDeleteUid === inspectedUser.uid && (
              <div className="bg-red-50 dark:bg-red-950/50 night:bg-red-950/50 border border-red-300 dark:border-red-800/70 night:border-red-800/70 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs font-semibold text-red-900 dark:text-red-200 night:text-red-200">
                  Confirmer la suppression définitive du profil et du portefeuille de{' '}
                  <span className="font-bold">{inspectedUser.email}</span> ?
                </p>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteUid(null)}
                    className="px-3 py-1.5 text-xs font-semibold border border-slate-300 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-900 night:bg-[#081226] text-slate-700 dark:text-slate-200 night:text-[#E6EEFF] rounded-lg cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => handleDeleteUserAccount(inspectedUser)}
                    className="px-3.5 py-1.5 text-xs font-bold bg-red-700 text-white rounded-lg hover:bg-red-800 cursor-pointer"
                  >
                    Confirmer la suppression
                  </button>
                </div>
              </div>
            )}

            {/* 3 Action Forms: Manual Balance, Add Debt, Custom Fees */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-2 border-t border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
              {/* 1. Manual Balance */}
              <form
                onSubmit={handleManualBalanceSubmit}
                className="rounded-xl border border-slate-200 dark:border-slate-800 night:border-[#1B2F52] p-4 space-y-3 bg-white dark:bg-slate-950/60 night:bg-[#050C1B]"
              >
                <h4 className="text-xs font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] flex items-center gap-1.5">
                  {balanceDirection === 'CREDIT' ? (
                    <PlusCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400 night:text-emerald-400" />
                  ) : (
                    <MinusCircle className="w-4 h-4 text-red-600 dark:text-red-400 night:text-red-400" />
                  )}
                  <span>Solde manuel (Ajouter / Retirer)</span>
                </h4>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setBalanceDirection('CREDIT')}
                    className={`py-1.5 text-xs font-bold rounded-lg border cursor-pointer ${
                      balanceDirection === 'CREDIT'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-slate-50 dark:bg-slate-900 night:bg-[#081226] text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] border-slate-200 dark:border-slate-700 night:border-[#1E3354]'
                    }`}
                  >
                    + Ajouter
                  </button>
                  <button
                    type="button"
                    onClick={() => setBalanceDirection('DEBIT')}
                    className={`py-1.5 text-xs font-bold rounded-lg border cursor-pointer ${
                      balanceDirection === 'DEBIT'
                        ? 'bg-red-600 text-white border-red-600'
                        : 'bg-slate-50 dark:bg-slate-900 night:bg-[#081226] text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] border-slate-200 dark:border-slate-700 night:border-[#1E3354]'
                    }`}
                  >
                    - Retirer
                  </button>
                </div>
                <input
                  type="number"
                  min={1}
                  required
                  value={balanceAmount}
                  onChange={(e) => setBalanceAmount(e.target.value)}
                  placeholder="Montant"
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-900 night:bg-[#081226] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
                />
                <input
                  type="text"
                  value={balanceReason}
                  onChange={(e) => setBalanceReason(e.target.value)}
                  placeholder="Motif (facultatif)"
                  className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-900 night:bg-[#081226] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
                />
                <button
                  type="submit"
                  disabled={actionLoading}
                  className="w-full py-2 text-xs font-bold bg-[#061224] dark:bg-[#1565FF] night:bg-[#1565FF] hover:bg-[#1565FF] dark:hover:bg-blue-500 night:hover:bg-blue-500 text-white rounded-lg cursor-pointer"
                >
                  {balanceDirection === 'CREDIT'
                    ? 'Ajouter au solde'
                    : 'Prélever vers compte Admin'}
                </button>

                {inspectedWallet &&
                  inspectedWallet.availableBalance > 0 &&
                  inspectedUser.uid !== adminProfile?.uid && (
                    <div className="pt-2 border-t border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
                      {confirmEmptyUid === inspectedUser.uid ? (
                        <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 night:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 night:border-amber-800/70 space-y-2">
                          <p className="text-[11px] font-semibold text-amber-900 dark:text-amber-200 night:text-amber-200">
                            Transférer tout le solde (
                            {formatMoney(
                              inspectedWallet.availableBalance,
                              inspectedWallet.primaryCurrency || 'XAF',
                            )}
                            ) vers votre compte administrateur ?
                          </p>
                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              disabled={actionLoading}
                              onClick={() => setConfirmEmptyUid(null)}
                              className="py-1.5 text-[11px] font-semibold border border-slate-300 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-900 night:bg-[#081226] text-slate-700 dark:text-slate-200 rounded-md cursor-pointer"
                            >
                              Annuler
                            </button>
                            <button
                              type="button"
                              disabled={actionLoading}
                              onClick={handleEmptyClientWallet}
                              className="py-1.5 text-[11px] font-bold bg-amber-600 hover:bg-amber-700 text-white rounded-md cursor-pointer"
                            >
                              Confirmer vidage
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={actionLoading}
                          onClick={() => setConfirmEmptyUid(inspectedUser.uid)}
                          className="w-full py-2 text-xs font-bold text-amber-800 dark:text-amber-300 night:text-amber-300 bg-amber-50 dark:bg-amber-950/40 night:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 night:border-amber-800/70 hover:bg-amber-100 dark:hover:bg-amber-900/50 night:hover:bg-amber-900/50 rounded-lg cursor-pointer"
                        >
                          Vider tout le compte → Admin (
                          {formatMoney(
                            inspectedWallet.availableBalance,
                            inspectedWallet.primaryCurrency || 'XAF',
                          )}
                          )
                        </button>
                      )}
                    </div>
                  )}
              </form>

              {/* 2. Quick Debt (Add / Remove) */}
              <form
                onSubmit={handleQuickDebtSubmit}
                className="rounded-xl border border-slate-200 dark:border-slate-800 night:border-[#1B2F52] p-4 space-y-3 bg-white dark:bg-slate-950/60 night:bg-[#050C1B]"
              >
                <h4 className="text-xs font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] flex items-center gap-1.5">
                  <FileWarning
                    className={`w-4 h-4 ${
                      debtDirection === 'ADD'
                        ? 'text-red-600 dark:text-red-400 night:text-red-400'
                        : 'text-emerald-600 dark:text-emerald-400 night:text-emerald-400'
                    }`}
                  />
                  <span>Dette client (Ajouter / Retirer)</span>
                </h4>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDebtDirection('ADD')}
                    className={`py-1.5 text-xs font-bold rounded-lg border cursor-pointer ${
                      debtDirection === 'ADD'
                        ? 'bg-red-600 text-white border-red-600'
                        : 'bg-slate-50 dark:bg-slate-900 night:bg-[#081226] text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] border-slate-200 dark:border-slate-700 night:border-[#1E3354]'
                    }`}
                  >
                    + Ajouter
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDebtDirection('REMOVE');
                      if (inspectedOpenDebt > 0) {
                        setDebtAmount(String(inspectedOpenDebt));
                      }
                    }}
                    className={`py-1.5 text-xs font-bold rounded-lg border cursor-pointer ${
                      debtDirection === 'REMOVE'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-slate-50 dark:bg-slate-900 night:bg-[#081226] text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] border-slate-200 dark:border-slate-700 night:border-[#1E3354]'
                    }`}
                  >
                    - Retirer
                  </button>
                </div>
                {debtDirection === 'REMOVE' && (
                  <div className="flex items-center justify-between text-[11px] px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900/70 night:bg-[#081226] border border-slate-200 dark:border-slate-800 night:border-[#1B2F52]">
                    <span className="text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                      Dette ouverte actuelle
                    </span>
                    <span className="font-mono font-bold text-red-600 dark:text-red-400 night:text-red-400">
                      {formatMoney(inspectedOpenDebt, inspectedWallet?.primaryCurrency || 'XAF')}
                    </span>
                  </div>
                )}
                <input
                  type="number"
                  min={1}
                  max={debtDirection === 'REMOVE' && inspectedOpenDebt > 0 ? inspectedOpenDebt : undefined}
                  required
                  value={debtAmount}
                  onChange={(e) => setDebtAmount(e.target.value)}
                  placeholder={debtDirection === 'ADD' ? 'Montant de la dette' : 'Montant à retirer de la dette'}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-900 night:bg-[#081226] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
                />
                <input
                  type="text"
                  required={debtDirection === 'ADD'}
                  value={debtReason}
                  onChange={(e) => setDebtReason(e.target.value)}
                  placeholder={
                    debtDirection === 'ADD'
                      ? 'Motif de la dette'
                      : 'Motif du retrait / remise (facultatif)'
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-900 night:bg-[#081226] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
                />
                {debtDirection === 'ADD' && (
                  <input
                    type="date"
                    value={debtDueDate}
                    onChange={(e) => setDebtDueDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-900 night:bg-[#081226] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
                  />
                )}
                <button
                  type="submit"
                  disabled={actionLoading || (debtDirection === 'REMOVE' && inspectedOpenDebt <= 0)}
                  className={`w-full py-2 text-xs font-bold text-white rounded-lg cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                    debtDirection === 'ADD'
                      ? 'bg-red-600 hover:bg-red-700'
                      : 'bg-emerald-600 hover:bg-emerald-700'
                  }`}
                >
                  {debtDirection === 'ADD'
                    ? 'Créer la dette (indice rouge)'
                    : 'Retirer de la dette client'}
                </button>

                {inspectedOpenDebt > 0 && (
                  <div className="pt-2 border-t border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
                    {confirmClearDebtsUid === inspectedUser.uid ? (
                      <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 night:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 night:border-emerald-800/70 space-y-2">
                        <p className="text-[11px] font-semibold text-emerald-900 dark:text-emerald-200 night:text-emerald-200">
                          Retirer intégralement toute la dette (
                          {formatMoney(inspectedOpenDebt, inspectedWallet?.primaryCurrency || 'XAF')}) sur ce
                          compte ?
                        </p>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            disabled={actionLoading}
                            onClick={() => setConfirmClearDebtsUid(null)}
                            className="py-1.5 text-[11px] font-semibold border border-slate-300 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-900 night:bg-[#081226] text-slate-700 dark:text-slate-200 rounded-md cursor-pointer"
                          >
                            Annuler
                          </button>
                          <button
                            type="button"
                            disabled={actionLoading}
                            onClick={handleClearAllClientDebts}
                            className="py-1.5 text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-md cursor-pointer"
                          >
                            Confirmer retrait
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={() => setConfirmClearDebtsUid(inspectedUser.uid)}
                        className="w-full py-2 text-xs font-bold text-emerald-800 dark:text-emerald-300 night:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 night:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 night:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 night:hover:bg-emerald-900/50 rounded-lg cursor-pointer"
                      >
                        Retirer toute la dette (
                        {formatMoney(inspectedOpenDebt, inspectedWallet?.primaryCurrency || 'XAF')})
                      </button>
                    )}
                  </div>
                )}
              </form>

              {/* 3. Custom User Fees */}
              <form
                onSubmit={handleSaveCustomFees}
                className="rounded-xl border border-slate-200 dark:border-slate-800 night:border-[#1B2F52] p-4 space-y-3 bg-white dark:bg-slate-950/60 night:bg-[#050C1B]"
              >
                <h4 className="text-xs font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] flex items-center gap-1.5">
                  <Percent className="w-4 h-4 text-[#1565FF] dark:text-blue-400 night:text-blue-400" />
                  <span>Pourcentages personnalisés client</span>
                </h4>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] mb-1">
                    Frais BRIDGE dépôt client (%) — vide = global, 0 = exonéré
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={100}
                    value={customDepositPct}
                    onChange={(e) => setCustomDepositPct(e.target.value)}
                    placeholder="Ex: 1.5 (vide = global)"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-900 night:bg-[#081226] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] mb-1">
                    Commission retrait client (%) — vide = global (7%), 0 = exonéré
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={100}
                    value={customWithdrawPct}
                    onChange={(e) => setCustomWithdrawPct(e.target.value)}
                    placeholder="Ex: 4 (vide = global 7%)"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-900 night:bg-[#081226] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  disabled={actionLoading}
                  className="w-full py-2 text-xs font-bold bg-[#1565FF] hover:bg-[#061224] dark:hover:bg-blue-500 night:hover:bg-blue-500 text-white rounded-lg cursor-pointer"
                >
                  Enregistrer frais client
                </button>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('/admin/commissions')}
                    className="w-full py-1.5 text-[11px] font-semibold text-[#1565FF] dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Gestion avancée des commissions →
                  </button>
                )}
              </form>
            </div>

            {inspectedOpenDebts.length > 0 && (
              <div className="pt-4 border-t border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52] space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] flex items-center gap-1.5">
                    <FileWarning className="w-4 h-4 text-red-600 dark:text-red-400 night:text-red-400" />
                    <span>Dettes actives sur ce compte ({inspectedOpenDebts.length})</span>
                  </h4>
                  <span className="font-mono text-xs font-bold text-red-600 dark:text-red-400 night:text-red-400">
                    Total : {formatMoney(inspectedOpenDebt, inspectedWallet?.primaryCurrency || 'XAF')}
                  </span>
                </div>
                <div className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] night:divide-[#1B2F52] rounded-xl border border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52] bg-slate-50/70 dark:bg-slate-900/50 night:bg-[#050C1B]">
                  {inspectedOpenDebts.map((d) => (
                    <div
                      key={d.id}
                      className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-mono font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                          {d.reference} ·{' '}
                          <span className="text-red-600 dark:text-red-400 night:text-red-400">
                            {formatMoney(d.remainingAmount, d.currency)}
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] truncate">
                          {d.reason} · Échéance {d.dueDate}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={() => handleRemoveSingleDebt(d)}
                        className="inline-flex items-center justify-center gap-1 px-3 py-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 night:text-emerald-300 bg-white dark:bg-emerald-950/40 night:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 night:border-emerald-800/70 rounded-lg hover:bg-emerald-50 dark:hover:bg-emerald-900/50 night:hover:bg-emerald-900/50 cursor-pointer shrink-0 disabled:opacity-50"
                      >
                        <MinusCircle className="w-3.5 h-3.5" />
                        <span>Retirer cette dette</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </AdminPanelCard>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon={Users}
        title="Gestion des utilisateurs"
        subtitle="Soldes manuels, dettes auto-recouvrables, gel, suspension, frais personnalisés et suppression"
      />

      <AdminKpiStrip items={kpis} />

      <AdminFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher par nom, e-mail, téléphone, PayCode ou pays..."
        filters={
          <>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
            >
              <option value="ALL">Tous statuts</option>
              <option value="ACTIVE">Actifs</option>
              <option value="SUSPENDED">Suspendus</option>
              <option value="BLOCKED">Bloqués</option>
            </select>
            <select
              value={kycFilter}
              onChange={(e) => setKycFilter(e.target.value)}
              className="px-3 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
            >
              <option value="ALL">Tous KYC</option>
              <option value="VERIFIED">Vérifié</option>
              <option value="PENDING">En attente</option>
              <option value="UNVERIFIED">Non vérifié</option>
            </select>
          </>
        }
      />

      <AdminPanelCard title={`Annuaire clients (${filtered.length})`} noPadding>
        {filtered.length === 0 ? (
          <AdminEmptyState icon={Users} message="Aucun utilisateur ne correspond à vos filtres." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/70 night:bg-[#050C1B] border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52] text-xs font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                <tr>
                  <th className="px-4 py-3">Client</th>
                  <th className="px-4 py-3">Solde / Dette</th>
                  <th className="px-4 py-3">KYC & Frais</th>
                  <th className="px-4 py-3">Statut & Contrôles</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] night:divide-[#1B2F52]">
                {filtered.map((u) => {
                  const initials = `${u.firstName?.[0] || ''}${u.lastName?.[0] || ''}`.toUpperCase() || 'BR';
                  const uWallet = wallets.find((w) => w.userId === u.uid);
                  const uDebt = debts
                    .filter((d) => d.userId === u.uid && ['PENDING', 'PARTIAL', 'OVERDUE'].includes(d.status))
                    .reduce((s, d) => s + d.remainingAmount, 0);
                  const uTxs = transactions.filter((t) => t.userId === u.uid);
                  const uQuota = getUnverifiedKycWithdrawalStatus(u, uTxs);
                  return (
                    <tr key={u.uid} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 night:hover:bg-[#0E1C38]">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <span className="w-8 h-8 rounded-full bg-blue-50 dark:bg-blue-950/70 night:bg-blue-950/70 text-[#1565FF] dark:text-blue-400 night:text-blue-400 text-xs font-bold flex items-center justify-center shrink-0">
                            {initials}
                          </span>
                          <div className="min-w-0">
                            <p className="font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] truncate">
                              {u.firstName} {u.lastName}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] truncate">
                              {u.email} · {u.country}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-mono text-xs font-bold tabular-nums text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                          {formatMoney(uWallet?.availableBalance || 0, uWallet?.primaryCurrency || 'XAF')}
                        </p>
                        {uDebt > 0 && (
                          <p className="font-mono text-[11px] font-bold text-red-600 dark:text-red-400 night:text-red-400 tabular-nums">
                            Dette -{formatMoney(uDebt, uWallet?.primaryCurrency || 'XAF')}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 space-y-1">
                        <StatusText status={u.kycStatus} />
                        {uQuota.requiresKycVerification && (
                          <p className="text-[11px] font-mono text-amber-700 dark:text-amber-400 night:text-amber-400">
                            Retraits : {uQuota.used}/{uQuota.limit}
                          </p>
                        )}
                        {(typeof u.customDepositFeePercent === 'number' ||
                          typeof u.customWithdrawalFeePercent === 'number') && (
                          <p className="text-[11px] font-mono text-[#1565FF] dark:text-blue-400 night:text-blue-400">
                            Dépôt {u.customDepositFeePercent ?? 'G'}% · Retrait {u.customWithdrawalFeePercent ?? 'G'}%
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 space-y-1">
                        <StatusText status={u.accountStatus} />
                        <div className="flex flex-wrap gap-1">
                          {u.balanceFrozen && (
                            <span className="text-[10px] font-bold text-blue-800 dark:text-blue-300 night:text-blue-300 bg-blue-100 dark:bg-blue-950/70 night:bg-blue-950/70 px-1.5 py-0.5 rounded">
                              Solde gelé
                            </span>
                          )}
                          {u.withdrawalsDisabled && (
                            <span className="text-[10px] font-bold text-amber-800 dark:text-amber-300 night:text-amber-300 bg-amber-100 dark:bg-amber-950/70 night:bg-amber-950/70 px-1.5 py-0.5 rounded">
                              Retrait bloqué
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => onNavigate?.(`/admin/users/${u.uid}`)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#1E3354] text-[#061224] dark:text-slate-200 night:text-[#E6EEFF] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 night:hover:bg-[#0E1C38] cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Gérer
                        </button>
                        {u.accountStatus === 'ACTIVE' ? (
                          <button
                            type="button"
                            onClick={() => updateAccountStatus(u, 'SUSPENDED')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-700 dark:text-red-400 night:text-red-400 border border-red-200 dark:border-red-800/70 night:border-red-800/70 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/50 night:hover:bg-red-950/50 cursor-pointer"
                          >
                            <ShieldOff className="w-3.5 h-3.5" />
                            Suspendre
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => updateAccountStatus(u, 'ACTIVE')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 night:text-emerald-400 border border-emerald-200 dark:border-emerald-800/70 night:border-emerald-800/70 rounded-lg hover:bg-emerald-50 dark:hover:bg-emerald-950/50 night:hover:bg-emerald-950/50 cursor-pointer"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            Réactiver
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </AdminPanelCard>
    </div>
  );
};

