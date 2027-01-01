import React, { useMemo, useState } from 'react';
import { doc, setDoc } from 'firebase/firestore';
import {
  AlertTriangle,
  CheckCircle2,
  Coins,
  Database,
  Globe2,
  Plus,
  Save,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase.ts';
import { DEFAULT_COUNTRIES, formatMoney } from '../../data/catalog.ts';
import { PAYMENT_METHOD_DEFINITIONS, mergeCountriesWithDefaults } from '../../lib/fx.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { StatusText } from '../../components/StatusText.tsx';
import {
  AdminFilterBar,
  AdminKpiStrip,
  AdminPageHeader,
  AdminPanelCard,
  type AdminKpiItem,
} from '../../components/admin/AdminUi.tsx';
import type { CountryConfig, UserProfile } from '../../types/brige.ts';

interface AdminCountriesPageProps {
  countries: CountryConfig[];
  users?: UserProfile[];
}

export const AdminCountriesPage: React.FC<AdminCountriesPageProps> = ({
  countries,
  users = [],
}) => {
  const { profile: adminProfile } = useAuth();
  const list = useMemo(() => mergeCountriesWithDefaults(countries), [countries]);

  const [search, setSearch] = useState('');
  const [syncingAll, setSyncingAll] = useState(false);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [editingCountry, setEditingCountry] = useState<CountryConfig | null>(null);

  const [form, setForm] = useState({
    code: '',
    name: '',
    currencyCode: '',
    currencyName: '',
    dialCode: '',
    dailyLimit: '2500000',
    monthlyLimit: '15000000',
  });

  const userCountByCountry = useMemo(() => {
    const map = new Map<string, number>();
    users.forEach((u) => {
      const code = (u.country || 'CM').toUpperCase();
      map.set(code, (map.get(code) || 0) + 1);
    });
    return map;
  }, [users]);

  const filtered = list.filter((c) =>
    `${c.name} ${c.code} ${c.currencyCode} ${c.currencyName} ${c.dialCode}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  );

  const kpis: AdminKpiItem[] = [
    {
      label: 'Pays pris en charge',
      value: list.length,
      subtext: `${list.filter((c) => c.active).length} marchés ouverts`,
      tone: 'blue',
      icon: Globe2,
    },
    {
      label: 'Devises distinctes',
      value: new Set(list.map((c) => c.currencyCode)).size,
      subtext: 'XAF & XOF strictement séparées',
      tone: 'emerald',
      icon: Coins,
    },
    {
      label: 'Clients répartis',
      value: users.length,
      subtext: `Dans ${userCountByCountry.size} pays actifs`,
      tone: 'violet',
      icon: Users,
    },
    {
      label: 'Pays désactivés',
      value: list.filter((c) => !c.active).length,
      subtext: 'Suspendus temporairement',
      tone: 'amber',
      icon: AlertTriangle,
    },
  ];

  const handleSyncAll24Countries = async () => {
    if (!adminProfile) return;
    setSyncingAll(true);
    setFeedback(null);
    try {
      for (const c of DEFAULT_COUNTRIES) {
        const merged = list.find((item) => item.code === c.code) || c;
        await setDoc(doc(db, 'countries', merged.code), {
          ...merged,
          updatedAt: new Date().toISOString(),
        });
      }
      setFeedback('Les 24 pays et leurs politiques financières par défaut ont été synchronisés dans Firestore.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'countries');
    } finally {
      setSyncingAll(false);
    }
  };

  const handleToggleActive = async (country: CountryConfig) => {
    if (!adminProfile) return;
    setFeedback(null);
    try {
      await setDoc(doc(db, 'countries', country.code), {
        ...country,
        active: !country.active,
        updatedAt: new Date().toISOString(),
      });
      setFeedback(`${country.name} est désormais ${!country.active ? 'activé' : 'désactivé'}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `countries/${country.code}`);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminProfile) return;
    const code = form.code.trim().toUpperCase();
    const curr = form.currencyCode.trim().toUpperCase();
    try {
      await setDoc(doc(db, 'countries', code), {
        code,
        name: form.name.trim(),
        currencyCode: curr,
        currencyName: form.currencyName.trim(),
        dialCode: form.dialCode.trim(),
        active: true,
        minDeposit: 500,
        maxDeposit: 5_000_000,
        minWithdrawal: 500,
        maxWithdrawal: 3_000_000,
        minTransfer: 500,
        maxTransfer: 5_000_000,
        dailyLimit: Number(form.dailyLimit) || 2_500_000,
        monthlyLimit: Number(form.monthlyLimit) || 15_000_000,
        depositMethods: ['CARD', 'BANK_TRANSFER'],
        withdrawalMethods: ['BANK_TRANSFER'],
        receiveMethods: ['BANK_TRANSFER'],
        sendMethods: ['CARD', 'BANK_TRANSFER'],
        allowedCurrencies: [curr],
        updatedAt: new Date().toISOString(),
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
      setFeedback(`Pays ${code} enregistré avec succès.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `countries/${code}`);
    }
  };

  const toggleMethodOnEditing = (
    field: 'depositMethods' | 'withdrawalMethods' | 'receiveMethods' | 'sendMethods',
    methodId: string,
  ) => {
    if (!editingCountry) return;
    const current = new Set(editingCountry[field] || []);
    if (current.has(methodId)) {
      if (current.size > 1) current.delete(methodId);
    } else {
      current.add(methodId);
    }
    setEditingCountry({
      ...editingCountry,
      [field]: Array.from(current),
    });
  };

  const handleSaveCountryPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminProfile || !editingCountry) return;
    setSavingPolicy(true);
    setFeedback(null);
    try {
      await setDoc(doc(db, 'countries', editingCountry.code), {
        ...editingCountry,
        updatedAt: new Date().toISOString(),
      });
      setFeedback(`Politique financière de ${editingCountry.name} enregistrée.`);
      setEditingCountry(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `countries/${editingCountry.code}`);
    } finally {
      setSavingPolicy(false);
    }
  };

  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon={Globe2}
        title="Pays, Devises & Politiques Financières"
        subtitle="Catalogue complet des 24 pays africains : devises locales, méthodes autorisées, limites et frais par marché"
        actions={
          <button
            type="button"
            onClick={handleSyncAll24Countries}
            disabled={syncingAll}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-[#1565FF] text-white rounded-full hover:bg-[#0D4FD6] transition-colors cursor-pointer shadow-[0_8px_20px_rgba(21,101,255,0.24)] disabled:opacity-60"
          >
            <Database className="w-4 h-4" />
            <span>{syncingAll ? 'Synchronisation...' : 'Initialiser les 24 pays'}</span>
          </button>
        }
      />

      {feedback && (
        <div className="text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 rounded-xl p-3 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      <AdminKpiStrip items={kpis} />

      {editingCountry && (
        <AdminPanelCard
          title={`Politique financière — ${editingCountry.name} (${editingCountry.code} · ${editingCountry.currencyCode})`}
          subtitle="Configurez les méthodes de paiement autorisées, plafonds et frais propres à ce pays"
          rightAction={
            <button
              type="button"
              onClick={() => setEditingCountry(null)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-[#061224] dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
              Fermer
            </button>
          }
        >
          <form onSubmit={handleSaveCountryPolicy} className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Min. Dépôt ({editingCountry.currencyCode})
                </label>
                <input
                  type="number"
                  min={1}
                  value={editingCountry.minDeposit ?? 500}
                  onChange={(e) =>
                    setEditingCountry({ ...editingCountry, minDeposit: Number(e.target.value) || 0 })
                  }
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Max. Dépôt ({editingCountry.currencyCode})
                </label>
                <input
                  type="number"
                  min={1}
                  value={editingCountry.maxDeposit ?? 5_000_000}
                  onChange={(e) =>
                    setEditingCountry({ ...editingCountry, maxDeposit: Number(e.target.value) || 0 })
                  }
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Min. Retrait ({editingCountry.currencyCode})
                </label>
                <input
                  type="number"
                  min={1}
                  value={editingCountry.minWithdrawal ?? 500}
                  onChange={(e) =>
                    setEditingCountry({ ...editingCountry, minWithdrawal: Number(e.target.value) || 0 })
                  }
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Max. Retrait ({editingCountry.currencyCode})
                </label>
                <input
                  type="number"
                  min={1}
                  value={editingCountry.maxWithdrawal ?? 3_000_000}
                  onChange={(e) =>
                    setEditingCountry({ ...editingCountry, maxWithdrawal: Number(e.target.value) || 0 })
                  }
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Limite Jour ({editingCountry.currencyCode})
                </label>
                <input
                  type="number"
                  min={1}
                  value={editingCountry.dailyLimit}
                  onChange={(e) =>
                    setEditingCountry({ ...editingCountry, dailyLimit: Number(e.target.value) || 0 })
                  }
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Limite Mois ({editingCountry.currencyCode})
                </label>
                <input
                  type="number"
                  min={1}
                  value={editingCountry.monthlyLimit}
                  onChange={(e) =>
                    setEditingCountry({ ...editingCountry, monthlyLimit: Number(e.target.value) || 0 })
                  }
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Frais dépôt pays (%)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  max={25}
                  value={editingCountry.depositFeePercent ?? 0}
                  onChange={(e) =>
                    setEditingCountry({
                      ...editingCountry,
                      depositFeePercent: Number(e.target.value) || 0,
                    })
                  }
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Frais retrait pays (%)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  max={25}
                  value={editingCountry.withdrawalFeePercent ?? 0}
                  onChange={(e) =>
                    setEditingCountry({
                      ...editingCountry,
                      withdrawalFeePercent: Number(e.target.value) || 0,
                    })
                  }
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(
                [
                  { key: 'depositMethods', label: 'Méthodes de dépôt autorisées' },
                  { key: 'withdrawalMethods', label: 'Méthodes de retrait autorisées' },
                  { key: 'receiveMethods', label: 'Méthodes de réception autorisées' },
                  { key: 'sendMethods', label: 'Méthodes d’envoi autorisées' },
                ] as const
              ).map(({ key, label }) => {
                const selectedSet = new Set(editingCountry[key] || []);
                return (
                  <div
                    key={key}
                    className="p-3.5 rounded-xl border border-[#E2E9F5] dark:border-[#1B2F52] bg-[#F8FAFD] dark:bg-[#091426]"
                  >
                    <p className="text-xs font-bold text-[#061224] dark:text-slate-100 mb-2">
                      {label}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {PAYMENT_METHOD_DEFINITIONS.map((m) => {
                        const checked = selectedSet.has(m.id);
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => toggleMethodOnEditing(key, m.id)}
                            className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border transition-colors cursor-pointer ${
                              checked
                                ? 'bg-[#1565FF] text-white border-[#1565FF]'
                                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-[#1565FF]'
                            }`}
                          >
                            {m.shortLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setEditingCountry(null)}
                className="px-4 py-2 text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded-full cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={savingPolicy}
                className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold bg-[#1565FF] hover:bg-[#0D4FD6] text-white rounded-full cursor-pointer disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingPolicy ? 'Enregistrement...' : 'Enregistrer la politique'}</span>
              </button>
            </div>
          </form>
        </AdminPanelCard>
      )}

      <AdminPanelCard title="Ajouter ou mettre à jour un pays">
        <form onSubmit={handleSave} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <input
            type="text"
            required
            placeholder="Code (ex: ML)"
            value={form.code}
            onChange={(e) => setForm({ ...form, code: e.target.value })}
            className="px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
          />
          <input
            type="text"
            required
            placeholder="Nom pays (ex: Mali)"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
          />
          <input
            type="text"
            required
            placeholder="Devise (ex: XOF)"
            value={form.currencyCode}
            onChange={(e) => setForm({ ...form, currencyCode: e.target.value })}
            className="px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
          />
          <input
            type="text"
            required
            placeholder="Nom devise"
            value={form.currencyName}
            onChange={(e) => setForm({ ...form, currencyName: e.target.value })}
            className="px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
          />
          <input
            type="text"
            required
            placeholder="Indicatif (+223)"
            value={form.dialCode}
            onChange={(e) => setForm({ ...form, dialCode: e.target.value })}
            className="px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
          />
          <input
            type="number"
            required
            placeholder="Limite jour"
            value={form.dailyLimit}
            onChange={(e) => setForm({ ...form, dailyLimit: e.target.value })}
            className="px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
          />
          <input
            type="number"
            required
            placeholder="Limite mois"
            value={form.monthlyLimit}
            onChange={(e) => setForm({ ...form, monthlyLimit: e.target.value })}
            className="px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 py-2.5 px-4 text-xs font-semibold bg-[#1565FF] hover:bg-[#0D4FD6] text-white rounded-full shadow-[0_8px_20px_rgba(21,101,255,0.24)] transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Ajouter / MàJ</span>
          </button>
        </form>
      </AdminPanelCard>

      <AdminFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher un pays, indicatif ou devise (ex: Guinée, GNF, +224)..."
      />

      <AdminPanelCard title={`Pays, méthodes et plafonds (${filtered.length})`} noPadding>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/70 night:bg-[#050C1B] border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52] text-xs font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
              <tr>
                <th className="px-4 py-3">Pays</th>
                <th className="px-4 py-3">Indicatif & Devise</th>
                <th className="px-4 py-3">Clients</th>
                <th className="px-4 py-3">Méthodes actives</th>
                <th className="px-4 py-3 text-right">Limite Jour</th>
                <th className="px-4 py-3">Statut</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] night:divide-[#1B2F52]">
              {filtered.map((c) => {
                const count = userCountByCountry.get(c.code) || 0;
                const depCount = (c.depositMethods || []).length;
                const wdrCount = (c.withdrawalMethods || []).length;
                return (
                  <tr
                    key={c.code}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 night:hover:bg-[#0E1C38]"
                  >
                    <td className="px-4 py-3 font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      {c.name} <span className="text-xs font-mono text-slate-400">({c.code})</span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                      {c.dialCode} · <span className="font-bold">{c.currencyCode}</span> ({c.currencyName})
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-bold text-[#1565FF] dark:text-blue-400 tabular-nums">
                      {count}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                      {depCount} dépôt · {wdrCount} retrait
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#061224] dark:text-slate-200 night:text-[#E6EEFF]">
                      {formatMoney(c.dailyLimit, c.currencyCode)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText status={c.active ? 'ACTIVE' : 'DISABLED'} />
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingCountry({ ...c })}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#1565FF] border border-[#1565FF]/30 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
                        >
                          <SlidersHorizontal className="w-3 h-3" />
                          Politique
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleActive(c)}
                          className="px-2.5 py-1 text-xs font-semibold border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          {c.active ? 'Désactiver' : 'Activer'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </AdminPanelCard>
    </div>
  );
};
