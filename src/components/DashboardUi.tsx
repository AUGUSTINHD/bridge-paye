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
  { iconBg: string; iconText: string; accentBar: string }
> = {
  blue: {
    iconBg: 'bg-[#EBF3FF] dark:bg-[#1565FF]/15 night:bg-[#1565FF]/20',
    iconText: 'text-[#1565FF] dark:text-sky-400',
    accentBar: 'from-[#2575FF] to-[#1565FF]',
  },
  emerald: {
    iconBg: 'bg-emerald-50 dark:bg-emerald-500/15 night:bg-emerald-500/20',
    iconText: 'text-emerald-600 dark:text-emerald-400',
    accentBar: 'from-emerald-400 to-emerald-600',
  },
  violet: {
    // Remapped to BRIDGE Signature Ocean Cyan / Deep Sky
    iconBg: 'bg-sky-50 dark:bg-sky-500/15 night:bg-sky-500/20',
    iconText: 'text-[#0284C7] dark:text-cyan-400',
    accentBar: 'from-sky-400 to-[#0284C7]',
  },
  amber: {
    iconBg: 'bg-amber-50 dark:bg-amber-500/15 night:bg-amber-500/20',
    iconText: 'text-amber-600 dark:text-amber-400',
    accentBar: 'from-amber-400 to-amber-600',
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
          className="group relative overflow-hidden rounded-[24px] bg-white dark:bg-[#0D1A30] night:bg-[#081226] border border-[#E2E9F5] dark:border-[#1C3154] night:border-[#162A4F] p-5 sm:p-6 shadow-[0_6px_24px_rgba(6,18,36,0.04)] dark:shadow-none transition-all duration-200 hover:-translate-y-0.5 hover:border-[#BFD5FA] dark:hover:border-[#2B4A7E] hover:shadow-[0_14px_30px_rgba(6,18,36,0.07)]"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[12.5px] font-medium text-[#556682] dark:text-slate-400 truncate">
                {item.label}
              </p>
              <p className="mt-2.5 text-[22px] sm:text-[24px] font-display font-semibold tracking-[-0.03em] text-[#061224] dark:text-white tabular-nums truncate">
                {item.value}
              </p>
              <div className="mt-2 text-[12px] text-[#556682] dark:text-slate-400 truncate">
                {item.subtext}
              </div>
            </div>
            <div
              className={`w-11 h-11 rounded-[16px] ${style.iconBg} ${style.iconText} flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105`}
            >
              <Icon className="w-5 h-5" />
            </div>
          </div>
          <div
            className={`mt-4 h-[3px] w-10 rounded-full bg-gradient-to-r ${style.accentBar} opacity-75`}
          />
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
    <div className="flex items-center gap-4 min-w-0">
      <div
        className="w-12 h-12 rounded-[16px] text-white flex items-center justify-center shrink-0 shadow-[0_8px_20px_rgba(21,101,255,0.24)]"
        style={{
          backgroundImage: 'linear-gradient(145deg, #2575FF 0%, #1565FF 55%, #0A43C4 100%)',
        }}
      >
        <Icon className="w-5 h-5" />
      </div>
      <div className="min-w-0">
        <h1 className="font-display text-[22px] sm:text-[26px] font-semibold text-[#061224] dark:text-white tracking-[-0.03em] truncate">
          {title}
        </h1>
        <p className="text-[13px] sm:text-[14px] text-[#556682] dark:text-slate-400 mt-0.5 truncate">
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
  <div className="bg-white dark:bg-[#0D1A30] night:bg-[#081226] border border-[#E2E9F5] dark:border-[#1C3154] night:border-[#162A4F] rounded-[22px] p-3.5 sm:p-4 flex flex-col md:flex-row md:items-center gap-3 shadow-[0_6px_24px_rgba(6,18,36,0.035)] dark:shadow-none">
    {typeof searchValue === 'string' && onSearchChange && (
      <div className="flex-1 flex items-center gap-2.5 bg-[#F4F7FB] dark:bg-[#091529] night:bg-[#050D1E] border border-[#DCE5F4] dark:border-[#1E355C] night:border-[#162A4F] rounded-full px-4 py-2.5 focus-within:border-[#1565FF] focus-within:bg-white dark:focus-within:bg-[#0D1A30] transition-colors">
        <Search className="w-4 h-4 text-[#6B7E9D] shrink-0" />
        <input
          type="text"
          value={searchValue}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={searchPlaceholder}
          className="w-full text-[13.5px] bg-transparent text-[#061224] dark:text-slate-100 placeholder:text-[#7D90B0] focus:outline-none focus-visible:shadow-none border-0"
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
  <div className="bg-white dark:bg-[#0D1A30] night:bg-[#081226] border border-[#E2E9F5] dark:border-[#1C3154] night:border-[#162A4F] rounded-[24px] shadow-[0_6px_24px_rgba(6,18,36,0.04)] dark:shadow-none overflow-hidden">
    <div className="px-6 py-4.5 border-b border-[#EDF2FA] dark:border-[#182B4B] night:border-[#122444] flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h2 className="font-display text-[15.5px] font-semibold text-[#061224] dark:text-white tracking-[-0.02em] truncate">
          {title}
        </h2>
        {subtitle && (
          <p className="text-[12.5px] text-[#556682] dark:text-slate-400 mt-0.5 truncate">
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
  <div className="py-14 px-6 text-center space-y-3.5">
    <div className="w-12 h-12 rounded-[16px] bg-[#EBF3FF] dark:bg-[#132442] night:bg-[#0E1C38] text-[#1565FF] dark:text-sky-400 flex items-center justify-center mx-auto">
      <Icon className="w-5 h-5" />
    </div>
    <p className="text-[14px] text-[#556682] dark:text-slate-400 max-w-md mx-auto leading-relaxed">
      {message}
    </p>
    {action}
  </div>
);
