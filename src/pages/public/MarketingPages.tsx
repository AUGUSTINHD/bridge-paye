import React, { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Send,
  HelpCircle,
  Globe,
  Shield,
  Layers,
  Sparkles,
} from 'lucide-react';
import { DEFAULT_CORRIDORS, DEFAULT_COUNTRIES, formatMoney } from '../../data/catalog.ts';
import aboutAfricaImg from '../../assets/images/about_africa_corridors_1797195522686.jpg';

interface MarketingPageProps {
  page:
    | 'about'
    | 'how-it-works'
    | 'countries'
    | 'pricing'
    | 'faq'
    | 'contact'
    | 'terms'
    | 'privacy'
    | 'refund-policy';
  onNavigate: (path: string) => void;
}

export const MarketingPages: React.FC<MarketingPageProps> = ({ page, onNavigate }) => {
  const [contactForm, setContactForm] = useState({
    name: '',
    email: '',
    subject: 'Support & Partenariat',
    message: '',
  });
  const [contactState, setContactState] = useState<{
    loading: boolean;
    error?: string;
    ref?: string;
  }>({ loading: false });

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactState({ loading: true });
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(contactForm),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Envoi impossible.');
      setContactState({ loading: false, ref: data.reference });
      setContactForm({ name: '', email: '', subject: 'Support & Partenariat', message: '' });
    } catch (err) {
      setContactState({
        loading: false,
        error: err instanceof Error ? err.message : 'Erreur lors de l’envoi.',
      });
    }
  };

  const surfaceCard =
    'bg-white dark:bg-[#0D1A30] night:bg-[#081226] border border-[#E2E9F5] dark:border-[#1C3154] night:border-[#162A4F] rounded-[26px] shadow-[0_8px_28px_rgba(6,18,36,0.045)] dark:shadow-none';

  const heroBannerClass =
    'relative overflow-hidden rounded-[32px] px-6 py-10 sm:px-10 sm:py-12 text-white shadow-[0_24px_48px_rgba(6,18,36,0.16)]';
  const heroBgStyle = {
    background: 'linear-gradient(142deg, #050E1E 0%, #091E42 54%, #103A80 100%)',
  };

  if (page === 'about') {
    return (
      <div className="max-w-[1240px] mx-auto px-4 sm:px-6 py-10 space-y-10">
        <div className={heroBannerClass} style={heroBgStyle}>
          <div
            className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full opacity-45 blur-3xl"
            style={{ background: 'radial-gradient(circle, #1565FF 0%, transparent 70%)' }}
          />
          <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-7">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1 text-xs font-semibold text-sky-200">
                <Sparkles className="w-3.5 h-3.5" />
                À propos de BRIDGE
              </span>
              <h1 className="mt-4 font-display text-3xl sm:text-5xl font-medium tracking-[-0.04em] leading-[1.06] bg-gradient-to-b from-white to-[#A8D0FF] bg-clip-text text-transparent">
                Construire les ponts financiers de l’Afrique moderne
              </h1>
              <p className="mt-4 text-sm sm:text-base text-sky-100/80 leading-relaxed max-w-xl">
                BRIDGE est née d’un constat simple : transférer de la valeur entre les zones CEMAC,
                UEMOA et les économies anglophones reste inutilement lent et fragmenté. Notre
                plateforme unifie dépôts, transferts, retraits et liens d’encaissement QR sur une
                infrastructure auditée.
              </p>
              <div className="mt-7 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('/register')}
                  className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-semibold text-[#061224] shadow-[0_0_20px_rgba(56,189,248,0.4)] hover:-translate-y-0.5 transition-transform cursor-pointer"
                >
                  Ouvrir un compte
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/contact')}
                  className="inline-flex items-center rounded-full border border-white/25 bg-white/10 px-6 py-3 text-sm font-semibold text-white hover:bg-white/15 transition-colors cursor-pointer"
                >
                  Nous contacter
                </button>
              </div>
            </div>
            <div className="lg:col-span-5">
              <div className="rounded-[24px] overflow-hidden border border-white/20 shadow-[0_20px_40px_rgba(0,0,0,0.35)]">
                <img
                  src={aboutAfricaImg}
                  alt="Infrastructure financière africaine BRIDGE"
                  referrerPolicy="no-referrer"
                  className="w-full h-72 object-cover"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {[
            {
              title: 'Transparence tarifaire',
              desc: 'Les frais fixes, pourcentages et taux de change sont affichés avant toute confirmation OTP.',
              bg: 'linear-gradient(135deg, #EBF3FF 0%, #E0F2FE 100%)',
            },
            {
              title: 'Traçabilité comptable',
              desc: 'Chaque mouvement génère des écritures équilibrées dans notre registre grand livre inaltérable.',
              bg: 'linear-gradient(135deg, #E3F9F0 0%, #E4F4FF 100%)',
            },
            {
              title: 'Architecture ouverte',
              desc: 'Prête pour l’intégration de prestataires Mobile Money, cartes bancaires et API de paiement tierces.',
              bg: 'linear-gradient(135deg, #FFF3E6 0%, #EAF4FF 100%)',
            },
          ].map((card) => (
            <div
              key={card.title}
              className="rounded-[28px] p-7 border border-[#E2E9F5] dark:border-[#1C3154] dark:bg-[#0D1A30]"
              style={{ backgroundImage: card.bg }}
            >
              <h3 className="font-display text-lg font-semibold text-[#061224]">
                {card.title}
              </h3>
              <p className="mt-2.5 text-sm text-[#394B66] leading-relaxed">{card.desc}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (page === 'how-it-works') {
    const steps = [
      {
        num: '01',
        title: 'Créez et sécurisez votre compte',
        desc: 'Inscrivez-vous avec votre identité, activez la vérification e-mail et protégez vos opérations sensibles par OTP et 2FA.',
      },
      {
        num: '02',
        title: 'Alimentez votre portefeuille BRIDGE',
        desc: 'Effectuez un dépôt en Mobile Money (MTN, Orange, Wave), par carte bancaire ou virement. Votre solde est crédité avec écriture comptable.',
      },
      {
        num: '03',
        title: 'Transférez ou créez un lien QR',
        desc: 'Envoyez de l’argent vers un bénéficiaire enregistré à travers nos corridors africains ou encaissez vos ventes grâce aux Payment Links.',
      },
      {
        num: '04',
        title: 'Téléchargez vos reçus PDF certifiés',
        desc: 'Chaque transaction réussie génère une référence unique et un reçu PDF officiel vérifiable.',
      },
    ];
    return (
      <div className="max-w-[1240px] mx-auto px-4 sm:px-6 py-10 space-y-10">
        <div className={heroBannerClass} style={heroBgStyle}>
          <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1 text-xs font-semibold text-sky-200">
            <Layers className="w-3.5 h-3.5" />
            Fonctionnement
          </span>
          <h1 className="mt-4 font-display text-3xl sm:text-5xl font-medium tracking-[-0.04em] leading-[1.06]">
            Comment fonctionne BRIDGE
          </h1>
          <p className="mt-3 text-sm sm:text-base text-sky-100/80 max-w-2xl leading-relaxed">
            Quatre étapes simples et sécurisées pour gérer vos flux financiers transfrontaliers.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {steps.map((step) => (
            <div key={step.num} className={`${surfaceCard} p-7 sm:p-8 flex flex-col justify-between`}>
              <div>
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-[#EBF3FF] dark:bg-[#1565FF]/20 font-mono text-sm font-bold text-[#1565FF] dark:text-sky-400">
                  {step.num}
                </span>
                <h3 className="mt-4 font-display text-xl font-semibold text-[#061224] dark:text-white">
                  {step.title}
                </h3>
                <p className="mt-2.5 text-sm text-[#556682] dark:text-slate-300 leading-relaxed">
                  {step.desc}
                </p>
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => onNavigate('/register')}
            className="inline-flex items-center gap-2 px-7 py-3.5 text-sm font-semibold rounded-full bridge-electric-btn cursor-pointer"
          >
            Ouvrir un compte BRIDGE
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/pricing')}
            className="px-7 py-3.5 text-sm font-semibold rounded-full border border-[#DCE5F4] dark:border-[#1C3154] bg-white dark:bg-[#0D1A30] text-[#061224] dark:text-white hover:bg-[#EDF2FA] dark:hover:bg-[#132442] transition-colors cursor-pointer"
          >
            Voir les grilles tarifaires
          </button>
        </div>
      </div>
    );
  }

  if (page === 'countries') {
    return (
      <div className="max-w-[1240px] mx-auto px-4 sm:px-6 py-10 space-y-8">
        <div className={heroBannerClass} style={heroBgStyle}>
          <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1 text-xs font-semibold text-sky-200">
            <Globe className="w-3.5 h-3.5" />
            Couverture africaine
          </span>
          <h1 className="mt-4 font-display text-3xl sm:text-5xl font-medium tracking-[-0.04em]">
            Pays, devises et limites disponibles
          </h1>
          <p className="mt-3 text-sm sm:text-base text-sky-100/80 max-w-2xl">
            Liste des juridictions supportées par BRIDGE et leurs plafonds standards.
          </p>
        </div>

        <div className={`${surfaceCard} overflow-x-auto`}>
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F4F7FB] dark:bg-[#091529] night:bg-[#050D1E] border-b border-[#E2E9F5] dark:border-[#1C3154] text-[#556682] dark:text-slate-400">
              <tr>
                <th className="px-6 py-4">Pays</th>
                <th className="px-6 py-4">Indicatif</th>
                <th className="px-6 py-4">Devise</th>
                <th className="px-6 py-4 text-right">Transfert Min</th>
                <th className="px-6 py-4 text-right">Limite Journalière</th>
                <th className="px-6 py-4 text-right">Limite Mensuelle</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF2FA] dark:divide-[#182B4B]">
              {DEFAULT_COUNTRIES.map((c) => (
                <tr key={c.code} className="hover:bg-[#F7FAFF] dark:hover:bg-[#122240]/60 transition-colors">
                  <td className="px-6 py-4 font-semibold text-[#061224] dark:text-white">
                    {c.name} <span className="text-xs font-mono text-[#6B7E9D]">({c.code})</span>
                  </td>
                  <td className="px-6 py-4 font-mono text-[#556682] dark:text-slate-400">{c.dialCode}</td>
                  <td className="px-6 py-4 text-[#556682] dark:text-slate-300">
                    {c.currencyCode} · {c.currencyName}
                  </td>
                  <td className="px-6 py-4 text-right font-mono tabular-nums text-[#061224] dark:text-slate-200">
                    {formatMoney(c.minTransfer, c.currencyCode)}
                  </td>
                  <td className="px-6 py-4 text-right font-mono tabular-nums text-[#061224] dark:text-slate-200">
                    {formatMoney(c.dailyLimit, c.currencyCode)}
                  </td>
                  <td className="px-6 py-4 text-right font-mono tabular-nums text-[#061224] dark:text-slate-200">
                    {formatMoney(c.monthlyLimit, c.currencyCode)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (page === 'pricing') {
    return (
      <div className="max-w-[1240px] mx-auto px-4 sm:px-6 py-10 space-y-8">
        <div className={heroBannerClass} style={heroBgStyle}>
          <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1 text-xs font-semibold text-sky-200">
            Tarification transparente
          </span>
          <h1 className="mt-4 font-display text-3xl sm:text-5xl font-medium tracking-[-0.04em]">
            Tarifs et grilles de corridors
          </h1>
          <p className="mt-3 text-sm sm:text-base text-sky-100/80 max-w-2xl">
            Frais clairs sans surcoût caché. Les conditions exactes sont affichées avant chaque
            confirmation.
          </p>
        </div>

        <div className={`${surfaceCard} overflow-x-auto`}>
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F4F7FB] dark:bg-[#091529] night:bg-[#050D1E] border-b border-[#E2E9F5] dark:border-[#1C3154] text-[#556682] dark:text-slate-400">
              <tr>
                <th className="px-6 py-4">Corridor</th>
                <th className="px-6 py-4 text-right">Taux de change</th>
                <th className="px-6 py-4 text-right">Frais fixe</th>
                <th className="px-6 py-4 text-right">Pourcentage</th>
                <th className="px-6 py-4 text-right">Plancher / Plafond</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF2FA] dark:divide-[#182B4B]">
              {DEFAULT_CORRIDORS.map((cor) => (
                <tr key={cor.id} className="hover:bg-[#F7FAFF] dark:hover:bg-[#122240]/60 transition-colors">
                  <td className="px-6 py-4 font-semibold text-[#061224] dark:text-white">
                    {cor.fromCountry} ({cor.fromCurrency}) → {cor.toCountry} ({cor.toCurrency})
                  </td>
                  <td className="px-6 py-4 text-right font-mono tabular-nums text-[#061224] dark:text-slate-200">
                    {cor.exchangeRate}
                  </td>
                  <td className="px-6 py-4 text-right font-mono tabular-nums text-[#061224] dark:text-slate-200">
                    {formatMoney(cor.fixedFee, cor.fromCurrency)}
                  </td>
                  <td className="px-6 py-4 text-right font-mono tabular-nums font-semibold text-[#1565FF] dark:text-sky-400">
                    {cor.percentFee}%
                  </td>
                  <td className="px-6 py-4 text-right font-mono tabular-nums text-[#556682] dark:text-slate-400">
                    {formatMoney(cor.minFee, cor.fromCurrency)} /{' '}
                    {formatMoney(cor.maxFee, cor.fromCurrency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (page === 'faq') {
    const faqs = [
      {
        q: 'Comment fonctionne la sécurité des fonds sur BRIDGE ?',
        a: 'Toutes les opérations passent par des transactions atomiques sur un grand livre comptable (Ledger) à double entrée, avec verrouillage contre les doubles dépenses et confirmation OTP.',
      },
      {
        q: 'Mes clients ont-ils besoin d’un compte pour payer un Payment Link ?',
        a: 'Non. Lorsqu’un marchand partage un lien ou un QR Code BRIDGE (/pay/{token}), le client peut régler directement sa commande sans ouvrir de compte.',
      },
      {
        q: 'Comment augmenter mes plafonds de transfert ?',
        a: 'Soumettez vos documents d’identité (CNI, passeport ou permis) dans votre espace KYC. Une fois vérifié par nos équipes de conformité, vos limites journalières et mensuelles augmentent automatiquement.',
      },
      {
        q: 'Puis-je connecter mon propre prestataire de paiement ?',
        a: 'Oui. L’architecture serveur expose PaymentProviderInterface et CustomPaymentProvider configurables via .env et webhooks signés.',
      },
    ];
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 space-y-8">
        <div className={heroBannerClass} style={heroBgStyle}>
          <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1 text-xs font-semibold text-sky-200">
            <HelpCircle className="w-3.5 h-3.5" />
            Centre d’aide
          </span>
          <h1 className="mt-4 font-display text-3xl sm:text-4xl font-medium tracking-[-0.035em]">
            Questions fréquentes (FAQ)
          </h1>
        </div>

        <div className="space-y-4">
          {faqs.map((item) => (
            <div key={item.q} className={`${surfaceCard} p-6 sm:p-7`}>
              <h3 className="font-display text-base font-semibold text-[#061224] dark:text-white">
                {item.q}
              </h3>
              <p className="mt-2.5 text-sm text-[#556682] dark:text-slate-300 leading-relaxed">
                {item.a}
              </p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (page === 'contact') {
    const fieldClass =
      'w-full px-4 py-3 text-sm border border-[#DCE5F4] dark:border-[#1E355C] bg-[#F4F7FB] dark:bg-[#091529] text-[#061224] dark:text-slate-100 rounded-[14px] focus:bg-white dark:focus:bg-[#0D1A30]';
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-8">
        <div className={heroBannerClass} style={heroBgStyle}>
          <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1 text-xs font-semibold text-sky-200">
            <Send className="w-3.5 h-3.5" />
            Contact &amp; Support
          </span>
          <h1 className="mt-4 font-display text-3xl sm:text-4xl font-medium tracking-[-0.035em]">
            Contacter l’équipe BRIDGE
          </h1>
          <p className="mt-2.5 text-sm text-sky-100/80">
            Une question commerciale, technique ou liée à la conformité ? Écrivez-nous directement.
          </p>
        </div>

        <form onSubmit={handleContactSubmit} className={`${surfaceCard} p-6 sm:p-8 space-y-5`}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="contact-name"
                className="block text-xs font-semibold text-[#556682] dark:text-slate-300 mb-1.5"
              >
                Nom complet
              </label>
              <input
                id="contact-name"
                type="text"
                required
                value={contactForm.name}
                onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
                className={fieldClass}
              />
            </div>
            <div>
              <label
                htmlFor="contact-email"
                className="block text-xs font-semibold text-[#556682] dark:text-slate-300 mb-1.5"
              >
                Adresse e-mail
              </label>
              <input
                id="contact-email"
                type="email"
                required
                value={contactForm.email}
                onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })}
                className={fieldClass}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="contact-subject"
              className="block text-xs font-semibold text-[#556682] dark:text-slate-300 mb-1.5"
            >
              Objet
            </label>
            <input
              id="contact-subject"
              type="text"
              required
              value={contactForm.subject}
              onChange={(e) => setContactForm({ ...contactForm, subject: e.target.value })}
              className={fieldClass}
            />
          </div>

          <div>
            <label
              htmlFor="contact-message"
              className="block text-xs font-semibold text-[#556682] dark:text-slate-300 mb-1.5"
            >
              Message (minimum 10 caractères)
            </label>
            <textarea
              id="contact-message"
              rows={5}
              required
              value={contactForm.message}
              onChange={(e) => setContactForm({ ...contactForm, message: e.target.value })}
              className={fieldClass}
            />
          </div>

          {contactState.error && (
            <p className="text-xs font-medium text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 rounded-[14px] px-4 py-3">
              {contactState.error}
            </p>
          )}
          {contactState.ref && (
            <div className="flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 rounded-[14px] px-4 py-3">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Message enregistré sous la référence {contactState.ref}.</span>
            </div>
          )}

          <button
            type="submit"
            disabled={contactState.loading}
            className="inline-flex items-center gap-2 px-7 py-3.5 text-sm font-semibold rounded-full bridge-electric-btn cursor-pointer"
          >
            <Send className="w-4 h-4" />
            {contactState.loading ? 'Envoi en cours...' : 'Envoyer le message'}
          </button>
        </form>
      </div>
    );
  }

  // Legal Pages: terms | privacy | refund-policy
  const legalTitles: Record<string, { title: string; sections: Array<{ h: string; p: string }> }> = {
    terms: {
      title: 'Conditions Générales d’Utilisation (CGU) — BRIDGE',
      sections: [
        {
          h: '1. Objet de la plateforme',
          p: 'BRIDGE fournit des services techniques et financiers facilitant les transferts d’argent, la gestion de portefeuilles multi-devises et l’émission de liens de paiement en Afrique.',
        },
        {
          h: '2. Obligations d’identification (KYC / AML)',
          p: 'L’utilisateur s’engage à fournir des informations exactes et à soumettre des justificatifs d’identité valides afin de respecter les règles de lutte contre le blanchiment de capitaux.',
        },
        {
          h: '3. Sécurité et responsabilité',
          p: 'L’utilisateur doit conserver la confidentialité de ses identifiants et codes OTP. Toute suspicion de compromission doit être signalée via la page Sécurité ou le Support BRIDGE.',
        },
      ],
    },
    privacy: {
      title: 'Politique de Confidentialité — BRIDGE',
      sections: [
        {
          h: '1. Collecte et isolation des données personnelles',
          p: 'Les données d’identité (nom, e-mail, téléphone, documents KYC) sont isolées et protégées par des règles d’accès strictes côté serveur.',
        },
        {
          h: '2. Conservation des journaux comptables et d’audit',
          p: 'Conformément aux exigences réglementaires financières, les écritures de grand livre et journaux d’audit sont conservés de manière intègre et traçable.',
        },
        {
          h: '3. Droits d’accès et de rectification',
          p: 'Vous pouvez consulter et mettre à jour vos coordonnées depuis votre profil sécurisé ou contacter notre délégué à la protection des données.',
        },
      ],
    },
    'refund-policy': {
      title: 'Politique de Remboursement — BRIDGE',
      sections: [
        {
          h: '1. Transactions échouées ou non abouties',
          p: 'En cas d’échec confirmé par le prestataire ou de rejet webhook, les fonds bloqués ou débités sont automatiquement crédités sur votre solde disponible.',
        },
        {
          h: '2. Litiges sur liens de paiement',
          p: 'Les demandes de remboursement relatives à un paiement marchand sont examinées par l’équipe Finance et Support sous réserve de justificatifs.',
        },
        {
          h: '3. Délais de traitement',
          p: 'Les remboursements validés sur portefeuille BRIDGE sont effectifs immédiatement après confirmation administrative.',
        },
      ],
    },
  };

  const legal = legalTitles[page] || legalTitles.terms;
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className={heroBannerClass} style={heroBgStyle}>
        <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1 text-xs font-semibold text-sky-200">
          <Shield className="w-3.5 h-3.5" />
          Document réglementaire
        </span>
        <h1 className="mt-4 font-display text-2xl sm:text-4xl font-medium tracking-[-0.035em]">
          {legal.title}
        </h1>
      </div>

      <div className={`space-y-6 ${surfaceCard} p-6 sm:p-9`}>
        {legal.sections.map((sec) => (
          <div key={sec.h}>
            <h2 className="font-display text-base font-semibold text-[#061224] dark:text-white">
              {sec.h}
            </h2>
            <p className="mt-2 text-sm text-[#556682] dark:text-slate-300 leading-relaxed">
              {sec.p}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
};
