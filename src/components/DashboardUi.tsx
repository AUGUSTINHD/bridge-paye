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

const TONE_STYLES: Record<
  DashboardKpiTone,
  { iconBg: string; iconText: string; accentText: string }
> = {
  blue: {
    iconBg: 'bg-[#EEF4FF] dark:bg-[#1D63ED]/15 night:bg-[#1D63ED]/20',
    iconText: 'text-[#1D63ED] dark:text-blue-400',
    accentText: 'text-[#1D63ED] dark:text-blue-400',
  },
  emerald: {
    iconBg: 'bg-emerald-50 dark:bg-emerald-500/15 night:bg-emerald-500/20',
    iconText: 'text-emerald-600 dark:text-emerald-400',
    accentText: 'text-emerald-700 dark:text-emerald-400',
  },
  violet: {
    iconBg: 'bg-indigo-50 dark:bg-indigo-500/15 night:bg-indigo-500/20',
    iconText: 'text-indigo-600 dark:text-indigo-400',
    accentText: 'text-indigo-600 dark:text-indigo-400',
  },
  amber: {
    iconBg: 'bg-amber-50 dark:bg-amber-500/15 night:bg-amber-500/20',
    iconText: 'text-amber-600 dark:text-amber-400',
    accentText: 'text-amber-700 dark:text-amber-400',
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
          className="rounded-[20px] bg-white dark:bg-[#111829] night:bg-[#0A1122] border border-slate-200/75 dark:border-slate-800/90 night:border-[#192847] p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)] dark:shadow-none transition-all duration-150 hover:border-slate-300/90 dark:hover:border-slate-700"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                {item.label}
              </p>
              <p className="mt-2 text-xl sm:text-[22px] font-display font-semibold tracking-tight text-[#0B1F3A] dark:text-slate-100 tabular-nums truncate">
                {item.value}
              </p>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                {item.subtext}
              </p>
            </div>
            <div
              className={`w-10 h-10 rounded-[14px] ${style.iconBg} ${style.iconText} flex items-center justify-center shrink-0`}
            >
              <Icon className="w-[18px] h-[18px]" />
            </div>
          </div>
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
  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-1">
    <div className="flex items-center gap-3.5 min-w-0">
      <div className="w-11 h-11 rounded-[14px] bg-[#EEF4FF] dark:bg-[#1D63ED]/15 night:bg-[#1D63ED]/20 text-[#1D63ED] dark:text-blue-400 border border-blue-100/80 dark:border-blue-500/20 flex items-center justify-center shrink-0">
        <Icon className="w-5 h-5" />
      </div>
      <div className="min-w-0">
        <h1 className="font-display text-xl sm:text-2xl font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-slate-100 tracking-tight truncate">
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
  <div className="bg-white dark:bg-[#111829] night:bg-[#0A1122] border border-slate-200/75 dark:border-slate-800/90 night:border-[#192847] rounded-[18px] p-3.5 flex flex-col md:flex-row md:items-center gap-3 shadow-[0_4px_20px_rgba(11,31,58,0.035)] dark:shadow-none">
    {typeof searchValue === 'string' && onSearchChange && (
      <div className="flex-1 flex items-center gap-2.5 bg-[#F7F8FC] dark:bg-[#0E1627] night:bg-[#070D1B] border border-slate-200/80 dark:border-slate-700/80 night:border-[#192847] rounded-[12px] px-3.5 py-2.5 focus-within:border-[#1D63ED] focus-within:bg-white dark:focus-within:bg-[#111829] night:focus-within:bg-[#0F182F] transition-colors">
        <Search className="w-4 h-4 text-slate-400 shrink-0" />
        <input
          type="text"
          value={searchValue}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={searchPlaceholder}
          className="w-full text-sm bg-transparent text-[#0B1F3A] dark:text-slate-100 night:text-slate-100 placeholder:text-slate-400 focus:outline-none focus-visible:shadow-none border-0"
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
  <div className="bg-white dark:bg-[#111829] night:bg-[#0A1122] border border-slate-200/75 dark:border-slate-800/90 night:border-[#192847] rounded-[20px] shadow-[0_4px_20px_rgba(11,31,58,0.04)] dark:shadow-none overflow-hidden">
    <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800/80 night:border-[#162344] flex items-center justify-between gap-3">
      <div className="min-w-0">
        <h2 className="font-display text-[15px] font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-slate-100 truncate">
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
    <div className={noPadding ? '' : 'p-6'}>{children}</div>
  </div>
);

export const DashboardEmptyState: React.FC<{
  icon: React.ComponentType<{ className?: string }>;
  message: string;
  action?: React.ReactNode;
}> = ({ icon: Icon, message, action }) => (
  <div className="py-12 px-6 text-center space-y-3">
    <div className="w-11 h-11 rounded-[14px] bg-[#F2F5FA] dark:bg-slate-800 night:bg-[#101B33] text-slate-400 flex items-center justify-center mx-auto">
      <Icon className="w-5 h-5" />
    </div>
    <p className="text-sm text-slate-500 dark:text-slate-400 night:text-slate-400 max-w-md mx-auto leading-relaxed">
      {message}
    </p>
    {action}
  </div>
);
