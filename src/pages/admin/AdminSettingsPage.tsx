import React, { useEffect, useState } from 'react';
import { doc, setDoc } from 'firebase/firestore';
import {
  CheckCircle2,
  Settings,
  ShieldAlert,
  ShieldCheck,
  AlertTriangle,
  Coins,
  KeyRound,
  Lock,
  Plug,
} from 'lucide-react';
import { authFetch, db, handleFirestoreError, OperationType } from '../../lib/firebase.ts';
import { formatMoney } from '../../data/catalog.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  AdminKpiStrip,
  AdminPageHeader,
  AdminPanelCard,
  type AdminKpiItem,
} from '../../components/admin/AdminUi.tsx';
import { DEFAULT_GLOBAL_WITHDRAWAL_BLOCKED_MSG } from '../../lib/p2p.ts';
import {
  MIN_DEPOSIT_AMOUNT_FCFA,
  MIN_WITHDRAWAL_AMOUNT_FCFA,
  resolveEffectiveWithdrawalCommissionPercent,
} from '../../lib/fees.ts';
import type { AdminMember, SystemSettings, Wallet } from '../../types/brige.ts';

export const AdminSettingsPage: React.FC<{
  settings: SystemSettings | null;
  admins?: AdminMember[];
  wallets?: Wallet[];
  onNavigate?: (path: string) => void;
}> = ({ settings, admins = [], wallets = [], onNavigate }) => {
  const { profile: currentAdmin } = useAuth();
  const [maintenanceMode, setMaintenanceMode] = useState(settings?.maintenanceMode ?? false);
  const [withdrawalsBlocked, setWithdrawalsBlocked] = useState(
    settings?.withdrawalsGloballyBlocked ?? false,
  );
  const [blockedMessage, setBlockedMessage] = useState(
    settings?.globalWithdrawalBlockedMessage || DEFAULT_GLOBAL_WITHDRAWAL_BLOCKED_MSG,
  );
  const [autoLimit, setAutoLimit] = useState(
    String(settings?.autoApproveLowRiskWithdrawalLimit ?? 500000),
  );
  const [depositProviderFeePct, setDepositProviderFeePct] = useState(
    String(settings?.depositProviderFeePercent ?? 5),
  );
  const [globalWithdrawalFeePct, setGlobalWithdrawalFeePct] = useState(
    String(resolveEffectiveWithdrawalCommissionPercent(settings)),
  );
  const [globalTransferFeePct, setGlobalTransferFeePct] = useState(
    String(settings?.globalTransferFeePercent ?? 0),
  );
  const [globalLinkFeePct, setGlobalLinkFeePct] = useState(
    String(settings?.globalPaymentLinkFeePercent ?? 1.5),
  );
  const [adminTreasuryUid, setAdminTreasuryUid] = useState(
    settings?.adminTreasuryUid || currentAdmin?.uid || '',
  );
  const [saved, setSaved] = useState(false);
  const [emailStatus, setEmailStatus] = useState<{
    configured: boolean;
    provider: string;
    fromAddress: string;
    supportEmail: string;
    missingVars: string[];
  } | null>(null);
  const [testingEmail, setTestingEmail] = useState(false);
  const [emailTestMsg, setEmailTestMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [emailPreviewHtml, setEmailPreviewHtml] = useState<string | null>(null);
  const [telegramStatus, setTelegramStatus] = useState<{
    configured: boolean;
    hasBotToken: boolean;
    hasChatId: boolean;
    hasWebhookSecret: boolean;
    adminCount?: number;
    chatIdPreview: string | null;
    missingVars: string[];
    totalLogged: number;
    webhookUrlHint: string;
    directory?: {
      linkedUsers: number;
      syncedUsers: number;
      adminSnapshotSyncedAt: string | null;
      adminUsersCount: number;
      adminTransactionsCount: number;
      auditLogsCount: number;
    };
    webhookInfo?: {
      url: string | null;
      allowedUpdates: string[];
      callbacksEnabled: boolean;
      pendingUpdateCount: number;
      lastErrorMessage: string | null;
    } | null;
  } | null>(null);
  const [telegramEvents, setTelegramEvents] = useState<
    Array<{
      id: string;
      type: string;
      title: string;
      reference?: string;
      amount?: number;
      currency?: string;
      sent: boolean;
      configured: boolean;
      error?: string;
      createdAt: string;
    }>
  >([]);
  const [telegramAuditLogs, setTelegramAuditLogs] = useState<
    Array<{
      id: string;
      actorType: 'ADMIN' | 'USER' | 'UNKNOWN';
      chatId: string;
      uid?: string;
      action: string;
      target?: string;
      allowed: boolean;
      details?: string;
      createdAt: string;
    }>
  >([]);
  const [testingTelegram, setTestingTelegram] = useState(false);
  const [registeringTelegramWebhook, setRegisteringTelegramWebhook] = useState(false);
  const [telegramFeedback, setTelegramFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const loadTelegramData = async () => {
    try {
      const [statusRes, eventsRes, auditRes] = await Promise.all([
        authFetch('/api/admin/telegram/status'),
        authFetch('/api/admin/telegram/events?limit=8'),
        authFetch('/api/admin/telegram/audit?limit=10'),
      ]);
      if (statusRes.ok) setTelegramStatus(await statusRes.json());
      if (eventsRes.ok) {
        const data = await eventsRes.json();
        if (Array.isArray(data.events)) setTelegramEvents(data.events);
      }
      if (auditRes.ok) {
        const data = await auditRes.json();
        if (Array.isArray(data.logs)) setTelegramAuditLogs(data.logs);
      }
    } catch {
      // ignore transient error
    }
  };

  useEffect(() => {
    let active = true;
    authFetch('/api/admin/email-status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setEmailStatus(data);
      })
      .catch(() => {});
    void loadTelegramData();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!settings) return;
    setMaintenanceMode(settings.maintenanceMode ?? false);
    setWithdrawalsBlocked(settings.withdrawalsGloballyBlocked ?? false);
    setBlockedMessage(
      settings.globalWithdrawalBlockedMessage || DEFAULT_GLOBAL_WITHDRAWAL_BLOCKED_MSG,
    );
    setAutoLimit(String(settings.autoApproveLowRiskWithdrawalLimit ?? 500000));
    setDepositProviderFeePct(String(settings.depositProviderFeePercent ?? 5));
    setGlobalWithdrawalFeePct(String(resolveEffectiveWithdrawalCommissionPercent(settings)));
    setGlobalTransferFeePct(String(settings.globalTransferFeePercent ?? 0));
    setGlobalLinkFeePct(String(settings.globalPaymentLinkFeePercent ?? 1.5));
    if (settings.adminTreasuryUid) setAdminTreasuryUid(settings.adminTreasuryUid);
  }, [settings]);

  const treasuryWallet = wallets.find((w) => w.userId === (adminTreasuryUid || currentAdmin?.uid));

  const kpis: AdminKpiItem[] = [
    {
      label: 'Retraits globaux',
      value: withdrawalsBlocked ? 'Bloqués' : 'Autorisés',
      subtext: withdrawalsBlocked
        ? DEFAULT_GLOBAL_WITHDRAWAL_BLOCKED_MSG
        : 'Décaissements automatiques (≥ 500 FCFA)',
      tone: withdrawalsBlocked ? 'amber' : 'emerald',
      icon: withdrawalsBlocked ? ShieldAlert : CheckCircle2,
    },
    {
      label: 'Frais Agrégateur Dépôt',
      value: `${Number(depositProviderFeePct) || 0}%`,
      subtext: settings?.depositFeeEnabled
        ? 'Frais BRIDGE dépôts actifs'
        : 'Frais BRIDGE dépôts désactivés (0%)',
      tone: 'blue',
      icon: Plug,
    },
    {
      label: 'Commission Retrait',
      value:
        settings?.withdrawalCommissionEnabled === false
          ? '0% (Off)'
          : `${Number(globalWithdrawalFeePct) || 0}%`,
      subtext: 'Créditée sur le compte revenus admin',
      tone: 'violet',
      icon: Coins,
    },
    {
      label: 'Solde Revenus Admin',
      value: formatMoney(treasuryWallet?.availableBalance || 0, treasuryWallet?.primaryCurrency || 'XAF'),
      subtext: 'Commissions, frais & recouvrements',
      tone: 'emerald',
      icon: KeyRound,
    },
  ];

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaved(false);
    try {
      const depPct = Math.max(0, Math.min(100, Number(depositProviderFeePct) || 0));
      const wdrPct = Math.max(0, Math.min(100, Number(globalWithdrawalFeePct) || 0));
      const trfPct = Math.max(0, Math.min(100, Number(globalTransferFeePct) || 0));
      const lnkPct = Math.max(0, Math.min(100, Number(globalLinkFeePct) || 0));

      const payload: SystemSettings = {
        id: 'global',
        maintenanceMode,
        defaultOtpProvider: 'console_hmac',
        defaultPaymentProvider: 'bridgepay',
        autoApproveLowRiskWithdrawalLimit: Number(autoLimit) || 500000,
        withdrawalsGloballyBlocked: withdrawalsBlocked,
        globalWithdrawalBlockedMessage:
          blockedMessage.trim() || DEFAULT_GLOBAL_WITHDRAWAL_BLOCKED_MSG,
        minDepositAmount: Math.max(
          MIN_DEPOSIT_AMOUNT_FCFA,
          Number(settings?.minDepositAmount || MIN_DEPOSIT_AMOUNT_FCFA),
        ),
        minWithdrawalAmount: Math.max(
          MIN_WITHDRAWAL_AMOUNT_FCFA,
          Number(settings?.minWithdrawalAmount || MIN_WITHDRAWAL_AMOUNT_FCFA),
        ),
        withdrawalCommissionEnabled: settings?.withdrawalCommissionEnabled ?? true,
        depositFeeEnabled: Boolean(settings?.depositFeeEnabled),
        depositFeeMode: settings?.depositFeeMode === 'FIXED' ? 'FIXED' : 'PERCENT',
        globalDepositFeeFixed: Number(settings?.globalDepositFeeFixed || 0),
        globalDepositFeePercent: Number(settings?.globalDepositFeePercent || 0),
        ...(settings?.depositMethodFees ? { depositMethodFees: settings.depositMethodFees } : {}),
        depositProviderFeePercent: depPct,
        globalWithdrawalFeePercent: wdrPct,
        globalTransferFeePercent: trfPct,
        globalPaymentLinkFeePercent: lnkPct,
        adminTreasuryUid: (adminTreasuryUid || currentAdmin?.uid || '').trim(),
        updatedAt: new Date().toISOString(),
      };
      await setDoc(doc(db, 'system_settings', 'global'), payload);
      setSaved(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'system_settings/global');
    }
  };

  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon={Settings}
        title="Paramètres globaux, Frais & Retraits"
        subtitle="Blocage temporaire des retraits, modification globale des frais et compte administrateur récepteur"
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-8">
          <AdminPanelCard
            title="Configuration globale BRIDGE"
            subtitle="S’applique immédiatement à tous les utilisateurs (sauf pourcentage personnalisé défini sur un client)"
          >
            <form onSubmit={handleSave} className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="flex items-center justify-between text-sm cursor-pointer p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 night:bg-red-950/40 border border-red-200 dark:border-red-900 night:border-red-900">
                  <div>
                    <span className="font-bold text-red-900 dark:text-red-200 night:text-red-200 block">
                      Bloquer temporairement tous les retraits
                    </span>
                    <span className="text-[11px] text-red-700 dark:text-red-300 night:text-red-300">
                      Affiche le message d’indisponibilité à tous les utilisateurs
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={withdrawalsBlocked}
                    onChange={(e) => setWithdrawalsBlocked(e.target.checked)}
                    className="w-4 h-4 accent-red-600"
                  />
                </label>

                <label className="flex items-center justify-between text-sm cursor-pointer p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 night:bg-[#050C1B] border border-slate-200 dark:border-slate-700 night:border-[#1E3354]">
                  <div>
                    <span className="font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] block">Mode maintenance</span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                      Contrôle technique de la plateforme
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={maintenanceMode}
                    onChange={(e) => setMaintenanceMode(e.target.checked)}
                    className="w-4 h-4 accent-[#1565FF]"
                  />
                </label>
              </div>

              {withdrawalsBlocked && (
                <div>
                  <label className="block text-xs font-semibold text-red-800 dark:text-red-300 night:text-red-300 mb-1.5">
                    Message affiché sur la page Retrait
                  </label>
                  <input
                    type="text"
                    value={blockedMessage}
                    onChange={(e) => setBlockedMessage(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-xs font-bold border border-red-200 dark:border-red-900 night:border-red-900 rounded-xl bg-red-50/40 dark:bg-red-950/30 night:bg-red-950/30 text-red-900 dark:text-red-200 night:text-red-200"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                    Frais Agrégateur Dépôt (coût indicatif %) — Séparé de BRIDGE
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={100}
                    value={depositProviderFeePct}
                    onChange={(e) => setDepositProviderFeePct(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                    Commission BRIDGE Retrait (%) — Défaut 7%
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={100}
                    value={globalWithdrawalFeePct}
                    onChange={(e) => setGlobalWithdrawalFeePct(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                    Frais Transfert P2P (coût plateforme %) — 0% client
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={100}
                    value={globalTransferFeePct}
                    onChange={(e) => setGlobalTransferFeePct(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                    Frais Globaux Liens de Paiement (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={100}
                    value={globalLinkFeePct}
                    onChange={(e) => setGlobalLinkFeePct(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                    Compte Administrateur Récepteur (Dettes & Frais Retraits)
                  </label>
                  <select
                    value={adminTreasuryUid}
                    onChange={(e) => setAdminTreasuryUid(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
                  >
                    {currentAdmin && (
                      <option value={currentAdmin.uid}>
                        {currentAdmin.firstName} {currentAdmin.lastName} ({currentAdmin.email}) — Moi
                      </option>
                    )}
                    {admins
                      .filter((a) => a.uid !== currentAdmin?.uid)
                      .map((a) => (
                        <option key={a.uid} value={a.uid}>
                          {a.name} ({a.email} · {a.role})
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                    Plafond d’auto-validation des retraits (XAF)
                  </label>
                  <input
                    type="number"
                    value={autoLimit}
                    onChange={(e) => setAutoLimit(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
                  />
                </div>
              </div>

              {saved && (
                <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 night:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 night:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 night:border-emerald-800 rounded-xl p-3">
                  Paramètres globaux, frais et compte administrateur enregistrés avec succès.
                </p>
              )}

              <button
                type="submit"
                className="px-6 py-2.5 text-xs font-bold bg-[#061224] dark:bg-[#1565FF] dark:hover:bg-blue-500 night:bg-[#1565FF] night:hover:bg-blue-500 hover:bg-[#1565FF] text-white rounded-full shadow-[0_6px_16px_rgba(21,101,255,0.22)] transition-colors cursor-pointer"
              >
                Enregistrer toute la configuration
              </button>
            </form>
          </AdminPanelCard>
        </div>

        <div className="lg:col-span-4 space-y-4">
          <AdminPanelCard
            title="Compte Administrateur Récepteur"
            subtitle="Destination des recouvrements et commissions"
          >
            <div className="space-y-3 text-xs text-slate-600 dark:text-slate-400 night:text-[#8DA2CB]">
              <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 night:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 night:border-emerald-800 p-4">
                <p className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 night:text-emerald-300">
                  Solde actuel du compte administrateur
                </p>
                <p className="mt-1 text-xl font-mono font-extrabold text-emerald-900 dark:text-emerald-200 night:text-emerald-200 tabular-nums">
                  {formatMoney(
                    treasuryWallet?.availableBalance || 0,
                    treasuryWallet?.primaryCurrency || 'XAF',
                  )}
                </p>
                <p className="mt-1 text-[11px] text-emerald-700 dark:text-emerald-400 night:text-emerald-400 font-mono truncate">
                  UID : {adminTreasuryUid || currentAdmin?.uid || '—'}
                </p>
              </div>
              <p>
                • Dès qu’un client effectue un dépôt (≥ 500 FCFA), ses dettes actives et d’éventuels frais BRIDGE configurés sont crédités ici automatiquement.
              </p>
              <p>
                • Lors d’un retrait client confirmé (≥ 500 FCFA), la commission BRIDGE ({globalWithdrawalFeePct}% par défaut ou taux personnalisé utilisateur) est créditée automatiquement sur ce portefeuille.
              </p>
              <p>
                • Les frais agrégateur ({depositProviderFeePct}%) restent strictement séparés des frais BRIDGE pour éviter toute double facturation.
              </p>
              {onNavigate && (
                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onNavigate('/admin/commissions')}
                    className="w-full py-2.5 px-4 text-xs font-bold border border-[#1565FF] text-[#1565FF] dark:text-blue-400 hover:bg-[#1565FF]/10 rounded-xl transition-colors cursor-pointer"
                  >
                    Ouvrir Gestion des Commissions & Frais →
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('/admin/finances/withdraw')}
                    className="w-full py-2.5 px-4 text-xs font-bold bg-[#1565FF] hover:bg-[#061224] dark:hover:bg-blue-500 night:hover:bg-blue-500 text-white rounded-xl transition-colors cursor-pointer"
                  >
                    Retirer les revenus administrateur →
                  </button>
                </div>
              )}
            </div>
          </AdminPanelCard>

          <AdminPanelCard
            title="E-mail automatique de bienvenue"
            subtitle="Modèle premium envoyé automatiquement après chaque inscription"
          >
            <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-slate-50 dark:bg-slate-950/60 p-3 space-y-1">
                <p className="font-bold text-[#061224] dark:text-slate-100">
                  Statut :{' '}
                  {emailStatus?.configured
                    ? `Actif (${emailStatus.provider})`
                    : 'Non configuré (secrets serveur requis)'}
                </p>
                {emailStatus?.supportEmail && (
                  <p className="font-mono text-[11px] opacity-85">
                    Support : {emailStatus.supportEmail}
                  </p>
                )}
                {!emailStatus?.configured && (
                  <p className="text-[11px] text-amber-800 dark:text-amber-300">
                    Ajoutez <span className="font-mono font-semibold">RESEND_API_KEY</span>,{' '}
                    <span className="font-mono font-semibold">BREVO_API_KEY</span> ou{' '}
                    <span className="font-mono font-semibold">SMTP_HOST / SMTP_USER / SMTP_PASS</span>{' '}
                    dans les secrets serveur pour activer l’envoi réel.
                  </p>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const name = currentAdmin
                      ? `${currentAdmin.firstName} ${currentAdmin.lastName}`.trim()
                      : 'Jean Dupont';
                    const res = await authFetch(
                      `/api/email/welcome/preview?name=${encodeURIComponent(name)}`,
                    );
                    if (res.ok) {
                      const data = await res.json();
                      if (typeof data.html === 'string') setEmailPreviewHtml(data.html);
                    }
                  }}
                  className="flex-1 py-2 px-3 text-xs font-semibold border border-slate-300 dark:border-slate-700 text-[#061224] dark:text-slate-100 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Aperçu du mail
                </button>
                <button
                  type="button"
                  disabled={testingEmail}
                  onClick={async () => {
                    setTestingEmail(true);
                    setEmailTestMsg(null);
                    try {
                      const res = await authFetch('/api/admin/email/test-welcome', {
                        method: 'POST',
                        body: JSON.stringify({
                          to: currentAdmin?.email,
                          name: currentAdmin
                            ? `${currentAdmin.firstName} ${currentAdmin.lastName}`.trim()
                            : 'Administrateur BRIDGE',
                        }),
                      });
                      const data = await res.json();
                      setEmailTestMsg({
                        ok: Boolean(data.sent),
                        text: data.sent
                          ? `E-mail de test envoyé à ${data.recipient} via ${data.provider}.`
                          : String(data.reason || 'Envoi impossible pour le moment.'),
                      });
                    } catch {
                      setEmailTestMsg({
                        ok: false,
                        text: 'Impossible de joindre le serveur pour envoyer le test.',
                      });
                    } finally {
                      setTestingEmail(false);
                    }
                  }}
                  className="flex-1 py-2 px-3 text-xs font-bold bg-[#061224] dark:bg-[#1565FF] text-white rounded-full shadow-[0_6px_16px_rgba(21,101,255,0.22)] hover:bg-[#1565FF] disabled:opacity-60 cursor-pointer"
                >
                  {testingEmail ? 'Envoi...' : 'Envoyer un test'}
                </button>
              </div>

              {emailTestMsg && (
                <p
                  className={`p-2.5 rounded-xl border text-[11px] font-medium ${
                    emailTestMsg.ok
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                      : 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                  }`}
                >
                  {emailTestMsg.text}
                </p>
              )}
            </div>
          </AdminPanelCard>

          <AdminPanelCard
            title="Bot Telegram d’administration — BRIDGE PAY CONTROL"
            subtitle="Supervision temps réel, espace utilisateur isolé (code unique), alertes ciblées et journal d’audit"
          >
            <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-slate-50 dark:bg-slate-950/60 p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-bold text-[#061224] dark:text-slate-100">
                    Statut :{' '}
                    {telegramStatus?.configured
                      ? 'Actif et prêt à notifier'
                      : 'Non configuré (secrets serveur requis)'}
                  </p>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      telegramStatus?.configured
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                    }`}
                  >
                    {telegramStatus?.configured ? 'Connecté' : 'En attente'}
                  </span>
                </div>
                {telegramStatus?.chatIdPreview && (
                  <p className="font-mono text-[11px] opacity-85">
                    Chat admin : {telegramStatus.chatIdPreview}
                    {typeof telegramStatus.adminCount === 'number' && telegramStatus.adminCount > 1
                      ? ` (${telegramStatus.adminCount} admins autorisés)`
                      : ''}
                  </p>
                )}
                {telegramStatus?.webhookUrlHint && (
                  <p className="font-mono text-[11px] opacity-80 break-all">
                    Webhook : {telegramStatus.webhookUrlHint}
                  </p>
                )}
                {telegramStatus?.webhookInfo && (
                  <div className="space-y-1">
                    <p
                      className={`text-[11px] font-semibold ${
                        telegramStatus.webhookInfo.callbacksEnabled
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      Boutons interactifs :{' '}
                      {telegramStatus.webhookInfo.callbacksEnabled
                        ? 'Actifs (callback_query autorisé)'
                        : 'À réactiver — cliquez sur « Activer les commandes »'}
                    </p>
                    {telegramStatus.webhookInfo.lastErrorMessage && (
                      <p className="text-[11px] text-rose-700 dark:text-rose-300 break-words">
                        Dernière erreur webhook : {telegramStatus.webhookInfo.lastErrorMessage}
                      </p>
                    )}
                  </div>
                )}
                {!telegramStatus?.configured && (
                  <p className="text-[11px] text-amber-800 dark:text-amber-300">
                    Ajoutez <span className="font-mono font-semibold">TELEGRAM_BOT_TOKEN</span>,{' '}
                    <span className="font-mono font-semibold">TELEGRAM_CHAT_ID</span> et{' '}
                    <span className="font-mono font-semibold">TELEGRAM_WEBHOOK_SECRET</span> (optionnel :{' '}
                    <span className="font-mono font-semibold">TELEGRAM_ADMIN_CHAT_IDS</span>) dans
                    les secrets serveur.
                  </p>
                )}
                {telegramStatus?.configured && !telegramStatus?.hasWebhookSecret && (
                  <p className="text-[11px] text-amber-800 dark:text-amber-300">
                    Pour activer les menus et commandes interactives (<span className="font-mono">/admin</span>,{' '}
                    <span className="font-mono">/users</span>, <span className="font-mono">/user</span>,{' '}
                    <span className="font-mono">/statistics</span>, <span className="font-mono">/alerts</span>,{' '}
                    <span className="font-mono">/pending</span>, <span className="font-mono">/reconcile</span>), ajoutez{' '}
                    <span className="font-mono font-semibold">TELEGRAM_WEBHOOK_SECRET</span>.
                  </p>
                )}
              </div>

              {telegramStatus?.directory && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 p-2.5">
                    <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                      Utilisateurs liés
                    </p>
                    <p className="mt-0.5 text-sm font-bold text-[#061224] dark:text-slate-100 tabular-nums">
                      {telegramStatus.directory.linkedUsers}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 p-2.5">
                    <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                      Comptes synchro.
                    </p>
                    <p className="mt-0.5 text-sm font-bold text-[#061224] dark:text-slate-100 tabular-nums">
                      {telegramStatus.directory.adminUsersCount}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 p-2.5">
                    <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                      Transactions
                    </p>
                    <p className="mt-0.5 text-sm font-bold text-[#061224] dark:text-slate-100 tabular-nums">
                      {telegramStatus.directory.adminTransactionsCount}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 p-2.5">
                    <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                      Audit Telegram
                    </p>
                    <p className="mt-0.5 text-sm font-bold text-[#061224] dark:text-slate-100 tabular-nums">
                      {telegramStatus.directory.auditLogsCount}
                    </p>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={testingTelegram}
                  onClick={async () => {
                    setTestingTelegram(true);
                    setTelegramFeedback(null);
                    try {
                      const res = await authFetch('/api/admin/telegram/test', { method: 'POST' });
                      const data = await res.json();
                      setTelegramFeedback({
                        ok: Boolean(data.sent),
                        text: data.sent
                          ? 'Notification de test envoyée sur votre bot Telegram.'
                          : String(data.error || 'Envoi impossible pour le moment.'),
                      });
                      await loadTelegramData();
                    } catch {
                      setTelegramFeedback({
                        ok: false,
                        text: 'Impossible de joindre le serveur pour tester Telegram.',
                      });
                    } finally {
                      setTestingTelegram(false);
                    }
                  }}
                  className="flex-1 py-2 px-3 text-xs font-bold bg-[#061224] dark:bg-[#1565FF] text-white rounded-full shadow-[0_6px_16px_rgba(21,101,255,0.22)] hover:bg-[#1565FF] disabled:opacity-60 cursor-pointer"
                >
                  {testingTelegram ? 'Envoi...' : 'Envoyer un test Telegram'}
                </button>
                <button
                  type="button"
                  disabled={registeringTelegramWebhook}
                  onClick={async () => {
                    setRegisteringTelegramWebhook(true);
                    setTelegramFeedback(null);
                    try {
                      const res = await authFetch('/api/admin/telegram/register-webhook', {
                        method: 'POST',
                        body: JSON.stringify({}),
                      });
                      const data = await res.json();
                      setTelegramFeedback({
                        ok: Boolean(data.ok),
                        text: String(data.message || 'Opération terminée.'),
                      });
                    } catch {
                      setTelegramFeedback({
                        ok: false,
                        text: 'Impossible d’enregistrer le webhook Telegram.',
                      });
                    } finally {
                      setRegisteringTelegramWebhook(false);
                    }
                  }}
                  className="flex-1 py-2 px-3 text-xs font-semibold border border-slate-300 dark:border-slate-700 text-[#061224] dark:text-slate-100 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                >
                  {registeringTelegramWebhook ? 'Activation...' : 'Activer les commandes'}
                </button>
                <button
                  type="button"
                  onClick={() => void loadTelegramData()}
                  className="py-2 px-3 text-xs font-semibold border border-slate-300 dark:border-slate-700 text-[#061224] dark:text-slate-100 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Actualiser
                </button>
              </div>

              {telegramFeedback && (
                <p
                  className={`p-2.5 rounded-xl border text-[11px] font-medium ${
                    telegramFeedback.ok
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                      : 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                  }`}
                >
                  {telegramFeedback.text}
                </p>
              )}

              <div className="space-y-1.5 pt-1">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Dernières alertes ({telegramEvents.length})
                </p>
                {telegramEvents.length === 0 ? (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 italic">
                    Aucune notification enregistrée pour le moment.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                    {telegramEvents.map((ev) => (
                      <div
                        key={ev.id}
                        className="px-3 py-2 flex items-center justify-between gap-2 bg-white dark:bg-slate-900/40"
                      >
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold text-[#061224] dark:text-slate-100 truncate">
                            {ev.title}
                          </p>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                            {ev.reference ? `${ev.reference} · ` : ''}
                            {new Date(ev.createdAt).toLocaleString('fr-FR')}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            ev.sent
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                              : !ev.configured
                                ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                                : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                          }`}
                        >
                          {ev.sent ? 'Envoyé' : !ev.configured ? 'Non configuré' : 'Erreur'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-1.5 pt-1">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Journal d’audit Telegram ({telegramAuditLogs.length})
                </p>
                {telegramAuditLogs.length === 0 ? (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 italic">
                    Aucune consultation ou action enregistrée pour le moment.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                    {telegramAuditLogs.map((log) => (
                      <div
                        key={log.id}
                        className="px-3 py-2 flex items-center justify-between gap-2 bg-white dark:bg-slate-900/40"
                      >
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold text-[#061224] dark:text-slate-100 truncate">
                            {log.actorType} · <span className="font-mono">{log.action}</span>
                          </p>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                            {log.target ? `${log.target} · ` : ''}
                            {new Date(log.createdAt).toLocaleString('fr-FR')}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            log.allowed
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                              : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                          }`}
                        >
                          {log.allowed ? 'Autorisé' : 'Bloqué'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </AdminPanelCard>
        </div>
      </div>

      <AdminKpiStrip items={kpis} />

      {emailPreviewHtml && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="text-sm font-bold text-[#061224] dark:text-slate-100">
                Aperçu — E-mail de bienvenue BRIDGE
              </span>
              <button
                type="button"
                onClick={() => setEmailPreviewHtml(null)}
                className="px-2.5 py-1 text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                Fermer
              </button>
            </div>
            <iframe
              title="Aperçu e-mail de bienvenue BRIDGE"
              srcDoc={emailPreviewHtml}
              sandbox=""
              className="w-full h-[540px] border-0 bg-[#EEF2F7]"
            />
          </div>
        </div>
      )}
    </div>
  );
};

