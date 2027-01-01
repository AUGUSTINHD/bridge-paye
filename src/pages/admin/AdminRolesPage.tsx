import React, { useState } from 'react';
import { doc, setDoc } from 'firebase/firestore';
import { CheckCircle2, Coins, Lock, UserCog } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase.ts';
import { formatMoney } from '../../data/catalog.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  AdminEmptyState,
  AdminKpiStrip,
  AdminPageHeader,
  AdminPanelCard,
  type AdminKpiItem,
} from '../../components/admin/AdminUi.tsx';
import type { AdminMember, AdminRole, SystemSettings, Wallet } from '../../types/brige.ts';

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
          <div key={item.role} className="bg-white dark:bg-slate-900 night:bg-[#081226] border border-slate-200/90 dark:border-slate-800 night:border-[#1B2F52] rounded-2xl p-4 shadow-xs">
            <p className="font-mono text-xs font-bold text-[#1565FF] dark:text-blue-400 night:text-blue-400">{item.role}</p>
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
              className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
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
              className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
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
              className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] mb-1">Rôle RBAC</label>
            <select
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value as AdminRole })}
              className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 night:border-[#1E3354] rounded-xl bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]"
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
              className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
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
              className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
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
              className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-xl"
            />
          </div>
          <button
            type="submit"
            className="py-2.5 px-4 text-xs font-bold bg-[#061224] dark:bg-[#1565FF] dark:hover:bg-blue-500 night:bg-[#1565FF] night:hover:bg-blue-500 hover:bg-[#1565FF] text-white rounded-full shadow-[0_6px_16px_rgba(21,101,255,0.22)] transition-colors cursor-pointer"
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
              <thead className="bg-slate-50 dark:bg-slate-800/70 night:bg-[#050C1B] border-b border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#1B2F52] text-xs font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                <tr>
                  <th className="px-4 py-3">Administrateur</th>
                  <th className="px-4 py-3">Rôle & Solde</th>
                  <th className="px-4 py-3">Part / Dépôt / Retrait (%)</th>
                  <th className="px-4 py-3">Trésorerie</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] night:divide-[#1B2F52]">
                {admins.map((a) => {
                  const aWallet = wallets.find((w) => w.userId === a.uid);
                  const isTreasury = settings?.adminTreasuryUid === a.uid;
                  const editState = editingPct[a.uid] || {
                    feeShare: String(a.feeSharePercent ?? 100),
                    dep: String(a.customDepositFeePercent ?? 5),
                    wdr: String(a.customWithdrawalFeePercent ?? 1.5),
                  };
                  return (
                    <tr key={a.uid} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/60 night:hover:bg-[#0E1C38]">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#061224] dark:text-slate-100 night:text-[#E6EEFF]">{a.name}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">{a.email}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-mono text-xs font-bold text-[#1565FF] dark:text-blue-400 night:text-blue-400">{a.role}</p>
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
                            className="w-16 px-2 py-1 text-xs font-mono border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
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
                            className="w-16 px-2 py-1 text-xs font-mono border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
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
                            className="w-16 px-2 py-1 text-xs font-mono border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg"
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
                            className="text-xs font-semibold text-[#1565FF] dark:text-blue-400 night:text-blue-400 hover:underline cursor-pointer"
                          >
                            Définir comme récepteur
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleSaveAdminPct(a)}
                          className="px-3 py-1.5 text-xs font-bold bg-[#061224] dark:bg-[#1565FF] dark:hover:bg-blue-500 night:bg-[#1565FF] night:hover:bg-blue-500 hover:bg-[#1565FF] text-white rounded-lg cursor-pointer"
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

