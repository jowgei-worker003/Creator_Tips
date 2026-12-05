import crypto from 'node:crypto';

export interface PaystackInitParams {
  reference: string;
  amountMinor: number;
  currency: string;
  email: string;
  callbackUrl: string;
  metadata: Record<string, unknown>;
}

export interface PaystackInitResult {
  configured: boolean;
  mode: 'test' | 'live' | 'unconfigured';
  authorizationUrl?: string;
  accessCode?: string;
  providerReference?: string;
  error?: string;
}

export interface PaystackVerifyResult {
  configured: boolean;
  verified: boolean;
  status: 'succeeded' | 'failed' | 'cancelled' | 'pending';
  providerReference?: string;
  providerTransactionId?: string;
  amountMinor?: number;
  currency?: string;
  paymentMethod?: string;
  providerFeeMinor?: number;
  providerPayerName?: string;
  providerPayerEmail?: string;
  completedAt?: string;
  rawPayload?: Record<string, unknown>;
  error?: string;
}

export const PAYSTACK_PLACEHOLDER_EMAIL = 'supporter@gratilo.co.ke';

/**
 * Human-readable payment description used across Paystack metadata, PayPal order
 * descriptions, and the Gratilo admin console.
 */
export function buildCleanPaymentDescription(
  creatorName: string,
  brandName = 'Gratilo'
): string {
  const cleanBrand = brandName.trim() || 'Gratilo';
  const cleanCreator = creatorName.trim() || 'Creator';
  return `${cleanBrand} Tip - ${cleanCreator}`.slice(0, 120);
}

/**
 * Concise tip description for providers supporting a secondary description field.
 */
export function buildConciseTipDescription(creatorName: string): string {
  const cleanCreator = creatorName.trim() || 'Creator';
  return `Tip for ${cleanCreator}`.slice(0, 80);
}

/**
 * Resolves the email sent to Paystack's required `email` field.
 * Uses the customer's real email when entered; otherwise uses a clean platform
 * address without embedding ugly internal transaction reference IDs in the email.
 */
export function resolvePaystackCustomerEmail(supporterEmail?: string): string {
  const trimmed = (supporterEmail || '').trim().toLowerCase();
  if (trimmed && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return trimmed;
  }
  return PAYSTACK_PLACEHOLDER_EMAIL;
}

export function isPlaceholderPayerEmail(email?: string | null): boolean {
  if (!email) return true;
  const lower = email.trim().toLowerCase();
  return (
    lower === PAYSTACK_PLACEHOLDER_EMAIL ||
    lower === 'tips@gratilo.co.ke' ||
    (lower.startsWith('receipt+') && lower.endsWith('@gratilo.co.ke'))
  );
}

export function getPaystackKeyMode(): 'test' | 'live' | 'unconfigured' {
  const key = (process.env.PAYSTACK_SECRET_KEY || '').trim();
  if (!key) return 'unconfigured';
  if (key.startsWith('sk_live_')) return 'live';
  if (key.startsWith('sk_test_')) return 'test';
  return 'test';
}

export function isPaystackSecretConfigured(): boolean {
  return Boolean((process.env.PAYSTACK_SECRET_KEY || '').trim());
}

export function generateTransactionReference(creatorSlug: string): string {
  const safePrefix = creatorSlug
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8) || 'CREATOR';
  const timestamp = Date.now().toString(36).toUpperCase();
  const randomHex = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `GRT-${safePrefix}-${timestamp}-${randomHex}`;
}

/**
 * Official Paystack Webhook Signature Verification:
 * Paystack signs raw JSON payload using HMAC SHA-512 with the merchant secret key
 * and sends the hex digest in the `x-paystack-signature` HTTP header.
 */
