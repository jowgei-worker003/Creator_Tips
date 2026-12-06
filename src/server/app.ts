import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  appreciationCategories,
  creatorProfiles,
  paymentProviders,
  staffUsers,
  supportedCurrencies,
  tipTransactions,
} from '../db/schema.ts';
import {
  addAdminTransactionNote,
  addCreatorImage,
  createCreatorProfile,
  deleteCreatorImage,
  deleteOrArchiveCreatorSafely,
  getAdminDashboardOverview,
  getAdminTransactionDetail,
  getBrandSettings,
  getCreatorAnalyticsById,
  getCreatorImages,
  getPaymentConfiguration,
  getPublicCreatorBySlug,
  getPublishedCreatorForBotBySlug,
  getSupporterDetailById,
  listAdminCreators,
  listAppreciationCategories,
  listAuditLogs,
  listPublishedCreatorsForBot,
  listStaffMembers,
  listSupportersDirectory,
  queryAdminTransactions,
  recordIdempotentPaymentEvent,
  reorderCreatorImages,
  replaceCreatorImage,
  setAdminTransactionFlag,
  setPrimaryCreatorImage,
  updateBrandSettings,
  updateCreatorProfile,
  updateSupporterRecord,
  upsertStaffMember,
  upsertSupporterForTransaction,
} from '../db/repositories.ts';
import {
  type AuthRequest,
  recordAuditLog,
  requireAuth,
  requirePermission,
} from '../middleware/auth.ts';
import {
  buildCleanPaymentDescription,
  buildConciseTipDescription,
  checkPaystackHealth,
  evaluatePaystackVerificationMatch,
  extractPaystackPayerInfo,
  generateTransactionReference,
  getPaystackKeyMode,
  initializePaystackTransaction,
  isPaystackSecretConfigured,
  resolvePaystackCustomerEmail,
  verifyPaystackTransaction,
  verifyPaystackWebhookSignature,
} from './paystack.ts';
import {
  canTransitionTransactionStatus,
  captureOrVerifyPayPalOrder,
  checkPayPalHealth,
  createPayPalOrder,
  evaluatePayPalVerificationMatch,
  fetchPayPalCaptureById,
  getPayPalEnvStatus,
  getPayPalOrder,
  isPayPalApiConfigured,
  verifyPayPalWebhookSignature,
} from './paypal.ts';
import {
  checkSupabaseStorageHealth,
  cleanupCreatorImageAsset,
  CREATOR_UPLOADS_DIR,
  getSupabaseEnvStatus,
  isSupabaseStorageConfigured,
  StorageConfigurationError,
  storeCreatorImageFile,
} from './storage.ts';
import {
  getTelegramConfigStatus,
  handleTelegramUpdate,
  registerTelegramWebhook,
  verifyTelegramWebhookSecret,
  type TelegramUpdate,
} from './telegram.ts';
import { CONTRIBUTION_POLICY_VERSION } from '../config/policy.ts';
import { SlidingWindowRateLimiter } from './rateLimit.ts';
import {
  escapeCsvCell,
  formatMinorToMajorString,
  formatSupporterDisplayName,
  getIsoCurrency,
  validateTipAmount,
} from '../utils/currency.ts';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_IMAGE_SIZE_BYTES,
  moderateAppreciationMessage,
  normalizeSlug,
  sanitizeExternalHttpUrl,
  validateImageMagicBytes,
  validateImageUploadInput,
  validateSlug,
} from '../utils/validation.ts';
import {
  DEFAULT_PAYPAL_HOSTED_CONFIG,
  resolveCreatorHostedPayPalConfig,
  validatePayPalHostedButtonId,
  validatePayPalHostedUrl,
  type PlatformPayPalHostedConfig,
} from '../utils/paymentRecovery.ts';

function parseCliArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  const prefix = `${flag}=`;
  const match = process.argv.find((arg) => arg.startsWith(prefix));
  return match ? match.slice(prefix.length) : undefined;
}

const cliPort = parseCliArg('--port');
const cliHost = parseCliArg('--host');
const PORT = Number(cliPort || process.env.PORT || 3000);
const HOST = cliHost || process.env.HOST || '0.0.0.0';
const isProduction = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

const BOOT_CANCEL_HMAC_SECRET = crypto.randomBytes(32).toString('hex');

function getCancelTokenSecret(): string {
  return (
    process.env.CANCEL_TOKEN_SECRET ||
    process.env.PAYSTACK_SECRET_KEY ||
    BOOT_CANCEL_HMAC_SECRET
  ).trim();
}

function generateCancelToken(reference: string): string {
  return crypto
    .createHmac('sha256', getCancelTokenSecret())
    .update(`cancel:${reference.trim()}`)
    .digest('hex');
}

function verifyCancelToken(reference: string, token: string | undefined): boolean {
  if (!token || typeof token !== 'string') return false;
  const expected = generateCancelToken(reference);
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(token.trim().toLowerCase(), 'hex');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

// Security headers (production hardened; allows iframe preview only when explicitly enabled or in dev)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (isProduction) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    if (process.env.ALLOW_IFRAME_PREVIEW !== 'true') {
      res.setHeader('X-Frame-Options', 'SAMEORIGIN');
      res.setHeader('Content-Security-Policy', "frame-ancestors 'self'");
    }
  }

  // Same-origin / APP_URL origin check for mutating browser API calls (webhooks exempt)
  if (
    req.path.startsWith('/api/') &&
    !req.path.startsWith('/api/webhooks/') &&
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)
  ) {
    const origin = req.headers.origin;
    if (origin) {
      try {
        const originUrl = new URL(origin);
        const reqHost = (
          (req.headers['x-forwarded-host'] as string) ||
          req.headers.host ||
          ''
        )
          .split(',')[0]
          .trim()
          .toLowerCase();
        const appUrlHost = process.env.APP_URL
          ? new URL(process.env.APP_URL).host.toLowerCase()
          : null;
        const originHost = originUrl.host.toLowerCase();
        if (originHost !== reqHost && originHost !== appUrlHost) {
          return res.status(403).json({ error: 'Cross-origin request blocked.' });
        }
      } catch {
        return res.status(403).json({ error: 'Invalid request origin.' });
      }
    }
  }

  return next();
});

// Rate limiters
const tipInitLimiter = new SlidingWindowRateLimiter(30, 60_000);
const webhookLimiter = new SlidingWindowRateLimiter(120, 60_000);
const adminWriteLimiter = new SlidingWindowRateLimiter(100, 60_000);

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || 'unknown';
}

// Capture raw body for Paystack HMAC-SHA512 webhook verification
app.use(
  express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      (req as Request & { rawBody?: Buffer }).rawBody = buf;
    },
  })
);

