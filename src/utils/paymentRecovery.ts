import type { CreatorPayPalHostedConfig } from '../db/schema.ts';

export type PaymentProviderCode = 'paystack' | 'paypal' | 'paypal_hosted';

export interface PlatformPayPalHostedConfig {
  hostedButtonId: string;
  hostedPaymentUrl: string;
  sdkClientId: string;
  currencyCode: string;
  pricingMode: 'fixed' | 'customer_set';
  fixedAmountMajor?: number | null;
  qrCodeImageUrl?: string | null;
  disableFunding?: string;
}

export interface ResolvedPayPalHostedConfig {
  available: boolean;
  hostedButtonId: string;
  hostedPaymentUrl: string;
  sdkClientId: string;
  currencyCode: string;
  pricingMode: 'fixed' | 'customer_set';
  fixedAmountMajor: number | null;
  qrCodeImageUrl: string | null;
  attributionMode: 'creator_dedicated_button' | 'shared_hosted_button';
  attributionNote: string;
}

export const DEFAULT_PAYPAL_HOSTED_CONFIG: PlatformPayPalHostedConfig = {
  hostedButtonId: 'P4EVVCA5TXY4G',
  hostedPaymentUrl: 'https://www.paypal.com/ncp/payment/P4EVVCA5TXY4G',
  sdkClientId:
    'BAAVX01shYuVh8j3w7MIWLo9PdQvMs-iHhBGa1PM8GudLkOASh1jTjlOFmzCd3UXntykFVIV9j_SRGc7JI',
  currencyCode: 'USD',
  pricingMode: 'fixed',
  fixedAmountMajor: null,
  qrCodeImageUrl: null,
  disableFunding: 'venmo',
};

/**
 * Strictly validates that a PayPal hosted payment URL points to an official HTTPS PayPal domain.
 */
