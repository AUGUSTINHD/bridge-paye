# BRIGE — Plateforme Fintech Africaine de Transferts, Paiements & Liens QR

> **Slogan :** « Facilitez vos transferts d’argent en Afrique. »

BRIGE est une application web full-stack sécurisée dédiée aux transferts d’argent transfrontaliers en Afrique, aux dépôts, aux retraits, à la gestion de portefeuille avec grand livre comptable (Ledger à double entrée), aux liens de paiement avec QR Code, au recouvrement de dettes, au KYC et à l’administration multi-rôles (RBAC).

---

## 1. Architecture Technique & Choix d'Infrastructure

- **Frontend** : React 19, TypeScript, Tailwind CSS v4, Chart.js (`react-chartjs-2`), `qrcode`, `jsPDF`.
- **Backend** : Node.js 22+, Express (`server.ts`), API REST `/api/*`, Webhook `/webhooks/payment`.
- **Base de données & Authentification** : Firebase Authentication + Cloud Firestore (`firebase-applet-config.json` + règles de sécurité strictes `firestore.rules` validées par ESLint Security Rules).
  > *Note d'hébergement* : Ce projet utilise Firestore Enterprise comme base de données persistante transactionnelle (avec écritures atomiques `runTransaction` pour empêcher toute double dépense), à la suite de l'indisponibilité de quota Cloud SQL sur le projet GCP cible.

---

## 2. Structure du Projet

```text
/
├── server.ts                              # Point d'entrée Express + Vite middleware / SPA dist
├── server/
│   ├── config/payment.ts                  # Lecture sécurisée des variables .env (Payment, OTP, Mail)
│   ├── middleware/auth.ts                 # Vérification JWT Firebase ID Token + Rate Limiting
│   ├── routes/api.ts                      # Routes /api/* et POST /webhooks/payment
│   └── services/
│       ├── payments/
│       │   ├── PaymentProviderInterface.ts # Contrat d'adaptation prestataire
│       │   ├── CustomPaymentProvider.ts    # Connecteur API externe + Mode Test + HMAC-SHA256
│       │   ├── ProviderManager.ts          # Routeur multi-prestataires (Custom, MTN, Orange, Wave)
│       │   └── PaymentService.ts           # Idempotence, payouts, déduplication webhooks
│       ├── otp/OtpService.ts               # OTP 6 chiffres hachés HMAC-SHA256, usage unique, TTL 5 min
│       ├── email/EmailTemplateService.ts   # 15 templates HTML transactionnels en français
│       └── risk/RiskScoringService.ts      # Scoring 0–100 et déclenchement de revue manuelle
├── src/
│   ├── App.tsx                            # Routeur SPA complet, gardes RBAC et listeners Firestore bornés
│   ├── context/AuthContext.tsx            # Session Firebase Auth + bootstrap portefeuille & session
│   ├── lib/
│   │   ├── firebase.ts                    # Client Firebase SDK + authFetch (Bearer ID Token)
│   │   ├── ledger.ts                      # Transactions atomiques Firestore + Grand Livre immuable
│   │   └── receiptPdf.ts                  # Génération PDF officielle BRIGE via jsPDF
│   ├── data/catalog.ts                    # Pays africains, corridors, méthodes et calcul de frais
│   ├── components/                        # Layouts, Barres, OtpModal, QrCodeCanvas, StatusText
│   └── pages/
│       ├── public/                        # Accueil, Pages marketing/légales, Auth, /pay/:token
│       ├── user/                          # Dashboard, Wallet/Ledger, Opérations, Liens QR, Dettes, KYC
│       └── admin/                         # Supervision, Finances, Dettes, KYC, Risques, RBAC, Audit Logs
├── firestore.rules                        # Règles de sécurité Firestore (Default Deny + RBAC + Immuabilité)
├── firebase-blueprint.json                # Schéma complet des 20 collections Firestore
├── tests/brige.test.ts                    # Suite de tests unitaires et d'intégration
├── PAYMENT_API_SETUP.md                   # Guide d'intégration de votre API de paiement
└── SECURITY.md                            # Synthèse des mesures de cybersécurité
```

---

## 3. Installation Locale & Démarrage

### Prérequis
- Node.js **20+** (testé sous Node 22.23.5)
- npm / bun

### Étapes
1. **Installer les dépendances** :
   ```bash
   npm install
   ```
2. **Configurer l'environnement** :
   ```bash
   cp .env.example .env
   ```
   Renseignez vos variables dans `.env` (voir section 5 et `PAYMENT_API_SETUP.md`).
3. **Lancer le serveur de développement** (port `3000`) :
   ```bash
   npm run dev
   ```
4. **Compiler pour la production** :
   ```bash
   npm run build
   npm run start
   ```

---