// Serve uploaded creator images with strict path confinement
app.get('/uploads/creators/:filename', (req, res) => {
  const safeName = path.basename(req.params.filename || '');
  const resolved = path.resolve(CREATOR_UPLOADS_DIR, safeName);
  if (!resolved.startsWith(CREATOR_UPLOADS_DIR + path.sep)) {
    return res.status(400).json({ error: 'Invalid file path.' });
  }
  if (!fs.existsSync(resolved)) {
    return res.status(404).json({ error: 'Image not found.' });
  }
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  return res.sendFile(resolved);
});

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, CREATOR_UPLOADS_DIR),
    filename: (_req, file, cb) => {
      const ext =
        file.mimetype === 'image/png'
          ? '.png'
          : file.mimetype === 'image/webp'
            ? '.webp'
            : '.jpg';
      const unique = `creator-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
      cb(null, unique);
    },
  }),
  limits: {
    fileSize: MAX_IMAGE_SIZE_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (
      (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(
        file.mimetype.toLowerCase()
      )
    ) {
      cb(null, true);
    } else {
      cb(new Error('Only JPEG, PNG, and WebP images are permitted.'));
    }
  },
});

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function getBaseAppUrl(req: Request): string {
  if (process.env.APP_URL && process.env.APP_URL.startsWith('http')) {
    return process.env.APP_URL.replace(/\/+$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

// ============================================================================
// PUBLIC API ROUTES
// ============================================================================

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'gratilo' });
});

app.get('/api/public/bootstrap', async (req, res) => {
  try {
    const brand = await getBrandSettings();
    const telegram = getTelegramConfigStatus(getBaseAppUrl(req));
    res.json({
      brand,
      telegram: {
        configured: Boolean(telegram.botUrl),
        botUsername: telegram.botUsername,
        botUrl: telegram.botUrl,
      },
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.get('/api/public/creators/:slug', async (req, res) => {
  try {
    const data = await getPublicCreatorBySlug(req.params.slug);
    if (!data) {
      return res.status(404).json({ error: 'Creator page not found.' });
    }
    return res.json(data);
  } catch (err) {
    return res.status(500).json({ error: (err as Error).message });
  }
});

// Payment Initialization — Strict Server-Side Validation & Contribution Acknowledgement
const initTipSchema = z.object({
  creatorSlug: z.string().min(2).max(60),
  categoryId: z.number().int().positive().nullable().optional(),
  categoryName: z.string().max(80).optional(),
  amountMajor: z.number().positive(),
  currencyCode: z.string().min(3).max(3),
  providerCode: z.enum(['paystack', 'paypal', 'paypal_hosted']),
  supporterName: z.string().max(80).optional().default(''),
  supporterEmail: z.string().email().max(120).optional().or(z.literal('')).default(''),
  isAnonymous: z.boolean().optional().default(false),
  message: z.string().max(280).optional().default(''),
  recoveryFromReference: z.string().max(80).optional(),
  acknowledgementAccepted: z.boolean(),
  acknowledgementPolicyVersion: z.string().min(1).max(60).optional(),
});

app.post('/api/payments/initialize', async (req, res) => {
  const decision = tipInitLimiter.check(getClientIp(req));
  if (!decision.allowed) {
    res.setHeader('Retry-After', String(decision.retryAfterSeconds));
    return res
      .status(429)
      .json({ error: 'Too many requests. Please wait a moment and try again.' });
  }

  const parsed = initTipSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Invalid appreciation details.',
    });
  }

  const input = parsed.data;
  if (input.acknowledgementAccepted !== true) {
    return res.status(400).json({
      error:
        'You must confirm the contribution acknowledgement and refund policy before proceeding to payment.',
    });
  }
  const acceptedAt = new Date();
  const policyVersion =
    input.acknowledgementPolicyVersion?.trim() || CONTRIBUTION_POLICY_VERSION;

  try {
    const [creator] = await db
      .select()
      .from(creatorProfiles)
      .where(eq(creatorProfiles.slug, input.creatorSlug.trim().toLowerCase()));

    if (!creator || creator.deletedAt || creator.status !== 'active') {
      return res.status(404).json({
        error: 'This creator page is currently unavailable for new tips.',
      });
    }

    const [provider] = await db
      .select()
      .from(paymentProviders)
      .where(eq(paymentProviders.code, input.providerCode));

    if (!provider || !provider.isEnabled) {
      return res.status(400).json({
        error: 'The selected payment method is currently unavailable.',
      });
    }

    if (
      (input.providerCode === 'paypal' || input.providerCode === 'paypal_hosted') &&
      (process.env.PAYPAL_TEMPORARILY_PAUSED === 'true' ||
        Boolean(provider.publicConfigJson?.temporarilyUnavailable))
    ) {
      return res.status(503).json({
        error:
          'PayPal checkout is temporarily unavailable while verification is being completed. Please use Card & Bank Payments.',
      });
    }

    const currencyCode = input.currencyCode.toUpperCase();
    const [currencyRule] = await db
      .select()
      .from(supportedCurrencies)
      .where(
        and(
          eq(supportedCurrencies.code, currencyCode),
          eq(supportedCurrencies.providerCode, input.providerCode)
        )
      );

    if (!currencyRule || !currencyRule.isEnabled) {
      return res.status(400).json({
        error: `${currencyCode} is not enabled for ${provider.displayName}.`,
      });
    }

    // Never trust client amount without server-side validation against currency & provider limits
    const amountCheck = validateTipAmount(input.amountMajor, currencyRule);
    if (!amountCheck.valid || !amountCheck.amountMinor || !amountCheck.amountMajor) {
      return res.status(400).json({ error: amountCheck.error });
    }

    const moderation = moderateAppreciationMessage(input.message);
    if (!moderation.allowed) {
      return res.status(400).json({ error: moderation.reason });
    }

    let resolvedCategoryName = input.categoryName?.trim() || 'Show appreciation';
    let resolvedCategoryId: number | null = null;
    if (input.categoryId) {
      const [cat] = await db
        .select()
        .from(appreciationCategories)
        .where(eq(appreciationCategories.id, input.categoryId));
      if (cat) {
        resolvedCategoryId = cat.id;
        resolvedCategoryName = cat.name;
      }
    }

    const reference = generateTransactionReference(creator.slug);
    const brand = await getBrandSettings();
    const paymentDescription = buildCleanPaymentDescription(creator.name, brand.siteName);
    const conciseDescription = buildConciseTipDescription(creator.name);

    const supporterName = input.isAnonymous ? '' : input.supporterName.trim();
    const supporterEmailClean = input.supporterEmail.trim().toLowerCase();
    const paystackCustomerEmail = resolvePaystackCustomerEmail(supporterEmailClean);

    const supporterId = await upsertSupporterForTransaction({
      supporterEmail: supporterEmailClean,
      supporterName,
      isAnonymous: input.isAnonymous,
    });

    const baseUrl = getBaseAppUrl(req);
    const cancelToken = generateCancelToken(reference);
    const callbackUrl = `${baseUrl}/payment/callback?reference=${encodeURIComponent(reference)}`;

    // Duplicate-charge protection when recovering from a previous attempt
    const recoveryFromReference = input.recoveryFromReference?.trim() || null;
    if (recoveryFromReference) {
      const [priorTx] = await db
        .select()
        .from(tipTransactions)
        .where(eq(tipTransactions.reference, recoveryFromReference));

      if (priorTx) {
        if (priorTx.status === 'succeeded') {
          return res.status(409).json({
            error:
              'Your previous payment has already been confirmed. No additional payment is needed.',
            alreadyCompleted: true,
            reference: priorTx.reference,
          });
        }
        if (priorTx.status === 'pending') {
          // Independently verify live provider status before allowing another attempt
          if (priorTx.providerCode === 'paystack' && isPaystackSecretConfigured()) {
            const check = await verifyPaystackTransaction(priorTx.reference);
            if (check.verified && check.status === 'succeeded') {
              await db
                .update(tipTransactions)
                .set({
                  status: 'succeeded',
                  verificationSource: 'paystack_verify',
                  verifiedAt: new Date(),
                  updatedAt: new Date(),
                })
                .where(eq(tipTransactions.id, priorTx.id));
              return res.status(409).json({
                error:
                  'Your previous Paystack payment just succeeded! No second payment was created.',
                alreadyCompleted: true,
                reference: priorTx.reference,
              });
            }
          } else if (
            priorTx.providerCode === 'paypal' &&
            priorTx.providerReference &&
            isPayPalApiConfigured()
          ) {
            const check = await getPayPalOrder(priorTx.providerReference);
            if (check.verified && check.status === 'succeeded') {
              await db
                .update(tipTransactions)
                .set({
                  status: 'succeeded',
                  verificationSource: 'paypal_verify',
                  verifiedAt: new Date(),
                  updatedAt: new Date(),
                })
                .where(eq(tipTransactions.id, priorTx.id));
              return res.status(409).json({
                error:
                  'Your previous PayPal payment already completed! No second payment was created.',
                alreadyCompleted: true,
                reference: priorTx.reference,
              });
            }
          }

          return res.status(409).json({
            error:
              'Your previous payment attempt is still pending verification. Please check its status or confirm cancellation before starting another payment.',
            requiresStatusCheck: true,
            reference: priorTx.reference,
          });
        }
      }
    }

    // PayPal Hosted Checkout (Payment Links & Buttons) — Tracked Intent (NEVER marked succeeded on launch)
    if (input.providerCode === 'paypal_hosted') {
      const hostedConfig = resolveCreatorHostedPayPalConfig({
        platformConfig: (provider.publicConfigJson || {}) as Partial<PlatformPayPalHostedConfig>,
        creatorOverride: creator.paypalHostedConfigJson,
        creatorName: creator.name,
      });

      if (!hostedConfig.available || !hostedConfig.hostedPaymentUrl) {
        return res.status(400).json({
          error: 'PayPal Hosted Checkout is not currently configured for this creator.',
        });
      }

      const [tx] = await db
        .insert(tipTransactions)
        .values({
          reference,
          creatorId: creator.id,
          categoryId: resolvedCategoryId,
          supporterId,
          categoryNameSnapshot: resolvedCategoryName,
          paymentDescription,
          supporterName,
          supporterEmail: supporterEmailClean,
          isAnonymous: input.isAnonymous,
          message: moderation.sanitized,
          moderationStatus: moderation.status,
          amountMinor: amountCheck.amountMinor,
          currencyCode,
          processingCurrency: hostedConfig.currencyCode,
          settlementCurrency: hostedConfig.currencyCode,
          providerCode: 'paypal_hosted',
          paymentMethod: 'paypal_hosted_checkout',
          status: 'pending',
          grossAmountMinor: amountCheck.amountMinor,
          providerFeeMinor: 0,
          netAmountMinor: amountCheck.amountMinor,
          verificationSource: 'none',
          attributionMode: hostedConfig.attributionMode,
          recoveryFromReference,
          acknowledgementAccepted: true,
          acknowledgementAcceptedAt: acceptedAt,
          acknowledgementPolicyVersion: policyVersion,
          metadataJson: {
            creatorId: creator.id,
            creatorSlug: creator.slug,
            creatorName: creator.name,
            categoryName: resolvedCategoryName,
            paymentDescription,
            hostedButtonId: hostedConfig.hostedButtonId,
            hostedPaymentUrl: hostedConfig.hostedPaymentUrl,
            pricingMode: hostedConfig.pricingMode,
            attributionMode: hostedConfig.attributionMode,
          },
        })
        .returning();

      return res.status(201).json({
        reference: tx.reference,
        status: 'pending',
        providerCode: 'paypal_hosted',
        configured: true,
        mode: provider.mode,
        hostedButtonId: hostedConfig.hostedButtonId,
        hostedPaymentUrl: hostedConfig.hostedPaymentUrl,
        pricingMode: hostedConfig.pricingMode,
        attributionMode: hostedConfig.attributionMode,
        amountMinor: tx.amountMinor,
        currencyCode: tx.currencyCode,
        processingCurrency: tx.processingCurrency,
        settlementCurrency: tx.settlementCurrency,
        callbackUrl,
        cancelToken,
        notice:
          hostedConfig.pricingMode === 'fixed'
            ? 'This PayPal Hosted checkout uses the amount set on the PayPal button. Your payment will only be marked verified once PayPal confirms the completed capture.'
            : 'Complete your payment on PayPal Hosted Checkout. Your payment will only be marked verified once PayPal confirms the completed capture.',
      });
    }

    // PayPal Business Checkout Initialization (Official REST Orders API v2)
    if (input.providerCode === 'paypal') {
      const [tx] = await db
        .insert(tipTransactions)
        .values({
          reference,
          creatorId: creator.id,
          categoryId: resolvedCategoryId,
          supporterId,
          categoryNameSnapshot: resolvedCategoryName,
          paymentDescription,
          supporterName,
          supporterEmail: supporterEmailClean,
          isAnonymous: input.isAnonymous,
          message: moderation.sanitized,
          moderationStatus: moderation.status,
          amountMinor: amountCheck.amountMinor,
          currencyCode,
          processingCurrency: currencyRule.processingCurrency,
          settlementCurrency: currencyRule.settlementCurrency,
          providerCode: 'paypal',
          paymentMethod: 'paypal_checkout',
          status: 'pending',
          grossAmountMinor: amountCheck.amountMinor,
          providerFeeMinor: 0,
          netAmountMinor: amountCheck.amountMinor,
          verificationSource: 'none',
          attributionMode: 'direct_api',
          recoveryFromReference,
          acknowledgementAccepted: true,
          acknowledgementAcceptedAt: acceptedAt,
          acknowledgementPolicyVersion: policyVersion,
          metadataJson: {
            creatorId: creator.id,
            creatorSlug: creator.slug,
            creatorName: creator.name,
            categoryName: resolvedCategoryName,
            paymentDescription,
          },
        })
        .returning();

      const paypalReturnUrl = `${baseUrl}/payment/callback?reference=${encodeURIComponent(reference)}&provider=paypal`;
      const paypalCancelUrl = `${baseUrl}/payment/callback?reference=${encodeURIComponent(reference)}&provider=paypal&cancelled=1&cancelToken=${encodeURIComponent(cancelToken)}`;

      const paypalInit = await createPayPalOrder({
        reference: tx.reference,
        amountMinor: tx.amountMinor,
        currencyCode: currencyRule.processingCurrency,
        minorUnitDecimals: currencyRule.minorUnitDecimals,
        description: paymentDescription,
        brandName: brand.siteName || 'Gratilo',
        returnUrl: paypalReturnUrl,
        cancelUrl: paypalCancelUrl,
      });

      if (!paypalInit.configured) {
        return res.status(201).json({
          reference: tx.reference,
          status: 'pending',
          providerCode: 'paypal',
          configured: false,
          mode: paypalInit.mode,
          amountMinor: tx.amountMinor,
          currencyCode: tx.currencyCode,
          processingCurrency: tx.processingCurrency,
          settlementCurrency: tx.settlementCurrency,
          callbackUrl: paypalReturnUrl,
          cancelToken,
          notice: paypalInit.error,
        });
      }

      if (paypalInit.error || !paypalInit.orderId || !paypalInit.approveUrl) {
        await db
          .update(tipTransactions)
          .set({
            status: 'failed',
            metadataJson: {
              ...(tx.metadataJson || {}),
              initError: paypalInit.error || 'PayPal order creation failed',
            },
            updatedAt: new Date(),
          })
          .where(eq(tipTransactions.id, tx.id));

        return res.status(502).json({
          error:
            paypalInit.error ||
            'PayPal could not create a checkout order for this currency right now.',
          reference: tx.reference,
          recoveryAllowed: true,
        });
      }

      await db
        .update(tipTransactions)
        .set({
          providerReference: paypalInit.orderId,
          metadataJson: {
            ...(tx.metadataJson || {}),
            paypalOrderId: paypalInit.orderId,
            paypalOrderStatus: paypalInit.status || 'PAYER_ACTION_REQUIRED',
          },
          updatedAt: new Date(),
        })
        .where(eq(tipTransactions.id, tx.id));

      return res.status(201).json({
        reference: tx.reference,
        status: 'pending',
        providerCode: 'paypal',
        configured: true,
        mode: paypalInit.mode,
        orderId: paypalInit.orderId,
        authorizationUrl: paypalInit.approveUrl,
        amountMinor: tx.amountMinor,
        currencyCode: tx.currencyCode,
        processingCurrency: tx.processingCurrency,
        settlementCurrency: tx.settlementCurrency,
        cancelToken,
      });
    }

    // Paystack Hosted Checkout Initialization
    const [tx] = await db
      .insert(tipTransactions)
      .values({
        reference,
        creatorId: creator.id,
        categoryId: resolvedCategoryId,
        supporterId,
        categoryNameSnapshot: resolvedCategoryName,
        paymentDescription,
        supporterName,
        supporterEmail: supporterEmailClean,
        isAnonymous: input.isAnonymous,
        message: moderation.sanitized,
        moderationStatus: moderation.status,
        amountMinor: amountCheck.amountMinor,
        currencyCode,
        processingCurrency: currencyRule.processingCurrency,
        settlementCurrency: currencyRule.settlementCurrency,
        providerCode: 'paystack',
        paymentMethod: 'paystack_checkout',
        status: 'pending',
        grossAmountMinor: amountCheck.amountMinor,
        providerFeeMinor: 0,
        netAmountMinor: amountCheck.amountMinor,
        verificationSource: 'none',
        attributionMode: 'direct_api',
        recoveryFromReference,
        acknowledgementAccepted: true,
        acknowledgementAcceptedAt: acceptedAt,
        acknowledgementPolicyVersion: policyVersion,
        metadataJson: {
          creatorId: creator.id,
          creatorSlug: creator.slug,
          creatorName: creator.name,
          categoryName: resolvedCategoryName,
          paymentDescription,
        },
      })
      .returning();

    const paystackInit = await initializePaystackTransaction({
      reference: tx.reference,
      amountMinor: tx.amountMinor,
      currency: currencyRule.processingCurrency,
      email: paystackCustomerEmail,
      callbackUrl,
      metadata: {
        description: paymentDescription,
        payment_description: paymentDescription,
        tip_description: conciseDescription,
        creator_id: creator.id,
        creator_slug: creator.slug,
        creator_name: creator.name,
        category: resolvedCategoryName,
        supporter_name: formatSupporterDisplayName({
          isAnonymous: input.isAnonymous,
          supporterName,
        }),
        custom_fields: [
          {
            display_name: 'Description',
            variable_name: 'description',
            value: paymentDescription,
          },
          {
            display_name: 'Creator',
            variable_name: 'creator',
            value: creator.name,
          },
          {
            display_name: 'Tip Note',
            variable_name: 'tip_description',
            value: conciseDescription,
          },
        ],
      },
    });

    if (!paystackInit.configured) {
      return res.status(201).json({
        reference: tx.reference,
        status: 'pending',
        providerCode: 'paystack',
        configured: false,
        mode: 'unconfigured',
        amountMinor: tx.amountMinor,
        currencyCode: tx.currencyCode,
        processingCurrency: tx.processingCurrency,
        settlementCurrency: tx.settlementCurrency,
        callbackUrl,
        cancelToken,
        notice: paystackInit.error,
      });
    }

    if (paystackInit.error || !paystackInit.authorizationUrl) {
      await db
        .update(tipTransactions)
        .set({
          status: 'failed',
          metadataJson: {
            ...(tx.metadataJson || {}),
            initError: paystackInit.error || 'Initialization failed',
          },
          updatedAt: new Date(),
        })
        .where(eq(tipTransactions.id, tx.id));

      return res.status(502).json({
        error:
          paystackInit.error ||
          'Paystack could not initialize checkout for this currency right now.',
        reference: tx.reference,
        recoveryAllowed: true,
      });
    }

    return res.status(201).json({
      reference: tx.reference,
      status: 'pending',
      providerCode: 'paystack',
      configured: true,
      mode: paystackInit.mode,
      authorizationUrl: paystackInit.authorizationUrl,
      accessCode: paystackInit.accessCode,
      amountMinor: tx.amountMinor,
      currencyCode: tx.currencyCode,
      processingCurrency: tx.processingCurrency,
      settlementCurrency: tx.settlementCurrency,
      cancelToken,
    });
  } catch (err) {
    console.error('Initialize payment error:', err);
    return res.status(500).json({ error: 'Unable to prepare payment checkout.' });
  }
});

// Server-side Payment Verification (NEVER accepts browser return URL as proof of payment)
app.get('/api/payments/verify/:reference', async (req, res) => {
  try {
    const reference = req.params.reference.trim();
    const [row] = await db
      .select({
        tx: tipTransactions,
        creatorName: creatorProfiles.name,
        creatorSlug: creatorProfiles.slug,
      })
      .from(tipTransactions)
      .innerJoin(
        creatorProfiles,
        eq(tipTransactions.creatorId, creatorProfiles.id)
      )
      .where(eq(tipTransactions.reference, reference));

    if (!row) {
      return res.status(404).json({ error: 'Transaction reference not found.' });
    }

    let currentTx = row.tx;

    // For Paystack, verify directly against Paystack API unless already finalized (succeeded/refunded),
    // because a supporter may fail or retry 3DS inside Paystack's modal before completing payment.
    if (
      currentTx.providerCode === 'paystack' &&
      currentTx.status !== 'succeeded' &&
      currentTx.status !== 'refunded' &&
      isPaystackSecretConfigured()
    ) {
      const verification = await verifyPaystackTransaction(currentTx.reference);
      if (verification.configured && verification.rawPayload) {
        const match = evaluatePaystackVerificationMatch({
          expectedAmountMinor: currentTx.amountMinor,
          expectedCurrency: currentTx.processingCurrency,
          providerStatus: verification.status === 'succeeded' ? 'success' : verification.status,
          providerAmountMinor: verification.amountMinor ?? 0,
          providerCurrency: verification.currency ?? '',
        });

        const feeMinor = verification.providerFeeMinor ?? 0;
        const netMinor = Math.max(0, currentTx.grossAmountMinor - feeMinor);
        const linkedSupporterId =
          currentTx.supporterId ??
          (await upsertSupporterForTransaction({
            supporterEmail: currentTx.supporterEmail,
            providerPayerEmail: verification.providerPayerEmail,
            supporterName: currentTx.supporterName,
            providerPayerName: verification.providerPayerName,
            isAnonymous: currentTx.isAnonymous,
          }));
        const now = new Date();
        const completedDate = verification.completedAt
          ? new Date(verification.completedAt)
          : match.mappedStatus === 'succeeded'
            ? now
            : currentTx.completedAt;

        const [updated] = await db
          .update(tipTransactions)
          .set({
            status: match.mappedStatus,
            supporterId: linkedSupporterId,
            providerReference: verification.providerReference || currentTx.reference,
            providerTransactionId:
              verification.providerTransactionId || currentTx.providerTransactionId,
            providerPayerName:
              verification.providerPayerName || currentTx.providerPayerName,
            providerPayerEmail:
              verification.providerPayerEmail || currentTx.providerPayerEmail,
            paymentMethod: verification.paymentMethod || currentTx.paymentMethod,
            providerFeeMinor: feeMinor,
            netAmountMinor: netMinor,
            verificationSource: 'paystack_verify',
            verifiedAt: match.mappedStatus === 'succeeded' ? now : currentTx.verifiedAt,
            completedAt:
              completedDate && !Number.isNaN(completedDate.getTime())
                ? completedDate
                : currentTx.completedAt,
            metadataJson: {
              ...(currentTx.metadataJson || {}),
              verificationReason: match.reason || 'Verified via Paystack API',
            },
            updatedAt: now,
          })
          .where(eq(tipTransactions.id, currentTx.id))
          .returning();

        await recordIdempotentPaymentEvent({
          transactionId: currentTx.id,
          providerCode: 'paystack',
          eventType: `paystack.verify.${match.mappedStatus}`,
          providerEventId: `paystack:verify:${currentTx.reference}:${verification.providerTransactionId || match.mappedStatus}`,
          signatureValid: true,
          payload: {
            source: 'paystack_verify',
            status: match.mappedStatus,
            providerTransactionId: verification.providerTransactionId || '',
            paymentMethod: verification.paymentMethod || '',
            reason: match.reason || 'Verified via Paystack API',
          },
        });

        if (updated) {
          currentTx = updated;
        }
      }
    }

    // If pending on PayPal with an order ID and server credentials configured, capture/verify directly with PayPal Orders API v2
    if (
      currentTx.providerCode === 'paypal' &&
      currentTx.status === 'pending' &&
      currentTx.providerReference &&
      isPayPalApiConfigured()
    ) {
      const iso = getIsoCurrency(currentTx.processingCurrency);
      const decimals = iso?.decimals ?? 2;
      const paypalResult = await captureOrVerifyPayPalOrder({
        orderId: currentTx.providerReference,
        reference: currentTx.reference,
        expectedDecimals: decimals,
      });

      if (paypalResult.configured && paypalResult.rawPayload) {
        const providerRawStatus =
          paypalResult.status === 'succeeded'
            ? 'COMPLETED'
            : paypalResult.status === 'cancelled'
              ? 'VOIDED'
              : paypalResult.status === 'refunded'
                ? 'REFUNDED'
                : paypalResult.status === 'failed'
                  ? 'FAILED'
                  : 'PENDING';

        const match = evaluatePayPalVerificationMatch({
          expectedAmountMinor: currentTx.amountMinor,
          expectedCurrency: currentTx.processingCurrency,
          providerStatus: providerRawStatus,
          providerAmountMinor: paypalResult.amountMinor ?? null,
          providerCurrency: paypalResult.currency ?? '',
        });

        if (canTransitionTransactionStatus(currentTx.status, match.mappedStatus)) {
          const feeMinor = paypalResult.providerFeeMinor ?? 0;
          const netMinor = Math.max(0, currentTx.grossAmountMinor - feeMinor);
          const linkedSupporterId =
            currentTx.supporterId ??
            (await upsertSupporterForTransaction({
              supporterEmail: currentTx.supporterEmail,
              providerPayerEmail: paypalResult.providerPayerEmail,
              supporterName: currentTx.supporterName,
              providerPayerName: paypalResult.providerPayerName,
              isAnonymous: currentTx.isAnonymous,
            }));
          const now = new Date();
          const completedDate = paypalResult.completedAt
            ? new Date(paypalResult.completedAt)
            : match.mappedStatus === 'succeeded'
              ? now
              : currentTx.completedAt;

          const [updated] = await db
            .update(tipTransactions)
            .set({
              status: match.mappedStatus,
              supporterId: linkedSupporterId,
              providerTransactionId:
                paypalResult.captureId || currentTx.providerTransactionId,
              providerPayerName:
                paypalResult.providerPayerName || currentTx.providerPayerName,
              providerPayerEmail:
                paypalResult.providerPayerEmail || currentTx.providerPayerEmail,
              paymentMethod: paypalResult.paymentMethod || currentTx.paymentMethod,
              providerFeeMinor: feeMinor,
              netAmountMinor: netMinor,
              verificationSource:
                match.mappedStatus === 'succeeded' ? 'paypal_capture' : currentTx.verificationSource,
              verifiedAt: match.mappedStatus === 'succeeded' ? now : currentTx.verifiedAt,
              completedAt:
                completedDate && !Number.isNaN(completedDate.getTime())
                  ? completedDate
                  : currentTx.completedAt,
              metadataJson: {
                ...(currentTx.metadataJson || {}),
                paypalOrderId: paypalResult.orderId || currentTx.providerReference,
                ...(paypalResult.captureId ? { paypalCaptureId: paypalResult.captureId } : {}),
                verificationReason: match.reason || 'Captured and verified via PayPal Orders API v2',
              },
              updatedAt: now,
            })
            .where(eq(tipTransactions.id, currentTx.id))
            .returning();

          await recordIdempotentPaymentEvent({
            transactionId: currentTx.id,
            providerCode: 'paypal',
            eventType: `paypal.capture.${match.mappedStatus}`,
            providerEventId: `paypal:capture:${currentTx.reference}:${paypalResult.captureId || match.mappedStatus}`,
            signatureValid: true,
            payload: {
              source: 'paypal_capture',
              status: match.mappedStatus,
              orderId: paypalResult.orderId || currentTx.providerReference,
              captureId: paypalResult.captureId || '',
              reason: match.reason || 'Captured and verified via PayPal Orders API v2',
            },
          });

          if (updated) {
            currentTx = updated;
          }
        }
      }
    }

    return res.json({
      reference: currentTx.reference,
      status: currentTx.status,
      providerCode: currentTx.providerCode,
      paymentMethod: currentTx.paymentMethod,
      verificationSource: currentTx.verificationSource,
      verifiedAt: currentTx.verifiedAt,
      amountMinor: currentTx.amountMinor,
      currencyCode: currentTx.currencyCode,
      processingCurrency: currentTx.processingCurrency,
      settlementCurrency: currentTx.settlementCurrency,
      categoryName: currentTx.categoryNameSnapshot,
      supporterName: formatSupporterDisplayName({
        isAnonymous: currentTx.isAnonymous,
        supporterName: currentTx.supporterName,
      }),
      message: currentTx.message,
      creator: {
        name: row.creatorName,
        slug: row.creatorSlug,
      },
      paystackConfigured: isPaystackSecretConfigured(),
      paypalConfigured: isPayPalApiConfigured(),
      createdAt: currentTx.createdAt,
    });
  } catch (err) {
    console.error('Verify payment error:', err);
    return res.status(500).json({ error: 'Unable to verify transaction status.' });
  }
});

app.post('/api/payments/:reference/cancel', async (req, res) => {
  try {
    const reference = req.params.reference.trim();
    const providedToken =
      (typeof req.body?.cancelToken === 'string' ? req.body.cancelToken : undefined) ||
      (typeof req.query.cancelToken === 'string' ? req.query.cancelToken : undefined);

    if (!verifyCancelToken(reference, providedToken)) {
      return res.status(403).json({
        error: 'Invalid or missing cancellation token for this transaction.',
      });
    }

    const [tx] = await db
      .select()
      .from(tipTransactions)
      .where(eq(tipTransactions.reference, reference));

    if (!tx) {
      return res.status(404).json({ error: 'Transaction not found.' });
    }
    if (tx.status !== 'pending') {
      return res.json({ reference: tx.reference, status: tx.status });
    }

    const [updated] = await db
      .update(tipTransactions)
      .set({ status: 'cancelled', updatedAt: new Date() })
      .where(eq(tipTransactions.id, tx.id))
      .returning();

    return res.json({ reference: updated.reference, status: updated.status });
  } catch {
    return res.status(500).json({ error: 'Unable to cancel pending transaction.' });
  }
});

// Paystack Official Webhook Handler — HMAC-SHA512 Verified & Strictly Idempotent
app.post('/api/webhooks/paystack', async (req, res) => {
  const decision = webhookLimiter.check(getClientIp(req));
  if (!decision.allowed) {
    return res.status(429).json({ error: 'Rate limit exceeded.' });
  }

  const rawBody =
    (req as Request & { rawBody?: Buffer }).rawBody ||
    Buffer.from(JSON.stringify(req.body || {}));
  const signature = req.headers['x-paystack-signature'] as string | undefined;

  const isValidSig = verifyPaystackWebhookSignature(rawBody, signature);
  if (!isValidSig) {
    await recordIdempotentPaymentEvent({
      transactionId: null,
      providerCode: 'paystack',
      eventType: 'webhook.signature_failed',
      providerEventId: `paystack:sig_fail:${crypto.randomUUID()}`,
      signatureValid: false,
      payload: {
        reason: 'Invalid Paystack HMAC-SHA512 signature',
        ip: getClientIp(req),
      },
    }).catch(() => undefined);
    return res.status(401).json({ error: 'Invalid Paystack webhook signature.' });
  }

  try {
    const payload = req.body as {
      event?: string;
      data?: {
        id?: number | string;
        reference?: string;
        status?: string;
        amount?: number;
        currency?: string;
        channel?: string;
        fees?: number;
        paid_at?: string;
        customer?: { email?: string; first_name?: string; last_name?: string };
        authorization?: { account_name?: string };
      };
    };

    const eventType = payload.event || 'unknown';
    const data = payload.data || {};
    const reference = data.reference?.trim();
    const providerEventId = `${eventType}:${data.id || reference || crypto.randomUUID()}`;

    const [existingTx] = reference
      ? await db
          .select()
          .from(tipTransactions)
          .where(eq(tipTransactions.reference, reference))
      : [];

    // Idempotency check via unique provider_event_id
    const { duplicate } = await recordIdempotentPaymentEvent({
      transactionId: existingTx?.id ?? null,
      providerCode: 'paystack',
      eventType,
      providerEventId,
      signatureValid: true,
      payload: payload as unknown as Record<string, unknown>,
    });

    if (duplicate) {
      return res.status(200).json({ received: true, duplicate: true });
    }

    if (existingTx) {
      if (eventType === 'charge.success') {
        const match = evaluatePaystackVerificationMatch({
          expectedAmountMinor: existingTx.amountMinor,
          expectedCurrency: existingTx.processingCurrency,
          providerStatus: data.status || 'success',
          providerAmountMinor: data.amount ?? 0,
          providerCurrency: data.currency ?? '',
        });
        const feeMinor = typeof data.fees === 'number' ? data.fees : 0;
        const netMinor = Math.max(0, existingTx.grossAmountMinor - feeMinor);
        const payerInfo = extractPaystackPayerInfo(data.customer);
        const linkedSupporterId =
          existingTx.supporterId ??
          (await upsertSupporterForTransaction({
            supporterEmail: existingTx.supporterEmail,
            providerPayerEmail: payerInfo.providerPayerEmail,
            supporterName: existingTx.supporterName,
            providerPayerName: payerInfo.providerPayerName,
            isAnonymous: existingTx.isAnonymous,
          }));
        const now = new Date();
        const completedDate = data.paid_at ? new Date(data.paid_at) : now;

        await db
          .update(tipTransactions)
          .set({
            status: match.mappedStatus,
            supporterId: linkedSupporterId,
            providerReference: data.reference || existingTx.reference,
            providerTransactionId:
              data.id !== undefined && data.id !== null
                ? String(data.id)
                : existingTx.providerTransactionId,
            providerPayerName:
              payerInfo.providerPayerName || existingTx.providerPayerName,
            providerPayerEmail:
              payerInfo.providerPayerEmail || existingTx.providerPayerEmail,
            paymentMethod: data.channel || existingTx.paymentMethod,
            providerFeeMinor: feeMinor,
            netAmountMinor: netMinor,
            verificationSource: 'paystack_webhook',
            verifiedAt: match.mappedStatus === 'succeeded' ? now : existingTx.verifiedAt,
            completedAt:
              match.mappedStatus === 'succeeded' && !Number.isNaN(completedDate.getTime())
                ? completedDate
                : existingTx.completedAt,
            metadataJson: {
              ...(existingTx.metadataJson || {}),
              webhookEventId: providerEventId,
              verificationReason: match.reason || 'Verified via Paystack webhook',
            },
            updatedAt: now,
          })
          .where(eq(tipTransactions.id, existingTx.id));
      } else if (eventType === 'refund.processed') {
        await db
          .update(tipTransactions)
          .set({
            status: 'refunded',
            updatedAt: new Date(),
          })
          .where(eq(tipTransactions.id, existingTx.id));
      } else if (eventType === 'charge.failed') {
        if (existingTx.status !== 'succeeded') {
          await db
            .update(tipTransactions)
            .set({
              status: 'failed',
              updatedAt: new Date(),
            })
            .where(eq(tipTransactions.id, existingTx.id));
        }
      }
    }

    // Mark webhook configured automatically when a valid signed webhook arrives
    await db
      .update(paymentProviders)
      .set({ webhookConfigured: true, updatedAt: new Date() })
      .where(eq(paymentProviders.code, 'paystack'));

    return res.status(200).json({ received: true, duplicate: false });
  } catch (err) {
    console.error('Paystack webhook processing error:', err);
    return res.status(500).json({ error: 'Webhook processing error.' });
  }
});

// PayPal Official REST Webhook Handler — Verified via PayPal /v1/notifications/verify-webhook-signature & Strictly Idempotent
app.post('/api/webhooks/paypal', async (req, res) => {
  const decision = webhookLimiter.check(getClientIp(req));
  if (!decision.allowed) {
    return res.status(429).json({ error: 'Rate limit exceeded.' });
  }

  const webhookEvent = req.body as {
    id?: string;
    event_type?: string;
    resource?: {
      id?: string;
      status?: string;
      custom_id?: string;
      invoice_id?: string;
      amount?: { currency_code?: string; value?: string };
      supplementary_data?: { related_ids?: { order_id?: string } };
      purchase_units?: Array<{
        reference_id?: string;
        custom_id?: string;
        invoice_id?: string;
      }>;
    };
  };

  if (!webhookEvent || typeof webhookEvent !== 'object' || !webhookEvent.event_type) {
    return res.status(400).json({ error: 'Invalid PayPal webhook payload.' });
  }

  const sigCheck = await verifyPayPalWebhookSignature({
    headers: req.headers,
    webhookEvent: webhookEvent as unknown as Record<string, unknown>,
  });

  if (!sigCheck.valid) {
    await recordIdempotentPaymentEvent({
      transactionId: null,
      providerCode: 'paypal',
      eventType: 'webhook.signature_failed',
      providerEventId: `paypal:sig_fail:${crypto.randomUUID()}`,
      signatureValid: false,
      payload: {
        eventType: webhookEvent.event_type,
        reason: sigCheck.reason || 'Invalid PayPal webhook signature',
        ip: getClientIp(req),
      },
    }).catch(() => undefined);
    return res.status(401).json({
      error: sigCheck.reason || 'Invalid PayPal webhook signature.',
    });
  }

  try {
    const eventType = webhookEvent.event_type;
    const resource = webhookEvent.resource || {};
    const providerEventId = `paypal:${webhookEvent.id || `${eventType}:${resource.id || crypto.randomUUID()}`}`;

    // Locate transaction by internal reference (custom_id / invoice_id) or PayPal order ID (providerReference)
    const candidateRef =
      resource.custom_id?.trim() ||
      resource.invoice_id?.trim() ||
      resource.purchase_units?.[0]?.custom_id?.trim() ||
      resource.purchase_units?.[0]?.reference_id?.trim() ||
      '';
    const candidateOrderId =
      resource.supplementary_data?.related_ids?.order_id?.trim() ||
      (eventType.startsWith('CHECKOUT.ORDER.') ? resource.id?.trim() || '' : '');

    let existingTx: typeof tipTransactions.$inferSelect | undefined;
    if (candidateRef) {
      [existingTx] = await db
        .select()
        .from(tipTransactions)
        .where(eq(tipTransactions.reference, candidateRef));
    }
    if (!existingTx && candidateOrderId) {
      [existingTx] = await db
        .select()
        .from(tipTransactions)
        .where(eq(tipTransactions.providerReference, candidateOrderId));
    }

    // Atomic idempotency guard via unique provider_event_id
    const { duplicate } = await recordIdempotentPaymentEvent({
      transactionId: existingTx?.id ?? null,
      providerCode: 'paypal',
      eventType,
      providerEventId,
      signatureValid: true,
      payload: webhookEvent as unknown as Record<string, unknown>,
    });

    if (duplicate) {
      return res.status(200).json({ received: true, duplicate: true });
    }

    if (
      existingTx &&
      (existingTx.providerCode === 'paypal' || existingTx.providerCode === 'paypal_hosted')
    ) {
      const iso = getIsoCurrency(existingTx.processingCurrency);
      const decimals = iso?.decimals ?? 2;
      const isHostedTx = existingTx.providerCode === 'paypal_hosted';

      if (eventType === 'PAYMENT.CAPTURE.COMPLETED' && resource.id) {
        // Independently verify the completed capture directly with PayPal REST API
        const verifiedCapture = await fetchPayPalCaptureById(resource.id, decimals);
        if (verifiedCapture.configured && verifiedCapture.rawPayload) {
          // For PayPal Hosted Checkout (fixed or customer-set), PayPal's verified capture amount is authoritative
          const authoritativeAmountMinor = isHostedTx
            ? verifiedCapture.amountMinor ?? existingTx.amountMinor
            : existingTx.amountMinor;
          const authoritativeCurrency = isHostedTx
            ? (verifiedCapture.currency || existingTx.processingCurrency).toUpperCase()
            : existingTx.processingCurrency;

          const match = evaluatePayPalVerificationMatch({
            expectedAmountMinor: authoritativeAmountMinor,
            expectedCurrency: authoritativeCurrency,
            providerStatus:
              verifiedCapture.status === 'succeeded'
                ? 'COMPLETED'
                : verifiedCapture.status.toUpperCase(),
            providerAmountMinor: verifiedCapture.amountMinor ?? null,
            providerCurrency: verifiedCapture.currency ?? '',
          });

          if (canTransitionTransactionStatus(existingTx.status, match.mappedStatus)) {
            const feeMinor = verifiedCapture.providerFeeMinor ?? 0;
            const grossMinor = isHostedTx ? authoritativeAmountMinor : existingTx.grossAmountMinor;
            const netMinor = Math.max(0, grossMinor - feeMinor);
            const linkedSupporterId =
              existingTx.supporterId ??
              (await upsertSupporterForTransaction({
                supporterEmail: existingTx.supporterEmail,
                providerPayerEmail: verifiedCapture.providerPayerEmail,
                supporterName: existingTx.supporterName,
                providerPayerName: verifiedCapture.providerPayerName,
                isAnonymous: existingTx.isAnonymous,
              }));
            const now = new Date();
            const completedDate = verifiedCapture.completedAt
              ? new Date(verifiedCapture.completedAt)
              : now;

            await db
              .update(tipTransactions)
              .set({
                status: match.mappedStatus,
                supporterId: linkedSupporterId,
                amountMinor: grossMinor,
                grossAmountMinor: grossMinor,
                currencyCode: authoritativeCurrency,
                processingCurrency: authoritativeCurrency,
                providerReference: candidateOrderId || existingTx.providerReference,
                providerTransactionId:
                  verifiedCapture.captureId || resource.id || existingTx.providerTransactionId,
                providerPayerName:
                  verifiedCapture.providerPayerName || existingTx.providerPayerName,
                providerPayerEmail:
                  verifiedCapture.providerPayerEmail || existingTx.providerPayerEmail,
                paymentMethod: isHostedTx ? 'paypal_hosted_checkout' : 'paypal_checkout',
                providerFeeMinor: feeMinor,
                netAmountMinor: netMinor,
                verificationSource: isHostedTx ? 'paypal_hosted_webhook' : 'paypal_webhook',
                verifiedAt: match.mappedStatus === 'succeeded' ? now : existingTx.verifiedAt,
                completedAt:
                  match.mappedStatus === 'succeeded' && !Number.isNaN(completedDate.getTime())
                    ? completedDate
                    : existingTx.completedAt,
                metadataJson: {
                  ...(existingTx.metadataJson || {}),
                  webhookEventId: providerEventId,
                  paypalCaptureId: verifiedCapture.captureId || resource.id,
                  verificationReason:
                    match.reason ||
                    (isHostedTx
                      ? 'Verified via PayPal Hosted webhook & API capture check'
                      : 'Verified via PayPal webhook & API capture check'),
                },
                updatedAt: now,
              })
              .where(eq(tipTransactions.id, existingTx.id));
          }
        }
      } else if (
        eventType === 'CHECKOUT.ORDER.APPROVED' &&
        existingTx.status === 'pending' &&
        (candidateOrderId || existingTx.providerReference)
      ) {
        const orderIdToCapture = candidateOrderId || existingTx.providerReference!;
        const captured = await captureOrVerifyPayPalOrder({
          orderId: orderIdToCapture,
          reference: existingTx.reference,
          expectedDecimals: decimals,
        });

        if (captured.configured && captured.rawPayload) {
          const match = evaluatePayPalVerificationMatch({
            expectedAmountMinor: existingTx.amountMinor,
            expectedCurrency: existingTx.processingCurrency,
            providerStatus: captured.status === 'succeeded' ? 'COMPLETED' : captured.status.toUpperCase(),
            providerAmountMinor: captured.amountMinor ?? null,
            providerCurrency: captured.currency ?? '',
          });

          if (canTransitionTransactionStatus(existingTx.status, match.mappedStatus)) {
            const feeMinor = captured.providerFeeMinor ?? 0;
            const netMinor = Math.max(0, existingTx.grossAmountMinor - feeMinor);
            const linkedSupporterId =
              existingTx.supporterId ??
              (await upsertSupporterForTransaction({
                supporterEmail: existingTx.supporterEmail,
                providerPayerEmail: captured.providerPayerEmail,
                supporterName: existingTx.supporterName,
                providerPayerName: captured.providerPayerName,
                isAnonymous: existingTx.isAnonymous,
              }));
            const now = new Date();
            const completedDate = captured.completedAt
              ? new Date(captured.completedAt)
              : now;

            await db
              .update(tipTransactions)
              .set({
                status: match.mappedStatus,
                supporterId: linkedSupporterId,
                providerReference: orderIdToCapture,
                providerTransactionId:
                  captured.captureId || existingTx.providerTransactionId,
                providerPayerName:
                  captured.providerPayerName || existingTx.providerPayerName,
                providerPayerEmail:
                  captured.providerPayerEmail || existingTx.providerPayerEmail,
                paymentMethod: 'paypal_checkout',
                providerFeeMinor: feeMinor,
                netAmountMinor: netMinor,
                verificationSource: 'paypal_webhook',
                verifiedAt: match.mappedStatus === 'succeeded' ? now : existingTx.verifiedAt,
                completedAt:
                  match.mappedStatus === 'succeeded' && !Number.isNaN(completedDate.getTime())
                    ? completedDate
                    : existingTx.completedAt,
                metadataJson: {
                  ...(existingTx.metadataJson || {}),
                  webhookEventId: providerEventId,
                  ...(captured.captureId ? { paypalCaptureId: captured.captureId } : {}),
                  verificationReason: match.reason || 'Captured automatically on PayPal order approval webhook',
                },
                updatedAt: now,
              })
              .where(eq(tipTransactions.id, existingTx.id));
          }
        }
      } else if (
        eventType === 'PAYMENT.CAPTURE.DENIED' ||
        eventType === 'PAYMENT.CAPTURE.DECLINED'
      ) {
        if (canTransitionTransactionStatus(existingTx.status, 'failed')) {
          await db
            .update(tipTransactions)
            .set({
              status: 'failed',
              metadataJson: {
                ...(existingTx.metadataJson || {}),
                webhookEventId: providerEventId,
              },
              updatedAt: new Date(),
            })
            .where(eq(tipTransactions.id, existingTx.id));
        }
      } else if (
        eventType === 'PAYMENT.CAPTURE.REFUNDED' ||
        eventType === 'PAYMENT.CAPTURE.REVERSED'
      ) {
        if (canTransitionTransactionStatus(existingTx.status, 'refunded')) {
          await db
            .update(tipTransactions)
            .set({
              status: 'refunded',
              metadataJson: {
                ...(existingTx.metadataJson || {}),
                webhookEventId: providerEventId,
              },
              updatedAt: new Date(),
            })
            .where(eq(tipTransactions.id, existingTx.id));
        }
      }
    } else if (!existingTx && eventType === 'PAYMENT.CAPTURE.COMPLETED' && resource.id) {
      // Unattributed PayPal capture (for example, a direct payment via shared PayPal Hosted Link/QR without invoice_id).
      // We independently verify the capture and log the verified event without fabricating creator attribution.
      const verifiedCapture = await fetchPayPalCaptureById(resource.id, 2);
      await recordIdempotentPaymentEvent({
        transactionId: null,
        providerCode: 'paypal_hosted',
        eventType: 'paypal.hosted.unattributed_capture',
        providerEventId: `paypal:unattributed_capture:${resource.id}`,
        signatureValid: true,
        payload: {
          captureId: resource.id,
          verified: verifiedCapture.verified,
          status: verifiedCapture.status,
          amountMinor: verifiedCapture.amountMinor ?? null,
          currency: verifiedCapture.currency ?? null,
          attributionStatus: 'unattributed_hosted_capture',
          note: 'Verified PayPal capture arrived without an internal Gratilo reference. Match it via Admin → Transactions using Verify PayPal Capture ID.',
        },
      }).catch(() => undefined);
    }

    // Mark webhook configured ONLY after a genuine signed PayPal webhook passes official verification
    await db
      .update(paymentProviders)
      .set({ webhookConfigured: true, updatedAt: new Date() })
      .where(eq(paymentProviders.code, 'paypal'));
    await db
      .update(paymentProviders)
      .set({ webhookConfigured: true, updatedAt: new Date() })
      .where(eq(paymentProviders.code, 'paypal_hosted'));

    return res.status(200).json({ received: true, duplicate: false });
  } catch (err) {
    console.error('PayPal webhook processing error:', err);
    return res.status(500).json({ error: 'PayPal webhook processing error.' });
  }
});

// Telegram Discovery Bot Webhook — Verified via X-Telegram-Bot-Api-Secret-Token
app.post('/api/webhooks/telegram', async (req, res) => {
  const decision = webhookLimiter.check(getClientIp(req));
  if (!decision.allowed) {
    return res.status(429).json({ error: 'Rate limit exceeded.' });
  }

  const tgStatus = getTelegramConfigStatus(getBaseAppUrl(req));
  if (!tgStatus.tokenPresent || !tgStatus.webhookSecretPresent) {
    return res.status(503).json({
      error: 'Telegram bot webhook credentials are not configured on the server yet.',
    });
  }

  const headerSecret = req.headers['x-telegram-bot-api-secret-token'] as string | undefined;
  if (!verifyTelegramWebhookSecret(headerSecret)) {
    return res.status(401).json({ error: 'Invalid Telegram webhook secret token.' });
  }

  try {
    const update = (req.body || {}) as TelegramUpdate;
    const result = await handleTelegramUpdate(update, getBaseAppUrl(req), {
      listPublishedCreators: listPublishedCreatorsForBot,
      getPublishedCreatorBySlug: getPublishedCreatorForBotBySlug,
    });
    return res.status(200).json({ ok: true, ...result });
  } catch (err) {
    console.error('Telegram webhook error:', err);
    return res.status(500).json({ error: 'Telegram webhook processing failed.' });
  }
});

// ============================================================================
// PROTECTED ADMIN & STAFF API ROUTES
// ============================================================================

app.get('/api/admin/me', requireAuth, (req: AuthRequest, res) => {
  res.json({ actor: req.actor });
});

app.get(
  '/api/admin/overview',
  requireAuth,
  requirePermission('view_dashboard'),
  async (req: AuthRequest, res) => {
    try {
      const overview = await getAdminDashboardOverview({
        preset: typeof req.query.preset === 'string' ? req.query.preset : undefined,
        fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
        toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
        currencyCode:
          typeof req.query.currencyCode === 'string' ? req.query.currencyCode : undefined,
      });
      // If staff lacks transaction visibility, omit raw financial sums while keeping creator counts
      if (req.actor?.role === 'staff' && !req.actor.permissions.canViewTransactions) {
        return res.json({
          range: overview.range,
          summary: {
            activeCreators: overview.summary.activeCreators,
            totalCreators: overview.summary.totalCreators,
            restrictedFinancials: true,
          },
          creatorBreakdown: overview.creatorBreakdown.map((c) => ({
            creatorId: c.creatorId,
            name: c.name,
            slug: c.slug,
            status: c.status,
            primaryImageUrl: c.primaryImageUrl,
          })),
        });
      }
      return res.json(overview);
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

app.get(
  '/api/admin/creators/:id/analytics',
  requireAuth,
  requirePermission('view_transactions'),
  async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid creator ID.' });
    }
    try {
      const analytics = await getCreatorAnalyticsById(id);
      if (!analytics) {
        return res.status(404).json({ error: 'Creator not found.' });
      }
      return res.json(analytics);
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

// Creators CRUD
const creatorPayloadSchema = z.object({
  name: z.string().min(1).max(80),
  slug: z.string().min(2).max(48),
  shortIntro: z.string().min(4).max(260),
  bio: z.string().max(1500).optional().default(''),
  welcomeMessage: z.string().max(240).optional().default(''),
  preferredWording: z.string().max(80).optional().default('Send appreciation'),
  suggestedAmountsJson: z
    .record(z.string(), z.array(z.number().positive()).max(6))
    .nullable()
    .optional(),
  customCategoriesJson: z
    .array(
      z.object({
        name: z.string().min(1).max(60),
        description: z.string().max(140).optional(),
        suggestedAmountMajor: z.number().positive().optional(),
      })
    )
    .nullable()
    .optional(),
  socialLinksJson: z
    .object({
      telegram: z.string().optional(),
      instagram: z.string().optional(),
      x: z.string().optional(),
      website: z.string().optional(),
    })
    .optional(),
  paypalHostedConfigJson: z
    .object({
      enabled: z.boolean().optional(),
      hostedButtonId: z.string().max(40).optional(),
      hostedPaymentUrl: z.string().max(300).optional(),
      currencyCode: z.string().max(3).optional(),
      pricingMode: z.enum(['fixed', 'customer_set']).optional(),
      fixedAmountMajor: z.number().positive().nullable().optional(),
      qrCodeImageUrl: z.string().max(400).nullable().optional(),
      label: z.string().max(80).optional(),
    })
    .nullable()
    .optional(),
  status: z.enum(['active', 'inactive', 'archived']).optional().default('active'),
});

function cleanSocialLinks(links?: Record<string, string | undefined>) {
  const out: Record<string, string> = {};
  if (!links) return out;
  for (const key of ['telegram', 'instagram', 'x', 'website']) {
    const clean = sanitizeExternalHttpUrl(links[key]);
    if (clean) out[key] = clean;
  }
  return out;
}

app.get(
  '/api/admin/creators/check-slug',
  requireAuth,
  requirePermission('view_dashboard'),
  async (req: AuthRequest, res) => {
    const rawSlug = typeof req.query.slug === 'string' ? req.query.slug : '';
    const excludeId = req.query.excludeId ? Number(req.query.excludeId) : null;
    const check = validateSlug(rawSlug);
    if (!check.valid) {
      return res.json({ available: false, normalized: check.normalized, reason: check.error });
    }
    try {
      const [existing] = await db
        .select({ id: creatorProfiles.id })
        .from(creatorProfiles)
        .where(eq(creatorProfiles.slug, check.normalized));
      if (existing && existing.id !== excludeId) {
        return res.json({
          available: false,
          normalized: check.normalized,
          reason: `/${check.normalized} is already assigned to another creator.`,
        });
      }
      return res.json({ available: true, normalized: check.normalized });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

app.get(
  '/api/admin/creators',
  requireAuth,
  requirePermission('view_dashboard'),
  async (req: AuthRequest, res) => {
    try {
      const creators = await listAdminCreators();
      const canSeeFinance =
        req.actor?.role === 'owner' ||
        Boolean(req.actor?.permissions.canViewTransactions);
      const data = canSeeFinance
        ? creators
        : creators.map((c) => ({ ...c, stats: undefined }));
      return res.json({ creators: data });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

app.post(
  '/api/admin/creators',
  requireAuth,
  requirePermission('create_creator'),
  async (req: AuthRequest, res) => {
    if (!adminWriteLimiter.check(req.actor!.uid).allowed) {
      return res.status(429).json({ error: 'Too many requests.' });
    }
    const parsed = creatorPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid creator profile fields.',
      });
    }

    const slugCheck = validateSlug(parsed.data.slug);
    if (!slugCheck.valid) {
      return res.status(400).json({ error: slugCheck.error });
    }

    try {
      const result = await createCreatorProfile({
        ...parsed.data,
        slug: slugCheck.normalized,
        socialLinksJson: cleanSocialLinks(parsed.data.socialLinksJson),
        createdByEmail: req.actor!.email,
      });

      if (result.conflict || !result.creator) {
        return res.status(409).json({
          error: `The link "/${slugCheck.normalized}" is already in use. Please choose a unique slug.`,
        });
      }

      await recordAuditLog({
        actor: req.actor!,
        action: 'creator.created',
        targetType: 'creator_profile',
        targetId: result.creator.id,
        details: { name: result.creator.name, slug: result.creator.slug },
        ipAddress: getClientIp(req),
      });

      return res.status(201).json({ creator: result.creator });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

app.patch(
  '/api/admin/creators/:id',
  requireAuth,
  requirePermission('edit_creator'),
  async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid creator ID.' });
    }

    const partialSchema = creatorPayloadSchema.partial().extend({
      restore: z.boolean().optional(),
    });
    const parsed = partialSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid update fields.',
      });
    }

    let normalizedSlug: string | undefined;
    if (parsed.data.slug !== undefined) {
      const slugCheck = validateSlug(parsed.data.slug);
      if (!slugCheck.valid) {
        return res.status(400).json({ error: slugCheck.error });
      }
      normalizedSlug = slugCheck.normalized;
    }

    try {
      const { restore, socialLinksJson, ...rest } = parsed.data;
      const result = await updateCreatorProfile(id, {
        ...rest,
        ...(normalizedSlug ? { slug: normalizedSlug } : {}),
        ...(socialLinksJson
          ? { socialLinksJson: cleanSocialLinks(socialLinksJson) }
          : {}),
        ...(restore ? { deletedAt: null, status: 'active' as const } : {}),
      });

      if (result.conflict) {
        return res.status(409).json({ error: 'That creator link slug is already taken.' });
      }
      if (!result.creator) {
        return res.status(404).json({ error: 'Creator profile not found.' });
      }

      await recordAuditLog({
        actor: req.actor!,
        action: restore ? 'creator.restored' : 'creator.updated',
        targetType: 'creator_profile',
        targetId: id,
        details: { slug: result.creator.slug, status: result.creator.status },
        ipAddress: getClientIp(req),
      });

      return res.json({ creator: result.creator });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

app.delete(
  '/api/admin/creators/:id',
  requireAuth,
  requirePermission('delete_creator'),
  async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid creator ID.' });
    }
    try {
      const outcome = await deleteOrArchiveCreatorSafely(id);
      if (!outcome.creator) {
        return res.status(404).json({ error: 'Creator profile not found.' });
      }
      await recordAuditLog({
        actor: req.actor!,
        action:
          outcome.mode === 'soft_archived'
            ? 'creator.soft_archived'
            : 'creator.deleted',
        targetType: 'creator_profile',
        targetId: id,
        details: { slug: outcome.creator.slug, reason: outcome.reason },
        ipAddress: getClientIp(req),
      });
      return res.json(outcome);
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

// Creator Images Management (Max 5 strictly enforced)
app.post(
  '/api/admin/creators/:id/images',
  requireAuth,
  requirePermission('manage_images'),
  (req: AuthRequest, res: Response, next) => {
    upload.single('image')(req, res, (err) => {
      if (err) {
        return res.status(400).json({ error: (err as Error).message });
      }
      return next();
    });
  },
  async (req: AuthRequest, res) => {
    const creatorId = Number(req.params.id);
    if (!Number.isInteger(creatorId) || creatorId <= 0) {
      return res.status(400).json({ error: 'Invalid creator ID.' });
    }

    const file = req.file;
    if (!file) {
      return res.status(400).json({ error: 'Please select an image file to upload.' });
    }

    try {
      const existing = await getCreatorImages(creatorId);
      const check = validateImageUploadInput({
        currentImageCount: existing.length,
        mimeType: file.mimetype,
        sizeBytes: file.size,
      });

      if (!check.valid) {
        fs.unlink(file.path, () => undefined);
        return res.status(400).json({ error: check.error });
      }

      const magicCheck = validateImageMagicBytes(fs.readFileSync(file.path), file.mimetype);
      if (!magicCheck.valid) {
        fs.unlink(file.path, () => undefined);
        return res.status(400).json({ error: magicCheck.error });
      }

      const stored = await storeCreatorImageFile({
        localFilePath: file.path,
        filename: file.filename,
        mimeType: file.mimetype,
        creatorId,
      });

      const altText =
        typeof req.body.altText === 'string' && req.body.altText.trim()
          ? req.body.altText.trim().slice(0, 140)
          : 'Creator photograph';
      const makePrimary = req.body.isPrimary === 'true' || req.body.isPrimary === true;

      const added = await addCreatorImage({
        creatorId,
        url: stored.url,
        altText,
        mimeType: file.mimetype,
        sizeBytes: file.size,
        makePrimary,
      });

      if (added.limitExceeded || !added.image) {
        await cleanupCreatorImageAsset(stored.url);
        return res
          .status(400)
          .json({ error: 'Maximum of 5 photographs per creator reached.' });
      }

      await recordAuditLog({
        actor: req.actor!,
        action: 'creator_image.uploaded',
        targetType: 'creator_profile',
        targetId: creatorId,
        details: {
          imageId: added.image.id,
          isPrimary: added.image.isPrimary,
          storageBackend: stored.storageBackend,
        },
        ipAddress: getClientIp(req),
      });

      return res.status(201).json({
        image: added.image,
        storageBackend: stored.storageBackend,
        images: await getCreatorImages(creatorId),
      });
    } catch (err) {
      fs.unlink(file.path, () => undefined);
      if (err instanceof StorageConfigurationError) {
        return res.status(503).json({ error: err.message });
      }
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

app.put(
  '/api/admin/creators/:id/images/:imageId/replace',
  requireAuth,
  requirePermission('manage_images'),
  (req: AuthRequest, res: Response, next) => {
    upload.single('image')(req, res, (err) => {
      if (err) {
        return res.status(400).json({ error: (err as Error).message });
      }
      return next();
    });
  },
  async (req: AuthRequest, res) => {
    const creatorId = Number(req.params.id);
    const imageId = Number(req.params.imageId);
    const file = req.file;
    if (!file) {
      return res.status(400).json({ error: 'Please select a replacement image.' });
    }
    try {
      const check = validateImageUploadInput({
        currentImageCount: 0,
        mimeType: file.mimetype,
        sizeBytes: file.size,
        isReplacement: true,
      });
      if (!check.valid) {
        fs.unlink(file.path, () => undefined);
        return res.status(400).json({ error: check.error });
      }

      const magicCheck = validateImageMagicBytes(fs.readFileSync(file.path), file.mimetype);
      if (!magicCheck.valid) {
        fs.unlink(file.path, () => undefined);
        return res.status(400).json({ error: magicCheck.error });
      }

      const stored = await storeCreatorImageFile({
        localFilePath: file.path,
        filename: file.filename,
        mimeType: file.mimetype,
        creatorId,
      });

      const result = await replaceCreatorImage(creatorId, imageId, {
        url: stored.url,
        altText:
          typeof req.body.altText === 'string' && req.body.altText.trim()
            ? req.body.altText.trim().slice(0, 140)
            : undefined,
        mimeType: file.mimetype,
        sizeBytes: file.size,
      });

      if (!result) {
        await cleanupCreatorImageAsset(stored.url);
        return res.status(404).json({ error: 'Image not found for this creator.' });
      }

      await cleanupCreatorImageAsset(result.previousUrl);

      await recordAuditLog({
        actor: req.actor!,
        action: 'creator_image.replaced',
        targetType: 'creator_profile',
        targetId: creatorId,
        details: { imageId, storageBackend: stored.storageBackend },
        ipAddress: getClientIp(req),
      });

      return res.json({
        image: result.updated,
        storageBackend: stored.storageBackend,
        images: await getCreatorImages(creatorId),
      });
    } catch (err) {
      fs.unlink(file.path, () => undefined);
      if (err instanceof StorageConfigurationError) {
        return res.status(503).json({ error: err.message });
      }
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

app.patch(
  '/api/admin/creators/:id/images/:imageId/primary',
  requireAuth,
  requirePermission('manage_images'),
  async (req: AuthRequest, res) => {
    const creatorId = Number(req.params.id);
    const imageId = Number(req.params.imageId);
    try {
      const updated = await setPrimaryCreatorImage(creatorId, imageId);
      if (!updated) {
        return res.status(404).json({ error: 'Image not found for this creator.' });
      }
      await recordAuditLog({
        actor: req.actor!,
        action: 'creator_image.set_primary',
        targetType: 'creator_profile',
        targetId: creatorId,
        details: { imageId },
        ipAddress: getClientIp(req),
      });
      return res.json({ images: await getCreatorImages(creatorId) });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

app.post(
  '/api/admin/creators/:id/images/reorder',
  requireAuth,
  requirePermission('manage_images'),
  async (req: AuthRequest, res) => {
    const creatorId = Number(req.params.id);
    const parsed = z.object({ imageIds: z.array(z.number().int().positive()) }).safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid image ordering payload.' });
    }
    try {
      const images = await reorderCreatorImages(creatorId, parsed.data.imageIds);
      await recordAuditLog({
        actor: req.actor!,
        action: 'creator_image.reordered',
        targetType: 'creator_profile',
        targetId: creatorId,
        details: { order: parsed.data.imageIds },
        ipAddress: getClientIp(req),
      });
      return res.json({ images });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

app.delete(
  '/api/admin/creators/:id/images/:imageId',
  requireAuth,
  requirePermission('manage_images'),
  async (req: AuthRequest, res) => {
    const creatorId = Number(req.params.id);
    const imageId = Number(req.params.imageId);
    try {
      const deleted = await deleteCreatorImage(creatorId, imageId);
      if (!deleted) {
        return res.status(404).json({ error: 'Image not found.' });
      }
      await cleanupCreatorImageAsset(deleted.url);
      await recordAuditLog({
        actor: req.actor!,
        action: 'creator_image.deleted',
        targetType: 'creator_profile',
        targetId: creatorId,
        details: { imageId, deletedUrl: deleted.url },
        ipAddress: getClientIp(req),
      });
      return res.json({ images: await getCreatorImages(creatorId) });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

// Appreciation Categories
const categorySchema = z.object({
  name: z.string().min(2).max(60),
  description: z.string().max(160).optional().default(''),
  iconKey: z.string().max(32).optional().default('heart'),
  suggestedAmountMajor: z.number().int().positive(),
  defaultCurrency: z.string().length(3).optional().default('KES'),
  displayOrder: z.number().int().min(0).optional().default(0),
  isActive: z.boolean().optional().default(true),
});

app.get(
  '/api/admin/categories',
  requireAuth,
  requirePermission('view_dashboard'),
  async (_req, res) => {
    try {
      res.json({ categories: await listAppreciationCategories() });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  }
);

app.post(
  '/api/admin/categories',
  requireAuth,
  requirePermission('manage_categories'),
  async (req: AuthRequest, res) => {
    const parsed = categorySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid category.' });
    }
    try {
      const slug = `${normalizeSlug(parsed.data.name)}-${crypto.randomBytes(2).toString('hex')}`;
      const [created] = await db
        .insert(appreciationCategories)
        .values({
          ...parsed.data,
          slug,
          defaultCurrency: parsed.data.defaultCurrency.toUpperCase(),
        })
        .returning();

      await recordAuditLog({
        actor: req.actor!,
        action: 'category.created',
        targetType: 'appreciation_category',
        targetId: created.id,
        details: { name: created.name },
        ipAddress: getClientIp(req),
      });
      return res.status(201).json({ category: created });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

app.patch(
  '/api/admin/categories/:id',
  requireAuth,
  requirePermission('manage_categories'),
  async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const parsed = categorySchema.partial().safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid category update.' });
    }
    try {
      const [updated] = await db
        .update(appreciationCategories)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(appreciationCategories.id, id))
        .returning();
      if (!updated) return res.status(404).json({ error: 'Category not found.' });

      await recordAuditLog({
        actor: req.actor!,
        action: 'category.updated',
        targetType: 'appreciation_category',
        targetId: id,
        details: { name: updated.name, isActive: updated.isActive },
        ipAddress: getClientIp(req),
      });
      return res.json({ category: updated });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

app.delete(
  '/api/admin/categories/:id',
  requireAuth,
  requirePermission('manage_categories'),
  async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    try {
      const [deleted] = await db
        .delete(appreciationCategories)
        .where(eq(appreciationCategories.id, id))
        .returning();
      if (!deleted) return res.status(404).json({ error: 'Category not found.' });
      await recordAuditLog({
        actor: req.actor!,
        action: 'category.deleted',
        targetType: 'appreciation_category',
        targetId: id,
        details: { name: deleted.name },
        ipAddress: getClientIp(req),
      });
      return res.json({ deleted: true });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

// Transactions, Details, Notes, Flags, Reconciliation, Supporters & Reports
app.get(
  '/api/admin/transactions',
  requireAuth,
  requirePermission('view_transactions'),
  async (req, res) => {
    try {
      const sortRaw = typeof req.query.sortBy === 'string' ? req.query.sortBy : 'newest';
      const sortBy =
        sortRaw === 'oldest' || sortRaw === 'amount_desc' || sortRaw === 'amount_asc'
          ? sortRaw
          : 'newest';

      const result = await queryAdminTransactions({
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        creatorId: req.query.creatorId ? Number(req.query.creatorId) : undefined,
        providerCode:
          typeof req.query.providerCode === 'string' ? req.query.providerCode : undefined,
        currencyCode:
          typeof req.query.currencyCode === 'string' ? req.query.currencyCode : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        flaggedOnly: req.query.flaggedOnly === 'true',
        fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
        toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
        sortBy,
        page: req.query.page ? Number(req.query.page) : 1,
        pageSize: req.query.pageSize ? Number(req.query.pageSize) : 20,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  }
);

app.get(
  '/api/admin/transactions/export.csv',
  requireAuth,
  requirePermission('export_transactions'),
  async (req: AuthRequest, res) => {
    try {
      const result = await queryAdminTransactions({
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        creatorId: req.query.creatorId ? Number(req.query.creatorId) : undefined,
        providerCode:
          typeof req.query.providerCode === 'string' ? req.query.providerCode : undefined,
        currencyCode:
          typeof req.query.currencyCode === 'string' ? req.query.currencyCode : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        flaggedOnly: req.query.flaggedOnly === 'true',
        fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
        toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
        page: 1,
        pageSize: 500,
      });

      const header = [
        'Reference',
        'Payment Description',
        'Creator',
        'Category',
        'Amount',
        'Currency',
        'Gross Minor',
        'Provider Fee Minor',
        'Net Minor',
        'Provider',
        'Method',
        'Provider Reference',
        'Provider Transaction ID',
        'Status',
        'Verification Source',
        'Supporter',
        'Supporter Email',
        'Provider Payer Name',
        'Provider Payer Email',
        'Flagged',
        'Message',
        'Created At',
        'Verified At',
        'Completed At',
      ];
      const lines = [
        header.map(escapeCsvCell).join(','),
        ...result.items.map((tx) => {
          const decimals = getIsoCurrency(tx.currencyCode)?.decimals ?? 2;
          return [
            tx.reference,
            tx.paymentDescription,
            tx.creatorName,
            tx.categoryNameSnapshot,
            formatMinorToMajorString(tx.amountMinor, decimals),
            tx.currencyCode,
            tx.grossAmountMinor,
            tx.providerFeeMinor,
            tx.netAmountMinor,
            tx.providerCode,
            tx.paymentMethod,
            tx.providerReference,
            tx.providerTransactionId,
            tx.status,
            tx.verificationSource,
            tx.supporterDisplayLabel,
            tx.supporterEmail,
            tx.providerPayerName,
            tx.providerPayerEmail,
            tx.isFlagged ? `Yes (${tx.flagReason || 'Flagged'})` : 'No',
            tx.message,
            tx.createdAt,
            tx.verifiedAt || '',
            tx.completedAt || '',
          ]
            .map(escapeCsvCell)
            .join(',');
        }),
      ];

      await recordAuditLog({
        actor: req.actor!,
        action: 'transactions.exported_csv',
        targetType: 'tip_transaction',
        details: { count: result.items.length },
        ipAddress: getClientIp(req),
      });

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="gratilo-transactions-${new Date().toISOString().slice(0, 10)}.csv"`
      );
      return res.send(lines.join('\n'));
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

