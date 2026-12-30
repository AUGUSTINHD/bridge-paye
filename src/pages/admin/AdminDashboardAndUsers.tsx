import React, { useEffect, useMemo, useState } from 'react';
import { deleteField, doc, setDoc, updateDoc } from 'firebase/firestore';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  BarController,
  PointElement,
  LineElement,
  LineController,
  ArcElement,
  DoughnutController,
  Filler,
  Tooltip,
  Legend,
} from 'chart.js';
import { Line, Doughnut } from 'react-chartjs-2';
import {
  Database,
  Eye,
  ShieldOff,
  ShieldCheck,
  Users,
  ArrowLeftRight,
  Wallet as WalletIcon,
  Coins,
  TrendingUp,
  ArrowRight,
  ShieldAlert,
  Clock,
  CheckCircle2,
  XCircle,
  Trophy,
  Shield,
  UserCheck,
  UserX,
  Calendar,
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
import { DEFAULT_CORRIDORS, DEFAULT_COUNTRIES, formatMoney } from '../../data/catalog.ts';
import {
  adminAdjustWalletBalance,
  adminDeleteUserAccount,
  generateReference,
} from '../../lib/ledger.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useTheme } from '../../context/ThemeContext.tsx';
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
import heroBannerImg from '../../assets/images/dashboard_hero_banner_1797204256281.jpg';
import type {
  DebtRecord,
  KycSubmission,
  PaymentLink,
  RiskAlert,
  SupportTicket,
  SystemSettings,
  TransactionRecord,
  UserProfile,
  Wallet,
} from '../../types/brige.ts';

ChartJS.register(
  BarController,
  BarElement,
  LineController,
  LineElement,
  PointElement,
  DoughnutController,
  ArcElement,
  Filler,
  CategoryScale,
  LinearScale,
  Tooltip,
  Legend,
);

type PeriodKey = '7D' | '30D' | '90D' | 'ALL';

const PERIOD_LABELS: Record<PeriodKey, string> = {
  '7D': '7 jours',
  '30D': '30 jours',
  '90D': '90 jours',
  ALL: 'Tout',
};

const TYPE_LABELS: Record<TransactionRecord['type'], string> = {
  DEPOSIT: 'Dépôt',
  TRANSFER: 'Transfert',
  WITHDRAWAL: 'Retrait',
  PAYMENT_LINK: 'Paiement',
  DEBT_REPAYMENT: 'Dette',
  REFUND: 'Rembours.',
};

function formatRelativeTime(isoDate: string): string {
  const diffMs = Date.now() - new Date(isoDate).getTime();
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'à l’instant';
  if (mins < 60) return `il y a ${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `il y a ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `il y a ${days} j`;
  return new Date(isoDate).toLocaleDateString('fr-FR');
}

interface AdminDashboardProps {
  users: UserProfile[];
  wallets: Wallet[];
  transactions: TransactionRecord[];
  debts: DebtRecord[];
  riskAlerts: RiskAlert[];
  kycSubmissions?: KycSubmission[];
  supportTickets?: SupportTicket[];
  onNavigate: (path: string) => void;
}

export const AdminDashboardPage: React.FC<AdminDashboardProps> = ({
  users,
  wallets,
  transactions,
  debts,
  riskAlerts,
  kycSubmissions = [],
  supportTickets = [],
  onNavigate,
}) => {
  const { profile } = useAuth();
  const { theme } = useTheme();
  const isDarkTheme = theme === 'dark' || theme === 'night';
  const tickColor = theme === 'night' ? '#8DA2CB' : theme === 'dark' ? '#94A3B8' : '#64748B';
  const gridColor =
    theme === 'night' ? 'rgba(141, 162, 203, 0.14)' : 'rgba(148, 163, 184, 0.16)';
  const doughnutBorderColor =
    theme === 'night' ? '#0B1224' : theme === 'dark' ? '#0F172A' : '#FFFFFF';
  const doughnutEmptyColor = isDarkTheme ? '#1E293B' : '#E2E8F0';
  const [period, setPeriod] = useState<PeriodKey>('30D');
  const [seeding, setSeeding] = useState(false);
  const [seedSuccess, setSeedSuccess] = useState(false);

  const filteredTxs = useMemo(() => {
    if (period === 'ALL') return transactions;
    const days = period === '7D' ? 7 : period === '30D' ? 30 : 90;
    const cutoff = Date.now() - days * 86_400_000;
    return transactions.filter((t) => new Date(t.createdAt).getTime() >= cutoff);
  }, [transactions, period]);

  const metrics = useMemo(() => {
    const activeUsers = users.filter((u) => u.accountStatus === 'ACTIVE').length;
    const pendingKyc = users.filter((u) => u.kycStatus === 'PENDING').length;

    let txVolume = 0;
    let deposits = 0;
    let withdrawals = 0;
    let transfers = 0;
    let payments = 0;
    let fees = 0;
    let completedCount = 0;
    let pendingCount = 0;

    filteredTxs.forEach((t) => {
      txVolume += t.amount;
      fees += t.fee;
      if (t.status === 'COMPLETED') completedCount += 1;
      if (t.status === 'PENDING') pendingCount += 1;
      if (t.type === 'DEPOSIT') deposits += t.amount;
      else if (t.type === 'WITHDRAWAL') withdrawals += t.amount;
      else if (t.type === 'TRANSFER') transfers += t.amount;
      else payments += t.amount;
    });

    const totalOpsAmount = deposits + withdrawals + transfers + payments;
    const pct = (part: number) =>
      totalOpsAmount > 0 ? Math.round((part / totalOpsAmount) * 1000) / 10 : 0;

    const totalDebts = debts
      .filter((d) => ['PENDING', 'PARTIAL', 'OVERDUE'].includes(d.status))
      .reduce((s, d) => s + d.remainingAmount, 0);
    const openAlerts = riskAlerts.filter((a) => a.status === 'OPEN').length;
    const totalWalletBalances = wallets.reduce((s, w) => s + w.availableBalance, 0);

    return {
      totalUsers: users.length,
      activeUsers,
      pendingKyc,
      txCount: filteredTxs.length,
      completedCount,
      pendingCount,
      txVolume,
      deposits,
      withdrawals,
      transfers,
      payments,
      pctTransfers: pct(transfers),
      pctDeposits: pct(deposits),
      pctWithdrawals: pct(withdrawals),
      pctPayments: pct(payments),
      revenue: fees,
      totalDebts,
      openAlerts,
      totalWalletBalances,
    };
  }, [users, wallets, filteredTxs, debts, riskAlerts]);

  const trendSeries = useMemo(() => {
    const bucketCount = period === '7D' ? 7 : period === '30D' ? 8 : 6;
    const spanDays = period === '7D' ? 7 : period === '30D' ? 30 : period === '90D' ? 90 : 180;
    const stepMs = (spanDays * 86_400_000) / bucketCount;
    const nowMs = Date.now();

    const buckets = Array.from({ length: bucketCount }, (_, i) => {
      const startMs = nowMs - (bucketCount - i) * stepMs;
      const endMs = startMs + stepMs;
      const labelDate = new Date(endMs);
      const label =
        period === '7D'
          ? labelDate.toLocaleDateString('fr-FR', { weekday: 'short' })
          : labelDate.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
      return { label, startMs, endMs, count: 0, volume: 0 };
    });

    filteredTxs.forEach((tx) => {
      const tMs = new Date(tx.createdAt).getTime();
      const target = buckets.find((b) => tMs >= b.startMs && tMs <= b.endMs + 60_000);
      if (target) {
        target.count += 1;
        target.volume += tx.amount;
      }
    });

    return {
      labels: buckets.map((b) => b.label),
      counts: buckets.map((b) => b.count),
      volumes: buckets.map((b) => Math.round(b.volume)),
    };
  }, [filteredTxs, period]);

  const topUsers = useMemo(() => {
    const map = new Map<string, { user: UserProfile | undefined; volume: number; count: number; currency: string; fallbackName: string }>();
    filteredTxs.forEach((tx) => {
      const prev = map.get(tx.userId) || {
        user: users.find((u) => u.uid === tx.userId),
        volume: 0,
        count: 0,
        currency: tx.currency || 'XAF',
        fallbackName: tx.senderName || tx.recipientName || 'Client BRIDGE',
      };
      prev.volume += tx.amount;
      prev.count += 1;
      map.set(tx.userId, prev);
    });
    return Array.from(map.entries())
      .map(([uid, info]) => ({
        uid,
        name: info.user ? `${info.user.firstName} ${info.user.lastName}`.trim() : info.fallbackName,
        country: info.user?.country || 'CM',
        volume: info.volume,
        count: info.count,
        currency: info.currency,
      }))
      .sort((a, b) => b.volume - a.volume)
      .slice(0, 5);
  }, [filteredTxs, users]);

  const liveFeed = useMemo(() => {
    const items: Array<{
      id: string;
      title: string;
      detail: string;
      time: string;
      tone: 'red' | 'amber' | 'blue' | 'emerald' | 'violet';
      path: string;
    }> = [];

    riskAlerts.slice(0, 2).forEach((a) => {
      items.push({
        id: `alert-${a.id}`,
        title: a.ruleTriggered,
        detail: `${a.userName || a.userId} · Score ${a.riskScore}/100`,
        time: a.createdAt,
        tone: 'red',
        path: '/admin/security',
      });
    });

    kycSubmissions
      .filter((k) => k.status === 'PENDING')
      .slice(0, 2)
      .forEach((k) => {
        items.push({
          id: `kyc-${k.id}`,
          title: 'Dossier KYC en attente',
          detail: `${k.userName} · ${k.documentType}`,
          time: k.createdAt,
          tone: 'amber',
          path: '/admin/kyc',
        });
      });

    supportTickets
      .filter((t) => t.status === 'OPEN')
      .slice(0, 1)
      .forEach((t) => {
        items.push({
          id: `tkt-${t.id}`,
          title: 'Ticket support ouvert',
          detail: t.subject,
          time: t.createdAt,
          tone: 'blue',
          path: '/admin/support',
        });
      });

    transactions.slice(0, 3).forEach((t) => {
      items.push({
        id: `tx-${t.id}`,
        title: t.status === 'FAILED' ? 'Paiement échoué' : `${TYPE_LABELS[t.type]} ${formatMoney(t.amount, t.currency)}`,
        detail: `${t.reference} · ${t.senderName}`,
        time: t.createdAt,
        tone: t.status === 'FAILED' ? 'red' : 'emerald',
        path: '/admin/transactions',
      });
    });

    return items
      .sort((a, b) => b.time.localeCompare(a.time))
      .slice(0, 5);
  }, [riskAlerts, kycSubmissions, supportTickets, transactions]);

  const handleSeedDemoCatalog = async () => {
    if (!profile) return;
    setSeeding(true);
    try {
      const now = new Date().toISOString();
      for (const c of DEFAULT_COUNTRIES.slice(0, 6)) {
        await setDoc(doc(db, 'countries', c.code), c);
      }
      for (const cor of DEFAULT_CORRIDORS.slice(0, 6)) {
        await setDoc(doc(db, 'corridors', cor.id), cor);
      }
      const auditId = `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      await setDoc(doc(db, 'audit_logs', auditId), {
        id: auditId,
        actorId: profile.uid,
        actorEmail: profile.email,
        actorRole: 'SUPER_ADMIN',
        action: 'SEED_COUNTRIES_CORRIDORS',
        targetType: 'SYSTEM',
        targetId: 'catalog',
        ipAddress: 'Console Admin',
        device: navigator.platform || 'Web',
        oldValue: 'vide',
        newValue: '6 pays, 6 corridors',
        reason: 'Initialisation du catalogue pays et corridors',
        createdAt: now,
      });
      setSeedSuccess(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'countries/corridors');
    } finally {
      setSeeding(false);
    }
  };

  const kpis: AdminKpiItem[] = [
    {
      label: 'Utilisateurs',
      value: metrics.totalUsers,
      subtext: `${metrics.activeUsers} actifs · ${metrics.pendingKyc} KYC en attente`,
      tone: 'blue',
      icon: Users,
    },
    {
      label: 'Transactions',
      value: metrics.txCount,
      subtext: `${metrics.completedCount} réussies · ${metrics.pendingCount} en attente`,
      tone: 'emerald',
      icon: ArrowLeftRight,
    },
    {
      label: 'Volume Financier',
      value: formatMoney(metrics.txVolume, 'XAF'),
      subtext: `Soldes clients : ${formatMoney(metrics.totalWalletBalances, 'XAF')}`,
      tone: 'violet',
      icon: WalletIcon,
    },
    {
      label: 'Revenus (Frais)',
      value: formatMoney(metrics.revenue, 'XAF'),
      subtext: `Dettes actives : ${formatMoney(metrics.totalDebts, 'XAF')}`,
      tone: 'amber',
      icon: Coins,
    },
  ];

  const hasOps = metrics.transfers + metrics.deposits + metrics.withdrawals + metrics.payments > 0;

  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon={TrendingUp}
        title="Tableau de bord Administrateur"
        subtitle="Vue d’ensemble en temps réel de votre plateforme BRIDGE"
        actions={
          <>
            <div className="inline-flex items-center gap-1.5 bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-xl px-2.5 py-1.5 shadow-xs">
              <Calendar className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 night:text-[#6E85B3]" />
              {(['7D', '30D', '90D', 'ALL'] as PeriodKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPeriod(key)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                    period === key
                      ? 'bg-[#1D63ED] text-white'
                      : 'text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] hover:bg-slate-100 dark:hover:bg-slate-800 night:hover:bg-[#101A33]'
                  }`}
                >
                  {PERIOD_LABELS[key]}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleSeedDemoCatalog}
              disabled={seeding}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold bg-[#0B1F3A] dark:bg-[#1D63ED] night:bg-[#1D63ED] text-white rounded-xl hover:bg-[#1D63ED] dark:hover:bg-blue-500 night:hover:bg-blue-500 transition-colors cursor-pointer"
            >
              <Database className="w-4 h-4" />
              <span>{seeding ? 'Initialisation...' : 'Initialiser Pays & Corridors'}</span>
            </button>
          </>
        }
      />

      {seedSuccess && (
        <div className="text-xs font-semibold text-emerald-800 dark:text-emerald-300 night:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 night:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 night:border-emerald-800/70 rounded-xl p-3 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 night:text-emerald-400 shrink-0" />
          <span>Pays, devises et corridors initialisés dans Firestore et journalisés.</span>
        </div>
      )}

      <AdminKpiStrip items={kpis} />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-5">
          <AdminPanelCard
            title="Évolution des Transactions"
            subtitle={`Activité sur ${PERIOD_LABELS[period]}`}
            rightAction={
              <span className="text-xs font-mono font-bold text-[#1D63ED] tabular-nums">
                {metrics.txCount} op.
              </span>
            }
          >
            <div className="h-64">
              <Line
                data={{
                  labels: trendSeries.labels,
                  datasets: [
                    {
                      label: 'Volume (XAF)',
                      data: trendSeries.volumes,
                      borderColor: '#10B981',
                      backgroundColor: 'rgba(16, 185, 129, 0.12)',
                      fill: true,
                      tension: 0.38,
                      pointRadius: 3.5,
                      pointBackgroundColor: '#10B981',
                      yAxisID: 'y',
                    },
                    {
                      label: 'Nb. Transactions',
                      data: trendSeries.counts,
                      borderColor: '#1D63ED',
                      backgroundColor: 'rgba(29, 99, 237, 0.1)',
                      fill: true,
                      tension: 0.38,
                      pointRadius: 3.5,
                      pointBackgroundColor: '#1D63ED',
                      yAxisID: 'y1',
                    },
                  ],
                }}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  interaction: { mode: 'index', intersect: false },
                  plugins: {
                    legend: {
                      display: true,
                      position: 'top',
                      labels: { boxWidth: 10, usePointStyle: true, font: { size: 11 }, color: tickColor },
                    },
                  },
                  scales: {
                    y: {
                      type: 'linear',
                      position: 'left',
                      grid: { color: gridColor },
                      ticks: { font: { size: 11 }, color: tickColor },
                    },
                    y1: {
                      type: 'linear',
                      position: 'right',
                      grid: { drawOnChartArea: false },
                      ticks: { stepSize: 1, font: { size: 11 }, color: tickColor },
                    },
                    x: {
                      grid: { display: false },
                      ticks: { font: { size: 11 }, color: tickColor },
                    },
                  },
                }}
              />
            </div>
          </AdminPanelCard>
        </div>

        <div className="xl:col-span-3">
          <AdminPanelCard title="Répartition des Opérations" subtitle="Par canal financier">
            <div className="flex flex-col items-center gap-4">
              <div className="relative w-44 h-44">
                <Doughnut
                  data={{
                    labels: ['Transferts', 'Dépôts', 'Retraits', 'Paiements'],
                    datasets: [
                      {
                        data: hasOps
                          ? [
                              metrics.transfers,
                              metrics.deposits,
                              metrics.withdrawals,
                              metrics.payments,
                            ]
                          : [1, 0, 0, 0],
                        backgroundColor: hasOps
                          ? ['#1D63ED', '#10B981', '#F59E0B', '#8B5CF6']
                          : [
                              doughnutEmptyColor,
                              doughnutEmptyColor,
                              doughnutEmptyColor,
                              doughnutEmptyColor,
                            ],
                        borderWidth: 2,
                        borderColor: doughnutBorderColor,
                      },
                    ],
                  }}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    cutout: '68%',
                    plugins: { legend: { display: false }, tooltip: { enabled: hasOps } },
                  }}
                />
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-xl font-display font-extrabold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] font-mono tabular-nums">
                    {metrics.txCount}
                  </span>
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                    Total
                  </span>
                </div>
              </div>

              <div className="w-full grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#1D63ED]" />
                    Transferts
                  </span>
                  <span className="font-mono font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] tabular-nums">
                    {metrics.pctTransfers}%
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#10B981]" />
                    Dépôts
                  </span>
                  <span className="font-mono font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] tabular-nums">
                    {metrics.pctDeposits}%
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#F59E0B]" />
                    Retraits
                  </span>
                  <span className="font-mono font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] tabular-nums">
                    {metrics.pctWithdrawals}%
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#8B5CF6]" />
                    Paiements
                  </span>
                  <span className="font-mono font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] tabular-nums">
                    {metrics.pctPayments}%
                  </span>
                </div>
              </div>
            </div>
          </AdminPanelCard>
        </div>

        <div className="xl:col-span-4">
          <AdminPanelCard
            title="Alertes et Notifications"
            subtitle="Sécurité, KYC et flux récents"
            rightAction={
              <button
                type="button"
                onClick={() => onNavigate('/admin/security')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D63ED] hover:underline cursor-pointer"
              >
                <span>Voir tout</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            }
          >
            {liveFeed.length === 0 ? (
              <AdminEmptyState
                icon={ShieldCheck}
                message="Aucune alerte ni notification en attente pour le moment."
              />
            ) : (
              <div className="space-y-3">
                {liveFeed.map((item) => {
                  const iconStyles =
                    item.tone === 'red'
                      ? 'bg-red-50 dark:bg-red-950/60 night:bg-red-950/60 text-red-600 dark:text-red-400 night:text-red-400'
                      : item.tone === 'amber'
                        ? 'bg-amber-50 dark:bg-amber-950/60 night:bg-amber-950/60 text-amber-600 dark:text-amber-400 night:text-amber-400'
                        : item.tone === 'emerald'
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 night:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 night:text-emerald-400'
                          : 'bg-blue-50 dark:bg-blue-950/60 night:bg-blue-950/60 text-[#1D63ED] dark:text-blue-400 night:text-blue-400';
                  const IconComp =
                    item.tone === 'red'
                      ? ShieldAlert
                      : item.tone === 'amber'
                        ? Clock
                        : item.tone === 'emerald'
                          ? CheckCircle2
                          : XCircle;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onNavigate(item.path)}
                      className="w-full flex items-center justify-between gap-3 p-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60 night:hover:bg-[#101A33] text-left transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${iconStyles}`}>
                          <IconComp className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] truncate">
                            {item.title}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] truncate">
                            {item.detail}
                          </p>
                        </div>
                      </div>
                      <span className="text-[11px] text-slate-400 dark:text-slate-500 night:text-[#6E85B3] whitespace-nowrap shrink-0">
                        {formatRelativeTime(item.time)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </AdminPanelCard>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <div className="xl:col-span-6">
          <AdminPanelCard
            title="Transactions Récentes"
            noPadding
            rightAction={
              <button
                type="button"
                onClick={() => onNavigate('/admin/transactions')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D63ED] dark:text-blue-400 night:text-blue-400 hover:underline cursor-pointer"
              >
                <span>Voir tout</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            }
          >
            {filteredTxs.length === 0 ? (
              <AdminEmptyState
                icon={ArrowLeftRight}
                message="Aucune transaction enregistrée sur cette période."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50/90 dark:bg-slate-800/70 night:bg-[#070D1B] border-b border-slate-100 dark:border-slate-800 night:border-[#1E2E4F] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] font-semibold">
                    <tr>
                      <th className="px-4 py-3">Référence</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3">Utilisateur</th>
                      <th className="px-4 py-3 text-right">Montant</th>
                      <th className="px-4 py-3">Statut</th>
                      <th className="px-4 py-3">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 night:divide-[#1E2E4F]">
                    {filteredTxs.slice(0, 5).map((tx) => (
                      <tr key={tx.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 night:hover:bg-[#101A33]">
                        <td className="px-4 py-3 font-mono font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] whitespace-nowrap">
                          {tx.reference}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] whitespace-nowrap">
                          {TYPE_LABELS[tx.type]}
                        </td>
                        <td className="px-4 py-3 font-medium text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] truncate max-w-[140px]">
                          {tx.senderName || tx.recipientName}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold tabular-nums whitespace-nowrap text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                          {formatMoney(tx.amount, tx.currency)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <StatusText status={tx.status} />
                        </td>
                        <td className="px-4 py-3 text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] tabular-nums whitespace-nowrap">
                          {new Date(tx.createdAt).toLocaleDateString('fr-FR')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </AdminPanelCard>
        </div>

        <div className="xl:col-span-3">
          <AdminPanelCard
            title="Top Utilisateurs"
            rightAction={
              <button
                type="button"
                onClick={() => onNavigate('/admin/users')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D63ED] dark:text-blue-400 night:text-blue-400 hover:underline cursor-pointer"
              >
                <span>Voir tout</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            }
          >
            {topUsers.length === 0 ? (
              <AdminEmptyState
                icon={Trophy}
                message="Le classement s’affichera dès les premières transactions."
              />
            ) : (
              <div className="space-y-3">
                {topUsers.map((u, idx) => (
                  <div
                    key={u.uid}
                    className="flex items-center justify-between gap-2.5 py-1.5 border-b border-slate-100 dark:border-slate-800 night:border-[#1E2E4F] last:border-b-0"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums ${
                          idx === 0
                            ? 'bg-amber-100 dark:bg-amber-950/70 night:bg-amber-950/70 text-amber-800 dark:text-amber-300 night:text-amber-300'
                            : idx === 1
                              ? 'bg-slate-200 dark:bg-slate-800 night:bg-[#101A33] text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]'
                              : idx === 2
                                ? 'bg-orange-100 dark:bg-orange-950/70 night:bg-orange-950/70 text-orange-800 dark:text-orange-300 night:text-orange-300'
                                : 'bg-blue-50 dark:bg-blue-950/70 night:bg-blue-950/70 text-[#1D63ED] dark:text-blue-400 night:text-blue-400'
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] truncate">
                          {u.name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                          {u.country} · {u.count} op.
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400 night:text-emerald-400 tabular-nums whitespace-nowrap">
                      {formatMoney(u.volume, u.currency)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </AdminPanelCard>
        </div>

        <div className="xl:col-span-3">
          <div className="relative h-full min-h-[240px] rounded-2xl overflow-hidden bg-[#07193C] text-white shadow-sm flex flex-col justify-between p-6">
            <img
              src={heroBannerImg}
              alt="Infrastructure financière BRIDGE Afrique"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-45"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#07193C] via-[#09204A]/80 to-[#1D63ED]/40" />
            <div className="relative z-10 w-11 h-11 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center mx-auto mt-1">
              <Shield className="w-5 h-5 text-white" />
            </div>
            <div className="relative z-10 text-center space-y-2 my-auto py-3">
              <h3 className="font-display text-lg font-extrabold tracking-tight">BRIDGE</h3>
              <p className="text-xs text-blue-100 leading-relaxed">
                Plateforme sécurisée et fiable pour toute l’Afrique.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/admin/finances')}
              className="relative z-10 w-full py-2.5 px-4 text-xs font-bold bg-[#1D63ED] hover:bg-blue-500 text-white rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <span>Voir les rapports</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface AdminUsersProps {
  users: UserProfile[];
  wallets: Wallet[];
  transactions: TransactionRecord[];
  debts: DebtRecord[];
  paymentLinks: PaymentLink[];
  systemSettings?: SystemSettings | null;
  onNavigate?: (path: string) => void;
}

export const AdminUsersPage: React.FC<AdminUsersProps> = ({
  users,
  wallets,
  transactions,
  debts,
  paymentLinks,
  systemSettings,
  onNavigate,
}) => {
  const { profile: adminProfile } = useAuth();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [kycFilter, setKycFilter] = useState('ALL');
  const [inspectedUid, setInspectedUid] = useState<string | null>(null);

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

  // Quick debt creation state
  const [debtAmount, setDebtAmount] = useState('25000');
  const [debtReason, setDebtReason] = useState('');
  const [debtDueDate, setDebtDueDate] = useState('');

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
  const inspectedOpenDebt = inspectedDebts
    .filter((d) => ['PENDING', 'PARTIAL', 'OVERDUE'].includes(d.status) && d.remainingAmount > 0)
    .reduce((sum, d) => sum + d.remainingAmount, 0);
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
    setActionLoading(true);
    setAdminActionMsg(null);
    try {
      const now = new Date().toISOString();
      const debtId = `dbt_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      const reference = generateReference('DBT');
      const currency = inspectedWallet?.primaryCurrency || 'XAF';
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
        customDepositFeePercent: depVal === null ? deleteField() : depVal,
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
      setInspectedUid(null);
    } catch (err) {
      setAdminActionMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erreur lors de la suppression du compte.',
      });
    } finally {
      setActionLoading(false);
    }
  };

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
              className="px-3 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
            >
              <option value="ALL">Tous statuts</option>
              <option value="ACTIVE">Actifs</option>
              <option value="SUSPENDED">Suspendus</option>
              <option value="BLOCKED">Bloqués</option>
            </select>
            <select
              value={kycFilter}
              onChange={(e) => setKycFilter(e.target.value)}
              className="px-3 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
            >
              <option value="ALL">Tous KYC</option>
              <option value="VERIFIED">Vérifié</option>
              <option value="PENDING">En attente</option>
              <option value="UNVERIFIED">Non vérifié</option>
            </select>
          </>
        }
      />

      {inspectedUser && (
        <AdminPanelCard
          title={`Pilotage client : ${inspectedUser.firstName} ${inspectedUser.lastName}`}
          subtitle={`${inspectedUser.email} · ${inspectedUser.country} · PayCode : ${inspectedUser.payCode || '—'}`}
          rightAction={
            <button
              type="button"
              onClick={() => setInspectedUid(null)}
              className="text-xs font-semibold text-[#1D63ED] dark:text-blue-400 night:text-blue-400 hover:underline cursor-pointer"
            >
              Fermer le dossier
            </button>
          }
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
                    onClick={() => onNavigate('/admin/finances')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0B1F3A] dark:bg-[#1D63ED] text-white font-bold shrink-0 cursor-pointer hover:opacity-90"
                  >
                    <span>Retirer depuis Finances</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 text-sm bg-slate-50/80 dark:bg-slate-800/60 night:bg-[#070D1B] border border-slate-100 dark:border-slate-800 night:border-[#1E2E4F] rounded-xl p-4">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">Solde disponible</p>
                <div className="mt-1 flex flex-wrap items-baseline gap-2">
                  <p className="font-mono font-bold tabular-nums text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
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
                <p className="mt-1 font-mono font-bold tabular-nums text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                  {inspectedTxs.length} ops · {inspectedLinks.length} liens
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">Frais appliqués</p>
                <p className="mt-1 font-mono text-xs font-bold text-[#1D63ED] dark:text-blue-400 night:text-blue-400">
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
                    : 'bg-white dark:bg-slate-950 night:bg-[#070D1B] text-slate-800 dark:text-slate-200 night:text-[#E6EEFF] border-slate-200 dark:border-slate-700 night:border-[#25365C] hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#101A33]'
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
                    : 'bg-white dark:bg-slate-950 night:bg-[#070D1B] text-slate-800 dark:text-slate-200 night:text-[#E6EEFF] border-slate-200 dark:border-slate-700 night:border-[#25365C] hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#101A33]'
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
                    className="px-3 py-1.5 text-xs font-semibold border border-slate-300 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-900 night:bg-[#0B1224] text-slate-700 dark:text-slate-200 night:text-[#E6EEFF] rounded-lg cursor-pointer"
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
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800 night:border-[#1E2E4F]">
              {/* 1. Manual Balance */}
              <form
                onSubmit={handleManualBalanceSubmit}
                className="rounded-xl border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] p-4 space-y-3 bg-white dark:bg-slate-950/60 night:bg-[#070D1B]"
              >
                <h4 className="text-xs font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] flex items-center gap-1.5">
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
                        : 'bg-slate-50 dark:bg-slate-900 night:bg-[#0B1224] text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] border-slate-200 dark:border-slate-700 night:border-[#25365C]'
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
                        : 'bg-slate-50 dark:bg-slate-900 night:bg-[#0B1224] text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] border-slate-200 dark:border-slate-700 night:border-[#25365C]'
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
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-900 night:bg-[#0B1224] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
                />
                <input
                  type="text"
                  value={balanceReason}
                  onChange={(e) => setBalanceReason(e.target.value)}
                  placeholder="Motif (facultatif)"
                  className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-900 night:bg-[#0B1224] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
                />
                <button
                  type="submit"
                  disabled={actionLoading}
                  className="w-full py-2 text-xs font-bold bg-[#0B1F3A] dark:bg-[#1D63ED] night:bg-[#1D63ED] hover:bg-[#1D63ED] dark:hover:bg-blue-500 night:hover:bg-blue-500 text-white rounded-lg cursor-pointer"
                >
                  {balanceDirection === 'CREDIT'
                    ? 'Ajouter au solde'
                    : 'Prélever vers compte Admin'}
                </button>

                {inspectedWallet &&
                  inspectedWallet.availableBalance > 0 &&
                  inspectedUser.uid !== adminProfile?.uid && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 night:border-[#1E2E4F]">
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
                              className="py-1.5 text-[11px] font-semibold border border-slate-300 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-900 night:bg-[#0B1224] text-slate-700 dark:text-slate-200 rounded-md cursor-pointer"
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

              {/* 2. Quick Debt */}
              <form
                onSubmit={handleQuickDebtSubmit}
                className="rounded-xl border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] p-4 space-y-3 bg-white dark:bg-slate-950/60 night:bg-[#070D1B]"
              >
                <h4 className="text-xs font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] flex items-center gap-1.5">
                  <FileWarning className="w-4 h-4 text-red-600 dark:text-red-400 night:text-red-400" />
                  <span>Ajouter une dette sur le client</span>
                </h4>
                <input
                  type="number"
                  min={1}
                  required
                  value={debtAmount}
                  onChange={(e) => setDebtAmount(e.target.value)}
                  placeholder="Montant de la dette"
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-900 night:bg-[#0B1224] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
                />
                <input
                  type="text"
                  required
                  value={debtReason}
                  onChange={(e) => setDebtReason(e.target.value)}
                  placeholder="Motif de la dette"
                  className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-900 night:bg-[#0B1224] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
                />
                <input
                  type="date"
                  value={debtDueDate}
                  onChange={(e) => setDebtDueDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-900 night:bg-[#0B1224] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
                />
                <button
                  type="submit"
                  disabled={actionLoading}
                  className="w-full py-2 text-xs font-bold bg-red-600 hover:bg-red-700 text-white rounded-lg cursor-pointer"
                >
                  Créer la dette (indice rouge)
                </button>
              </form>

              {/* 3. Custom User Fees */}
              <form
                onSubmit={handleSaveCustomFees}
                className="rounded-xl border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] p-4 space-y-3 bg-white dark:bg-slate-950/60 night:bg-[#070D1B]"
              >
                <h4 className="text-xs font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] flex items-center gap-1.5">
                  <Percent className="w-4 h-4 text-[#1D63ED] dark:text-blue-400 night:text-blue-400" />
                  <span>Pourcentages personnalisés client</span>
                </h4>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] mb-1">
                    Frais dépôt client (%) — vide = global / 5%
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={100}
                    value={customDepositPct}
                    onChange={(e) => setCustomDepositPct(e.target.value)}
                    placeholder="Ex: 5"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-900 night:bg-[#0B1224] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] mb-1">
                    Frais retrait client (%) — vide = global
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={100}
                    value={customWithdrawPct}
                    onChange={(e) => setCustomWithdrawPct(e.target.value)}
                    placeholder="Ex: 2.5"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-900 night:bg-[#0B1224] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  disabled={actionLoading}
                  className="w-full py-2 text-xs font-bold bg-[#1D63ED] hover:bg-[#0B1F3A] dark:hover:bg-blue-500 night:hover:bg-blue-500 text-white rounded-lg cursor-pointer"
                >
                  Enregistrer frais client
                </button>
              </form>
            </div>
          </div>
        </AdminPanelCard>
      )}

      <AdminPanelCard title={`Annuaire clients (${filtered.length})`} noPadding>
        {filtered.length === 0 ? (
          <AdminEmptyState icon={Users} message="Aucun utilisateur ne correspond à vos filtres." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/70 night:bg-[#070D1B] border-b border-slate-100 dark:border-slate-800 night:border-[#1E2E4F] text-xs font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                <tr>
                  <th className="px-4 py-3">Client</th>
                  <th className="px-4 py-3">Solde / Dette</th>
                  <th className="px-4 py-3">KYC & Frais</th>
                  <th className="px-4 py-3">Statut & Contrôles</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 night:divide-[#1E2E4F]">
                {filtered.map((u) => {
                  const initials = `${u.firstName?.[0] || ''}${u.lastName?.[0] || ''}`.toUpperCase() || 'BR';
                  const uWallet = wallets.find((w) => w.userId === u.uid);
                  const uDebt = debts
                    .filter((d) => d.userId === u.uid && ['PENDING', 'PARTIAL', 'OVERDUE'].includes(d.status))
                    .reduce((s, d) => s + d.remainingAmount, 0);
                  const uTxs = transactions.filter((t) => t.userId === u.uid);
                  const uQuota = getUnverifiedKycWithdrawalStatus(u, uTxs);
                  return (
                    <tr key={u.uid} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 night:hover:bg-[#101A33]">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <span className="w-8 h-8 rounded-full bg-blue-50 dark:bg-blue-950/70 night:bg-blue-950/70 text-[#1D63ED] dark:text-blue-400 night:text-blue-400 text-xs font-bold flex items-center justify-center shrink-0">
                            {initials}
                          </span>
                          <div className="min-w-0">
                            <p className="font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] truncate">
                              {u.firstName} {u.lastName}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] truncate">
                              {u.email} · {u.country}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-mono text-xs font-bold tabular-nums text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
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
                          <p className="text-[11px] font-mono text-[#1D63ED] dark:text-blue-400 night:text-blue-400">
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
                          onClick={() => setInspectedUid(u.uid)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#25365C] text-[#0B1F3A] dark:text-slate-200 night:text-[#E6EEFF] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 night:hover:bg-[#101A33] cursor-pointer"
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
