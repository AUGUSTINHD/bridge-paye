import React, { useEffect, useMemo, useState } from 'react';
import { doc, setDoc } from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Clock,
  Coins,
  Globe2,
  RefreshCw,
} from 'lucide-react';
import { authFetch, db, handleFirestoreError, OperationType } from '../../lib/firebase.ts';
import { DEFAULT_CORRIDORS, formatMoney } from '../../data/catalog.ts';
import { CURRENCY_METADATA, computeCrossRate, formatExchangeRate } from '../../lib/fx.ts';
import { StatusText } from '../../components/StatusText.tsx';
import {
  AdminEmptyState,
  AdminFilterBar,
  AdminKpiStrip,
  AdminPageHeader,
  AdminPanelCard,
  type AdminKpiItem,
} from '../../components/admin/AdminUi.tsx';
import type { CorridorConfig, TransactionRecord } from '../../types/brige.ts';

interface FxStatusSnapshot {
  base?: string;
  source: string;
  lastUpdatedAt: string;
  nextRefreshAt: string;
  isLive: boolean;
  rates: Record<string, number>;
  recentErrors: Array<{ id?: string; pair?: string; timestamp: string; source: string; message: string }>;
}

interface AdminCorridorsPageProps {
  corridors: CorridorConfig[];
  transactions?: TransactionRecord[];
}

const KEY_FX_CURRENCIES = [
  'XAF',
  'XOF',
  'GNF',
  'NGN',
  'GHS',
  'KES',
  'TZS',
  'UGX',
  'RWF',
  'CDF',
  'ETB',
  'ZMW',
  'MZN',
  'MWK',
  'SLE',
  'LSL',
];

