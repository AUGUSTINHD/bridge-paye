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
  const groups: Array<{ id: AdminNavItem['group']; label: string; items: AdminNavItem[] }> = [
    { id: 'core', label: 'Supervision', items: navItems.filter((i) => i.group === 'core') },
    { id: 'config', label: 'Configuration', items: navItems.filter((i) => i.group === 'config') },
    { id: 'ops', label: 'Opérations', items: navItems.filter((i) => i.group === 'ops') },
    { id: 'governance', label: 'Gouvernance', items: navItems.filter((i) => i.group === 'governance') },
  ];

  return (
    <div className="flex flex-col h-full bg-white dark:bg-[#0E1526] night:bg-[#060B18] text-[#0B1F3A] dark:text-slate-200 border-r border-slate-200/75 dark:border-slate-800/80 night:border-[#162344]">
      <div className="px-5 py-5 border-b border-slate-100 dark:border-slate-800/80 night:border-[#162344] shrink-0">
        <button type="button" onClick={() => onNav('/admin/dashboard')} className="cursor-pointer block text-left">
          <BrigeLogo size="md" />
          <p className="mt-1.5 text-[11px] font-medium text-slate-400 dark:text-slate-500">
            Console Administrateur
          </p>
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {groups.map((grp) => (
          <div key={grp.id} className="space-y-1">
            <p className="px-3 pb-1 text-[11px] font-medium text-slate-400 dark:text-slate-500">
              {grp.label}
            </p>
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
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 text-[13.5px] rounded-[12px] transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[#EEF4FF] text-[#1D63ED] dark:bg-[#1D63ED]/15 dark:text-blue-400 font-semibold'
                      : 'text-slate-600 dark:text-slate-300 font-medium hover:bg-slate-100/75 dark:hover:bg-slate-800/70 hover:text-[#0B1F3A] dark:hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon className={`w-[17px] h-[17px] shrink-0 ${active ? 'text-[#1D63ED] dark:text-blue-400' : 'text-slate-400 dark:text-slate-500'}`} />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-red-500 text-white rounded-md tabular-nums shrink-0">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-slate-100 dark:border-slate-800/80 night:border-[#162344] space-y-1.5 shrink-0">
        <button
          type="button"
          onClick={() => onNav('/app/dashboard')}
          className="w-full flex items-center gap-2.5 px-3 py-2.5 text-xs font-semibold text-[#0B1F3A] dark:text-slate-200 bg-slate-100/90 dark:bg-slate-800/80 hover:bg-slate-200/70 dark:hover:bg-slate-700/80 rounded-[12px] cursor-pointer transition-colors"
        >
          <ArrowLeft className="w-4 h-4 text-[#1D63ED] dark:text-blue-400 shrink-0" />
          <span>Espace utilisateur</span>
        </button>
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center gap-2.5 px-3 py-2.5 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-[12px] cursor-pointer transition-colors"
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
    <div className="min-h-screen bg-[#F7F8FC] dark:bg-[#0A0F1D] night:bg-[#040814] text-[#0B1F3A] dark:text-slate-100 night:text-slate-100 flex transition-colors">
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
          <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px]" onClick={() => setDrawerOpen(false)} />
          <aside className="relative w-72 max-w-[85vw] h-full z-10 shadow-2xl">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-[#0B1F3A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer z-20 transition-colors"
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
        <header className="sticky top-0 z-30 h-16 bg-white/88 dark:bg-[#0E1526]/90 night:bg-[#060B18]/90 backdrop-blur-md border-b border-slate-200/70 dark:border-slate-800/80 night:border-[#162344] px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 flex-1 max-w-xl">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="lg:hidden p-2 border border-slate-200/80 dark:border-slate-700 night:border-[#192847] rounded-[12px] text-slate-700 dark:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-slate-800 cursor-pointer shrink-0 transition-colors"
              aria-label="Ouvrir le menu admin"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="relative flex-1">
              <div className="flex items-center gap-2.5 bg-[#F7F8FC] dark:bg-[#111829] night:bg-[#0A1122] border border-slate-200/75 dark:border-slate-800 night:border-[#192847] rounded-[12px] px-3.5 py-2 focus-within:bg-white dark:focus-within:bg-[#151E32] night:focus-within:bg-[#101B33] focus-within:border-[#1D63ED] transition-colors">
                <Search className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => setTimeout(() => setSearchFocused(false), 160)}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Rechercher un utilisateur, une transaction..."
                  className="w-full text-sm bg-transparent text-[#0B1F3A] dark:text-slate-100 night:text-slate-100 placeholder:text-slate-400 focus:outline-none focus-visible:shadow-none border-0"
                />
              </div>

              {searchFocused && searchResults.length > 0 && (
                <div className="absolute left-0 right-0 mt-1.5 bg-white dark:bg-[#111829] night:bg-[#0A1122] border border-slate-200/80 dark:border-slate-700 night:border-[#192847] rounded-[16px] shadow-[0_12px_32px_rgba(11,31,58,0.12)] py-1.5 z-40">
                  {searchResults.map((res, idx) => (
                    <button
                      key={`${res.path}-${idx}`}
                      type="button"
                      onMouseDown={() => handleNav(res.path)}
                      className="w-full px-3.5 py-2.5 text-left flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/80 night:hover:bg-[#101B33] cursor-pointer transition-colors"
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

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <ThemeSwitcher />

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((p) => !p)}
                className="relative p-2.5 rounded-[12px] border border-slate-200/80 dark:border-slate-700/80 night:border-[#192847] bg-white dark:bg-[#111829] night:bg-[#0A1122] hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-200 cursor-pointer transition-colors"
                aria-label="Alertes et dossiers en attente"
              >
                <Bell className="w-4 h-4" />
                {totalNotifCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-semibold flex items-center justify-center tabular-nums">
                    {totalNotifCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-72 bg-white dark:bg-[#111829] night:bg-[#0A1122] border border-slate-200/80 dark:border-slate-700 night:border-[#192847] rounded-[18px] shadow-[0_12px_32px_rgba(11,31,58,0.14)] p-3 space-y-1.5 z-40">
                  <p className="text-xs font-semibold text-[#0B1F3A] dark:text-slate-100 px-2 py-1">Actions prioritaires</p>
                  <button
                    type="button"
                    onClick={() => handleNav('/admin/security')}
                    className="w-full flex items-center justify-between px-3 py-2 text-xs rounded-[12px] hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#101B33] cursor-pointer transition-colors"
                  >
                    <span className="text-slate-700 dark:text-slate-300 font-medium">Alertes sécurité ouvertes</span>
                    <span className="font-mono font-semibold text-red-600 dark:text-red-400 tabular-nums">{openAlertsCount}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNav('/admin/kyc')}
                    className="w-full flex items-center justify-between px-3 py-2 text-xs rounded-[12px] hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#101B33] cursor-pointer transition-colors"
                  >
                    <span className="text-slate-700 dark:text-slate-300 font-medium">Dossiers KYC en attente</span>
                    <span className="font-mono font-semibold text-amber-600 dark:text-amber-400 tabular-nums">{pendingKycCount}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNav('/admin/support')}
                    className="w-full flex items-center justify-between px-3 py-2 text-xs rounded-[12px] hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#101B33] cursor-pointer transition-colors"
                  >
                    <span className="text-slate-700 dark:text-slate-300 font-medium">Tickets support ouverts</span>
                    <span className="font-mono font-semibold text-[#1D63ED] dark:text-blue-400 tabular-nums">{openTicketsCount}</span>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => handleNav('/admin/roles')}
              className="flex items-center gap-2.5 pl-1 pr-2 py-1 rounded-[12px] hover:bg-slate-100/80 dark:hover:bg-slate-800 night:hover:bg-[#101B33] transition-colors cursor-pointer"
            >
              <img
                src={profile?.photoUrl || adminAvatarImg}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded-full object-cover border border-slate-200/80 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shrink-0"
              />
              <div className="hidden sm:block text-left min-w-0">
                <p className="text-xs font-semibold text-[#0B1F3A] dark:text-slate-100 truncate max-w-[140px]">
                  {displayName}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {adminRecord?.role || 'SUPER_ADMIN'}
                </p>
              </div>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto space-y-6">
          {!noticeDismissed && missingIntegrations.length > 0 && (
            <div className="bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 rounded-[16px] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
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
