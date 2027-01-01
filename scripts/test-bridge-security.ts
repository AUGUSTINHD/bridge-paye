import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  getEnvFileVarPresence,
  getProcessEnvVarPresence,
  isEffectivelyEmptyEnvValue,
  loadProjectEnv,
  syncProjectEnvIfChanged,
} from '../server/config/loadEnv.ts';
import { getPaymentConfig } from '../server/config/payment.ts';
import { getFirebaseAdminStatus } from '../server/config/firebaseAdmin.ts';
import {
  ProviderGatewayError,
  sanitizeBridgeErrorMessage,
} from '../server/services/payments/PaymentProviderInterface.ts';
import {
  extractSafeErrorMessage,
  verifyBridgePayWebhookPayload,
} from '../server/services/payments/BridgePayProvider.ts';
import { CustomPaymentProvider } from '../server/services/payments/CustomPaymentProvider.ts';
import { paymentService } from '../server/services/payments/PaymentService.ts';
import { validatePaymentLinkForCheckout } from '../server/routes/api.ts';
import { telegramDirectoryStore } from '../server/services/telegram/TelegramDirectoryStore.ts';
import {
  calculateAdminWithdrawalSummary,
  calculateEffectiveDepositSummary,
  calculateEffectiveWithdrawalSummary,
} from '../src/lib/p2p.ts';
import {
  DEFAULT_WITHDRAWAL_COMMISSION_PERCENT,
  MIN_DEPOSIT_AMOUNT_FCFA,
  MIN_WITHDRAWAL_AMOUNT_FCFA,
  calculateDepositBreakdown,
  calculateWithdrawalBreakdown,
  validateMinimumFcfaAmount,
} from '../src/lib/fees.ts';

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

  await test('Withdrawal commission applies configured global rate and computes net payout accurately', () => {
    const summary = calculateEffectiveWithdrawalSummary(
      25_000,
      null,
      { withdrawalCommissionEnabled: true, globalWithdrawalFeePercent: 2 } as never,
    );
    assert.equal(summary.fee, 500);
    assert.equal(summary.bridgeCommission, 500);
    assert.equal(summary.platformFee, 500);
    assert.equal(summary.netPayout, 24_500);
    assert.equal(summary.totalDebit, 25_000);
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

      // Unclosed quote spanning to a later closing quote must set unparsedLinesDetected = true
      // AND recover valid single-line BRIDGE_PAY_* declarations without losing them
      fs.writeFileSync(
        tmpUnclosed,
        [
          'FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----',
          'BRIDGE_PAY_API_KEY=sk_live_recovered_key',
          'BRIDGE_PAY_WEBHOOK_SECRET=whsec_recovered_secret',
          'END_LINE=closing_quote"',
        ].join('\n'),
        'utf8',
      );
      const mockEnv2: NodeJS.ProcessEnv = {
        BRIDGE_PAY_API_KEY: '""', // Empty quoted string in PM2 cache must NOT block .env recovery
        BRIDGE_PAY_WEBHOOK_SECRET: '\u200B', // Invisible char only must NOT block .env recovery
      };
      const diagUnclosed = loadProjectEnv({ envFilePath: tmpUnclosed, targetEnv: mockEnv2, force: true });
      assert.equal(diagUnclosed.unparsedLinesDetected, true);
      assert.ok(diagUnclosed.recoveredUnparsedKeysCount >= 2);
      assert.equal(mockEnv2.BRIDGE_PAY_API_KEY, 'sk_live_recovered_key');
      assert.equal(mockEnv2.BRIDGE_PAY_WEBHOOK_SECRET, 'whsec_recovered_secret');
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

  // 11. VPS secrets CLI writer preserves other vars, removes empty duplicates, handles ANSI/special chars, sets chmod 0600, and verifies via dotenv
  await test('upsertEnvSecretsFile writes secrets atomically (0600), removes duplicates, preserves special chars, and verifies via dotenv', async () => {
    const { upsertEnvSecretsFile } = (await import('./configure-vps-secrets.mjs')) as {
      upsertEnvSecretsFile: (
        envPath: string,
        updates: Record<string, string>,
      ) => {
        envFilePath: string;
        updatedKeys: string[];
        verification: { envFileExists: boolean; readable: boolean; status: Record<string, string> };
      };
    };
    const tmpEnv = path.join(os.tmpdir(), `bridge-vps-secrets-${Date.now()}.env`);
    try {
      fs.writeFileSync(
        tmpEnv,
        [
          'NODE_ENV=production',
          'APP_URL=https://bridge-paye.com',
          'BRIDGE_PAY_ENV=LIVE',
          '\u200BBRIDGE_PAY_API_KEY=',
          'FIREBASE_PROJECT_ID=dynamic-sweep-mwpgt',
          'BRIDGE_PAY_API_KEY=',
          '# Unclosed quote lower down must not break newly inserted BRIDGE_PAY_WEBHOOK_SECRET above it',
          'BROKEN_NOTE="unterminated',
        ].join('\n'),
        'utf8',
      );
      const res = upsertEnvSecretsFile(tmpEnv, {
        BRIDGE_PAY_API_KEY: '\x1b[200~BRIDGE_PAY_API_KEY=Bearer sk_live_cli_unit_placeholder\x1b[201~',
        BRIDGE_PAY_WEBHOOK_SECRET: 'BRIDGE_PAY_WEBHOOK_SECRET=whsec_cli#unit$val\\nLiteral',
      });
      assert.deepEqual(res.updatedKeys.sort(), ['BRIDGE_PAY_API_KEY', 'BRIDGE_PAY_WEBHOOK_SECRET']);
      assert.equal(res.verification.status.BRIDGE_PAY_API_KEY, 'PRESENT');
      assert.equal(res.verification.status.BRIDGE_PAY_WEBHOOK_SECRET, 'PRESENT');

      const mode = fs.statSync(tmpEnv).mode & 0o777;
      assert.equal(mode, 0o600);

      const isolatedEnv: NodeJS.ProcessEnv = {
        BRIDGE_PAY_API_KEY: '""',
        BRIDGE_ENV_FILE: tmpEnv,
      };
      const diag = loadProjectEnv({ targetEnv: isolatedEnv, force: true });
      assert.equal(diag.envFileFound, true);
      assert.equal(diag.envFileReadable, true);
      assert.equal(diag.envFilePermissionError, false);
      assert.equal(diag.parseError, false);
      assert.equal(isolatedEnv.APP_URL, 'https://bridge-paye.com');
      assert.equal(isolatedEnv.FIREBASE_PROJECT_ID, 'dynamic-sweep-mwpgt');
      assert.equal(isolatedEnv.BRIDGE_PAY_ENV, 'LIVE');
      assert.equal(isolatedEnv.BRIDGE_PAY_API_KEY, 'sk_live_cli_unit_placeholder');
      assert.equal(isolatedEnv.BRIDGE_PAY_WEBHOOK_SECRET, 'whsec_cli#unit$val\\nLiteral');
    } finally {
      if (fs.existsSync(tmpEnv)) fs.unlinkSync(tmpEnv);
    }
  });

  // 12. PM2 ecosystem.config.cjs runs Node directly (no npx orphan wrapper), sets BRIDGE_ENV_FILE, and stores zero secrets
  await test('ecosystem.config.cjs uses direct node --import tsx, defines BRIDGE_ENV_FILE, and stores zero secrets', async () => {
    const ecosystemMod = (await import('../ecosystem.config.cjs')) as {
      default?: {
        apps?: Array<{
          name?: string;
          cwd?: string;
          script?: string;
          interpreter?: string;
          interpreter_args?: string;
          env?: Record<string, unknown>;
        }>;
      };
      apps?: Array<{
        name?: string;
        cwd?: string;
        script?: string;
        interpreter?: string;
        interpreter_args?: string;
        env?: Record<string, unknown>;
      }>;
    };
    const apps = ecosystemMod.default?.apps || ecosystemMod.apps || [];
    assert.ok(apps.length >= 1, 'Expected at least one PM2 app in ecosystem.config.cjs');
    const app = apps[0];
    assert.equal(app.name, 'bridge');
    assert.notEqual(app.script, 'npx', 'PM2 must not wrap server.ts in npx (prevents orphan grandchild PIDs on port 3000)');
    assert.equal(app.interpreter, 'node');
    assert.equal(app.interpreter_args, '--import tsx');
    assert.equal(app.env?.NODE_ENV, 'production');
    assert.equal(path.basename(String(app.env?.BRIDGE_ENV_FILE || '')), '.env');
    assert.equal('BRIDGE_PAY_API_KEY' in (app.env || {}), false);
    assert.equal('BRIDGE_PAY_WEBHOOK_SECRET' in (app.env || {}), false);
  });

  // 13. End-to-end reproduction of VPS discrepancy (bare CR line endings, prefix-only PM2 noise,
  //     and live reload after configure-vps-secrets.mjs writes secrets to .env with chmod 600)
  await test('reproduces and fixes .env write vs server read discrepancy (CR endings, PM2 noise, and live reload)', async () => {
    const { upsertEnvSecretsFile } = (await import('./configure-vps-secrets.mjs')) as {
      upsertEnvSecretsFile: (
        envPath: string,
        updates: Record<string, string>,
      ) => {
        envFilePath: string;
        updatedKeys: string[];
        verification: { envFileExists: boolean; readable: boolean; status: Record<string, string> };
      };
    };

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-vps-repro-'));
    const tmpEnv = path.join(tmpDir, '.env');

    const keysToRestore = [
      'BRIDGE_ENV_FILE',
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
    for (const k of keysToRestore) {
      saved[k] = process.env[k];
      delete process.env[k];
    }

    try {
      // Phase A: Simulate VPS .env containing bare CR (\r) line endings and only BRIDGE_PAY_ENV=LIVE (missing secrets)
      fs.writeFileSync(
        tmpEnv,
        'NODE_ENV=production\rAPP_URL=https://bridge-paye.com\rBRIDGE_PAY_ENV=LIVE\r',
        'utf8',
      );
      process.env.BRIDGE_ENV_FILE = tmpEnv;
      // Also simulate PM2 stale prefix-only noise that previously blocked .env loading
      process.env.BRIDGE_PAY_API_KEY = 'Bearer ';
      process.env.BRIDGE_PAY_WEBHOOK_SECRET = '""';

      const bootDiag = loadProjectEnv({ force: true });
      assert.equal(bootDiag.envFileFound, true);
      assert.equal(bootDiag.envFileReadable, true);
      assert.equal(bootDiag.parseError, false);
      assert.equal(getEnvFileVarPresence('BRIDGE_PAY_ENV'), 'PRESENT');
      assert.equal(getProcessEnvVarPresence('BRIDGE_PAY_API_KEY'), 'MISSING');
      assert.equal(getProcessEnvVarPresence('BRIDGE_PAY_WEBHOOK_SECRET'), 'MISSING');

      const beforeCfg = getPaymentConfig().bridgePay;
      assert.equal(beforeCfg.env, 'LIVE');
      assert.equal(beforeCfg.isLiveReady, false);
      assert.ok(beforeCfg.liveReadinessIssues.includes('API_KEY_MISSING'));
      assert.ok(beforeCfg.liveReadinessIssues.includes('WEBHOOK_SECRET_MISSING'));

      // Phase B: Run configure-vps-secrets.mjs writer with fake placeholder credentials (chmod 600)
      const writeRes = upsertEnvSecretsFile(tmpEnv, {
        BRIDGE_PAY_API_KEY: 'sk_live_fake_repro_placeholder_only',
        BRIDGE_PAY_WEBHOOK_SECRET: 'whsec_fake_repro_placeholder_only',
      });
      assert.equal(writeRes.verification.status.BRIDGE_PAY_API_KEY, 'PRESENT');
      assert.equal(writeRes.verification.status.BRIDGE_PAY_WEBHOOK_SECRET, 'PRESENT');
      assert.equal(fs.statSync(tmpEnv).mode & 0o777, 0o600);

      // Phase C: Server checks disk via syncProjectEnvIfChanged(true) (exact /api/providers/status path)
      const reloaded = syncProjectEnvIfChanged(true);
      assert.equal(reloaded, true);
      assert.equal(getEnvFileVarPresence('BRIDGE_PAY_API_KEY'), 'PRESENT');
      assert.equal(getEnvFileVarPresence('BRIDGE_PAY_WEBHOOK_SECRET'), 'PRESENT');
      assert.equal(getProcessEnvVarPresence('BRIDGE_PAY_API_KEY'), 'PRESENT');
      assert.equal(getProcessEnvVarPresence('BRIDGE_PAY_WEBHOOK_SECRET'), 'PRESENT');

      const afterCfg = getPaymentConfig().bridgePay;
      assert.equal(afterCfg.env, 'LIVE');
      assert.equal(afterCfg.apiKeyMode, 'live');
      assert.equal(afterCfg.isWebhookSecretConfigured, true);
      assert.equal(afterCfg.isLiveReady, true);
      assert.equal(afterCfg.liveReadinessIssues.length, 0);
    } finally {
      for (const k of keysToRestore) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
      loadProjectEnv({ force: true });
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  // 14. SasPay DRF error.detail / non_field_errors / data.detail extraction & secret scrubbing
  await test('extractSafeErrorMessage extracts SasPay nested error.detail, non_field_errors, data.detail, and scrubs secrets', () => {
    assert.equal(
      extractSafeErrorMessage('{"success":false,"error":{"detail":"Clé API invalide."},"code":401}'),
      'Clé API invalide.',
    );
    assert.equal(
      extractSafeErrorMessage(
        '{"success":false,"error":{"detail":"Informations d\'authentification non fournies."},"code":401}',
      ),
      "Informations d'authentification non fournies.",
    );
    assert.equal(
      extractSafeErrorMessage('{"success":false,"error":{"non_field_errors":["IP non autorisée"]},"code":403}'),
      'IP non autorisée',
    );
    assert.equal(
      extractSafeErrorMessage('{"non_field_errors":["Montant hors limites"]}'),
      'Montant hors limites',
    );
    assert.equal(
      extractSafeErrorMessage('{"success":false,"data":{"detail":["Compte marchand suspendu"]}}'),
      'Compte marchand suspendu',
    );
    const scrubbed = extractSafeErrorMessage(
      '{"error":{"detail":"Invalid token Bearer sk_live_secretvalue123456 and whsec_abc123456789"}}',
    );
    assert.ok(!scrubbed.includes('sk_live_secretvalue123456'), `Leaked key: ${scrubbed}`);
    assert.ok(!scrubbed.includes('whsec_abc123456789'), `Leaked webhook secret: ${scrubbed}`);
    assert.equal(extractSafeErrorMessage('<html><body>502 Bad Gateway</body></html>'), '');
  });

  // 15. API key character integrity detection (catches mobile/SSH copy-paste whitespace or non-ASCII corruption)
  await test('payment config flags apiKeyFormatValid=false and API_KEY_INVALID_CHARS for corrupted keys', () => {
    const keys = [
      'BRIDGE_PAY_ENV',
      'BRIDGE_PAY_API_KEY',
      'BRIDGE_PAY_WEBHOOK_SECRET',
      'BRIDGE_PAY_API_URL',
    ] as const;
    const saved: Record<string, string | undefined> = {};
    for (const k of keys) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
    try {
      process.env.BRIDGE_PAY_ENV = 'LIVE';
      process.env.BRIDGE_PAY_WEBHOOK_SECRET = 'whsec_valid_placeholder';
      process.env.BRIDGE_PAY_API_KEY = 'sk_live_with internal space';
      const spaceCfg = getPaymentConfig().bridgePay;
      assert.equal(spaceCfg.apiKeyFormatValid, false);
      assert.equal(spaceCfg.apiKeyHasWhitespace, true);
      assert.equal(spaceCfg.isLiveReady, false);
      assert.ok(spaceCfg.liveReadinessIssues.includes('API_KEY_INVALID_CHARS'));

      process.env.BRIDGE_PAY_API_KEY = 'sk_live_with_non_ascii_é';
      const nonAsciiCfg = getPaymentConfig().bridgePay;
      assert.equal(nonAsciiCfg.apiKeyFormatValid, false);
      assert.equal(nonAsciiCfg.apiKeyHasNonAscii, true);
      assert.equal(nonAsciiCfg.isLiveReady, false);
      assert.ok(nonAsciiCfg.liveReadinessIssues.includes('API_KEY_INVALID_CHARS'));

      process.env.BRIDGE_PAY_API_KEY = 'sk_live_clean_ascii_key_12345';
      const cleanCfg = getPaymentConfig().bridgePay;
      assert.equal(cleanCfg.apiKeyFormatValid, true);
      assert.equal(cleanCfg.apiKeyHasWhitespace, false);
      assert.equal(cleanCfg.apiKeyHasNonAscii, false);
      assert.equal(cleanCfg.isLiveReady, true);
    } finally {
      for (const k of keys) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
    }
  });

  // 16. Atomic loadProjectEnv({ force: true }) preserves loaded process.env keys if a subsequent reload finds no readable .env
  await test('atomic loadProjectEnv preserves loaded BRIDGE_PAY_API_KEY when a subsequent reload hits a missing/unreadable file', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-atomic-env-'));
    const tmpEnv = path.join(tmpDir, '.env');
    const keysToRestore = ['BRIDGE_ENV_FILE', 'BRIDGE_PAY_ENV', 'BRIDGE_PAY_API_KEY', 'BRIDGE_PAY_WEBHOOK_SECRET'] as const;
    const saved: Record<string, string | undefined> = {};
    for (const k of keysToRestore) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
    try {
      fs.writeFileSync(
        tmpEnv,
        ['BRIDGE_PAY_ENV=LIVE', 'BRIDGE_PAY_API_KEY=sk_live_atomic_placeholder', 'BRIDGE_PAY_WEBHOOK_SECRET=whsec_atomic'].join('\n'),
        'utf8',
      );
      process.env.BRIDGE_ENV_FILE = tmpEnv;
      const firstDiag = loadProjectEnv({ force: true });
      assert.equal(firstDiag.envFileFound, true);
      assert.equal(process.env.BRIDGE_PAY_API_KEY, 'sk_live_atomic_placeholder');

      // Remove the file to simulate a transient unlink/recreate window during a forced reload
      fs.unlinkSync(tmpEnv);
      const secondDiag = loadProjectEnv({ envFilePath: tmpEnv, force: true });
      assert.equal(secondDiag.envFileFound, false);

      // Even a forced reload on process.env with no readable file must NOT wipe previously loaded keys
      const thirdDiag = loadProjectEnv({ force: true });
      assert.equal(thirdDiag.loadedFilesCount >= 0, true);
      assert.equal(process.env.BRIDGE_PAY_API_KEY, 'sk_live_atomic_placeholder');
      assert.equal(process.env.BRIDGE_PAY_WEBHOOK_SECRET, 'whsec_atomic');
    } finally {
      for (const k of keysToRestore) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
      loadProjectEnv({ force: true });
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  // 17. Firebase Admin diagnostic exposes strictly PRESENT/MISSING envPresence without leaking secret values
  await test('getFirebaseAdminStatus reports strictly PRESENT/MISSING envPresence without secret exposure', () => {
    const fbStatus = getFirebaseAdminStatus();
    assert.ok(fbStatus.envPresence, 'Expected envPresence on FirebaseAdminStatus');
    const expectedKeys = [
      'FIREBASE_SERVICE_ACCOUNT_BASE64',
      'FIREBASE_CLIENT_EMAIL',
      'FIREBASE_PRIVATE_KEY',
      'FIREBASE_SERVICE_ACCOUNT_JSON',
      'GOOGLE_APPLICATION_CREDENTIALS',
    ] as const;
    for (const k of expectedKeys) {
      const val = fbStatus.envPresence[k];
      assert.ok(val === 'PRESENT' || val === 'MISSING', `Unexpected envPresence value for ${k}: ${String(val)}`);
    }
  });

  // 18. Explicit BRIDGE_ENV_FILE must never leak/merge another .env from process.cwd(),
  //     and isEffectivelyEmptyEnvValue must treat bare auth prefixes ('Bearer ', 'Authorization: Bearer ') as empty
  await test('explicit BRIDGE_ENV_FILE isolates from other .env files and bare Bearer/Authorization prefixes are empty', () => {
    assert.equal(isEffectivelyEmptyEnvValue('Bearer '), true);
    assert.equal(isEffectivelyEmptyEnvValue('Authorization: Bearer '), true);
    assert.equal(isEffectivelyEmptyEnvValue('X-API-Key: '), true);
    assert.equal(isEffectivelyEmptyEnvValue('"Bearer "'), true);
    assert.equal(isEffectivelyEmptyEnvValue('Bearer sk_live_real_token_value'), false);
    assert.equal(isEffectivelyEmptyEnvValue('sk_live_real_token_value'), false);

    const tmpCwdDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-cwd-env-'));
    const tmpIsolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-iso-env-'));
    const cwdEnv = path.join(tmpCwdDir, '.env');
    const isoEnv = path.join(tmpIsolatedDir, '.env');
    const prevCwd = process.cwd();
    const keysToRestore = ['BRIDGE_ENV_FILE', 'BRIDGE_PAY_ENV', 'BRIDGE_PAY_API_KEY', 'BRIDGE_PAY_WEBHOOK_SECRET'] as const;
    const saved: Record<string, string | undefined> = {};
    for (const k of keysToRestore) {
      saved[k] = process.env[k];
      delete process.env[k];
    }

    try {
      // Simulate a VPS project directory containing a populated .env
      fs.writeFileSync(
        cwdEnv,
        ['BRIDGE_PAY_ENV=LIVE', 'BRIDGE_PAY_API_KEY=sk_live_vps_should_not_leak', 'BRIDGE_PAY_WEBHOOK_SECRET=whsec_vps'].join('\n'),
        'utf8',
      );
      // Isolated BRIDGE_ENV_FILE intentionally omits BRIDGE_PAY_API_KEY
      fs.writeFileSync(isoEnv, 'BRIDGE_PAY_ENV=LIVE\n', 'utf8');

      process.chdir(tmpCwdDir);
      process.env.BRIDGE_ENV_FILE = isoEnv;
      process.env.BRIDGE_PAY_API_KEY = 'Bearer ';
      process.env.BRIDGE_PAY_WEBHOOK_SECRET = '""';

      const diag = loadProjectEnv({ force: true });
      assert.equal(diag.loadedFilesCount, 1);
      assert.equal(getProcessEnvVarPresence('BRIDGE_PAY_API_KEY'), 'MISSING');
      assert.equal(getProcessEnvVarPresence('BRIDGE_PAY_WEBHOOK_SECRET'), 'MISSING');
    } finally {
      process.chdir(prevCwd);
      for (const k of keysToRestore) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
      loadProjectEnv({ force: true });
      fs.rmSync(tmpCwdDir, { recursive: true, force: true });
      fs.rmSync(tmpIsolatedDir, { recursive: true, force: true });
    }
  });

  // 19. Strict 500 FCFA minimum enforcement for both deposits and withdrawals
  await test('validateMinimumFcfaAmount strictly blocks < 500 FCFA and accepts >= 500 FCFA', () => {
    assert.equal(MIN_DEPOSIT_AMOUNT_FCFA, 500);
    assert.equal(MIN_WITHDRAWAL_AMOUNT_FCFA, 500);

    assert.equal(validateMinimumFcfaAmount(0, 'XAF', 'DEPOSIT', null).valid, false);
    assert.equal(validateMinimumFcfaAmount(200, 'XAF', 'DEPOSIT', null).valid, false);
    assert.equal(validateMinimumFcfaAmount(499, 'XAF', 'DEPOSIT', null).valid, false);
    assert.equal(validateMinimumFcfaAmount(500, 'XAF', 'DEPOSIT', null).valid, true);
    assert.equal(validateMinimumFcfaAmount(10_000, 'XOF', 'DEPOSIT', null).valid, true);

    assert.equal(validateMinimumFcfaAmount(200, 'XAF', 'WITHDRAWAL', null).valid, false);
    assert.equal(validateMinimumFcfaAmount(499, 'XAF', 'WITHDRAWAL', null).valid, false);
    assert.equal(validateMinimumFcfaAmount(500, 'XAF', 'WITHDRAWAL', null).valid, true);

    // Lower configured values must never bypass the 500 FCFA floor
    assert.equal(
      validateMinimumFcfaAmount(300, 'XAF', 'DEPOSIT', { minDepositAmount: 100 }).valid,
      false,
    );
    // Higher admin-configured minimum is respected
    assert.equal(
      validateMinimumFcfaAmount(750, 'XAF', 'WITHDRAWAL', { minWithdrawalAmount: 1000 }).valid,
      false,
    );
    assert.equal(
      validateMinimumFcfaAmount(1000, 'XAF', 'WITHDRAWAL', { minWithdrawalAmount: 1000 }).valid,
      true,
    );
  });

  // 20. Default 7% BRIDGE withdrawal commission, global rate customization, and global disable
  await test('BRIDGE withdrawal commission defaults to 7% (10 000 -> 700 / 9 300), supports custom global rate and disable', () => {
    assert.equal(DEFAULT_WITHDRAWAL_COMMISSION_PERCENT, 7);

    const def = calculateWithdrawalBreakdown(10_000, null, null);
    assert.equal(def.commissionEnabled, true);
    assert.equal(def.feePercent, 7);
    assert.equal(def.fee, 700);
    assert.equal(def.netPayout, 9_300);
    assert.equal(def.totalDebit, 10_000);
    assert.equal(def.source, 'GLOBAL');

    // Legacy pre-upgrade settings (1.5% without withdrawalCommissionEnabled) automatically use 7% default
    const legacy = calculateWithdrawalBreakdown(10_000, null, { globalWithdrawalFeePercent: 1.5 });
    assert.equal(legacy.feePercent, 7);
    assert.equal(legacy.fee, 700);
    assert.equal(legacy.netPayout, 9_300);

    // Admin custom global rate (5%)
    const customGlobal = calculateWithdrawalBreakdown(10_000, null, {
      withdrawalCommissionEnabled: true,
      globalWithdrawalFeePercent: 5,
    });
    assert.equal(customGlobal.feePercent, 5);
    assert.equal(customGlobal.fee, 500);
    assert.equal(customGlobal.netPayout, 9_500);

    // Admin disables global withdrawal commission
    const disabled = calculateWithdrawalBreakdown(10_000, null, {
      withdrawalCommissionEnabled: false,
      globalWithdrawalFeePercent: 7,
    });
    assert.equal(disabled.commissionEnabled, false);
    assert.equal(disabled.feePercent, 0);
    assert.equal(disabled.fee, 0);
    assert.equal(disabled.netPayout, 10_000);
    assert.equal(disabled.source, 'DISABLED');
  });

  // 21. Per-user withdrawal commission priority, isolation, and exemption
  await test('Per-user withdrawal commission overrides global rate without affecting other users and supports 0% exemption', () => {
    const globalSettings = { withdrawalCommissionEnabled: true, globalWithdrawalFeePercent: 7 };

    const vipUser = calculateWithdrawalBreakdown(
      10_000,
      { customWithdrawalCommissionEnabled: true, customWithdrawalFeePercent: 3 },
      globalSettings,
    );
    assert.equal(vipUser.feePercent, 3);
    assert.equal(vipUser.fee, 300);
    assert.equal(vipUser.netPayout, 9_700);
    assert.equal(vipUser.source, 'USER_CUSTOM');

    const exemptUser = calculateWithdrawalBreakdown(
      10_000,
      { customWithdrawalCommissionEnabled: false, customWithdrawalFeePercent: 7 },
      globalSettings,
    );
    assert.equal(exemptUser.commissionEnabled, false);
    assert.equal(exemptUser.fee, 0);
    assert.equal(exemptUser.netPayout, 10_000);
    assert.equal(exemptUser.source, 'USER_DISABLED');

    // Standard user remains strictly at global 7%
    const regularUser = calculateWithdrawalBreakdown(10_000, {}, globalSettings);
    assert.equal(regularUser.feePercent, 7);
    assert.equal(regularUser.fee, 700);
    assert.equal(regularUser.netPayout, 9_300);
  });

  // 22. Deposit fees: disabled default, global %/FIXED, per-method, per-user override, and aggregator separation
  await test('Deposit fee engine supports disabled default, global %/FIXED, per-method, per-user priority, and separates providerFee', () => {
    // Disabled by default -> 0 BRIDGE fee, aggregator fee tracked separately without double deduction
    const defDep = calculateDepositBreakdown(10_000, 'MTN_MOMO', null, {
      depositFeeEnabled: false,
      depositProviderFeePercent: 5,
    });
    assert.equal(defDep.feeEnabled, false);
    assert.equal(defDep.bridgeFee, 0);
    assert.equal(defDep.providerFee, 500);
    assert.equal(defDep.netAfterFee, 10_000);
    assert.equal(defDep.netCreditedToWallet, 10_000);

    // Global % BRIDGE deposit fee (2%) + separate aggregator fee (5%) -> only BRIDGE fee (200) deducted
    const globalPct = calculateDepositBreakdown(10_000, 'MTN_MOMO', null, {
      depositFeeEnabled: true,
      depositFeeMode: 'PERCENT',
      globalDepositFeePercent: 2,
      depositProviderFeePercent: 5,
    });
    assert.equal(globalPct.bridgeFee, 200);
    assert.equal(globalPct.providerFee, 500);
    assert.equal(globalPct.netAfterFee, 9_800);
    assert.equal(globalPct.source, 'GLOBAL');

    // Global FIXED BRIDGE deposit fee (300 FCFA) + debt deduction (1 000 FCFA)
    const globalFixed = calculateDepositBreakdown(
      10_000,
      'ORANGE_MONEY',
      null,
      {
        depositFeeEnabled: true,
        depositFeeMode: 'FIXED',
        globalDepositFeeFixed: 300,
        depositProviderFeePercent: 5,
      },
      1_000,
    );
    assert.equal(globalFixed.bridgeFee, 300);
    assert.equal(globalFixed.netAfterFee, 9_700);
    assert.equal(globalFixed.debtDeducted, 1_000);
    assert.equal(globalFixed.netCreditedToWallet, 8_700);

    // Per-method override (CARD = 3%) beats global (2%)
    const methodRule = calculateDepositBreakdown(10_000, 'CARD', null, {
      depositFeeEnabled: true,
      depositFeeMode: 'PERCENT',
      globalDepositFeePercent: 2,
      depositMethodFees: {
        CARD: { enabled: true, mode: 'PERCENT', percent: 3, fixed: 0, providerFeePercent: 3.5 },
      },
    });
    assert.equal(methodRule.bridgeFee, 300);
    assert.equal(methodRule.providerFee, 350);
    assert.equal(methodRule.source, 'METHOD');

    // Per-user override (1% custom) beats per-method (3%) and global (2%)
    const userOverride = calculateDepositBreakdown(
      10_000,
      'CARD',
      { customDepositFeeEnabled: true, customDepositFeeMode: 'PERCENT', customDepositFeePercent: 1 },
      {
        depositFeeEnabled: true,
        depositFeeMode: 'PERCENT',
        globalDepositFeePercent: 2,
        depositMethodFees: {
          CARD: { enabled: true, mode: 'PERCENT', percent: 3, fixed: 0, providerFeePercent: 3.5 },
        },
      },
    );
    assert.equal(userOverride.bridgeFee, 100);
    assert.equal(userOverride.source, 'USER_CUSTOM');

    // Per-user explicit exemption beats global & method rules
    const userExempt = calculateDepositBreakdown(
      10_000,
      'CARD',
      { customDepositFeeEnabled: false },
      {
        depositFeeEnabled: true,
        depositFeeMode: 'PERCENT',
        globalDepositFeePercent: 2,
      },
    );
    assert.equal(userExempt.feeEnabled, false);
    assert.equal(userExempt.bridgeFee, 0);
    assert.equal(userExempt.netCreditedToWallet, 10_000);
    assert.equal(userExempt.source, 'USER_DISABLED');
  });

  // 23. Admin revenue withdrawal validation (>= 500 FCFA, <= available revenue balance, 0% BRIDGE fee)
  await test('calculateAdminWithdrawalSummary enforces >= 500 FCFA minimum, balance cap, and 0% commission', () => {
    assert.equal(calculateAdminWithdrawalSummary(0, 50_000).valid, false);
    assert.equal(calculateAdminWithdrawalSummary(499, 50_000).valid, false);
    assert.equal(calculateAdminWithdrawalSummary(60_000, 50_000).valid, false);

    const ok = calculateAdminWithdrawalSummary(12_500, 50_000);
    assert.equal(ok.valid, true);
    assert.equal(ok.fee, 0);
    assert.equal(ok.netPayout, 12_500);
    assert.equal(ok.remainingBalance, 37_500);
  });

  // 25. Upstream gateway customer.email always routes to merchant email (never end-user email)
  await test('BridgePayConfig.customerNotificationEmail defaults to merchant email and respects BRIDGE_PAY_CUSTOMER_EMAIL', () => {
    const keys = ['BRIDGE_PAY_CUSTOMER_EMAIL', 'SASPAY_CUSTOMER_EMAIL', 'EMAIL_SUPPORT'] as const;
    const saved: Record<string, string | undefined> = {};
    for (const k of keys) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
    try {
      const defCfg = getPaymentConfig().bridgePay;
      assert.equal(defCfg.customerNotificationEmail, 'entcheuaugustin@gmail.com');

      process.env.BRIDGE_PAY_CUSTOMER_EMAIL = 'merchant-alerts@bridge-paye.com';
      const customCfg = getPaymentConfig().bridgePay;
      assert.equal(customCfg.customerNotificationEmail, 'merchant-alerts@bridge-paye.com');
    } finally {
      for (const k of keys) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
    }
  });

  // 26. Masked API keys (* or ...) must be rejected by apiKeyFormatValid / isLiveReady
  await test('payment config rejects masked placeholder API keys (* or ...) so liveReady cannot falsely be true', () => {
    const keys = ['BRIDGE_PAY_ENV', 'BRIDGE_PAY_API_KEY', 'BRIDGE_PAY_WEBHOOK_SECRET', 'BRIDGE_PAY_API_URL'] as const;
    const saved: Record<string, string | undefined> = {};
    for (const k of keys) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
    try {
      process.env.BRIDGE_PAY_ENV = 'LIVE';
      process.env.BRIDGE_PAY_WEBHOOK_SECRET = 'whsec_test_valid_secret';
      process.env.BRIDGE_PAY_API_KEY = 'sk_live_abcd****efgh';
      const maskedStar = getPaymentConfig().bridgePay;
      assert.equal(maskedStar.apiKeyFormatValid, false);
      assert.equal(maskedStar.isLiveReady, false);
      assert.ok(maskedStar.liveReadinessIssues.includes('API_KEY_INVALID_CHARS'));

      process.env.BRIDGE_PAY_API_KEY = 'sk_live_abcd...efgh';
      const maskedDots = getPaymentConfig().bridgePay;
      assert.equal(maskedDots.apiKeyFormatValid, false);
      assert.equal(maskedDots.isLiveReady, false);
    } finally {
      for (const k of keys) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
    }
  });

  // 27. Webhook nested reference extraction, VERIFY_FAILED retry safety, and markWebhookUnsettled clearing FAILED payouts
  await test('PaymentService resolves nested SasPay references, retries VERIFY_FAILED, and clears FAILED on markWebhookUnsettled', async () => {
    const keys = ['BRIDGE_PAY_ENV', 'BRIDGE_PAY_API_KEY', 'BRIDGE_PAY_WEBHOOK_SECRET', 'BRIDGE_PAY_PROXY_URL'] as const;
    const saved: Record<string, string | undefined> = {};
    for (const k of keys) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
    const secret = 'whsec_unit_nested_ref_secret';
    const originalFetch = globalThis.fetch;
    let fetchAttempt = 0;
    try {
      process.env.BRIDGE_PAY_ENV = 'TEST';
      process.env.BRIDGE_PAY_API_KEY = 'sk_test_nested_ref_key_1234567890';
      process.env.BRIDGE_PAY_WEBHOOK_SECRET = secret;

      const uniqueRef = `po_nested_retry_${Date.now()}`;
      globalThis.fetch = (async () => {
        fetchAttempt += 1;
        if (fetchAttempt === 1) {
          return new Response(JSON.stringify({ detail: 'Temporary gateway outage' }), {
            status: 502,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            data: {
              payout_id: uniqueRef,
              status: 'FAILED',
              amount: '1500.00',
              currency: 'XAF',
              failure_reason: 'Solde opérateur insuffisant',
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }) as typeof fetch;

      const ts = String(Math.floor(Date.now() / 1000));
      const payload = {
        event: 'payout.failed',
        data: {
          payout: { id: uniqueRef, reference: 'wdr_nested_001' },
          status: 'FAILED',
          amount: '1500.00',
          currency: 'XAF',
        },
      };
      const rawBody = JSON.stringify(payload);
      const sig = crypto.createHmac('sha256', secret).update(`${ts}.${rawBody}`).digest('hex');
      const headers = { 'x-webhook-signature': sig, 'x-webhook-timestamp': ts };

      // Attempt 1: remote verify returns 502 -> VERIFY_FAILED must NOT poison idempotency cache
      const failedVerify = await paymentService.handleWebhookAsync('bridgepay', rawBody, headers, payload, 'payout');
      assert.equal(failedVerify.accepted, true);
      assert.equal(failedVerify.duplicate, false);
      assert.equal(failedVerify.record.status, 'VERIFY_FAILED');

      // Attempt 2: SasPay retries same event -> must NOT be dropped as duplicate, resolves nested payout.id!
      const verified = await paymentService.handleWebhookAsync('bridgepay', rawBody, headers, payload, 'payout');
      assert.equal(verified.accepted, true);
      assert.equal(verified.duplicate, false);
      assert.equal(verified.verifiedTransaction?.providerReference, uniqueRef);
      assert.equal(verified.verifiedTransaction?.status, 'FAILED');

      // Attempt 3: duplicate delivery after verified FAILED must be ignored
      const dup = await paymentService.handleWebhookAsync('bridgepay', rawBody, headers, payload, 'payout');
      assert.equal(dup.accepted, true);
      assert.equal(dup.duplicate, true);

      // Attempt 4: after transient Firestore refund failure, markWebhookUnsettled clears FAILED entry for retry
      paymentService.markWebhookUnsettled(uniqueRef);
      const retry = await paymentService.handleWebhookAsync('bridgepay', rawBody, headers, payload, 'payout');
      assert.equal(retry.accepted, true);
      assert.equal(retry.duplicate, false);
      paymentService.markWebhookUnsettled(uniqueRef);
    } finally {
      globalThis.fetch = originalFetch;
      for (const k of keys) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
    }
  });

  // 28. Signed SasPay webhook.test event is validated via HMAC-SHA256 and acknowledged without remote verify
  await test('PaymentService accepts signed webhook.test events without calling remote verify APIs', async () => {
    const keys = ['BRIDGE_PAY_ENV', 'BRIDGE_PAY_API_KEY', 'BRIDGE_PAY_WEBHOOK_SECRET'] as const;
    const saved: Record<string, string | undefined> = {};
    for (const k of keys) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
    const secret = 'whsec_test_ping_event_secret';
    try {
      process.env.BRIDGE_PAY_ENV = 'LIVE';
      process.env.BRIDGE_PAY_API_KEY = 'sk_live_test_ping_placeholder_123456';
      process.env.BRIDGE_PAY_WEBHOOK_SECRET = secret;

      const ts = String(Math.floor(Date.now() / 1000));
      const payload = { event: 'webhook.test', data: { id: 'test_evt_001' } };
      const rawBody = JSON.stringify(payload);
      const sig = crypto.createHmac('sha256', secret).update(`${ts}.${rawBody}`).digest('hex');

      const res = await paymentService.handleWebhookAsync(
        'bridgepay',
        rawBody,
        { 'x-webhook-signature': sig, 'x-webhook-timestamp': ts, 'x-webhook-event': 'webhook.test' },
        payload,
      );
      assert.equal(res.accepted, true);
      assert.equal(res.testEvent, true);
      assert.equal(res.record.status, 'TEST_EVENT_VERIFIED');
      assert.equal(res.record.signatureValid, true);
      assert.equal(res.verifiedTransaction, undefined);
    } finally {
      for (const k of keys) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
    }
  });

  console.log(`\nALL ${passed} TESTS PASSED`);
}

main().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
