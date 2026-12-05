import crypto from 'node:crypto';

export type PayPalMode = 'live' | 'sandbox';

export interface PayPalEnvStatus {
  clientIdPresent: boolean;
  clientSecretPresent: boolean;
  webhookIdPresent: boolean;
  mode: PayPalMode;
  apiConfigured: boolean;
  webhookConfigured: boolean;
}

export interface PayPalCreateOrderParams {
  reference: string;
  amountMinor: number;
  currencyCode: string;
  minorUnitDecimals: number;
  description: string;
  brandName: string;
  returnUrl: string;
  cancelUrl: string;
}

export interface PayPalCreateOrderResult {
  configured: boolean;
  mode: PayPalMode;
  orderId?: string;
  approveUrl?: string;
  status?: string;
  error?: string;
}

export interface PayPalCaptureOrVerifyResult {
  configured: boolean;
  verified: boolean;
  status: 'succeeded' | 'failed' | 'cancelled' | 'pending' | 'refunded';
  orderId?: string;
  captureId?: string;
  amountMinor?: number;
  currency?: string;
  providerFeeMinor?: number;
  paymentMethod?: string;
  providerPayerName?: string;
  providerPayerEmail?: string;
  completedAt?: string;
  rawPayload?: Record<string, unknown>;
  error?: string;
}

export interface PayPalWebhookHeaders {
  authAlgo: string;
  certUrl: string;
  transmissionId: string;
  transmissionSig: string;
  transmissionTime: string;
}

// In-memory OAuth2 access token cache keyed by mode + clientId fingerprint
interface CachedAccessToken {
  cacheKey: string;
  accessToken: string;
  expiresAtMs: number;
}

let cachedToken: CachedAccessToken | null = null;

export function resolvePayPalMode(rawMode?: string): PayPalMode {
  const normalized = (rawMode ?? process.env.PAYPAL_MODE ?? 'live')
    .trim()
    .toLowerCase();
  if (normalized === 'sandbox' || normalized === 'test') {
    return 'sandbox';
  }
  return 'live';
}

export function getPayPalApiBaseUrl(mode?: PayPalMode): string {
  const effectiveMode = mode ?? resolvePayPalMode();
  return effectiveMode === 'sandbox'
    ? 'https://api-m.sandbox.paypal.com'
    : 'https://api-m.paypal.com';
}

export function getPayPalEnvStatus(): PayPalEnvStatus {
  const clientIdPresent = Boolean((process.env.PAYPAL_CLIENT_ID || '').trim());
  const clientSecretPresent = Boolean((process.env.PAYPAL_CLIENT_SECRET || '').trim());
  const webhookIdPresent = Boolean((process.env.PAYPAL_WEBHOOK_ID || '').trim());
  const mode = resolvePayPalMode();

  return {
    clientIdPresent,
    clientSecretPresent,
    webhookIdPresent,
    mode,
    apiConfigured: clientIdPresent && clientSecretPresent,
    webhookConfigured: clientIdPresent && clientSecretPresent && webhookIdPresent,
  };
}

export function isPayPalApiConfigured(): boolean {
  return getPayPalEnvStatus().apiConfigured;
}

export function isPayPalWebhookSecretConfigured(): boolean {
  return getPayPalEnvStatus().webhookConfigured;
}

/**
 * Formats an integer minor-unit amount into PayPal's required decimal string.
 * Example: (2550, 2) -> "25.50", (5000, 0) -> "5000"
 */
export function formatMinorForPayPal(
  amountMinor: number,
  minorUnitDecimals = 2
): string {
  if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
    throw new Error('Invalid minor unit amount for PayPal order.');
  }
  if (minorUnitDecimals === 0) {
    return String(amountMinor);
  }
  const factor = Math.pow(10, minorUnitDecimals);
  return (amountMinor / factor).toFixed(minorUnitDecimals);
}

/**
 * Parses a PayPal decimal string (e.g. "25.50") into integer minor units accurately
 * without floating-point drift. Returns null for invalid inputs.
 */
