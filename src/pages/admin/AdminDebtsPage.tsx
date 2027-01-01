import React, { useState } from 'react';
import { doc, setDoc, updateDoc } from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowLeft,
  Plus,
  CheckCircle2,
  FileWarning,
  Coins,
  MinusCircle,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase.ts';
import { formatMoney } from '../../data/catalog.ts';
import { generateReference } from '../../lib/ledger.ts';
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
  UserProfile,
} from '../../types/brige.ts';

interface AdminDebtsProps {
  debts: DebtRecord[];
  users: UserProfile[];
  subMode?: 'list' | 'create';
  onNavigate?: (path: string) => void;
}

export const AdminDebtsPage: React.FC<AdminDebtsProps> = ({
  debts,
  users,
  subMode = 'list',
  onNavigate,
}) => {
  const { profile: adminProfile } = useAuth();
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
  const [busyDebtId, setBusyDebtId] = useState<string | null>(null);
  const [reducingDebtId, setReducingDebtId] = useState<string | null>(null);
  const [reduceAmount, setReduceAmount] = useState('');
  const [actionMsg, setActionMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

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
      onNavigate?.('/admin/debts');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'debts');
    } finally {
      setSaving(false);
    }
  };

  const handleCancelDebt = async (debt: DebtRecord) => {
    if (!adminProfile) return;
    const now = new Date().toISOString();
    setBusyDebtId(debt.id);
    setActionMsg(null);
    try {
      await updateDoc(doc(db, 'debts', debt.id), {
        status: 'CANCELLED',
        remainingAmount: 0,
        updatedAt: now,
      });

      const notifId = `ntf_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      await setDoc(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: debt.userId,
        category: 'DEBT',
        title: 'Dette retirée de votre compte',
        message: `La dette ${debt.reference} (${debt.remainingAmount} ${debt.currency}) a été retirée par l’administration.`,
        read: false,
        createdAt: now,
      });

      const auditId = `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      await setDoc(doc(db, 'audit_logs', auditId), {
        id: auditId,
        actorId: adminProfile.uid,
        actorEmail: adminProfile.email,
        actorRole: 'FINANCE',
        action: 'ADMIN_REMOVE_DEBT',
        targetType: 'DEBT',
        targetId: debt.id,
        oldValue: `${debt.remainingAmount} ${debt.currency}`,
        newValue: `0 ${debt.currency} (CANCELLED)`,
        reason: 'Retrait administratif complet de la créance',
        createdAt: now,
      });

      setReducingDebtId(null);
      setActionMsg({
        type: 'ok',
        text: `Dette ${debt.reference} (${formatMoney(debt.remainingAmount, debt.currency)}) retirée du compte de ${debt.userName || debt.userEmail || debt.userId}.`,
      });
    } catch (err) {
      setActionMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible de retirer cette dette.',
      });
    } finally {
      setBusyDebtId(null);
    }
  };

  const handleReduceDebt = async (debt: DebtRecord) => {
    if (!adminProfile) return;
    const amt = Number(reduceAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setActionMsg({ type: 'err', text: 'Montant de réduction invalide.' });
      return;
    }
    if (amt > debt.remainingAmount) {
      setActionMsg({
        type: 'err',
        text: `Le montant saisi dépasse le restant dû (${formatMoney(debt.remainingAmount, debt.currency)}).`,
      });
      return;
    }
    const now = new Date().toISOString();
    const nextRemaining = Math.max(0, Math.round((debt.remainingAmount - amt) * 100) / 100);
    const nextStatus = nextRemaining <= 0 ? 'CANCELLED' : debt.status;
    setBusyDebtId(debt.id);
    setActionMsg(null);
    try {
      await updateDoc(doc(db, 'debts', debt.id), {
        remainingAmount: nextRemaining,
        status: nextStatus,
        updatedAt: now,
      });

      const notifId = `ntf_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      await setDoc(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: debt.userId,
        category: 'DEBT',
        title:
          nextRemaining <= 0
            ? 'Dette retirée de votre compte'
            : 'Dette réduite par l’administration',
        message:
          nextRemaining <= 0
            ? `La dette ${debt.reference} (${amt} ${debt.currency}) a été intégralement retirée par l’administration.`
            : `La dette ${debt.reference} a été réduite de ${amt} ${debt.currency}. Reste dû : ${nextRemaining} ${debt.currency}.`,
        read: false,
        createdAt: now,
      });

      const auditId = `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      await setDoc(doc(db, 'audit_logs', auditId), {
        id: auditId,
        actorId: adminProfile.uid,
        actorEmail: adminProfile.email,
        actorRole: 'FINANCE',
        action: nextRemaining <= 0 ? 'ADMIN_REMOVE_DEBT' : 'ADMIN_REDUCE_DEBT',
        targetType: 'DEBT',
        targetId: debt.id,
        oldValue: `${debt.remainingAmount} ${debt.currency}`,
        newValue: `${nextRemaining} ${debt.currency}`,
        reason: 'Réduction administrative de la créance',
        createdAt: now,
      });

      setReducingDebtId(null);
      setReduceAmount('');
      setActionMsg({
        type: 'ok',
        text:
          nextRemaining <= 0
            ? `Dette ${debt.reference} retirée intégralement.`
            : `${formatMoney(amt, debt.currency)} retirés de la dette ${debt.reference}. Reste dû : ${formatMoney(nextRemaining, debt.currency)}.`,
      });
    } catch (err) {
      setActionMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible de réduire cette dette.',
      });
    } finally {
      setBusyDebtId(null);
    }
  };

  // Dedicated Create Debt Page (/admin/debts/new)
  if (subMode === 'create') {
    return (
      <div className="space-y-5">
        <AdminPageHeader
          icon={FileWarning}
          title="Créer une dette client"
          subtitle="Attribuez une créance auto-recouvrable avec notification immédiate au client"
          actions={
            <button
              type="button"
              onClick={() => onNavigate?.('/admin/debts')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#1B2F52] bg-white dark:bg-[#0D1A30] night:bg-[#081226] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Retour aux dettes</span>
            </button>
          }
        />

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
                  className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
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
                  className="w-full px-3.5 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">
                  Devise
                </label>
                <select
                  value={form.currency}
                  onChange={(e) => setForm({ ...form, currency: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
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
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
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
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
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
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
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
                className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => onNavigate?.('/admin/debts')}
                className="px-4 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#1E3354] text-[#061224] dark:text-slate-200 night:text-[#E6EEFF] rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#0E1C38] cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 text-xs font-bold bg-[#061224] dark:bg-[#1565FF] night:bg-[#1565FF] hover:bg-[#1565FF] dark:hover:bg-blue-500 night:hover:bg-blue-500 text-white rounded-xl cursor-pointer"
              >
                {saving ? 'Enregistrement...' : 'Créer la dette'}
              </button>
            </div>
          </form>
        </AdminPanelCard>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon={FileWarning}
        title="Gestion des dettes clients"
        subtitle="Attribuez une créance, suivez les remboursements et auditez chaque ajustement"
        actions={
          <button
            type="button"
            onClick={() => onNavigate?.('/admin/debts/new')}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold bg-[#1565FF] text-white rounded-full shadow-[0_6px_16px_rgba(21,101,255,0.22)] hover:bg-[#061224] transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Créer une dette</span>
          </button>
        }
      />

      <AdminKpiStrip items={kpis} />

      <AdminFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher une créance par référence, client ou motif..."
        filters={
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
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

      {actionMsg && (
        <div
          className={`p-3 rounded-xl text-xs font-semibold border ${
            actionMsg.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 night:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 night:text-emerald-300 border-emerald-200 dark:border-emerald-800/70 night:border-emerald-800/70'
              : 'bg-red-50 dark:bg-red-950/50 night:bg-red-950/50 text-red-800 dark:text-red-300 night:text-red-300 border-red-200 dark:border-red-800/70 night:border-red-800/70'
          }`}
        >
          {actionMsg.text}
        </div>
      )}

      <AdminPanelCard title={`Portefeuille des dettes (${filteredDebts.length})`} noPadding>
        {filteredDebts.length === 0 ? (
          <AdminEmptyState icon={FileWarning} message="Aucune dette client enregistrée." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/70 night:bg-[#050C1B] border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52] text-xs font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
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
              <tbody className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] night:divide-[#1B2F52]">
                {filteredDebts.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 night:hover:bg-[#0E1C38]">
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                        {d.reference}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                        {d.userName || d.userEmail || d.userId}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                      {d.reason}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-[#061224] dark:text-slate-200 night:text-[#E6EEFF]">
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
                      {d.status !== 'PAID' && d.status !== 'CANCELLED' && d.remainingAmount > 0 && (
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          {reducingDebtId === d.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <input
                                type="number"
                                min={1}
                                max={d.remainingAmount}
                                value={reduceAmount}
                                onChange={(e) => setReduceAmount(e.target.value)}
                                placeholder="Montant"
                                className="w-24 px-2 py-1 text-xs font-mono border border-slate-300 dark:border-slate-700 night:border-[#1E3354] rounded-lg bg-white dark:bg-slate-900 night:bg-[#081226] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
                              />
                              <button
                                type="button"
                                disabled={busyDebtId === d.id}
                                onClick={() => handleReduceDebt(d)}
                                className="px-2.5 py-1 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg cursor-pointer disabled:opacity-50"
                              >
                                Valider
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setReducingDebtId(null);
                                  setReduceAmount('');
                                }}
                                className="px-2 py-1 text-xs font-semibold text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer"
                              >
                                Fermer
                              </button>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={busyDebtId === d.id}
                                onClick={() => {
                                  setReducingDebtId(d.id);
                                  setReduceAmount(String(d.remainingAmount));
                                }}
                                className="px-2.5 py-1.5 text-xs font-semibold text-[#1565FF] dark:text-blue-400 night:text-blue-400 border border-blue-200 dark:border-blue-800/70 night:border-blue-800/70 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-950/50 night:hover:bg-blue-950/50 cursor-pointer disabled:opacity-50"
                              >
                                Réduire
                              </button>
                              <button
                                type="button"
                                disabled={busyDebtId === d.id}
                                onClick={() => handleCancelDebt(d)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 night:text-emerald-400 border border-emerald-200 dark:border-emerald-800/70 night:border-emerald-800/70 rounded-lg hover:bg-emerald-50 dark:hover:bg-emerald-950/50 night:hover:bg-emerald-950/50 cursor-pointer disabled:opacity-50"
                              >
                                <MinusCircle className="w-3.5 h-3.5" />
                                <span>Retirer la dette</span>
                              </button>
                            </>
                          )}
                        </div>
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

