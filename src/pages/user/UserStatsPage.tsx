import React, { useMemo } from "react";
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
} from "chart.js";
import { Doughnut, Line } from "react-chartjs-2";
import { ArrowDownLeft, ArrowUpRight, BarChart3, Send, Wallet } from "lucide-react";
import { formatMoney } from "../../data/catalog.ts";
import { useAuth } from "../../context/AuthContext.tsx";
import { useTheme } from "../../context/ThemeContext.tsx";
import {
  DashboardKpiStrip,
  DashboardPageHeader,
  DashboardPanelCard,
} from "../../components/DashboardUi.tsx";
import type { TransactionRecord } from "../../types/brige.ts";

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
                    backgroundColor: ['#1565FF', '#10B981', '#F59E0B', '#0EA5E9'],
                    borderWidth: 2,
                    borderColor: theme === 'night' ? '#081226' : theme === 'dark' ? '#0F172A' : '#FFFFFF',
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
                    borderColor: '#1565FF',
                    backgroundColor: 'rgba(21, 101, 255, 0.14)',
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

