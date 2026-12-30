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
  const groups: Array<{ id: NavItem['group']; items: NavItem[] }> = [
    { id: 'core', items: navItems.filter((i) => i.group === 'core') },
    { id: 'services', items: navItems.filter((i) => i.group === 'services') },
    { id: 'account', items: navItems.filter((i) => i.group === 'account') },
  ];

  return (
    <div className="flex flex-col h-full bg-gradient-to-b from-[#07193C] via-[#09204A] to-[#0B2659] dark:from-slate-900 dark:via-slate-900 dark:to-slate-950 night:from-[#030712] night:via-[#060D20] night:to-[#09122B] text-slate-200 border-r border-transparent dark:border-slate-800 night:border-[#162344]">
      <div className="px-5 py-4 border-b border-white/10 shrink-0">
        <button type="button" onClick={() => onNav('/')} className="cursor-pointer block text-left">
          <BrigeLogo variant="light" size="md" />
          <p className="mt-1 text-[11px] text-blue-200/80 tracking-wide">
            Espace Client · Afrique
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
                (item.path === '/app/dashboard' && currentPath === '/app') ||
                (item.path !== '/app/dashboard' && currentPath.startsWith(item.path + '/'));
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
        <PWAInstallButton variant="sidebar" />
        {isAdmin && (
          <button
            type="button"
            onClick={() => onNav('/admin/dashboard')}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-blue-100 bg-white/10 hover:bg-white/15 rounded-xl cursor-pointer transition-colors"
          >
            <Shield className="w-4 h-4 shrink-0" />
            <span>Console Administrateur</span>
          </button>
        )}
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
      { path: '/app/deposit', label: 'Recevoir / Déposer', icon: ArrowDownLeft, group: 'core' },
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
    <div className="min-h-screen bg-[#F3F6FB] dark:bg-[#0B1120] night:bg-[#040814] text-[#0B1F3A] dark:text-slate-100 night:text-slate-100 flex transition-colors">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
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
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setDrawerOpen(false)} />
          <aside className="relative w-72 max-w-[85vw] h-full z-10 shadow-xl">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="absolute top-4 right-4 p-1.5 text-slate-300 hover:text-white cursor-pointer z-20"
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
        <header className="sticky top-0 z-30 h-16 bg-white/95 dark:bg-slate-900/95 night:bg-[#080E1E]/95 backdrop-blur border-b border-slate-200/80 dark:border-slate-800 night:border-[#162344] px-4 sm:px-6 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 flex-1 max-w-xl">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="lg:hidden p-2 border border-slate-200 dark:border-slate-700 night:border-[#1E2E4F] rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              aria-label="Menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="relative flex-1">
              <div className="flex items-center gap-2.5 bg-slate-100/90 dark:bg-slate-800/80 night:bg-[#0B1224] border border-slate-200/80 dark:border-slate-700 night:border-[#1E2E4F] rounded-xl px-3.5 py-2 focus-within:bg-white dark:focus-within:bg-slate-800 night:focus-within:bg-[#111C36] focus-within:border-[#1D63ED] transition-colors">
                <Search className="w-4 h-4 text-slate-400 shrink-0" />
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
                  className="w-full text-sm bg-transparent text-[#0B1F3A] dark:text-slate-100 night:text-slate-100 placeholder:text-slate-400 focus:outline-none border-0"
                />
              </div>

              {searchFocused && searchMatches.length > 0 && (
                <div className="absolute left-0 right-0 mt-1.5 bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-700 night:border-[#1E2E4F] rounded-xl shadow-lg py-1.5 z-40">
                  {searchMatches.map((match) => {
                    const Icon = match.icon;
                    return (
                      <button
                        key={match.path}
                        type="button"
                        onMouseDown={() => handleNav(match.path)}
                        className="w-full px-3.5 py-2 text-left text-xs font-medium text-[#0B1F3A] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#111C36] flex items-center justify-between cursor-pointer"
                      >
                        <span className="flex items-center gap-2.5">
                          <Icon className="w-4 h-4 text-[#1D63ED]" />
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

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <PWAInstallButton variant="header" />
            <ThemeSwitcher />

            <button
              type="button"
              onClick={() => handleNav('/app/notifications')}
              className="relative p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 night:border-[#1E2E4F] bg-white dark:bg-slate-800 night:bg-[#0B1224] hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifications > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {unreadNotifications}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleNav('/app/profile')}
              className="flex items-center gap-2.5 pl-1 pr-2 py-1 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 night:hover:bg-[#111C36] transition-colors cursor-pointer"
            >
              <img
                src={profile?.photoUrl || userAvatarImg}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded-full object-cover bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0"
              />
              <div className="hidden sm:block text-left min-w-0">
                <p className="text-xs font-bold text-[#0B1F3A] dark:text-slate-100 truncate max-w-[140px]">
                  {displayName}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {isVerified ? 'Compte vérifié' : 'Compte actif'}
                </p>
              </div>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-7 max-w-[1440px] w-full mx-auto pb-20 lg:pb-8 space-y-5">
          {children}
        </main>

        {/* Mobile Bottom Navigation */}
        <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white dark:bg-slate-900 night:bg-[#080E1E] border-t border-slate-200 dark:border-slate-800 night:border-[#162344] grid grid-cols-5 h-14 no-print">
          {[
            { path: '/app/dashboard', label: 'Accueil', icon: Home, accent: false },
            { path: '/app/transactions', label: 'Transactions', icon: ListOrdered, accent: false },
            { path: '/app/send-money', label: 'Envoyer', icon: Send, accent: true },
            { path: '/app/payment-links', label: 'Liens', icon: QrCode, accent: false },
            { path: '/app/profile', label: 'Profil', icon: User, accent: false },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = currentPath === tab.path;
            return (
              <button
                key={tab.path}
                type="button"
                onClick={() => handleNav(tab.path)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
                  tab.accent
                    ? 'text-[#1D63ED] dark:text-blue-400 font-semibold'
                    : active
                      ? 'text-[#0B1F3A] dark:text-white font-semibold'
                      : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
};
