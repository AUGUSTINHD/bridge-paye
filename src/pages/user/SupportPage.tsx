import React, { useMemo, useState } from "react";
import { doc, setDoc } from "firebase/firestore";
import { CheckCircle2, Clock, LifeBuoy, MessageSquare, Send } from "lucide-react";
import { notifyTelegramEvent } from "../../lib/telegram.ts";
import { db, handleFirestoreError, OperationType } from "../../lib/firebase.ts";
import { useAuth } from "../../context/AuthContext.tsx";
import { StatusText } from "../../components/StatusText.tsx";
import {
  DashboardEmptyState,
  DashboardFilterBar,
  DashboardKpiStrip,
  DashboardPageHeader,
  DashboardPanelCard,
} from "../../components/DashboardUi.tsx";
import type { SupportTicket } from "../../types/brige.ts";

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
                className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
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
                className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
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
              className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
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
              className="px-5 py-2.5 text-xs font-bold bg-[#1565FF] text-white rounded-full shadow-[0_6px_16px_rgba(21,101,255,0.22)] hover:bg-[#061224] dark:hover:bg-blue-500 night:hover:bg-blue-500 cursor-pointer shrink-0"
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
            className="px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-slate-50 dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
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
          <div className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] night:divide-[#1B2F52]">
            {filtered.map((t) => (
              <div key={t.id} className="p-5 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                    {t.subject} <span className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">· {t.category}</span>
                  </h3>
                  <StatusText status={t.status} />
                </div>
                <p className="text-sm text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">{t.message}</p>
                {t.adminReply && (
                  <div className="mt-2 p-3.5 bg-slate-50 dark:bg-slate-800/70 night:bg-[#050C1B] border border-slate-200/80 dark:border-slate-700 night:border-[#1E3354] rounded-xl text-xs text-slate-700 dark:text-slate-200 night:text-[#B4C4E4]">
                    <span className="font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">Réponse Support BRIDGE :</span> {t.adminReply}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </DashboardPanelCard>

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
    </div>
  );
};