export function verifyPaystackWebhookSignature(
  rawBody: string | Buffer,
  signatureHeader: string | undefined,
  secretKey?: string
): boolean {
  const secret = (
    secretKey ??
    process.env.PAYSTACK_WEBHOOK_SECRET ??
    process.env.PAYSTACK_SECRET_KEY ??
    ''
  ).trim();

  if (!secret || !signatureHeader || typeof signatureHeader !== 'string') {
    return false;
  }

  const expectedHex = crypto
    .createHmac('sha512', secret)
    .update(rawBody)
    .digest('hex');

  const provided = signatureHeader.trim().toLowerCase();
  if (provided.length !== expectedHex.length) {
    return false;
  }

  try {
    return crypto.timingSafeEqual(
      Buffer.from(expectedHex, 'hex'),
      Buffer.from(provided, 'hex')
    );
  } catch {
    return false;
  }
}

export function evaluatePaystackVerificationMatch(params: {
  expectedAmountMinor: number;
  expectedCurrency: string;
  providerStatus: string;
  providerAmountMinor: number;
  providerCurrency: string;
}): {
  matched: boolean;
  mappedStatus: 'succeeded' | 'failed' | 'cancelled' | 'pending';
  reason?: string;
} {
  const normalizedStatus = params.providerStatus.toLowerCase();
  if (normalizedStatus === 'abandoned') {
    return { matched: false, mappedStatus: 'cancelled', reason: 'Checkout was abandoned by visitor.' };
  }
  if (normalizedStatus === 'failed' || normalizedStatus === 'reversed') {
    return { matched: false, mappedStatus: 'failed', reason: 'Payment failed at provider.' };
  }
  if (normalizedStatus !== 'success') {
    return { matched: false, mappedStatus: 'pending', reason: 'Payment is still pending verification.' };
  }

  if (params.providerAmountMinor !== params.expectedAmountMinor) {
    return {
      matched: false,
      mappedStatus: 'failed',
      reason: `Amount mismatch: expected ${params.expectedAmountMinor}, provider settled ${params.providerAmountMinor}.`,
    };
  }

  if (
    params.providerCurrency.trim().toUpperCase() !==
    params.expectedCurrency.trim().toUpperCase()
  ) {
    return {
      matched: false,
      mappedStatus: 'failed',
      reason: `Currency mismatch: expected ${params.expectedCurrency}, provider settled ${params.providerCurrency}.`,
    };
  }

  return { matched: true, mappedStatus: 'succeeded' };
}

export function extractPaystackPayerInfo(customer?: {
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
}): { providerPayerName: string; providerPayerEmail: string } {
  const first = (customer?.first_name || '').trim();
  const last = (customer?.last_name || '').trim();
  const providerPayerName = [first, last].filter(Boolean).join(' ').trim();
  const rawEmail = (customer?.email || '').trim().toLowerCase();
  const providerPayerEmail = isPlaceholderPayerEmail(rawEmail) ? '' : rawEmail;
  return { providerPayerName, providerPayerEmail };
}

export async function initializePaystackTransaction(
  params: PaystackInitParams
): Promise<PaystackInitResult> {
  const secretKey = (process.env.PAYSTACK_SECRET_KEY || '').trim();
  const mode = getPaystackKeyMode();

  if (!secretKey) {
    return {
      configured: false,
      mode: 'unconfigured',
      error:
        'Paystack secret key (PAYSTACK_SECRET_KEY) is not configured on the server yet. Add your Paystack API key in environment secrets to launch live hosted checkout.',
    };
  }

  try {
    const response = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: params.email,
        amount: params.amountMinor,
        currency: params.currency,
        reference: params.reference,
        callback_url: params.callbackUrl,
        metadata: params.metadata,
      }),
    });

    const data = (await response.json()) as {
      status?: boolean;
      message?: string;
      data?: {
        authorization_url?: string;
        access_code?: string;
        reference?: string;
      };
    };

    if (!response.ok || !data.status || !data.data?.authorization_url) {
      return {
        configured: true,
        mode,
        error: data.message || 'Paystack rejected transaction initialization.',
      };
    }

    return {
      configured: true,
      mode,
      authorizationUrl: data.data.authorization_url,
      accessCode: data.data.access_code,
      providerReference: data.data.reference || params.reference,
    };
  } catch (err) {
    console.error('Paystack initialization network error:', err);
    return {
      configured: true,
      mode,
      error: 'Unable to reach Paystack checkout service. Please try again.',
    };
  }
}

