# Guide d’Intégration BRIDGE PAY — Plateforme BRIDGE

L’architecture backend de **BRIDGE** isole toute la logique métier (portefeuille, grand livre immuable, frais pris en charge par la plateforme, recouvrement automatique des dettes, KYC) derrière une couche d’abstraction de paiement unique : **`BRIDGE PAY`** (`server/services/payments/BridgePayProvider.ts`).

---

## 1. Variables serveur obligatoires (Secrets serveur uniquement)

Aucune clé privée ni secret n’est jamais exposé au navigateur.

```env
BRIDGE_PAY_ENV=LIVE
BRIDGE_PAY_API_KEY=sk_live_...
BRIDGE_PAY_WEBHOOK_SECRET=whsec_...
```

- **`BRIDGE_PAY_ENV`** : `TEST` (Sandbox) ou `LIVE` (Production). Le badge `Mode LIVE` ne s’active que si la clé API correspond au mode `LIVE`, que l’URL HTTPS est valide et que le secret webhook est renseigné.
- **`BRIDGE_PAY_API_KEY`** : clé secrète API serveur (`sk_test_...` en Sandbox ou `sk_live_...` en Production).
- **`BRIDGE_PAY_WEBHOOK_SECRET`** : secret HMAC-SHA256 généré lors de la configuration du webhook.
- **`BRIDGE_PAY_API_URL`** *(optionnel)* : surcharge HTTPS de l’endpoint si nécessaire.

---

## 2. Vérification serveur-à-serveur & Anti-Double Crédit

1. **Initialisation** : `POST /api/payments/initiate` crée une session serveur avec référence unique, montant et devise attendus, propriétaire (`uid`), et verrou d’idempotence.
2. **Webhook signé** : `POST /webhooks/bridgepay` (et `POST /webhooks/payment`) :
   - Vérifie la signature HMAC-SHA256 sur `${X-Webhook-Timestamp}.${rawBody}` en temps constant.
   - Rejette tout événement expiré (> 300 secondes) contre le rejeu.
   - Déduplique les événements déjà traités.
   - Interroge directement la passerelle pour confirmer définitivement le statut, le montant et la devise.
3. **Crédit atomique** : aucun crédit n’est jamais effectué sur la seule base d’une redirection navigateur ou d’une réponse JavaScript. Les liens de paiement publics (`POST /api/payments/guest-verify`) créditent le portefeuille vendeur dans une transaction Firestore atomique (`runTransaction`) avec écriture au grand livre immuable.

---

## 3. URL de Webhook à enregistrer

- Endpoint public : `https://<VOTRE-DOMAINE>/webhooks/bridgepay`
- Événements recommandés :
  - `transaction.success`
  - `transaction.failed`
  - `payout.success`
  - `payout.failed`

---

## 4. Confidentialité des prestataires

- Les réponses brutes internes et erreurs HTTP ne sont jamais renvoyées au navigateur.
- Les messages d’erreur et notifications sont filtrés et présentés exclusivement sous l’identité **BRIDGE** / **BRIDGE PAY**.
