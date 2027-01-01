import React, { useState } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { AlertTriangle, CheckCircle2, Clock, LifeBuoy } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase.ts';
import { StatusText } from '../../components/StatusText.tsx';
import {
  AdminEmptyState,
  AdminFilterBar,
  AdminKpiStrip,
  AdminPageHeader,
  AdminPanelCard,
  type AdminKpiItem,
} from '../../components/admin/AdminUi.tsx';
import type { SupportTicket } from '../../types/brige.ts';

export const AdminSupportPage: React.FC<{ tickets: SupportTicket[] }> = ({ tickets }) => {
  const [replyMap, setReplyMap] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const filtered = tickets.filter((t) => {
    if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
    return `${t.subject} ${t.userName} ${t.userEmail || ''} ${t.category}`
      .toLowerCase()
      .includes(search.toLowerCase());
  });

  const kpis: AdminKpiItem[] = [
    {
      label: 'Total tickets',
      value: tickets.length,
      subtext: 'Demandes clients reçues',
      tone: 'blue',
      icon: LifeBuoy,
    },
    {
      label: 'Tickets résolus',
      value: tickets.filter((t) => t.status === 'RESOLVED' || t.status === 'CLOSED').length,
      subtext: 'Réponses officielles envoyées',
      tone: 'emerald',
      icon: CheckCircle2,
    },
    {
      label: 'Tickets ouverts',
      value: tickets.filter((t) => t.status === 'OPEN').length,
      subtext: 'En attente de prise en charge',
      tone: 'violet',
      icon: Clock,
    },
    {
      label: 'En cours',
      value: tickets.filter((t) => t.status === 'IN_PROGRESS').length,
      subtext: 'Traitement équipe support',
      tone: 'amber',
      icon: AlertTriangle,
    },
  ];

  const handleReply = async (ticket: SupportTicket) => {
    const reply = (replyMap[ticket.id] || '').trim();
    if (!reply) return;
    try {
      await updateDoc(doc(db, 'support_tickets', ticket.id), {
        adminReply: reply,
        status: 'RESOLVED',
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `support_tickets/${ticket.id}`);
    }
  };

  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon={LifeBuoy}
        title="Support Client (Admin)"
        subtitle="Réponse officielle aux demandes utilisateurs et suivi des incidents"
      />

      <AdminKpiStrip items={kpis} />

      <AdminFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher un ticket par sujet, utilisateur ou catégorie..."
        filters={
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
          >
            <option value="ALL">Tous statuts</option>
            <option value="OPEN">Ouverts</option>
            <option value="IN_PROGRESS">En cours</option>
            <option value="RESOLVED">Résolus</option>
            <option value="CLOSED">Fermés</option>
          </select>
        }
      />

      <div className="space-y-4">
        {filtered.length === 0 ? (
          <AdminPanelCard title="File des tickets">
            <AdminEmptyState icon={LifeBuoy} message="Aucun ticket client ne correspond à vos filtres." />
          </AdminPanelCard>
        ) : (
          filtered.map((t) => (
            <div key={t.id} className="bg-white dark:bg-slate-900 night:bg-[#081226] border border-slate-200/90 dark:border-slate-800 night:border-[#1B2F52] rounded-2xl p-5 space-y-3 shadow-xs">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">{t.subject}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                    {t.userName} ({t.userEmail}) · {t.category}
                  </p>
                </div>
                <StatusText status={t.status} />
              </div>
              <p className="text-sm text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] leading-relaxed">{t.message}</p>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  placeholder="Rédiger une réponse officielle..."
                  value={replyMap[t.id] ?? t.adminReply ?? ''}
                  onChange={(e) => setReplyMap({ ...replyMap, [t.id]: e.target.value })}
                  className="flex-1 px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
                />
                <button
                  type="button"
                  onClick={() => handleReply(t)}
                  className="px-4 py-2 text-xs font-bold bg-[#061224] dark:bg-[#1565FF] dark:hover:bg-blue-500 night:bg-[#1565FF] night:hover:bg-blue-500 hover:bg-[#1565FF] text-white rounded-full shadow-[0_6px_16px_rgba(21,101,255,0.22)] transition-colors cursor-pointer whitespace-nowrap"
                >
                  Répondre & Résoudre
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