export function parsePayPalAmountToMinor(
  value: string | undefined,
  minorUnitDecimals = 2
): number | null {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return null;

  const [wholePart, fracPart = ''] = trimmed.split('.');
  if (fracPart.length > minorUnitDecimals) {
    // Reject unexpected extra fractional precision
    return null;
  }

  const whole = Number.parseInt(wholePart, 10);
  if (!Number.isSafeInteger(whole)) return null;

  if (minorUnitDecimals === 0) {
    return whole;
  }

  const paddedFrac = fracPart.padEnd(minorUnitDecimals, '0');
  const frac = Number.parseInt(paddedFrac, 10);
  const factor = Math.pow(10, minorUnitDecimals);
  const minor = whole * factor + frac;
  return Number.isSafeInteger(minor) ? minor : null;
}

/**
 * Validates that all 5 required PayPal webhook transmission headers are present
 * and that `paypal-cert-url` points exclusively to an official PayPal HTTPS host.
 */
export function extractAndValidatePayPalWebhookHeaders(
  headers: Record<string, string | string[] | undefined>
): { valid: boolean; parsed?: PayPalWebhookHeaders; reason?: string } {
  const read = (key: string): string => {
    const val = headers[key] ?? headers[key.toLowerCase()];
    if (Array.isArray(val)) return (val[0] || '').trim();
    return typeof val === 'string' ? val.trim() : '';
  };

  const authAlgo = read('paypal-auth-algo');
  const certUrl = read('paypal-cert-url');
  const transmissionId = read('paypal-transmission-id');
  const transmissionSig = read('paypal-transmission-sig');
  const transmissionTime = read('paypal-transmission-time');

  if (!authAlgo || !certUrl || !transmissionId || !transmissionSig || !transmissionTime) {
    return {
      valid: false,
      reason: 'Missing required PayPal webhook signature headers.',
    };
  }

  try {
    const parsedUrl = new URL(certUrl);
    const allowedCertHosts = new Set([
      'api.paypal.com',
      'api-m.paypal.com',
      'api.sandbox.paypal.com',
      'api-m.sandbox.paypal.com',
    ]);
    if (
      parsedUrl.protocol !== 'https:' ||
      !allowedCertHosts.has(parsedUrl.hostname.toLowerCase())
    ) {
      return {
        valid: false,
        reason: 'Untrusted PayPal webhook certificate URL.',
      };
    }
  } catch {
    return {
      valid: false,
      reason: 'Malformed PayPal webhook certificate URL.',
    };
  }

  return {
    valid: true,
    parsed: {
      authAlgo,
      certUrl,
      transmissionId,
      transmissionSig,
      transmissionTime,
    },
  };
}

/**
 * Strictly validates that an independently fetched PayPal capture or order matches
 * the expected DB transaction amount and currency before granting `succeeded`.
 */
export function evaluatePayPalVerificationMatch(params: {
  expectedAmountMinor: number;
  expectedCurrency: string;
  providerStatus: string;
  providerAmountMinor: number | null;
  providerCurrency: string;
}): {
  matched: boolean;
  mappedStatus: 'succeeded' | 'failed' | 'cancelled' | 'pending' | 'refunded';
  reason?: string;
} {
  const status = (params.providerStatus || '').trim().toUpperCase();

  if (status === 'VOIDED' || status === 'CANCELLED') {
    return {
      matched: false,
      mappedStatus: 'cancelled',
      reason: 'PayPal checkout was cancelled or voided.',
    };
  }
  if (status === 'REFUNDED' || status === 'PARTIALLY_REFUNDED' || status === 'REVERSED') {
    return {
      matched: false,
      mappedStatus: 'refunded',
      reason: 'PayPal capture was refunded or reversed.',
    };
  }
  if (status === 'DECLINED' || status === 'FAILED' || status === 'DENIED') {
    return {
      matched: false,
      mappedStatus: 'failed',
      reason: 'PayPal payment was declined or failed.',
    };
  }
  if (status !== 'COMPLETED') {
    return {
      matched: false,
      mappedStatus: 'pending',
      reason: `PayPal status is ${status || 'UNKNOWN'}; awaiting completion.`,
    };
  }

  if (
    params.providerAmountMinor === null ||
    params.providerAmountMinor !== params.expectedAmountMinor
  ) {
    return {
      matched: false,
      mappedStatus: 'failed',
      reason: `Amount mismatch: expected ${params.expectedAmountMinor}, PayPal captured ${params.providerAmountMinor ?? 'unknown'}.`,
    };
  }

  if (
    params.providerCurrency.trim().toUpperCase() !==
    params.expectedCurrency.trim().toUpperCase()
  ) {
    return {
      matched: false,
      mappedStatus: 'failed',
      reason: `Currency mismatch: expected ${params.expectedCurrency}, PayPal settled ${params.providerCurrency}.`,
    };
  }

  return { matched: true, mappedStatus: 'succeeded' };
}

