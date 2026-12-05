import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  escapeCsvCell,
  formatMajorAmount,
  formatMinorAmount,
  formatMinorToMajorString,
  formatSupporterDisplayName,
  getCurrencySortRank,
  getIsoCurrency,
  majorToMinor,
  minorToMajor,
  sortCurrenciesForDisplay,
  validateTipAmount,
  type SupportedCurrencyRule,
} from '../../src/utils/currency';
import {
  MAX_CREATOR_IMAGES,
  moderateAppreciationMessage,
  normalizeSlug,
  RESERVED_SLUGS,
  sanitizeExternalHttpUrl,
  validateImageMagicBytes,
  validateImageUploadInput,
  validateSlug,
} from '../../src/utils/validation';
import {
  buildCleanPaymentDescription,
  buildConciseTipDescription,
  evaluatePaystackVerificationMatch,
  extractPaystackPayerInfo,
  generateTransactionReference,
  isPlaceholderPayerEmail,
  PAYSTACK_PLACEHOLDER_EMAIL,
  resolvePaystackCustomerEmail,
  verifyPaystackWebhookSignature,
} from '../../src/server/paystack';
import {
  canTransitionTransactionStatus,
  evaluatePayPalVerificationMatch,
  extractAndValidatePayPalWebhookHeaders,
  formatMinorForPayPal,
  getPayPalApiBaseUrl,
  parsePayPalAmountToMinor,
  resolvePayPalMode,
  verifyPayPalWebhookSignature,
} from '../../src/server/paypal';
import {
  canPerformAction,
  DEFAULT_STAFF_PERMISSIONS,
  OWNER_PERMISSIONS,
} from '../../src/server/rbac';
import {
  aggregateTotalsByCurrency,
  buildProviderBreakdown,
  countUniqueSupporters,
  extractAverageByCurrency,
} from '../../src/server/analytics';
import { SlidingWindowRateLimiter } from '../../src/server/rateLimit';
import {
  buildSupabaseStorageHeaders,
  StorageConfigurationError,
  storeCreatorImageFile,
} from '../../src/server/storage';
import {
  buildCreatorDiscoveryKeyboard,
  buildCreatorProfileKeyboard,
  handleTelegramUpdate,
  normalizeTelegramUsername,
  parseTelegramCallbackData,
  verifyTelegramWebhookSecret,
} from '../../src/server/telegram';
import {
  CONTRIBUTION_ACKNOWLEDGEMENT_TEXT,
  CONTRIBUTION_POLICY_VERSION,
} from '../../src/config/policy';
import {
  DEFAULT_PAYPAL_HOSTED_CONFIG,
  evaluatePaymentRecoveryAction,
  getProviderDisplayLabel,
  resolveCreatorHostedPayPalConfig,
  validatePayPalHostedButtonId,
  validatePayPalHostedUrl,
} from '../../src/utils/paymentRecovery';

const KES_RULE: SupportedCurrencyRule = {
  code: 'KES',
  providerCode: 'paystack',
  name: 'Kenyan Shilling',
  symbol: 'KSh',
  minorUnitDecimals: 2,
  minAmountMajor: 100,
  maxAmountMajor: 500000,
  processingCurrency: 'KES',
  settlementCurrency: 'KES',
  isEnabled: true,
};

const KMF_RULE: SupportedCurrencyRule = {
  code: 'KMF',
  providerCode: 'paystack',
  name: 'Comorian Franc',
  symbol: 'CF',
  minorUnitDecimals: 0,
  minAmountMajor: 1000,
  maxAmountMajor: 1000000,
  processingCurrency: 'KMF',
  settlementCurrency: 'KES',
  isEnabled: true,
};

// 1. CREATOR SLUG & IMAGE LIMIT TESTS
test('Creator slug normalization and reserved path protection', () => {
  assert.equal(normalizeSlug('  Sarah Mae! '), 'sarah-mae');
  assert.equal(validateSlug('sarah').valid, true);
  assert.equal(validateSlug('sierra-studio').valid, true);
  assert.equal(validateSlug('admin').valid, false);
  assert.equal(validateSlug('api').valid, false);
  assert.equal(validateSlug('payment').valid, false);
  assert.equal(validateSlug('a').valid, false);
});

test('Creator image upload enforces 5-photo maximum, MIME types, and 5MB size limit', () => {
  assert.equal(MAX_CREATOR_IMAGES, 5);

  const ok = validateImageUploadInput({
    currentImageCount: 4,
    mimeType: 'image/jpeg',
    sizeBytes: 1_200_000,
  });
  assert.equal(ok.valid, true);

  const rejectSixth = validateImageUploadInput({
    currentImageCount: 5,
    mimeType: 'image/jpeg',
    sizeBytes: 500_000,
  });
  assert.equal(rejectSixth.valid, false);

  const allowReplaceAtFive = validateImageUploadInput({
    currentImageCount: 5,
    mimeType: 'image/webp',
    sizeBytes: 500_000,
    isReplacement: true,
  });
  assert.equal(allowReplaceAtFive.valid, true);

  const rejectSvg = validateImageUploadInput({
    currentImageCount: 1,
    mimeType: 'image/svg+xml',
    sizeBytes: 12_000,
  });
  assert.equal(rejectSvg.valid, false);

  const rejectOversized = validateImageUploadInput({
    currentImageCount: 1,
    mimeType: 'image/png',
    sizeBytes: 6 * 1024 * 1024,
  });
  assert.equal(rejectOversized.valid, false);
});

