export type EmailTemplateKey =
  | 'welcome'
  | 'email_verification'
  | 'otp'
  | 'forgot_password'
  | 'login_alert'
  | 'deposit'
  | 'withdrawal'
  | 'transfer'
  | 'money_received'
  | 'payment_received'
  | 'debt_created'
  | 'debt_repayment'
  | 'payment_link_used'
  | 'account_suspended'
  | 'kyc_decision';

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHttpUrl(rawUrl: string | undefined, fallback = 'https://bridge-paye.com/app/dashboard'): string {
  const candidate = (rawUrl || '').trim();
  if (!candidate) return fallback;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // Fallback below
  }
  return fallback;
}

function sanitizeDisplayEmail(rawEmail: string | undefined, fallback = 'support@bridge-pay.app'): string {
  const cleaned = (rawEmail || '').trim();
  if (cleaned && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
    return cleaned;
  }
  return fallback;
}

export function renderWelcomeEmail(params: {
  userName?: string;
  supportEmail?: string;
  dashboardUrl?: string;
}): { subject: string; html: string; text: string } {
  const rawName = (params.userName || 'Client BRIDGE').trim().slice(0, 120) || 'Client BRIDGE';
  const rawSupportEmail = sanitizeDisplayEmail(params.supportEmail, 'entcheuaugustin@gmail.com');
  const safeDashboardUrl = sanitizeHttpUrl(params.dashboardUrl);

  const safeName = escapeHtml(rawName);
  const safeSupportEmail = escapeHtml(rawSupportEmail);
  const safeHref = escapeHtml(safeDashboardUrl);

  const subject = 'BIENVENUE CHEZ BRIDGE ! — Votre compte est créé avec succès';

  const text = [
    'BRIDGE',
    'Simplifying Payments, Connecting Opportunities.',
    '------------------------------------------------------------',
    '',
    'BIENVENUE CHEZ BRIDGE !',
    '',
    `Bonjour ${rawName},`,
    '',
    'Nous sommes ravis de vous accueillir sur BRIDGE, votre plateforme de solutions de paiement.',
    '',
    'Votre compte a été créé avec succès ! Vous pouvez désormais accéder à nos services :',
    '',
    '* Transferts d’argent simples et pratiques.',
    '* Intégrations de paiement via nos solutions API.',
    '* Réception de paiements en toute simplicité.',
    '',
    'Votre expérience BRIDGE commence maintenant.',
    '',
    `ACCÉDER À MON TABLEAU DE BORD : ${safeDashboardUrl}`,
    '',
    'Une question ou besoin d’assistance ?',
    `Support : ${rawSupportEmail}`,
    '',
    'BRIDGE – Votre partenaire de paiement.',
    '© 2026 BRIDGE. Tous droits réservés.',
  ].join('\n');

  const html = `<!doctype html>
<html lang="fr">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#EEF2F7;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0F172A;-webkit-font-smoothing:antialiased;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#EEF2F7;padding:36px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background-color:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #DCE3EE;box-shadow:0 12px 32px rgba(11,31,58,0.08);">
            <!-- Premium Dark Navy Brand Header -->
            <tr>
              <td style="background:linear-gradient(135deg,#071630 0%,#0B1F3A 55%,#1D4ED8 100%);background-color:#0B1F3A;padding:36px 32px;text-align:center;">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;">
                  <tr>
                    <td style="width:42px;height:42px;border-radius:10px;background-color:rgba(255,255,255,0.12);border:1px solid rgba(255,255,255,0.22);text-align:center;vertical-align:middle;">
                      <span style="display:inline-block;font-size:20px;font-weight:800;color:#FFFFFF;line-height:42px;">B</span>
                    </td>
                    <td style="padding-left:12px;text-align:left;">
                      <div style="font-size:26px;font-weight:800;letter-spacing:0.12em;color:#FFFFFF;line-height:1.1;">BRIDGE</div>
                    </td>
                  </tr>
                </table>
                <p style="margin:12px 0 0 0;font-size:13px;letter-spacing:0.04em;color:#BFDBFE;font-weight:500;">
                  Simplifying Payments, Connecting Opportunities.
                </p>
              </td>
            </tr>

            <!-- Gold/Blue Accent Hairline -->
            <tr>
              <td style="height:4px;background:linear-gradient(90deg,#1D63ED 0%,#60A5FA 50%,#0B1F3A 100%);background-color:#1D63ED;font-size:0;line-height:0;">&nbsp;</td>
            </tr>

            <!-- Main Content -->
            <tr>
              <td style="padding:36px 36px 28px 36px;">
                <h1 style="margin:0 0 20px 0;font-size:22px;line-height:1.3;font-weight:800;letter-spacing:0.03em;color:#0B1F3A;text-align:center;">
                  BIENVENUE CHEZ BRIDGE !
                </h1>

                <p style="margin:0 0 14px 0;font-size:15px;line-height:1.65;color:#0F172A;">
                  Bonjour <strong>${safeName}</strong>,
                </p>

                <p style="margin:0 0 14px 0;font-size:15px;line-height:1.65;color:#334155;">
                  Nous sommes ravis de vous accueillir sur <strong>BRIDGE</strong>, votre plateforme de solutions de paiement.
                </p>

                <p style="margin:0 0 18px 0;font-size:15px;line-height:1.65;color:#334155;">
                  Votre compte a été créé avec succès ! Vous pouvez désormais accéder à nos services :
                </p>

                <!-- Services Card -->
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F6F9FC;border:1px solid #E2E8F0;border-left:4px solid #1D63ED;border-radius:10px;margin:0 0 24px 0;">
                  <tr>
                    <td style="padding:18px 22px;">
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                        <tr>
                          <td style="padding:6px 0;font-size:14px;line-height:1.55;color:#0B1F3A;vertical-align:top;width:22px;font-weight:700;color:#1D63ED;">&#10003;</td>
                          <td style="padding:6px 0;font-size:14px;line-height:1.55;color:#1E293B;font-weight:500;">Transferts d’argent simples et pratiques.</td>
                        </tr>
                        <tr>
                          <td style="padding:6px 0;font-size:14px;line-height:1.55;color:#0B1F3A;vertical-align:top;width:22px;font-weight:700;color:#1D63ED;">&#10003;</td>
                          <td style="padding:6px 0;font-size:14px;line-height:1.55;color:#1E293B;font-weight:500;">Intégrations de paiement via nos solutions API.</td>
                        </tr>
                        <tr>
                          <td style="padding:6px 0;font-size:14px;line-height:1.55;color:#0B1F3A;vertical-align:top;width:22px;font-weight:700;color:#1D63ED;">&#10003;</td>
                          <td style="padding:6px 0;font-size:14px;line-height:1.55;color:#1E293B;font-weight:500;">Réception de paiements en toute simplicité.</td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                </table>

                <p style="margin:0 0 28px 0;font-size:15px;line-height:1.6;color:#0B1F3A;font-weight:600;text-align:center;">
                  Votre expérience BRIDGE commence maintenant.
                </p>

                <!-- Primary CTA Button -->
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 28px 0;">
                  <tr>
                    <td align="center">
                      <a href="${safeHref}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background-color:#1D63ED;color:#FFFFFF;text-decoration:none;font-size:13px;font-weight:700;letter-spacing:0.06em;padding:15px 30px;border-radius:10px;box-shadow:0 6px 18px rgba(29,99,237,0.28);">
                        ACCÉDER À MON TABLEAU DE BORD
                      </a>
                    </td>
                  </tr>
                </table>

                <!-- Divider -->
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px 0;">
                  <tr>
                    <td style="border-top:1px solid #E2E8F0;font-size:0;line-height:0;">&nbsp;</td>
                  </tr>
                </table>

                <!-- Support Block -->
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="text-align:center;">
                  <tr>
                    <td>
                      <p style="margin:0 0 6px 0;font-size:13px;color:#475569;">
                        Une question ou besoin d’assistance ?
                      </p>
                      <p style="margin:0;font-size:14px;font-weight:600;color:#0B1F3A;">
                        &#128233;&nbsp;<a href="mailto:${safeSupportEmail}" style="color:#1D63ED;text-decoration:none;">${safeSupportEmail}</a>
                      </p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <!-- Institutional Footer -->
            <tr>
              <td style="background-color:#F8FAFC;border-top:1px solid #E2E8F0;padding:22px 32px;text-align:center;">
                <p style="margin:0 0 6px 0;font-size:13px;font-weight:700;color:#0B1F3A;">
                  BRIDGE – Votre partenaire de paiement.
                </p>
                <p style="margin:0;font-size:11px;color:#64748B;">
                  © 2026 BRIDGE. Tous droits réservés.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { subject, html, text };
}

export function renderEmailTemplate(
  template: EmailTemplateKey,
  data: Record<string, string | number>,
): { subject: string; html: string; text?: string } {
  if (template === 'welcome') {
    return renderWelcomeEmail({
      userName: String(data.name || data.nom_utilisateur || 'Client BRIDGE'),
      supportEmail: data.supportEmail ? String(data.supportEmail) : undefined,
      dashboardUrl: data.dashboardUrl ? String(data.dashboardUrl) : undefined,
    });
  }

  const safeName = escapeHtml(String(data.name || 'Client BRIDGE'));
  const safeRef = escapeHtml(String(data.reference || 'BRG-REF'));
  const safeAmount = escapeHtml(String(data.amount || '0'));
  const safeCurrency = escapeHtml(String(data.currency || 'XAF'));

  const catalog: Record<Exclude<EmailTemplateKey, 'welcome'>, { subject: string; headline: string; body: string }> = {
    email_verification: {
      subject: 'BRIDGE — Vérifiez votre adresse e-mail',
      headline: 'Confirmation de votre adresse e-mail',
      body: `Bonjour ${safeName}, veuillez confirmer votre adresse e-mail afin de sécuriser votre compte BRIDGE.`,
    },
    otp: {
      subject: 'BRIDGE — Votre code de vérification à usage unique',
      headline: 'Code de sécurité OTP',
      body: `Utilisez votre code OTP à usage unique (valide 5 minutes). Ne partagez jamais ce code avec un tiers.`,
    },
    forgot_password: {
      subject: 'BRIDGE — Réinitialisation de votre mot de passe',
      headline: 'Demande de réinitialisation de mot de passe',
      body: `Bonjour ${safeName}, une demande de réinitialisation a été initiée. Validez votre identité par OTP pour définir un nouveau mot de passe.`,
    },
    login_alert: {
      subject: 'BRIDGE — Nouvelle connexion détectée',
      headline: 'Alerte de connexion sécurisée',
      body: `Bonjour ${safeName}, une connexion à votre espace BRIDGE vient d’être enregistrée. Si vous n’êtes pas à l’origine de cette action, révoquez vos sessions immédiatement.`,
    },
    deposit: {
      subject: `BRIDGE — Confirmation de dépôt (${safeRef})`,
      headline: 'Dépôt crédité sur votre portefeuille',
      body: `Votre dépôt de ${safeAmount} ${safeCurrency} (Référence : ${safeRef}) a été enregistré avec succès dans le grand livre comptable BRIDGE.`,
    },
    withdrawal: {
      subject: `BRIDGE — Confirmation de retrait (${safeRef})`,
      headline: 'Retrait traité',
      body: `Votre demande de retrait de ${safeAmount} ${safeCurrency} (Référence : ${safeRef}) a été prise en charge.`,
    },
    transfer: {
      subject: `BRIDGE — Transfert envoyé (${safeRef})`,
      headline: 'Transfert transfrontalier exécuté',
      body: `Votre transfert de ${safeAmount} ${safeCurrency} (Référence : ${safeRef}) a été exécuté avec succès.`,
    },
    money_received: {
      subject: `BRIDGE — Vous avez reçu ${safeAmount} ${safeCurrency}`,
      headline: 'Fonds reçus sur votre portefeuille',
      body: `Bonjour ${safeName}, votre compte a été crédité de ${safeAmount} ${safeCurrency} (Référence : ${safeRef}).`,
    },
    payment_received: {
      subject: `BRIDGE — Paiement reçu (${safeRef})`,
      headline: 'Encaissement confirmé',
      body: `Un paiement de ${safeAmount} ${safeCurrency} (Référence : ${safeRef}) a été confirmé.`,
    },
    debt_created: {
      subject: `BRIDGE — Nouvelle obligation financière (${safeRef})`,
      headline: 'Notification de dette enregistrée',
      body: `Une dette de ${safeAmount} ${safeCurrency} (Référence : ${safeRef}) a été associée à votre compte. Consultez votre espace Dettes pour les modalités de remboursement.`,
    },
    debt_repayment: {
      subject: `BRIDGE — Remboursement enregistré (${safeRef})`,
      headline: 'Confirmation de remboursement',
      body: `Votre remboursement de ${safeAmount} ${safeCurrency} (Référence : ${safeRef}) a été comptabilisé.`,
    },
    payment_link_used: {
      subject: `BRIDGE — Votre lien de paiement a été utilisé (${safeRef})`,
      headline: 'Nouveau paiement sur votre lien QR',
      body: `Un client a réglé ${safeAmount} ${safeCurrency} via votre lien de paiement BRIDGE (Référence : ${safeRef}).`,
    },
    account_suspended: {
      subject: 'BRIDGE — Notification importante concernant votre compte',
      headline: 'Compte temporairement suspendu',
      body: `Bonjour ${safeName}, votre compte fait l’objet d’une suspension préventive. Contactez le support BRIDGE depuis votre espace sécurisé.`,
    },
    kyc_decision: {
      subject: 'BRIDGE — Mise à jour de votre vérification d’identité (KYC)',
      headline: 'Décision concernant votre dossier KYC',
      body: `Bonjour ${safeName}, le statut de votre vérification d’identité a été mis à jour : ${escapeHtml(String(data.status || 'VERIFIED'))}.`,
    },
  };

  const entry = catalog[template];
  const html = `<!doctype html>
<html lang="fr">
  <body style="margin:0;padding:24px;background:#f8fafc;font-family:Arial,Helvetica,sans-serif;color:#0f172a;">
    <table width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">
      <tr>
        <td style="background:#0b1f3a;padding:20px 24px;color:#ffffff;font-weight:700;font-size:18px;letter-spacing:0.04em;">
          BRIDGE
        </td>
      </tr>
      <tr>
        <td style="padding:28px 24px;">
          <h1 style="margin:0 0 12px 0;font-size:20px;color:#0b1f3a;">${entry.headline}</h1>
          <p style="margin:0 0 18px 0;font-size:15px;line-height:1.6;color:#334155;">${entry.body}</p>
          <p style="margin:24px 0 0 0;font-size:12px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:16px;">
            BRIDGE — Facilitez vos transferts d’argent en Afrique.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { subject: entry.subject, html };
}
