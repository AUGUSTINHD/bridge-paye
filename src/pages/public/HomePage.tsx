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
      <section className="bg-white dark:bg-[#0E1526] night:bg-[#060B18] border-b border-slate-200/70 dark:border-slate-800/80 night:border-[#162344]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-14 lg:py-22 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p className="text-xs font-semibold text-[#1D63ED] dark:text-blue-400 night:text-blue-400 tracking-wide mb-3.5">
              BRIDGE · Infrastructure financière panafricaine
            </p>
            <h1 className="font-display text-3xl sm:text-4xl lg:text-[2.75rem] font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] tracking-tight leading-[1.14] max-w-xl [text-wrap:balance]">
              Facilitez vos transferts d’argent en Afrique.
            </h1>
            <p className="mt-5 text-[15px] sm:text-base text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] leading-relaxed max-w-lg">
              Envoyez des fonds entre pays africains, encaissez vos clients par liens de paiement et QR Code, et pilotez votre trésorerie en toute sérénité.
            </p>

            {/* Primary & Secondary Actions */}
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('/register')}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-[#1D63ED] rounded-[14px] hover:bg-[#0B1F3A] dark:hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-[0_6px_18px_rgba(29,99,237,0.22)]"
              >
                Créer un compte
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className="inline-flex items-center px-5 py-3 text-sm font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-[#111829] night:bg-[#0A1122] rounded-[14px] hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Se connecter
              </button>
            </div>

            {/* Quiet Quick-Access Links */}
            <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium text-slate-500 dark:text-slate-400">
              <button
                type="button"
                onClick={() => onNavigate('/app/send-money')}
                className="inline-flex items-center gap-1 hover:text-[#1D63ED] dark:hover:text-blue-400 transition-colors cursor-pointer"
              >
                Envoyer de l’argent
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onNavigate('/app/payment-links')}
                className="inline-flex items-center gap-1 hover:text-[#1D63ED] dark:hover:text-blue-400 transition-colors cursor-pointer"
              >
                Recevoir par lien QR
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="mt-8 pt-6 border-t border-slate-100 dark:border-slate-800/80 night:border-[#162344] flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500 dark:text-slate-400 night:text-[#8DA2CB]">
              <span>10 pays connectés</span>
              <span aria-hidden="true">·</span>
              <span>XAF · XOF · NGN · GHS · KES · CDF</span>
              <span aria-hidden="true">·</span>
              <span>Traçabilité comptable instantanée</span>
            </div>
          </div>

          <div className="lg:col-span-6 flex">
            <div className="w-full rounded-[24px] overflow-hidden border border-slate-200/75 dark:border-slate-800 night:border-[#192847] bg-gradient-to-br from-[#0B1F3A] to-[#1E3A8A] min-h-[280px] lg:min-h-[420px] flex items-center justify-center relative shadow-[0_14px_40px_rgba(11,31,58,0.08)]">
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
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-14">
        <div className="bg-white dark:bg-[#111829] night:bg-[#0A1122] border border-slate-200/75 dark:border-slate-800 night:border-[#192847] rounded-[22px] p-6 sm:p-8 shadow-[0_4px_24px_rgba(11,31,58,0.045)] dark:shadow-none">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-slate-100 dark:border-slate-800/80 night:border-[#162344]">
            <div>
              <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                Simulateur de corridor et frais transparents
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 night:text-[#8DA2CB] mt-1">
                Estimez instantanément le taux de change, les frais BRIDGE et le montant net perçu.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/countries')}
              className="text-sm font-semibold text-[#1D63ED] dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Voir tous les corridors →
            </button>
          </div>

          <div className="mt-6 grid grid-cols-1 md:grid-cols-4 gap-5 items-end">
            <div>
              <label htmlFor="sim-from" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-2">
                Pays d’envoi
              </label>
              <select
                id="sim-from"
                value={fromCountry}
                onChange={(e) => setFromCountry(e.target.value)}
                className="w-full px-3.5 py-3 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-[12px] bg-[#F7F8FC] dark:bg-[#0E1627] night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 focus:bg-white dark:focus:bg-[#111829]"
              >
                {DEFAULT_COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name} ({c.currencyCode})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="sim-to" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-2">
                Pays destinataire
              </label>
              <select
                id="sim-to"
                value={toCountry}
                onChange={(e) => setToCountry(e.target.value)}
                className="w-full px-3.5 py-3 text-sm border border-slate-200 dark:border-slate-700 night:border-[#25365C] rounded-[12px] bg-[#F7F8FC] dark:bg-[#0E1627] night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 focus:bg-white dark:focus:bg-[#111829]"
              >
                {DEFAULT_COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name} ({c.currencyCode})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="sim-amount" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-2">
                Montant envoyé ({sourceCountry.currencyCode})
              </label>
              <input
                id="sim-amount"
                type="number"
                min={0}
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="w-full px-3.5 py-3 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 night:border-[#25365C] bg-[#F7F8FC] dark:bg-[#0E1627] night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 rounded-[12px] focus:bg-white dark:focus:bg-[#111829]"
              />
            </div>

            <button
              type="button"
              onClick={() => onNavigate('/app/send-money')}
              className="w-full py-3 px-4 text-sm font-semibold bg-[#0B1F3A] dark:bg-[#1D63ED] dark:hover:bg-blue-500 text-white rounded-[12px] hover:bg-[#1D63ED] transition-colors cursor-pointer"
            >
              Lancer ce transfert
            </button>
          </div>

          <div className="mt-6 pt-6 border-t border-slate-100 dark:border-slate-800/80 night:border-[#162344] grid grid-cols-2 lg:grid-cols-4 gap-6">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Taux appliqué</p>
              <p className="mt-1 text-base font-mono font-semibold text-[#0B1F3A] dark:text-slate-100 tabular-nums">
                1 {sourceCountry.currencyCode} = {rate} {destCountry.currencyCode}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Frais BRIDGE</p>
              <p className="mt-1 text-base font-mono font-semibold text-[#0B1F3A] dark:text-slate-100 tabular-nums">
                {formatMoney(fee, sourceCountry.currencyCode)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Total débité</p>
              <p className="mt-1 text-base font-mono font-semibold text-[#0B1F3A] dark:text-slate-100 tabular-nums">
                {formatMoney(numericAmount + fee, sourceCountry.currencyCode)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Montant net reçu</p>
              <p className="mt-1 text-lg font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                {formatMoney(netReceived, destCountry.currencyCode)}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Capabilities Asymmetric Bento Section */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-4 pb-16">
        <div className="mb-10 max-w-2xl">
          <h2 className="font-display text-2xl sm:text-[28px] font-semibold text-[#0B1F3A] dark:text-slate-100 tracking-tight leading-snug">
            Une architecture financière pensée pour particuliers et marchands
          </h2>
          <p className="mt-2.5 text-sm sm:text-base text-slate-500 dark:text-slate-400 leading-relaxed">
            Chaque opération repose sur un grand livre comptable à double entrée, une vérification OTP et un contrôle des risques en temps réel.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white dark:bg-[#111829] night:bg-[#0A1122] border border-slate-200/75 dark:border-slate-800 night:border-[#192847] rounded-[22px] overflow-hidden grid grid-cols-1 md:grid-cols-2 items-stretch shadow-[0_4px_20px_rgba(11,31,58,0.04)] dark:shadow-none">
            <div className="p-7 sm:p-8 flex flex-col justify-between">
              <div>
                <div className="w-10 h-10 rounded-[14px] bg-[#EEF4FF] dark:bg-[#1D63ED]/15 text-[#1D63ED] dark:text-blue-400 flex items-center justify-center mb-5">
                  <QrCode className="w-5 h-5" />
                </div>
                <h3 className="font-display text-lg sm:text-xl font-semibold text-[#0B1F3A] dark:text-slate-100">
                  Liens de paiement et QR Codes marchands
                </h3>
                <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Générez des liens sécurisés à montant fixe ou libre avec QR Code téléchargeable. Vos clients paient instantanément sans créer de compte.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/app/payment-links')}
                className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-[#1D63ED] dark:text-blue-400 hover:underline cursor-pointer"
              >
                Créer un lien de paiement <ArrowRight className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-slate-100 dark:bg-slate-800 min-h-[220px]">
              <img
                src="/src/assets/images/merchant_qr_checkout_1797195521119.jpg"
                alt="Encaissement par QR Code BRIDGE en boutique"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>

          <div className="bg-white dark:bg-[#111829] night:bg-[#0A1122] border border-slate-200/75 dark:border-slate-800 night:border-[#192847] rounded-[22px] p-7 sm:p-8 flex flex-col justify-between shadow-[0_4px_20px_rgba(11,31,58,0.04)] dark:shadow-none">
            <div>
              <div className="w-10 h-10 rounded-[14px] bg-[#EEF4FF] dark:bg-[#1D63ED]/15 text-[#1D63ED] dark:text-blue-400 flex items-center justify-center mb-5">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <h3 className="font-display text-lg sm:text-xl font-semibold text-[#0B1F3A] dark:text-slate-100">
                Sécurité bancaire et Ledger comptable
              </h3>
              <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Protection anti-double dépense par transactions atomiques, validation OTP, vérification KYC et journalisation d’audit inaltérable.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/how-it-works')}
              className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-[#1D63ED] dark:text-blue-400 hover:underline cursor-pointer"
            >
              Découvrir le fonctionnement <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-white dark:bg-[#111829] night:bg-[#0A1122] border border-slate-200/75 dark:border-slate-800 night:border-[#192847] rounded-[20px] p-6 shadow-[0_4px_20px_rgba(11,31,58,0.04)] dark:shadow-none">
            <div className="w-9 h-9 rounded-[12px] bg-[#EEF4FF] dark:bg-[#1D63ED]/15 text-[#1D63ED] dark:text-blue-400 flex items-center justify-center mb-4">
              <Globe2 className="w-4.5 h-4.5" />
            </div>
            <h3 className="font-display text-base font-semibold text-[#0B1F3A] dark:text-slate-100">
              Corridors CEMAC, UEMOA & Anglophones
            </h3>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Cameroun, Côte d’Ivoire, Sénégal, Nigeria, Ghana, Kenya, Bénin, Togo, Gabon et RD Congo réunis sur une interface unique.
            </p>
          </div>

          <div className="bg-white dark:bg-[#111829] night:bg-[#0A1122] border border-slate-200/75 dark:border-slate-800 night:border-[#192847] rounded-[20px] p-6 shadow-[0_4px_20px_rgba(11,31,58,0.04)] dark:shadow-none">
            <div className="w-9 h-9 rounded-[12px] bg-[#EEF4FF] dark:bg-[#1D63ED]/15 text-[#1D63ED] dark:text-blue-400 flex items-center justify-center mb-4">
              <RefreshCw className="w-4.5 h-4.5" />
            </div>
            <h3 className="font-display text-base font-semibold text-[#0B1F3A] dark:text-slate-100">
              Gestion des dettes et recouvrement
            </h3>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Suivi transparent des échéances, remboursements totaux ou partiels depuis votre portefeuille et reçus PDF certifiés.
            </p>
          </div>

          <div className="bg-white dark:bg-[#111829] night:bg-[#0A1122] border border-slate-200/75 dark:border-slate-800 night:border-[#192847] rounded-[20px] overflow-hidden flex flex-col shadow-[0_4px_20px_rgba(11,31,58,0.04)] dark:shadow-none">
            <div className="h-36 bg-slate-100 dark:bg-slate-800">
              <img
                src="/src/assets/images/about_africa_corridors_1797195522686.jpg"
                alt="District financier moderne en Afrique de l'Ouest"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-6">
              <h3 className="font-display text-base font-semibold text-[#0B1F3A] dark:text-slate-100">
                Architecture API prête pour vos agrégateurs
              </h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Connectez vos prestataires de paiement via variables d’environnement et webhooks signés HMAC-SHA256.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