// 2. MULTI-CURRENCY & TIPPING VALIDATION TESTS
test('ISO 4217 decimal precision conversion and formatting', () => {
  assert.equal(majorToMinor(1500, 2), 150000);
  assert.equal(minorToMajor(150000, 2), 1500);
  assert.equal(majorToMinor(5000, 0), 5000);
  assert.match(formatMajorAmount(1500, 'KES', 2), /1,500/);
  assert.match(formatMinorAmount(2550, 'USD', 2), /25\.50/);
});

test('Tipping amount validator enforces bounds, precision, and enabled status', () => {
  const validKes = validateTipAmount(1500, KES_RULE);
  assert.equal(validKes.valid, true);
  assert.equal(validKes.amountMinor, 150000);

  assert.equal(validateTipAmount(50, KES_RULE).valid, false);
  assert.equal(validateTipAmount(900000, KES_RULE).valid, false);
  assert.equal(validateTipAmount(-100, KES_RULE).valid, false);
  assert.equal(validateTipAmount(150.123, KES_RULE).valid, false);

  // Zero-decimal currency KMF rejects decimals
  assert.equal(validateTipAmount(2500, KMF_RULE).valid, true);
  assert.equal(validateTipAmount(2500.5, KMF_RULE).valid, false);

  // Disabled currency rejected
  assert.equal(
    validateTipAmount(500, { ...KES_RULE, isEnabled: false }).valid,
    false
  );
});

// 3. MESSAGE MODERATION & XSS PREVENTION TESTS
test('Appreciation message moderation allows warm notes and blocks scripts/spam links/abuse', () => {
  const warm = moderateAppreciationMessage('Hope you have a beautiful day! Enjoy lunch.');
  assert.equal(warm.allowed, true);
  assert.equal(warm.sanitized, 'Hope you have a beautiful day! Enjoy lunch.');

  assert.equal(moderateAppreciationMessage('').allowed, true);
  assert.equal(
    moderateAppreciationMessage('Check out https://spam-site.com right now').allowed,
    false
  );
  assert.equal(
    moderateAppreciationMessage('<script>alert(1)</script>').allowed,
    false
  );
  assert.equal(
    moderateAppreciationMessage('a'.repeat(281)).allowed,
    false
  );
});

test('External URL sanitizer blocks javascript: and data: URLs', () => {
  assert.equal(sanitizeExternalHttpUrl('https://t.me/sarah'), 'https://t.me/sarah');
  assert.equal(sanitizeExternalHttpUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeExternalHttpUrl('data:text/html,hi'), null);
});

// 4. PAYMENT SECURITY, PAYSTACK WEBHOOK HMAC & RECONCILIATION TESTS
test('Paystack HMAC-SHA512 webhook signature verification rejects invalid signatures', () => {
  const secret = 'sk_test_example_secret_for_unit_tests';
  const rawBody = JSON.stringify({
    event: 'charge.success',
    data: { reference: 'GRT-SARAH-123', amount: 150000, currency: 'KES' },
  });
  const validSig = crypto
    .createHmac('sha512', secret)
    .update(rawBody)
    .digest('hex');

  assert.equal(verifyPaystackWebhookSignature(rawBody, validSig, secret), true);
  assert.equal(verifyPaystackWebhookSignature(rawBody, 'deadbeef', secret), false);
  assert.equal(verifyPaystackWebhookSignature(rawBody + ' ', validSig, secret), false);
  assert.equal(verifyPaystackWebhookSignature(rawBody, undefined, secret), false);
});

test('Paystack server-side verification rejects tampered amount or mismatched currency', () => {
  const ok = evaluatePaystackVerificationMatch({
    expectedAmountMinor: 150000,
    expectedCurrency: 'KES',
    providerStatus: 'success',
    providerAmountMinor: 150000,
    providerCurrency: 'KES',
  });
  assert.equal(ok.matched, true);
  assert.equal(ok.mappedStatus, 'succeeded');

  const wrongAmount = evaluatePaystackVerificationMatch({
    expectedAmountMinor: 150000,
    expectedCurrency: 'KES',
    providerStatus: 'success',
    providerAmountMinor: 10000,
    providerCurrency: 'KES',
  });
  assert.equal(wrongAmount.matched, false);
  assert.equal(wrongAmount.mappedStatus, 'failed');

  const wrongCurrency = evaluatePaystackVerificationMatch({
    expectedAmountMinor: 150000,
    expectedCurrency: 'KES',
    providerStatus: 'success',
    providerAmountMinor: 150000,
    providerCurrency: 'USD',
  });
  assert.equal(wrongCurrency.matched, false);
  assert.equal(wrongCurrency.mappedStatus, 'failed');

  const abandoned = evaluatePaystackVerificationMatch({
    expectedAmountMinor: 150000,
    expectedCurrency: 'KES',
    providerStatus: 'abandoned',
    providerAmountMinor: 0,
    providerCurrency: 'KES',
  });
  assert.equal(abandoned.mappedStatus, 'cancelled');
});

