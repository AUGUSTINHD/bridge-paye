import React, { useEffect, useState, useCallback, useRef } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import {
  Lock,
  CreditCard,
  AlertCircle,
  Printer,
  Clock3,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { db } from '../../lib/firebase.ts';
import { PAYMENT_METHODS, formatMoney } from '../../data/catalog.ts';
import { BrigeLogo } from '../../components/BrigeLogo.tsx';
import {
  BridgeSkeleton,
  PaymentProgressSteps,
  PaymentStatusBanner,
} from '../../components/FintechMotion.tsx';
import type { PublicPaymentLink } from '../../types/brige.ts';

interface PublicPaymentPageProps {
  token: string;
  onNavigate: (path: string) => void;
}

interface GuestReceiptState {
  reference: string;
  providerReference: string;
  amount: number;
  currency: string;
  method: string;
  payerName: string;
  payerPhone?: string;
  paidAt?: string;
  createdAt?: string;
  mode?: string;
  status: 'PENDING' | 'COMPLETED' | 'FAILED';
  checkoutUrl?: string;
  verified?: boolean;
}

const CHANNEL_OPTIONS = PAYMENT_METHODS.filter((m) =>
  ['MTN_MOMO', 'ORANGE_MONEY', 'VISA_MASTERCARD'].includes(m.id),
);

export const PublicPaymentPage: React.FC<PublicPaymentPageProps> = ({ token, onNavigate }) => {
  const [link, setLink] = useState<PublicPaymentLink | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [customAmount, setCustomAmount] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [method, setMethod] = useState(CHANNEL_OPTIONS[0]?.id || 'MTN_MOMO');
  const [payerName, setPayerName] = useState('');
  const [payerPhone, setPayerPhone] = useState('');
  const [paying, setPaying] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<GuestReceiptState | null>(null);
  const pollRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    const loadLink = async () => {
      setLoading(true);
      setError(null);
      try {
        const snap = await getDoc(doc(db, 'public_payment_links', token));
        if (!snap.exists()) {
          if (active) setError('Ce lien de paiement BRIDGE est introuvable ou a été supprimé.');
        } else {
          const data = snap.data() as PublicPaymentLink;
          if (active) {
            setLink(data);
            setQuantity(data.quantity || 1);
            setCustomAmount(String(data.amount || ''));
          }
        }
      } catch {
        if (active) {
          setError('Impossible de charger les informations de ce lien BRIDGE.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadLink();
    return () => {
      active = false;
    };
  }, [token]);

  const isCard = method === 'VISA_MASTERCARD' || method === 'BANK_CARD';
  const unitAmount = link
    ? link.amountMode === 'FLEXIBLE'
      ? Math.max(0, Number(customAmount) || 0)
      : link.amount
    : 0;
  const totalAmount = Math.round(unitAmount * Math.max(1, quantity) * 100) / 100;

  const isExpired = Boolean(link?.expiresAt && new Date(link.expiresAt).getTime() < Date.now());
  const isSingleUsed =
    String((link as (PublicPaymentLink & { usageType?: string }) | null)?.usageType || 'MULTIPLE').toUpperCase() === 'SINGLE' &&
    Number(link?.paymentsCount || 0) > 0;
  const isUnavailable = !link || link.status !== 'ACTIVE' || isExpired || isSingleUsed;

  const verifyPayment = useCallback(
    async (providerReference: string, silent = false) => {
      if (!silent) setVerifying(true);
      try {
        const res = await fetch('/api/payments/guest-verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ providerReference, token }),
        });
        const data = await res.json();
        if (!res.ok) {
          if (!silent) setError(data.error || 'Vérification temporairement indisponible.');
          return;
        }
        if (data.status === 'COMPLETED' && data.verified) {
          setReceipt((prev) =>
            prev
              ? {
                  ...prev,
                  ...data.receipt,
                  status: 'COMPLETED',
                  verified: true,
                }
              : data.receipt,
          );
          setStatusMessage(data.message || 'Paiement vérifié et confirmé par BRIDGE.');
          setError(null);
        } else if (data.status === 'FAILED') {
          setReceipt((prev) =>
            prev ? { ...prev, status: 'FAILED', verified: false } : prev,
          );
          setStatusMessage(data.message || 'Paiement refusé ou expiré.');
        } else if (!silent) {
          setStatusMessage(data.message || 'Paiement toujours en attente de validation.');
        }
      } catch {
        if (!silent) setError('Vérification momentanément impossible. Réessayez dans quelques secondes.');
      } finally {
        if (!silent) setVerifying(false);
      }
    },
    [token],
  );

  const receiptRef = receipt?.providerReference || '';
  const receiptStatus = receipt?.status || '';

  // Auto-poll server verification every 2.5s (first 90s), then 5s while PENDING — plus instant check on tab return
  useEffect(() => {
    if (receiptStatus !== 'PENDING' || !receiptRef) {
      if (pollRef.current) {
        window.clearTimeout(pollRef.current);
        pollRef.current = null;
      }
      return;
    }
    let cancelled = false;
    let attempts = 0;
    const runCheck = () => {
      if (cancelled) return;
      void verifyPayment(receiptRef, true);
    };
    const scheduleNext = () => {
      if (cancelled) return;
      const delayMs = attempts < 36 ? 2500 : 5000;
      pollRef.current = window.setTimeout(async () => {
        attempts += 1;
        await verifyPayment(receiptRef, true);
        scheduleNext();
      }, delayMs);
    };
    scheduleNext();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        runCheck();
      }
    };
    window.addEventListener('focus', runCheck);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', runCheck);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (pollRef.current) {
        window.clearTimeout(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [receiptRef, receiptStatus, verifyPayment]);

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!link || isUnavailable) return;
    if (totalAmount < 100) {
      setError('Veuillez indiquer un montant valide (minimum 100 XAF).');
      return;
    }
    if (!isCard && payerPhone.replace(/[^\d]/g, '').length < 8) {
      setError('Veuillez saisir un numéro Mobile Money valide pour recevoir la validation.');
      return;
    }

    setPaying(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/payments/guest-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: link.token,
          amount: unitAmount,
          quantity: Math.max(1, quantity),
          method,
          payerName: payerName.trim(),
          payerPhone: payerPhone.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Paiement refusé.');

      setReceipt({
        ...data.receipt,
        status: data.status === 'FAILED' ? 'FAILED' : 'PENDING',
        checkoutUrl: data.checkoutUrl,
        verified: false,
      });
      setStatusMessage(
        data.message ||
          'Demande envoyée. La confirmation BRIDGE s’affichera automatiquement dès validation.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l’initialisation du paiement.');
    } finally {
      setPaying(false);
    }
  };

  const inputClass =
    'w-full px-4 py-3 text-sm text-[#061224] dark:text-white night:text-[#E8F0FF] placeholder:text-slate-400 border border-[#DCE5F4] dark:border-[#1E3354] night:border-[#1A2D50] rounded-[14px] bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] focus:bg-white dark:focus:bg-[#0D1A30] focus:border-[#1565FF] focus:outline-none transition-colors';

  return (
    <div className="min-h-screen bg-[#F4F7FB] dark:bg-[#071121] night:bg-[#030916] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] py-8 sm:py-14 px-4">
      <div className="max-w-xl mx-auto bridge-fade-up">
        <div className="flex items-center justify-between mb-6">
          <button type="button" onClick={() => onNavigate('/')} className="cursor-pointer">
            <BrigeLogo size="md" />
          </button>
          <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white dark:bg-[#0D1A30] border border-[#E2E9F5] dark:border-[#1B2F52] text-xs font-semibold text-slate-600 dark:text-slate-300 shadow-xs">
            <Lock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            Paiement sécurisé BRIDGE
          </span>
        </div>

        {loading && (
          <div className="bg-white dark:bg-[#0D1A30] night:bg-[#081226] border border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] rounded-[28px] p-7 space-y-4 shadow-[0_20px_50px_rgba(6,18,36,0.08)]">
            <BridgeSkeleton className="h-5 w-1/3" />
            <BridgeSkeleton className="h-8 w-2/3" />
            <BridgeSkeleton className="h-16 w-full" />
            <BridgeSkeleton className="h-12 w-full" />
            <BridgeSkeleton className="h-11 w-full" />
          </div>
        )}

        {!loading && error && !link && (
          <div className="bg-white dark:bg-[#0D1A30] night:bg-[#081226] border border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] rounded-[28px] p-8 text-center shadow-[0_20px_50px_rgba(6,18,36,0.08)]">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center mb-4">
              <AlertCircle className="w-7 h-7" />
            </div>
            <h1 className="font-display text-xl font-bold">Lien indisponible</h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{error}</p>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="mt-6 px-6 py-3 text-sm font-semibold bg-[#1565FF] hover:bg-[#0D4FD6] text-white rounded-full cursor-pointer transition-colors shadow-[0_8px_20px_rgba(21,101,255,0.28)]"
            >
              Retour à l’accueil BRIDGE
            </button>
          </div>
        )}

        {!loading && link && receipt && (
          <div className="bg-white dark:bg-[#0D1A30] night:bg-[#081226] border border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] rounded-[28px] p-6 sm:p-8 space-y-5 shadow-[0_24px_60px_rgba(6,18,36,0.09)]">
            <PaymentProgressSteps
              activeStep={receipt.status === 'COMPLETED' ? 3 : 2}
              status={receipt.status}
              labels={['Créée', 'Validation', 'Confirmé']}
            />

            <PaymentStatusBanner
              status={receipt.status}
              title={
                receipt.status === 'COMPLETED'
                  ? 'Paiement confirmé par BRIDGE'
                  : receipt.status === 'FAILED'
                    ? 'Paiement non abouti'
                    : 'Validation en attente'
              }
              message={
                receipt.status === 'COMPLETED'
                  ? 'Votre règlement a été vérifié et crédité automatiquement sur le compte BRIDGE du marchand.'
                  : statusMessage ||
                    'Validez simplement la demande sur votre téléphone : le compte du marchand sera crédité automatiquement sans rien cliquer.'
              }
              reference={receipt.reference}
            />

            {receipt.status === 'PENDING' && receipt.checkoutUrl && (
              <div className="p-4 bg-[#EEF4FF] dark:bg-[#1565FF]/15 border border-[#C7DCFF] dark:border-[#1565FF]/35 rounded-[18px] space-y-2.5">
                <p className="text-xs text-slate-700 dark:text-blue-100">
                  Finalisez votre règlement par carte bancaire via notre page sécurisée :
                </p>
                <a
                  href={receipt.checkoutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold bg-[#1565FF] hover:bg-[#0D4FD6] text-white rounded-full shadow-[0_6px_16px_rgba(21,101,255,0.28)]"
                >
                  <CreditCard className="w-4 h-4" />
                  Finaliser le paiement
                </a>
              </div>
            )}

            <div className="border-t border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] py-4 space-y-2.5 text-sm">
              {receipt.status === 'PENDING' && !receipt.checkoutUrl && (
                <div className="p-4 bg-[#EEF4FF] dark:bg-[#1565FF]/15 border border-[#C7DCFF] dark:border-[#1565FF]/35 rounded-[18px] text-xs text-[#061224] dark:text-blue-100 space-y-1.5">
                  <p className="font-semibold flex items-center gap-2">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#1565FF] dark:text-sky-400 shrink-0" />
                    Détection et crédit automatiques actifs — aucune action requise après validation.
                  </p>
                  <p className="opacity-90">
                    Demande envoyée sur le numéro{' '}
                    <span className="font-mono font-bold">{receipt.payerPhone || payerPhone || 'indiqué'}</span>.
                  </p>
                  <p className="opacity-85">
                    Si la notification ne s’affiche pas automatiquement sur le téléphone :{' '}
                    {receipt.method === 'MTN_MOMO'
                      ? 'composez *126# pour approuver la demande MTN MoMo.'
                      : receipt.method === 'ORANGE_MONEY'
                        ? 'composez #150*50# ou ouvrez l’application Orange Money pour valider.'
                        : 'vérifiez les notifications Mobile Money sur le téléphone.'}
                  </p>
                </div>
              )}

              <div className="flex justify-between gap-4">
                <span className="text-slate-500 dark:text-slate-400">Marchand</span>
                <span className="font-semibold text-right">{link.sellerName}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-500 dark:text-slate-400">Objet</span>
                <span className="font-medium text-right">{link.title}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-500 dark:text-slate-400">Payeur</span>
                <span className="text-right">{receipt.payerName}</span>
              </div>
              {(receipt.payerPhone || payerPhone) && (
                <div className="flex justify-between gap-4">
                  <span className="text-slate-500 dark:text-slate-400">Numéro débité</span>
                  <span className="font-mono font-semibold text-right">
                    {receipt.payerPhone || payerPhone}
                  </span>
                </div>
              )}
              <div className="flex justify-between gap-4">
                <span className="text-slate-500 dark:text-slate-400">Méthode</span>
                <span className="text-right">
                  {CHANNEL_OPTIONS.find((m) => m.id === receipt.method)?.label || receipt.method}
                </span>
              </div>
              <div className="flex justify-between items-center pt-3 border-t border-[#E2E9F5] dark:border-[#1B2F52]">
                <span className="font-semibold">Montant</span>
                <span className="font-mono font-extrabold text-xl text-[#061224] dark:text-white tabular-nums">
                  {formatMoney(receipt.amount, receipt.currency)}
                </span>
              </div>
            </div>

            {error && (
              <p className="text-xs font-medium text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-[14px] px-4 py-3">
                {error}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 no-print">
              {receipt.status === 'PENDING' ? (
                <button
                  type="button"
                  disabled={verifying}
                  onClick={() => void verifyPayment(receipt.providerReference, false)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-[#061224] dark:text-slate-200 border border-[#DCE5F4] dark:border-[#1E3354] rounded-full hover:bg-[#F4F7FB] dark:hover:bg-[#132544] disabled:opacity-60 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} />
                  {verifying ? 'Actualisation...' : 'Actualiser le statut'}
                </button>
              ) : receipt.status === 'COMPLETED' ? (
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold border border-[#DCE5F4] dark:border-[#1E3354] rounded-full hover:bg-[#F4F7FB] dark:hover:bg-[#132544] cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  Imprimer le reçu
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setReceipt(null);
                    setError(null);
                  }}
                  className="px-5 py-2.5 text-xs font-bold bg-[#1565FF] hover:bg-[#0D4FD6] text-white rounded-full cursor-pointer"
                >
                  Réessayer
                </button>
              )}

              <button
                type="button"
                onClick={() => onNavigate('/')}
                className="px-5 py-2.5 text-xs font-semibold bg-[#061224] dark:bg-[#132544] text-white rounded-full hover:bg-[#0C234B] cursor-pointer"
              >
                Terminer
              </button>
            </div>
          </div>
        )}

        {!loading && link && !receipt && (
          <div className="bg-white dark:bg-[#0D1A30] night:bg-[#081226] border border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] rounded-[28px] overflow-hidden shadow-[0_24px_60px_rgba(6,18,36,0.09)] dark:shadow-none">
            {link.imageUrl && (
              <div className="h-44 bg-slate-100 dark:bg-slate-800 border-b border-[#E2E9F5] dark:border-[#1B2F52]">
                <img
                  src={link.imageUrl}
                  alt={link.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            )}

            {/* Midnight Navy Executive Merchant Header */}
            <div className="relative overflow-hidden bg-gradient-to-br from-[#061224] via-[#0A1E3D] to-[#0E2C5E] px-6 sm:px-8 py-6 text-white">
              <div className="pointer-events-none absolute -top-12 -right-12 w-44 h-44 rounded-full bg-[#1565FF]/30 blur-3xl" />
              <div className="relative flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-semibold text-[#38BDF8]">
                  {link.sellerName}
                </span>
                {link.expiresAt && !isExpired && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-100/80">
                    <Clock3 className="w-3.5 h-3.5" />
                    Expire le {new Date(link.expiresAt).toLocaleDateString('fr-FR')}
                  </span>
                )}
              </div>
              <h1 className="relative mt-3 font-display text-2xl font-bold tracking-tight">{link.title}</h1>
              {link.description && (
                <p className="relative mt-1.5 text-sm text-blue-100/80 leading-relaxed">
                  {link.description}
                </p>
              )}
              {!isUnavailable && (
                <div className="relative mt-5 pt-4 border-t border-white/15 flex items-baseline justify-between gap-3">
                  <span className="text-xs font-medium text-blue-100/75">Total à régler</span>
                  <span className="font-mono text-2xl sm:text-[28px] font-extrabold tracking-tight tabular-nums text-white">
                    {formatMoney(totalAmount, link.currency)}
                  </span>
                </div>
              )}
            </div>

            <div className="p-6 sm:p-8">
              {isUnavailable ? (
                <div className="p-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-[16px] text-sm text-amber-800 dark:text-amber-300">
                  {isSingleUsed
                    ? 'Ce lien à usage unique a déjà été payé et ne peut plus être réutilisé.'
                    : isExpired
                      ? 'Ce lien de paiement a expiré.'
                      : 'Ce lien de paiement n’est plus actif.'}
                </div>
              ) : (
                <form onSubmit={handlePay} className="space-y-5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      {link.amountMode === 'FLEXIBLE'
                        ? `Montant à payer (${link.currency})`
                        : `Montant (${link.currency})`}
                    </label>
                    {link.amountMode === 'FLEXIBLE' ? (
                      <input
                        type="number"
                        min={100}
                        required
                        value={customAmount}
                        onChange={(e) => setCustomAmount(e.target.value)}
                        placeholder={`Ex. 5000 ${link.currency}`}
                        className={`${inputClass} font-mono tabular-nums font-semibold`}
                      />
                    ) : (
                      <div className="px-4 py-3 text-sm font-mono font-bold tabular-nums bg-[#F4F7FB] dark:bg-[#091426] border border-[#DCE5F4] dark:border-[#1E3354] rounded-[14px]">
                        {formatMoney(link.amount, link.currency)}
                      </div>
                    )}
                  </div>

                  <div className="p-4 bg-[#F4F7FB] dark:bg-[#091426] border border-[#E2E9F5] dark:border-[#1B2F52] rounded-[18px] space-y-2 text-xs">
                    <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                      <span>Frais de service</span>
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        0 {link.currency} (offerts par BRIDGE)
                      </span>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-[#E2E9F5] dark:border-[#1B2F52]">
                      <span className="text-sm font-semibold">Total à payer</span>
                      <span className="text-lg font-mono font-extrabold tabular-nums text-[#061224] dark:text-white">
                        {formatMoney(totalAmount, link.currency)}
                      </span>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-2">
                      Moyen de paiement
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {CHANNEL_OPTIONS.map((m) => {
                        const selected = method === m.id;
                        const shortLabel =
                          m.id === 'MTN_MOMO'
                            ? 'MTN MoMo'
                            : m.id === 'ORANGE_MONEY'
                              ? 'Orange Money'
                              : 'Carte bancaire';
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              setMethod(m.id);
                              setError(null);
                            }}
                            className={`px-3.5 py-3 rounded-[16px] border text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                              selected
                                ? 'border-[#1565FF] bg-[#1565FF] text-white shadow-[0_8px_20px_rgba(21,101,255,0.28)]'
                                : 'border-[#DCE5F4] dark:border-[#1E3354] night:border-[#1A2D50] bg-white dark:bg-[#091426] night:bg-[#050C1B] text-[#061224] dark:text-slate-200 night:text-[#E8F0FF] hover:border-[#1565FF]'
                            }`}
                          >
                            {m.id === 'VISA_MASTERCARD' ? (
                              <CreditCard className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <Smartphone className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span>{shortLabel}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {!isCard && (
                    <div className="p-4 rounded-[18px] border border-[#1565FF]/35 bg-[#EEF4FF]/80 dark:bg-[#1565FF]/15 night:bg-[#0B1C3A] space-y-2.5">
                      <label
                        htmlFor="bridge-link-phone"
                        className="block text-xs font-bold text-[#061224] dark:text-blue-100 night:text-white"
                      >
                        Numéro de téléphone {method === 'ORANGE_MONEY' ? 'Orange Money' : 'MTN Mobile Money'} *
                      </label>
                      <div className="relative">
                        <Smartphone className="w-4 h-4 text-[#1565FF] dark:text-sky-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="bridge-link-phone"
                          type="tel"
                          inputMode="tel"
                          autoComplete="tel"
                          required
                          value={payerPhone}
                          onChange={(e) => setPayerPhone(e.target.value)}
                          placeholder="Ex. 659214154 ou +237659214154"
                          className="w-full pl-10 pr-4 py-3 text-sm font-mono font-semibold text-[#061224] dark:text-white night:text-[#E8F0FF] placeholder:text-slate-400 border border-[#C7DCFF] dark:border-[#1E3354] night:border-[#24375C] rounded-[14px] bg-white dark:bg-[#091426] night:bg-[#050C1B] focus:border-[#1565FF] focus:outline-none"
                        />
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                        Une demande de confirmation directe sera envoyée sur ce numéro pour valider le paiement.
                      </p>
                      {(() => {
                        const digits = payerPhone.replace(/[^\d]/g, '').replace(/^237/, '');
                        if (digits.length < 3 || !digits.startsWith('6')) return null;
                        const prefix = Number(digits.slice(0, 3));
                        const detected: 'MTN_MOMO' | 'ORANGE_MONEY' | null =
                          (prefix >= 650 && prefix <= 654) ||
                          (prefix >= 670 && prefix <= 679) ||
                          (prefix >= 680 && prefix <= 683)
                            ? 'MTN_MOMO'
                            : (prefix >= 655 && prefix <= 659) ||
                                (prefix >= 686 && prefix <= 689) ||
                                (prefix >= 690 && prefix <= 699)
                              ? 'ORANGE_MONEY'
                              : null;
                        if (!detected || detected === method) return null;
                        return (
                          <div className="p-3 rounded-[14px] bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 text-[11px] text-amber-950 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
                            <span>
                              Le préfixe <span className="font-mono font-bold">{digits.slice(0, 3)}</span> correspond à{' '}
                              <span className="font-bold">
                                {detected === 'MTN_MOMO' ? 'MTN Mobile Money' : 'Orange Money'}
                              </span>.
                            </span>
                            <button
                              type="button"
                              onClick={() => setMethod(detected)}
                              className="px-3 py-1 rounded-full bg-amber-600 text-white font-bold hover:bg-amber-700 cursor-pointer shrink-0"
                            >
                              Changer
                            </button>
                          </div>
                        );
                      })()}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                      Nom complet
                    </label>
                    <input
                      type="text"
                      required
                      value={payerName}
                      onChange={(e) => setPayerName(e.target.value)}
                      placeholder="Ex. Awa Diop"
                      className={inputClass}
                    />
                  </div>

                  {error && (
                    <p className="text-xs font-medium text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-[14px] px-4 py-3">
                      {error}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={paying}
                    className="w-full py-4 px-5 text-sm font-bold bg-[#1565FF] text-white rounded-full hover:bg-[#0D4FD6] transition-all flex items-center justify-center gap-2 cursor-pointer shadow-[0_12px_28px_rgba(21,101,255,0.32)] disabled:opacity-60"
                  >
                    {paying ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        Initialisation sécurisée...
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4" />
                        Payer {formatMoney(totalAmount, link.currency)}
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
