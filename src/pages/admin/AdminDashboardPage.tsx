import React, { useMemo, useState } from 'react';
import { doc, setDoc } from 'firebase/firestore';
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
  Users,
  ArrowLeftRight,
  Wallet as WalletIcon,
  Coins,
  TrendingUp,
  ArrowRight,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Clock,
  CheckCircle2,
  XCircle,
  Trophy,
  Calendar,
  Globe2,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase.ts';
import { DEFAULT_CORRIDORS, DEFAULT_COUNTRIES, formatMoney } from '../../data/catalog.ts';
import { getCountryByCode } from '../../lib/fx.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useTheme } from '../../context/ThemeContext.tsx';
import { StatusText } from '../../components/StatusText.tsx';
import {
  AdminEmptyState,
  AdminKpiStrip,
  AdminPageHeader,
  AdminPanelCard,
  type AdminKpiItem,
} from '../../components/admin/AdminUi.tsx';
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
    theme === 'night' ? '#081226' : theme === 'dark' ? '#0F172A' : '#FFFFFF';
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
    const suspendedUsers = users.filter((u) => u.accountStatus !== 'ACTIVE').length;
    const pendingKyc = users.filter((u) => u.kycStatus === 'PENDING').length;

    const countryCounts = new Map<string, number>();
    users.forEach((u) => {
      const code = (u.country || 'CM').toUpperCase();
      countryCounts.set(code, (countryCounts.get(code) || 0) + 1);
    });
    const usersByCountry = Array.from(countryCounts.entries())
      .map(([code, count]) => {
        const cfg = getCountryByCode(code);
        return { code, name: cfg.name, currencyCode: cfg.currencyCode, dialCode: cfg.dialCode, count };
      })
      .sort((a, b) => b.count - a.count);

    const currencyBuckets = new Map<string, { wallets: number; totalBalance: number }>();
    wallets.forEach((w) => {
      const curr = (w.primaryCurrency || 'XAF').toUpperCase();
      const prev = currencyBuckets.get(curr) || { wallets: 0, totalBalance: 0 };
      prev.wallets += 1;
      prev.totalBalance += Number(w.availableBalance || 0);
      currencyBuckets.set(curr, prev);
    });
    const currenciesInUse = Array.from(currencyBuckets.entries())
      .map(([code, info]) => ({ code, wallets: info.wallets, totalBalance: info.totalBalance }))
      .sort((a, b) => b.wallets - a.wallets);

    const internationalTransfers = filteredTxs.filter(
      (t) =>
        t.type === 'TRANSFER' &&
        ((t.targetCurrency && t.targetCurrency !== t.currency) ||
          (t.countryFrom && t.countryTo && t.countryFrom !== t.countryTo)),
    );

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
      suspendedUsers,
      pendingKyc,
      usersByCountry,
      currenciesInUse,
      internationalTransfersCount: internationalTransfers.length,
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
      for (const c of DEFAULT_COUNTRIES) {
        await setDoc(doc(db, 'countries', c.code), c);
      }
      for (const cor of DEFAULT_CORRIDORS) {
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
        oldValue: 'catalogue précédent',
        newValue: `${DEFAULT_COUNTRIES.length} pays, ${DEFAULT_CORRIDORS.length} corridors`,
        reason: 'Initialisation du catalogue des 24 pays et corridors',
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
            <div className="inline-flex items-center gap-1 bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] border border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] rounded-full p-1">
              <Calendar className="w-3.5 h-3.5 ml-2 text-slate-400 dark:text-slate-500 night:text-[#6E85B3]" />
              {(['7D', '30D', '90D', 'ALL'] as PeriodKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPeriod(key)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-full transition-colors cursor-pointer ${
                    period === key
                      ? 'bg-[#1565FF] text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] hover:text-[#061224] dark:hover:text-slate-200'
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
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-[#1565FF] text-white rounded-full hover:bg-[#0D4FD6] transition-colors cursor-pointer shadow-[0_8px_20px_rgba(21,101,255,0.26)]"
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

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <AdminPanelCard
          title="Utilisateurs par pays"
          subtitle={`${metrics.usersByCountry.length} pays actifs parmi les 24 pris en charge`}
          rightAction={
            <button
              type="button"
              onClick={() => onNavigate('/admin/countries')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#1565FF] hover:underline cursor-pointer"
            >
              <span>Politiques pays</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          }
        >
          {metrics.usersByCountry.length === 0 ? (
            <AdminEmptyState icon={Globe2} message="Aucun utilisateur inscrit pour le moment." />
          ) : (
            <div className="space-y-2.5">
              {metrics.usersByCountry.slice(0, 6).map((item) => (
                <div
                  key={item.code}
                  className="flex items-center justify-between text-xs py-1.5 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52] last:border-b-0"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] truncate">
                      {item.name} ({item.code})
                    </p>
                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                      {item.dialCode} · {item.currencyCode}
                    </p>
                  </div>
                  <span className="font-mono font-bold text-[#1565FF] dark:text-blue-400 tabular-nums">
                    {item.count} client{item.count > 1 ? 's' : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </AdminPanelCard>

        <AdminPanelCard
          title="Devises utilisées"
          subtitle="XAF (CEMAC) et XOF (UEMOA) strictement séparées"
        >
          {metrics.currenciesInUse.length === 0 ? (
            <AdminEmptyState icon={Coins} message="Aucun portefeuille actif." />
          ) : (
            <div className="space-y-2.5">
              {metrics.currenciesInUse.slice(0, 6).map((cur) => (
                <div
                  key={cur.code}
                  className="flex items-center justify-between text-xs py-1.5 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52] last:border-b-0"
                >
                  <div>
                    <span className="font-mono font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      {cur.code}
                    </span>
                    <span className="ml-2 text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                      {cur.wallets} portefeuille{cur.wallets > 1 ? 's' : ''}
                    </span>
                  </div>
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {formatMoney(cur.totalBalance, cur.code)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </AdminPanelCard>

        <AdminPanelCard
          title="Comptes & Transferts internationaux"
          subtitle={`Sur ${PERIOD_LABELS[period]}`}
          rightAction={
            <button
              type="button"
              onClick={() => onNavigate('/admin/corridors')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#1565FF] hover:underline cursor-pointer"
            >
              <span>Taux FX</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          }
        >
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/50">
              <span className="font-semibold text-emerald-900 dark:text-emerald-200">Comptes actifs</span>
              <span className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                {metrics.activeUsers}
              </span>
            </div>
            <div className="flex items-center justify-between p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/50">
              <span className="font-semibold text-amber-900 dark:text-amber-200">Comptes suspendus / bloqués</span>
              <span className="font-mono text-sm font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                {metrics.suspendedUsers}
              </span>
            </div>
            <div className="flex items-center justify-between p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/70 dark:border-blue-900/50">
              <span className="font-semibold text-blue-900 dark:text-blue-200">Transferts internationaux</span>
              <span className="font-mono text-sm font-bold text-[#1565FF] dark:text-blue-300 tabular-nums">
                {metrics.internationalTransfersCount}
              </span>
            </div>
          </div>
        </AdminPanelCard>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-5">
          <AdminPanelCard
            title="Évolution des Transactions"
            subtitle={`Activité sur ${PERIOD_LABELS[period]}`}
            rightAction={
              <span className="text-xs font-mono font-bold text-[#1565FF] tabular-nums">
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
                      borderColor: '#1565FF',
                      backgroundColor: 'rgba(21, 101, 255, 0.1)',
                      fill: true,
                      tension: 0.38,
                      pointRadius: 3.5,
                      pointBackgroundColor: '#1565FF',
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
                          ? ['#1565FF', '#10B981', '#F59E0B', '#0EA5E9']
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
                  <span className="text-xl font-display font-extrabold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] font-mono tabular-nums">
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
                    <span className="w-2.5 h-2.5 rounded-full bg-[#1565FF]" />
                    Transferts
                  </span>
                  <span className="font-mono font-bold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] tabular-nums">
                    {metrics.pctTransfers}%
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#10B981]" />
                    Dépôts
                  </span>
                  <span className="font-mono font-bold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] tabular-nums">
                    {metrics.pctDeposits}%
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#F59E0B]" />
                    Retraits
                  </span>
                  <span className="font-mono font-bold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] tabular-nums">
                    {metrics.pctWithdrawals}%
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#0EA5E9]" />
                    Paiements
                  </span>
                  <span className="font-mono font-bold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] tabular-nums">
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
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#1565FF] hover:underline cursor-pointer"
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
                          : 'bg-blue-50 dark:bg-blue-950/60 night:bg-blue-950/60 text-[#1565FF] dark:text-blue-400 night:text-blue-400';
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
                      className="w-full flex items-center justify-between gap-3 p-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60 night:hover:bg-[#0E1C38] text-left transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${iconStyles}`}>
                          <IconComp className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] truncate">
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
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#1565FF] dark:text-blue-400 night:text-blue-400 hover:underline cursor-pointer"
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
                  <thead className="bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] font-medium">
                    <tr>
                      <th className="px-4 py-3">Référence</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3">Utilisateur</th>
                      <th className="px-4 py-3 text-right">Montant</th>
                      <th className="px-4 py-3">Statut</th>
                      <th className="px-4 py-3">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] night:divide-[#1B2F52]">
                    {filteredTxs.slice(0, 5).map((tx) => (
                      <tr key={tx.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 night:hover:bg-[#0E1C38]">
                        <td className="px-4 py-3 font-mono font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] whitespace-nowrap">
                          {tx.reference}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] whitespace-nowrap">
                          {TYPE_LABELS[tx.type]}
                        </td>
                        <td className="px-4 py-3 font-medium text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] truncate max-w-[140px]">
                          {tx.senderName || tx.recipientName}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold tabular-nums whitespace-nowrap text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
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
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#1565FF] dark:text-blue-400 night:text-blue-400 hover:underline cursor-pointer"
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
                    className="flex items-center justify-between gap-2.5 py-1.5 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52] last:border-b-0"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums ${
                          idx === 0
                            ? 'bg-amber-100 dark:bg-amber-950/70 night:bg-amber-950/70 text-amber-800 dark:text-amber-300 night:text-amber-300'
                            : idx === 1
                              ? 'bg-slate-200 dark:bg-slate-800 night:bg-[#0E1C38] text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]'
                              : idx === 2
                                ? 'bg-orange-100 dark:bg-orange-950/70 night:bg-orange-950/70 text-orange-800 dark:text-orange-300 night:text-orange-300'
                                : 'bg-blue-50 dark:bg-blue-950/70 night:bg-blue-950/70 text-[#1565FF] dark:text-blue-400 night:text-blue-400'
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] truncate">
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
          <div className="relative overflow-hidden h-full min-h-[250px] rounded-[26px] bg-gradient-to-br from-[#050E1E] via-[#091E3F] to-[#0E316A] text-white border border-white/10 shadow-[0_18px_42px_rgba(6,18,36,0.22)] dark:shadow-none flex flex-col justify-between p-6">
            <div className="pointer-events-none absolute -top-14 -right-14 w-44 h-44 rounded-full bg-[#1565FF]/35 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-16 -left-10 w-36 h-36 rounded-full bg-[#0EA5E9]/25 blur-3xl" />
            <div className="relative w-12 h-12 rounded-2xl bg-white/10 border border-white/15 backdrop-blur-md flex items-center justify-center">
              <Shield className="w-5 h-5 text-[#38BDF8]" />
            </div>
            <div className="relative space-y-2 my-auto py-4">
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-white/10 text-[10px] font-bold uppercase tracking-wider text-[#38BDF8]">
                Supervision LIVE
              </span>
              <h3 className="font-display text-lg font-bold tracking-tight">BRIDGE Trésorerie</h3>
              <p className="text-xs text-blue-100/80 leading-relaxed">
                Supervision financière, grand livre comptable et trésorerie administrateur en temps réel.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/admin/finances')}
              className="relative w-full py-3 px-4 text-xs font-bold bg-white text-[#061224] hover:bg-[#EEF4FF] rounded-full inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-sm"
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

