import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  Clock,
  Copy,
  Lock,
  Plus,
  QrCode,
  ScanLine,
  Send,
  Wallet,
} from 'lucide-react';
import { formatMoney } from '../../data/catalog.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { buildUserQrPayload, generatePayCode } from '../../lib/p2p.ts';
import { QrCodeCanvas } from '../../components/QrCodeCanvas.tsx';
import {
  DashboardEmptyState,
  DashboardFilterBar,
  DashboardKpiStrip,
  DashboardPageHeader,
  DashboardPanelCard,
} from '../../components/DashboardUi.tsx';
import type { DebtRecord, LedgerEntry } from '../../types/brige.ts';

interface WalletPageProps {
  ledgerEntries: LedgerEntry[];
  debts?: DebtRecord[];
  onNavigate: (path: string) => void;
}

export const WalletPage: React.FC<WalletPageProps> = ({
  ledgerEntries,
  debts = [],
  onNavigate,
}) => {
  const { profile, wallet } = useAuth();
  const currency = wallet?.primaryCurrency || 'XAF';
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'CREDIT' | 'DEBIT'>('ALL');
  const [bucketFilter, setBucketFilter] = useState<'ALL' | 'AVAILABLE' | 'PENDING' | 'BLOCKED'>('ALL');
  const [copiedCode, setCopiedCode] = useState(false);

  const payCode = profile?.payCode || (profile?.uid ? generatePayCode(profile.uid) : '');
  const qrPayload = profile?.uid ? buildUserQrPayload(profile.uid, payCode) : '';

  const openDebtsTotal = useMemo(
    () =>
      debts
        .filter((d) => ['PENDING', 'PARTIAL', 'OVERDUE'].includes(d.status) && d.remainingAmount > 0)
        .reduce((sum, d) => sum + d.remainingAmount, 0),
    [debts],
  );

  const stats = useMemo(() => {
    const credits = ledgerEntries.filter((e) => e.entryType === 'CREDIT').length;
    const debits = ledgerEntries.filter((e) => e.entryType === 'DEBIT').length;
    return { credits, debits };
  }, [ledgerEntries]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ledgerEntries.filter((e) => {
      if (typeFilter !== 'ALL' && e.entryType !== typeFilter) return false;
      if (bucketFilter !== 'ALL' && e.accountBucket !== bucketFilter) return false;
      if (q && !`${e.reference} ${e.description} ${e.accountBucket}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [ledgerEntries, search, typeFilter, bucketFilter]);

  const handleCopyPayCode = async () => {
    if (!payCode) return;
    try {
      await navigator.clipboard.writeText(payCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="space-y-5">
      <DashboardPageHeader
        icon={Wallet}
        title="Portefeuille & Grand Livre"
        subtitle="Soldes en temps réel, QR Code BRIDGE personnel et écritures comptables immuables."
        actions={
          <>
            <button
              type="button"
              onClick={() => onNavigate('/app/deposit')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold bg-[#1D63ED] text-white rounded-[12px] hover:bg-[#1752C9] transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Déposer des fonds</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/app/send-money?scan=1')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold bg-[#0B1F3A] dark:bg-slate-800 night:bg-[#101A33] text-white rounded-[12px] hover:bg-[#1D63ED] border border-transparent dark:border-slate-700 night:border-[#1E2E4F] transition-colors cursor-pointer"
            >
              <ScanLine className="w-3.5 h-3.5" />
              <span>Payer par QR Code</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/app/send-money')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#1E2E4F] text-[#0B1F3A] dark:text-slate-100 night:text-[#E8F0FF] bg-white dark:bg-[#111829] night:bg-[#0A1122] rounded-[12px] hover:bg-[#F7F8FC] dark:hover:bg-slate-800 night:hover:bg-[#101A33] transition-colors cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Transférer</span>
            </button>
          </>
        }
      />

      {openDebtsTotal > 0 && (
        <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-red-900 dark:text-red-200">
            <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold">
                Dette active en indice rouge : -{formatMoney(openDebtsTotal, currency)}
              </span>{' '}
              — Lors de votre prochain dépôt, ce montant sera automatiquement déduit et reversé sur le compte administrateur BRIDGE.
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/app/debts')}
            className="px-3.5 py-1.5 text-xs font-bold bg-red-600 text-white rounded-xl hover:bg-red-700 shrink-0 cursor-pointer"
          >
            Voir mes dettes
          </button>
        </div>
      )}

      <DashboardKpiStrip
        items={[
          {
            label: `Solde disponible (${currency})`,
            value: formatMoney(wallet?.availableBalance || 0, currency),
            subtext:
              openDebtsTotal > 0 ? (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-red-600 text-white font-mono font-extrabold text-[10px]">
                  Indice dette : -{formatMoney(openDebtsTotal, currency)}
                </span>
              ) : profile?.balanceFrozen ? (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-red-600 text-white font-bold text-[10px]">
                  Solde gelé par l’administration
                </span>
              ) : (
                'Disponible immédiatement'
              ),
            tone: 'emerald',
            icon: Wallet,
          },
          {
            label: `Solde en attente (${currency})`,
            value: formatMoney(wallet?.pendingBalance || 0, currency),
            subtext: 'En cours de validation',
            tone: 'amber',
            icon: Clock,
          },
          {
            label: `Solde bloqué (${currency})`,
            value: formatMoney(wallet?.blockedBalance || 0, currency),
            subtext: 'Réserve / conformité',
            tone: 'violet',
            icon: Lock,
          },
          {
            label: 'Écritures Grand Livre',
            value: ledgerEntries.length,
            subtext: `${stats.credits} crédit(s) · ${stats.debits} débit(s)`,
            tone: 'blue',
            icon: BookOpen,
          },
        ]}
      />

      {qrPayload && (
        <DashboardPanelCard
          title="Mon QR Code BRIDGE — Recevoir un paiement P2P"
          subtitle="Partagez ce QR Code ou votre identifiant PayCode pour recevoir de l’argent instantanément d’un autre utilisateur BRIDGE"
        >
          <div className="flex flex-col sm:flex-row items-center gap-6">
            <div className="shrink-0">
              <QrCodeCanvas
                url={qrPayload}
                title={`${profile?.firstName || ''} ${profile?.lastName || ''}`.trim() || 'Mon QR Code BRIDGE'}
                reference={payCode}
                amountLabel={`P2P ${currency}`}
              />
            </div>
            <div className="space-y-3 text-center sm:text-left">
              <div>
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                  Titulaire du compte
                </p>
                <p className="font-display text-base font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                  {profile?.firstName} {profile?.lastName} ({currency})
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-[#1D63ED] dark:text-blue-400 font-mono text-xs font-bold border border-blue-100 dark:border-blue-900/50">
                  <QrCode className="w-3.5 h-3.5" />
                  <span>{payCode}</span>
                </span>
                <button
                  type="button"
                  onClick={handleCopyPayCode}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 night:border-[#25365C] text-xs font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#101A33] cursor-pointer"
                >
                  {copiedCode ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedCode ? 'Code copié !' : 'Copier mon PayCode'}</span>
                </button>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] max-w-lg">
                Tout utilisateur BRIDGE peut scanner ce QR Code depuis la page « Envoyer de l’argent » pour vous transférer des fonds instantanément et dans les deux sens.
              </p>
            </div>
          </div>
        </DashboardPanelCard>
      )}

      <DashboardFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher par référence ou libellé..."
        filters={
          <>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'ALL' | 'CREDIT' | 'DEBIT')}
              className="px-3.5 py-2.5 text-xs font-medium border border-slate-200 dark:border-slate-700 night:border-[#1E2E4F] rounded-[12px] bg-[#F7F8FC] dark:bg-[#0E1627] night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E8F0FF]"
            >
              <option value="ALL">Tous les sens</option>
              <option value="CREDIT">CREDIT uniquement</option>
              <option value="DEBIT">DEBIT uniquement</option>
            </select>
            <select
              value={bucketFilter}
              onChange={(e) =>
                setBucketFilter(e.target.value as 'ALL' | 'AVAILABLE' | 'PENDING' | 'BLOCKED')
              }
              className="px-3.5 py-2.5 text-xs font-medium border border-slate-200 dark:border-slate-700 night:border-[#1E2E4F] rounded-[12px] bg-[#F7F8FC] dark:bg-[#0E1627] night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E8F0FF]"
            >
              <option value="ALL">Tous les comptes</option>
              <option value="AVAILABLE">AVAILABLE</option>
              <option value="PENDING">PENDING</option>
              <option value="BLOCKED">BLOCKED</option>
            </select>
          </>
        }
      />

      <DashboardPanelCard
        title="Écritures du grand livre comptable"
        subtitle={`${filtered.length} écriture(s) affichée(s)`}
        noPadding
      >
        {filtered.length === 0 ? (
          <DashboardEmptyState
            icon={BookOpen}
            message="Aucune écriture comptable ne correspond à votre sélection."
            action={
              ledgerEntries.length === 0 ? (
                <button
                  type="button"
                  onClick={() => onNavigate('/app/deposit')}
                  className="px-4 py-2 text-xs font-bold bg-[#1D63ED] text-white rounded-xl hover:bg-[#0B1F3A] dark:hover:bg-blue-500 cursor-pointer"
                >
                  Effectuer un premier dépôt
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F7F8FC] dark:bg-[#0E1627] night:bg-[#070D1B] border-b border-slate-100 dark:border-slate-800 night:border-[#192847] text-xs font-medium text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                <tr>
                  <th className="px-4 py-3">Référence</th>
                  <th className="px-4 py-3">Sens</th>
                  <th className="px-4 py-3">Compte</th>
                  <th className="px-4 py-3 text-right">Montant</th>
                  <th className="px-4 py-3 text-right">Avant</th>
                  <th className="px-4 py-3 text-right">Après</th>
                  <th className="px-4 py-3">Libellé</th>
                  <th className="px-4 py-3">Horodatage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 night:divide-[#1E2E4F]">
                {filtered.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 night:hover:bg-[#101A33] transition-colors">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                      {entry.reference}
                    </td>
                    <td
                      className={`px-4 py-3 text-xs font-bold ${
                        entry.entryType === 'CREDIT'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {entry.entryType}
                    </td>
                    <td className="px-4 py-3 text-xs font-mono text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                      {entry.accountBucket}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                      {formatMoney(entry.amount, entry.currency)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                      {formatMoney(entry.balanceBefore, entry.currency)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                      {formatMoney(entry.balanceAfter, entry.currency)}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                      {entry.description}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] tabular-nums whitespace-nowrap">
                      {new Date(entry.createdAt).toLocaleString('fr-FR')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DashboardPanelCard>
    </div>
  );
};
