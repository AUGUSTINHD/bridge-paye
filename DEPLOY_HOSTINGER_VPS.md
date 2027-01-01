# Déployer BRIDGE sur un VPS Hostinger (avec adresse IP fixe)

Ce guide vous permet d’héberger **BRIDGE** sur un **VPS Hostinger** (Ubuntu 22.04 ou 24.04) relié à votre propre nom de domaine, avec :
- une **adresse IPv4 fixe dédiée** (à autoriser dans votre tableau de bord de paiement),
- un certificat **HTTPS gratuit** (Let’s Encrypt),
- le serveur Node.js actif 24h/24 (webhooks + crédit automatique en arrière-plan).

> Important : utilisez un **VPS Hostinger** (pas un hébergement mutualisé PHP classique).

---

## 1. Pointer votre nom de domaine vers l’IP du VPS

Dans **Hostinger → Domaines → DNS** :
- Créez un enregistrement **A** :
  - Nom : `@`
  - Pointe vers : **l’adresse IPv4 fixe de votre VPS**
- Créez un enregistrement **A** :
  - Nom : `www`
  - Pointe vers : **l’adresse IPv4 fixe de votre VPS**

*(Gardez cette même adresse IPv4 fixe pour l’autoriser sur votre tableau de bord de paiement.)*

---

## 2. Préparer le VPS (connexion SSH)

Connectez-vous au VPS :

```bash
ssh root@VOTRE_IP_VPS
```

Installez Git, Docker, Nginx et Certbot :

```bash
apt update && apt upgrade -y
apt install -y git curl nginx certbot python3-certbot-nginx docker.io docker-compose-v2
systemctl enable --now docker nginx
```

---

## 3. Récupérer le projet BRIDGE

Depuis AI Studio, synchronisez le projet sur **GitHub**, puis sur le VPS :

```bash
git clone https://github.com/VOTRE_COMPTE/VOTRE_REPO.git /opt/bridge
cd /opt/bridge
```

---

## 4. Configurer les variables d’environnement (`.env`)

Copiez le fichier modèle :

```bash
cp .env.example .env
nano .env
```

Renseignez au minimum :

```env
NODE_ENV=production
APP_URL=https://bridge-paye.com
CORS_ALLOWED_ORIGINS=https://bridge-paye.com,https://www.bridge-paye.com

BRIDGE_PAY_ENV=LIVE
BRIDGE_PAY_API_KEY=votre_cle_live
BRIDGE_PAY_WEBHOOK_SECRET=votre_secret_webhook

# Firebase Admin SDK via variables d’environnement (aucun fichier JSON à transférer)
FIREBASE_PROJECT_ID=dynamic-sweep-mwpgt
FIREBASE_CLIENT_EMAIL=firebase-adminsdk-xxxxx@dynamic-sweep-mwpgt.iam.gserviceaccount.com
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nVOTRE_CLE_PRIVEE_ICI\n-----END PRIVATE KEY-----\n"
```

*(Optionnel : remplissez aussi `TELEGRAM_*` et `RESEND_API_KEY` / `SMTP_*`.)*

### Clé Firebase Admin sans fichier JSON (recommandé sur VPS Hostinger)
1. Dans **Firebase Console → Paramètres du projet → Comptes de service**, cliquez sur **Générer une nouvelle clé privée** (télécharge un fichier `.json` contenant `project_id`, `client_email` et `private_key`).
   *(Si le bouton est désactivé sur l’offre de départ, activez l’accès complet au projet dans Google Cloud Console : `https://console.cloud.google.com/welcome` et attribuez le rôle IAM `roles/datastore.user` au compte de service.)*
2. Ouvrez ce JSON et copiez uniquement :
   - `project_id` → dans `FIREBASE_PROJECT_ID`
   - `client_email` → dans `FIREBASE_CLIENT_EMAIL`
   - `private_key` (en conservant les `\n` entre guillemets `"..."`) → dans `FIREBASE_PRIVATE_KEY`
   *(Alternative encore plus simple en 1 ligne : encodez le fichier JSON en Base64 et collez le résultat dans `FIREBASE_SERVICE_ACCOUNT_BASE64=...`.)*
3. Restreignez les droits du fichier `.env` sur le VPS :
   ```bash
   chmod 600 /opt/bridge/.env
   ```
4. Dans **Firebase Console → Authentication → Settings → Authorized domains**, ajoutez `bridge-paye.com` et `www.bridge-paye.com`.
5. Vérifiez que la connexion réelle est active :
   ```bash
   curl -s http://127.0.0.1:3000/api/health
   ```
   Vérifiez que `"mode":"ENV_VARIABLES"` (ou `"ENV_BASE64"`), `"credentialsReady":true` et `"firestoreVerified":true` apparaissent.

*(Si vous préférez tout de même un fichier JSON sur le VPS, placez-le dans `/opt/bridge/secrets/firebase-adminsdk.json` avec `chmod 400` et définissez `GOOGLE_APPLICATION_CREDENTIALS=/app/secrets/firebase-adminsdk.json` dans `.env`.)*

---

## 5. Lancer BRIDGE

### Option A — Avec Docker (recommandé)

```bash
cd /opt/bridge
mkdir -p bridge-data secrets
docker compose up -d --build
```

Vérifiez que le serveur répond :

```bash
curl http://127.0.0.1:3000/api/health
```

### Option B — Sans Docker (avec PM2)

Installez Node.js 22 et PM2, puis :

```bash
cd /opt/bridge
npm install
npm run build
npm install -g pm2
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup
```

---

## 6. Configurer le domaine + HTTPS gratuit (Nginx + Certbot)

Créez `/etc/nginx/sites-available/bridge` :

```nginx
server {
    listen 80;
    server_name bridge-paye.com www.bridge-paye.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
    }
}
```

Activez le site et installez le certificat HTTPS :

```bash
ln -s /etc/nginx/sites-available/bridge /etc/nginx/sites-enabled/bridge
nginx -t && systemctl reload nginx
certbot --nginx -d bridge-paye.com -d www.bridge-paye.com
```

---

## 7. Finaliser la configuration de paiement

Dans votre tableau de bord de paiement :
1. **Autorisez l’IPv4 fixe** de votre VPS Hostinger.
2. Mettez à jour **l’URL du webhook** :
   `https://bridge-paye.com/webhooks/bridgepay`

Pour vérifier que l’IP sortante de votre VPS correspond bien :

```bash
curl -s https://api.ipify.org && echo
```

---

## Mettre à jour BRIDGE plus tard

```bash
cd /opt/bridge
git pull
docker compose up -d --build
```
