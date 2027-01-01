import React, { useState } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { AlertTriangle, CheckCircle2, Clock, ShieldAlert, ShieldCheck } from 'lucide-react';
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
import type { RiskAlert } from '../../types/brige.ts';

export const AdminSecurityCenterPage: React.FC<{ alerts: RiskAlert[] }> = ({ alerts }) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const filtered = alerts.filter((a) => {
    if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
    return `${a.ruleTriggered} ${a.details} ${a.userName || ''} ${a.userId}`
      .toLowerCase()
      .includes(search.toLowerCase());
  });

  const kpis: AdminKpiItem[] = [
    {
      label: 'Total alertes',
      value: alerts.length,
      subtext: 'Détections moteur antifraude',
      tone: 'blue',
      icon: ShieldAlert,
    },
    {
      label: 'Alertes résolues',
      value: alerts.filter((a) => a.status === 'RESOLVED').length,
      subtext: 'Clôturées après vérification',
      tone: 'emerald',
      icon: ShieldCheck,
    },
    {
      label: 'Alertes ouvertes',
      value: alerts.filter((a) => a.status === 'OPEN' || a.status === 'INVESTIGATING').length,
      subtext: 'Action immédiate requise',
      tone: 'violet',
      icon: Clock,
    },
    {
      label: 'Critiques / Élevées',
      value: alerts.filter((a) => a.severity === 'CRITICAL' || a.severity === 'HIGH').length,
      subtext: 'Score de risque élevé',
      tone: 'amber',
      icon: AlertTriangle,
    },
  ];

  const resolveAlert = async (alert: RiskAlert, status: 'RESOLVED' | 'DISMISSED') => {
    try {
      await updateDoc(doc(db, 'risk_alerts', alert.id), { status });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `risk_alerts/${alert.id}`);
    }
  };

  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon={ShieldAlert}
        title="Centre de sécurité & Alertes"
        subtitle="Supervision antifraude, scoring des risques et traitement des alertes"
      />

      <AdminKpiStrip items={kpis} />

      <AdminFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher une règle déclenchée ou un utilisateur..."
        filters={
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
          >
            <option value="ALL">Tous statuts</option>
            <option value="OPEN">Ouvertes</option>
            <option value="INVESTIGATING">En investigation</option>
            <option value="RESOLVED">Résolues</option>
            <option value="DISMISSED">Ignorées</option>
          </select>
        }
      />

      <AdminPanelCard title={`Alertes de sécurité (${filtered.length})`} noPadding>
        {filtered.length === 0 ? (
          <AdminEmptyState
            icon={ShieldCheck}
            message="Aucune alerte de sécurité critique active pour vos filtres."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/70 night:bg-[#050C1B] border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52] text-xs font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                <tr>
                  <th className="px-4 py-3">Règle déclenchée</th>
                  <th className="px-4 py-3">Utilisateur</th>
                  <th className="px-4 py-3 text-right">Score</th>
                  <th className="px-4 py-3">Statut</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] night:divide-[#1B2F52]">
                {filtered.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 night:hover:bg-[#0E1C38]">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                        {a.ruleTriggered}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                        {a.details}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                      {a.userName || a.userId}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      {a.riskScore}/100
                    </td>
                    <td className="px-4 py-3">
                      <StatusText status={a.status} />
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => resolveAlert(a, 'RESOLVED')}
                        className="px-2.5 py-1.5 text-xs font-semibold bg-emerald-700 hover:bg-emerald-600 text-white rounded-lg cursor-pointer"
                      >
                        Résoudre
                      </button>
                      <button
                        type="button"
                        onClick={() => resolveAlert(a, 'DISMISSED')}
                        className="px-2.5 py-1.5 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#1E3354] text-[#061224] dark:text-slate-200 night:text-[#E6EEFF] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 night:hover:bg-[#0E1C38] cursor-pointer"
                      >
                        Ignorer
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </AdminPanelCard>
    </div>
  );
};

