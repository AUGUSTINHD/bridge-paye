import React, { useState } from 'react';
import { Clock, Lock, ScrollText, ShieldCheck, UserCog } from 'lucide-react';
import {
  AdminEmptyState,
  AdminFilterBar,
  AdminKpiStrip,
  AdminPageHeader,
  AdminPanelCard,
  type AdminKpiItem,
} from '../../components/admin/AdminUi.tsx';
import type { AuditLog } from '../../types/brige.ts';

export const AdminAuditLogsPage: React.FC<{ logs: AuditLog[] }> = ({ logs }) => {
  const [search, setSearch] = useState('');

  const filtered = logs.filter((l) =>
    `${l.actorEmail} ${l.actorRole} ${l.action} ${l.targetType} ${l.targetId} ${l.reason || ''}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  );

  const kpis: AdminKpiItem[] = [
    {
      label: 'Événements tracés',
      value: logs.length,
      subtext: 'Journal immuable Firestore',
      tone: 'blue',
      icon: ScrollText,
    },
    {
      label: 'Acteurs distincts',
      value: new Set(logs.map((l) => l.actorEmail)).size,
      subtext: 'Opérateurs ayant agi',
      tone: 'emerald',
      icon: UserCog,
    },
    {
      label: 'Types d’actions',
      value: new Set(logs.map((l) => l.action)).size,
      subtext: 'KYC, Statuts, Dettes, Catalogue',
      tone: 'violet',
      icon: ShieldCheck,
    },
    {
      label: 'Intégrité journal',
      value: '100%',
      subtext: 'Modification & suppression bloquées',
      tone: 'amber',
      icon: Lock,
    },
  ];

  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon={ScrollText}
        title="Journal d’audit immuable"
        subtitle="Traçabilité intégrale : acteur, action, valeur précédente, nouvelle valeur et horodatage"
      />

      <AdminKpiStrip items={kpis} />

      <AdminFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher par opérateur, action, cible ou motif..."
      />

      <AdminPanelCard title={`Entrées d’audit (${filtered.length})`} noPadding>
        {filtered.length === 0 ? (
          <AdminEmptyState icon={ScrollText} message="Aucune trace d’audit trouvée." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/70 night:bg-[#050C1B] border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52] text-xs font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                <tr>
                  <th className="px-4 py-3">Qui</th>
                  <th className="px-4 py-3">Quoi</th>
                  <th className="px-4 py-3">Cible</th>
                  <th className="px-4 py-3">Ancienne → Nouvelle valeur</th>
                  <th className="px-4 py-3">Motif</th>
                  <th className="px-4 py-3">Quand</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] night:divide-[#1B2F52]">
                {filtered.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/60 night:hover:bg-[#0E1C38]">
                    <td className="px-4 py-3 text-xs">
                      <p className="font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">{l.actorEmail}</p>
                      <p className="font-mono text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">{l.actorRole}</p>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-bold text-[#1565FF] dark:text-blue-400 night:text-blue-400">{l.action}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                      {l.targetType}:{l.targetId}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                      {l.oldValue || '—'} → {l.newValue || '—'}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400 night:text-[#8DA2CB]">{l.reason || '—'}</td>
                    <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] tabular-nums whitespace-nowrap">
                      {new Date(l.createdAt).toLocaleString('fr-FR')}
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

