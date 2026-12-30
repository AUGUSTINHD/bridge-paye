import React, { useState } from 'react';
import { ArrowRight, QrCode, ShieldCheck, Globe2, RefreshCw } from 'lucide-react';
import { DEFAULT_CORRIDORS, DEFAULT_COUNTRIES, calculateCorridorFee, formatMoney } from '../../data/catalog.ts';

interface HomePageProps {
  onNavigate: (path: string) => void;
}

export const HomePage: React.FC<HomePageProps> = ({ onNavigate }) => {
  const [fromCountry, setFromCountry] = useState('CM');
  const [toCountry, setToCountry] = useState('CI');
  const [amountInput, setAmountInput] = useState('100000');

  const sourceCountry = DEFAULT_COUNTRIES.find((c) => c.code === fromCountry) || DEFAULT_COUNTRIES[0];
  const destCountry = DEFAULT_COUNTRIES.find((c) => c.code === toCountry) || DEFAULT_COUNTRIES[1];
  const corridor = DEFAULT_CORRIDORS.find(
    (c) => c.fromCountry === fromCountry && c.toCountry === toCountry,
  );
  const numericAmount = Math.max(0, Number(amountInput) || 0);
  const { fee, netReceived, rate } = calculateCorridorFee(numericAmount, corridor);

  return (
    <div>
      {/* Hero Section */}
      <section className="bg-white dark:bg-slate-900 night:bg-[#0B1224] border-b border-slate-200 dark:border-slate-800 night:border-[#1E2E4F]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p className="text-xs font-semibold text-[#1D4ED8] dark:text-blue-400 night:text-blue-400 tracking-wide mb-3">
              BRIDGE · Infrastructure financière panafricaine
            </p>
            <h1 className="font-display text-4xl sm:text-5xl font-extrabold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] tracking-tight leading-[1.1] max-w-xl [text-wrap:balance]">
              Facilitez vos transferts d’argent en Afrique.
            </h1>
            <p className="mt-5 text-base sm:text-lg text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] leading-relaxed max-w-xl">
              Envoyez des fonds entre pays africains, encaissez vos clients par liens de paiement et QR Code, et pilotez votre trésorerie sur un grand livre comptable vérifiable.
            </p>

            {/* Primary & Requested Action Buttons */}
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('/register')}
                className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#1D4ED8] rounded-lg hover:bg-[#0B1F3A] dark:hover:bg-blue-500 night:hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Créer un compte
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className="inline-flex items-center px-5 py-3 text-sm font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] border border-slate-300 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-900 night:bg-[#0B1224] rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 night:hover:bg-[#101A33] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Se connecter
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/app/send-money')}
                className="inline-flex items-center px-4 py-3 text-sm font-medium text-slate-700 dark:text-slate-200 night:text-[#E6EEFF] bg-slate-100 dark:bg-slate-800 night:bg-[#101A33] rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 night:hover:bg-[#172546] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Envoyer de l’argent
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/app/payment-links')}
                className="inline-flex items-center px-4 py-3 text-sm font-medium text-slate-700 dark:text-slate-200 night:text-[#E6EEFF] bg-slate-100 dark:bg-slate-800 night:bg-[#101A33] rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 night:hover:bg-[#172546] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Recevoir de l’argent
              </button>
            </div>

            <div className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] flex flex-wrap items-center gap-6 text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
              <span>10 pays connectés</span>
              <span aria-hidden="true">·</span>
              <span>XAF / XOF / NGN / GHS / KES / CDF</span>
              <span aria-hidden="true">·</span>
              <span>Règlement instantané avec traçabilité comptable</span>
            </div>
          </div>

          <div className="lg:col-span-6 flex">
            <div className="w-full rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] bg-gradient-to-br from-[#0B1F3A] to-[#1E3A8A] min-h-[280px] lg:min-h-[400px] flex items-center justify-center relative">
              <img
                src="/src/assets/images/hero_brige_fintech_1797195522557.jpg"
                alt="Équipe financière utilisant la plateforme BRIDGE pour les paiements transfrontaliers en Afrique"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Full-Width Corridor Fee & Exchange Rate Simulator */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-12">
        <div className="bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-xl p-6 sm:p-8">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800 night:border-[#1E2E4F]">
            <div>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                Simulateur de corridor et de frais transparents
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 night:text-[#8DA2CB] mt-1">
                Calculez instantanément le taux de change, les frais BRIDGE et le montant net perçu par votre destinataire.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/countries')}
              className="text-sm font-semibold text-[#1D4ED8] dark:text-blue-400 night:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Voir tous les corridors →
            </button>
          </div>

          <div className="mt-6 grid grid-cols-1 md:grid-cols-4 gap-5 items-end">
            <div>
              <label htmlFor="sim-from" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                Pays d’envoi
              </label>
              <select
                id="sim-from"
                value={fromCountry}
                onChange={(e) => setFromCountry(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 dark:border-slate-700 night:border-[#25365C] rounded-lg bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              >
                {DEFAULT_COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name} ({c.currencyCode})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="sim-to" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                Pays destinataire
              </label>
              <select
                id="sim-to"
                value={toCountry}
                onChange={(e) => setToCountry(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 dark:border-slate-700 night:border-[#25365C] rounded-lg bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              >
                {DEFAULT_COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name} ({c.currencyCode})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="sim-amount" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                Montant envoyé ({sourceCountry.currencyCode})
              </label>
              <input
                id="sim-amount"
                type="number"
                min={0}
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-300 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>

            <button
              type="button"
              onClick={() => onNavigate('/app/send-money')}
              className="w-full py-2.5 px-4 text-sm font-semibold bg-[#0B1F3A] dark:bg-[#1D63ED] dark:hover:bg-blue-500 night:bg-[#1D63ED] night:hover:bg-blue-500 text-white rounded-lg hover:bg-[#1D4ED8] transition-colors cursor-pointer"
            >
              Lancer ce transfert
            </button>
          </div>

          <div className="mt-6 pt-6 border-t border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] grid grid-cols-2 lg:grid-cols-4 gap-6">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">Taux appliqué</p>
              <p className="mt-1 text-base font-mono font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] tabular-nums">
                1 {sourceCountry.currencyCode} = {rate} {destCountry.currencyCode}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">Frais BRIDGE</p>
              <p className="mt-1 text-base font-mono font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] tabular-nums">
                {formatMoney(fee, sourceCountry.currencyCode)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">Total débité</p>
              <p className="mt-1 text-base font-mono font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] tabular-nums">
                {formatMoney(numericAmount + fee, sourceCountry.currencyCode)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">Montant net reçu</p>
              <p className="mt-1 text-lg font-mono font-bold text-emerald-700 dark:text-emerald-400 night:text-emerald-400 tabular-nums">
                {formatMoney(netReceived, destCountry.currencyCode)}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Capabilities Asymmetric Bento Section */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
        <div className="mb-8">
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] tracking-tight">
            Une architecture financière complète pour particuliers et marchands
          </h2>
          <p className="mt-2 text-slate-600 dark:text-slate-400 night:text-[#8DA2CB] max-w-2xl">
            Chaque opération repose sur un grand livre comptable à double entrée, une vérification OTP et un contrôle des risques en temps réel.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-2 items-stretch">
            <div className="p-6 sm:p-8 flex flex-col justify-between">
              <div>
                <div className="w-10 h-10 rounded-lg bg-blue-50 dark:bg-blue-950/60 night:bg-blue-950/60 text-[#1D4ED8] dark:text-blue-400 night:text-blue-400 flex items-center justify-center mb-4">
                  <QrCode className="w-5 h-5" />
                </div>
                <h3 className="font-display text-xl font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                  01. Liens de paiement et QR Codes marchands
                </h3>
                <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] leading-relaxed">
                  Générez des liens sécurisés à montant fixe ou libre avec QR Code téléchargeable et imprimable. Vos clients paient depuis n’importe quel canal sans même créer de compte.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/app/payment-links')}
                className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-[#1D4ED8] dark:text-blue-400 night:text-blue-400 hover:underline cursor-pointer"
              >
                Créer un lien de paiement <ArrowRight className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-slate-100 dark:bg-slate-800 night:bg-[#070D1B] min-h-[220px]">
              <img
                src="/src/assets/images/merchant_qr_checkout_1797195521119.jpg"
                alt="Encaissement par QR Code BRIDGE en boutique"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-xl p-6 sm:p-8 flex flex-col justify-between">
            <div>
              <div className="w-10 h-10 rounded-lg bg-blue-50 dark:bg-blue-950/60 night:bg-blue-950/60 text-[#1D4ED8] dark:text-blue-400 night:text-blue-400 flex items-center justify-center mb-4">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <h3 className="font-display text-xl font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                02. Sécurité bancaire et Ledger comptable
              </h3>
              <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] leading-relaxed">
                Protection anti-double dépense par transactions atomiques, validation OTP à usage unique, vérification KYC multi-niveaux et journalisation d’audit inaltérable.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/how-it-works')}
              className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-[#1D4ED8] dark:text-blue-400 night:text-blue-400 hover:underline cursor-pointer"
            >
              Découvrir le fonctionnement <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-xl p-6">
            <Globe2 className="w-5 h-5 text-[#1D4ED8] dark:text-blue-400 night:text-blue-400 mb-3" />
            <h3 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
              03. Corridors CEMAC, UEMOA & Anglophones
            </h3>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] leading-relaxed">
              Cameroun, Côte d’Ivoire, Sénégal, Nigeria, Ghana, Kenya, Bénin, Togo, Gabon et RD Congo réunis sur une interface unique.
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-xl p-6">
            <RefreshCw className="w-5 h-5 text-[#1D4ED8] dark:text-blue-400 night:text-blue-400 mb-3" />
            <h3 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
              04. Gestion des dettes et recouvrement
            </h3>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] leading-relaxed">
              Suivi transparent des échéances, remboursements totaux ou partiels depuis votre portefeuille et reçus PDF certifiés.
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-xl overflow-hidden flex flex-col">
            <div className="h-36 bg-slate-100 dark:bg-slate-800 night:bg-[#070D1B]">
              <img
                src="/src/assets/images/about_africa_corridors_1797195522686.jpg"
                alt="District financier moderne en Afrique de l'Ouest"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-5">
              <h3 className="font-display text-base font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                05. Architecture API prête pour vos agrégateurs
              </h3>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
                Connectez votre propre API de paiement via variables d’environnement et webhooks signés HMAC-SHA256.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