export const AdminCorridorsPage: React.FC<AdminCorridorsPageProps> = ({
  corridors,
  transactions = [],
}) => {
  const list = corridors.length > 0 ? corridors : DEFAULT_CORRIDORS;
  const [search, setSearch] = useState('');
  const [fxStatus, setFxStatus] = useState<FxStatusSnapshot | null>(null);
  const [refreshingFx, setRefreshingFx] = useState(false);
  const [fxError, setFxError] = useState<string | null>(null);

  const [form, setForm] = useState({
    fromCountry: 'CM',
    toCountry: 'CI',
    fromCurrency: 'XAF',
    toCurrency: 'XOF',
    exchangeRate: '1',
    fixedFee: '250',
    percentFee: '1.2',
  });

  const loadFxStatus = async () => {
    setFxError(null);
    try {
      const res = await authFetch('/api/admin/fx-status');
      if (res.ok) {
        const data = (await res.json()) as FxStatusSnapshot;
        setFxStatus(data);
        return;
      }
      const pubRes = await fetch('/api/fx/rates');
      if (pubRes.ok) {
        const data = await pubRes.json();
        setFxStatus({
          base: data.base || 'USD',
          source: data.source || 'BRIDGE_MARKET_FX',
          lastUpdatedAt: data.lastUpdatedAt || new Date().toISOString(),
          nextRefreshAt: data.nextRefreshAt || new Date().toISOString(),
          isLive: Boolean(data.isLive),
          rates: data.rates || {},
          recentErrors: Array.isArray(data.recentErrors) ? data.recentErrors : [],
        });
      }
    } catch (err) {
      setFxError(err instanceof Error ? err.message : 'Impossible de charger le statut FX.');
    }
  };

  useEffect(() => {
    void loadFxStatus();
  }, []);

  const handleRefreshFx = async () => {
    setRefreshingFx(true);
    setFxError(null);
    try {
      const res = await authFetch('/api/admin/fx/refresh', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Échec de l’actualisation des taux FX.');
      setFxStatus(data as FxStatusSnapshot);
    } catch (err) {
      setFxError(err instanceof Error ? err.message : 'Impossible d’actualiser les taux FX.');
    } finally {
      setRefreshingFx(false);
    }
  };

  const filtered = list.filter((c) =>
    `${c.fromCountry} ${c.toCountry} ${c.fromCurrency} ${c.toCurrency}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  );

  const internationalTransfers = useMemo(
    () =>
      transactions.filter(
        (tx) =>
          tx.type === 'TRANSFER' &&
          ((tx.targetCurrency && tx.targetCurrency !== tx.currency) ||
            (tx.countryFrom && tx.countryTo && tx.countryFrom !== tx.countryTo)),
      ),
    [transactions],
  );

  const avgFee =
    list.length > 0
      ? Math.round((list.reduce((s, c) => s + c.percentFee, 0) / list.length) * 100) / 100
      : 0;

  const kpis: AdminKpiItem[] = [
    {
      label: 'Corridors configurés',
      value: list.length,
      subtext: `${list.filter((c) => c.active).length} routes actives`,
      tone: 'blue',
      icon: ArrowLeftRight,
    },
    {
      label: 'Flux FX en direct',
      value: fxStatus?.isLive ? 'LIVE' : 'Secours',
      subtext: fxStatus ? fxStatus.source : 'Chargement...',
      tone: 'emerald',
      icon: Globe2,
    },
    {
      label: 'Transferts internationaux',
      value: internationalTransfers.length,
      subtext: 'Opérations multi-devises tracées',
      tone: 'violet',
      icon: Coins,
    },
    {
      label: 'Erreurs FX récentes',
      value: fxStatus?.recentErrors?.length ?? 0,
      subtext: `Commission moy. corridor : ${avgFee}%`,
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
        title="Corridors, Taux de change & Audit FX"
        subtitle="Supervision des taux de change en temps réel, conversion multi-devises et paramétrage des corridors"
        actions={
          <button
            type="button"
            onClick={handleRefreshFx}
            disabled={refreshingFx}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-[#1565FF] hover:bg-[#0D4FD6] text-white rounded-full shadow-[0_8px_20px_rgba(21,101,255,0.24)] transition-colors cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${refreshingFx ? 'animate-spin' : ''}`} />
            <span>{refreshingFx ? 'Actualisation...' : 'Actualiser les taux FX'}</span>
          </button>
        }
      />

      <AdminKpiStrip items={kpis} />

      <AdminPanelCard
        title="Taux de change en temps réel (16 devises africaines)"
        subtitle={
          fxStatus
            ? `Source : ${fxStatus.source} · Mis à jour : ${new Date(fxStatus.lastUpdatedAt).toLocaleString('fr-FR')} · Base 1 USD`
            : 'Chargement du flux FX...'
        }
        rightAction={
          fxStatus ? (
            <span
              className={`text-xs font-bold ${
                fxStatus.isLive
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              {fxStatus.isLive ? '● Flux LIVE actif' : '● Taux de secours marché'}
            </span>
          ) : null
        }
      >
        {fxError && (
          <div className="mb-3 p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-300">
            {fxError}
          </div>
        )}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-4 gap-3">
          {KEY_FX_CURRENCIES.map((code) => {
            const meta = CURRENCY_METADATA[code];
            const usdVal = fxStatus?.rates?.[code];
            const vsXaf =
              fxStatus?.rates && Object.keys(fxStatus.rates).length > 0
                ? computeCrossRate('XAF', code, fxStatus.rates)
                : null;
            return (
              <div
                key={code}
                className="p-3 rounded-xl border border-[#E2E9F5] dark:border-[#1B2F52] bg-[#F8FAFD] dark:bg-[#091426]"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono text-xs font-extrabold text-[#061224] dark:text-slate-100">
                    {code}
                  </span>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400">
                    {meta?.zoneLabel || code}
                  </span>
                </div>
                <p className="mt-1 font-mono text-sm font-bold text-[#1565FF] dark:text-blue-400 tabular-nums">
                  {usdVal ? `${formatExchangeRate(usdVal)} / USD` : '—'}
                </p>
                {vsXaf !== null && code !== 'XAF' && (
                  <p className="mt-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    1 XAF = {formatExchangeRate(vsXaf)} {code}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {fxStatus && fxStatus.recentErrors.length > 0 && (
          <div className="mt-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 p-3.5 space-y-1.5">
            <p className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Journal des erreurs de récupération FX ({fxStatus.recentErrors.length})</span>
            </p>
            {fxStatus.recentErrors.slice(0, 5).map((errItem, idx) => (
              <p key={errItem.id || idx} className="text-[11px] font-mono text-amber-800 dark:text-amber-300">
                [{new Date(errItem.timestamp).toLocaleTimeString('fr-FR')}] {errItem.source}: {errItem.message}
              </p>
            ))}
          </div>
        )}
      </AdminPanelCard>

      <AdminPanelCard
        title={`Audit des transferts internationaux (${internationalTransfers.length})`}
        subtitle="Montant débité, taux réel appliqué, source FX et montant exact reçu par le bénéficiaire"
        noPadding
      >
        {internationalTransfers.length === 0 ? (
          <AdminEmptyState
            icon={CheckCircle2}
            message="Aucun transfert international multi-devises enregistré pour le moment."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 night:bg-[#050C1B] border-b border-[#E2E9F5] dark:border-[#1B2F52] text-slate-600 dark:text-slate-300 font-semibold">
                <tr>
                  <th className="px-4 py-3">Référence</th>
                  <th className="px-4 py-3">Corridor</th>
                  <th className="px-4 py-3 text-right">Débité (src)</th>
                  <th className="px-4 py-3 text-right">Taux appliqué</th>
                  <th className="px-4 py-3 text-right">Reçu (dest)</th>
                  <th className="px-4 py-3">Source FX</th>
                  <th className="px-4 py-3">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52]">
                {internationalTransfers.slice(0, 15).map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50">
                    <td className="px-4 py-3 font-mono font-bold text-[#061224] dark:text-slate-100">
                      {tx.reference}
                    </td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                      {tx.countryFrom} ({tx.currency}) → {tx.countryTo} ({tx.targetCurrency || tx.currency})
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                      {formatMoney(tx.amount, tx.currency)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {tx.exchangeRate ? formatExchangeRate(tx.exchangeRate) : '1'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {formatMoney(tx.targetAmount ?? tx.amount, tx.targetCurrency || tx.currency)}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {tx.fxSource || 'BRIDGE_MARKET_FX'}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText status={tx.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </AdminPanelCard>

      <AdminPanelCard title="Créer ou ajuster un corridor">
        <form onSubmit={handleSave} className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
          <input
            type="text"
            required
            placeholder="De (CM)"
            value={form.fromCountry}
            onChange={(e) => setForm({ ...form, fromCountry: e.target.value })}
            className="px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
          />
          <input
            type="text"
            required
            placeholder="Vers (CI)"
            value={form.toCountry}
            onChange={(e) => setForm({ ...form, toCountry: e.target.value })}
            className="px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
          />
          <input
            type="text"
            required
            placeholder="Devise src"
            value={form.fromCurrency}
            onChange={(e) => setForm({ ...form, fromCurrency: e.target.value })}
            className="px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
          />
          <input
            type="text"
            required
            placeholder="Devise dest"
            value={form.toCurrency}
            onChange={(e) => setForm({ ...form, toCurrency: e.target.value })}
            className="px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
          />
          <input
            type="number"
            step="0.0001"
            required
            placeholder="Taux"
            value={form.exchangeRate}
            onChange={(e) => setForm({ ...form, exchangeRate: e.target.value })}
            className="px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
          />
          <input
            type="number"
            required
            placeholder="Frais fixe"
            value={form.fixedFee}
            onChange={(e) => setForm({ ...form, fixedFee: e.target.value })}
            className="px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
          />
          <input
            type="number"
            step="0.1"
            required
            placeholder="Frais %"
            value={form.percentFee}
            onChange={(e) => setForm({ ...form, percentFee: e.target.value })}
            className="px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
          />
          <button
            type="submit"
            className="py-2.5 px-4 text-xs font-semibold bg-[#1565FF] hover:bg-[#0D4FD6] text-white rounded-full shadow-[0_8px_20px_rgba(21,101,255,0.24)] transition-colors cursor-pointer"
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
            <thead className="bg-slate-50 dark:bg-slate-800/70 night:bg-[#050C1B] border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52] text-xs font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
              <tr>
                <th className="px-4 py-3">Corridor</th>
                <th className="px-4 py-3 text-right">Taux</th>
                <th className="px-4 py-3 text-right">Fixe</th>
                <th className="px-4 py-3 text-right">%</th>
                <th className="px-4 py-3">Statut</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] night:divide-[#1B2F52]">
              {filtered.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 night:hover:bg-[#0E1C38]">
                  <td className="px-4 py-3 font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                    {c.fromCountry} ({c.fromCurrency}) → {c.toCountry} ({c.toCurrency})
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#061224] dark:text-slate-200 night:text-[#E6EEFF]">
                    {c.exchangeRate}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#061224] dark:text-slate-200 night:text-[#E6EEFF]">
                    {formatMoney(c.fixedFee, c.fromCurrency)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#061224] dark:text-slate-200 night:text-[#E6EEFF]">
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
