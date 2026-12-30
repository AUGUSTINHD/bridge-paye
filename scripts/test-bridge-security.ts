import assert from 'node:assert/strict';
import crypto from 'node:crypto';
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

  // 3. Strict isLiveReady gate
  await test('isLiveReady is false when keys, webhook secret, or key mode mismatch', () => {
    const prevEnv = process.env.BRIDGE_PAY_ENV;
    const prevKey = process.env.BRIDGE_PAY_API_KEY;
    const prevSec = process.env.BRIDGE_PAY_WEBHOOK_SECRET;
    try {
      process.env.BRIDGE_PAY_ENV = 'LIVE';
      process.env.BRIDGE_PAY_API_KEY = 'sk_test_123456';
      process.env.BRIDGE_PAY_WEBHOOK_SECRET = 'whsec_abc';
      const cfgMismatch = getPaymentConfig();
      assert.equal(cfgMismatch.bridgePay.keyModeMismatch, true);
      assert.equal(cfgMismatch.bridgePay.isLiveReady, false);

      process.env.BRIDGE_PAY_API_KEY = 'sk_live_123456';
      delete process.env.BRIDGE_PAY_WEBHOOK_SECRET;
      const cfgNoWebhook = getPaymentConfig();
      assert.equal(cfgNoWebhook.bridgePay.isLiveReady, false);

      process.env.BRIDGE_PAY_WEBHOOK_SECRET = 'whsec_valid_secret';
      const cfgReady = getPaymentConfig();
      assert.equal(cfgReady.bridgePay.isLiveReady, true);
      assert.equal(cfgReady.bridgePay.env, 'LIVE');
    } finally {
      if (prevEnv === undefined) delete process.env.BRIDGE_PAY_ENV;
      else process.env.BRIDGE_PAY_ENV = prevEnv;
      if (prevKey === undefined) delete process.env.BRIDGE_PAY_API_KEY;
      else process.env.BRIDGE_PAY_API_KEY = prevKey;
      if (prevSec === undefined) delete process.env.BRIDGE_PAY_WEBHOOK_SECRET;
      else process.env.BRIDGE_PAY_WEBHOOK_SECRET = prevSec;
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

  console.log(`\nALL ${passed} TESTS PASSED`);
}

main().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
