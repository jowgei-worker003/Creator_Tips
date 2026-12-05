import { and, asc, desc, eq, gte, ilike, isNull, lte, or, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  appreciationCategories,
  auditLogs,
  creatorImages,
  creatorProfiles,
  paymentEvents,
  paymentProviders,
  platformSettings,
  roles,
  staffUsers,
  supportedCurrencies,
  supporters,
  tipTransactions,
  transactionNotes,
  type CreatorPayPalHostedConfig,
  type CreatorSocialLinks,
  type CustomCategoryOverride,
  type StaffPermissions,
} from './schema.ts';
import { DEFAULT_BRAND_CONFIG, type BrandConfig } from '../config/brand.ts';
import {
  getProviderDisplayLabel,
  resolveCreatorHostedPayPalConfig,
  type PlatformPayPalHostedConfig,
} from '../utils/paymentRecovery.ts';
import { MAX_CREATOR_IMAGES } from '../utils/validation.ts';
import {
  formatSupporterDisplayName,
  sortCurrenciesForDisplay,
} from '../utils/currency.ts';
import { isPlaceholderPayerEmail } from '../server/paystack.ts';
import {
  aggregateTotalsByCurrency,
  buildProviderBreakdown,
  buildRevenueTimeSeries,
  computeCountTrendPercent,
  countUniqueSupporters,
  extractAverageByCurrency,
  resolveDateRangeWindow,
} from '../server/analytics.ts';
import type { RecentActivityItemDTO } from '../types/index.ts';

function wrapDbError(context: string, error: unknown): Error {
  console.error(`DB error [${context}]:`, error);
  return new Error(`Unable to complete ${context}. Please try again.`, {
    cause: error,
  });
}

export async function getBrandSettings(): Promise<BrandConfig> {
  try {
    const [row] = await db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, 'brand'));

    if (!row) return DEFAULT_BRAND_CONFIG;

    return {
      siteName: row.siteName,
      domain: row.domain,
      tagline: row.tagline,
      contactEmail: row.contactEmail,
      primaryColor: row.primaryColor,
      defaultCurrency: row.defaultCurrency,
      defaultSuggestedAmounts: row.defaultSuggestedAmountsJson,
    };
  } catch (err) {
    throw wrapDbError('loading brand settings', err);
  }
}

export async function updateBrandSettings(
  updates: Partial<BrandConfig>,
  actorEmail: string
): Promise<BrandConfig> {
  try {
    const current = await getBrandSettings();
    const merged: BrandConfig = {
      siteName: updates.siteName?.trim() || current.siteName,
      domain: updates.domain?.trim() || current.domain,
      tagline: updates.tagline?.trim() || current.tagline,
      contactEmail: updates.contactEmail?.trim() || current.contactEmail,
      primaryColor: updates.primaryColor?.trim() || current.primaryColor,
      defaultCurrency:
        updates.defaultCurrency?.trim().toUpperCase() || current.defaultCurrency,
      defaultSuggestedAmounts:
        updates.defaultSuggestedAmounts || current.defaultSuggestedAmounts,
    };

    await db
      .insert(platformSettings)
      .values({
        key: 'brand',
        siteName: merged.siteName,
        domain: merged.domain,
        tagline: merged.tagline,
        contactEmail: merged.contactEmail,
        primaryColor: merged.primaryColor,
        defaultCurrency: merged.defaultCurrency,
        defaultSuggestedAmountsJson: merged.defaultSuggestedAmounts,
        updatedByEmail: actorEmail,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: {
          siteName: merged.siteName,
          domain: merged.domain,
          tagline: merged.tagline,
          contactEmail: merged.contactEmail,
          primaryColor: merged.primaryColor,
          defaultCurrency: merged.defaultCurrency,
          defaultSuggestedAmountsJson: merged.defaultSuggestedAmounts,
          updatedByEmail: actorEmail,
          updatedAt: new Date(),
        },
      });

    return merged;
  } catch (err) {
    throw wrapDbError('updating brand settings', err);
  }
}

export async function listPublishedCreatorsForBot(): Promise<
  Array<{
    id: number;
    name: string;
    slug: string;
    shortIntro: string;
    bio: string;
    images: Array<{ url: string; altText: string; isPrimary: boolean }>;
  }>
> {
  try {
    const creators = await db
      .select()
      .from(creatorProfiles)
      .where(
        and(
          eq(creatorProfiles.status, 'active'),
          isNull(creatorProfiles.deletedAt)
        )
      )
      .orderBy(asc(creatorProfiles.name), asc(creatorProfiles.id));

    if (creators.length === 0) return [];

    const allImages = await db
      .select()
      .from(creatorImages)
      .orderBy(desc(creatorImages.isPrimary), asc(creatorImages.displayOrder));

    const imagesByCreator = new Map<
      number,
      Array<{ url: string; altText: string; isPrimary: boolean }>
    >();
    for (const img of allImages) {
      const list = imagesByCreator.get(img.creatorId) || [];
      list.push({
        url: img.url,
        altText: img.altText,
        isPrimary: img.isPrimary,
      });
      imagesByCreator.set(img.creatorId, list);
    }

    return creators.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      shortIntro: c.shortIntro,
      bio: c.bio,
      images: imagesByCreator.get(c.id) || [],
    }));
  } catch (err) {
    throw wrapDbError('loading published creators for Telegram bot', err);
  }
}

export async function getPublishedCreatorForBotBySlug(slug: string) {
  try {
    const cleanSlug = slug.trim().toLowerCase();
    const [creator] = await db
      .select()
      .from(creatorProfiles)
      .where(
        and(
          eq(creatorProfiles.slug, cleanSlug),
          eq(creatorProfiles.status, 'active'),
          isNull(creatorProfiles.deletedAt)
        )
      );
    if (!creator) return null;

    const images = await db
      .select()
      .from(creatorImages)
      .where(eq(creatorImages.creatorId, creator.id))
      .orderBy(desc(creatorImages.isPrimary), asc(creatorImages.displayOrder));

    return {
      id: creator.id,
      name: creator.name,
      slug: creator.slug,
      shortIntro: creator.shortIntro,
      bio: creator.bio,
      images: images.map((img) => ({
        url: img.url,
        altText: img.altText,
        isPrimary: img.isPrimary,
      })),
    };
  } catch (err) {
    throw wrapDbError('loading Telegram creator profile', err);
  }
}

