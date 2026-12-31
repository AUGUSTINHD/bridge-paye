import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../lib/usePWAInstall.ts';

interface PWAInstallButtonProps {
  variant?: 'sidebar' | 'card' | 'header';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'header' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const baseClass =
    variant === 'sidebar'
      ? 'w-full flex items-center gap-2.5 px-3 py-2.5 text-xs font-semibold text-[#1D63ED] dark:text-blue-400 bg-[#EEF4FF] dark:bg-[#1D63ED]/15 hover:bg-blue-100/80 dark:hover:bg-[#1D63ED]/25 rounded-[12px] cursor-pointer transition-colors'
      : variant === 'card'
        ? 'inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-[#1D63ED] text-white rounded-[12px] hover:bg-[#0B1F3A] transition-colors cursor-pointer'
        : 'hidden sm:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-slate-200/80 dark:border-slate-700 night:border-[#192847] bg-white dark:bg-[#111829] night:bg-[#0A1122] text-[#0B1F3A] dark:text-slate-100 rounded-[12px] hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap';

  if (isInstallable) {
    return (
      <button type="button" onClick={install} className={baseClass}>
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>Installer l’app</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button type="button" onClick={() => setShowIOSGuide(true)} className={baseClass}>
          <Smartphone className="w-3.5 h-3.5 shrink-0" />
          <span>Installer sur iPhone</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 p-6 shadow-xl text-left">
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-base font-bold text-[#0B1F3A] dark:text-slate-100">
                  Installer BRIDGE sur iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                  aria-label="Fermer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="mt-3 space-y-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed list-decimal list-inside">
                <li>Appuyez sur le bouton <strong>Partager</strong> dans la barre Safari.</li>
                <li>Faites défiler puis sélectionnez <strong>Sur l’écran d’accueil</strong>.</li>
                <li>Confirmez en appuyant sur <strong>Ajouter</strong>.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-xl bg-[#0B1F3A] dark:bg-[#1D63ED] py-2.5 text-xs font-bold text-white cursor-pointer"
              >
                Compris
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-16 lg:bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Hors ligne — données en cache affichées</span>
    </div>
  );
};