/**
 * Guards transaction status transitions so replayed or out-of-order events
 * can never downgrade an already verified `succeeded` payment to `pending`/`failed`/`cancelled`.
 */
export function canTransitionTransactionStatus(
  currentStatus: string,
  nextStatus: 'pending' | 'succeeded' | 'failed' | 'cancelled' | 'refunded'
): boolean {
  if (currentStatus === nextStatus) return true;
  if (currentStatus === 'refunded') return false;
  if (currentStatus === 'succeeded') {
    return nextStatus === 'refunded';
  }
  return true;
}

async function getPayPalAccessToken(): Promise<{
  ok: boolean;
  accessToken?: string;
  mode: PayPalMode;
  error?: string;
}> {
  const clientId = (process.env.PAYPAL_CLIENT_ID || '').trim();
  const clientSecret = (process.env.PAYPAL_CLIENT_SECRET || '').trim();
  const mode = resolvePayPalMode();

  if (!clientId || !clientSecret) {
    return {
      ok: false,
      mode,
      error:
        'PayPal REST credentials (PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET) are not configured on the server yet.',
    };
  }

  const keyHash = crypto
    .createHash('sha256')
    .update(`${mode}:${clientId}:${clientSecret}`)
    .digest('hex')
    .slice(0, 16);

  if (
    cachedToken &&
    cachedToken.cacheKey === keyHash &&
    Date.now() < cachedToken.expiresAtMs
  ) {
    return { ok: true, accessToken: cachedToken.accessToken, mode };
  }

  try {
    const basicAuth = Buffer.from(`${clientId}:${clientSecret}`, 'utf8').toString('base64');
    const response = await fetch(`${getPayPalApiBaseUrl(mode)}/v1/oauth2/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: 'grant_type=client_credentials',
    });

    const data = (await response.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
      error_description?: string;
      error?: string;
    };

    if (!response.ok || !data.access_token) {
      return {
        ok: false,
        mode,
        error:
          data.error_description ||
          data.error ||
          `PayPal OAuth authentication failed (HTTP ${response.status}).`,
      };
    }

    const ttlMs = Math.max(60, (data.expires_in ?? 300) - 60) * 1000;
    cachedToken = {
      cacheKey: keyHash,
      accessToken: data.access_token,
      expiresAtMs: Date.now() + ttlMs,
    };

    return { ok: true, accessToken: data.access_token, mode };
  } catch (err) {
    console.error('PayPal OAuth token request failed:', err);
    return {
      ok: false,
      mode,
      error: 'Unable to reach PayPal API to authenticate.',
    };
  }
}

interface PayPalOrderApiResponse {
  id?: string;
  status?: string;
  message?: string;
  details?: Array<{ issue?: string; description?: string }>;
  links?: Array<{ href?: string; rel?: string; method?: string }>;
  payer?: {
    email_address?: string;
    name?: { given_name?: string; surname?: string };
  };
  payment_source?: {
    paypal?: {
      email_address?: string;
      name?: { given_name?: string; surname?: string };
    };
  };
  purchase_units?: Array<{
    reference_id?: string;
    custom_id?: string;
    invoice_id?: string;
    amount?: { currency_code?: string; value?: string };
    payments?: {
      captures?: Array<{
        id?: string;
        status?: string;
        create_time?: string;
        update_time?: string;
        amount?: { currency_code?: string; value?: string };
        seller_receivable_breakdown?: {
          paypal_fee?: { currency_code?: string; value?: string };
          net_amount?: { currency_code?: string; value?: string };
        };
      }>;
    };
  }>;
}

function extractPayPalErrorMessage(data: PayPalOrderApiResponse, fallback: string): string {
  const detailMsg = data.details?.[0]?.description || data.details?.[0]?.issue;
  return detailMsg || data.message || fallback;
}

/**
 * Creates a PayPal Checkout Order via Official Orders API v2 (`POST /v2/checkout/orders`).
 */
export async function createPayPalOrder(
  params: PayPalCreateOrderParams
): Promise<PayPalCreateOrderResult> {
  const envStatus = getPayPalEnvStatus();
  if (!envStatus.apiConfigured) {
    return {
      configured: false,
      mode: envStatus.mode,
      error:
        'PayPal REST API credentials (PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET) are not configured on the server yet. Add them in environment secrets to enable live PayPal Checkout.',
    };
  }

  const tokenResult = await getPayPalAccessToken();
  if (!tokenResult.ok || !tokenResult.accessToken) {
    return {
      configured: true,
      mode: tokenResult.mode,
      error: tokenResult.error || 'Could not authenticate with PayPal.',
    };
  }

  const formattedValue = formatMinorForPayPal(
    params.amountMinor,
    params.minorUnitDecimals
  );

  try {
    const response = await fetch(
      `${getPayPalApiBaseUrl(tokenResult.mode)}/v2/checkout/orders`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenResult.accessToken}`,
          'Content-Type': 'application/json',
          'PayPal-Request-Id': params.reference,
          Prefer: 'return=representation',
        },
        body: JSON.stringify({
          intent: 'CAPTURE',
          purchase_units: [
            {
              reference_id: params.reference,
              custom_id: params.reference,
              invoice_id: params.reference,
              description: params.description.slice(0, 127),
              amount: {
                currency_code: params.currencyCode.toUpperCase(),
                value: formattedValue,
              },
            },
          ],
          payment_source: {
            paypal: {
              experience_context: {
                payment_method_preference: 'IMMEDIATE_PAYMENT_REQUIRED',
                brand_name: params.brandName.slice(0, 127),
                locale: 'en-US',
                landing_page: 'LOGIN',
                shipping_preference: 'NO_SHIPPING',
                user_action: 'PAY_NOW',
                return_url: params.returnUrl,
                cancel_url: params.cancelUrl,
              },
            },
          },
        }),
      }
    );

    const data = (await response.json().catch(() => ({}))) as PayPalOrderApiResponse;
    const approveLink = data.links?.find(
      (link) => link.rel === 'payer-action' || link.rel === 'approve'
    )?.href;

    if (!response.ok || !data.id || !approveLink) {
      return {
        configured: true,
        mode: tokenResult.mode,
        error: extractPayPalErrorMessage(
          data,
          `PayPal rejected order creation (HTTP ${response.status}).`
        ),
      };
    }

    return {
      configured: true,
      mode: tokenResult.mode,
      orderId: data.id,
      approveUrl: approveLink,
      status: data.status || 'PAYER_ACTION_REQUIRED',
    };
  } catch (err) {
    console.error('PayPal create order network error:', err);
    return {
      configured: true,
      mode: tokenResult.mode,
      error: 'Unable to reach PayPal checkout service. Please try again.',
    };
  }
}

