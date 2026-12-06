import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { db, pool } from '../src/db/index.ts';
import {
  appreciationCategories,
  creatorImages,
  creatorProfiles,
  paymentProviders,
  platformSettings,
  roles,
  supportedCurrencies,
  tipTransactions,
} from '../src/db/schema.ts';
import { storeCreatorImageFile } from '../src/server/storage.ts';
import { DEFAULT_PAYPAL_HOSTED_CONFIG } from '../src/utils/paymentRecovery.ts';

async function seedRoles() {
  const baselineRoles = [
    {
      code: 'owner',
      name: 'Owner / Super Admin',
      description: 'Full platform, financial, staff, and payment administration access.',
    },
    {
      code: 'staff',
      name: 'Staff / Creator Manager',
      description: 'Delegated creator onboarding and photo management access.',
    },
  ];
  for (const role of baselineRoles) {
    await db
      .insert(roles)
      .values(role)
      .onConflictDoNothing({ target: roles.code });
  }
}

async function seedBrandSettings() {
  await db
    .insert(platformSettings)
    .values({
      key: 'brand',
      siteName: 'Gratilo',
      domain: 'gratilo.co.ke',
      tagline: 'Thoughtful appreciation for the creators you admire.',
      contactEmail: 'hello@gratilo.co.ke',
      primaryColor: '#1B4332',
      defaultCurrency: 'USD',
      defaultSuggestedAmountsJson: {
        KES: [500, 1500, 3000, 5000],
        USD: [5, 15, 30, 50],
      },
      updatedByEmail: process.env.OWNER_EMAIL || 'gmuraguri75@gmail.com',
    })
    .onConflictDoNothing({ target: platformSettings.key });
}

async function seedCategories(): Promise<Map<string, number>> {
  const categories = [
    {
      name: 'Send some love',
      slug: 'send-some-love',
      description: 'A warm gesture to brighten the day',
      iconKey: 'heart',
      suggestedAmountMajor: 500,
      defaultCurrency: 'KES',
      displayOrder: 1,
      isActive: true,
    },
    {
      name: 'Buy me lunch',
      slug: 'buy-me-lunch',
      description: 'Treat me to a favourite midday meal',
      iconKey: 'coffee',
      suggestedAmountMajor: 1500,
      defaultCurrency: 'KES',
      displayOrder: 2,
      isActive: true,
    },
    {
      name: 'Send a little gift',
      slug: 'send-a-little-gift',
      description: 'Something thoughtful just because',
      iconKey: 'gift',
      suggestedAmountMajor: 3000,
      defaultCurrency: 'KES',
      displayOrder: 3,
      isActive: true,
    },
    {
      name: 'Brighten my day',
      slug: 'brighten-my-day',
      description: 'A spontaneous smile from afar',
      iconKey: 'sparkles',
      suggestedAmountMajor: 1000,
      defaultCurrency: 'KES',
      displayOrder: 4,
      isActive: true,
    },
    {
      name: 'A little something special',
      slug: 'a-little-something-special',
      description: 'Make an afternoon truly memorable',
      iconKey: 'star',
      suggestedAmountMajor: 5000,
      defaultCurrency: 'KES',
      displayOrder: 5,
      isActive: true,
    },
  ];

  const categoryIds = new Map<string, number>();
  for (const cat of categories) {
    await db
      .insert(appreciationCategories)
      .values(cat)
      .onConflictDoNothing({ target: appreciationCategories.slug });
    const [row] = await db
      .select()
      .from(appreciationCategories)
      .where(eq(appreciationCategories.slug, cat.slug));
    if (row) {
      categoryIds.set(cat.name, row.id);
    }
  }
  return categoryIds;
}