export async function getPublicCreatorBySlug(slug: string) {
  try {
    const cleanSlug = slug.trim().toLowerCase();
    const [creator] = await db
      .select()
      .from(creatorProfiles)
      .where(
        and(eq(creatorProfiles.slug, cleanSlug), isNull(creatorProfiles.deletedAt))
      );

    if (!creator || creator.status === 'archived') return null;

    // Strictly query ONLY this creator's images
    const images = await db
      .select()
      .from(creatorImages)
      .where(eq(creatorImages.creatorId, creator.id))
      .orderBy(desc(creatorImages.isPrimary), asc(creatorImages.displayOrder));

    const categories = await db
      .select()
      .from(appreciationCategories)
      .where(eq(appreciationCategories.isActive, true))
      .orderBy(asc(appreciationCategories.displayOrder), asc(appreciationCategories.id));

    const providers = await db
      .select()
      .from(paymentProviders)
      .where(eq(paymentProviders.isEnabled, true));

    const currencies = await db
      .select()
      .from(supportedCurrencies)
      .where(eq(supportedCurrencies.isEnabled, true))
      .orderBy(asc(supportedCurrencies.displayOrder), asc(supportedCurrencies.code));

    const brand = await getBrandSettings();

    // Filter currencies to ONLY those belonging to enabled providers, sorted USD -> EUR -> GBP -> KES
    const enabledProviderCodes = new Set(providers.map((p) => p.code));
    const availableCurrencies = sortCurrenciesForDisplay(
      currencies.filter((cur) => enabledProviderCodes.has(cur.providerCode))
    );

    const providerRank: Record<string, number> = {
      paypal: 1,
      paystack: 2,
      paypal_hosted: 3,
    };

    const safeProviders = providers
      .slice()
      .sort((a, b) => (providerRank[a.code] ?? 99) - (providerRank[b.code] ?? 99))
      .map((p) => {
        const isPayPalProvider = p.code === 'paypal' || p.code === 'paypal_hosted';
        const envPaused =
          isPayPalProvider && process.env.PAYPAL_TEMPORARILY_PAUSED === 'true';
        const dbPaused = Boolean(p.publicConfigJson?.temporarilyUnavailable);
        const temporarilyUnavailable = envPaused || dbPaused;
        const unavailableReason = temporarilyUnavailable
          ? (typeof p.publicConfigJson?.unavailableReason === 'string' &&
              p.publicConfigJson.unavailableReason.trim()) ||
            'PayPal checkout is temporarily unavailable while verification is being completed. Please use Card, M-Pesa & Bank (Paystack).'
          : undefined;

        if (p.code === 'paypal_hosted') {
          const hostedConfig = resolveCreatorHostedPayPalConfig({
            platformConfig: (p.publicConfigJson || {}) as Partial<PlatformPayPalHostedConfig>,
            creatorOverride: creator.paypalHostedConfigJson,
            creatorName: creator.name,
          });
          return {
            code: p.code,
            displayName: p.displayName,
            mode: p.mode,
            verificationModel:
              (p.publicConfigJson?.verificationModel as string) || 'webhook_and_capture_verify',
            channels: (p.publicConfigJson?.channels as string[]) || ['paypal', 'card'],
            temporarilyUnavailable,
            unavailableReason,
            hostedConfig,
          };
        }
        return {
          code: p.code,
          displayName: p.displayName,
          mode: p.mode,
          verificationModel:
            (p.publicConfigJson?.verificationModel as string) || 'server_api_and_webhook',
          channels: (p.publicConfigJson?.channels as string[]) || [],
          temporarilyUnavailable,
          unavailableReason,
        };
      })
      .filter((p) => (p.code === 'paypal_hosted' ? Boolean(p.hostedConfig?.available) : true));

    return {
      creator: {
        id: creator.id,
        name: creator.name,
        slug: creator.slug,
        shortIntro: creator.shortIntro,
        bio: creator.bio,
        welcomeMessage: creator.welcomeMessage,
        preferredWording: creator.preferredWording,
        suggestedAmounts: creator.suggestedAmountsJson,
        customCategories: creator.customCategoriesJson,
        socialLinks: creator.socialLinksJson,
        status: creator.status,
      },
      images,
      categories,
      providers: safeProviders,
      currencies: availableCurrencies,
      brand,
    };
  } catch (err) {
    throw wrapDbError('loading creator page', err);
  }
}

export async function listAdminCreators() {
  try {
    const creators = await db
      .select()
      .from(creatorProfiles)
      .orderBy(desc(creatorProfiles.createdAt));

    const allImages = await db
      .select()
      .from(creatorImages)
      .orderBy(desc(creatorImages.isPrimary), asc(creatorImages.displayOrder));

    const txRows = await db
      .select({
        creatorId: tipTransactions.creatorId,
        status: tipTransactions.status,
        currencyCode: tipTransactions.currencyCode,
        amountMinor: tipTransactions.amountMinor,
        createdAt: tipTransactions.createdAt,
      })
      .from(tipTransactions);

    const imagesByCreator = new Map<number, typeof allImages>();
    for (const img of allImages) {
      const list = imagesByCreator.get(img.creatorId) || [];
      list.push(img);
      imagesByCreator.set(img.creatorId, list);
    }

    return creators.map((c) => {
      const creatorTxs = txRows.filter((t) => t.creatorId === c.id);
      const succeeded = creatorTxs.filter((t) => t.status === 'succeeded');
      const currencyTotals: Record<string, number> = {};
      for (const tx of succeeded) {
        currencyTotals[tx.currencyCode] =
          (currencyTotals[tx.currencyCode] || 0) + tx.amountMinor;
      }
      const mostRecent = creatorTxs
        .slice()
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];

      return {
        ...c,
        images: imagesByCreator.get(c.id) || [],
        stats: {
          totalTransactions: creatorTxs.length,
          successfulTips: succeeded.length,
          attributedTotalsByCurrencyMinor: currencyTotals,
          currenciesUsed: Object.keys(currencyTotals),
          mostRecentTransactionAt: mostRecent ? mostRecent.createdAt.toISOString() : null,
        },
      };
    });
  } catch (err) {
    throw wrapDbError('listing creators', err);
  }
}

