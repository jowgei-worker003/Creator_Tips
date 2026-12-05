import crypto from 'node:crypto';
import { SlidingWindowRateLimiter } from './rateLimit.ts';

export interface TelegramBotCreator {
  id: number;
  name: string;
  slug: string;
  shortIntro: string;
  bio: string;
  images: Array<{
    url: string;
    altText: string;
    isPrimary: boolean;
  }>;
}

export interface TelegramInlineButton {
  text: string;
  callback_data?: string;
  url?: string;
}

export interface TelegramUpdate {
  update_id?: number;
  message?: {
    message_id?: number;
    text?: string;
    chat?: { id: number; type?: string };
    from?: { id: number; username?: string; first_name?: string };
  };
  callback_query?: {
    id: string;
    data?: string;
    from?: { id: number; username?: string; first_name?: string };
    message?: {
      message_id?: number;
      chat?: { id: number; type?: string };
    };
  };
}

export interface TelegramConfigStatus {
  tokenPresent: boolean;
  webhookSecretPresent: boolean;
  botUsername: string | null;
  botUrl: string | null;
  webhookUrl: string;
  operational: boolean;
}

export type TelegramCallbackAction =
  | { type: 'page'; page: number }
  | { type: 'creator'; slug: string }
  | { type: 'photos'; slug: string }
  | null;

const telegramChatLimiter = new SlidingWindowRateLimiter(25, 60_000);