test('Transaction reference generator creates unique references', () => {
  const ref1 = generateTransactionReference('sarah');
  const ref2 = generateTransactionReference('sarah');
  assert.notEqual(ref1, ref2);
  assert.ok(ref1.startsWith('GRT-SARAH-'));
});

// 4B. PAYPAL REST ORDERS API v2 & OFFICIAL WEBHOOK VERIFICATION TESTS
test('PayPal mode resolution, API endpoints, and minor-unit decimal serialization are exact', () => {
  assert.equal(resolvePayPalMode('live'), 'live');
  assert.equal(resolvePayPalMode('LIVE'), 'live');
  assert.equal(resolvePayPalMode('sandbox'), 'sandbox');
  assert.equal(resolvePayPalMode('test'), 'sandbox');
  assert.equal(getPayPalApiBaseUrl('live'), 'https://api-m.paypal.com');
  assert.equal(getPayPalApiBaseUrl('sandbox'), 'https://api-m.sandbox.paypal.com');

  assert.equal(formatMinorForPayPal(2500, 2), '25.00');
  assert.equal(formatMinorForPayPal(1575, 2), '15.75');
  assert.equal(formatMinorForPayPal(5000, 0), '5000');

  assert.equal(parsePayPalAmountToMinor('25.00', 2), 2500);
  assert.equal(parsePayPalAmountToMinor('25.5', 2), 2550);
  assert.equal(parsePayPalAmountToMinor('15', 2), 1500);
  assert.equal(parsePayPalAmountToMinor('5000', 0), 5000);
  assert.equal(parsePayPalAmountToMinor('25.555', 2), null);
  assert.equal(parsePayPalAmountToMinor('-10.00', 2), null);
  assert.equal(parsePayPalAmountToMinor('invalid', 2), null);
});

test('PayPal capture verification strictly matches amount, currency, and status and blocks downgrades', () => {
  const ok = evaluatePayPalVerificationMatch({
    expectedAmountMinor: 2500,
    expectedCurrency: 'USD',
    providerStatus: 'COMPLETED',
    providerAmountMinor: 2500,
    providerCurrency: 'USD',
  });
  assert.equal(ok.matched, true);
  assert.equal(ok.mappedStatus, 'succeeded');

  const wrongAmount = evaluatePayPalVerificationMatch({
    expectedAmountMinor: 2500,
    expectedCurrency: 'USD',
    providerStatus: 'COMPLETED',
    providerAmountMinor: 100,
    providerCurrency: 'USD',
  });
  assert.equal(wrongAmount.matched, false);
  assert.equal(wrongAmount.mappedStatus, 'failed');

  const wrongCurrency = evaluatePayPalVerificationMatch({
    expectedAmountMinor: 2500,
    expectedCurrency: 'USD',
    providerStatus: 'COMPLETED',
    providerAmountMinor: 2500,
    providerCurrency: 'EUR',
  });
  assert.equal(wrongCurrency.matched, false);
  assert.equal(wrongCurrency.mappedStatus, 'failed');

  const pending = evaluatePayPalVerificationMatch({
    expectedAmountMinor: 2500,
    expectedCurrency: 'USD',
    providerStatus: 'PENDING',
    providerAmountMinor: 2500,
    providerCurrency: 'USD',
  });
  assert.equal(pending.mappedStatus, 'pending');

  const refunded = evaluatePayPalVerificationMatch({
    expectedAmountMinor: 2500,
    expectedCurrency: 'USD',
    providerStatus: 'REFUNDED',
    providerAmountMinor: 2500,
    providerCurrency: 'USD',
  });
  assert.equal(refunded.mappedStatus, 'refunded');

  // Status transition guard prevents replayed events from downgrading succeeded/refunded payments
  assert.equal(canTransitionTransactionStatus('pending', 'succeeded'), true);
  assert.equal(canTransitionTransactionStatus('succeeded', 'pending'), false);
  assert.equal(canTransitionTransactionStatus('succeeded', 'failed'), false);
  assert.equal(canTransitionTransactionStatus('succeeded', 'cancelled'), false);
  assert.equal(canTransitionTransactionStatus('succeeded', 'refunded'), true);
  assert.equal(canTransitionTransactionStatus('refunded', 'succeeded'), false);
});

