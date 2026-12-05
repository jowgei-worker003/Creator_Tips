export const MAX_CREATOR_IMAGES = 5;
export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export const RESERVED_SLUGS = new Set([
  'admin',
  'api',
  'auth',
  'login',
  'logout',
  'signup',
  'register',
  'payment',
  'payments',
  'pay',
  'checkout',
  'webhook',
  'webhooks',
  'uploads',
  'assets',
  'static',
  'public',
  'policy',
  'refund-policy',
  'health',
  'settings',
  'staff',
  'creators',
  'transactions',
  'audit',
  'privacy',
  'terms',
  'support',
  'about',
  'contact',
  'favicon.ico',
  'robots.txt',
  'sitemap.xml',
]);

export function normalizeSlug(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function validateSlug(slug: string): { valid: boolean; normalized: string; error?: string } {
  const normalized = normalizeSlug(slug);
  if (normalized.length < 2 || normalized.length > 48) {
    return {
      valid: false,
      normalized,
      error: 'Creator link slug must be between 2 and 48 characters.',
    };
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Slug may only contain lowercase letters, numbers, and single hyphens.',
    };
  }
  if (RESERVED_SLUGS.has(normalized)) {
    return {
      valid: false,
      normalized,
      error: `"${normalized}" is a reserved platform path. Please choose another link name.`,
    };
  }
  return { valid: true, normalized };
}

export function validateImageUploadInput(params: {
  currentImageCount: number;
  mimeType: string;
  sizeBytes: number;
  isReplacement?: boolean;
}): { valid: boolean; error?: string } {
  if (!params.isReplacement && params.currentImageCount >= MAX_CREATOR_IMAGES) {
    return {
      valid: false,
      error: `Each creator profile can have at most ${MAX_CREATOR_IMAGES} photographs. Replace or delete an existing photo first.`,
    };
  }
  if (
    !(ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(
      params.mimeType.toLowerCase()
    )
  ) {
    return {
      valid: false,
      error: 'Only JPEG, PNG, and WebP images are supported.',
    };
  }
  if (params.sizeBytes <= 0 || params.sizeBytes > MAX_IMAGE_SIZE_BYTES) {
    return {
      valid: false,
      error: 'Image file must be under 5 MB.',
    };
  }
  return { valid: true };
}

/**
 * Verifies actual file magic bytes against the declared MIME type so renamed
 * non-image files (e.g., HTML/SVG/executables) are rejected before upload.
 */
export function validateImageMagicBytes(
  buffer: Uint8Array,
  mimeType: string
): { valid: boolean; error?: string } {
  const lower = mimeType.toLowerCase();
  if (buffer.length < 12) {
    return { valid: false, error: 'Image file is empty or corrupted.' };
  }

  if (lower === 'image/jpeg') {
    const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    return isJpeg
      ? { valid: true }
      : { valid: false, error: 'File contents do not match a valid JPEG image.' };
  }

  if (lower === 'image/png') {
    const isPng =
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a;
    return isPng
      ? { valid: true }
      : { valid: false, error: 'File contents do not match a valid PNG image.' };
  }

  if (lower === 'image/webp') {
    const isRiff =
      buffer[0] === 0x52 &&
      buffer[1] === 0x49 &&
      buffer[2] === 0x46 &&
      buffer[3] === 0x46;
    const isWebp =
      buffer[8] === 0x57 &&
      buffer[9] === 0x45 &&
      buffer[10] === 0x42 &&
      buffer[11] === 0x50;
    return isRiff && isWebp
      ? { valid: true }
      : { valid: false, error: 'File contents do not match a valid WebP image.' };
  }

  return { valid: false, error: 'Only JPEG, PNG, and WebP images are supported.' };
}

const URL_PATTERN = /(https?:\/\/|www\.|t\.me\/|bit\.ly\/|tinyurl\.com\/|[a-z0-9-]+\.(com|net|org|io|xyz|ru|cn|tk)\b)/i;
const SCRIPT_PATTERN = /<\s*\/?\s*(script|iframe|object|embed|style|img|svg)/i;
const ABUSIVE_TERMS = [
  /\b(kill yourself|kys)\b/i,
  /\b(scam\s+link|free\s+crypto|send\s+btc|whatsapp\s+me\s+\+)\b/i,
  /\b(f+u+c+k+\s+you|c+u+n+t+|n+i+g+g+e+r+)\b/i,
];

export interface MessageModerationResult {
  allowed: boolean;
  sanitized: string;
  status: 'approved' | 'flagged';
  reason?: string;
}

export function moderateAppreciationMessage(rawMessage: string): MessageModerationResult {
  const trimmed = rawMessage
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!trimmed) {
    return { allowed: true, sanitized: '', status: 'approved' };
  }

  if (trimmed.length > 280) {
    return {
      allowed: false,
      sanitized: trimmed.slice(0, 280),
      status: 'flagged',
      reason: 'Appreciation messages must be 280 characters or fewer.',
    };
  }

  if (SCRIPT_PATTERN.test(trimmed)) {
    return {
      allowed: false,
      sanitized: '',
      status: 'flagged',
      reason: 'HTML or script tags are not permitted in messages.',
    };
  }

  if (URL_PATTERN.test(trimmed)) {
    return {
      allowed: false,
      sanitized: '',
      status: 'flagged',
      reason: 'Links and promotional URLs are not permitted in appreciation messages.',
    };
  }

  for (const pattern of ABUSIVE_TERMS) {
    if (pattern.test(trimmed)) {
      return {
        allowed: false,
        sanitized: '',
        status: 'flagged',
        reason: 'Please keep your appreciation message respectful and free of spam.',
      };
    }
  }

  return {
    allowed: true,
    sanitized: trimmed,
    status: 'approved',
  };
}

export function sanitizeExternalHttpUrl(rawUrl: string | undefined): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}
