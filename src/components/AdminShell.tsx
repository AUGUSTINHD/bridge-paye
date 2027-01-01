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
  Percent,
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
    <div
      className="relative flex flex-col h-full text-slate-200 border-r border-white/10 overflow-hidden"
      style={{
        background: 'linear-gradient(180deg, #050F20 0%, #081833 55%, #050F20 100%)',
      }}
    >
      {/* Subtle luminous cyan-blue executive aura */}
      <div
        className="pointer-events-none absolute -top-24 -left-16 h-60 w-60 rounded-full opacity-30 blur-3xl"
        style={{ background: 'radial-gradient(circle, #0EA5E9 0%, transparent 70%)' }}
      />

      <div className="relative z-10 px-5 py-5 border-b border-white/10 shrink-0">
        <button
          type="button"
          onClick={() => onNav('/admin/dashboard')}
          className="cursor-pointer block text-left"
        >
          <BrigeLogo variant="light" size="md" />
          <span className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-sky-400/25 bg-sky-400/10 px-2.5 py-0.5 text-[10.5px] font-semibold text-sky-300">
            <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
            Console Administrateur
          </span>
        </button>
      </div>

      <nav className="relative z-10 flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {groups.map((grp) => (
          <div key={grp.id} className="space-y-1">
            <p className="px-3 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-slate-400/80">
              {grp.label}
            </p>
            {grp.items.map((item) => {
              const Icon = item.icon;
              const active =
                currentPath === item.path ||
                (item.path === '/admin/dashboard' && currentPath === '/admin') ||
                (item.path !== '/admin/dashboard' && currentPath.startsWith(item.path + '/'));
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => onNav(item.path)}
                  className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-[13.5px] rounded-[14px] transition-all whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[#1565FF] text-white font-semibold shadow-[0_8px_20px_rgba(21,101,255,0.4)]'
                      : 'text-slate-300 font-medium hover:bg-white/[0.07] hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon
                      className={`w-[17px] h-[17px] shrink-0 ${
                        active ? 'text-white' : 'text-sky-300/70'
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-rose-500 text-white rounded-full tabular-nums shrink-0">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="relative z-10 p-3 border-t border-white/10 space-y-1.5 shrink-0">
        <button
          type="button"
          onClick={() => onNav('/app/dashboard')}
          className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-white bg-white/10 hover:bg-white/15 border border-white/10 rounded-[14px] cursor-pointer transition-colors"
        >
          <ArrowLeft className="w-4 h-4 text-sky-400 shrink-0" />
          <span>Espace utilisateur</span>
        </button>
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/15 rounded-[14px] cursor-pointer transition-colors"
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
      { path: '/admin/commissions', label: 'Commissions & Frais', icon: Percent, group: 'core' },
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
          path: `/admin/users/${u.uid}`,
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
    <div className="min-h-screen bg-[#F4F7FB] dark:bg-[#071121] night:bg-[#030916] text-[#061224] dark:text-slate-100 flex transition-colors">
      {/* Desktop Midnight Navy Executive Sidebar */}
      <aside className="hidden lg:block w-[268px] shrink-0 sticky top-0 h-screen">
        <AdminSidebarContent
          navItems={navItems}
          currentPath={currentPath}
          onNav={handleNav}
          onLogout={handleLogout}
        />
      </aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#040B18]/65 backdrop-blur-[3px]"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] h-full z-10 shadow-2xl">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="absolute top-4 right-4 p-1.5 rounded-full text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer z-20 transition-colors"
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

      {/* Main Executive Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-[68px] bg-white/88 dark:bg-[#0A172D]/90 night:bg-[#050E1E]/90 backdrop-blur-xl border-b border-[#E2E9F5] dark:border-[#1C3154] night:border-[#162A4F] px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 flex-1 max-w-xl">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="lg:hidden p-2 border border-[#DCE5F4] dark:border-[#1C3154] rounded-full text-[#061224] dark:text-slate-200 hover:bg-[#EDF2FA] dark:hover:bg-[#132442] cursor-pointer shrink-0 transition-colors"
              aria-label="Ouvrir le menu admin"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="relative flex-1">
              <div className="flex items-center gap-2.5 bg-[#F4F7FB] dark:bg-[#091529] night:bg-[#040B19] border border-[#DCE5F4] dark:border-[#1C3154] rounded-full px-4 py-2 focus-within:bg-white dark:focus-within:bg-[#0D1A30] focus-within:border-[#1565FF] transition-colors">
                <Search className="w-4 h-4 text-[#6B7E9D] shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => setTimeout(() => setSearchFocused(false), 160)}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Rechercher un utilisateur, une transaction..."
                  className="w-full text-[13.5px] bg-transparent text-[#061224] dark:text-slate-100 placeholder:text-[#7D90B0] focus:outline-none focus-visible:shadow-none border-0"
                />
              </div>

              {searchFocused && searchResults.length > 0 && (
                <div className="absolute left-0 right-0 mt-2 bg-white dark:bg-[#0D1A30] border border-[#DCE5F4] dark:border-[#1C3154] rounded-[20px] shadow-[0_18px_40px_rgba(6,18,36,0.14)] py-1.5 z-40">
                  {searchResults.map((res, idx) => (
                    <button
                      key={`${res.path}-${idx}`}
                      type="button"
                      onMouseDown={() => handleNav(res.path)}
                      className="w-full px-4 py-2.5 text-left flex items-center justify-between hover:bg-[#F4F7FB] dark:hover:bg-[#132442] cursor-pointer transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#061224] dark:text-slate-100 truncate">
                          {res.label}
                        </p>
                        <p className="text-[11px] text-[#556682] dark:text-slate-400 truncate">
                          {res.sub}
                        </p>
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
                className="relative p-2.5 rounded-full border border-[#DCE5F4] dark:border-[#1C3154] bg-white dark:bg-[#0D1A30] hover:bg-[#F4F7FB] dark:hover:bg-[#132442] text-[#061224] dark:text-slate-200 cursor-pointer transition-colors"
                aria-label="Alertes et dossiers en attente"
              >
                <Bell className="w-4 h-4" />
                {totalNotifCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-semibold flex items-center justify-center tabular-nums">
                    {totalNotifCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-76 bg-white dark:bg-[#0D1A30] border border-[#DCE5F4] dark:border-[#1C3154] rounded-[22px] shadow-[0_18px_42px_rgba(6,18,36,0.16)] p-3.5 space-y-1.5 z-40">
                  <p className="text-xs font-semibold text-[#061224] dark:text-white px-2.5 py-1">
                    Actions prioritaires
                  </p>
                  <button
                    type="button"
                    onClick={() => handleNav('/admin/security')}
                    className="w-full flex items-center justify-between px-3 py-2.5 text-xs rounded-[14px] hover:bg-[#F4F7FB] dark:hover:bg-[#132442] cursor-pointer transition-colors"
                  >
                    <span className="text-[#061224] dark:text-slate-200 font-medium">
                      Alertes sécurité ouvertes
                    </span>
                    <span className="font-mono font-semibold text-rose-600 dark:text-rose-400 tabular-nums">
                      {openAlertsCount}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNav('/admin/kyc')}
                    className="w-full flex items-center justify-between px-3 py-2.5 text-xs rounded-[14px] hover:bg-[#F4F7FB] dark:hover:bg-[#132442] cursor-pointer transition-colors"
                  >
                    <span className="text-[#061224] dark:text-slate-200 font-medium">
                      Dossiers KYC en attente
                    </span>
                    <span className="font-mono font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
                      {pendingKycCount}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNav('/admin/support')}
                    className="w-full flex items-center justify-between px-3 py-2.5 text-xs rounded-[14px] hover:bg-[#F4F7FB] dark:hover:bg-[#132442] cursor-pointer transition-colors"
                  >
                    <span className="text-[#061224] dark:text-slate-200 font-medium">
                      Tickets support ouverts
                    </span>
                    <span className="font-mono font-semibold text-[#1565FF] dark:text-sky-400 tabular-nums">
                      {openTicketsCount}
                    </span>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => handleNav('/admin/roles')}
              className="flex items-center gap-2.5 pl-1 pr-2.5 py-1 rounded-full border border-transparent hover:border-[#DCE5F4] dark:hover:border-[#1C3154] hover:bg-[#F4F7FB] dark:hover:bg-[#132442] transition-colors cursor-pointer"
            >
              <img
                src={profile?.photoUrl || adminAvatarImg}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded-full object-cover border-2 border-[#EBF3FF] dark:border-[#1C3154] bg-slate-100 dark:bg-slate-800 shrink-0"
              />
              <div className="hidden sm:block text-left min-w-0">
                <p className="text-xs font-semibold text-[#061224] dark:text-white truncate max-w-[140px]">
                  {displayName}
                </p>
                <p className="text-[11px] text-[#556682] dark:text-slate-400 truncate">
                  {adminRecord?.role || 'SUPER_ADMIN'}
                </p>
              </div>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto space-y-6">
          {!noticeDismissed && missingIntegrations.length > 0 && (
            <div className="bg-amber-50/95 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/50 rounded-[20px] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
              <div className="flex items-center gap-2.5 min-w-0">
                <Info className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>
                  <span>Configuration serveur incomplète pour la production : </span>
                  <strong className="font-semibold">{missingIntegrations.join(' · ')}</strong>
                </span>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => handleNav('/admin/providers')}
                  className="font-semibold text-[#1565FF] dark:text-sky-400 hover:underline cursor-pointer"
                >
                  Détails prestataires
                </button>
                <button
                  type="button"
                  onClick={() => setNoticeDismissed(true)}
                  className="p-1 text-amber-700 dark:text-amber-400 hover:text-amber-950 dark:hover:text-amber-200 rounded-full cursor-pointer"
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