function extractPayPalPayerIdentity(data: PayPalOrderApiResponse): {
  providerPayerName?: string;
  providerPayerEmail?: string;
} {
  const nameObj = data.payer?.name || data.payment_source?.paypal?.name;
  const fullName = [nameObj?.given_name, nameObj?.surname]
    .map((s) => (s || '').trim())
    .filter(Boolean)
    .join(' ');
  const email = (
    data.payer?.email_address ||
    data.payment_source?.paypal?.email_address ||
    ''
  )
    .trim()
    .toLowerCase();

  return {
    providerPayerName: fullName || undefined,
    providerPayerEmail: email || undefined,
  };
}

function parseOrderPayloadToResult(
  data: PayPalOrderApiResponse,
  expectedDecimals: number
): PayPalCaptureOrVerifyResult {
  const unit = data.purchase_units?.[0];
  const capture = unit?.payments?.captures?.[0];
  const payer = extractPayPalPayerIdentity(data);

  if (capture) {
    const captureCurrency = (
      capture.amount?.currency_code ||
      unit?.amount?.currency_code ||
      ''
    ).toUpperCase();
    const captureMinor = parsePayPalAmountToMinor(
      capture.amount?.value,
      expectedDecimals
    );

    let feeMinor = 0;
    const feeObj = capture.seller_receivable_breakdown?.paypal_fee;
    if (
      feeObj?.value &&
      feeObj.currency_code?.toUpperCase() === captureCurrency
    ) {
      feeMinor = parsePayPalAmountToMinor(feeObj.value, expectedDecimals) ?? 0;
    }

    const capStatus = (capture.status || '').toUpperCase();
    const mappedStatus: PayPalCaptureOrVerifyResult['status'] =
      capStatus === 'COMPLETED'
        ? 'succeeded'
        : capStatus === 'REFUNDED' || capStatus === 'PARTIALLY_REFUNDED'
          ? 'refunded'
          : capStatus === 'DECLINED' || capStatus === 'FAILED'
            ? 'failed'
            : 'pending';

    return {
      configured: true,
      verified: mappedStatus === 'succeeded',
      status: mappedStatus,
      orderId: data.id,
      captureId: capture.id,
      amountMinor: captureMinor ?? undefined,
      currency: captureCurrency || undefined,
      providerFeeMinor: feeMinor,
      paymentMethod: 'paypal_checkout',
      providerPayerName: payer.providerPayerName,
      providerPayerEmail: payer.providerPayerEmail,
      completedAt: capture.create_time || capture.update_time || undefined,
      rawPayload: data as unknown as Record<string, unknown>,
    };
  }

  const orderStatus = (data.status || '').toUpperCase();
  const mappedStatus: PayPalCaptureOrVerifyResult['status'] =
    orderStatus === 'VOIDED'
      ? 'cancelled'
      : orderStatus === 'COMPLETED'
        ? 'succeeded'
        : 'pending';

  return {
    configured: true,
    verified: false,
    status: mappedStatus,
    orderId: data.id,
    amountMinor:
      parsePayPalAmountToMinor(unit?.amount?.value, expectedDecimals) ?? undefined,
    currency: unit?.amount?.currency_code?.toUpperCase(),
    paymentMethod: 'paypal_checkout',
    providerPayerName: payer.providerPayerName,
    providerPayerEmail: payer.providerPayerEmail,
    rawPayload: data as unknown as Record<string, unknown>,
  };
}