export function validatePayPalHostedUrl(rawUrl: string | undefined | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    const allowedHosts = new Set(['www.paypal.com', 'paypal.com', 'www.sandbox.paypal.com', 'sandbox.paypal.com']);
    if (parsed.protocol !== 'https:' || !allowedHosts.has(host)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Validates a PayPal Hosted Button ID (alphanumeric/dash/underscore, 6-32 chars).
 */
export function validatePayPalHostedButtonId(rawId: string | undefined | null): string | null {
  if (!rawId || typeof rawId !== 'string') return null;
  const trimmed = rawId.trim();
  if (!/^[A-Za-z0-9_-]{6,32}$/.test(trimmed)) return null;
  return trimmed;
}

/**
 * Resolves the effective PayPal Hosted Checkout configuration for a creator.
 * Prefers a creator-specific hosted button (accurate creator attribution) when configured,
 * otherwise falls back transparently to the platform-wide hosted button with explicit shared-button attribution metadata.
 */
export function resolveCreatorHostedPayPalConfig(params: {
  platformConfig?: Partial<PlatformPayPalHostedConfig> | null;
  creatorOverride?: CreatorPayPalHostedConfig | null;
  creatorName: string;
}): ResolvedPayPalHostedConfig {
  const platform: PlatformPayPalHostedConfig = {
    ...DEFAULT_PAYPAL_HOSTED_CONFIG,
    ...(params.platformConfig || {}),
  };
  const override = params.creatorOverride;

  const creatorButtonId = validatePayPalHostedButtonId(override?.hostedButtonId);
  const creatorUrl = validatePayPalHostedUrl(override?.hostedPaymentUrl);

  if (override && override.enabled !== false && (creatorButtonId || creatorUrl)) {
    const finalButtonId = creatorButtonId || platform.hostedButtonId;
    const finalUrl =
      creatorUrl ||
      (creatorButtonId
        ? `https://www.paypal.com/ncp/payment/${encodeURIComponent(creatorButtonId)}`
        : platform.hostedPaymentUrl);
    const pricingMode = override.pricingMode === 'customer_set' ? 'customer_set' : 'fixed';

    return {
      available: Boolean(finalButtonId && finalUrl && platform.sdkClientId),
      hostedButtonId: finalButtonId,
      hostedPaymentUrl: finalUrl,
      sdkClientId: platform.sdkClientId,
      currencyCode: (override.currencyCode || platform.currencyCode || 'USD').toUpperCase(),
      pricingMode,
      fixedAmountMajor: override.fixedAmountMajor ?? null,
      qrCodeImageUrl: override.qrCodeImageUrl || platform.qrCodeImageUrl || null,
      attributionMode: 'creator_dedicated_button',
      attributionNote: `Dedicated PayPal Hosted checkout configured specifically for ${params.creatorName}.`,
    };
  }

  const validPlatformButton = validatePayPalHostedButtonId(platform.hostedButtonId);
  const validPlatformUrl = validatePayPalHostedUrl(platform.hostedPaymentUrl);
  const pricingMode = platform.pricingMode === 'customer_set' ? 'customer_set' : 'fixed';

  return {
    available: Boolean(validPlatformButton && validPlatformUrl && platform.sdkClientId),
    hostedButtonId: validPlatformButton || '',
    hostedPaymentUrl: validPlatformUrl || '',
    sdkClientId: platform.sdkClientId || '',
    currencyCode: (platform.currencyCode || 'USD').toUpperCase(),
    pricingMode,
    fixedAmountMajor: platform.fixedAmountMajor ?? null,
    qrCodeImageUrl: platform.qrCodeImageUrl || null,
    attributionMode: 'shared_hosted_button',
    attributionNote:
      'Shared Gratilo PayPal Hosted checkout. Include your reference note if prompted so your appreciation is matched accurately.',
  };
}

export type RecoveryDecision =
  | {
      allowNewAttempt: true;
      mode: 'allow_failover';
      bannerMessage: string;
      alternatives: PaymentProviderCode[];
    }
  | {
      allowNewAttempt: false;
      mode: 'verify_before_retry';
      bannerMessage: string;
      alternatives: PaymentProviderCode[];
    }
  | {
      allowNewAttempt: false;
      mode: 'already_completed';
      bannerMessage: string;
      alternatives: [];
    };

/**
 * Intelligent Payment Recovery state machine.
 * Enforces duplicate-charge safety:
 * - Definite failure (`failed`, `cancelled`, or pre-redirect initialization error) -> allows failover to other available providers.
 * - Uncertain/pending status (`pending`, `uncertain`) -> blocks initiating a new payment until live provider status is checked.
 * - Already verified (`succeeded`) -> strictly blocks any retry.
 */
export function evaluatePaymentRecoveryAction(params: {
  failedProvider: PaymentProviderCode;
  transactionStatus: 'init_error' | 'pending' | 'uncertain' | 'failed' | 'cancelled' | 'succeeded' | 'refunded';
  availableProviders: PaymentProviderCode[];
}): RecoveryDecision {
  const alternatives = params.availableProviders.filter(
    (code) => code !== params.failedProvider
  );

  if (params.transactionStatus === 'succeeded') {
    return {
      allowNewAttempt: false,
      mode: 'already_completed',
      bannerMessage:
        'Your payment has already been confirmed. No additional payment is needed.',
      alternatives: [],
    };
  }

  if (params.transactionStatus === 'pending' || params.transactionStatus === 'uncertain') {
    return {
      allowNewAttempt: false,
      mode: 'verify_before_retry',
      bannerMessage:
        'Your previous payment attempt is still being confirmed with the payment provider. Check its status first so you are not charged twice.',
      alternatives,
    };
  }

  // Definite pre-completion failure: init_error, failed, cancelled, or refunded
  return {
    allowNewAttempt: true,
    mode: 'allow_failover',
    bannerMessage:
      "We couldn't complete that payment. You can try another payment option.",
    alternatives,
  };
}

export function getProviderDisplayLabel(code: string): string {
  switch (code) {
    case 'paystack':
      return 'Paystack';
    case 'paypal':
      return 'PayPal REST API';
    case 'paypal_hosted':
      return 'PayPal Hosted Checkout';
    default:
      return code;
  }
}