## 4. Configuration Firebase & Base de Données

La configuration du projet Firebase (`dynamic-sweep-mwpgt` / base `ai-studio-25b63d24-c853-43a5-8727-b43f9efa2015`) est stockée dans `firebase-applet-config.json`.

- **Activer les méthodes d'authentification** dans la Console Firebase :
  - **Google Sign-In** (activé pour l'accès immédiat).
  - **E-mail / Mot de passe** (à activer dans *Firebase Console > Authentication > Sign-in method* pour les inscriptions classiques par mot de passe).
- **Règles de sécurité (`firestore.rules`)** :
  - Vérification syntaxique et sécurité : `npx eslint firestore.rules`
  - Toutes les écritures financières critiques (`wallets`, `transactions`, `ledger_entries`, `debts`) utilisent des transactions atomiques et sont validées champ par champ.

---

## 5. Variables d'Environnement (`.env.example`)

Consultez `.env.example` :
- `PORT=3000`
- `PAYMENT_DEFAULT_PROVIDER=custom`
- `PAYMENT_API_URL=`, `PAYMENT_API_KEY=`, `PAYMENT_API_SECRET=`, `PAYMENT_WEBHOOK_SECRET=`
- `OTP_PROVIDER=console_hmac`, `OTP_API_KEY=`, `OTP_SENDER_ID=BRIGE`
- `MAIL_DRIVER=smtp`, `MAIL_HOST=`, `MAIL_PORT=587`, `MAIL_USERNAME=`, `MAIL_PASSWORD=`, `MAIL_FROM_ADDRESS=no-reply@brige.africa`

> **Important** : Ne placez jamais de secrets dans les variables préfixées `VITE_` et ne commitez jamais le fichier `.env`.

---

## 6. Accès Utilisateur & Création / Accès Super Admin

- **Connexion Utilisateur** : `/login` et `/register`
- **Connexion Administrateur** : `/admin/login`
- **Compte Super Admin initial (bootstrap)** : `entcheuaugustin@gmail.com` (l'adresse e-mail doit être vérifiée via Google Sign-In ou vérification d'e-mail Firebase).
- **Ajout d'autres administrateurs** : Une fois connecté en tant que Super Admin dans `/admin/roles`, renseignez le `Firebase UID`, l'e-mail, le nom et sélectionnez le rôle RBAC (`SUPER_ADMIN`, `FINANCE`, `KYC`, `SUPPORT`, `RISK_SECURITY`, `ANALYST`).

---

## 7. Système OTP & E-mails

- **OTP (`server/services/otp/OtpService.ts`)** :
  - Génère des codes à 6 chiffres via `crypto.randomInt`.
  - Stocke uniquement le condensat HMAC-SHA256 (jamais en clair).
  - Expiration automatique à 5 minutes, maximum 5 tentatives, invalidation immédiate après usage.
  - Tant que `OTP_API_KEY` n'est pas configuré, le serveur fonctionne en **Mode Test** et affiche le code de démonstration dans la modale OTP pour faciliter la recette.
- **E-mails (`server/services/email/EmailTemplateService.ts`)** :
  - Contient les 15 modèles transactionnels en français (Bienvenue, Vérification e-mail, OTP, Mot de passe oublié, Connexion, Dépôt, Retrait, Transfert, Réception d'argent, Paiement reçu, Dette créée, Remboursement, Lien utilisé, Compte suspendu, KYC validé/refusé).

---

## 8. Liens de Paiement (/pay/:token) & QR Codes

- Chaque lien génère un token aléatoire cryptographique (`BRG...`) et une URL publique `/pay/{token}`.
- Le QR Code est généré côté client via `qrcode` avec boutons **Télécharger PNG**, **Copier le lien** et **Imprimer**.
- Les clients finaux peuvent régler sans compte depuis `/pay/{token}` via l'endpoint `/api/payments/guest-checkout`.

---

## 9. Tests & Vérification

```bash
# Exécuter la suite de tests unitaires / intégration
npx tsx --test tests/brige.test.ts

# Vérification TypeScript
npm run lint

# Vérification des règles Firestore
npx eslint firestore.rules

# Build complet Vite
npm run build
```

---

## 10. Déploiement & Production HTTPS

1. Déployez derrière un proxy inverse HTTPS (Nginx / Caddy / Cloud Run) avec `trust proxy` activé (déjà configuré dans `server.ts`).
2. Définissez `NODE_ENV=production` et toutes les clés de production dans le gestionnaire de secrets du serveur (`PAYMENT_API_*`, `PAYMENT_WEBHOOK_SECRET`, `OTP_*`, `MAIL_*`).
3. Configurez l'URL de callback webhook chez votre prestataire vers `https://votre-domaine.com/webhooks/payment` (voir `PAYMENT_API_SETUP.md`).