/**
 * Fetches an existing PayPal Order directly from PayPal (`GET /v2/checkout/orders/:id`).
 */
export async function getPayPalOrder(
  orderId: string,
  expectedDecimals = 2
): Promise<PayPalCaptureOrVerifyResult> {
  if (!isPayPalApiConfigured()) {
    return {
      configured: false,
      verified: false,
      status: 'pending',
      error: 'PayPal server credentials are not configured.',
    };
  }

  const tokenResult = await getPayPalAccessToken();
  if (!tokenResult.ok || !tokenResult.accessToken) {
    return {
      configured: true,
      verified: false,
      status: 'pending',
      error: tokenResult.error,
    };
  }

  try {
    const response = await fetch(
      `${getPayPalApiBaseUrl(tokenResult.mode)}/v2/checkout/orders/${encodeURIComponent(orderId)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${tokenResult.accessToken}`,
          Accept: 'application/json',
        },
      }
    );

    const data = (await response.json().catch(() => ({}))) as PayPalOrderApiResponse;
    if (!response.ok || !data.id) {
      return {
        configured: true,
        verified: false,
        status: 'pending',
        error: extractPayPalErrorMessage(
          data,
          `Could not fetch PayPal order (HTTP ${response.status}).`
        ),
      };
    }

    return parseOrderPayloadToResult(data, expectedDecimals);
  } catch (err) {
    console.error('PayPal get order error:', err);
    return {
      configured: true,
      verified: false,
      status: 'pending',
      error: 'Network error while verifying order with PayPal.',
    };
  }
}

/**
 * Independently verifies a PayPal Order and, if `APPROVED`, captures it via
 * `POST /v2/checkout/orders/:id/capture` with an idempotency key.
 * If already `COMPLETED`, returns the verified capture without double-charging.
 */