export async function verifyPaystackTransaction(
  reference: string
): Promise<PaystackVerifyResult> {
  const secretKey = (process.env.PAYSTACK_SECRET_KEY || '').trim();
  if (!secretKey) {
    return {
      configured: false,
      verified: false,
      status: 'pending',
      error: 'Paystack server secret key is not configured.',
    };
  }

  try {
    const response = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${secretKey}`,
        },
      }
    );

    const body = (await response.json()) as {
      status?: boolean;
      message?: string;
      data?: {
        id?: number | string;
        status?: string;
        reference?: string;
        amount?: number;
        currency?: string;
        channel?: string;
        fees?: number;
        paid_at?: string;
        customer?: {
          first_name?: string | null;
          last_name?: string | null;
          email?: string | null;
        };
      };
    };

    if (!response.ok || !body.status || !body.data) {
      return {
        configured: true,
        verified: false,
        status: 'pending',
        error: body.message || 'Transaction could not be verified with Paystack.',
      };
    }

    const pStatus = (body.data.status || 'pending').toLowerCase();
    const mappedStatus: 'succeeded' | 'failed' | 'cancelled' | 'pending' =
      pStatus === 'success'
        ? 'succeeded'
        : pStatus === 'abandoned'
          ? 'cancelled'
          : pStatus === 'failed' || pStatus === 'reversed'
            ? 'failed'
            : 'pending';

    const payer = extractPaystackPayerInfo(body.data.customer);

    return {
      configured: true,
      verified: mappedStatus === 'succeeded',
      status: mappedStatus,
      providerReference: body.data.reference,
      providerTransactionId:
        body.data.id !== undefined && body.data.id !== null
          ? String(body.data.id)
          : undefined,
      amountMinor: body.data.amount,
      currency: body.data.currency,
      paymentMethod: body.data.channel || 'card',
      providerFeeMinor: typeof body.data.fees === 'number' ? body.data.fees : 0,
      providerPayerName: payer.providerPayerName || undefined,
      providerPayerEmail: payer.providerPayerEmail || undefined,
      completedAt: body.data.paid_at || undefined,
      rawPayload: body.data as unknown as Record<string, unknown>,
    };
  } catch (err) {
    console.error('Paystack verification error:', err);
    return {
      configured: true,
      verified: false,
      status: 'pending',
      error: 'Network error while verifying transaction with Paystack.',
    };
  }
}

export async function checkPaystackHealth(): Promise<{
  configured: boolean;
  healthy: boolean;
  mode: 'test' | 'live' | 'unconfigured';
  message: string;
}> {
  const secretKey = (process.env.PAYSTACK_SECRET_KEY || '').trim();
  const mode = getPaystackKeyMode();
  if (!secretKey) {
    return {
      configured: false,
      healthy: false,
      mode: 'unconfigured',
      message:
        'PAYSTACK_SECRET_KEY is not set in server environment secrets. Hosted Paystack checkout awaits your merchant key.',
    };
  }

  try {
    const response = await fetch('https://api.paystack.co/integration/payment_session_timeout', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${secretKey}`,
      },
    });
    if (response.ok) {
      return {
        configured: true,
        healthy: true,
        mode,
        message: `Connected to Paystack API (${mode.toUpperCase()} mode).`,
      };
    }
    return {
      configured: true,
      healthy: false,
      mode,
      message: `Paystack API returned HTTP ${response.status}. Verify your secret key.`,
    };
  } catch {
    return {
      configured: true,
      healthy: false,
      mode,
      message: 'Could not reach api.paystack.co from server.',
    };
  }
}
