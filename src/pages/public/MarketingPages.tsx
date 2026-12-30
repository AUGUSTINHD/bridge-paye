import React, { useState } from 'react';
import { CheckCircle2, Send, HelpCircle, Globe, Shield } from 'lucide-react';
import { DEFAULT_CORRIDORS, DEFAULT_COUNTRIES, formatMoney } from '../../data/catalog.ts';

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

  if (page === 'about') {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12 space-y-10">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-center">
          <div>
            <p className="text-xs font-semibold text-[#1D4ED8] dark:text-blue-400 night:text-blue-400 mb-2">À propos de BRIDGE</p>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] tracking-tight">
              Construire les ponts financiers de l’Afrique moderne
            </h1>
            <p className="mt-4 text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] leading-relaxed">
              BRIDGE est née d’un constat simple : transférer de la valeur entre les zones CEMAC, UEMOA et les économies anglophones reste inutilement lent et fragmenté. Notre plateforme unifie dépôts, transferts, retraits et liens d’encaissement QR sur une infrastructure auditée.
            </p>
          </div>
          <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F]">
            <img
              src="/src/assets/images/about_africa_corridors_1797195522686.jpg"
              alt="Infrastructure financière africaine BRIDGE"
              referrerPolicy="no-referrer"
              className="w-full h-72 object-cover"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-xl p-6">
            <h3 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">Transparence tarifaire</h3>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
              Les frais fixes, pourcentages et taux de change sont affichés avant toute confirmation OTP.
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-xl p-6">
            <h3 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">Traçabilité comptable</h3>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
              Chaque mouvement génère des écritures équilibrées dans notre registre grand livre inaltérable.
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-xl p-6">
            <h3 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">Architecture ouverte</h3>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
              Prête pour l’intégration de prestataires Mobile Money, cartes bancaires et API de paiement tierces.
            </p>
          </div>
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
        desc: 'Envoyez de l’argent vers un bénéficiaire enregistré dans 10 pays africains ou encaissez vos ventes grâce aux Payment Links.',
      },
      {
        num: '04',
        title: 'Téléchargez vos reçus PDF certifiés',
        desc: 'Chaque transaction réussie génère une référence unique et un reçu PDF officiel vérifiable.',
      },
    ];
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12">
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
          Comment fonctionne BRIDGE
        </h1>
        <p className="mt-3 text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] max-w-2xl">
          Quatre étapes simples et sécurisées pour gérer vos flux financiers transfrontaliers.
        </p>

        <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-6">
          {steps.map((step) => (
            <div key={step.num} className="bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-xl p-6">
              <span className="font-mono text-xs font-bold text-[#1D4ED8] dark:text-blue-400 night:text-blue-400">{step.num}</span>
              <h3 className="mt-2 font-display text-xl font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">{step.title}</h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] leading-relaxed">{step.desc}</p>
            </div>
          ))}
        </div>

        <div className="mt-8 flex gap-3">
          <button
            type="button"
            onClick={() => onNavigate('/register')}
            className="px-5 py-2.5 text-sm font-semibold bg-[#0B1F3A] dark:bg-[#1D63ED] dark:hover:bg-blue-500 night:bg-[#1D63ED] night:hover:bg-blue-500 text-white rounded-lg hover:bg-[#1D4ED8] transition-colors cursor-pointer"
          >
            Ouvrir un compte BRIDGE
          </button>
        </div>
      </div>
    );
  }

  if (page === 'countries') {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12">
        <div className="flex items-center gap-2 text-[#1D4ED8] dark:text-blue-400 night:text-blue-400 text-xs font-semibold mb-2">
          <Globe className="w-4 h-4" />
          <span>Couverture africaine</span>
        </div>
        <h1 className="font-display text-3xl font-extrabold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
          Pays, devises et limites disponibles
        </h1>
        <p className="mt-2 text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
          Liste des juridictions supportées par BRIDGE et leurs plafonds standards.
        </p>

        <div className="mt-8 bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-xl overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/70 night:bg-[#070D1B] border-b border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] text-xs font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
              <tr>
                <th className="px-4 py-3">Pays</th>
                <th className="px-4 py-3">Indicatif</th>
                <th className="px-4 py-3">Devise</th>
                <th className="px-4 py-3 text-right">Transfert Min</th>
                <th className="px-4 py-3 text-right">Limite Journalière</th>
                <th className="px-4 py-3 text-right">Limite Mensuelle</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 night:divide-[#1E2E4F]">
              {DEFAULT_COUNTRIES.map((c) => (
                <tr key={c.code} className="hover:bg-slate-50 dark:hover:bg-slate-800/60 night:hover:bg-[#101A33]">
                  <td className="px-4 py-3 font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                    {c.name} ({c.code})
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-400 night:text-[#8DA2CB]">{c.dialCode}</td>
                  <td className="px-4 py-3 text-slate-700 dark:text-slate-300 night:text-[#B4C4E4]">
                    {c.currencyCode} · {c.currencyName}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#0B1F3A] dark:text-slate-200 night:text-[#E6EEFF]">
                    {formatMoney(c.minTransfer, c.currencyCode)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#0B1F3A] dark:text-slate-200 night:text-[#E6EEFF]">
                    {formatMoney(c.dailyLimit, c.currencyCode)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#0B1F3A] dark:text-slate-200 night:text-[#E6EEFF]">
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
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12">
        <h1 className="font-display text-3xl font-extrabold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
          Tarifs et grilles de corridors
        </h1>
        <p className="mt-2 text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
          Frais clairs sans surcoût caché. Les conditions exactes sont affichées avant chaque confirmation.
        </p>

        <div className="mt-8 bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-xl overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/70 night:bg-[#070D1B] border-b border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] text-xs font-semibold text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
              <tr>
                <th className="px-4 py-3">Corridor</th>
                <th className="px-4 py-3 text-right">Taux de change</th>
                <th className="px-4 py-3 text-right">Frais fixe</th>
                <th className="px-4 py-3 text-right">Pourcentage</th>
                <th className="px-4 py-3 text-right">Plancher / Plafond</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 night:divide-[#1E2E4F]">
              {DEFAULT_CORRIDORS.map((cor) => (
                <tr key={cor.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60 night:hover:bg-[#101A33]">
                  <td className="px-4 py-3 font-semibold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
                    {cor.fromCountry} ({cor.fromCurrency}) → {cor.toCountry} ({cor.toCurrency})
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#0B1F3A] dark:text-slate-200 night:text-[#E6EEFF]">{cor.exchangeRate}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#0B1F3A] dark:text-slate-200 night:text-[#E6EEFF]">
                    {formatMoney(cor.fixedFee, cor.fromCurrency)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#0B1F3A] dark:text-slate-200 night:text-[#E6EEFF]">{cor.percentFee}%</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 night:text-[#8DA2CB]">
                    {formatMoney(cor.minFee, cor.fromCurrency)} / {formatMoney(cor.maxFee, cor.fromCurrency)}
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
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12">
        <div className="flex items-center gap-2 text-[#1D4ED8] dark:text-blue-400 night:text-blue-400 text-xs font-semibold mb-2">
          <HelpCircle className="w-4 h-4" />
          <span>Centre d’aide</span>
        </div>
        <h1 className="font-display text-3xl font-extrabold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
          Questions fréquentes (FAQ)
        </h1>
        <div className="mt-8 space-y-4">
          {faqs.map((item) => (
            <div key={item.q} className="bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-xl p-6">
              <h3 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">{item.q}</h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] leading-relaxed">{item.a}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (page === 'contact') {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12">
        <h1 className="font-display text-3xl font-extrabold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">
          Contacter l’équipe BRIDGE
        </h1>
        <p className="mt-2 text-slate-600 dark:text-slate-300 night:text-[#B4C4E4]">
          Une question commerciale, technique ou liée à la conformité ? Écrivez-nous directement.
        </p>

        <form onSubmit={handleContactSubmit} className="mt-8 bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-xl p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="contact-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                Nom complet
              </label>
              <input
                id="contact-name"
                type="text"
                required
                value={contactForm.name}
                onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>
            <div>
              <label htmlFor="contact-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
                Adresse e-mail
              </label>
              <input
                id="contact-email"
                type="email"
                required
                value={contactForm.email}
                onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="contact-subject" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
              Objet
            </label>
            <input
              id="contact-subject"
              type="text"
              required
              value={contactForm.subject}
              onChange={(e) => setContactForm({ ...contactForm, subject: e.target.value })}
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
            />
          </div>

          <div>
            <label htmlFor="contact-message" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 night:text-[#B4C4E4] mb-1.5">
              Message (minimum 10 caractères)
            </label>
            <textarea
              id="contact-message"
              rows={5}
              required
              value={contactForm.message}
              onChange={(e) => setContactForm({ ...contactForm, message: e.target.value })}
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 dark:border-slate-700 night:border-[#25365C] bg-white dark:bg-slate-950 night:bg-[#070D1B] text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
            />
          </div>

          {contactState.error && (
            <p className="text-xs font-medium text-red-700 dark:text-red-300 night:text-red-300 bg-red-50 dark:bg-red-950/40 night:bg-red-950/40 border border-red-200 dark:border-red-800 night:border-red-800 rounded-lg px-3 py-2">
              {contactState.error}
            </p>
          )}
          {contactState.ref && (
            <div className="flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-300 night:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 night:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 night:border-emerald-800 rounded-lg px-3 py-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Message enregistré sous la référence {contactState.ref}.</span>
            </div>
          )}

          <button
            type="submit"
            disabled={contactState.loading}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-[#0B1F3A] dark:bg-[#1D63ED] dark:hover:bg-blue-500 night:bg-[#1D63ED] night:hover:bg-blue-500 text-white rounded-lg hover:bg-[#1D4ED8] transition-colors cursor-pointer"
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
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12">
      <div className="flex items-center gap-2 text-[#1D4ED8] dark:text-blue-400 night:text-blue-400 text-xs font-semibold mb-2">
        <Shield className="w-4 h-4" />
        <span>Document réglementaire</span>
      </div>
      <h1 className="font-display text-3xl font-extrabold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">{legal.title}</h1>
      <div className="mt-8 space-y-6 bg-white dark:bg-slate-900 night:bg-[#0B1224] border border-slate-200 dark:border-slate-800 night:border-[#1E2E4F] rounded-xl p-6 sm:p-8">
        {legal.sections.map((sec) => (
          <div key={sec.h}>
            <h2 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-slate-100 night:text-[#E6EEFF]">{sec.h}</h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 night:text-[#B4C4E4] leading-relaxed">{sec.p}</p>
          </div>
        ))}
      </div>
    </div>
  );
};
