import React, { useEffect, useState, useCallback, useRef } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import {
  CheckCircle2,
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
  const [payerEmail, setPayerEmail] = useState('');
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
          payerEmail: payerEmail.trim(),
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

  return (
    <div className="min-h-screen bg-[#F7F8FC] dark:bg-[#0A0F1D] night:bg-[#040814] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] py-8 sm:py-14 px-4">
      <div className="max-w-xl mx-auto bridge-fade-up">
        <div className="flex items-center justify-between mb-6">
          <button type="button" onClick={() => onNavigate('/')} className="cursor-pointer">
            <BrigeLogo size="md" />
          </button>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
            <Lock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            Paiement sécurisé BRIDGE
          </span>
        </div>

        {loading && (
          <div className="bg-white dark:bg-[#111829] night:bg-[#0A1122] border border-slate-200/75 dark:border-slate-800 night:border-[#192847] rounded-[22px] p-7 space-y-4 shadow-[0_8px_30px_rgba(11,31,58,0.05)]">
            <BridgeSkeleton className="h-5 w-1/3" />
            <BridgeSkeleton className="h-8 w-2/3" />
            <BridgeSkeleton className="h-16 w-full" />
            <BridgeSkeleton className="h-12 w-full" />
            <BridgeSkeleton className="h-11 w-full" />
          </div>
        )}

        {!loading && error && !link && (
          <div className="bg-white dark:bg-[#111829] night:bg-[#0A1122] border border-slate-200/75 dark:border-slate-800 night:border-[#192847] rounded-[22px] p-8 text-center shadow-[0_8px_30px_rgba(11,31,58,0.05)]">
            <AlertCircle className="w-9 h-9 text-red-600 dark:text-red-400 mx-auto mb-3" />
            <h1 className="font-display text-xl font-semibold">Lien indisponible</h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{error}</p>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="mt-5 px-5 py-2.5 text-sm font-semibold bg-[#1D63ED] hover:bg-[#0B1F3A] text-white rounded-[12px] cursor-pointer transition-colors"
            >
              Retour à l’accueil BRIDGE
            </button>
          </div>
        )}

        {!loading && link && receipt && (
          <div className="bg-white dark:bg-[#111829] night:bg-[#0A1122] border border-slate-200/75 dark:border-slate-800 night:border-[#192847] rounded-[22px] p-6 sm:p-8 space-y-5 shadow-[0_8px_30px_rgba(11,31,58,0.05)]">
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
              <div className="p-4 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-xl space-y-2.5">
                <p className="text-xs text-slate-700 dark:text-blue-100">
                  Finalisez votre règlement par carte bancaire via notre page sécurisée :
                </p>
                <a
                  href={receipt.checkoutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold bg-[#1D63ED] hover:bg-blue-500 text-white rounded-xl"
                >
                  <CreditCard className="w-4 h-4" />
                  Finaliser le paiement
                </a>
              </div>
            )}

            <div className="border-t border-b border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] py-4 space-y-2.5 text-sm">
              {receipt.status === 'PENDING' && !receipt.checkoutUrl && (
                <div className="p-4 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-xl text-xs text-blue-950 dark:text-blue-100 space-y-1.5">
                  <p className="font-semibold flex items-center gap-2">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#1D63ED] dark:text-blue-400 shrink-0" />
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
              <div className="flex justify-between items-center pt-2 border-t border-slate-100 dark:border-slate-800">
                <span className="font-semibold">Montant</span>
                <span className="font-mono font-bold text-lg text-[#0B1F3A] dark:text-slate-100 tabular-nums">
                  {formatMoney(receipt.amount, receipt.currency)}
                </span>
              </div>
            </div>

            {error && (
              <p className="text-xs font-medium text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-xl px-3.5 py-2.5">
                {error}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 no-print">
              {receipt.status === 'PENDING' ? (
                <button
                  type="button"
                  disabled={verifying}
                  onClick={() => void verifyPayment(receipt.providerReference, false)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} />
                  {verifying ? 'Actualisation...' : 'Actualiser le statut'}
                </button>
              ) : receipt.status === 'COMPLETED' ? (
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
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
                  className="px-4 py-2.5 text-xs font-bold bg-[#1D63ED] text-white rounded-xl cursor-pointer"
                >
                  Réessayer
                </button>
              )}

              <button
                type="button"
                onClick={() => onNavigate('/')}
                className="px-4 py-2.5 text-xs font-semibold bg-[#0B1F3A] dark:bg-slate-800 text-white rounded-xl cursor-pointer"
              >
                Terminer
              </button>
            </div>
          </div>
        )}

        {!loading && link && !receipt && (
          <div className="bg-white dark:bg-[#111829] night:bg-[#0A1122] border border-slate-200/75 dark:border-slate-800 night:border-[#192847] rounded-[22px] overflow-hidden shadow-[0_8px_30px_rgba(11,31,58,0.05)] dark:shadow-none">
            {link.imageUrl && (
              <div className="h-44 bg-slate-100 dark:bg-slate-800 border-b border-slate-200/75 dark:border-slate-800">
                <img
                  src={link.imageUrl}
                  alt={link.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            )}

            <div className="p-6 sm:p-8">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#1D63ED] dark:text-blue-400">
                  {link.sellerName}
                </p>
                {link.expiresAt && !isExpired && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <Clock3 className="w-3.5 h-3.5" />
                    Expire le {new Date(link.expiresAt).toLocaleDateString('fr-FR')}
                  </span>
                )}
              </div>
              <h1 className="mt-1.5 font-display text-2xl font-semibold">{link.title}</h1>
              {link.description && (
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {link.description}
                </p>
              )}

              {isUnavailable ? (
                <div className="mt-6 p-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl text-sm text-amber-800 dark:text-amber-300">
                  {isSingleUsed
                    ? 'Ce lien à usage unique a déjà été payé et ne peut plus être réutilisé.'
                    : isExpired
                      ? 'Ce lien de paiement a expiré.'
                      : 'Ce lien de paiement n’est plus actif.'}
                </div>
              ) : (
                <form onSubmit={handlePay} className="mt-6 space-y-4">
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
                        className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-300 dark:border-slate-700 rounded-xl focus:border-[#1D63ED] focus:outline-none"
                      />
                    ) : (
                      <div className="px-3.5 py-2.5 text-sm font-mono font-bold tabular-nums bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl">
                        {formatMoney(link.amount, link.currency)}
                      </div>
                    )}
                  </div>

                  <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl space-y-2 text-xs">
                    <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                      <span>Frais de service</span>
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        0 {link.currency} (offerts par BRIDGE)
                      </span>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-700">
                      <span className="text-sm font-semibold">Total à payer</span>
                      <span className="text-xl font-mono font-extrabold tabular-nums">
                        {formatMoney(totalAmount, link.currency)}
                      </span>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-2">
                      Moyen de paiement
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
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
                            className={`px-3 py-2.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                              selected
                                ? 'border-[#1D63ED] bg-[#1D63ED] text-white'
                                : 'border-slate-300 dark:border-slate-700 night:border-[#1E2E4F] bg-white dark:bg-slate-950 night:bg-[#070D1D] text-[#0B1F3A] dark:text-slate-200 night:text-[#E6EEFF] hover:border-[#1D63ED]'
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

                  {!isCard ? (
                    <div className="p-4 rounded-xl border-2 border-[#1D63ED]/40 bg-blue-50/70 dark:bg-blue-950/35 night:bg-[#0D1A36] space-y-2">
                      <label
                        htmlFor="bridge-link-phone"
                        className="block text-xs font-bold text-[#0B1F3A] dark:text-blue-100 night:text-white"
                      >
                        Numéro de téléphone {method === 'ORANGE_MONEY' ? 'Orange Money' : 'MTN Mobile Money'} *
                      </label>
                      <div className="relative">
                        <Smartphone className="w-4 h-4 text-[#1D63ED] dark:text-blue-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="bridge-link-phone"
                          type="tel"
                          inputMode="tel"
                          autoComplete="tel"
                          required
                          value={payerPhone}
                          onChange={(e) => setPayerPhone(e.target.value)}
                          placeholder="Ex. 659214154 ou +237659214154"
                          className="w-full pl-9 pr-3.5 py-3 text-sm font-mono font-semibold text-[#0B1F3A] dark:text-white night:text-[#E6EEFF] placeholder:text-slate-400 border border-slate-300 dark:border-slate-700 night:border-[#24375C] rounded-xl bg-white dark:bg-slate-950 night:bg-[#070D1D] focus:border-[#1D63ED] focus:outline-none"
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
                          <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 text-[11px] text-amber-950 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
                            <span>
                              Le préfixe <span className="font-mono font-bold">{digits.slice(0, 3)}</span> correspond à{' '}
                              <span className="font-bold">
                                {detected === 'MTN_MOMO' ? 'MTN Mobile Money' : 'Orange Money'}
                              </span>.
                            </span>
                            <button
                              type="button"
                              onClick={() => setMethod(detected)}
                              className="px-2.5 py-1 rounded-lg bg-amber-600 text-white font-bold hover:bg-amber-700 cursor-pointer shrink-0"
                            >
                              Changer
                            </button>
                          </div>
                        );
                      })()}
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                        E-mail pour le reçu *
                      </label>
                      <input
                        type="email"
                        required
                        value={payerEmail}
                        onChange={(e) => setPayerEmail(e.target.value)}
                        placeholder="client@exemple.com"
                        className="w-full px-3.5 py-2.5 text-sm text-[#0B1F3A] dark:text-white night:text-[#E6EEFF] placeholder:text-slate-400 border border-slate-300 dark:border-slate-700 night:border-[#24375C] rounded-xl bg-white dark:bg-slate-950 night:bg-[#070D1D] focus:border-[#1D63ED] focus:outline-none"
                      />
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
                      className="w-full px-3.5 py-2.5 text-sm text-[#0B1F3A] dark:text-white night:text-[#E6EEFF] placeholder:text-slate-400 border border-slate-300 dark:border-slate-700 night:border-[#24375C] rounded-xl bg-white dark:bg-slate-950 night:bg-[#070D1D] focus:border-[#1D63ED] focus:outline-none"
                    />
                  </div>

                  {!isCard && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        E-mail pour le reçu (facultatif)
                      </label>
                      <input
                        type="email"
                        value={payerEmail}
                        onChange={(e) => setPayerEmail(e.target.value)}
                        placeholder="client@exemple.com"
                        className="w-full px-3.5 py-2.5 text-sm border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950 focus:border-[#1D63ED] focus:outline-none"
                      />
                    </div>
                  )}

                  {error && (
                    <p className="text-xs font-medium text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-xl px-3.5 py-2.5">
                      {error}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={paying}
                    className="w-full py-3.5 px-4 text-sm font-bold bg-[#1D63ED] text-white rounded-xl hover:bg-[#0B1F3A] dark:hover:bg-blue-500 transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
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