app.get(
  '/api/admin/transactions/:reference',
  requireAuth,
  requirePermission('view_transactions'),
  async (req: AuthRequest, res) => {
    try {
      const detail = await getAdminTransactionDetail(req.params.reference);
      if (!detail) {
        return res.status(404).json({ error: 'Transaction not found.' });
      }
      return res.json(detail);
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

app.post(
  '/api/admin/transactions/:reference/notes',
  requireAuth,
  requirePermission('add_transaction_note'),
  async (req: AuthRequest, res) => {
    const parsed = z.object({ note: z.string().min(2).max(1000) }).safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Please enter a note (2–1000 characters).' });
    }
    try {
      const created = await addAdminTransactionNote({
        reference: req.params.reference,
        authorEmail: req.actor!.email,
        authorRole: req.actor!.role,
        note: parsed.data.note,
      });
      if (!created) {
        return res.status(404).json({ error: 'Transaction not found.' });
      }
      await recordAuditLog({
        actor: req.actor!,
        action: 'transaction.note_added',
        targetType: 'tip_transaction',
        targetId: req.params.reference.trim(),
        details: { noteId: created.id },
        ipAddress: getClientIp(req),
      });
      return res.status(201).json({ note: created });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

app.patch(
  '/api/admin/transactions/:reference/flag',
  requireAuth,
  requirePermission('flag_transaction'),
  async (req: AuthRequest, res) => {
    const parsed = z
      .object({
        isFlagged: z.boolean(),
        flagReason: z.string().max(400).optional().default(''),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid flag payload.' });
    }
    try {
      const updated = await setAdminTransactionFlag({
        reference: req.params.reference,
        isFlagged: parsed.data.isFlagged,
        flagReason: parsed.data.flagReason,
        actorEmail: req.actor!.email,
      });
      if (!updated) {
        return res.status(404).json({ error: 'Transaction not found.' });
      }
      await recordAuditLog({
        actor: req.actor!,
        action: parsed.data.isFlagged ? 'transaction.flagged' : 'transaction.unflagged',
        targetType: 'tip_transaction',
        targetId: updated.reference,
        details: { flagReason: parsed.data.flagReason || '' },
        ipAddress: getClientIp(req),
      });
      return res.json({ detail: await getAdminTransactionDetail(updated.reference) });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

app.post(
  '/api/admin/transactions/:reference/reconcile',
  requireAuth,
  requirePermission('manage_payments'),
  async (req: AuthRequest, res) => {
    try {
      const reference = req.params.reference.trim();
      const [tx] = await db
        .select()
        .from(tipTransactions)
        .where(eq(tipTransactions.reference, reference));
      if (!tx) return res.status(404).json({ error: 'Transaction not found.' });

      if (tx.providerCode === 'paystack') {
        const verify = await verifyPaystackTransaction(tx.reference);
        if (!verify.configured) {
          return res.status(400).json({ error: verify.error });
        }

        const match = evaluatePaystackVerificationMatch({
          expectedAmountMinor: tx.amountMinor,
          expectedCurrency: tx.processingCurrency,
          providerStatus: verify.status === 'succeeded' ? 'success' : verify.status,
          providerAmountMinor: verify.amountMinor ?? 0,
          providerCurrency: verify.currency ?? '',
        });

        const feeMinor = verify.providerFeeMinor ?? 0;
        const linkedSupporterId =
          tx.supporterId ??
          (await upsertSupporterForTransaction({
            supporterEmail: tx.supporterEmail,
            providerPayerEmail: verify.providerPayerEmail,
            supporterName: tx.supporterName,
            providerPayerName: verify.providerPayerName,
            isAnonymous: tx.isAnonymous,
          }));
        const now = new Date();
        const completedDate = verify.completedAt
          ? new Date(verify.completedAt)
          : match.mappedStatus === 'succeeded'
            ? now
            : tx.completedAt;

        const [updated] = await db
          .update(tipTransactions)
          .set({
            status: match.mappedStatus,
            supporterId: linkedSupporterId,
            providerReference: verify.providerReference || tx.reference,
            providerTransactionId:
              verify.providerTransactionId || tx.providerTransactionId,
            providerPayerName: verify.providerPayerName || tx.providerPayerName,
            providerPayerEmail: verify.providerPayerEmail || tx.providerPayerEmail,
            paymentMethod: verify.paymentMethod || tx.paymentMethod,
            providerFeeMinor: feeMinor,
            netAmountMinor: Math.max(0, tx.grossAmountMinor - feeMinor),
            verificationSource: 'paystack_verify',
            verifiedAt: match.mappedStatus === 'succeeded' ? now : tx.verifiedAt,
            completedAt:
              completedDate && !Number.isNaN(completedDate.getTime())
                ? completedDate
                : tx.completedAt,
            updatedAt: now,
          })
          .where(eq(tipTransactions.id, tx.id))
          .returning();

        await recordIdempotentPaymentEvent({
          transactionId: tx.id,
          providerCode: 'paystack',
          eventType: `paystack.reconcile.${match.mappedStatus}`,
          providerEventId: `paystack:reconcile:${tx.reference}:${Date.now()}`,
          signatureValid: true,
          payload: {
            source: 'admin_reconcile',
            status: match.mappedStatus,
            providerTransactionId: verify.providerTransactionId || '',
            reason: match.reason || 'Reconciled with Paystack API',
          },
        });

        await recordAuditLog({
          actor: req.actor!,
          action: 'transaction.reconciled',
          targetType: 'tip_transaction',
          targetId: tx.reference,
          details: { provider: 'paystack', previousStatus: tx.status, newStatus: updated.status },
          ipAddress: getClientIp(req),
        });

        const detail = await getAdminTransactionDetail(tx.reference);
        return res.json({ transaction: detail?.transaction || updated, detail });
      }

      if (tx.providerCode === 'paypal') {
        if (!tx.providerReference) {
          return res.status(400).json({
            error: 'No PayPal order ID is linked to this pending record yet.',
          });
        }
        const iso = getIsoCurrency(tx.processingCurrency);
        const paypalVerify = await captureOrVerifyPayPalOrder({
          orderId: tx.providerReference,
          reference: tx.reference,
          expectedDecimals: iso?.decimals ?? 2,
        });
        if (!paypalVerify.configured) {
          return res.status(400).json({ error: paypalVerify.error });
        }

        const match = evaluatePayPalVerificationMatch({
          expectedAmountMinor: tx.amountMinor,
          expectedCurrency: tx.processingCurrency,
          providerStatus:
            paypalVerify.status === 'succeeded'
              ? 'COMPLETED'
              : paypalVerify.status === 'cancelled'
                ? 'VOIDED'
                : paypalVerify.status === 'refunded'
                  ? 'REFUNDED'
                  : paypalVerify.status === 'failed'
                    ? 'FAILED'
                    : 'PENDING',
          providerAmountMinor: paypalVerify.amountMinor ?? null,
          providerCurrency: paypalVerify.currency ?? '',
        });

        const nextStatus = canTransitionTransactionStatus(tx.status, match.mappedStatus)
          ? match.mappedStatus
          : tx.status;

        const feeMinor = paypalVerify.providerFeeMinor ?? tx.providerFeeMinor;
        const linkedSupporterId =
          tx.supporterId ??
          (await upsertSupporterForTransaction({
            supporterEmail: tx.supporterEmail,
            providerPayerEmail: paypalVerify.providerPayerEmail,
            supporterName: tx.supporterName,
            providerPayerName: paypalVerify.providerPayerName,
            isAnonymous: tx.isAnonymous,
          }));
        const now = new Date();
        const completedDate = paypalVerify.completedAt
          ? new Date(paypalVerify.completedAt)
          : nextStatus === 'succeeded'
            ? now
            : tx.completedAt;

        const [updated] = await db
          .update(tipTransactions)
          .set({
            status: nextStatus,
            supporterId: linkedSupporterId,
            providerTransactionId:
              paypalVerify.captureId || tx.providerTransactionId,
            providerPayerName:
              paypalVerify.providerPayerName || tx.providerPayerName,
            providerPayerEmail:
              paypalVerify.providerPayerEmail || tx.providerPayerEmail,
            paymentMethod: 'paypal_checkout',
            providerFeeMinor: feeMinor,
            netAmountMinor: Math.max(0, tx.grossAmountMinor - feeMinor),
            verificationSource:
              nextStatus === 'succeeded' ? 'paypal_verify' : tx.verificationSource,
            verifiedAt: nextStatus === 'succeeded' ? now : tx.verifiedAt,
            completedAt:
              completedDate && !Number.isNaN(completedDate.getTime())
                ? completedDate
                : tx.completedAt,
            metadataJson: {
              ...(tx.metadataJson || {}),
              ...(paypalVerify.captureId ? { paypalCaptureId: paypalVerify.captureId } : {}),
              verificationReason: match.reason || 'Reconciled via PayPal Orders API v2',
            },
            updatedAt: now,
          })
          .where(eq(tipTransactions.id, tx.id))
          .returning();

        await recordIdempotentPaymentEvent({
          transactionId: tx.id,
          providerCode: 'paypal',
          eventType: `paypal.reconcile.${nextStatus}`,
          providerEventId: `paypal:reconcile:${tx.reference}:${Date.now()}`,
          signatureValid: true,
          payload: {
            source: 'admin_reconcile',
            status: nextStatus,
            captureId: paypalVerify.captureId || '',
            reason: match.reason || 'Reconciled via PayPal Orders API v2',
          },
        });

        await recordAuditLog({
          actor: req.actor!,
          action: 'transaction.reconciled',
          targetType: 'tip_transaction',
          targetId: tx.reference,
          details: { provider: 'paypal', previousStatus: tx.status, newStatus: updated.status },
          ipAddress: getClientIp(req),
        });

        const detail = await getAdminTransactionDetail(tx.reference);
        return res.json({ transaction: detail?.transaction || updated, detail });
      }

      if (tx.providerCode === 'paypal_hosted') {
        return res.status(400).json({
          error:
            'PayPal Hosted Checkout intents cannot be verified by internal reference alone. Enter the PayPal Capture ID from your PayPal Activity / webhook to verify it securely against PayPal’s API.',
        });
      }

      return res.status(400).json({ error: 'Unsupported payment provider for reconciliation.' });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

// Owner-only Server-Side PayPal Capture ID Verification for PayPal Hosted Checkout transactions
app.post(
  '/api/admin/transactions/:reference/verify-hosted-capture',
  requireAuth,
  requirePermission('manage_payments'),
  async (req: AuthRequest, res) => {
    const parsed = z
      .object({
        captureId: z.string().trim().min(6).max(64),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ error: 'Please provide a valid PayPal Capture ID.' });
    }

    const captureId = parsed.data.captureId;
    try {
      const reference = req.params.reference.trim();
      const [tx] = await db
        .select()
        .from(tipTransactions)
        .where(eq(tipTransactions.reference, reference));

      if (!tx) return res.status(404).json({ error: 'Transaction not found.' });
      if (tx.providerCode !== 'paypal_hosted') {
        return res.status(400).json({
          error: 'Capture ID lookup is intended for PayPal Hosted Checkout transactions.',
        });
      }
      if (!isPayPalApiConfigured()) {
        return res.status(400).json({
          error:
            'PayPal REST API credentials (PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET) must be configured on the server to independently verify a PayPal Capture ID.',
        });
      }

      // Prevent linking the same PayPal Capture ID to two different transactions (anti-double-attribution)
      const [alreadyUsed] = await db
        .select({ reference: tipTransactions.reference })
        .from(tipTransactions)
        .where(eq(tipTransactions.providerTransactionId, captureId));
      if (alreadyUsed && alreadyUsed.reference !== tx.reference) {
        return res.status(409).json({
          error: `Capture ID ${captureId} is already verified against transaction ${alreadyUsed.reference}.`,
        });
      }

      const iso = getIsoCurrency(tx.processingCurrency);
      const decimals = iso?.decimals ?? 2;
      const verifiedCapture = await fetchPayPalCaptureById(captureId, decimals);
      if (!verifiedCapture.configured || !verifiedCapture.rawPayload) {
        return res.status(400).json({
          error:
            verifiedCapture.error ||
            'PayPal could not locate that Capture ID on your merchant account.',
        });
      }

      if (verifiedCapture.status !== 'succeeded' || !verifiedCapture.amountMinor) {
        return res.status(400).json({
          error: `PayPal reports capture ${captureId} status as "${verifiedCapture.status}". Only COMPLETED captures can be marked verified.`,
        });
      }

      const authoritativeCurrency = (
        verifiedCapture.currency || tx.currencyCode
      ).toUpperCase();
      const grossMinor = verifiedCapture.amountMinor;
      const feeMinor = verifiedCapture.providerFeeMinor ?? 0;
      const netMinor = Math.max(0, grossMinor - feeMinor);
      const now = new Date();
      const completedDate = verifiedCapture.completedAt
        ? new Date(verifiedCapture.completedAt)
        : now;

      const [updated] = await db
        .update(tipTransactions)
        .set({
          status: 'succeeded',
          amountMinor: grossMinor,
          grossAmountMinor: grossMinor,
          currencyCode: authoritativeCurrency,
          processingCurrency: authoritativeCurrency,
          providerTransactionId: captureId,
          providerFeeMinor: feeMinor,
          netAmountMinor: netMinor,
          verificationSource: 'paypal_hosted_capture_verify',
          verifiedAt: now,
          completedAt: !Number.isNaN(completedDate.getTime()) ? completedDate : now,
          metadataJson: {
            ...(tx.metadataJson || {}),
            paypalCaptureId: captureId,
            verificationReason:
              'Independently verified against PayPal Captures API by Master Admin',
          },
          updatedAt: now,
        })
        .where(eq(tipTransactions.id, tx.id))
        .returning();

      await recordIdempotentPaymentEvent({
        transactionId: tx.id,
        providerCode: 'paypal_hosted',
        eventType: 'paypal_hosted.capture_verified',
        providerEventId: `paypal_hosted:capture_verify:${tx.reference}:${captureId}`,
        signatureValid: true,
        payload: {
          source: 'paypal_hosted_capture_verify',
          captureId,
          amountMinor: grossMinor,
          currency: authoritativeCurrency,
          verifiedBy: req.actor!.email,
        },
      });

      await recordAuditLog({
        actor: req.actor!,
        action: 'transaction.hosted_capture_verified',
        targetType: 'tip_transaction',
        targetId: tx.reference,
        details: {
          captureId,
          amountMinor: grossMinor,
          currency: authoritativeCurrency,
        },
        ipAddress: getClientIp(req),
      });

      const detail = await getAdminTransactionDetail(tx.reference);
      return res.json({ transaction: detail?.transaction || updated, detail });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

// Supporters / Customer Directory (OWNER ONLY)
app.get(
  '/api/admin/supporters',
  requireAuth,
  requirePermission('view_supporters'),
  async (req, res) => {
    try {
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const result = await listSupportersDirectory(search);
      return res.json(result);
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

app.get(
  '/api/admin/supporters/:id',
  requireAuth,
  requirePermission('view_supporters'),
  async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid supporter ID.' });
    }
    try {
      const detail = await getSupporterDetailById(id);
      if (!detail) return res.status(404).json({ error: 'Supporter not found.' });
      return res.json(detail);
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

app.patch(
  '/api/admin/supporters/:id',
  requireAuth,
  requirePermission('manage_supporters'),
  async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid supporter ID.' });
    }
    const parsed = z
      .object({
        displayName: z.string().max(100).optional(),
        internalNotes: z.string().max(2000).optional(),
        isFlagged: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid supporter update fields.' });
    }
    try {
      const updated = await updateSupporterRecord(id, parsed.data);
      if (!updated) return res.status(404).json({ error: 'Supporter not found.' });
      await recordAuditLog({
        actor: req.actor!,
        action: 'supporter.updated',
        targetType: 'supporter',
        targetId: id,
        details: { isFlagged: updated.isFlagged },
        ipAddress: getClientIp(req),
      });
      return res.json({ detail: await getSupporterDetailById(id) });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

// Comprehensive Financial Reports CSV Export (OWNER ONLY)
app.get(
  '/api/admin/reports/export.csv',
  requireAuth,
  requirePermission('export_reports'),
  async (req: AuthRequest, res) => {
    try {
      const reportType =
        typeof req.query.type === 'string' ? req.query.type.toLowerCase() : 'transactions';
      const fromDate =
        typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined;
      const toDate = typeof req.query.toDate === 'string' ? req.query.toDate : undefined;
      const currencyCode =
        typeof req.query.currencyCode === 'string' ? req.query.currencyCode : undefined;
      const creatorId = req.query.creatorId ? Number(req.query.creatorId) : undefined;
      const providerCode =
        typeof req.query.providerCode === 'string' ? req.query.providerCode : undefined;

      let filename = `gratilo-${reportType}-report-${new Date().toISOString().slice(0, 10)}.csv`;
      const lines: string[] = [];

      if (reportType === 'supporters') {
        const dir = await listSupportersDirectory();
        lines.push(
          [
            'Supporter Name',
            'Email',
            'Provider Payer Name',
            'Transactions',
            'Verified Transactions',
            'Verified Totals By Currency',
            'Creators Supported',
            'Most Recent Transaction',
            'Flagged',
            'Internal Notes',
          ]
            .map(escapeCsvCell)
            .join(',')
        );
        for (const s of dir.supporters) {
          const totalsStr = Object.entries(s.totalsByCurrency)
            .map(([cur, v]) => {
              const dec = getIsoCurrency(cur)?.decimals ?? 2;
              return `${cur} ${formatMinorToMajorString(v.grossMinor, dec)}`;
            })
            .join(' | ');
          lines.push(
            [
              s.displayName,
              s.normalizedEmail || '',
              s.providerPayerName,
              s.transactionCount,
              s.verifiedCount,
              totalsStr || 'None',
              s.creatorsSupported.map((c) => c.name).join('; '),
              s.mostRecentTransactionAt || '',
              s.isFlagged ? 'Yes' : 'No',
              s.internalNotes,
            ]
              .map(escapeCsvCell)
              .join(',')
          );
        }
      } else if (reportType === 'providers') {
        const overview = await getAdminDashboardOverview({
          preset: fromDate || toDate ? 'custom' : 'all',
          fromDate,
          toDate,
          currencyCode,
        });
        lines.push(
          [
            'Provider',
            'Total Attempts',
            'Verified',
            'Pending',
            'Failed/Cancelled',
            'Refunded',
            'Success Rate (%)',
            'Verified Gross By Currency',
          ]
            .map(escapeCsvCell)
            .join(',')
        );
        for (const p of overview.providerBreakdown) {
          const totalAttempts =
            p.verifiedCount + p.pendingCount + p.failedCount + p.refundedCount;
          const successRate =
            totalAttempts > 0
              ? Math.round((p.verifiedCount / totalAttempts) * 100)
              : 0;
          const totalsStr = Object.entries(p.volumeByCurrency)
            .map(([cur, v]) => {
              const dec = getIsoCurrency(cur)?.decimals ?? 2;
              return `${cur} ${formatMinorToMajorString(v.grossMinor, dec)}`;
            })
            .join(' | ');
          lines.push(
            [
              p.displayName,
              totalAttempts,
              p.verifiedCount,
              p.pendingCount,
              p.failedCount,
              p.refundedCount,
              successRate,
              totalsStr || 'None',
            ]
              .map(escapeCsvCell)
              .join(',')
          );
        }
      } else if (reportType === 'daily' || reportType === 'monthly') {
        const result = await queryAdminTransactions({
          creatorId,
          providerCode,
          currencyCode,
          status: 'succeeded',
          fromDate,
          toDate,
          page: 1,
          pageSize: 500,
        });
        const grouped = new Map<
          string,
          { period: string; currency: string; count: number; grossMinor: number; feeMinor: number; netMinor: number }
        >();
        for (const tx of result.items) {
          const period =
            reportType === 'monthly'
              ? tx.createdAt.slice(0, 7)
              : tx.createdAt.slice(0, 10);
          const key = `${period}:${tx.currencyCode}`;
          const existing = grouped.get(key) || {
            period,
            currency: tx.currencyCode,
            count: 0,
            grossMinor: 0,
            feeMinor: 0,
            netMinor: 0,
          };
          existing.count += 1;
          existing.grossMinor += tx.grossAmountMinor;
          existing.feeMinor += tx.providerFeeMinor;
          existing.netMinor += tx.netAmountMinor;
          grouped.set(key, existing);
        }
        lines.push(
          ['Period', 'Currency', 'Verified Tips', 'Gross Amount', 'Provider Fees', 'Net Amount']
            .map(escapeCsvCell)
            .join(',')
        );
        for (const row of Array.from(grouped.values()).sort((a, b) =>
          b.period.localeCompare(a.period)
        )) {
          const dec = getIsoCurrency(row.currency)?.decimals ?? 2;
          lines.push(
            [
              row.period,
              row.currency,
              row.count,
              formatMinorToMajorString(row.grossMinor, dec),
              formatMinorToMajorString(row.feeMinor, dec),
              formatMinorToMajorString(row.netMinor, dec),
            ]
              .map(escapeCsvCell)
              .join(',')
          );
        }
      } else {
        // transactions | creator | failed | refunds
        const statusFilter =
          reportType === 'failed'
            ? 'failed_or_cancelled'
            : reportType === 'refunds'
              ? 'refunded'
              : undefined;
        const result = await queryAdminTransactions({
          creatorId,
          providerCode,
          currencyCode,
          status: statusFilter,
          fromDate,
          toDate,
          page: 1,
          pageSize: 500,
        });
        lines.push(
          [
            'Reference',
            'Payment Description',
            'Creator',
            'Amount',
            'Currency',
            'Provider',
            'Method',
            'Status',
            'Verification Source',
            'Supporter',
            'Supporter Email',
            'Provider Transaction ID',
            'Created At',
            'Verified At',
          ]
            .map(escapeCsvCell)
            .join(',')
        );
        for (const tx of result.items) {
          const dec = getIsoCurrency(tx.currencyCode)?.decimals ?? 2;
          lines.push(
            [
              tx.reference,
              tx.paymentDescription,
              tx.creatorName,
              formatMinorToMajorString(tx.amountMinor, dec),
              tx.currencyCode,
              tx.providerCode,
              tx.paymentMethod,
              tx.status,
              tx.verificationSource,
              tx.supporterDisplayLabel,
              tx.supporterEmail || tx.providerPayerEmail,
              tx.providerTransactionId,
              tx.createdAt,
              tx.verifiedAt || '',
            ]
              .map(escapeCsvCell)
              .join(',')
          );
        }
      }

      await recordAuditLog({
        actor: req.actor!,
        action: 'report.exported_csv',
        targetType: 'financial_report',
        targetId: reportType,
        details: { reportType, rowCount: Math.max(0, lines.length - 1) },
        ipAddress: getClientIp(req),
      });

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.send(lines.join('\n'));
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

// Staff Management (OWNER ONLY)
const staffSchema = z.object({
  email: z.string().email(),
  displayName: z.string().min(1).max(80),
  permissions: z.object({
    canCreateCreators: z.boolean(),
    canEditCreators: z.boolean(),
    canManageImages: z.boolean(),
    canViewTransactions: z.boolean(),
    canManageCategories: z.boolean(),
  }),
});

app.get(
  '/api/admin/staff',
  requireAuth,
  requirePermission('manage_staff'),
  async (_req, res) => {
    try {
      res.json({ staff: await listStaffMembers() });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  }
);

app.post(
  '/api/admin/staff',
  requireAuth,
  requirePermission('manage_staff'),
  async (req: AuthRequest, res) => {
    const parsed = staffSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid staff details.' });
    }
    try {
      const member = await upsertStaffMember({
        ...parsed.data,
        invitedByEmail: req.actor!.email,
      });
      await recordAuditLog({
        actor: req.actor!,
        action: 'staff.authorized',
        targetType: 'staff_user',
        targetId: member.id,
        details: { email: member.email, permissions: member.permissionsJson },
        ipAddress: getClientIp(req),
      });
      return res.status(201).json({ member });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

app.patch(
  '/api/admin/staff/:id',
  requireAuth,
  requirePermission('manage_staff'),
  async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const parsed = z
      .object({
        displayName: z.string().min(1).max(80).optional(),
        isActive: z.boolean().optional(),
        permissions: staffSchema.shape.permissions.optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid staff update payload.' });
    }

    try {
      const [updated] = await db
        .update(staffUsers)
        .set({
          ...(parsed.data.displayName ? { displayName: parsed.data.displayName } : {}),
          ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
          ...(parsed.data.permissions ? { permissionsJson: parsed.data.permissions } : {}),
          updatedAt: new Date(),
        })
        .where(eq(staffUsers.id, id))
        .returning();

      if (!updated) return res.status(404).json({ error: 'Staff member not found.' });

      await recordAuditLog({
        actor: req.actor!,
        action: 'staff.updated',
        targetType: 'staff_user',
        targetId: id,
        details: { email: updated.email, isActive: updated.isActive },
        ipAddress: getClientIp(req),
      });
      return res.json({ member: updated });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

app.delete(
  '/api/admin/staff/:id',
  requireAuth,
  requirePermission('manage_staff'),
  async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    try {
      const [deleted] = await db
        .delete(staffUsers)
        .where(eq(staffUsers.id, id))
        .returning();
      if (!deleted) return res.status(404).json({ error: 'Staff member not found.' });
      await recordAuditLog({
        actor: req.actor!,
        action: 'staff.removed',
        targetType: 'staff_user',
        targetId: id,
        details: { email: deleted.email },
        ipAddress: getClientIp(req),
      });
      return res.json({ deleted: true });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

// Payment Provider & Currency Configuration (OWNER ONLY — Never exposes secret keys)
app.get(
  '/api/admin/payments',
  requireAuth,
  requirePermission('manage_payments'),
  async (req, res) => {
    try {
      const config = await getPaymentConfiguration();
      const baseUrl = getBaseAppUrl(req);
      const paypalEnv = getPayPalEnvStatus();
      const supabaseEnv = getSupabaseEnvStatus();
      const brand = await getBrandSettings();
      const customDomain = (brand.domain || 'gratilo.co.ke').replace(/^https?:\/\//i, '').replace(/\/+$/, '');
      const envAppUrl = (process.env.APP_URL || '').trim();
      const isTemporaryHost = /run\.app|localhost|127\.0\.0\.1/i.test(baseUrl);

      return res.json({
        providers: config.providers,
        currencies: config.currencies,
        serverSecretStatus: {
          paystackSecretKeyPresent: isPaystackSecretConfigured(),
          paystackKeyMode: getPaystackKeyMode(),
          paystackPublicKeyPresent: Boolean((process.env.PAYSTACK_PUBLIC_KEY || '').trim()),
          webhookEndpointUrl: `${baseUrl}/api/webhooks/paystack`,
          paypalClientIdPresent: paypalEnv.clientIdPresent,
          paypalClientSecretPresent: paypalEnv.clientSecretPresent,
          paypalWebhookIdPresent: paypalEnv.webhookIdPresent,
          paypalMode: paypalEnv.mode,
          paypalApiConfigured: paypalEnv.apiConfigured,
          paypalWebhookEndpointUrl: `${baseUrl}/api/webhooks/paypal`,
          supabaseStorageConfigured: isSupabaseStorageConfigured(),
          supabaseUrlPresent: supabaseEnv.urlPresent,
          supabaseSecretKeyPresent: supabaseEnv.keyPresent,
          supabaseKeyFormat: supabaseEnv.keyFormat,
          supabaseBucket: supabaseEnv.bucket,
        },
        deploymentDiagnostics: {
          currentOrigin: baseUrl,
          currentHost: new URL(baseUrl).host,
          currentHostUrl: baseUrl,
          configuredAppUrl: envAppUrl || null,
          targetDomain: customDomain,
          targetOrigin: `https://${customDomain}`,
          targetRootUrl: `https://${customDomain}`,
          targetWwwUrl: `https://www.${customDomain}`,
          isCustomDomainActive: !isTemporaryHost && new URL(baseUrl).hostname === customDomain,
          isTemporaryHost,
          hostingRuntime: 'Google Cloud Run (unified Express + Vite Node.js service)',
          frontendAndApiHost: 'Google Cloud Run (unified Express + Vite Node.js service)',
          databaseBackend: 'Google Cloud SQL (PostgreSQL · europe-west2)',
          databaseHost: 'Google Cloud SQL (PostgreSQL · europe-west2)',
          authProvider: 'Firebase Authentication (Google Sign-In)',
          storageBackend: isSupabaseStorageConfigured()
            ? `Supabase Storage (bucket: ${supabaseEnv.bucket})`
            : 'Unconfigured (Supabase Storage required for persistent uploads)',
          cloudflareWorkersUsed: false,
          netlifyUsed: false,
          targetPaystackWebhookUrl: `https://${customDomain}/api/webhooks/paystack`,
          targetPayPalWebhookUrl: `https://${customDomain}/api/webhooks/paypal`,
          currentPaystackWebhookUrl: `${baseUrl}/api/webhooks/paystack`,
          currentPayPalWebhookUrl: `${baseUrl}/api/webhooks/paypal`,
          productionPaystackWebhookUrl: `https://${customDomain}/api/webhooks/paystack`,
          productionPayPalWebhookUrl: `https://${customDomain}/api/webhooks/paypal`,
          telegram: getTelegramConfigStatus(baseUrl),
        },
      });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

app.patch(
  '/api/admin/payments/providers/:code',
  requireAuth,
  requirePermission('manage_payments'),
  async (req: AuthRequest, res) => {
    const code = req.params.code;
    if (code !== 'paystack' && code !== 'paypal' && code !== 'paypal_hosted') {
      return res.status(400).json({ error: 'Unsupported payment provider.' });
    }

    const parsed = z
      .object({
        isEnabled: z.boolean().optional(),
        mode: z.enum(['test', 'sandbox', 'live']).optional(),
        channels: z.array(z.string()).optional(),
        hostedButtonId: z.string().max(40).optional(),
        hostedPaymentUrl: z.string().max(300).optional(),
        sdkClientId: z.string().max(180).optional(),
        currencyCode: z.string().min(3).max(3).optional(),
        pricingMode: z.enum(['fixed', 'customer_set']).optional(),
        fixedAmountMajor: z.number().positive().nullable().optional(),
        temporarilyUnavailable: z.boolean().optional(),
        unavailableReason: z.string().max(260).optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid provider settings.' });
    }

    try {
      const [existing] = await db
        .select()
        .from(paymentProviders)
        .where(eq(paymentProviders.code, code));
      if (!existing) return res.status(404).json({ error: 'Provider not found.' });

      const nextPublicConfig: Record<string, unknown> = { ...(existing.publicConfigJson || {}) };

      if (code === 'paypal') {
        // Strip any legacy PayPal.Me keys if present
        delete nextPublicConfig.paypalMeUrl;
        delete nextPublicConfig.tested;
        nextPublicConfig.integration = 'rest_orders_v2';
        nextPublicConfig.verificationModel = 'server_api_and_webhook';
        nextPublicConfig.appName = 'basic_Gradilo';
      }

      if (code === 'paystack' && parsed.data.channels) {
        nextPublicConfig.channels = parsed.data.channels;
      }

      if (code === 'paypal_hosted') {
        if (parsed.data.hostedButtonId !== undefined) {
          const validBtn = validatePayPalHostedButtonId(parsed.data.hostedButtonId);
          if (!validBtn) {
            return res.status(400).json({ error: 'Invalid PayPal Hosted Button ID.' });
          }
          nextPublicConfig.hostedButtonId = validBtn;
        }
        if (parsed.data.hostedPaymentUrl !== undefined) {
          const validUrl = validatePayPalHostedUrl(parsed.data.hostedPaymentUrl);
          if (!validUrl) {
            return res.status(400).json({
              error: 'Hosted payment URL must be an official https://www.paypal.com/... link.',
            });
          }
          nextPublicConfig.hostedPaymentUrl = validUrl;
        }
        if (parsed.data.sdkClientId !== undefined) {
          nextPublicConfig.sdkClientId = parsed.data.sdkClientId.trim();
        }
        if (parsed.data.currencyCode !== undefined) {
          nextPublicConfig.currencyCode = parsed.data.currencyCode.toUpperCase();
        }
        if (parsed.data.pricingMode !== undefined) {
          nextPublicConfig.pricingMode = parsed.data.pricingMode;
        }
        if (parsed.data.fixedAmountMajor !== undefined) {
          nextPublicConfig.fixedAmountMajor = parsed.data.fixedAmountMajor;
        }
        nextPublicConfig.integration = 'hosted_buttons_ncp';
        nextPublicConfig.verificationModel = 'webhook_and_capture_verify';
      }

      if (parsed.data.temporarilyUnavailable !== undefined) {
        nextPublicConfig.temporarilyUnavailable = parsed.data.temporarilyUnavailable;
      }
      if (parsed.data.unavailableReason !== undefined) {
        nextPublicConfig.unavailableReason = parsed.data.unavailableReason.trim();
      }

      const [updated] = await db
        .update(paymentProviders)
        .set({
          ...(parsed.data.isEnabled !== undefined ? { isEnabled: parsed.data.isEnabled } : {}),
          ...(parsed.data.mode ? { mode: parsed.data.mode } : {}),
          publicConfigJson: nextPublicConfig,
          updatedAt: new Date(),
        })
        .where(eq(paymentProviders.code, code))
        .returning();

      await recordAuditLog({
        actor: req.actor!,
        action: 'payment_provider.updated',
        targetType: 'payment_provider',
        targetId: code,
        details: { isEnabled: updated.isEnabled, mode: updated.mode },
        ipAddress: getClientIp(req),
      });

      return res.json({ provider: updated });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

// Upload optional PayPal-generated QR code image (platform-wide or creator-specific)
app.post(
  '/api/admin/payments/paypal-hosted/qr',
  requireAuth,
  requirePermission('manage_payments'),
  upload.single('image'),
  async (req: AuthRequest, res) => {
    const file = req.file;
    if (!file) {
      return res.status(400).json({ error: 'Please select a QR code image (PNG, JPEG, or WebP).' });
    }

    const validation = validateImageUploadInput({
      currentImageCount: 0,
      mimeType: file.mimetype,
      sizeBytes: file.size,
      isReplacement: true,
    });
    if (!validation.valid) {
      fs.unlink(file.path, () => undefined);
      return res.status(400).json({ error: validation.error });
    }

    const magicCheck = validateImageMagicBytes(fs.readFileSync(file.path), file.mimetype);
    if (!magicCheck.valid) {
      fs.unlink(file.path, () => undefined);
      return res.status(400).json({ error: magicCheck.error });
    }

    const creatorIdRaw = req.body?.creatorId ? Number(req.body.creatorId) : null;

    try {
      const stored = await storeCreatorImageFile({
        localFilePath: file.path,
        filename: file.filename,
        mimeType: file.mimetype,
        creatorId: creatorIdRaw && Number.isInteger(creatorIdRaw) ? creatorIdRaw : 0,
      });

      if (creatorIdRaw && Number.isInteger(creatorIdRaw) && creatorIdRaw > 0) {
        const [creator] = await db
          .select()
          .from(creatorProfiles)
          .where(eq(creatorProfiles.id, creatorIdRaw));
        if (!creator) {
          await cleanupCreatorImageAsset(stored.url);
          return res.status(404).json({ error: 'Creator not found.' });
        }
        const prevUrl = creator.paypalHostedConfigJson?.qrCodeImageUrl;
        const nextConfig = {
          ...(creator.paypalHostedConfigJson || {}),
          qrCodeImageUrl: stored.url,
        };
        const [updated] = await db
          .update(creatorProfiles)
          .set({ paypalHostedConfigJson: nextConfig, updatedAt: new Date() })
          .where(eq(creatorProfiles.id, creator.id))
          .returning();
        if (prevUrl && prevUrl !== stored.url) {
          await cleanupCreatorImageAsset(prevUrl);
        }
        await recordAuditLog({
          actor: req.actor!,
          action: 'paypal_hosted.qr_uploaded',
          targetType: 'creator_profile',
          targetId: creator.id,
          details: { storageBackend: stored.storageBackend },
          ipAddress: getClientIp(req),
        });
        return res.json({ qrCodeImageUrl: stored.url, creator: updated });
      }

      const [provider] = await db
        .select()
        .from(paymentProviders)
        .where(eq(paymentProviders.code, 'paypal_hosted'));
      if (!provider) {
        await cleanupCreatorImageAsset(stored.url);
        return res.status(404).json({ error: 'PayPal Hosted provider record not found.' });
      }
      const prevUrl =
        typeof provider.publicConfigJson?.qrCodeImageUrl === 'string'
          ? provider.publicConfigJson.qrCodeImageUrl
          : null;
      const nextPublicConfig = {
        ...DEFAULT_PAYPAL_HOSTED_CONFIG,
        ...(provider.publicConfigJson || {}),
        qrCodeImageUrl: stored.url,
      };
      const [updated] = await db
        .update(paymentProviders)
        .set({ publicConfigJson: nextPublicConfig, updatedAt: new Date() })
        .where(eq(paymentProviders.code, 'paypal_hosted'))
        .returning();
      if (prevUrl && prevUrl !== stored.url) {
        await cleanupCreatorImageAsset(prevUrl);
      }
      await recordAuditLog({
        actor: req.actor!,
        action: 'paypal_hosted.qr_uploaded',
        targetType: 'payment_provider',
        targetId: 'paypal_hosted',
        details: { storageBackend: stored.storageBackend },
        ipAddress: getClientIp(req),
      });
      return res.json({ qrCodeImageUrl: stored.url, provider: updated });
    } catch (err) {
      fs.unlink(file.path, () => undefined);
      if (err instanceof StorageConfigurationError) {
        return res.status(503).json({ error: err.message });
      }
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

app.delete(
  '/api/admin/payments/paypal-hosted/qr',
  requireAuth,
  requirePermission('manage_payments'),
  async (req: AuthRequest, res) => {
    try {
      const creatorIdRaw = req.query.creatorId ? Number(req.query.creatorId) : null;
      if (creatorIdRaw && Number.isInteger(creatorIdRaw) && creatorIdRaw > 0) {
        const [creator] = await db
          .select()
          .from(creatorProfiles)
          .where(eq(creatorProfiles.id, creatorIdRaw));
        if (!creator) return res.status(404).json({ error: 'Creator not found.' });
        const prevUrl = creator.paypalHostedConfigJson?.qrCodeImageUrl;
        const nextConfig = { ...(creator.paypalHostedConfigJson || {}), qrCodeImageUrl: null };
        await db
          .update(creatorProfiles)
          .set({ paypalHostedConfigJson: nextConfig, updatedAt: new Date() })
          .where(eq(creatorProfiles.id, creator.id));
        if (prevUrl) await cleanupCreatorImageAsset(prevUrl);
        return res.json({ removed: true });
      }

      const [provider] = await db
        .select()
        .from(paymentProviders)
        .where(eq(paymentProviders.code, 'paypal_hosted'));
      if (!provider) return res.status(404).json({ error: 'Provider not found.' });
      const prevUrl =
        typeof provider.publicConfigJson?.qrCodeImageUrl === 'string'
          ? provider.publicConfigJson.qrCodeImageUrl
          : null;
      const nextPublicConfig = { ...(provider.publicConfigJson || {}), qrCodeImageUrl: null };
      await db
        .update(paymentProviders)
        .set({ publicConfigJson: nextPublicConfig, updatedAt: new Date() })
        .where(eq(paymentProviders.code, 'paypal_hosted'));
      if (prevUrl) await cleanupCreatorImageAsset(prevUrl);
      return res.json({ removed: true });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

app.post(
  '/api/admin/payments/providers/:code/health',
  requireAuth,
  requirePermission('manage_payments'),
  async (req: AuthRequest, res) => {
    const code = req.params.code;
    try {
      if (code === 'paystack') {
        const health = await checkPaystackHealth();
        await db
          .update(paymentProviders)
          .set({
            healthStatus: health.healthy
              ? 'healthy'
              : health.configured
                ? 'error'
                : 'needs_configuration',
            mode: health.mode === 'live' ? 'live' : 'test',
            lastHealthCheckAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(paymentProviders.code, 'paystack'));

        await recordAuditLog({
          actor: req.actor!,
          action: 'payment_provider.health_check',
          targetType: 'payment_provider',
          targetId: 'paystack',
          details: { healthy: health.healthy, mode: health.mode },
          ipAddress: getClientIp(req),
        });
        return res.json({ health });
      }

      if (code === 'paypal') {
        const health = await checkPayPalHealth();
        await db
          .update(paymentProviders)
          .set({
            healthStatus: health.healthy
              ? 'healthy'
              : health.configured
                ? 'error'
                : 'needs_configuration',
            mode: health.mode,
            lastHealthCheckAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(paymentProviders.code, 'paypal'));

        await recordAuditLog({
          actor: req.actor!,
          action: 'payment_provider.health_check',
          targetType: 'payment_provider',
          targetId: 'paypal',
          details: {
            healthy: health.healthy,
            mode: health.mode,
            webhookIdConfigured: health.webhookIdConfigured,
          },
          ipAddress: getClientIp(req),
        });

        return res.json({ health });
      }

      if (code === 'supabase') {
        const health = await checkSupabaseStorageHealth();
        await recordAuditLog({
          actor: req.actor!,
          action: 'storage.health_check',
          targetType: 'storage',
          targetId: 'supabase',
          details: {
            configured: health.configured,
            healthy: health.healthy,
            bucket: health.bucket,
            bucketReady: health.bucketReady,
          },
          ipAddress: getClientIp(req),
        });
        return res.json({ health });
      }

      return res.status(400).json({ error: 'Unknown provider.' });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

app.patch(
  '/api/admin/payments/currencies/:id',
  requireAuth,
  requirePermission('manage_payments'),
  async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const parsed = z
      .object({
        isEnabled: z.boolean().optional(),
        minAmountMajor: z.number().int().positive().optional(),
        maxAmountMajor: z.number().int().positive().optional(),
        processingCurrency: z.string().length(3).optional(),
        settlementCurrency: z.string().length(3).optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid currency configuration.' });
    }

    try {
      const [updated] = await db
        .update(supportedCurrencies)
        .set({
          ...parsed.data,
          ...(parsed.data.processingCurrency
            ? { processingCurrency: parsed.data.processingCurrency.toUpperCase() }
            : {}),
          ...(parsed.data.settlementCurrency
            ? { settlementCurrency: parsed.data.settlementCurrency.toUpperCase() }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(supportedCurrencies.id, id))
        .returning();

      if (!updated) return res.status(404).json({ error: 'Currency rule not found.' });

      await recordAuditLog({
        actor: req.actor!,
        action: 'currency.updated',
        targetType: 'supported_currency',
        targetId: `${updated.providerCode}:${updated.code}`,
        details: { isEnabled: updated.isEnabled, min: updated.minAmountMajor, max: updated.maxAmountMajor },
        ipAddress: getClientIp(req),
      });

      return res.json({ currency: updated });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

app.post(
  '/api/admin/payments/currencies',
  requireAuth,
  requirePermission('manage_payments'),
  async (req: AuthRequest, res) => {
    const parsed = z
      .object({
        code: z.string().length(3),
        providerCode: z.enum(['paystack', 'paypal']),
        minAmountMajor: z.number().int().positive(),
        maxAmountMajor: z.number().int().positive(),
        settlementCurrency: z.string().length(3).default('KES'),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid currency input.' });
    }

    const iso = getIsoCurrency(parsed.data.code);
    if (!iso) {
      return res.status(400).json({ error: 'Currency code is not in the ISO 4217 registry.' });
    }

    try {
      const [created] = await db
        .insert(supportedCurrencies)
        .values({
          code: iso.code,
          providerCode: parsed.data.providerCode,
          name: iso.name,
          symbol: iso.symbol,
          minorUnitDecimals: iso.decimals,
          minAmountMajor: parsed.data.minAmountMajor,
          maxAmountMajor: parsed.data.maxAmountMajor,
          processingCurrency: iso.code,
          settlementCurrency: parsed.data.settlementCurrency.toUpperCase(),
          isEnabled: true,
        })
        .onConflictDoUpdate({
          target: [supportedCurrencies.code, supportedCurrencies.providerCode],
          set: {
            minAmountMajor: parsed.data.minAmountMajor,
            maxAmountMajor: parsed.data.maxAmountMajor,
            isEnabled: true,
            updatedAt: new Date(),
          },
        })
        .returning();

      return res.status(201).json({ currency: created });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

// Audit Logs (OWNER ONLY)
app.get(
  '/api/admin/audit-logs',
  requireAuth,
  requirePermission('view_audit_logs'),
  async (_req, res) => {
    try {
      res.json({ logs: await listAuditLogs(120) });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  }
);

// Centralized Brand Settings (OWNER ONLY)
app.get(
  '/api/admin/telegram/status',
  requireAuth,
  requirePermission('manage_brand_settings'),
  (req, res) => {
    return res.json({ telegram: getTelegramConfigStatus(getBaseAppUrl(req)) });
  }
);

app.post(
  '/api/admin/telegram/webhook',
  requireAuth,
  requirePermission('manage_brand_settings'),
  async (req: AuthRequest, res) => {
    const status = getTelegramConfigStatus(getBaseAppUrl(req));
    const result = await registerTelegramWebhook(status.webhookUrl);
    await recordAuditLog({
      actor: req.actor!,
      action: 'telegram.webhook_registered',
      targetType: 'telegram_bot',
      targetId: status.botUsername || 'unconfigured',
      details: { ok: result.ok, webhookUrl: status.webhookUrl, description: result.description },
      ipAddress: getClientIp(req),
    });
    if (!result.ok) {
      return res.status(400).json({ error: result.description || 'Could not register Telegram webhook.', status });
    }
    return res.json({ ok: true, description: result.description, status });
  }
);

app.get(
  '/api/admin/settings',
  requireAuth,
  requirePermission('manage_brand_settings'),
  async (_req, res) => {
    try {
      res.json({ brand: await getBrandSettings() });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  }
);

app.patch(
  '/api/admin/settings',
  requireAuth,
  requirePermission('manage_brand_settings'),
  async (req: AuthRequest, res) => {
    const parsed = z
      .object({
        siteName: z.string().min(2).max(60).optional(),
        domain: z.string().min(3).max(100).optional(),
        tagline: z.string().min(4).max(180).optional(),
        contactEmail: z.string().email().optional(),
        primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
        defaultCurrency: z.string().length(3).optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid brand settings.' });
    }

    try {
      const updated = await updateBrandSettings(parsed.data, req.actor!.email);
      await recordAuditLog({
        actor: req.actor!,
        action: 'brand_settings.updated',
        targetType: 'platform_settings',
        targetId: 'brand',
        details: { siteName: updated.siteName, domain: updated.domain },
        ipAddress: getClientIp(req),
      });
      return res.json({ brand: updated });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
);

// ============================================================================
// SERVER-SIDE DYNAMIC SEO / TELEGRAM OPEN GRAPH INJECTION & FRONTEND SERVING
// ============================================================================

async function injectCreatorSeoMeta(html: string, req: Request): Promise<string> {
  const pathname = req.path.replace(/\/+$/, '') || '/';
  const singleSegmentMatch = pathname.match(/^\/([a-zA-Z0-9-]+)$/);
  if (!singleSegmentMatch) return html;

  const candidateSlug = singleSegmentMatch[1].toLowerCase();
  if (candidateSlug === 'admin' || candidateSlug === 'payment' || candidateSlug === 'policy' || candidateSlug === 'refund-policy') {
    return html.replace(
      '</head>',
      '    <meta name="robots" content="noindex, nofollow" />\n  </head>'
    );
  }

  try {
    const data = await Promise.race([
      getPublicCreatorBySlug(candidateSlug),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
    ]);
    if (!data || data.creator.status !== 'active') return html;

    const baseUrl = getBaseAppUrl(req);
    const canonical = `${baseUrl}/${data.creator.slug}`;
    const siteName = data.brand.siteName || 'Gratilo';
    const title = `${data.creator.name} — ${data.creator.preferredWording || 'Send appreciation'} | ${siteName}`;
    const description = data.creator.shortIntro;
    const primaryImg = data.images[0]?.url;
    const ogImage = primaryImg
      ? primaryImg.startsWith('http')
        ? primaryImg
        : `${baseUrl}${primaryImg}`
      : '';

    let out = html
      .replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtmlAttr(title)}</title>`)
      .replace(
        /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
        `<meta name="description" content="${escapeHtmlAttr(description)}" />`
      )
      .replace(
        /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
        `<meta property="og:title" content="${escapeHtmlAttr(title)}" />`
      )
      .replace(
        /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
        `<meta property="og:description" content="${escapeHtmlAttr(description)}" />`
      )
      .replace(
        /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
        `<meta property="og:url" content="${escapeHtmlAttr(canonical)}" />`
      )
      .replace(
        /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
        `<meta name="twitter:title" content="${escapeHtmlAttr(title)}" />`
      )
      .replace(
        /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
        `<meta name="twitter:description" content="${escapeHtmlAttr(description)}" />`
      )
      .replace(
        /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
        `<link rel="canonical" href="${escapeHtmlAttr(canonical)}" />`
      );

    if (ogImage) {
      out = out.replace(
        '</head>',
        `    <meta property="og:image" content="${escapeHtmlAttr(ogImage)}" />\n    <meta name="twitter:image" content="${escapeHtmlAttr(ogImage)}" />\n  </head>`
      );
    }

    return out;
  } catch {
    return html;
  }
}

let frontendAttached = false;

export function getExpressApp() {
  if (!frontendAttached) {
    frontendAttached = true;

    if (!isProduction) {
      // Initialize Vite asynchronously so API and health routes never block
      // on Vite dependency optimization.
      const disableHmr = process.env.DISABLE_HMR === 'true';
      const vitePromise = import('vite').then(({ createServer: createViteServer }) =>
        createViteServer({
          server: {
            middlewareMode: true,
            hmr: disableHmr ? false : undefined,
            ws: disableHmr ? false : undefined,
          },
          appType: 'custom',
        })
      );

      vitePromise.catch((err) => {
        console.error('Failed to initialize Vite dev middleware:', err);
      });

      app.use(async (req, res, next) => {
        if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) {
          return next();
        }
        try {
          const vite = await vitePromise;
          vite.middlewares(req, res, async (err?: unknown) => {
            if (err) return next(err);
            if (res.headersSent) return;
            try {
              const indexPath = path.resolve(process.cwd(), 'index.html');
              let template = fs.readFileSync(indexPath, 'utf-8');
              template = await vite.transformIndexHtml(req.originalUrl, template);
              template = await injectCreatorSeoMeta(template, req);
              res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
            } catch (e) {
              vite.ssrFixStacktrace(e as Error);
              next(e);
            }
          });
        } catch (e) {
          next(e);
        }
      });
    } else {
      const distDir = path.resolve(process.cwd(), 'dist');
      app.use(express.static(distDir, { index: false }));

      app.use(async (req, res, next) => {
        if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) {
          return next();
        }
        try {
          const indexPath = path.resolve(distDir, 'index.html');
          let html = fs.readFileSync(indexPath, 'utf-8');
          html = await injectCreatorSeoMeta(html, req);
          res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
        } catch (e) {
          next(e);
        }
      });
    }

    // Run non-secret storage readiness check in background (never writes URLs or keys)
    checkSupabaseStorageHealth()
      .then((status) => {
        try {
          fs.writeFileSync(
            '/tmp/gratilo-storage-health.json',
            JSON.stringify({ ...status, checkedAt: new Date().toISOString() }, null, 2)
          );
        } catch {
          // Ignore temp write errors
        }
      })
      .catch(() => undefined);
  }

  return app;
}

export default app;
