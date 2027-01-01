import React from 'react';

export type PaymentBadgeType = 'orange' | 'mtn' | 'wave' | 'visa' | 'mastercard' | 'mpesa';

interface PaymentMethodBadgeProps {
  type: PaymentBadgeType;
  className?: string;
}

/**
 * Crisp inline vector badges for African mobile money operators and global card networks.
 * Zero external image dependencies.
 */
export const PaymentMethodBadge: React.FC<PaymentMethodBadgeProps> = ({
  type,
  className = 'h-7 w-7',
}) => {
  switch (type) {
    case 'orange':
      return (
        <svg viewBox="0 0 32 32" className={`${className} shrink-0`} aria-hidden="true">
          <rect width="32" height="32" rx="9" fill="#FF7900" />
          <path d="M9 19.5L15 13.5L18.5 17L23 12.5" stroke="white" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M18.8 12.5H23V16.7" stroke="white" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="8.5" y="22.5" width="15" height="2.4" rx="1.2" fill="white" fillOpacity="0.92" />
        </svg>
      );
    case 'mtn':
      return (
        <svg viewBox="0 0 32 32" className={`${className} shrink-0`} aria-hidden="true">
          <rect width="32" height="32" rx="9" fill="#FFCC00" />
          <ellipse cx="16" cy="16" rx="11.5" ry="7.4" fill="#0C172B" />
          <text
            x="16"
            y="18.8"
            textAnchor="middle"
            fill="#FFCC00"
            fontSize="7.6"
            fontWeight="800"
            fontFamily="Plus Jakarta Sans, sans-serif"
            letterSpacing="0.4"
          >
            MoMo
          </text>
        </svg>
      );
    case 'wave':
      return (
        <svg viewBox="0 0 32 32" className={`${className} shrink-0`} aria-hidden="true">
          <rect width="32" height="32" rx="9" fill="#1DC4FF" />
          <circle cx="16" cy="15.5" r="8" fill="#0D254C" />
          <ellipse cx="16" cy="17.2" rx="5.2" ry="5.5" fill="white" />
          <circle cx="13.8" cy="13.8" r="1.2" fill="#0D254C" />
          <circle cx="18.2" cy="13.8" r="1.2" fill="#0D254C" />
          <path d="M14.3 16.5L16 18.2L17.7 16.5" fill="#FF9800" />
        </svg>
      );
    case 'visa':
      return (
        <svg viewBox="0 0 32 32" className={`${className} shrink-0`} aria-hidden="true">
          <rect width="32" height="32" rx="9" fill="#1A1F71" />
          <text
            x="16"
            y="19.3"
            textAnchor="middle"
            fill="white"
            fontSize="8.8"
            fontWeight="800"
            fontStyle="italic"
            fontFamily="Plus Jakarta Sans, sans-serif"
          >
            VISA
          </text>
        </svg>
      );
    case 'mastercard':
      return (
        <svg viewBox="0 0 32 32" className={`${className} shrink-0`} aria-hidden="true">
          <rect width="32" height="32" rx="9" fill="#161626" />
          <circle cx="12.6" cy="16" r="6.2" fill="#EB001B" />
          <circle cx="19.4" cy="16" r="6.2" fill="#F79E1B" fillOpacity="0.92" />
        </svg>
      );
    case 'mpesa':
      return (
        <svg viewBox="0 0 32 32" className={`${className} shrink-0`} aria-hidden="true">
          <rect width="32" height="32" rx="9" fill="#00A651" />
          <rect x="10" y="7" width="12" height="18" rx="3" fill="white" />
          <rect x="12" y="10" width="8" height="9.5" rx="1.2" fill="#E6F7EE" />
          <circle cx="16" cy="22.3" r="1.1" fill="#00A651" />
          <path d="M13.5 14.8L15.3 16.5L18.8 13" stroke="#E51C24" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
  }
};
