import React, { useEffect, useMemo, useState } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  LineController,
  Filler,
  Tooltip,
  type ScriptableContext,
} from 'chart.js';
import { Line } from 'react-chartjs-2';
import QRCode from 'qrcode';
import {
  ArrowDownLeft,
  Send,
  ArrowUpRight,
  Link2,
  ArrowRight,
  Eye,
  EyeOff,
  Wallet as WalletIcon,
  Bell,
  CheckCircle2,
  AlertTriangle,
  Share2,
  Plus,
  ShieldCheck,
  Lock,
} from 'lucide-react';
import { formatMoney } from '../../data/catalog.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useTheme } from '../../context/ThemeContext.tsx';
import { StatusText } from '../../components/StatusText.tsx';
import heroBannerImg from '../../assets/images/dashboard_hero_banner_1797204256281.jpg';
import { generatePayCode, getUnverifiedKycWithdrawalStatus } from '../../lib/p2p.ts';
import type {
  AppNotification,
  Beneficiary,
  DebtRecord,
  PaymentLink,
  TransactionRecord,
} from '../../types/brige.ts';

ChartJS.register(LineController, CategoryScale, LinearScale, PointElement, LineElement, Filler, Tooltip);

interface UserDashboardPageProps {
  transactions: TransactionRecord[];
  debts: DebtRecord[];
  beneficiaries: Beneficiary[];
  notifications: AppNotification[];
  paymentLinks: PaymentLink[];
  onNavigate: (path: string) => void;
}

type ActivityRange = '7D' | '30D' | 'ALL';

