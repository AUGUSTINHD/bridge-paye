import React from 'react';
import { Search } from 'lucide-react';

export type DashboardKpiTone = 'blue' | 'emerald' | 'violet' | 'amber';

export interface DashboardKpiItem {
  label: string;
  value: string | number;
  subtext: React.ReactNode;
  tone: DashboardKpiTone;
  icon: React.ComponentType<{ className?: string }>;
}

const TONE_STYLES: Record<DashboardKpiTone, { gradient: string; waveStroke: string; waveFill: string }> = {
  blue: {
    gradient: 'from-[#1D63ED] via-[#1B57D4] to-[#1342A8]',
    waveStroke: 'rgba(191, 219, 254, 0.75)',
    waveFill: 'rgba(255, 255, 255, 0.14)',
  },
  emerald: {
    gradient: 'from-[#10B981] via-[#0EA371] to-[#058259]',
    waveStroke: 'rgba(167, 243, 208, 0.78)',
    waveFill: 'rgba(255, 255, 255, 0.14)',
  },
  violet: {
    gradient: 'from-[#9361F7] via-[#7F4BE8] to-[#6532CA]',
    waveStroke: 'rgba(221, 214, 254, 0.78)',
    waveFill: 'rgba(255, 255, 255, 0.14)',
  },
  amber: {
    gradient: 'from-[#FBBF24] via-[#F59E0B] to-[#D97706]',
    waveStroke: 'rgba(254, 243, 199, 0.8)',
    waveFill: 'rgba(255, 255, 255, 0.16)',
  },
};

export const DashboardKpiStrip: React.FC<{ items: DashboardKpiItem[] }> = ({ items }) => (
  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
    {items.map((item) => {
      const Icon = item.icon;
      const style = TONE_STYLES[item.tone];
      return (
        <div
          key={item.label}
          className={`relative overflow-hidden rounded-2xl bg-gradient-to-br ${style.gradient} p-5 text-white shadow-sm`}
        >
          <div className="relative z-10 flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-white/18 border border-white/20 flex items-center justify-center shrink-0">
              <Icon className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-white/85 truncate">{item.label}</p>
              <p className="mt-1 text-xl sm:text-2xl font-display font-extrabold tracking-tight font-mono tabular-nums truncate">
                {item.value}
              </p>
              <p className="mt-1 text-[11px] font-medium text-white/90 truncate">{item.subtext}</p>
            </div>
          </div>

          <svg
            viewBox="0 0 120 42"
            fill="none"
            className="pointer-events-none absolute -bottom-0.5 right-0 w-28 h-11 opacity-85"
            aria-hidden="true"
          >
            <path
              d="M4 38 L24 27 L40 31 L62 17 L82 22 L104 8 L120 12 L120 42 L4 42 Z"
              fill={style.waveFill}
            />
            <path
              d="M4 38 L24 27 L40 31 L62 17 L82 22 L104 8 L120 12"
              stroke={style.waveStroke}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      );
    })}
  </div>
);

interface DashboardPageHeaderProps {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  subtitle: string;
  actions?: React.ReactNode;
}

export const DashboardPageHeader: React.FC<DashboardPageHeaderProps> = ({
  icon: Icon,
  title,
  subtitle,
  actions,
}) => (
  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
    <div className="flex items-center gap-3.5 min-w-0">
      <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#1D63ED] to-[#0B3AA8] text-white flex items-center justify-center shadow-sm shrink-0">
        <Icon className="w-5 h-5" />
      </div>
      <div className="min-w-0">
        <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#0B1F3A] dark:text-slate-100 night:text-slate-100 tracking-tight truncate">
          {title}
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 night:text-slate-400 mt-0.5 truncate">
          {subtitle}
        </p>
      </div>
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>}
  </div>
);

interface DashboardFilterBarProps {
  searchValue?: string;
  onSearchChange?: (val: string) => void;
  searchPlaceholder?: string;
  filters?: React.ReactNode;
}

export const DashboardFilterBar: React.FC<DashboardFilterBarProps> = ({
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Rechercher...',
  filters,
}) => (
  <div className="bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200/90 dark:border-slate-700/80 night:border-[#1E2E4F] rounded-2xl p-3.5 flex flex-col md:flex-row md:items-center gap-3 shadow-xs">
    {typeof searchValue === 'string' && onSearchChange && (
      <div className="flex-1 flex items-center gap-2.5 bg-slate-50 dark:bg-slate-800/80 night:bg-[#070D1B] border border-slate-200 dark:border-slate-700 night:border-[#1E2E4F] rounded-xl px-3.5 py-2 focus-within:border-[#1D63ED] focus-within:bg-white dark:focus-within:bg-slate-800 night:focus-within:bg-[#0F182F] transition-colors">
        <Search className="w-4 h-4 text-slate-400 shrink-0" />
        <input
          type="text"
          value={searchValue}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={searchPlaceholder}
          className="w-full text-sm bg-transparent text-[#0B1F3A] dark:text-slate-100 night:text-slate-100 placeholder:text-slate-400 focus:outline-none border-0"
        />
      </div>
    )}
    {filters && <div className="flex flex-wrap items-center gap-2">{filters}</div>}
  </div>
);

interface DashboardPanelCardProps {
  title: string;
  subtitle?: string;
  rightAction?: React.ReactNode;
  children: React.ReactNode;
  noPadding?: boolean;
}

export const DashboardPanelCard: React.FC<DashboardPanelCardProps> = ({
  title,
  subtitle,
  rightAction,
  children,
  noPadding = false,
}) => (
  <div className="bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200/90 dark:border-slate-700/80 night:border-[#1E2E4F] rounded-2xl shadow-xs overflow-hidden">
    <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 night:border-[#162344] flex items-center justify-between gap-3">
      <div className="min-w-0">
        <h2 className="font-display text-base font-bold text-[#0B1F3A] dark:text-slate-100 night:text-slate-100 truncate">
          {title}
        </h2>
        {subtitle && (
          <p className="text-xs text-slate-500 dark:text-slate-400 night:text-slate-400 mt-0.5 truncate">
            {subtitle}
          </p>
        )}
      </div>
      {rightAction && <div className="shrink-0">{rightAction}</div>}
    </div>
    <div className={noPadding ? '' : 'p-5'}>{children}</div>
  </div>
);

export const DashboardEmptyState: React.FC<{
  icon: React.ComponentType<{ className?: string }>;
  message: string;
  action?: React.ReactNode;
}> = ({ icon: Icon, message, action }) => (
  <div className="py-12 px-6 text-center space-y-3">
    <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 night:bg-[#111C36] text-slate-400 flex items-center justify-center mx-auto">
      <Icon className="w-5 h-5" />
    </div>
    <p className="text-sm text-slate-500 dark:text-slate-400 night:text-slate-400 max-w-md mx-auto">
      {message}
    </p>
    {action}
  </div>
);
