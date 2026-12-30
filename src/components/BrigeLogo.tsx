import React from 'react';

interface BrigeLogoProps {
  variant?: 'dark' | 'light';
  size?: 'sm' | 'md' | 'lg';
}

export const BrigeLogo: React.FC<BrigeLogoProps> = ({ variant = 'dark', size = 'md' }) => {
  const textColor =
    variant === 'light'
      ? 'text-white'
      : 'text-[#0B1F3A] dark:text-white night:text-slate-100';
  const iconSize = size === 'sm' ? 'h-7 w-7' : size === 'lg' ? 'h-10 w-10' : 'h-8 w-8';
  const fontSize = size === 'sm' ? 'text-lg' : size === 'lg' ? 'text-2xl' : 'text-xl';

  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      <svg
        viewBox="0 0 36 36"
        fill="none"
        className={iconSize}
        aria-hidden="true"
      >
        <rect
          width="36"
          height="36"
          rx="8"
          className={variant === 'light' ? 'fill-[#1D4ED8]' : 'fill-[#0B1F3A] dark:fill-[#1D4ED8] night:fill-[#1D4ED8]'}
        />
        <path
          d="M9 22.5C9 16.701 13.0294 12 18 12C22.9706 12 27 16.701 27 22.5"
          stroke="#FFFFFF"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <path
          d="M12.5 22.5C12.5 18.9101 14.9624 16 18 16C21.0376 16 23.5 18.9101 23.5 22.5"
          stroke="#60A5FA"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <line x1="8" y1="24.5" x2="28" y2="24.5" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
      <span className={`font-display font-extrabold tracking-tight ${fontSize} ${textColor}`}>
        BRIDGE
      </span>
    </span>
  );
};
