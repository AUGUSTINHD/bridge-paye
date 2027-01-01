import React, { useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Download,
  FileDown,
  FileText,
  ListOrdered,
  Printer,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { DEFAULT_COUNTRIES, formatMoney } from "../../data/catalog.ts";
import { downloadTransactionReceiptPdf } from "../../lib/receiptPdf.ts";
import { downloadCsvFile } from "../../lib/csvExport.ts";
import { useAuth } from "../../context/AuthContext.tsx";
import { StatusText } from "../../components/StatusText.tsx";
import {
  DashboardEmptyState,
  DashboardFilterBar,
  DashboardKpiStrip,
  DashboardPageHeader,
  DashboardPanelCard,
} from "../../components/DashboardUi.tsx";
import type { TransactionRecord } from "../../types/brige.ts";

interface TransactionsPageProps {
  transactions: TransactionRecord[];
  selectedTxId?: string;
  onNavigate: (path: string) => void;
}

export const TransactionsPage: React.FC<TransactionsPageProps> = ({
  transactions,
  selectedTxId,
  onNavigate,
}) => {
  const { wallet } = useAuth();
  const currency = wallet?.primaryCurrency || 'XAF';
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [countryFilter, setCountryFilter] = useState('ALL');
  const [dateFilter, setDateFilter] = useState('');

  const summary = useMemo(() => {
    const completedVol = transactions
      .filter((t) => t.status === 'COMPLETED')
      .reduce((s, t) => s + t.amount, 0);
    const pendingCount = transactions.filter((t) => t.status === 'PENDING').length;
    const totalFees = transactions.reduce((s, t) => s + (t.fee || 0), 0);
    return { completedVol, pendingCount, totalFees };
  }, [transactions]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (typeFilter !== 'ALL' && tx.type !== typeFilter) return false;
      if (statusFilter !== 'ALL' && tx.status !== statusFilter) return false;
      if (countryFilter !== 'ALL' && tx.countryTo !== countryFilter && tx.countryFrom !== countryFilter) {
        return false;
      }
      if (dateFilter && !tx.createdAt.startsWith(dateFilter)) return false;
      if (
        q &&
        !`${tx.reference} ${tx.recipientName} ${tx.senderName} ${tx.method}`.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [transactions, search, typeFilter, statusFilter, countryFilter, dateFilter]);

  const exportCsv = () => {
    const headers = ['Reference', 'Type', 'Statut', 'Destinataire', 'Montant', 'Frais', 'Devise', 'Date'];
    const rows = filtered.map((tx) => [
      tx.reference,
      tx.type,
      tx.status,
      tx.recipientName || '',
      tx.amount,
      tx.fee,
      tx.currency,
      tx.createdAt,
    ]);
    downloadCsvFile(`bridge-transactions-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
  };

  if (selectedTxId) {
    const tx = transactions.find((t) => t.id === selectedTxId);
    if (!tx) {
      return (
        <DashboardPanelCard title="Reçu de transaction">
          <DashboardEmptyState
            icon={FileText}
            message="Transaction introuvable."
            action={
              <button
                type="button"
                onClick={() => onNavigate('/app/transactions')}
                className="px-4 py-2 text-xs font-bold bg-[#061224] text-white rounded-full cursor-pointer"
              >
                Retour aux transactions
              </button>
            }
          />
        </DashboardPanelCard>
      );
    }

    return (
      <div className="space-y-5">
        <DashboardPageHeader
          icon={FileText}
          title={tx.reference}
          subtitle={`Reçu officiel BRIDGE · ${new Date(tx.createdAt).toLocaleString('fr-FR')}`}
          actions={
            <div className="flex flex-wrap items-center gap-2 no-print">
              <button
                type="button"
                onClick={() => onNavigate('/app/transactions')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#1B2F52] bg-white dark:bg-[#0D1A30] night:bg-[#081226] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] rounded-[12px] hover:bg-[#F4F7FB] dark:hover:bg-slate-800 night:hover:bg-[#0E1C38] cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Historique</span>
              </button>
              <button
                type="button"
                onClick={() => downloadTransactionReceiptPdf(tx)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold bg-[#1565FF] text-white rounded-full shadow-[0_8px_20px_rgba(21,101,255,0.24)] hover:bg-[#0D4FD6] transition-colors cursor-pointer"
              >
                <FileDown className="w-4 h-4" />
                <span>Télécharger PDF</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#1B2F52] bg-white dark:bg-[#0D1A30] night:bg-[#081226] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] rounded-[12px] hover:bg-[#F4F7FB] dark:hover:bg-slate-800 night:hover:bg-[#0E1C38] cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimer</span>
              </button>
            </div>
          }
        />

        <DashboardKpiStrip
          items={[
            {
              label: `Montant (${tx.currency})`,
              value: formatMoney(tx.amount, tx.currency),
              subtext: tx.type,
              tone: 'blue',
              icon: Wallet,
            },
            {
              label: `Frais BRIDGE (${tx.currency})`,
              value: formatMoney(tx.fee, tx.currency),
              subtext: tx.method,
              tone: 'amber',
              icon: FileText,
            },
            {
              label: 'Score de risque',
              value: `${tx.riskScore}/100`,
              subtext: 'Contrôle automatique',
              tone: 'violet',
              icon: ShieldCheck,
            },
            {
              label: 'Statut officiel',
              value: tx.status,
              subtext: new Date(tx.createdAt).toLocaleDateString('fr-FR'),
              tone: 'emerald',
              icon: CheckCircle2,
            },
          ]}
        />

        <DashboardPanelCard
          title="Détails de l’opération"
          subtitle={`Référence ${tx.reference}`}
        >
          <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 text-sm">
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">Type d’opération</dt>
              <dd className="mt-1 font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">{tx.type}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">Statut</dt>
              <dd className="mt-1">
                <StatusText status={tx.status} />
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">Expéditeur</dt>
              <dd className="mt-1 font-medium text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">{tx.senderName}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">Destinataire</dt>
              <dd className="mt-1 font-medium text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">{tx.recipientName}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">Montant</dt>
              <dd className="mt-1 font-mono font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] tabular-nums">
                {formatMoney(tx.amount, tx.currency)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">Frais BRIDGE</dt>
              <dd className="mt-1 font-mono tabular-nums text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                {formatMoney(tx.fee, tx.currency)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">Méthode</dt>
              <dd className="mt-1 text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">{tx.method}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">Horodatage</dt>
              <dd className="mt-1 text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] tabular-nums">
                {new Date(tx.createdAt).toLocaleString('fr-FR')}
              </dd>
            </div>
            {(tx.debtDeducted || 0) > 0 && (
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">Dette coupée (vers admin)</dt>
                <dd className="mt-1 font-mono font-bold text-red-700 dark:text-red-400 night:text-red-400 tabular-nums">
                  -{formatMoney(tx.debtDeducted || 0, tx.currency)}
                </dd>
              </div>
            )}
          </dl>
        </DashboardPanelCard>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <DashboardPageHeader
        icon={ListOrdered}
        title="Transactions"
        subtitle="Historique complet de vos dépôts, transferts, retraits et remboursements."
        actions={
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#1B2F52] bg-white dark:bg-[#0D1A30] night:bg-[#081226] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] rounded-[12px] hover:bg-[#F4F7FB] dark:hover:bg-slate-800 night:hover:bg-[#0E1C38] cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Exporter CSV</span>
          </button>
        }
      />

      <DashboardKpiStrip
        items={[
          {
            label: 'Total transactions',
            value: transactions.length,
            subtext: `${filtered.length} affichée(s) avec filtres`,
            tone: 'blue',
            icon: ListOrdered,
          },
          {
            label: `Volume validé (${currency})`,
            value: formatMoney(summary.completedVol, currency),
            subtext: 'Opérations complétées',
            tone: 'emerald',
            icon: CheckCircle2,
          },
          {
            label: 'En attente',
            value: summary.pendingCount,
            subtext: 'Validation en cours',
            tone: 'amber',
            icon: Clock,
          },
          {
            label: `Frais cumulés (${currency})`,
            value: formatMoney(summary.totalFees, currency),
            subtext: 'Total des frais appliqués',
            tone: 'violet',
            icon: Wallet,
          },
        ]}
      />

      <DashboardFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher par référence, destinataire ou méthode..."
        filters={
          <>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-3.5 py-2.5 text-xs font-medium border border-slate-200 dark:border-slate-700 night:border-[#1B2F52] rounded-[12px] bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]"
            >
              <option value="ALL">Tous les types</option>
              <option value="DEPOSIT">Dépôt</option>
              <option value="TRANSFER">Transfert</option>
              <option value="WITHDRAWAL">Retrait</option>
              <option value="PAYMENT_LINK">Lien de paiement</option>
              <option value="DEBT_REPAYMENT">Remboursement dette</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3.5 py-2.5 text-xs font-medium border border-slate-200 dark:border-slate-700 night:border-[#1B2F52] rounded-[12px] bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]"
            >
              <option value="ALL">Tous les statuts</option>
              <option value="COMPLETED">Validé</option>
              <option value="PENDING">En attente</option>
              <option value="FAILED">Échoué</option>
              <option value="BLOCKED">Bloqué</option>
            </select>

            <select
              value={countryFilter}
              onChange={(e) => setCountryFilter(e.target.value)}
              className="px-3.5 py-2.5 text-xs font-medium border border-slate-200 dark:border-slate-700 night:border-[#1B2F52] rounded-[12px] bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]"
            >
              <option value="ALL">Tous les pays</option>
              {DEFAULT_COUNTRIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </select>

            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="px-3.5 py-2.5 text-xs font-medium border border-slate-200 dark:border-slate-700 night:border-[#1B2F52] rounded-[12px] bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]"
            />
          </>
        }
      />

      <DashboardPanelCard
        title="Journal des transactions"
        subtitle={`${filtered.length} opération(s)`}
        noPadding
      >
        {filtered.length === 0 ? (
          <DashboardEmptyState
            icon={ListOrdered}
            message="Aucune transaction ne correspond aux filtres sélectionnés."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] text-xs font-medium text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                <tr>
                  <th className="px-4 py-3">Référence</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Destinataire</th>
                  <th className="px-4 py-3 text-right">Montant</th>
                  <th className="px-4 py-3 text-right">Frais</th>
                  <th className="px-4 py-3">Statut</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3 text-right">Reçu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] night:divide-[#1B2F52]">
                {filtered.map((tx) => {
                  const isCredit =
                    tx.type === 'DEPOSIT' ||
                    tx.type === 'PAYMENT_LINK' ||
                    tx.type === 'REFUND' ||
                    (tx.type === 'TRANSFER' && tx.method?.includes('Réception'));
                  return (
                  <tr key={tx.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/60 night:hover:bg-[#0E1C38] transition-colors">
                    <td
                      onClick={() => onNavigate(`/app/transactions/${tx.id}`)}
                      className="px-4 py-3 font-mono text-xs font-bold text-[#1565FF] dark:text-blue-400 night:text-blue-400 cursor-pointer hover:underline"
                    >
                      {tx.reference}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">{tx.type}</td>
                    <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">{tx.recipientName}</td>
                    <td
                      className={`px-4 py-3 text-right font-mono tabular-nums font-semibold ${
                        isCredit
                          ? 'text-emerald-700 dark:text-emerald-400 night:text-emerald-400'
                          : 'text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]'
                      }`}
                    >
                      {isCredit ? '+' : '-'}
                      {formatMoney(tx.amount, tx.currency)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                      {formatMoney(tx.fee, tx.currency)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText status={tx.status} />
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] tabular-nums">
                      {new Date(tx.createdAt).toLocaleDateString('fr-FR')}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => downloadTransactionReceiptPdf(tx)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#1E3354] text-[#061224] dark:text-slate-200 night:text-[#E6EEFF] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 night:hover:bg-[#0E1C38] cursor-pointer"
                      >
                        <FileDown className="w-3.5 h-3.5" />
                        PDF
                      </button>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </DashboardPanelCard>
    </div>
  );
};

