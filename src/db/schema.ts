import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';

export interface StaffPermissions {
  canCreateCreators: boolean;
  canEditCreators: boolean;
  canManageImages: boolean;
  canViewTransactions: boolean;
  canManageCategories: boolean;
}

export interface CreatorSocialLinks {
  telegram?: string;
  instagram?: string;
  x?: string;
  website?: string;
}

export interface CustomCategoryOverride {
  name: string;
  description?: string;
  suggestedAmountMajor?: number;
}

export interface CreatorPayPalHostedConfig {
  enabled?: boolean;
  hostedButtonId?: string;
  hostedPaymentUrl?: string;
  currencyCode?: string;
  pricingMode?: 'fixed' | 'customer_set';
  fixedAmountMajor?: number | null;
  qrCodeImageUrl?: string | null;
  label?: string;
}

// 1. profiles — synced with Firebase Auth UID
export const profiles = pgTable('profiles', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull().unique(),
  displayName: text('display_name').notNull().default(''),
  avatarUrl: text('avatar_url'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 2. roles — OWNER / SUPER ADMIN and STAFF / CREATOR MANAGER
export const roles = pgTable('roles', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(), // 'owner' | 'staff'
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 3. permissions — canonical permission catalog
export const permissions = pgTable('permissions', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
});

// 4. admin_users — platform owner / super admin records
export const adminUsers = pgTable('admin_users', {
  id: serial('id').primaryKey(),
  profileId: integer('profile_id')
    .references(() => profiles.id, { onDelete: 'restrict' })
    .notNull()
    .unique(),
  roleId: integer('role_id')
    .references(() => roles.id, { onDelete: 'restrict' })
    .notNull(),
  isPrimaryOwner: boolean('is_primary_owner').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 5. staff_users — delegated creator managers with configurable permissions
export const staffUsers = pgTable(
  'staff_users',
  {
    id: serial('id').primaryKey(),
    profileId: integer('profile_id').references(() => profiles.id, {
      onDelete: 'set null',
    }),
    email: text('email').notNull().unique(),
    displayName: text('display_name').notNull().default(''),
    roleId: integer('role_id')
      .references(() => roles.id, { onDelete: 'restrict' })
      .notNull(),
    permissionsJson: jsonb('permissions_json')
      .$type<StaffPermissions>()
      .notNull()
      .default({
        canCreateCreators: true,
        canEditCreators: true,
        canManageImages: true,
        canViewTransactions: false,
        canManageCategories: false,
      }),
    isActive: boolean('is_active').notNull().default(true),
    invitedByEmail: text('invited_by_email').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('staff_users_email_idx').on(table.email)]
);

// 6. creator_profiles — individual public pages (domain.com/:slug)
export const creatorProfiles = pgTable(
  'creator_profiles',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    shortIntro: text('short_intro').notNull(),
    bio: text('bio').notNull().default(''),
    welcomeMessage: text('welcome_message').notNull().default(''),
    preferredWording: text('preferred_wording')
      .notNull()
      .default('Send appreciation'),
    suggestedAmountsJson: jsonb('suggested_amounts_json')
      .$type<Record<string, number[]> | null>()
      .default(null),
    customCategoriesJson: jsonb('custom_categories_json')
      .$type<CustomCategoryOverride[] | null>()
      .default(null),
    socialLinksJson: jsonb('social_links_json')
      .$type<CreatorSocialLinks>()
      .notNull()
      .default({}),
    paypalHostedConfigJson: jsonb('paypal_hosted_config_json')
      .$type<CreatorPayPalHostedConfig | null>()
      .default(null),
    status: text('status').notNull().default('active'), // 'active' | 'inactive' | 'archived'
    deletedAt: timestamp('deleted_at'),
    createdByEmail: text('created_by_email').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('creator_profiles_slug_uidx').on(table.slug),
    index('creator_profiles_status_idx').on(table.status),
  ]
);

// 7. creator_images — 1 to 5 images per creator, strictly scoped to creator_id
export const creatorImages = pgTable(
  'creator_images',
  {
    id: serial('id').primaryKey(),
    creatorId: integer('creator_id')
      .references(() => creatorProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    url: text('url').notNull(),
    altText: text('alt_text').notNull().default(''),
    isPrimary: boolean('is_primary').notNull().default(false),
    displayOrder: integer('display_order').notNull().default(0),
    mimeType: text('mime_type').notNull().default('image/jpeg'),
    sizeBytes: integer('size_bytes').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('creator_images_creator_idx').on(table.creatorId)]
);

// 8. appreciation_categories — warm, configurable appreciation gestures
export const appreciationCategories = pgTable(
  'appreciation_categories',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    description: text('description').notNull().default(''),
    iconKey: text('icon_key').notNull().default('heart'),
    suggestedAmountMajor: integer('suggested_amount_major').notNull().default(500),
    defaultCurrency: text('default_currency').notNull().default('KES'),
    displayOrder: integer('display_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('appreciation_categories_order_idx').on(table.displayOrder)]
);

// 9. payment_providers — public config & integration health (NEVER stores secret keys)
export const paymentProviders = pgTable('payment_providers', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(), // 'paystack' | 'paypal'
  displayName: text('display_name').notNull(),
  isEnabled: boolean('is_enabled').notNull().default(false),
  mode: text('mode').notNull().default('test'), // 'test' | 'live'
  publicConfigJson: jsonb('public_config_json')
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  webhookConfigured: boolean('webhook_configured').notNull().default(false),
  healthStatus: text('health_status').notNull().default('unverified'), // 'healthy' | 'needs_configuration' | 'unverified' | 'error'
  lastHealthCheckAt: timestamp('last_health_check_at'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 10. supported_currencies — dynamic ISO 4217 capabilities per provider
export const supportedCurrencies = pgTable(
  'supported_currencies',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull(),
    providerCode: text('provider_code').notNull(), // 'paystack' | 'paypal'
    name: text('name').notNull(),
    symbol: text('symbol').notNull(),
    minorUnitDecimals: integer('minor_unit_decimals').notNull().default(2),
    minAmountMajor: integer('min_amount_major').notNull().default(100),
    maxAmountMajor: integer('max_amount_major').notNull().default(500000),
    processingCurrency: text('processing_currency').notNull(),
    settlementCurrency: text('settlement_currency').notNull().default('KES'),
    isEnabled: boolean('is_enabled').notNull().default(true),
    displayOrder: integer('display_order').notNull().default(0),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('supported_currencies_code_provider_uidx').on(
      table.code,
      table.providerCode
    ),
  ]
);

// 11. supporters — normalized customer/supporter directory (never auto-exposed publicly)
export const supporters = pgTable(
  'supporters',
  {
    id: serial('id').primaryKey(),
    normalizedEmail: text('normalized_email').unique(),
    displayName: text('display_name').notNull().default(''),
    providerPayerName: text('provider_payer_name').notNull().default(''),
    internalNotes: text('internal_notes').notNull().default(''),
    isFlagged: boolean('is_flagged').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('supporters_email_idx').on(table.normalizedEmail)]
);

// 12. tip_transactions — every tip attributed to creator, NEVER cascade-deleted
export const tipTransactions = pgTable(
  'tip_transactions',
  {
    id: serial('id').primaryKey(),
    reference: text('reference').notNull().unique(),
    creatorId: integer('creator_id')
      .references(() => creatorProfiles.id, { onDelete: 'restrict' })
      .notNull(),
    supporterId: integer('supporter_id').references(() => supporters.id, {
      onDelete: 'set null',
    }),
    categoryId: integer('category_id').references(
      () => appreciationCategories.id,
      { onDelete: 'set null' }
    ),
    categoryNameSnapshot: text('category_name_snapshot')
      .notNull()
      .default('Show appreciation'),
    paymentDescription: text('payment_description').notNull().default(''),
    supporterName: text('supporter_name').notNull().default(''),
    supporterEmail: text('supporter_email').notNull().default(''),
    providerPayerName: text('provider_payer_name').notNull().default(''),
    providerPayerEmail: text('provider_payer_email').notNull().default(''),
    isAnonymous: boolean('is_anonymous').notNull().default(false),
    message: text('message').notNull().default(''),
    moderationStatus: text('moderation_status').notNull().default('approved'), // 'approved' | 'flagged' | 'hidden'
    amountMinor: integer('amount_minor').notNull(),
    currencyCode: text('currency_code').notNull(),
    processingCurrency: text('processing_currency').notNull(),
    settlementCurrency: text('settlement_currency').notNull().default('KES'),
    providerCode: text('provider_code').notNull().default('paystack'),
    providerReference: text('provider_reference').unique(),
    providerTransactionId: text('provider_transaction_id'),
    paymentMethod: text('payment_method').notNull().default('pending'),
    status: text('status').notNull().default('pending'), // 'pending' | 'succeeded' | 'failed' | 'cancelled' | 'refunded'
    grossAmountMinor: integer('gross_amount_minor').notNull(),
    providerFeeMinor: integer('provider_fee_minor').notNull().default(0),
    netAmountMinor: integer('net_amount_minor').notNull().default(0),
    verificationSource: text('verification_source').notNull().default('none'), // 'none' | 'paystack_verify' | 'paystack_webhook' | 'paypal_capture' | 'paypal_verify' | 'paypal_webhook' | 'paypal_hosted_webhook' | 'paypal_hosted_capture_verify'
    attributionMode: text('attribution_mode').notNull().default('direct_api'), // 'direct_api' | 'creator_dedicated_button' | 'shared_hosted_button' | 'unattributed_hosted_capture'
    recoveryFromReference: text('recovery_from_reference'),
    acknowledgementAccepted: boolean('acknowledgement_accepted')
      .notNull()
      .default(false),
    acknowledgementAcceptedAt: timestamp('acknowledgement_accepted_at'),
    acknowledgementPolicyVersion: text('acknowledgement_policy_version')
      .notNull()
      .default(''),
    verifiedAt: timestamp('verified_at'),
    completedAt: timestamp('completed_at'),
    isFlagged: boolean('is_flagged').notNull().default(false),
    flagReason: text('flag_reason').notNull().default(''),
    flaggedByEmail: text('flagged_by_email').notNull().default(''),
    flaggedAt: timestamp('flagged_at'),
    metadataJson: jsonb('metadata_json')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('tip_transactions_creator_idx').on(table.creatorId),
    index('tip_transactions_supporter_idx').on(table.supporterId),
    index('tip_transactions_provider_idx').on(table.providerCode),
    index('tip_transactions_currency_idx').on(table.currencyCode),
    index('tip_transactions_status_idx').on(table.status),
    index('tip_transactions_created_idx').on(table.createdAt),
    uniqueIndex('tip_transactions_reference_uidx').on(table.reference),
  ]
);

// 13. transaction_notes — internal administrative notes on individual transactions
export const transactionNotes = pgTable(
  'transaction_notes',
  {
    id: serial('id').primaryKey(),
    transactionId: integer('transaction_id')
      .references(() => tipTransactions.id, { onDelete: 'cascade' })
      .notNull(),
    authorEmail: text('author_email').notNull(),
    authorRole: text('author_role').notNull().default('owner'),
    note: text('note').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('transaction_notes_tx_idx').on(table.transactionId)]
);

// 14. payment_events — idempotent webhook & verification audit log
export const paymentEvents = pgTable(
  'payment_events',
  {
    id: serial('id').primaryKey(),
    transactionId: integer('transaction_id').references(
      () => tipTransactions.id,
      { onDelete: 'restrict' }
    ),
    providerCode: text('provider_code').notNull(),
    eventType: text('event_type').notNull(),
    providerEventId: text('provider_event_id').notNull().unique(),
    signatureValid: boolean('signature_valid').notNull().default(false),
    payloadJson: jsonb('payload_json')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    processedAt: timestamp('processed_at').defaultNow().notNull(),
  },
  (table) => [index('payment_events_tx_idx').on(table.transactionId)]
);

// 15. platform_settings — centralized brand configuration
export const platformSettings = pgTable('platform_settings', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(), // 'brand'
  siteName: text('site_name').notNull().default('Gratilo'),
  domain: text('domain').notNull().default('gratilo.co.ke'),
  tagline: text('tagline')
    .notNull()
    .default('Thoughtful appreciation for the creators you admire.'),
  contactEmail: text('contact_email').notNull().default('hello@gratilo.co.ke'),
  primaryColor: text('primary_color').notNull().default('#1B4332'),
  defaultCurrency: text('default_currency').notNull().default('USD'),
  defaultSuggestedAmountsJson: jsonb('default_suggested_amounts_json')
    .$type<Record<string, number[]>>()
    .notNull()
    .default({
      USD: [5, 15, 30, 50],
      EUR: [5, 15, 25, 50],
      GBP: [5, 15, 25, 50],
      KES: [500, 1500, 3000, 5000],
      CAD: [10, 20, 40, 75],
    }),
  updatedByEmail: text('updated_by_email').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 16. audit_logs — immutable record of administrative & staff actions
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    actorUid: text('actor_uid').notNull().default(''),
    actorEmail: text('actor_email').notNull(),
    actorRole: text('actor_role').notNull(),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id').notNull().default(''),
    detailsJson: jsonb('details_json')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    ipAddress: text('ip_address').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('audit_logs_created_idx').on(table.createdAt)]
);

// Relations
export const creatorProfilesRelations = relations(
  creatorProfiles,
  ({ many }) => ({
    images: many(creatorImages),
    transactions: many(tipTransactions),
  })
);

export const creatorImagesRelations = relations(creatorImages, ({ one }) => ({
  creator: one(creatorProfiles, {
    fields: [creatorImages.creatorId],
    references: [creatorProfiles.id],
  }),
}));

export const supportersRelations = relations(supporters, ({ many }) => ({
  transactions: many(tipTransactions),
}));

export const tipTransactionsRelations = relations(
  tipTransactions,
  ({ one, many }) => ({
    creator: one(creatorProfiles, {
      fields: [tipTransactions.creatorId],
      references: [creatorProfiles.id],
    }),
    supporter: one(supporters, {
      fields: [tipTransactions.supporterId],
      references: [supporters.id],
    }),
    category: one(appreciationCategories, {
      fields: [tipTransactions.categoryId],
      references: [appreciationCategories.id],
    }),
    events: many(paymentEvents),
    notes: many(transactionNotes),
  })
);

export const transactionNotesRelations = relations(transactionNotes, ({ one }) => ({
  transaction: one(tipTransactions, {
    fields: [transactionNotes.transactionId],
    references: [tipTransactions.id],
  }),
}));

export const paymentEventsRelations = relations(paymentEvents, ({ one }) => ({
  transaction: one(tipTransactions, {
    fields: [paymentEvents.transactionId],
    references: [tipTransactions.id],
  }),
}));