test('PayPal webhook signature verification enforces headers, trusted PayPal cert URLs, and PAYPAL_WEBHOOK_ID', async () => {
  const validHeaders = {
    'paypal-auth-algo': 'SHA256withRSA',
    'paypal-cert-url': 'https://api.paypal.com/v1/notifications/certs/CERT-360caa42-fca2a594-1d93a270',
    'paypal-transmission-id': 'tx-id-123',
    'paypal-transmission-sig': 'base64sig==',
    'paypal-transmission-time': '2026-11-21T18:00:00Z',
  };
  assert.equal(extractAndValidatePayPalWebhookHeaders(validHeaders).valid, true);

  // Reject untrusted cert URL (SSRF / forgery defense)
  const evilCert = extractAndValidatePayPalWebhookHeaders({
    ...validHeaders,
    'paypal-cert-url': 'https://evil.example.com/cert.pem',
  });
  assert.equal(evilCert.valid, false);

  // Reject missing headers
  const missingSig = extractAndValidatePayPalWebhookHeaders({
    'paypal-auth-algo': 'SHA256withRSA',
  });
  assert.equal(missingSig.valid, false);

  // Reject when PAYPAL_WEBHOOK_ID is not configured (never fakes verification)
  const noWebhookId = await verifyPayPalWebhookSignature({
    headers: validHeaders,
    webhookEvent: { id: 'WH-123', event_type: 'PAYMENT.CAPTURE.COMPLETED' },
    webhookIdOverride: '',
  });
  assert.equal(noWebhookId.valid, false);
  assert.match(noWebhookId.reason || '', /PAYPAL_WEBHOOK_ID/);
});

// 5. RBAC & STAFF PERMISSIONS TESTS
test('RBAC grants Owner full access and strictly blocks Staff from sensitive operations', () => {
  const owner = { role: 'owner' as const, permissions: OWNER_PERMISSIONS };
  const staff = { role: 'staff' as const, permissions: DEFAULT_STAFF_PERMISSIONS };

  assert.equal(canPerformAction(owner, 'manage_payments'), true);
  assert.equal(canPerformAction(owner, 'manage_staff'), true);
  assert.equal(canPerformAction(owner, 'view_audit_logs'), true);
  assert.equal(canPerformAction(owner, 'delete_creator'), true);

  // Staff delegated actions
  assert.equal(canPerformAction(staff, 'create_creator'), true);
  assert.equal(canPerformAction(staff, 'edit_creator'), true);
  assert.equal(canPerformAction(staff, 'manage_images'), true);

  // Staff restricted actions by default and unconditionally
  assert.equal(canPerformAction(staff, 'view_transactions'), false);
  assert.equal(canPerformAction(staff, 'manage_payments'), false);
  assert.equal(canPerformAction(staff, 'manage_staff'), false);
  assert.equal(canPerformAction(staff, 'view_audit_logs'), false);
  assert.equal(canPerformAction(staff, 'delete_creator'), false);
  assert.equal(canPerformAction(staff, 'manage_brand_settings'), false);

  // Unauthenticated caller denied everything
  assert.equal(canPerformAction(null, 'view_dashboard'), false);
});

// 6. RATE LIMITING TESTS
test('SlidingWindowRateLimiter enforces request ceiling and recovers after window elapses', () => {
  const limiter = new SlidingWindowRateLimiter(3, 10_000);
  assert.equal(limiter.check('ip-1', 1000).allowed, true);
  assert.equal(limiter.check('ip-1', 2000).allowed, true);
  assert.equal(limiter.check('ip-1', 3000).allowed, true);

  const blocked = limiter.check('ip-1', 4000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds > 0);

  // Separate client unaffected
  assert.equal(limiter.check('ip-2', 4000).allowed, true);

  // Window slides past t=1000
  assert.equal(limiter.check('ip-1', 12000).allowed, true);
});

// 7. CURRENCY ORDERING, CLEAN PAYSTACK DESCRIPTIONS, CSV ESCAPING & ANALYTICS TESTS
test('sortCurrenciesForDisplay enforces exact USD -> EUR -> GBP -> KES order with KES last', () => {
  const input = [
    { code: 'KES', displayOrder: 1 },
    { code: 'GBP', displayOrder: 2 },
    { code: 'USD', displayOrder: 4 },
    { code: 'EUR', displayOrder: 3 },
  ];
  const sorted = sortCurrenciesForDisplay(input).map((c) => c.code);
  assert.deepEqual(sorted, ['USD', 'EUR', 'GBP', 'KES']);
  assert.equal(formatMinorToMajorString(1550, 2), '15.50');
  assert.equal(formatMinorToMajorString(5000, 0), '5000');
});

test('Paystack clean payment descriptions and placeholder email eliminate receipt+<ref> clutter', () => {
  assert.equal(buildCleanPaymentDescription('Sarah'), 'Gratilo Tip - Sarah');
  assert.equal(buildConciseTipDescription('Sarah'), 'Tip for Sarah');

  // Blank email uses clean supporter@gratilo.co.ke, never receipt+<ref>@gratilo.co.ke
  const fallback = resolvePaystackCustomerEmail('');
  assert.equal(fallback, PAYSTACK_PLACEHOLDER_EMAIL);
  assert.equal(fallback.startsWith('receipt+'), false);

  // Real email preserved and normalized
  assert.equal(resolvePaystackCustomerEmail('  Alice@Example.com '), 'alice@example.com');

  // Placeholder detection hides synthetic emails from supporter records
  assert.equal(isPlaceholderPayerEmail('supporter@gratilo.co.ke'), true);
  assert.equal(isPlaceholderPayerEmail('receipt+GRT-SARAH-123@gratilo.co.ke'), true);
  assert.equal(isPlaceholderPayerEmail('alice@example.com'), false);

  const extractedPlaceholder = extractPaystackPayerInfo({
    first_name: null,
    last_name: null,
    email: 'receipt+GRT-SARAH-123@gratilo.co.ke',
  });
  assert.equal(extractedPlaceholder.providerPayerEmail, '');
  assert.equal(extractedPlaceholder.providerPayerName, '');

  const extractedReal = extractPaystackPayerInfo({
    first_name: 'Jane',
    last_name: 'Doe',
    email: 'Jane.Doe@Example.com',
  });
  assert.equal(extractedReal.providerPayerName, 'Jane Doe');
  assert.equal(extractedReal.providerPayerEmail, 'jane.doe@example.com');
});

