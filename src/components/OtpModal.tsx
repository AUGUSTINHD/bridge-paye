import React, { useState, useEffect } from 'react';
import { KeyRound, ShieldCheck, X } from 'lucide-react';

interface OtpModalProps {
  open: boolean;
  target: string;
  channel?: 'SMS' | 'EMAIL';
  purpose: 'REGISTER' | 'LOGIN' | 'TRANSFER' | 'WITHDRAWAL' | 'PHONE_CHANGE' | 'EMAIL_CHANGE' | 'PASSWORD_RESET';
  title?: string;
  onVerified: () => void;
  onClose: () => void;
}

export const OtpModal: React.FC<OtpModalProps> = ({
  open,
  target,
  channel = 'EMAIL',
  purpose,
  title = 'Vérification de sécurité OTP',
  onVerified,
  onClose,
}) => {
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [demoHint, setDemoHint] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expiresIn, setExpiresIn] = useState<number>(300);

  const sendOtp = async () => {
    setLoading(true);
    setError(null);
    setCode('');
    try {
      const res = await fetch('/api/otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target, channel, purpose }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Impossible d’envoyer le code OTP.');
      setChallengeId(data.challengeId);
      setExpiresIn(data.expiresInSeconds || 300);
      setDemoHint(data.testMode && data.demoHintCode ? data.demoHintCode : null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur réseau OTP.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && target) {
      sendOtp();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, target, purpose]);

  useEffect(() => {
    if (!open || expiresIn <= 0) return;
    const timer = setInterval(() => {
      setExpiresIn((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [open, expiresIn]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challengeId || code.trim().length < 6) {
      setError('Veuillez saisir les 6 chiffres du code OTP.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeId, code: code.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.valid) {
        throw new Error(data.error || 'Code OTP invalide.');
      }
      onVerified();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec de vérification.');
    } finally {
      setLoading(false);
    }
  };

  const mins = Math.floor(expiresIn / 60);
  const secs = String(expiresIn % 60).padStart(2, '0');

  return (
    <div className="fixed inset-0 z-50 bg-[#061224]/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white dark:bg-[#0D1A30] night:bg-[#081226] border border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] rounded-[26px] max-w-md w-full p-6 sm:p-7 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#EEF4FF] dark:bg-[#1565FF]/15 text-[#1565FF] dark:text-sky-400 flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]">
                {title}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] mt-0.5">
                Canal {channel} · {target}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-[#F4F7FB] dark:hover:bg-[#132544] rounded-full cursor-pointer transition-colors"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {demoHint && (
          <div className="mt-4 p-3.5 bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] border border-[#DCE5F4] dark:border-[#1E3354] rounded-[16px] text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
            <span className="font-semibold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]">
              Mode Test OTP :
            </span>{' '}
            Aucun fournisseur SMS/SMTP externe configuré. Code généré :{' '}
            <span className="font-mono font-bold text-[#1565FF] dark:text-sky-400 tabular-nums">
              {demoHint}
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="otp-input"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5"
            >
              Code à 6 chiffres (expire dans {mins}:{secs})
            </label>
            <input
              id="otp-input"
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              placeholder="000000"
              className="w-full px-4 py-3 text-center text-2xl font-mono font-bold tracking-[0.35em] bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] text-[#061224] dark:text-white border border-[#DCE5F4] dark:border-[#1E3354] night:border-[#1A2D50] rounded-[16px] focus:outline-none focus:border-[#1565FF] focus:ring-2 focus:ring-[#1565FF]/25"
              autoFocus
            />
          </div>

          {error && (
            <p className="text-xs font-medium text-rose-700 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 rounded-[14px] px-3.5 py-2.5">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={sendOtp}
              disabled={loading}
              className="text-xs font-semibold text-[#1565FF] dark:text-sky-400 hover:underline cursor-pointer"
            >
              Renvoyer un code
            </button>
            <button
              type="submit"
              disabled={loading || code.length < 6}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-[#1565FF] hover:bg-[#0D4FD6] text-white rounded-full disabled:opacity-50 transition-colors cursor-pointer shadow-[0_8px_20px_rgba(21,101,255,0.28)]"
            >
              <ShieldCheck className="w-4 h-4" />
              {loading ? 'Vérification...' : 'Valider l’OTP'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
