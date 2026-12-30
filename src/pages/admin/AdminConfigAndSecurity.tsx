import React, { useEffect, useState } from 'react';
import { doc, setDoc, updateDoc } from 'firebase/firestore';
import {
  Plus,
  ShieldAlert,
  Webhook,
  CheckCircle2,
  Globe2,
  ArrowLeftRight,
  Plug,
  LifeBuoy,
  UserCog,
  ScrollText,
  Settings,
  ShieldCheck,
  AlertTriangle,
  KeyRound,
  Coins,
  Clock,
  Lock,
} from 'lucide-react';
import { authFetch, db, handleFirestoreError, OperationType } from '../../lib/firebase.ts';
import { DEFAULT_CORRIDORS, DEFAULT_COUNTRIES, formatMoney } from '../../data/catalog.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { StatusText } from '../../components/StatusText.tsx';
import {
  AdminEmptyState,
  AdminFilterBar,
  AdminKpiStrip,
  AdminPageHeader,
  AdminPanelCard,
  type AdminKpiItem,
} from '../../components/admin/AdminUi.tsx';
import { DEFAULT_GLOBAL_WITHDRAWAL_BLOCKED_MSG } from '../../lib/p2p.ts';
import type {
  AdminMember,
  AdminRole,
  AuditLog,
  CorridorConfig,
  CountryConfig,
  RiskAlert,
  SupportTicket,
  SystemSettings,
  Wallet,
} from '../../types/brige.ts';