test('formatSupporterDisplayName never fabricates identities for anonymous or unnamed tips', () => {
  assert.equal(
    formatSupporterDisplayName({ isAnonymous: true, supporterName: 'Alice' }),
    'Anonymous supporter'
  );
  assert.equal(
    formatSupporterDisplayName({ isAnonymous: false, supporterName: 'Supporter' }),
    'Anonymous supporter'
  );
  assert.equal(
    formatSupporterDisplayName({ isAnonymous: false, supporterName: '' }),
    'Anonymous supporter'
  );
  assert.equal(
    formatSupporterDisplayName({
      isAnonymous: false,
      supporterName: '',
      providerPayerName: 'Daniel K.',
    }),
    'Daniel K.'
  );
  assert.equal(
    formatSupporterDisplayName({ isAnonymous: false, supporterName: 'Grace M.' }),
    'Grace M.'
  );
});

test('escapeCsvCell neutralizes spreadsheet formula injection and escapes quotes', () => {
  assert.equal(escapeCsvCell('=SUM(A1:A5)'), `"'=SUM(A1:A5)"`);
  assert.equal(escapeCsvCell('+cmd|calc'), `"'+cmd|calc"`);
  assert.equal(escapeCsvCell('-1+1'), `"'-1+1"`);
  assert.equal(escapeCsvCell('@evil'), `"'@evil"`);
  assert.equal(escapeCsvCell('He said "thanks"'), `"He said ""thanks"""`);
  assert.equal(escapeCsvCell('Gratilo Tip - Sarah'), `"Gratilo Tip - Sarah"`);
});

test('Financial analytics strictly separate USD and KES totals without ever combining currencies', () => {
  const rows = [
    {
      id: 1,
      creatorId: 1,
      supporterId: 10,
      supporterEmail: 'a@example.com',
      providerPayerEmail: 'a@example.com',
      supporterName: 'Alice',
      isAnonymous: false,
      status: 'succeeded',
      providerCode: 'paypal',
      currencyCode: 'USD',
      grossAmountMinor: 200,
      providerFeeMinor: 20,
      netAmountMinor: 180,
      isFlagged: false,
      createdAt: new Date('2026-11-20T10:00:00Z'),
    },
    {
      id: 2,
      creatorId: 1,
      supporterId: null,
      supporterEmail: '',
      providerPayerEmail: '',
      supporterName: 'Supporter',
      isAnonymous: true,
      status: 'succeeded',
      providerCode: 'paystack',
      currencyCode: 'KES',
      grossAmountMinor: 10000,
      providerFeeMinor: 150,
      netAmountMinor: 9850,
      isFlagged: false,
      createdAt: new Date('2026-11-20T12:00:00Z'),
    },
    {
      id: 3,
      creatorId: 1,
      supporterId: 10,
      supporterEmail: 'a@example.com',
      providerPayerEmail: 'a@example.com',
      supporterName: 'Alice',
      isAnonymous: false,
      status: 'succeeded',
      providerCode: 'paypal',
      currencyCode: 'USD',
      grossAmountMinor: 1000,
      providerFeeMinor: 60,
      netAmountMinor: 940,
      isFlagged: false,
      createdAt: new Date('2026-11-21T09:00:00Z'),
    },
  ];

  const totals = aggregateTotalsByCurrency(rows);
  // Keys ordered USD before KES
  assert.deepEqual(Object.keys(totals), ['USD', 'KES']);
  assert.equal(totals.USD.grossMinor, 1200);
  assert.equal(totals.USD.count, 2);
  assert.equal(totals.KES.grossMinor, 10000);
  assert.equal(totals.KES.count, 1);

  const avgs = extractAverageByCurrency(totals);
  assert.equal(avgs.USD, 600);
  assert.equal(avgs.KES, 10000);

  // Deduplicates Alice (supporterId=10) across 2 tips + 1 distinct anonymous tip = 2 unique supporters
  assert.equal(countUniqueSupporters(rows), 2);

  const providers = buildProviderBreakdown(rows);
  const paystack = providers.find((p) => p.providerCode === 'paystack');
  const paypal = providers.find((p) => p.providerCode === 'paypal');
  assert.equal(paystack?.verifiedCount, 1);
  assert.equal(paystack?.volumeByCurrency.KES.grossMinor, 10000);
  assert.equal(paypal?.verifiedCount, 2);
  assert.equal(paypal?.volumeByCurrency.USD.grossMinor, 1200);
});