async function seedPaymentProvidersAndCurrencies() {
  const pausedReason =
    'PayPal checkout is temporarily unavailable while verification is being completed. Please use Card, M-Pesa & Bank (Paystack).';

  const providers = [
    {
      code: 'paystack',
      displayName: 'Paystack',
      isEnabled: true,
      mode: 'live',
      publicConfigJson: {
        verificationModel: 'server_api_and_webhook',
        channels: ['card', 'mobile_money', 'bank'],
      },
      webhookConfigured: true,
      healthStatus: 'healthy',
      lastHealthCheckAt: new Date(),
    },
    {
      code: 'paypal',
      displayName: 'PayPal REST API',
      isEnabled: true,
      mode: 'live',
      publicConfigJson: {
        verificationModel: 'webhook_and_capture_verify',
        channels: ['paypal', 'card'],
        temporarilyUnavailable: true,
        unavailableReason: pausedReason,
      },
      webhookConfigured: true,
      healthStatus: 'unverified',
      lastHealthCheckAt: null,
    },
    {
      code: 'paypal_hosted',
      displayName: 'PayPal Hosted Checkout',
      isEnabled: true,
      mode: 'live',
      publicConfigJson: {
        ...DEFAULT_PAYPAL_HOSTED_CONFIG,
        verificationModel: 'hosted_checkout_manual_reconcile',
        channels: ['paypal', 'card'],
        temporarilyUnavailable: true,
        unavailableReason: pausedReason,
      },
      webhookConfigured: false,
      healthStatus: 'unverified',
      lastHealthCheckAt: null,
    },
  ];

  for (const provider of providers) {
    await db
      .insert(paymentProviders)
      .values(provider)
      .onConflictDoNothing({ target: paymentProviders.code });
  }

  const currencies = [
    {
      code: 'USD',
      providerCode: 'paypal',
      name: 'US Dollar',
      symbol: '$',
      minorUnitDecimals: 2,
      minAmountMajor: 1,
      maxAmountMajor: 5000,
      processingCurrency: 'USD',
      settlementCurrency: 'USD',
      isEnabled: true,
      displayOrder: 1,
    },
    {
      code: 'EUR',
      providerCode: 'paypal',
      name: 'Euro',
      symbol: '€',
      minorUnitDecimals: 2,
      minAmountMajor: 1,
      maxAmountMajor: 5000,
      processingCurrency: 'EUR',
      settlementCurrency: 'USD',
      isEnabled: true,
      displayOrder: 2,
    },
    {
      code: 'GBP',
      providerCode: 'paypal',
      name: 'British Pound',
      symbol: '£',
      minorUnitDecimals: 2,
      minAmountMajor: 1,
      maxAmountMajor: 5000,
      processingCurrency: 'GBP',
      settlementCurrency: 'USD',
      isEnabled: true,
      displayOrder: 3,
    },
    {
      code: 'USD',
      providerCode: 'paystack',
      name: 'US Dollar',
      symbol: '$',
      minorUnitDecimals: 2,
      minAmountMajor: 1,
      maxAmountMajor: 5000,
      processingCurrency: 'USD',
      settlementCurrency: 'KES',
      isEnabled: true,
      displayOrder: 1,
    },
    {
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
      displayOrder: 4,
    },
  ];

  for (const cur of currencies) {
    await db
      .insert(supportedCurrencies)
      .values(cur)
      .onConflictDoNothing({
        target: [supportedCurrencies.code, supportedCurrencies.providerCode],
      });
  }
}

