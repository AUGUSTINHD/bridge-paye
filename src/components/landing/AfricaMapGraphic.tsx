import React from 'react';
import { AfricanCountryCode, CountryFlag } from './CountryFlag';

export interface MapPin {
  code: AfricanCountryCode;
  name: string;
  x: number;
  y: number;
}

export const AFRICA_MAP_PINS: MapPin[] = [
  { code: 'SN', name: 'Sénégal', x: 26.25, y: 200.21 },
  { code: 'GN', name: 'Guinée', x: 56, y: 242 },
  { code: 'CI', name: "Côte d'Ivoire", x: 109.82, y: 267.91 },
  { code: 'ML', name: 'Mali', x: 137.68, y: 167.31 },
  { code: 'NE', name: 'Niger', x: 231, y: 166 },
  { code: 'NG', name: 'Nigéria', x: 230.54, y: 242.53 },
  { code: 'CM', name: 'Cameroun', x: 279.75, y: 289.54 },
  { code: 'ET', name: 'Éthiopie', x: 527.68, y: 253.81 },
  { code: 'KE', name: 'Kenya', x: 513.75, y: 333.73 },
  { code: 'CD', name: 'RD Congo', x: 379.11, y: 364.76 },
  { code: 'TZ', name: 'Tanzanie', x: 481.25, y: 397.67 },
  { code: 'ZM', name: 'Zambie', x: 424, y: 461 },
  { code: 'MZ', name: 'Mozambique', x: 509.1, y: 477.59 },
  { code: 'LS', name: 'Lesotho', x: 422.75, y: 613.92 },
];

interface AfricaMapGraphicProps {
  activeCode?: AfricanCountryCode | null;
  onSelectCountry?: (code: AfricanCountryCode) => void;
  className?: string;
}

