import React, { useEffect, useMemo, useState } from 'react';
import {
  LayoutDashboard,
  Users,
  ListOrdered,
  Landmark,
  FileWarning,
  ShieldCheck,
  QrCode,
  Globe2,
  ArrowLeftRight,
  Plug,
  Webhook,
  ShieldAlert,
  LifeBuoy,
  UserCog,
  ScrollText,
  Settings,
  LogOut,
  Menu,
  X,
  ArrowLeft,
  Info,
  Search,
  Bell,
  ChevronRight,
} from 'lucide-react';
import { BrigeLogo } from './BrigeLogo.tsx';
import { ThemeSwitcher } from './ThemeSwitcher.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import type {
  KycSubmission,
  RiskAlert,
  SupportTicket,
  TransactionRecord,
  UserProfile,
} from '../types/brige.ts';
import adminAvatarImg from '../assets/images/avatar_user_profile_1797195522911.jpg';

interface AdminNavItem {
  path: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
  group: 'core' | 'config' | 'ops' | 'governance';
}

interface AdminSidebarContentProps {
  navItems: AdminNavItem[];
  currentPath: string;
  onNav: (path: string) => void;
  onLogout: () => Promise<void>;
}

const AdminSidebarContent: React.FC<AdminSidebarContentProps> = ({
  navItems,
  currentPath,
  onNav,
  onLogout,
}) => {
  const groups: Array<{ id: AdminNavItem['group']; items: AdminNavItem[] }> = [
    { id: 'core', items: navItems.filter((i) => i.group === 'core') },
    { id: 'config', items: navItems.filter((i) => i.group === 'config') },
    { id: 'ops', items: navItems.filter((i) => i.group === 'ops') },
    { id: 'governance', items: navItems.filter((i) => i.group === 'governance') },
  ];

  return (
    <div className="flex flex-col h-full bg-gradient-to-b from-[#07193C] via-[#09204A] to-[#0B2659] dark:from-slate-900 dark:via-slate-900 dark:to-slate-950 night:from-[#030712] night:via-[#060D20] night:to-[#09122B] text-slate-200 border-r border-transparent dark:border-slate-800 night:border-[#162344]">
      <div className="px-5 py-4 border-b border-white/10 shrink-0">
        <button type="button" onClick={() => onNav('/admin/dashboard')} className="cursor-pointer block text-left">
          <BrigeLogo variant="light" size="md" />
          <p className="mt-1 text-[11px] text-blue-200/80 tracking-wide">
            Console Administrateur
          </p>
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-3">
        {groups.map((grp, idx) => (
          <div
            key={grp.id}
            className={idx > 0 ? 'pt-2.5 border-t border-white/10 space-y-0.5' : 'space-y-0.5'}
          >
            {grp.items.map((item) => {
              const Icon = item.icon;
              const active =
                currentPath === item.path ||
                (item.path === '/admin/dashboard' && currentPath === '/admin');
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => onNav(item.path)}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-sm font-medium rounded-xl transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[#1D63ED] text-white shadow-sm'
                      : 'text-slate-200 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span className="px-1.5 py-0.5 text-[10px] font-bold bg-red-500 text-white rounded-md tabular-nums shrink-0">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-white/10 space-y-1.5 shrink-0">
        <button
          type="button"
          onClick={() => onNav('/app/dashboard')}
          className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-blue-100 bg-white/10 hover:bg-white/15 rounded-xl cursor-pointer transition-colors"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>Espace utilisateur</span>
        </button>
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-red-200 hover:bg-red-500/20 rounded-xl cursor-pointer transition-colors"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span>Déconnexion</span>
        </button>
      </div>
    </div>
  );
};

interface AdminShellProps {
  currentPath: string;
  onNavigate: (path: string) => void;
  users?: UserProfile[];
  transactions?: TransactionRecord[];
  riskAlerts?: RiskAlert[];
  kycSubmissions?: KycSubmission[];
  supportTickets?: SupportTicket[];
  children: React.ReactNode;
}

export const AdminShell: React.FC<AdminShellProps> = ({
  currentPath,
  onNavigate,
  users = [],
  transactions = [],
  riskAlerts = [],
  kycSubmissions = [],
  supportTickets = [],
  children,
}) => {
  const { profile, adminRecord, logoutUser } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [noticeDismissed, setNoticeDismissed] = useState(false);
  const [missingIntegrations, setMissingIntegrations] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  useEffect(() => {
    let mounted = true;
    fetch('/api/providers/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (mounted && data && Array.isArray(data.checklist)) {
          const pending = (data.checklist as Array<{ key: string; configured: boolean }>)
            .filter((item) => !item.configured)
            .map((item) => item.key);
          setMissingIntegrations(pending);
        }
      })
      .catch(() => {
        // Ignore non-blocking status check failure
      });
    return () => {
      mounted = false;
    };
  }, []);

  const openAlertsCount = useMemo(
    () => riskAlerts.filter((a) => a.status === 'OPEN' || a.status === 'INVESTIGATING').length,
    [riskAlerts],
  );
  const pendingKycCount = useMemo(
    () => kycSubmissions.filter((k) => k.status === 'PENDING').length,
    [kycSubmissions],
  );
  const openTicketsCount = useMemo(
    () => supportTickets.filter((t) => t.status === 'OPEN' || t.status === 'IN_PROGRESS').length,
    [supportTickets],
  );

  const totalNotifCount = openAlertsCount + pendingKycCount + openTicketsCount;

  const navItems: AdminNavItem[] = useMemo(
    () => [
      { path: '/admin/dashboard', label: 'Tableau de bord', icon: LayoutDashboard, group: 'core' },
      { path: '/admin/users', label: 'Utilisateurs', icon: Users, group: 'core' },
      { path: '/admin/transactions', label: 'Transactions', icon: ListOrdered, group: 'core' },
      { path: '/admin/finances', label: 'Finances & Ledger', icon: Landmark, group: 'core' },
      { path: '/admin/debts', label: 'Dettes', icon: FileWarning, group: 'core' },
      { path: '/admin/kyc', label: 'KYC', icon: ShieldCheck, badge: pendingKycCount, group: 'core' },
      { path: '/admin/payment-links', label: 'Payment Links', icon: QrCode, group: 'core' },

      { path: '/admin/countries', label: 'Pays & Devises', icon: Globe2, group: 'config' },
      { path: '/admin/corridors', label: 'Taux & Frais', icon: ArrowLeftRight, group: 'config' },
      { path: '/admin/providers', label: 'Prestataires', icon: Plug, group: 'config' },
      { path: '/admin/webhooks', label: 'Webhooks', icon: Webhook, group: 'config' },

      { path: '/admin/security', label: 'Sécurité & Fraude', icon: ShieldAlert, badge: openAlertsCount, group: 'ops' },
      { path: '/admin/support', label: 'Support', icon: LifeBuoy, badge: openTicketsCount, group: 'ops' },

      { path: '/admin/roles', label: 'Admins & Rôles', icon: UserCog, group: 'governance' },
      { path: '/admin/audit-logs', label: 'Audit Logs', icon: ScrollText, group: 'governance' },
      { path: '/admin/settings', label: 'Paramètres', icon: Settings, group: 'governance' },
    ],
    [pendingKycCount, openAlertsCount, openTicketsCount],
  );

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const results: Array<{ label: string; sub: string; path: string }> = [];

    navItems
      .filter((item) => item.label.toLowerCase().includes(q))
      .slice(0, 3)
      .forEach((item) => {
        results.push({ label: item.label, sub: 'Section admin', path: item.path });
      });

    users
      .filter((u) =>
        `${u.firstName} ${u.lastName} ${u.email} ${u.phone || ''}`.toLowerCase().includes(q),
      )
      .slice(0, 3)
      .forEach((u) => {
        results.push({
          label: `${u.firstName} ${u.lastName}`,
          sub: `Client · ${u.email}`,
          path: '/admin/users',
        });
      });

    transactions
      .filter((t) =>
        `${t.reference} ${t.recipientName} ${t.senderName}`.toLowerCase().includes(q),
      )
      .slice(0, 3)
      .forEach((t) => {
        results.push({
          label: t.reference,
          sub: `${t.type} · ${t.amount} ${t.currency}`,
          path: '/admin/transactions',
        });
      });

    return results.slice(0, 7);
  }, [searchQuery, navItems, users, transactions]);

  const handleNav = (path: string) => {
    setDrawerOpen(false);
    setNotifOpen(false);
    setSearchQuery('');
    setSearchFocused(false);
    onNavigate(path);
  };

  const handleLogout = async () => {
    await logoutUser();
    handleNav('/');
  };

  const displayName =
    profile?.firstName || profile?.lastName
      ? `${profile.firstName} ${profile.lastName}`.trim()
      : adminRecord?.name || 'Administrateur';

  return (
    <div className="min-h-screen bg-[#F3F6FB] dark:bg-[#0B1120] night:bg-[#040814] text-[#0B1F3A] dark:text-slate-100 night:text-slate-100 flex transition-colors">
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        <AdminSidebarContent
          navItems={navItems}
          currentPath={currentPath}
          onNav={handleNav}
          onLogout={handleLogout}
        />
      </aside>

      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setDrawerOpen(false)} />
          <aside className="relative w-72 max-w-[85vw] h-full z-10 shadow-xl">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="absolute top-4 right-4 p-1.5 text-slate-300 hover:text-white cursor-pointer"
              aria-label="Fermer le menu"
            >
              <X className="w-5 h-5" />
            </button>
            <AdminSidebarContent
              navItems={navItems}
              currentPath={currentPath}
              onNav={handleNav}
              onLogout={handleLogout}
            />
          </aside>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-16 bg-white/95 dark:bg-slate-900/95 night:bg-[#080E1E]/95 backdrop-blur border-b border-slate-200/80 dark:border-slate-800 night:border-[#162344] px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 flex-1 max-w-xl">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="lg:hidden p-2 border border-slate-200 dark:border-slate-700 night:border-[#1E2E4F] rounded-xl text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
              aria-label="Ouvrir le menu admin"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="relative flex-1">
              <div className="flex items-center gap-2.5 bg-slate-100/90 dark:bg-slate-800/80 night:bg-[#0B1224] border border-slate-200/80 dark:border-slate-700 night:border-[#1E2E4F] rounded-xl px-3.5 py-2 focus-within:bg-white dark:focus-within:bg-slate-800 night:focus-within:bg-[#111C36] focus-within:border-[#1D63ED] transition-colors">
                <Search className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => setTimeout(() => setSearchFocused(false), 160)}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Rechercher un utilisateur, une transaction..."
                  className="w-full text-sm bg-transparent text-[#0B1F3A] dark:text-slate-100 night:text-slate-100 placeholder:text-slate-400 focus:outline-none border-0"
                />
              </div>

              {searchFocused && searchResults.length > 0 && (
                <div className="absolute left-0 right-0 mt-1.5 bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-700 night:border-[#1E2E4F] rounded-xl shadow-lg py-1.5 z-40">
                  {searchResults.map((res, idx) => (
                    <button
                      key={`${res.path}-${idx}`}
                      type="button"
                      onMouseDown={() => handleNav(res.path)}
                      className="w-full px-3.5 py-2 text-left flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#111C36] cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#0B1F3A] dark:text-slate-100 truncate">{res.label}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{res.sub}</p>
                      </div>
                      <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <ThemeSwitcher />

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((p) => !p)}
                className="relative p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 night:border-[#1E2E4F] bg-white dark:bg-slate-800 night:bg-[#0B1224] hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                aria-label="Alertes et dossiers en attente"
              >
                <Bell className="w-4 h-4" />
                {totalNotifCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {totalNotifCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-72 bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-700 night:border-[#1E2E4F] rounded-2xl shadow-xl p-3 space-y-2 z-40">
                  <p className="text-xs font-bold text-[#0B1F3A] dark:text-slate-100 px-1">Actions prioritaires</p>
                  <button
                    type="button"
                    onClick={() => handleNav('/admin/security')}
                    className="w-full flex items-center justify-between px-3 py-2 text-xs rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#111C36] cursor-pointer"
                  >
                    <span className="text-slate-700 dark:text-slate-300 font-medium">Alertes sécurité ouvertes</span>
                    <span className="font-mono font-bold text-red-600 dark:text-red-400 tabular-nums">{openAlertsCount}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNav('/admin/kyc')}
                    className="w-full flex items-center justify-between px-3 py-2 text-xs rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#111C36] cursor-pointer"
                  >
                    <span className="text-slate-700 dark:text-slate-300 font-medium">Dossiers KYC en attente</span>
                    <span className="font-mono font-bold text-amber-600 dark:text-amber-400 tabular-nums">{pendingKycCount}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNav('/admin/support')}
                    className="w-full flex items-center justify-between px-3 py-2 text-xs rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#111C36] cursor-pointer"
                  >
                    <span className="text-slate-700 dark:text-slate-300 font-medium">Tickets support ouverts</span>
                    <span className="font-mono font-bold text-[#1D63ED] dark:text-blue-400 tabular-nums">{openTicketsCount}</span>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => handleNav('/admin/roles')}
              className="flex items-center gap-2.5 pl-1 pr-2 py-1 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 night:hover:bg-[#111C36] transition-colors cursor-pointer"
            >
              <img
                src={profile?.photoUrl || adminAvatarImg}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded-full object-cover border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shrink-0"
              />
              <div className="hidden sm:block text-left min-w-0">
                <p className="text-xs font-bold text-[#0B1F3A] dark:text-slate-100 truncate max-w-[140px]">
                  {displayName}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {adminRecord?.role || 'SUPER_ADMIN'}
                </p>
              </div>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-7 max-w-[1440px] w-full mx-auto space-y-5">
          {!noticeDismissed && missingIntegrations.length > 0 && (
            <div className="bg-amber-50/90 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/70 rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
              <div className="flex items-center gap-2 min-w-0">
                <Info className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
                <span>
                  <span>Configuration serveur incomplète pour la production : </span>
                  <strong className="font-semibold">{missingIntegrations.join(' · ')}</strong>
                </span>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => handleNav('/admin/providers')}
                  className="font-semibold text-[#1D63ED] dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Détails prestataires
                </button>
                <button
                  type="button"
                  onClick={() => setNoticeDismissed(true)}
                  className="p-1 text-amber-700 dark:text-amber-400 hover:text-amber-950 dark:hover:text-amber-200 rounded cursor-pointer"
                  aria-label="Masquer la notification"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
};
