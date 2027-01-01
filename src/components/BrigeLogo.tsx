import React from 'react';

interface BrigeLogoProps {
  variant?: 'dark' | 'light';
  size?: 'sm' | 'md' | 'lg';
}

export const BrigeLogo: React.FC<BrigeLogoProps> = ({ variant = 'dark', size = 'md' }) => {
  const textColor =
    variant === 'light'
      ? 'text-white'
      : 'text-[#061224] dark:text-white night:text-slate-100';
  const iconSize = size === 'sm' ? 'h-7 w-7' : size === 'lg' ? 'h-10 w-10' : 'h-8 w-8';
  const fontSize = size === 'sm' ? 'text-[17px]' : size === 'lg' ? 'text-2xl' : 'text-[19px]';

  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      <span
        className={`${iconSize} inline-flex items-center justify-center rounded-[11px] shadow-[0_6px_16px_rgba(21,101,255,0.34)]`}
        style={{
          backgroundImage:
            variant === 'light'
              ? 'linear-gradient(145deg, #38BDF8 0%, #1565FF 55%, #0A43C4 100%)'
              : 'linear-gradient(145deg, #1E78FF 0%, #1565FF 55%, #0935B8 100%)',
        }}
      >
        <svg viewBox="0 0 24 24" fill="none" className="h-[58%] w-[58%]" aria-hidden="true">
          <path
            d="M4 16.2C6.4 10.6 9.8 7.8 12 7.8C14.2 7.8 17.6 10.6 20 16.2"
            stroke="#FFFFFF"
            strokeWidth="2.35"
            strokeLinecap="round"
          />
          <path
            d="M7.6 16.2C8.9 13 10.4 11.4 12 11.4C13.6 11.4 15.1 13 16.4 16.2"
            stroke="#BAE6FD"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <line x1="3.2" y1="16.4" x2="20.8" y2="16.4" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" />
        </svg>
      </span>
      <span className={`font-display font-bold tracking-[-0.03em] ${fontSize} ${textColor}`}>
        BRIDGE
      </span>
    </span>
  );
};
