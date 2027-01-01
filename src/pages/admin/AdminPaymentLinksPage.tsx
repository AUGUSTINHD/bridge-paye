import React, { useMemo, useState } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import {
  CheckCircle2,
  QrCode,
  Coins,
  Wallet as WalletIcon,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase.ts';
import { formatMoney } from '../../data/catalog.ts';
import { StatusText } from '../../components/StatusText.tsx';
import {
  AdminEmptyState,
  AdminFilterBar,
  AdminKpiStrip,
  AdminPageHeader,
  AdminPanelCard,
  type AdminKpiItem,
} from '../../components/admin/AdminUi.tsx';
import type { PaymentLink } from '../../types/brige.ts';

export const AdminPaymentLinksPage: React.FC<{ paymentLinks: PaymentLink[] }> = ({
  paymentLinks,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const filtered = paymentLinks.filter((l) => {
    if (statusFilter !== 'ALL' && l.status !== statusFilter) return false;
    return `${l.sellerName} ${l.title} ${l.token} ${l.reference}`
      .toLowerCase()
      .includes(search.toLowerCase());
  });

  const totalCollected = paymentLinks.reduce((s, l) => s + l.totalCollected, 0);
  const totalSuccessful = paymentLinks.reduce((s, l) => s + l.successfulPayments, 0);

  const kpis: AdminKpiItem[] = [
    {
      label: 'Liens créés',
      value: paymentLinks.length,
      subtext: 'Checkout & QR marchands',
      tone: 'blue',
      icon: QrCode,
    },
    {
      label: 'Liens actifs',
      value: paymentLinks.filter((l) => l.status === 'ACTIVE').length,
      subtext: 'Prêts à recevoir des paiements',
      tone: 'emerald',
      icon: CheckCircle2,
    },
    {
      label: 'Volume encaissé',
      value: formatMoney(totalCollected, 'XAF'),
      subtext: 'Total collecté via liens',
      tone: 'violet',
      icon: Coins,
    },
    {
      label: 'Paiements réussis',
      value: totalSuccessful,
      subtext: `${paymentLinks.reduce((s, l) => s + l.visits, 0)} visites cumulées`,
      tone: 'amber',
      icon: WalletIcon,
    },
  ];

  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon={QrCode}
        title="Supervision des Payment Links"
        subtitle="Suivi des liens marchands, QR codes publics et conversions"
      />

      <AdminKpiStrip items={kpis} />

      <AdminFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher un vendeur, un produit ou un token..."
        filters={
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
          >
            <option value="ALL">Tous statuts</option>
            <option value="ACTIVE">Actifs</option>
            <option value="COMPLETED">Terminés</option>
            <option value="EXPIRED">Expirés</option>
            <option value="DISABLED">Désactivés</option>
          </select>
        }
      />

      <AdminPanelCard title={`Catalogue Payment Links (${filtered.length})`} noPadding>
        {filtered.length === 0 ? (
          <AdminEmptyState icon={QrCode} message="Aucun lien de paiement trouvé." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/70 night:bg-[#050C1B] border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52] text-xs font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                <tr>
                  <th className="px-4 py-3">Vendeur</th>
                  <th className="px-4 py-3">Produit / Service</th>
                  <th className="px-4 py-3">Token</th>
                  <th className="px-4 py-3 text-right">Montant</th>
                  <th className="px-4 py-3 text-right">Encaissé</th>
                  <th className="px-4 py-3">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] night:divide-[#1B2F52]">
                {filtered.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 night:hover:bg-[#0E1C38]">
                    <td className="px-4 py-3 font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      {l.sellerName}
                    </td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                      {l.title}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                      {l.token}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#061224] dark:text-slate-200 night:text-[#E6EEFF]">
                      {formatMoney(l.amount, l.currency)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 night:text-emerald-400">
                      {formatMoney(l.totalCollected, l.currency)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText status={l.status} />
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

