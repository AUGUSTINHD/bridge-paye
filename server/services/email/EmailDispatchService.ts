import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';
import { getPaymentConfig } from '../../config/payment.ts';
import { renderWelcomeEmail } from './EmailTemplateService.ts';

export type EmailProviderKind = 'RESEND' | 'BREVO' | 'SMTP' | 'NONE';

export interface EmailConfigStatus {
  configured: boolean;
  provider: EmailProviderKind;
  fromAddress: string;
  supportEmail: string;
  dashboardUrl: string;
  missingVars: string[];
}

export interface EmailSendResult {
  sent: boolean;
  duplicate?: boolean;
  configured: boolean;
  provider: EmailProviderKind;
  recipient: string;
  messageId?: string;
  reason?: string;
}

function cleanEnv(value: string | undefined): string {
  return (value || '').trim().replace(/^["']+|["']+$/g, '').trim();
}

function parseSender(rawFrom: string, fallbackEmail: string): { email: string; name: string; formatted: string } {
  const match = rawFrom.match(/^([^<]+)<([^>]+)>$/);
  if (match) {
    const name = match[1].trim().replace(/^["']|["']$/g, '') || 'BRIDGE';
    const email = match[2].trim();
    return { name, email, formatted: `${name} <${email}>` };
  }
  if (rawFrom && rawFrom.includes('@')) {
    return { name: 'BRIDGE', email: rawFrom, formatted: `BRIDGE <${rawFrom}>` };
  }
  return { name: 'BRIDGE', email: fallbackEmail, formatted: `BRIDGE <${fallbackEmail}>` };
}

class EmailDispatchService {
  private readonly storePath = path.resolve(process.cwd(), '.data', 'welcome-emails.json');
  private readonly sentWelcomeKeys = new Set<string>();
  private readonly persistenceEnabled = process.env.NODE_ENV !== 'test';

  constructor() {
    this.loadSentKeys();
  }

  private loadSentKeys(): void {
    if (!this.persistenceEnabled) return;
    try {
      if (!fs.existsSync(this.storePath)) return;
      const raw = JSON.parse(fs.readFileSync(this.storePath, 'utf8')) as { sentKeys?: string[] };
      if (Array.isArray(raw?.sentKeys)) {
        for (const key of raw.sentKeys.slice(-5000)) {
          if (typeof key === 'string' && key) this.sentWelcomeKeys.add(key);
        }
      }
    } catch {
      // Ignore corrupt cache safely
    }
  }

  private persistSentKeys(): void {
    if (!this.persistenceEnabled) return;
    try {
      const dir = path.dirname(this.storePath);
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const tmpPath = `${this.storePath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(
        tmpPath,
        JSON.stringify({
          updatedAt: new Date().toISOString(),
          sentKeys: Array.from(this.sentWelcomeKeys).slice(-5000),
        }),
        { encoding: 'utf8', mode: 0o600 },
      );
      fs.renameSync(tmpPath, this.storePath);
    } catch (err) {
      console.warn('Welcome email state save warning:', err instanceof Error ? err.message : 'write failed');
    }
  }

  public getStatus(requestOrigin?: string): EmailConfigStatus {
    const paymentCfg = getPaymentConfig();
    const resendKey = cleanEnv(process.env.RESEND_API_KEY);
    const brevoKey = cleanEnv(process.env.BREVO_API_KEY);
    const smtpHost = cleanEnv(process.env.SMTP_HOST);
    const smtpUser = cleanEnv(process.env.SMTP_USER);
    const smtpPass = cleanEnv(process.env.SMTP_PASS);
    const supportEmail =
      cleanEnv(process.env.EMAIL_SUPPORT) || 'entcheuaugustin@gmail.com';
    const rawFrom = cleanEnv(process.env.EMAIL_FROM);

    const baseUrl = (() => {
      const configuredAppUrl = cleanEnv(process.env.APP_URL);
      if (configuredAppUrl && /^https?:\/\//i.test(configuredAppUrl)) {
        return configuredAppUrl.replace(/\/+$/, '');
      }
      if (requestOrigin && /^https?:\/\//i.test(requestOrigin)) {
        return requestOrigin.replace(/\/+$/, '');
      }
      return paymentCfg.appUrl.replace(/\/+$/, '');
    })();
    const dashboardUrl = `${baseUrl}/app/dashboard`;

    if (resendKey) {
      return {
        configured: true,
        provider: 'RESEND',
        fromAddress: rawFrom || 'BRIDGE <onboarding@resend.dev>',
        supportEmail,
        dashboardUrl,
        missingVars: [],
      };
    }

    if (brevoKey) {
      return {
        configured: true,
        provider: 'BREVO',
        fromAddress: rawFrom || `BRIDGE <${supportEmail}>`,
        supportEmail,
        dashboardUrl,
        missingVars: [],
      };
    }

    if (smtpHost && smtpUser && smtpPass) {
      return {
        configured: true,
        provider: 'SMTP',
        fromAddress: rawFrom || `BRIDGE <${smtpUser}>`,
        supportEmail,
        dashboardUrl,
        missingVars: [],
      };
    }

    return {
      configured: false,
      provider: 'NONE',
      fromAddress: rawFrom || `BRIDGE <${supportEmail}>`,
      supportEmail,
      dashboardUrl,
      missingVars: ['RESEND_API_KEY (ou BREVO_API_KEY ou SMTP_HOST / SMTP_USER / SMTP_PASS)'],
    };
  }

  public async sendRawEmail(params: {
    to: string;
    subject: string;
    html: string;
    text: string;
    requestOrigin?: string;
  }): Promise<EmailSendResult> {
    const recipient = params.to.trim().toLowerCase();
    if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      return {
        sent: false,
        configured: this.getStatus(params.requestOrigin).configured,
        provider: this.getStatus(params.requestOrigin).provider,
        recipient,
        reason: 'Adresse e-mail destinataire invalide.',
      };
    }

    const status = this.getStatus(params.requestOrigin);
    if (!status.configured) {
      return {
        sent: false,
        configured: false,
        provider: 'NONE',
        recipient,
        reason:
          'Service d’envoi d’e-mail non configuré. Ajoutez RESEND_API_KEY, BREVO_API_KEY ou SMTP_HOST/SMTP_USER/SMTP_PASS dans les secrets serveur.',
      };
    }

    try {
      if (status.provider === 'RESEND') {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cleanEnv(process.env.RESEND_API_KEY)}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: status.fromAddress,
            to: [recipient],
            subject: params.subject,
            html: params.html,
            text: params.text,
            reply_to: status.supportEmail,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
        if (!res.ok) {
          return {
            sent: false,
            configured: true,
            provider: 'RESEND',
            recipient,
            reason: data?.message || `Échec Resend (HTTP ${res.status}).`,
          };
        }
        return {
          sent: true,
          configured: true,
          provider: 'RESEND',
          recipient,
          messageId: data?.id,
        };
      }

      if (status.provider === 'BREVO') {
        const sender = parseSender(status.fromAddress, status.supportEmail);
        const res = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: {
            'api-key': cleanEnv(process.env.BREVO_API_KEY),
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            sender: { name: sender.name, email: sender.email },
            to: [{ email: recipient }],
            replyTo: { email: status.supportEmail },
            subject: params.subject,
            htmlContent: params.html,
            textContent: params.text,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as { messageId?: string; message?: string };
        if (!res.ok) {
          return {
            sent: false,
            configured: true,
            provider: 'BREVO',
            recipient,
            reason: data?.message || `Échec Brevo (HTTP ${res.status}).`,
          };
        }
        return {
          sent: true,
          configured: true,
          provider: 'BREVO',
          recipient,
          messageId: data?.messageId,
        };
      }

      // SMTP via nodemailer
      const smtpHost = cleanEnv(process.env.SMTP_HOST);
      const smtpPort = Number(cleanEnv(process.env.SMTP_PORT)) || 587;
      const smtpSecure =
        cleanEnv(process.env.SMTP_SECURE).toLowerCase() === 'true' || smtpPort === 465;
      const smtpUser = cleanEnv(process.env.SMTP_USER);
      const smtpPass = cleanEnv(process.env.SMTP_PASS);
      const sender = parseSender(status.fromAddress, smtpUser);

      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpSecure,
        auth: { user: smtpUser, pass: smtpPass },
      });

      const info = await transporter.sendMail({
        from: sender.formatted,
        to: recipient,
        replyTo: status.supportEmail,
        subject: params.subject,
        html: params.html,
        text: params.text,
      });

      return {
        sent: true,
        configured: true,
        provider: 'SMTP',
        recipient,
        messageId: info.messageId,
      };
    } catch (err) {
      return {
        sent: false,
        configured: true,
        provider: status.provider,
        recipient,
        reason: err instanceof Error ? err.message : 'Erreur lors de l’envoi de l’e-mail.',
      };
    }
  }

  public async sendWelcomeEmail(params: {
    userId: string;
    email: string;
    userName: string;
    requestOrigin?: string;
    force?: boolean;
  }): Promise<EmailSendResult & { preview?: { subject: string; html: string; text: string } }> {
    const idempKey = `${params.userId}:${params.email.trim().toLowerCase()}`;
    const status = this.getStatus(params.requestOrigin);
    const rendered = renderWelcomeEmail({
      userName: params.userName,
      supportEmail: status.supportEmail,
      dashboardUrl: status.dashboardUrl,
    });

    if (!params.force && this.sentWelcomeKeys.has(idempKey)) {
      return {
        sent: false,
        duplicate: true,
        configured: status.configured,
        provider: status.provider,
        recipient: params.email.trim().toLowerCase(),
        reason: 'E-mail de bienvenue déjà envoyé pour ce compte.',
      };
    }

    const result = await this.sendRawEmail({
      to: params.email,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      requestOrigin: params.requestOrigin,
    });

    if (result.sent && !params.force) {
      this.sentWelcomeKeys.add(idempKey);
      this.persistSentKeys();
    }

    return result;
  }
}

export const emailDispatchService = new EmailDispatchService();
