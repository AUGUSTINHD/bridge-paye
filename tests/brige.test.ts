import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { otpService } from '../server/services/otp/OtpService.ts';
import { paymentService } from '../server/services/payments/PaymentService.ts';
import { PaymentStore } from '../server/services/payments/PaymentStore.ts';
import { buildCsvDocument, escapeCsvCell } from '../src/lib/csvExport.ts';
import { providerManager } from '../server/services/payments/ProviderManager.ts';
import { evaluateTransactionRisk } from '../server/services/risk/RiskScoringService.ts';
import { renderEmailTemplate, renderWelcomeEmail } from '../server/services/email/EmailTemplateService.ts';
import { emailDispatchService } from '../server/services/email/EmailDispatchService.ts';
import { escapeTelegramHtml, telegramBotService } from '../server/services/telegram/TelegramBotService.ts';
import {
  maskEmail,
  maskPhone,
  telegramDirectoryStore,
} from '../server/services/telegram/TelegramDirectoryStore.ts';
import { getPaymentConfig, validateExternalPaymentUrl } from '../server/config/payment.ts';
import { CustomPaymentProvider, ProviderGatewayError } from '../server/services/payments/CustomPaymentProvider.ts';
import { calculateCorridorFee, calculatePaymentLinkFee, DEFAULT_CORRIDORS } from '../src/data/catalog.ts';
import {
  buildUserQrPayload,
  calculateAdminWithdrawalSummary,
  calculateEffectiveDepositSummary,
  calculateEffectiveWithdrawalSummary,
  countValidWithdrawals,
  generatePayCode,
  getUnverifiedKycWithdrawalStatus,
  parseUserQrPayload,
  resolveAdminTreasuryUid,
  resolveP2PRate,
} from '../src/lib/p2p.ts';