export async function createCreatorProfile(input: {
  name: string;
  slug: string;
  shortIntro: string;
  bio?: string;
  welcomeMessage?: string;
  preferredWording?: string;
  suggestedAmountsJson?: Record<string, number[]> | null;
  customCategoriesJson?: CustomCategoryOverride[] | null;
  socialLinksJson?: CreatorSocialLinks;
  paypalHostedConfigJson?: CreatorPayPalHostedConfig | null;
  status?: 'active' | 'inactive' | 'archived';
  createdByEmail: string;
}) {
  try {
    const [existing] = await db
      .select({ id: creatorProfiles.id })
      .from(creatorProfiles)
      .where(eq(creatorProfiles.slug, input.slug));

    if (existing) {
      return { conflict: true as const, creator: null };
    }

    const [created] = await db
      .insert(creatorProfiles)
      .values({
        name: input.name,
        slug: input.slug,
        shortIntro: input.shortIntro,
        bio: input.bio || '',
        welcomeMessage: input.welcomeMessage || '',
        preferredWording: input.preferredWording || `Send ${input.name} appreciation`,
        suggestedAmountsJson: input.suggestedAmountsJson ?? null,
        customCategoriesJson: input.customCategoriesJson ?? null,
        socialLinksJson: input.socialLinksJson ?? {},
        paypalHostedConfigJson: input.paypalHostedConfigJson ?? null,
        status: input.status || 'active',
        createdByEmail: input.createdByEmail,
      })
      .returning();

    return { conflict: false as const, creator: created };
  } catch (err) {
    throw wrapDbError('creating creator profile', err);
  }
}

export async function updateCreatorProfile(
  id: number,
  updates: {
    name?: string;
    slug?: string;
    shortIntro?: string;
    bio?: string;
    welcomeMessage?: string;
    preferredWording?: string;
    suggestedAmountsJson?: Record<string, number[]> | null;
    customCategoriesJson?: CustomCategoryOverride[] | null;
    socialLinksJson?: CreatorSocialLinks;
    paypalHostedConfigJson?: CreatorPayPalHostedConfig | null;
    status?: 'active' | 'inactive' | 'archived';
    deletedAt?: Date | null;
  }
) {
  try {
    if (updates.slug) {
      const [conflictRow] = await db
        .select({ id: creatorProfiles.id })
        .from(creatorProfiles)
        .where(eq(creatorProfiles.slug, updates.slug));
      if (conflictRow && conflictRow.id !== id) {
        return { conflict: true as const, creator: null };
      }
    }

    const [updated] = await db
      .update(creatorProfiles)
      .set({
        ...updates,
        updatedAt: new Date(),
      })
      .where(eq(creatorProfiles.id, id))
      .returning();

    return { conflict: false as const, creator: updated || null };
  } catch (err) {
    throw wrapDbError('updating creator profile', err);
  }
}

