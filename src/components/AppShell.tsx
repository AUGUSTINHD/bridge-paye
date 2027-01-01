import React, { useMemo, useState } from 'react';
import {
  Home,
  Wallet,
  ArrowDownLeft,
  Send,
  ArrowUpRight,
  ListOrdered,
  QrCode,
  Users,
  FileWarning,
  BarChart3,
  ShieldCheck,
  Bell,
  LifeBuoy,
  User,
  Lock,
  Settings,
  LogOut,
  Menu,
  X,
  Shield,
  Search,
  ChevronRight,
  PlusCircle,
} from 'lucide-react';
import { BrigeLogo } from './BrigeLogo.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import { ThemeSwitcher } from './ThemeSwitcher.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import userAvatarImg from '../assets/images/avatar_user_profile_1797195522911.jpg';

interface NavItem {
  path: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
  group: 'core' | 'services' | 'account';
}

interface AppSidebarContentProps {
  navItems: NavItem[];
  currentPath: string;
  isAdmin: boolean;
  onNav: (path: string) => void;
  onLogout: () => Promise<void>;
}

const AppSidebarContent: React.FC<AppSidebarContentProps> = ({
  navItems,
  currentPath,
  isAdmin,
  onNav,
  onLogout,
}) => {
  const groups: Array<{ id: NavItem['group']; label: string; items: NavItem[] }> = [
    { id: 'core', label: 'Principal', items: navItems.filter((i) => i.group === 'core') },
    { id: 'services', label: 'Gestion', items: navItems.filter((i) => i.group === 'services') },
    { id: 'account', label: 'Compte', items: navItems.filter((i) => i.group === 'account') },
  ];

  return (
    <div
      className="relative flex flex-col h-full text-slate-200 border-r border-white/10 overflow-hidden"
      style={{
        background: 'linear-gradient(180deg, #061224 0%, #091A36 60%, #061224 100%)',
      }}
    >
      {/* Subtle electric blue top glow */}
      <div
        className="pointer-events-none absolute -top-20 -left-20 h-56 w-56 rounded-full opacity-30 blur-3xl"
        style={{ background: 'radial-gradient(circle, #1565FF 0%, transparent 70%)' }}
      />

      <div className="relative z-10 px-5 py-5 border-b border-white/10 shrink-0">
        <button type="button" onClick={() => onNav('/')} className="cursor-pointer block text-left">
          <BrigeLogo variant="light" size="md" />
          <p className="mt-1.5 text-[11px] font-medium text-sky-300/75">
            Espace Client · Afrique
          </p>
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
                (item.path === '/app/dashboard' && currentPath === '/app') ||
                (item.path !== '/app/dashboard' && currentPath.startsWith(item.path + '/'));
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => onNav(item.path)}
                  className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-[13.5px] rounded-[14px] transition-all whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[#1565FF] text-white font-semibold shadow-[0_8px_20px_rgba(21,101,255,0.38)]'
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
        <PWAInstallButton variant="sidebar" />
        {isAdmin && (
          <button
            type="button"
            onClick={() => onNav('/admin/dashboard')}
            className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-white bg-white/10 hover:bg-white/15 border border-white/10 rounded-[14px] cursor-pointer transition-colors"
          >
            <Shield className="w-4 h-4 text-sky-400 shrink-0" />
            <span>Console Administrateur</span>
          </button>
        )}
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

interface AppShellProps {
  currentPath: string;
  onNavigate: (path: string) => void;
  unreadNotifications: number;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  currentPath,
  onNavigate,
  unreadNotifications,
  children,
}) => {
  const { profile, isAdmin, logoutUser } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);

  const navItems: NavItem[] = useMemo(
    () => [
      { path: '/app/dashboard', label: 'Tableau de bord', icon: Home, group: 'core' },
      { path: '/app/wallet', label: 'Portefeuille', icon: Wallet, group: 'core' },
      { path: '/app/send-money', label: 'Envoyer de l’argent', icon: Send, group: 'core' },
      { path: '/app/receive', label: 'Recevoir de l’argent', icon: ArrowDownLeft, group: 'core' },
      { path: '/app/deposit', label: 'Déposer des fonds', icon: PlusCircle, group: 'core' },
      { path: '/app/withdraw', label: 'Retirer de l’argent', icon: ArrowUpRight, group: 'core' },
      { path: '/app/payment-links', label: 'Liens de paiement', icon: QrCode, group: 'core' },
      { path: '/app/transactions', label: 'Transactions', icon: ListOrdered, group: 'core' },

      { path: '/app/beneficiaries', label: 'Bénéficiaires', icon: Users, group: 'services' },
      { path: '/app/debts', label: 'Dettes', icon: FileWarning, group: 'services' },
      { path: '/app/stats', label: 'Statistiques', icon: BarChart3, group: 'services' },

      { path: '/app/kyc', label: 'KYC', icon: ShieldCheck, group: 'account' },
      {
        path: '/app/notifications',
        label: 'Notifications',
        icon: Bell,
        badge: unreadNotifications,
        group: 'account',
      },
      { path: '/app/support', label: 'Assistance', icon: LifeBuoy, group: 'account' },
      { path: '/app/profile', label: 'Profil', icon: User, group: 'account' },
      { path: '/app/security', label: 'Sécurité', icon: Lock, group: 'account' },
      { path: '/app/settings', label: 'Paramètres', icon: Settings, group: 'account' },
    ],
    [unreadNotifications],
  );

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return navItems.filter((item) => item.label.toLowerCase().includes(q)).slice(0, 6);
  }, [navItems, searchQuery]);

  const handleNav = (path: string) => {
    setDrawerOpen(false);
    setSearchQuery('');
    setSearchFocused(false);
    onNavigate(path);
  };

  const handleLogout = async () => {
    await logoutUser();
    handleNav('/');
  };

  const isVerified = profile?.kycStatus === 'VERIFIED' || profile?.emailVerified;
  const displayName =
    profile?.firstName || profile?.lastName
      ? `${profile.firstName} ${profile.lastName}`.trim()
      : 'Client BRIDGE';

  return (
    <div className="min-h-screen bg-[#F4F7FB] dark:bg-[#071121] night:bg-[#030916] text-[#061224] dark:text-slate-100 flex transition-colors">
      {/* Desktop Midnight Navy Sidebar */}
      <aside className="hidden lg:block w-[264px] shrink-0 sticky top-0 h-screen">
        <AppSidebarContent
          navItems={navItems}
          currentPath={currentPath}
          isAdmin={isAdmin}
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
            <AppSidebarContent
              navItems={navItems}
              currentPath={currentPath}
              isAdmin={isAdmin}
              onNav={handleNav}
              onLogout={handleLogout}
            />
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-[68px] bg-white/88 dark:bg-[#0A172D]/90 night:bg-[#050E1E]/90 backdrop-blur-xl border-b border-[#E2E9F5] dark:border-[#1C3154] night:border-[#162A4F] px-4 sm:px-6 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 flex-1 max-w-xl">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="lg:hidden p-2 border border-[#DCE5F4] dark:border-[#1C3154] rounded-full text-[#061224] dark:text-slate-200 hover:bg-[#EDF2FA] dark:hover:bg-[#132442] cursor-pointer shrink-0 transition-colors"
              aria-label="Menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="relative flex-1">
              <div className="flex items-center gap-2.5 bg-[#F4F7FB] dark:bg-[#091529] night:bg-[#040B19] border border-[#DCE5F4] dark:border-[#1C3154] rounded-full px-4 py-2 focus-within:bg-white dark:focus-within:bg-[#0D1A30] focus-within:border-[#1565FF] transition-colors">
                <Search className="w-4 h-4 text-[#6B7E9D] shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => setTimeout(() => setSearchFocused(false), 160)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && searchMatches[0]) {
                      e.preventDefault();
                      handleNav(searchMatches[0].path);
                    }
                  }}
                  placeholder="Rechercher une section ou un service..."
                  aria-label="Rechercher une fonction"
                  className="w-full text-[13.5px] bg-transparent text-[#061224] dark:text-slate-100 placeholder:text-[#7D90B0] focus:outline-none focus-visible:shadow-none border-0"
                />
              </div>

              {searchFocused && searchMatches.length > 0 && (
                <div className="absolute left-0 right-0 mt-2 bg-white dark:bg-[#0D1A30] border border-[#DCE5F4] dark:border-[#1C3154] rounded-[20px] shadow-[0_18px_40px_rgba(6,18,36,0.14)] py-1.5 z-40">
                  {searchMatches.map((match) => {
                    const Icon = match.icon;
                    return (
                      <button
                        key={match.path}
                        type="button"
                        onMouseDown={() => handleNav(match.path)}
                        className="w-full px-4 py-2.5 text-left text-xs font-medium text-[#061224] dark:text-slate-100 hover:bg-[#F4F7FB] dark:hover:bg-[#132442] flex items-center justify-between cursor-pointer transition-colors"
                      >
                        <span className="flex items-center gap-2.5">
                          <Icon className="w-4 h-4 text-[#1565FF] dark:text-sky-400" />
                          <span>{match.label}</span>
                        </span>
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <PWAInstallButton variant="header" />
            <ThemeSwitcher />

            <button
              type="button"
              onClick={() => handleNav('/app/notifications')}
              className="relative p-2.5 rounded-full border border-[#DCE5F4] dark:border-[#1C3154] bg-white dark:bg-[#0D1A30] hover:bg-[#F4F7FB] dark:hover:bg-[#132442] text-[#061224] dark:text-slate-200 cursor-pointer transition-colors"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifications > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-semibold flex items-center justify-center tabular-nums">
                  {unreadNotifications}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleNav('/app/profile')}
              className="flex items-center gap-2.5 pl-1 pr-2.5 py-1 rounded-full border border-transparent hover:border-[#DCE5F4] dark:hover:border-[#1C3154] hover:bg-[#F4F7FB] dark:hover:bg-[#132442] transition-colors cursor-pointer"
            >
              <img
                src={profile?.photoUrl || userAvatarImg}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded-full object-cover bg-slate-100 dark:bg-slate-800 border-2 border-[#EBF3FF] dark:border-[#1C3154] shrink-0"
              />
              <div className="hidden sm:block text-left min-w-0">
                <p className="text-xs font-semibold text-[#061224] dark:text-white truncate max-w-[140px]">
                  {displayName}
                </p>
                <p className="text-[11px] text-[#556682] dark:text-slate-400 truncate">
                  {isVerified ? 'Compte vérifié' : 'Compte actif'}
                </p>
              </div>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto pb-24 lg:pb-10 space-y-6">
          {children}
        </main>

        {/* Mobile Floating Midnight-Glass Dock */}
        <nav className="lg:hidden fixed bottom-3 inset-x-3 z-30 bg-[#061224]/95 backdrop-blur-xl border border-white/15 rounded-[24px] shadow-[0_14px_34px_rgba(6,18,36,0.34)] grid grid-cols-5 h-[60px] px-1.5 no-print">
          {[
            { path: '/app/dashboard', label: 'Accueil', icon: Home, accent: false },
            { path: '/app/transactions', label: 'Historique', icon: ListOrdered, accent: false },
            { path: '/app/send-money', label: 'Envoyer', icon: Send, accent: true },
            { path: '/app/payment-links', label: 'Liens', icon: QrCode, accent: false },
            { path: '/app/profile', label: 'Profil', icon: User, accent: false },
          ].map((tab) => {
            const Icon = tab.icon;
            const active =
              currentPath === tab.path ||
              (tab.path === '/app/dashboard' && currentPath === '/app') ||
              (tab.path !== '/app/dashboard' && currentPath.startsWith(tab.path + '/'));
            return (
              <button
                key={tab.path}
                type="button"
                onClick={() => handleNav(tab.path)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10.5px] rounded-[18px] my-1.5 transition-all cursor-pointer ${
                  active
                    ? 'bg-[#1565FF] text-white font-semibold shadow-[0_4px_14px_rgba(21,101,255,0.45)]'
                    : tab.accent
                      ? 'text-sky-300 font-semibold'
                      : 'text-slate-400 font-medium hover:text-white'
                }`}
              >
                <Icon className="w-[17px] h-[17px]" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
};
