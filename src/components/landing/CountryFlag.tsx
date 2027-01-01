import React from 'react';

export type AfricanCountryCode =
  | 'CM'
  | 'CI'
  | 'SN'
  | 'TG'
  | 'BJ'
  | 'BF'
  | 'ML'
  | 'KE'
  | 'TZ'
  | 'ET'
  | 'GA'
  | 'GH'
  | 'LS'
  | 'NG'
  | 'UG'
  | 'RW'
  | 'CD'
  | 'SL'
  | 'MW'
  | 'CG'
  | 'MZ'
  | 'NE'
  | 'ZM'
  | 'GN';

interface CountryFlagProps {
  code: AfricanCountryCode;
  className?: string;
  label?: string;
}

/**
 * Clean, self-contained circular SVG flags for all 24 supported African countries.
 * Zero external asset dependencies.
 */
export const CountryFlag: React.FC<CountryFlagProps> = ({ code, className = 'w-6 h-6', label }) => {
  const clipId = `flag-clip-${code}`;

  const renderFlagGraphic = () => {
    switch (code) {
      case 'CM': // Cameroon: vertical green, red, yellow + yellow star
        return (
          <>
            <rect x="0" y="0" width="11" height="32" fill="#007A5E" />
            <rect x="11" y="0" width="10" height="32" fill="#CE1126" />
            <rect x="21" y="0" width="11" height="32" fill="#FCD116" />
            <polygon points="16,12.2 17,15 20,15 17.6,16.8 18.5,19.6 16,17.9 13.5,19.6 14.4,16.8 12,15 15,15" fill="#FCD116" />
          </>
        );
      case 'CI': // Côte d'Ivoire: vertical orange, white, green
        return (
          <>
            <rect x="0" y="0" width="11" height="32" fill="#F77F00" />
            <rect x="11" y="0" width="10" height="32" fill="#FFFFFF" />
            <rect x="21" y="0" width="11" height="32" fill="#009E60" />
          </>
        );
      case 'SN': // Senegal: vertical green, yellow, red + green star
        return (
          <>
            <rect x="0" y="0" width="11" height="32" fill="#00853F" />
            <rect x="11" y="0" width="10" height="32" fill="#FDEF42" />
            <rect x="21" y="0" width="11" height="32" fill="#E31B23" />
            <polygon points="16,12.2 17,15 20,15 17.6,16.8 18.5,19.6 16,17.9 13.5,19.6 14.4,16.8 12,15 15,15" fill="#00853F" />
          </>
        );
      case 'TG': // Togo: 5 horizontal green/yellow stripes + red canton with white star
        return (
          <>
            <rect x="0" y="0" width="32" height="6.4" fill="#006A4E" />
            <rect x="0" y="6.4" width="32" height="6.4" fill="#FFCE00" />
            <rect x="0" y="12.8" width="32" height="6.4" fill="#006A4E" />
            <rect x="0" y="19.2" width="32" height="6.4" fill="#FFCE00" />
            <rect x="0" y="25.6" width="32" height="6.4" fill="#006A4E" />
            <rect x="0" y="0" width="15" height="15" fill="#D21034" />
            <polygon points="8.2,4.4 9.1,7 11.8,7 9.6,8.5 10.4,11.1 8.2,9.6 6,11.1 6.8,8.5 4.6,7 7.3,7" fill="#FFFFFF" />
          </>
        );
      case 'BJ': // Benin: left green band + right yellow/red horizontal split
        return (
          <>
            <rect x="0" y="0" width="13" height="32" fill="#008751" />
            <rect x="13" y="0" width="19" height="16" fill="#FCD116" />
            <rect x="13" y="16" width="19" height="16" fill="#E8112D" />
          </>
        );
      case 'BF': // Burkina Faso: horizontal red/green + yellow star
        return (
          <>
            <rect x="0" y="0" width="32" height="16" fill="#EF2B2D" />
            <rect x="0" y="16" width="32" height="16" fill="#009E49" />
            <polygon points="16,11.6 17.2,14.8 20.6,14.8 17.9,16.8 18.9,20 16,18 13.1,20 14.1,16.8 11.4,14.8 14.8,14.8" fill="#FCD116" />
          </>
        );
      case 'ML': // Mali: vertical green, yellow, red
        return (
          <>
            <rect x="0" y="0" width="11" height="32" fill="#14B53A" />
            <rect x="11" y="0" width="10" height="32" fill="#FCD116" />
            <rect x="21" y="0" width="11" height="32" fill="#CE1126" />
          </>
        );
      case 'KE': // Kenya: black, white, red, white, green + central Maasai shield
        return (
          <>
            <rect x="0" y="0" width="32" height="9.5" fill="#111111" />
            <rect x="0" y="9.5" width="32" height="2" fill="#FFFFFF" />
            <rect x="0" y="11.5" width="32" height="9" fill="#BB0000" />
            <rect x="0" y="20.5" width="32" height="2" fill="#FFFFFF" />
            <rect x="0" y="22.5" width="32" height="9.5" fill="#006600" />
            <ellipse cx="16" cy="16" rx="3.4" ry="6.2" fill="#BB0000" stroke="#FFFFFF" strokeWidth="1" />
            <ellipse cx="16" cy="16" rx="1.2" ry="3.2" fill="#111111" />
          </>
        );
      case 'TZ': // Tanzania: diagonal black band bordered yellow between green and blue
        return (
          <>
            <polygon points="0,0 32,0 0,32" fill="#1EB53A" />
            <polygon points="32,0 32,32 0,32" fill="#00A3DD" />
            <line x1="-2" y1="34" x2="34" y2="-2" stroke="#FCD116" strokeWidth="10.5" />
            <line x1="-2" y1="34" x2="34" y2="-2" stroke="#111111" strokeWidth="6.5" />
          </>
        );
      case 'ET': // Ethiopia: horizontal green, yellow, red + blue disc with yellow star
        return (
          <>
            <rect x="0" y="0" width="32" height="10.7" fill="#078930" />
            <rect x="0" y="10.7" width="32" height="10.6" fill="#FCDD09" />
            <rect x="0" y="21.3" width="32" height="10.7" fill="#DA121A" />
            <circle cx="16" cy="16" r="6.2" fill="#0F47AF" />
            <polygon points="16,11.6 17,14.5 20.1,14.5 17.6,16.3 18.6,19.2 16,17.4 13.4,19.2 14.4,16.3 11.9,14.5 15,14.5" fill="#FCDD09" />
          </>
        );
      case 'GA': // Gabon: horizontal green, yellow, blue
        return (
          <>
            <rect x="0" y="0" width="32" height="10.7" fill="#009E60" />
            <rect x="0" y="10.7" width="32" height="10.6" fill="#FCD116" />
            <rect x="0" y="21.3" width="32" height="10.7" fill="#3A75C4" />
          </>
        );
      case 'GH': // Ghana: horizontal red, yellow, green + black star
        return (
          <>
            <rect x="0" y="0" width="32" height="10.7" fill="#CE1126" />
            <rect x="0" y="10.7" width="32" height="10.6" fill="#FCD116" />
            <rect x="0" y="21.3" width="32" height="10.7" fill="#006B3F" />
            <polygon points="16,12.2 17,15 20,15 17.6,16.8 18.5,19.6 16,17.9 13.5,19.6 14.4,16.8 12,15 15,15" fill="#111111" />
          </>
        );
      case 'LS': // Lesotho: horizontal blue, white, green + black mokorotlo silhouette
        return (
          <>
            <rect x="0" y="0" width="32" height="10" fill="#00209F" />
            <rect x="0" y="10" width="32" height="12" fill="#FFFFFF" />
            <rect x="0" y="22" width="32" height="10" fill="#009543" />
            <path d="M16 11.4 L18.8 17.4 L19.8 18.6 L12.2 18.6 L13.2 17.4 Z" fill="#111111" />
          </>
        );
      case 'NG': // Nigeria: vertical green, white, green
        return (
          <>
            <rect x="0" y="0" width="11" height="32" fill="#008751" />
            <rect x="11" y="0" width="10" height="32" fill="#FFFFFF" />
            <rect x="21" y="0" width="11" height="32" fill="#008751" />
          </>
        );
      case 'UG': // Uganda: 6 stripes black/yellow/red + white disc
        return (
          <>
            <rect x="0" y="0" width="32" height="5.33" fill="#111111" />
            <rect x="0" y="5.33" width="32" height="5.33" fill="#FCDC04" />
            <rect x="0" y="10.66" width="32" height="5.34" fill="#D90000" />
            <rect x="0" y="16" width="32" height="5.33" fill="#111111" />
            <rect x="0" y="21.33" width="32" height="5.33" fill="#FCDC04" />
            <rect x="0" y="26.66" width="32" height="5.34" fill="#D90000" />
            <circle cx="16" cy="16" r="5.2" fill="#FFFFFF" />
            <circle cx="16" cy="15.6" r="2.2" fill="#D90000" />
          </>
        );
      case 'RW': // Rwanda: blue top half, yellow, green + golden sun
        return (
          <>
            <rect x="0" y="0" width="32" height="16" fill="#00A1DE" />
            <rect x="0" y="16" width="32" height="8" fill="#FAD201" />
            <rect x="0" y="24" width="32" height="8" fill="#20603D" />
            <circle cx="22.5" cy="8.5" r="3" fill="#E5BE01" />
          </>
        );
      case 'CD': // DR Congo: sky blue with diagonal yellow-bordered red stripe + yellow star
        return (
          <>
            <rect x="0" y="0" width="32" height="32" fill="#007FFF" />
            <line x1="-2" y1="30" x2="34" y2="2" stroke="#F7D618" strokeWidth="9.5" />
            <line x1="-2" y1="30" x2="34" y2="2" stroke="#CE1021" strokeWidth="6" />
            <polygon points="8.5,5.5 9.3,8 12,8 9.8,9.5 10.6,12 8.5,10.5 6.4,12 7.2,9.5 5,8 7.7,8" fill="#F7D618" />
          </>
        );
      case 'SL': // Sierra Leone: horizontal green, white, blue
        return (
          <>
            <rect x="0" y="0" width="32" height="10.7" fill="#1EB53A" />
            <rect x="0" y="10.7" width="32" height="10.6" fill="#FFFFFF" />
            <rect x="0" y="21.3" width="32" height="10.7" fill="#0072C6" />
          </>
        );
      case 'MW': // Malawi: black, red, green + red rising sun
        return (
          <>
            <rect x="0" y="0" width="32" height="11" fill="#111111" />
            <path d="M10.5,11 A5.5,5.5 0 0,1 21.5,11 Z" fill="#CE1126" />
            <rect x="0" y="11" width="32" height="10.5" fill="#CE1126" />
            <rect x="0" y="21.5" width="32" height="10.5" fill="#339E35" />
          </>
        );
      case 'CG': // Congo-Brazzaville: diagonal green, yellow, red
        return (
          <>
            <polygon points="0,0 24,0 0,24" fill="#009543" />
            <polygon points="24,0 32,0 32,8 8,32 0,32 0,24" fill="#FBDE4A" />
            <polygon points="32,8 32,32 8,32" fill="#DC241F" />
          </>
        );
      case 'MZ': // Mozambique: green, white, black, white, yellow + red triangle with yellow star
        return (
          <>
            <rect x="0" y="0" width="32" height="10" fill="#009639" />
            <rect x="0" y="10" width="32" height="1.5" fill="#FFFFFF" />
            <rect x="0" y="11.5" width="32" height="9" fill="#111111" />
            <rect x="0" y="20.5" width="32" height="1.5" fill="#FFFFFF" />
            <rect x="0" y="22" width="32" height="10" fill="#FFD100" />
            <polygon points="0,0 15,16 0,32" fill="#D21034" />
            <polygon points="6.2,12.5 7,15 9.6,15 7.5,16.5 8.3,19 6.2,17.5 4.1,19 4.9,16.5 2.8,15 5.4,15" fill="#FFD100" />
          </>
        );
      case 'NE': // Niger: horizontal orange, white, green + orange disc
        return (
          <>
            <rect x="0" y="0" width="32" height="10.7" fill="#E05206" />
            <rect x="0" y="10.7" width="32" height="10.6" fill="#FFFFFF" />
            <rect x="0" y="21.3" width="32" height="10.7" fill="#0DB02B" />
            <circle cx="16" cy="16" r="3.6" fill="#E05206" />
          </>
        );
      case 'ZM': // Zambia: green field + lower-right red, black, orange vertical bars
        return (
          <>
            <rect x="0" y="0" width="32" height="32" fill="#198A00" />
            <rect x="17" y="14" width="5" height="18" fill="#DE2010" />
            <rect x="22" y="14" width="5" height="18" fill="#111111" />
            <rect x="27" y="14" width="5" height="18" fill="#EF7D00" />
            <path d="M18 9.5 C21 8 24 8 27 9.5 C25 11.2 21 11.2 18 9.5 Z" fill="#EF7D00" />
          </>
        );
      case 'GN': // Guinea: vertical red, yellow, green
        return (
          <>
            <rect x="0" y="0" width="11" height="32" fill="#CE1126" />
            <rect x="11" y="0" width="10" height="32" fill="#FCD116" />
            <rect x="21" y="0" width="11" height="32" fill="#009460" />
          </>
        );
    }
  };

  return (
    <svg
      viewBox="0 0 32 32"
      className={`${className} shrink-0 rounded-full ring-1 ring-black/10`}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={!label}
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx="16" cy="16" r="16" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>{renderFlagGraphic()}</g>
    </svg>
  );
};
