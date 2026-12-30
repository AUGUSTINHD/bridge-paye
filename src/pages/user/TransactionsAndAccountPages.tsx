import React, { useEffect, useMemo, useState } from 'react';
import { collection, doc, getDocs, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import {
  Chart as ChartJS,
  ArcElement,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  DoughnutController,
  LineController,
  Filler,
  Tooltip,
  Legend,
} from 'chart.js';
import { Doughnut, Line } from 'react-chartjs-2';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  Bell,
  Camera,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileDown,
  FileText,
  Globe2,
  LifeBuoy,
  ListOrdered,
  Lock,
  LogOut,
  MessageSquare,
  Printer,
  Send,
  Settings,
  Shield,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { notifyTelegramEvent } from '../../lib/telegram.ts';
import { authFetch, db, handleFirestoreError, OperationType } from '../../lib/firebase.ts';
import { DEFAULT_COUNTRIES, formatMoney } from '../../data/catalog.ts';
import { downloadTransactionReceiptPdf } from '../../lib/receiptPdf.ts';
import { downloadCsvFile } from '../../lib/csvExport.ts';
import { PWAInstallButton } from '../../components/PWAInstallButton.tsx';
import { prepareKycImageFile, type PreparedKycImage } from '../../lib/kycMedia.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useTheme } from '../../context/ThemeContext.tsx';
import { ThemeSwitcher } from '../../components/ThemeSwitcher.tsx';
import { StatusText } from '../../components/StatusText.tsx';
import { OtpModal } from '../../components/OtpModal.tsx';
import { KycCameraModal } from '../../components/KycCameraModal.tsx';
import {
  DashboardEmptyState,
  DashboardFilterBar,
  DashboardKpiStrip,
  DashboardPageHeader,
  DashboardPanelCard,
} from '../../components/DashboardUi.tsx';
import userAvatarImg from '../../assets/images/avatar_user_profile_1797195522911.jpg';
import type {
  AppNotification,
  KycPhoto,
  KycPhotoKind,
  KycSubmission,
  SupportTicket,
  TransactionRecord,
  UserSession,
} from '../../types/brige.ts';

ChartJS.register(
  DoughnutController,
  LineController,
  ArcElement,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Filler,
  Tooltip,
  Legend,
);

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
                className="px-4 py-2 text-xs font-bold bg-[#0B1F3A] text-white rounded-xl cursor-pointer"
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
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-900 night:bg-[#0B1224] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#101A33] cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Historique</span>
              </button>
              <button
                type="button"
                onClick={() => downloadTransactionReceiptPdf(tx)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-[#1D63ED] text-white rounded-xl hover:bg-[#0B1F3A] dark:hover:bg-blue-500 night:hover:bg-blue-500 cursor-pointer"
              >
                <FileDown className="w-4 h-4" />
                <span>Télécharger PDF</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-900 night:bg-[#0B1224] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#101A33] cursor-pointer"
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
              <dd className="mt-1 font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">{tx.type}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">Statut</dt>
              <dd className="mt-1">
                <StatusText status={tx.status} />
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">Expéditeur</dt>
              <dd className="mt-1 font-medium text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">{tx.senderName}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">Destinataire</dt>
              <dd className="mt-1 font-medium text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">{tx.recipientName}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">Montant</dt>
              <dd className="mt-1 font-mono font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] tabular-nums">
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
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-900 night:bg-[#0B1224] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#101A33] cursor-pointer"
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
              className="px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-slate-50 dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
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
              className="px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-slate-50 dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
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
              className="px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-slate-50 dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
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
              className="px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-slate-50 dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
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
              <thead className="bg-slate-50/90 dark:bg-slate-800/70 night:bg-[#070D1B] border-b border-slate-100 dark:border-slate-800 night:border-[#1E2E4F] text-xs font-semibold text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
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
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 night:divide-[#1E2E4F]">
                {filtered.map((tx) => {
                  const isCredit =
                    tx.type === 'DEPOSIT' ||
                    tx.type === 'PAYMENT_LINK' ||
                    tx.type === 'REFUND' ||
                    (tx.type === 'TRANSFER' && tx.method?.includes('Réception'));
                  return (
                  <tr key={tx.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/60 night:hover:bg-[#101A33] transition-colors">
                    <td
                      onClick={() => onNavigate(`/app/transactions/${tx.id}`)}
                      className="px-4 py-3 font-mono text-xs font-bold text-[#1D63ED] dark:text-blue-400 night:text-blue-400 cursor-pointer hover:underline"
                    >
                      {tx.reference}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">{tx.type}</td>
                    <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">{tx.recipientName}</td>
                    <td
                      className={`px-4 py-3 text-right font-mono tabular-nums font-semibold ${
                        isCredit
                          ? 'text-emerald-700 dark:text-emerald-400 night:text-emerald-400'
                          : 'text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]'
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
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#25365C] text-[#0B1F3A] dark:text-slate-200 night:text-[#E6EEFF] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 night:hover:bg-[#101A33] cursor-pointer"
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

export const UserStatsPage: React.FC<{ transactions: TransactionRecord[] }> = ({ transactions }) => {
  const { wallet } = useAuth();
  const { theme } = useTheme();
  const isDarkTheme = theme === 'dark' || theme === 'night';
  const chartTextColor = theme === 'night' ? '#8DA2CB' : theme === 'dark' ? '#94A3B8' : '#64748B';
  const chartGridColor =
    theme === 'night'
      ? 'rgba(141, 162, 203, 0.14)'
      : theme === 'dark'
        ? 'rgba(148, 163, 184, 0.14)'
        : 'rgba(148, 163, 184, 0.18)';
  const currency = wallet?.primaryCurrency || 'XAF';

  const typeCounts = useMemo(() => {
    const counts = { DEPOSIT: 0, TRANSFER: 0, WITHDRAWAL: 0, DEBT_REPAYMENT: 0 };
    transactions.forEach((t) => {
      if (t.type in counts) counts[t.type as keyof typeof counts] += t.amount;
    });
    return counts;
  }, [transactions]);

  const series = useMemo(() => transactions.slice(0, 12).reverse(), [transactions]);

  return (
    <div className="space-y-5">
      <DashboardPageHeader
        icon={BarChart3}
        title="Statistiques financières"
        subtitle={`Analyse détaillée de vos flux et volumes sur votre portefeuille (${currency}).`}
      />

      <DashboardKpiStrip
        items={[
          {
            label: `Total envoyé (${currency})`,
            value: formatMoney(wallet?.totalSent || 0, currency),
            subtext: 'Transferts sortants',
            tone: 'blue',
            icon: Send,
          },
          {
            label: `Total reçu (${currency})`,
            value: formatMoney(wallet?.totalReceived || 0, currency),
            subtext: 'Encaissements & liens',
            tone: 'emerald',
            icon: ArrowDownLeft,
          },
          {
            label: `Total dépôts (${currency})`,
            value: formatMoney(wallet?.totalDeposited || 0, currency),
            subtext: 'Rechargements validés',
            tone: 'violet',
            icon: Wallet,
          },
          {
            label: `Total retraits (${currency})`,
            value: formatMoney(wallet?.totalWithdrawn || 0, currency),
            subtext: 'Décaissements effectués',
            tone: 'amber',
            icon: ArrowUpRight,
          },
        ]}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <DashboardPanelCard
          title={`Répartition par type (${currency})`}
          subtitle="Volumes cumulés par nature d’opération"
        >
          <div className="h-64 flex justify-center">
            <Doughnut
              data={{
                labels: ['Dépôts', 'Transferts', 'Retraits', 'Dettes'],
                datasets: [
                  {
                    data: [
                      typeCounts.DEPOSIT,
                      typeCounts.TRANSFER,
                      typeCounts.WITHDRAWAL,
                      typeCounts.DEBT_REPAYMENT,
                    ],
                    backgroundColor: ['#1D63ED', '#10B981', '#F59E0B', '#9361F7'],
                    borderWidth: 2,
                    borderColor: theme === 'night' ? '#0B1224' : theme === 'dark' ? '#0F172A' : '#FFFFFF',
                  },
                ],
              }}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                cutout: '64%',
                plugins: {
                  legend: {
                    position: 'bottom',
                    labels: { color: isDarkTheme ? chartTextColor : '#475569' },
                  },
                },
              }}
            />
          </div>
        </DashboardPanelCard>

        <DashboardPanelCard
          title="Évolution chronologique des montants"
          subtitle="Dernières opérations enregistrées"
        >
          <div className="h-64">
            <Line
              data={{
                labels: series.map((t) => t.reference.slice(-6)),
                datasets: [
                  {
                    label: `Montant (${currency})`,
                    data: series.map((t) => t.amount),
                    borderColor: '#1D63ED',
                    backgroundColor: 'rgba(29, 99, 237, 0.14)',
                    borderWidth: 2.5,
                    fill: true,
                    tension: 0.35,
                  },
                ],
              }}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                  y: {
                    grid: { color: chartGridColor },
                    ticks: { color: chartTextColor },
                  },
                  x: {
                    grid: { display: false },
                    ticks: { color: chartTextColor },
                  },
                },
              }}
            />
          </div>
        </DashboardPanelCard>
      </div>
    </div>
  );
};

export const KycPage: React.FC<{ submissions: KycSubmission[] }> = ({ submissions }) => {
  const { profile } = useAuth();
  const [docType, setDocType] = useState<'CNI' | 'PASSPORT' | 'PERMIT'>('CNI');
  const [docNumber, setDocNumber] = useState('');
  const [country, setCountry] = useState(profile?.country || 'CM');
  const [notes, setNotes] = useState('');

  const [frontPhoto, setFrontPhoto] = useState<PreparedKycImage | null>(null);
  const [backPhoto, setBackPhoto] = useState<PreparedKycImage | null>(null);
  const [selfiePhoto, setSelfiePhoto] = useState<PreparedKycImage | null>(null);
  const [processingSlot, setProcessingSlot] = useState<KycPhotoKind | null>(null);
  const [cameraTarget, setCameraTarget] = useState<KycPhotoKind | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const [previewSub, setPreviewSub] = useState<KycSubmission | null>(null);
  const [previewPhotos, setPreviewPhotos] = useState<KycPhoto[]>([]);
  const [loadingPreview, setLoadingPreview] = useState(false);

  const backRequired = docType !== 'PASSPORT';

  const docLabels = useMemo(() => {
    if (docType === 'PASSPORT') {
      return {
        frontTitle: 'Page d’identité du passeport',
        frontHint: 'Page principale avec photo et bande MRZ lisible',
        backTitle: 'Page visa / cachet (facultatif)',
        backHint: 'Optionnel pour le passeport',
      };
    }
    if (docType === 'PERMIT') {
      return {
        frontTitle: 'Recto du permis de conduire',
        frontHint: 'Face avant nette, sans reflet ni coupure',
        backTitle: 'Verso du permis de conduire',
        backHint: 'Face arrière complète et lisible',
      };
    }
    return {
      frontTitle: 'Recto de la CNI',
      frontHint: 'Face avant avec photo et numéro lisibles',
      backTitle: 'Verso de la CNI',
      backHint: 'Face arrière complète avec signature/cachet',
    };
  }, [docType]);

  const setSlotPhoto = (slot: KycPhotoKind, img: PreparedKycImage | null) => {
    setErrorMsg(null);
    setSaved(false);
    if (slot === 'front') setFrontPhoto(img);
    else if (slot === 'back') setBackPhoto(img);
    else setSelfiePhoto(img);
  };

  const handleFileChange = async (slot: KycPhotoKind, file?: File | null) => {
    if (!file) return;
    setErrorMsg(null);
    setSaved(false);
    setProcessingSlot(slot);
    try {
      const prepared = await prepareKycImageFile(file);
      setSlotPhoto(slot, prepared);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Impossible de traiter cette image.');
    } finally {
      setProcessingSlot(null);
    }
  };

  const handleOpenPreview = async (sub: KycSubmission) => {
    setPreviewSub(sub);
    setPreviewPhotos([]);
    setLoadingPreview(true);
    try {
      const snap = await getDocs(collection(db, 'kyc_submissions', sub.id, 'photos'));
      const order: Record<string, number> = { front: 0, back: 1, selfie: 2 };
      const list = snap.docs
        .map((d) => d.data() as KycPhoto)
        .sort((a, b) => (order[a.id] ?? 9) - (order[b.id] ?? 9));
      setPreviewPhotos(list);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, `kyc_submissions/${sub.id}/photos`);
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setErrorMsg(null);
    setSaved(false);

    if (docNumber.trim().length < 3) {
      setErrorMsg('Veuillez renseigner un numéro de pièce valide (au moins 3 caractères).');
      return;
    }
    if (!frontPhoto) {
      setErrorMsg(`Veuillez joindre la photo : ${docLabels.frontTitle}.`);
      return;
    }
    if (backRequired && !backPhoto) {
      setErrorMsg(`Veuillez joindre la photo : ${docLabels.backTitle}.`);
      return;
    }
    if (!selfiePhoto) {
      setErrorMsg('Veuillez joindre une photo claire de votre visage (selfie de vérification).');
      return;
    }

    setSaving(true);
    try {
      const now = new Date().toISOString();
      const id = `kyc_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      const batch = writeBatch(db);

      const submissionPayload: Record<string, unknown> = {
        id,
        userId: profile.uid,
        userName: `${profile.firstName} ${profile.lastName}`.trim(),
        documentType: docType,
        documentNumber: docNumber.trim(),
        country,
        selfieAttached: true,
        hasFrontPhoto: true,
        hasBackPhoto: Boolean(backPhoto),
        hasSelfiePhoto: true,
        documentFrontName: frontPhoto.fileName,
        selfieName: selfiePhoto.fileName,
        notes: notes.trim(),
        status: 'PENDING',
        createdAt: now,
        updatedAt: now,
      };
      if (backPhoto) {
        submissionPayload.documentBackName = backPhoto.fileName;
      }

      batch.set(doc(db, 'kyc_submissions', id), submissionPayload);

      batch.set(doc(db, 'kyc_submissions', id, 'photos', 'front'), {
        id: 'front',
        submissionId: id,
        userId: profile.uid,
        label: docLabels.frontTitle,
        mimeType: frontPhoto.mimeType,
        dataUrl: frontPhoto.dataUrl,
        sizeBytes: frontPhoto.sizeBytes,
        createdAt: now,
      });

      if (backPhoto) {
        batch.set(doc(db, 'kyc_submissions', id, 'photos', 'back'), {
          id: 'back',
          submissionId: id,
          userId: profile.uid,
          label: docLabels.backTitle,
          mimeType: backPhoto.mimeType,
          dataUrl: backPhoto.dataUrl,
          sizeBytes: backPhoto.sizeBytes,
          createdAt: now,
        });
      }

      batch.set(doc(db, 'kyc_submissions', id, 'photos', 'selfie'), {
        id: 'selfie',
        submissionId: id,
        userId: profile.uid,
        label: 'Photo du visage (Selfie)',
        mimeType: selfiePhoto.mimeType,
        dataUrl: selfiePhoto.dataUrl,
        sizeBytes: selfiePhoto.sizeBytes,
        createdAt: now,
      });

      await batch.commit();

      notifyTelegramEvent({
        type: 'KYC_SUBMITTED',
        title: 'Nouveau dossier KYC soumis',
        reference: id,
        country,
        method: docType,
        status: 'PENDING',
        details: `Document : ${docType}`,
      });

      setSaved(true);
      setDocNumber('');
      setNotes('');
      setFrontPhoto(null);
      setBackPhoto(null);
      setSelfiePhoto(null);
    } catch (err) {
      setErrorMsg('Échec de l’envoi du dossier KYC. Vérifiez votre connexion et réessayez.');
      handleFirestoreError(err, OperationType.CREATE, 'kyc_submissions');
    } finally {
      setSaving(false);
    }
  };

  const renderPhotoCard = (
    slot: KycPhotoKind,
    title: string,
    hint: string,
    required: boolean,
    photo: PreparedKycImage | null,
  ) => {
    const busy = processingSlot === slot;
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-slate-50/40 dark:bg-slate-800/40 night:bg-[#070D1B] p-3.5 flex flex-col justify-between gap-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-xs font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
              {title}{' '}
              <span className={required ? 'text-red-600 dark:text-red-400 night:text-red-400' : 'text-slate-400 dark:text-slate-400 night:text-[#8DA2CB] font-medium'}>
                {required ? '*' : '(optionnel)'}
              </span>
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] mt-0.5">{hint}</p>
          </div>
          {photo && (
            <button
              type="button"
              onClick={() => setSlotPhoto(slot, null)}
              className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer"
              title="Retirer cette photo"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {photo ? (
          <div className="space-y-2">
            <div className="relative rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-900 night:bg-[#0B1224] aspect-[16/10]">
              <img
                src={photo.dataUrl}
                alt={title}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
              <span className="truncate max-w-[140px] font-medium text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">{photo.fileName}</span>
              <span className="tabular-nums">{Math.round(photo.sizeBytes / 1024)} Ko</span>
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 night:border-[#25365C] bg-white/80 dark:bg-slate-900/70 night:bg-[#0B1224]/80 aspect-[16/10] flex flex-col items-center justify-center text-center px-3">
            <Camera className="w-5 h-5 text-slate-400 dark:text-slate-500 night:text-[#8DA2CB] mb-1.5" />
            <p className="text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
              {busy ? 'Compression de la photo...' : 'Aucune photo ajoutée'}
            </p>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          <label className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-900 night:bg-[#0B1224] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 night:hover:bg-[#101A33] cursor-pointer">
            <Upload className="w-3.5 h-3.5 text-[#1D63ED] dark:text-blue-400 night:text-blue-400" />
            <span>{photo ? 'Remplacer' : 'Importer'}</span>
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              disabled={busy || saving}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                handleFileChange(slot, f);
              }}
            />
          </label>
          <button
            type="button"
            disabled={busy || saving}
            onClick={() => setCameraTarget(slot)}
            className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold bg-[#0B1F3A] dark:bg-[#1D63ED] text-white rounded-lg hover:bg-[#1D63ED] dark:hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Caméra</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <DashboardPageHeader
        icon={ShieldCheck}
        title="Vérification d’identité (KYC)"
        subtitle="Joignez les photos de votre pièce d’identité et de votre visage pour débloquer les retraits illimités et plafonds supérieurs."
      />

      <DashboardKpiStrip
        items={[
          {
            label: 'Statut KYC actuel',
            value: profile?.kycStatus || 'UNVERIFIED',
            subtext: 'Décision conformité',
            tone: 'emerald',
            icon: ShieldCheck,
          },
          {
            label: 'Niveau de vérification',
            value: `${profile?.kycLevel ?? 0} / 3`,
            subtext: 'Palier de plafonds actif',
            tone: 'blue',
            icon: Shield,
          },
          {
            label: 'Dossiers soumis',
            value: submissions.length,
            subtext: `${submissions.filter((s) => s.status === 'PENDING').length} en cours de revue`,
            tone: 'violet',
            icon: FileText,
          },
          {
            label: 'Pays du profil',
            value: profile?.country || 'CM',
            subtext: 'Juridiction rattachée',
            tone: 'amber',
            icon: Globe2,
          },
        ]}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7">
          <DashboardPanelCard
            title="Nouveau dossier KYC"
            subtitle="Pièce d’identité officielle + photo de votre visage requises"
          >
            <form onSubmit={handleSubmit} className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Type de document</label>
                  <select
                    value={docType}
                    onChange={(e) => setDocType(e.target.value as 'CNI' | 'PASSPORT' | 'PERMIT')}
                    className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
                  >
                    <option value="CNI">Carte Nationale d’Identité (CNI)</option>
                    <option value="PASSPORT">Passeport</option>
                    <option value="PERMIT">Permis de conduire</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Numéro de pièce</label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    value={docNumber}
                    onChange={(e) => setDocNumber(e.target.value)}
                    placeholder="Ex. 109482716"
                    className="w-full px-3.5 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Pays d’émission</label>
                  <select
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
                  >
                    {DEFAULT_COUNTRIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                    Justificatifs photographiques obligatoires
                  </p>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                    Compression sécurisée automatique
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {renderPhotoCard(
                    'front',
                    docLabels.frontTitle,
                    docLabels.frontHint,
                    true,
                    frontPhoto,
                  )}
                  {renderPhotoCard(
                    'back',
                    docLabels.backTitle,
                    docLabels.backHint,
                    backRequired,
                    backPhoto,
                  )}
                  {renderPhotoCard(
                    'selfie',
                    'Photo du visage (Selfie)',
                    'Visage centré, bien éclairé, sans lunettes ni masque',
                    true,
                    selfiePhoto,
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">
                  Informations complémentaires (adresse, justificatif d’activité)
                </label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Précisions utiles pour l’équipe conformité..."
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
                />
              </div>

              {errorMsg && (
                <div className="flex items-center gap-2 text-xs text-red-700 dark:text-red-300 night:text-red-300 bg-red-50 dark:bg-red-950/50 night:bg-red-950/50 border border-red-200 dark:border-red-900 night:border-red-900 rounded-xl p-3">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {saved && (
                <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300 night:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/45 night:bg-emerald-950/45 border border-emerald-200 dark:border-emerald-900 night:border-emerald-900 rounded-xl p-3">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Dossier KYC et photos transmis avec succès à l’équipe Conformité.</span>
                </div>
              )}

              <button
                type="submit"
                disabled={saving || processingSlot !== null}
                className="px-5 py-2.5 text-xs font-bold bg-[#1D63ED] text-white rounded-xl hover:bg-[#0B1F3A] dark:hover:bg-blue-500 night:hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Envoi du dossier et des photos...' : 'Soumettre mon dossier KYC'}
              </button>
            </form>
          </DashboardPanelCard>
        </div>

        <div className="lg:col-span-5">
          <DashboardPanelCard
            title="Historique de mes soumissions"
            subtitle={`${submissions.length} dossier(s)`}
            noPadding
          >
            {submissions.length === 0 ? (
              <DashboardEmptyState
                icon={ShieldCheck}
                message="Aucune soumission KYC enregistrée pour le moment."
              />
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 night:divide-[#1E2E4F]">
                {submissions.map((s) => (
                  <div key={s.id} className="p-4 flex items-center justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] truncate">
                        {s.documentType} · {s.documentNumber}
                      </p>
                      <p className="text-[11px] text-slate-400 dark:text-slate-400 night:text-[#8DA2CB] tabular-nums mt-0.5">
                        {new Date(s.createdAt).toLocaleDateString('fr-FR')} ·{' '}
                        {s.hasFrontPhoto || s.hasSelfiePhoto
                          ? `${[s.hasFrontPhoto && 'Recto', s.hasBackPhoto && 'Verso', s.hasSelfiePhoto && 'Visage'].filter(Boolean).join(' + ')}`
                          : 'Dossier déclaratif'}
                      </p>
                      {s.reviewNotes && <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] mt-1">{s.reviewNotes}</p>}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <StatusText status={s.status} />
                      <button
                        type="button"
                        onClick={() => handleOpenPreview(s)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-lg text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#101A33] cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5 text-[#1D63ED] dark:text-blue-400 night:text-blue-400" />
                        <span>Voir</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </DashboardPanelCard>
        </div>
      </div>

      <KycCameraModal
        open={cameraTarget !== null}
        title={
          cameraTarget === 'selfie'
            ? 'Capturer la photo de votre visage'
            : cameraTarget === 'back'
              ? docLabels.backTitle
              : docLabels.frontTitle
        }
        facingMode={cameraTarget === 'selfie' ? 'user' : 'environment'}
        defaultFileName={`kyc-${cameraTarget || 'photo'}.jpg`}
        onCapture={(img) => {
          if (cameraTarget) setSlotPhoto(cameraTarget, img);
        }}
        onClose={() => setCameraTarget(null)}
      />

      {previewSub && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 night:bg-[#0B1224] rounded-2xl border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] shadow-2xl">
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 night:border-[#1E2E4F] flex items-center justify-between sticky top-0 bg-white dark:bg-slate-900 night:bg-[#0B1224] z-10">
              <div>
                <h3 className="font-display font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] text-base">
                  Mon dossier {previewSub.documentType} · {previewSub.documentNumber}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                  Soumis le {new Date(previewSub.createdAt).toLocaleString('fr-FR')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewSub(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 night:hover:bg-[#101A33] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 dark:bg-slate-800/70 night:bg-[#070D1B] rounded-xl p-3.5 border border-slate-100 dark:border-slate-800 night:border-[#1E2E4F]">
                <div>
                  <span className="text-slate-400 dark:text-slate-400 night:text-[#8DA2CB] block">Statut</span>
                  <StatusText status={previewSub.status} />
                </div>
                <div>
                  <span className="text-slate-400 dark:text-slate-400 night:text-[#8DA2CB] block">Pièce</span>
                  <span className="font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">{previewSub.documentType}</span>
                </div>
                <div>
                  <span className="text-slate-400 dark:text-slate-400 night:text-[#8DA2CB] block">Numéro</span>
                  <span className="font-mono font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">{previewSub.documentNumber}</span>
                </div>
                <div>
                  <span className="text-slate-400 dark:text-slate-400 night:text-[#8DA2CB] block">Pays</span>
                  <span className="font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">{previewSub.country}</span>
                </div>
              </div>

              {previewSub.reviewNotes && (
                <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/40 night:bg-blue-950/40 border border-blue-100 dark:border-blue-900 night:border-blue-900 text-xs text-slate-700 dark:text-slate-200 night:text-[#B4C4E4]">
                  <span className="font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">Note Conformité : </span>
                  {previewSub.reviewNotes}
                </div>
              )}

              {loadingPreview ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] py-6 text-center">Chargement des photos du dossier...</p>
              ) : previewPhotos.length === 0 ? (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 night:bg-[#070D1B] border border-slate-200 dark:border-slate-700 night:border-[#25365C] text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] text-center">
                  Aucune photo enregistrée sur ce dossier.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {previewPhotos.map((ph) => (
                    <div key={ph.id} className="rounded-xl border border-slate-200 dark:border-slate-700 night:border-[#25365C] overflow-hidden bg-slate-50 dark:bg-slate-800/70 night:bg-[#070D1B]">
                      <div className="aspect-[4/3] bg-white dark:bg-slate-950 night:bg-[#050A14]">
                        <img
                          src={ph.dataUrl}
                          alt={ph.label}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="px-3 py-2 text-[11px] font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                        {ph.label}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const NotificationsPage: React.FC<{ notifications: AppNotification[] }> = ({ notifications }) => {
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('ALL');
  const [unreadOnly, setUnreadOnly] = useState(false);

  const stats = useMemo(() => {
    const unread = notifications.filter((n) => !n.read).length;
    const txOrPay = notifications.filter((n) => n.category === 'TRANSACTION' || n.category === 'PAYMENT').length;
    const secOrKyc = notifications.filter((n) => n.category === 'SECURITY' || n.category === 'KYC').length;
    return { unread, txOrPay, secOrKyc };
  }, [notifications]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return notifications.filter((n) => {
      if (catFilter !== 'ALL' && n.category !== catFilter) return false;
      if (unreadOnly && n.read) return false;
      if (q && !`${n.title} ${n.message} ${n.category}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [notifications, search, catFilter, unreadOnly]);

  const markRead = async (id: string) => {
    try {
      await updateDoc(doc(db, 'notifications', id), { read: true });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `notifications/${id}`);
    }
  };

  const markAllRead = async () => {
    const unreadItems = notifications.filter((n) => !n.read);
    await Promise.all(unreadItems.map((n) => markRead(n.id)));
  };

  return (
    <div className="space-y-5">
      <DashboardPageHeader
        icon={Bell}
        title="Notifications"
        subtitle="Suivez vos confirmations de transactions, alertes sécurité et messages système."
        actions={
          stats.unread > 0 ? (
            <button
              type="button"
              onClick={markAllRead}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-[#1D63ED] text-white rounded-xl hover:bg-[#0B1F3A] cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Tout marquer lu ({stats.unread})</span>
            </button>
          ) : undefined
        }
      />

      <DashboardKpiStrip
        items={[
          {
            label: 'Total notifications',
            value: notifications.length,
            subtext: 'Historique du compte',
            tone: 'blue',
            icon: Bell,
          },
          {
            label: 'Non lues',
            value: stats.unread,
            subtext: stats.unread > 0 ? 'À consulter' : 'Toutes lues',
            tone: 'amber',
            icon: Clock,
          },
          {
            label: 'Transactions & Paiements',
            value: stats.txOrPay,
            subtext: 'Mouvements financiers',
            tone: 'emerald',
            icon: Wallet,
          },
          {
            label: 'Sécurité & KYC',
            value: stats.secOrKyc,
            subtext: 'Alertes conformité',
            tone: 'violet',
            icon: ShieldCheck,
          },
        ]}
      />

      <DashboardFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher dans les notifications..."
        filters={
          <>
            <select
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value)}
              className="px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-slate-50 dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
            >
              <option value="ALL">Toutes les catégories</option>
              <option value="TRANSACTION">Transaction</option>
              <option value="SECURITY">Sécurité</option>
              <option value="PAYMENT">Paiement</option>
              <option value="DEBT">Dette</option>
              <option value="KYC">KYC</option>
              <option value="SYSTEM">Système</option>
            </select>
            <button
              type="button"
              onClick={() => setUnreadOnly((p) => !p)}
              className={`px-3 py-2 text-xs font-semibold rounded-xl border transition-colors cursor-pointer ${
                unreadOnly
                  ? 'bg-[#1D63ED] text-white border-[#1D63ED]'
                  : 'bg-slate-50 dark:bg-slate-950 night:bg-[#070D1B] text-slate-700 dark:text-slate-200 night:text-[#E6EEFF] border-slate-200 dark:border-slate-700 night:border-[#25365C]'
              }`}
            >
              Non lues uniquement
            </button>
          </>
        }
      />

      <DashboardPanelCard
        title="Fil de notifications"
        subtitle={`${filtered.length} notification(s) affichée(s)`}
        noPadding
      >
        {filtered.length === 0 ? (
          <DashboardEmptyState
            icon={Bell}
            message="Aucune notification ne correspond à votre sélection."
          />
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 night:divide-[#1E2E4F]">
            {filtered.map((n) => (
              <div
                key={n.id}
                className={`p-5 flex items-start justify-between gap-4 transition-colors ${
                  n.read
                    ? 'bg-white dark:bg-slate-900 night:bg-[#0B1224]'
                    : 'bg-blue-50/35 dark:bg-blue-950/35 night:bg-blue-950/40'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-mono text-[#1D63ED] dark:text-blue-400 night:text-blue-400 font-semibold">
                    {n.category} · {new Date(n.createdAt).toLocaleString('fr-FR')}
                  </p>
                  <h3 className="mt-1 font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">{n.title}</h3>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">{n.message}</p>
                </div>
                {!n.read && (
                  <button
                    type="button"
                    onClick={() => markRead(n.id)}
                    className="px-3 py-1.5 text-xs font-semibold text-[#1D63ED] dark:text-blue-300 night:text-blue-300 bg-blue-50 dark:bg-blue-950/60 night:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 rounded-lg shrink-0 cursor-pointer"
                  >
                    Marquer lu
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </DashboardPanelCard>
    </div>
  );
};

export const SupportPage: React.FC<{ tickets: SupportTicket[] }> = ({ tickets }) => {
  const { profile } = useAuth();
  const [category, setCategory] = useState('Transaction');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [attachmentName, setAttachmentName] = useState('');
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const stats = useMemo(() => {
    const openCount = tickets.filter((t) => t.status === 'OPEN' || t.status === 'IN_PROGRESS').length;
    const resolvedCount = tickets.filter((t) => t.status === 'RESOLVED' || t.status === 'CLOSED').length;
    const repliedCount = tickets.filter((t) => Boolean(t.adminReply)).length;
    return { openCount, resolvedCount, repliedCount };
  }, [tickets]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter((t) => {
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      if (q && !`${t.subject} ${t.message} ${t.category}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [tickets, search, statusFilter]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const id = `tkt_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      await setDoc(doc(db, 'support_tickets', id), {
        id,
        userId: profile.uid,
        userName: `${profile.firstName} ${profile.lastName}`.trim(),
        userEmail: profile.email,
        category,
        subject: subject.trim(),
        message: message.trim(),
        attachmentName: attachmentName.trim(),
        status: 'OPEN',
        createdAt: now,
        updatedAt: now,
      });
      notifyTelegramEvent({
        type: 'SUPPORT_TICKET',
        title: 'Nouveau ticket support',
        reference: id,
        method: category,
        status: 'OPEN',
        details: subject.trim().slice(0, 120),
      });
      setSubject('');
      setMessage('');
      setAttachmentName('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'support_tickets');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <DashboardPageHeader
        icon={LifeBuoy}
        title="Support client BRIDGE"
        subtitle="Ouvrez une demande d’assistance et suivez les réponses de nos agents."
      />

      <DashboardKpiStrip
        items={[
          {
            label: 'Tickets créés',
            value: tickets.length,
            subtext: 'Demandes enregistrées',
            tone: 'blue',
            icon: LifeBuoy,
          },
          {
            label: 'En cours / Ouverts',
            value: stats.openCount,
            subtext: 'Traitement prioritaire',
            tone: 'amber',
            icon: Clock,
          },
          {
            label: 'Tickets résolus',
            value: stats.resolvedCount,
            subtext: 'Dossiers clôturés',
            tone: 'emerald',
            icon: CheckCircle2,
          },
          {
            label: 'Réponses support',
            value: stats.repliedCount,
            subtext: 'Retours équipe BRIDGE',
            tone: 'violet',
            icon: MessageSquare,
          },
        ]}
      />

      <DashboardPanelCard
        title="Ouvrir un ticket"
        subtitle="Précisez la catégorie et le contexte de votre demande"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Catégorie</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
              >
                <option value="Transaction">Transaction</option>
                <option value="Dépôt / Retrait">Dépôt / Retrait</option>
                <option value="KYC">Vérification KYC</option>
                <option value="Dette">Dette / Remboursement</option>
                <option value="Sécurité">Sécurité du compte</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Sujet</label>
              <input
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Message</label>
            <textarea
              rows={3}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
            />
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">
                Pièce jointe (justificatif)
              </label>
              <input
                type="file"
                onChange={(e) => setAttachmentName(e.target.files?.[0]?.name || '')}
                className="text-xs text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 text-xs font-bold bg-[#1D63ED] text-white rounded-xl hover:bg-[#0B1F3A] dark:hover:bg-blue-500 night:hover:bg-blue-500 cursor-pointer shrink-0"
            >
              {saving ? 'Envoi...' : 'Créer le ticket'}
            </button>
          </div>
        </form>
      </DashboardPanelCard>

      <DashboardFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher un ticket par sujet ou catégorie..."
        filters={
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-slate-50 dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
          >
            <option value="ALL">Tous les statuts</option>
            <option value="OPEN">Ouvert</option>
            <option value="IN_PROGRESS">En cours</option>
            <option value="RESOLVED">Résolu</option>
            <option value="CLOSED">Fermé</option>
          </select>
        }
      />

      <DashboardPanelCard
        title="Mes tickets d’assistance"
        subtitle={`${filtered.length} ticket(s) affiché(s)`}
        noPadding
      >
        {filtered.length === 0 ? (
          <DashboardEmptyState
            icon={LifeBuoy}
            message="Aucun ticket ne correspond à votre sélection."
          />
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 night:divide-[#1E2E4F]">
            {filtered.map((t) => (
              <div key={t.id} className="p-5 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                    {t.subject} <span className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">· {t.category}</span>
                  </h3>
                  <StatusText status={t.status} />
                </div>
                <p className="text-sm text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">{t.message}</p>
                {t.adminReply && (
                  <div className="mt-2 p-3.5 bg-slate-50 dark:bg-slate-800/70 night:bg-[#070D1B] border border-slate-200/80 dark:border-slate-700 night:border-[#25365C] rounded-xl text-xs text-slate-700 dark:text-slate-200 night:text-[#B4C4E4]">
                    <span className="font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">Réponse Support BRIDGE :</span> {t.adminReply}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </DashboardPanelCard>
    </div>
  );
};

export const ProfilePage: React.FC = () => {
  const { profile, refreshProfile } = useAuth();
  const [form, setForm] = useState({
    firstName: profile?.firstName || '',
    lastName: profile?.lastName || '',
    phone: profile?.phone || '',
    country: profile?.country || 'CM',
    city: profile?.city || '',
    birthDate: profile?.birthDate || '',
  });
  const [saved, setSaved] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    try {
      await updateDoc(doc(db, 'users', profile.uid), {
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        phone: form.phone.trim(),
        country: form.country,
        city: form.city.trim(),
        birthDate: form.birthDate,
        updatedAt: new Date().toISOString(),
      });
      await refreshProfile();
      setSaved(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${profile.uid}`);
    }
  };

  return (
    <div className="space-y-5">
      <DashboardPageHeader
        icon={User}
        title="Mon profil"
        subtitle="Gérez vos informations personnelles et coordonnées rattachées à votre compte."
      />

      <DashboardKpiStrip
        items={[
          {
            label: 'Statut du compte',
            value: profile?.accountStatus || 'ACTIVE',
            subtext: profile?.emailVerified ? 'E-mail vérifié' : 'E-mail à vérifier',
            tone: 'emerald',
            icon: CheckCircle2,
          },
          {
            label: 'Niveau KYC',
            value: `Niveau ${profile?.kycLevel ?? 0} / 3`,
            subtext: profile?.kycStatus || 'UNVERIFIED',
            tone: 'blue',
            icon: ShieldCheck,
          },
          {
            label: 'Protection 2FA',
            value: profile?.twoFactorEnabled ? 'Activée' : 'Inactive',
            subtext: 'Double authentification',
            tone: 'violet',
            icon: Lock,
          },
          {
            label: 'Pays rattaché',
            value: profile?.country || 'CM',
            subtext: profile?.city || 'Ville non renseignée',
            tone: 'amber',
            icon: Globe2,
          },
        ]}
      />

      <DashboardPanelCard
        title="Informations personnelles"
        subtitle={profile?.email || 'Compte client BRIDGE'}
      >
        <form onSubmit={handleSave} className="space-y-5">
          <div className="flex items-center gap-4 pb-4 border-b border-slate-100 dark:border-slate-800 night:border-[#1E2E4F]">
            <img
              src={profile?.photoUrl || userAvatarImg}
              alt={profile?.firstName || 'Profil'}
              referrerPolicy="no-referrer"
              className="w-16 h-16 rounded-2xl object-cover border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-slate-100 dark:bg-slate-800 night:bg-[#101A33]"
            />
            <div>
              <p className="font-display font-bold text-lg text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                {profile?.firstName} {profile?.lastName}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">{profile?.email}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Téléphone</label>
              <input
                type="tel"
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
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Ville</label>
              <input
                type="text"
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Date de naissance</label>
              <input
                type="date"
                value={form.birthDate}
                onChange={(e) => setForm({ ...form, birthDate: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
              />
            </div>
          </div>

          {saved && (
            <p className="text-xs text-emerald-700 dark:text-emerald-300 night:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/45 night:bg-emerald-950/45 border border-emerald-200 dark:border-emerald-900 night:border-emerald-900 rounded-xl p-3 font-semibold">
              Profil mis à jour avec succès.
            </p>
          )}

          <button
            type="submit"
            className="px-5 py-2.5 text-xs font-bold bg-[#1D63ED] text-white rounded-xl hover:bg-[#0B1F3A] dark:hover:bg-blue-500 night:hover:bg-blue-500 cursor-pointer"
          >
            Enregistrer les modifications
          </button>
        </form>
      </DashboardPanelCard>
    </div>
  );
};

export const SecurityPage: React.FC<{ sessions: UserSession[]; onNavigate: (path: string) => void }> = ({
  sessions,
  onNavigate,
}) => {
  const { profile, logoutUser } = useAuth();
  const [otpOpen, setOtpOpen] = useState(false);
  const [tgStatus, setTgStatus] = useState<{
    linked: boolean;
    botConfigured: boolean;
    linkedAt: string | null;
    telegramFirstName: string | null;
  } | null>(null);
  const [tgCode, setTgCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [tgBusy, setTgBusy] = useState(false);
  const [tgMsg, setTgMsg] = useState<string | null>(null);

  const loadTgStatus = async () => {
    try {
      const res = await authFetch('/api/telegram/link/status');
      if (res.ok) setTgStatus(await res.json());
    } catch {
      // ignore transient error
    }
  };

  useEffect(() => {
    if (!profile?.uid) return;
    void loadTgStatus();
  }, [profile?.uid]);

  const activeSessionsCount = useMemo(
    () => sessions.filter((s) => s.active).length,
    [sessions],
  );

  const toggle2FA = async () => {
    if (!profile) return;
    setOtpOpen(true);
  };

  const apply2FA = async () => {
    if (!profile) return;
    setOtpOpen(false);
    try {
      await updateDoc(doc(db, 'users', profile.uid), {
        twoFactorEnabled: !profile.twoFactorEnabled,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${profile.uid}`);
    }
  };

  const revokeAllDevices = async () => {
    for (const s of sessions) {
      if (s.active) {
        await updateDoc(doc(db, 'user_sessions', s.id), {
          active: false,
          lastActiveAt: new Date().toISOString(),
        });
      }
    }
    await logoutUser();
    onNavigate('/login');
  };

  return (
    <div className="space-y-5">
      <DashboardPageHeader
        icon={Lock}
        title="Sécurité du compte"
        subtitle="Protégez vos opérations par OTP 2FA et contrôlez vos appareils connectés."
      />

      <DashboardKpiStrip
        items={[
          {
            label: 'Double authentification',
            value: profile?.twoFactorEnabled ? 'Activée' : 'Désactivée',
            subtext: 'OTP sur opérations sensibles',
            tone: 'emerald',
            icon: ShieldCheck,
          },
          {
            label: 'Sessions actives',
            value: activeSessionsCount,
            subtext: 'Appareils actuellement ouverts',
            tone: 'blue',
            icon: Smartphone,
          },
          {
            label: 'Historique connexions',
            value: sessions.length,
            subtext: 'Sessions journalisées',
            tone: 'violet',
            icon: Lock,
          },
          {
            label: 'Statut sécurité',
            value: profile?.accountStatus || 'ACTIVE',
            subtext: `Niveau KYC ${profile?.kycLevel ?? 0}/3`,
            tone: 'amber',
            icon: Shield,
          },
        ]}
      />

      <DashboardPanelCard
        title="Authentification à deux facteurs (2FA par OTP)"
        subtitle="Exige un code OTP à usage unique lors des connexions sensibles et opérations financières"
        rightAction={
          <button
            type="button"
            onClick={toggle2FA}
            className={`px-4 py-2 text-xs font-bold rounded-xl cursor-pointer transition-colors ${
              profile?.twoFactorEnabled
                ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                : 'bg-[#1D63ED] text-white hover:bg-[#0B1F3A]'
            }`}
          >
            {profile?.twoFactorEnabled ? '2FA Activée (Désactiver)' : 'Activer la 2FA'}
          </button>
        }
      >
        <p className="text-sm text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
          {profile?.twoFactorEnabled
            ? 'Votre compte est protégé par la validation OTP systématique pour les transferts, retraits et connexions.'
            : 'Nous vous recommandons d’activer la validation OTP à deux facteurs pour renforcer la sécurité de votre portefeuille.'}
        </p>
      </DashboardPanelCard>

      <DashboardPanelCard
        title="Appareils et historique des connexions"
        subtitle={`${sessions.length} session(s) enregistrée(s)`}
        rightAction={
          <button
            type="button"
            onClick={revokeAllDevices}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 night:text-red-300 bg-red-50 dark:bg-red-950/50 night:bg-red-950/50 hover:bg-red-100 dark:hover:bg-red-900/50 rounded-xl cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Déconnecter tous les appareils</span>
          </button>
        }
        noPadding
      >
        {sessions.length === 0 ? (
          <DashboardEmptyState
            icon={Smartphone}
            message="Aucune session enregistrée."
          />
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 night:divide-[#1E2E4F]">
            {sessions.map((s) => (
              <div key={s.id} className="p-4 px-5 flex items-center justify-between text-sm">
                <div>
                  <p className="font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                    {s.deviceName} · {s.browser}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] mt-0.5">
                    {s.country || 'CM'} · Dernière activité : {new Date(s.lastActiveAt).toLocaleString('fr-FR')}
                  </p>
                </div>
                <StatusText status={s.active ? 'ACTIVE' : 'DISABLED'} />
              </div>
            ))}
          </div>
        )}
      </DashboardPanelCard>

      <DashboardPanelCard
        title="Bot Telegram BRIDGE (Alertes & Consultation)"
        subtitle="Connectez votre compte Telegram de façon sécurisée avec un code unique expirant en 15 min"
      >
        <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-slate-50 dark:bg-slate-950/60 p-3.5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-bold text-[#0B1F3A] dark:text-slate-100">
                Statut :{' '}
                {tgStatus?.linked
                  ? `Connecté${tgStatus.telegramFirstName ? ` (${tgStatus.telegramFirstName})` : ''}`
                  : 'Non associé'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {tgStatus?.linked && tgStatus.linkedAt
                  ? `Liaison persistante enregistrée le ${new Date(tgStatus.linkedAt).toLocaleString('fr-FR')}. Elle reste active après actualisation ou reconnexion.`
                  : 'Consultez uniquement vos propres soldes, dépôts, retraits, transferts et statut KYC depuis Telegram.'}
              </p>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                tgStatus?.linked
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                  : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {tgStatus?.linked ? 'Liaison active' : 'Non associé'}
            </span>
          </div>

          {tgCode && (
            <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 p-3.5 space-y-1.5 text-xs bridge-fade-up">
              <p className="font-semibold text-[#0B1F3A] dark:text-blue-200">
                Envoyez cette commande exacte au bot Telegram BRIDGE :
              </p>
              <p className="font-mono text-sm font-bold text-[#1D4ED8] dark:text-blue-300 select-all">
                /link {tgCode.code}
              </p>
              <p className="text-[11px] text-slate-600 dark:text-blue-200/80">
                Code à usage unique valable jusqu’à {new Date(tgCode.expiresAt).toLocaleTimeString('fr-FR')}.
                {tgStatus?.linked
                  ? ' Votre liaison actuelle reste intacte tant que vous n’envoyez pas ce nouveau code.'
                  : ''}
              </p>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={tgBusy}
              onClick={async () => {
                setTgBusy(true);
                setTgMsg(null);
                try {
                  const res = await authFetch('/api/telegram/link/create', {
                    method: 'POST',
                    body: JSON.stringify({
                      displayName: profile ? `${profile.firstName} ${profile.lastName}`.trim() : 'Client BRIDGE',
                    }),
                  });
                  if (res.ok) {
                    const data = await res.json();
                    setTgCode(data);
                    setTgMsg(
                      data.currentlyLinked
                        ? 'Code de reconnexion généré. Votre compte actuel reste lié jusqu’à validation sur Telegram.'
                        : 'Code unique généré. Envoyez-le au bot Telegram pour activer la liaison.',
                    );
                  } else {
                    setTgMsg('Impossible de générer un code pour le moment.');
                  }
                } finally {
                  setTgBusy(false);
                }
              }}
              className="px-4 py-2 text-xs font-bold bg-[#0B1F3A] dark:bg-[#1D63ED] text-white rounded-xl hover:bg-[#1D63ED] disabled:opacity-60 cursor-pointer"
            >
              {tgBusy
                ? 'Génération...'
                : tgStatus?.linked
                  ? 'Reconnecter un autre Telegram'
                  : 'Connecter Telegram'}
            </button>
            {tgStatus?.linked && (
              <button
                type="button"
                disabled={tgBusy}
                onClick={async () => {
                  setTgBusy(true);
                  setTgMsg(null);
                  try {
                    const res = await authFetch('/api/telegram/link/unlink', { method: 'POST' });
                    if (res.ok) {
                      setTgCode(null);
                      setTgMsg('Votre compte Telegram a été dissocié à votre demande.');
                      await loadTgStatus();
                    }
                  } finally {
                    setTgBusy(false);
                  }
                }}
                className="px-4 py-2 text-xs font-semibold text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900 rounded-xl hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-60 cursor-pointer"
              >
                Déconnecter Telegram
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadTgStatus()}
              className="px-4 py-2 text-xs font-semibold border border-slate-300 dark:border-slate-700 text-[#0B1F3A] dark:text-slate-100 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Actualiser
            </button>
          </div>
          {tgMsg && <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">{tgMsg}</p>}
        </div>
      </DashboardPanelCard>

      <OtpModal
        open={otpOpen}
        target={profile?.email || ''}
        channel="EMAIL"
        purpose="LOGIN"
        title="Validation OTP 2FA"
        onVerified={apply2FA}
        onClose={() => setOtpOpen(false)}
      />
    </div>
  );
};

export const UserSettingsPage: React.FC = () => {
  const { profile, wallet } = useAuth();
  const { theme } = useTheme();
  const [emailAlerts, setEmailAlerts] = useState(true);
  const [saved, setSaved] = useState(false);

  const themeLabel = theme === 'night' ? 'Nuit' : theme === 'dark' ? 'Sombre' : 'Clair';

  return (
    <div className="space-y-5">
      <DashboardPageHeader
        icon={Settings}
        title="Paramètres"
        subtitle="Apparence (Clair, Sombre, Nuit), préférences de devise, notifications e-mail et configuration régionale."
      />

      <DashboardKpiStrip
        items={[
          {
            label: 'Devise principale',
            value: wallet?.primaryCurrency || 'XAF',
            subtext: 'Portefeuille par défaut',
            tone: 'blue',
            icon: Wallet,
          },
          {
            label: 'Mode d’affichage',
            value: themeLabel,
            subtext: 'Thème visuel actif',
            tone: 'emerald',
            icon: Settings,
          },
          {
            label: 'Notifications e-mail',
            value: emailAlerts ? 'Activées' : 'Désactivées',
            subtext: 'Reçus et alertes',
            tone: 'violet',
            icon: Bell,
          },
          {
            label: 'Conformité KYC',
            value: profile?.kycStatus || 'UNVERIFIED',
            subtext: `Niveau ${profile?.kycLevel ?? 0}/3`,
            tone: 'amber',
            icon: ShieldCheck,
          },
        ]}
      />

      <DashboardPanelCard
        title="Mode d’affichage (Clair / Sombre / Nuit)"
        subtitle="Personnalisez l’interface BRIDGE selon votre confort visuel"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
              Thème actif : {themeLabel}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
              Choisissez entre le mode Clair lumineux, le mode Sombre ardoise ou le mode Nuit bleu nuit profond.
            </p>
          </div>
          <ThemeSwitcher />
        </div>
      </DashboardPanelCard>

      <DashboardPanelCard
        title="Préférences du compte"
        subtitle="Paramètres généraux et notifications"
      >
        <div className="space-y-4">
          <div className="flex justify-between text-sm py-2.5 border-b border-slate-100 dark:border-slate-800 night:border-[#1E2E4F]">
            <span className="text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">Devise principale du portefeuille</span>
            <span className="font-mono font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">{wallet?.primaryCurrency || 'XAF'}</span>
          </div>
          <div className="flex justify-between text-sm py-2.5 border-b border-slate-100 dark:border-slate-800 night:border-[#1E2E4F]">
            <span className="text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">Pays de résidence</span>
            <span className="font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">{profile?.country || 'CM'}</span>
          </div>
          <label className="flex items-center justify-between text-sm py-2.5 cursor-pointer">
            <span className="text-slate-700 dark:text-slate-200 night:text-[#E6EEFF]">Recevoir les notifications transactionnelles par e-mail</span>
            <input
              type="checkbox"
              checked={emailAlerts}
              onChange={(e) => {
                setEmailAlerts(e.target.checked);
                setSaved(true);
              }}
            />
          </label>
          {saved && (
            <p className="text-xs text-emerald-700 dark:text-emerald-300 night:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/45 night:bg-emerald-950/45 border border-emerald-200 dark:border-emerald-900 night:border-emerald-900 rounded-xl p-3 font-semibold">
              Préférences enregistrées.
            </p>
          )}
        </div>
      </DashboardPanelCard>

      <DashboardPanelCard
        title="Application mobile BRIDGE"
        subtitle="Installez BRIDGE sur l’écran d’accueil de votre téléphone ou ordinateur pour un accès rapide"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] leading-relaxed">
            L’application installée fonctionne en plein écran, charge vos reçus plus vite et reste consultable même en connexion limitée.
          </p>
          <PWAInstallButton variant="card" />
        </div>
      </DashboardPanelCard>
    </div>
  );
};
