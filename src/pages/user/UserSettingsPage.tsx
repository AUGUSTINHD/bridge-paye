import React, { useState } from "react";
import { doc, updateDoc } from "firebase/firestore";
import { Bell, CheckCircle2, Globe2, Settings, ShieldCheck, Smartphone, Wallet } from "lucide-react";
import { db, handleFirestoreError, OperationType } from "../../lib/firebase.ts";
import { DEFAULT_COUNTRIES } from "../../data/catalog.ts";
import { PWAInstallButton } from "../../components/PWAInstallButton.tsx";
import { useAuth } from "../../context/AuthContext.tsx";
import { useTheme } from "../../context/ThemeContext.tsx";
import { ThemeSwitcher } from "../../components/ThemeSwitcher.tsx";
import {
  DashboardKpiStrip,
  DashboardPageHeader,
  DashboardPanelCard,
} from "../../components/DashboardUi.tsx";

export const UserSettingsPage: React.FC = () => {
  const { profile, wallet } = useAuth();
  const { theme } = useTheme();
  const [emailAlerts, setEmailAlerts] = useState(true);
  const [saved, setSaved] = useState(false);

  const themeLabel = theme === 'night' ? 'Nuit' : theme === 'dark' ? 'Sombre' : 'Clair';

  return (
    <div className="space-y-5">
      <DashboardPageHeader
        icon={Settings}
        title="Paramètres"
        subtitle="Apparence (Clair, Sombre, Nuit), préférences de devise, notifications e-mail et configuration régionale."
      />

      <DashboardPanelCard
        title="Mode d’affichage (Clair / Sombre / Nuit)"
        subtitle="Personnalisez l’interface BRIDGE selon votre confort visuel"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
              Thème actif : {themeLabel}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
              Choisissez entre le mode Clair lumineux, le mode Sombre ardoise ou le mode Nuit bleu nuit profond.
            </p>
          </div>
          <ThemeSwitcher />
        </div>
      </DashboardPanelCard>

      <DashboardPanelCard
        title="Préférences du compte"
        subtitle="Paramètres généraux et notifications"
      >
        <div className="space-y-4">
          <div className="flex justify-between text-sm py-2.5 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
            <span className="text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">Devise principale du portefeuille</span>
            <span className="font-mono font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">{wallet?.primaryCurrency || 'XAF'}</span>
          </div>
          <div className="flex justify-between text-sm py-2.5 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
            <span className="text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">Pays de résidence</span>
            <span className="font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">{profile?.country || 'CM'}</span>
          </div>
          <label className="flex items-center justify-between text-sm py-2.5 cursor-pointer">
            <span className="text-slate-700 dark:text-slate-200 night:text-[#E6EEFF]">Recevoir les notifications transactionnelles par e-mail</span>
            <input
              type="checkbox"
              checked={emailAlerts}
              onChange={(e) => {
                setEmailAlerts(e.target.checked);
                setSaved(true);
              }}
            />
          </label>
          {saved && (
            <p className="text-xs text-emerald-700 dark:text-emerald-300 night:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/45 night:bg-emerald-950/45 border border-emerald-200 dark:border-emerald-900 night:border-emerald-900 rounded-xl p-3 font-semibold">
              Préférences enregistrées.
            </p>
          )}
        </div>
      </DashboardPanelCard>

      <DashboardPanelCard
        title="Application mobile BRIDGE"
        subtitle="Installez BRIDGE sur l’écran d’accueil de votre téléphone ou ordinateur pour un accès rapide"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] leading-relaxed">
            L’application installée fonctionne en plein écran, charge vos reçus plus vite et reste consultable même en connexion limitée.
          </p>
          <PWAInstallButton variant="card" />
        </div>
      </DashboardPanelCard>

      <DashboardKpiStrip
        items={[
          {
            label: 'Devise principale',
            value: wallet?.primaryCurrency || 'XAF',
            subtext: 'Portefeuille par défaut',
            tone: 'blue',
            icon: Wallet,
          },
          {
            label: 'Mode d’affichage',
            value: themeLabel,
            subtext: 'Thème visuel actif',
            tone: 'emerald',
            icon: Settings,
          },
          {
            label: 'Notifications e-mail',
            value: emailAlerts ? 'Activées' : 'Désactivées',
            subtext: 'Reçus et alertes',
            tone: 'violet',
            icon: Bell,
          },
          {
            label: 'Conformité KYC',
            value: profile?.kycStatus || 'UNVERIFIED',
            subtext: `Niveau ${profile?.kycLevel ?? 0}/3`,
            tone: 'amber',
            icon: ShieldCheck,
          },
        ]}
      />
    </div>
  );
};