export const AfricaMapGraphic: React.FC<AfricaMapGraphicProps> = ({
  activeCode,
  onSelectCountry,
  className = '',
}) => {
  return (
    <div className={`relative w-full aspect-[678/691] select-none ${className}`}>
      {/* Soft luminous BRIDGE electric-blue halo behind continent */}
      <div
        className="pointer-events-none absolute -inset-6 rounded-full opacity-75 blur-3xl"
        style={{
          background:
            'radial-gradient(circle at 52% 46%, rgba(21, 101, 255, 0.24) 0%, rgba(14, 165, 233, 0.14) 48%, rgba(255, 255, 255, 0) 76%)',
        }}
      />

      {/* Africa + Madagascar vector map in BRIDGE Electric Cobalt & Ocean Cyan */}
      <svg
        viewBox="0 0 678 691"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="absolute inset-0 h-full w-full"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="bridgeAfricaFill" x1="12%" y1="6%" x2="84%" y2="94%">
            <stop offset="0%" stopColor="#1565FF" stopOpacity="0.28" />
            <stop offset="52%" stopColor="#0D4EE6" stopOpacity="0.2" />
            <stop offset="100%" stopColor="#0EA5E9" stopOpacity="0.18" />
          </linearGradient>
          <linearGradient id="bridgeAfricaStroke" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#1565FF" stopOpacity="0.48" />
            <stop offset="100%" stopColor="#38BDF8" stopOpacity="0.34" />
          </linearGradient>
          <pattern id="bridgeAfricaDots" width="14" height="14" patternUnits="userSpaceOnUse">
            <circle cx="7" cy="7" r="1.25" fill="#0B3BB8" fillOpacity="0.24" />
          </pattern>
        </defs>

        {/* Continent mainland silhouette */}
        <path
          d="M 142 36
             C 162 24, 206 16, 252 14
             C 278 13, 294 21, 306 34
             C 320 48, 344 52, 376 50
             C 406 48, 434 56, 466 54
             C 482 53, 496 60, 504 74
             C 514 96, 526 126, 540 156
             C 554 184, 574 212, 600 226
             C 626 236, 650 232, 660 242
             C 668 252, 656 278, 636 306
             C 614 334, 584 360, 566 392
             C 552 418, 558 450, 552 478
             C 544 504, 522 528, 506 554
             C 492 580, 476 616, 444 646
             C 420 668, 386 680, 356 676
             C 334 673, 322 652, 314 624
             C 304 590, 294 552, 286 516
             C 278 480, 272 446, 270 412
             C 268 386, 270 364, 256 344
             C 244 326, 232 312, 206 306
             C 178 300, 148 304, 114 300
             C 82 296, 54 282, 34 256
             C 18 236, 12 212, 16 188
             C 22 160, 42 136, 62 110
             C 84 82, 112 52, 142 36 Z"
          fill="url(#bridgeAfricaFill)"
          stroke="url(#bridgeAfricaStroke)"
          strokeWidth="1.5"
        />

        <path
          d="M 142 36
             C 162 24, 206 16, 252 14
             C 278 13, 294 21, 306 34
             C 320 48, 344 52, 376 50
             C 406 48, 434 56, 466 54
             C 482 53, 496 60, 504 74
             C 514 96, 526 126, 540 156
             C 554 184, 574 212, 600 226
             C 626 236, 650 232, 660 242
             C 668 252, 656 278, 636 306
             C 614 334, 584 360, 566 392
             C 552 418, 558 450, 552 478
             C 544 504, 522 528, 506 554
             C 492 580, 476 616, 444 646
             C 420 668, 386 680, 356 676
             C 334 673, 322 652, 314 624
             C 304 590, 294 552, 286 516
             C 278 480, 272 446, 270 412
             C 268 386, 270 364, 256 344
             C 244 326, 232 312, 206 306
             C 178 300, 148 304, 114 300
             C 82 296, 54 282, 34 256
             C 18 236, 12 212, 16 188
             C 22 160, 42 136, 62 110
             C 84 82, 112 52, 142 36 Z"
          fill="url(#bridgeAfricaDots)"
        />

        {/* Madagascar */}
        <path
          d="M 616 474
             C 626 472, 638 488, 634 514
             C 630 544, 616 582, 598 594
             C 584 602, 574 588, 578 564
             C 582 538, 596 482, 616 474 Z"
          fill="url(#bridgeAfricaFill)"
          stroke="url(#bridgeAfricaStroke)"
          strokeWidth="1.4"
        />

        {/* Payment corridor arcs */}
        <g stroke="#1565FF" strokeOpacity="0.24" strokeWidth="1.2" strokeDasharray="3 5">
          <path d="M 46 220 Q 135 215 250 262" />
          <path d="M 130 288 Q 220 275 300 310" />
          <path d="M 300 310 Q 415 295 534 354" />
          <path d="M 399 385 Q 450 415 501 418" />
          <path d="M 444 481 Q 446 556 443 634" />
        </g>
      </svg>

      {/* 14 Floating White Circular Flag Pins */}
      {AFRICA_MAP_PINS.map((pin) => {
        const isActive = activeCode === pin.code;
        const leftPct = (pin.x / 678) * 100;
        const topPct = (pin.y / 691) * 100;

        return (
          <button
            key={pin.code}
            type="button"
            title={pin.name}
            aria-label={pin.name}
            onClick={() => onSelectCountry?.(pin.code)}
            style={{ left: `${leftPct}%`, top: `${topPct}%` }}
            className={`group absolute flex items-center justify-center rounded-full bg-white transition-all duration-200 ${
              isActive
                ? 'z-20 scale-125 ring-2 ring-[#1565FF] shadow-[0_10px_22px_rgba(21,101,255,0.42)]'
                : 'z-10 hover:z-20 hover:scale-115 shadow-[0_8px_14px_rgba(6,18,36,0.22)]'
            } h-[30px] w-[30px] sm:h-[36px] sm:w-[36px] lg:h-[40px] lg:w-[40px]`}
          >
            <CountryFlag
              code={pin.code}
              className="h-[24px] w-[24px] sm:h-[28px] sm:w-[28px] lg:h-[32px] lg:w-[32px]"
            />
            <span className="pointer-events-none absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#061224] px-2.5 py-1 text-[11px] font-medium text-white opacity-0 shadow-md transition-opacity group-hover:opacity-100">
              {pin.name}
            </span>
          </button>
        );
      })}
    </div>
  );
};
