import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Clock3, AlertCircle, Loader2, ShieldCheck } from 'lucide-react';
import { formatMoney } from '../data/catalog.ts';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

interface AnimatedMoneyProps {
  amount: number;
  currency: string;
  className?: string;
}

export const AnimatedMoney: React.FC<AnimatedMoneyProps> = ({
  amount,
  currency,
  className = '',
}) => {
  const [displayValue, setDisplayValue] = useState(amount);
  const prevRef = useRef(amount);

  useEffect(() => {
    const startVal = prevRef.current;
    const endVal = Number.isFinite(amount) ? amount : 0;
    if (startVal === endVal || prefersReducedMotion()) {
      setDisplayValue(endVal);
      prevRef.current = endVal;
      return;
    }

    const duration = 520;
    const startTime = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = startVal + (endVal - startVal) * eased;
      setDisplayValue(current);
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setDisplayValue(endVal);
        prevRef.current = endVal;
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [amount]);

  return (
    <span className={`tabular-nums ${className}`}>
      {formatMoney(Math.round(displayValue * 100) / 100, currency)}
    </span>
  );
};

export const BridgeSkeleton: React.FC<{ className?: string }> = ({ className = 'h-4 w-full' }) => (
  <div className={`bridge-skeleton rounded-xl ${className}`} aria-hidden="true" />
);

export const BridgeTableSkeleton: React.FC<{ rows?: number }> = ({ rows = 4 }) => (
  <div className="space-y-3 p-5" role="status" aria-label="Chargement en cours">
    {Array.from({ length: rows }).map((_, idx) => (
      <div
        key={idx}
        className="flex items-center justify-between gap-4 rounded-[18px] border border-[#EDF2FA] dark:border-[#182B4B] night:border-[#122444] p-3.5"
      >
        <div className="flex-1 space-y-2">
          <BridgeSkeleton className="h-3.5 w-2/5" />
          <BridgeSkeleton className="h-3 w-3/5" />
        </div>
        <BridgeSkeleton className="h-5 w-24 shrink-0" />
      </div>
    ))}
  </div>
);

export const PageTransition: React.FC<{ transitionKey: string; children: React.ReactNode }> = ({
  transitionKey,
  children,
}) => (
  <div key={transitionKey} className="bridge-fade-up">
    {children}
  </div>
);

interface PaymentProgressStepsProps {
  activeStep: 1 | 2 | 3;
  labels?: [string, string, string];
  status?: 'IDLE' | 'PENDING' | 'COMPLETED' | 'FAILED';
}

export const PaymentProgressSteps: React.FC<PaymentProgressStepsProps> = ({
  activeStep,
  labels = ['Initialisation', 'Validation opérateur', 'Crédit automatique'],
  status = 'PENDING',
}) => (
  <div className="flex items-center justify-between gap-2">
    {labels.map((label, idx) => {
      const stepNum = (idx + 1) as 1 | 2 | 3;
      const done = status === 'COMPLETED' || stepNum < activeStep;
      const current = status !== 'COMPLETED' && stepNum === activeStep;
      const failed = status === 'FAILED' && current;

      return (
        <React.Fragment key={label}>
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 transition-transform duration-300 ${
                failed
                  ? 'bg-rose-600 text-white'
                  : done
                    ? 'bg-emerald-600 text-white bridge-check-pop'
                    : current
                      ? 'bg-[#1565FF] text-white bridge-pulse-soft shadow-[0_0_12px_rgba(21,101,255,0.45)]'
                      : 'bg-[#E2E9F5] text-[#556682] dark:bg-[#132442] dark:text-slate-400'
              }`}
            >
              {done ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : current && status === 'PENDING' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                stepNum
              )}
            </span>
            <span
              className={`text-[11.5px] font-semibold truncate ${
                failed
                  ? 'text-rose-700 dark:text-rose-300'
                  : done
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : current
                      ? 'text-[#061224] dark:text-white'
                      : 'text-[#7D90B0] dark:text-slate-500'
              }`}
            >
              {label}
            </span>
          </div>
          {idx < 2 && (
            <div
              className={`h-0.5 flex-1 rounded-full transition-colors duration-300 ${
                done ? 'bg-emerald-500' : 'bg-[#DCE5F4] dark:bg-[#1C3154]'
              }`}
            />
          )}
        </React.Fragment>
      );
    })}
  </div>
);

interface PaymentStatusBannerProps {
  status: 'PENDING' | 'COMPLETED' | 'FAILED';
  title: string;
  message: string;
  reference?: string;
}

export const PaymentStatusBanner: React.FC<PaymentStatusBannerProps> = ({
  status,
  title,
  message,
  reference,
}) => {
  const tone =
    status === 'COMPLETED'
      ? 'border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
      : status === 'FAILED'
        ? 'border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-900 dark:text-rose-200'
        : 'border-[#BFDBFE] dark:border-[#1565FF]/35 bg-[#EBF3FF] dark:bg-[#1565FF]/15 text-[#061224] dark:text-sky-200';

  const Icon =
    status === 'COMPLETED' ? CheckCircle2 : status === 'FAILED' ? AlertCircle : Clock3;

  return (
    <div className={`rounded-[20px] border p-4 bridge-fade-up ${tone}`}>
      <div className="flex items-start gap-3">
        <div
          className={
            status === 'COMPLETED'
              ? 'bridge-check-pop'
              : status === 'PENDING'
                ? 'bridge-pulse-soft'
                : ''
          }
        >
          <Icon className="w-5 h-5 shrink-0 mt-0.5" />
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-bold">{title}</p>
            {status === 'COMPLETED' && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold">
                <ShieldCheck className="w-3.5 h-3.5" />
                Vérifié par BRIDGE
              </span>
            )}
          </div>
          <p className="text-xs leading-relaxed opacity-90">{message}</p>
          {reference && (
            <p className="text-[11px] font-mono opacity-80">Réf. : {reference}</p>
          )}
        </div>
      </div>
    </div>
  );
};