export async function deleteOrArchiveCreatorSafely(id: number) {
  try {
    const [txCountRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(tipTransactions)
      .where(eq(tipTransactions.creatorId, id));

    const hasTransactions = (txCountRow?.count || 0) > 0;
    if (hasTransactions) {
      const [archived] = await db
        .update(creatorProfiles)
        .set({
          status: 'archived',
          deletedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(creatorProfiles.id, id))
        .returning();

      return {
        mode: 'soft_archived' as const,
        creator: archived || null,
        reason:
          'This creator has historical transaction records. To preserve financial integrity, the profile was safely archived instead of permanently deleted.',
      };
    }

    const [deleted] = await db
      .delete(creatorProfiles)
      .where(eq(creatorProfiles.id, id))
      .returning();

    return {
      mode: 'hard_deleted' as const,
      creator: deleted || null,
      reason: 'Creator profile permanently removed (no financial records existed).',
    };
  } catch (err) {
    throw wrapDbError('deleting creator profile', err);
  }
}

export async function getCreatorImages(creatorId: number) {
  try {
    return await db
      .select()
      .from(creatorImages)
      .where(eq(creatorImages.creatorId, creatorId))
      .orderBy(desc(creatorImages.isPrimary), asc(creatorImages.displayOrder));
  } catch (err) {
    throw wrapDbError('loading creator images', err);
  }
}

export async function addCreatorImage(params: {
  creatorId: number;
  url: string;
  altText: string;
  mimeType: string;
  sizeBytes: number;
  makePrimary?: boolean;
}) {
  try {
    const existing = await getCreatorImages(params.creatorId);
    if (existing.length >= MAX_CREATOR_IMAGES) {
      return { limitExceeded: true as const, image: null };
    }

    const shouldBePrimary = params.makePrimary || existing.length === 0;
    if (shouldBePrimary) {
      await db
        .update(creatorImages)
        .set({ isPrimary: false, updatedAt: new Date() })
        .where(eq(creatorImages.creatorId, params.creatorId));
    }

    const [created] = await db
      .insert(creatorImages)
      .values({
        creatorId: params.creatorId,
        url: params.url,
        altText: params.altText,
        isPrimary: shouldBePrimary,
        displayOrder: shouldBePrimary ? 0 : existing.length,
        mimeType: params.mimeType,
        sizeBytes: params.sizeBytes,
      })
      .returning();

    return { limitExceeded: false as const, image: created };
  } catch (err) {
    throw wrapDbError('adding creator image', err);
  }
}

export async function setPrimaryCreatorImage(creatorId: number, imageId: number) {
  try {
    const [target] = await db
      .select()
      .from(creatorImages)
      .where(
        and(eq(creatorImages.id, imageId), eq(creatorImages.creatorId, creatorId))
      );
    if (!target) return null;

    await db
      .update(creatorImages)
      .set({ isPrimary: false, updatedAt: new Date() })
      .where(eq(creatorImages.creatorId, creatorId));

    const [updated] = await db
      .update(creatorImages)
      .set({ isPrimary: true, displayOrder: 0, updatedAt: new Date() })
      .where(eq(creatorImages.id, imageId))
      .returning();

    return updated;
  } catch (err) {
    throw wrapDbError('setting primary creator image', err);
  }
}

export async function replaceCreatorImage(
  creatorId: number,
  imageId: number,
  data: { url: string; altText?: string; mimeType: string; sizeBytes: number }
) {
  try {
    const [previous] = await db
      .select()
      .from(creatorImages)
      .where(
        and(eq(creatorImages.id, imageId), eq(creatorImages.creatorId, creatorId))
      );
    if (!previous) return null;

    const [updated] = await db
      .update(creatorImages)
      .set({
        url: data.url,
        ...(data.altText !== undefined ? { altText: data.altText } : {}),
        mimeType: data.mimeType,
        sizeBytes: data.sizeBytes,
        updatedAt: new Date(),
      })
      .where(
        and(eq(creatorImages.id, imageId), eq(creatorImages.creatorId, creatorId))
      )
      .returning();

    return updated ? { updated, previousUrl: previous.url } : null;
  } catch (err) {
    throw wrapDbError('replacing creator image', err);
  }
}

export async function reorderCreatorImages(creatorId: number, orderedIds: number[]) {
  try {
    for (let i = 0; i < orderedIds.length; i++) {
      await db
        .update(creatorImages)
        .set({ displayOrder: i, updatedAt: new Date() })
        .where(
          and(
            eq(creatorImages.id, orderedIds[i]),
            eq(creatorImages.creatorId, creatorId)
          )
        );
    }
    return await getCreatorImages(creatorId);
  } catch (err) {
    throw wrapDbError('reordering creator images', err);
  }
}

export async function deleteCreatorImage(creatorId: number, imageId: number) {
  try {
    const [deleted] = await db
      .delete(creatorImages)
      .where(
        and(eq(creatorImages.id, imageId), eq(creatorImages.creatorId, creatorId))
      )
      .returning();

    if (deleted && deleted.isPrimary) {
      const remaining = await getCreatorImages(creatorId);
      if (remaining[0]) {
        await db
          .update(creatorImages)
          .set({ isPrimary: true, displayOrder: 0, updatedAt: new Date() })
          .where(eq(creatorImages.id, remaining[0].id));
      }
    }
    return deleted || null;
  } catch (err) {
    throw wrapDbError('deleting creator image', err);
  }
}

/**
 * Normalizes email and upserts a supporter directory record when a genuine non-placeholder
 * email is provided either at checkout or verified by Paystack/PayPal.
 * Never creates duplicate records for the same normalized email or for empty anonymous tips.
 */
export async function upsertSupporterForTransaction(params: {
  supporterEmail?: string | null;
  providerPayerEmail?: string | null;
  supporterName?: string | null;
  providerPayerName?: string | null;
  isAnonymous?: boolean;
}): Promise<number | null> {
  try {
    const candidateEmail = [params.supporterEmail, params.providerPayerEmail]
      .map((e) => (e || '').trim().toLowerCase())
      .find((e) => e && !isPlaceholderPayerEmail(e) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));

    if (!candidateEmail) {
      return null;
    }

    const cleanEnteredName =
      !params.isAnonymous &&
      params.supporterName &&
      params.supporterName.trim().toLowerCase() !== 'supporter' &&
      params.supporterName.trim().toLowerCase() !== 'anonymous'
        ? params.supporterName.trim()
        : '';
    const cleanProviderName = (params.providerPayerName || '').trim();

    const [existing] = await db
      .select()
      .from(supporters)
      .where(eq(supporters.normalizedEmail, candidateEmail));

    if (existing) {
      const nextDisplay = cleanEnteredName || existing.displayName || cleanProviderName;
      const nextProvider = cleanProviderName || existing.providerPayerName;
      if (nextDisplay !== existing.displayName || nextProvider !== existing.providerPayerName) {
        await db
          .update(supporters)
          .set({
            displayName: nextDisplay,
            providerPayerName: nextProvider,
            updatedAt: new Date(),
          })
          .where(eq(supporters.id, existing.id));
      }
      return existing.id;
    }

    const [created] = await db
      .insert(supporters)
      .values({
        normalizedEmail: candidateEmail,
        displayName: cleanEnteredName || cleanProviderName,
        providerPayerName: cleanProviderName,
      })
      .onConflictDoUpdate({
        target: supporters.normalizedEmail,
        set: {
          updatedAt: new Date(),
        },
      })
      .returning({ id: supporters.id });

    return created?.id ?? null;
  } catch (err) {
    console.error('Supporter upsert warning:', err);
    return null;
  }
}

function mapTransactionRowToDTO(
  tx: typeof tipTransactions.$inferSelect,
  creatorName: string,
  creatorSlug: string,
  creatorImageUrl?: string | null
) {
  return {
    ...tx,
    creatorName,
    creatorSlug,
    creatorImageUrl: creatorImageUrl ?? null,
    paymentDescription: tx.paymentDescription || `Gratilo Tip - ${creatorName}`,
    supporterDisplayLabel: formatSupporterDisplayName({
      isAnonymous: tx.isAnonymous,
      supporterName: tx.supporterName,
      providerPayerName: tx.providerPayerName,
    }),
    acknowledgementAcceptedAt: tx.acknowledgementAcceptedAt
      ? tx.acknowledgementAcceptedAt.toISOString()
      : null,
    verifiedAt: tx.verifiedAt ? tx.verifiedAt.toISOString() : null,
    completedAt: tx.completedAt ? tx.completedAt.toISOString() : null,
    flaggedAt: tx.flaggedAt ? tx.flaggedAt.toISOString() : null,
    createdAt: tx.createdAt.toISOString(),
    updatedAt: tx.updatedAt.toISOString(),
  };
}

export async function getAdminDashboardOverview(options?: {
  preset?: string;
  fromDate?: string;
  toDate?: string;
  currencyCode?: string;
}) {
  try {
    const [creators, allImages, allTransactions, recentEvents] = await Promise.all([
      db.select().from(creatorProfiles),
      db
        .select()
        .from(creatorImages)
        .orderBy(desc(creatorImages.isPrimary), asc(creatorImages.displayOrder)),
      db.select().from(tipTransactions).orderBy(desc(tipTransactions.createdAt)),
      db.select().from(paymentEvents).orderBy(desc(paymentEvents.processedAt)).limit(30),
    ]);

    const primaryImageByCreator = new Map<number, string>();
    for (const img of allImages) {
      if (!primaryImageByCreator.has(img.creatorId)) {
        primaryImageByCreator.set(img.creatorId, img.url);
      }
    }

    const creatorById = new Map(creators.map((c) => [c.id, c]));
    const txById = new Map(allTransactions.map((t) => [t.id, t]));

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfWeek = new Date(startOfToday.getTime() - 6 * 86_400_000);
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const window = resolveDateRangeWindow({
      preset: options?.preset || '30d',
      fromDate: options?.fromDate,
      toDate: options?.toDate,
      now,
    });

    const currencyFilter = options?.currencyCode?.trim().toUpperCase() || null;

    const currencyFilteredAll = currencyFilter
      ? allTransactions.filter((t) => t.currencyCode.toUpperCase() === currencyFilter)
      : allTransactions;

    const rangeTransactions = currencyFilteredAll.filter((t) => {
      if (window.start && t.createdAt < window.start) return false;
      if (t.createdAt > window.end) return false;
      return true;
    });

    const previousRangeTransactions =
      window.previousStart && window.previousEnd
        ? currencyFilteredAll.filter(
            (t) =>
              t.createdAt >= window.previousStart! &&
              t.createdAt <= window.previousEnd!
          )
        : [];

    const activeCreators = creators.filter(
      (c) => c.status === 'active' && !c.deletedAt
    ).length;
    const totalCreators = creators.filter((c) => !c.deletedAt).length;

    const allSucceeded = currencyFilteredAll.filter((t) => t.status === 'succeeded');
    const rangeSucceeded = rangeTransactions.filter((t) => t.status === 'succeeded');
    const rangePending = rangeTransactions.filter((t) => t.status === 'pending');
    const rangeFailed = rangeTransactions.filter(
      (t) => t.status === 'failed' || t.status === 'cancelled'
    );
    const rangeRefunded = rangeTransactions.filter((t) => t.status === 'refunded');
    const rangeFlagged = rangeTransactions.filter((t) => t.isFlagged);

    const todaySucceeded = allSucceeded.filter((t) => t.createdAt >= startOfToday);
    const weekSucceeded = allSucceeded.filter((t) => t.createdAt >= startOfWeek);
    const monthSucceeded = allSucceeded.filter((t) => t.createdAt >= startOfMonth);

    const rangeGrossByCurrency = aggregateTotalsByCurrency(rangeSucceeded);
    const totalGrossByCurrency = aggregateTotalsByCurrency(allSucceeded);
    const todayByCurrency = aggregateTotalsByCurrency(todaySucceeded);
    const weekByCurrency = aggregateTotalsByCurrency(weekSucceeded);
    const monthByCurrency = aggregateTotalsByCurrency(monthSucceeded);
    const averageTipByCurrency = extractAverageByCurrency(rangeGrossByCurrency);

    const availableCurrencies = Array.from(
      new Set(allTransactions.map((t) => t.currencyCode.toUpperCase()))
    );

    const timeSeries = buildRevenueTimeSeries({
      succeededTransactions: rangeSucceeded,
      preset: window.preset,
      start: window.start,
      end: window.end,
    });

    const providerBreakdown = buildProviderBreakdown(rangeTransactions);

    const creatorBreakdown = creators
      .filter((c) => !c.deletedAt)
      .map((c) => {
        const cAll = rangeTransactions.filter((t) => t.creatorId === c.id);
        const cSucceeded = cAll.filter((t) => t.status === 'succeeded');
        const cPending = cAll.filter((t) => t.status === 'pending');
        const cFailed = cAll.filter(
          (t) => t.status === 'failed' || t.status === 'cancelled'
        );
        const cRefunded = cAll.filter((t) => t.status === 'refunded');
        const cPrevSucceeded = previousRangeTransactions.filter(
          (t) => t.creatorId === c.id && t.status === 'succeeded'
        );

        const cAllTime = currencyFilteredAll.filter((t) => t.creatorId === c.id);
        const cAllTimeSucceeded = cAllTime.filter((t) => t.status === 'succeeded');
        const cToday = cAllTimeSucceeded.filter((t) => t.createdAt >= startOfToday);
        const cMonth = cAllTimeSucceeded.filter((t) => t.createdAt >= startOfMonth);

        const totalsByCurrency = aggregateTotalsByCurrency(cSucceeded);
        const latest = cAllTime[0] || null;

        return {
          creatorId: c.id,
          name: c.name,
          slug: c.slug,
          status: c.status,
          primaryImageUrl: primaryImageByCreator.get(c.id) || null,
          successfulTips: cSucceeded.length,
          pendingTips: cPending.length,
          failedTips: cFailed.length,
          refundedTips: cRefunded.length,
          totalAttempts: cAll.length,
          uniqueSupporters: countUniqueSupporters(cSucceeded),
          totalsByCurrency,
          todayByCurrency: aggregateTotalsByCurrency(cToday),
          monthByCurrency: aggregateTotalsByCurrency(cMonth),
          averageByCurrency: extractAverageByCurrency(totalsByCurrency),
          selectedCurrencies: Object.keys(totalsByCurrency),
          mostRecentTransactionAt: latest ? latest.createdAt.toISOString() : null,
          trendPercent:
            window.previousStart !== null
              ? computeCountTrendPercent(cSucceeded.length, cPrevSucceeded.length)
              : null,
        };
      })
      .sort((a, b) => (b.successfulTips || 0) - (a.successfulTips || 0));

    // Recent Activity Feed (combines latest transactions + failed/notable webhook events)
    const activityItems: RecentActivityItemDTO[] = [];

    for (const tx of allTransactions.slice(0, 15)) {
      const creatorName = creatorById.get(tx.creatorId)?.name || 'Creator';
      const supporterLabel = formatSupporterDisplayName({
        isAnonymous: tx.isAnonymous,
        supporterName: tx.supporterName,
        providerPayerName: tx.providerPayerName,
      });

      const type: RecentActivityItemDTO['type'] =
        tx.status === 'succeeded'
          ? 'tip_verified'
          : tx.status === 'refunded'
            ? 'tip_refunded'
            : tx.status === 'failed' || tx.status === 'cancelled'
              ? 'tip_failed'
              : 'tip_pending';

      const title =
        type === 'tip_verified'
          ? `Payment verified for ${creatorName}`
          : type === 'tip_refunded'
            ? `Payment refunded for ${creatorName}`
            : type === 'tip_failed'
              ? `Payment ${tx.status} for ${creatorName}`
              : `Payment pending for ${creatorName}`;

      activityItems.push({
        id: `tx-${tx.id}`,
        type,
        title,
        subtitle: `${supporterLabel} · ${getProviderDisplayLabel(tx.providerCode)}`,
        timestamp: (tx.verifiedAt || tx.updatedAt || tx.createdAt).toISOString(),
        transactionReference: tx.reference,
        providerCode: tx.providerCode,
        amountMinor: tx.grossAmountMinor,
        currencyCode: tx.currencyCode,
      });
    }

    for (const ev of recentEvents) {
      if (!ev.signatureValid) {
        const linkedTx = ev.transactionId ? txById.get(ev.transactionId) : undefined;
        activityItems.push({
          id: `ev-${ev.id}`,
          type: 'webhook_failed',
          title: `${getProviderDisplayLabel(ev.providerCode)} webhook signature failed`,
          subtitle: ev.eventType,
          timestamp: ev.processedAt.toISOString(),
          transactionReference: linkedTx?.reference ?? null,
          providerCode: ev.providerCode,
        });
      }
    }

    activityItems.sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );

    return {
      range: {
        preset: window.preset,
        fromDate: window.start ? window.start.toISOString().slice(0, 10) : null,
        toDate: window.end.toISOString().slice(0, 10),
        currencyCode: currencyFilter,
      },
      summary: {
        activeCreators,
        totalCreators,
        successfulTransactions: rangeSucceeded.length,
        pendingTransactions: rangePending.length,
        failedTransactions: rangeFailed.length,
        refundedTransactions: rangeRefunded.length,
        flaggedTransactions: rangeFlagged.length,
        uniqueSupporters: countUniqueSupporters(rangeSucceeded),
        totalGrossByCurrency,
        rangeGrossByCurrency,
        todayByCurrency,
        weekByCurrency,
        monthByCurrency,
        averageTipByCurrency,
        availableCurrencies,
      },
      timeSeries,
      creatorBreakdown,
      providerBreakdown,
      recentActivity: activityItems.slice(0, 15),
    };
  } catch (err) {
    throw wrapDbError('loading dashboard overview', err);
  }
}

