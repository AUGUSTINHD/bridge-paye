import React, { useState } from 'react';
import { Lock, Mail, UserCheck, AlertCircle, CheckCircle2, Eye, X } from 'lucide-react';
import {
  authFetch,
  signInWithGoogle,
  signInWithEmail,
  signUpWithEmail,
  triggerEmailVerification,
  triggerPasswordReset,
} from '../../lib/firebase.ts';
import { DEFAULT_COUNTRIES } from '../../data/catalog.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { OtpModal } from '../../components/OtpModal.tsx';

interface AuthPagesProps {
  mode: 'login' | 'register' | 'forgot-password' | 'verify-otp' | 'verify-email' | 'admin-login';
  onNavigate: (path: string) => void;
}

export const AuthPages: React.FC<AuthPagesProps> = ({ mode, onNavigate }) => {
  const { firebaseUser, ensureUserWorkspace, isAdmin } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [otpOpen, setOtpOpen] = useState(false);
  const [otpTarget, setOtpTarget] = useState('');
  const [otpPurpose, setOtpPurpose] = useState<'REGISTER' | 'LOGIN' | 'PASSWORD_RESET'>('LOGIN');
  const [welcomeStatus, setWelcomeStatus] = useState<{
    sent: boolean;
    configured: boolean;
    reason?: string;
  } | null>(() => {
    try {
      const saved = sessionStorage.getItem('bridge_welcome_email_status');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [welcomePreviewHtml, setWelcomePreviewHtml] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  const [regForm, setRegForm] = useState({
    lastName: '',
    firstName: '',
    phone: '',
    email: '',
    country: 'CM',
    city: '',
    birthDate: '',
    password: '',
    confirmPassword: '',
    referralCode: '',
    acceptTerms: false,
  });

  const [standaloneOtpTarget, setStandaloneOtpTarget] = useState('');

  const handleGoogleAuth = async (targetAdmin = false) => {
    setLoading(true);
    setError(null);
    try {
      await signInWithGoogle();
      await ensureUserWorkspace();
      setLoading(false);
      onNavigate(targetAdmin ? '/admin/dashboard' : '/app/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec de connexion Google.');
      setLoading(false);
    }
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await signInWithEmail(loginEmail.trim(), loginPassword);
      await ensureUserWorkspace();
      setLoading(false);
      if (mode === 'admin-login') {
        onNavigate('/admin/dashboard');
      } else {
        onNavigate('/app/dashboard');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('operation-not-allowed')) {
        setError(
          'La connexion par e-mail/mot de passe n’est pas encore activée dans Firebase Console pour ce projet. Utilisez « Continuer avec Google » ci-dessus pour accéder immédiatement au tableau de bord.',
        );
      } else {
        setError('Identifiants invalides ou compte introuvable.');
      }
      setLoading(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!regForm.acceptTerms) {
      setError('Vous devez accepter les Conditions Générales d’Utilisation BRIDGE.');
      return;
    }
    if (regForm.password.length < 8) {
      setError('Le mot de passe doit contenir au moins 8 caractères.');
      return;
    }
    if (regForm.password !== regForm.confirmPassword) {
      setError('Les mots de passe ne correspondent pas.');
      return;
    }

    setLoading(true);
    try {
      const regOverrides = {
        firstName: regForm.firstName.trim(),
        lastName: regForm.lastName.trim(),
        phone: regForm.phone.trim(),
        email: regForm.email.trim(),
        country: regForm.country,
        city: regForm.city.trim(),
        birthDate: regForm.birthDate,
        referralCode: regForm.referralCode.trim(),
        phoneVerified: false,
      };
      sessionStorage.setItem('brige_pending_profile', JSON.stringify(regOverrides));
      await signUpWithEmail(regForm.email.trim(), regForm.password);
      void triggerEmailVerification().catch(() => {});
      await ensureUserWorkspace(regOverrides);
      try {
        const fullName = `${regOverrides.firstName} ${regOverrides.lastName}`.trim();
        const wRes = await authFetch('/api/email/welcome', {
          method: 'POST',
          body: JSON.stringify({ name: fullName }),
        });
        if (wRes.ok) {
          const wData = await wRes.json();
          const statusObj = {
            sent: Boolean(wData.sent || wData.duplicate),
            configured: Boolean(wData.configured),
            reason: typeof wData.reason === 'string' ? wData.reason : undefined,
          };
          setWelcomeStatus(statusObj);
          sessionStorage.setItem('bridge_welcome_email_status', JSON.stringify(statusObj));
        }
      } catch {
        // Non-blocking welcome dispatch
      }
      onNavigate('/app/dashboard');
    } catch (err: unknown) {
      sessionStorage.removeItem('brige_pending_profile');
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('operation-not-allowed')) {
        setError(
          'L’inscription par E-mail/Mot de passe est désactivée dans la console Firebase de ce projet. Activez le fournisseur « Email/Password » dans Firebase Authentication, ou cliquez sur « Inscription rapide avec Google » ci-dessus pour accéder immédiatement au tableau de bord.',
        );
      } else if (msg.includes('email-already-in-use')) {
        setError('Un compte existe déjà avec cette adresse e-mail. Essayez de vous connecter.');
      } else {
        setError(msg || 'Impossible de finaliser l’inscription.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setInfo(null);
    try {
      await triggerPasswordReset(loginEmail.trim());
      setInfo('Si un compte correspond à cet e-mail, un lien de réinitialisation a été envoyé.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la demande.');
    } finally {
      setLoading(false);
    }
  };

  if (mode === 'verify-email') {
    return (
      <div className="max-w-lg mx-auto px-4 py-16">
        <div className="bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-xl p-8 text-center">
          <div className="mx-auto w-12 h-12 rounded-lg bg-blue-50 dark:bg-blue-950/60 night:bg-blue-950/60 text-[#1D4ED8] dark:text-blue-400 night:text-blue-400 flex items-center justify-center mb-4">
            <Mail className="w-6 h-6" />
          </div>
          <h1 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
            Vérification de votre adresse e-mail
          </h1>
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] leading-relaxed">
            <span>
              {firebaseUser?.emailVerified
                ? `Votre adresse (${firebaseUser.email}) est vérifiée.`
                : `Un lien de confirmation a été envoyé à ${firebaseUser?.email || 'votre adresse e-mail'}. Confirmez votre boîte de réception pour débloquer toutes les opérations financières.`}
            </span>
          </p>
          <div className="mt-6 flex flex-col sm:flex-row gap-3 justify-center">
            <button
              type="button"
              onClick={async () => {
                await triggerEmailVerification();
                setInfo('E-mail de vérification renvoyé.');
              }}
              className="px-4 py-2.5 text-sm font-semibold border border-slate-300 dark:border-slate-700 night:border-[#25365C] text-[#0B1F3A] dark:text-slate-200 night:text-[#E6EEFF] rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#101A33] cursor-pointer"
            >
              Renvoyer l’e-mail
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/app/dashboard')}
              className="px-5 py-2.5 text-sm font-semibold bg-[#0B1F3A] dark:bg-[#1D63ED] dark:hover:bg-blue-500 night:bg-[#1D63ED] night:hover:bg-blue-500 text-white rounded-lg hover:bg-[#1D4ED8] cursor-pointer"
            >
              Accéder à mon espace
            </button>
          </div>
          {welcomeStatus && (
            <div
              className={`mt-5 p-3 rounded-lg border text-xs text-left ${
                welcomeStatus.sent
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  : 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200'
              }`}
            >
              {welcomeStatus.sent
                ? 'Votre e-mail officiel de bienvenue BRIDGE a été envoyé automatiquement.'
                : 'Votre e-mail de bienvenue BRIDGE est prêt mais l’envoi SMTP/API n’est pas encore configuré par l’administrateur.'}
            </div>
          )}
          {firebaseUser && (
            <button
              type="button"
              disabled={loadingPreview}
              onClick={async () => {
                setLoadingPreview(true);
                try {
                  const res = await authFetch('/api/email/welcome/preview');
                  if (res.ok) {
                    const data = await res.json();
                    if (typeof data.html === 'string') setWelcomePreviewHtml(data.html);
                  }
                } finally {
                  setLoadingPreview(false);
                }
              }}
              className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D4ED8] dark:text-blue-400 hover:underline cursor-pointer disabled:opacity-60"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>{loadingPreview ? 'Chargement...' : 'Voir l’e-mail de bienvenue'}</span>
            </button>
          )}
          {info && <p className="mt-4 text-xs text-emerald-700 dark:text-emerald-400 night:text-emerald-400 font-medium">{info}</p>}
        </div>

        {welcomePreviewHtml && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
            <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden shadow-2xl">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="text-sm font-bold text-[#0B1F3A] dark:text-slate-100">
                  Aperçu — E-mail de bienvenue BRIDGE
                </span>
                <button
                  type="button"
                  onClick={() => setWelcomePreviewHtml(null)}
                  className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                  aria-label="Fermer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <iframe
                title="Aperçu e-mail de bienvenue BRIDGE"
                srcDoc={welcomePreviewHtml}
                sandbox=""
                className="w-full h-[540px] border-0 bg-[#EEF2F7]"
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  if (mode === 'verify-otp') {
    return (
      <div className="max-w-md mx-auto px-4 py-16">
        <div className="bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-xl p-7">
          <h1 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">Vérification OTP</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
            Testez ou validez un code à usage unique envoyé par SMS ou e-mail.
          </p>
          <div className="mt-5 space-y-4">
            <div>
              <label htmlFor="standalone-otp" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                E-mail ou numéro de téléphone
              </label>
              <input
                id="standalone-otp"
                type="text"
                value={standaloneOtpTarget}
                onChange={(e) => setStandaloneOtpTarget(e.target.value)}
                placeholder="ex: nom@exemple.com ou +2376..."
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                if (standaloneOtpTarget.trim().length < 3) {
                  setError('Saisissez un destinataire valide.');
                  return;
                }
                setError(null);
                setOtpTarget(standaloneOtpTarget.trim());
                setOtpPurpose('LOGIN');
                setOtpOpen(true);
              }}
              className="w-full py-2.5 text-sm font-semibold bg-[#0B1F3A] dark:bg-[#1D63ED] dark:hover:bg-blue-500 night:bg-[#1D63ED] night:hover:bg-blue-500 text-white rounded-lg hover:bg-[#1D4ED8] cursor-pointer"
            >
              Envoyer un code OTP
            </button>
            {info && (
              <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300 night:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 night:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 night:border-emerald-800 rounded-lg px-3 py-2">
                {info}
              </p>
            )}
            {error && (
              <p className="text-xs font-medium text-red-700 dark:text-red-300 night:text-red-300 bg-red-50 dark:bg-red-950/40 night:bg-red-950/40 border border-red-200 dark:border-red-800 night:border-red-800 rounded-lg px-3 py-2">
                {error}
              </p>
            )}
          </div>
        </div>
        <OtpModal
          open={otpOpen}
          target={otpTarget}
          channel={otpTarget.includes('@') ? 'EMAIL' : 'SMS'}
          purpose={otpPurpose}
          onVerified={() => {
            setOtpOpen(false);
            setInfo('Code OTP vérifié et invalidé avec succès.');
          }}
          onClose={() => setOtpOpen(false)}
        />
      </div>
    );
  }

  if (mode === 'forgot-password') {
    return (
      <div className="max-w-md mx-auto px-4 py-16">
        <div className="bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-xl p-7">
          <h1 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">Mot de passe oublié</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
            Entrez votre adresse e-mail pour recevoir un lien sécurisé de réinitialisation.
          </p>
          <form onSubmit={handleForgotPassword} className="mt-5 space-y-4">
            <div>
              <label htmlFor="reset-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                Adresse e-mail
              </label>
              <input
                id="reset-email"
                type="email"
                required
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
              />
            </div>
            {error && <p className="text-xs text-red-700 dark:text-red-300 night:text-red-300 bg-red-50 dark:bg-red-950/40 night:bg-red-950/40 border border-red-200 dark:border-red-800 night:border-red-800 p-2.5 rounded-lg">{error}</p>}
            {info && <p className="text-xs text-emerald-700 dark:text-emerald-300 night:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 night:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 night:border-emerald-800 p-2.5 rounded-lg">{info}</p>}
            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 text-sm font-semibold bg-[#0B1F3A] dark:bg-[#1D63ED] dark:hover:bg-blue-500 night:bg-[#1D63ED] night:hover:bg-blue-500 text-white rounded-lg hover:bg-[#1D4ED8] cursor-pointer"
            >
              <span>{loading ? 'Envoi...' : 'Réinitialiser le mot de passe'}</span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (mode === 'register') {
    return (
      <div className="max-w-2xl mx-auto px-4 py-12">
        <div className="bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-xl p-6 sm:p-8">
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
            Créer un compte BRIDGE
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
            Rejoignez la plateforme panafricaine de transferts et paiements sécurisés.
          </p>

          <button
            type="button"
            onClick={() => handleGoogleAuth(false)}
            disabled={loading}
            className="mt-6 w-full py-2.5 px-4 border border-slate-300 dark:border-slate-700 night:border-[#25365C] rounded-lg text-sm font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] bg-white dark:bg-slate-950 night:bg-[#070D1B] hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#101A33] flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
          >
            <UserCheck className="w-4 h-4 text-[#1D4ED8] dark:text-blue-400 night:text-blue-400" />
            Inscription rapide avec Google
          </button>

          <div className="my-6 flex items-center gap-3 text-xs text-slate-400 dark:text-slate-500 night:text-[#8DA2CB]">
            <span className="flex-1 h-px bg-slate-200 dark:bg-slate-800 night:bg-[#1E2E4F]" />
            <span>ou formulaire complet</span>
            <span className="flex-1 h-px bg-slate-200 dark:bg-slate-800 night:bg-[#1E2E4F]" />
          </div>

          <form onSubmit={handleRegisterSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Nom</label>
                <input
                  type="text"
                  required
                  value={regForm.lastName}
                  onChange={(e) => setRegForm({ ...regForm, lastName: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Prénom</label>
                <input
                  type="text"
                  required
                  value={regForm.firstName}
                  onChange={(e) => setRegForm({ ...regForm, firstName: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Téléphone</label>
                <input
                  type="tel"
                  required
                  placeholder="+237 6XX XXX XXX"
                  value={regForm.phone}
                  onChange={(e) => setRegForm({ ...regForm, phone: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">E-mail</label>
                <input
                  type="email"
                  required
                  value={regForm.email}
                  onChange={(e) => setRegForm({ ...regForm, email: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Pays</label>
                <select
                  value={regForm.country}
                  onChange={(e) => setRegForm({ ...regForm, country: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 night:border-[#25365C] rounded-lg bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
                >
                  {DEFAULT_COUNTRIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name} ({c.currencyCode})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Ville</label>
                <input
                  type="text"
                  required
                  value={regForm.city}
                  onChange={(e) => setRegForm({ ...regForm, city: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Date de naissance</label>
                <input
                  type="date"
                  required
                  value={regForm.birthDate}
                  onChange={(e) => setRegForm({ ...regForm, birthDate: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Mot de passe</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={regForm.password}
                  onChange={(e) => setRegForm({ ...regForm, password: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Confirmation</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={regForm.confirmPassword}
                  onChange={(e) => setRegForm({ ...regForm, confirmPassword: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">
                Code de parrainage (facultatif)
              </label>
              <input
                type="text"
                value={regForm.referralCode}
                onChange={(e) => setRegForm({ ...regForm, referralCode: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
              />
            </div>

            <label className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] cursor-pointer">
              <input
                type="checkbox"
                checked={regForm.acceptTerms}
                onChange={(e) => setRegForm({ ...regForm, acceptTerms: e.target.checked })}
                className="mt-0.5 rounded border-slate-300 dark:border-slate-700"
              />
              <span>
                J’accepte les{' '}
                <button
                  type="button"
                  onClick={() => onNavigate('/terms')}
                  className="text-[#1D4ED8] dark:text-blue-400 night:text-blue-400 font-semibold underline cursor-pointer"
                >
                  Conditions Générales d’Utilisation
                </button>{' '}
                et la Politique de Confidentialité de BRIDGE.
              </span>
            </label>

            {error && (
              <div className="flex items-start gap-2 text-xs text-red-700 dark:text-red-300 night:text-red-300 bg-red-50 dark:bg-red-950/40 night:bg-red-950/40 border border-red-200 dark:border-red-800 night:border-red-800 rounded-lg p-3">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 text-sm font-semibold bg-[#0B1F3A] dark:bg-[#1D63ED] dark:hover:bg-blue-500 night:bg-[#1D63ED] night:hover:bg-blue-500 text-white rounded-lg hover:bg-[#1D4ED8] transition-colors cursor-pointer"
            >
              <span>{loading ? 'Création du compte...' : 'Créer mon compte et accéder au tableau de bord'}</span>
            </button>
          </form>

          <p className="mt-5 text-center text-xs text-slate-600 dark:text-slate-400 night:text-[#8DA2CB]">
            Déjà inscrit ?{' '}
            <button
              type="button"
              onClick={() => onNavigate('/login')}
              className="font-semibold text-[#1D4ED8] dark:text-blue-400 night:text-blue-400 hover:underline cursor-pointer"
            >
              Se connecter
            </button>
          </p>
        </div>
      </div>
    );
  }

  // login or admin-login
  const isAdminLogin = mode === 'admin-login';
  return (
    <div className="max-w-md mx-auto px-4 py-14">
      <div className="bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-xl p-6 sm:p-8">
        <div className="flex items-center gap-2 text-[#1D4ED8] dark:text-blue-400 night:text-blue-400 text-xs font-semibold mb-2">
          <Lock className="w-4 h-4" />
          <span>{isAdminLogin ? 'Console d’administration BRIDGE' : 'Espace sécurisé BRIDGE'}</span>
        </div>
        <h1 className="font-display text-2xl font-extrabold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
          {isAdminLogin ? 'Connexion Administrateur' : 'Connexion à votre compte'}
        </h1>
        <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
          {isAdminLogin
            ? 'Accès réservé aux opérateurs autorisés et supervisé par journal d’audit.'
            : 'Accédez à votre portefeuille, vos transferts et vos liens de paiement.'}
        </p>

        {firebaseUser && (
          <div className="mt-4 p-3 bg-emerald-50 dark:bg-emerald-950/40 night:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 night:border-emerald-800 rounded-lg text-xs text-emerald-800 dark:text-emerald-300 night:text-emerald-300 flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Connecté en tant que {firebaseUser.email}</span>
          </span>
          <button
            type="button"
            onClick={() => onNavigate(isAdminLogin && isAdmin ? '/admin/dashboard' : '/app/dashboard')}
            className="font-semibold underline shrink-0 cursor-pointer"
          >
            Ouvrir
          </button>
        </div>
      )}

      <button
        type="button"
        onClick={() => handleGoogleAuth(isAdminLogin)}
        disabled={loading}
        className="mt-6 w-full py-2.5 px-4 border border-slate-300 dark:border-slate-700 night:border-[#25365C] rounded-lg text-sm font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] bg-white dark:bg-slate-950 night:bg-[#070D1B] hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#101A33] flex items-center justify-center gap-2 transition-colors cursor-pointer"
      >
        <UserCheck className="w-4 h-4 text-[#1D4ED8] dark:text-blue-400 night:text-blue-400" />
        <span>Continuer avec Google</span>
      </button>

        <div className="my-5 flex items-center gap-3 text-xs text-slate-400 dark:text-slate-500 night:text-[#8DA2CB]">
          <span className="flex-1 h-px bg-slate-200 dark:bg-slate-800 night:bg-[#1E2E4F]" />
          <span>ou par e-mail</span>
          <span className="flex-1 h-px bg-slate-200 dark:bg-slate-800 night:bg-[#1E2E4F]" />
        </div>

        <form onSubmit={handleEmailLogin} className="space-y-4">
          <div>
            <label htmlFor="login-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">
              Adresse e-mail
            </label>
            <input
              id="login-email"
              type="email"
              required
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
              className="w-full px-3.5 py-2 text-sm border border-slate-300 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                Mot de passe
              </label>
              <button
                type="button"
                onClick={() => onNavigate('/forgot-password')}
                className="text-xs text-[#1D4ED8] dark:text-blue-400 night:text-blue-400 hover:underline cursor-pointer"
              >
                Mot de passe oublié ?
              </button>
            </div>
            <input
              id="login-password"
              type="password"
              required
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              className="w-full px-3.5 py-2 text-sm border border-slate-300 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
            />
          </div>

          {error && (
            <div className="flex items-start gap-2 text-xs text-red-700 dark:text-red-300 night:text-red-300 bg-red-50 dark:bg-red-950/40 night:bg-red-950/40 border border-red-200 dark:border-red-800 night:border-red-800 rounded-lg p-3">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 text-sm font-semibold bg-[#0B1F3A] dark:bg-[#1D63ED] dark:hover:bg-blue-500 night:bg-[#1D63ED] night:hover:bg-blue-500 text-white rounded-lg hover:bg-[#1D4ED8] transition-colors cursor-pointer"
          >
            <span>{loading ? 'Connexion...' : 'Se connecter'}</span>
          </button>
        </form>

        {!isAdminLogin && (
          <p className="mt-5 text-center text-xs text-slate-600 dark:text-slate-400 night:text-[#8DA2CB]">
            Pas encore de compte ?{' '}
            <button
              type="button"
              onClick={() => onNavigate('/register')}
              className="font-semibold text-[#1D4ED8] dark:text-blue-400 night:text-blue-400 hover:underline cursor-pointer"
            >
              Créer un compte
            </button>
          </p>
        )}
      </div>
    </div>
  );
};
