import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Globe,
  Lock,
  MessageCircle,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { fetchPublicBootstrap } from '../services/api.ts';
import type { BrandConfig, TelegramPublicDiscoveryDTO } from '../types/index.ts';
import { DEFAULT_BRAND_CONFIG } from '../config/brand.ts';

interface HomePageProps {
  onNavigate: (path: string) => void;
}

export function HomePage({ onNavigate }: HomePageProps) {
  const [brand, setBrand] = useState<BrandConfig>(DEFAULT_BRAND_CONFIG);
  const [telegram, setTelegram] = useState<TelegramPublicDiscoveryDTO>({
    configured: false,
    botUsername: null,
    botUrl: null,
  });
  const [loading, setLoading] = useState(true);
  const [botPendingNotice, setBotPendingNotice] = useState(false);

  useEffect(() => {
    let active = true;
    fetchPublicBootstrap()
      .then((res) => {
        if (!active) return;
        setBrand(res.brand);
        setTelegram(res.telegram);
        document.title = `${res.brand.siteName} — ${res.brand.tagline}`;
      })
      .catch(() => {
        // Keep default brand configuration
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleDiscoverClick = () => {
    if (telegram.configured && telegram.botUrl) {
      window.open(telegram.botUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    setBotPendingNotice(true);
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAF9] text-[#141413]">
      {/* Minimal Privacy-First Header — No Public Creator Directory, No Admin Exposure */}
      <header className="sticky top-0 z-30 border-b border-[#ECECE6] bg-[#FAFAF9]/92 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="font-display text-xl font-medium tracking-tight text-[#141413] whitespace-nowrap shrink-0"
          >
            {brand.siteName}
          </a>

          <div className="flex items-center gap-3 sm:gap-5">
            <a
              href="/policy"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/policy');
              }}
              className="hidden sm:inline-block text-xs font-medium text-[#57534E] hover:text-[#141413] whitespace-nowrap"
            >
              Contribution Policy
            </a>
            <button
              type="button"
              onClick={handleDiscoverClick}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#1B4332] px-4 text-xs sm:text-sm font-medium text-white transition-colors hover:bg-[#143326] whitespace-nowrap shrink-0"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Discover on Telegram</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Focused Editorial Hero */}
        <section className="mx-auto max-w-5xl px-4 pb-16 pt-14 sm:px-6 sm:pt-24">
          <div className="grid items-center gap-10 lg:grid-cols-12">
            <div className="space-y-6 lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#E5E5E0] bg-white px-3.5 py-1 text-xs font-medium text-[#57534E]">
                <Lock className="h-3.5 w-3.5 text-[#1B4332]" aria-hidden="true" />
                <span>{brand.domain} · Direct Creator Appreciation</span>
              </div>

              <h1 className="font-display text-4xl sm:text-5xl font-medium leading-[1.1] tracking-tight text-[#141413]">
                Thoughtful appreciation for your favorite creators, shared privately.
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-[#57534E]">
                {brand.siteName} gives each verified creator a personal appreciation page shared directly with their supporters. Explore active creators through our official Telegram bot or open a creator link you received directly.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                {telegram.configured && telegram.botUrl ? (
                  <a
                    href={telegram.botUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="discover-telegram-cta"
                    className="inline-flex min-h-[50px] items-center gap-2.5 rounded-xl bg-[#1B4332] px-6 text-sm sm:text-base font-semibold text-white transition-all hover:bg-[#143326] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332] focus-visible:ring-offset-2"
                  >
                    <Send className="h-4 w-4" aria-hidden="true" />
                    <span>Discover Creators on Telegram</span>
                    <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleDiscoverClick}
                    data-testid="discover-telegram-cta"
                    className="inline-flex min-h-[50px] items-center gap-2.5 rounded-xl bg-[#1B4332] px-6 text-sm sm:text-base font-semibold text-white transition-all hover:bg-[#143326] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332] focus-visible:ring-offset-2"
                  >
                    <Send className="h-4 w-4" aria-hidden="true" />
                    <span>Discover Creators on Telegram</span>
                    <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}

                <a
                  href="/policy"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/policy');
                  }}
                  className="inline-flex min-h-[50px] items-center rounded-xl border border-[#E5E5E0] bg-white px-5 text-sm font-medium text-[#141413] transition-colors hover:bg-[#F4F4F2]"
                >
                  Contribution &amp; Refund Policy
                </a>
              </div>

              {botPendingNotice && !telegram.configured && (
                <div
                  role="status"
                  className="rounded-xl border border-[#D97706]/30 bg-[#FFFBEB] px-4 py-3 text-xs leading-relaxed text-[#92400E]"
                >
                  The official {brand.siteName} Telegram discovery bot is currently being connected. If you received a direct creator link (such as{' '}
                  <span className="font-mono-tabular">{brand.domain}/creator-name</span>), open that link directly in your browser.
                </div>
              )}
            </div>

            {/* Clean Visual Summary Card (No Creator Directory Exposed) */}
            <div className="lg:col-span-5">
              <div className="rounded-2xl border border-[#E5E5E0] bg-white p-6 sm:p-7 space-y-5 shadow-xs">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F4F8F5] text-[#1B4332]">
                    <MessageCircle className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="font-display text-lg font-medium text-[#141413]">
                      Private Creator Discovery
                    </h2>
                    <p className="text-xs text-[#57534E]">
                      Via official Telegram bot or direct creator link
                    </p>
                  </div>
                </div>

                <ol className="space-y-3.5 border-t border-[#F0EFEA] pt-4 text-sm text-[#44403C]">
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#1B4332] font-mono-tabular text-xs font-semibold text-white">
                      1
                    </span>
                    <span>
                      Tap <strong>Discover Creators on Telegram</strong> to browse available creators inside our official bot.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#1B4332] font-mono-tabular text-xs font-semibold text-white">
                      2
                    </span>
                    <span>
                      Open a creator&apos;s dedicated appreciation link directly—no account or registration needed.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#1B4332] font-mono-tabular text-xs font-semibold text-white">
                      3
                    </span>
                    <span>
                      Send a voluntary contribution securely with Card, M-Pesa, or Bank with instant server-verified confirmation.
                    </span>
                  </li>
                </ol>
              </div>
            </div>
          </div>
        </section>

        {/* Trust Pillars */}
        <section className="border-t border-[#ECECE6] bg-white py-14">
          <div className="mx-auto max-w-5xl px-4 sm:px-6">
            <div className="grid gap-8 md:grid-cols-3">
              <div className="space-y-2.5">
                <Sparkles className="h-5 w-5 text-[#1B4332]" aria-hidden="true" />
                <h3 className="font-display text-lg font-medium text-[#141413]">
                  Direct Links, Zero Clutter
                </h3>
                <p className="text-sm leading-relaxed text-[#57534E]">
                  No public browsing directory or visitor sign-up walls. Supporters see only the creator whose link they opened.
                </p>
              </div>
              <div className="space-y-2.5">
                <Globe className="h-5 w-5 text-[#1B4332]" aria-hidden="true" />
                <h3 className="font-display text-lg font-medium text-[#141413]">
                  Multi-Currency Checkout
                </h3>
                <p className="text-sm leading-relaxed text-[#57534E]">
                  Supports Card, M-Pesa, and Bank payments across KES, USD, GBP, and EUR with clear currency display.
                </p>
              </div>
              <div className="space-y-2.5">
                <ShieldCheck className="h-5 w-5 text-[#1B4332]" aria-hidden="true" />
                <h3 className="font-display text-lg font-medium text-[#141413]">
                  Server-Verified Receipts
                </h3>
                <p className="text-sm leading-relaxed text-[#57534E]">
                  Every payment is verified independently with the payment processor and signed webhooks before confirmation.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#ECECE6] bg-white py-6">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-4 text-xs text-[#78716C] sm:px-6">
          <span>
            {brand.siteName} · {brand.domain} · {brand.contactEmail}
          </span>
          <a
            href="/policy"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/policy');
            }}
            className="font-medium text-[#57534E] hover:text-[#141413]"
          >
            Contribution &amp; Refund Policy
          </a>
        </div>
      </footer>
    </div>
  );
}