describe('BRIDGE Core Security & Payment Engine', () => {
  it('issues, verifies, and invalidates single-use OTP challenges', () => {
    const issued = otpService.issueChallenge({
      target: 'client@brige.africa',
      channel: 'EMAIL',
      purpose: 'TRANSFER',
    });

    assert.ok(issued.challengeId.startsWith('otp_'));
    assert.ok(issued.demoHintCode && issued.demoHintCode.length === 6);

    const wrong = otpService.verifyChallenge(issued.challengeId, '000000');
    assert.equal(wrong.valid, false);

    const ok = otpService.verifyChallenge(issued.challengeId, issued.demoHintCode!);
    assert.equal(ok.valid, true);
    assert.equal(ok.purpose, 'TRANSFER');

    // Replay must fail because OTP is single-use
    const replay = otpService.verifyChallenge(issued.challengeId, issued.demoHintCode!);
    assert.equal(replay.valid, false);
  });

  it('locks OTP challenge after maximum failed attempts', () => {
    const issued = otpService.issueChallenge({
      target: '+237600000001',
      channel: 'SMS',
      purpose: 'WITHDRAWAL',
    });

    for (let i = 0; i < 5; i++) {
      const attempt = otpService.verifyChallenge(issued.challengeId, '111111');
      assert.equal(attempt.valid, false);
    }

    const afterLock = otpService.verifyChallenge(issued.challengeId, issued.demoHintCode!);
    assert.equal(afterLock.valid, false);
  });

  it('enforces idempotency and verifies HMAC-SHA256 webhook signatures', async () => {
    const key = `idem_${crypto.randomUUID()}`;
    const first = await paymentService.initiate('custom', {
      reference: 'BRG-TEST-001',
      idempotencyKey: key,
      amount: 15000,
      currency: 'XAF',
      method: 'MTN_MOMO',
      customerName: 'Amina Diallo',
      description: 'Test Depot',
    });

    const second = await paymentService.initiate('custom', {
      reference: 'BRG-TEST-001',
      idempotencyKey: key,
      amount: 15000,
      currency: 'XAF',
      method: 'MTN_MOMO',
      customerName: 'Amina Diallo',
      description: 'Test Depot',
    });

    assert.equal(first.providerReference, second.providerReference);
    assert.equal(first.mode, 'TEST');

    const cfg = getPaymentConfig();
    const payload = {
      eventId: `evt_${crypto.randomUUID()}`,
      reference: 'BRG-TEST-001',
      status: 'COMPLETED',
      amount: 15000,
      currency: 'XAF',
    };
    const raw = JSON.stringify(payload);
    const sig = crypto.createHmac('sha256', cfg.webhookSecret).update(raw, 'utf8').digest('hex');

    const invalidResult = paymentService.handleWebhook('custom', raw, 'sha256=invalidsig', payload);
    assert.equal(invalidResult.accepted, false);

    const validResult = paymentService.handleWebhook('custom', raw, `sha256=${sig}`, payload);
    assert.equal(validResult.accepted, true);
    assert.equal(validResult.duplicate, false);

    const duplicateResult = paymentService.handleWebhook('custom', raw, `sha256=${sig}`, payload);
    assert.equal(duplicateResult.accepted, true);
    assert.equal(duplicateResult.duplicate, true);
  });

  it('scores transaction risk accurately and triggers manual review on high-risk withdrawals', () => {
    const low = evaluateTransactionRisk({
      amountUsdEquivalent: 50,
      kycLevel: 2,
      operationType: 'DEPOSIT',
    });
    assert.equal(low.level, 'LOW');
    assert.equal(low.requiresManualReview, false);

    const high = evaluateTransactionRisk({
      amountUsdEquivalent: 6000,
      kycLevel: 0,
      operationType: 'WITHDRAWAL',
      countryChangedRecently: true,
      isNewDevice: true,
    });
    assert.equal(high.level, 'CRITICAL');
    assert.equal(high.requiresManualReview, true);
    assert.ok(high.triggeredRules.includes('HIGH_AMOUNT_THRESHOLD'));
    assert.ok(high.triggeredRules.includes('UNVERIFIED_KYC_LIMIT_EXCEEDED'));
  });

  it('calculates corridor fees and renders French transactional email templates safely', () => {
    const cmNg = DEFAULT_CORRIDORS.find((c) => c.id === 'CM_NG');
    assert.ok(cmNg);
    const calc = calculateCorridorFee(100000, cmNg);
    assert.equal(calc.fee, 2300); // 500 + 1.8% * 100000
    assert.equal(calc.netReceived, 265000); // 100000 * 2.65

    const email = renderEmailTemplate('kyc_decision', {
      name: 'Amina <script>alert(1)</script>',
      status: 'VERIFIED',
      reference: 'KYC-8841',
    });
    assert.ok(email.subject.includes('BRIDGE'));
    assert.ok(email.html.includes('Amina'));
    assert.equal(email.html.includes('<script>'), false);
  });

  it('validates external payment provider URLs safely and reports issues', () => {
    assert.deepEqual(validateExternalPaymentUrl('https://api.example.com/v1', true), {
      valid: true,
      reason: null,
    });
    assert.deepEqual(validateExternalPaymentUrl('"https://api.example.com/v1"', true), {
      valid: true,
      reason: null,
    });
    assert.deepEqual(validateExternalPaymentUrl('api.example.com/v1', false), {
      valid: false,
      reason: 'INVALID_FORMAT',
    });
    assert.deepEqual(validateExternalPaymentUrl('http://api.example.com/v1', true), {
      valid: false,
      reason: 'HTTPS_REQUIRED',
    });
    assert.deepEqual(validateExternalPaymentUrl('https://127.0.0.1/api', true), {
      valid: false,
      reason: 'PRIVATE_HOST_BLOCKED',
    });
  });

  it('applies 5% provider deposit fee and automatically cuts open debts cleanly', () => {
    const summary = calculateEffectiveDepositSummary(100000, null, null, 30000);
    assert.equal(summary.feePercent, 5);
    assert.equal(summary.providerFee, 5000);
    assert.equal(summary.netAfterFee, 95000);
    assert.equal(summary.debtDeducted, 30000);
    assert.equal(summary.netCreditedToWallet, 65000);

    // When debt exceeds net deposit after fee, wallet credit floors at 0
    const highDebt = calculateEffectiveDepositSummary(10000, { customDepositFeePercent: 2 }, null, 50000);
    assert.equal(highDebt.feePercent, 2);
    assert.equal(highDebt.providerFee, 200);
    assert.equal(highDebt.netAfterFee, 9800);
    assert.equal(highDebt.debtDeducted, 9800);
    assert.equal(highDebt.netCreditedToWallet, 0);
  });

  it('computes custom and global withdrawal & payment link fees accurately', () => {
    const customWdr = calculateEffectiveWithdrawalSummary(
      20000,
      { customWithdrawalFeePercent: 3 },
      {
        id: 'global',
        maintenanceMode: false,
        defaultOtpProvider: 'console_hmac',
        defaultPaymentProvider: 'custom',
        autoApproveLowRiskWithdrawalLimit: 500000,
        globalWithdrawalFeePercent: 1.5,
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
    );
    assert.equal(customWdr.feePercent, 3);
    assert.equal(customWdr.fee, 600);
    assert.equal(customWdr.netPayout, 19400);

    const globalWdr = calculateEffectiveWithdrawalSummary(20000, null, {
      id: 'global',
      maintenanceMode: false,
      defaultOtpProvider: 'console_hmac',
      defaultPaymentProvider: 'custom',
      autoApproveLowRiskWithdrawalLimit: 500000,
      globalWithdrawalFeePercent: 2.5,
      updatedAt: '2026-12-01T00:00:00.000Z',
    });
    assert.equal(globalWdr.feePercent, 2.5);
    assert.equal(globalWdr.fee, 500);
    assert.equal(globalWdr.netPayout, 19500);

    assert.equal(calculatePaymentLinkFee(10000, 2), 200);
  });

  it('builds and parses BRIDGE P2P QR payloads and PayCodes', () => {
    const payCode = generatePayCode('abc123def456');
    assert.equal(payCode, 'BRG-U-ABC123');
    const payload = buildUserQrPayload('uid_987654', payCode);
    assert.deepEqual(parseUserQrPayload(payload), {
      uid: 'uid_987654',
      payCode: 'BRG-U-ABC123',
    });
    assert.deepEqual(parseUserQrPayload('brg-u-abc123'), { payCode: 'BRG-U-ABC123' });
    assert.equal(resolveP2PRate('XAF', 'NGN'), 2.65);
  });

  it('enforces a strict 2-withdrawal quota until KYC is VERIFIED', () => {
    const sampleTxs = [
      { type: 'DEPOSIT' as const, status: 'COMPLETED' as const, method: 'MTN_MOMO' },
      { type: 'WITHDRAWAL' as const, status: 'COMPLETED' as const, method: 'MTN_MOMO' },
      { type: 'WITHDRAWAL' as const, status: 'FAILED' as const, method: 'OM' },
      { type: 'WITHDRAWAL' as const, status: 'REFUNDED' as const, method: 'OM' },
      { type: 'WITHDRAWAL' as const, status: 'COMPLETED' as const, method: 'Ajustement manuel Admin' },
    ];
    assert.equal(countValidWithdrawals(sampleTxs), 1);

    const oneUsed = getUnverifiedKycWithdrawalStatus({ kycStatus: 'UNVERIFIED' }, sampleTxs);
    assert.equal(oneUsed.requiresKycVerification, true);
    assert.equal(oneUsed.used, 1);
    assert.equal(oneUsed.remaining, 1);
    assert.equal(oneUsed.limitReached, false);

    const pendingBlocked = getUnverifiedKycWithdrawalStatus(
      { kycStatus: 'PENDING', unverifiedWithdrawalsCount: 2 },
      sampleTxs,
    );
    assert.equal(pendingBlocked.requiresKycVerification, true);
    assert.equal(pendingBlocked.used, 2);
    assert.equal(pendingBlocked.remaining, 0);
    assert.equal(pendingBlocked.limitReached, true);

    const twoHistoryBlocked = getUnverifiedKycWithdrawalStatus(
      { kycStatus: 'REJECTED' },
      [
        { type: 'WITHDRAWAL', status: 'COMPLETED', method: 'MTN_MOMO' },
        { type: 'WITHDRAWAL', status: 'PENDING', method: 'Orange Money' },
      ],
    );
    assert.equal(twoHistoryBlocked.limitReached, true);
    assert.equal(twoHistoryBlocked.remaining, 0);

    const verified = getUnverifiedKycWithdrawalStatus(
      { kycStatus: 'VERIFIED', unverifiedWithdrawalsCount: 2 },
      [
        { type: 'WITHDRAWAL', status: 'COMPLETED', method: 'MTN_MOMO' },
        { type: 'WITHDRAWAL', status: 'COMPLETED', method: 'Orange Money' },
      ],
    );
    assert.equal(verified.requiresKycVerification, false);
    assert.equal(verified.limitReached, false);

    // Admin debit / wallet empty should not consume user's self-service KYC quota
    assert.equal(
      countValidWithdrawals([
        { type: 'WITHDRAWAL', status: 'COMPLETED', method: 'Vidage compte vers Admin' },
        { type: 'WITHDRAWAL', status: 'COMPLETED', method: 'Prélèvement manuel Admin' },
      ]),
      0,
    );
  });

  it('validates admin treasury resolution and fee-free admin withdrawals', () => {
    assert.equal(
      resolveAdminTreasuryUid({ adminTreasuryUid: 'admin_custom_1' }, 'admin_fallback'),
      'admin_custom_1',
    );
    assert.equal(resolveAdminTreasuryUid(null, 'admin_fallback'), 'admin_fallback');

    const ok = calculateAdminWithdrawalSummary(45000, 120000);
    assert.equal(ok.valid, true);
    assert.equal(ok.fee, 0);
    assert.equal(ok.netPayout, 45000);
    assert.equal(ok.remainingBalance, 75000);

    const tooMuch = calculateAdminWithdrawalSummary(150000, 120000);
    assert.equal(tooMuch.valid, false);
    assert.ok(tooMuch.error?.includes('dépasse'));

    const invalidAmt = calculateAdminWithdrawalSummary(0, 120000);
    assert.equal(invalidAmt.valid, false);
  });

  it('persists and reloads payment sessions atomically via PaymentStore', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-store-'));
    const stateFile = path.join(tmpDir, 'payment-state.json');
    try {
      const store = new PaymentStore(stateFile);
      store.save({
        idempotencyCache: new Map([['idem_1', { providerReference: 'REF-1', status: 'PENDING' }]]),
        payoutIdempotencyCache: new Map(),
        processedWebhooks: new Map([['evt_1', { id: 'wh_1', reference: 'REF-1', signatureValid: true }]]),
        verifiedWebhookRefs: new Set(['REF-1']),
        depositSessions: new Map(),
        payoutSessions: new Map([
          [
            'WDR-1',
            {
              providerReference: 'WDR-1',
              merchantReference: 'BRG-WDR-1',
              status: 'PENDING',
              expectedAmount: 15000,
              expectedCurrency: 'XAF',
              settled: false,
            },
          ],
        ]),
        payoutAliasToRef: new Map([['BRG-WDR-1', 'WDR-1']]),
        guestReceipts: new Map(),
      });

      const loaded = store.load<
        { providerReference: string; status: string },
        Record<string, unknown>,
        { id: string; reference: string; signatureValid: boolean },
        Record<string, unknown>,
        { providerReference: string; merchantReference: string; status: string; expectedAmount: number }
      >();
      assert.ok(loaded);
      assert.equal(loaded.version, 1);
      assert.equal(loaded.payoutSessions.length, 1);
      assert.equal(loaded.payoutSessions[0][0], 'WDR-1');
      assert.equal(loaded.payoutSessions[0][1].expectedAmount, 15000);
      assert.equal(loaded.payoutAliasToRef[0][0], 'BRG-WDR-1');
      assert.equal(loaded.processedWebhooks[0][0], 'evt_1');
      assert.deepEqual(loaded.verifiedWebhookRefs, ['REF-1']);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('escapes CSV cells safely with UTF-8 BOM and prevents formula injection', () => {
    assert.equal(escapeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
    assert.equal(escapeCsvCell('+237670000000'), "'+237670000000");
    assert.equal(escapeCsvCell('  -100'), "'  -100");
    assert.equal(escapeCsvCell('@evil'), "'@evil");
    assert.equal(escapeCsvCell('Jean "Pro", CM'), '"Jean ""Pro"", CM"');
    const doc = buildCsvDocument(['Ref', 'Note'], [['TX-1', '=CMD()']]);
    assert.equal(doc.startsWith('\uFEFFRef,Note\n'), true);
    assert.equal(doc.endsWith("TX-1,'=CMD()"), true);
  });

  it('renders the premium BRIDGE welcome email with exact copy, HTML escaping, and safe dashboard URL', async () => {
    const email = renderWelcomeEmail({
      userName: 'Jean <script>alert(1)</script>',
      supportEmail: 'support@bridge-test.com',
      dashboardUrl: 'javascript:alert(1)',
    });
    assert.equal(email.subject, 'BIENVENUE CHEZ BRIDGE ! — Votre compte est créé avec succès');
    assert.ok(email.html.includes('Simplifying Payments, Connecting Opportunities.'));
    assert.ok(email.html.includes('BIENVENUE CHEZ BRIDGE !'));
    assert.ok(email.html.includes('Transferts d’argent simples et pratiques.'));
    assert.ok(email.html.includes('Intégrations de paiement via nos solutions API.'));
    assert.ok(email.html.includes('Réception de paiements en toute simplicité.'));
    assert.ok(email.html.includes('Votre expérience BRIDGE commence maintenant.'));
    assert.ok(email.html.includes('ACCÉDER À MON TABLEAU DE BORD'));
    assert.ok(email.html.includes('support@bridge-test.com'));
    assert.ok(email.html.includes('BRIDGE – Votre partenaire de paiement.'));
    assert.ok(email.html.includes('© 2026 BRIDGE. Tous droits réservés.'));
    assert.ok(!email.html.includes('<script>'));
    assert.ok(email.html.includes('&lt;script&gt;'));
    assert.ok(!email.html.includes('javascript:alert'));
    assert.ok(email.text.includes('BIENVENUE CHEZ BRIDGE !'));

    // Never fakes sending when no mail provider secrets are set
    const prevResend = process.env.RESEND_API_KEY;
    const prevBrevo = process.env.BREVO_API_KEY;
    const prevSmtp = process.env.SMTP_HOST;
    delete process.env.RESEND_API_KEY;
    delete process.env.BREVO_API_KEY;
    delete process.env.SMTP_HOST;
    try {
      const res = await emailDispatchService.sendWelcomeEmail({
        userId: 'uid_test_welcome',
        email: 'user@example.com',
        userName: 'Jean Dupont',
      });
      assert.equal(res.sent, false);
      assert.equal(res.configured, false);
      assert.equal(res.provider, 'NONE');
    } finally {
      if (prevResend !== undefined) process.env.RESEND_API_KEY = prevResend;
      if (prevBrevo !== undefined) process.env.BREVO_API_KEY = prevBrevo;
      if (prevSmtp !== undefined) process.env.SMTP_HOST = prevSmtp;
    }
  });

  it('escapes Telegram HTML, never fakes delivery when unconfigured, and secures webhook commands', async () => {
    assert.equal(escapeTelegramHtml('<script>alert("x")</script> & <b>hi</b>'), '&lt;script&gt;alert("x")&lt;/script&gt; &amp; &lt;b&gt;hi&lt;/b&gt;');

    const formatted = telegramBotService.formatMessage({
      type: 'DEPOSIT_COMPLETED',
      title: 'Dépôt <test>',
      reference: 'DEP-123',
      amount: 25000,
      currency: 'XAF',
      userName: 'Amina & Co',
      details: '<img src=x onerror=alert(1)>',
    });
    assert.ok(formatted.includes('Dépôt &lt;test&gt;'));
    assert.ok(formatted.includes('Amina &amp; Co'));
    assert.ok(!formatted.includes('<img'));
    assert.ok(formatted.includes('DEP-123'));

    const prevToken = process.env.TELEGRAM_BOT_TOKEN;
    const prevChat = process.env.TELEGRAM_CHAT_ID;
    const prevSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
    const origFetch = globalThis.fetch;

    try {
      delete process.env.TELEGRAM_BOT_TOKEN;
      delete process.env.TELEGRAM_CHAT_ID;
      delete process.env.TELEGRAM_WEBHOOK_SECRET;

      const unconfiguredRes = await telegramBotService.notify({
        type: 'ADMIN_TEST',
        title: 'Test unconfigured',
      });
      assert.equal(unconfiguredRes.sent, false);
      assert.equal(unconfiguredRes.configured, false);

      // Configure bot & stub outbound fetch
      const sentCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
      globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        sentCalls.push({ url, body });
        return new Response(JSON.stringify({ ok: true, result: { message_id: 42 } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch;

      process.env.TELEGRAM_BOT_TOKEN = '123456:TEST_TOKEN';
      process.env.TELEGRAM_CHAT_ID = '999888777';
      process.env.TELEGRAM_WEBHOOK_SECRET = 'sec_tg_bridge_2026';

      // Invalid webhook secret must be rejected
      const badSecret = await telegramBotService.handleWebhookUpdate(
        { message: { text: '/status', chat: { id: 999888777 } } },
        'wrong_secret',
      );
      assert.equal(badSecret.accepted, false);
      assert.equal(badSecret.reason, 'Invalid webhook secret token');

      // Valid secret from unlinked non-admin chat returns safe linking guidance without exposing system status
      const unlinkedRes = await telegramBotService.handleWebhookUpdate(
        { message: { text: '/status', chat: { id: 111222333 } } },
        'sec_tg_bridge_2026',
      );
      assert.equal(unlinkedRes.accepted, true);
      assert.ok(unlinkedRes.reply?.includes('/link'));
      assert.ok(!unlinkedRes.reply?.includes('État système'));

      // Valid secret + authorized admin chat handles /help and /status
      const helpRes = await telegramBotService.handleWebhookUpdate(
        { message: { text: '/help', chat: { id: 999888777 } } },
        'sec_tg_bridge_2026',
      );
      assert.equal(helpRes.accepted, true);
      assert.ok(helpRes.reply?.includes('/admin'));
      assert.ok(helpRes.reply?.includes('/status'));
      assert.ok(helpRes.reply?.includes('/balance'));

      const statusRes = await telegramBotService.handleWebhookUpdate(
        { message: { text: '/status', chat: { id: 999888777 } } },
        'sec_tg_bridge_2026',
      );
      assert.equal(statusRes.accepted, true);
      assert.ok(statusRes.reply?.includes('État système'));
      assert.equal(sentCalls.length, 3);
      assert.ok(sentCalls[0].url.includes('api.telegram.org/bot'));
    } finally {
      telegramDirectoryStore.resetForTests();
      globalThis.fetch = origFetch;
      if (prevToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
      else process.env.TELEGRAM_BOT_TOKEN = prevToken;
      if (prevChat === undefined) delete process.env.TELEGRAM_CHAT_ID;
      else process.env.TELEGRAM_CHAT_ID = prevChat;
      if (prevSecret === undefined) delete process.env.TELEGRAM_WEBHOOK_SECRET;
      else process.env.TELEGRAM_WEBHOOK_SECRET = prevSecret;
    }
  });

  it('enforces BRIDGE PAY CONTROL masking, single-use linking, strict user isolation, admin RBAC/audit, callbacks, and dual alerts', async () => {
    assert.equal(maskEmail('amina.diallo@bridge.africa'), 'am***@bridge.africa');
    assert.equal(maskEmail('x@y.co'), 'x***@y.co');
    assert.equal(maskPhone('+237699123456'), '+237 •••• 3456');

    const prevToken = process.env.TELEGRAM_BOT_TOKEN;
    const prevChat = process.env.TELEGRAM_CHAT_ID;
    const prevAdmins = process.env.TELEGRAM_ADMIN_CHAT_IDS;
    const prevSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
    const origFetch = globalThis.fetch;

    const sentCalls: Array<{ url: string; chatId?: string; text?: string }> = [];
    try {
      telegramDirectoryStore.resetForTests();
      process.env.TELEGRAM_BOT_TOKEN = '123456:TEST_TOKEN';
      process.env.TELEGRAM_CHAT_ID = '900001';
      process.env.TELEGRAM_ADMIN_CHAT_IDS = '900002';
      process.env.TELEGRAM_WEBHOOK_SECRET = 'sec_control_test';

      globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
        sentCalls.push({
          url,
          chatId: body.chat_id !== undefined ? String(body.chat_id) : undefined,
          text: typeof body.text === 'string' ? body.text : undefined,
        });
        return new Response(JSON.stringify({ ok: true, result: { message_id: 99 } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch;

      // 1. Real user snapshots (User A & User B)
      telegramDirectoryStore.saveUserSnapshot('uid_amina', {
        firstName: 'Amina',
        lastName: 'Diallo',
        email: 'amina.secret@example.com',
        phone: '+237690112233',
        country: 'CM',
        city: 'Douala',
        payCode: 'BRG-U-AMINA1',
        kycStatus: 'VERIFIED',
        kycLevel: 2,
        accountStatus: 'ACTIVE',
        availableBalance: 125000,
        pendingBalance: 15000,
        blockedBalance: 0,
        primaryCurrency: 'XAF',
        totalDeposited: 200000,
        totalWithdrawn: 60000,
        totalSent: 15000,
        totalReceived: 0,
        transactions: [
          {
            id: 'tx_dep_a',
            userId: 'uid_amina',
            reference: 'BRG-DEP-A1',
            type: 'DEPOSIT',
            status: 'COMPLETED',
            amount: 50000,
            currency: 'XAF',
            createdAt: '2026-12-28T10:00:00.000Z',
          },
          {
            id: 'tx_wdr_a',
            userId: 'uid_amina',
            reference: 'BRG-WDR-A1',
            type: 'WITHDRAWAL',
            status: 'PENDING',
            amount: 15000,
            currency: 'XAF',
            createdAt: '2026-12-28T12:00:00.000Z',
          },
        ],
        notifications: [
          {
            id: 'n_a1',
            title: 'Dépôt crédité',
            message: 'Votre dépôt BRG-DEP-A1 a été validé.',
            category: 'TRANSACTION',
            read: false,
            createdAt: '2026-12-28T10:01:00.000Z',
          },
        ],
      });

      telegramDirectoryStore.saveUserSnapshot('uid_jean', {
        firstName: 'Jean',
        lastName: 'Mbarga',
        email: 'jean.private@example.com',
        phone: '+237677998877',
        country: 'CM',
        payCode: 'BRG-U-JEAN01',
        kycStatus: 'PENDING',
        kycLevel: 1,
        accountStatus: 'ACTIVE',
        availableBalance: 980000,
        pendingBalance: 0,
        blockedBalance: 0,
        primaryCurrency: 'XAF',
        transactions: [
          {
            id: 'tx_dep_j',
            userId: 'uid_jean',
            reference: 'BRG-DEP-JEAN99',
            type: 'DEPOSIT',
            status: 'COMPLETED',
            amount: 980000,
            currency: 'XAF',
            createdAt: '2026-12-28T11:00:00.000Z',
          },
        ],
      });

      // 2. Single-use hashed linking codes
      const badFmt = telegramDirectoryStore.redeemLinkCode('INVALID', '200001', '200001', 'Amina');
      assert.equal(badFmt.ok, false);

      const codeA = telegramDirectoryStore.createLinkCode('uid_amina', 'amina.secret@example.com', 'Amina Diallo');
      assert.ok(codeA.code.startsWith('BRG-TG-'));
      const linkARes = await telegramBotService.handleWebhookUpdate(
        { message: { text: `/link ${codeA.code}`, chat: { id: 200001 }, from: { id: 200001, first_name: 'Amina' } } },
        'sec_control_test',
      );
      assert.equal(linkARes.accepted, true);
      assert.ok(linkARes.reply?.includes('associé avec succès'));

      // Replay of same code must fail
      const replayRes = telegramDirectoryStore.redeemLinkCode(codeA.code, '200999', '200999', 'Attacker');
      assert.equal(replayRes.ok, false);

      // Link User B as well (for P2P recipient notification test)
      const codeB = telegramDirectoryStore.createLinkCode('uid_jean', 'jean.private@example.com', 'Jean Mbarga');
      const linkBRes = await telegramBotService.handleWebhookUpdate(
        { message: { text: `/link ${codeB.code}`, chat: { id: 200002 }, from: { id: 200002, first_name: 'Jean' } } },
        'sec_control_test',
      );
      assert.equal(linkBRes.accepted, true);

      // 3. Strict user isolation & PII masking
      const accA = await telegramBotService.handleWebhookUpdate(
        { message: { text: '/account', chat: { id: 200001 } } },
        'sec_control_test',
      );
      assert.ok(accA.reply?.includes('Amina Diallo'));
      assert.ok(accA.reply?.includes('am***@bridge') || accA.reply?.includes('am***@example.com'));
      assert.ok(!accA.reply?.includes('amina.secret@example.com'));
      assert.ok(accA.reply?.includes('+237 •••• 2233'));
      assert.ok(!accA.reply?.includes('+237690112233'));
      assert.ok(!accA.reply?.includes('Jean'));

      const balA = await telegramBotService.handleWebhookUpdate(
        { message: { text: '/balance', chat: { id: 200001 } } },
        'sec_control_test',
      );
      assert.ok(balA.reply?.includes('125'));
      assert.ok(!balA.reply?.includes('980'));

      const depA = await telegramBotService.handleWebhookUpdate(
        { message: { text: '/deposits', chat: { id: 200001 } } },
        'sec_control_test',
      );
      assert.ok(depA.reply?.includes('BRG-DEP-A1'));
      assert.ok(!depA.reply?.includes('BRG-DEP-JEAN99'));

      const wdrA = await telegramBotService.handleWebhookUpdate(
        { message: { text: '/withdrawals', chat: { id: 200001 } } },
        'sec_control_test',
      );
      assert.ok(wdrA.reply?.includes('BRG-WDR-A1'));

      const kycA = await telegramBotService.handleWebhookUpdate(
        { message: { text: '/kyc', chat: { id: 200001 } } },
        'sec_control_test',
      );
      assert.ok(kycA.reply?.includes('VERIFIED'));

      // 4. Linked non-admin user blocked from all admin commands & callbacks + audited
      for (const cmd of ['/admin', '/users', '/user Jean', '/alltransactions', '/alldeposits', '/allwithdrawals', '/pending', '/statistics', '/alerts']) {
        const denied = await telegramBotService.handleWebhookUpdate(
          { message: { text: cmd, chat: { id: 200001 } } },
          'sec_control_test',
        );
        assert.equal(denied.accepted, true);
        assert.ok(denied.reply?.includes('Accès refusé'), `Expected ${cmd} to be denied`);
      }

      const cbDenied = await telegramBotService.handleWebhookUpdate(
        {
          callback_query: {
            id: 'cb_deny_1',
            data: 'a:users:1',
            from: { id: 200001, first_name: 'Amina' },
            message: { chat: { id: 200001 } },
          },
        },
        'sec_control_test',
      );
      assert.ok(cbDenied.reply?.includes('Accès refusé'));

      const deniedAudits = telegramDirectoryStore.listAuditLogs(50).filter((l) => !l.allowed);
      assert.ok(deniedAudits.length >= 10);

      // 5. Real admin snapshot & authorized admin commands (primary + secondary whitelist admin)
      telegramDirectoryStore.saveAdminSnapshot('admin_uid_1', {
        users: [
          {
            uid: 'uid_amina',
            firstName: 'Amina',
            lastName: 'Diallo',
            email: 'amina.secret@example.com',
            phone: '+237690112233',
            country: 'CM',
            payCode: 'BRG-U-AMINA1',
            kycStatus: 'VERIFIED',
            kycLevel: 2,
            accountStatus: 'ACTIVE',
            availableBalance: 125000,
            pendingBalance: 15000,
            blockedBalance: 0,
            primaryCurrency: 'XAF',
          },
          {
            uid: 'uid_jean',
            firstName: 'Jean',
            lastName: 'Mbarga',
            email: 'jean.private@example.com',
            phone: '+237677998877',
            country: 'CM',
            payCode: 'BRG-U-JEAN01',
            kycStatus: 'PENDING',
            kycLevel: 1,
            accountStatus: 'ACTIVE',
            availableBalance: 980000,
            pendingBalance: 0,
            blockedBalance: 0,
            primaryCurrency: 'XAF',
          },
        ],
        transactions: [
          {
            id: 'tx_dep_a',
            userId: 'uid_amina',
            userName: 'Amina Diallo',
            reference: 'BRG-DEP-A1',
            type: 'DEPOSIT',
            status: 'COMPLETED',
            amount: 50000,
            currency: 'XAF',
            createdAt: '2026-12-28T10:00:00.000Z',
          },
          {
            id: 'tx_wdr_a',
            userId: 'uid_amina',
            userName: 'Amina Diallo',
            reference: 'BRG-WDR-A1',
            type: 'WITHDRAWAL',
            status: 'PENDING',
            amount: 15000,
            currency: 'XAF',
            createdAt: '2026-12-28T12:00:00.000Z',
          },
        ],
        alerts: [
          {
            id: 'al_1',
            userId: 'uid_jean',
            severity: 'HIGH',
            title: 'Retrait inhabituel',
            status: 'OPEN',
            riskScore: 82,
            createdAt: '2026-12-28T13:00:00.000Z',
          },
        ],
        pendingKycCount: 1,
        openTicketsCount: 2,
      });

      const admUsers = await telegramBotService.handleWebhookUpdate(
        { message: { text: '/users', chat: { id: 900001 } } },
        'sec_control_test',
      );
      assert.ok(admUsers.reply?.includes('Amina Diallo'));
      assert.ok(admUsers.reply?.includes('Jean Mbarga'));

      const admSearch = await telegramBotService.handleWebhookUpdate(
        { message: { text: '/user BRG-U-JEAN01', chat: { id: 900002 } } },
        'sec_control_test',
      );
      assert.ok(admSearch.reply?.includes('Jean Mbarga'));
      assert.ok(admSearch.reply?.includes('je***@example.com'));
      assert.ok(!admSearch.reply?.includes('jean.private@example.com'));

      const admStats = await telegramBotService.handleWebhookUpdate(
        {
          callback_query: {
            id: 'cb_admin_stats',
            data: 'a:statistics',
            from: { id: 900001, first_name: 'Admin' },
            message: { chat: { id: 900001 } },
          },
        },
        'sec_control_test',
      );
      assert.ok(admStats.reply?.includes('Statistiques'));
      assert.ok(admStats.reply?.includes('Utilisateurs inscrits :</b> 2'));

      const admAlerts = await telegramBotService.handleWebhookUpdate(
        { message: { text: '/alerts', chat: { id: 900001 } } },
        'sec_control_test',
      );
      assert.ok(admAlerts.reply?.includes('Retrait inhabituel'));

      const admWdr = await telegramBotService.handleWebhookUpdate(
        { message: { text: '/allwithdrawals', chat: { id: 900001 } } },
        'sec_control_test',
      );
      assert.ok(admWdr.reply?.includes('BRG-WDR-A1'));

      const admPending = await telegramBotService.handleWebhookUpdate(
        { message: { text: '/pending', chat: { id: 900001 } } },
        'sec_control_test',
      );
      assert.ok(admPending.reply?.includes('BRG-WDR-A1'));

      // 6. Dual routing notify(): admin global + linked sender + linked P2P recipient
      sentCalls.length = 0;
      const dualRes = await telegramBotService.notify({
        type: 'TRANSFER_COMPLETED',
        title: 'Transfert P2P effectué',
        userId: 'uid_amina',
        recipientUserId: 'uid_jean',
        userName: 'Amina Diallo',
        reference: 'BRG-TRF-777',
        amount: 25000,
        currency: 'XAF',
        status: 'COMPLETED',
      });
      assert.equal(dualRes.sent, true);
      assert.equal(dualRes.userNotified, true);
      const notifiedChats = new Set(sentCalls.map((c) => c.chatId).filter(Boolean));
      assert.ok(notifiedChats.has('900001'));
      assert.ok(notifiedChats.has('900002'));
      assert.ok(notifiedChats.has('200001'));
      assert.ok(notifiedChats.has('200002'));
      const recipientMsg = sentCalls.find((c) => c.chatId === '200002')?.text || '';
      assert.ok(recipientMsg.includes('Transfert reçu'));

      // 7. User inline buttons (u:balance, u:status) + /myid
      const cbBal = await telegramBotService.handleWebhookUpdate(
        {
          callback_query: {
            id: 'cb_u_bal',
            data: 'u:balance',
            from: { id: 200001, first_name: 'Amina' },
            message: { chat: { id: 200001 } },
          },
        },
        'sec_control_test',
      );
      assert.equal(cbBal.accepted, true);
      assert.ok(cbBal.reply?.includes('125'));
      assert.ok(sentCalls.some((c) => c.url.endsWith('/answerCallbackQuery')));

      const cbStatus = await telegramBotService.handleWebhookUpdate(
        {
          callback_query: {
            id: 'cb_u_status',
            data: 'u:status',
            from: { id: 200001, first_name: 'Amina' },
            message: { chat: { id: 200001 } },
          },
        },
        'sec_control_test',
      );
      assert.ok(cbStatus.reply?.includes('Statut de mon espace Telegram'));
      assert.ok(cbStatus.reply?.includes('200001'));

      const myIdRes = await telegramBotService.handleWebhookUpdate(
        { message: { text: '/myid', chat: { id: 200001 } } },
        'sec_control_test',
      );
      assert.ok(myIdRes.reply?.includes('200001'));
      assert.ok(myIdRes.reply?.includes('Utilisateur lié'));

      // 8. Auto-repair webhook when allowed_updates was stuck on ["message"] only
      const webhookCalls: Array<{ method: string; body: Record<string, unknown> }> = [];
      globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        const method = url.split('/').pop() || '';
        const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
        webhookCalls.push({ method, body });
        if (method === 'getWebhookInfo') {
          return new Response(
            JSON.stringify({
              ok: true,
              result: {
                url: 'https://example.com/webhooks/telegram',
                allowed_updates: ['message'],
                pending_update_count: 0,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify({ ok: true, result: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch;

      const repair = await telegramBotService.ensureCallbackQueriesEnabled();
      assert.equal(repair.checked, true);
      assert.equal(repair.updated, true);
      assert.equal(repair.callbacksEnabled, true);
      const setCall = webhookCalls.find((c) => c.method === 'setWebhook');
      assert.ok(setCall);
      assert.deepEqual(setCall.body.allowed_updates, ['message', 'callback_query']);
    } finally {
      telegramDirectoryStore.resetForTests();
      globalThis.fetch = origFetch;
      if (prevToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
      else process.env.TELEGRAM_BOT_TOKEN = prevToken;
      if (prevChat === undefined) delete process.env.TELEGRAM_CHAT_ID;
      else process.env.TELEGRAM_CHAT_ID = prevChat;
      if (prevAdmins === undefined) delete process.env.TELEGRAM_ADMIN_CHAT_IDS;
      else process.env.TELEGRAM_ADMIN_CHAT_IDS = prevAdmins;
      if (prevSecret === undefined) delete process.env.TELEGRAM_WEBHOOK_SECRET;
      else process.env.TELEGRAM_WEBHOOK_SECRET = prevSecret;
    }
  });
});



