import assert from 'node:assert/strict';
import {
  CURRENCY_METADATA,
  SUPPORTED_COUNTRIES,
  buildPhoneLookupCandidates,
  calculateMultiCurrencyTransferQuote,
  computeCrossRate,
  convertCurrencyAmount,
  detectIdentifierType,
  getAvailableMethodsForCountry,
  getCountryByCode,
  isValidInternationalPhone,
  normalizeInternationalPhone,
  splitFullName,
} from '../src/lib/fx.ts';
import { formatMoney } from '../src/data/catalog.ts';
import { exchangeRateService } from '../server/services/fx/ExchangeRateService.ts';
import {
  authDirectoryService,
  hashPasswordScrypt,
  verifyPasswordScrypt,
} from '../server/services/auth/AuthDirectoryService.ts';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  [FAIL] ${name}`);
    console.error('        ', err instanceof Error ? err.message : err);
  }
}

async function run() {
  console.log('\n=== BRIDGE Multi-Currency, 24-Country & Auth Verification Suite (13 Scenarios) ===\n');

  await test('1. Exact 24 supported countries in requested order with exact dial codes & currencies', () => {
    assert.equal(SUPPORTED_COUNTRIES.length, 24);
    const expectedOrder = [
      ['CM', '+237', 'XAF'],
      ['CI', '+225', 'XOF'],
      ['SN', '+221', 'XOF'],
      ['TG', '+228', 'XOF'],
      ['BJ', '+229', 'XOF'],
      ['BF', '+226', 'XOF'],
      ['ML', '+223', 'XOF'],
      ['KE', '+254', 'KES'],
      ['TZ', '+255', 'TZS'],
      ['ET', '+251', 'ETB'],
      ['GA', '+241', 'XAF'],
      ['GH', '+233', 'GHS'],
      ['LS', '+266', 'LSL'],
      ['NG', '+234', 'NGN'],
      ['UG', '+256', 'UGX'],
      ['RW', '+250', 'RWF'],
      ['CD', '+243', 'CDF'],
      ['SL', '+232', 'SLE'],
      ['MW', '+265', 'MWK'],
      ['CG', '+242', 'XAF'],
      ['MZ', '+258', 'MZN'],
      ['NE', '+227', 'XOF'],
      ['ZM', '+260', 'ZMW'],
      ['GN', '+224', 'GNF'],
    ];
    SUPPORTED_COUNTRIES.forEach((c, idx) => {
      assert.equal(c.code, expectedOrder[idx][0]);
      assert.equal(c.dialCode, expectedOrder[idx][1]);
      assert.equal(c.currencyCode, expectedOrder[idx][2]);
    });
  });

  await test('2. Automatic international E.164 phone normalization & validation (CM, GN, NG, KE, SN)', () => {
    assert.equal(normalizeInternationalPhone('677 12 34 56', 'CM'), '+237677123456');
    assert.equal(normalizeInternationalPhone('+237 677123456', 'CM'), '+237677123456');
    assert.equal(normalizeInternationalPhone('622 44 55 66', 'GN'), '+224622445566');
    assert.equal(normalizeInternationalPhone('0803 123 4567', 'NG'), '+2348031234567');
    assert.equal(normalizeInternationalPhone('0712 345 678', 'KE'), '+254712345678');
    assert.equal(normalizeInternationalPhone('77 123 45 67', 'SN'), '+221771234567');

    assert.equal(isValidInternationalPhone('+237677123456', 'CM'), true);
    assert.equal(isValidInternationalPhone('+224622445566', 'GN'), true);
    assert.equal(isValidInternationalPhone('+2348031234567', 'NG'), true);
    assert.equal(isValidInternationalPhone('+237677123456', 'GN'), false);
    assert.equal(isValidInternationalPhone('123', 'CM'), false);
  });

  await test('3. Password hashing with scrypt (salted, never plaintext, verifies valid & rejects invalid)', () => {
    const plain = 'BridgeSecure#2027!';
    const hashed = hashPasswordScrypt(plain);
    assert.ok(hashed.startsWith('scrypt$'));
    assert.ok(!hashed.includes(plain));
    assert.equal(verifyPasswordScrypt(plain, hashed), true);
    assert.equal(verifyPasswordScrypt('WrongPassword123', hashed), false);
    // Distinct random salt every call
    assert.notEqual(hashPasswordScrypt(plain), hashed);
  });

  await test('4. Account creation directory sync & duplicate email/phone blocking (CM, GN, NG)', async () => {
    const cmName = splitFullName('Jean-Paul Mbarga');
    assert.equal(cmName.firstName, 'Jean-Paul');
    assert.equal(cmName.lastName, 'Mbarga');

    const now = new Date().toISOString();
    authDirectoryService.rememberUser({
      uid: 'uid_cm_test_1',
      email: 'mbarga.cm@bridge.test',
      phone: '+237677998877',
      country: 'CM',
      updatedAt: now,
    });
    authDirectoryService.rememberUser({
      uid: 'uid_gn_test_1',
      email: 'diallo.gn@bridge.test',
      phone: '+224622887766',
      country: 'GN',
      updatedAt: now,
    });
    authDirectoryService.rememberUser({
      uid: 'uid_ng_test_1',
      email: 'okafor.ng@bridge.test',
      phone: '+2348035554433',
      country: 'NG',
      updatedAt: now,
    });

    const dupEmail = await authDirectoryService.checkAvailability({
      email: 'MBARGA.CM@BRIDGE.TEST',
      phone: '+237699001122',
      country: 'CM',
    });
    assert.equal(dupEmail.emailTaken, true);
    assert.equal(dupEmail.phoneTaken, false);

    const dupPhone = await authDirectoryService.checkAvailability({
      email: 'new.user@bridge.test',
      phone: '+224622887766',
      country: 'GN',
    });
    assert.equal(dupPhone.emailTaken, false);
    assert.equal(dupPhone.phoneTaken, true);

    const fresh = await authDirectoryService.checkAvailability({
      email: 'fresh.ng@bridge.test',
      phone: '+2348091112233',
      country: 'NG',
    });
    assert.equal(fresh.valid, true);
    assert.equal(fresh.emailTaken, false);
    assert.equal(fresh.phoneTaken, false);
  });

  await test('5. Dual login identifier detection & resolution (email OR phone number)', async () => {
    assert.equal(detectIdentifierType('mbarga.cm@bridge.test'), 'EMAIL');
    assert.equal(detectIdentifierType('+224622887766'), 'PHONE');
    assert.equal(detectIdentifierType('237677998877'), 'PHONE');

    const byEmail = await authDirectoryService.resolveIdentifier('diallo.gn@bridge.test');
    assert.equal(byEmail.found, true);
    assert.equal(byEmail.resolvedEmail, 'diallo.gn@bridge.test');

    const byIntlPhone = await authDirectoryService.resolveIdentifier('+224 622 88 77 66', 'GN');
    assert.equal(byIntlPhone.found, true);
    assert.equal(byIntlPhone.resolvedEmail, 'diallo.gn@bridge.test');

    const byDigitsPhone = await authDirectoryService.resolveIdentifier('2348035554433', 'NG');
    assert.equal(byDigitsPhone.found, true);
    assert.equal(byDigitsPhone.resolvedEmail, 'okafor.ng@bridge.test');

    const candidates = buildPhoneLookupCandidates('00237677998877');
    assert.ok(candidates.includes('+237677998877'));
  });

  await test('6. Per-country payment method scoping prevents unavailable channels', () => {
    const cmMethods = getAvailableMethodsForCountry('CM', 'DEPOSIT').map((m) => m.id);
    assert.ok(cmMethods.includes('MTN_MOMO'));
    assert.ok(cmMethods.includes('ORANGE_MONEY'));
    assert.ok(!cmMethods.includes('MPESA'));
    assert.ok(!cmMethods.includes('TELEBIRR'));

    const keMethods = getAvailableMethodsForCountry('KE', 'WITHDRAWAL').map((m) => m.id);
    assert.ok(keMethods.includes('MPESA'));
    assert.ok(!keMethods.includes('WAVE'));

    const snMethods = getAvailableMethodsForCountry('SN', 'DEPOSIT').map((m) => m.id);
    assert.ok(snMethods.includes('WAVE'));
    assert.ok(snMethods.includes('ORANGE_MONEY'));

    const etMethods = getAvailableMethodsForCountry('ET', 'DEPOSIT').map((m) => m.id);
    assert.ok(etMethods.includes('TELEBIRR'));

    const gnMethods = getAvailableMethodsForCountry('GN', 'WITHDRAWAL').map((m) => m.id);
    assert.ok(gnMethods.includes('ORANGE_MONEY'));
    assert.ok(gnMethods.includes('MTN_MOMO'));
  });

  await test('7. Strict XAF (CEMAC) vs XOF (UEMOA) separation with exact 1:1 EUR-peg parity', () => {
    const cm = getCountryByCode('CM');
    const ga = getCountryByCode('GA');
    const cg = getCountryByCode('CG');
    const ci = getCountryByCode('CI');
    const sn = getCountryByCode('SN');
    assert.equal(cm.currencyCode, 'XAF');
    assert.equal(ga.currencyCode, 'XAF');
    assert.equal(cg.currencyCode, 'XAF');
    assert.equal(ci.currencyCode, 'XOF');
    assert.equal(sn.currencyCode, 'XOF');
    assert.notEqual(cm.currencyCode, sn.currencyCode);
    assert.equal(CURRENCY_METADATA.XAF.zoneLabel, 'CEMAC');
    assert.equal(CURRENCY_METADATA.XOF.zoneLabel, 'UEMOA');
    assert.equal(computeCrossRate('XAF', 'XOF'), 1);
    assert.equal(computeCrossRate('XOF', 'XAF'), 1);
  });

  await test('8. Live ExchangeRateService fetches & caches all 16 African currencies', async () => {
    const snapshot = await exchangeRateService.ensureFreshRates();
    assert.ok(snapshot.source.length > 0);
    assert.ok(snapshot.lastUpdatedAt.length > 0);
    const requiredCurrencies = [
      'XAF', 'XOF', 'KES', 'TZS', 'ETB', 'GHS', 'LSL', 'NGN',
      'UGX', 'RWF', 'CDF', 'SLE', 'MWK', 'MZN', 'ZMW', 'GNF', 'USD', 'EUR',
    ];
    for (const code of requiredCurrencies) {
      assert.ok(
        typeof snapshot.rates[code] === 'number' && snapshot.rates[code] > 0,
        `Missing positive USD rate for ${code}`,
      );
    }
    assert.equal(snapshot.rates.XAF, snapshot.rates.XOF);
  });

  await test('9. International transfer quote: Guinée (GNF) -> Cameroun (XAF)', async () => {
    const quote = await exchangeRateService.quoteTransfer({
      amount: 100_000,
      fromCountry: 'GN',
      toCountry: 'CM',
      fromCurrency: 'GNF',
      toCurrency: 'XAF',
      feePercent: 1.5,
    });
    assert.equal(quote.fromCurrency, 'GNF');
    assert.equal(quote.toCurrency, 'XAF');
    assert.ok(quote.exchangeRate > 0.01 && quote.exchangeRate < 0.5, `Unexpected GNF->XAF rate: ${quote.exchangeRate}`);
    assert.equal(Number.isInteger(quote.convertedAmount), true, 'XAF must round to 0 decimals');
    assert.equal(quote.fee, 1500);
    assert.equal(quote.totalDebit, 101_500);
    assert.ok(quote.convertedAmount > 4000 && quote.convertedAmount < 12000);
  });

  await test('10. International transfer quote: Cameroun (XAF) -> Nigéria (NGN)', async () => {
    const quote = await exchangeRateService.quoteTransfer({
      amount: 50_000,
      fromCountry: 'CM',
      toCountry: 'NG',
      fromCurrency: 'XAF',
      toCurrency: 'NGN',
      feePercent: 0,
    });
    assert.equal(quote.fromCurrency, 'XAF');
    assert.equal(quote.toCurrency, 'NGN');
    assert.ok(quote.exchangeRate > 1 && quote.exchangeRate < 10, `Unexpected XAF->NGN rate: ${quote.exchangeRate}`);
    assert.equal(quote.fee, 0);
    assert.equal(quote.totalDebit, 50_000);
    assert.ok(quote.convertedAmount > 50_000);
  });

  await test('11. High-precision BigInt fixed-point FX conversion has zero floating-point drift', () => {
    const conv1 = convertCurrencyAmount(10_000_000, 'GNF', 'XAF');
    assert.equal(Number.isInteger(conv1.convertedAmount), true);
    assert.ok(conv1.convertedAmount > 0);

    const conv2 = convertCurrencyAmount(1234.56, 'NGN', 'GHS');
    // 2 decimal currency must have at most 2 decimal places
    assert.equal(Math.round(conv2.convertedAmount * 100) / 100, conv2.convertedAmount);

    // Same currency identity
    const convSame = convertCurrencyAmount(75_500, 'XAF', 'XAF');
    assert.equal(convSame.exchangeRate, 1);
    assert.equal(convSame.convertedAmount, 75_500);
  });

  await test('12. Distinct user wallets & exact debit/credit reconciliation across currencies', () => {
    const wallets = {
      CM: { userId: 'uid_cm', primaryCurrency: 'XAF', availableBalance: 200_000 },
      GN: { userId: 'uid_gn', primaryCurrency: 'GNF', availableBalance: 500_000 },
      NG: { userId: 'uid_ng', primaryCurrency: 'NGN', availableBalance: 100_000 },
    };

    const quote = calculateMultiCurrencyTransferQuote({
      amount: 100_000,
      fromCountry: 'GN',
      toCountry: 'CM',
      fromCurrency: wallets.GN.primaryCurrency,
      toCurrency: wallets.CM.primaryCurrency,
      feePercent: 0,
    });

    const beforeGn = wallets.GN.availableBalance;
    const beforeCm = wallets.CM.availableBalance;
    wallets.GN.availableBalance -= quote.totalDebit;
    wallets.CM.availableBalance += quote.convertedAmount;

    assert.equal(beforeGn - wallets.GN.availableBalance, quote.totalDebit);
    assert.equal(wallets.CM.availableBalance - beforeCm, quote.convertedAmount);
    assert.equal(wallets.GN.availableBalance, 400_000);
    assert.ok(wallets.CM.availableBalance > 200_000);
  });

  await test('13. Currency formatting honors 0-decimal (XAF/XOF/GNF) vs 2-decimal (NGN/GHS/KES)', () => {
    const xafStr = formatMoney(25000, 'XAF');
    const gnfStr = formatMoney(100000, 'GNF');
    const ngnStr = formatMoney(12500.5, 'NGN');
    assert.ok(xafStr.includes('XAF'));
    assert.ok(!xafStr.includes(',00'));
    assert.ok(gnfStr.includes('GNF'));
    assert.ok(ngnStr.includes('NGN'));
    assert.ok(ngnStr.includes('50'));
  });

  console.log(`\nResult: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

void run();
