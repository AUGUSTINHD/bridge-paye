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
    QRCode.toDataURL(shareUrl, { width: 140, margin: 1, color: { dark: '#061224', light: '#FFFFFF' } })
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

    const bucketsCount = 6;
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
          borderColor: isDarkOrNight ? '#38BDF8' : '#1565FF',
          borderWidth: 2.5,
          tension: 0.4,
          fill: true,
          pointRadius: 4,
          pointHoverRadius: 6,
          pointBackgroundColor: isDarkOrNight ? '#38BDF8' : '#1565FF',
          pointBorderColor: theme === 'night' ? '#081226' : isDarkOrNight ? '#0D1A30' : '#FFFFFF',
          pointBorderWidth: 2,
          backgroundColor: (context: ScriptableContext<'line'>) => {
            const chart = context.chart;
            const { ctx, chartArea } = chart;
            if (!chartArea) return 'rgba(21, 101, 255, 0.14)';
            const gradient = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
            gradient.addColorStop(0, isDarkOrNight ? 'rgba(56, 189, 248, 0.34)' : 'rgba(21, 101, 255, 0.26)');
            gradient.addColorStop(1, 'rgba(21, 101, 255, 0.01)');
            return gradient;
          },
        },
      ],
    }),
    [chartSeries, currency, isDarkOrNight, theme],
  );

  const cardSurface =
    'bg-white dark:bg-[#0D1A30] night:bg-[#081226] border border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] rounded-[24px] shadow-[0_8px_28px_rgba(6,18,36,0.04)] dark:shadow-none';

  return (
    <div className="space-y-6">
      {/* Row 1: Executive Greeting Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EEF4FF] dark:bg-[#1565FF]/15 text-[11px] font-semibold text-[#1565FF] dark:text-sky-400">
            Espace personnel BRIDGE
          </span>
          <h1 className="mt-2 font-display text-2xl sm:text-[1.85rem] font-bold tracking-tight text-[#061224] dark:text-slate-50 night:text-[#E8F0FF]">
            Bonjour, {profile?.firstName || 'Client'}
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
            Transférez, encaissez et pilotez votre solde en toute sérénité.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('/app/send-money')}
          className="inline-flex items-center justify-center gap-2 px-5 py-3 text-xs sm:text-sm font-semibold bg-[#1565FF] hover:bg-[#0D4FD6] text-white rounded-full transition-all whitespace-nowrap shrink-0 cursor-pointer shadow-[0_10px_24px_rgba(21,101,255,0.28)]"
        >
          <span>Effectuer une opération</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      {/* Focal Midnight Navy Balance Vault + 4 Quick Action Bento Cards */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <div className="xl:col-span-5 relative overflow-hidden rounded-[28px] bg-gradient-to-br from-[#050E1E] via-[#091E3F] to-[#0E316A] text-white p-6 sm:p-7 flex flex-col justify-between shadow-[0_22px_50px_rgba(6,18,36,0.22)] dark:shadow-none border border-white/10">
          <div className="pointer-events-none absolute -top-20 -right-16 w-56 h-56 rounded-full bg-[#1565FF]/35 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-20 -left-16 w-48 h-48 rounded-full bg-[#0EA5E9]/25 blur-3xl" />

          <div className="relative">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-blue-200/80">
                  Solde disponible
                </span>
                <button
                  type="button"
                  onClick={() => setShowBalance((prev) => !prev)}
                  className="p-1.5 text-blue-100/80 hover:text-white rounded-full hover:bg-white/10 transition-colors cursor-pointer"
                  aria-label={showBalance ? 'Masquer le solde' : 'Afficher le solde'}
                >
                  {showBalance ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                </button>
              </div>
              <div className="w-10 h-10 rounded-2xl bg-white/10 border border-white/15 backdrop-blur-md flex items-center justify-center shrink-0">
                <WalletIcon className="w-5 h-5 text-[#38BDF8]" />
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-baseline gap-2.5">
              <p className="font-display text-3xl sm:text-[2.2rem] font-extrabold tracking-tight tabular-nums leading-none">
                {showBalance ? formatMoney(wallet?.availableBalance || 0, currency) : '••••••••'}
              </p>
              {openDebtsTotal > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigate('/app/debts')}
                  title="Dette active déduite automatiquement au prochain dépôt"
                  className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-rose-600 text-white text-[11px] font-mono font-semibold tabular-nums hover:bg-rose-700 transition-colors cursor-pointer"
                >
                  Dette : -{showBalance ? formatMoney(openDebtsTotal, currency) : '••••'}
                </button>
              )}
            </div>

            <p className="mt-3 text-xs text-blue-100/80 tabular-nums">
              {(wallet?.pendingBalance || 0) > 0
                ? `En attente : ${formatMoney(wallet?.pendingBalance || 0, currency)}`
                : `Bloqué : ${formatMoney(wallet?.blockedBalance || 0, currency)} · Code : ${payCode || 'BRIDGE'}`}
            </p>

            {(profile?.balanceFrozen || profile?.withdrawalsDisabled || systemSettings?.withdrawalsGloballyBlocked) && (
              <div className="mt-3 rounded-[14px] bg-rose-950/60 border border-rose-400/40 px-3.5 py-2 text-[11px] font-medium text-rose-100">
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
                className={`mt-3 w-full text-left rounded-[14px] px-3.5 py-2.5 text-[11px] font-medium border transition-colors cursor-pointer ${
                  kycWithdrawStatus.limitReached
                    ? 'bg-rose-950/60 border-rose-400/40 text-rose-100 hover:bg-rose-950/80'
                    : 'bg-white/10 border-white/15 text-blue-100 hover:bg-white/15'
                }`}
              >
                {kycWithdrawStatus.limitReached
                  ? 'Quota atteint (2/2 retraits sans KYC) — Vérifier KYC →'
                  : `KYC non confirmé : ${kycWithdrawStatus.used}/2 retrait(s) utilisé(s) · ${kycWithdrawStatus.remaining} restant(s)`}
              </button>
            )}
          </div>

          <div className="relative mt-6 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => onNavigate('/app/deposit')}
              className="py-3 px-4 text-xs sm:text-sm font-bold bg-white text-[#061224] hover:bg-[#EEF4FF] rounded-full transition-colors whitespace-nowrap cursor-pointer shadow-sm"
            >
              Déposer
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/app/wallet')}
              className="py-3 px-4 text-xs sm:text-sm font-semibold bg-white/12 hover:bg-white/20 text-white border border-white/20 rounded-full transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <span>Voir détails</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 4 Refined Quick Action Cards */}
        <div className="xl:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button
            type="button"
            onClick={() => onNavigate('/app/send-money')}
            className={`group ${cardSurface} hover:border-[#1565FF]/50 hover:-translate-y-0.5 p-5 flex items-center justify-between gap-4 text-left transition-all cursor-pointer`}
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <span className="w-12 h-12 rounded-[16px] bg-[#EEF4FF] dark:bg-[#1565FF]/15 text-[#1565FF] dark:text-sky-400 flex items-center justify-center shrink-0">
                <Send className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <p className="font-display text-sm font-bold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]">
                  Envoyer de l’argent
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                  Transfert P2P, QR ou Mobile Money
                </p>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-[#1565FF] group-hover:translate-x-0.5 transition-all shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('/app/receive')}
            className={`group ${cardSurface} hover:border-emerald-500/50 hover:-translate-y-0.5 p-5 flex items-center justify-between gap-4 text-left transition-all cursor-pointer`}
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <span className="w-12 h-12 rounded-[16px] bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <ArrowDownLeft className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <p className="font-display text-sm font-bold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]">
                  Recevoir de l’argent
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                  QR Code BRIDGE, PayCode et encaissements
                </p>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-emerald-600 group-hover:translate-x-0.5 transition-all shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('/app/withdraw')}
            className={`group ${cardSurface} hover:border-amber-500/50 hover:-translate-y-0.5 p-5 flex items-center justify-between gap-4 text-left transition-all cursor-pointer`}
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <span className="w-12 h-12 rounded-[16px] bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <ArrowUpRight className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <p className="font-display text-sm font-bold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]">
                  Retirer de l’argent
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                  Décaissement Mobile Money ou banque
                </p>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-amber-600 group-hover:translate-x-0.5 transition-all shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('/app/payment-links/new')}
            className={`group ${cardSurface} hover:border-[#0EA5E9]/50 hover:-translate-y-0.5 p-5 flex items-center justify-between gap-4 text-left transition-all cursor-pointer`}
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <span className="w-12 h-12 rounded-[16px] bg-sky-50 dark:bg-sky-950/50 text-[#0284C7] dark:text-sky-400 flex items-center justify-center shrink-0">
                <Link2 className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <p className="font-display text-sm font-bold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]">
                  Créer un lien de paiement
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                  Lien public sécurisé et QR Code
                </p>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-[#0284C7] group-hover:translate-x-0.5 transition-all shrink-0" />
          </button>
        </div>
      </div>

      {/* Row 2: Activity Chart + Quick Stats + Notifications */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className={`lg:col-span-5 ${cardSurface} p-6 flex flex-col justify-between`}>
          <div className="flex items-center justify-between gap-2 mb-5">
            <h2 className="font-display text-sm sm:text-base font-bold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]">
              Graphique de vos activités
            </h2>
            <div className="flex items-center gap-1 bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] border border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] p-1 rounded-full">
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
                  className={`px-3 py-1 text-xs font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                    activityRange === tab.id
                      ? 'bg-[#1565FF] text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] hover:text-[#061224] dark:hover:text-slate-200'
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
                    backgroundColor: '#061224',
                    padding: 10,
                    cornerRadius: 12,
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
                      color: isDarkOrNight ? 'rgba(148, 163, 184, 0.12)' : 'rgba(148, 163, 184, 0.15)',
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

        <div className={`lg:col-span-4 ${cardSurface} p-6 flex flex-col justify-between`}>
          <div className="flex items-center justify-between gap-2 mb-5">
            <h2 className="font-display text-sm sm:text-base font-bold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]">
              Statistiques rapides
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('/app/stats')}
              className="text-xs font-semibold text-[#1565FF] dark:text-sky-400 hover:underline whitespace-nowrap cursor-pointer"
            >
              Détails →
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 flex-1">
            <div className="rounded-[18px] bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] border border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] p-4 flex flex-col justify-between">
              <span className="w-9 h-9 rounded-xl bg-[#EEF4FF] dark:bg-[#1565FF]/15 text-[#1565FF] dark:text-sky-400 flex items-center justify-center">
                <Send className="w-4 h-4" />
              </span>
              <div className="mt-3">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                  Total envoyé
                </p>
                <p className="mt-0.5 font-display text-sm font-bold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] tabular-nums">
                  {formatMoney(wallet?.totalSent || 0, currency)}
                </p>
              </div>
            </div>

            <div className="rounded-[18px] bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] border border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] p-4 flex flex-col justify-between">
              <span className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <ArrowDownLeft className="w-4 h-4" />
              </span>
              <div className="mt-3">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                  Total reçu
                </p>
                <p className="mt-0.5 font-display text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {formatMoney(wallet?.totalReceived || 0, currency)}
                </p>
              </div>
            </div>

            <div className="rounded-[18px] bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] border border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] p-4 flex flex-col justify-between">
              <span className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/50 text-[#0284C7] dark:text-sky-400 flex items-center justify-center">
                <WalletIcon className="w-4 h-4" />
              </span>
              <div className="mt-3">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                  Total dépôts
                </p>
                <p className="mt-0.5 font-display text-sm font-bold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] tabular-nums">
                  {formatMoney(wallet?.totalDeposited || 0, currency)}
                </p>
              </div>
            </div>

            <div className="rounded-[18px] bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] border border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] p-4 flex flex-col justify-between">
              <span className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                <ArrowUpRight className="w-4 h-4" />
              </span>
              <div className="mt-3">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                  Total retraits
                </p>
                <p className="mt-0.5 font-display text-sm font-bold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] tabular-nums">
                  {formatMoney(wallet?.totalWithdrawn || 0, currency)}
                </p>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-3.5 border-t border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
            <span>
              Dettes ouvertes :{' '}
              <span className="font-mono font-bold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] tabular-nums">
                {formatMoney(openDebtsTotal, currency)}
              </span>
            </span>
            <button
              type="button"
              onClick={() => onNavigate('/app/debts')}
              className="font-semibold text-[#1565FF] dark:text-sky-400 hover:underline cursor-pointer"
            >
              Gérer ({beneficiaries.length})
            </button>
          </div>
        </div>

        <div className={`lg:col-span-3 ${cardSurface} p-6 flex flex-col justify-between`}>
          <div>
            <div className="flex items-center justify-between gap-2 mb-5">
              <h2 className="font-display text-sm sm:text-base font-bold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]">
                Notifications
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('/app/notifications')}
                className="text-xs font-semibold text-[#1565FF] dark:text-sky-400 hover:underline whitespace-nowrap cursor-pointer"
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
              <div className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] night:divide-[#152647]">
                {notifications.slice(0, 3).map((notif) => (
                  <button
                    key={notif.id}
                    type="button"
                    onClick={() => onNavigate('/app/notifications')}
                    className="w-full py-3 first:pt-0 last:pb-0 flex items-start gap-3 text-left hover:bg-[#F4F7FB] dark:hover:bg-[#132544] night:hover:bg-[#0E1C38] rounded-[12px] transition-colors cursor-pointer"
                  >
                    <span
                      className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                        notif.category === 'TRANSACTION'
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400'
                          : notif.category === 'KYC'
                            ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400'
                            : 'bg-[#EEF4FF] dark:bg-[#1565FF]/15 text-[#1565FF] dark:text-sky-400'
                      }`}
                    >
                      {notif.category === 'TRANSACTION' ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : notif.category === 'KYC' ? (
                        <AlertTriangle className="w-3.5 h-3.5" />
                      ) : (
                        <Bell className="w-3.5 h-3.5" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] truncate">
                        {notif.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#9CB0D6] line-clamp-2 mt-0.5">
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

      {/* Row 3: Recent Transactions + My Payment Links + Account Security */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className={`lg:col-span-5 ${cardSurface} p-6`}>
          <div className="flex items-center justify-between gap-2 mb-5">
            <h2 className="font-display text-sm sm:text-base font-bold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]">
              Transactions récentes
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('/app/transactions')}
              className="text-xs font-semibold text-[#1565FF] dark:text-sky-400 hover:underline whitespace-nowrap cursor-pointer"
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
                className="mt-4 px-5 py-2.5 text-xs font-semibold bg-[#1565FF] hover:bg-[#0D4FD6] text-white rounded-full transition-colors cursor-pointer"
              >
                Effectuer mon premier dépôt
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] night:divide-[#152647]">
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
                    className="w-full py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-3 text-left hover:bg-[#F4F7FB] dark:hover:bg-[#132544] night:hover:bg-[#0E1C38] px-2.5 -mx-2.5 rounded-[14px] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-10 h-10 rounded-[14px] flex items-center justify-center shrink-0 ${
                          isCredit
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400'
                            : 'bg-[#F4F7FB] dark:bg-[#132544] night:bg-[#0E1C38] text-[#061224] dark:text-slate-300'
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
                              : 'text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]'
                          }`}
                        >
                          {isCredit ? '+' : '-'}
                          {formatMoney(tx.amount, tx.currency)}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#9CB0D6] truncate">
                          <span>{TYPE_LABELS[tx.type] || tx.type}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{tx.recipientName}</span>
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0 space-y-1">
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

        <div className={`lg:col-span-4 ${cardSurface} p-6 flex flex-col justify-between`}>
          <div>
            <div className="flex items-center justify-between gap-2 mb-5">
              <h2 className="font-display text-sm sm:text-base font-bold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]">
                Mes liens de paiement
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('/app/payment-links')}
                className="text-xs font-semibold text-[#1565FF] dark:text-sky-400 hover:underline whitespace-nowrap cursor-pointer"
              >
                Voir tout →
              </button>
            </div>

            {activeLink ? (
              <div className="flex items-center justify-between gap-4 py-1">
                <div className="min-w-0 space-y-1.5">
                  <p className="text-sm font-bold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] truncate">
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
                  <div className="flex items-center gap-2.5 pt-1">
                    <StatusText status={activeLink.status} />
                    <button
                      type="button"
                      onClick={() => handleCopyPaymentLink(activeLink)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] border border-[#DCE5F4] dark:border-[#1E3354] hover:border-[#1565FF]/50 text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] rounded-full transition-colors cursor-pointer"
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
                    className="shrink-0 p-2 bg-white border border-[#E2E9F5] dark:border-[#1B2F52] rounded-[16px] hover:border-[#1565FF] transition-colors cursor-pointer shadow-xs"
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
            onClick={() => onNavigate('/app/payment-links/new')}
            className="mt-5 w-full py-3 px-4 text-xs font-bold bg-[#EEF4FF] dark:bg-[#1565FF]/15 night:bg-[#102247] hover:bg-[#DCE9FF] dark:hover:bg-[#1565FF]/25 text-[#1565FF] dark:text-sky-400 rounded-full inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Créer un nouveau lien</span>
          </button>
        </div>

        <div className={`lg:col-span-3 ${cardSurface} p-6 flex flex-col justify-between`}>
          <div className="space-y-3">
            <div
              className={`w-12 h-12 rounded-[16px] flex items-center justify-center ${
                profile?.twoFactorEnabled
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400'
                  : 'bg-[#EEF4FF] dark:bg-[#1565FF]/15 text-[#1565FF] dark:text-sky-400'
              }`}
            >
              {profile?.twoFactorEnabled ? (
                <ShieldCheck className="w-5 h-5" />
              ) : (
                <Lock className="w-5 h-5" />
              )}
            </div>
            <h2 className="font-display text-sm sm:text-base font-bold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] leading-snug">
              Sécurité du compte
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] leading-relaxed">
              {profile?.twoFactorEnabled
                ? 'La double authentification (2FA) protège activement vos opérations sensibles.'
                : 'Activez la double authentification (2FA) pour protéger vos transferts et retraits.'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('/app/security')}
            className="mt-5 w-full py-3 px-4 text-xs font-semibold border border-[#DCE5F4] dark:border-[#1E3354] night:border-[#1A2D50] bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] hover:border-[#1565FF]/50 text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] rounded-full transition-colors cursor-pointer"
          >
            {profile?.twoFactorEnabled ? 'Gérer la sécurité' : 'Activer maintenant'}
          </button>
        </div>
      </div>
    </div>
  );
};
