import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadProjectEnv } from '../server/config/loadEnv.ts';
import { getPaymentConfig } from '../server/config/payment.ts';
import {
  ProviderGatewayError,
  sanitizeBridgeErrorMessage,
} from '../server/services/payments/PaymentProviderInterface.ts';
import { verifyBridgePayWebhookPayload } from '../server/services/payments/BridgePayProvider.ts';
import { CustomPaymentProvider } from '../server/services/payments/CustomPaymentProvider.ts';
import { paymentService } from '../server/services/payments/PaymentService.ts';
import { validatePaymentLinkForCheckout } from '../server/routes/api.ts';
import { telegramDirectoryStore } from '../server/services/telegram/TelegramDirectoryStore.ts';
import {
  calculateEffectiveDepositSummary,
  calculateEffectiveWithdrawalSummary,
} from '../src/lib/p2p.ts';

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`PASS ${passed}: ${name}`);
}

async function main() {
  // 1. Platform-borne fees & debt deduction math
  await test('Deposit client fee is absorbed (100% netAfterFee) and active debt is deducted accurately', () => {
    const summary = calculateEffectiveDepositSummary(
      10_000,
      null,
      { globalDepositFeePercent: 5, depositProviderFeePercent: 5 } as never,
      3_000,
    );
    assert.equal(summary.netAfterFee, 10_000);
    assert.equal(summary.providerFee, 500);
    assert.equal(summary.debtDeducted, 3_000);
    assert.equal(summary.netCreditedToWallet, 7_000);
  });

  await test('Withdrawal client fee is 0 (100% paid out to user)', () => {
    const summary = calculateEffectiveWithdrawalSummary(
      25_000,
      null,
      { globalWithdrawalFeePercent: 2 } as never,
    );
    assert.equal(summary.fee, 0);
    assert.equal(summary.platformFee, 500);
    assert.equal(summary.netPayout, 25_000);
  });

  // 2. Provider confidentiality / error sanitization
  await test('sanitizeBridgeErrorMessage masks upstream aggregator names, URLs, and raw HTTP codes', () => {
    const leaked = sanitizeBridgeErrorMessage(
      'SasPay rejected HTTP 422 at https://api.saspay.me/api/v1/payments/softpay for CinetPay/SebPay',
    );
    assert.ok(!/saspay|sebpay|cinetpay/i.test(leaked), `Leaked provider name: ${leaked}`);
    assert.ok(!/https?:\/\//i.test(leaked), `Leaked URL: ${leaked}`);
    assert.ok(!/HTTP\s*422/i.test(leaked), `Leaked HTTP code: ${leaked}`);
    assert.ok(/BRIDGE/i.test(leaked), `Missing BRIDGE branding: ${leaked}`);
  });

  // 3. Strict isLiveReady gate & URL/mode coherence
  await test('isLiveReady enforces live key prefix, webhook secret, and LIVE/TEST URL coherence', () => {
    const keysToRestore = [
      'BRIDGE_PAY_ENV',
      'BRIDGE_PAY_API_KEY',
      'BRIDGE_PAY_WEBHOOK_SECRET',
      'BRIDGE_PAY_API_URL',
      'SASPAY_ENV',
      'SASPAY_API_KEY',
      'SASPAY_SECRET_KEY',
      'SASPAY_WEBHOOK_SECRET',
      'SASPAY_API_URL',
    ] as const;
    const saved: Record<string, string | undefined> = {};
    for (const k of keysToRestore) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
    try {
      process.env.BRIDGE_PAY_ENV = 'LIVE';
      process.env.BRIDGE_PAY_API_KEY = 'sk_test_123456';
      process.env.BRIDGE_PAY_WEBHOOK_SECRET = 'whsec_abc';
      const cfgMismatch = getPaymentConfig();
      assert.equal(cfgMismatch.bridgePay.keyModeMismatch, true);
      assert.equal(cfgMismatch.bridgePay.isLiveReady, false);
      assert.ok(cfgMismatch.bridgePay.liveReadinessIssues.includes('KEY_MODE_MISMATCH'));

      process.env.BRIDGE_PAY_API_KEY = 'sk_live_123456';
      delete process.env.BRIDGE_PAY_WEBHOOK_SECRET;
      const cfgNoWebhook = getPaymentConfig();
      assert.equal(cfgNoWebhook.bridgePay.isLiveReady, false);
      assert.ok(cfgNoWebhook.bridgePay.liveReadinessIssues.includes('WEBHOOK_SECRET_MISSING'));

      process.env.BRIDGE_PAY_WEBHOOK_SECRET = 'whsec_valid_secret';
      process.env.BRIDGE_PAY_API_URL = 'https://sandbox-api.saspay.me/api/v1';
      const cfgSandboxUrlInLive = getPaymentConfig();
      assert.equal(cfgSandboxUrlInLive.bridgePay.urlModeMismatch, true);
      assert.equal(cfgSandboxUrlInLive.bridgePay.isLiveReady, false);
      assert.ok(cfgSandboxUrlInLive.bridgePay.liveReadinessIssues.includes('SANDBOX_URL_IN_LIVE'));

      delete process.env.BRIDGE_PAY_API_URL;
      process.env.BRIDGE_PAY_API_KEY = 'SK_LIVE_UPPER_CASE_CHECK';
      const cfgReady = getPaymentConfig();
      assert.equal(cfgReady.bridgePay.apiKeyMode, 'live');
      assert.equal(cfgReady.bridgePay.urlModeMismatch, false);
      assert.equal(cfgReady.bridgePay.isLiveReady, true);
      assert.equal(cfgReady.bridgePay.liveReadinessIssues.length, 0);
      assert.equal(cfgReady.bridgePay.env, 'LIVE');
    } finally {
      for (const k of keysToRestore) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
    }
  });

  // 4. Bridge Pay HMAC-SHA256 webhook verification & replay protection
  await test('Bridge Pay webhook verification accepts valid fresh signature and rejects invalid/expired', () => {
    const secret = 'whsec_unit_test_secret_12345';
    const rawBody = JSON.stringify({ event: 'transaction.success', reference: 'DEP-UNIT-1', amount: 5000 });
    const nowSec = Math.floor(Date.now() / 1000);
    const validSig = crypto
      .createHmac('sha256', secret)
      .update(`${nowSec}.${rawBody}`)
      .digest('hex');

    const okRes = verifyBridgePayWebhookPayload(
      rawBody,
      {
        'x-webhook-signature': validSig,
        'x-webhook-timestamp': String(nowSec),
        'x-webhook-event': 'transaction.success',
      },
      secret,
      nowSec,
    );
    assert.equal(okRes.valid, true);

    const badSigRes = verifyBridgePayWebhookPayload(
      rawBody,
      {
        'x-webhook-signature': 'deadbeef',
        'x-webhook-timestamp': String(nowSec),
      },
      secret,
      nowSec,
    );
    assert.equal(badSigRes.valid, false);

    const oldTs = String(nowSec - 600);
    const oldSig = crypto
      .createHmac('sha256', secret)
      .update(`${oldTs}.${rawBody}`)
      .digest('hex');
    const replayRes = verifyBridgePayWebhookPayload(
      rawBody,
      {
        'x-webhook-signature': oldSig,
        'x-webhook-timestamp': oldTs,
      },
      secret,
      nowSec,
    );
    assert.equal(replayRes.valid, false);
  });

  // 5. Fail-closed confirmation & payout settlement on unknown session
  await test('confirmCredit and confirmPayoutSettlement fail closed (404) for unknown sessions', () => {
    assert.throws(
      () => paymentService.confirmCredit('UNKNOWN_REF_999', 'uid_test'),
      (err: unknown) => err instanceof ProviderGatewayError && err.httpStatus === 404,
    );
    assert.throws(
      () => paymentService.confirmPayoutSettlement('UNKNOWN_PAYOUT_999', 'COMPLETED', 'uid_test'),
      (err: unknown) => err instanceof ProviderGatewayError && err.httpStatus === 404,
    );
  });

  // 6. CustomPaymentProvider fails closed (never returns fake COMPLETED)
  await test('CustomPaymentProvider always fails closed with 503', async () => {
    const custom = new CustomPaymentProvider();
    await assert.rejects(
      () =>
        custom.initiatePayment({
          reference: 'TEST-1',
          idempotencyKey: 'idem-1',
          amount: 5000,
          currency: 'XAF',
          method: 'MTN_MOMO',
          customerName: 'Test User',
          description: 'Test',
        }),
      (err: unknown) => err instanceof ProviderGatewayError && err.httpStatus === 503,
    );
  });

  // 7. Payment link validation (active, expired, disabled, SINGLE-use, FIXED overrides tampered price, FLEXIBLE min 100)
  await test('validatePaymentLinkForCheckout enforces status, expiry, usageType, and server-side price', () => {
    const futureIso = new Date(Date.now() + 86_400_000).toISOString();
    const pastIso = new Date(Date.now() - 86_400_000).toISOString();

    assert.equal(validatePaymentLinkForCheckout(null, 5000, 1).valid, false);
    assert.equal(
      validatePaymentLinkForCheckout({ status: 'DISABLED', amountMode: 'FIXED', amount: 5000 }, 5000, 1).valid,
      false,
    );

    assert.equal(
      validatePaymentLinkForCheckout({ status: 'ACTIVE', amountMode: 'FIXED', amount: 5000, expiresAt: pastIso }, 5000, 1)
        .valid,
      false,
    );

    assert.equal(
      validatePaymentLinkForCheckout(
        { status: 'ACTIVE', usageType: 'SINGLE', paymentsCount: 1, amountMode: 'FIXED', amount: 5000 },
        5000,
        1,
      ).valid,
      false,
    );

    const fixedCheck = validatePaymentLinkForCheckout(
      { status: 'ACTIVE', amountMode: 'FIXED', amount: 15000, currency: 'XAF', expiresAt: futureIso },
      100, // tampered browser amount ignored
      2,
    );
    assert.equal(fixedCheck.valid, true);
    assert.equal(fixedCheck.unitAmount, 15000);
    assert.equal(fixedCheck.totalAmount, 30000);

    assert.equal(
      validatePaymentLinkForCheckout({ status: 'ACTIVE', amountMode: 'FLEXIBLE', currency: 'XAF' }, 50, 1).valid,
      false,
    );
    const flexCheck = validatePaymentLinkForCheckout(
      { status: 'ACTIVE', amountMode: 'FLEXIBLE', currency: 'XAF' },
      2500,
      1,
    );
    assert.equal(flexCheck.valid, true);
    assert.equal(flexCheck.totalAmount, 2500);
  });

  // 8. Telegram link persistence across createLinkCode (no silent reset)
  await test('Telegram createLinkCode preserves any existing link without clearing it', async () => {
    const uid = `unit_test_uid_${Date.now()}`;
    const chatId = `chat_${Date.now()}`;
    const issued = telegramDirectoryStore.createLinkCode(uid, 'test@example.com', 'Test User');
    assert.ok(issued.code.startsWith('BRG-TG-'));
    const redeemed = telegramDirectoryStore.redeemLinkCode(issued.code, chatId, chatId, 'Bridge');
    assert.equal(redeemed.ok, true);
    const before = telegramDirectoryStore.getLinkByUid(uid);
    assert.ok(before, 'Link must exist after explicit redeem');

    // Requesting a new link code must NOT clear or alter the existing Telegram binding
    telegramDirectoryStore.createLinkCode(uid, 'test@example.com', 'Test User');
    const after = telegramDirectoryStore.getLinkByUid(uid);
    assert.equal(after?.chatId, before?.chatId);

    // Explicit unlink removes it cleanly
    assert.equal(await telegramDirectoryStore.unlinkByUidAsync(uid), true);
    assert.equal(telegramDirectoryStore.getLinkByUid(uid), null);
  });

  // 9. Centralized .env loader recovers empty PM2 vars, strips UTF-8 BOM, prevents empty-duplicate overwrite, and detects unclosed quotes
  await test('loadProjectEnv handles PM2 empty vars, BOM, invisible spaces, empty duplicates, and unclosed quotes', () => {
    const tmpFile = path.join(os.tmpdir(), `bridge-env-test-${Date.now()}.env`);
    const tmpUnclosed = path.join(os.tmpdir(), `bridge-env-unclosed-${Date.now()}.env`);
    try {
      fs.writeFileSync(
        tmpFile,
        [
          '\uFEFFBRIDGE_PAY_ENV=TEST',
          'BRIDGE_PAY_API_KEY\u00A0=sk_live_unit_placeholder',
          'BRIDGE_PAY_WEBHOOK_SECRET=whsec_unit_placeholder',
          '# Duplicate empty line below (like leftover .env.example template) must NOT wipe earlier value',
          'BRIDGE_PAY_API_KEY=',
          '',
        ].join('\n'),
        'utf8',
      );
      const mockEnv: NodeJS.ProcessEnv = {
        BRIDGE_PAY_ENV: 'LIVE', // external runtime value must be preserved
        BRIDGE_PAY_API_KEY: '', // empty cached PM2 value must be filled from .env
      };
      const diag = loadProjectEnv({ envFilePath: tmpFile, targetEnv: mockEnv, force: true });
      assert.equal(diag.envFileFound, true);
      assert.equal(diag.parseError, false);
      assert.equal(diag.unparsedLinesDetected, false);
      assert.equal(diag.duplicateEmptyOverwritePrevented, true);
      assert.equal(diag.filledEmptyKeysCount, 1);
      assert.equal(mockEnv.BRIDGE_PAY_ENV, 'LIVE');
      assert.equal(mockEnv.BRIDGE_PAY_API_KEY, 'sk_live_unit_placeholder');
      assert.equal(mockEnv.BRIDGE_PAY_WEBHOOK_SECRET, 'whsec_unit_placeholder');

      // Unclosed quote spanning to a later closing quote swallows variables in between and must set unparsedLinesDetected = true
      fs.writeFileSync(
        tmpUnclosed,
        [
          'FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----',
          'BRIDGE_PAY_API_KEY=sk_live_swallowed',
          'BRIDGE_PAY_WEBHOOK_SECRET=whsec_swallowed"',
        ].join('\n'),
        'utf8',
      );
      const mockEnv2: NodeJS.ProcessEnv = {};
      const diagUnclosed = loadProjectEnv({ envFilePath: tmpUnclosed, targetEnv: mockEnv2, force: true });
      assert.equal(diagUnclosed.unparsedLinesDetected, true);
    } finally {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
      if (fs.existsSync(tmpUnclosed)) fs.unlinkSync(tmpUnclosed);
    }
  });

  // 10. Alias precedence, curly quote sanitization, and TEST vs LIVE mode detection
  await test('payment config honors primary > alias precedence, curly quotes, and TEST/LIVE modes', () => {
    const keys = [
      'BRIDGE_PAY_ENV',
      'BRIDGE_PAY_API_KEY',
      'BRIDGE_PAY_SECRET_KEY',
      'BRIDGE_PAY_WEBHOOK_SECRET',
      'BRIDGE_PAY_API_URL',
      'SASPAY_ENV',
      'SASPAY_API_KEY',
      'SASPAY_SECRET_KEY',
      'SASPAY_WEBHOOK_SECRET',
      'SASPAY_API_URL',
    ] as const;
    const saved: Record<string, string | undefined> = {};
    for (const k of keys) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
    try {
      // Alias fallback works when primary vars are absent (including iOS curly quotes)
      process.env.SASPAY_ENV = 'LIVE';
      process.env.SASPAY_API_KEY = '“sk_live_alias_test_value”';
      process.env.SASPAY_WEBHOOK_SECRET = 'whsec_alias_secret';
      const aliasCfg = getPaymentConfig().bridgePay;
      assert.equal(aliasCfg.env, 'LIVE');
      assert.equal(aliasCfg.apiKeyMode, 'live');
      assert.equal(aliasCfg.isLiveReady, true);
      assert.equal(aliasCfg.envPresence.aliasFallbackActive.apiKey, true);
      assert.equal(aliasCfg.envPresence.aliasFallbackActive.webhookSecret, true);

      // Primary BRIDGE_PAY_* strictly overrides aliases
      process.env.BRIDGE_PAY_ENV = 'TEST';
      process.env.BRIDGE_PAY_API_KEY = 'sk_test_primary_key';
      process.env.BRIDGE_PAY_WEBHOOK_SECRET = 'whsec_primary_secret';
      const testCfg = getPaymentConfig().bridgePay;
      assert.equal(testCfg.env, 'TEST');
      assert.equal(testCfg.apiKeyMode, 'test');
      assert.equal(testCfg.isConfigured, true);
      assert.equal(testCfg.isLiveReady, false);
      assert.equal(testCfg.envPresence.aliasFallbackActive.apiKey, false);
      assert.equal(testCfg.envPresence.aliasFallbackActive.webhookSecret, false);
      assert.ok(testCfg.liveReadinessIssues.includes('ENV_NOT_LIVE'));

      // Missing credentials strictly report MISSING and liveReady: false
      for (const k of keys) delete process.env[k];
      process.env.BRIDGE_PAY_ENV = 'LIVE';
      const missingCfg = getPaymentConfig().bridgePay;
      assert.equal(missingCfg.isLiveReady, false);
      assert.equal(missingCfg.envPresence.BRIDGE_PAY_API_KEY, 'MISSING');
      assert.equal(missingCfg.envPresence.BRIDGE_PAY_WEBHOOK_SECRET, 'MISSING');
      assert.ok(missingCfg.liveReadinessIssues.includes('API_KEY_MISSING'));
      assert.ok(missingCfg.liveReadinessIssues.includes('WEBHOOK_SECRET_MISSING'));
    } finally {
      for (const k of keys) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
    }
  });

  // 11. VPS secrets CLI writer preserves other vars, removes empty duplicates, sets chmod 0600, and loads cleanly via loadProjectEnv
  await test('upsertEnvSecretsFile writes secrets atomically (0600), removes duplicates, and loads via loadProjectEnv', async () => {
    const { upsertEnvSecretsFile } = (await import('./configure-vps-secrets.mjs')) as {
      upsertEnvSecretsFile: (
        envPath: string,
        updates: Record<string, string>,
      ) => { envFilePath: string; updatedKeys: string[] };
    };
    const tmpEnv = path.join(os.tmpdir(), `bridge-vps-secrets-${Date.now()}.env`);
    try {
      fs.writeFileSync(
        tmpEnv,
        [
          'NODE_ENV=production',
          'APP_URL=https://bridge-paye.com',
          'BRIDGE_PAY_ENV=LIVE',
          'BRIDGE_PAY_API_KEY=',
          'BRIDGE_PAY_WEBHOOK_SECRET=',
          'FIREBASE_PROJECT_ID=dynamic-sweep-mwpgt',
          'BRIDGE_PAY_API_KEY=',
        ].join('\n'),
        'utf8',
      );
      const res = upsertEnvSecretsFile(tmpEnv, {
        BRIDGE_PAY_API_KEY: 'Bearer sk_live_cli_unit_placeholder',
        BRIDGE_PAY_WEBHOOK_SECRET: '“whsec_cli_unit_placeholder”',
      });
      assert.deepEqual(res.updatedKeys.sort(), ['BRIDGE_PAY_API_KEY', 'BRIDGE_PAY_WEBHOOK_SECRET']);

      const mode = fs.statSync(tmpEnv).mode & 0o777;
      assert.equal(mode, 0o600);

      const isolatedEnv: NodeJS.ProcessEnv = { BRIDGE_PAY_API_KEY: '' };
      const diag = loadProjectEnv({ envFilePath: tmpEnv, targetEnv: isolatedEnv, force: true });
      assert.equal(diag.envFileFound, true);
      assert.equal(diag.parseError, false);
      assert.equal(diag.unparsedLinesDetected, false);
      assert.equal(isolatedEnv.APP_URL, 'https://bridge-paye.com');
      assert.equal(isolatedEnv.FIREBASE_PROJECT_ID, 'dynamic-sweep-mwpgt');
      assert.equal(isolatedEnv.BRIDGE_PAY_ENV, 'LIVE');
      assert.equal(isolatedEnv.BRIDGE_PAY_API_KEY, 'sk_live_cli_unit_placeholder');
      assert.equal(isolatedEnv.BRIDGE_PAY_WEBHOOK_SECRET, 'whsec_cli_unit_placeholder');
    } finally {
      if (fs.existsSync(tmpEnv)) fs.unlinkSync(tmpEnv);
    }
  });

  console.log(`\nALL ${passed} TESTS PASSED`);
}

main().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