export async function getCreatorAnalyticsById(creatorId: number) {
  try {
    const [creator] = await db
      .select()
      .from(creatorProfiles)
      .where(eq(creatorProfiles.id, creatorId));
    if (!creator || creator.status === 'archived') return null;

    const [images, txRows] = await Promise.all([
      getCreatorImages(creatorId),
      db
        .select()
        .from(tipTransactions)
        .where(eq(tipTransactions.creatorId, creatorId))
        .orderBy(desc(tipTransactions.createdAt)),
    ]);

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const succeeded = txRows.filter((t) => t.status === 'succeeded');
    const pending = txRows.filter((t) => t.status === 'pending');
    const failed = txRows.filter(
      (t) => t.status === 'failed' || t.status === 'cancelled'
    );
    const refunded = txRows.filter((t) => t.status === 'refunded');

    const totalsByCurrency = aggregateTotalsByCurrency(succeeded);
    const todayByCurrency = aggregateTotalsByCurrency(
      succeeded.filter((t) => t.createdAt >= startOfToday)
    );
    const monthByCurrency = aggregateTotalsByCurrency(
      succeeded.filter((t) => t.createdAt >= startOfMonth)
    );
    const primaryImageUrl = images[0]?.url || null;

    return {
      creator: {
        id: creator.id,
        name: creator.name,
        slug: creator.slug,
        status: creator.status,
        shortIntro: creator.shortIntro,
        primaryImageUrl,
      },
      stats: {
        creatorId: creator.id,
        name: creator.name,
        slug: creator.slug,
        status: creator.status,
        primaryImageUrl,
        successfulTips: succeeded.length,
        pendingTips: pending.length,
        failedTips: failed.length,
        refundedTips: refunded.length,
        totalAttempts: txRows.length,
        uniqueSupporters: countUniqueSupporters(succeeded),
        totalsByCurrency,
        todayByCurrency,
        monthByCurrency,
        averageByCurrency: extractAverageByCurrency(totalsByCurrency),
        selectedCurrencies: Object.keys(totalsByCurrency),
        mostRecentTransactionAt: txRows[0] ? txRows[0].createdAt.toISOString() : null,
        trendPercent: null,
      },
      providerBreakdown: buildProviderBreakdown(txRows),
      transactions: txRows.map((tx) =>
        mapTransactionRowToDTO(tx, creator.name, creator.slug, primaryImageUrl)
      ),
    };
  } catch (err) {
    throw wrapDbError('loading creator analytics', err);
  }
}