export function normalizeTelegramUsername(raw?: string): string | null {
  const cleaned = (raw || '').trim().replace(/^@+/, '').replace(/^https?:\/\/t\.me\//i, '').split(/[/?#]/)[0]?.trim();
  if (!cleaned || !/^[a-zA-Z0-9_]{4,32}$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

export function buildTelegramBotUrl(username?: string | null): string | null {
  const normalized = normalizeTelegramUsername(username || undefined);
  return normalized ? `https://t.me/${normalized}` : null;
}

export function getTelegramConfigStatus(baseUrl = 'https://gratilo.co.ke'): TelegramConfigStatus {
  const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const webhookSecret = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  const botUsername = normalizeTelegramUsername(process.env.TELEGRAM_BOT_USERNAME);
  const botUrl = buildTelegramBotUrl(botUsername);
  const cleanBase = baseUrl.replace(/\/+$/, '');

  return {
    tokenPresent: Boolean(token),
    webhookSecretPresent: Boolean(webhookSecret),
    botUsername,
    botUrl,
    webhookUrl: `${cleanBase}/api/webhooks/telegram`,
    operational: Boolean(token && webhookSecret && botUsername),
  };
}

/**
 * Verifies Telegram's `X-Telegram-Bot-Api-Secret-Token` header using constant-time comparison.
 */
export function verifyTelegramWebhookSecret(
  headerValue: string | undefined,
  expectedSecret?: string
): boolean {
  const expected = (expectedSecret ?? process.env.TELEGRAM_WEBHOOK_SECRET ?? '').trim();
  const provided = (headerValue || '').trim();
  if (!expected || !provided) return false;

  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

export function parseTelegramCallbackData(rawData?: string): TelegramCallbackAction {
  const data = (rawData || '').trim();
  if (!data) return null;

  if (data.startsWith('page:')) {
    const page = Number(data.slice('page:'.length));
    if (Number.isInteger(page) && page >= 0 && page < 1000) {
      return { type: 'page', page };
    }
    return null;
  }

  if (data.startsWith('creator:')) {
    const slug = data.slice('creator:'.length).trim().toLowerCase();
    if (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      return { type: 'creator', slug };
    }
    return null;
  }

  if (data.startsWith('photos:')) {
    const slug = data.slice('photos:'.length).trim().toLowerCase();
    if (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      return { type: 'photos', slug };
    }
    return null;
  }

  return null;
}

export function buildCreatorDiscoveryKeyboard(
  creators: Array<Pick<TelegramBotCreator, 'name' | 'slug'>>,
  page = 0,
  pageSize = 6
): {
  inline_keyboard: TelegramInlineButton[][];
  page: number;
  totalPages: number;
} {
  const safeSize = Math.max(1, Math.min(10, pageSize));
  const totalPages = Math.max(1, Math.ceil(creators.length / safeSize));
  const safePage = Math.max(0, Math.min(page, totalPages - 1));
  const start = safePage * safeSize;
  const slice = creators.slice(start, start + safeSize);

  const rows: TelegramInlineButton[][] = slice.map((c) => [
    { text: c.name, callback_data: `creator:${c.slug}` },
  ]);

  if (totalPages > 1) {
    const navRow: TelegramInlineButton[] = [];
    if (safePage > 0) {
      navRow.push({ text: '◀ Previous', callback_data: `page:${safePage - 1}` });
    }
    if (safePage < totalPages - 1) {
      navRow.push({ text: 'Next Page ▶', callback_data: `page:${safePage + 1}` });
    }
    if (navRow.length > 0) {
      rows.push(navRow);
    }
  }

  return { inline_keyboard: rows, page: safePage, totalPages };
}

export function buildCreatorProfileKeyboard(params: {
  slug: string;
  creatorName: string;
  baseUrl: string;
  extraPhotosCount: number;
}): TelegramInlineButton[][] {
  const cleanBase = params.baseUrl.replace(/\/+$/, '');
  const creatorUrl = `${cleanBase}/${params.slug}`;
  const rows: TelegramInlineButton[][] = [
    [{ text: `Open ${params.creatorName}'s Gratilo Page`, url: creatorUrl }],
  ];

  if (params.extraPhotosCount > 0) {
    rows.push([
      {
        text: `View More Photos (${params.extraPhotosCount})`,
        callback_data: `photos:${params.slug}`,
      },
    ]);
  }

  rows.push([{ text: '← Back to Creators', callback_data: 'page:0' }]);
  return rows;
}

export function formatCreatorTelegramCaption(
  creator: Pick<TelegramBotCreator, 'name' | 'slug' | 'shortIntro' | 'bio'>,
  baseUrl: string
): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const intro = creator.shortIntro.trim();
  const bioSnippet =
    creator.bio.trim() && creator.bio.trim() !== intro
      ? `\n\n${creator.bio.trim().slice(0, 220)}${creator.bio.trim().length > 220 ? '…' : ''}`
      : '';
  return `${creator.name}\n\n${intro}${bioSnippet}\n\n${cleanBase}/${creator.slug}`.slice(0, 1000);
}

function isPublicHttpsImageUrl(url?: string | null): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

async function callTelegramApi(
  token: string,
  method: string,
  body: Record<string, unknown>
): Promise<{ ok: boolean; description?: string; result?: unknown }> {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return (await res.json().catch(() => ({ ok: false, description: `HTTP ${res.status}` }))) as {
    ok: boolean;
    description?: string;
    result?: unknown;
  };
}

export async function registerTelegramWebhook(
  webhookUrl: string
): Promise<{ ok: boolean; description?: string }> {
  const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const secretToken = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();

  if (!token) {
    return { ok: false, description: 'TELEGRAM_BOT_TOKEN is not configured on the server.' };
  }
  if (!secretToken) {
    return { ok: false, description: 'TELEGRAM_WEBHOOK_SECRET is not configured on the server.' };
  }

  const result = await callTelegramApi(token, 'setWebhook', {
    url: webhookUrl,
    secret_token: secretToken,
    allowed_updates: ['message', 'callback_query'],
  });

  return { ok: Boolean(result.ok), description: result.description };
}

export interface TelegramBotDataDeps {
  listPublishedCreators: () => Promise<TelegramBotCreator[]>;
  getPublishedCreatorBySlug: (slug: string) => Promise<TelegramBotCreator | null>;
  sendTelegram?: (method: string, body: Record<string, unknown>) => Promise<{ ok: boolean; description?: string }>;
}

export async function handleTelegramUpdate(
  update: TelegramUpdate,
  baseUrl: string,
  deps: TelegramBotDataDeps
): Promise<{ handled: boolean; action: string }> {
  const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const send =
    deps.sendTelegram ||
    (async (method: string, body: Record<string, unknown>) => {
      if (!token) return { ok: false, description: 'TELEGRAM_BOT_TOKEN missing' };
      return callTelegramApi(token, method, body);
    });

  const chatId =
    update.callback_query?.message?.chat?.id ?? update.message?.chat?.id;
  if (!chatId) {
    return { handled: false, action: 'ignored_no_chat' };
  }

  const rate = telegramChatLimiter.check(String(chatId));
  if (!rate.allowed) {
    if (update.callback_query?.id) {
      await send('answerCallbackQuery', {
        callback_query_id: update.callback_query.id,
        text: 'Please wait a moment before tapping again.',
      }).catch(() => undefined);
    }
    return { handled: true, action: 'rate_limited' };
  }

  // 1. Callback Query Navigation (Pagination / Creator Preview / Extra Photos)
  if (update.callback_query) {
    const query = update.callback_query;
    await send('answerCallbackQuery', { callback_query_id: query.id }).catch(() => undefined);

    const parsed = parseTelegramCallbackData(query.data);
    if (!parsed) {
      await send('sendMessage', {
        chat_id: chatId,
        text: 'That option is no longer recognized. Send /start to browse available creators.',
      });
      return { handled: true, action: 'invalid_callback' };
    }

    if (parsed.type === 'page') {
      const creators = await deps.listPublishedCreators();
      if (creators.length === 0) {
        await send('sendMessage', {
          chat_id: chatId,
          text: 'No creators are currently published on Gratilo. Please check back soon.',
        });
        return { handled: true, action: 'empty_directory' };
      }
      const kb = buildCreatorDiscoveryKeyboard(creators, parsed.page);
      const text = `Welcome to Gratilo!\n\nDiscover creators and show your appreciation.\n\nChoose a creator below (Page ${kb.page + 1} of ${kb.totalPages}):`;

      if (query.message?.message_id) {
        const editRes = await send('editMessageText', {
          chat_id: chatId,
          message_id: query.message.message_id,
          text,
          reply_markup: { inline_keyboard: kb.inline_keyboard },
        });
        if (!editRes.ok) {
          await send('sendMessage', {
            chat_id: chatId,
            text,
            reply_markup: { inline_keyboard: kb.inline_keyboard },
          });
        }
      } else {
        await send('sendMessage', {
          chat_id: chatId,
          text,
          reply_markup: { inline_keyboard: kb.inline_keyboard },
        });
      }
      return { handled: true, action: `page:${kb.page}` };
    }

    if (parsed.type === 'creator') {
      const creator = await deps.getPublishedCreatorBySlug(parsed.slug);
      if (!creator) {
        await send('sendMessage', {
          chat_id: chatId,
          text: 'This creator profile is currently unavailable. Tap /start to view active creators.',
        });
        return { handled: true, action: 'creator_unavailable' };
      }

      const caption = formatCreatorTelegramCaption(creator, baseUrl);
      const primary = creator.images.find((img) => img.isPrimary) || creator.images[0];
      const extraCount = Math.max(0, creator.images.length - (primary ? 1 : 0));
      const keyboard = buildCreatorProfileKeyboard({
        slug: creator.slug,
        creatorName: creator.name,
        baseUrl,
        extraPhotosCount: extraCount,
      });

      if (primary && isPublicHttpsImageUrl(primary.url)) {
        const photoRes = await send('sendPhoto', {
          chat_id: chatId,
          photo: primary.url,
          caption,
          reply_markup: { inline_keyboard: keyboard },
        });
        if (photoRes.ok) {
          return { handled: true, action: `creator:${creator.slug}:photo` };
        }
      }

      await send('sendMessage', {
        chat_id: chatId,
        text: caption,
        reply_markup: { inline_keyboard: keyboard },
      });
      return { handled: true, action: `creator:${creator.slug}:text` };
    }

    if (parsed.type === 'photos') {
      const creator = await deps.getPublishedCreatorBySlug(parsed.slug);
      if (!creator) {
        await send('sendMessage', {
          chat_id: chatId,
          text: 'This creator profile is currently unavailable.',
        });
        return { handled: true, action: 'photos_unavailable' };
      }

      const httpsPhotos = creator.images
        .filter((img) => isPublicHttpsImageUrl(img.url))
        .slice(1, 5);

      if (httpsPhotos.length === 0) {
        await send('sendMessage', {
          chat_id: chatId,
          text: `Open ${creator.name}'s Gratilo page to see her profile:`,
          reply_markup: {
            inline_keyboard: [
              [{ text: `Open ${creator.name}'s Page`, url: `${baseUrl.replace(/\/+$/, '')}/${creator.slug}` }],
              [{ text: '← Back to Creators', callback_data: 'page:0' }],
            ],
          },
        });
        return { handled: true, action: `photos:${creator.slug}:none` };
      }

      if (httpsPhotos.length >= 2) {
        await send('sendMediaGroup', {
          chat_id: chatId,
          media: httpsPhotos.map((img, idx) => ({
            type: 'photo',
            media: img.url,
            ...(idx === 0 ? { caption: `${creator.name} — Gallery` } : {}),
          })),
        });
      } else {
        await send('sendPhoto', {
          chat_id: chatId,
          photo: httpsPhotos[0].url,
          caption: `${creator.name} — Gallery`,
        });
      }

      await send('sendMessage', {
        chat_id: chatId,
        text: `Ready to support ${creator.name}?`,
        reply_markup: {
          inline_keyboard: [
            [{ text: `Open ${creator.name}'s Gratilo Page`, url: `${baseUrl.replace(/\/+$/, '')}/${creator.slug}` }],
            [{ text: '← Back to Creators', callback_data: 'page:0' }],
          ],
        },
      });
      return { handled: true, action: `photos:${creator.slug}:sent` };
    }
  }

  // 2. Text Commands (/start, /creators, /help)
  const text = (update.message?.text || '').trim();
  const cmd = text.split(/\s+/)[0]?.toLowerCase().split('@')[0] || '';

  if (cmd === '/start' || cmd === '/creators' || cmd === '/help' || text.length > 0) {
    const creators = await deps.listPublishedCreators();
    if (creators.length === 0) {
      await send('sendMessage', {
        chat_id: chatId,
        text: 'Welcome to Gratilo! No creators are currently published yet — please check back soon.',
      });
      return { handled: true, action: 'start_empty' };
    }

    const kb = buildCreatorDiscoveryKeyboard(creators, 0);
    await send('sendMessage', {
      chat_id: chatId,
      text: `Welcome to Gratilo!\n\nDiscover creators and show your appreciation.\n\nChoose a creator below:`,
      reply_markup: { inline_keyboard: kb.inline_keyboard },
    });
    return { handled: true, action: 'start_list' };
  }

  return { handled: false, action: 'ignored' };
}
