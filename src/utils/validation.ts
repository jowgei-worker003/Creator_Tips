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
