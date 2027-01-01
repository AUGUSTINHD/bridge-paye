import React, { useMemo, useState } from 'react';
import {
  Lock,
  Mail,
  UserCheck,
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  X,
  ShieldCheck,
  ArrowRight,
  KeyRound,
  Smartphone,
  Globe2,
  User,
} from 'lucide-react';
import {
  authFetch,
  setAuthRememberMe,
  signInWithGoogle,
  signInWithEmail,
  signUpWithEmail,
  triggerEmailVerification,
  triggerPasswordReset,
  updateAuthDisplayName,
} from '../../lib/firebase.ts';
import {
  SUPPORTED_COUNTRIES,
  detectIdentifierType,
  getCountryByCode,
  isValidInternationalPhone,
  normalizeInternationalPhone,
  splitFullName,
} from '../../lib/fx.ts';
import {
  checkAuthDirectoryAvailability,
  resolveEmailFromPhoneDirectory,
} from '../../lib/p2p.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { OtpModal } from '../../components/OtpModal.tsx';
import firebaseConfig from '../../../firebase-applet-config.json';

const FIREBASE_PROVIDERS_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`;

interface AuthPagesProps {
  mode: 'login' | 'register' | 'forgot-password' | 'verify-otp' | 'verify-email' | 'admin-login';
  onNavigate: (path: string) => void;
}

export const AuthPages: React.FC<AuthPagesProps> = ({ mode, onNavigate }) => {
  const { firebaseUser, ensureUserWorkspace, isAdmin } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emailAuthNotEnabled, setEmailAuthNotEnabled] = useState(false);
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

  // Login state: accepts Email OR Phone Number
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [rememberLogin, setRememberLogin] = useState(true); // Comfort option: checked by default

  // Forgot password state
  const [resetEmail, setResetEmail] = useState('');

  // New Registration Form — exclusively 6 fields:
  // 1. Nom complet  2. Pays  3. Adresse e-mail  4. Numéro de téléphone  5. Mot de passe  6. Confirmer le mot de passe
  const [regForm, setRegForm] = useState({
    fullName: '',
    country: 'CM',
    email: '',
    localPhone: '',
    password: '',
    confirmPassword: '',
    rememberSession: true, // Comfort option: checked by default
    acceptTerms: true, // Checked by default per product specification
  });
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [showRegConfirm, setShowRegConfirm] = useState(false);

  const [standaloneOtpTarget, setStandaloneOtpTarget] = useState('');

  const selectedRegCountry = useMemo(
    () => getCountryByCode(regForm.country),
    [regForm.country],
  );

  const normalizedRegPhone = useMemo(
    () => normalizeInternationalPhone(regForm.localPhone, regForm.country),
    [regForm.localPhone, regForm.country],
  );

  const detectedLoginType = useMemo(
    () => (loginIdentifier.trim() ? detectIdentifierType(loginIdentifier) : null),
    [loginIdentifier],
  );

  const handleGoogleAuth = async (targetAdmin = false) => {
    setLoading(true);
    setError(null);
    try {
      await setAuthRememberMe(true);
      await signInWithGoogle();
      await ensureUserWorkspace();
      setLoading(false);
      onNavigate(targetAdmin ? '/admin/dashboard' : '/app/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec de connexion Google.');
      setLoading(false);
    }
  };

  const handleIdentifierLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setEmailAuthNotEnabled(false);

    const rawId = loginIdentifier.trim();
    if (rawId.length < 3) {
      setError('Veuillez saisir votre adresse e-mail ou votre numéro de téléphone.');
      return;
    }
    if (!loginPassword) {
      setError('Veuillez saisir votre mot de passe.');
      return;
    }

    setLoading(true);
    try {
      const idType = detectIdentifierType(rawId);
      let emailForAuth = rawId.toLowerCase();

      if (idType === 'PHONE') {
        let resolvedEmail: string | null = null;
        try {
          const res = await fetch('/api/auth/resolve-identifier', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ identifier: rawId }),
          });
          if (res.ok) {
            const data = (await res.json()) as { found?: boolean; resolvedEmail?: string | null };
            if (data.found && data.resolvedEmail) {
              resolvedEmail = data.resolvedEmail;
            }
          }
        } catch {
          // Fallback to direct hashed directory lookup below
        }

        if (!resolvedEmail) {
          resolvedEmail = await resolveEmailFromPhoneDirectory(rawId);
        }

        if (!resolvedEmail) {
          setError(
            'Aucun compte BRIDGE trouvé pour ce numéro de téléphone. Vérifiez l’indicatif pays (ex: +237, +224, +234) ou connectez-vous avec votre adresse e-mail.',
          );
          setLoading(false);
          return;
        }
        emailForAuth = resolvedEmail;
      }

      await setAuthRememberMe(rememberLogin);
      await signInWithEmail(emailForAuth, loginPassword);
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
        setEmailAuthNotEnabled(true);
        setError(
          'La connexion directe par e-mail/téléphone et mot de passe n’est pas encore activée dans Firebase Authentication pour ce projet.',
        );
      } else if (
        msg.includes('invalid-credential') ||
        msg.includes('wrong-password') ||
        msg.includes('user-not-found')
      ) {
        setError('Identifiant ou mot de passe incorrect. Vérifiez vos informations et réessayez.');
      } else if (msg.includes('too-many-requests')) {
        setError('Trop de tentatives échouées. Veuillez patienter quelques minutes avant de réessayer.');
      } else {
        setError('Identifiants invalides ou compte introuvable.');
      }
      setLoading(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setEmailAuthNotEnabled(false);

    const cleanFullName = regForm.fullName.replace(/\s+/g, ' ').trim();
    const cleanEmail = regForm.email.trim().toLowerCase();
    const countryObj = getCountryByCode(regForm.country);
    const e164Phone = normalizeInternationalPhone(regForm.localPhone, countryObj.code);

    if (cleanFullName.length < 2) {
      setError('Veuillez saisir votre nom complet.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Veuillez saisir une adresse e-mail valide.');
      return;
    }
    if (!isValidInternationalPhone(e164Phone, countryObj.code)) {
      setError(
        `Veuillez saisir un numéro de téléphone valide pour ${countryObj.name} (${countryObj.dialCode}).`,
      );
      return;
    }
    if (regForm.password.length < 8) {
      setError('Le mot de passe doit contenir au moins 8 caractères.');
      return;
    }
    if (regForm.password !== regForm.confirmPassword) {
      setError('Les deux mots de passe ne correspondent pas.');
      return;
    }
    if (!regForm.acceptTerms) {
      setError(
        'Vous devez accepter les Conditions Générales d’Utilisation et la Politique de Confidentialité de BRIDGE.',
      );
      return;
    }

    setLoading(true);
    try {
      // Check duplicate email & phone before account creation (server + Firestore directory)
      let emailTaken = false;
      let phoneTaken = false;
      try {
        const availRes = await fetch('/api/auth/check-availability', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: cleanEmail,
            phone: e164Phone,
            country: countryObj.code,
          }),
        });
        if (availRes.ok) {
          const availData = (await availRes.json()) as {
            valid?: boolean;
            emailTaken?: boolean;
            phoneTaken?: boolean;
            error?: string;
          };
          if (availData.emailTaken) emailTaken = true;
          if (availData.phoneTaken) phoneTaken = true;
          if (availData.valid === false && !emailTaken && !phoneTaken && availData.error) {
            setError(availData.error);
            setLoading(false);
            return;
          }
        }
      } catch {
        // Continue with client directory check
      }

      if (!emailTaken && !phoneTaken) {
        const dirCheck = await checkAuthDirectoryAvailability(cleanEmail, e164Phone);
        emailTaken = dirCheck.emailTaken;
        phoneTaken = dirCheck.phoneTaken;
      }

      if (emailTaken) {
        setError('Un compte BRIDGE existe déjà avec cette adresse e-mail. Connectez-vous pour y accéder.');
        setLoading(false);
        return;
      }
      if (phoneTaken) {
        setError('Un compte BRIDGE existe déjà avec ce numéro de téléphone. Connectez-vous pour y accéder.');
        setLoading(false);
        return;
      }

      const { firstName, lastName, normalizedFullName } = splitFullName(cleanFullName);
      const regOverrides = {
        firstName,
        lastName,
        fullName: normalizedFullName,
        phone: e164Phone,
        email: cleanEmail,
        country: countryObj.code,
        currency: countryObj.currencyCode,
        phoneVerified: false,
      };

      sessionStorage.setItem('brige_pending_profile', JSON.stringify(regOverrides));
      await setAuthRememberMe(regForm.rememberSession);
      await signUpWithEmail(cleanEmail, regForm.password);
      await updateAuthDisplayName(normalizedFullName);
      void triggerEmailVerification().catch(() => {});
      await ensureUserWorkspace(regOverrides);

      try {
        const wRes = await authFetch('/api/email/welcome', {
          method: 'POST',
          body: JSON.stringify({ name: normalizedFullName }),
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
        setEmailAuthNotEnabled(true);
        setError(
          'L’inscription par e-mail et mot de passe nécessite l’activation du fournisseur « Adresse e-mail/Mot de passe » dans Firebase Authentication.',
        );
      } else if (msg.includes('email-already-in-use')) {
        setError('Un compte BRIDGE existe déjà avec cette adresse e-mail. Essayez de vous connecter.');
      } else if (msg.includes('weak-password')) {
        setError('Mot de passe trop faible. Utilisez au moins 8 caractères combinant lettres et chiffres.');
      } else {
        setError(msg || 'Impossible de finaliser l’inscription. Veuillez réessayer.');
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
      await triggerPasswordReset(resetEmail.trim().toLowerCase());
      setInfo('Si un compte correspond à cet e-mail, un lien de réinitialisation a été envoyé.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la demande.');
    } finally {
      setLoading(false);
    }
  };

  const shellCardClass =
    'overflow-hidden bg-white dark:bg-[#0D1A30] night:bg-[#081226] border border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] rounded-[28px] shadow-[0_24px_60px_rgba(6,18,36,0.09)] dark:shadow-none';
  const midnightHeaderClass =
    'relative overflow-hidden bg-gradient-to-br from-[#061224] via-[#0A1E3D] to-[#0E2C5E] px-7 sm:px-9 py-7 text-white';
  const inputClass =
    'w-full px-4 py-3 text-sm border border-[#DCE5F4] dark:border-[#1E3354] night:border-[#1A2D50] bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] placeholder:text-slate-400 rounded-[14px] focus:bg-white dark:focus:bg-[#0D1A30] focus:border-[#1565FF] focus:outline-none transition-colors';
  const labelClass = 'block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5';
  const primaryBtnClass =
    'w-full py-3.5 px-5 text-sm font-semibold bg-[#1565FF] hover:bg-[#0D4FD6] text-white rounded-full transition-all cursor-pointer shadow-[0_10px_24px_rgba(21,101,255,0.28)] hover:shadow-[0_12px_28px_rgba(21,101,255,0.36)] disabled:opacity-60 inline-flex items-center justify-center gap-2';
  const secondaryBtnClass =
    'w-full py-3 px-5 border border-[#DCE5F4] dark:border-[#1E3354] night:border-[#1A2D50] rounded-full text-sm font-semibold text-[#061224] dark:text-slate-100 bg-white dark:bg-[#091426] hover:bg-[#F4F7FB] dark:hover:bg-[#132544] flex items-center justify-center gap-2.5 transition-colors cursor-pointer';

  if (mode === 'verify-email') {
    return (
      <div className="max-w-lg mx-auto px-4 py-14 sm:py-20">
        <div className={shellCardClass}>
          <div className={`${midnightHeaderClass} text-center`}>
            <div className="pointer-events-none absolute -top-12 -right-12 w-44 h-44 rounded-full bg-[#1565FF]/30 blur-3xl" />
            <div className="relative mx-auto w-14 h-14 rounded-2xl bg-white/10 border border-white/15 backdrop-blur-md text-[#38BDF8] flex items-center justify-center mb-4">
              <Mail className="w-7 h-7" />
            </div>
            <h1 className="relative font-display text-2xl font-bold tracking-tight">
              Vérification de votre adresse e-mail
            </h1>
            <p className="relative mt-2 text-sm text-blue-100/80 leading-relaxed">
              Sécurisation de votre accès BRIDGE
            </p>
          </div>

          <div className="p-7 sm:p-9 text-center">
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              <span>
                {firebaseUser?.emailVerified
                  ? `Votre adresse (${firebaseUser.email}) est vérifiée.`
                  : `Un lien de confirmation a été envoyé à ${firebaseUser?.email || 'votre adresse e-mail'}. Confirmez votre boîte de réception pour débloquer toutes les opérations financières.`}
              </span>
            </p>

            <div className="mt-7 flex flex-col sm:flex-row gap-3 justify-center">
              <button
                type="button"
                onClick={async () => {
                  await triggerEmailVerification();
                  setInfo('E-mail de vérification renvoyé.');
                }}
                className="px-5 py-3 text-sm font-semibold border border-[#DCE5F4] dark:border-[#1E3354] text-[#061224] dark:text-slate-200 rounded-full hover:bg-[#F4F7FB] dark:hover:bg-[#132544] cursor-pointer transition-colors"
              >
                Renvoyer l’e-mail
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/app/dashboard')}
                className="px-6 py-3 text-sm font-semibold bg-[#1565FF] hover:bg-[#0D4FD6] text-white rounded-full cursor-pointer transition-colors shadow-[0_8px_20px_rgba(21,101,255,0.28)]"
              >
                Accéder à mon espace
              </button>
            </div>

            {welcomeStatus && (
              <div
                className={`mt-5 p-4 rounded-[16px] border text-xs text-left ${
                  welcomeStatus.sent
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                    : 'bg-[#EEF4FF] dark:bg-[#1565FF]/15 border-[#C7DCFF] dark:border-[#1565FF]/35 text-[#061224] dark:text-blue-200'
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
                className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#1565FF] dark:text-sky-400 hover:underline cursor-pointer disabled:opacity-60"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>{loadingPreview ? 'Chargement...' : 'Voir l’e-mail de bienvenue'}</span>
              </button>
            )}

            {info && (
              <p className="mt-4 text-xs text-emerald-700 dark:text-emerald-400 font-semibold">{info}</p>
            )}
          </div>
        </div>

        {welcomePreviewHtml && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#061224]/75 backdrop-blur-sm p-4">
            <div className="w-full max-w-2xl bg-white dark:bg-[#0D1A30] border border-[#E2E9F5] dark:border-[#1B2F52] rounded-[24px] overflow-hidden shadow-2xl">
              <div className="px-5 py-4 border-b border-[#E2E9F5] dark:border-[#1B2F52] flex items-center justify-between">
                <span className="text-sm font-semibold text-[#061224] dark:text-slate-100">
                  Aperçu — E-mail de bienvenue BRIDGE
                </span>
                <button
                  type="button"
                  onClick={() => setWelcomePreviewHtml(null)}
                  className="p-1.5 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  aria-label="Fermer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <iframe
                title="Aperçu e-mail de bienvenue BRIDGE"
                srcDoc={welcomePreviewHtml}
                sandbox=""
                className="w-full h-[540px] border-0 bg-[#F4F7FB]"
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  if (mode === 'verify-otp') {
    return (
      <div className="max-w-md mx-auto px-4 py-14 sm:py-20">
        <div className={shellCardClass}>
          <div className={midnightHeaderClass}>
            <div className="pointer-events-none absolute -top-10 -right-10 w-36 h-36 rounded-full bg-[#0EA5E9]/25 blur-3xl" />
            <div className="relative inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-semibold text-[#38BDF8] mb-3">
              <Smartphone className="w-3.5 h-3.5" />
              <span>Double authentification</span>
            </div>
            <h1 className="relative font-display text-2xl font-bold tracking-tight">Vérification OTP</h1>
            <p className="relative mt-1.5 text-sm text-blue-100/80 leading-relaxed">
              Validez un code à usage unique envoyé par SMS ou e-mail.
            </p>
          </div>

          <div className="p-7 sm:p-9 space-y-4">
            <div>
              <label htmlFor="standalone-otp" className={labelClass}>
                E-mail ou numéro de téléphone
              </label>
              <input
                id="standalone-otp"
                type="text"
                value={standaloneOtpTarget}
                onChange={(e) => setStandaloneOtpTarget(e.target.value)}
                placeholder="ex: nom@exemple.com ou +2376..."
                className={inputClass}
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
              className={primaryBtnClass}
            >
              <span>Envoyer un code OTP</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            {info && (
              <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-[14px] px-4 py-3">
                {info}
              </p>
            )}
            {error && (
              <p className="text-xs font-medium text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-[14px] px-4 py-3">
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
      <div className="max-w-md mx-auto px-4 py-14 sm:py-20">
        <div className={shellCardClass}>
          <div className={midnightHeaderClass}>
            <div className="pointer-events-none absolute -top-10 -right-10 w-36 h-36 rounded-full bg-[#1565FF]/30 blur-3xl" />
            <div className="relative inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-semibold text-[#38BDF8] mb-3">
              <KeyRound className="w-3.5 h-3.5" />
              <span>Récupération sécurisée</span>
            </div>
            <h1 className="relative font-display text-2xl font-bold tracking-tight">Mot de passe oublié</h1>
            <p className="relative mt-1.5 text-sm text-blue-100/80 leading-relaxed">
              Entrez votre adresse e-mail pour recevoir un lien sécurisé de réinitialisation.
            </p>
          </div>

          <div className="p-7 sm:p-9">
            <form onSubmit={handleForgotPassword} className="space-y-4">
              <div>
                <label htmlFor="reset-email" className={labelClass}>
                  Adresse e-mail
                </label>
                <input
                  id="reset-email"
                  type="email"
                  required
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  placeholder="vous@exemple.com"
                  className={inputClass}
                />
              </div>
              {error && (
                <p className="text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-3.5 rounded-[14px]">
                  {error}
                </p>
              )}
              {info && (
                <p className="text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-3.5 rounded-[14px]">
                  {info}
                </p>
              )}
              <button type="submit" disabled={loading} className={primaryBtnClass}>
                <span>{loading ? 'Envoi...' : 'Réinitialiser le mot de passe'}</span>
              </button>
            </form>

            <p className="mt-6 text-center text-xs text-slate-500 dark:text-slate-400">
              Vous vous souvenez de votre mot de passe ?{' '}
              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className="font-semibold text-[#1565FF] dark:text-sky-400 hover:underline cursor-pointer"
              >
                Retour à la connexion
              </button>
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'register') {
    return (
      <div className="max-w-xl mx-auto px-4 py-10 sm:py-14">
        <div className={shellCardClass}>
          <div className={midnightHeaderClass}>
            <div className="pointer-events-none absolute -top-16 -right-12 w-56 h-56 rounded-full bg-[#1565FF]/30 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-16 -left-10 w-44 h-44 rounded-full bg-[#0EA5E9]/20 blur-3xl" />
            <div className="relative inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-semibold text-[#38BDF8] mb-3">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>24 pays africains · Devise locale automatique</span>
            </div>
            <h1 className="relative font-display text-2xl sm:text-[30px] font-bold tracking-tight">
              Créer un compte BRIDGE
            </h1>
            <p className="relative mt-1.5 text-sm text-blue-100/80 max-w-lg leading-relaxed">
              Ouvrez votre portefeuille multi-devises en quelques secondes. Votre monnaie locale et vos moyens de paiement s’adaptent automatiquement à votre pays.
            </p>
          </div>

          <div className="p-7 sm:p-9">
            <form onSubmit={handleRegisterSubmit} className="space-y-4">
              {/* 1. Nom complet */}
              <div>
                <label htmlFor="reg-fullname" className={labelClass}>
                  Nom complet
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5 pointer-events-none" />
                  <input
                    id="reg-fullname"
                    type="text"
                    required
                    autoComplete="name"
                    placeholder="Ex: Aminata Diallo"
                    value={regForm.fullName}
                    onChange={(e) => setRegForm({ ...regForm, fullName: e.target.value })}
                    className={`${inputClass} pl-10`}
                  />
                </div>
              </div>

              {/* 2. Pays (24 pays exacts + devise automatique) */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label htmlFor="reg-country" className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Pays
                  </label>
                  <span className="text-[11px] font-semibold text-[#1565FF] dark:text-sky-400">
                    Devise : {selectedRegCountry.currencyCode} ({selectedRegCountry.currencyName})
                  </span>
                </div>
                <div className="relative">
                  <Globe2 className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5 pointer-events-none" />
                  <select
                    id="reg-country"
                    required
                    value={regForm.country}
                    onChange={(e) => setRegForm({ ...regForm, country: e.target.value })}
                    className={`${inputClass} pl-10`}
                  >
                    {SUPPORTED_COUNTRIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name} ({c.dialCode} · {c.currencyCode})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* 3. Adresse e-mail */}
              <div>
                <label htmlFor="reg-email" className={labelClass}>
                  Adresse e-mail
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5 pointer-events-none" />
                  <input
                    id="reg-email"
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="vous@exemple.com"
                    value={regForm.email}
                    onChange={(e) => setRegForm({ ...regForm, email: e.target.value })}
                    className={`${inputClass} pl-10`}
                  />
                </div>
              </div>

              {/* 4. Numéro de téléphone avec indicatif automatique */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label htmlFor="reg-phone" className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Numéro de téléphone
                  </label>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    Format enregistré : {normalizedRegPhone || `${selectedRegCountry.dialCode}...`}
                  </span>
                </div>
                <div className="flex items-stretch rounded-[14px] border border-[#DCE5F4] dark:border-[#1E3354] night:border-[#1A2D50] bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] focus-within:bg-white dark:focus-within:bg-[#0D1A30] focus-within:border-[#1565FF] transition-colors overflow-hidden">
                  <span
                    className="inline-flex items-center gap-1.5 px-3.5 text-sm font-mono font-bold text-[#061224] dark:text-sky-300 bg-[#E9F0FC] dark:bg-[#112240] night:bg-[#0D1B35] border-r border-[#DCE5F4] dark:border-[#1E3354] select-none shrink-0"
                    aria-label={`Indicatif téléphonique ${selectedRegCountry.dialCode}`}
                  >
                    <Smartphone className="w-3.5 h-3.5 text-[#1565FF] dark:text-sky-400" />
                    <span>{selectedRegCountry.dialCode}</span>
                  </span>
                  <input
                    id="reg-phone"
                    type="tel"
                    required
                    autoComplete="tel-national"
                    placeholder="Saisissez votre numéro sans l’indicatif"
                    value={regForm.localPhone}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const dialNoPlus = selectedRegCountry.dialCode.replace(/[^\d]/g, '');
                      const cleaned = raw
                        .replace(new RegExp(`^\\+${dialNoPlus}\\s*`), '')
                        .replace(new RegExp(`^00${dialNoPlus}\\s*`), '');
                      setRegForm({ ...regForm, localPhone: cleaned });
                    }}
                    className="w-full px-3.5 py-3 text-sm font-mono bg-transparent text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] placeholder:text-slate-400 focus:outline-none"
                  />
                </div>
              </div>

              {/* 5. Mot de passe & 6. Confirmer le mot de passe */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="reg-password" className={labelClass}>
                    Mot de passe
                  </label>
                  <div className="relative">
                    <input
                      id="reg-password"
                      type={showRegPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      autoComplete="new-password"
                      placeholder="8 caractères minimum"
                      value={regForm.password}
                      onChange={(e) => setRegForm({ ...regForm, password: e.target.value })}
                      className={`${inputClass} pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegPassword((v) => !v)}
                      className="absolute right-3 top-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      aria-label={showRegPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                    >
                      {showRegPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label htmlFor="reg-confirm" className={labelClass}>
                    Confirmer le mot de passe
                  </label>
                  <div className="relative">
                    <input
                      id="reg-confirm"
                      type={showRegConfirm ? 'text' : 'password'}
                      required
                      minLength={8}
                      autoComplete="new-password"
                      placeholder="Répétez le mot de passe"
                      value={regForm.confirmPassword}
                      onChange={(e) => setRegForm({ ...regForm, confirmPassword: e.target.value })}
                      className={`${inputClass} pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegConfirm((v) => !v)}
                      className="absolute right-3 top-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      aria-label={showRegConfirm ? 'Masquer' : 'Afficher'}
                    >
                      {showRegConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              {/* Comfort checkbox: checked by default */}
              <label className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={regForm.rememberSession}
                  onChange={(e) => setRegForm({ ...regForm, rememberSession: e.target.checked })}
                  className="rounded border-slate-300 dark:border-slate-700 accent-[#1565FF]"
                />
                <span>Rester connecté sur cet appareil</span>
              </label>

              {/* Legal Terms checkbox: checked by default */}
              <label className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={regForm.acceptTerms}
                  onChange={(e) => setRegForm({ ...regForm, acceptTerms: e.target.checked })}
                  className="mt-0.5 rounded border-slate-300 dark:border-slate-700 accent-[#1565FF]"
                />
                <span className="leading-relaxed">
                  J’accepte les{' '}
                  <button
                    type="button"
                    onClick={() => onNavigate('/terms')}
                    className="text-[#1565FF] dark:text-sky-400 font-semibold hover:underline cursor-pointer"
                  >
                    Conditions Générales d’Utilisation
                  </button>{' '}
                  et la{' '}
                  <button
                    type="button"
                    onClick={() => onNavigate('/privacy')}
                    className="text-[#1565FF] dark:text-sky-400 font-semibold hover:underline cursor-pointer"
                  >
                    Politique de Confidentialité
                  </button>{' '}
                  de BRIDGE.
                </span>
              </label>

              {error && (
                <div className="flex items-start gap-2 text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-[14px] p-3.5">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="space-y-2">
                    <p>{error}</p>
                    {emailAuthNotEnabled && (
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <a
                          href={FIREBASE_PROVIDERS_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#1565FF] text-white font-semibold hover:bg-[#0D4FD6] transition-colors"
                        >
                          Activer dans Firebase Console
                          <ArrowRight className="w-3.5 h-3.5" />
                        </a>
                        <button
                          type="button"
                          onClick={() => handleGoogleAuth(false)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-rose-300 dark:border-rose-700 bg-white dark:bg-[#091426] text-rose-800 dark:text-rose-200 font-semibold hover:bg-rose-100/60 cursor-pointer"
                        >
                          Continuer avec Google
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <button type="submit" disabled={loading} className={primaryBtnClass}>
                <span>
                  {loading
                    ? 'Création de votre portefeuille...'
                    : `Créer mon compte (${selectedRegCountry.currencyCode})`}
                </span>
                {!loading && <ArrowRight className="w-4 h-4" />}
              </button>
            </form>

            <div className="my-5 flex items-center gap-3 text-xs text-slate-400">
              <span className="flex-1 h-px bg-[#E2E9F5] dark:bg-[#1B2F52]" />
              <span>ou</span>
              <span className="flex-1 h-px bg-[#E2E9F5] dark:bg-[#1B2F52]" />
            </div>

            <button
              type="button"
              onClick={() => handleGoogleAuth(false)}
              disabled={loading}
              className={secondaryBtnClass}
            >
              <UserCheck className="w-4 h-4 text-[#1565FF] dark:text-sky-400" />
              <span>Continuer avec Google</span>
            </button>

            <p className="mt-6 text-center text-xs text-slate-500 dark:text-slate-400">
              Déjà inscrit ?{' '}
              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className="font-semibold text-[#1565FF] dark:text-sky-400 hover:underline cursor-pointer"
              >
                Se connecter
              </button>
            </p>
          </div>
        </div>
      </div>
    );
  }

  // login or admin-login
  const isAdminLogin = mode === 'admin-login';
  return (
    <div className="max-w-md mx-auto px-4 py-12 sm:py-20">
      <div className={shellCardClass}>
        <div className={midnightHeaderClass}>
          <div className="pointer-events-none absolute -top-12 -right-12 w-44 h-44 rounded-full bg-[#1565FF]/30 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-12 -left-10 w-36 h-36 rounded-full bg-[#0EA5E9]/20 blur-3xl" />
          <div className="relative inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-semibold text-[#38BDF8] mb-3">
            <Lock className="w-3.5 h-3.5" />
            <span>{isAdminLogin ? 'Console d’administration BRIDGE' : 'Espace sécurisé BRIDGE'}</span>
          </div>
          <h1 className="relative font-display text-2xl font-bold tracking-tight">
            {isAdminLogin ? 'Connexion Administrateur' : 'Connexion à votre compte'}
          </h1>
          <p className="relative mt-1.5 text-sm text-blue-100/80 leading-relaxed">
            {isAdminLogin
              ? 'Accès réservé aux opérateurs autorisés et supervisé par journal d’audit.'
              : 'Connectez-vous avec votre adresse e-mail ou votre numéro de téléphone.'}
          </p>
        </div>

        <div className="p-7 sm:p-9">
          {firebaseUser && (
            <div className="mb-5 p-3.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-[16px] text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 min-w-0">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span className="truncate">Connecté en tant que {firebaseUser.email}</span>
              </span>
              <button
                type="button"
                onClick={() => onNavigate(isAdminLogin && isAdmin ? '/admin/dashboard' : '/app/dashboard')}
                className="font-bold underline shrink-0 cursor-pointer"
              >
                Ouvrir
              </button>
            </div>
          )}

          <form onSubmit={handleIdentifierLogin} className="space-y-4">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label htmlFor="login-identifier" className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Adresse e-mail ou numéro de téléphone
                </label>
                {detectedLoginType && (
                  <span className="text-[11px] font-semibold text-[#1565FF] dark:text-sky-400">
                    {detectedLoginType === 'EMAIL' ? 'E-mail détecté' : 'Téléphone détecté'}
                  </span>
                )}
              </div>
              <div className="relative">
                {detectedLoginType === 'PHONE' ? (
                  <Smartphone className="w-4 h-4 text-[#1565FF] dark:text-sky-400 absolute left-3.5 top-3.5 pointer-events-none" />
                ) : (
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5 pointer-events-none" />
                )}
                <input
                  id="login-identifier"
                  type="text"
                  required
                  autoComplete="username"
                  value={loginIdentifier}
                  onChange={(e) => setLoginIdentifier(e.target.value)}
                  placeholder="vous@exemple.com ou +2376XXXXXXXX"
                  className={`${inputClass} pl-10`}
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="login-password" className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Mot de passe
                </label>
                <button
                  type="button"
                  onClick={() => onNavigate('/forgot-password')}
                  className="text-xs font-semibold text-[#1565FF] dark:text-sky-400 hover:underline cursor-pointer"
                >
                  Mot de passe oublié ?
                </button>
              </div>
              <div className="relative">
                <input
                  id="login-password"
                  type={showLoginPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  className={`${inputClass} pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowLoginPassword((v) => !v)}
                  className="absolute right-3 top-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  aria-label={showLoginPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                >
                  {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Comfort option: Remember me checked by default */}
            <label className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={rememberLogin}
                onChange={(e) => setRememberLogin(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700 accent-[#1565FF]"
              />
              <span>Se souvenir de moi</span>
            </label>

            {error && (
              <div className="flex items-start gap-2 text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-[14px] p-3.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="space-y-2">
                  <p>{error}</p>
                  {emailAuthNotEnabled && (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <a
                        href={FIREBASE_PROVIDERS_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#1565FF] text-white font-semibold hover:bg-[#0D4FD6] transition-colors"
                      >
                        Activer dans Firebase Console
                        <ArrowRight className="w-3.5 h-3.5" />
                      </a>
                      <button
                        type="button"
                        onClick={() => handleGoogleAuth(mode === 'admin-login')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-rose-300 dark:border-rose-700 bg-white dark:bg-[#091426] text-rose-800 dark:text-rose-200 font-semibold hover:bg-rose-100/60 cursor-pointer"
                      >
                        Continuer avec Google
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            <button type="submit" disabled={loading} className={primaryBtnClass}>
              <span>{loading ? 'Connexion en cours...' : 'Se connecter'}</span>
              {!loading && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>

          <div className="my-5 flex items-center gap-3 text-xs text-slate-400">
            <span className="flex-1 h-px bg-[#E2E9F5] dark:bg-[#1B2F52]" />
            <span>ou</span>
            <span className="flex-1 h-px bg-[#E2E9F5] dark:bg-[#1B2F52]" />
          </div>

          <button
            type="button"
            onClick={() => handleGoogleAuth(isAdminLogin)}
            disabled={loading}
            className={secondaryBtnClass}
          >
            <UserCheck className="w-4 h-4 text-[#1565FF] dark:text-sky-400" />
            <span>Continuer avec Google</span>
          </button>

          {!isAdminLogin && (
            <p className="mt-6 text-center text-xs text-slate-500 dark:text-slate-400">
              Pas encore de compte ?{' '}
              <button
                type="button"
                onClick={() => onNavigate('/register')}
                className="font-semibold text-[#1565FF] dark:text-sky-400 hover:underline cursor-pointer"
              >
                Créer un compte
              </button>
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
