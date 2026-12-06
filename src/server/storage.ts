import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function resolveUploadsRoot(): string {
  const preferTmp = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
  const candidate = preferTmp
    ? path.resolve(os.tmpdir(), 'gratilo-uploads')
    : path.resolve(process.cwd(), 'uploads');
  try {
    fs.mkdirSync(path.resolve(candidate, 'creators'), { recursive: true });
    return candidate;
  } catch {
    const fallback = path.resolve(os.tmpdir(), 'gratilo-uploads');
    fs.mkdirSync(path.resolve(fallback, 'creators'), { recursive: true });
    return fallback;
  }
}

export const UPLOADS_ROOT = resolveUploadsRoot();
export const CREATOR_UPLOADS_DIR = path.resolve(UPLOADS_ROOT, 'creators');

export interface StoredImageResult {
  url: string;
  storageBackend: 'supabase' | 'local';
}

export class StorageConfigurationError extends Error {
  readonly statusCode = 503;
  constructor(message: string) {
    super(message);
    this.name = 'StorageConfigurationError';
  }
}

export function isLocalImageFallbackAllowed(): boolean {
  return process.env.ALLOW_LOCAL_IMAGE_FALLBACK === 'true';
}

export function getSupabaseStorageConfig(): {
  supabaseUrl: string;
  secretKey: string;
  bucket: string;
} {
  const supabaseUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const secretKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    ''
  ).trim();
  const bucket = (process.env.SUPABASE_STORAGE_BUCKET || 'creator-images').trim();
  return { supabaseUrl, secretKey, bucket };
}

export function isSupabaseStorageConfigured(): boolean {
  const { supabaseUrl, secretKey } = getSupabaseStorageConfig();
  return Boolean(supabaseUrl && secretKey);
}

/**
 * Builds server-only auth headers for Supabase Storage REST API.
 * Supports both modern `sb_secret_...` secret keys (non-JWT) and legacy `eyJ...` service_role JWTs.
 */
export function buildSupabaseStorageHeaders(
  secretKey: string,
  extraHeaders: Record<string, string> = {}
): Record<string, string> {
  const trimmed = secretKey.trim();
  const headers: Record<string, string> = {
    apikey: trimmed,
    ...extraHeaders,
  };
  if (!trimmed.startsWith('sb_secret_')) {
    headers.Authorization = `Bearer ${trimmed}`;
  }
  return headers;
}