async function seedSarahAndHistoricalTransactions(categoryIds: Map<string, number>) {
  let [sarah] = await db
    .select()
    .from(creatorProfiles)
    .where(eq(creatorProfiles.slug, 'sarah'));

  if (!sarah) {
    [sarah] = await db
      .insert(creatorProfiles)
      .values({
        name: 'Sarah',
        slug: 'sarah',
        shortIntro:
          'Lifestyle muse, travel storyteller, and Nairobi coffee enthusiast. Thank you for being part of my circle.',
        bio: 'Every note and gesture means more than you know. Whether it is a morning flat white before a shoot or a warm message from across the globe, your appreciation keeps my creative days bright and grounded.',
        welcomeMessage:
          'So glad you stopped by — leave a little note if you feel like saying hello.',
        preferredWording: 'Send Sarah appreciation',
        suggestedAmountsJson: {
          KES: [500, 1500, 3000, 5000],
          USD: [5, 15, 30, 50],
        },
        socialLinksJson: {
          telegram: 'https://t.me/sarah_circle',
        },
        status: 'active',
        createdByEmail: process.env.OWNER_EMAIL || 'gmuraguri75@gmail.com',
      })
      .returning();
    console.log('Seeded legacy creator: Sarah (/sarah)');
  }

  const existingSarahImages = await db
    .select()
    .from(creatorImages)
    .where(eq(creatorImages.creatorId, sarah.id));

  if (existingSarahImages.length === 0) {
    const sarahAssets = [
      {
        file: 'sarah_primary_1795304829425.jpg',
        altText: 'Sarah smiling at a sunlit cafe table with morning coffee',
        isPrimary: true,
        order: 0,
      },
      {
        file: 'sarah_gallery_2_1795304829787.jpg',
        altText: 'Golden hour coastal terrace coffee and linen journal',
        isPrimary: false,
        order: 1,
      },
      {
        file: 'sarah_gallery_3_1795304828057.jpg',
        altText: 'Sarah holding fresh white peonies by a sunlit window',
        isPrimary: false,
        order: 2,
      },
    ];

    const tempDir = path.resolve(process.cwd(), 'uploads', 'tmp-sync');
    fs.mkdirSync(tempDir, { recursive: true });

    for (const asset of sarahAssets) {
      const srcPath = path.resolve(process.cwd(), 'src', 'assets', 'images', asset.file);
      if (!fs.existsSync(srcPath)) continue;
      const stats = fs.statSync(srcPath);
      const tempCopy = path.join(tempDir, asset.file);
      fs.copyFileSync(srcPath, tempCopy);

      const stored = await storeCreatorImageFile({
        localFilePath: tempCopy,
        filename: asset.file,
        mimeType: 'image/jpeg',
        creatorId: sarah.id,
      });

      await db.insert(creatorImages).values({
        creatorId: sarah.id,
        url: stored.url,
        altText: asset.altText,
        isPrimary: asset.isPrimary,
        displayOrder: asset.order,
        mimeType: 'image/jpeg',
        sizeBytes: stats.size,
      });
      console.log(`  Uploaded Sarah image [${asset.order + 1}/3] -> ${stored.storageBackend}`);
    }
  }

  const sendLoveId = categoryIds.get('Send some love') ?? null;
  const buyLunchId = categoryIds.get('Buy me lunch') ?? null;

  const historicalTransactions = [
    {
      reference: 'GRT-SARAH-MX7YLNY7-C85837F6',
      creatorId: sarah.id,
      categoryId: sendLoveId,
      categoryNameSnapshot: 'Send some love',
      supporterName: '',
      supporterEmail: '',
      isAnonymous: true,
      message: '',
      moderationStatus: 'approved',
      amountMinor: 1500,
      currencyCode: 'USD',
      processingCurrency: 'USD',
      settlementCurrency: 'USD',
      providerCode: 'paypal',
      providerReference: null,
      providerTransactionId: null,
      paymentMethod: 'paypal checkout',
      status: 'failed',
      grossAmountMinor: 1500,
      providerFeeMinor: 0,
      netAmountMinor: 0,
      verificationSource: 'none',
      verifiedAt: null,
      completedAt: null,
      createdAt: new Date('2026-12-03T22:40:08+03:00'),
      updatedAt: new Date('2026-12-03T22:40:08+03:00'),
    },
    {
      reference: 'GRT-SARAH-MX7YK1JL-62EB3D04',
      creatorId: sarah.id,
      categoryId: sendLoveId,
      categoryNameSnapshot: 'Send some love',
      supporterName: '',
      supporterEmail: '',
      isAnonymous: true,
      message: '',
      moderationStatus: 'approved',
      amountMinor: 500,
      currencyCode: 'USD',
      processingCurrency: 'USD',
      settlementCurrency: 'USD',
      providerCode: 'paypal',
      providerReference: null,
      providerTransactionId: null,
      paymentMethod: 'paypal checkout',
      status: 'failed',
      grossAmountMinor: 500,
      providerFeeMinor: 0,
      netAmountMinor: 0,
      verificationSource: 'none',
      verifiedAt: null,
      completedAt: null,
      createdAt: new Date('2026-12-03T22:38:52+03:00'),
      updatedAt: new Date('2026-12-03T22:38:52+03:00'),
    },
    {
      reference: 'GRT-SARAH-MWR9C3L8-C1944368',
      creatorId: sarah.id,
      categoryId: buyLunchId,
      categoryNameSnapshot: 'Buy me lunch',
      supporterName: 'Supporter',
      supporterEmail: '',
      isAnonymous: true,
      message: 'Great 😃',
      moderationStatus: 'approved',
      amountMinor: 200,
      currencyCode: 'USD',
      processingCurrency: 'USD',
      settlementCurrency: 'USD',
      providerCode: 'paypal',
      providerReference: '8JJ31315S6412732T',
      providerTransactionId: '8J046675VS956184V',
      paymentMethod: 'paypal checkout',
      status: 'succeeded',
      grossAmountMinor: 200,
      providerFeeMinor: 37,
      netAmountMinor: 163,
      verificationSource: 'paypal_capture',
      verifiedAt: new Date('2026-11-22T06:13:43+03:00'),
      completedAt: new Date('2026-11-22T06:13:43+03:00'),
      createdAt: new Date('2026-11-22T06:08:32+03:00'),
      updatedAt: new Date('2026-11-22T06:13:43+03:00'),
    },
    {
      reference: 'GRT-SARAH-MWR95DPQ-BBEBDD0A',
      creatorId: sarah.id,
      categoryId: sendLoveId,
      categoryNameSnapshot: 'Send some love',
      supporterName: 'Supporter',
      supporterEmail: '',
      isAnonymous: true,
      message: '',
      moderationStatus: 'approved',
      amountMinor: 200,
      currencyCode: 'USD',
      processingCurrency: 'USD',
      settlementCurrency: 'USD',
      providerCode: 'paypal',
      providerReference: '8PJ23449V71615116',
      providerTransactionId: '8PJ23449V71615116',
      paymentMethod: 'paypal checkout',
      status: 'cancelled',
      grossAmountMinor: 200,
      providerFeeMinor: 0,
      netAmountMinor: 0,
      verificationSource: 'none',
      verifiedAt: null,
      completedAt: null,
      createdAt: new Date('2026-11-22T06:03:19+03:00'),
      updatedAt: new Date('2026-11-22T06:03:19+03:00'),
    },
    {
      reference: 'GRT-SARAH-MWR8YLA4-50A47D93',
      creatorId: sarah.id,
      categoryId: sendLoveId,
      categoryNameSnapshot: 'Send some love',
      supporterName: 'Supporter',
      supporterEmail: '',
      isAnonymous: true,
      message: '',
      moderationStatus: 'approved',
      amountMinor: 10000,
      currencyCode: 'KES',
      processingCurrency: 'KES',
      settlementCurrency: 'KES',
      providerCode: 'paystack',
      providerReference: 'GRT-SARAH-MWR8YLA4-50A47D93',
      providerTransactionId: 'GRT-SARAH-MWR8YLA4-50A47D93',
      paymentMethod: 'card',
      status: 'succeeded',
      grossAmountMinor: 10000,
      providerFeeMinor: 290,
      netAmountMinor: 9710,
      verificationSource: 'paystack_verify',
      verifiedAt: new Date('2026-11-22T06:01:04+03:00'),
      completedAt: new Date('2026-11-22T06:01:04+03:00'),
      createdAt: new Date('2026-11-22T05:58:02+03:00'),
      updatedAt: new Date('2026-11-22T06:01:04+03:00'),
    },
    {
      reference: 'GRT-SARAH-MWR3IW91-527A5B70',
      creatorId: sarah.id,
      categoryId: sendLoveId,
      categoryNameSnapshot: 'Send some love',
      supporterName: 'Supporter',
      supporterEmail: '',
      isAnonymous: true,
      message: '',
      moderationStatus: 'approved',
      amountMinor: 1500,
      currencyCode: 'USD',
      processingCurrency: 'USD',
      settlementCurrency: 'KES',
      providerCode: 'paystack',
      providerReference: null,
      providerTransactionId: null,
      paymentMethod: 'paystack checkout',
      status: 'pending',
      grossAmountMinor: 1500,
      providerFeeMinor: 0,
      netAmountMinor: 0,
      verificationSource: 'none',
      verifiedAt: null,
      completedAt: null,
      createdAt: new Date('2026-11-22T03:25:52+03:00'),
      updatedAt: new Date('2026-11-22T03:25:52+03:00'),
    },
  ];

  for (const tx of historicalTransactions) {
    await db
      .insert(tipTransactions)
      .values(tx)
      .onConflictDoNothing({ target: tipTransactions.reference });
  }
  console.log('Seeded/verified 6 historical transactions for Sarah.');
}

async function main() {
  await seedRoles();
  await seedBrandSettings();
  const categoryIds = await seedCategories();
  await seedPaymentProvidersAndCurrencies();
  await seedSarahAndHistoricalTransactions(categoryIds);
  console.log('Production baseline seed complete.');
  await pool.end();
}

main().catch(async (err) => {
  console.error('Baseline seed failed:', err);
  await pool.end().catch(() => undefined);
  process.exitCode = 1;
});
