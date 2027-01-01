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
      className={`inline-flex items-center gap-0.5 p-1 rounded-full border transition-colors shrink-0 ${
        onDarkBg
          ? 'bg-white/10 border-white/15 text-slate-200 backdrop-blur-md'
          : 'bg-[#EDF2FA] border-[#DCE5F4] text-[#556682] dark:bg-[#0D1A30] dark:border-[#1C3154] dark:text-slate-300 night:bg-[#081226] night:border-[#162A4F] night:text-slate-300'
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
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold rounded-full transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              active
                ? mode === 'night'
                  ? 'bg-[#1565FF] text-white shadow-[0_2px_8px_rgba(21,101,255,0.35)]'
                  : 'bg-white text-[#061224] shadow-[0_2px_8px_rgba(6,18,36,0.08)] dark:bg-[#1565FF] dark:text-white night:bg-[#1565FF] night:text-white'
                : onDarkBg
                  ? 'text-white/75 hover:text-white hover:bg-white/10'
                  : 'text-[#556682] hover:text-[#061224] dark:text-slate-400 dark:hover:text-white night:text-slate-400 night:hover:text-white'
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
