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
import { generatePayCode } from '../../lib/p2p.ts';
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
    <div className="space-y-6">
      <DashboardPageHeader
        icon={Wallet}
        title="Portefeuille & Grand Livre"
        subtitle="Soldes en temps réel et écritures comptables immuables de votre compte BRIDGE."
        actions={
          <>
            <button
              type="button"
              onClick={() => onNavigate('/app/deposit')}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold bg-[#1565FF] text-white rounded-full hover:bg-[#0D4FD6] transition-colors cursor-pointer shadow-[0_8px_20px_rgba(21,101,255,0.28)]"
            >
              <Plus className="w-4 h-4" />
              <span>Déposer des fonds</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/app/receive')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold bg-emerald-600 text-white rounded-full hover:bg-emerald-700 transition-colors cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>Recevoir (QR)</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/app/send-money?scan=1')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold bg-[#061224] dark:bg-[#132544] night:bg-[#102247] text-white rounded-full hover:bg-[#1565FF] border border-transparent dark:border-[#1E3354] transition-colors cursor-pointer"
            >
              <ScanLine className="w-3.5 h-3.5" />
              <span>Payer par QR</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/app/send-money')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold border border-[#DCE5F4] dark:border-[#1E3354] night:border-[#1A2D50] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] bg-white dark:bg-[#0D1A30] night:bg-[#081226] rounded-full hover:bg-[#F4F7FB] dark:hover:bg-[#132544] transition-colors cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Transférer</span>
            </button>
          </>
        }
      />

      {openDebtsTotal > 0 && (
        <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 rounded-[22px] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-rose-900 dark:text-rose-200">
            <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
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
            className="px-4 py-2 text-xs font-bold bg-rose-600 text-white rounded-full hover:bg-rose-700 shrink-0 cursor-pointer"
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
                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-rose-600 text-white font-mono font-extrabold text-[10px]">
                  Indice dette : -{formatMoney(openDebtsTotal, currency)}
                </span>
              ) : profile?.balanceFrozen ? (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-rose-600 text-white font-bold text-[10px]">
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

      {payCode && (
        <div className="bg-white dark:bg-[#0D1A30] night:bg-[#081226] border border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] rounded-[22px] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-11 h-11 rounded-[14px] bg-[#EEF4FF] dark:bg-[#1565FF]/15 text-[#1565FF] dark:text-sky-400 flex items-center justify-center shrink-0">
              <QrCode className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                Identifiant PayCode BRIDGE ({currency})
              </p>
              <p className="font-mono text-sm font-bold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] truncate">
                {payCode}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyPayCode}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[#DCE5F4] dark:border-[#1E3354] night:border-[#1A2D50] text-xs font-semibold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] hover:bg-[#F4F7FB] dark:hover:bg-[#132544] cursor-pointer transition-colors"
            >
              {copiedCode ? (
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedCode ? 'Copié !' : 'Copier le PayCode'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/app/receive')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#1565FF] hover:bg-[#0D4FD6] text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>Ouvrir ma page Recevoir</span>
            </button>
          </div>
        </div>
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
              className="px-4 py-2.5 text-xs font-semibold border border-[#DCE5F4] dark:border-[#1E3354] night:border-[#1A2D50] rounded-full bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]"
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
              className="px-4 py-2.5 text-xs font-semibold border border-[#DCE5F4] dark:border-[#1E3354] night:border-[#1A2D50] rounded-full bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]"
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
                  className="px-5 py-2.5 text-xs font-bold bg-[#1565FF] text-white rounded-full hover:bg-[#0D4FD6] cursor-pointer"
                >
                  Effectuer un premier dépôt
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] text-xs font-semibold text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                <tr>
                  <th className="px-5 py-3.5">Référence</th>
                  <th className="px-5 py-3.5">Sens</th>
                  <th className="px-5 py-3.5">Compte</th>
                  <th className="px-5 py-3.5 text-right">Montant</th>
                  <th className="px-5 py-3.5 text-right">Avant</th>
                  <th className="px-5 py-3.5 text-right">Après</th>
                  <th className="px-5 py-3.5">Libellé</th>
                  <th className="px-5 py-3.5">Horodatage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] night:divide-[#152647]">
                {filtered.map((entry) => (
                  <tr key={entry.id} className="hover:bg-[#F4F7FB]/80 dark:hover:bg-[#132544]/60 night:hover:bg-[#0E1C38] transition-colors">
                    <td className="px-5 py-3.5 font-mono text-xs font-semibold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]">
                      {entry.reference}
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                          entry.entryType === 'CREDIT'
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                            : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                        }`}
                      >
                        {entry.entryType}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-xs font-mono text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                      {entry.accountBucket}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono tabular-nums font-bold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]">
                      {formatMoney(entry.amount, entry.currency)}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                      {formatMoney(entry.balanceBefore, entry.currency)}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono tabular-nums text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]">
                      {formatMoney(entry.balanceAfter, entry.currency)}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                      {entry.description}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] tabular-nums whitespace-nowrap">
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
