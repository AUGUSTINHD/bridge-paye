import React from 'react';
import { CheckCircle2, Clock, AlertCircle, XCircle, ShieldAlert } from 'lucide-react';

interface StatusTextProps {
  status: string;
}

const STATUS_MAP: Record<string, { label: string; tone: string; Icon: React.FC<{ className?: string }> }> = {
  COMPLETED: { label: 'Validé', tone: 'text-emerald-700 dark:text-emerald-400', Icon: CheckCircle2 },
  VERIFIED: { label: 'Vérifié', tone: 'text-emerald-700 dark:text-emerald-400', Icon: CheckCircle2 },
  ACTIVE: { label: 'Actif', tone: 'text-emerald-700 dark:text-emerald-400', Icon: CheckCircle2 },
  PAID: { label: 'Payée', tone: 'text-emerald-700 dark:text-emerald-400', Icon: CheckCircle2 },
  RESOLVED: { label: 'Résolu', tone: 'text-emerald-700 dark:text-emerald-400', Icon: CheckCircle2 },
  PENDING: { label: 'En attente', tone: 'text-amber-700 dark:text-amber-400', Icon: Clock },
  PARTIAL: { label: 'Partiellement payée', tone: 'text-amber-700 dark:text-amber-400', Icon: Clock },
  IN_PROGRESS: { label: 'En cours', tone: 'text-amber-700 dark:text-amber-400', Icon: Clock },
  OPEN: { label: 'Ouvert', tone: 'text-blue-700 dark:text-blue-400', Icon: Clock },
  MORE_INFO: { label: 'Infos requises', tone: 'text-amber-700 dark:text-amber-400', Icon: AlertCircle },
  FAILED: { label: 'Échoué', tone: 'text-red-700 dark:text-red-400', Icon: XCircle },
  REJECTED: { label: 'Refusé', tone: 'text-red-700 dark:text-red-400', Icon: XCircle },
  BLOCKED: { label: 'Bloqué', tone: 'text-red-700 dark:text-red-400', Icon: ShieldAlert },
  SUSPENDED: { label: 'Suspendu', tone: 'text-red-700 dark:text-red-400', Icon: ShieldAlert },
  OVERDUE: { label: 'En retard', tone: 'text-red-700 dark:text-red-400', Icon: AlertCircle },
  CANCELLED: { label: 'Annulée', tone: 'text-slate-600 dark:text-slate-400', Icon: XCircle },
  DISPUTED: { label: 'Contestée', tone: 'text-amber-700 dark:text-amber-400', Icon: AlertCircle },
  REFUNDED: { label: 'Remboursé', tone: 'text-blue-700 dark:text-blue-400', Icon: CheckCircle2 },
  UNVERIFIED: { label: 'Non vérifié', tone: 'text-slate-600 dark:text-slate-400', Icon: AlertCircle },
  DISABLED: { label: 'Désactivé', tone: 'text-slate-600 dark:text-slate-400', Icon: XCircle },
  EXPIRED: { label: 'Expiré', tone: 'text-slate-600 dark:text-slate-400', Icon: Clock },
};

export const StatusText: React.FC<StatusTextProps> = ({ status }) => {
  const entry = STATUS_MAP[status] || {
    label: status,
    tone: 'text-slate-700 dark:text-slate-300',
    Icon: AlertCircle,
  };
  const { Icon } = entry;

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${entry.tone}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{entry.label}</span>
    </span>
  );
};
