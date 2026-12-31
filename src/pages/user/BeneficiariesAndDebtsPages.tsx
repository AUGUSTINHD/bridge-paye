import React, { useMemo, useState } from 'react';
import { doc, setDoc, updateDoc, deleteDoc } from 'firebase/firestore';
import {
  CheckCircle2,
  Clock,
  FileWarning,
  Globe2,
  Landmark,
  Pencil,
  Plus,
  Smartphone,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase.ts';
import { DEFAULT_COUNTRIES, PAYMENT_METHODS, formatMoney } from '../../data/catalog.ts';
import { executeDebtRepayment } from '../../lib/ledger.ts';
import { notifyTelegramEvent } from '../../lib/telegram.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { StatusText } from '../../components/StatusText.tsx';
import {
  DashboardEmptyState,
  DashboardFilterBar,
  DashboardKpiStrip,
  DashboardPageHeader,
  DashboardPanelCard,
} from '../../components/DashboardUi.tsx';
import type { Beneficiary, DebtRecord } from '../../types/brige.ts';

interface BeneficiariesPageProps {
  beneficiaries: Beneficiary[];
  onNavigate: (path: string) => void;
}

export const BeneficiariesPage: React.FC<BeneficiariesPageProps> = ({
  beneficiaries,
  onNavigate,
}) => {
  const { profile } = useAuth();
  const [search, setSearch] = useState('');
  const [countryFilter, setCountryFilter] = useState('ALL');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    phone: '',
    country: 'CI',
    receptionAccount: '',
    channel: PAYMENT_METHODS[0].id,
  });

  const stats = useMemo(() => {
    const countriesCount = new Set(beneficiaries.map((b) => b.country)).size;
    const bankCount = beneficiaries.filter((b) =>
      String(b.channel).toLowerCase().includes('bank'),
    ).length;
    const momoCount = beneficiaries.length - bankCount;
    return { countriesCount, bankCount, momoCount };
  }, [beneficiaries]);

  const filtered = useMemo(
    () =>
      beneficiaries.filter((b) => {
        if (countryFilter !== 'ALL' && b.country !== countryFilter) return false;
        const q = search.trim().toLowerCase();
        if (
          q &&
          !`${b.firstName} ${b.lastName} ${b.phone} ${b.country} ${b.receptionAccount}`
            .toLowerCase()
            .includes(q)
        ) {
          return false;
        }
        return true;
      }),
    [beneficiaries, search, countryFilter],
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const countryObj = DEFAULT_COUNTRIES.find((c) => c.code === form.country) || DEFAULT_COUNTRIES[1];
    try {
      if (editingId) {
        await updateDoc(doc(db, 'beneficiaries', editingId), {
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          phone: form.phone.trim(),
          country: form.country,
          currency: countryObj.currencyCode,
          receptionAccount: form.receptionAccount.trim(),
          channel: form.channel,
        });
      } else {
        const id = `ben_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
        await setDoc(doc(db, 'beneficiaries', id), {
          id,
          userId: profile.uid,
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          phone: form.phone.trim(),
          country: form.country,
          currency: countryObj.currencyCode,
          receptionAccount: form.receptionAccount.trim(),
          channel: form.channel,
          createdAt: new Date().toISOString(),
        });
      }
      setShowForm(false);
      setEditingId(null);
      setForm({
        firstName: '',
        lastName: '',
        phone: '',
        country: 'CI',
        receptionAccount: '',
        channel: PAYMENT_METHODS[0].id,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'beneficiaries');
    }
  };

  const startEdit = (b: Beneficiary) => {
    setEditingId(b.id);
    setForm({
      firstName: b.firstName,
      lastName: b.lastName,
      phone: b.phone,
      country: b.country,
      receptionAccount: b.receptionAccount,
      channel: b.channel,
    });
    setShowForm(true);
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'beneficiaries', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `beneficiaries/${id}`);
    }
  };

  return (
    <div className="space-y-5">
      <DashboardPageHeader
        icon={Users}
        title="Bénéficiaires"
        subtitle="Enregistrez et gérez vos destinataires fréquents pour vos transferts et retraits."
        actions={
          <button
            type="button"
            onClick={() => {
              setEditingId(null);
              setShowForm((p) => !p);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-[#1D63ED] text-white rounded-[12px] hover:bg-[#1752C9] transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{showForm ? 'Fermer le formulaire' : 'Ajouter un bénéficiaire'}</span>
          </button>
        }
      />

      <DashboardKpiStrip
        items={[
          {
            label: 'Total bénéficiaires',
            value: beneficiaries.length,
            subtext: 'Contacts enregistrés',
            tone: 'blue',
            icon: Users,
          },
          {
            label: 'Pays couverts',
            value: stats.countriesCount,
            subtext: 'Corridors configurés',
            tone: 'emerald',
            icon: Globe2,
          },
          {
            label: 'Mobile Money',
            value: stats.momoCount,
            subtext: 'Comptes instantanés',
            tone: 'violet',
            icon: Smartphone,
          },
          {
            label: 'Comptes bancaires',
            value: stats.bankCount,
            subtext: 'Virements / IBAN',
            tone: 'amber',
            icon: Landmark,
          },
        ]}
      />

      {showForm && (
        <DashboardPanelCard
          title={editingId ? 'Modifier le bénéficiaire' : 'Nouveau bénéficiaire'}
          subtitle="Ces coordonnées seront disponibles immédiatement lors de vos transferts"
        >
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Nom</label>
                <input
                  type="text"
                  required
                  value={form.lastName}
                  onChange={(e) => setForm({ ...form, lastName: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Prénom</label>
                <input
                  type="text"
                  required
                  value={form.firstName}
                  onChange={(e) => setForm({ ...form, firstName: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Téléphone</label>
                <input
                  type="tel"
                  required
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Pays</label>
                <select
                  value={form.country}
                  onChange={(e) => setForm({ ...form, country: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
                >
                  {DEFAULT_COUNTRIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name} ({c.currencyCode})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Canal</label>
                <select
                  value={form.channel}
                  onChange={(e) => setForm({ ...form, channel: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">
                Compte de réception (numéro Mobile Money ou IBAN)
              </label>
              <input
                type="text"
                required
                value={form.receptionAccount}
                onChange={(e) => setForm({ ...form, receptionAccount: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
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
                className="px-5 py-2 text-xs font-bold bg-[#1D63ED] text-white rounded-xl hover:bg-[#0B1F3A] dark:hover:bg-blue-500 night:hover:bg-blue-500 cursor-pointer"
              >
                Enregistrer
              </button>
            </div>
          </form>
        </DashboardPanelCard>
      )}

      <DashboardFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher un bénéficiaire par nom, téléphone ou pays..."
        filters={
          <select
            value={countryFilter}
            onChange={(e) => setCountryFilter(e.target.value)}
            className="px-3.5 py-2.5 text-xs font-medium border border-slate-200 dark:border-slate-700 night:border-[#1E2E4F] rounded-[12px] bg-[#F7F8FC] dark:bg-[#0E1627] night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E8F0FF]"
          >
            <option value="ALL">Tous les pays</option>
            {DEFAULT_COUNTRIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        }
      />

      <DashboardPanelCard
        title="Répertoire des bénéficiaires"
        subtitle={`${filtered.length} bénéficiaire(s) affiché(s)`}
        noPadding
      >
        {filtered.length === 0 ? (
          <DashboardEmptyState
            icon={Users}
            message="Aucun bénéficiaire trouvé."
            action={
              beneficiaries.length === 0 ? (
                <button
                  type="button"
                  onClick={() => setShowForm(true)}
                  className="px-4 py-2.5 text-xs font-semibold bg-[#1D63ED] text-white rounded-[12px] hover:bg-[#1752C9] cursor-pointer"
                >
                  Ajouter mon premier bénéficiaire
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F7F8FC] dark:bg-[#0E1627] night:bg-[#070D1B] border-b border-slate-100 dark:border-slate-800 night:border-[#192847] text-xs font-medium text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                <tr>
                  <th className="px-4 py-3">Nom complet</th>
                  <th className="px-4 py-3">Téléphone</th>
                  <th className="px-4 py-3">Pays / Devise</th>
                  <th className="px-4 py-3">Compte de réception</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 night:divide-[#1E2E4F]">
                {filtered.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/60 night:hover:bg-[#101A33] transition-colors">
                    <td className="px-4 py-3 font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                      {b.firstName} {b.lastName}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">{b.phone}</td>
                    <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                      {b.country} · {b.currency}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                      {b.receptionAccount} ({b.channel})
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => onNavigate('/app/send-money')}
                        className="px-2.5 py-1 text-xs font-semibold text-[#1D63ED] dark:text-blue-400 night:text-blue-400 hover:underline cursor-pointer"
                      >
                        Envoyer
                      </button>
                      <button
                        type="button"
                        onClick={() => startEdit(b)}
                        className="p-1.5 text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] hover:text-[#0B1F3A] dark:hover:text-white night:hover:text-white cursor-pointer"
                        aria-label="Modifier"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(b.id)}
                        className="p-1.5 text-red-600 dark:text-red-400 night:text-red-400 hover:text-red-800 dark:hover:text-red-300 night:hover:text-red-300 cursor-pointer"
                        aria-label="Supprimer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DashboardPanelCard>
    </div>
  );
};

interface DebtsPageProps {
  debts: DebtRecord[];
}

export const DebtsPage: React.FC<DebtsPageProps> = ({ debts }) => {
  const { profile, wallet, systemSettings } = useAuth();
  const currency = wallet?.primaryCurrency || 'XAF';
  const [activeDebt, setActiveDebt] = useState<DebtRecord | null>(null);
  const [repayAmount, setRepayAmount] = useState('');
  const [note, setNote] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const summary = useMemo(() => {
    const totalInitial = debts.reduce((s, d) => s + d.initialAmount, 0);
    const totalPaid = debts.reduce((s, d) => s + d.paidAmount, 0);
    const totalRemaining = debts.reduce((s, d) => s + d.remainingAmount, 0);
    const openCount = debts.filter((d) => ['PENDING', 'PARTIAL', 'OVERDUE'].includes(d.status)).length;
    return { totalInitial, totalPaid, totalRemaining, openCount };
  }, [debts]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return debts.filter((d) => {
      if (statusFilter !== 'ALL' && d.status !== statusFilter) return false;
      if (q && !`${d.reference} ${d.reason}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [debts, search, statusFilter]);

  const openRepay = (debt: DebtRecord) => {
    setActiveDebt(debt);
    setRepayAmount(String(debt.remainingAmount));
    setNote('');
    setError(null);
  };

  const handleRepay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !activeDebt) return;
    const amt = Number(repayAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Veuillez saisir un montant valide.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const tx = await executeDebtRepayment({
        profile,
        debt: activeDebt,
        repayAmount: amt,
        note,
        adminTreasuryUid: systemSettings?.adminTreasuryUid,
      });
      notifyTelegramEvent({
        type: 'DEBT_REPAYMENT',
        title: 'Remboursement de dette enregistré',
        reference: tx.reference,
        amount: amt,
        currency: activeDebt.currency,
        status: tx.status,
        details: note.trim() ? note.trim().slice(0, 120) : activeDebt.reason || activeDebt.reference,
      });
      setSuccessMsg(`Remboursement enregistré (${tx.reference}).`);
      setActiveDebt(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du remboursement.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <DashboardPageHeader
        icon={FileWarning}
        title="Mes dettes & échéances"
        subtitle="Suivez vos engagements et effectuez vos remboursements depuis votre solde disponible."
      />

      <DashboardKpiStrip
        items={[
          {
            label: `Total initial (${currency})`,
            value: formatMoney(summary.totalInitial, currency),
            subtext: `${debts.length} dossier(s) enregistré(s)`,
            tone: 'blue',
            icon: FileWarning,
          },
          {
            label: `Déjà payé (${currency})`,
            value: formatMoney(summary.totalPaid, currency),
            subtext: 'Remboursements effectués',
            tone: 'emerald',
            icon: CheckCircle2,
          },
          {
            label: `Restant à payer (${currency})`,
            value: formatMoney(summary.totalRemaining, currency),
            subtext: `${summary.openCount} échéance(s) ouverte(s)`,
            tone: 'amber',
            icon: Clock,
          },
          {
            label: `Solde disponible (${currency})`,
            value: formatMoney(wallet?.availableBalance || 0, currency),
            subtext: 'Utilisable pour rembourser',
            tone: 'violet',
            icon: Wallet,
          },
        ]}
      />

      {successMsg && (
        <div className="flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-300 night:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/45 night:bg-emerald-950/45 border border-emerald-200 dark:border-emerald-900 night:border-emerald-900 rounded-2xl p-3.5">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {activeDebt && (
        <DashboardPanelCard
          title={`Rembourser ${activeDebt.reference}`}
          subtitle={`${activeDebt.reason} · Restant : ${formatMoney(activeDebt.remainingAmount, activeDebt.currency)}`}
        >
          <form onSubmit={handleRepay} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">
                  Montant à rembourser ({activeDebt.currency}) — Total ou partiel
                </label>
                <input
                  type="number"
                  min={1}
                  max={activeDebt.remainingAmount}
                  required
                  value={repayAmount}
                  onChange={(e) => setRepayAmount(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Note (facultative)</label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
                />
              </div>
            </div>
            {error && <p className="text-xs text-red-700 dark:text-red-300 night:text-red-300 bg-red-50 dark:bg-red-950/50 night:bg-red-950/50 border border-red-200 dark:border-red-900 night:border-red-900 p-3 rounded-xl">{error}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setActiveDebt(null)}
                className="px-4 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#25365C] text-[#0B1F3A] dark:text-slate-200 night:text-[#E6EEFF] rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#101A33] cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={loading}
                className="px-5 py-2 text-xs font-bold bg-[#1D63ED] text-white rounded-xl hover:bg-[#0B1F3A] dark:hover:bg-blue-500 night:hover:bg-blue-500 cursor-pointer"
              >
                {loading ? 'Traitement...' : 'Confirmer le remboursement'}
              </button>
            </div>
          </form>
        </DashboardPanelCard>
      )}

      <DashboardFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher par référence ou motif..."
        filters={
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3.5 py-2.5 text-xs font-medium border border-slate-200 dark:border-slate-700 night:border-[#1E2E4F] rounded-[12px] bg-[#F7F8FC] dark:bg-[#0E1627] night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E8F0FF]"
          >
            <option value="ALL">Tous les statuts</option>
            <option value="PENDING">En attente</option>
            <option value="PARTIAL">Partiel</option>
            <option value="OVERDUE">En retard</option>
            <option value="PAID">Soldé</option>
          </select>
        }
      />

      <DashboardPanelCard
        title="Liste des dettes & échéances"
        subtitle={`${filtered.length} dossier(s) affiché(s)`}
        noPadding
      >
        {filtered.length === 0 ? (
          <DashboardEmptyState
            icon={FileWarning}
            message="Aucune dette enregistrée pour ces critères."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F7F8FC] dark:bg-[#0E1627] night:bg-[#070D1B] border-b border-slate-100 dark:border-slate-800 night:border-[#192847] text-xs font-medium text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                <tr>
                  <th className="px-4 py-3">Référence / Motif</th>
                  <th className="px-4 py-3 text-right">Initial</th>
                  <th className="px-4 py-3 text-right">Payé</th>
                  <th className="px-4 py-3 text-right">Restant</th>
                  <th className="px-4 py-3">Échéance</th>
                  <th className="px-4 py-3">Statut</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 night:divide-[#1E2E4F]">
                {filtered.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/60 night:hover:bg-[#101A33] transition-colors">
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">{d.reference}</p>
                      <p className="text-xs text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">{d.reason}</p>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                      {formatMoney(d.initialAmount, d.currency)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 night:text-emerald-400">
                      {formatMoney(d.paidAmount, d.currency)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-red-700 dark:text-red-400 night:text-red-400">
                      {formatMoney(d.remainingAmount, d.currency)}
                    </td>
                    <td className="px-4 py-3 text-xs tabular-nums text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">{d.dueDate}</td>
                    <td className="px-4 py-3">
                      <StatusText status={d.status} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      {['PENDING', 'PARTIAL', 'OVERDUE'].includes(d.status) && d.remainingAmount > 0 && (
                        <button
                          type="button"
                          onClick={() => openRepay(d)}
                          className="px-3 py-1.5 text-xs font-bold bg-[#1D63ED] text-white rounded-lg hover:bg-[#0B1F3A] dark:hover:bg-blue-500 night:hover:bg-blue-500 cursor-pointer"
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
      </DashboardPanelCard>
    </div>
  );
};
