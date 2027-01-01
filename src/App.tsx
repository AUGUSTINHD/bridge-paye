import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { collection, doc, limit, onSnapshot, query, where } from 'firebase/firestore';
import { ShieldAlert, ArrowLeft } from 'lucide-react';
import { authFetch, db } from './lib/firebase.ts';
import { finalizeWithdrawalSuccess, releaseFailedWithdrawal } from './lib/ledger.ts';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { ThemeProvider } from './context/ThemeContext.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { OfflineIndicator } from './components/PWAInstallButton.tsx';
import { PageTransition } from './components/FintechMotion.tsx';
import { PublicLayout } from './components/PublicLayout.tsx';
import { AppShell } from './components/AppShell.tsx';
import { AdminShell } from './components/AdminShell.tsx';
import { HomePage } from './pages/public/HomePage.tsx';
import { MarketingPages } from './pages/public/MarketingPages.tsx';
import { AuthPages } from './pages/public/AuthPages.tsx';
import { PublicPaymentPage } from './pages/public/PublicPaymentPage.tsx';
import { UserDashboardPage } from './pages/user/UserDashboardPage.tsx';
import { WalletPage } from './pages/user/WalletPage.tsx';
import { DepositPage } from './pages/user/DepositPage.tsx';
import { SendMoneyPage } from './pages/user/SendMoneyPage.tsx';
import { WithdrawPage } from './pages/user/WithdrawPage.tsx';
import { ReceiveMoneyPage } from './pages/user/ReceiveMoneyPage.tsx';
import { PaymentLinksPage } from './pages/user/PaymentLinksPage.tsx';
import { BeneficiariesPage } from './pages/user/BeneficiariesPage.tsx';
import { DebtsPage } from './pages/user/DebtsPage.tsx';
import { TransactionsPage } from './pages/user/TransactionsPage.tsx';
import { UserStatsPage } from './pages/user/UserStatsPage.tsx';
import { KycPage } from './pages/user/KycPage.tsx';
import { NotificationsPage } from './pages/user/NotificationsPage.tsx';
import { SupportPage } from './pages/user/SupportPage.tsx';
import { ProfilePage } from './pages/user/ProfilePage.tsx';
import { SecurityPage } from './pages/user/SecurityPage.tsx';
import { UserSettingsPage } from './pages/user/UserSettingsPage.tsx';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage.tsx';
import { AdminUsersPage } from './pages/admin/AdminUsersPage.tsx';
import { AdminTransactionsPage } from './pages/admin/AdminTransactionsPage.tsx';
import { AdminFinancesPage } from './pages/admin/AdminFinancesPage.tsx';
import { AdminCommissionsPage } from './pages/admin/AdminCommissionsPage.tsx';
import { AdminDebtsPage } from './pages/admin/AdminDebtsPage.tsx';
import { AdminKycPage } from './pages/admin/AdminKycPage.tsx';
import { AdminPaymentLinksPage } from './pages/admin/AdminPaymentLinksPage.tsx';
import { AdminCountriesPage } from './pages/admin/AdminCountriesPage.tsx';
import { AdminCorridorsPage } from './pages/admin/AdminCorridorsPage.tsx';
import { AdminProvidersPage } from './pages/admin/AdminProvidersPage.tsx';
import { AdminWebhooksPage } from './pages/admin/AdminWebhooksPage.tsx';
import { AdminSecurityCenterPage } from './pages/admin/AdminSecurityCenterPage.tsx';
import { AdminSupportPage } from './pages/admin/AdminSupportPage.tsx';
import { AdminRolesPage } from './pages/admin/AdminRolesPage.tsx';
import { AdminAuditLogsPage } from './pages/admin/AdminAuditLogsPage.tsx';
import { AdminSettingsPage } from './pages/admin/AdminSettingsPage.tsx';
import type {
  AdminMember,
  AppNotification,
  AuditLog,
  Beneficiary,
  CorridorConfig,
  CountryConfig,
  DebtRecord,
  KycSubmission,
  LedgerEntry,
  PaymentLink,
  PaymentLinkPayment,
  RiskAlert,
  SupportTicket,
  SystemSettings,
  TransactionRecord,
  UserProfile,
  UserSession,
  Wallet,
} from './types/brige.ts';

function sortByDateDesc<T extends { createdAt?: string; lastActiveAt?: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const da = a.createdAt || a.lastActiveAt || '';
    const dbDate = b.createdAt || b.lastActiveAt || '';
    return dbDate.localeCompare(da);
  });
}