export async function queryAdminTransactions(filters: {
  search?: string;
  creatorId?: number;
  providerCode?: string;
  currencyCode?: string;
  status?: string;
  flaggedOnly?: boolean;
  fromDate?: string;
  toDate?: string;
  sortBy?: 'newest' | 'oldest' | 'amount_desc' | 'amount_asc';
  page?: number;
  pageSize?: number;
}) {
  try {
    const conditions = [];
    if (filters.creatorId) {
      conditions.push(eq(tipTransactions.creatorId, filters.creatorId));
    }
    if (filters.providerCode) {
      conditions.push(
        eq(tipTransactions.providerCode, filters.providerCode.toLowerCase())
      );
    }
    if (filters.currencyCode) {
      conditions.push(
        eq(tipTransactions.currencyCode, filters.currencyCode.toUpperCase())
      );
    }
    if (filters.status) {
      if (filters.status === 'failed_or_cancelled') {
        conditions.push(
          or(
            eq(tipTransactions.status, 'failed'),
            eq(tipTransactions.status, 'cancelled')
          )
        );
      } else {
        conditions.push(eq(tipTransactions.status, filters.status));
      }
    }
    if (filters.flaggedOnly) {
      conditions.push(eq(tipTransactions.isFlagged, true));
    }
    if (filters.fromDate) {
      const from = new Date(`${filters.fromDate}T00:00:00`);
      if (!Number.isNaN(from.getTime())) {
        conditions.push(gte(tipTransactions.createdAt, from));
      }
    }
    if (filters.toDate) {
      const to = new Date(`${filters.toDate}T23:59:59.999`);
      if (!Number.isNaN(to.getTime())) {
        conditions.push(lte(tipTransactions.createdAt, to));
      }
    }
    if (filters.search && filters.search.trim()) {
      const pattern = `%${filters.search.trim()}%`;
      conditions.push(
        or(
          ilike(tipTransactions.reference, pattern),
          ilike(tipTransactions.providerReference, pattern),
          ilike(tipTransactions.providerTransactionId, pattern),
          ilike(tipTransactions.paymentDescription, pattern),
          ilike(tipTransactions.supporterName, pattern),
          ilike(tipTransactions.supporterEmail, pattern),
          ilike(tipTransactions.providerPayerName, pattern),
          ilike(tipTransactions.providerPayerEmail, pattern),
          ilike(tipTransactions.message, pattern),
          ilike(tipTransactions.categoryNameSnapshot, pattern),
          ilike(creatorProfiles.name, pattern)
        )
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const page = Math.max(1, filters.page || 1);
    const pageSize = Math.min(500, Math.max(1, filters.pageSize || 20));
    const offset = (page - 1) * pageSize;

    const orderByExpr =
      filters.sortBy === 'oldest'
        ? asc(tipTransactions.createdAt)
        : filters.sortBy === 'amount_desc'
          ? desc(tipTransactions.grossAmountMinor)
          : filters.sortBy === 'amount_asc'
            ? asc(tipTransactions.grossAmountMinor)
            : desc(tipTransactions.createdAt);

    const rows = await db
      .select({
        transaction: tipTransactions,
        creatorName: creatorProfiles.name,
        creatorSlug: creatorProfiles.slug,
      })
      .from(tipTransactions)
      .innerJoin(
        creatorProfiles,
        eq(tipTransactions.creatorId, creatorProfiles.id)
      )
      .where(whereClause)
      .orderBy(orderByExpr)
      .limit(pageSize)
      .offset(offset);

    const [countRow] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(tipTransactions)
      .innerJoin(
        creatorProfiles,
        eq(tipTransactions.creatorId, creatorProfiles.id)
      )
      .where(whereClause);

    return {
      items: rows.map((r) =>
        mapTransactionRowToDTO(r.transaction, r.creatorName, r.creatorSlug)
      ),
      total: countRow?.total || 0,
      page,
      pageSize,
    };
  } catch (err) {
    throw wrapDbError('querying transactions', err);
  }
}

export async function getAdminTransactionDetail(reference: string) {
  try {
    const cleanRef = reference.trim();
    const [row] = await db
      .select({
        transaction: tipTransactions,
        creatorName: creatorProfiles.name,
        creatorSlug: creatorProfiles.slug,
      })
      .from(tipTransactions)
      .innerJoin(
        creatorProfiles,
        eq(tipTransactions.creatorId, creatorProfiles.id)
      )
      .where(eq(tipTransactions.reference, cleanRef));

    if (!row) return null;

    const [images, events, notes, auditHistory] = await Promise.all([
      getCreatorImages(row.transaction.creatorId),
      db
        .select()
        .from(paymentEvents)
        .where(eq(paymentEvents.transactionId, row.transaction.id))
        .orderBy(desc(paymentEvents.processedAt)),
      db
        .select()
        .from(transactionNotes)
        .where(eq(transactionNotes.transactionId, row.transaction.id))
        .orderBy(desc(transactionNotes.createdAt)),
      db
        .select()
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.targetType, 'tip_transaction'),
            eq(auditLogs.targetId, cleanRef)
          )
        )
        .orderBy(desc(auditLogs.createdAt))
        .limit(50),
    ]);

    return {
      transaction: mapTransactionRowToDTO(
        row.transaction,
        row.creatorName,
        row.creatorSlug,
        images[0]?.url || null
      ),
      events: events.map((e) => ({
        ...e,
        processedAt: e.processedAt.toISOString(),
      })),
      notes: notes.map((n) => ({
        ...n,
        createdAt: n.createdAt.toISOString(),
      })),
      auditHistory: auditHistory.map((a) => ({
        ...a,
        createdAt: a.createdAt.toISOString(),
      })),
    };
  } catch (err) {
    throw wrapDbError('loading transaction details', err);
  }
}

