import React, { useState } from 'react';
import { ArrowRight, Menu, X } from 'lucide-react';
import { BrigeLogo } from './BrigeLogo.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import { ThemeSwitcher } from './ThemeSwitcher.tsx';
import { useAuth } from '../context/AuthContext.tsx';

interface PublicLayoutProps {
  currentPath: string;
  onNavigate: (path: string) => void;
  children: React.ReactNode;
}

export const PublicLayout: React.FC<PublicLayoutProps> = ({
  currentPath,
  onNavigate,
  children,
}) => {
  const { firebaseUser, isAdmin } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navLinks = [
    { path: '/about', label: 'À propos' },
    { path: '/how-it-works', label: 'Fonctionnement' },
    { path: '/countries', label: 'Pays' },
    { path: '/pricing', label: 'Tarifs' },
    { path: '/contact', label: 'Contact' },
  ];

  const handleLink = (path: string) => {
    setMobileOpen(false);
    onNavigate(path);
  };

  const dashboardTarget = isAdmin ? '/admin/dashboard' : '/app/dashboard';

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F7FB] dark:bg-[#071121] night:bg-[#030916] text-[#061224] dark:text-slate-100 transition-colors">
      {/* Floating Pill Glass Top Bar */}
      <header className="sticky top-0 z-40 px-3 pt-3 pb-2 sm:px-6">
        <div className="max-w-[1240px] mx-auto rounded-full border border-[#DCE5F4]/90 dark:border-[#1C3154] bg-white/90 dark:bg-[#0B172C]/90 backdrop-blur-xl px-4 sm:px-6 h-[62px] flex items-center justify-between gap-6 shadow-[0_10px_30px_rgba(6,18,36,0.06)]">
          {/* Brand */}
          <button
            type="button"
            onClick={() => handleLink('/')}
            className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1565FF] rounded-lg cursor-pointer"
          >
            <BrigeLogo size="md" />
          </button>

          {/* Center Navigation */}
          <nav className="hidden md:flex items-center gap-7 text-[14px] font-medium text-[#556682] dark:text-slate-300">
            {navLinks.map((item) => (
              <button
                key={item.path}
                type="button"
                onClick={() => handleLink(item.path)}
                className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  currentPath === item.path
                    ? 'text-[#1565FF] dark:text-sky-400 font-semibold'
                    : 'hover:text-[#061224] dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Right Action */}
          <div className="flex items-center gap-2.5 shrink-0">
            {!firebaseUser && (
              <button
                type="button"
                onClick={() => handleLink('/login')}
                className="hidden sm:inline-flex items-center px-4 py-2 text-[14px] font-medium text-[#061224] dark:text-slate-200 hover:bg-[#EDF2FA] dark:hover:bg-[#132442] rounded-full transition-colors cursor-pointer"
              >
                Connexion
              </button>
            )}
            <button
              type="button"
              onClick={() => handleLink(firebaseUser ? dashboardTarget : '/register')}
              className="hidden sm:inline-flex items-center gap-1.5 px-5 py-2.5 text-[14px] font-semibold text-white rounded-full bridge-electric-btn whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{firebaseUser ? 'Mon espace' : 'Commencer'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setMobileOpen((prev) => !prev)}
              className="md:hidden p-2 rounded-full border border-[#DCE5F4] dark:border-[#1C3154] text-[#061224] dark:text-slate-200 hover:bg-[#EDF2FA] dark:hover:bg-[#132442] cursor-pointer transition-colors"
              aria-label="Menu de navigation"
            >
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="md:hidden max-w-[1240px] mx-auto mt-2.5 rounded-[26px] border border-[#DCE5F4] dark:border-[#1C3154] bg-white/95 dark:bg-[#0D1A30]/95 backdrop-blur-xl px-4 py-4 space-y-1.5 shadow-[0_20px_44px_rgba(6,18,36,0.16)]">
            {navLinks.map((item) => (
              <button
                key={item.path}
                type="button"
                onClick={() => handleLink(item.path)}
                className={`block w-full text-left px-4 py-2.5 text-sm font-medium rounded-2xl transition-colors cursor-pointer ${
                  currentPath === item.path
                    ? 'bg-[#EBF3FF] dark:bg-[#1565FF]/20 text-[#1565FF] dark:text-sky-400 font-semibold'
                    : 'text-[#061224] dark:text-slate-200 hover:bg-[#F4F7FB] dark:hover:bg-[#132442]'
                }`}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => handleLink('/faq')}
              className="block w-full text-left px-4 py-2.5 text-sm font-medium text-[#061224] dark:text-slate-200 rounded-2xl hover:bg-[#F4F7FB] dark:hover:bg-[#132442] cursor-pointer"
            >
              FAQ
            </button>
            <div className="pt-3 mt-2 border-t border-[#E2E9F5] dark:border-[#1C3154] flex items-center justify-between gap-2 px-1">
              <span className="text-xs font-medium text-[#556682] dark:text-slate-400">Apparence</span>
              <ThemeSwitcher />
            </div>
            <div className="pt-3 mt-2 border-t border-[#E2E9F5] dark:border-[#1C3154] flex flex-col gap-2">
              <PWAInstallButton variant="card" />
              {!firebaseUser && (
                <button
                  type="button"
                  onClick={() => handleLink('/login')}
                  className="w-full py-2.5 text-sm font-semibold border border-[#DCE5F4] dark:border-[#1C3154] text-[#061224] dark:text-slate-100 rounded-full hover:bg-[#F4F7FB] dark:hover:bg-[#132442] transition-colors cursor-pointer"
                >
                  Se connecter
                </button>
              )}
              <button
                type="button"
                onClick={() => handleLink(firebaseUser ? dashboardTarget : '/register')}
                className="w-full py-2.5 text-sm font-semibold rounded-full bridge-electric-btn cursor-pointer"
              >
                <span>{firebaseUser ? 'Ouvrir mon espace' : 'Créer un compte'}</span>
              </button>
            </div>
          </div>
        )}
      </header>

      <main className="flex-1">{children}</main>

      {/* BRIDGE Midnight Navy Rounded Footer */}
      <footer className="px-3 pb-4 pt-6 sm:px-4">
        <div
          className="max-w-[1408px] mx-auto rounded-[32px] overflow-hidden text-slate-300 border border-[#14294D]"
          style={{
            background: 'linear-gradient(145deg, #061224 0%, #0A1D3D 58%, #0E2954 100%)',
          }}
        >
          <div className="max-w-[1240px] mx-auto px-6 sm:px-10 py-14 grid grid-cols-1 md:grid-cols-4 gap-10">
            <div className="md:col-span-1">
              <BrigeLogo variant="light" size="md" />
              <p className="mt-4 text-sm text-white/85 leading-relaxed">
                Facilitez vos transferts et encaissements partout en Afrique.
              </p>
              <p className="mt-3 text-xs text-slate-400 leading-relaxed">
                Infrastructure panafricaine de paiements, portefeuilles multi-devises et liens QR.
              </p>
            </div>

            <div>
              <h4 className="font-display text-sm font-semibold text-white mb-4">Plateforme</h4>
              <ul className="space-y-2.5 text-sm text-slate-300/90">
                {[
                  { path: '/about', label: 'À propos de BRIDGE' },
                  { path: '/how-it-works', label: 'Comment ça marche' },
                  { path: '/countries', label: 'Pays disponibles' },
                  { path: '/pricing', label: 'Tarifs et corridors' },
                ].map((item) => (
                  <li key={item.path}>
                    <button
                      type="button"
                      onClick={() => handleLink(item.path)}
                      className="hover:text-sky-300 transition-colors cursor-pointer"
                    >
                      {item.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h4 className="font-display text-sm font-semibold text-white mb-4">Accès &amp; Aide</h4>
              <ul className="space-y-2.5 text-sm text-slate-300/90">
                {[
                  { path: '/register', label: 'Créer un compte' },
                  { path: '/login', label: 'Connexion utilisateur' },
                  { path: '/faq', label: 'Questions fréquentes' },
                  { path: '/contact', label: 'Contacter le support' },
                ].map((item) => (
                  <li key={item.path}>
                    <button
                      type="button"
                      onClick={() => handleLink(item.path)}
                      className="hover:text-sky-300 transition-colors cursor-pointer"
                    >
                      {item.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h4 className="font-display text-sm font-semibold text-white mb-4">Conformité &amp; Légal</h4>
              <ul className="space-y-2.5 text-sm text-slate-300/90">
                {[
                  { path: '/terms', label: 'Conditions générales' },
                  { path: '/privacy', label: 'Politique de confidentialité' },
                  { path: '/refund-policy', label: 'Politique de remboursement' },
                  { path: '/admin/login', label: 'Accès administration' },
                ].map((item) => (
                  <li key={item.path}>
                    <button
                      type="button"
                      onClick={() => handleLink(item.path)}
                      className="hover:text-sky-300 transition-colors cursor-pointer"
                    >
                      {item.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className="border-t border-white/10 py-5 px-6 sm:px-10 text-xs text-slate-400 max-w-[1240px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
            <span>© {new Date().getFullYear()} BRIDGE. Tous droits réservés.</span>
            <div className="flex items-center gap-4 flex-wrap justify-center">
              <span>Dakar · Abidjan · Douala · Lagos · Nairobi</span>
              <ThemeSwitcher onDarkBg />
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
};