test('RBAC restricts financial flags, internal notes, supporter directory, and report exports to Owner only', () => {
  const owner = { role: 'owner' as const, permissions: OWNER_PERMISSIONS };
  const staffWithTxView = {
    role: 'staff' as const,
    permissions: { ...DEFAULT_STAFF_PERMISSIONS, can_view_transactions: true },
  };

  for (const action of [
    'flag_transaction',
    'add_transaction_note',
    'view_supporters',
    'manage_supporters',
    'export_reports',
  ] as const) {
    assert.equal(canPerformAction(owner, action), true);
    assert.equal(canPerformAction(staffWithTxView, action), false);
    assert.equal(canPerformAction(null, action), false);
  }
});

test('Supabase Storage headers support both modern sb_secret_ keys and legacy JWT service_role keys', () => {
  const modern = buildSupabaseStorageHeaders('sb_secret_example_test_value', {
    'Content-Type': 'image/webp',
  });
  assert.equal(modern.apikey, 'sb_secret_example_test_value');
  assert.equal(modern.Authorization, undefined);
  assert.equal(modern['Content-Type'], 'image/webp');

  const legacy = buildSupabaseStorageHeaders('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test');
  assert.equal(legacy.apikey, 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test');
  assert.equal(legacy.Authorization, 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test');
});

// 8. PAYPAL HOSTED CHECKOUT, INTELLIGENT PAYMENT FAILOVER & 3-PROVIDER ANALYTICS TESTS
test('PayPal Hosted Checkout URL & Button ID validation accepts official PayPal hosted URLs and rejects unsafe URLs', () => {
  assert.equal(
    validatePayPalHostedUrl('https://www.paypal.com/ncp/payment/P4EVVCA5TXY4G'),
    'https://www.paypal.com/ncp/payment/P4EVVCA5TXY4G'
  );
  assert.equal(
    validatePayPalHostedUrl('https://paypal.com/ncp/payment/P4EVVCA5TXY4G'),
    'https://paypal.com/ncp/payment/P4EVVCA5TXY4G'
  );
  assert.equal(
    validatePayPalHostedUrl('http://www.paypal.com/ncp/payment/P4EVVCA5TXY4G'),
    null
  );
  assert.equal(
    validatePayPalHostedUrl('https://evil.example.com/ncp/payment/P4EVVCA5TXY4G'),
    null
  );
  assert.equal(validatePayPalHostedUrl('javascript:alert(1)'), null);

  assert.equal(validatePayPalHostedButtonId('P4EVVCA5TXY4G'), 'P4EVVCA5TXY4G');
  assert.equal(validatePayPalHostedButtonId('bad id!'), null);
  assert.equal(validatePayPalHostedButtonId('12'), null);
});

test('resolveCreatorHostedPayPalConfig distinguishes dedicated creator override vs shared platform button honestly', () => {
  const shared = resolveCreatorHostedPayPalConfig({
    platformConfig: DEFAULT_PAYPAL_HOSTED_CONFIG,
    creatorOverride: null,
    creatorName: 'Sarah',
  });
  assert.equal(shared.available, true);
  assert.equal(shared.hostedButtonId, 'P4EVVCA5TXY4G');
  assert.equal(shared.hostedPaymentUrl, 'https://www.paypal.com/ncp/payment/P4EVVCA5TXY4G');
  assert.equal(shared.pricingMode, 'fixed');
  assert.equal(shared.attributionMode, 'shared_hosted_button');

  const dedicated = resolveCreatorHostedPayPalConfig({
    platformConfig: DEFAULT_PAYPAL_HOSTED_CONFIG,
    creatorOverride: {
      enabled: true,
      hostedButtonId: 'SARAHBTN99999',
      hostedPaymentUrl: 'https://www.paypal.com/ncp/payment/SARAHBTN99999',
      pricingMode: 'customer_set',
      qrCodeImageUrl: '/uploads/creators/sarah-qr.png',
    },
    creatorName: 'Sarah',
  });
  assert.equal(dedicated.available, true);
  assert.equal(dedicated.hostedButtonId, 'SARAHBTN99999');
  assert.equal(dedicated.pricingMode, 'customer_set');
  assert.equal(dedicated.attributionMode, 'creator_dedicated_button');
  assert.equal(dedicated.qrCodeImageUrl, '/uploads/creators/sarah-qr.png');
});

test('evaluatePaymentRecoveryAction permits safe failover ONLY on definite failure/cancellation and blocks duplicate charges on pending/succeeded', () => {
  const allProviders = ['paypal', 'paystack', 'paypal_hosted'] as const;

  const failed = evaluatePaymentRecoveryAction({
    failedProvider: 'paypal',
    transactionStatus: 'failed',
    availableProviders: [...allProviders],
  });
  assert.equal(failed.allowNewAttempt, true);
  assert.equal(failed.mode, 'allow_failover');
  assert.deepEqual(failed.alternatives, ['paystack', 'paypal_hosted']);

  const cancelled = evaluatePaymentRecoveryAction({
    failedProvider: 'paystack',
    transactionStatus: 'cancelled',
    availableProviders: [...allProviders],
  });
  assert.equal(cancelled.allowNewAttempt, true);
  assert.equal(cancelled.mode, 'allow_failover');

  const initError = evaluatePaymentRecoveryAction({
    failedProvider: 'paypal',
    transactionStatus: 'init_error',
    availableProviders: [...allProviders],
  });
  assert.equal(initError.allowNewAttempt, true);

  // Uncertain / pending MUST verify before allowing a second charge
  const pending = evaluatePaymentRecoveryAction({
    failedProvider: 'paypal',
    transactionStatus: 'pending',
    availableProviders: [...allProviders],
  });
  assert.equal(pending.allowNewAttempt, false);
  assert.equal(pending.mode, 'verify_before_retry');

  const uncertain = evaluatePaymentRecoveryAction({
    failedProvider: 'paypal',
    transactionStatus: 'uncertain',
    availableProviders: [...allProviders],
  });
  assert.equal(uncertain.allowNewAttempt, false);
  assert.equal(uncertain.mode, 'verify_before_retry');

  // Already succeeded MUST NEVER charge again
  const succeeded = evaluatePaymentRecoveryAction({
    failedProvider: 'paypal',
    transactionStatus: 'succeeded',
    availableProviders: [...allProviders],
  });
  assert.equal(succeeded.allowNewAttempt, false);
  assert.equal(succeeded.mode, 'already_completed');
  assert.deepEqual(succeeded.alternatives, []);
});

test('buildProviderBreakdown tracks Paystack, PayPal REST API, and PayPal Hosted Checkout separately', () => {
  const breakdown = buildProviderBreakdown([
    {
      id: 1,
      creatorId: 1,
      supporterId: null,
      supporterEmail: '',
      providerPayerEmail: '',
      supporterName: '',
      isAnonymous: true,
      status: 'succeeded',
      providerCode: 'paystack',
      currencyCode: 'KES',
      grossAmountMinor: 50000,
      providerFeeMinor: 0,
      netAmountMinor: 50000,
      isFlagged: false,
      createdAt: new Date(),
    },
    {
      id: 2,
      creatorId: 1,
      supporterId: null,
      supporterEmail: '',
      providerPayerEmail: '',
      supporterName: '',
      isAnonymous: true,
      status: 'succeeded',
      providerCode: 'paypal',
      currencyCode: 'USD',
      grossAmountMinor: 1000,
      providerFeeMinor: 0,
      netAmountMinor: 1000,
      isFlagged: false,
      createdAt: new Date(),
    },
    {
      id: 3,
      creatorId: 1,
      supporterId: null,
      supporterEmail: '',
      providerPayerEmail: '',
      supporterName: '',
      isAnonymous: true,
      status: 'succeeded',
      providerCode: 'paypal_hosted',
      currencyCode: 'USD',
      grossAmountMinor: 1500,
      providerFeeMinor: 0,
      netAmountMinor: 1500,
      isFlagged: false,
      createdAt: new Date(),
    },
  ]);

  assert.equal(breakdown.length, 3);
  assert.equal(getProviderDisplayLabel('paystack'), 'Paystack');
  assert.equal(getProviderDisplayLabel('paypal'), 'PayPal REST API');
  assert.equal(getProviderDisplayLabel('paypal_hosted'), 'PayPal Hosted Checkout');

  const hosted = breakdown.find((p) => p.providerCode === 'paypal_hosted');
  assert.equal(hosted?.displayName, 'PayPal Hosted Checkout');
  assert.equal(hosted?.verifiedCount, 1);
  assert.equal(hosted?.volumeByCurrency.USD.grossMinor, 1500);
});

test('Currency formatting and lookup helpers safely handle undefined, null, empty, and non-finite values without throwing', () => {
  assert.equal(getIsoCurrency(undefined), null);
  assert.equal(getIsoCurrency(null), null);
  assert.equal(getIsoCurrency('   '), null);
  assert.equal(getCurrencySortRank(undefined), 99);
  assert.equal(getCurrencySortRank(null), 99);
  assert.equal(formatMinorAmount(1000, undefined), '$10');
  assert.equal(formatMinorAmount(Number.NaN, undefined), '$0');
  assert.equal(formatMajorAmount(25, null), '$25');
  assert.equal(formatMajorAmount(Number.NaN, ''), '$0');
});

// NEW FEATURE & SECURITY HARDENING TESTS

test('validateImageMagicBytes rejects spoofed extensions and accepts genuine JPEG/PNG/WebP headers', () => {
  const fakeHtml = Buffer.from('<html><script>alert(1)</script></html>', 'utf8');
  assert.equal(validateImageMagicBytes(fakeHtml, 'image/jpeg').valid, false);
  assert.equal(validateImageMagicBytes(fakeHtml, 'image/png').valid, false);
  assert.equal(validateImageMagicBytes(fakeHtml, 'image/webp').valid, false);

  const validJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(validateImageMagicBytes(validJpeg, 'image/jpeg').valid, true);

  const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  assert.equal(validateImageMagicBytes(validPng, 'image/png').valid, true);

  const validWebp = Buffer.from('RIFF\x00\x00\x00\x00WEBP', 'latin1');
  assert.equal(validateImageMagicBytes(validWebp, 'image/webp').valid, true);
});

test('Reserved slugs protect policy and admin paths from creator slug collisions', () => {
  assert.equal(RESERVED_SLUGS.has('policy'), true);
  assert.equal(RESERVED_SLUGS.has('refund-policy'), true);
  assert.equal(validateSlug('policy').valid, false);
  assert.equal(validateSlug('angelina-thai').valid, true);
  assert.equal(validateSlug('haley-monroe').valid, true);
});

test('Storage rejects uploads cleanly when Supabase credentials are missing instead of silent local fallback', async () => {
  const prevUrl = process.env.SUPABASE_URL;
  const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const prevFallback = process.env.ALLOW_LOCAL_IMAGE_FALLBACK;
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.ALLOW_LOCAL_IMAGE_FALLBACK;

  await assert.rejects(
    () =>
      storeCreatorImageFile({
        localFilePath: 'nonexistent-temp-upload.jpg',
        filename: 'test.jpg',
        mimeType: 'image/jpeg',
        creatorId: 1,
      }),
    (err: unknown) =>
      err instanceof StorageConfigurationError &&
      err.statusCode === 503 &&
      err.message.includes('SUPABASE_URL')
  );

  if (prevUrl !== undefined) process.env.SUPABASE_URL = prevUrl;
  if (prevKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
  if (prevFallback !== undefined) process.env.ALLOW_LOCAL_IMAGE_FALLBACK = prevFallback;
});

test('Contribution acknowledgement constants preserve voluntary wording and policy version', () => {
  assert.ok(CONTRIBUTION_POLICY_VERSION.length > 0);
  assert.match(CONTRIBUTION_ACKNOWLEDGEMENT_TEXT, /voluntary contribution/i);
  assert.match(CONTRIBUTION_ACKNOWLEDGEMENT_TEXT, /generally non-refundable/i);
  assert.match(CONTRIBUTION_ACKNOWLEDGEMENT_TEXT, /applicable law/i);
});

test('Telegram bot helpers verify webhook secret, paginate inline keyboards, and handle /start + creator selection', async () => {
  assert.equal(normalizeTelegramUsername('@GratiloBot'), 'GratiloBot');
  assert.equal(normalizeTelegramUsername('https://t.me/GratiloBot'), 'GratiloBot');
  assert.equal(verifyTelegramWebhookSecret('my-secret', 'my-secret'), true);
  assert.equal(verifyTelegramWebhookSecret('wrong', 'my-secret'), false);
  assert.equal(verifyTelegramWebhookSecret(undefined, 'my-secret'), false);

  assert.deepEqual(parseTelegramCallbackData('page:2'), { type: 'page', page: 2 });
  assert.deepEqual(parseTelegramCallbackData('creator:angelina-thai'), {
    type: 'creator',
    slug: 'angelina-thai',
  });
  assert.deepEqual(parseTelegramCallbackData('photos:sierra'), {
    type: 'photos',
    slug: 'sierra',
  });
  assert.equal(parseTelegramCallbackData('bad:payload!'), null);

  const sampleCreators = Array.from({ length: 8 }, (_, idx) => ({
    id: idx + 1,
    name: `Creator ${idx + 1}`,
    slug: `creator-${idx + 1}`,
    shortIntro: `Short intro ${idx + 1}`,
    bio: `Bio ${idx + 1}`,
    images: [{ url: 'https://example.supabase.co/storage/v1/object/public/creator-images/p.jpg', altText: 'p', isPrimary: true }],
  }));

  const page0 = buildCreatorDiscoveryKeyboard(sampleCreators, 0, 6);
  assert.equal(page0.totalPages, 2);
  assert.equal(page0.inline_keyboard.length, 7); // 6 creators + Next Page row
  assert.equal(page0.inline_keyboard[6][0].callback_data, 'page:1');

  const profileKb = buildCreatorProfileKeyboard({
    slug: 'alexa',
    creatorName: 'Alexa',
    baseUrl: 'https://gratilo.co.ke',
    extraPhotosCount: 2,
  });
  assert.equal(profileKb[0][0].url, 'https://gratilo.co.ke/alexa');
  assert.equal(profileKb[1][0].callback_data, 'photos:alexa');
  assert.equal(profileKb[2][0].callback_data, 'page:0');

  const calls: Array<{ method: string; body: Record<string, unknown> }> = [];
  const deps = {
    listPublishedCreators: async () => sampleCreators,
    getPublishedCreatorBySlug: async (slug: string) =>
      sampleCreators.find((c) => c.slug === slug) || null,
    sendTelegram: async (method: string, body: Record<string, unknown>) => {
      calls.push({ method, body });
      return { ok: true };
    },
  };

  const startRes = await handleTelegramUpdate(
    { message: { text: '/start', chat: { id: 1001 } } },
    'https://gratilo.co.ke',
    deps
  );
  assert.equal(startRes.action, 'start_list');
  assert.equal(calls[0].method, 'sendMessage');

  calls.length = 0;
  const selectRes = await handleTelegramUpdate(
    {
      callback_query: {
        id: 'cb1',
        data: 'creator:creator-1',
        message: { message_id: 10, chat: { id: 1002 } },
      },
    },
    'https://gratilo.co.ke',
    deps
  );
  assert.equal(selectRes.action, 'creator:creator-1:photo');
  assert.equal(calls.some((c) => c.method === 'sendPhoto'), true);
});