export async function addAdminTransactionNote(params: {
  reference: string;
  authorEmail: string;
  authorRole: string;
  note: string;
}) {
  try {
    const [tx] = await db
      .select()
      .from(tipTransactions)
      .where(eq(tipTransactions.reference, params.reference.trim()));
    if (!tx) return null;

    const [created] = await db
      .insert(transactionNotes)
      .values({
        transactionId: tx.id,
        authorEmail: params.authorEmail,
        authorRole: params.authorRole,
        note: params.note.trim(),
      })
      .returning();

    return {
      ...created,
      createdAt: created.createdAt.toISOString(),
    };
  } catch (err) {
    throw wrapDbError('adding transaction note', err);
  }
}

export async function setAdminTransactionFlag(params: {
  reference: string;
  isFlagged: boolean;
  flagReason: string;
  actorEmail: string;
}) {
  try {
    const [updated] = await db
      .update(tipTransactions)
      .set({
        isFlagged: params.isFlagged,
        flagReason: params.isFlagged ? params.flagReason.trim() : '',
        flaggedByEmail: params.isFlagged ? params.actorEmail : '',
        flaggedAt: params.isFlagged ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(eq(tipTransactions.reference, params.reference.trim()))
      .returning();

    return updated || null;
  } catch (err) {
    throw wrapDbError('updating transaction flag', err);
  }
}

export async function listSupportersDirectory(search?: string) {
  try {
    const [allSupporters, allTxs, creators] = await Promise.all([
      db.select().from(supporters).orderBy(desc(supporters.updatedAt)),
      db.select().from(tipTransactions).orderBy(desc(tipTransactions.createdAt)),
      db.select().from(creatorProfiles),
    ]);

    const creatorMap = new Map(creators.map((c) => [c.id, c]));

    const summaries = allSupporters.map((s) => {
      const sTxs = allTxs.filter(
        (t) =>
          t.supporterId === s.id ||
          (s.normalizedEmail &&
            (t.supporterEmail.trim().toLowerCase() === s.normalizedEmail ||
              t.providerPayerEmail.trim().toLowerCase() === s.normalizedEmail))
      );
      const verified = sTxs.filter((t) => t.status === 'succeeded');
      const creatorIds = Array.from(new Set(sTxs.map((t) => t.creatorId)));
      const creatorsSupported = creatorIds
        .map((id) => creatorMap.get(id))
        .filter((c): c is NonNullable<typeof c> => Boolean(c))
        .map((c) => ({ id: c.id, name: c.name, slug: c.slug }));

      return {
        id: s.id,
        normalizedEmail: s.normalizedEmail,
        displayName:
          s.displayName || s.providerPayerName || s.normalizedEmail || 'Supporter',
        providerPayerName: s.providerPayerName,
        internalNotes: s.internalNotes,
        isFlagged: s.isFlagged,
        transactionCount: sTxs.length,
        verifiedCount: verified.length,
        totalsByCurrency: aggregateTotalsByCurrency(verified),
        mostRecentTransactionAt: sTxs[0] ? sTxs[0].createdAt.toISOString() : null,
        creatorsSupported,
        createdAt: s.createdAt.toISOString(),
      };
    });

    const filtered = search?.trim()
      ? summaries.filter((s) => {
          const q = search.trim().toLowerCase();
          return (
            s.displayName.toLowerCase().includes(q) ||
            (s.normalizedEmail || '').toLowerCase().includes(q) ||
            s.providerPayerName.toLowerCase().includes(q) ||
            s.internalNotes.toLowerCase().includes(q)
          );
        })
      : summaries;

    const anonymousOrUnlinkedCount = allTxs.filter(
      (t) =>
        !t.supporterId &&
        (!t.supporterEmail || isPlaceholderPayerEmail(t.supporterEmail)) &&
        (!t.providerPayerEmail || isPlaceholderPayerEmail(t.providerPayerEmail))
    ).length;

    return {
      supporters: filtered,
      anonymousTransactionsCount: anonymousOrUnlinkedCount,
    };
  } catch (err) {
    throw wrapDbError('loading supporters directory', err);
  }
}

export async function getSupporterDetailById(supporterId: number) {
  try {
    const [s] = await db
      .select()
      .from(supporters)
      .where(eq(supporters.id, supporterId));
    if (!s) return null;

    const [allTxs, creators] = await Promise.all([
      db.select().from(tipTransactions).orderBy(desc(tipTransactions.createdAt)),
      db.select().from(creatorProfiles),
    ]);
    const creatorMap = new Map(creators.map((c) => [c.id, c]));

    const sTxs = allTxs.filter(
      (t) =>
        t.supporterId === s.id ||
        (s.normalizedEmail &&
          (t.supporterEmail.trim().toLowerCase() === s.normalizedEmail ||
            t.providerPayerEmail.trim().toLowerCase() === s.normalizedEmail))
    );
    const verified = sTxs.filter((t) => t.status === 'succeeded');
    const creatorIds = Array.from(new Set(sTxs.map((t) => t.creatorId)));
    const creatorsSupported = creatorIds
      .map((id) => creatorMap.get(id))
      .filter((c): c is NonNullable<typeof c> => Boolean(c))
      .map((c) => ({ id: c.id, name: c.name, slug: c.slug }));

    return {
      supporter: {
        id: s.id,
        normalizedEmail: s.normalizedEmail,
        displayName:
          s.displayName || s.providerPayerName || s.normalizedEmail || 'Supporter',
        providerPayerName: s.providerPayerName,
        internalNotes: s.internalNotes,
        isFlagged: s.isFlagged,
        transactionCount: sTxs.length,
        verifiedCount: verified.length,
        totalsByCurrency: aggregateTotalsByCurrency(verified),
        mostRecentTransactionAt: sTxs[0] ? sTxs[0].createdAt.toISOString() : null,
        creatorsSupported,
        createdAt: s.createdAt.toISOString(),
      },
      transactions: sTxs.map((tx) => {
        const c = creatorMap.get(tx.creatorId);
        return mapTransactionRowToDTO(tx, c?.name || 'Creator', c?.slug || '');
      }),
    };
  } catch (err) {
    throw wrapDbError('loading supporter details', err);
  }
}

export async function updateSupporterRecord(
  supporterId: number,
  updates: { internalNotes?: string; isFlagged?: boolean; displayName?: string }
) {
  try {
    const [updated] = await db
      .update(supporters)
      .set({
        ...(updates.internalNotes !== undefined
          ? { internalNotes: updates.internalNotes.trim() }
          : {}),
        ...(updates.isFlagged !== undefined ? { isFlagged: updates.isFlagged } : {}),
        ...(updates.displayName !== undefined
          ? { displayName: updates.displayName.trim() }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(supporters.id, supporterId))
      .returning();
    return updated || null;
  } catch (err) {
    throw wrapDbError('updating supporter record', err);
  }
}

export async function listAppreciationCategories() {
  try {
    return await db
      .select()
      .from(appreciationCategories)
      .orderBy(asc(appreciationCategories.displayOrder), asc(appreciationCategories.id));
  } catch (err) {
    throw wrapDbError('listing appreciation categories', err);
  }
}

export async function listStaffMembers() {
  try {
    return await db.select().from(staffUsers).orderBy(desc(staffUsers.createdAt));
  } catch (err) {
    throw wrapDbError('listing staff accounts', err);
  }
}

export async function upsertStaffMember(input: {
  email: string;
  displayName: string;
  permissions: StaffPermissions;
  invitedByEmail: string;
}) {
  try {
    const cleanEmail = input.email.trim().toLowerCase();
    let [staffRole] = await db.select().from(roles).where(eq(roles.code, 'staff'));
    if (!staffRole) {
      [staffRole] = await db
        .insert(roles)
        .values({
          code: 'staff',
          name: 'Staff / Creator Manager',
          description: 'Delegated creator manager.',
        })
        .returning();
    }

    const [row] = await db
      .insert(staffUsers)
      .values({
        email: cleanEmail,
        displayName: input.displayName.trim(),
        roleId: staffRole.id,
        permissionsJson: input.permissions,
        isActive: true,
        invitedByEmail: input.invitedByEmail,
      })
      .onConflictDoUpdate({
        target: staffUsers.email,
        set: {
          displayName: input.displayName.trim(),
          permissionsJson: input.permissions,
          isActive: true,
          updatedAt: new Date(),
        },
      })
      .returning();

    return row;
  } catch (err) {
    throw wrapDbError('saving staff member', err);
  }
}

export async function getPaymentConfiguration() {
  try {
    const providers = await db
      .select()
      .from(paymentProviders)
      .orderBy(asc(paymentProviders.id));
    const currencies = await db
      .select()
      .from(supportedCurrencies)
      .orderBy(asc(supportedCurrencies.providerCode), asc(supportedCurrencies.displayOrder));
    return { providers, currencies: sortCurrenciesForDisplay(currencies) };
  } catch (err) {
    throw wrapDbError('loading payment configuration', err);
  }
}

export async function recordIdempotentPaymentEvent(params: {
  transactionId: number | null;
  providerCode: string;
  eventType: string;
  providerEventId: string;
  signatureValid: boolean;
  payload: Record<string, unknown>;
}): Promise<{ duplicate: boolean }> {
  try {
    const inserted = await db
      .insert(paymentEvents)
      .values({
        transactionId: params.transactionId,
        providerCode: params.providerCode,
        eventType: params.eventType,
        providerEventId: params.providerEventId,
        signatureValid: params.signatureValid,
        payloadJson: params.payload,
      })
      .onConflictDoNothing({ target: paymentEvents.providerEventId })
      .returning({ id: paymentEvents.id });

    return { duplicate: inserted.length === 0 };
  } catch (err) {
    throw wrapDbError('recording payment event', err);
  }
}

export async function listAuditLogs(limit = 100) {
  try {
    return await db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(Math.min(250, Math.max(1, limit)));
  } catch (err) {
    throw wrapDbError('loading audit logs', err);
  }
}