export const AdminCountriesPage: React.FC<{ countries: CountryConfig[] }> = ({ countries }) => {
  const { profile: adminProfile } = useAuth();
  const list = countries.length > 0 ? countries : DEFAULT_COUNTRIES;
  const [search, setSearch] = useState('');
  const [form, setForm] = useState({
    code: '',
    name: '',
    currencyCode: '',
    currencyName: '',
    dialCode: '',
    dailyLimit: '2500000',
    monthlyLimit: '15000000',
  });

  const filtered = list.filter((c) =>
    `${c.name} ${c.code} ${c.currencyCode} ${c.currencyName}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  );

  const kpis: AdminKpiItem[] = [
    {
      label: 'Pays configurés',
      value: list.length,
      subtext: `${list.filter((c) => c.active).length} marchés ouverts`,
      tone: 'blue',
      icon: Globe2,
    },
    {
      label: 'Devises supportées',
      value: new Set(list.map((c) => c.currencyCode)).size,
      subtext: 'XAF, XOF, NGN, GHS, KES...',
      tone: 'emerald',
      icon: Coins,
    },
    {
      label: 'Pays actifs',
      value: list.filter((c) => c.active).length,
      subtext: 'Disponibles au transfert',
      tone: 'violet',
      icon: CheckCircle2,
    },
    {
      label: 'Pays désactivés',
      value: list.filter((c) => !c.active).length,
      subtext: 'Suspendus temporairement',
      tone: 'amber',
      icon: AlertTriangle,
    },
  ];

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminProfile) return;
    const code = form.code.trim().toUpperCase();
    try {
      await setDoc(doc(db, 'countries', code), {
        code,
        name: form.name.trim(),
        currencyCode: form.currencyCode.trim().toUpperCase(),
        currencyName: form.currencyName.trim(),
        dialCode: form.dialCode.trim(),
        active: true,
        minTransfer: 500,
        maxTransfer: 5000000,
        dailyLimit: Number(form.dailyLimit) || 2500000,
        monthlyLimit: Number(form.monthlyLimit) || 15000000,
      });
      setForm({
        code: '',
        name: '',
        currencyCode: '',
        currencyName: '',
        dialCode: '',
        dailyLimit: '2500000',
        monthlyLimit: '15000000',
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `countries/${code}`);
    }
  };

  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon={Globe2}
        title="Pays, Devises et Limites"
        subtitle="Catalogue panafricain des zones monétaires, indicatifs et plafonds réglementaires"
      />

      <AdminKpiStrip items={kpis} />

      <AdminPanelCard title="Ajouter ou mettre à jour un pays">
        <form onSubmit={handleSave} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <input
            type="text"
            required
            placeholder="Code (ex: ML)"
            value={form.code}
            onChange={(e) => setForm({ ...form, code: e.target.value })}
            className="px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
          />
          <input
            type="text"
            required
            placeholder="Nom pays (ex: Mali)"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
          />
          <input
            type="text"
            required
            placeholder="Devise (ex: XOF)"
            value={form.currencyCode}
            onChange={(e) => setForm({ ...form, currencyCode: e.target.value })}
            className="px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
          />
          <input
            type="text"
            required
            placeholder="Nom devise"
            value={form.currencyName}
            onChange={(e) => setForm({ ...form, currencyName: e.target.value })}
            className="px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
          />
          <input
            type="text"
            required
            placeholder="Indicatif (+223)"
            value={form.dialCode}
            onChange={(e) => setForm({ ...form, dialCode: e.target.value })}
            className="px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
          />
          <input
            type="number"
            required
            placeholder="Limite jour"
            value={form.dailyLimit}
            onChange={(e) => setForm({ ...form, dailyLimit: e.target.value })}
            className="px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
          />
          <input
            type="number"
            required
            placeholder="Limite mois"
            value={form.monthlyLimit}
            onChange={(e) => setForm({ ...form, monthlyLimit: e.target.value })}
            className="px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 py-2.5 px-4 text-xs font-bold bg-[#0B1F3A] dark:bg-[#1D63ED] night:bg-[#1D63ED] hover:bg-[#1D63ED] dark:hover:bg-blue-500 night:hover:bg-blue-500 text-white rounded-xl transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Ajouter / MàJ</span>
          </button>
        </form>
      </AdminPanelCard>

      <AdminFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher un pays ou une devise..."
      />

      <AdminPanelCard title={`Pays et plafonds (${filtered.length})`} noPadding>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/70 night:bg-[#070D1B] border-b border-slate-100 dark:border-slate-800 night:border-[#1E2E4F] text-xs font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
              <tr>
                <th className="px-4 py-3">Pays</th>
                <th className="px-4 py-3">Devise</th>
                <th className="px-4 py-3 text-right">Limite Jour</th>
                <th className="px-4 py-3 text-right">Limite Mois</th>
                <th className="px-4 py-3">Statut</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 night:divide-[#1E2E4F]">
              {filtered.map((c) => (
                <tr key={c.code} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 night:hover:bg-[#101A33]">
                  <td className="px-4 py-3 font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                    {c.name} ({c.code})
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                    {c.currencyCode} · {c.currencyName}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#0B1F3A] dark:text-slate-200 night:text-[#E6EEFF]">
                    {formatMoney(c.dailyLimit, c.currencyCode)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#0B1F3A] dark:text-slate-200 night:text-[#E6EEFF]">
                    {formatMoney(c.monthlyLimit, c.currencyCode)}
                  </td>
                  <td className="px-4 py-3">
                    <StatusText status={c.active ? 'ACTIVE' : 'DISABLED'} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </AdminPanelCard>
    </div>
  );
};

export const AdminCorridorsPage: React.FC<{ corridors: CorridorConfig[] }> = ({ corridors }) => {
  const list = corridors.length > 0 ? corridors : DEFAULT_CORRIDORS;
  const [search, setSearch] = useState('');
  const [form, setForm] = useState({
    fromCountry: 'CM',
    toCountry: 'CI',
    fromCurrency: 'XAF',
    toCurrency: 'XOF',
    exchangeRate: '1',
    fixedFee: '250',
    percentFee: '1.2',
  });

  const filtered = list.filter((c) =>
    `${c.fromCountry} ${c.toCountry} ${c.fromCurrency} ${c.toCurrency}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  );

  const avgFee =
    list.length > 0
      ? Math.round((list.reduce((s, c) => s + c.percentFee, 0) / list.length) * 100) / 100
      : 0;

  const kpis: AdminKpiItem[] = [
    {
      label: 'Corridors configurés',
      value: list.length,
      subtext: 'Routes de transfert actives',
      tone: 'blue',
      icon: ArrowLeftRight,
    },
    {
      label: 'Corridors actifs',
      value: list.filter((c) => c.active).length,
      subtext: 'Taux de change en ligne',
      tone: 'emerald',
      icon: CheckCircle2,
    },
    {
      label: 'Commission moyenne',
      value: `${avgFee}%`,
      subtext: 'Tarification transparente',
      tone: 'violet',
      icon: Coins,
    },
    {
      label: 'Frais fixes moyens',
      value: `${Math.round(list.reduce((s, c) => s + c.fixedFee, 0) / Math.max(1, list.length))} XAF`,
      subtext: 'Par opération transfrontalière',
      tone: 'amber',
      icon: Clock,
    },
  ];

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = `${form.fromCountry}_${form.toCountry}`.toUpperCase();
    try {
      await setDoc(doc(db, 'corridors', id), {
        id,
        fromCountry: form.fromCountry.toUpperCase(),
        toCountry: form.toCountry.toUpperCase(),
        fromCurrency: form.fromCurrency.toUpperCase(),
        toCurrency: form.toCurrency.toUpperCase(),
        exchangeRate: Number(form.exchangeRate) || 1,
        fixedFee: Number(form.fixedFee) || 250,
        percentFee: Number(form.percentFee) || 1.2,
        minFee: Number(form.fixedFee) || 250,
        maxFee: 35000,
        active: true,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `corridors/${id}`);
    }
  };

  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon={ArrowLeftRight}
        title="Corridors, Taux de change & Frais"
        subtitle="Paramétrage des taux FX, commissions fixes et pourcentages par corridor"
      />

      <AdminKpiStrip items={kpis} />

      <AdminPanelCard title="Créer ou ajuster un corridor">
        <form onSubmit={handleSave} className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
          <input
            type="text"
            required
            placeholder="De (CM)"
            value={form.fromCountry}
            onChange={(e) => setForm({ ...form, fromCountry: e.target.value })}
            className="px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
          />
          <input
            type="text"
            required
            placeholder="Vers (CI)"
            value={form.toCountry}
            onChange={(e) => setForm({ ...form, toCountry: e.target.value })}
            className="px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
          />
          <input
            type="text"
            required
            placeholder="Devise src"
            value={form.fromCurrency}
            onChange={(e) => setForm({ ...form, fromCurrency: e.target.value })}
            className="px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
          />
          <input
            type="text"
            required
            placeholder="Devise dest"
            value={form.toCurrency}
            onChange={(e) => setForm({ ...form, toCurrency: e.target.value })}
            className="px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
          />
          <input
            type="number"
            step="0.001"
            required
            placeholder="Taux"
            value={form.exchangeRate}
            onChange={(e) => setForm({ ...form, exchangeRate: e.target.value })}
            className="px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
          />
          <input
            type="number"
            required
            placeholder="Frais fixe"
            value={form.fixedFee}
            onChange={(e) => setForm({ ...form, fixedFee: e.target.value })}
            className="px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
          />
          <input
            type="number"
            step="0.1"
            required
            placeholder="Frais %"
            value={form.percentFee}
            onChange={(e) => setForm({ ...form, percentFee: e.target.value })}
            className="px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
          />
          <button
            type="submit"
            className="py-2.5 px-4 text-xs font-bold bg-[#0B1F3A] dark:bg-[#1D63ED] night:bg-[#1D63ED] hover:bg-[#1D63ED] dark:hover:bg-blue-500 night:hover:bg-blue-500 text-white rounded-xl transition-colors cursor-pointer"
          >
            Enregistrer corridor
          </button>
        </form>
      </AdminPanelCard>

      <AdminFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Filtrer par pays ou devise..."
      />

      <AdminPanelCard title={`Grille des corridors (${filtered.length})`} noPadding>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/70 night:bg-[#070D1B] border-b border-slate-100 dark:border-slate-800 night:border-[#1E2E4F] text-xs font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
              <tr>
                <th className="px-4 py-3">Corridor</th>
                <th className="px-4 py-3 text-right">Taux</th>
                <th className="px-4 py-3 text-right">Fixe</th>
                <th className="px-4 py-3 text-right">%</th>
                <th className="px-4 py-3">Statut</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 night:divide-[#1E2E4F]">
              {filtered.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 night:hover:bg-[#101A33]">
                  <td className="px-4 py-3 font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                    {c.fromCountry} ({c.fromCurrency}) → {c.toCountry} ({c.toCurrency})
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#0B1F3A] dark:text-slate-200 night:text-[#E6EEFF]">
                    {c.exchangeRate}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#0B1F3A] dark:text-slate-200 night:text-[#E6EEFF]">
                    {formatMoney(c.fixedFee, c.fromCurrency)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#0B1F3A] dark:text-slate-200 night:text-[#E6EEFF]">
                    {c.percentFee}%
                  </td>
                  <td className="px-4 py-3">
                    <StatusText status={c.active ? 'ACTIVE' : 'DISABLED'} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </AdminPanelCard>
    </div>
  );
};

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
    apiKeyLength?: number;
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
        apiKeyLength: typeof data.apiKeyLength === 'number' ? data.apiKeyLength : undefined,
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
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold bg-[#1D63ED] text-white rounded-xl hover:bg-[#0B1F3A] dark:hover:bg-blue-500 night:hover:bg-blue-500 transition-colors cursor-pointer disabled:opacity-60"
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
                className="px-2.5 py-1 rounded-lg bg-[#1D63ED] text-white font-semibold hover:bg-[#0B1F3A] disabled:opacity-60 cursor-pointer"
              >
                {testingBridgePay ? 'Test en cours...' : 'Tester la clé Bridge Pay'}
              </button>
              <button
                type="button"
                onClick={testBridgePayWebhook}
                disabled={testingBridgePayWebhook}
                className="px-2.5 py-1 rounded-lg bg-[#0B1F3A] dark:bg-slate-800 text-white font-semibold hover:bg-[#1D63ED] disabled:opacity-60 cursor-pointer"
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
              className="px-2.5 py-1 rounded-lg bg-white/85 dark:bg-slate-900/70 night:bg-[#0B1224] border border-current/25 font-semibold hover:opacity-90 cursor-pointer shrink-0"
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
                  className="px-2.5 py-1 rounded-lg bg-white/85 dark:bg-slate-900/70 night:bg-[#0B1224] border border-current/25 font-semibold hover:opacity-90 cursor-pointer"
                >
                  {outboundIpCopied ? 'IP copiée !' : 'Copier l’IP'}
                </button>
              )}
              <button
                type="button"
                onClick={checkOutboundIp}
                disabled={checkingOutboundIp}
                className="px-2.5 py-1 rounded-lg bg-[#0B1F3A] dark:bg-slate-800 text-white font-semibold hover:bg-[#1D63ED] disabled:opacity-60 cursor-pointer"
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
              <thead className="bg-slate-50 dark:bg-slate-800/70 night:bg-[#070D1B] border-b border-slate-100 dark:border-slate-800 night:border-[#1E2E4F] text-xs font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                <tr>
                  <th className="px-4 py-3">Variable</th>
                  <th className="px-4 py-3">Rôle</th>
                  <th className="px-4 py-3">Où obtenir la valeur</th>
                  <th className="px-4 py-3">Statut serveur</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 night:divide-[#1E2E4F]">
                {checklist.map((item) => (
                  <tr key={item.key} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 night:hover:bg-[#101A33]">
                    <td className="px-4 py-3 font-mono text-xs font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] whitespace-nowrap">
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
              <thead className="bg-slate-50 dark:bg-slate-800/70 night:bg-[#070D1B] border-b border-slate-100 dark:border-slate-800 night:border-[#1E2E4F] text-xs font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                <tr>
                  <th className="px-4 py-3">Driver</th>
                  <th className="px-4 py-3">Nom du prestataire</th>
                  <th className="px-4 py-3">Mode</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 night:divide-[#1E2E4F]">
                {providers.map((p) => (
                  <tr key={p.name} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 night:hover:bg-[#101A33]">
                    <td className="px-4 py-3 font-mono text-xs font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                      {p.name}
                    </td>
                    <td className="px-4 py-3 text-[#0B1F3A] dark:text-slate-200 night:text-[#E6EEFF]">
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
              <thead className="bg-slate-50 dark:bg-slate-800/70 night:bg-[#070D1B] border-b border-slate-100 dark:border-slate-800 night:border-[#1E2E4F] text-xs font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                <tr>
                  <th className="px-4 py-3">Event ID</th>
                  <th className="px-4 py-3">Référence</th>
                  <th className="px-4 py-3 text-right">Montant</th>
                  <th className="px-4 py-3">Signature HMAC</th>
                  <th className="px-4 py-3">Reçu le</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 night:divide-[#1E2E4F]">
                {events.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 night:hover:bg-[#101A33]">
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                      {ev.eventId}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                      {ev.reference}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#0B1F3A] dark:text-slate-200 night:text-[#E6EEFF]">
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

export const AdminSecurityCenterPage: React.FC<{ alerts: RiskAlert[] }> = ({ alerts }) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const filtered = alerts.filter((a) => {
    if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
    return `${a.ruleTriggered} ${a.details} ${a.userName || ''} ${a.userId}`
      .toLowerCase()
      .includes(search.toLowerCase());
  });

  const kpis: AdminKpiItem[] = [
    {
      label: 'Total alertes',
      value: alerts.length,
      subtext: 'Détections moteur antifraude',
      tone: 'blue',
      icon: ShieldAlert,
    },
    {
      label: 'Alertes résolues',
      value: alerts.filter((a) => a.status === 'RESOLVED').length,
      subtext: 'Clôturées après vérification',
      tone: 'emerald',
      icon: ShieldCheck,
    },
    {
      label: 'Alertes ouvertes',
      value: alerts.filter((a) => a.status === 'OPEN' || a.status === 'INVESTIGATING').length,
      subtext: 'Action immédiate requise',
      tone: 'violet',
      icon: Clock,
    },
    {
      label: 'Critiques / Élevées',
      value: alerts.filter((a) => a.severity === 'CRITICAL' || a.severity === 'HIGH').length,
      subtext: 'Score de risque élevé',
      tone: 'amber',
      icon: AlertTriangle,
    },
  ];

  const resolveAlert = async (alert: RiskAlert, status: 'RESOLVED' | 'DISMISSED') => {
    try {
      await updateDoc(doc(db, 'risk_alerts', alert.id), { status });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `risk_alerts/${alert.id}`);
    }
  };

  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon={ShieldAlert}
        title="Centre de sécurité & Alertes"
        subtitle="Supervision antifraude, scoring des risques et traitement des alertes"
      />

      <AdminKpiStrip items={kpis} />

      <AdminFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher une règle déclenchée ou un utilisateur..."
        filters={
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
          >
            <option value="ALL">Tous statuts</option>
            <option value="OPEN">Ouvertes</option>
            <option value="INVESTIGATING">En investigation</option>
            <option value="RESOLVED">Résolues</option>
            <option value="DISMISSED">Ignorées</option>
          </select>
        }
      />

      <AdminPanelCard title={`Alertes de sécurité (${filtered.length})`} noPadding>
        {filtered.length === 0 ? (
          <AdminEmptyState
            icon={ShieldCheck}
            message="Aucune alerte de sécurité critique active pour vos filtres."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/70 night:bg-[#070D1B] border-b border-slate-100 dark:border-slate-800 night:border-[#1E2E4F] text-xs font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                <tr>
                  <th className="px-4 py-3">Règle déclenchée</th>
                  <th className="px-4 py-3">Utilisateur</th>
                  <th className="px-4 py-3 text-right">Score</th>
                  <th className="px-4 py-3">Statut</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 night:divide-[#1E2E4F]">
                {filtered.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 night:hover:bg-[#101A33]">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                        {a.ruleTriggered}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                        {a.details}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                      {a.userName || a.userId}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                      {a.riskScore}/100
                    </td>
                    <td className="px-4 py-3">
                      <StatusText status={a.status} />
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => resolveAlert(a, 'RESOLVED')}
                        className="px-2.5 py-1.5 text-xs font-semibold bg-emerald-700 hover:bg-emerald-600 text-white rounded-lg cursor-pointer"
                      >
                        Résoudre
                      </button>
                      <button
                        type="button"
                        onClick={() => resolveAlert(a, 'DISMISSED')}
                        className="px-2.5 py-1.5 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#25365C] text-[#0B1F3A] dark:text-slate-200 night:text-[#E6EEFF] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 night:hover:bg-[#101A33] cursor-pointer"
                      >
                        Ignorer
                      </button>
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

export const AdminSupportPage: React.FC<{ tickets: SupportTicket[] }> = ({ tickets }) => {
  const [replyMap, setReplyMap] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const filtered = tickets.filter((t) => {
    if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
    return `${t.subject} ${t.userName} ${t.userEmail || ''} ${t.category}`
      .toLowerCase()
      .includes(search.toLowerCase());
  });

  const kpis: AdminKpiItem[] = [
    {
      label: 'Total tickets',
      value: tickets.length,
      subtext: 'Demandes clients reçues',
      tone: 'blue',
      icon: LifeBuoy,
    },
    {
      label: 'Tickets résolus',
      value: tickets.filter((t) => t.status === 'RESOLVED' || t.status === 'CLOSED').length,
      subtext: 'Réponses officielles envoyées',
      tone: 'emerald',
      icon: CheckCircle2,
    },
    {
      label: 'Tickets ouverts',
      value: tickets.filter((t) => t.status === 'OPEN').length,
      subtext: 'En attente de prise en charge',
      tone: 'violet',
      icon: Clock,
    },
    {
      label: 'En cours',
      value: tickets.filter((t) => t.status === 'IN_PROGRESS').length,
      subtext: 'Traitement équipe support',
      tone: 'amber',
      icon: AlertTriangle,
    },
  ];

  const handleReply = async (ticket: SupportTicket) => {
    const reply = (replyMap[ticket.id] || '').trim();
    if (!reply) return;
    try {
      await updateDoc(doc(db, 'support_tickets', ticket.id), {
        adminReply: reply,
        status: 'RESOLVED',
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `support_tickets/${ticket.id}`);
    }
  };

  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon={LifeBuoy}
        title="Support Client (Admin)"
        subtitle="Réponse officielle aux demandes utilisateurs et suivi des incidents"
      />

      <AdminKpiStrip items={kpis} />

      <AdminFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher un ticket par sujet, utilisateur ou catégorie..."
        filters={
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
          >
            <option value="ALL">Tous statuts</option>
            <option value="OPEN">Ouverts</option>
            <option value="IN_PROGRESS">En cours</option>
            <option value="RESOLVED">Résolus</option>
            <option value="CLOSED">Fermés</option>
          </select>
        }
      />

      <div className="space-y-4">
        {filtered.length === 0 ? (
          <AdminPanelCard title="File des tickets">
            <AdminEmptyState icon={LifeBuoy} message="Aucun ticket client ne correspond à vos filtres." />
          </AdminPanelCard>
        ) : (
          filtered.map((t) => (
            <div key={t.id} className="bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200/90 dark:border-slate-800 night:border-[#1E2E4F] rounded-2xl p-5 space-y-3 shadow-xs">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">{t.subject}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                    {t.userName} ({t.userEmail}) · {t.category}
                  </p>
                </div>
                <StatusText status={t.status} />
              </div>
              <p className="text-sm text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] leading-relaxed">{t.message}</p>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  placeholder="Rédiger une réponse officielle..."
                  value={replyMap[t.id] ?? t.adminReply ?? ''}
                  onChange={(e) => setReplyMap({ ...replyMap, [t.id]: e.target.value })}
                  className="flex-1 px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
                />
                <button
                  type="button"
                  onClick={() => handleReply(t)}
                  className="px-4 py-2 text-xs font-bold bg-[#0B1F3A] dark:bg-[#1D63ED] dark:hover:bg-blue-500 night:bg-[#1D63ED] night:hover:bg-blue-500 hover:bg-[#1D63ED] text-white rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                >
                  Répondre & Résoudre
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export const AdminRolesPage: React.FC<{
  admins: AdminMember[];
  wallets?: Wallet[];
  settings?: SystemSettings | null;
}> = ({ admins, wallets = [], settings }) => {
  const { profile: currentAdmin } = useAuth();
  const [form, setForm] = useState({
    uid: '',
    email: '',
    name: '',
    role: 'FINANCE' as AdminRole,
    feeSharePercent: '100',
    customDepositFeePercent: '5',
    customWithdrawalFeePercent: '1.5',
  });
  const [editingPct, setEditingPct] = useState<Record<string, { feeShare: string; dep: string; wdr: string }>>({});
  const [savedUid, setSavedUid] = useState<string | null>(null);

  const kpis: AdminKpiItem[] = [
    {
      label: 'Administrateurs',
      value: Math.max(1, admins.length),
      subtext: 'Membres enregistrés en base',
      tone: 'blue',
      icon: UserCog,
    },
    {
      label: 'Comptes actifs',
      value: Math.max(1, admins.filter((a) => a.active).length),
      subtext: 'Accès console habilités',
      tone: 'emerald',
      icon: CheckCircle2,
    },
    {
      label: 'Rôles RBAC',
      value: 6,
      subtext: 'Permissions cloisonnées',
      tone: 'violet',
      icon: Lock,
    },
    {
      label: 'Solde Trésorerie Admin',
      value: formatMoney(
        wallets.find((w) => w.userId === (settings?.adminTreasuryUid || currentAdmin?.uid))
          ?.availableBalance || 0,
        'XAF',
      ),
      subtext: 'Frais retraits & dettes reçus',
      tone: 'amber',
      icon: Coins,
    },
  ];

  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentAdmin) return;
    try {
      const now = new Date().toISOString();
      await setDoc(doc(db, 'admins', form.uid.trim()), {
        uid: form.uid.trim(),
        email: form.email.trim(),
        name: form.name.trim(),
        role: form.role,
        active: true,
        feeSharePercent: Number(form.feeSharePercent) || 100,
        customDepositFeePercent: Number(form.customDepositFeePercent) || 5,
        customWithdrawalFeePercent: Number(form.customWithdrawalFeePercent) || 1.5,
        createdAt: now,
      });
      setForm({
        uid: '',
        email: '',
        name: '',
        role: 'FINANCE',
        feeSharePercent: '100',
        customDepositFeePercent: '5',
        customWithdrawalFeePercent: '1.5',
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'admins');
    }
  };

  const handleSaveAdminPct = async (member: AdminMember) => {
    const edits = editingPct[member.uid];
    if (!edits) return;
    try {
      await setDoc(
        doc(db, 'admins', member.uid),
        {
          ...member,
          feeSharePercent: Number(edits.feeShare) || 0,
          customDepositFeePercent: Number(edits.dep) || 0,
          customWithdrawalFeePercent: Number(edits.wdr) || 0,
        },
        { merge: true },
      );
      setSavedUid(member.uid);
      setTimeout(() => setSavedUid(null), 2500);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `admins/${member.uid}`);
    }
  };

  const handleSetAsTreasury = async (uid: string) => {
    try {
      await setDoc(
        doc(db, 'system_settings', 'global'),
        {
          id: 'global',
          maintenanceMode: settings?.maintenanceMode ?? false,
          defaultOtpProvider: settings?.defaultOtpProvider || 'console_hmac',
          defaultPaymentProvider:
            settings?.defaultPaymentProvider && settings.defaultPaymentProvider !== 'custom'
              ? settings.defaultPaymentProvider
              : 'bridgepay',
          autoApproveLowRiskWithdrawalLimit: settings?.autoApproveLowRiskWithdrawalLimit ?? 500000,
          adminTreasuryUid: uid,
          updatedAt: new Date().toISOString(),
        },
        { merge: true },
      );
      setSavedUid(uid);
      setTimeout(() => setSavedUid(null), 2500);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'system_settings/global');
    }
  };

  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon={UserCog}
        title="Administrateurs, Rôles & Pourcentages"
        subtitle="Attribution des privilèges RBAC, pourcentages sur compte administrateur et choix du compte trésorerie"
      />

      <AdminKpiStrip items={kpis} />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[
          { role: 'SUPER_ADMIN', desc: 'Contrôle total de la plateforme, paramètres et rôles.' },
          { role: 'FINANCE', desc: 'Validation retraits, remboursements, dettes et Grand Livre.' },
          { role: 'KYC', desc: 'Revue des pièces d’identité et limites conformité.' },
          { role: 'SUPPORT', desc: 'Traitement des tickets et assistance utilisateurs.' },
          { role: 'RISK_SECURITY', desc: 'Alertes antifraude, gels de compte et scoring.' },
          { role: 'ANALYST', desc: 'Lecture analytique des flux et rapports financiers.' },
        ].map((item) => (
          <div key={item.role} className="bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200/90 dark:border-slate-800 night:border-[#1E2E4F] rounded-2xl p-4 shadow-xs">
            <p className="font-mono text-xs font-bold text-[#1D63ED] dark:text-blue-400 night:text-blue-400">{item.role}</p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 night:text-[#8DA2CB]">{item.desc}</p>
          </div>
        ))}
      </div>

      <AdminPanelCard title="Attribuer un rôle administrateur & pourcentages spécifiques">
        <form onSubmit={handleAddAdmin} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Firebase UID *</label>
            <input
              type="text"
              required
              placeholder="Firebase UID"
              value={form.uid}
              onChange={(e) => setForm({ ...form, uid: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] mb-1">E-mail *</label>
            <input
              type="email"
              required
              placeholder="E-mail"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Nom complet *</label>
            <input
              type="text"
              required
              placeholder="Nom complet"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Rôle RBAC</label>
            <select
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value as AdminRole })}
              className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
            >
              <option value="SUPER_ADMIN">SUPER_ADMIN</option>
              <option value="FINANCE">FINANCE</option>
              <option value="KYC">KYC</option>
              <option value="SUPPORT">SUPPORT</option>
              <option value="RISK_SECURITY">RISK_SECURITY</option>
              <option value="ANALYST">ANALYST</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Part admin (%)</label>
            <input
              type="number"
              step="0.1"
              min={0}
              max={100}
              value={form.feeSharePercent}
              onChange={(e) => setForm({ ...form, feeSharePercent: e.target.value })}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Taux Dépôt (%)</label>
            <input
              type="number"
              step="0.1"
              min={0}
              max={100}
              value={form.customDepositFeePercent}
              onChange={(e) => setForm({ ...form, customDepositFeePercent: e.target.value })}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Taux Retrait (%)</label>
            <input
              type="number"
              step="0.1"
              min={0}
              max={100}
              value={form.customWithdrawalFeePercent}
              onChange={(e) => setForm({ ...form, customWithdrawalFeePercent: e.target.value })}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
            />
          </div>
          <button
            type="submit"
            className="py-2.5 px-4 text-xs font-bold bg-[#0B1F3A] dark:bg-[#1D63ED] dark:hover:bg-blue-500 night:bg-[#1D63ED] night:hover:bg-blue-500 hover:bg-[#1D63ED] text-white rounded-xl transition-colors cursor-pointer"
          >
            Attribuer / Enregistrer
          </button>
        </form>
      </AdminPanelCard>

      <AdminPanelCard title={`Équipe d’administration (${admins.length})`} noPadding>
        {admins.length === 0 ? (
          <AdminEmptyState icon={UserCog} message="Aucun administrateur secondaire enregistré. Utilisez le formulaire ci-dessus avec votre UID pour personnaliser vos taux." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/70 night:bg-[#070D1B] border-b border-slate-100 dark:border-slate-800 night:border-[#1E2E4F] text-xs font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                <tr>
                  <th className="px-4 py-3">Administrateur</th>
                  <th className="px-4 py-3">Rôle & Solde</th>
                  <th className="px-4 py-3">Part / Dépôt / Retrait (%)</th>
                  <th className="px-4 py-3">Trésorerie</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 night:divide-[#1E2E4F]">
                {admins.map((a) => {
                  const aWallet = wallets.find((w) => w.userId === a.uid);
                  const isTreasury = settings?.adminTreasuryUid === a.uid;
                  const editState = editingPct[a.uid] || {
                    feeShare: String(a.feeSharePercent ?? 100),
                    dep: String(a.customDepositFeePercent ?? 5),
                    wdr: String(a.customWithdrawalFeePercent ?? 1.5),
                  };
                  return (
                    <tr key={a.uid} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/60 night:hover:bg-[#101A33]">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">{a.name}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">{a.email}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-mono text-xs font-bold text-[#1D63ED] dark:text-blue-400 night:text-blue-400">{a.role}</p>
                        <p className="font-mono text-xs text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                          {formatMoney(aWallet?.availableBalance || 0, aWallet?.primaryCurrency || 'XAF')}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            step="0.1"
                            min={0}
                            max={100}
                            value={editState.feeShare}
                            onChange={(e) =>
                              setEditingPct({
                                ...editingPct,
                                [a.uid]: { ...editState, feeShare: e.target.value },
                              })
                            }
                            title="Part admin %"
                            className="w-16 px-2 py-1 text-xs font-mono border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
                          />
                          <input
                            type="number"
                            step="0.1"
                            min={0}
                            max={100}
                            value={editState.dep}
                            onChange={(e) =>
                              setEditingPct({
                                ...editingPct,
                                [a.uid]: { ...editState, dep: e.target.value },
                              })
                            }
                            title="Taux Dépôt %"
                            className="w-16 px-2 py-1 text-xs font-mono border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
                          />
                          <input
                            type="number"
                            step="0.1"
                            min={0}
                            max={100}
                            value={editState.wdr}
                            onChange={(e) =>
                              setEditingPct({
                                ...editingPct,
                                [a.uid]: { ...editState, wdr: e.target.value },
                              })
                            }
                            title="Taux Retrait %"
                            className="w-16 px-2 py-1 text-xs font-mono border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
                          />
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {isTreasury ? (
                          <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300 night:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 night:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 night:border-emerald-800 px-2.5 py-1 rounded-lg">
                            Compte récepteur actif
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleSetAsTreasury(a.uid)}
                            className="text-xs font-semibold text-[#1D63ED] dark:text-blue-400 night:text-blue-400 hover:underline cursor-pointer"
                          >
                            Définir comme récepteur
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleSaveAdminPct(a)}
                          className="px-3 py-1.5 text-xs font-bold bg-[#0B1F3A] dark:bg-[#1D63ED] dark:hover:bg-blue-500 night:bg-[#1D63ED] night:hover:bg-blue-500 hover:bg-[#1D63ED] text-white rounded-lg cursor-pointer"
                        >
                          {savedUid === a.uid ? 'Enregistré ✓' : 'Appliquer %'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </AdminPanelCard>
    </div>
  );
};

export const AdminAuditLogsPage: React.FC<{ logs: AuditLog[] }> = ({ logs }) => {
  const [search, setSearch] = useState('');

  const filtered = logs.filter((l) =>
    `${l.actorEmail} ${l.actorRole} ${l.action} ${l.targetType} ${l.targetId} ${l.reason || ''}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  );

  const kpis: AdminKpiItem[] = [
    {
      label: 'Événements tracés',
      value: logs.length,
      subtext: 'Journal immuable Firestore',
      tone: 'blue',
      icon: ScrollText,
    },
    {
      label: 'Acteurs distincts',
      value: new Set(logs.map((l) => l.actorEmail)).size,
      subtext: 'Opérateurs ayant agi',
      tone: 'emerald',
      icon: UserCog,
    },
    {
      label: 'Types d’actions',
      value: new Set(logs.map((l) => l.action)).size,
      subtext: 'KYC, Statuts, Dettes, Catalogue',
      tone: 'violet',
      icon: ShieldCheck,
    },
    {
      label: 'Intégrité journal',
      value: '100%',
      subtext: 'Modification & suppression bloquées',
      tone: 'amber',
      icon: Lock,
    },
  ];

  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon={ScrollText}
        title="Journal d’audit immuable"
        subtitle="Traçabilité intégrale : acteur, action, valeur précédente, nouvelle valeur et horodatage"
      />

      <AdminKpiStrip items={kpis} />

      <AdminFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher par opérateur, action, cible ou motif..."
      />

      <AdminPanelCard title={`Entrées d’audit (${filtered.length})`} noPadding>
        {filtered.length === 0 ? (
          <AdminEmptyState icon={ScrollText} message="Aucune trace d’audit trouvée." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/70 night:bg-[#070D1B] border-b border-slate-100 dark:border-slate-800 night:border-[#1E2E4F] text-xs font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                <tr>
                  <th className="px-4 py-3">Qui</th>
                  <th className="px-4 py-3">Quoi</th>
                  <th className="px-4 py-3">Cible</th>
                  <th className="px-4 py-3">Ancienne → Nouvelle valeur</th>
                  <th className="px-4 py-3">Motif</th>
                  <th className="px-4 py-3">Quand</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 night:divide-[#1E2E4F]">
                {filtered.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/60 night:hover:bg-[#101A33]">
                    <td className="px-4 py-3 text-xs">
                      <p className="font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">{l.actorEmail}</p>
                      <p className="font-mono text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">{l.actorRole}</p>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-bold text-[#1D63ED] dark:text-blue-400 night:text-blue-400">{l.action}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                      {l.targetType}:{l.targetId}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                      {l.oldValue || '—'} → {l.newValue || '—'}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400 night:text-[#8DA2CB]">{l.reason || '—'}</td>
                    <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] tabular-nums whitespace-nowrap">
                      {new Date(l.createdAt).toLocaleString('fr-FR')}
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
    String(settings?.depositProviderFeePercent ?? settings?.globalDepositFeePercent ?? 5),
  );
  const [globalWithdrawalFeePct, setGlobalWithdrawalFeePct] = useState(
    String(settings?.globalWithdrawalFeePercent ?? 1.5),
  );
  const [globalTransferFeePct, setGlobalTransferFeePct] = useState(
    String(settings?.globalTransferFeePercent ?? 1.2),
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
    setDepositProviderFeePct(
      String(settings.depositProviderFeePercent ?? settings.globalDepositFeePercent ?? 5),
    );
    setGlobalWithdrawalFeePct(String(settings.globalWithdrawalFeePercent ?? 1.5));
    setGlobalTransferFeePct(String(settings.globalTransferFeePercent ?? 1.2));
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
        : 'Décaissements opérationnels',
      tone: withdrawalsBlocked ? 'amber' : 'emerald',
      icon: withdrawalsBlocked ? ShieldAlert : CheckCircle2,
    },
    {
      label: 'Frais Dépôt API',
      value: `${Number(depositProviderFeePct) || 0}%`,
      subtext: 'Supportés par BRIDGE (0 client)',
      tone: 'blue',
      icon: Plug,
    },
    {
      label: 'Frais Retrait',
      value: `${Number(globalWithdrawalFeePct) || 0}%`,
      subtext: 'Supportés par BRIDGE (0 client)',
      tone: 'violet',
      icon: Coins,
    },
    {
      label: 'Solde Compte Admin',
      value: formatMoney(treasuryWallet?.availableBalance || 0, treasuryWallet?.primaryCurrency || 'XAF'),
      subtext: 'Dettes coupées & ajustements',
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
        depositProviderFeePercent: depPct,
        globalDepositFeePercent: depPct,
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

      <AdminKpiStrip items={kpis} />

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

                <label className="flex items-center justify-between text-sm cursor-pointer p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 night:bg-[#070D1B] border border-slate-200 dark:border-slate-700 night:border-[#25365C]">
                  <div>
                    <span className="font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] block">Mode maintenance</span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                      Contrôle technique de la plateforme
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={maintenanceMode}
                    onChange={(e) => setMaintenanceMode(e.target.checked)}
                    className="w-4 h-4 accent-[#1D63ED]"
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800 night:border-[#1E2E4F]">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                    Frais Dépôt (coût plateforme %) — 0% prélevé client
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={100}
                    value={depositProviderFeePct}
                    onChange={(e) => setDepositProviderFeePct(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                    Frais Retrait (coût plateforme %) — 0% prélevé client
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={100}
                    value={globalWithdrawalFeePct}
                    onChange={(e) => setGlobalWithdrawalFeePct(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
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
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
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
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800 night:border-[#1E2E4F]">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                    Compte Administrateur Récepteur (Dettes & Frais Retraits)
                  </label>
                  <select
                    value={adminTreasuryUid}
                    onChange={(e) => setAdminTreasuryUid(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-xl bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]"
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
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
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
                className="px-6 py-2.5 text-xs font-bold bg-[#0B1F3A] dark:bg-[#1D63ED] dark:hover:bg-blue-500 night:bg-[#1D63ED] night:hover:bg-blue-500 hover:bg-[#1D63ED] text-white rounded-xl transition-colors cursor-pointer"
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
                • Dès qu’un client effectue un dépôt, ses dettes actives sont coupées automatiquement et créditées ici.
              </p>
              <p>
                • Lors d’un dépôt, les frais ({depositProviderFeePct}%) sont supportés par la plateforme BRIDGE : le client reçoit 100 % du montant (hors dette active).
              </p>
              <p>
                • Lors d’un retrait client, les frais ({globalWithdrawalFeePct}%) sont supportés par la plateforme BRIDGE : 0 frais prélevé sur le client.
              </p>
              <p>
                • Lorsqu’un administrateur vide ou prélève le solde d’un client, le montant récupéré est crédité ici.
              </p>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('/admin/finances')}
                  className="w-full mt-2 py-2.5 px-4 text-xs font-bold bg-[#1D63ED] hover:bg-[#0B1F3A] dark:hover:bg-blue-500 night:hover:bg-blue-500 text-white rounded-xl transition-colors cursor-pointer"
                >
                  Retirer les fonds administrateur →
                </button>
              )}
            </div>
          </AdminPanelCard>

          <AdminPanelCard
            title="E-mail automatique de bienvenue"
            subtitle="Modèle premium envoyé automatiquement après chaque inscription"
          >
            <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-slate-50 dark:bg-slate-950/60 p-3 space-y-1">
                <p className="font-bold text-[#0B1F3A] dark:text-slate-100">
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
                  className="flex-1 py-2 px-3 text-xs font-semibold border border-slate-300 dark:border-slate-700 text-[#0B1F3A] dark:text-slate-100 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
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
                  className="flex-1 py-2 px-3 text-xs font-bold bg-[#0B1F3A] dark:bg-[#1D63ED] text-white rounded-xl hover:bg-[#1D63ED] disabled:opacity-60 cursor-pointer"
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
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-slate-50 dark:bg-slate-950/60 p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-bold text-[#0B1F3A] dark:text-slate-100">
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
                    <p className="mt-0.5 text-sm font-bold text-[#0B1F3A] dark:text-slate-100 tabular-nums">
                      {telegramStatus.directory.linkedUsers}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 p-2.5">
                    <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                      Comptes synchro.
                    </p>
                    <p className="mt-0.5 text-sm font-bold text-[#0B1F3A] dark:text-slate-100 tabular-nums">
                      {telegramStatus.directory.adminUsersCount}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 p-2.5">
                    <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                      Transactions
                    </p>
                    <p className="mt-0.5 text-sm font-bold text-[#0B1F3A] dark:text-slate-100 tabular-nums">
                      {telegramStatus.directory.adminTransactionsCount}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 p-2.5">
                    <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                      Audit Telegram
                    </p>
                    <p className="mt-0.5 text-sm font-bold text-[#0B1F3A] dark:text-slate-100 tabular-nums">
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
                  className="flex-1 py-2 px-3 text-xs font-bold bg-[#0B1F3A] dark:bg-[#1D63ED] text-white rounded-xl hover:bg-[#1D63ED] disabled:opacity-60 cursor-pointer"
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
                  className="flex-1 py-2 px-3 text-xs font-semibold border border-slate-300 dark:border-slate-700 text-[#0B1F3A] dark:text-slate-100 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                >
                  {registeringTelegramWebhook ? 'Activation...' : 'Activer les commandes'}
                </button>
                <button
                  type="button"
                  onClick={() => void loadTelegramData()}
                  className="py-2 px-3 text-xs font-semibold border border-slate-300 dark:border-slate-700 text-[#0B1F3A] dark:text-slate-100 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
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
                          <p className="text-[11px] font-semibold text-[#0B1F3A] dark:text-slate-100 truncate">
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
                          <p className="text-[11px] font-semibold text-[#0B1F3A] dark:text-slate-100 truncate">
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

      {emailPreviewHtml && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="text-sm font-bold text-[#0B1F3A] dark:text-slate-100">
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
