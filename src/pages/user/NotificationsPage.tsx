import React, { useMemo, useState } from "react";
import { doc, updateDoc } from "firebase/firestore";
import { Bell, CheckCircle2, Clock, ShieldCheck, Wallet } from "lucide-react";
import { db, handleFirestoreError, OperationType } from "../../lib/firebase.ts";
import {
  DashboardEmptyState,
  DashboardFilterBar,
  DashboardKpiStrip,
  DashboardPageHeader,
  DashboardPanelCard,
} from "../../components/DashboardUi.tsx";
import type { AppNotification } from "../../types/brige.ts";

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
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold bg-[#1565FF] text-white rounded-full shadow-[0_8px_20px_rgba(21,101,255,0.24)] hover:bg-[#0D4FD6] transition-colors cursor-pointer"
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
              className="px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-slate-50 dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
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
                  ? 'bg-[#1565FF] text-white border-[#1565FF]'
                  : 'bg-slate-50 dark:bg-slate-950 night:bg-[#050C1B] text-slate-700 dark:text-slate-200 night:text-[#E6EEFF] border-slate-200 dark:border-slate-700 night:border-[#1E3354]'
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
          <div className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] night:divide-[#1B2F52]">
            {filtered.map((n) => (
              <div
                key={n.id}
                className={`p-5 flex items-start justify-between gap-4 transition-colors ${
                  n.read
                    ? 'bg-white dark:bg-slate-900 night:bg-[#081226]'
                    : 'bg-blue-50/35 dark:bg-blue-950/35 night:bg-blue-950/40'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-mono text-[#1565FF] dark:text-blue-400 night:text-blue-400 font-semibold">
                    {n.category} · {new Date(n.createdAt).toLocaleString('fr-FR')}
                  </p>
                  <h3 className="mt-1 font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">{n.title}</h3>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">{n.message}</p>
                </div>
                {!n.read && (
                  <button
                    type="button"
                    onClick={() => markRead(n.id)}
                    className="px-3 py-1.5 text-xs font-semibold text-[#1565FF] dark:text-blue-300 night:text-blue-300 bg-blue-50 dark:bg-blue-950/60 night:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 rounded-lg shrink-0 cursor-pointer"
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

