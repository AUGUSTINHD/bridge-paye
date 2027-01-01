import React, { useEffect, useMemo, useState } from 'react';
import { deleteField, doc, setDoc, updateDoc } from 'firebase/firestore';
import {
  ArrowUpRight,
  CheckCircle2,
  Coins,
  History,
  Percent,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Sliders,
  UserCheck,
  Wallet as WalletIcon,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase.ts';
import { formatMoney } from '../../data/catalog.ts';
import {
  DEFAULT_PROVIDER_DEPOSIT_FEE_PERCENT,
  DEFAULT_WITHDRAWAL_COMMISSION_PERCENT,
  DEPOSIT_FEE_METHODS,
  MIN_DEPOSIT_AMOUNT_FCFA,
  MIN_WITHDRAWAL_AMOUNT_FCFA,
  calculateDepositBreakdown,
  calculateWithdrawalBreakdown,
  resolveEffectiveWithdrawalCommissionPercent,
  resolveMinDepositAmount,
  resolveMinWithdrawalAmount,
} from '../../lib/fees.ts';
import { DEFAULT_GLOBAL_WITHDRAWAL_BLOCKED_MSG, resolveAdminTreasuryUid } from '../../lib/p2p.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { StatusText } from '../../components/StatusText.tsx';
import {
  AdminEmptyState,
  AdminKpiStrip,
  AdminPageHeader,
  AdminPanelCard,
  type AdminKpiItem,
} from '../../components/admin/AdminUi.tsx';
import type {
  AuditLog,
  DepositMethodFeeConfig,
  DepositMethodFeeMap,
  SystemSettings,
  TransactionRecord,
  UserProfile,
  Wallet,
} from '../../types/brige.ts';

interface AdminCommissionsPageProps {
  users: UserProfile[];
  wallets: Wallet[];
  transactions: TransactionRecord[];
  auditLogs: AuditLog[];
  systemSettings: SystemSettings | null;
  onNavigate?: (path: string) => void;
}

type UserWdrRuleMode = 'GLOBAL' | 'CUSTOM' | 'EXEMPT';
type UserDepRuleMode = 'GLOBAL' | 'PERCENT' | 'FIXED' | 'EXEMPT';

function buildDefaultMethodMap(settings: SystemSettings | null): DepositMethodFeeMap {
  const existing = settings?.depositMethodFees || {};
  const map: DepositMethodFeeMap = {};
  for (const m of DEPOSIT_FEE_METHODS) {
    const cur = existing[m.id];
    map[m.id] = {
      enabled: Boolean(cur?.enabled),
      mode: cur?.mode === 'FIXED' ? 'FIXED' : 'PERCENT',
      percent: typeof cur?.percent === 'number' ? cur.percent : 0,
      fixed: typeof cur?.fixed === 'number' ? cur.fixed : 0,
      providerFeePercent:
        typeof cur?.providerFeePercent === 'number'
          ? cur.providerFeePercent
          : Number(settings?.depositProviderFeePercent ?? DEFAULT_PROVIDER_DEPOSIT_FEE_PERCENT),
    };
  }
  return map;
}

export const AdminCommissionsPage: React.FC<AdminCommissionsPageProps> = ({
  users,
  wallets,
  transactions,
  auditLogs,
  systemSettings,
  onNavigate,
}) => {
  const { profile: adminProfile } = useAuth();

  // Global withdrawal commission state
  const [withdrawalCommissionEnabled, setWithdrawalCommissionEnabled] = useState(
    systemSettings?.withdrawalCommissionEnabled ?? true,
  );
  const [globalWithdrawalRate, setGlobalWithdrawalRate] = useState(
    String(resolveEffectiveWithdrawalCommissionPercent(systemSettings)),
  );
  const [minWithdrawalAmount, setMinWithdrawalAmount] = useState(
    String(resolveMinWithdrawalAmount(systemSettings)),
  );

  // Global & per-method deposit fee state
  const [depositFeeEnabled, setDepositFeeEnabled] = useState(
    Boolean(systemSettings?.depositFeeEnabled),
  );
  const [depositFeeMode, setDepositFeeMode] = useState<'PERCENT' | 'FIXED'>(
    systemSettings?.depositFeeMode === 'FIXED' ? 'FIXED' : 'PERCENT',
  );
  const [globalDepositPercent, setGlobalDepositPercent] = useState(
    String(systemSettings?.globalDepositFeePercent ?? 0),
  );
  const [globalDepositFixed, setGlobalDepositFixed] = useState(
    String(systemSettings?.globalDepositFeeFixed ?? 0),
  );
  const [minDepositAmount, setMinDepositAmount] = useState(
    String(resolveMinDepositAmount(systemSettings)),
  );
  const [providerDepositFeePercent, setProviderDepositFeePercent] = useState(
    String(systemSettings?.depositProviderFeePercent ?? DEFAULT_PROVIDER_DEPOSIT_FEE_PERCENT),
  );
  const [methodFees, setMethodFees] = useState<DepositMethodFeeMap>(() =>
    buildDefaultMethodMap(systemSettings),
  );

  const [savingGlobal, setSavingGlobal] = useState(false);
  const [savingDeposit, setSavingDeposit] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Per-user override editor state
  const [userSearch, setUserSearch] = useState('');
  const [selectedUid, setSelectedUid] = useState('');
  const [userWdrMode, setUserWdrMode] = useState<UserWdrRuleMode>('GLOBAL');
  const [userWdrPercent, setUserWdrPercent] = useState('');
  const [userDepMode, setUserDepMode] = useState<UserDepRuleMode>('GLOBAL');
  const [userDepValue, setUserDepValue] = useState('');
  const [savingUser, setSavingUser] = useState(false);

  // Commission history filter state
  const [historyTab, setHistoryTab] = useState<'ALL' | 'WITHDRAWAL' | 'DEPOSIT'>('ALL');
  const [historySearch, setHistorySearch] = useState('');

  useEffect(() => {
    if (!systemSettings) return;
    setWithdrawalCommissionEnabled(systemSettings.withdrawalCommissionEnabled ?? true);
    setGlobalWithdrawalRate(String(resolveEffectiveWithdrawalCommissionPercent(systemSettings)));
    setMinWithdrawalAmount(String(resolveMinWithdrawalAmount(systemSettings)));
    setDepositFeeEnabled(Boolean(systemSettings.depositFeeEnabled));
    setDepositFeeMode(systemSettings.depositFeeMode === 'FIXED' ? 'FIXED' : 'PERCENT');
    setGlobalDepositPercent(String(systemSettings.globalDepositFeePercent ?? 0));
    setGlobalDepositFixed(String(systemSettings.globalDepositFeeFixed ?? 0));
    setMinDepositAmount(String(resolveMinDepositAmount(systemSettings)));
    setProviderDepositFeePercent(
      String(systemSettings.depositProviderFeePercent ?? DEFAULT_PROVIDER_DEPOSIT_FEE_PERCENT),
    );
    setMethodFees(buildDefaultMethodMap(systemSettings));
  }, [systemSettings]);

  const treasuryUid = resolveAdminTreasuryUid(systemSettings, adminProfile?.uid);
  const treasuryWallet = useMemo(
    () =>
      wallets.find((w) => w.userId === treasuryUid) ||
      (adminProfile ? wallets.find((w) => w.userId === adminProfile.uid) : undefined),
    [wallets, treasuryUid, adminProfile],
  );
  const effectiveTreasuryUid = treasuryWallet?.userId || treasuryUid;
  const treasuryCurrency = treasuryWallet?.primaryCurrency || 'XAF';
  const treasuryAvail = Number(treasuryWallet?.availableBalance || 0);

  // Separate withdrawal commissions & deposit fees from treasury transactions
  const commissionRecords = useMemo(() => {
    return transactions.filter((tx) => {
      if (tx.status !== 'COMPLETED') return false;
      if (tx.bridgeFeeType === 'WITHDRAWAL_COMMISSION' || tx.bridgeFeeType === 'DEPOSIT_FEE') {
        return effectiveTreasuryUid ? tx.userId === effectiveTreasuryUid : true;
      }
      if (effectiveTreasuryUid && tx.userId === effectiveTreasuryUid && tx.type === 'DEPOSIT') {
        const m = (tx.method || '').toLowerCase();
        return m.includes('commission') || m.includes('frais retrait') || m.includes('frais dépôt');
      }
      return false;
    });
  }, [transactions, effectiveTreasuryUid]);

  const withdrawalCommissionsTotal = useMemo(
    () =>
      commissionRecords
        .filter(
          (tx) =>
            tx.bridgeFeeType === 'WITHDRAWAL_COMMISSION' ||
            (tx.bridgeFeeType !== 'DEPOSIT_FEE' &&
              (tx.method || '').toLowerCase().includes('retrait')),
        )
        .reduce((sum, tx) => sum + Number(tx.amount || 0), 0),
    [commissionRecords],
  );

  const depositFeesTotal = useMemo(
    () =>
      commissionRecords
        .filter(
          (tx) =>
            tx.bridgeFeeType === 'DEPOSIT_FEE' ||
            (tx.method || '').toLowerCase().includes('dépôt'),
        )
        .reduce((sum, tx) => sum + Number(tx.amount || 0), 0),
    [commissionRecords],
  );

  const combinedCommissionTotal = Math.round((withdrawalCommissionsTotal + depositFeesTotal) * 100) / 100;

  const kpis: AdminKpiItem[] = [
    {
      label: 'Commissions Retraits',
      value: formatMoney(withdrawalCommissionsTotal, treasuryCurrency),
      subtext: withdrawalCommissionEnabled
        ? `Taux global actif : ${Number(globalWithdrawalRate) || 0}%`
        : 'Commission globale désactivée (0%)',
      tone: 'blue',
      icon: Percent,
    },
    {
      label: 'Frais Dépôts BRIDGE',
      value: formatMoney(depositFeesTotal, treasuryCurrency),
      subtext: depositFeeEnabled
        ? depositFeeMode === 'FIXED'
          ? `Fixe global : ${formatMoney(Number(globalDepositFixed) || 0, treasuryCurrency)}`
          : `Taux global : ${Number(globalDepositPercent) || 0}%`
        : 'Frais BRIDGE dépôts désactivés (0%)',
      tone: 'violet',
      icon: Coins,
    },
    {
      label: 'Total Revenus Commissions',
      value: formatMoney(combinedCommissionTotal, treasuryCurrency),
      subtext: `${commissionRecords.length} commissions encaissées`,
      tone: 'emerald',
      icon: CheckCircle2,
    },
    {
      label: 'Solde Admin Retirable',
      value: formatMoney(treasuryAvail, treasuryCurrency),
      subtext: 'Séparé des soldes clients · Retrait 0%',
      tone: 'amber',
      icon: WalletIcon,
    },
  ];

  // Live preview of withdrawal commission on 10 000 FCFA
  const previewSettings: SystemSettings = useMemo(
    () => ({
      id: 'global',
      maintenanceMode: systemSettings?.maintenanceMode ?? false,
      defaultOtpProvider: systemSettings?.defaultOtpProvider || 'console_hmac',
      defaultPaymentProvider: systemSettings?.defaultPaymentProvider || 'bridgepay',
      autoApproveLowRiskWithdrawalLimit: systemSettings?.autoApproveLowRiskWithdrawalLimit ?? 500000,
      withdrawalsGloballyBlocked: systemSettings?.withdrawalsGloballyBlocked ?? false,
      globalWithdrawalBlockedMessage:
        systemSettings?.globalWithdrawalBlockedMessage || DEFAULT_GLOBAL_WITHDRAWAL_BLOCKED_MSG,
      minDepositAmount: Math.max(MIN_DEPOSIT_AMOUNT_FCFA, Number(minDepositAmount) || MIN_DEPOSIT_AMOUNT_FCFA),
      minWithdrawalAmount: Math.max(
        MIN_WITHDRAWAL_AMOUNT_FCFA,
        Number(minWithdrawalAmount) || MIN_WITHDRAWAL_AMOUNT_FCFA,
      ),
      withdrawalCommissionEnabled,
      globalWithdrawalFeePercent: Math.max(0, Math.min(100, Number(globalWithdrawalRate) || 0)),
      depositFeeEnabled,
      depositFeeMode,
      globalDepositFeePercent: Math.max(0, Math.min(100, Number(globalDepositPercent) || 0)),
      globalDepositFeeFixed: Math.max(0, Number(globalDepositFixed) || 0),
      depositProviderFeePercent: Math.max(0, Math.min(100, Number(providerDepositFeePercent) || 0)),
      depositMethodFees: methodFees,
      globalTransferFeePercent: systemSettings?.globalTransferFeePercent ?? 0,
      globalPaymentLinkFeePercent: systemSettings?.globalPaymentLinkFeePercent ?? 1.5,
      adminTreasuryUid: systemSettings?.adminTreasuryUid || adminProfile?.uid || '',
      updatedAt: new Date().toISOString(),
    }),
    [
      systemSettings,
      minDepositAmount,
      minWithdrawalAmount,
      withdrawalCommissionEnabled,
      globalWithdrawalRate,
      depositFeeEnabled,
      depositFeeMode,
      globalDepositPercent,
      globalDepositFixed,
      providerDepositFeePercent,
      methodFees,
      adminProfile?.uid,
    ],
  );

  const withdrawalPreview = useMemo(
    () => calculateWithdrawalBreakdown(10_000, null, previewSettings),
    [previewSettings],
  );
  const depositPreview = useMemo(
    () => calculateDepositBreakdown(10_000, 'mtn_momo', null, previewSettings, 0),
    [previewSettings],
  );

  const writeAuditLog = async (
    action: string,
    targetType: string,
    targetId: string,
    oldValue: string,
    newValue: string,
    reason: string,
  ) => {
    if (!adminProfile) return;
    const auditId = `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    await setDoc(doc(db, 'audit_logs', auditId), {
      id: auditId,
      actorId: adminProfile.uid,
      actorEmail: adminProfile.email,
      actorRole: 'SUPER_ADMIN',
      action,
      targetType,
      targetId,
      oldValue: oldValue.slice(0, 500),
      newValue: newValue.slice(0, 500),
      reason: reason.slice(0, 300),
      createdAt: new Date().toISOString(),
    });
  };

  const handleSaveWithdrawalCommission = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const rate = Number(globalWithdrawalRate);
    const minWdr = Number(minWithdrawalAmount);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
      setFeedback({ type: 'err', text: 'Le taux de commission retrait doit être compris entre 0 % et 100 %.' });
      return;
    }
    if (!Number.isFinite(minWdr) || minWdr < MIN_WITHDRAWAL_AMOUNT_FCFA) {
      setFeedback({
        type: 'err',
        text: `Le montant minimum de retrait ne peut pas être inférieur à ${MIN_WITHDRAWAL_AMOUNT_FCFA} FCFA.`,
      });
      return;
    }

    setSavingGlobal(true);
    try {
      const oldRate = resolveEffectiveWithdrawalCommissionPercent(systemSettings);
      const oldEnabled = systemSettings?.withdrawalCommissionEnabled ?? true;
      await setDoc(doc(db, 'system_settings', 'global'), {
        ...previewSettings,
        withdrawalCommissionEnabled,
        globalWithdrawalFeePercent: Math.round(rate * 100) / 100,
        minWithdrawalAmount: Math.round(minWdr),
        updatedAt: new Date().toISOString(),
      });
      await writeAuditLog(
        'ADMIN_UPDATE_WITHDRAWAL_COMMISSION',
        'SYSTEM_SETTINGS',
        'global',
        `enabled=${oldEnabled}, rate=${oldRate}%`,
        `enabled=${withdrawalCommissionEnabled}, rate=${rate}%, min=${minWdr} FCFA`,
        'Mise à jour de la commission globale BRIDGE sur les retraits',
      );
      setFeedback({
        type: 'ok',
        text: `Commission retrait mise à jour : ${withdrawalCommissionEnabled ? `${rate}%` : 'Désactivée (0%)'} · Minimum retrait ${minWdr} FCFA.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'system_settings/global');
    } finally {
      setSavingGlobal(false);
    }
  };

  const handleSaveDepositFees = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const depPct = Number(globalDepositPercent);
    const depFixed = Number(globalDepositFixed);
    const provPct = Number(providerDepositFeePercent);
    const minDep = Number(minDepositAmount);

    if (!Number.isFinite(depPct) || depPct < 0 || depPct > 100) {
      setFeedback({ type: 'err', text: 'Le pourcentage de frais dépôt BRIDGE doit être entre 0 % et 100 %.' });
      return;
    }
    if (!Number.isFinite(depFixed) || depFixed < 0) {
      setFeedback({ type: 'err', text: 'Le montant fixe de frais dépôt doit être positif ou nul.' });
      return;
    }
    if (!Number.isFinite(provPct) || provPct < 0 || provPct > 100) {
      setFeedback({ type: 'err', text: 'Le taux agrégateur doit être compris entre 0 % et 100 %.' });
      return;
    }
    if (!Number.isFinite(minDep) || minDep < MIN_DEPOSIT_AMOUNT_FCFA) {
      setFeedback({
        type: 'err',
        text: `Le montant minimum de dépôt ne peut pas être inférieur à ${MIN_DEPOSIT_AMOUNT_FCFA} FCFA.`,
      });
      return;
    }

    setSavingDeposit(true);
    try {
      const sanitizedMethods: DepositMethodFeeMap = {};
      for (const m of DEPOSIT_FEE_METHODS) {
        const cur = methodFees[m.id];
        if (!cur) continue;
        sanitizedMethods[m.id] = {
          enabled: Boolean(cur.enabled),
          mode: cur.mode === 'FIXED' ? 'FIXED' : 'PERCENT',
          percent: Math.max(0, Math.min(100, Number(cur.percent) || 0)),
          fixed: Math.max(0, Number(cur.fixed) || 0),
          providerFeePercent: Math.max(0, Math.min(100, Number(cur.providerFeePercent) || 0)),
        };
      }

      await setDoc(doc(db, 'system_settings', 'global'), {
        ...previewSettings,
        depositFeeEnabled,
        depositFeeMode,
        globalDepositFeePercent: Math.round(depPct * 100) / 100,
        globalDepositFeeFixed: Math.round(depFixed * 100) / 100,
        depositProviderFeePercent: Math.round(provPct * 100) / 100,
        depositMethodFees: sanitizedMethods,
        minDepositAmount: Math.round(minDep),
        updatedAt: new Date().toISOString(),
      });

      await writeAuditLog(
        'ADMIN_UPDATE_DEPOSIT_FEES',
        'SYSTEM_SETTINGS',
        'global',
        `enabled=${Boolean(systemSettings?.depositFeeEnabled)}, mode=${systemSettings?.depositFeeMode || 'PERCENT'}`,
        `enabled=${depositFeeEnabled}, mode=${depositFeeMode}, pct=${depPct}%, fixed=${depFixed}, min=${minDep}`,
        'Mise à jour des frais de dépôt BRIDGE et des règles par méthode',
      );
      setFeedback({
        type: 'ok',
        text: `Frais de dépôt enregistrés (${depositFeeEnabled ? (depositFeeMode === 'FIXED' ? `${depFixed} FCFA fixe` : `${depPct}%`) : 'Désactivés (0%)'}) · Minimum dépôt ${minDep} FCFA.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'system_settings/global');
    } finally {
      setSavingDeposit(false);
    }
  };

  const updateMethodField = (
    methodId: string,
    patch: Partial<DepositMethodFeeConfig>,
  ) => {
    setMethodFees((prev) => ({
      ...prev,
      [methodId]: {
        enabled: prev[methodId]?.enabled ?? false,
        mode: prev[methodId]?.mode ?? 'PERCENT',
        percent: prev[methodId]?.percent ?? 0,
        fixed: prev[methodId]?.fixed ?? 0,
        providerFeePercent: prev[methodId]?.providerFeePercent ?? (Number(providerDepositFeePercent) || 5),
        ...patch,
      },
    }));
  };

  // Load user's existing custom rule into editor when selected
  const selectedUser = useMemo(
    () => users.find((u) => u.uid === selectedUid) || null,
    [users, selectedUid],
  );

  const loadUserIntoEditor = (u: UserProfile) => {
    setSelectedUid(u.uid);
    if (u.customWithdrawalCommissionEnabled === false) {
      setUserWdrMode('EXEMPT');
      setUserWdrPercent('0');
    } else if (typeof u.customWithdrawalFeePercent === 'number') {
      setUserWdrMode('CUSTOM');
      setUserWdrPercent(String(u.customWithdrawalFeePercent));
    } else {
      setUserWdrMode('GLOBAL');
      setUserWdrPercent('');
    }

    if (u.customDepositFeeEnabled === false) {
      setUserDepMode('EXEMPT');
      setUserDepValue('0');
    } else if (u.customDepositFeeMode === 'FIXED' && typeof u.customDepositFeeFixed === 'number') {
      setUserDepMode('FIXED');
      setUserDepValue(String(u.customDepositFeeFixed));
    } else if (typeof u.customDepositFeePercent === 'number') {
      setUserDepMode('PERCENT');
      setUserDepValue(String(u.customDepositFeePercent));
    } else {
      setUserDepMode('GLOBAL');
      setUserDepValue('');
    }
  };

  const filteredUsersForSelect = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users.slice(0, 80);
    return users
      .filter((u) =>
        `${u.firstName} ${u.lastName} ${u.email} ${u.phone} ${u.payCode || ''}`
          .toLowerCase()
          .includes(q),
      )
      .slice(0, 80);
  }, [users, userSearch]);

  const usersWithOverrides = useMemo(
    () =>
      users.filter(
        (u) =>
          typeof u.customWithdrawalFeePercent === 'number' ||
          typeof u.customWithdrawalCommissionEnabled === 'boolean' ||
          typeof u.customDepositFeePercent === 'number' ||
          typeof u.customDepositFeeFixed === 'number' ||
          typeof u.customDepositFeeEnabled === 'boolean',
      ),
    [users],
  );

  const handleSaveUserRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser) return;
    setFeedback(null);

    const payload: Record<string, unknown> = {
      updatedAt: new Date().toISOString(),
    };

    if (userWdrMode === 'GLOBAL') {
      payload.customWithdrawalCommissionEnabled = deleteField();
      payload.customWithdrawalFeePercent = deleteField();
    } else if (userWdrMode === 'EXEMPT') {
      payload.customWithdrawalCommissionEnabled = false;
      payload.customWithdrawalFeePercent = 0;
    } else {
      const val = Number(userWdrPercent);
      if (!Number.isFinite(val) || val < 0 || val > 100) {
        setFeedback({ type: 'err', text: 'Taux personnalisé retrait invalide (0 à 100%).' });
        return;
      }
      payload.customWithdrawalCommissionEnabled = true;
      payload.customWithdrawalFeePercent = Math.round(val * 100) / 100;
    }

    if (userDepMode === 'GLOBAL') {
      payload.customDepositFeeEnabled = deleteField();
      payload.customDepositFeeMode = deleteField();
      payload.customDepositFeePercent = deleteField();
      payload.customDepositFeeFixed = deleteField();
    } else if (userDepMode === 'EXEMPT') {
      payload.customDepositFeeEnabled = false;
      payload.customDepositFeeMode = deleteField();
      payload.customDepositFeePercent = 0;
      payload.customDepositFeeFixed = 0;
    } else if (userDepMode === 'PERCENT') {
      const val = Number(userDepValue);
      if (!Number.isFinite(val) || val < 0 || val > 100) {
        setFeedback({ type: 'err', text: 'Taux personnalisé dépôt invalide (0 à 100%).' });
        return;
      }
      payload.customDepositFeeEnabled = true;
      payload.customDepositFeeMode = 'PERCENT';
      payload.customDepositFeePercent = Math.round(val * 100) / 100;
      payload.customDepositFeeFixed = deleteField();
    } else {
      const val = Number(userDepValue);
      if (!Number.isFinite(val) || val < 0) {
        setFeedback({ type: 'err', text: 'Montant fixe personnalisé dépôt invalide.' });
        return;
      }
      payload.customDepositFeeEnabled = true;
      payload.customDepositFeeMode = 'FIXED';
      payload.customDepositFeeFixed = Math.round(val * 100) / 100;
      payload.customDepositFeePercent = deleteField();
    }

    setSavingUser(true);
    try {
      await updateDoc(doc(db, 'users', selectedUser.uid), payload);
      await writeAuditLog(
        'ADMIN_UPDATE_USER_COMMISSION',
        'USER',
        selectedUser.uid,
        `wdr=${selectedUser.customWithdrawalFeePercent ?? 'global'}, dep=${selectedUser.customDepositFeePercent ?? selectedUser.customDepositFeeFixed ?? 'global'}`,
        `wdr=${userWdrMode}${userWdrMode === 'CUSTOM' ? `:${userWdrPercent}%` : ''}, dep=${userDepMode}${userDepMode === 'PERCENT' ? `:${userDepValue}%` : userDepMode === 'FIXED' ? `:${userDepValue}FCFA` : ''}`,
        `Tarification personnalisée appliquée à ${selectedUser.firstName} ${selectedUser.lastName}`,
      );
      setFeedback({
        type: 'ok',
        text: `Tarification personnalisée enregistrée pour ${selectedUser.firstName} ${selectedUser.lastName} sans impacter les autres utilisateurs.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${selectedUser.uid}`);
    } finally {
      setSavingUser(false);
    }
  };

  const handleResetUserRule = async (u: UserProfile) => {
    setSavingUser(true);
    setFeedback(null);
    try {
      await updateDoc(doc(db, 'users', u.uid), {
        customWithdrawalCommissionEnabled: deleteField(),
        customWithdrawalFeePercent: deleteField(),
        customDepositFeeEnabled: deleteField(),
        customDepositFeeMode: deleteField(),
        customDepositFeePercent: deleteField(),
        customDepositFeeFixed: deleteField(),
        updatedAt: new Date().toISOString(),
      });
      await writeAuditLog(
        'ADMIN_RESET_USER_COMMISSION',
        'USER',
        u.uid,
        'CUSTOM',
        'GLOBAL',
        `Réinitialisation des taux personnalisés vers le taux global pour ${u.firstName} ${u.lastName}`,
      );
      if (selectedUid === u.uid) {
        setUserWdrMode('GLOBAL');
        setUserWdrPercent('');
        setUserDepMode('GLOBAL');
        setUserDepValue('');
      }
      setFeedback({
        type: 'ok',
        text: `${u.firstName} ${u.lastName} utilise désormais les taux globaux par défaut.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${u.uid}`);
    } finally {
      setSavingUser(false);
    }
  };

  const filteredCommissionHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return commissionRecords.filter((tx) => {
      const isDepositFee =
        tx.bridgeFeeType === 'DEPOSIT_FEE' ||
        (tx.method || '').toLowerCase().includes('dépôt');
      if (historyTab === 'WITHDRAWAL' && isDepositFee) return false;
      if (historyTab === 'DEPOSIT' && !isDepositFee) return false;
      if (!q) return true;
      return `${tx.reference} ${tx.senderName} ${tx.method} ${tx.commissionSource || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [commissionRecords, historyTab, historySearch]);

  const commissionAuditLogs = useMemo(
    () =>
      auditLogs
        .filter(
          (log) =>
            log.action.includes('COMMISSION') ||
            log.action.includes('FEE') ||
            log.action.includes('TREASURY_WITHDRAWAL'),
        )
        .slice(0, 12),
    [auditLogs],
  );

  return (
    <div className="space-y-6">
      <AdminPageHeader
        icon={Percent}
        title="Gestion des Commissions & Frais BRIDGE"
        subtitle="Taux globaux de retrait (7% par défaut), frais de dépôt configurables, règles personnalisées par utilisateur et revenus plateforme"
        actions={
          <button
            type="button"
            onClick={() => onNavigate?.('/admin/finances/withdraw')}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-full shadow-[0_8px_20px_rgba(5,150,105,0.24)] transition-colors cursor-pointer"
          >
            <ArrowUpRight className="w-4 h-4" />
            <span>Retirer les revenus ({formatMoney(treasuryAvail, treasuryCurrency)})</span>
          </button>
        }
      />

      {feedback && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-semibold ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800/70 text-red-900 dark:text-red-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <AdminKpiStrip items={kpis} />

      {/* Section 1 & 2: Withdrawal Commission + Deposit Fees */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Global Withdrawal Commission */}
        <div className="xl:col-span-5">
          <AdminPanelCard
            title="1. Commission BRIDGE sur les retraits"
            subtitle="Prélevée automatiquement lors des retraits clients et créditée sur le portefeuille revenus administrateur"
          >
            <form onSubmit={handleSaveWithdrawalCommission} className="space-y-4">
              <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] border border-[#E2E9F5] dark:border-[#1B2F52] cursor-pointer">
                <div>
                  <span className="text-xs font-bold text-[#061224] dark:text-slate-100 block">
                    Activer la commission sur les retraits
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Si désactivée, la commission globale passe à 0 % (sauf taux personnalisé)
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={withdrawalCommissionEnabled}
                  onChange={(e) => setWithdrawalCommissionEnabled(e.target.checked)}
                  className="w-4 h-4 accent-[#1565FF]"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Taux global retrait (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={100}
                    disabled={!withdrawalCommissionEnabled}
                    value={globalWithdrawalRate}
                    onChange={(e) => setGlobalWithdrawalRate(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 rounded-xl disabled:opacity-50"
                  />
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Défaut BRIDGE : {DEFAULT_WITHDRAWAL_COMMISSION_PERCENT} %
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Minimum retrait (FCFA)
                  </label>
                  <input
                    type="number"
                    step="1"
                    min={MIN_WITHDRAWAL_AMOUNT_FCFA}
                    value={minWithdrawalAmount}
                    onChange={(e) => setMinWithdrawalAmount(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#1E3354] bg-white dark:bg-slate-950 night:bg-[#050C1B] text-[#061224] dark:text-slate-100 rounded-xl"
                  />
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Plancher obligatoire : ≥ 500 FCFA
                  </p>
                </div>
              </div>

              {/* Transparent Live Example */}
              <div className="rounded-xl border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 p-3.5 space-y-1.5 text-xs">
                <p className="font-bold text-[#061224] dark:text-slate-100 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#1565FF]" />
                  <span>Simulation en direct sur 10 000 FCFA</span>
                </p>
                <div className="flex justify-between text-slate-600 dark:text-slate-300">
                  <span>Montant demandé par l’utilisateur</span>
                  <span className="font-mono font-semibold tabular-nums">10 000 XAF</span>
                </div>
                <div className="flex justify-between text-[#1565FF] dark:text-blue-400 font-semibold">
                  <span>Commission BRIDGE ({withdrawalPreview.feePercent}%) → Revenus Admin</span>
                  <span className="font-mono tabular-nums">
                    +{formatMoney(withdrawalPreview.bridgeCommission, 'XAF')}
                  </span>
                </div>
                <div className="flex justify-between font-bold text-[#061224] dark:text-white pt-1.5 border-t border-blue-200/70 dark:border-blue-900/60">
                  <span>Montant net envoyé au bénéficiaire</span>
                  <span className="font-mono tabular-nums">
                    {formatMoney(withdrawalPreview.netPayout, 'XAF')}
                  </span>
                </div>
              </div>

              <button
                type="submit"
                disabled={savingGlobal}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-bold bg-[#1565FF] hover:bg-[#0D4FD6] disabled:opacity-60 text-white rounded-xl transition-colors cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>{savingGlobal ? 'Enregistrement...' : 'Enregistrer la commission retrait'}</span>
              </button>
            </form>
          </AdminPanelCard>
        </div>

        {/* Global & Per-Method Deposit Fees */}
        <div className="xl:col-span-7">
          <AdminPanelCard
            title="2. Frais de dépôt & d’entrée d’argent (Optionnels)"
            subtitle="Sépare strictement les frais BRIDGE des frais agrégateur pour éviter toute double facturation"
          >
            <form onSubmit={handleSaveDepositFees} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] border border-[#E2E9F5] dark:border-[#1B2F52] cursor-pointer">
                  <div>
                    <span className="text-xs font-bold text-[#061224] dark:text-slate-100 block">
                      Activer les frais BRIDGE sur dépôts
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Désactivé par défaut (0 FCFA prélevé au client)
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={depositFeeEnabled}
                    onChange={(e) => setDepositFeeEnabled(e.target.checked)}
                    className="w-4 h-4 accent-[#1565FF]"
                  />
                </label>

                <div className="p-3 rounded-xl bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] border border-[#E2E9F5] dark:border-[#1B2F52]">
                  <span className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                    Mode de calcul global BRIDGE
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setDepositFeeMode('PERCENT')}
                      className={`py-1.5 text-xs font-bold rounded-lg cursor-pointer ${
                        depositFeeMode === 'PERCENT'
                          ? 'bg-[#1565FF] text-white'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      Pourcentage (%)
                    </button>
                    <button
                      type="button"
                      onClick={() => setDepositFeeMode('FIXED')}
                      className={`py-1.5 text-xs font-bold rounded-lg cursor-pointer ${
                        depositFeeMode === 'FIXED'
                          ? 'bg-[#1565FF] text-white'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      Montant fixe (FCFA)
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {depositFeeMode === 'FIXED' ? 'Frais BRIDGE fixe (FCFA)' : 'Frais BRIDGE global (%)'}
                  </label>
                  {depositFeeMode === 'FIXED' ? (
                    <input
                      type="number"
                      step="1"
                      min={0}
                      disabled={!depositFeeEnabled}
                      value={globalDepositFixed}
                      onChange={(e) => setGlobalDepositFixed(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[#061224] dark:text-slate-100 rounded-xl disabled:opacity-50"
                    />
                  ) : (
                    <input
                      type="number"
                      step="0.1"
                      min={0}
                      max={100}
                      disabled={!depositFeeEnabled}
                      value={globalDepositPercent}
                      onChange={(e) => setGlobalDepositPercent(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[#061224] dark:text-slate-100 rounded-xl disabled:opacity-50"
                    />
                  )}
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Frais Agrégateur (info %)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={100}
                    value={providerDepositFeePercent}
                    onChange={(e) => setProviderDepositFeePercent(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[#061224] dark:text-slate-100 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Minimum dépôt (FCFA)
                  </label>
                  <input
                    type="number"
                    step="1"
                    min={MIN_DEPOSIT_AMOUNT_FCFA}
                    value={minDepositAmount}
                    onChange={(e) => setMinDepositAmount(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[#061224] dark:text-slate-100 rounded-xl"
                  />
                </div>
              </div>

              {/* Per-method fee table */}
              <div className="rounded-xl border border-[#E2E9F5] dark:border-[#1B2F52] overflow-hidden">
                <div className="px-3.5 py-2.5 bg-[#F4F7FB] dark:bg-[#091426] night:bg-[#050C1B] border-b border-[#E2E9F5] dark:border-[#1B2F52] flex items-center justify-between">
                  <span className="text-xs font-bold text-[#061224] dark:text-slate-100 flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5 text-[#1565FF]" />
                    <span>Règles par méthode de dépôt / fournisseur</span>
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Frais agrégateur isolés (aucune double facturation)
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50/70 dark:bg-slate-900/50 text-[11px] text-slate-500 dark:text-slate-400 border-b border-[#E2E9F5] dark:border-[#1B2F52]">
                      <tr>
                        <th className="px-3 py-2">Méthode</th>
                        <th className="px-3 py-2">Actif</th>
                        <th className="px-3 py-2">Mode</th>
                        <th className="px-3 py-2">Frais BRIDGE</th>
                        <th className="px-3 py-2">Agrégateur (%)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52]">
                      {DEPOSIT_FEE_METHODS.map((m) => {
                        const row = methodFees[m.id] || {
                          enabled: false,
                          mode: 'PERCENT' as const,
                          percent: 0,
                          fixed: 0,
                          providerFeePercent: Number(providerDepositFeePercent) || 5,
                        };
                        return (
                          <tr key={m.id}>
                            <td className="px-3 py-2 font-semibold text-[#061224] dark:text-slate-100 whitespace-nowrap">
                              {m.label}
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="checkbox"
                                checked={Boolean(row.enabled)}
                                onChange={(e) =>
                                  updateMethodField(m.id, { enabled: e.target.checked })
                                }
                                className="w-3.5 h-3.5 accent-[#1565FF]"
                              />
                            </td>
                            <td className="px-3 py-2">
                              <select
                                value={row.mode}
                                disabled={!row.enabled}
                                onChange={(e) =>
                                  updateMethodField(m.id, {
                                    mode: e.target.value === 'FIXED' ? 'FIXED' : 'PERCENT',
                                  })
                                }
                                className="px-2 py-1 text-[11px] border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg disabled:opacity-45"
                              >
                                <option value="PERCENT">%</option>
                                <option value="FIXED">FCFA fixe</option>
                              </select>
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="number"
                                step={row.mode === 'FIXED' ? '1' : '0.1'}
                                min={0}
                                max={row.mode === 'FIXED' ? undefined : 100}
                                disabled={!row.enabled}
                                value={row.mode === 'FIXED' ? row.fixed : row.percent}
                                onChange={(e) =>
                                  updateMethodField(
                                    m.id,
                                    row.mode === 'FIXED'
                                      ? { fixed: Number(e.target.value) || 0 }
                                      : { percent: Number(e.target.value) || 0 },
                                  )
                                }
                                className="w-24 px-2 py-1 text-xs font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg disabled:opacity-45"
                              />
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="number"
                                step="0.1"
                                min={0}
                                max={100}
                                value={row.providerFeePercent ?? 5}
                                onChange={(e) =>
                                  updateMethodField(m.id, {
                                    providerFeePercent: Number(e.target.value) || 0,
                                  })
                                }
                                className="w-20 px-2 py-1 text-xs font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  Exemple 10 000 XAF (MTN MoMo) → Frais BRIDGE :{' '}
                  <strong className="text-[#061224] dark:text-slate-100">
                    {formatMoney(depositPreview.bridgeFee, 'XAF')}
                  </strong>{' '}
                  · Net crédité :{' '}
                  <strong className="text-emerald-700 dark:text-emerald-400">
                    {formatMoney(depositPreview.netCreditedToWallet, 'XAF')}
                  </strong>{' '}
                  · Agrégateur (séparé) : {formatMoney(depositPreview.providerFee, 'XAF')}
                </span>
                <button
                  type="submit"
                  disabled={savingDeposit}
                  className="inline-flex items-center gap-2 py-2.5 px-5 text-xs font-bold bg-[#061224] dark:bg-[#1565FF] hover:bg-[#1565FF] dark:hover:bg-blue-500 disabled:opacity-60 text-white rounded-xl transition-colors cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>{savingDeposit ? 'Enregistrement...' : 'Enregistrer les frais de dépôt'}</span>
                </button>
              </div>
            </form>
          </AdminPanelCard>
        </div>
      </div>

      {/* Section 3: Per-User Custom Commission Rules */}
      <AdminPanelCard
        title="3. Taux personnalisés par utilisateur (Prioritaire sur le taux global)"
        subtitle="Définissez un taux spécifique ou une exonération (0 %) pour un client précis sans affecter les autres comptes"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Rechercher un client par nom, e-mail, téléphone..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-xl"
              />
            </div>

            <div className="max-h-64 overflow-y-auto divide-y divide-[#E2E9F5] dark:divide-[#1B2F52] rounded-xl border border-[#E2E9F5] dark:border-[#1B2F52]">
              {filteredUsersForSelect.map((u) => {
                const isSelected = u.uid === selectedUid;
                const hasCustom =
                  typeof u.customWithdrawalFeePercent === 'number' ||
                  typeof u.customWithdrawalCommissionEnabled === 'boolean' ||
                  typeof u.customDepositFeePercent === 'number' ||
                  typeof u.customDepositFeeFixed === 'number' ||
                  typeof u.customDepositFeeEnabled === 'boolean';
                return (
                  <button
                    key={u.uid}
                    type="button"
                    onClick={() => loadUserIntoEditor(u)}
                    className={`w-full px-3 py-2.5 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#1565FF]/10 dark:bg-[#1565FF]/20'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#061224] dark:text-slate-100 truncate">
                        {u.firstName} {u.lastName}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {u.email}
                      </p>
                    </div>
                    {hasCustom && (
                      <span className="shrink-0 text-[10px] font-bold text-[#1565FF] dark:text-blue-400">
                        Personnalisé
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-7">
            {!selectedUser ? (
              <div className="h-full min-h-[220px] flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center">
                <UserCheck className="w-7 h-7 text-slate-400 mb-2" />
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Sélectionnez un utilisateur à gauche pour configurer ses taux personnalisés.
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  Priorité appliquée automatiquement : Taux personnalisé utilisateur &gt; Règle par méthode &gt; Taux global.
                </p>
              </div>
            ) : (
              <form
                onSubmit={handleSaveUserRule}
                className="rounded-xl border border-[#E2E9F5] dark:border-[#1B2F52] p-4 space-y-4 bg-[#F8FAFD] dark:bg-[#091426]/60"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E2E9F5] dark:border-[#1B2F52]">
                  <div>
                    <p className="text-sm font-bold text-[#061224] dark:text-slate-100">
                      {selectedUser.firstName} {selectedUser.lastName}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {selectedUser.email} · {selectedUser.phone}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={savingUser}
                    onClick={() => handleResetUserRule(selectedUser)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Rétablir le global</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="block text-xs font-bold text-[#061224] dark:text-slate-100">
                      Commission retrait pour ce client
                    </label>
                    <select
                      value={userWdrMode}
                      onChange={(e) => setUserWdrMode(e.target.value as UserWdrRuleMode)}
                      className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-xl"
                    >
                      <option value="GLOBAL">
                        Hériter du taux global ({withdrawalCommissionEnabled ? `${globalWithdrawalRate}%` : 'Désactivé'})
                      </option>
                      <option value="CUSTOM">Taux personnalisé (%)</option>
                      <option value="EXEMPT">Exonéré / Désactivé (0%)</option>
                    </select>
                    {userWdrMode === 'CUSTOM' && (
                      <input
                        type="number"
                        step="0.1"
                        min={0}
                        max={100}
                        required
                        value={userWdrPercent}
                        onChange={(e) => setUserWdrPercent(e.target.value)}
                        placeholder="Ex : 3.5"
                        className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-xl"
                      />
                    )}
                  </div>

                  <div className="space-y-2">
                    <label className="block text-xs font-bold text-[#061224] dark:text-slate-100">
                      Frais BRIDGE dépôt pour ce client
                    </label>
                    <select
                      value={userDepMode}
                      onChange={(e) => setUserDepMode(e.target.value as UserDepRuleMode)}
                      className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-xl"
                    >
                      <option value="GLOBAL">Hériter de la règle globale / méthode</option>
                      <option value="PERCENT">Pourcentage personnalisé (%)</option>
                      <option value="FIXED">Montant fixe personnalisé (FCFA)</option>
                      <option value="EXEMPT">Exonéré / Désactivé (0 FCFA)</option>
                    </select>
                    {(userDepMode === 'PERCENT' || userDepMode === 'FIXED') && (
                      <input
                        type="number"
                        step={userDepMode === 'FIXED' ? '1' : '0.1'}
                        min={0}
                        max={userDepMode === 'PERCENT' ? 100 : undefined}
                        required
                        value={userDepValue}
                        onChange={(e) => setUserDepValue(e.target.value)}
                        placeholder={userDepMode === 'FIXED' ? 'Ex : 250' : 'Ex : 1.5'}
                        className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-xl"
                      />
                    )}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={savingUser}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold bg-[#1565FF] hover:bg-[#0D4FD6] disabled:opacity-60 text-white rounded-xl cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>{savingUser ? 'Enregistrement...' : 'Appliquer à cet utilisateur'}</span>
                </button>
              </form>
            )}
          </div>
        </div>

        {/* Active Per-User Overrides Table */}
        {usersWithOverrides.length > 0 && (
          <div className="mt-5 pt-4 border-t border-[#E2E9F5] dark:border-[#1B2F52]">
            <p className="text-xs font-bold text-[#061224] dark:text-slate-100 mb-2.5">
              Utilisateurs avec tarification personnalisée active ({usersWithOverrides.length})
            </p>
            <div className="overflow-x-auto rounded-xl border border-[#E2E9F5] dark:border-[#1B2F52]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F4F7FB] dark:bg-[#091426] text-[11px] text-slate-500 dark:text-slate-400 border-b border-[#E2E9F5] dark:border-[#1B2F52]">
                  <tr>
                    <th className="px-3.5 py-2.5">Utilisateur</th>
                    <th className="px-3.5 py-2.5">Commission Retrait</th>
                    <th className="px-3.5 py-2.5">Frais Dépôt BRIDGE</th>
                    <th className="px-3.5 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52]">
                  {usersWithOverrides.map((u) => (
                    <tr key={u.uid}>
                      <td className="px-3.5 py-2.5">
                        <p className="font-semibold text-[#061224] dark:text-slate-100">
                          {u.firstName} {u.lastName}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">{u.email}</p>
                      </td>
                      <td className="px-3.5 py-2.5 font-mono tabular-nums font-semibold">
                        {u.customWithdrawalCommissionEnabled === false
                          ? '0 % (Exonéré)'
                          : typeof u.customWithdrawalFeePercent === 'number'
                            ? `${u.customWithdrawalFeePercent} %`
                            : 'Global'}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono tabular-nums font-semibold">
                        {u.customDepositFeeEnabled === false
                          ? '0 FCFA (Exonéré)'
                          : u.customDepositFeeMode === 'FIXED' && typeof u.customDepositFeeFixed === 'number'
                            ? `${u.customDepositFeeFixed} FCFA fixe`
                            : typeof u.customDepositFeePercent === 'number'
                              ? `${u.customDepositFeePercent} %`
                              : 'Global'}
                      </td>
                      <td className="px-3.5 py-2.5 text-right space-x-2">
                        <button
                          type="button"
                          onClick={() => loadUserIntoEditor(u)}
                          className="text-[#1565FF] dark:text-blue-400 font-semibold hover:underline cursor-pointer"
                        >
                          Modifier
                        </button>
                        <button
                          type="button"
                          onClick={() => handleResetUserRule(u)}
                          className="text-slate-500 hover:text-red-600 font-semibold cursor-pointer"
                        >
                          Réinitialiser
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </AdminPanelCard>

      {/* Section 4: Commission History & Audit Logs */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-8">
          <AdminPanelCard
            title={`Historique des commissions BRIDGE (${filteredCommissionHistory.length})`}
            subtitle="Traçabilité complète des commissions de retrait et frais de dépôt encaissés sur le compte administrateur"
            noPadding
          >
            <div className="px-4 py-3 border-b border-[#E2E9F5] dark:border-[#1B2F52] flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex bg-[#F4F7FB] dark:bg-[#091426] p-1 rounded-xl border border-slate-200/70 dark:border-slate-800">
                {(
                  [
                    { id: 'ALL', label: 'Toutes' },
                    { id: 'WITHDRAWAL', label: 'Commissions Retraits' },
                    { id: 'DEPOSIT', label: 'Frais Dépôts' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setHistoryTab(t.id)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                      historyTab === t.id
                        ? 'bg-white dark:bg-[#132544] text-[#1565FF] dark:text-blue-400 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Filtrer par référence ou client..."
                className="px-3 py-1.5 text-xs border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-xl w-56"
              />
            </div>

            {filteredCommissionHistory.length === 0 ? (
              <AdminEmptyState
                icon={Coins}
                message="Aucune commission encaissée pour ce filtre pour le moment."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F4F7FB] dark:bg-[#091426] border-b border-[#E2E9F5] dark:border-[#1B2F52] text-[11px] text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">Référence</th>
                      <th className="px-4 py-2.5">Type</th>
                      <th className="px-4 py-2.5">Client</th>
                      <th className="px-4 py-2.5">Règle / Taux</th>
                      <th className="px-4 py-2.5 text-right">Commission créditée</th>
                      <th className="px-4 py-2.5">Statut</th>
                      <th className="px-4 py-2.5">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52]">
                    {filteredCommissionHistory.slice(0, 50).map((tx) => (
                      <tr key={tx.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-2.5 font-mono font-bold text-[#061224] dark:text-slate-100">
                          {tx.reference}
                        </td>
                        <td className="px-4 py-2.5 font-medium text-slate-700 dark:text-slate-300">
                          {tx.bridgeFeeType === 'DEPOSIT_FEE'
                            ? 'Frais Dépôt BRIDGE'
                            : 'Commission Retrait BRIDGE'}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                          {tx.senderName}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {typeof tx.commissionRate === 'number' ? `${tx.commissionRate}%` : '—'}
                          {tx.commissionSource ? ` · ${tx.commissionSource}` : ''}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                          +{formatMoney(tx.amount, tx.currency)}
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusText status={tx.status} />
                        </td>
                        <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                          {new Date(tx.createdAt).toLocaleString('fr-FR')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </AdminPanelCard>
        </div>

        <div className="xl:col-span-4">
          <AdminPanelCard
            title="Journal d’audit tarification"
            subtitle="Modifications récentes des taux et retraits de revenus"
          >
            {commissionAuditLogs.length === 0 ? (
              <AdminEmptyState
                icon={History}
                message="Aucune modification de commission enregistrée."
              />
            ) : (
              <div className="divide-y divide-[#E2E9F5] dark:divide-[#1B2F52]">
                {commissionAuditLogs.map((log) => (
                  <div key={log.id} className="py-2.5 first:pt-0 last:pb-0 space-y-0.5 text-xs">
                    <p className="font-bold text-[#061224] dark:text-slate-100 font-mono text-[11px]">
                      {log.action}
                    </p>
                    <p className="text-slate-600 dark:text-slate-300 text-[11px]">
                      {log.reason || log.newValue}
                    </p>
                    <p className="text-[10px] text-slate-400 tabular-nums">
                      {log.actorEmail} · {new Date(log.createdAt).toLocaleString('fr-FR')}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </AdminPanelCard>
        </div>
      </div>
    </div>
  );
};