const BrigeRouter: React.FC = () => {
  const { authReady, firebaseUser, profile, wallet, isAdmin, logoutUser } = useAuth();
  const [currentPath, setCurrentPath] = useState<string>(
    () => window.location.pathname || '/',
  );

  // Shared public catalog
  const [countries, setCountries] = useState<CountryConfig[]>([]);
  const [corridors, setCorridors] = useState<CorridorConfig[]>([]);

  // User-scoped live state
  const [userTransactions, setUserTransactions] = useState<TransactionRecord[]>([]);
  const [userLedger, setUserLedger] = useState<LedgerEntry[]>([]);
  const [userBeneficiaries, setUserBeneficiaries] = useState<Beneficiary[]>([]);
  const [userPaymentLinks, setUserPaymentLinks] = useState<PaymentLink[]>([]);
  const [userLinkPayments, setUserLinkPayments] = useState<PaymentLinkPayment[]>([]);
  const [userDebts, setUserDebts] = useState<DebtRecord[]>([]);
  const [userKyc, setUserKyc] = useState<KycSubmission[]>([]);
  const [userNotifications, setUserNotifications] = useState<AppNotification[]>([]);
  const [userTickets, setUserTickets] = useState<SupportTicket[]>([]);
  const [userSessions, setUserSessions] = useState<UserSession[]>([]);

  // Admin-scoped live state
  const [adminUsers, setAdminUsers] = useState<UserProfile[]>([]);
  const [adminWallets, setAdminWallets] = useState<Wallet[]>([]);
  const [adminTransactions, setAdminTransactions] = useState<TransactionRecord[]>([]);
  const [adminLedger, setAdminLedger] = useState<LedgerEntry[]>([]);
  const [adminDebts, setAdminDebts] = useState<DebtRecord[]>([]);
  const [adminKyc, setAdminKyc] = useState<KycSubmission[]>([]);
  const [adminPaymentLinks, setAdminPaymentLinks] = useState<PaymentLink[]>([]);
  const [adminAlerts, setAdminAlerts] = useState<RiskAlert[]>([]);
  const [adminTickets, setAdminTickets] = useState<SupportTicket[]>([]);
  const [adminMembers, setAdminMembers] = useState<AdminMember[]>([]);
  const [adminLogs, setAdminLogs] = useState<AuditLog[]>([]);
  const [systemSettings, setSystemSettings] = useState<SystemSettings | null>(null);

  const navigate = useCallback((nextPath: string) => {
    const cleanPath = nextPath.startsWith('/') ? nextPath : `/${nextPath}`;
    const pathname = cleanPath.split('?')[0] || '/';
    const currentFull = `${window.location.pathname}${window.location.search}`;
    if (currentFull !== cleanPath) {
      window.history.pushState({}, '', cleanPath);
    }
    setCurrentPath(pathname);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const onPop = () => {
      setCurrentPath(window.location.pathname || '/');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [currentPath]);

  // Public countries & corridors catalog
  useEffect(() => {
    const unsubCountries = onSnapshot(
      query(collection(db, 'countries'), limit(50)),
      (snap) => setCountries(snap.docs.map((d) => d.data() as CountryConfig)),
      (err) => console.warn('Countries snapshot:', err.message),
    );
    const unsubCorridors = onSnapshot(
      query(collection(db, 'corridors'), limit(50)),
      (snap) => setCorridors(snap.docs.map((d) => d.data() as CorridorConfig)),
      (err) => console.warn('Corridors snapshot:', err.message),
    );
    return () => {
      unsubCountries();
      unsubCorridors();
    };
  }, []);

  // Signed-in user private listeners
  useEffect(() => {
    if (!authReady || !firebaseUser?.uid) {
      setUserTransactions([]);
      setUserLedger([]);
      setUserBeneficiaries([]);
      setUserPaymentLinks([]);
      setUserLinkPayments([]);
      setUserDebts([]);
      setUserKyc([]);
      setUserNotifications([]);
      setUserTickets([]);
      setUserSessions([]);
      return;
    }

    const uid = firebaseUser.uid;
    const onErr = (label: string) => (err: Error) => console.warn(`${label} listener:`, err.message);

    const unsubs = [
      onSnapshot(
        query(collection(db, 'transactions'), where('userId', '==', uid), limit(100)),
        (snap) => setUserTransactions(sortByDateDesc(snap.docs.map((d) => d.data() as TransactionRecord))),
        onErr('transactions'),
      ),
      onSnapshot(
        query(collection(db, 'ledger_entries'), where('userId', '==', uid), limit(100)),
        (snap) => setUserLedger(sortByDateDesc(snap.docs.map((d) => d.data() as LedgerEntry))),
        onErr('ledger_entries'),
      ),
      onSnapshot(
        query(collection(db, 'beneficiaries'), where('userId', '==', uid), limit(100)),
        (snap) => setUserBeneficiaries(sortByDateDesc(snap.docs.map((d) => d.data() as Beneficiary))),
        onErr('beneficiaries'),
      ),
      onSnapshot(
        query(collection(db, 'payment_links'), where('userId', '==', uid), limit(100)),
        (snap) => setUserPaymentLinks(sortByDateDesc(snap.docs.map((d) => d.data() as PaymentLink))),
        onErr('payment_links'),
      ),
      onSnapshot(
        query(collection(db, 'payment_link_payments'), where('sellerId', '==', uid), limit(100)),
        (snap) => setUserLinkPayments(sortByDateDesc(snap.docs.map((d) => d.data() as PaymentLinkPayment))),
        onErr('payment_link_payments'),
      ),
      onSnapshot(
        query(collection(db, 'debts'), where('userId', '==', uid), limit(100)),
        (snap) => setUserDebts(sortByDateDesc(snap.docs.map((d) => d.data() as DebtRecord))),
        onErr('debts'),
      ),
      onSnapshot(
        query(collection(db, 'kyc_submissions'), where('userId', '==', uid), limit(50)),
        (snap) => setUserKyc(sortByDateDesc(snap.docs.map((d) => d.data() as KycSubmission))),
        onErr('kyc_submissions'),
      ),
      onSnapshot(
        query(collection(db, 'notifications'), where('userId', '==', uid), limit(50)),
        (snap) => setUserNotifications(sortByDateDesc(snap.docs.map((d) => d.data() as AppNotification))),
        onErr('notifications'),
      ),
      onSnapshot(
        query(collection(db, 'support_tickets'), where('userId', '==', uid), limit(50)),
        (snap) => setUserTickets(sortByDateDesc(snap.docs.map((d) => d.data() as SupportTicket))),
        onErr('support_tickets'),
      ),
      onSnapshot(
        query(collection(db, 'user_sessions'), where('userId', '==', uid), limit(25)),
        (snap) => setUserSessions(sortByDateDesc(snap.docs.map((d) => d.data() as UserSession))),
        onErr('user_sessions'),
      ),
    ];

    return () => unsubs.forEach((u) => u());
  }, [authReady, firebaseUser?.uid]);

  // Admin-only platform listeners
  useEffect(() => {
    if (!authReady || !isAdmin || !firebaseUser?.emailVerified) {
      setAdminUsers([]);
      setAdminWallets([]);
      setAdminTransactions([]);
      setAdminLedger([]);
      setAdminDebts([]);
      setAdminKyc([]);
      setAdminPaymentLinks([]);
      setAdminAlerts([]);
      setAdminTickets([]);
      setAdminMembers([]);
      setAdminLogs([]);
      return;
    }

    const onErr = (label: string) => (err: Error) => console.warn(`Admin ${label} listener:`, err.message);

    const unsubs = [
      onSnapshot(
        query(collection(db, 'users'), limit(100)),
        (snap) => setAdminUsers(sortByDateDesc(snap.docs.map((d) => d.data() as UserProfile))),
        onErr('users'),
      ),
      onSnapshot(
        query(collection(db, 'wallets'), limit(100)),
        (snap) => setAdminWallets(snap.docs.map((d) => d.data() as Wallet)),
        onErr('wallets'),
      ),
      onSnapshot(
        query(collection(db, 'transactions'), limit(100)),
        (snap) => setAdminTransactions(sortByDateDesc(snap.docs.map((d) => d.data() as TransactionRecord))),
        onErr('transactions'),
      ),
      onSnapshot(
        query(collection(db, 'ledger_entries'), limit(100)),
        (snap) => setAdminLedger(sortByDateDesc(snap.docs.map((d) => d.data() as LedgerEntry))),
        onErr('ledger_entries'),
      ),
      onSnapshot(
        query(collection(db, 'debts'), limit(100)),
        (snap) => setAdminDebts(sortByDateDesc(snap.docs.map((d) => d.data() as DebtRecord))),
        onErr('debts'),
      ),
      onSnapshot(
        query(collection(db, 'kyc_submissions'), limit(100)),
        (snap) => setAdminKyc(sortByDateDesc(snap.docs.map((d) => d.data() as KycSubmission))),
        onErr('kyc_submissions'),
      ),
      onSnapshot(
        query(collection(db, 'payment_links'), limit(100)),
        (snap) => setAdminPaymentLinks(sortByDateDesc(snap.docs.map((d) => d.data() as PaymentLink))),
        onErr('payment_links'),
      ),
      onSnapshot(
        query(collection(db, 'risk_alerts'), limit(100)),
        (snap) => setAdminAlerts(sortByDateDesc(snap.docs.map((d) => d.data() as RiskAlert))),
        onErr('risk_alerts'),
      ),
      onSnapshot(
        query(collection(db, 'support_tickets'), limit(100)),
        (snap) => setAdminTickets(sortByDateDesc(snap.docs.map((d) => d.data() as SupportTicket))),
        onErr('support_tickets'),
      ),
      onSnapshot(
        query(collection(db, 'admins'), limit(50)),
        (snap) => setAdminMembers(snap.docs.map((d) => d.data() as AdminMember)),
        onErr('admins'),
      ),
      onSnapshot(
        query(collection(db, 'audit_logs'), limit(100)),
        (snap) => setAdminLogs(sortByDateDesc(snap.docs.map((d) => d.data() as AuditLog))),
        onErr('audit_logs'),
      ),
      onSnapshot(
        doc(db, 'system_settings', 'global'),
        (snap) => setSystemSettings(snap.exists() ? (snap.data() as SystemSettings) : null),
        onErr('system_settings'),
      ),
    ];

    return () => unsubs.forEach((u) => u());
  }, [authReady, isAdmin, firebaseUser?.emailVerified]);

  const unreadNotifications = useMemo(
    () => userNotifications.filter((n) => !n.read).length,
    [userNotifications],
  );

  // Sync authenticated user's own real-time snapshot to BRIDGE PAY CONTROL Telegram bot (debounced)
  const lastUserSyncSigRef = useRef<string>('');
  useEffect(() => {
    if (!authReady || !firebaseUser?.uid || !profile) {
      lastUserSyncSigRef.current = '';
      return;
    }
    const lastTxAt = userTransactions[0]?.createdAt || '';
    const lastActivityAt = lastTxAt || profile.updatedAt || profile.createdAt;
    const payload = {
      firstName: profile.firstName,
      lastName: profile.lastName,
      email: profile.email,
      phone: profile.phone,
      country: profile.country,
      city: profile.city,
      payCode: profile.payCode,
      kycStatus: profile.kycStatus,
      kycLevel: profile.kycLevel,
      accountStatus: profile.accountStatus,
      availableBalance: wallet?.availableBalance ?? 0,
      pendingBalance: wallet?.pendingBalance ?? 0,
      blockedBalance: wallet?.blockedBalance ?? 0,
      primaryCurrency: wallet?.primaryCurrency || 'XAF',
      totalDeposited: wallet?.totalDeposited ?? 0,
      totalWithdrawn: wallet?.totalWithdrawn ?? 0,
      totalSent: wallet?.totalSent ?? 0,
      totalReceived: wallet?.totalReceived ?? 0,
      createdAt: profile.createdAt,
      lastActivityAt,
      transactions: userTransactions.slice(0, 50).map((tx) => ({
        id: tx.id,
        userId: tx.userId,
        relatedUserId: tx.relatedUserId,
        userName: tx.senderName,
        reference: tx.reference,
        type: tx.type,
        status: tx.status,
        amount: tx.amount,
        fee: tx.fee,
        netAmount: tx.netAmount,
        currency: tx.currency,
        method: tx.method,
        recipientName: tx.recipientName,
        createdAt: tx.createdAt,
      })),
      notifications: userNotifications.slice(0, 20).map((n) => ({
        id: n.id,
        title: n.title,
        message: n.message,
        category: n.category,
        read: n.read,
        createdAt: n.createdAt,
      })),
    };
    const sig = JSON.stringify({
      uid: firebaseUser.uid,
      k: profile.kycStatus,
      a: profile.accountStatus,
      av: payload.availableBalance,
      pe: payload.pendingBalance,
      bl: payload.blockedBalance,
      txc: payload.transactions.length,
      tx0: payload.transactions[0]?.id || '',
      txs: payload.transactions[0]?.status || '',
      nc: payload.notifications.length,
      n0: payload.notifications[0]?.id || '',
    });
    if (sig === lastUserSyncSigRef.current) return;

    const timer = window.setTimeout(() => {
      authFetch('/api/telegram/sync/user', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
        .then((res) => {
          if (res.ok) lastUserSyncSigRef.current = sig;
        })
        .catch(() => {});
    }, 3000);

    return () => window.clearTimeout(timer);
  }, [authReady, firebaseUser?.uid, profile, wallet, userTransactions, userNotifications]);

  // Sync verified admin's live platform snapshot to BRIDGE PAY CONTROL Telegram bot (debounced)
  const lastAdminSyncSigRef = useRef<string>('');
  useEffect(() => {
    if (!authReady || !isAdmin || !firebaseUser?.emailVerified) {
      lastAdminSyncSigRef.current = '';
      return;
    }
    if (
      adminUsers.length === 0 &&
      adminTransactions.length === 0 &&
      adminAlerts.length === 0 &&
      adminKyc.length === 0 &&
      adminTickets.length === 0
    ) {
      return;
    }

    const walletByUid = new Map(adminWallets.map((w) => [w.userId, w]));
    const latestTxByUid = new Map<string, string>();
    const userNameByUid = new Map(
      adminUsers.map((u) => [u.uid, `${u.firstName} ${u.lastName}`.trim() || u.email]),
    );
    for (const tx of adminTransactions) {
      if (!latestTxByUid.has(tx.userId)) {
        latestTxByUid.set(tx.userId, tx.createdAt);
      }
      if (tx.relatedUserId && !latestTxByUid.has(tx.relatedUserId)) {
        latestTxByUid.set(tx.relatedUserId, tx.createdAt);
      }
    }

    const pendingKycCount = adminKyc.filter(
      (k) => k.status === 'PENDING' || k.status === 'MORE_INFO',
    ).length;
    const openTicketsCount = adminTickets.filter(
      (t) => t.status === 'OPEN' || t.status === 'IN_PROGRESS',
    ).length;

    const payload = {
      users: adminUsers.slice(0, 300).map((u) => {
        const w = walletByUid.get(u.uid);
        return {
          uid: u.uid,
          firstName: u.firstName,
          lastName: u.lastName,
          email: u.email,
          phone: u.phone,
          country: u.country,
          payCode: u.payCode,
          kycStatus: u.kycStatus,
          kycLevel: u.kycLevel,
          accountStatus: u.accountStatus,
          availableBalance: w?.availableBalance ?? 0,
          pendingBalance: w?.pendingBalance ?? 0,
          blockedBalance: w?.blockedBalance ?? 0,
          primaryCurrency: w?.primaryCurrency || 'XAF',
          createdAt: u.createdAt,
          lastActivityAt: latestTxByUid.get(u.uid) || u.updatedAt || u.createdAt,
        };
      }),
      transactions: adminTransactions.slice(0, 200).map((tx) => ({
        id: tx.id,
        userId: tx.userId,
        relatedUserId: tx.relatedUserId,
        userName: tx.senderName || userNameByUid.get(tx.userId) || '',
        reference: tx.reference,
        type: tx.type,
        status: tx.status,
        amount: tx.amount,
        fee: tx.fee,
        netAmount: tx.netAmount,
        currency: tx.currency,
        method: tx.method,
        recipientName: tx.recipientName,
        createdAt: tx.createdAt,
      })),
      alerts: adminAlerts.slice(0, 50).map((a) => ({
        id: a.id,
        userId: a.userId,
        severity: a.severity,
        title: a.ruleTriggered || a.details.slice(0, 120) || 'Alerte de sécurité',
        status: a.status,
        riskScore: a.riskScore,
        createdAt: a.createdAt,
      })),
      pendingKycCount,
      openTicketsCount,
    };

    const sig = JSON.stringify({
      uc: payload.users.length,
      tc: payload.transactions.length,
      t0: payload.transactions[0]?.id || '',
      t0s: payload.transactions[0]?.status || '',
      ac: payload.alerts.length,
      ao: payload.alerts.filter((a) => a.status === 'OPEN').length,
      pk: pendingKycCount,
      ot: openTicketsCount,
    });
    if (sig === lastAdminSyncSigRef.current) return;

    const timer = window.setTimeout(() => {
      authFetch('/api/telegram/sync/admin', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
        .then((res) => {
          if (res.ok) lastAdminSyncSigRef.current = sig;
        })
        .catch(() => {});
    }, 3000);

    return () => window.clearTimeout(timer);
  }, [
    authReady,
    isAdmin,
    firebaseUser?.emailVerified,
    adminUsers,
    adminWallets,
    adminTransactions,
    adminAlerts,
    adminKyc,
    adminTickets,
  ]);

  // Automatic background reconciliation for stale PENDING withdrawals when user is away from /app/withdraw
  const reconciledIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!authReady || !firebaseUser?.uid || !profile) return;
    if (currentPath === '/app/withdraw') return;
    const now = Date.now();
    const stalePending = userTransactions.filter(
      (tx) =>
        tx.type === 'WITHDRAWAL' &&
        tx.status === 'PENDING' &&
        tx.reference &&
        !reconciledIdsRef.current.has(tx.id) &&
        now - new Date(tx.createdAt).getTime() > 20_000,
    );
    if (stalePending.length === 0) return;

    let cancelled = false;
    (async () => {
      for (const tx of stalePending.slice(0, 5)) {
        if (cancelled) break;
        reconciledIdsRef.current.add(tx.id);
        let lockClaimed = false;
        try {
          const res = await authFetch('/api/payments/payout/verify', {
            method: 'POST',
            body: JSON.stringify({
              provider: 'bridgepay',
              providerReference: tx.reference,
              claimSettlement: true,
            }),
          });
          if (!res.ok) continue;
          const data = await res.json();
          if (data.status !== 'COMPLETED' && data.status !== 'FAILED') continue;
          if (!data.settlementAuthorized) continue;
          lockClaimed = true;
          if (data.status === 'COMPLETED') {
            await finalizeWithdrawalSuccess({
              profile,
              systemSettings,
              txId: tx.id,
              providerReference: data.providerReference || tx.reference,
            });
          } else {
            await releaseFailedWithdrawal({
              profile,
              txId: tx.id,
              failureReason: String(data.failureReason || data.message || 'Retrait refusé par le prestataire.'),
              providerReference: data.providerReference || tx.reference,
            });
          }
          await authFetch('/api/payments/payout/confirm-settlement', {
            method: 'POST',
            body: JSON.stringify({
              providerReference: data.providerReference || tx.reference,
              outcome: data.status,
              firestoreTxId: tx.id,
            }),
          }).catch(() => {});
        } catch {
          if (lockClaimed) {
            await authFetch('/api/payments/payout/release-settlement-lock', {
              method: 'POST',
              body: JSON.stringify({ providerReference: tx.reference }),
            }).catch(() => {});
          }
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, firebaseUser?.uid, profile, systemSettings, currentPath, userTransactions]);

  // Public Payment Checkout (/pay/:token)
  if (currentPath.startsWith('/pay/')) {
    const token = currentPath.slice('/pay/'.length).split('/')[0] || '';
    return <PublicPaymentPage key="pay-shell" token={token} onNavigate={navigate} />;
  }

  // Admin Login
  if (currentPath === '/admin/login') {
    return (
      <PublicLayout key="public-shell" currentPath={currentPath} onNavigate={navigate}>
        <AuthPages mode="admin-login" onNavigate={navigate} />
      </PublicLayout>
    );
  }

  // Protected Admin Area (/admin/*)
  if (currentPath.startsWith('/admin')) {
    if (!authReady) {
      return (
        <div key="admin-loading" className="min-h-screen bg-[#F4F7FB] dark:bg-[#071121] night:bg-[#030916] flex items-center justify-center text-sm font-medium text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
          Vérification des droits d’administration BRIDGE...
        </div>
      );
    }

    if (!firebaseUser) {
      return (
        <PublicLayout key="public-shell" currentPath="/admin/login" onNavigate={navigate}>
          <AuthPages mode="admin-login" onNavigate={navigate} />
        </PublicLayout>
      );
    }

    if (!isAdmin) {
      return (
        <PublicLayout key="public-shell" currentPath={currentPath} onNavigate={navigate}>
          <div className="max-w-lg mx-auto px-4 py-16">
            <div className="bg-white dark:bg-[#0D1A30] night:bg-[#081226] border border-[#E2E9F5] dark:border-[#1B2F52] night:border-[#152647] rounded-[26px] p-8 text-center shadow-[0_20px_50px_rgba(6,18,36,0.08)]">
              <div className="mx-auto w-14 h-14 rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 flex items-center justify-center mb-4">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <h1 className="font-display text-2xl font-bold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]">
                Accès administrateur requis
              </h1>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] leading-relaxed">
                Le compte connecté ({firebaseUser.email}) ne possède pas de rôle actif dans le registre des administrateurs BRIDGE.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  onClick={() => navigate('/app/dashboard')}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold bg-[#1565FF] hover:bg-[#0D4FD6] text-white rounded-full cursor-pointer shadow-[0_8px_20px_rgba(21,101,255,0.28)]"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Espace utilisateur</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await logoutUser();
                    navigate('/admin/login');
                  }}
                  className="px-5 py-2.5 text-xs font-semibold border border-[#DCE5F4] dark:border-[#1E3354] night:border-[#1A2D50] text-[#061224] dark:text-slate-200 rounded-full hover:bg-[#F4F7FB] dark:hover:bg-[#132544] cursor-pointer"
                >
                  Changer de compte
                </button>
              </div>
            </div>
          </div>
        </PublicLayout>
      );
    }

    const renderAdminPage = () => {
      if (currentPath.startsWith('/admin/users/')) {
        const uid = currentPath.slice('/admin/users/'.length).split('/')[0];
        if (uid) {
          return (
            <AdminUsersPage
              users={adminUsers}
              wallets={adminWallets}
              transactions={adminTransactions}
              debts={adminDebts}
              paymentLinks={adminPaymentLinks}
              systemSettings={systemSettings}
              selectedUserId={uid}
              onNavigate={navigate}
            />
          );
        }
      }

      if (currentPath === '/admin/finances/withdraw') {
        return (
          <AdminFinancesPage
            subMode="withdraw"
            transactions={adminTransactions}
            wallets={adminWallets}
            ledgerEntries={adminLedger}
            systemSettings={systemSettings}
            onNavigate={navigate}
          />
        );
      }

      if (currentPath === '/admin/debts/new') {
        return (
          <AdminDebtsPage
            debts={adminDebts}
            users={adminUsers}
            subMode="create"
            onNavigate={navigate}
          />
        );
      }

      if (currentPath.startsWith('/admin/kyc/')) {
        const kycId = currentPath.slice('/admin/kyc/'.length).split('/')[0];
        if (kycId) {
          return (
            <AdminKycPage
              submissions={adminKyc}
              users={adminUsers}
              selectedKycId={kycId}
              onNavigate={navigate}
            />
          );
        }
      }

      switch (currentPath) {
        case '/admin':
        case '/admin/dashboard':
          return (
            <AdminDashboardPage
              users={adminUsers}
              wallets={adminWallets}
              transactions={adminTransactions}
              debts={adminDebts}
              riskAlerts={adminAlerts}
              kycSubmissions={adminKyc}
              supportTickets={adminTickets}
              onNavigate={navigate}
            />
          );
        case '/admin/users':
          return (
            <AdminUsersPage
              users={adminUsers}
              wallets={adminWallets}
              transactions={adminTransactions}
              debts={adminDebts}
              paymentLinks={adminPaymentLinks}
              systemSettings={systemSettings}
              onNavigate={navigate}
            />
          );
        case '/admin/transactions':
          return (
            <AdminTransactionsPage
              transactions={adminTransactions}
              wallets={adminWallets}
              ledgerEntries={adminLedger}
              systemSettings={systemSettings}
              onNavigate={navigate}
            />
          );
        case '/admin/finances':
          return (
            <AdminFinancesPage
              transactions={adminTransactions}
              wallets={adminWallets}
              ledgerEntries={adminLedger}
              systemSettings={systemSettings}
              onNavigate={navigate}
            />
          );
        case '/admin/commissions':
          return (
            <AdminCommissionsPage
              users={adminUsers}
              wallets={adminWallets}
              transactions={adminTransactions}
              auditLogs={adminLogs}
              systemSettings={systemSettings}
              onNavigate={navigate}
            />
          );
        case '/admin/debts':
          return <AdminDebtsPage debts={adminDebts} users={adminUsers} onNavigate={navigate} />;
        case '/admin/kyc':
          return <AdminKycPage submissions={adminKyc} users={adminUsers} onNavigate={navigate} />;
        case '/admin/payment-links':
          return <AdminPaymentLinksPage paymentLinks={adminPaymentLinks} />;
        case '/admin/countries':
          return <AdminCountriesPage countries={countries} users={adminUsers} />;
        case '/admin/corridors':
          return <AdminCorridorsPage corridors={corridors} transactions={adminTransactions} />;
        case '/admin/providers':
          return <AdminProvidersPage />;
        case '/admin/webhooks':
          return <AdminWebhooksPage />;
        case '/admin/security':
          return <AdminSecurityCenterPage alerts={adminAlerts} />;
        case '/admin/support':
          return <AdminSupportPage tickets={adminTickets} />;
        case '/admin/roles':
          return <AdminRolesPage admins={adminMembers} wallets={adminWallets} settings={systemSettings} />;
        case '/admin/audit-logs':
          return <AdminAuditLogsPage logs={adminLogs} />;
        case '/admin/settings':
          return (
            <AdminSettingsPage
              settings={systemSettings}
              admins={adminMembers}
              wallets={adminWallets}
              onNavigate={navigate}
            />
          );
        default:
          return (
            <AdminDashboardPage
              users={adminUsers}
              wallets={adminWallets}
              transactions={adminTransactions}
              debts={adminDebts}
              riskAlerts={adminAlerts}
              kycSubmissions={adminKyc}
              supportTickets={adminTickets}
              onNavigate={navigate}
            />
          );
      }
    };

    return (
      <AdminShell
        key="admin-shell"
        currentPath={currentPath}
        onNavigate={navigate}
        users={adminUsers}
        transactions={adminTransactions}
        riskAlerts={adminAlerts}
        kycSubmissions={adminKyc}
        supportTickets={adminTickets}
      >
        <PageTransition transitionKey={currentPath}>
          {renderAdminPage()}
        </PageTransition>
      </AdminShell>
    );
  }

  // Protected User Area (/app/*)
  if (currentPath.startsWith('/app')) {
    if (!authReady) {
      return (
        <div key="app-loading" className="min-h-screen bg-slate-50 dark:bg-slate-950 night:bg-[#050A17] flex items-center justify-center text-sm text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
          Chargement de votre espace sécurisé BRIDGE...
        </div>
      );
    }

    if (!firebaseUser) {
      return (
        <PublicLayout key="public-shell" currentPath="/login" onNavigate={navigate}>
          <AuthPages mode="login" onNavigate={navigate} />
        </PublicLayout>
      );
    }

    if (profile && profile.accountStatus !== 'ACTIVE' && currentPath !== '/app/support') {
      return (
        <AppShell
          key="app-shell"
          currentPath={currentPath}
          onNavigate={navigate}
          unreadNotifications={unreadNotifications}
        >
          <div className="max-w-lg mx-auto bg-white dark:bg-[#0D1A30] night:bg-[#081226] border border-rose-200 dark:border-rose-900/60 rounded-[26px] p-7 text-center shadow-[0_20px_50px_rgba(6,18,36,0.08)]">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center mb-4">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <h1 className="font-display text-xl font-bold text-[#061224] dark:text-slate-100 night:text-[#E8F0FF]">
              Compte {profile.accountStatus === 'SUSPENDED' ? 'suspendu' : 'bloqué'}
            </h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
              Les opérations financières sont temporairement restreintes sur votre compte. Contactez le support BRIDGE pour régulariser votre situation.
            </p>
            <div className="mt-6 flex justify-center gap-3">
              <button
                type="button"
                onClick={() => navigate('/app/support')}
                className="px-5 py-2.5 text-xs font-bold bg-[#1565FF] hover:bg-[#0D4FD6] text-white rounded-full cursor-pointer shadow-[0_8px_20px_rgba(21,101,255,0.28)]"
              >
                Ouvrir un ticket Support
              </button>
              <button
                type="button"
                onClick={async () => {
                  await logoutUser();
                  navigate('/');
                }}
                className="px-5 py-2.5 text-xs font-semibold border border-[#DCE5F4] dark:border-[#1E3354] text-[#061224] dark:text-slate-200 rounded-full hover:bg-[#F4F7FB] dark:hover:bg-[#132544] cursor-pointer"
              >
                Déconnexion
              </button>
            </div>
          </div>
        </AppShell>
      );
    }

    const renderUserPage = () => {
      if (currentPath.startsWith('/app/transactions/')) {
        const txId = currentPath.slice('/app/transactions/'.length).split('/')[0];
        return (
          <TransactionsPage
            transactions={userTransactions}
            selectedTxId={txId}
            onNavigate={navigate}
          />
        );
      }

      if (currentPath === '/app/payment-links/new') {
        return (
          <PaymentLinksPage
            paymentLinks={userPaymentLinks}
            linkPayments={userLinkPayments}
            subMode="create"
            onNavigate={navigate}
          />
        );
      }

      if (currentPath.startsWith('/app/payment-links/')) {
        const linkId = currentPath.slice('/app/payment-links/'.length).split('/')[0];
        return (
          <PaymentLinksPage
            paymentLinks={userPaymentLinks}
            linkPayments={userLinkPayments}
            selectedLinkId={linkId}
            subMode="detail"
            onNavigate={navigate}
          />
        );
      }

      if (currentPath === '/app/beneficiaries/new') {
        return (
          <BeneficiariesPage
            beneficiaries={userBeneficiaries}
            subMode="create"
            onNavigate={navigate}
          />
        );
      }

      if (currentPath.startsWith('/app/beneficiaries/')) {
        const benId = currentPath.slice('/app/beneficiaries/'.length).split('/')[0];
        if (benId) {
          return (
            <BeneficiariesPage
              beneficiaries={userBeneficiaries}
              subMode="edit"
              editBeneficiaryId={benId}
              onNavigate={navigate}
            />
          );
        }
      }

      if (currentPath.startsWith('/app/debts/')) {
        const debtId = currentPath.slice('/app/debts/'.length).split('/')[0];
        if (debtId) {
          return (
            <DebtsPage
              debts={userDebts}
              repayDebtId={debtId}
              onNavigate={navigate}
            />
          );
        }
      }

      switch (currentPath) {
        case '/app':
        case '/app/dashboard':
          return (
            <UserDashboardPage
              transactions={userTransactions}
              debts={userDebts}
              beneficiaries={userBeneficiaries}
              notifications={userNotifications}
              paymentLinks={userPaymentLinks}
              onNavigate={navigate}
            />
          );
        case '/app/wallet':
          return <WalletPage ledgerEntries={userLedger} debts={userDebts} onNavigate={navigate} />;
        case '/app/receive':
          return (
            <ReceiveMoneyPage
              transactions={userTransactions}
              paymentLinks={userPaymentLinks}
              onNavigate={navigate}
            />
          );
        case '/app/deposit':
          return (
            <DepositPage
              beneficiaries={userBeneficiaries}
              corridors={corridors}
              countries={countries}
              debts={userDebts}
              transactions={userTransactions}
              onNavigate={navigate}
            />
          );
        case '/app/send-money':
          return (
            <SendMoneyPage
              beneficiaries={userBeneficiaries}
              corridors={corridors}
              countries={countries}
              debts={userDebts}
              transactions={userTransactions}
              onNavigate={navigate}
            />
          );
        case '/app/withdraw':
          return (
            <WithdrawPage
              beneficiaries={userBeneficiaries}
              corridors={corridors}
              countries={countries}
              debts={userDebts}
              transactions={userTransactions}
              onNavigate={navigate}
            />
          );
        case '/app/transactions':
          return <TransactionsPage transactions={userTransactions} onNavigate={navigate} />;
        case '/app/payment-links':
          return (
            <PaymentLinksPage
              paymentLinks={userPaymentLinks}
              linkPayments={userLinkPayments}
              onNavigate={navigate}
            />
          );
        case '/app/beneficiaries':
          return <BeneficiariesPage beneficiaries={userBeneficiaries} onNavigate={navigate} />;
        case '/app/debts':
          return <DebtsPage debts={userDebts} onNavigate={navigate} />;
        case '/app/stats':
          return <UserStatsPage transactions={userTransactions} />;
        case '/app/kyc':
          return <KycPage submissions={userKyc} />;
        case '/app/notifications':
          return <NotificationsPage notifications={userNotifications} />;
        case '/app/support':
          return <SupportPage tickets={userTickets} />;
        case '/app/profile':
          return <ProfilePage key={profile?.uid || 'guest'} />;
        case '/app/security':
          return <SecurityPage sessions={userSessions} onNavigate={navigate} />;
        case '/app/settings':
          return <UserSettingsPage />;
        default:
          return (
            <UserDashboardPage
              transactions={userTransactions}
              debts={userDebts}
              beneficiaries={userBeneficiaries}
              notifications={userNotifications}
              paymentLinks={userPaymentLinks}
              onNavigate={navigate}
            />
          );
      }
    };

    return (
      <AppShell
        key="app-shell"
        currentPath={currentPath}
        onNavigate={navigate}
        unreadNotifications={unreadNotifications}
      >
        <PageTransition transitionKey={currentPath}>
          {renderUserPage()}
        </PageTransition>
      </AppShell>
    );
  }

  // Public & Authentication Pages
  const renderPublicPage = () => {
    switch (currentPath) {
      case '/':
        return <HomePage onNavigate={navigate} />;
      case '/about':
        return <MarketingPages page="about" onNavigate={navigate} />;
      case '/how-it-works':
        return <MarketingPages page="how-it-works" onNavigate={navigate} />;
      case '/countries':
        return <MarketingPages page="countries" onNavigate={navigate} />;
      case '/pricing':
        return <MarketingPages page="pricing" onNavigate={navigate} />;
      case '/faq':
        return <MarketingPages page="faq" onNavigate={navigate} />;
      case '/contact':
        return <MarketingPages page="contact" onNavigate={navigate} />;
      case '/terms':
        return <MarketingPages page="terms" onNavigate={navigate} />;
      case '/privacy':
        return <MarketingPages page="privacy" onNavigate={navigate} />;
      case '/refund-policy':
        return <MarketingPages page="refund-policy" onNavigate={navigate} />;
      case '/login':
        return <AuthPages mode="login" onNavigate={navigate} />;
      case '/register':
        return <AuthPages mode="register" onNavigate={navigate} />;
      case '/forgot-password':
        return <AuthPages mode="forgot-password" onNavigate={navigate} />;
      case '/verify-otp':
        return <AuthPages mode="verify-otp" onNavigate={navigate} />;
      case '/verify-email':
        return <AuthPages mode="verify-email" onNavigate={navigate} />;
      default:
        return <HomePage onNavigate={navigate} />;
    }
  };

  const isStandaloneHome =
    currentPath === '/' ||
    ![
      '/about',
      '/how-it-works',
      '/countries',
      '/pricing',
      '/faq',
      '/contact',
      '/terms',
      '/privacy',
      '/refund-policy',
      '/login',
      '/register',
      '/forgot-password',
      '/verify-otp',
      '/verify-email',
    ].includes(currentPath);

  if (isStandaloneHome) {
    return <HomePage onNavigate={navigate} />;
  }

  return (
    <PublicLayout key="public-shell" currentPath={currentPath} onNavigate={navigate}>
      {renderPublicPage()}
    </PublicLayout>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <BrigeRouter />
          <OfflineIndicator />
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