export async function captureOrVerifyPayPalOrder(params: {
  orderId: string;
  reference: string;
  expectedDecimals?: number;
}): Promise<PayPalCaptureOrVerifyResult> {
  const decimals = params.expectedDecimals ?? 2;
  if (!isPayPalApiConfigured()) {
    return {
      configured: false,
      verified: false,
      status: 'pending',
      error: 'PayPal server credentials are not configured.',
    };
  }

  const tokenResult = await getPayPalAccessToken();
  if (!tokenResult.ok || !tokenResult.accessToken) {
    return {
      configured: true,
      verified: false,
      status: 'pending',
      error: tokenResult.error,
    };
  }

  // First inspect current order state directly from PayPal
  const current = await getPayPalOrder(params.orderId, decimals);
  if (!current.rawPayload) {
    return current;
  }

  const currentOrderStatus = String(
    (current.rawPayload as PayPalOrderApiResponse).status || ''
  ).toUpperCase();

  // Already captured & completed — return the verified capture safely (idempotent)
  if (currentOrderStatus === 'COMPLETED') {
    return current;
  }

  // Only attempt capture when the payer actually approved the order on PayPal
  if (currentOrderStatus !== 'APPROVED') {
    return current;
  }

  try {
    const response = await fetch(
      `${getPayPalApiBaseUrl(tokenResult.mode)}/v2/checkout/orders/${encodeURIComponent(params.orderId)}/capture`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenResult.accessToken}`,
          'Content-Type': 'application/json',
          'PayPal-Request-Id': `capture-${params.reference}`,
          Prefer: 'return=representation',
        },
        body: '{}',
      }
    );

    const data = (await response.json().catch(() => ({}))) as PayPalOrderApiResponse;
    if (!response.ok) {
      const issue = data.details?.[0]?.issue;
      if (issue === 'ORDER_ALREADY_CAPTURED') {
        return await getPayPalOrder(params.orderId, decimals);
      }
      return {
        configured: true,
        verified: false,
        status: issue === 'INSTRUMENT_DECLINED' ? 'failed' : 'pending',
        orderId: params.orderId,
        error: extractPayPalErrorMessage(
          data,
          `PayPal capture request failed (HTTP ${response.status}).`
        ),
      };
    }

    return parseOrderPayloadToResult(data, decimals);
  } catch (err) {
    console.error('PayPal capture error:', err);
    return {
      configured: true,
      verified: false,
      status: 'pending',
      error: 'Network error while capturing payment with PayPal.',
    };
  }
}

/**
 * Independently fetches a PayPal Capture record (`GET /v2/payments/captures/:captureId`)
 * so webhook notifications are verified directly against PayPal's API before marking succeeded.
 */
export async function fetchPayPalCaptureById(
  captureId: string,
  expectedDecimals = 2
): Promise<PayPalCaptureOrVerifyResult> {
  if (!isPayPalApiConfigured()) {
    return {
      configured: false,
      verified: false,
      status: 'pending',
      error: 'PayPal server credentials are not configured.',
    };
  }

  const tokenResult = await getPayPalAccessToken();
  if (!tokenResult.ok || !tokenResult.accessToken) {
    return {
      configured: true,
      verified: false,
      status: 'pending',
      error: tokenResult.error,
    };
  }

  try {
    const response = await fetch(
      `${getPayPalApiBaseUrl(tokenResult.mode)}/v2/payments/captures/${encodeURIComponent(captureId)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${tokenResult.accessToken}`,
          Accept: 'application/json',
        },
      }
    );

    const capture = (await response.json().catch(() => ({}))) as {
      id?: string;
      status?: string;
      create_time?: string;
      update_time?: string;
      amount?: { currency_code?: string; value?: string };
      seller_receivable_breakdown?: {
        paypal_fee?: { currency_code?: string; value?: string };
      };
      message?: string;
    };

    if (!response.ok || !capture.id) {
      return {
        configured: true,
        verified: false,
        status: 'pending',
        error: capture.message || `Could not fetch PayPal capture (HTTP ${response.status}).`,
      };
    }

    const currency = (capture.amount?.currency_code || '').toUpperCase();
    const amountMinor = parsePayPalAmountToMinor(capture.amount?.value, expectedDecimals);
    let feeMinor = 0;
    const feeObj = capture.seller_receivable_breakdown?.paypal_fee;
    if (feeObj?.value && feeObj.currency_code?.toUpperCase() === currency) {
      feeMinor = parsePayPalAmountToMinor(feeObj.value, expectedDecimals) ?? 0;
    }

    const capStatus = (capture.status || '').toUpperCase();
    const mappedStatus: PayPalCaptureOrVerifyResult['status'] =
      capStatus === 'COMPLETED'
        ? 'succeeded'
        : capStatus === 'REFUNDED' || capStatus === 'PARTIALLY_REFUNDED'
          ? 'refunded'
          : capStatus === 'DECLINED' || capStatus === 'FAILED'
            ? 'failed'
            : 'pending';

    return {
      configured: true,
      verified: mappedStatus === 'succeeded',
      status: mappedStatus,
      captureId: capture.id,
      amountMinor: amountMinor ?? undefined,
      currency: currency || undefined,
      providerFeeMinor: feeMinor,
      paymentMethod: 'paypal_checkout',
      completedAt: capture.create_time || capture.update_time || undefined,
      rawPayload: capture as unknown as Record<string, unknown>,
    };
  } catch (err) {
    console.error('PayPal fetch capture error:', err);
    return {
      configured: true,
      verified: false,
      status: 'pending',
      error: 'Network error while verifying capture with PayPal.',
    };
  }
}

/**
 * Official PayPal REST Webhook Signature Verification via
 * `POST /v1/notifications/verify-webhook-signature`.
 * Strictly requires `PAYPAL_WEBHOOK_ID` (never substitutes Client ID/Secret).
 */
export async function verifyPayPalWebhookSignature(params: {
  headers: Record<string, string | string[] | undefined>;
  webhookEvent: Record<string, unknown>;
  webhookIdOverride?: string;
}): Promise<{ valid: boolean; reason?: string }> {
  const webhookId = (params.webhookIdOverride ?? process.env.PAYPAL_WEBHOOK_ID ?? '').trim();
  if (!webhookId) {
    return {
      valid: false,
      reason:
        'PAYPAL_WEBHOOK_ID is not configured on the server. Register the webhook URL in PayPal Developer Dashboard first.',
    };
  }

  const headerCheck = extractAndValidatePayPalWebhookHeaders(params.headers);
  if (!headerCheck.valid || !headerCheck.parsed) {
    return { valid: false, reason: headerCheck.reason };
  }

  const tokenResult = await getPayPalAccessToken();
  if (!tokenResult.ok || !tokenResult.accessToken) {
    return {
      valid: false,
      reason: tokenResult.error || 'PayPal API credentials unavailable for webhook verification.',
    };
  }

  try {
    const response = await fetch(
      `${getPayPalApiBaseUrl(tokenResult.mode)}/v1/notifications/verify-webhook-signature`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenResult.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          auth_algo: headerCheck.parsed.authAlgo,
          cert_url: headerCheck.parsed.certUrl,
          transmission_id: headerCheck.parsed.transmissionId,
          transmission_sig: headerCheck.parsed.transmissionSig,
          transmission_time: headerCheck.parsed.transmissionTime,
          webhook_id: webhookId,
          webhook_event: params.webhookEvent,
        }),
      }
    );

    const data = (await response.json().catch(() => ({}))) as {
      verification_status?: string;
      message?: string;
    };

    if (!response.ok || data.verification_status !== 'SUCCESS') {
      return {
        valid: false,
        reason:
          data.message ||
          `PayPal webhook verification returned ${data.verification_status || `HTTP ${response.status}`}.`,
      };
    }

    return { valid: true };
  } catch (err) {
    console.error('PayPal webhook signature verification network error:', err);
    return {
      valid: false,
      reason: 'Unable to reach PayPal to verify webhook signature.',
    };
  }
}

/**
 * Tests PayPal REST API connectivity (real OAuth2 token exchange) and honestly
 * reports webhook ID readiness separately (never assuming webhooks are active
 * solely because API credentials exist).
 */
export async function checkPayPalHealth(): Promise<{
  configured: boolean;
  healthy: boolean;
  mode: PayPalMode;
  webhookIdConfigured: boolean;
  message: string;
}> {
  const status = getPayPalEnvStatus();
  if (!status.apiConfigured) {
    return {
      configured: false,
      healthy: false,
      mode: status.mode,
      webhookIdConfigured: status.webhookIdPresent,
      message:
        'PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET are not configured in server environment secrets yet.',
    };
  }

  const tokenResult = await getPayPalAccessToken();
  if (!tokenResult.ok) {
    return {
      configured: true,
      healthy: false,
      mode: status.mode,
      webhookIdConfigured: status.webhookIdPresent,
      message:
        tokenResult.error ||
        `Could not authenticate with PayPal REST API (${status.mode.toUpperCase()} mode).`,
    };
  }

  if (!status.webhookIdPresent) {
    return {
      configured: true,
      healthy: true,
      mode: status.mode,
      webhookIdConfigured: false,
      message: `Connected to PayPal REST API (${status.mode.toUpperCase()} mode). Note: PAYPAL_WEBHOOK_ID is not set yet — register the webhook URL below in PayPal Developer Dashboard to enable automatic webhook verification.`,
    };
  }

  return {
    configured: true,
    healthy: true,
    mode: status.mode,
    webhookIdConfigured: true,
    message: `Connected to PayPal REST API (${status.mode.toUpperCase()} mode) with PAYPAL_WEBHOOK_ID configured.`,
  };
}
