import React, { useEffect, useMemo, useState } from 'react';
import { doc, setDoc, updateDoc, deleteDoc } from 'firebase/firestore';
import {
  ArrowLeft,
  Globe2,
  Landmark,
  Pencil,
  Plus,
  Smartphone,
  Trash2,
  Users,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase.ts';
import { DEFAULT_COUNTRIES, PAYMENT_METHODS } from '../../data/catalog.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  DashboardEmptyState,
  DashboardFilterBar,
  DashboardKpiStrip,
  DashboardPageHeader,
  DashboardPanelCard,
} from '../../components/DashboardUi.tsx';
import type { Beneficiary } from '../../types/brige.ts';

interface BeneficiariesPageProps {
  beneficiaries: Beneficiary[];
  subMode?: 'list' | 'create' | 'edit';
  editBeneficiaryId?: string;
  onNavigate: (path: string) => void;
}

export const BeneficiariesPage: React.FC<BeneficiariesPageProps> = ({
  beneficiaries,
  subMode = 'list',
  editBeneficiaryId,
  onNavigate,
}) => {
  const { profile } = useAuth();
  const [search, setSearch] = useState('');
  const [countryFilter, setCountryFilter] = useState('ALL');
  const [saving, setSaving] = useState(false);

  const editingTarget = useMemo(
    () => (editBeneficiaryId ? beneficiaries.find((b) => b.id === editBeneficiaryId) || null : null),
    [beneficiaries, editBeneficiaryId],
  );

  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    phone: '',
    country: 'CI',
    receptionAccount: '',
    channel: PAYMENT_METHODS[0].id,
  });

  useEffect(() => {
    if (subMode === 'edit' && editingTarget) {
      setForm({
        firstName: editingTarget.firstName,
        lastName: editingTarget.lastName,
        phone: editingTarget.phone,
        country: editingTarget.country,
        receptionAccount: editingTarget.receptionAccount,
        channel: editingTarget.channel,
      });
    } else if (subMode === 'create') {
      setForm({
        firstName: '',
        lastName: '',
        phone: '',
        country: 'CI',
        receptionAccount: '',
        channel: PAYMENT_METHODS[0].id,
      });
    }
  }, [subMode, editingTarget]);

  const stats = useMemo(() => {
    const countriesCount = new Set(beneficiaries.map((b) => b.country)).size;
    const bankCount = beneficiaries.filter((b) =>
      String(b.channel).toLowerCase().includes('bank'),
    ).length;
    const momoCount = beneficiaries.length - bankCount;
    return { countriesCount, bankCount, momoCount };
  }, [beneficiaries]);

  const filtered = useMemo(
    () =>
      beneficiaries.filter((b) => {
        if (countryFilter !== 'ALL' && b.country !== countryFilter) return false;
        const q = search.trim().toLowerCase();
        if (
          q &&
          !`${b.firstName} ${b.lastName} ${b.phone} ${b.country} ${b.receptionAccount}`
            .toLowerCase()
            .includes(q)
        ) {
          return false;
        }
        return true;
      }),
    [beneficiaries, search, countryFilter],
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    const countryObj = DEFAULT_COUNTRIES.find((c) => c.code === form.country) || DEFAULT_COUNTRIES[1];
    try {
      if (subMode === 'edit' && editBeneficiaryId) {
        await updateDoc(doc(db, 'beneficiaries', editBeneficiaryId), {
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          phone: form.phone.trim(),
          country: form.country,
          currency: countryObj.currencyCode,
          receptionAccount: form.receptionAccount.trim(),
          channel: form.channel,
        });
      } else {
        const id = `ben_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
        await setDoc(doc(db, 'beneficiaries', id), {
          id,
          userId: profile.uid,
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          phone: form.phone.trim(),
          country: form.country,
          currency: countryObj.currencyCode,
          receptionAccount: form.receptionAccount.trim(),
          channel: form.channel,
          createdAt: new Date().toISOString(),
        });
      }
      onNavigate('/app/beneficiaries');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'beneficiaries');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'beneficiaries', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `beneficiaries/${id}`);
    }
  };

  // Dedicated Create / Edit Beneficiary Page (/app/beneficiaries/new & /app/beneficiaries/:id/edit)
  if (subMode === 'create' || subMode === 'edit') {
    if (subMode === 'edit' && !editingTarget) {
      return (
        <div className="space-y-6">
          <DashboardPageHeader
            icon={Users}
            title="Modifier le bénéficiaire"
            subtitle="Bénéficiaire introuvable dans votre répertoire."
            actions={
              <button
                type="button"
                onClick={() => onNavigate('/app/beneficiaries')}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold border border-[#DCE5F4] dark:border-[#1E3354] bg-white dark:bg-[#0D1A30] text-[#061224] dark:text-slate-100 rounded-full hover:bg-[#F4F7FB] cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Retour aux bénéficiaires</span>
              </button>
            }
          />
          <DashboardPanelCard title="Bénéficiaire introuvable">
            <DashboardEmptyState
              icon={Users}
              message="Ce bénéficiaire n’existe plus ou a été supprimé."
              action={
                <button
                  type="button"
                  onClick={() => onNavigate('/app/beneficiaries')}
                  className="px-5 py-2.5 text-xs font-bold bg-[#1565FF] text-white rounded-full hover:bg-[#0D4FD6] cursor-pointer"
                >
                  Retour au répertoire
                </button>
              }
            />
          </DashboardPanelCard>
        </div>
      );
    }

    return (
      <div className="space-y-6">
        <DashboardPageHeader
          icon={Users}
          title={subMode === 'edit' ? 'Modifier le bénéficiaire' : 'Ajouter un bénéficiaire'}
          subtitle="Ces coordonnées seront disponibles immédiatement lors de vos transferts et retraits."
          actions={
            <button
              type="button"
              onClick={() => onNavigate('/app/beneficiaries')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold border border-[#DCE5F4] dark:border-[#1E3354] night:border-[#1A2D50] bg-white dark:bg-[#0D1A30] night:bg-[#081226] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] rounded-full hover:bg-[#F4F7FB] dark:hover:bg-[#132544] cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Retour aux bénéficiaires</span>
            </button>
          }
        />

        <DashboardPanelCard
          title={subMode === 'edit' ? 'Informations du destinataire' : 'Nouveau bénéficiaire'}
          subtitle="Renseignez l’identité, le pays et le compte de réception du destinataire"
        >
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                  Nom
                </label>
                <input
                  type="text"
                  required
                  value={form.lastName}
                  onChange={(e) => setForm({ ...form, lastName: e.target.value })}
                  className="w-full px-4 py-2.5 text-sm border border-[#DCE5F4] dark:border-[#1E3354] night:border-[#1A2D50] rounded-[14px] bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] focus:bg-white dark:focus:bg-[#0D1A30] focus:border-[#1565FF] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                  Prénom
                </label>
                <input
                  type="text"
                  required
                  value={form.firstName}
                  onChange={(e) => setForm({ ...form, firstName: e.target.value })}
                  className="w-full px-4 py-2.5 text-sm border border-[#DCE5F4] dark:border-[#1E3354] night:border-[#1A2D50] rounded-[14px] bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] focus:bg-white dark:focus:bg-[#0D1A30] focus:border-[#1565FF] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                  Téléphone
                </label>
                <input
                  type="tel"
                  required
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className="w-full px-4 py-2.5 text-sm border border-[#DCE5F4] dark:border-[#1E3354] night:border-[#1A2D50] rounded-[14px] bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] focus:bg-white dark:focus:bg-[#0D1A30] focus:border-[#1565FF] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                  Pays
                </label>
                <select
                  value={form.country}
                  onChange={(e) => setForm({ ...form, country: e.target.value })}
                  className="w-full px-4 py-2.5 text-sm border border-[#DCE5F4] dark:border-[#1E3354] night:border-[#1A2D50] rounded-[14px] bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] focus:bg-white dark:focus:bg-[#0D1A30] focus:border-[#1565FF] focus:outline-none"
                >
                  {DEFAULT_COUNTRIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name} ({c.currencyCode})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                  Canal
                </label>
                <select
                  value={form.channel}
                  onChange={(e) => setForm({ ...form, channel: e.target.value })}
                  className="w-full px-4 py-2.5 text-sm border border-[#DCE5F4] dark:border-[#1E3354] night:border-[#1A2D50] rounded-[14px] bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] focus:bg-white dark:focus:bg-[#0D1A30] focus:border-[#1565FF] focus:outline-none"
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                Compte de réception (numéro Mobile Money ou IBAN)
              </label>
              <input
                type="text"
                required
                value={form.receptionAccount}
                onChange={(e) => setForm({ ...form, receptionAccount: e.target.value })}
                className="w-full px-4 py-2.5 text-sm border border-[#DCE5F4] dark:border-[#1E3354] night:border-[#1A2D50] rounded-[14px] bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF] focus:bg-white dark:focus:bg-[#0D1A30] focus:border-[#1565FF] focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => onNavigate('/app/beneficiaries')}
                className="px-5 py-2.5 text-xs font-semibold border border-[#DCE5F4] dark:border-[#1E3354] text-[#061224] dark:text-slate-200 rounded-full hover:bg-[#F4F7FB] dark:hover:bg-[#132544] cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-6 py-2.5 text-xs font-bold bg-[#1565FF] text-white rounded-full hover:bg-[#0D4FD6] shadow-[0_8px_20px_rgba(21,101,255,0.26)] disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Enregistrement...' : subMode === 'edit' ? 'Mettre à jour' : 'Enregistrer le bénéficiaire'}
              </button>
            </div>
          </form>
        </DashboardPanelCard>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <DashboardPageHeader
        icon={Users}
        title="Bénéficiaires"
        subtitle="Enregistrez et gérez vos destinataires fréquents pour vos transferts et retraits."
        actions={
          <button
            type="button"
            onClick={() => onNavigate('/app/beneficiaries/new')}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-[#1565FF] text-white rounded-full shadow-[0_8px_20px_rgba(21,101,255,0.24)] hover:bg-[#0D4FD6] transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Ajouter un bénéficiaire</span>
          </button>
        }
      />

      <DashboardKpiStrip
        items={[
          {
            label: 'Total bénéficiaires',
            value: beneficiaries.length,
            subtext: 'Contacts enregistrés',
            tone: 'blue',
            icon: Users,
          },
          {
            label: 'Pays couverts',
            value: stats.countriesCount,
            subtext: 'Corridors configurés',
            tone: 'emerald',
            icon: Globe2,
          },
          {
            label: 'Mobile Money',
            value: stats.momoCount,
            subtext: 'Comptes instantanés',
            tone: 'violet',
            icon: Smartphone,
          },
          {
            label: 'Comptes bancaires',
            value: stats.bankCount,
            subtext: 'Virements / IBAN',
            tone: 'amber',
            icon: Landmark,
          },
        ]}
      />

      <DashboardFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher un bénéficiaire par nom, téléphone ou pays..."
        filters={
          <select
            value={countryFilter}
            onChange={(e) => setCountryFilter(e.target.value)}
            className="px-4 py-2.5 text-xs font-semibold border border-[#DCE5F4] dark:border-[#1E3354] night:border-[#1A2D50] rounded-full bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]"
          >
            <option value="ALL">Tous les pays</option>
            {DEFAULT_COUNTRIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        }
      />

      <DashboardPanelCard
        title="Répertoire des bénéficiaires"
        subtitle={`${filtered.length} bénéficiaire(s) affiché(s)`}
        noPadding
      >
        {filtered.length === 0 ? (
          <DashboardEmptyState
            icon={Users}
            message="Aucun bénéficiaire trouvé."
            action={
              beneficiaries.length === 0 ? (
                <button
                  type="button"
                  onClick={() => onNavigate('/app/beneficiaries/new')}
                  className="px-5 py-2.5 text-xs font-semibold bg-[#1565FF] text-white rounded-full shadow-[0_8px_20px_rgba(21,101,255,0.24)] hover:bg-[#0D4FD6] cursor-pointer"
                >
                  Ajouter mon premier bénéficiaire
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] text-xs font-semibold text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
                <tr>
                  <th className="px-4 py-3">Nom complet</th>
                  <th className="px-4 py-3">Téléphone</th>
                  <th className="px-4 py-3">Pays / Devise</th>
                  <th className="px-4 py-3">Compte de réception</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] night:divide-[#1B2F52]">
                {filtered.map((b) => (
                  <tr key={b.id} className="hover:bg-[#F4F7FB]/80 dark:hover:bg-[#132544]/60 night:hover:bg-[#0E1C38] transition-colors">
                    <td className="px-4 py-3 font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                      {b.firstName} {b.lastName}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">{b.phone}</td>
                    <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                      {b.country} · {b.currency}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                      {b.receptionAccount} ({b.channel})
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/app/send-money?beneficiary=${b.id}`)}
                        className="px-3 py-1.5 text-xs font-semibold text-[#1565FF] dark:text-sky-400 hover:underline cursor-pointer"
                      >
                        Envoyer
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate(`/app/beneficiaries/${b.id}/edit`)}
                        className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-[#061224] dark:hover:text-white cursor-pointer"
                        aria-label="Modifier"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(b.id)}
                        className="p-1.5 text-rose-600 dark:text-rose-400 hover:text-rose-800 dark:hover:text-rose-300 cursor-pointer"
                        aria-label="Supprimer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DashboardPanelCard>
    </div>
  );
};
