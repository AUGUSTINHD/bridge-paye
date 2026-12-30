# Architecture de Sécurité — BRIGE

Ce document synthétise les contrôles de cybersécurité appliqués dans BRIGE :

1. **Authentification & Contrôle d'Accès (RBAC)**
   - Authentification gérée par Firebase Authentication (mots de passe hachés côté serveur d'identité, jamais stockés en clair dans Firestore ni exposés dans l'interface Admin).
   - Routes Express privées protégées par `requireAuth` et `requireAdmin` vérifiant le jeton JWT Firebase via `firebase-admin` (`verifyIdToken`).
   - 6 rôles administrateurs cloisonnés : `SUPER_ADMIN`, `FINANCE`, `KYC`, `SUPPORT`, `RISK_SECURITY`, `ANALYST`.

2. **Isolation des Données & Règles Firestore (`firestore.rules`)**
   - Politique par défaut : `allow read, write: if false;` sur tout document non explicitement autorisé.
   - Validation stricte de schéma (`hasAll`, `hasOnly`, types et longueurs) sur les 20 collections.
   - Séparation des liens publics : la collection `public_payment_links` n'expose jamais de données privées vendeur et interdit le listing (`allow list: if false;`), n'autorisant que la lecture directe par token cryptographique non prédictible (`BRG...`).
   - Immuabilité : `ledger_entries` et `audit_logs` interdisent toute mise à jour ou suppression (`allow update, delete: if false;`).

3. **Protection Anti-Double Dépense & Intégrité Financière**
   - Toutes les opérations affectant les soldes (`executeDeposit`, `executeTransfer`, `executeWithdrawal`, `executeDebtRepayment`) s'exécutent dans des transactions atomiques Firestore (`runTransaction`) avec vérification de solde et clés d'idempotence.
   - Chaque mouvement écrit des écritures équilibrées dans `ledger_entries`.

4. **OTP, Rate Limiting & Webhooks**
   - Codes OTP à 6 chiffres générés via `crypto.randomInt`, hachés avec HMAC-SHA256, expirant après 5 minutes, limités à 5 tentatives et invalidés après premier usage.
   - Rate limiting par fenêtre glissante sur `/api/otp/*`, `/api/payments/*` et `/api/contact`.
   - Vérification HMAC-SHA256 en temps constant (`crypto.timingSafeEqual`) sur `/webhooks/payment` et protection anti-SSRF sur les appels sortants `CustomPaymentProvider`.
