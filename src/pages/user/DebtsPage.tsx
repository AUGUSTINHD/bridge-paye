import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  FileWarning,
  Wallet,
} from 'lucide-react';
import { formatMoney } from '../../data/catalog.ts';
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
import type { DebtRecord } from '../../types/brige.ts';

interface DebtsPageProps {
  debts: DebtRecord[];
  repayDebtId?: string;
  onNavigate: (path: string) => void;
}

export const DebtsPage: React.FC<DebtsPageProps> = ({ debts, repayDebtId, onNavigate }) => {
  const { profile, wallet, systemSettings } = useAuth();
  const currency = wallet?.primaryCurrency || 'XAF';
  const [repayAmount, setRepayAmount] = useState('');
  const [note, setNote] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const activeDebt = useMemo(
    () => (repayDebtId ? debts.find((d) => d.id === repayDebtId) || null : null),
    [debts, repayDebtId],
  );

  useEffect(() => {
    if (activeDebt) {
      setRepayAmount(String(activeDebt.remainingAmount));
      setNote('');
      setError(null);
    }
  }, [activeDebt]);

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
      onNavigate('/app/debts');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du remboursement.');
    } finally {
      setLoading(false);
    }
  };

  // Dedicated Debt Repayment Page (/app/debts/:id/repay)
  if (repayDebtId) {
    if (!activeDebt) {
      return (
        <div className="space-y-6">
          <DashboardPageHeader
            icon={FileWarning}
            title="Remboursement de dette"
            subtitle="Dossier introuvable."
            actions={
              <button
                type="button"
                onClick={() => onNavigate('/app/debts')}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold border border-[#DCE5F4] dark:border-[#1E3354] bg-white dark:bg-[#0D1A30] text-[#061224] dark:text-slate-100 rounded-full hover:bg-[#F4F7FB] cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Retour aux dettes</span>
              </button>
            }
          />
          <DashboardPanelCard title="Échéance introuvable">
            <DashboardEmptyState
              icon={FileWarning}
              message="Cette dette est introuvable ou déjà clôturée."
              action={
                <button
                  type="button"
                  onClick={() => onNavigate('/app/debts')}
                  className="px-5 py-2.5 text-xs font-bold bg-[#1565FF] text-white rounded-full cursor-pointer"
                >
                  Retour à mes dettes
                </button>
              }
            />
          </DashboardPanelCard>
        </div>
      );
    }

    return (
      <div className="space-y-6">
        <DashboardPageHeader
          icon={FileWarning}
          title={`Rembourser ${activeDebt.reference}`}
          subtitle={`${activeDebt.reason} · Échéance : ${activeDebt.dueDate}`}
          actions={
            <button
              type="button"
              onClick={() => onNavigate('/app/debts')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold border border-[#DCE5F4] dark:border-[#1E3354] night:border-[#1A2D50] bg-white dark:bg-[#0D1A30] night:bg-[#081226] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] rounded-full hover:bg-[#F4F7FB] dark:hover:bg-[#132544] cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Retour aux dettes</span>
            </button>
          }
        />

        <DashboardPanelCard
          title="Effectuer un remboursement"
          subtitle="Remboursez tout ou partie de cette dette depuis votre portefeuille BRIDGE"
        >
          <form onSubmit={handleRepay} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                  Montant à rembourser ({activeDebt.currency}) — Total ou partiel
                </label>
                <input
                  type="number"
                  min={1}
                  max={activeDebt.remainingAmount}
                  required
                  value={repayAmount}
                  onChange={(e) => setRepayAmount(e.target.value)}
                  className="w-full px-4 py-2.5 text-sm font-mono tabular-nums border border-[#DCE5F4] dark:border-[#1E3354] night:border-[#1A2D50] rounded-[14px] bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] focus:bg-white dark:focus:bg-[#0D1A30] focus:border-[#1565FF] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                  Note (facultative)
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="w-full px-4 py-2.5 text-sm border border-[#DCE5F4] dark:border-[#1E3354] night:border-[#1A2D50] rounded-[14px] bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] focus:bg-white dark:focus:bg-[#0D1A30] focus:border-[#1565FF] focus:outline-none"
                />
              </div>
            </div>
            {error && (
              <p className="text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 p-3.5 rounded-[14px]">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => onNavigate('/app/debts')}
                className="px-5 py-2.5 text-xs font-semibold border border-[#DCE5F4] dark:border-[#1E3354] text-[#061224] dark:text-slate-200 rounded-full hover:bg-[#F4F7FB] dark:hover:bg-[#132544] cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={loading}
                className="px-6 py-2.5 text-xs font-bold bg-[#1565FF] text-white rounded-full shadow-[0_8px_20px_rgba(21,101,255,0.26)] hover:bg-[#0D4FD6] disabled:opacity-60 cursor-pointer"
              >
                {loading ? 'Traitement...' : 'Confirmer le remboursement'}
              </button>
            </div>
          </form>
        </DashboardPanelCard>

        <DashboardKpiStrip
          items={[
            {
              label: 'Montant initial',
              value: formatMoney(activeDebt.initialAmount, activeDebt.currency),
              subtext: activeDebt.reference,
              tone: 'blue',
              icon: FileWarning,
            },
            {
              label: 'Déjà remboursé',
              value: formatMoney(activeDebt.paidAmount, activeDebt.currency),
              subtext: 'Cumul versé',
              tone: 'emerald',
              icon: CheckCircle2,
            },
            {
              label: 'Restant à payer',
              value: formatMoney(activeDebt.remainingAmount, activeDebt.currency),
              subtext: `Échéance ${activeDebt.dueDate}`,
              tone: 'amber',
              icon: Clock,
            },
            {
              label: 'Votre solde disponible',
              value: formatMoney(wallet?.availableBalance || 0, currency),
              subtext: 'Utilisable immédiatement',
              tone: 'violet',
              icon: Wallet,
            },
          ]}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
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
        <div className="flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/45 border border-emerald-200 dark:border-emerald-900 rounded-[18px] p-4">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      <DashboardFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher par référence ou motif..."
        filters={
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-4 py-2.5 text-xs font-semibold border border-[#DCE5F4] dark:border-[#1E3354] night:border-[#1A2D50] rounded-full bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]"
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
              <thead className="bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] text-xs font-semibold text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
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
              <tbody className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] night:divide-[#1B2F52]">
                {filtered.map((d) => (
                  <tr key={d.id} className="hover:bg-[#F4F7FB]/80 dark:hover:bg-[#132544]/60 night:hover:bg-[#0E1C38] transition-colors">
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">{d.reference}</p>
                      <p className="text-xs text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">{d.reason}</p>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      {formatMoney(d.initialAmount, d.currency)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatMoney(d.paidAmount, d.currency)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-rose-700 dark:text-rose-400">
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
                          onClick={() => onNavigate(`/app/debts/${d.id}/repay`)}
                          className="px-4 py-1.5 text-xs font-bold bg-[#1565FF] text-white rounded-full hover:bg-[#0D4FD6] cursor-pointer shadow-[0_6px_14px_rgba(21,101,255,0.24)]"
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
