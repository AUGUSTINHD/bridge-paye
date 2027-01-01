import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowRight,
  Check,
  Copy,
  Link2,
  Plus,
  QrCode,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { formatMoney } from '../../data/catalog.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { buildUserQrPayload, generatePayCode } from '../../lib/p2p.ts';
import { QrCodeCanvas } from '../../components/QrCodeCanvas.tsx';
import { StatusText } from '../../components/StatusText.tsx';
import {
  DashboardEmptyState,
  DashboardKpiStrip,
  DashboardPageHeader,
  DashboardPanelCard,
} from '../../components/DashboardUi.tsx';
import type { PaymentLink, TransactionRecord } from '../../types/brige.ts';

interface ReceiveMoneyPageProps {
  transactions: TransactionRecord[];
  paymentLinks: PaymentLink[];
  onNavigate: (path: string) => void;
}

export const ReceiveMoneyPage: React.FC<ReceiveMoneyPageProps> = ({
  transactions,
  paymentLinks,
  onNavigate,
}) => {
  const { profile, wallet } = useAuth();
  const currency = wallet?.primaryCurrency || 'XAF';
  const [copiedCode, setCopiedCode] = useState(false);

  const payCode = profile?.payCode || (profile?.uid ? generatePayCode(profile.uid) : '');
  const qrPayload = profile?.uid ? buildUserQrPayload(profile.uid, payCode) : '';

  const incomingTxs = useMemo(
    () =>
      transactions.filter(
        (tx) =>
          tx.type === 'PAYMENT_LINK' ||
          tx.type === 'DEPOSIT' ||
          (tx.type === 'TRANSFER' && tx.method?.includes('Réception')),
      ),
    [transactions],
  );

  const activeLinksCount = useMemo(
    () => paymentLinks.filter((l) => l.status === 'ACTIVE').length,
    [paymentLinks],
  );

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
        icon={ArrowDownLeft}
        title="Recevoir de l’argent"
        subtitle="Partagez votre QR Code BRIDGE personnel, votre PayCode ou un lien de paiement public pour encaisser instantanément."
        actions={
          <>
            <button
              type="button"
              onClick={() => onNavigate('/app/payment-links/new')}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold bg-[#1565FF] text-white rounded-full hover:bg-[#0D4FD6] transition-colors cursor-pointer shadow-[0_8px_20px_rgba(21,101,255,0.28)]"
            >
              <Plus className="w-4 h-4" />
              <span>Créer un lien de paiement</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/app/deposit')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold border border-[#DCE5F4] dark:border-[#1E3354] night:border-[#1A2D50] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] bg-white dark:bg-[#0D1A30] night:bg-[#081226] rounded-full hover:bg-[#F4F7FB] dark:hover:bg-[#132544] transition-colors cursor-pointer"
            >
              <Wallet className="w-3.5 h-3.5" />
              <span>Déposer moi-même</span>
            </button>
          </>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5">
          {qrPayload ? (
            <QrCodeCanvas
              url={qrPayload}
              title={`${profile?.firstName || ''} ${profile?.lastName || ''}`.trim() || 'Mon QR Code BRIDGE'}
              reference={payCode}
              amountLabel={`Réception P2P ${currency}`}
            />
          ) : (
            <DashboardPanelCard title="QR Code BRIDGE">
              <DashboardEmptyState
                icon={QrCode}
                message="Votre QR Code personnel sera disponible dès le chargement de votre profil."
              />
            </DashboardPanelCard>
          )}
        </div>

        <div className="lg:col-span-7 space-y-5">
          <DashboardPanelCard
            title="Recevoir un virement entre utilisateurs BRIDGE (0 % frais)"
            subtitle="Communiquez simplement votre PayCode, votre e-mail ou votre numéro de téléphone"
          >
            <div className="space-y-4">
              <div className="p-4 rounded-[18px] bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] border border-[#E2E9F5] dark:border-[#1B2F52] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Mon identifiant PayCode
                  </p>
                  <p className="mt-1 font-mono text-lg font-extrabold text-[#1565FF] dark:text-sky-400">
                    {payCode || '—'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCopyPayCode}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-[#1565FF] hover:bg-[#0D4FD6] text-white text-xs font-semibold cursor-pointer transition-colors shadow-[0_6px_16px_rgba(21,101,255,0.26)]"
                >
                  {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCode ? 'PayCode copié !' : 'Copier mon PayCode'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-[16px] border border-[#E2E9F5] dark:border-[#1B2F52] bg-white dark:bg-[#0D1A30]">
                  <p className="text-slate-500 dark:text-slate-400">Adresse e-mail BRIDGE</p>
                  <p className="mt-1 font-semibold text-[#061224] dark:text-slate-100 truncate">
                    {profile?.email || '—'}
                  </p>
                </div>
                <div className="p-3.5 rounded-[16px] border border-[#E2E9F5] dark:border-[#1B2F52] bg-white dark:bg-[#0D1A30]">
                  <p className="text-slate-500 dark:text-slate-400">Numéro de téléphone</p>
                  <p className="mt-1 font-mono font-semibold text-[#061224] dark:text-slate-100">
                    {profile?.phone || '—'}
                  </p>
                </div>
              </div>

              <div className="p-4 rounded-[18px] bg-[#EEF4FF] dark:bg-[#1565FF]/15 border border-[#C7DCFF] dark:border-[#1565FF]/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 text-xs text-[#061224] dark:text-blue-100">
                  <ShieldCheck className="w-4 h-4 text-[#1565FF] dark:text-sky-400 shrink-0 mt-0.5" />
                  <span>
                    Besoin d’encaisser un client qui n’a pas encore de compte BRIDGE (Mobile Money ou Carte) ? Créez un lien de paiement public sécurisé.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('/app/payment-links/new')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-[#061224] text-white rounded-full hover:bg-[#1565FF] transition-colors shrink-0 cursor-pointer"
                >
                  <span>Créer un lien</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </DashboardPanelCard>

          <DashboardPanelCard
            title="Derniers encaissements & réceptions"
            subtitle={`${incomingTxs.length} opération(s) entrante(s)`}
            rightAction={
              <button
                type="button"
                onClick={() => onNavigate('/app/transactions')}
                className="text-xs font-semibold text-[#1565FF] dark:text-sky-400 hover:underline cursor-pointer"
              >
                Tout l’historique →
              </button>
            }
            noPadding
          >
            {incomingTxs.length === 0 ? (
              <DashboardEmptyState
                icon={ArrowDownLeft}
                message="Aucun encaissement enregistré pour le moment."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] border-b border-[#E2E9F5] dark:border-[#1B2F52] text-slate-500 dark:text-slate-400 font-semibold">
                    <tr>
                      <th className="px-4 py-3">Référence</th>
                      <th className="px-4 py-3">Origine</th>
                      <th className="px-4 py-3 text-right">Montant</th>
                      <th className="px-4 py-3">Statut</th>
                      <th className="px-4 py-3">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52]">
                    {incomingTxs.slice(0, 6).map((tx) => (
                      <tr
                        key={tx.id}
                        onClick={() => onNavigate(`/app/transactions/${tx.id}`)}
                        className="hover:bg-[#F4F7FB]/80 dark:hover:bg-[#132544]/60 cursor-pointer transition-colors"
                      >
                        <td className="px-4 py-3 font-mono font-semibold text-[#061224] dark:text-slate-100">
                          {tx.reference}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300 truncate max-w-[160px]">
                          {tx.senderName || tx.method}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          +{formatMoney(tx.amount, tx.currency)}
                        </td>
                        <td className="px-4 py-3">
                          <StatusText status={tx.status} />
                        </td>
                        <td className="px-4 py-3 text-slate-500 dark:text-slate-400 tabular-nums">
                          {new Date(tx.createdAt).toLocaleDateString('fr-FR')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </DashboardPanelCard>
        </div>
      </div>

      <DashboardKpiStrip
        items={[
          {
            label: `Total reçu (${currency})`,
            value: formatMoney(wallet?.totalReceived || 0, currency),
            subtext: 'Transferts & paiements reçus',
            tone: 'emerald',
            icon: ArrowDownLeft,
          },
          {
            label: `Solde disponible (${currency})`,
            value: formatMoney(wallet?.availableBalance || 0, currency),
            subtext: 'Disponible immédiatement',
            tone: 'blue',
            icon: Wallet,
          },
          {
            label: 'Liens actifs',
            value: activeLinksCount,
            subtext: `${paymentLinks.length} lien(s) au total`,
            tone: 'violet',
            icon: Link2,
          },
          {
            label: 'Votre PayCode BRIDGE',
            value: payCode || '—',
            subtext: 'Identifiant P2P instantané',
            tone: 'amber',
            icon: QrCode,
          },
        ]}
      />
    </div>
  );
};
