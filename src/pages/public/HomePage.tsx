import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Lock,
  Menu,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { BrigeLogo } from '../../components/BrigeLogo';
import { AfricanCountryCode, CountryFlag } from '../../components/landing/CountryFlag';
import { AfricaMapGraphic } from '../../components/landing/AfricaMapGraphic';
import { PaymentMethodBadge } from '../../components/landing/PaymentMethodBadge';

interface HomePageProps {
  onNavigate: (path: string) => void;
}

interface CountryItem {
  code: AfricanCountryCode;
  name: string;
}

const AFRICAN_COUNTRIES: CountryItem[] = [
  { code: 'CM', name: 'Cameroun' },
  { code: 'CI', name: "Côte d'Ivoire" },
  { code: 'SN', name: 'Sénégal' },
  { code: 'TG', name: 'Togo' },
  { code: 'BJ', name: 'Bénin' },
  { code: 'BF', name: 'Burkina Faso' },
  { code: 'ML', name: 'Mali' },
  { code: 'KE', name: 'Kenya' },
  { code: 'TZ', name: 'Tanzanie' },
  { code: 'ET', name: 'Éthiopie' },
  { code: 'GA', name: 'Gabon' },
  { code: 'GH', name: 'Ghana' },
  { code: 'LS', name: 'Lesotho' },
  { code: 'NG', name: 'Nigéria' },
  { code: 'UG', name: 'Ouganda' },
  { code: 'RW', name: 'Rwanda' },
  { code: 'CD', name: 'RD Congo' },
  { code: 'SL', name: 'Sierra Leone' },
  { code: 'MW', name: 'Malawi' },
  { code: 'CG', name: 'Congo-Brazzaville' },
  { code: 'MZ', name: 'Mozambique' },
  { code: 'NE', name: 'Niger' },
  { code: 'ZM', name: 'Zambie' },
  { code: 'GN', name: 'Guinée' },
];

const CHART_MONTHS_YEAR = [
  { label: 'Janv', mobile: 38, cards: 14 },
  { label: 'Févr', mobile: 54, cards: 22 },
  { label: 'Mars', mobile: 48, cards: 18 },
  { label: 'Avr', mobile: 68, cards: 26 },
  { label: 'Mai', mobile: 76, cards: 30 },
  { label: 'Juin', mobile: 92, cards: 38, highlight: true },
  { label: 'Juil', mobile: 78, cards: 32 },
  { label: 'Août', mobile: 84, cards: 34 },
];

const CHART_MONTHS_MONTH = [
  { label: 'S1', mobile: 42, cards: 16 },
  { label: 'S2', mobile: 60, cards: 24 },
  { label: 'S3', mobile: 55, cards: 20 },
  { label: 'S4', mobile: 72, cards: 28 },
  { label: 'S5', mobile: 80, cards: 31 },
  { label: 'Juin', mobile: 94, cards: 39, highlight: true },
  { label: 'S7', mobile: 74, cards: 29 },
  { label: 'S8', mobile: 82, cards: 33 },
];

const DOT_MATRIX: number[][] = [
  [12, 20, 14, 28, 18, 26, 16, 12],
  [20, 34, 48, 30, 44, 34, 22, 16],
  [14, 44, 66, 78, 72, 54, 36, 20],
  [18, 36, 62, 82, 76, 56, 32, 14],
  [14, 26, 42, 52, 46, 34, 24, 16],
  [10, 16, 24, 30, 26, 20, 14, 10],
];

