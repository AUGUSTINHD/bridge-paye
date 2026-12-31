import React, { useMemo, useState } from 'react';
import { doc, updateDoc, writeBatch } from 'firebase/firestore';
import {
  ArrowLeft,
  BarChart2,
  Check,
  CheckCircle2,
  ExternalLink,
  Eye,
  Globe2,
  Link2,
  Plus,
  QrCode,
  Wallet,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase.ts';
import { notifyTelegramEvent } from '../../lib/telegram.ts';
import {
  calculatePaymentLinkFee,
  DEFAULT_COUNTRIES,
  formatMoney,
} from '../../data/catalog.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { QrCodeCanvas } from '../../components/QrCodeCanvas.tsx';
import { StatusText } from '../../components/StatusText.tsx';
import {
  DashboardEmptyState,
  DashboardFilterBar,
  DashboardKpiStrip,
  DashboardPageHeader,
  DashboardPanelCard,
} from '../../components/DashboardUi.tsx';
import type { PaymentLink, PaymentLinkPayment } from '../../types/brige.ts';

interface PaymentLinksPageProps {
  paymentLinks: PaymentLink[];
  linkPayments: PaymentLinkPayment[];
  selectedLinkId?: string;
  onNavigate: (path: string) => void;
}

function generateSecureToken(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return (
    'BRG' +
    Array.from(bytes)
      .map((b) => b.toString(36).toUpperCase().padStart(2, '0'))
      .join('')
      .slice(0, 10)
  );
}

export const PaymentLinksPage: React.FC<PaymentLinksPageProps> = ({
  paymentLinks,
  linkPayments,
  selectedLinkId,
  onNavigate,
}) => {
  const { profile, wallet, systemSettings } = useAuth();
  const currency = wallet?.primaryCurrency || 'XAF';
  const linkFeePercent =
    typeof systemSettings?.globalPaymentLinkFeePercent === 'number'
      ? systemSettings.globalPaymentLinkFeePercent
      : 1.5;
  const [showForm, setShowForm] = useState(false);
  const [activeQrLink, setActiveQrLink] = useState<PaymentLink | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'DISABLED'>('ALL');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const autoCountry = useMemo(
    () =>
      DEFAULT_COUNTRIES.find((c) => c.code === (profile?.country || 'CM')) ||
      DEFAULT_COUNTRIES[0],
    [profile?.country],
  );
  const autoCurrency = wallet?.primaryCurrency || autoCountry.currencyCode || 'XAF';

  const [form, setForm] = useState({
    title: '',
    amount: '',
    allowClientEdit: false,
    feePaidBy: 'MERCHANT' as 'CLIENT' | 'MERCHANT',
    usageType: 'MULTIPLE' as 'MULTIPLE' | 'SINGLE',
    expiresAt: '',
    description: '',
  });

  const numericAmount = Number(form.amount) || 0;
  const estimatedFee = useMemo(
    () => calculatePaymentLinkFee(numericAmount, linkFeePercent),
    [numericAmount, linkFeePercent],
  );
  const clientTotal =
    form.feePaidBy === 'CLIENT'
      ? Math.round((numericAmount + estimatedFee) * 100) / 100
      : numericAmount;
  const merchantNet =
    form.feePaidBy === 'MERCHANT'
      ? Math.max(0, Math.round((numericAmount - estimatedFee) * 100) / 100)
      : numericAmount;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    setError(null);
    try {
      const cleanTitle = form.title.trim();
      if (!cleanTitle) {
        throw new Error('Veuillez renseigner le titre du lien de paiement.');
      }

      const amountMode = form.allowClientEdit ? 'FLEXIBLE' : 'FIXED';
      const amountNum = form.allowClientEdit
        ? Math.max(0, Number(form.amount) || 0)
        : Number(form.amount);
      if (amountMode === 'FIXED' && (!Number.isFinite(amountNum) || amountNum <= 0)) {
        throw new Error('Veuillez indiquer un montant valide supérieur à zéro.');
      }

      const now = new Date().toISOString();
      const linkId = `lnk_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      const token = generateSecureToken();
      const reference = `PL-${token.slice(-6)}`;
      const sellerName = `${profile.firstName} ${profile.lastName}`.trim();
      const cleanDesc = form.description.trim();

      const expiresIso = form.expiresAt ? new Date(`${form.expiresAt}T23:59:59.999Z`).toISOString() : undefined;

      const newLink: PaymentLink = {
        id: linkId,
        userId: profile.uid,
        sellerName,
        token,
        reference,
        title: cleanTitle.slice(0, 140),
        ...(cleanDesc ? { description: cleanDesc.slice(0, 500) } : {}),
        amount: amountNum,
        currency: autoCurrency,
        country: autoCountry.code,
        quantity: 1,
        amountMode,
        feePaidBy: form.feePaidBy,
        feePercent: linkFeePercent,
        usageType: form.usageType,
        ...(expiresIso ? { expiresAt: expiresIso } : {}),
        status: 'ACTIVE',
        visits: 0,
        clicks: 0,
        paymentsCount: 0,
        successfulPayments: 0,
        failedPayments: 0,
        pendingPayments: 0,
        totalCollected: 0,
        createdAt: now,
        updatedAt: now,
      };

      const batch = writeBatch(db);
      batch.set(doc(db, 'payment_links', linkId), newLink);
      batch.set(doc(db, 'public_payment_links', token), {
        token,
        linkId,
        sellerId: profile.uid,
        sellerName,
        title: newLink.title,
        ...(cleanDesc ? { description: cleanDesc.slice(0, 500) } : {}),
        amount: newLink.amount,
        currency: newLink.currency,
        country: autoCountry.code,
        quantity: 1,
        amountMode,
        feePaidBy: form.feePaidBy,
        feePercent: linkFeePercent,
        usageType: form.usageType,
        ...(expiresIso ? { expiresAt: expiresIso } : {}),
        status: 'ACTIVE',
        createdAt: now,
      });
      await batch.commit();

      notifyTelegramEvent({
        type: 'PAYMENT_LINK_CREATED',
        title: 'Nouveau lien de paiement créé',
        reference: newLink.reference,
        amount: newLink.amount > 0 ? newLink.amount : undefined,
        currency: newLink.currency,
        country: newLink.country,
        details: newLink.title,
      });

      setShowForm(false);
      setActiveQrLink(newLink);
      setForm({
        title: '',
        amount: '',
        allowClientEdit: false,
        feePaidBy: 'MERCHANT',
        usageType: 'MULTIPLE',
        expiresAt: '',
        description: '',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la création.');
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (link: PaymentLink) => {
    const nextStatus = link.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
    const now = new Date().toISOString();
    try {
      await updateDoc(doc(db, 'payment_links', link.id), {
        status: nextStatus,
        updatedAt: now,
      });
      await updateDoc(doc(db, 'public_payment_links', link.token), {
        status: nextStatus,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `payment_links/${link.id}`);
    }
  };

  const kpiSummary = useMemo(() => {
    const activeCount = paymentLinks.filter((l) => l.status === 'ACTIVE').length;
    const totalCollected = paymentLinks.reduce((s, l) => s + (l.totalCollected || 0), 0);
    const totalSuccess = paymentLinks.reduce((s, l) => s + (l.successfulPayments || 0), 0);
    return { activeCount, totalCollected, totalSuccess };
  }, [paymentLinks]);

  const filteredLinks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return paymentLinks.filter((l) => {
      if (statusFilter !== 'ALL' && l.status !== statusFilter) return false;
      if (q && !`${l.title} ${l.reference} ${l.token}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [paymentLinks, search, statusFilter]);

  // Detailed Analytics View (/app/payment-links/:id)
  if (selectedLinkId) {
    const link = paymentLinks.find((l) => l.id === selectedLinkId);
    if (!link) {
      return (
        <DashboardPanelCard title="Lien de paiement">
          <DashboardEmptyState
            icon={QrCode}
            message="Lien de paiement introuvable."
            action={
              <button
                type="button"
                onClick={() => onNavigate('/app/payment-links')}
                className="px-4 py-2 text-xs font-bold bg-[#0B1F3A] text-white rounded-xl cursor-pointer"
              >
                Retour aux liens
              </button>
            }
          />
        </DashboardPanelCard>
      );
    }

    const paymentsForLink = linkPayments.filter((p) => p.linkId === link.id);
    const liveSuccess = paymentsForLink.filter((p) => p.status === 'COMPLETED').length;
    const liveFailed = paymentsForLink.filter((p) => p.status === 'FAILED').length;
    const livePending = paymentsForLink.filter((p) => p.status === 'PENDING').length;
    const totalSuccess = Math.max(liveSuccess, link.successfulPayments || 0);
    const totalFailed = Math.max(liveFailed, link.failedPayments || 0);
    const totalPending = Math.max(livePending, link.pendingPayments || 0);
    const totalPayments = Math.max(paymentsForLink.length, link.paymentsCount || 0);
    const liveCollected = paymentsForLink
      .filter((p) => p.status === 'COMPLETED')
      .reduce((s, p) => s + p.amount, 0);
    const collected = Math.max(liveCollected, link.totalCollected || 0);
    const visits = Math.max(link.visits, totalPayments);
    const conversionRate = visits > 0 ? Math.round((totalSuccess / visits) * 1000) / 10 : 0;
    const publicUrl = `${window.location.origin}/pay/${link.token}`;

    return (
      <div className="space-y-5">
        <DashboardPageHeader
          icon={QrCode}
          title={link.title}
          subtitle={`${link.reference} · Token sécurisé : ${link.token}`}
          actions={
            <>
              <button
                type="button"
                onClick={() => onNavigate('/app/payment-links')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#1E2E4F] bg-white dark:bg-[#111829] night:bg-[#0A1122] text-[#0B1F3A] dark:text-slate-100 night:text-[#E8F0FF] rounded-[12px] hover:bg-[#F7F8FC] dark:hover:bg-slate-800 night:hover:bg-[#101A33] cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Retour aux liens</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate(`/pay/${link.token}`)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold bg-[#1D63ED] text-white rounded-[12px] hover:bg-[#1752C9] transition-colors cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Ouvrir la page publique</span>
              </button>
            </>
          }
        />

        <DashboardKpiStrip
          items={[
            {
              label: 'Visites / Clics',
              value: `${visits} / ${Math.max(link.clicks, totalPayments)}`,
              subtext: 'Consultations de la page',
              tone: 'blue',
              icon: Eye,
            },
            {
              label: 'Paiements enregistrés',
              value: totalPayments,
              subtext: `${totalSuccess} réussi(s) · ${totalPending} attente · ${totalFailed} échec`,
              tone: 'emerald',
              icon: CheckCircle2,
            },
            {
              label: 'Montant collecté',
              value: formatMoney(collected, link.currency),
              subtext: `Devise ${link.currency}`,
              tone: 'violet',
              icon: Wallet,
            },
            {
              label: 'Taux de conversion',
              value: `${conversionRate}%`,
              subtext: link.status === 'ACTIVE' ? 'Lien actif' : 'Lien désactivé',
              tone: 'amber',
              icon: BarChart2,
            },
          ]}
        />

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
          <QrCodeCanvas
            url={publicUrl}
            title={link.title}
            reference={link.reference}
            amountLabel={
              link.amountMode === 'FLEXIBLE'
                ? `Montant libre (${link.currency})`
                : formatMoney(link.amount, link.currency)
            }
          />

          <div className="lg:col-span-2">
            <DashboardPanelCard
              title="Encaissements enregistrés sur ce lien"
              subtitle={`${paymentsForLink.length} opération(s)`}
              noPadding
            >
              {paymentsForLink.length === 0 ? (
                <DashboardEmptyState
                  icon={Link2}
                  message="Aucun paiement enregistré pour ce lien pour l’instant."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50/90 dark:bg-slate-800/70 night:bg-[#070D1B] border-b border-slate-100 dark:border-slate-800 night:border-[#1E2E4F] text-xs font-semibold text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                      <tr>
                        <th className="px-4 py-3">Référence</th>
                        <th className="px-4 py-3">Client</th>
                        <th className="px-4 py-3 text-right">Montant</th>
                        <th className="px-4 py-3">Statut</th>
                        <th className="px-4 py-3">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 night:divide-[#1E2E4F]">
                      {paymentsForLink.map((p) => (
                        <tr key={p.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/60 night:hover:bg-[#101A33] transition-colors">
                          <td className="px-4 py-3 font-mono text-xs font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                            {p.reference}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">{p.payerName}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                            {formatMoney(p.amount, p.currency)}
                          </td>
                          <td className="px-4 py-3">
                            <StatusText status={p.status} />
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] tabular-nums">
                            {new Date(p.createdAt).toLocaleDateString('fr-FR')}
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
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <DashboardPageHeader
        icon={QrCode}
        title="Liens de paiement & QR Codes"
        subtitle="Encaissez vos clients instantanément via un lien sécurisé et son QR Code BRIDGE."
        actions={
          <button
            type="button"
            onClick={() => setShowForm((prev) => !prev)}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-[#1D63ED] text-white rounded-[12px] hover:bg-[#1752C9] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{showForm ? 'Fermer le formulaire' : 'Créer un lien de paiement'}</span>
          </button>
        }
      />

      <DashboardKpiStrip
        items={[
          {
            label: 'Liens créés',
            value: paymentLinks.length,
            subtext: 'Total généré sur le compte',
            tone: 'blue',
            icon: Link2,
          },
          {
            label: 'Liens actifs',
            value: kpiSummary.activeCount,
            subtext: `${paymentLinks.length - kpiSummary.activeCount} désactivé(s)`,
            tone: 'emerald',
            icon: QrCode,
          },
          {
            label: 'Total collecté',
            value: formatMoney(kpiSummary.totalCollected, currency),
            subtext: 'Cumul des encaissements',
            tone: 'violet',
            icon: Wallet,
          },
          {
            label: 'Paiements réussis',
            value: kpiSummary.totalSuccess,
            subtext: 'Règlements validés',
            tone: 'amber',
            icon: CheckCircle2,
          },
        ]}
      />

      {showForm && (
        <DashboardPanelCard
          title="Nouveau lien de paiement BRIDGE"
          subtitle="Renseignez uniquement l’essentiel — la devise, le pays et le crédit portefeuille sont automatiques"
        >
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">
                  Titre *
                </label>
                <input
                  type="text"
                  required
                  maxLength={140}
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="Ex: Consultation, Facture #104, Formation..."
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] focus:bg-white dark:focus:bg-slate-900 night:focus:bg-[#0B1224] focus:border-[#1D63ED] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">
                  Montant ({autoCurrency}) {form.allowClientEdit ? '(facultatif si libre)' : '*'}
                </label>
                <input
                  type="number"
                  min={form.allowClientEdit ? 0 : 1}
                  required={!form.allowClientEdit}
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  placeholder={form.allowClientEdit ? 'Montant suggéré (facultatif)' : 'Ex: 15000'}
                  className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] focus:bg-white dark:focus:bg-slate-900 night:focus:bg-[#0B1224] focus:border-[#1D63ED] focus:outline-none"
                />
              </div>
            </div>

            {/* Bouton à cocher : permettre au client de modifier le montant */}
            <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-slate-50/50 dark:bg-slate-800/50 night:bg-[#070D1B] hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#101A33] cursor-pointer transition-colors">
              <input
                type="checkbox"
                checked={form.allowClientEdit}
                onChange={(e) => setForm({ ...form, allowClientEdit: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#1D63ED] focus:ring-[#1D63ED] cursor-pointer"
              />
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                  Permettre au client de modifier le montant
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] mt-0.5">
                  {form.allowClientEdit
                    ? 'Activé : le client pourra saisir ou ajuster lui-même le montant sur la page de paiement.'
                    : 'Désactivé : le client paiera exactement le montant fixe indiqué ci-dessus.'}
                </p>
              </div>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">
                  Type d’utilisation
                </label>
                <select
                  value={form.usageType}
                  onChange={(e) =>
                    setForm({ ...form, usageType: e.target.value as 'MULTIPLE' | 'SINGLE' })
                  }
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] focus:bg-white dark:focus:bg-slate-900 focus:border-[#1D63ED] focus:outline-none"
                >
                  <option value="MULTIPLE">Utilisations multiples (réutilisable)</option>
                  <option value="SINGLE">Usage unique (désactivé après 1 paiement vérifié)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">
                  Date d’expiration (facultatif)
                </label>
                <input
                  type="date"
                  value={form.expiresAt}
                  min={new Date().toISOString().slice(0, 10)}
                  onChange={(e) => setForm({ ...form, expiresAt: e.target.value })}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] focus:bg-white dark:focus:bg-slate-900 focus:border-[#1D63ED] focus:outline-none"
                />
              </div>
            </div>

            {/* Frais payés par : Le client ou Moi le marchand */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                Frais payés par :
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setForm({ ...form, feePaidBy: 'CLIENT' })}
                  className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                    form.feePaidBy === 'CLIENT'
                      ? 'border-[#1D63ED] bg-blue-50/60 dark:bg-blue-950/40 night:bg-blue-950/45 ring-1 ring-[#1D63ED]'
                      : 'border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-900 night:bg-[#0B1224] hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#101A33]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">Le client</span>
                    {form.feePaidBy === 'CLIENT' && (
                      <Check className="w-4 h-4 text-[#1D63ED] dark:text-blue-400 night:text-blue-400" />
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] mt-1">
                    Les frais ({linkFeePercent}%) sont ajoutés au total payé par le client. Vous recevez 100 % du montant.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setForm({ ...form, feePaidBy: 'MERCHANT' })}
                  className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                    form.feePaidBy === 'MERCHANT'
                      ? 'border-[#1D63ED] bg-blue-50/60 dark:bg-blue-950/40 night:bg-blue-950/45 ring-1 ring-[#1D63ED]'
                      : 'border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-900 night:bg-[#0B1224] hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#101A33]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">Moi le marchand</span>
                    {form.feePaidBy === 'MERCHANT' && (
                      <Check className="w-4 h-4 text-[#1D63ED] dark:text-blue-400 night:text-blue-400" />
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] mt-1">
                    Le client paie exactement le montant affiché ; les frais ({linkFeePercent}%) sont déduits de votre part.
                  </p>
                </button>
              </div>

              {numericAmount > 0 && (
                <div className="grid grid-cols-3 gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 night:bg-[#070D1B] border border-slate-200/80 dark:border-slate-700 night:border-[#1E2E4F] text-xs">
                  <div>
                    <span className="text-slate-400 dark:text-slate-400 night:text-[#8DA2CB] block">Frais ({linkFeePercent}%)</span>
                    <span className="font-mono font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] tabular-nums">
                      {formatMoney(estimatedFee, autoCurrency)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-slate-400 night:text-[#8DA2CB] block">Client paie</span>
                    <span className="font-mono font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] tabular-nums">
                      {formatMoney(clientTotal, autoCurrency)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 dark:text-slate-400 night:text-[#8DA2CB] block">Vous recevez</span>
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 night:text-emerald-400 tabular-nums">
                      {formatMoney(merchantNet, autoCurrency)}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Pays / Encaissement automatique */}
            <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-slate-50/60 dark:bg-slate-800/50 night:bg-[#070D1B]">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/60 night:bg-blue-950/60 text-[#1D63ED] dark:text-blue-400 night:text-blue-400 flex items-center justify-center shrink-0">
                  <Globe2 className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                    Pays & encaissement : Automatique
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] truncate">
                    {autoCountry.name} ({autoCurrency}) · Mobile Money & Carte crédités sur votre portefeuille
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 night:text-emerald-400 shrink-0">Auto</span>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">
                Description
              </label>
              <textarea
                rows={3}
                maxLength={500}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Décrivez brièvement ce que règle votre client (facultatif)..."
                className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] focus:bg-white dark:focus:bg-slate-900 night:focus:bg-[#0B1224] focus:border-[#1D63ED] focus:outline-none"
              />
            </div>

            {error && <p className="text-xs text-red-700 dark:text-red-300 night:text-red-300 bg-red-50 dark:bg-red-950/50 night:bg-red-950/50 border border-red-200 dark:border-red-900 night:border-red-900 p-3 rounded-xl">{error}</p>}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-4 py-2.5 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#1E2E4F] text-[#0B1F3A] dark:text-slate-200 night:text-[#E8F0FF] rounded-[12px] hover:bg-[#F7F8FC] dark:hover:bg-slate-800 night:hover:bg-[#101A33] cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 text-xs font-semibold bg-[#1D63ED] text-white rounded-[12px] hover:bg-[#1752C9] transition-colors cursor-pointer"
              >
                {saving ? 'Génération...' : 'Générer le lien et le QR Code'}
              </button>
            </div>
          </form>
        </DashboardPanelCard>
      )}

      {activeQrLink && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
          <QrCodeCanvas
            url={`${window.location.origin}/pay/${activeQrLink.token}`}
            title={activeQrLink.title}
            reference={activeQrLink.reference}
            amountLabel={
              activeQrLink.amountMode === 'FLEXIBLE'
                ? `Montant libre (${activeQrLink.currency})`
                : formatMoney(activeQrLink.amount, activeQrLink.currency)
            }
          />
          <DashboardPanelCard
            title="Lien prêt à partager"
            subtitle={`Token sécurisé : ${activeQrLink.token}`}
          >
            <div className="space-y-4 no-print">
              <p className="text-sm text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                Partagez le lien ou imprimez son QR Code BRIDGE pour encaisser vos clients sans délai.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate(`/pay/${activeQrLink.token}`)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-[#1D63ED] text-white rounded-xl hover:bg-[#0B1F3A] dark:hover:bg-blue-500 night:hover:bg-blue-500 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Tester la page de paiement
                </button>
                <button
                  type="button"
                  onClick={() => setActiveQrLink(null)}
                  className="px-4 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#25365C] text-[#0B1F3A] dark:text-slate-200 night:text-[#E6EEFF] rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#101A33] cursor-pointer"
                >
                  Fermer l’aperçu QR
                </button>
              </div>
            </div>
          </DashboardPanelCard>
        </div>
      )}

      <DashboardFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher par titre, référence ou token..."
        filters={
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'DISABLED')}
            className="px-3.5 py-2.5 text-xs font-medium border border-slate-200 dark:border-slate-700 night:border-[#1E2E4F] rounded-[12px] bg-[#F7F8FC] dark:bg-[#0E1627] night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E8F0FF]"
          >
            <option value="ALL">Tous les statuts</option>
            <option value="ACTIVE">Actifs</option>
            <option value="DISABLED">Désactivés</option>
          </select>
        }
      />

      <DashboardPanelCard
        title="Mes liens de paiement"
        subtitle={`${filteredLinks.length} lien(s) affiché(s)`}
        noPadding
      >
        {filteredLinks.length === 0 ? (
          <DashboardEmptyState
            icon={QrCode}
            message={
              paymentLinks.length === 0
                ? 'Vous n’avez pas encore créé de lien de paiement.'
                : 'Aucun lien ne correspond à votre recherche.'
            }
            action={
              paymentLinks.length === 0 ? (
                <button
                  type="button"
                  onClick={() => setShowForm(true)}
                  className="px-4 py-2.5 text-xs font-semibold bg-[#1D63ED] text-white rounded-[12px] hover:bg-[#1752C9] cursor-pointer"
                >
                  Créer mon premier lien QR
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F7F8FC] dark:bg-[#0E1627] night:bg-[#070D1B] border-b border-slate-100 dark:border-slate-800 night:border-[#192847] text-xs font-medium text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                <tr>
                  <th className="px-4 py-3">Produit / Service</th>
                  <th className="px-4 py-3">Référence</th>
                  <th className="px-4 py-3 text-right">Montant</th>
                  <th className="px-4 py-3">Statut</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 night:divide-[#1E2E4F]">
                {filteredLinks.map((lnk) => (
                  <tr key={lnk.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/60 night:hover:bg-[#101A33] transition-colors">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">{lnk.title}</p>
                      <p className="text-xs font-mono text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                        /pay/{lnk.token} · {lnk.usageType === 'SINGLE' ? 'Usage unique' : 'Multi-usages'}
                        {lnk.expiresAt ? ` · Exp. ${new Date(lnk.expiresAt).toLocaleDateString('fr-FR')}` : ''}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">{lnk.reference}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                      {lnk.amountMode === 'FLEXIBLE'
                        ? lnk.amount > 0
                          ? `Modifiable (~${formatMoney(lnk.amount, lnk.currency)})`
                          : `Modifiable (${lnk.currency})`
                        : formatMoney(lnk.amount, lnk.currency)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText status={lnk.status} />
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => setActiveQrLink(lnk)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#25365C] text-[#0B1F3A] dark:text-slate-200 night:text-[#E6EEFF] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 night:hover:bg-[#101A33] cursor-pointer"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        QR
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate(`/app/payment-links/${lnk.id}`)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#25365C] text-[#0B1F3A] dark:text-slate-200 night:text-[#E6EEFF] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 night:hover:bg-[#101A33] cursor-pointer"
                      >
                        <BarChart2 className="w-3.5 h-3.5" />
                        Stats
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleStatus(lnk)}
                        className="px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] hover:text-[#0B1F3A] dark:hover:text-white night:hover:text-white cursor-pointer"
                      >
                        {lnk.status === 'ACTIVE' ? 'Désactiver' : 'Activer'}
                      </button>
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
