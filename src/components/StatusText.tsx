import React from 'react';
import { CheckCircle2, Clock, AlertCircle, XCircle, ShieldAlert } from 'lucide-react';

interface StatusTextProps {
  status: string;
}

const STATUS_MAP: Record<
  string,
  { label: string; tone: string; Icon: React.FC<{ className?: string }> }
> = {
  COMPLETED: {
    label: 'Validé',
    tone: 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/25',
    Icon: CheckCircle2,
  },
  VERIFIED: {
    label: 'Vérifié',
    tone: 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/25',
    Icon: CheckCircle2,
  },
  ACTIVE: {
    label: 'Actif',
    tone: 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/25',
    Icon: CheckCircle2,
  },
  PAID: {
    label: 'Payée',
    tone: 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/25',
    Icon: CheckCircle2,
  },
  RESOLVED: {
    label: 'Résolu',
    tone: 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/25',
    Icon: CheckCircle2,
  },
  PENDING: {
    label: 'En attente',
    tone: 'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/25',
    Icon: Clock,
  },
  PARTIAL: {
    label: 'Partiellement payée',
    tone: 'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/25',
    Icon: Clock,
  },
  IN_PROGRESS: {
    label: 'En cours',
    tone: 'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/25',
    Icon: Clock,
  },
  OPEN: {
    label: 'Ouvert',
    tone: 'bg-[#EBF3FF] text-[#1565FF] border-[#BFDBFE] dark:bg-[#1565FF]/15 dark:text-sky-300 dark:border-sky-400/25',
    Icon: Clock,
  },
  MORE_INFO: {
    label: 'Infos requises',
    tone: 'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/25',
    Icon: AlertCircle,
  },
  FAILED: {
    label: 'Échoué',
    tone: 'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/25',
    Icon: XCircle,
  },
  REJECTED: {
    label: 'Refusé',
    tone: 'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/25',
    Icon: XCircle,
  },
  BLOCKED: {
    label: 'Bloqué',
    tone: 'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/25',
    Icon: ShieldAlert,
  },
  SUSPENDED: {
    label: 'Suspendu',
    tone: 'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/25',
    Icon: ShieldAlert,
  },
  OVERDUE: {
    label: 'En retard',
    tone: 'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/25',
    Icon: AlertCircle,
  },
  CANCELLED: {
    label: 'Annulée',
    tone: 'bg-slate-100 text-slate-600 border-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    Icon: XCircle,
  },
  DISPUTED: {
    label: 'Contestée',
    tone: 'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/25',
    Icon: AlertCircle,
  },
  REFUNDED: {
    label: 'Remboursé',
    tone: 'bg-[#EBF3FF] text-[#1565FF] border-[#BFDBFE] dark:bg-[#1565FF]/15 dark:text-sky-300 dark:border-sky-400/25',
    Icon: CheckCircle2,
  },
  UNVERIFIED: {
    label: 'Non vérifié',
    tone: 'bg-slate-100 text-slate-600 border-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    Icon: AlertCircle,
  },
  DISABLED: {
    label: 'Désactivé',
    tone: 'bg-slate-100 text-slate-600 border-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    Icon: XCircle,
  },
  EXPIRED: {
    label: 'Expiré',
    tone: 'bg-slate-100 text-slate-600 border-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    Icon: Clock,
  },
};

export const StatusText: React.FC<StatusTextProps> = ({ status }) => {
  const entry = STATUS_MAP[status] || {
    label: status,
    tone: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    Icon: AlertCircle,
  };
  const { Icon } = entry;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-semibold whitespace-nowrap ${entry.tone}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{entry.label}</span>
    </span>
  );
};