const formatFcfa = (value: number): string =>
  Math.round(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');

export const HomePage: React.FC<HomePageProps> = ({ onNavigate }) => {
  const { firebaseUser, isAdmin } = useAuth();
  const [pinned, setPinned] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedHeroMethod, setSelectedHeroMethod] = useState<'orange' | 'mtn' | 'wave'>('orange');
  const [analyticsPeriod, setAnalyticsPeriod] = useState<'month' | 'year'>('year');
  const [calcTick, setCalcTick] = useState(20);
  const [activeCountry, setActiveCountry] = useState<AfricanCountryCode | null>(null);

  const isAuthenticated = Boolean(firebaseUser);
  const dashboardPath = isAdmin ? '/admin/dashboard' : '/app/dashboard';

  useEffect(() => {
    const onScroll = () => setPinned(window.scrollY > 120);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const calcAmount = useMemo(() => {
    if (calcTick === 0) return 1000;
    return calcTick * 1000;
  }, [calcTick]);

  const mmFee = Math.round(calcAmount * 0.0175);
  const fixedFee = 100;
  const netReceive = Math.max(0, calcAmount - mmFee - fixedFee);

  const scrollToSection = (sectionId: string) => {
    setMobileMenuOpen(false);
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const renderNavbar = (variant: 'hero' | 'pinned') => {
    const isPinnedStyle = variant === 'pinned';
    return (
      <nav
        className={`flex w-full items-center justify-between rounded-full px-4 py-2.5 sm:px-6 transition-all ${
          isPinnedStyle
            ? 'border border-[#DCE5F4] bg-white/92 text-[#061224] shadow-[0_14px_34px_rgba(6,18,36,0.12)] backdrop-blur-xl'
            : 'border border-white/15 bg-white/[0.06] text-white backdrop-blur-md'
        }`}
      >
        <button
          type="button"
          onClick={() => scrollToSection('top')}
          className="cursor-pointer focus:outline-none"
          aria-label="BRIDGE Accueil"
        >
          <BrigeLogo variant={isPinnedStyle ? 'dark' : 'light'} size="md" />
        </button>

        {/* Center navigation links */}
        <div className="hidden items-center gap-7 text-[14px] font-medium md:flex">
          {[
            { label: 'Fonctionnalités', path: '/how-it-works' },
            { label: 'Tarifs', path: '/pricing' },
            { label: 'Pays', path: '/countries' },
            { label: 'Sécurité', path: '/about' },
          ].map((item) => (
            <button
              key={item.path}
              type="button"
              onClick={() => onNavigate(item.path)}
              className={`cursor-pointer transition-colors ${
                isPinnedStyle
                  ? 'text-[#556682] hover:text-[#061224]'
                  : 'text-white/75 hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Right auth actions */}
        <div className="hidden items-center gap-2.5 md:flex">
          {isAuthenticated ? (
            <button
              type="button"
              onClick={() => onNavigate(dashboardPath)}
              className={`cursor-pointer inline-flex items-center gap-1.5 rounded-full px-5 py-2.5 text-[14px] font-semibold transition-transform hover:-translate-y-0.5 ${
                isPinnedStyle
                  ? 'bridge-electric-btn'
                  : 'bg-white text-[#061224] shadow-[0_0_22px_rgba(56,189,248,0.45)]'
              }`}
            >
              Mon espace
              <ArrowRight className="h-4 w-4" />
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className={`cursor-pointer rounded-full px-4 py-2 text-[14px] font-medium transition-colors ${
                  isPinnedStyle
                    ? 'text-[#061224] hover:bg-[#EDF2FA]'
                    : 'text-white/85 hover:bg-white/10 hover:text-white'
                }`}
              >
                Connexion
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/register')}
                className={`cursor-pointer inline-flex items-center gap-1.5 rounded-full px-5 py-2.5 text-[14px] font-semibold transition-transform hover:-translate-y-0.5 ${
                  isPinnedStyle
                    ? 'bridge-electric-btn'
                    : 'bg-white text-[#061224] shadow-[0_0_22px_rgba(56,189,248,0.45)]'
                }`}
              >
                Commencer
              </button>
            </>
          )}
        </div>

        {/* Mobile menu button */}
        <button
          type="button"
          onClick={() => setMobileMenuOpen((prev) => !prev)}
          className={`inline-flex h-9 w-9 items-center justify-center rounded-full md:hidden ${
            isPinnedStyle ? 'text-[#061224] hover:bg-[#EDF2FA]' : 'text-white hover:bg-white/10'
          }`}
          aria-label="Ouvrir le menu"
        >
          {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </nav>
    );
  };

  const chartData = analyticsPeriod === 'year' ? CHART_MONTHS_YEAR : CHART_MONTHS_MONTH;

  return (
    <div className="landing-root min-h-screen bg-white text-[#061224] overflow-x-clip">
      {/* Scroll-pinned Floating Navbar */}
      <div
        aria-hidden={!pinned}
        className={`fixed inset-x-0 top-3 z-50 px-3 transition-all duration-300 ${
          pinned
            ? 'translate-y-0 opacity-100'
            : 'pointer-events-none -translate-y-4 opacity-0'
        }`}
      >
        <div className="mx-auto w-full max-w-[1240px]">{renderNavbar('pinned')}</div>
      </div>

      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-x-3 top-20 z-50 rounded-[26px] border border-[#DCE5F4] bg-white/95 p-5 shadow-[0_24px_50px_rgba(6,18,36,0.22)] backdrop-blur-xl md:hidden">
          <div className="flex flex-col gap-1.5">
            {[
              { label: 'Fonctionnalités', path: '/how-it-works' },
              { label: 'Tarifs', path: '/pricing' },
              { label: 'Pays', path: '/countries' },
              { label: 'Sécurité', path: '/about' },
            ].map((item) => (
              <button
                key={item.path}
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onNavigate(item.path);
                }}
                className="rounded-2xl px-4 py-3 text-left text-[15px] font-medium text-[#061224] hover:bg-[#EBF3FF]"
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="mt-4 flex flex-col gap-2.5 border-t border-[#E2E9F5] pt-4">
            {isAuthenticated ? (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onNavigate(dashboardPath);
                }}
                className="w-full rounded-full bridge-electric-btn px-5 py-3 text-[15px] font-semibold"
              >
                Mon espace
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onNavigate('/login');
                  }}
                  className="w-full rounded-full border border-[#DCE5F4] px-5 py-3 text-[15px] font-semibold text-[#061224]"
                >
                  Connexion
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onNavigate('/register');
                  }}
                  className="w-full rounded-full bridge-electric-btn px-5 py-3 text-[15px] font-semibold"
                >
                  Commencer
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          BAND 1 — BRIDGE MIDNIGHT NAVY & ELECTRIC BLUE HERO
         ===================================================================== */}
      <section
        id="top"
        className="relative overflow-hidden bg-gradient-to-b from-[#050E1E] via-[#071630] via-[55%] to-[#081A38]"
      >
        {/* Ambient Electric Blue & Luminous Cyan Glows */}
        <div
          className="pointer-events-none absolute -left-48 -top-48 h-[680px] w-[760px] rounded-full opacity-55 blur-[110px]"
          style={{
            background: 'radial-gradient(circle, rgba(21, 101, 255, 0.58) 0%, rgba(5, 14, 30, 0) 70%)',
          }}
        />
        <div
          className="pointer-events-none absolute -right-52 -top-40 h-[700px] w-[780px] rounded-full opacity-50 blur-[115px]"
          style={{
            background: 'radial-gradient(circle, rgba(14, 165, 233, 0.52) 0%, rgba(5, 14, 30, 0) 70%)',
          }}
        />

        {/* Giant Glowing Electric-Blue Orbital Dome */}
        <div className="pointer-events-none absolute left-1/2 top-[430px] h-[980px] w-[980px] -translate-x-1/2 lg:top-[485px] lg:h-[1120px] lg:w-[1120px]">
          <div
            className="h-full w-full rounded-full"
            style={{
              background:
                'radial-gradient(circle at 50% 18%, rgba(37, 117, 255, 0.45) 0%, rgba(14, 165, 233, 0.2) 26%, rgba(8, 26, 56, 0.08) 54%, rgba(8, 26, 56, 0) 72%)',
              boxShadow:
                'inset 0 2px 60px rgba(125, 211, 252, 0.38), 0 -18px 90px rgba(21, 101, 255, 0.36)',
              border: '1px solid rgba(125, 211, 252, 0.26)',
            }}
          />
          <div
            className="absolute inset-[90px] rounded-full border border-sky-300/18"
            style={{
              background:
                'radial-gradient(circle at 50% 10%, rgba(56, 189, 248, 0.16) 0%, rgba(8, 26, 56, 0) 60%)',
            }}
          />
          <div className="absolute inset-[190px] rounded-full border border-sky-300/12" />
        </div>

        {/* Bottom fade into hero floor */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-b from-transparent to-[#081A38]" />

        <div className="relative z-10 mx-auto max-w-[1320px] px-4 pb-20 pt-5 sm:px-6 lg:px-10 lg:pb-28">
          {/* Top Hero Navbar */}
          <div className="mx-auto max-w-[1240px]">{renderNavbar('hero')}</div>

          {/* Centered Headline Stack */}
          <div className="mx-auto mt-12 flex max-w-[980px] flex-col items-center text-center lg:mt-16">
            {/* Top Frosted Trust Badge */}
            <div className="inline-flex items-center gap-2.5 rounded-full border border-white/25 bg-gradient-to-b from-white/18 to-white/[0.08] px-3.5 py-1.5 backdrop-blur-md">
              <span className="flex -space-x-1.5">
                <PaymentMethodBadge type="orange" className="h-[22px] w-[22px] rounded-full ring-2 ring-[#071630]" />
                <PaymentMethodBadge type="wave" className="h-[22px] w-[22px] rounded-full ring-2 ring-[#071630]" />
                <PaymentMethodBadge type="mtn" className="h-[22px] w-[22px] rounded-full ring-2 ring-[#071630]" />
              </span>
              <span className="text-[13px] font-medium text-white/95 sm:text-[14px]">
                24 pays africains · Paiements instantanés
              </span>
            </div>

            {/* Display H1 */}
            <h1 className="mt-7 bg-gradient-to-b from-white from-[22%] to-[#9CCBFF] bg-clip-text text-[clamp(38px,6.4vw,84px)] font-medium leading-[1.04] tracking-[-0.045em] text-transparent">
              <span className="block">Encaissez partout en Afrique.</span>
              <span className="block">Soyez payé en quelques secondes.</span>
            </h1>

            {/* Subtitle */}
            <p className="mt-6 max-w-[590px] text-[16px] font-normal leading-[1.55] text-white/75 sm:text-[18px] lg:text-[19px]">
              Encaissez partout, gérez vos paiements et transférez instantanément : mobile money,
              cartes bancaires et plus encore.
            </p>

            {/* Primary & Secondary CTA */}
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
              <button
                type="button"
                onClick={() => onNavigate(isAuthenticated ? dashboardPath : '/register')}
                className="cursor-pointer inline-flex items-center justify-center gap-2 rounded-full bg-white px-7 py-4 text-[16px] font-semibold text-[#061224] shadow-[0_0_26px_rgba(56,189,248,0.5)] transition-transform hover:-translate-y-0.5"
              >
                {isAuthenticated ? 'Accéder à mon espace' : 'Commencer'}
                <ArrowRight className="h-[18px] w-[18px]" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/pricing')}
                className="cursor-pointer inline-flex items-center justify-center rounded-full border border-white/30 bg-gradient-to-b from-white/15 to-white/[0.06] px-7 py-4 text-[16px] font-semibold text-white backdrop-blur-md transition-all hover:-translate-y-0.5 hover:border-white/50"
              >
                Voir les tarifs
              </button>
            </div>
          </div>

          {/* Lower Hero Floating Glass Showcase Cards */}
          <div className="relative mx-auto mt-14 max-w-[1220px] lg:mt-16 lg:min-h-[455px]">
            <div className="flex flex-col items-center gap-6 lg:block">
              {/* LEFT FLOATING CARD — Live Checkout Preview */}
              <div className="w-full max-w-[324px] rounded-[26px] border border-sky-200/30 bg-gradient-to-b from-[#1E78FF]/28 to-[#0B2A63]/18 p-[22px] shadow-[0_24px_40px_rgba(2,10,24,0.48)] backdrop-blur-xl lg:absolute lg:left-[2%] lg:top-[22px] lg:w-[316px]">
                <div className="flex flex-col gap-1">
                  <p className="text-[13px] font-medium text-sky-100/70">Abonnement Pro, mensuel</p>
                  <div className="flex items-baseline gap-2">
                    <span className="text-[36px] font-medium tracking-[-0.03em] text-white tabular-nums">
                      15&nbsp;000
                    </span>
                    <span className="text-[14px] font-medium text-sky-100/70">FCFA</span>
                  </div>
                </div>

                <div className="mt-5 flex flex-col gap-2.5">
                  {[
                    { id: 'orange' as const, label: 'Orange Money' },
                    { id: 'mtn' as const, label: 'MTN MoMo' },
                    { id: 'wave' as const, label: 'Wave' },
                  ].map((method) => {
                    const active = selectedHeroMethod === method.id;
                    return (
                      <button
                        key={method.id}
                        type="button"
                        onClick={() => setSelectedHeroMethod(method.id)}
                        className={`cursor-pointer flex w-full items-center gap-3 rounded-[14px] px-2.5 py-2.5 text-left transition-all ${
                          active
                            ? 'border border-sky-200/45 bg-white/15 shadow-sm'
                            : 'border border-transparent bg-white/[0.06] hover:bg-white/10'
                        }`}
                      >
                        <PaymentMethodBadge type={method.id} className="h-[30px] w-[30px]" />
                        <span className="flex-1 text-[14px] font-semibold text-white">
                          {method.label}
                        </span>
                        <span
                          className={`flex h-5 w-5 items-center justify-center rounded-full border ${
                            active
                              ? 'border-white bg-white text-[#1565FF]'
                              : 'border-white/30 bg-transparent'
                          }`}
                        >
                          {active && <Check className="h-3 w-3 stroke-[3]" />}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => onNavigate(isAuthenticated ? dashboardPath : '/register')}
                  className="cursor-pointer mt-5 flex w-full items-center justify-center rounded-full bg-white py-3.5 text-[14px] font-semibold text-[#061224] transition-transform hover:-translate-y-0.5"
                >
                  Payer 15&nbsp;000 FCFA
                </button>
              </div>

              {/* CENTER ORBITAL GLOW HUB */}
              <div className="pointer-events-none hidden lg:flex lg:flex-col lg:items-center lg:pt-[150px]">
                <div className="landing-float-slow flex h-[84px] w-[84px] items-center justify-center rounded-[26px] border border-sky-200/30 bg-gradient-to-b from-white/18 to-white/[0.05] shadow-[0_18px_40px_rgba(21,101,255,0.45)] backdrop-blur-xl">
                  <svg viewBox="0 0 36 36" className="h-10 w-10" fill="none" aria-hidden="true">
                    <path
                      d="M6 24.5C9.5 16.4 14.8 12.2 18 12.2C21.2 12.2 26.5 16.4 30 24.5"
                      stroke="white"
                      strokeWidth="3"
                      strokeLinecap="round"
                    />
                    <path d="M4.5 24.5H31.5" stroke="white" strokeWidth="2.8" strokeLinecap="round" />
                    <path d="M12.5 17.8V24.5M23.5 17.8V24.5" stroke="#7DD3FC" strokeWidth="2.4" strokeLinecap="round" />
                  </svg>
                </div>
              </div>

              {/* RIGHT FLOATING CARD — Balance & Recent Payments */}
              <div className="w-full max-w-[324px] rounded-[26px] border border-sky-200/30 bg-gradient-to-b from-[#1E78FF]/28 to-[#0B2A63]/18 p-[22px] shadow-[0_24px_40px_rgba(2,10,24,0.48)] backdrop-blur-xl lg:absolute lg:right-[2%] lg:top-[12px] lg:w-[316px]">
                <p className="text-[13px] font-medium text-sky-100/70">Solde disponible</p>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-[36px] font-medium tracking-[-0.03em] text-white tabular-nums">
                    340&nbsp;000
                  </span>
                  <span className="text-[14px] font-medium text-sky-100/70">FCFA</span>
                </div>

                <div className="my-4 flex flex-col gap-3.5">
                  {[
                    { badge: 'orange' as const, name: 'Orange Money', country: 'Sénégal', amt: '+15\u00A0000' },
                    { badge: 'wave' as const, name: 'Wave', country: "Côte d'Ivoire", amt: '+12\u00A0500' },
                    { badge: 'mtn' as const, name: 'MTN MoMo', country: 'Cameroun', amt: '+20\u00A0000' },
                  ].map((row) => (
                    <div key={row.name} className="flex items-center gap-3">
                      <PaymentMethodBadge type={row.badge} className="h-[30px] w-[30px]" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13.5px] font-semibold text-white">{row.name}</p>
                        <p className="text-[12px] text-sky-100/60">{row.country}</p>
                      </div>
                      <span className="text-[13.5px] font-semibold text-[#6EE7B7] tabular-nums">
                        {row.amt}
                      </span>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => onNavigate(isAuthenticated ? dashboardPath : '/register')}
                  className="cursor-pointer flex w-full items-center justify-center rounded-full py-3.5 text-[14px] font-semibold text-white shadow-[0_10px_22px_rgba(21,101,255,0.45)] transition-transform hover:-translate-y-0.5"
                  style={{
                    backgroundImage:
                      'linear-gradient(155deg, #2575FF 0%, #1565FF 42%, #093DC2 85%)',
                  }}
                >
                  Retirer
                </button>
              </div>

              {/* LOWER-RIGHT FLOATING NOTIFICATION PILL */}
              <div className="inline-flex items-center gap-3 rounded-full border border-sky-200/35 bg-gradient-to-b from-[#1E78FF]/45 to-[#0B2A63]/30 py-2.5 pl-3 pr-5 shadow-[0_16px_30px_rgba(2,10,24,0.42)] backdrop-blur-xl lg:absolute lg:bottom-[4px] lg:right-[11%]">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-500 text-white">
                  <Check className="h-4 w-4 stroke-[2.8]" />
                </span>
                <span className="text-[13.5px] font-semibold text-white">Versement vers Nairobi</span>
                <span className="text-[13.5px] font-semibold text-[#6EE7B7] tabular-nums">+250&nbsp;000</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          BAND 2 — FEATURES BENTO GRID (#features)
         ===================================================================== */}
      <section id="features" className="bg-white py-20 lg:py-28">
        <div className="mx-auto max-w-[1240px] px-4 sm:px-6 lg:px-0">
          {/* Section Header */}
          <div className="mx-auto flex max-w-[760px] flex-col items-center text-center">
            <h2 className="text-[clamp(34px,5.2vw,60px)] font-medium leading-[1.06] tracking-[-0.04em] text-[#061224]">
              <span className="block">Pensé pour la façon dont</span>
              <span className="block">l&apos;Afrique encaisse et paie</span>
            </h2>
            <p className="mt-4 text-[16px] leading-[1.55] text-[#556682] sm:text-[18px]">
              Paiements, abonnements et versements, dans un seul outil simple.
            </p>
          </div>

          {/* ROW 1 — 2 Asymmetric Cards (8 cols + 4 cols) */}
          <div className="mt-14 grid grid-cols-1 gap-[20px] lg:grid-cols-12">
            {/* Card 1: Revenue Analytics (Ice Cobalt pastel) */}
            <div
              className="relative overflow-hidden rounded-[32px] p-7 sm:p-8 lg:col-span-8 lg:min-h-[560px]"
              style={{
                backgroundImage:
                  'linear-gradient(127.6deg, rgb(235, 243, 255) 14.3%, rgb(224, 242, 254) 85.7%)',
              }}
            >
              <div className="max-w-[440px]">
                <h3 className="text-[24px] font-semibold tracking-[-0.025em] text-[#061224]">
                  Analyse des revenus
                </h3>
                <p className="mt-2 text-[15.5px] leading-[1.5] text-[#061224]/70">
                  Voyez ce qui rentre, par mois, pays et méthode.
                </p>
              </div>

              {/* Inner Analytics Composition */}
              <div className="mt-7 grid grid-cols-1 gap-4 md:grid-cols-12">
                {/* Main White Chart Card */}
                <div className="relative rounded-[24px] bg-white p-5 shadow-[0_20px_35px_rgba(6,18,36,0.08)] md:col-span-8">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-[12.5px] font-medium text-[#6B7E9D]">
                        {analyticsPeriod === 'year' ? "Revenus de l'année" : 'Revenus du mois'}
                      </p>
                      <div className="mt-0.5 flex items-baseline gap-1.5">
                        <span className="text-[28px] font-semibold tracking-[-0.03em] text-[#061224] tabular-nums">
                          {analyticsPeriod === 'year' ? '26\u00A0000\u00A0000' : '4\u00A0300\u00A0000'}
                        </span>
                        <span className="text-[12.5px] font-medium text-[#6B7E9D]">FCFA</span>
                      </div>
                    </div>

                    {/* Period Switcher */}
                    <div className="inline-flex rounded-full bg-[#EDF2FA] p-1">
                      <button
                        type="button"
                        onClick={() => setAnalyticsPeriod('month')}
                        className={`cursor-pointer rounded-full px-3 py-1 text-[12px] font-semibold transition-all ${
                          analyticsPeriod === 'month'
                            ? 'bg-white text-[#061224] shadow-sm'
                            : 'text-[#6B7E9D] hover:text-[#061224]'
                        }`}
                      >
                        Mois
                      </button>
                      <button
                        type="button"
                        onClick={() => setAnalyticsPeriod('year')}
                        className={`cursor-pointer rounded-full px-3 py-1 text-[12px] font-semibold transition-all ${
                          analyticsPeriod === 'year'
                            ? 'bg-white text-[#061224] shadow-sm'
                            : 'text-[#6B7E9D] hover:text-[#061224]'
                        }`}
                      >
                        Année
                      </button>
                    </div>
                  </div>

                  {/* Floating Dark Midnight Tooltip above June bar */}
                  <div className="relative mt-6 pt-16">
                    <div className="absolute right-6 top-0 z-10 w-[166px] rounded-[16px] bg-gradient-to-b from-[#0E2447] to-[#061224] p-3 text-white shadow-[0_14px_24px_rgba(6,18,36,0.28)]">
                      <div className="flex items-center justify-between text-[11px] text-sky-200/75">
                        <span>Juin</span>
                        <span className="font-semibold text-white tabular-nums">4&nbsp;300&nbsp;000</span>
                      </div>
                      <div className="mt-2 space-y-1 text-[11px]">
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1.5 text-white/80">
                            <span className="h-2 w-2 rounded-full bg-[#1565FF]" />
                            Mobile
                          </span>
                          <span className="font-medium tabular-nums">3,0&nbsp;M</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1.5 text-white/80">
                            <span className="h-2 w-2 rounded-full bg-[#38BDF8]" />
                            Cartes
                          </span>
                          <span className="font-medium tabular-nums">1,3&nbsp;M</span>
                        </div>
                      </div>
                    </div>

                    {/* Stacked Vertical Bars — Electric Blue + Luminous Sky */}
                    <div className="flex h-[156px] items-end justify-between gap-2 px-1">
                      {chartData.map((col) => (
                        <div key={col.label} className="flex flex-1 flex-col items-center gap-2">
                          <div className="flex w-full max-w-[28px] flex-col items-center gap-[3px]">
                            <div
                              className="w-full rounded-[6px] transition-all duration-300"
                              style={{
                                height: `${col.cards}px`,
                                backgroundImage: col.highlight
                                  ? 'linear-gradient(180deg, #38BDF8 0%, #0EA5E9 100%)'
                                  : 'linear-gradient(180deg, #7DD3FC 0%, #38BDF8 100%)',
                              }}
                            />
                            <div
                              className="w-full rounded-[6px] transition-all duration-300"
                              style={{
                                height: `${col.mobile}px`,
                                backgroundImage: col.highlight
                                  ? 'linear-gradient(180deg, #2575FF 0%, #0B45CC 100%)'
                                  : 'linear-gradient(180deg, #60A5FA 0%, #1565FF 100%)',
                              }}
                            />
                          </div>
                          <span
                            className={`text-[11px] font-medium ${
                              col.highlight ? 'font-semibold text-[#061224]' : 'text-[#7D90B0]'
                            }`}
                          >
                            {col.label}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Right Mini Cards: Top Countries (ZERO percentages!) + By Method */}
                <div className="flex flex-col gap-4 md:col-span-4">
                  <div className="rounded-[24px] bg-white p-5 shadow-[0_20px_35px_rgba(6,18,36,0.08)]">
                    <p className="text-[13.5px] font-semibold text-[#061224]">Principaux pays</p>
                    <div className="mt-4 flex flex-col gap-3.5">
                      {[
                        { code: 'CI' as const, name: "Côte d'Ivoire", bar: '86%' },
                        { code: 'SN' as const, name: 'Sénégal', bar: '68%' },
                        { code: 'CM' as const, name: 'Cameroun', bar: '54%' },
                      ].map((item) => (
                        <div key={item.code} className="space-y-1.5">
                          <div className="flex items-center gap-2">
                            <CountryFlag code={item.code} className="h-[20px] w-[20px]" />
                            <span className="text-[13px] font-medium text-[#061224]">
                              {item.name}
                            </span>
                          </div>
                          <div className="h-[6px] w-full overflow-hidden rounded-full bg-[#EDF2FA]">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: item.bar,
                                backgroundImage:
                                  'linear-gradient(90deg, #38BDF8 0%, #1565FF 100%)',
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-[24px] bg-white p-5 shadow-[0_20px_35px_rgba(6,18,36,0.08)]">
                    <p className="text-[13.5px] font-semibold text-[#061224]">Par méthode</p>
                    <div className="mt-3.5 flex flex-col gap-2.5">
                      <div className="flex items-center justify-between rounded-[14px] bg-[#EBF3FF] px-3 py-2">
                        <span className="flex items-center gap-2 text-[12.5px] font-medium text-[#061224]">
                          <span className="h-2.5 w-2.5 rounded-full bg-[#1565FF]" />
                          Mobile Money
                        </span>
                        <span className="flex -space-x-1">
                          <PaymentMethodBadge type="orange" className="h-5 w-5 rounded-full" />
                          <PaymentMethodBadge type="wave" className="h-5 w-5 rounded-full" />
                          <PaymentMethodBadge type="mtn" className="h-5 w-5 rounded-full" />
                        </span>
                      </div>
                      <div className="flex items-center justify-between rounded-[14px] bg-[#E6F7FF] px-3 py-2">
                        <span className="flex items-center gap-2 text-[12.5px] font-medium text-[#061224]">
                          <span className="h-2.5 w-2.5 rounded-full bg-[#0EA5E9]" />
                          Cartes
                        </span>
                        <span className="flex -space-x-1">
                          <PaymentMethodBadge type="visa" className="h-5 w-5 rounded-full" />
                          <PaymentMethodBadge type="mastercard" className="h-5 w-5 rounded-full" />
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Card 2: Simplified Subscriptions (BRIDGE Electric Cobalt-to-Ocean card) */}
            <div
              className="relative flex min-h-[540px] flex-col justify-between overflow-hidden rounded-[32px] p-7 sm:p-8 lg:col-span-4 lg:min-h-[560px]"
              style={{
                backgroundImage:
                  'linear-gradient(132deg, rgb(10, 62, 194) 10%, rgb(21, 101, 255) 54%, rgb(2, 132, 199) 92%)',
              }}
            >
              {/* Soft cyan corner glow */}
              <div
                className="pointer-events-none absolute -bottom-28 -left-24 h-[340px] w-[340px] rounded-full opacity-50 blur-3xl"
                style={{ background: 'radial-gradient(circle, #38BDF8 0%, transparent 70%)' }}
              />

              <div className="relative z-10">
                <h3 className="text-[24px] font-semibold tracking-[-0.025em] text-white">
                  Des abonnements simplifiés
                </h3>
                <p className="mt-2 text-[15.5px] leading-[1.5] text-sky-100/85">
                  Offres, renouvellements et relances, gérés pour vous.
                </p>
              </div>

              {/* Stacked Plan Cards */}
              <div className="relative z-10 mt-10 pt-24">
                <div className="mx-auto flex h-[86px] w-[84%] items-start justify-between rounded-[22px] border border-white/40 bg-[#1B6FFF] px-5 pt-3.5 text-[14px] font-semibold text-white">
                  <span>Starter</span>
                  <span className="tabular-nums">5&nbsp;000</span>
                </div>
                <div className="mx-auto -mt-12 flex h-[86px] w-[92%] items-start justify-between rounded-[22px] border border-white/50 bg-[#3B8BFF] px-5 pt-3.5 text-[14px] font-semibold text-white shadow-sm">
                  <span>Pro</span>
                  <span className="tabular-nums">15&nbsp;000</span>
                </div>
                <div className="relative -mt-12 rounded-[26px] bg-white p-[22px] shadow-[0_24px_32px_rgba(6,18,36,0.3)]">
                  <div className="flex items-center justify-between">
                    <span className="text-[16px] font-semibold text-[#061224]">Offre Business</span>
                    <span className="rounded-full bg-emerald-50 px-3 py-1 text-[12.5px] font-semibold text-emerald-700">
                      Actif
                    </span>
                  </div>
                  <div className="mt-3.5 flex items-baseline gap-1.5">
                    <span className="text-[36px] font-medium tracking-[-0.03em] text-[#061224] tabular-nums">
                      45&nbsp;000
                    </span>
                    <span className="text-[13.5px] text-[#6B7E9D]">FCFA par mois</span>
                  </div>

                  {/* 28-bar electric blue renewal cycle gauge */}
                  <div className="mt-4 flex items-center justify-between gap-[3px]">
                    {Array.from({ length: 28 }, (_, idx) => (
                      <div
                        key={idx}
                        className={`h-[28px] flex-1 rounded-[3px] ${
                          idx < 20
                            ? 'bg-gradient-to-b from-[#38BDF8] to-[#1565FF]'
                            : 'bg-[#E6EDF8]'
                        }`}
                      />
                    ))}
                  </div>

                  <div className="mt-4 flex items-center justify-between text-[13.5px]">
                    <span className="font-medium text-[#6B7E9D]">Prochain renouvellement</span>
                    <span className="font-semibold text-[#061224]">Dans 9 jours</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* ROW 2 — 3 Equal Cards */}
          <div className="mt-[20px] grid grid-cols-1 gap-[20px] lg:grid-cols-3">
            {/* Card 3: Borderless Payments (Warm Sand & Soft Sky pastel) */}
            <div
              className="relative flex min-h-[500px] flex-col justify-between overflow-hidden rounded-[32px] p-7 sm:p-8 lg:min-h-[520px]"
              style={{
                backgroundImage:
                  'linear-gradient(127.6deg, rgb(255, 243, 232) 14.3%, rgb(232, 245, 255) 85.7%)',
              }}
            >
              <div className="relative z-10">
                <h3 className="text-[24px] font-semibold tracking-[-0.025em] text-[#061224]">
                  Des paiements sans frontières
                </h3>
                <p className="mt-2 text-[15.5px] leading-[1.5] text-[#061224]/70">
                  Toutes les méthodes que vos clients utilisent déjà, dans 24 pays.
                </p>
              </div>

              {/* Orbital payment method constellation */}
              <div className="relative mx-auto my-6 flex h-[220px] w-full max-w-[330px] items-center justify-center">
                <div className="pointer-events-none absolute h-[250px] w-[250px] rounded-full border border-white/75" />
                <div className="pointer-events-none absolute h-[176px] w-[176px] rounded-full border border-white/85" />
                <div className="pointer-events-none absolute h-[108px] w-[108px] rounded-full border border-white" />

                <div className="absolute left-[10%] top-[24%] flex h-[52px] w-[52px] items-center justify-center rounded-[17px] bg-white shadow-[0_10px_18px_rgba(6,18,36,0.12)]">
                  <PaymentMethodBadge type="wave" className="h-[34px] w-[34px]" />
                </div>
                <div className="absolute left-[31%] top-[2%] flex h-[52px] w-[52px] items-center justify-center rounded-[17px] bg-white shadow-[0_10px_18px_rgba(6,18,36,0.12)]">
                  <PaymentMethodBadge type="orange" className="h-[34px] w-[34px]" />
                </div>
                <div className="absolute right-[22%] top-[4%] flex h-[52px] w-[52px] items-center justify-center rounded-[17px] bg-white shadow-[0_10px_18px_rgba(6,18,36,0.12)]">
                  <PaymentMethodBadge type="mtn" className="h-[34px] w-[34px]" />
                </div>
                <div className="absolute right-[6%] top-[36%] flex h-[52px] w-[52px] items-center justify-center rounded-[17px] bg-white shadow-[0_10px_18px_rgba(6,18,36,0.12)]">
                  <PaymentMethodBadge type="mpesa" className="h-[34px] w-[34px]" />
                </div>
                <div className="absolute bottom-[12%] left-[18%] flex h-[50px] w-[50px] items-center justify-center rounded-[16px] bg-white shadow-[0_10px_18px_rgba(6,18,36,0.12)]">
                  <PaymentMethodBadge type="visa" className="h-[32px] w-[32px]" />
                </div>
                <div className="absolute bottom-[12%] right-[18%] flex h-[50px] w-[50px] items-center justify-center rounded-[16px] bg-white shadow-[0_10px_18px_rgba(6,18,36,0.12)]">
                  <PaymentMethodBadge type="mastercard" className="h-[32px] w-[32px]" />
                </div>

                {/* Central BRIDGE Hub */}
                <div
                  className="relative z-10 flex h-[62px] w-[62px] items-center justify-center rounded-[20px] text-white shadow-[0_14px_26px_rgba(21,101,255,0.34)]"
                  style={{
                    backgroundImage:
                      'linear-gradient(145deg, #2575FF 0%, #1565FF 58%, #093DC2 100%)',
                  }}
                >
                  <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" aria-hidden="true">
                    <path d="M4.5 16.5C6.8 11.2 10.1 8.5 12 8.5C13.9 8.5 17.2 11.2 19.5 16.5" stroke="white" strokeWidth="2.3" strokeLinecap="round" />
                    <path d="M3.5 16.5H20.5" stroke="white" strokeWidth="2.1" strokeLinecap="round" />
                  </svg>
                </div>
              </div>

              {/* Bottom Payment Received Notification */}
              <div className="relative z-10 flex items-center gap-3 rounded-[20px] bg-white px-4 py-3.5 shadow-[0_14px_24px_rgba(6,18,36,0.1)]">
                <PaymentMethodBadge type="wave" className="h-9 w-9" />
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-semibold text-[#061224]">Paiement reçu</p>
                  <p className="text-[12px] text-[#6B7E9D]">Wave, Sénégal</p>
                </div>
                <span className="text-[14px] font-semibold text-emerald-700 tabular-nums">
                  +12&nbsp;500
                </span>
              </div>
            </div>

            {/* Card 4: Paid in Seconds (Mint-Ocean pastel) */}
            <div
              className="relative flex min-h-[500px] flex-col justify-between overflow-hidden rounded-[32px] p-7 sm:p-8 lg:min-h-[520px]"
              style={{
                backgroundImage:
                  'linear-gradient(127.6deg, rgb(225, 248, 240) 14.3%, rgb(224, 242, 254) 85.7%)',
              }}
            >
              <div className="relative z-10">
                <h3 className="text-[24px] font-semibold tracking-[-0.025em] text-[#061224]">
                  Payé en quelques secondes
                </h3>
                <p className="mt-2 text-[15.5px] leading-[1.5] text-[#061224]/70">
                  Retirez votre solde dès qu&apos;un paiement est réglé.
                </p>
              </div>

              <div className="relative z-10 mt-8 flex flex-col gap-3">
                <div className="flex items-center justify-between rounded-[18px] bg-white/75 px-4 py-3 backdrop-blur-sm">
                  <div className="flex items-center gap-2.5">
                    <PaymentMethodBadge type="wave" className="h-7 w-7" />
                    <span className="text-[13.5px] font-medium text-[#061224]">Vers Wave</span>
                  </div>
                  <span className="text-[13.5px] font-semibold text-[#061224]/80 tabular-nums">
                    &minus;250&nbsp;000
                  </span>
                </div>

                <div className="flex items-center justify-between rounded-[18px] bg-white/80 px-4 py-3 backdrop-blur-sm">
                  <div className="flex items-center gap-2.5">
                    <PaymentMethodBadge type="mtn" className="h-7 w-7" />
                    <span className="text-[13.5px] font-medium text-[#061224]">Vers MTN MoMo</span>
                  </div>
                  <span className="text-[13.5px] font-semibold text-[#061224]/80 tabular-nums">
                    &minus;80&nbsp;000
                  </span>
                </div>

                <div className="rounded-[24px] bg-white p-5 shadow-[0_18px_28px_rgba(6,18,36,0.1)]">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <PaymentMethodBadge type="orange" className="h-7 w-7" />
                      <span className="text-[14px] font-semibold text-[#061224]">
                        Vers Orange Money
                      </span>
                    </div>
                    <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[12px] font-semibold text-emerald-700">
                      Payé
                    </span>
                  </div>

                  <div className="mt-3.5 flex items-baseline gap-1.5">
                    <span className="text-[32px] font-medium tracking-[-0.03em] text-[#061224] tabular-nums">
                      120&nbsp;000
                    </span>
                    <span className="text-[13px] font-medium text-[#6B7E9D]">FCFA</span>
                  </div>

                  <div className="mt-4 grid grid-cols-3 gap-2">
                    {['Demandé', 'Envoyé', 'Reçu'].map((step) => (
                      <div key={step} className="space-y-1.5">
                        <div
                          className="h-[5px] w-full rounded-full"
                          style={{
                            backgroundImage: 'linear-gradient(90deg, #38BDF8 0%, #1565FF 100%)',
                          }}
                        />
                        <p className="text-[11.5px] font-medium text-[#556682]">{step}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Card 5: Simple API (BRIDGE Deep Midnight Navy card) */}
            <div
              className="relative flex min-h-[500px] flex-col justify-between overflow-hidden rounded-[32px] p-7 sm:p-8 lg:min-h-[520px]"
              style={{
                backgroundImage:
                  'linear-gradient(135deg, rgb(12, 31, 61) 14.3%, rgb(5, 14, 30) 85.7%)',
              }}
            >
              <div
                className="pointer-events-none absolute -right-20 -bottom-24 h-[260px] w-[260px] rounded-full opacity-45 blur-3xl"
                style={{ background: 'radial-gradient(circle, #1565FF 0%, transparent 70%)' }}
              />

              <div className="relative z-10">
                <h3 className="text-[24px] font-semibold tracking-[-0.025em] text-white">
                  Une API simple
                </h3>
                <p className="mt-2 text-[15.5px] leading-[1.5] text-sky-100/70">
                  Des SDK prêts à l&apos;emploi, en production dans votre produit en quelques heures.
                </p>
              </div>

              <div className="relative z-10 mt-8 overflow-hidden rounded-[22px] border border-sky-200/20 bg-[#050E1E]/85 shadow-[0_20px_34px_rgba(0,0,0,0.45)] backdrop-blur-md">
                <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                  <div className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#ff6b6b]" />
                    <span className="h-2.5 w-2.5 rounded-full bg-[#ffd166]" />
                    <span className="h-2.5 w-2.5 rounded-full bg-[#4cd964]" />
                  </div>
                  <span className="font-mono text-[12px] text-sky-200/55">payment.js</span>
                  <span className="w-8" />
                </div>
                <pre className="overflow-x-auto p-5 font-mono text-[12.5px] leading-[1.75] text-white/85">
                  <code>
                    <span className="text-[#60A5FA]">const</span> payment ={' '}
                    <span className="text-[#60A5FA]">await</span> bridge.payments.
                    <span className="text-[#38BDF8]">create</span>({'{'}
                    {'\n'}  amount: <span className="text-[#6EE7B7]">15000</span>,
                    {'\n'}  currency: <span className="text-[#FCD34D]">&quot;XOF&quot;</span>,
                    {'\n'}  country: <span className="text-[#FCD34D]">&quot;CI&quot;</span>,
                    {'\n'}  method: <span className="text-[#FCD34D]">&quot;mobile_money&quot;</span>,
                    {'\n'}  redirectUrl: <span className="text-[#FCD34D]">&quot;/merci&quot;</span>
                    {'\n'}
                    {'}'});
                  </code>
                </pre>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          BAND 3 — TRANSPARENT PRICING & INTERACTIVE CALCULATOR (#pricing)
         ===================================================================== */}
      <section id="pricing" className="bg-white py-6 lg:py-10">
        <div className="mx-auto max-w-[1240px] px-4 sm:px-6 lg:px-0">
          <div
            className="relative overflow-hidden rounded-[36px] px-6 py-12 sm:px-10 lg:px-[64px] lg:py-[68px]"
            style={{
              backgroundImage:
                'linear-gradient(148deg, rgb(6, 28, 74) 8%, rgb(21, 101, 255) 54%, rgb(2, 132, 199) 92%)',
            }}
          >
            {/* Concentric luminous rings behind calculator */}
            <div className="pointer-events-none absolute -right-24 top-1/2 h-[620px] w-[620px] -translate-y-1/2 rounded-full border border-white/15" />
            <div className="pointer-events-none absolute -right-6 top-1/2 h-[460px] w-[460px] -translate-y-1/2 rounded-full border border-white/18" />
            <div className="pointer-events-none absolute right-14 top-1/2 h-[300px] w-[300px] -translate-y-1/2 rounded-full border border-white/22" />

            <div className="relative z-10 grid grid-cols-1 items-center gap-12 lg:grid-cols-12">
              {/* Left Copy & Highlights */}
              <div className="flex flex-col items-start lg:col-span-7">
                <h2 className="text-[clamp(30px,4.2vw,44px)] font-medium leading-[1.1] tracking-[-0.035em] text-white">
                  <span className="block">Vous ne payez que lorsque</span>
                  <span className="block">vous êtes payé</span>
                </h2>

                <div className="mt-6 bg-gradient-to-b from-white from-[25%] to-[#A5DCFF] bg-clip-text text-[clamp(64px,9vw,112px)] font-medium leading-none tracking-[-0.05em] text-transparent tabular-nums">
                  1,75%
                </div>

                <p className="mt-4 max-w-[440px] text-[16px] leading-[1.5] text-white/85">
                  À partir de, par transaction mobile money, plus 100 FCFA
                </p>

                {/* 3 Frosted Glass Feature Boxes */}
                <div className="mt-8 flex flex-wrap gap-3">
                  {[
                    { title: 'Aucun abonnement', sub: 'Aucun coût mensuel' },
                    { title: '5%', sub: 'Carte bancaire' },
                    { title: 'De 200 à 9\u00A0999\u00A0999', sub: 'FCFA par transaction' },
                  ].map((box) => (
                    <div
                      key={box.title}
                      className="flex flex-col gap-1 rounded-[18px] border border-white/30 bg-gradient-to-b from-white/20 to-white/10 px-[18px] py-[14px] backdrop-blur-md"
                    >
                      <span className="text-[15.5px] font-semibold text-white">{box.title}</span>
                      <span className="text-[13px] font-medium text-sky-100/85">{box.sub}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Right Interactive White Calculator Card */}
              <div className="lg:col-span-5">
                <div className="mx-auto flex w-full max-w-[420px] flex-col gap-[22px] rounded-[28px] bg-white p-6 sm:p-[28px] shadow-[0_34px_40px_rgba(6,18,36,0.36)]">
                  <div>
                    <p className="text-[14px] font-medium text-[#6B7E9D]">Votre client paie</p>
                    <div className="mt-1 flex items-baseline gap-2">
                      <span className="text-[44px] font-medium tracking-[-0.04em] text-[#061224] sm:text-[52px] tabular-nums">
                        {formatFcfa(calcAmount)}
                      </span>
                      <span className="text-[17px] font-medium text-[#6B7E9D]">FCFA</span>
                    </div>
                  </div>

                  {/* Interactive 41-tick vertical scale */}
                  <div className="relative h-[60px] w-full select-none">
                    <div className="pointer-events-none flex h-full w-full items-center justify-between">
                      {Array.from({ length: 41 }, (_, idx) => {
                        const isThumb = idx === calcTick;
                        const isMajor = idx % 5 === 0;
                        if (isThumb) {
                          return (
                            <span
                              key={idx}
                              className="h-[52px] w-[4px] rounded-[2px] transition-all"
                              style={{
                                backgroundImage:
                                  'linear-gradient(180deg, #38BDF8 0%, #1565FF 55%, #093DC2 100%)',
                              }}
                            />
                          );
                        }
                        return (
                          <span
                            key={idx}
                            className={`w-[3px] rounded-[2px] transition-colors ${
                              isMajor ? 'h-[28px]' : 'h-[18px]'
                            } ${idx < calcTick ? 'bg-[#60A5FA]' : 'bg-[#DCE5F4]'}`}
                          />
                        );
                      })}
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={40}
                      step={1}
                      value={calcTick}
                      onChange={(e) => setCalcTick(Number(e.target.value))}
                      aria-label="Montant payé par votre client en FCFA"
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    />
                  </div>

                  {/* Fee Breakdown */}
                  <div className="flex flex-col gap-3.5 text-[15px]">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-[#556682]">Mobile money 1,75%</span>
                      <span className="font-semibold text-[#061224] tabular-nums">
                        &minus;{formatFcfa(mmFee)} FCFA
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-[#556682]">Frais fixes</span>
                      <span className="font-semibold text-[#061224] tabular-nums">
                        &minus;{fixedFee} FCFA
                      </span>
                    </div>
                  </div>

                  {/* Net Received Box */}
                  <div className="flex items-center justify-between rounded-[20px] bg-gradient-to-r from-[#EBF3FF] to-[#E4F6FF] px-5 py-[18px]">
                    <span className="text-[15px] font-semibold text-[#061224]">Vous recevez</span>
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-[28px] font-medium tracking-[-0.025em] text-[#061224] sm:text-[30px] tabular-nums">
                        {formatFcfa(netReceive)}
                      </span>
                      <span className="text-[14px] font-medium text-[#6B7E9D]">FCFA</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onNavigate(isAuthenticated ? dashboardPath : '/register')}
                    className="cursor-pointer flex w-full items-center justify-center rounded-full py-[16px] text-[15.5px] font-semibold bridge-electric-btn"
                  >
                    {isAuthenticated ? 'Ouvrir mon compte' : 'Créer votre compte'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          BAND 4 — 24 AFRICAN COUNTRIES + AFRICA MAP (#countries)
          STRICTLY NO PERCENTAGES ON ANY COUNTRY!
         ===================================================================== */}
      <section id="countries" className="bg-white py-10 lg:py-14">
        <div className="mx-auto max-w-[1240px] px-4 sm:px-6 lg:px-0">
          <div
            className="relative overflow-hidden rounded-[36px] px-6 py-12 sm:px-10 lg:min-h-[760px] lg:px-[60px] lg:py-[64px]"
            style={{
              backgroundImage:
                'linear-gradient(148.5deg, rgb(235, 243, 255) 14.3%, rgb(228, 246, 255) 85.7%)',
            }}
          >
            {/* Ambient soft sky-blue orb right side */}
            <div
              className="pointer-events-none absolute -right-24 -top-20 h-[620px] w-[620px] rounded-full opacity-55 blur-3xl"
              style={{
                background: 'radial-gradient(circle, rgba(56, 189, 248, 0.28) 0%, transparent 70%)',
              }}
            />

            <div className="relative z-10 grid grid-cols-1 items-center gap-12 lg:grid-cols-12">
              {/* Left Column: Heading + 24 Country Chips (NO percentages!) + Cards Note */}
              <div className="flex flex-col items-start lg:col-span-6">
                <h2 className="text-[clamp(36px,5.2vw,56px)] font-medium leading-[1.06] tracking-[-0.04em] text-[#061224]">
                  <span className="block">24 pays,</span>
                  <span className="block">une seule intégration</span>
                </h2>

                <p className="mt-4 max-w-[440px] text-[16.5px] leading-[1.55] text-[#556682]">
                  Acceptez les moyens de paiement préférés de vos utilisateurs à travers tout le
                  continent avec un seul compte BRIDGE :
                </p>

                {/* 24 Country Pills — Flag + Country Name ONLY (ZERO percentages!) */}
                <ul className="mt-7 flex flex-wrap items-center gap-[8px]">
                  {AFRICAN_COUNTRIES.map((country) => {
                    const isSelected = activeCountry === country.code;
                    return (
                      <li key={country.code}>
                        <button
                          type="button"
                          onMouseEnter={() => setActiveCountry(country.code)}
                          onMouseLeave={() => setActiveCountry(null)}
                          onClick={() =>
                            setActiveCountry((prev) =>
                              prev === country.code ? null : country.code
                            )
                          }
                          className={`cursor-pointer inline-flex items-center gap-[8px] rounded-full bg-white py-[7px] pl-[7px] pr-[14px] shadow-[0_2px_4px_rgba(6,18,36,0.06)] transition-all duration-150 ${
                            isSelected
                              ? 'ring-2 ring-[#1565FF] -translate-y-0.5 shadow-[0_6px_14px_rgba(21,101,255,0.2)]'
                              : 'hover:-translate-y-0.5 hover:shadow-[0_6px_12px_rgba(6,18,36,0.1)]'
                          }`}
                        >
                          <CountryFlag
                            code={country.code}
                            className="h-[26px] w-[26px]"
                            label={country.name}
                          />
                          <span className="whitespace-nowrap text-[14px] font-medium text-[#061224]">
                            {country.name}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>

                {/* Bottom International Cards Note */}
                <div className="mt-8 flex items-center gap-3">
                  <div className="flex -space-x-1.5">
                    <PaymentMethodBadge type="visa" className="h-[30px] w-[30px] ring-2 ring-white rounded-[9px]" />
                    <PaymentMethodBadge type="mastercard" className="h-[30px] w-[30px] ring-2 ring-white rounded-[9px]" />
                  </div>
                  <p className="text-[14px] font-medium leading-snug text-[#556682]">
                    Et aussi Visa, Mastercard et virement SWIFT dans le monde entier
                  </p>
                </div>
              </div>

              {/* Right Column: Vector Africa Map with 14 Floating Flag Pins */}
              <div className="mx-auto w-full max-w-[560px] lg:col-span-6 lg:max-w-none">
                <AfricaMapGraphic
                  activeCode={activeCountry}
                  onSelectCountry={(code) =>
                    setActiveCountry((prev) => (prev === code ? null : code))
                  }
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          BAND 5 — SECURITY 4-CARD ROW (#security)
         ===================================================================== */}
      <section id="security" className="bg-white py-20 lg:py-28">
        <div className="mx-auto max-w-[1240px] px-4 sm:px-6 lg:px-0">
          <h2 className="text-[clamp(32px,5vw,60px)] font-medium leading-[1.06] tracking-[-0.04em] text-[#061224]">
            <span className="block">Votre argent est protégé.</span>
            <span className="block">Vos données le sont encore plus.</span>
          </h2>

          <div className="mt-12 grid grid-cols-1 gap-[20px] sm:grid-cols-2 lg:grid-cols-4">
            {/* Security Card 1: Fonds sécurisés */}
            <div
              className="relative flex h-[416px] flex-col justify-between overflow-hidden rounded-[30px] p-[26px]"
              style={{
                backgroundImage:
                  'linear-gradient(125.3deg, rgb(232, 241, 255) 14.3%, rgb(220, 236, 255) 85.7%)',
              }}
            >
              {/* Vault Dial Graphic */}
              <div className="relative mx-auto mt-3 flex h-[212px] w-[212px] items-center justify-center">
                <div className="absolute inset-0 rounded-full border border-white/80 bg-white/40 shadow-[0_18px_36px_rgba(21,101,255,0.14)]" />
                {Array.from({ length: 12 }, (_, idx) => (
                  <span
                    key={idx}
                    className="absolute left-1/2 top-2.5 h-3 w-[2.5px] -translate-x-1/2 rounded-full bg-[#1565FF]/35 origin-[50%_96px]"
                    style={{ transform: `translateX(-50%) rotate(${idx * 30}deg)` }}
                  />
                ))}
                <div className="relative flex h-[132px] w-[132px] items-center justify-center rounded-full bg-white shadow-[0_16px_30px_rgba(21,101,255,0.2)]">
                  <div
                    className="flex h-[68px] w-[68px] items-center justify-center rounded-full text-white shadow-[0_10px_20px_rgba(21,101,255,0.34)]"
                    style={{
                      backgroundImage: 'linear-gradient(140deg, #38BDF8 0%, #1565FF 100%)',
                    }}
                  >
                    <ShieldCheck className="h-8 w-8" />
                  </div>
                </div>
              </div>

              <div>
                <h3 className="text-[20px] font-semibold tracking-[-0.02em] text-[#061224]">
                  Fonds sécurisés
                </h3>
                <p className="mt-2 text-[14.5px] leading-[1.5] text-[#061224]/70">
                  Vos soldes sont isolés et protégés à chaque étape de vos encaissements.
                </p>
              </div>
            </div>

            {/* Security Card 2: Chiffrement de bout en bout */}
            <div
              className="relative flex h-[416px] flex-col justify-between overflow-hidden rounded-[30px] p-[26px]"
              style={{
                backgroundImage:
                  'linear-gradient(125.3deg, rgb(224, 245, 255) 14.3%, rgb(226, 238, 255) 85.7%)',
              }}
            >
              <div className="relative mx-auto mt-3 flex h-[212px] w-full max-w-[236px] items-center justify-center">
                <div className="grid grid-cols-8 gap-[7px]">
                  {DOT_MATRIX.flatMap((row, rIdx) =>
                    row.map((op, cIdx) => (
                      <div
                        key={`${rIdx}-${cIdx}`}
                        className="landing-twinkle h-[20px] w-[20px] rounded-[6px] bg-[#1565FF]"
                        style={
                          {
                            opacity: op / 100,
                            '--o': op / 100,
                            '--d': `${(rIdx + cIdx) * 240}ms`,
                          } as React.CSSProperties
                        }
                      />
                    ))
                  )}
                </div>

                <div className="absolute flex h-[104px] w-[104px] items-center justify-center rounded-[34px] bg-white shadow-[0_18px_28px_rgba(21,101,255,0.22)]">
                  <Lock className="h-[44px] w-[44px] text-[#1565FF]" strokeWidth={2} />
                </div>
              </div>

              <div>
                <h3 className="text-[20px] font-semibold tracking-[-0.02em] text-[#061224]">
                  Chiffrement complet
                </h3>
                <p className="mt-2 text-[14.5px] leading-[1.5] text-[#061224]/70">
                  Toutes vos transactions et données sont chiffrées en transit et au repos.
                </p>
              </div>
            </div>

            {/* Security Card 3: Détection de la fraude */}
            <div
              className="relative flex h-[416px] flex-col justify-between overflow-hidden rounded-[30px] p-[26px]"
              style={{
                backgroundImage:
                  'linear-gradient(125.3deg, rgb(255, 238, 226) 14.3%, rgb(255, 229, 236) 85.7%)',
              }}
            >
              <div className="relative mx-auto mt-3 flex h-[216px] w-[216px] items-center justify-center">
                <div className="absolute inset-0 rounded-full border border-[#eb5e7c]/25 bg-white/30" />
                <div className="absolute inset-[32px] rounded-full border border-[#eb5e7c]/30" />
                <div className="absolute inset-[64px] rounded-full border border-[#eb5e7c]/35" />

                <div
                  className="landing-radar-sweep absolute inset-0 rounded-full"
                  style={{
                    background:
                      'conic-gradient(from 0deg, rgba(235, 76, 118, 0.34) 0deg, rgba(235, 76, 118, 0) 68deg, transparent 360deg)',
                  }}
                />

                <span className="absolute left-[44px] top-[52px] h-3 w-3 rounded-full bg-[#e64b6f]/55" />
                <span className="absolute bottom-[46px] left-[72px] h-3 w-3 rounded-full bg-[#e64b6f]/55" />
                <span className="absolute bottom-[56px] right-[40px] h-3 w-3 rounded-full bg-[#e64b6f]/55" />

                <span className="landing-halo-ping absolute right-[24px] top-[50px] h-10 w-10 rounded-full bg-[#ff4b6e]/30" />
                <span className="absolute right-[36px] top-[62px] h-4 w-4 rounded-full border-2 border-white bg-[#ff3b5c] shadow-sm" />

                <div className="absolute right-0 top-3 rounded-full bg-gradient-to-b from-[#0E2447] to-[#061224] px-3.5 py-2 text-[12px] font-semibold text-white shadow-[0_8px_14px_rgba(6,18,36,0.28)]">
                  Bloqué pour vérification
                </div>
              </div>

              <div>
                <h3 className="text-[20px] font-semibold tracking-[-0.02em] text-[#061224]">
                  Anti-fraude en direct
                </h3>
                <p className="mt-2 text-[14.5px] leading-[1.5] text-[#061224]/70">
                  Analyse automatique des risques pour bloquer les opérations suspectes.
                </p>
              </div>
            </div>

            {/* Security Card 4: Conformité */}
            <div
              className="relative flex h-[416px] flex-col justify-between overflow-hidden rounded-[30px] p-[26px]"
              style={{
                backgroundImage:
                  'linear-gradient(125.3deg, rgb(224, 248, 236) 14.3%, rgb(224, 244, 254) 85.7%)',
              }}
            >
              <div className="relative mx-auto mt-3 flex h-[216px] w-[216px] items-center justify-center">
                <div className="absolute h-[204px] w-[166px] -rotate-[7deg] rounded-[22px] bg-white/60 shadow-[0_18px_36px_rgba(13,89,77,0.12)]" />
                <div className="relative flex h-[204px] w-[166px] flex-col items-center rounded-[22px] bg-white px-5 pt-6 shadow-[0_18px_28px_rgba(13,89,77,0.14)]">
                  <div
                    className="flex h-[68px] w-[68px] items-center justify-center rounded-full text-white shadow-[0_10px_18px_rgba(13,140,77,0.34)]"
                    style={{
                      backgroundImage:
                        'linear-gradient(135deg, rgb(52, 199, 127) 14.3%, rgb(15, 143, 85) 85.7%)',
                    }}
                  >
                    <Check className="h-9 w-9 stroke-[2.8]" />
                  </div>
                  <div className="mt-6 h-[9px] w-[108px] rounded-[5px] bg-[#e3e9ee]" />
                  <div className="mt-3 h-[9px] w-[124px] rounded-[5px] bg-[#e3e9ee]" />
                  <div className="mt-3 h-[9px] w-[82px] rounded-[5px] bg-[#e3e9ee]" />
                </div>
              </div>

              <div>
                <h3 className="text-[20px] font-semibold tracking-[-0.02em] text-[#061224]">
                  Conformité KYC
                </h3>
                <p className="mt-2 text-[14.5px] leading-[1.5] text-[#061224]/70">
                  Vérification d&apos;identité, journalisation complète et contrôle réglementaire.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          BAND 6 — BRIDGE ICE-BLUE & MINT PASTEL CTA + EMBEDDED WHITE FOOTER
         ===================================================================== */}
      <footer className="bg-white px-3 pb-4 pt-2 sm:px-4">
        <div
          className="relative mx-auto max-w-[1408px] overflow-hidden rounded-[36px] px-4 pb-6 pt-16 sm:px-8 sm:pt-20 lg:px-[56px] lg:pb-[40px] lg:pt-[96px]"
          style={{
            backgroundImage:
              'linear-gradient(148.6deg, rgb(214, 232, 255) 14.3%, rgb(224, 244, 255) 52%, rgb(222, 249, 241) 88%)',
          }}
        >
          {/* Ambient radial pastel glows */}
          <div
            className="pointer-events-none absolute -left-40 -top-40 h-[560px] w-[660px] rounded-full opacity-50 blur-3xl"
            style={{ background: 'radial-gradient(circle, #60A5FA 0%, transparent 70%)' }}
          />
          <div
            className="pointer-events-none absolute -right-40 top-16 h-[560px] w-[620px] rounded-full opacity-50 blur-3xl"
            style={{ background: 'radial-gradient(circle, #38BDF8 0%, transparent 70%)' }}
          />

          {/* Centered Final CTA */}
          <div className="relative z-10 mx-auto flex max-w-[820px] flex-col items-center text-center">
            <h2 className="text-[clamp(40px,6.4vw,84px)] font-medium leading-[1.04] tracking-[-0.05em] text-[#061224]">
              <span className="block">Prêt à être payé,</span>
              <span className="block">sans frontières&nbsp;?</span>
            </h2>
            <p className="mt-5 max-w-[540px] text-[16px] leading-[1.55] text-[#283B57] sm:text-[18px]">
              Créez votre compte en quelques minutes. Sans engagement, sans carte bancaire.
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate(isAuthenticated ? dashboardPath : '/register')}
                className="cursor-pointer inline-flex items-center gap-2 rounded-full bridge-midnight-btn px-7 py-[17px] text-[16px] font-semibold"
              >
                {isAuthenticated ? 'Mon espace' : 'Commencer'}
                <ArrowRight className="h-[18px] w-[18px]" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/how-it-works')}
                className="cursor-pointer inline-flex items-center rounded-full border border-white bg-white/80 px-7 py-[17px] text-[16px] font-semibold text-[#061224] backdrop-blur-md transition-transform hover:-translate-y-0.5 hover:bg-white"
              >
                Comment ça marche
              </button>
            </div>
          </div>

          {/* Embedded White Footer Card */}
          <div className="relative z-10 mx-auto mt-14 max-w-[1240px] rounded-[28px] bg-white/95 px-6 py-9 shadow-[0_24px_48px_rgba(6,18,36,0.06)] sm:px-10 lg:mt-20 lg:px-12 lg:py-11">
            <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
              <div className="lg:col-span-4">
                <button
                  type="button"
                  onClick={() => scrollToSection('top')}
                  className="cursor-pointer focus:outline-none"
                >
                  <BrigeLogo variant="dark" size="md" />
                </button>
                <p className="mt-4 max-w-[300px] text-[14.5px] leading-[1.6] text-[#556682]">
                  L&apos;infrastructure de paiement panafricaine : mobile money, cartes et paiements
                  internationaux.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-8 sm:grid-cols-4 lg:col-span-8">
                <div>
                  <p className="text-[14px] font-semibold text-[#061224]">Produit</p>
                  <ul className="mt-4 space-y-2.5 text-[14px]">
                    {[
                      { label: 'Fonctionnalités', action: () => onNavigate('/how-it-works') },
                      { label: 'Tarifs', action: () => onNavigate('/pricing') },
                      { label: 'Pays', action: () => onNavigate('/countries') },
                      { label: 'Sécurité', action: () => onNavigate('/about') },
                    ].map((link) => (
                      <li key={link.label}>
                        <button
                          type="button"
                          onClick={link.action}
                          className="cursor-pointer text-[#556682] transition-colors hover:text-[#1565FF]"
                        >
                          {link.label}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <p className="text-[14px] font-semibold text-[#061224]">Plateforme</p>
                  <ul className="mt-4 space-y-2.5 text-[14px]">
                    {[
                      { label: 'Comment ça marche', path: '/how-it-works' },
                      { label: 'Pays & corridors', path: '/countries' },
                      { label: 'Grille tarifaire', path: '/pricing' },
                      { label: 'FAQ', path: '/faq' },
                    ].map((link) => (
                      <li key={link.path}>
                        <button
                          type="button"
                          onClick={() => onNavigate(link.path)}
                          className="cursor-pointer text-[#556682] transition-colors hover:text-[#1565FF]"
                        >
                          {link.label}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <p className="text-[14px] font-semibold text-[#061224]">Entreprise</p>
                  <ul className="mt-4 space-y-2.5 text-[14px]">
                    {[
                      { label: 'À propos', path: '/about' },
                      { label: 'Contact', path: '/contact' },
                      { label: 'Connexion', path: '/login' },
                      { label: 'Portail Admin', path: '/admin/login' },
                    ].map((link) => (
                      <li key={link.path}>
                        <button
                          type="button"
                          onClick={() => onNavigate(link.path)}
                          className="cursor-pointer text-[#556682] transition-colors hover:text-[#1565FF]"
                        >
                          {link.label}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <p className="text-[14px] font-semibold text-[#061224]">Légal</p>
                  <ul className="mt-4 space-y-2.5 text-[14px]">
                    {[
                      { label: "Conditions d'utilisation", path: '/terms' },
                      { label: 'Confidentialité', path: '/privacy' },
                      { label: 'Remboursement', path: '/refund-policy' },
                    ].map((link) => (
                      <li key={link.path}>
                        <button
                          type="button"
                          onClick={() => onNavigate(link.path)}
                          className="cursor-pointer text-[#556682] transition-colors hover:text-[#1565FF]"
                        >
                          {link.label}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>

            <div className="mt-10 flex flex-col gap-3 border-t border-[#E2E9F5] pt-6 text-[13px] text-[#6B7E9D] sm:flex-row sm:items-center sm:justify-between">
              <p>© {new Date().getFullYear()} BRIDGE. Tous droits réservés.</p>
              <p className="max-w-[580px] sm:text-right">
                BRIDGE facilite l&apos;intégration et l&apos;orchestration de paiements mobiles et
                cartes en Afrique avec conformité KYC et supervision des risques.
              </p>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
};
