import React, { useState } from 'react';
import { Menu, X } from 'lucide-react';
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

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#0B1120] night:bg-[#040814] text-slate-900 dark:text-slate-100 night:text-slate-100 transition-colors">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-white/95 dark:bg-slate-900/95 night:bg-[#080E1E]/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 night:border-[#162344]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => handleLink('/')}
            className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] rounded-md cursor-pointer"
          >
            <BrigeLogo size="md" />
          </button>

          {/* Zone 2: 5 concise single-line text nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            {navLinks.map((item) => (
              <button
                key={item.path}
                type="button"
                onClick={() => handleLink(item.path)}
                className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#0B1F3A] dark:hover:text-white hover:underline underline-offset-4 cursor-pointer ${
                  currentPath === item.path ? 'text-[#0B1F3A] dark:text-white font-semibold' : ''
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 Primary Action + Mobile Toggle */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() =>
                handleLink(firebaseUser ? (isAdmin ? '/admin/dashboard' : '/app/dashboard') : '/register')
              }
              className="hidden sm:inline-flex items-center px-4 py-2 text-sm font-semibold text-white bg-[#0B1F3A] dark:bg-[#1D63ED] rounded-lg hover:bg-[#1D4ED8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{firebaseUser ? 'Mon espace' : 'Créer un compte'}</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileOpen((prev) => !prev)}
              className="md:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Menu de navigation"
            >
              <span>{mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}</span>
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="md:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 night:bg-[#080E1E] px-4 py-4 space-y-2">
            {navLinks.map((item) => (
              <button
                key={item.path}
                type="button"
                onClick={() => handleLink(item.path)}
                className="block w-full text-left px-3 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => handleLink('/faq')}
              className="block w-full text-left px-3 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              FAQ
            </button>
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Thème</span>
              <ThemeSwitcher />
            </div>
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-col gap-2">
              <PWAInstallButton variant="card" />
              <button
                type="button"
                onClick={() => handleLink('/login')}
                className="w-full py-2.5 text-sm font-semibold border border-slate-300 dark:border-slate-700 text-[#0B1F3A] dark:text-slate-100 rounded-lg cursor-pointer"
              >
                Se connecter
              </button>
              <button
                type="button"
                onClick={() => handleLink(firebaseUser ? '/app/dashboard' : '/register')}
                className="w-full py-2.5 text-sm font-semibold bg-[#0B1F3A] dark:bg-[#1D63ED] text-white rounded-lg cursor-pointer"
              >
                <span>{firebaseUser ? 'Ouvrir mon espace' : 'Créer un compte'}</span>
              </button>
            </div>
          </div>
        )}
      </header>

      <main className="flex-1">{children}</main>

      {/* Quiet Institutional Footer */}
      <footer className="bg-[#0B1F3A] text-slate-300 border-t border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 grid grid-cols-1 md:grid-cols-4 gap-10">
          <div className="md:col-span-1">
            <BrigeLogo variant="light" size="md" />
            <p className="mt-3 text-sm text-slate-300 leading-relaxed">
              Facilitez vos transferts d’argent en Afrique.
            </p>
            <p className="mt-4 text-xs text-slate-400">
              Infrastructure panafricaine de paiements, portefeuilles multi-devises et liens QR.
            </p>
          </div>

          <div>
            <h4 className="text-sm font-semibold text-white mb-3">Plateforme</h4>
            <ul className="space-y-2 text-sm">
              <li>
                <button type="button" onClick={() => handleLink('/about')} className="hover:text-white cursor-pointer">
                  À propos de BRIDGE
                </button>
              </li>
              <li>
                <button type="button" onClick={() => handleLink('/how-it-works')} className="hover:text-white cursor-pointer">
                  Comment ça marche
                </button>
              </li>
              <li>
                <button type="button" onClick={() => handleLink('/countries')} className="hover:text-white cursor-pointer">
                  Pays disponibles
                </button>
              </li>
              <li>
                <button type="button" onClick={() => handleLink('/pricing')} className="hover:text-white cursor-pointer">
                  Tarifs et corridors
                </button>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="text-sm font-semibold text-white mb-3">Accès & Aide</h4>
            <ul className="space-y-2 text-sm">
              <li>
                <button type="button" onClick={() => handleLink('/register')} className="hover:text-white cursor-pointer">
                  Créer un compte
                </button>
              </li>
              <li>
                <button type="button" onClick={() => handleLink('/login')} className="hover:text-white cursor-pointer">
                  Connexion utilisateur
                </button>
              </li>
              <li>
                <button type="button" onClick={() => handleLink('/faq')} className="hover:text-white cursor-pointer">
                  Questions fréquentes
                </button>
              </li>
              <li>
                <button type="button" onClick={() => handleLink('/contact')} className="hover:text-white cursor-pointer">
                  Contacter le support
                </button>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="text-sm font-semibold text-white mb-3">Conformité & Légal</h4>
            <ul className="space-y-2 text-sm">
              <li>
                <button type="button" onClick={() => handleLink('/terms')} className="hover:text-white cursor-pointer">
                  Conditions générales
                </button>
              </li>
              <li>
                <button type="button" onClick={() => handleLink('/privacy')} className="hover:text-white cursor-pointer">
                  Politique de confidentialité
                </button>
              </li>
              <li>
                <button type="button" onClick={() => handleLink('/refund-policy')} className="hover:text-white cursor-pointer">
                  Politique de remboursement
                </button>
              </li>
              <li>
                <button type="button" onClick={() => handleLink('/admin/login')} className="hover:text-white cursor-pointer">
                  Accès administration
                </button>
              </li>
            </ul>
          </div>
        </div>
        <div className="border-t border-slate-800/80 py-5 px-4 sm:px-6 text-xs text-slate-400 max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <span>© {new Date().getFullYear()} BRIDGE. Tous droits réservés.</span>
          <div className="flex items-center gap-4 flex-wrap justify-center">
            <span>Dakar · Abidjan · Douala · Lagos · Nairobi</span>
            <ThemeSwitcher onDarkBg />
          </div>
        </div>
      </footer>
    </div>
  );
};