const TYPE_LABELS: Record<TransactionRecord['type'], string> = {
  DEPOSIT: 'Dépôt',
  TRANSFER: 'Transfert',
  WITHDRAWAL: 'Retrait',
  PAYMENT_LINK: 'Paiement reçu',
  DEBT_REPAYMENT: 'Remboursement dette',
  REFUND: 'Remboursement',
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

export const UserDashboardPage: React.FC<UserDashboardPageProps> = ({
  transactions,
  debts,
  beneficiaries,
  notifications,
  paymentLinks,
  onNavigate,
}) => {
  const { profile, wallet, systemSettings } = useAuth();
  const { isDarkOrNight, theme } = useTheme();
  const currency = wallet?.primaryCurrency || 'XAF';
  const payCode = profile?.payCode || (profile?.uid ? generatePayCode(profile.uid) : '');
  const [showBalance, setShowBalance] = useState(true);
  const [activityRange, setActivityRange] = useState<ActivityRange>('7D');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);

  const kycWithdrawStatus = useMemo(
    () => getUnverifiedKycWithdrawalStatus(profile, transactions),
    [profile, transactions],
  );

  const openDebtsTotal = useMemo(
    () =>
      debts
        .filter((d) => ['PENDING', 'PARTIAL', 'OVERDUE'].includes(d.status))
        .reduce((sum, d) => sum + d.remainingAmount, 0),
    [debts],
  );

  const activeLink = useMemo(
    () => paymentLinks.find((l) => l.status === 'ACTIVE') || paymentLinks[0] || null,
    [paymentLinks],
  );

  useEffect(() => {
    let active = true;
    if (!activeLink) {
      setQrDataUrl('');
      return;
    }
    const shareUrl = `${window.location.origin}/pay/${activeLink.token}`;
    QRCode.toDataURL(shareUrl, { width: 140, margin: 1, color: { dark: '#0B1F3A', light: '#FFFFFF' } })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [activeLink]);

  const handleCopyPaymentLink = async (link: PaymentLink) => {
    const shareUrl = `${window.location.origin}/pay/${link.token}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLinkId(link.id);
      setTimeout(() => setCopiedLinkId(null), 2000);
    } catch {
      onNavigate(`/app/payment-links/${link.id}`);
    }
  };

  const chartSeries = useMemo(() => {
    const now = new Date();
    if (activityRange === '7D') {
      const days: Array<{ label: string; key: string; total: number }> = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(now.getDate() - i);
        const key = d.toISOString().slice(0, 10);
        const rawLabel = d.toLocaleDateString('fr-FR', { weekday: 'short' });
        const label = rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1, 3);
        days.push({ label, key, total: 0 });
      }
      transactions.forEach((tx) => {
        const dayKey = (tx.createdAt || '').slice(0, 10);
        const match = days.find((d) => d.key === dayKey);
        if (match) match.total += tx.amount;
      });
      return {
        labels: days.map((d) => d.label),
        values: days.map((d) => d.total),
      };
    }

    const bucketsCount = activityRange === '30D' ? 6 : 6;
    const stepDays = activityRange === '30D' ? 5 : 30;
    const buckets: Array<{ label: string; startMs: number; endMs: number; total: number }> = [];
    for (let i = bucketsCount - 1; i >= 0; i--) {
      const end = new Date(now);
      end.setDate(now.getDate() - i * stepDays);
      end.setHours(23, 59, 59, 999);
      const start = new Date(end);
      start.setDate(end.getDate() - (stepDays - 1));
      start.setHours(0, 0, 0, 0);
      const label =
        activityRange === '30D'
          ? start.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' })
          : start.toLocaleDateString('fr-FR', { month: 'short' });
      buckets.push({
        label,
        startMs: start.getTime(),
        endMs: end.getTime(),
        total: 0,
      });
    }
    transactions.forEach((tx) => {
      const ts = new Date(tx.createdAt).getTime();
      const target = buckets.find((b) => ts >= b.startMs && ts <= b.endMs);
      if (target) target.total += tx.amount;
    });
    return {
      labels: buckets.map((b) => b.label),
      values: buckets.map((b) => b.total),
    };
  }, [transactions, activityRange]);

  const lineChartData = useMemo(
    () => ({
      labels: chartSeries.labels,
      datasets: [
        {
          label: `Volume (${currency})`,
          data: chartSeries.values,
          borderColor: isDarkOrNight ? '#60A5FA' : '#1D63ED',
          borderWidth: 2.5,
          tension: 0.38,
          fill: true,
          pointRadius: 3.5,
          pointHoverRadius: 5,
          pointBackgroundColor: isDarkOrNight ? '#60A5FA' : '#1D63ED',
          pointBorderColor: theme === 'night' ? '#0B1224' : isDarkOrNight ? '#0F172A' : '#FFFFFF',
          pointBorderWidth: 1.5,
          backgroundColor: (context: ScriptableContext<'line'>) => {
            const chart = context.chart;
            const { ctx, chartArea } = chart;
            if (!chartArea) return 'rgba(29, 99, 237, 0.14)';
            const gradient = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
            gradient.addColorStop(0, isDarkOrNight ? 'rgba(96, 165, 250, 0.34)' : 'rgba(29, 99, 237, 0.28)');
            gradient.addColorStop(1, 'rgba(29, 99, 237, 0.01)');
            return gradient;
          },
        },
      ],
    }),
    [chartSeries, currency, isDarkOrNight, theme],
  );

  return (
    <div className="space-y-5">
      {/* Row 1: Hero Welcome Banner + Available Balance Card */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <div className="xl:col-span-8 relative overflow-hidden rounded-2xl bg-[#071D49] text-white min-h-[210px] flex items-center">
          <img
            src={heroBannerImg}
            alt="Transferts et paiements sécurisés en Afrique avec BRIDGE"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover object-right opacity-90"
          />
          <div
            className="absolute inset-0 bg-gradient-to-r from-[#06183D] via-[#09245A]/92 to-[#09245A]/20"
            aria-hidden="true"
          />
          <div className="relative z-10 p-6 sm:p-8 max-w-lg space-y-3">
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-balance leading-tight">
              <span>Bonjour, </span>
              <span>{profile?.firstName || 'Client'}</span>
              <span> !</span>
            </h1>
            <p className="font-display text-lg sm:text-xl font-bold text-white/95 leading-snug">
              <span>Bienvenue sur </span>
              <span className="text-emerald-400">BRIDGE</span>
            </p>
            <p className="text-sm text-blue-100/90 leading-relaxed max-w-md">
              Transférez, payez et recevez de l’argent en toute sécurité en Afrique.
            </p>
            <div className="pt-1">
              <button
                type="button"
                onClick={() => onNavigate('/app/send-money')}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-bold bg-emerald-500 hover:bg-emerald-400 text-[#062319] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Effectuer une opération</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        <div className="xl:col-span-4 rounded-2xl bg-gradient-to-br from-[#0A347D] via-[#1047A9] to-[#1D63ED] text-white p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-blue-100">Solde disponible</span>
                <button
                  type="button"
                  onClick={() => setShowBalance((prev) => !prev)}
                  className="p-1 text-blue-100 hover:text-white rounded-md hover:bg-white/10 transition-colors cursor-pointer"
                  aria-label={showBalance ? 'Masquer le solde' : 'Afficher le solde'}
                >
                  {showBalance ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                </button>
              </div>
              <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                <WalletIcon className="w-5 h-5 text-blue-100" />
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-baseline gap-2.5">
              <p className="text-3xl font-mono font-extrabold tracking-tight tabular-nums">
                {showBalance ? formatMoney(wallet?.availableBalance || 0, currency) : '••••••••'}
              </p>
              {openDebtsTotal > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigate('/app/debts')}
                  title="Dette active déduite automatiquement au prochain dépôt"
                  className="inline-flex items-center px-2 py-0.5 rounded-md bg-red-600 text-white text-[11px] font-mono font-extrabold tabular-nums shadow-sm hover:bg-red-700 transition-colors cursor-pointer align-sub"
                >
                  Dette : -{showBalance ? formatMoney(openDebtsTotal, currency) : '••••'}
                </button>
              )}
            </div>

            <p className="mt-2 text-xs text-blue-100 tabular-nums">
              {(wallet?.pendingBalance || 0) > 0
                ? `En attente : ${formatMoney(wallet?.pendingBalance || 0, currency)}`
                : `Bloqué : ${formatMoney(wallet?.blockedBalance || 0, currency)} · Code : ${payCode || 'BRIDGE'}`}
            </p>

            {(profile?.balanceFrozen || profile?.withdrawalsDisabled || systemSettings?.withdrawalsGloballyBlocked) && (
              <div className="mt-2.5 rounded-lg bg-red-950/60 border border-red-400/50 px-2.5 py-1.5 text-[11px] font-semibold text-red-100">
                {profile?.balanceFrozen
                  ? 'Solde gelé : retraits & transferts suspendus'
                  : systemSettings?.withdrawalsGloballyBlocked
                    ? 'Retraits temporairement indisponibles'
                    : 'Retraits désactivés sur ce compte'}
              </div>
            )}

            {kycWithdrawStatus.requiresKycVerification && (
              <button
                type="button"
                onClick={() => onNavigate('/app/kyc')}
                className={`mt-2 w-full text-left rounded-lg px-2.5 py-1.5 text-[11px] font-semibold border transition-colors cursor-pointer ${
                  kycWithdrawStatus.limitReached
                    ? 'bg-red-950/60 border-red-400/50 text-red-100 hover:bg-red-950/80'
                    : 'bg-white/10 border-white/20 text-blue-100 hover:bg-white/20'
                }`}
              >
                {kycWithdrawStatus.limitReached
                  ? 'Quota atteint (2/2 retraits sans KYC) — Vérifier KYC →'
                  : `KYC non confirmé : ${kycWithdrawStatus.used}/2 retrait(s) utilisé(s) · ${kycWithdrawStatus.remaining} restant(s)`}
              </button>
            )}
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => onNavigate('/app/deposit')}
              className="py-2.5 px-4 text-xs sm:text-sm font-bold bg-white text-[#0B1F3A] hover:bg-blue-50 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
            >
              Déposer
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/app/wallet')}
              className="py-2.5 px-4 text-xs sm:text-sm font-bold bg-white/15 hover:bg-white/25 text-white border border-white/25 rounded-xl transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <span>Voir détails</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Row 2: 4 Vibrant Action Cards Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('/app/send-money')}
          className="bg-[#1D63ED] hover:bg-[#1752C9] text-white rounded-2xl px-4 py-4 flex items-center gap-3.5 text-left transition-colors cursor-pointer"
        >
          <span className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
            <Send className="w-5 h-5" />
          </span>
          <span className="font-display text-sm font-bold leading-snug">
            Envoyer de l’argent
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('/app/deposit')}
          className="bg-[#059669] hover:bg-[#047857] text-white rounded-2xl px-4 py-4 flex items-center gap-3.5 text-left transition-colors cursor-pointer"
        >
          <span className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
            <ArrowDownLeft className="w-5 h-5" />
          </span>
          <span className="font-display text-sm font-bold leading-snug">
            Recevoir / Déposer
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('/app/withdraw')}
          className="bg-[#D97706] hover:bg-[#B45309] text-white rounded-2xl px-4 py-4 flex items-center gap-3.5 text-left transition-colors cursor-pointer"
        >
          <span className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
            <ArrowUpRight className="w-5 h-5" />
          </span>
          <span className="font-display text-sm font-bold leading-snug">
            Retirer de l’argent
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('/app/payment-links')}
          className="bg-[#7C3AED] hover:bg-[#6D28D9] text-white rounded-2xl px-4 py-4 flex items-center gap-3.5 text-left transition-colors cursor-pointer"
        >
          <span className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
            <Link2 className="w-5 h-5" />
          </span>
          <span className="font-display text-sm font-bold leading-snug">
            Créer un lien de paiement
          </span>
        </button>
      </div>

      {/* Row 3: Activity Chart + Quick Stats + Notifications */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-2xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="font-display text-base font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
              Graphique de vos activités
            </h2>
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 night:bg-[#070D1B] p-1 rounded-lg">
              {(
                [
                  { id: '7D', label: '7 j' },
                  { id: '30D', label: 'Ce mois' },
                  { id: 'ALL', label: '6 mois' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActivityRange(tab.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    activityRange === tab.id
                      ? 'bg-white dark:bg-slate-900 night:bg-[#142243] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] shadow-sm font-semibold'
                      : 'text-slate-600 dark:text-slate-400 night:text-[#8DA2CB] hover:text-[#0B1F3A] dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="h-52">
            <Line
              data={lineChartData}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                  legend: { display: false },
                  tooltip: {
                    callbacks: {
                      label: (ctx) => formatMoney(Number(ctx.parsed.y || 0), currency),
                    },
                  },
                },
                scales: {
                  x: {
                    grid: { display: false },
                    ticks: {
                      color: isDarkOrNight ? '#94A3B8' : '#64748B',
                      font: { size: 11 },
                    },
                  },
                  y: {
                    beginAtZero: true,
                    grid: {
                      color: isDarkOrNight ? 'rgba(148, 163, 184, 0.14)' : 'rgba(148, 163, 184, 0.16)',
                    },
                    ticks: {
                      color: isDarkOrNight ? '#94A3B8' : '#64748B',
                      font: { size: 11 },
                      callback: (val) => {
                        const n = Number(val);
                        if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
                        if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
                        return String(n);
                      },
                    },
                  },
                },
              }}
            />
          </div>
        </div>

        <div className="lg:col-span-4 bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-2xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="font-display text-base font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
              Statistiques rapides
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('/app/stats')}
              className="text-xs font-semibold text-[#1D63ED] dark:text-blue-400 hover:underline whitespace-nowrap cursor-pointer"
            >
              Détails →
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 flex-1">
            <div className="rounded-xl bg-blue-50/80 dark:bg-blue-950/35 night:bg-[#101C38] p-4 flex flex-col items-center justify-center text-center">
              <span className="w-8 h-8 rounded-lg bg-[#1D63ED] text-white flex items-center justify-center mb-2">
                <Send className="w-4 h-4" />
              </span>
              <p className="text-xs text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">Total envoyé</p>
              <p className="mt-1 text-sm font-mono font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] tabular-nums">
                {formatMoney(wallet?.totalSent || 0, currency)}
              </p>
            </div>

            <div className="rounded-xl bg-emerald-50/80 dark:bg-emerald-950/35 night:bg-[#0B2326] p-4 flex flex-col items-center justify-center text-center">
              <span className="w-8 h-8 rounded-lg bg-[#059669] text-white flex items-center justify-center mb-2">
                <ArrowDownLeft className="w-4 h-4" />
              </span>
              <p className="text-xs text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">Total reçu</p>
              <p className="mt-1 text-sm font-mono font-bold text-emerald-800 dark:text-emerald-300 tabular-nums">
                {formatMoney(wallet?.totalReceived || 0, currency)}
              </p>
            </div>

            <div className="rounded-xl bg-indigo-50/80 dark:bg-indigo-950/35 night:bg-[#141A3A] p-4 flex flex-col items-center justify-center text-center">
              <span className="w-8 h-8 rounded-lg bg-[#6D28D9] text-white flex items-center justify-center mb-2">
                <WalletIcon className="w-4 h-4" />
              </span>
              <p className="text-xs text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">Total dépôts</p>
              <p className="mt-1 text-sm font-mono font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] tabular-nums">
                {formatMoney(wallet?.totalDeposited || 0, currency)}
              </p>
            </div>

            <div className="rounded-xl bg-amber-50/80 dark:bg-amber-950/35 night:bg-[#231B12] p-4 flex flex-col items-center justify-center text-center">
              <span className="w-8 h-8 rounded-lg bg-[#D97706] text-white flex items-center justify-center mb-2">
                <ArrowUpRight className="w-4 h-4" />
              </span>
              <p className="text-xs text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">Total retraits</p>
              <p className="mt-1 text-sm font-mono font-bold text-amber-800 dark:text-amber-300 tabular-nums">
                {formatMoney(wallet?.totalWithdrawn || 0, currency)}
              </p>
            </div>
          </div>

          <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 night:border-[#1E2E4F] flex items-center justify-between text-xs text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
            <span>
              Dettes ouvertes :{' '}
              <span className="font-mono font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] tabular-nums">
                {formatMoney(openDebtsTotal, currency)}
              </span>
            </span>
            <button
              type="button"
              onClick={() => onNavigate('/app/debts')}
              className="font-semibold text-[#1D63ED] dark:text-blue-400 hover:underline cursor-pointer"
            >
              Gérer ({beneficiaries.length} bénéficiaires)
            </button>
          </div>
        </div>

        <div className="lg:col-span-3 bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-2xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-4">
              <h2 className="font-display text-base font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                Notifications
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('/app/notifications')}
                className="text-xs font-semibold text-[#1D63ED] dark:text-blue-400 hover:underline whitespace-nowrap cursor-pointer"
              >
                Voir tout →
              </button>
            </div>

            {notifications.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <Bell className="w-6 h-6 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                  Aucune notification récente.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 night:divide-[#1E2E4F]">
                {notifications.slice(0, 3).map((notif) => (
                  <button
                    key={notif.id}
                    type="button"
                    onClick={() => onNavigate('/app/notifications')}
                    className="w-full py-3 first:pt-0 last:pb-0 flex items-start gap-3 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/60 night:hover:bg-[#101A33] rounded-lg transition-colors cursor-pointer"
                  >
                    <span
                      className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                        notif.category === 'TRANSACTION'
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400'
                          : notif.category === 'KYC'
                            ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400'
                            : 'bg-blue-50 dark:bg-blue-950/50 text-[#1D63ED] dark:text-blue-400'
                      }`}
                    >
                      {notif.category === 'TRANSACTION' ? (
                        <CheckCircle2 className="w-4 h-4" />
                      ) : notif.category === 'KYC' ? (
                        <AlertTriangle className="w-4 h-4" />
                      ) : (
                        <Bell className="w-4 h-4" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] truncate">
                        {notif.title}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] line-clamp-2 mt-0.5">
                        {notif.message}
                      </p>
                      <p className="text-[11px] text-slate-400 dark:text-slate-500 night:text-[#6E84B2] mt-1">
                        {formatRelativeTime(notif.createdAt)}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Row 4: Recent Transactions + My Payment Links + Security Priority Card */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-2xl p-5">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="font-display text-base font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
              Transactions récentes
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('/app/transactions')}
              className="text-xs font-semibold text-[#1D63ED] dark:text-blue-400 hover:underline whitespace-nowrap cursor-pointer"
            >
              Voir tout →
            </button>
          </div>

          {transactions.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-sm text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                Aucune transaction enregistrée pour le moment.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('/app/deposit')}
                className="mt-3 px-4 py-2 text-xs font-semibold bg-[#0B1F3A] dark:bg-[#1D63ED] text-white rounded-lg cursor-pointer"
              >
                Effectuer mon premier dépôt
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 night:divide-[#1E2E4F]">
              {transactions.slice(0, 4).map((tx) => {
                const isCredit =
                  tx.type === 'DEPOSIT' ||
                  tx.type === 'PAYMENT_LINK' ||
                  tx.type === 'REFUND' ||
                  (tx.type === 'TRANSFER' && tx.method?.includes('Réception'));
                return (
                  <button
                    key={tx.id}
                    type="button"
                    onClick={() => onNavigate(`/app/transactions/${tx.id}`)}
                    className="w-full py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-3 text-left hover:bg-slate-50/80 dark:hover:bg-slate-800/60 night:hover:bg-[#101A33] px-1 rounded-lg transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                          isCredit
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400'
                            : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {isCredit ? (
                          <ArrowDownLeft className="w-4 h-4" />
                        ) : (
                          <ArrowUpRight className="w-4 h-4" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <p
                          className={`text-xs font-mono font-bold tabular-nums ${
                            isCredit
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]'
                          }`}
                        >
                          {isCredit ? '+' : '-'}
                          {formatMoney(tx.amount, tx.currency)}
                        </p>
                        <p className="text-xs text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] truncate">
                          <span>{TYPE_LABELS[tx.type] || tx.type}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{tx.recipientName}</span>
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0 space-y-0.5">
                      <StatusText status={tx.status} />
                      <p className="text-[11px] text-slate-400 dark:text-slate-500 night:text-[#6E84B2] tabular-nums">
                        {new Date(tx.createdAt).toLocaleDateString('fr-FR')}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-4 bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-2xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-4">
              <h2 className="font-display text-base font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                Mes liens de paiement
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('/app/payment-links')}
                className="text-xs font-semibold text-[#1D63ED] dark:text-blue-400 hover:underline whitespace-nowrap cursor-pointer"
              >
                Voir tout →
              </button>
            </div>

            {activeLink ? (
              <div className="flex items-center justify-between gap-4 py-2">
                <div className="min-w-0 space-y-1.5">
                  <p className="text-sm font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] truncate">
                    {activeLink.title}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] tabular-nums">
                    <span>
                      {activeLink.amountMode === 'FLEXIBLE'
                        ? `Montant libre (${activeLink.currency})`
                        : formatMoney(activeLink.amount, activeLink.currency)}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span>{new Date(activeLink.createdAt).toLocaleDateString('fr-FR')}</span>
                  </p>
                  <div className="flex items-center gap-3 pt-1">
                    <StatusText status={activeLink.status} />
                    <button
                      type="button"
                      onClick={() => handleCopyPaymentLink(activeLink)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-100 dark:bg-slate-800 night:bg-[#101A33] hover:bg-slate-200 dark:hover:bg-slate-700 text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg transition-colors cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>{copiedLinkId === activeLink.id ? 'Copié !' : 'Partager'}</span>
                    </button>
                  </div>
                </div>

                {qrDataUrl && (
                  <button
                    type="button"
                    onClick={() => onNavigate(`/app/payment-links/${activeLink.id}`)}
                    className="shrink-0 p-1.5 bg-white border border-slate-200 dark:border-slate-700 rounded-xl hover:border-[#1D63ED] transition-colors cursor-pointer"
                    aria-label="Voir le QR code du lien de paiement"
                  >
                    <img
                      src={qrDataUrl}
                      alt={`QR Code ${activeLink.title}`}
                      className="w-20 h-20 object-contain"
                    />
                  </button>
                )}
              </div>
            ) : (
              <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                Aucun lien de paiement créé pour le moment.
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => onNavigate('/app/payment-links')}
            className="mt-4 w-full py-2.5 px-4 text-xs font-bold bg-blue-50 dark:bg-blue-950/50 night:bg-[#101C38] hover:bg-blue-100 dark:hover:bg-blue-950/70 text-[#1D63ED] dark:text-blue-400 rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Créer un nouveau lien</span>
          </button>
        </div>

        <div className="lg:col-span-3 rounded-2xl bg-gradient-to-br from-[#07193C] to-[#0E2F6B] text-white p-5 flex flex-col justify-between text-center">
          <div className="space-y-3 pt-2">
            <div className="w-12 h-12 rounded-2xl bg-white/10 flex items-center justify-center mx-auto">
              {profile?.twoFactorEnabled ? (
                <ShieldCheck className="w-6 h-6 text-emerald-400" />
              ) : (
                <Lock className="w-6 h-6 text-blue-300" />
              )}
            </div>
            <h2 className="font-display text-base font-bold leading-snug text-balance">
              Votre sécurité, notre priorité
            </h2>
            <p className="text-xs text-blue-100/85 leading-relaxed">
              {profile?.twoFactorEnabled
                ? 'La double authentification (2FA) protège activement vos opérations sensibles.'
                : 'Activez la double authentification (2FA) pour protéger vos transferts et retraits.'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('/app/security')}
            className="mt-5 w-full py-2.5 px-4 text-xs font-bold bg-white text-[#0B1F3A] hover:bg-blue-50 rounded-xl transition-colors cursor-pointer"
          >
            {profile?.twoFactorEnabled ? 'Gérer la sécurité' : 'Activer maintenant'}
          </button>
        </div>
      </div>
    </div>
  );
};
