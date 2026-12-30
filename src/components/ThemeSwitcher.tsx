import React from 'react';
import { Moon, MoonStar, Sun } from 'lucide-react';
import { useTheme, type ThemeMode } from '../context/ThemeContext.tsx';

interface ThemeSwitcherProps {
  compact?: boolean;
  onDarkBg?: boolean;
}

const OPTIONS: Array<{
  mode: ThemeMode;
  label: string;
  title: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { mode: 'light', label: 'Clair', title: 'Mode Clair (Jour)', Icon: Sun },
  { mode: 'dark', label: 'Sombre', title: 'Mode Sombre', Icon: Moon },
  { mode: 'night', label: 'Nuit', title: 'Mode Nuit (Confort nocturne)', Icon: MoonStar },
];

export const ThemeSwitcher: React.FC<ThemeSwitcherProps> = ({
  compact = false,
  onDarkBg = false,
}) => {
  const { theme, setTheme } = useTheme();

  return (
    <div
      role="group"
      aria-label="Sélecteur de thème d’affichage"
      className={`inline-flex items-center gap-0.5 p-1 rounded-xl border transition-colors shrink-0 ${
        onDarkBg
          ? 'bg-slate-900/70 border-slate-700/80 text-slate-300'
          : 'bg-slate-100/90 border-slate-200/90 text-slate-600 dark:bg-slate-800/90 dark:border-slate-700 dark:text-slate-300 night:bg-[#0B1224] night:border-[#1E2E4F] night:text-slate-300'
      }`}
    >
      {OPTIONS.map(({ mode, label, title, Icon }) => {
        const active = theme === mode;
        return (
          <button
            key={mode}
            type="button"
            title={title}
            aria-label={title}
            aria-pressed={active}
            onClick={() => setTheme(mode)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              active
                ? mode === 'night'
                  ? 'bg-[#1D4ED8] text-white shadow-xs'
                  : 'bg-white text-[#0B1F3A] shadow-xs dark:bg-slate-700 dark:text-white night:bg-[#162344] night:text-white'
                : onDarkBg
                  ? 'text-slate-300 hover:text-white hover:bg-white/10'
                  : 'text-slate-600 hover:text-[#0B1F3A] dark:text-slate-300 dark:hover:text-white night:text-slate-300 night:hover:text-white'
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            {!compact && <span className="hidden xl:inline">{label}</span>}
          </button>
        );
      })}
    </div>
  );
};
