import React, { useState } from "react";
import { doc, updateDoc } from "firebase/firestore";
import { CheckCircle2, Globe2, Lock, ShieldCheck, User } from "lucide-react";
import { db, handleFirestoreError, OperationType } from "../../lib/firebase.ts";
import { DEFAULT_COUNTRIES } from "../../data/catalog.ts";
import { useAuth } from "../../context/AuthContext.tsx";
import { StatusText } from "../../components/StatusText.tsx";
import {
  DashboardKpiStrip,
  DashboardPageHeader,
  DashboardPanelCard,
} from "../../components/DashboardUi.tsx";
import userAvatarImg from "../../assets/images/avatar_user_profile_1797195522911.jpg";

export const ProfilePage: React.FC = () => {
  const { profile, refreshProfile } = useAuth();
  const [form, setForm] = useState({
    firstName: profile?.firstName || '',
    lastName: profile?.lastName || '',
    phone: profile?.phone || '',
    country: profile?.country || 'CM',
    city: profile?.city || '',
    birthDate: profile?.birthDate || '',
  });
  const [saved, setSaved] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    try {
      await updateDoc(doc(db, 'users', profile.uid), {
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        phone: form.phone.trim(),
        country: form.country,
        city: form.city.trim(),
        birthDate: form.birthDate,
        updatedAt: new Date().toISOString(),
      });
      await refreshProfile();
      setSaved(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${profile.uid}`);
    }
  };

  return (
    <div className="space-y-5">
      <DashboardPageHeader
        icon={User}
        title="Mon profil"
        subtitle="Gérez vos informations personnelles et coordonnées rattachées à votre compte."
      />

      <DashboardPanelCard
        title="Informations personnelles"
        subtitle={profile?.email || 'Compte client BRIDGE'}
      >
        <form onSubmit={handleSave} className="space-y-5">
          <div className="flex items-center gap-4 pb-4 border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52]">
            <img
              src={profile?.photoUrl || userAvatarImg}
              alt={profile?.firstName || 'Profil'}
              referrerPolicy="no-referrer"
              className="w-16 h-16 rounded-2xl object-cover border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-slate-100 dark:bg-slate-800 night:bg-[#0E1C38]"
            />
            <div>
              <p className="font-display font-bold text-lg text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">
                {profile?.firstName} {profile?.lastName}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">{profile?.email}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Prénom</label>
              <input
                type="text"
                required
                value={form.firstName}
                onChange={(e) => setForm({ ...form, firstName: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Nom</label>
              <input
                type="text"
                required
                value={form.lastName}
                onChange={(e) => setForm({ ...form, lastName: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Téléphone</label>
              <input
                type="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Pays</label>
              <select
                value={form.country}
                onChange={(e) => setForm({ ...form, country: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
              >
                {DEFAULT_COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Ville</label>
              <input
                type="text"
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Date de naissance</label>
              <input
                type="date"
                value={form.birthDate}
                onChange={(e) => setForm({ ...form, birthDate: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-slate-50/40 dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
              />
            </div>
          </div>

          {saved && (
            <p className="text-xs text-emerald-700 dark:text-emerald-300 night:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/45 night:bg-emerald-950/45 border border-emerald-200 dark:border-emerald-900 night:border-emerald-900 rounded-xl p-3 font-semibold">
              Profil mis à jour avec succès.
            </p>
          )}

          <button
            type="submit"
            className="px-5 py-2.5 text-xs font-semibold bg-[#1565FF] text-white rounded-full shadow-[0_8px_20px_rgba(21,101,255,0.24)] hover:bg-[#0D4FD6] transition-colors cursor-pointer"
          >
            Enregistrer les modifications
          </button>
        </form>
      </DashboardPanelCard>

      <DashboardKpiStrip
        items={[
          {
            label: 'Statut du compte',
            value: profile?.accountStatus || 'ACTIVE',
            subtext: profile?.emailVerified ? 'E-mail vérifié' : 'E-mail à vérifier',
            tone: 'emerald',
            icon: CheckCircle2,
          },
          {
            label: 'Niveau KYC',
            value: `Niveau ${profile?.kycLevel ?? 0} / 3`,
            subtext: profile?.kycStatus || 'UNVERIFIED',
            tone: 'blue',
            icon: ShieldCheck,
          },
          {
            label: 'Protection 2FA',
            value: profile?.twoFactorEnabled ? 'Activée' : 'Inactive',
            subtext: 'Double authentification',
            tone: 'violet',
            icon: Lock,
          },
          {
            label: 'Pays rattaché',
            value: profile?.country || 'CM',
            subtext: profile?.city || 'Ville non renseignée',
            tone: 'amber',
            icon: Globe2,
          },
        ]}
      />
    </div>
  );
};

