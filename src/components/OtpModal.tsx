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
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-xl max-w-md w-full p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-[#1D4ED8] dark:text-blue-400 flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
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
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg cursor-pointer"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {demoHint && (
          <div className="mt-4 p-3 bg-slate-50 dark:bg-slate-800/70 night:bg-[#070D1B] border border-slate-200 dark:border-slate-700 night:border-[#1E2E4F] rounded-lg text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
            <span className="font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
              Mode Test OTP :
            </span>{' '}
            Aucun fournisseur SMS/SMTP externe configuré. Code généré :{' '}
            <span className="font-mono font-bold text-[#1D4ED8] dark:text-blue-400 tabular-nums">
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
              className="w-full px-3.5 py-2.5 text-center text-xl font-mono tracking-[0.35em] border border-slate-300 dark:border-slate-700 night:border-[#25365C] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              autoFocus
            />
          </div>

          {error && (
            <p className="text-xs font-medium text-red-700 dark:text-red-200 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={sendOtp}
              disabled={loading}
              className="text-xs font-semibold text-[#1D4ED8] dark:text-blue-400 hover:underline cursor-pointer"
            >
              Renvoyer un code
            </button>
            <button
              type="submit"
              disabled={loading || code.length < 6}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-[#0B1F3A] dark:bg-[#1D63ED] text-white rounded-lg hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-50 transition-colors cursor-pointer"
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
