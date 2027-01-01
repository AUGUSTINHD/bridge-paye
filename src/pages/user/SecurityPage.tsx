import React, { useEffect, useMemo, useState } from "react";
import { doc, updateDoc } from "firebase/firestore";
import { CheckCircle2, Lock, LogOut, Send, Shield, ShieldCheck, Smartphone } from "lucide-react";
import { authFetch, db, handleFirestoreError, OperationType } from "../../lib/firebase.ts";
import { useAuth } from "../../context/AuthContext.tsx";
import { StatusText } from "../../components/StatusText.tsx";
import { OtpModal } from "../../components/OtpModal.tsx";
import {
  DashboardEmptyState,
  DashboardKpiStrip,
  DashboardPageHeader,
  DashboardPanelCard,
} from "../../components/DashboardUi.tsx";
import type { UserSession } from "../../types/brige.ts";

export const SecurityPage: React.FC<{ sessions: UserSession[]; onNavigate: (path: string) => void }> = ({
  sessions,
  onNavigate,
}) => {
  const { profile, logoutUser } = useAuth();
  const [otpOpen, setOtpOpen] = useState(false);
  const [tgStatus, setTgStatus] = useState<{
    linked: boolean;
    botConfigured: boolean;
    linkedAt: string | null;
    telegramFirstName: string | null;
  } | null>(null);
  const [tgCode, setTgCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [tgBusy, setTgBusy] = useState(false);
  const [tgMsg, setTgMsg] = useState<string | null>(null);

  const loadTgStatus = async () => {
    try {
      const res = await authFetch('/api/telegram/link/status');
      if (res.ok) setTgStatus(await res.json());
    } catch {
      // ignore transient error
    }
  };

  useEffect(() => {
    if (!profile?.uid) return;
    void loadTgStatus();
  }, [profile?.uid]);

  const activeSessionsCount = useMemo(
    () => sessions.filter((s) => s.active).length,
    [sessions],
  );

  const toggle2FA = async () => {
    if (!profile) return;
    setOtpOpen(true);
  };

  const apply2FA = async () => {
    if (!profile) return;
    setOtpOpen(false);
    try {
      await updateDoc(doc(db, 'users', profile.uid), {
        twoFactorEnabled: !profile.twoFactorEnabled,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${profile.uid}`);
    }
  };

  const revokeAllDevices = async () => {
    for (const s of sessions) {
      if (s.active) {
        await updateDoc(doc(db, 'user_sessions', s.id), {
          active: false,
          lastActiveAt: new Date().toISOString(),
        });
      }
    }
    await logoutUser();
    onNavigate('/login');
  };

  return (
    <div className="space-y-5">
      <DashboardPageHeader
        icon={Lock}
        title="Sécurité du compte"
        subtitle="Protégez vos opérations par OTP 2FA et contrôlez vos appareils connectés."
      />

      <DashboardPanelCard
        title="Authentification à deux facteurs (2FA par OTP)"
        subtitle="Exige un code OTP à usage unique lors des connexions sensibles et opérations financières"
        rightAction={
          <button
            type="button"
            onClick={toggle2FA}
            className={`px-4 py-2 text-xs font-bold rounded-xl cursor-pointer transition-colors ${
              profile?.twoFactorEnabled
                ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                : 'bg-[#1565FF] text-white hover:bg-[#061224]'
            }`}
          >
            {profile?.twoFactorEnabled ? '2FA Activée (Désactiver)' : 'Activer la 2FA'}
          </button>
        }
      >
        <p className="text-sm text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
          {profile?.twoFactorEnabled
            ? 'Votre compte est protégé par la validation OTP systématique pour les transferts, retraits et connexions.'
            : 'Nous vous recommandons d’activer la validation OTP à deux facteurs pour renforcer la sécurité de votre portefeuille.'}
        </p>
      </DashboardPanelCard>

      <DashboardPanelCard
        title="Appareils et historique des connexions"
        subtitle={`${sessions.length} session(s) enregistrée(s)`}
        rightAction={
          <button
            type="button"
            onClick={revokeAllDevices}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 night:text-red-300 bg-red-50 dark:bg-red-950/50 night:bg-red-950/50 hover:bg-red-100 dark:hover:bg-red-900/50 rounded-xl cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Déconnecter tous les appareils</span>
          </button>
        }
        noPadding
      >
        {sessions.length === 0 ? (
          <DashboardEmptyState
            icon={Smartphone}
            message="Aucune session enregistrée."
          />
        ) : (
          <div className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] night:divide-[#1B2F52]">
            {sessions.map((s) => (
              <div key={s.id} className="p-4 px-5 flex items-center justify-between text-sm">
                <div>
                  <p className="font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                    {s.deviceName} · {s.browser}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] mt-0.5">
                    {s.country || 'CM'} · Dernière activité : {new Date(s.lastActiveAt).toLocaleString('fr-FR')}
                  </p>
                </div>
                <StatusText status={s.active ? 'ACTIVE' : 'DISABLED'} />
              </div>
            ))}
          </div>
        )}
      </DashboardPanelCard>

      <DashboardPanelCard
        title="Bot Telegram BRIDGE (Alertes & Consultation)"
        subtitle="Connectez votre compte Telegram de façon sécurisée avec un code unique expirant en 15 min"
      >
        <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-slate-50 dark:bg-slate-950/60 p-3.5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-bold text-[#061224] dark:text-slate-100">
                Statut :{' '}
                {tgStatus?.linked
                  ? `Connecté${tgStatus.telegramFirstName ? ` (${tgStatus.telegramFirstName})` : ''}`
                  : 'Non associé'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {tgStatus?.linked && tgStatus.linkedAt
                  ? `Liaison persistante enregistrée le ${new Date(tgStatus.linkedAt).toLocaleString('fr-FR')}. Elle reste active après actualisation ou reconnexion.`
                  : 'Consultez uniquement vos propres soldes, dépôts, retraits, transferts et statut KYC depuis Telegram.'}
              </p>
            </div>
            <span
              className={`text-xs font-semibold ${
                tgStatus?.linked
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {tgStatus?.linked ? 'Liaison active' : 'Non associé'}
            </span>
          </div>

          {tgCode && (
            <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 p-3.5 space-y-1.5 text-xs bridge-fade-up">
              <p className="font-semibold text-[#061224] dark:text-blue-200">
                Envoyez cette commande exacte au bot Telegram BRIDGE :
              </p>
              <p className="font-mono text-sm font-bold text-[#0D4FD6] dark:text-blue-300 select-all">
                /link {tgCode.code}
              </p>
              <p className="text-[11px] text-slate-600 dark:text-blue-200/80">
                Code à usage unique valable jusqu’à {new Date(tgCode.expiresAt).toLocaleTimeString('fr-FR')}.
                {tgStatus?.linked
                  ? ' Votre liaison actuelle reste intacte tant que vous n’envoyez pas ce nouveau code.'
                  : ''}
              </p>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={tgBusy}
              onClick={async () => {
                setTgBusy(true);
                setTgMsg(null);
                try {
                  const res = await authFetch('/api/telegram/link/create', {
                    method: 'POST',
                    body: JSON.stringify({
                      displayName: profile ? `${profile.firstName} ${profile.lastName}`.trim() : 'Client BRIDGE',
                    }),
                  });
                  if (res.ok) {
                    const data = await res.json();
                    setTgCode(data);
                    setTgMsg(
                      data.currentlyLinked
                        ? 'Code de reconnexion généré. Votre compte actuel reste lié jusqu’à validation sur Telegram.'
                        : 'Code unique généré. Envoyez-le au bot Telegram pour activer la liaison.',
                    );
                  } else {
                    setTgMsg('Impossible de générer un code pour le moment.');
                  }
                } finally {
                  setTgBusy(false);
                }
              }}
              className="px-4 py-2 text-xs font-bold bg-[#061224] dark:bg-[#1565FF] text-white rounded-full shadow-[0_6px_16px_rgba(21,101,255,0.22)] hover:bg-[#1565FF] disabled:opacity-60 cursor-pointer"
            >
              {tgBusy
                ? 'Génération...'
                : tgStatus?.linked
                  ? 'Reconnecter un autre Telegram'
                  : 'Connecter Telegram'}
            </button>
            {tgStatus?.linked && (
              <button
                type="button"
                disabled={tgBusy}
                onClick={async () => {
                  setTgBusy(true);
                  setTgMsg(null);
                  try {
                    const res = await authFetch('/api/telegram/link/unlink', { method: 'POST' });
                    if (res.ok) {
                      setTgCode(null);
                      setTgMsg('Votre compte Telegram a été dissocié à votre demande.');
                      await loadTgStatus();
                    }
                  } finally {
                    setTgBusy(false);
                  }
                }}
                className="px-4 py-2 text-xs font-semibold text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900 rounded-xl hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-60 cursor-pointer"
              >
                Déconnecter Telegram
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadTgStatus()}
              className="px-4 py-2 text-xs font-semibold border border-slate-300 dark:border-slate-700 text-[#061224] dark:text-slate-100 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Actualiser
            </button>
          </div>
          {tgMsg && <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">{tgMsg}</p>}
        </div>
      </DashboardPanelCard>

      <DashboardKpiStrip
        items={[
          {
            label: 'Double authentification',
            value: profile?.twoFactorEnabled ? 'Activée' : 'Désactivée',
            subtext: 'OTP sur opérations sensibles',
            tone: 'emerald',
            icon: ShieldCheck,
          },
          {
            label: 'Sessions actives',
            value: activeSessionsCount,
            subtext: 'Appareils actuellement ouverts',
            tone: 'blue',
            icon: Smartphone,
          },
          {
            label: 'Historique connexions',
            value: sessions.length,
            subtext: 'Sessions journalisées',
            tone: 'violet',
            icon: Lock,
          },
          {
            label: 'Statut sécurité',
            value: profile?.accountStatus || 'ACTIVE',
            subtext: `Niveau KYC ${profile?.kycLevel ?? 0}/3`,
            tone: 'amber',
            icon: Shield,
          },
        ]}
      />

      <OtpModal
        open={otpOpen}
        target={profile?.email || ''}
        channel="EMAIL"
        purpose="LOGIN"
        title="Validation OTP 2FA"
        onVerified={apply2FA}
        onClose={() => setOtpOpen(false)}
      />
    </div>
  );
};

