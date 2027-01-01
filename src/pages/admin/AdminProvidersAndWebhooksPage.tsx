import React, { useEffect, useState } from 'react';
import {
  ShieldAlert,
  Webhook,
  CheckCircle2,
  Plug,
  Settings,
  ShieldCheck,
  AlertTriangle,
  KeyRound,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { formatMoney } from '../../data/catalog.ts';
import { StatusText } from '../../components/StatusText.tsx';
import {
  AdminEmptyState,
  AdminKpiStrip,
  AdminPageHeader,
  AdminPanelCard,
  type AdminKpiItem,
} from '../../components/admin/AdminUi.tsx';

interface EnvChecklistItem {
  key: string;
  category: string;
  configured: boolean;
  description: string;
  source: string;
}

export const AdminProvidersAndWebhooksPage: React.FC<{ mode: 'providers' | 'webhooks' }> = ({
  mode,
}) => {
  const [providers, setProviders] = useState<Array<{ name: string; displayName: string; configured: boolean; mode: string }>>([]);
  const [checklist, setChecklist] = useState<EnvChecklistItem[]>([]);
  const [environment, setEnvironment] = useState<string>('development');
  const [paymentUrlIssue, setPaymentUrlIssue] = useState<string | null>(null);
  const [keyDiag, setKeyDiag] = useState<{
    keyModeMismatch: boolean;
    bridgePay?: {
      env: 'TEST' | 'LIVE';
      configured: boolean;
      liveReady?: boolean;
      apiKeyMode: string;
      keyModeMismatch: boolean;
      webhookSecretConfigured: boolean;
      proxyConfigured?: boolean;
      missingParams: string[];
      supportedCurrency: string;
      supportedChannels: string[];
      webhookUrlHint?: string;
    };
  } | null>(null);
  const [bridgePayUrlCopied, setBridgePayUrlCopied] = useState(false);
  const [checkingOutboundIp, setCheckingOutboundIp] = useState(false);
  const [outboundIpInfo, setOutboundIpInfo] = useState<{
    ip: string | null;
    viaProxy: boolean;
    proxyConfigured: boolean;
    error?: string | null;
  } | null>(null);
  const [outboundIpCopied, setOutboundIpCopied] = useState(false);
  const [testingBridgePay, setTestingBridgePay] = useState(false);
  const [bridgePayTestResult, setBridgePayTestResult] = useState<{
    ok: boolean;
    message: string;
    webhookSecretConfigured?: boolean;
  } | null>(null);
  const [testingBridgePayWebhook, setTestingBridgePayWebhook] = useState(false);
  const [bridgePayWebhookTestResult, setBridgePayWebhookTestResult] = useState<{
    ok: boolean;
    message: string;
    signaturePrefix?: string;
    eventId?: string;
  } | null>(null);
  const [reconciling, setReconciling] = useState(false);
  const [reconcileResult, setReconcileResult] = useState<{
    checkedCount: number;
    completedCount: number;
    failedCount: number;
    pendingCount: number;
    error?: string;
  } | null>(null);
  const [events, setEvents] = useState<
    Array<{
      id: string;
      eventId: string;
      reference: string;
      status: string;
      amount: number;
      currency: string;
      signatureValid: boolean;
      receivedAt: string;
    }>
  >([]);

  const loadData = async () => {
    try {
      const pRes = await fetch('/api/providers/status?checkPayout=1');
      const pData = await pRes.json();
      setProviders(pData.providers || []);
      setChecklist(Array.isArray(pData.checklist) ? pData.checklist : []);
      setEnvironment(String(pData.environment || 'development'));
      setPaymentUrlIssue(pData.paymentUrlIssue ?? null);
      setKeyDiag({
        keyModeMismatch: Boolean(pData.keyModeMismatch),
        bridgePay: pData.bridgePay,
      });

      const wRes = await authFetch('/api/admin/webhooks');
      if (wRes.ok) {
        const wData = await wRes.json();
        setEvents(wData.events || []);
      }
    } catch {
      // Ignore if unauthenticated
    }
  };

  const copyBridgePayWebhookUrl = async () => {
    const url =
      keyDiag?.bridgePay?.webhookUrlHint ||
      (typeof window !== 'undefined' ? `${window.location.origin}/webhooks/bridgepay` : '/webhooks/bridgepay');
    if (typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(url);
      setBridgePayUrlCopied(true);
      setTimeout(() => setBridgePayUrlCopied(false), 2000);
    } catch {
      // Ignore clipboard rejection
    }
  };

  const checkOutboundIp = async () => {
    setCheckingOutboundIp(true);
    try {
      const res = await authFetch('/api/admin/outbound-ip');
      const data = await res.json();
      setOutboundIpInfo({
        ip: typeof data.ip === 'string' ? data.ip : null,
        viaProxy: Boolean(data.viaProxy),
        proxyConfigured: Boolean(data.proxyConfigured),
        error: typeof data.error === 'string' ? data.error : null,
      });
    } catch {
      setOutboundIpInfo({
        ip: null,
        viaProxy: false,
        proxyConfigured: Boolean(keyDiag?.bridgePay?.proxyConfigured),
        error: 'Impossible de détecter l’adresse IP sortante pour le moment.',
      });
    } finally {
      setCheckingOutboundIp(false);
    }
  };

  const copyOutboundIp = async () => {
    if (!outboundIpInfo?.ip || typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(outboundIpInfo.ip);
      setOutboundIpCopied(true);
      setTimeout(() => setOutboundIpCopied(false), 2000);
    } catch {
      // Ignore clipboard rejection
    }
  };

  const testBridgePayAuth = async () => {
    setTestingBridgePay(true);
    setBridgePayTestResult(null);
    try {
      const res = await authFetch('/api/admin/bridgepay/test-auth', { method: 'POST' });
      const data = await res.json();
      setBridgePayTestResult({
        ok: Boolean(data.ok),
        message: String(data.message || data.error || 'Résultat indisponible.'),
        webhookSecretConfigured: Boolean(data.webhookSecretConfigured),
      });
    } catch {
      setBridgePayTestResult({
        ok: false,
        message: 'Impossible de joindre le serveur BRIDGE pour tester Bridge Pay.',
      });
    } finally {
      setTestingBridgePay(false);
    }
  };

  const testBridgePayWebhook = async () => {
    setTestingBridgePayWebhook(true);
    setBridgePayWebhookTestResult(null);
    try {
      const res = await authFetch('/api/admin/bridgepay/test-webhook', { method: 'POST' });
      const data = await res.json();
      setBridgePayWebhookTestResult({
        ok: Boolean(data.ok),
        message: String(data.message || data.error || 'Résultat indisponible.'),
        signaturePrefix: typeof data.signaturePrefix === 'string' ? data.signaturePrefix : undefined,
        eventId: typeof data.eventId === 'string' ? data.eventId : undefined,
      });
    } catch {
      setBridgePayWebhookTestResult({
        ok: false,
        message: 'Impossible de tester la validation webhook BRIDGE PAY.',
      });
    } finally {
      setTestingBridgePayWebhook(false);
    }
  };

  const runPendingReconciliation = async () => {
    setReconciling(true);
    setReconcileResult(null);
    try {
      const res = await authFetch('/api/payments/reconcile-pending', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setReconcileResult({
          checkedCount: 0,
          completedCount: 0,
          failedCount: 0,
          pendingCount: 0,
          error: String(data.error || 'Échec de la réconciliation.'),
        });
      } else {
        setReconcileResult({
          checkedCount: Number(data.checkedCount || 0),
          completedCount: Number(data.completedCount || 0),
          failedCount: Number(data.failedCount || 0),
          pendingCount: Number(data.pendingCount || 0),
        });
      }
      await loadData();
    } catch {
      setReconcileResult({
        checkedCount: 0,
        completedCount: 0,
        failedCount: 0,
        pendingCount: 0,
        error: 'Erreur réseau lors de la réconciliation.',
      });
    } finally {
      setReconciling(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const configuredCount = checklist.filter((c) => c.configured).length;
  const activeMode = keyDiag?.bridgePay?.liveReady
    ? 'LIVE'
    : keyDiag?.bridgePay?.env === 'LIVE'
      ? 'INCOMPLET'
      : 'TEST';

  const kpis: AdminKpiItem[] = [
    {
      label: 'Passerelle active',
      value: 'BRIDGE PAY',
      subtext: 'Mobile Money & Cartes (abstraction sécurisée)',
      tone: 'blue',
      icon: Plug,
    },
    {
      label: 'Mode de paiement',
      value: activeMode,
      subtext: keyDiag?.bridgePay
        ? `Clé ${(keyDiag.bridgePay.apiKeyMode || 'missing').toUpperCase()} · ${keyDiag.bridgePay.webhookSecretConfigured ? 'Webhook signé' : 'Secret webhook requis'}`
        : `Environnement ${environment}`,
      tone: keyDiag?.bridgePay?.liveReady ? 'emerald' : 'amber',
      icon: KeyRound,
    },
    {
      label: 'Variables serveur',
      value: `${configuredCount}/${checklist.length}`,
      subtext: configuredCount === checklist.length ? 'Configuration complète' : 'Variables à compléter',
      tone: 'violet',
      icon: Settings,
    },
    {
      label: 'Webhooks vérifiés',
      value: events.length,
      subtext: `${events.filter((e) => e.signatureValid).length} signatures HMAC valides`,
      tone: 'amber',
      icon: Webhook,
    },
  ];

  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon={mode === 'providers' ? Plug : Webhook}
        title={
          mode === 'providers'
            ? 'BRIDGE PAY & Configuration Serveur'
            : 'Journal des Webhooks (/webhooks/bridgepay)'
        }
        subtitle="Vérification des clés serveur, du mode LIVE, des variables sécurisées et des signatures cryptographiques HMAC-SHA256"
        actions={
          <button
            type="button"
            onClick={runPendingReconciliation}
            disabled={reconciling}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-[#1565FF] text-white rounded-full shadow-[0_8px_20px_rgba(21,101,255,0.24)] hover:bg-[#0D4FD6] transition-colors cursor-pointer disabled:opacity-60"
          >
            <Webhook className="w-4 h-4" />
            <span>{reconciling ? 'Réconciliation...' : 'Réconcilier en attente'}</span>
          </button>
        }
      />

      <AdminKpiStrip items={kpis} />

      {keyDiag?.bridgePay && (
        <div
          className={`rounded-2xl p-4 border text-xs space-y-3 ${
            keyDiag.bridgePay.keyModeMismatch || !keyDiag.bridgePay.configured || !keyDiag.bridgePay.webhookSecretConfigured
              ? 'bg-amber-50 dark:bg-amber-950/40 night:bg-amber-950/40 border-amber-200 dark:border-amber-800/70 text-amber-950 dark:text-amber-200'
              : 'bg-emerald-50 dark:bg-emerald-950/40 night:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-950 dark:text-emerald-200'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-bold">
                Passerelle Bridge Pay — Mode {keyDiag.bridgePay.env} · Mobile Money &amp; Cartes ({keyDiag.bridgePay.supportedCurrency})
              </p>
              <p className="opacity-85 mt-0.5">
                Clé API :{' '}
                <span className="font-mono font-semibold">
                  {keyDiag.bridgePay.configured ? `configurée (${keyDiag.bridgePay.apiKeyMode.toUpperCase()})` : 'manquante (BRIDGE_PAY_API_KEY)'}
                </span>{' '}
                · Secret Webhook :{' '}
                <span className="font-mono font-semibold">
                  {keyDiag.bridgePay.webhookSecretConfigured ? 'configuré' : 'manquant (BRIDGE_PAY_WEBHOOK_SECRET)'}
                </span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={testBridgePayAuth}
                disabled={testingBridgePay}
                className="px-2.5 py-1 rounded-lg bg-[#1565FF] text-white font-semibold hover:bg-[#061224] disabled:opacity-60 cursor-pointer"
              >
                {testingBridgePay ? 'Test en cours...' : 'Tester la clé Bridge Pay'}
              </button>
              <button
                type="button"
                onClick={testBridgePayWebhook}
                disabled={testingBridgePayWebhook}
                className="px-2.5 py-1 rounded-lg bg-[#061224] dark:bg-slate-800 text-white font-semibold hover:bg-[#1565FF] disabled:opacity-60 cursor-pointer"
              >
                {testingBridgePayWebhook ? 'Validation...' : 'Tester webhook HMAC Bridge Pay'}
              </button>
            </div>
          </div>

          <div className="pt-2 border-t border-current/15 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="font-semibold">
                URL de Webhook à enregistrer dans votre tableau de bord Bridge Pay :
              </p>
              <p className="font-mono font-bold break-all mt-0.5">
                {keyDiag.bridgePay.webhookUrlHint ||
                  (typeof window !== 'undefined' ? `${window.location.origin}/webhooks/bridgepay` : '/webhooks/bridgepay')}
              </p>
              <p className="text-[11px] opacity-85 mt-0.5">
                Événements recommandés : <span className="font-mono">transaction.success</span>, <span className="font-mono">transaction.failed</span>, <span className="font-mono">payout.success</span>, <span className="font-mono">payout.failed</span>. Bridge Pay générera alors votre <span className="font-mono">BRIDGE_PAY_WEBHOOK_SECRET</span> à copier dans les secrets serveur.
              </p>
            </div>
            <button
              type="button"
              onClick={copyBridgePayWebhookUrl}
              className="px-2.5 py-1 rounded-lg bg-white/85 dark:bg-slate-900/70 night:bg-[#081226] border border-current/25 font-semibold hover:opacity-90 cursor-pointer shrink-0"
            >
              {bridgePayUrlCopied ? 'URL copiée !' : 'Copier l’URL Webhook'}
            </button>
          </div>

          <div className="pt-2 border-t border-current/15 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="font-semibold">
                Adresse IP sortante des paiements :{' '}
                <span className="font-mono font-bold">
                  {keyDiag.bridgePay.proxyConfigured ? 'Proxy IP fixe actif (BRIDGE_PAY_PROXY_URL)' : 'Sortie directe serveur'}
                </span>
              </p>
              {outboundIpInfo?.ip ? (
                <p className="font-mono font-bold text-sm mt-0.5">
                  {outboundIpInfo.ip}{' '}
                  <span className="text-[11px] font-sans font-normal opacity-80">
                    ({outboundIpInfo.viaProxy ? 'IP fixe via proxy' : 'IP directe de l’hébergeur'})
                  </span>
                </p>
              ) : outboundIpInfo?.error ? (
                <p className="text-[11px] text-red-700 dark:text-red-300 mt-0.5">{outboundIpInfo.error}</p>
              ) : (
                <p className="text-[11px] opacity-85 mt-0.5">
                  Définissez la variable secrète serveur <span className="font-mono">BRIDGE_PAY_PROXY_URL</span> (ou hébergez sur VPS/Render Starter) puis vérifiez l’IP sortante à autoriser pour les paiements.
                </p>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {outboundIpInfo?.ip && (
                <button
                  type="button"
                  onClick={copyOutboundIp}
                  className="px-2.5 py-1 rounded-lg bg-white/85 dark:bg-slate-900/70 night:bg-[#081226] border border-current/25 font-semibold hover:opacity-90 cursor-pointer"
                >
                  {outboundIpCopied ? 'IP copiée !' : 'Copier l’IP'}
                </button>
              )}
              <button
                type="button"
                onClick={checkOutboundIp}
                disabled={checkingOutboundIp}
                className="px-2.5 py-1 rounded-lg bg-[#061224] dark:bg-slate-800 text-white font-semibold hover:bg-[#1565FF] disabled:opacity-60 cursor-pointer"
              >
                {checkingOutboundIp ? 'Détection...' : 'Vérifier l’IP sortante'}
              </button>
            </div>
          </div>

          {keyDiag.bridgePay.keyModeMismatch && (
            <p className="text-red-700 dark:text-red-300 font-semibold">
              Incohérence détectée : votre clé API ({keyDiag.bridgePay.apiKeyMode}) ne correspond pas à BRIDGE_PAY_ENV={keyDiag.bridgePay.env}.
            </p>
          )}

          {bridgePayTestResult && (
            <div
              className={`p-2.5 rounded-xl border text-[11px] font-medium ${
                bridgePayTestResult.ok
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                  : 'bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
              }`}
            >
              <p className="font-bold">{bridgePayTestResult.message}</p>
            </div>
          )}

          {bridgePayWebhookTestResult && (
            <div
              className={`p-2.5 rounded-xl border text-[11px] font-medium ${
                bridgePayWebhookTestResult.ok
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                  : 'bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
              }`}
            >
              <p className="font-bold">{bridgePayWebhookTestResult.message}</p>
              {bridgePayWebhookTestResult.signaturePrefix && (
                <p className="font-mono opacity-85 mt-0.5">
                  Événement : {bridgePayWebhookTestResult.eventId} · Signature HMAC-SHA256 : {bridgePayWebhookTestResult.signaturePrefix}...
                </p>
              )}
            </div>
          )}
          {reconcileResult && (
            <div
              className={`mt-2 p-2.5 rounded-xl border text-[11px] font-medium ${
                reconcileResult.error
                  ? 'bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
                  : 'bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800 text-blue-950 dark:text-blue-200'
              }`}
            >
              {reconcileResult.error
                ? reconcileResult.error
                : `Réconciliation terminée : ${reconcileResult.checkedCount} vérifiée(s) · ${reconcileResult.completedCount} confirmée(s) · ${reconcileResult.failedCount} échouée(s) · ${reconcileResult.pendingCount} toujours en attente.`}
            </div>
          )}
        </div>
      )}

      {mode === 'providers' && paymentUrlIssue && paymentUrlIssue !== 'MISSING' && (
        <div className="bg-amber-50 dark:bg-amber-950/50 night:bg-amber-950/50 border border-amber-200 dark:border-amber-800/70 night:border-amber-800/70 rounded-2xl p-4 text-xs text-amber-900 dark:text-amber-200 night:text-amber-200">
          <span className="font-bold">Diagnostic URL API :</span>{' '}
          <span>
            {paymentUrlIssue === 'INVALID_FORMAT'
              ? 'la valeur enregistrée n’est pas une URL valide. Elle doit commencer par https:// sans guillemets.'
              : paymentUrlIssue === 'HTTPS_REQUIRED'
                ? 'en mode production, l’URL de passerelle doit impérativement commencer par https://.'
                : 'l’URL de passerelle ne peut pas pointer vers localhost ou une adresse IP privée.'}
          </span>
        </div>
      )}

      {mode === 'providers' && checklist.length > 0 && (
        <AdminPanelCard
          title={`Variables serveur (${configuredCount}/${checklist.length})`}
          subtitle={`Environnement actif : ${environment} · Base de données et e-mails gérés via Firebase`}
          noPadding
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] text-xs font-medium text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                <tr>
                  <th className="px-4 py-3">Variable</th>
                  <th className="px-4 py-3">Rôle</th>
                  <th className="px-4 py-3">Où obtenir la valeur</th>
                  <th className="px-4 py-3">Statut serveur</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] night:divide-[#1B2F52]">
                {checklist.map((item) => (
                  <tr key={item.key} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 night:hover:bg-[#0E1C38]">
                    <td className="px-4 py-3 font-mono text-xs font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] whitespace-nowrap">
                      {item.key}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                      {item.description}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                      {item.source}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <StatusText status={item.configured ? 'ACTIVE' : 'PENDING'} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </AdminPanelCard>
      )}

      {mode === 'providers' && (
        <AdminPanelCard title="Connecteurs de paiement enregistrés" noPadding>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] text-xs font-medium text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                <tr>
                  <th className="px-4 py-3">Driver</th>
                  <th className="px-4 py-3">Nom du prestataire</th>
                  <th className="px-4 py-3">Mode</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] night:divide-[#1B2F52]">
                {providers.map((p) => (
                  <tr key={p.name} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 night:hover:bg-[#0E1C38]">
                    <td className="px-4 py-3 font-mono text-xs font-bold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      {p.name}
                    </td>
                    <td className="px-4 py-3 text-[#061224] dark:text-slate-200 night:text-[#E6EEFF]">
                      {p.displayName}
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-2">
                        <StatusText status={p.configured ? 'ACTIVE' : 'PENDING'} />
                        <span className="font-mono text-xs font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                          {p.mode}
                        </span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </AdminPanelCard>
      )}

      <AdminPanelCard title={`Événements webhook vérifiés (${events.length})`} noPadding>
        {events.length === 0 ? (
          <AdminEmptyState
            icon={Webhook}
            message="Aucun événement webhook reçu pour le moment. Les notifications signées reçues sur /webhooks/bridgepay s’afficheront ici."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] text-xs font-medium text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                <tr>
                  <th className="px-4 py-3">Event ID</th>
                  <th className="px-4 py-3">Référence</th>
                  <th className="px-4 py-3 text-right">Montant</th>
                  <th className="px-4 py-3">Signature HMAC</th>
                  <th className="px-4 py-3">Reçu le</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] night:divide-[#1B2F52]">
                {events.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 night:hover:bg-[#0E1C38]">
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                      {ev.eventId}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      {ev.reference}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#061224] dark:text-slate-200 night:text-[#E6EEFF]">
                      {formatMoney(ev.amount, ev.currency)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText status={ev.signatureValid ? 'VERIFIED' : 'REJECTED'} />
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] tabular-nums">
                      {new Date(ev.receivedAt).toLocaleString('fr-FR')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </AdminPanelCard>
    </div>
  );
};