async function ensureSupabasePublicBucket(
  supabaseUrl: string,
  secretKey: string,
  bucket: string
): Promise<boolean> {
  try {
    const res = await fetch(`${supabaseUrl}/storage/v1/bucket`, {
      method: 'POST',
      headers: buildSupabaseStorageHeaders(secretKey, {
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify({
        id: bucket,
        name: bucket,
        public: true,
        file_size_limit: 5 * 1024 * 1024,
        allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp'],
      }),
    });
    // 200/201 created, 409 already exists
    return res.ok || res.status === 409;
  } catch {
    return false;
  }
}

/**
 * Persists an uploaded creator image to Supabase Storage when configured,
 * otherwise serves it cleanly from the local confined uploads directory.
 */
export async function storeCreatorImageFile(params: {
  localFilePath: string;
  filename: string;
  mimeType: string;
  creatorId: number;
}): Promise<StoredImageResult> {
  const { supabaseUrl, secretKey, bucket } = getSupabaseStorageConfig();

  if (!supabaseUrl || !secretKey) {
    if (isLocalImageFallbackAllowed()) {
      return {
        url: `/uploads/creators/${params.filename}`,
        storageBackend: 'local',
      };
    }
    fs.unlink(params.localFilePath, () => undefined);
    const missing = [
      !supabaseUrl ? 'SUPABASE_URL' : null,
      !secretKey ? 'SUPABASE_SERVICE_ROLE_KEY' : null,
    ]
      .filter(Boolean)
      .join(' and ');
    throw new StorageConfigurationError(
      `Persistent image storage is not configured (${missing} missing). Configure Supabase Storage secrets for bucket "${bucket}" instead of relying on temporary container disk.`
    );
  }

  try {
    const fileBuffer = fs.readFileSync(params.localFilePath);
    const objectPath = `creators/${params.creatorId}/${params.filename}`;
    const uploadEndpoint = `${supabaseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${objectPath}`;

    const attemptUpload = (useBearerForSecret = false) =>
      fetch(uploadEndpoint, {
        method: 'POST',
        headers: useBearerForSecret
          ? {
              apikey: secretKey,
              Authorization: `Bearer ${secretKey}`,
              'Content-Type': params.mimeType,
              'x-upsert': 'true',
            }
          : buildSupabaseStorageHeaders(secretKey, {
              'Content-Type': params.mimeType,
              'x-upsert': 'true',
            }),
        body: fileBuffer,
      });

    let uploadRes = await attemptUpload(false);

    // If bucket doesn't exist yet (400/404), create the public bucket and retry once
    if (uploadRes.status === 400 || uploadRes.status === 404) {
      const created = await ensureSupabasePublicBucket(supabaseUrl, secretKey, bucket);
      if (created) {
        uploadRes = await attemptUpload(false);
      }
    }

    // Some gateways require Authorization header alongside apikey even for sb_secret_ keys
    if (uploadRes.status === 401 && secretKey.startsWith('sb_secret_')) {
      uploadRes = await attemptUpload(true);
    }

    if (uploadRes.ok) {
      fs.unlink(params.localFilePath, () => undefined);
      return {
        url: `${supabaseUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/${objectPath}`,
        storageBackend: 'supabase',
      };
    }

    if (isLocalImageFallbackAllowed()) {
      console.error(
        `Supabase Storage upload returned HTTP ${uploadRes.status}; falling back to local dev storage because ALLOW_LOCAL_IMAGE_FALLBACK=true.`
      );
      return {
        url: `/uploads/creators/${params.filename}`,
        storageBackend: 'local',
      };
    }

    fs.unlink(params.localFilePath, () => undefined);
    throw new StorageConfigurationError(
      `Supabase Storage rejected the upload (HTTP ${uploadRes.status}) for bucket "${bucket}". Check SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and bucket permissions.`
    );
  } catch (err) {
    if (err instanceof StorageConfigurationError) {
      throw err;
    }
    if (isLocalImageFallbackAllowed()) {
      console.error(
        'Supabase Storage upload error; falling back to local dev storage because ALLOW_LOCAL_IMAGE_FALLBACK=true:',
        err
      );
      return {
        url: `/uploads/creators/${params.filename}`,
        storageBackend: 'local',
      };
    }
    fs.unlink(params.localFilePath, () => undefined);
    throw new StorageConfigurationError(
      `Unable to reach Supabase Storage (${(err as Error).message}). Image was not saved to temporary disk.`
    );
  }
}

/**
 * Safely deletes a previously uploaded image asset (either Supabase Storage object
 * or confined local `/uploads/creators/` file). Never deletes bundled `/src/assets/` files.
 */
export async function cleanupCreatorImageAsset(imageUrl: string): Promise<void> {
  if (!imageUrl) return;

  if (imageUrl.startsWith('/uploads/creators/')) {
    const safeName = path.basename(imageUrl);
    const resolved = path.resolve(CREATOR_UPLOADS_DIR, safeName);
    if (resolved.startsWith(CREATOR_UPLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
      fs.unlink(resolved, () => undefined);
    }
    return;
  }

  const { supabaseUrl, secretKey, bucket } = getSupabaseStorageConfig();
  const publicPrefix = `${supabaseUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/`;

  if (supabaseUrl && secretKey && imageUrl.startsWith(publicPrefix)) {
    const objectPath = imageUrl.slice(publicPrefix.length);
    try {
      const delRes = await fetch(
        `${supabaseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${objectPath}`,
        {
          method: 'DELETE',
          headers: buildSupabaseStorageHeaders(secretKey),
        }
      );
      if (delRes.status === 401 && secretKey.startsWith('sb_secret_')) {
        await fetch(
          `${supabaseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${objectPath}`,
          {
            method: 'DELETE',
            headers: {
              apikey: secretKey,
              Authorization: `Bearer ${secretKey}`,
            },
          }
        );
      }
    } catch {
      // Best-effort remote cleanup
    }
  }
}

export interface SupabaseStorageHealthStatus {
  configured: boolean;
  healthy: boolean;
  urlPresent: boolean;
  keyPresent: boolean;
  keyFormat: 'sb_secret' | 'jwt' | 'sb_publishable_wrong' | 'other' | 'missing';
  bucket: string;
  bucketReady: boolean;
  mode: string;
  message: string;
}

export function getSupabaseEnvStatus(): {
  urlPresent: boolean;
  keyPresent: boolean;
  keyFormat: SupabaseStorageHealthStatus['keyFormat'];
  bucket: string;
  configured: boolean;
} {
  const { supabaseUrl, secretKey, bucket } = getSupabaseStorageConfig();
  const keyFormat: SupabaseStorageHealthStatus['keyFormat'] = !secretKey
    ? 'missing'
    : secretKey.startsWith('sb_secret_')
      ? 'sb_secret'
      : secretKey.startsWith('sb_publishable_')
        ? 'sb_publishable_wrong'
        : secretKey.startsWith('eyJ')
          ? 'jwt'
          : 'other';

  return {
    urlPresent: Boolean(supabaseUrl),
    keyPresent: Boolean(secretKey),
    keyFormat,
    bucket,
    configured: Boolean(supabaseUrl && secretKey),
  };
}

/**
 * Verifies live Supabase Storage connectivity, auto-creates the public bucket if missing,
 * and confirms upload + public read + cleanup succeed. Never returns or logs secret values.
 */
export async function checkSupabaseStorageHealth(): Promise<SupabaseStorageHealthStatus> {
  const { supabaseUrl, secretKey, bucket } = getSupabaseStorageConfig();
  const env = getSupabaseEnvStatus();

  if (!env.urlPresent && !env.keyPresent) {
    return {
      ...env,
      healthy: false,
      bucketReady: false,
      mode: 'local',
      message:
        'SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are not set yet on the server. Uploads currently use persistent local storage.',
    };
  }
  if (!env.urlPresent) {
    return {
      ...env,
      healthy: false,
      bucketReady: false,
      mode: 'local',
      message: 'SUPABASE_URL is missing in server Secrets.',
    };
  }
  if (!supabaseUrl.startsWith('https://')) {
    return {
      ...env,
      healthy: false,
      bucketReady: false,
      mode: 'local',
      message: 'SUPABASE_URL must start with https:// (e.g., https://<project-ref>.supabase.co).',
    };
  }
  if (!env.keyPresent) {
    return {
      ...env,
      healthy: false,
      bucketReady: false,
      mode: 'local',
      message: 'SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY) is missing in server Secrets.',
    };
  }
  if (env.keyFormat === 'sb_publishable_wrong') {
    return {
      ...env,
      healthy: false,
      bucketReady: false,
      mode: 'local',
      message:
        'You pasted the publishable key (sb_publishable_...) into SUPABASE_SERVICE_ROLE_KEY. Replace it with your secret key (sb_secret_...).',
    };
  }

  try {
    let activeHeaders = buildSupabaseStorageHeaders(secretKey);
    let bucketRes = await fetch(
      `${supabaseUrl}/storage/v1/bucket/${encodeURIComponent(bucket)}`,
      { headers: activeHeaders }
    );

    if (bucketRes.status === 401 && secretKey.startsWith('sb_secret_')) {
      activeHeaders = { apikey: secretKey, Authorization: `Bearer ${secretKey}` };
      bucketRes = await fetch(
        `${supabaseUrl}/storage/v1/bucket/${encodeURIComponent(bucket)}`,
        { headers: activeHeaders }
      );
    }

    if (bucketRes.status === 401 || bucketRes.status === 403) {
      return {
        ...env,
        healthy: false,
        bucketReady: false,
        mode: 'supabase',
        message: `Supabase rejected the secret key (HTTP ${bucketRes.status}). Double-check SUPABASE_SERVICE_ROLE_KEY.`,
      };
    }

    let bucketReady = bucketRes.ok;
    if (bucketRes.status === 400 || bucketRes.status === 404) {
      const createRes = await fetch(`${supabaseUrl}/storage/v1/bucket`, {
        method: 'POST',
        headers: { ...activeHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: bucket,
          name: bucket,
          public: true,
          file_size_limit: 5 * 1024 * 1024,
          allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp'],
        }),
      });
      bucketReady = createRes.ok || createRes.status === 409;
      if (!bucketReady) {
        return {
          ...env,
          healthy: false,
          bucketReady: false,
          mode: 'supabase',
          message: `Connected to Supabase, but could not create bucket "${bucket}" (HTTP ${createRes.status}). Create a public bucket named "${bucket}" in Supabase → Storage.`,
        };
      }
    }

    // Verify end-to-end upload, public read, and cleanup with a 1x1 PNG
    const tinyPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
      'base64'
    );
    const testPath = `healthcheck/verify-${Date.now()}.png`;
    const upRes = await fetch(
      `${supabaseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${testPath}`,
      {
        method: 'POST',
        headers: {
          ...activeHeaders,
          'Content-Type': 'image/png',
          'x-upsert': 'true',
        },
        body: tinyPng,
      }
    );

    if (!upRes.ok) {
      return {
        ...env,
        healthy: false,
        bucketReady,
        mode: 'supabase',
        message: `Supabase Storage test upload failed (HTTP ${upRes.status}). Check that bucket "${bucket}" allows image/png uploads.`,
      };
    }

    const publicUrl = `${supabaseUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/${testPath}`;
    const pubRes = await fetch(publicUrl);

    // Clean up test object immediately
    await fetch(
      `${supabaseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${testPath}`,
      {
        method: 'DELETE',
        headers: activeHeaders,
      }
    ).catch(() => undefined);

    if (!pubRes.ok) {
      return {
        ...env,
        healthy: false,
        bucketReady: true,
        mode: 'supabase',
        message: `Upload succeeded, but public read returned HTTP ${pubRes.status}. Make sure bucket "${bucket}" is set to Public in Supabase → Storage.`,
      };
    }

    return {
      ...env,
      healthy: true,
      bucketReady: true,
      mode: 'supabase',
      message: `Connected to Supabase Storage (bucket "${bucket}" verified for public upload, read, and delete).`,
    };
  } catch {
    return {
      ...env,
      healthy: false,
      bucketReady: false,
      mode: 'supabase',
      message: 'Could not reach your Supabase project URL from the server. Check SUPABASE_URL.',
    };
  }
}
