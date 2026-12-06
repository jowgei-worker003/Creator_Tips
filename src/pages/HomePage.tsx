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
import { GratiloBrandMark } from '../components/PaymentBrandIcons.tsx';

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
    <div className="editorial-backdrop flex min-h-screen flex-col text-[#141413]">
      {/* Minimal Privacy-First Header — No Public Creator Directory, No Admin Exposure */}
      <header className="sticky top-0 z-30 border-b border-[#DFD7C8]/80 bg-[#F4EFE6]/85 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="inline-flex items-center gap-2.5 font-display text-xl font-medium tracking-tight text-[#141413] whitespace-nowrap shrink-0"
          >
            <GratiloBrandMark size="sm" />
            <span>{brand.siteName}</span>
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
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#1B4332] px-4 text-xs sm:text-sm font-medium text-white shadow-xs transition-all hover:bg-[#143326] whitespace-nowrap shrink-0"
            >
              <Send className="h-3.5 w-3.5 text-[#D8B878]" aria-hidden="true" />
              <span>Discover on Telegram</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Focused Editorial Hero */}
        <section className="mx-auto max-w-5xl px-4 pb-16 pt-12 sm:px-6 sm:pt-20">
          <div className="grid items-center gap-10 lg:grid-cols-12">
            <div className="space-y-6 lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#D8CEBC] bg-[#FFFEFC]/90 px-3.5 py-1.5 text-xs font-medium text-[#4D473F] shadow-2xs">
                <Lock className="h-3.5 w-3.5 text-[#1B4332]" aria-hidden="true" />
                <span>{brand.domain} · Private Creator Appreciation</span>
              </div>

              <h1 className="font-display text-4xl sm:text-5xl font-medium leading-[1.08] tracking-tight text-[#141413]">
                Thoughtful appreciation for your favorite creators, shared privately.
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-[#524D45]">
                {brand.siteName} gives each verified creator a bespoke appreciation page shared directly with supporters worldwide. Browse active creators through our official Telegram bot or open a personal creator link directly.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                {telegram.configured && telegram.botUrl ? (
                  <a
                    href={telegram.botUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="discover-telegram-cta"
                    className="inline-flex min-h-[50px] items-center gap-2.5 rounded-xl bg-[#1B4332] px-6 text-sm sm:text-base font-semibold text-white shadow-md shadow-[#1B4332]/15 transition-all hover:bg-[#143326] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332] focus-visible:ring-offset-2"
                  >
                    <Send className="h-4 w-4 text-[#D8B878]" aria-hidden="true" />
                    <span>Discover Creators on Telegram</span>
                    <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleDiscoverClick}
                    data-testid="discover-telegram-cta"
                    className="inline-flex min-h-[50px] items-center gap-2.5 rounded-xl bg-[#1B4332] px-6 text-sm sm:text-base font-semibold text-white shadow-md shadow-[#1B4332]/15 transition-all hover:bg-[#143326] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332] focus-visible:ring-offset-2"
                  >
                    <Send className="h-4 w-4 text-[#D8B878]" aria-hidden="true" />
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
                  className="inline-flex min-h-[50px] items-center rounded-xl border border-[#D8CEBC] bg-[#FFFEFC] px-5 text-sm font-medium text-[#141413] shadow-2xs transition-colors hover:bg-[#EFE9DE]"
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

            {/* Deep Botanical Emerald Concierge Summary Card */}
            <div className="lg:col-span-5">
              <div className="relative overflow-hidden rounded-3xl border border-[#245540] bg-gradient-to-br from-[#1B4332] via-[#153527] to-[#0E241B] p-6 sm:p-7 text-[#FAF7F0] shadow-[0_24px_60px_-24px_rgba(20,45,34,0.45)] space-y-5">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[#D8B878]/35 bg-[#D8B878]/15 text-[#E5CA8E]">
                    <MessageCircle className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="font-display text-lg font-medium text-[#FAF7F0]">
                      Private Creator Discovery
                    </h2>
                    <p className="text-xs text-[#C7D4CD]">
                      Via official Telegram bot or direct creator link
                    </p>
                  </div>
                </div>

                <ol className="space-y-4 border-t border-white/12 pt-5 text-sm text-[#E9E6DD]">
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#D8B878] font-mono-tabular text-xs font-bold text-[#14291E]">
                      1
                    </span>
                    <span>
                      Tap <strong className="text-white">Discover Creators on Telegram</strong> to browse verified creators inside our official bot.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#D8B878] font-mono-tabular text-xs font-bold text-[#14291E]">
                      2
                    </span>
                    <span>
                      Open a creator&apos;s personal appreciation page—no account or registration needed.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#D8B878] font-mono-tabular text-xs font-bold text-[#14291E]">
                      3
                    </span>
                    <span>
                      Send a voluntary contribution securely via Card &amp; Bank payments with instant server-verified confirmation.
                    </span>
                  </li>
                </ol>
              </div>
            </div>
          </div>
        </section>

        {/* Trust Pillars */}
        <section className="border-t border-[#DFD7C8] bg-[#FAF7F1]/90 py-14">
          <div className="mx-auto max-w-5xl px-4 sm:px-6">
            <div className="grid gap-6 md:grid-cols-3">
              <div className="rounded-2xl border border-[#E4DDD0] bg-[#FFFEFC] p-6 shadow-2xs space-y-2.5">
                <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#EBF3EE] text-[#1B4332]">
                  <Sparkles className="h-5 w-5" aria-hidden="true" />
                </div>
                <h3 className="font-display text-lg font-medium text-[#141413]">
                  Direct Links, Zero Clutter
                </h3>
                <p className="text-sm leading-relaxed text-[#57534E]">
                  No public browsing directory or visitor sign-up walls. Supporters see only the creator whose link they opened.
                </p>
              </div>
              <div className="rounded-2xl border border-[#E4DDD0] bg-[#FFFEFC] p-6 shadow-2xs space-y-2.5">
                <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#EBF3EE] text-[#1B4332]">
                  <Globe className="h-5 w-5" aria-hidden="true" />
                </div>
                <h3 className="font-display text-lg font-medium text-[#141413]">
                  International Multi-Currency
                </h3>
                <p className="text-sm leading-relaxed text-[#57534E]">
                  Supports international Card &amp; Bank payments across USD, EUR, GBP, and KES with clear currency display.
                </p>
              </div>
              <div className="rounded-2xl border border-[#E4DDD0] bg-[#FFFEFC] p-6 shadow-2xs space-y-2.5">
                <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#EBF3EE] text-[#1B4332]">
                  <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                </div>
                <h3 className="font-display text-lg font-medium text-[#141413]">
                  Server-Verified Receipts
                </h3>
                <p className="text-sm leading-relaxed text-[#57534E]">
                  Every payment is verified independently with our payment processors before a confirmation receipt is issued.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#DFD7C8] bg-[#FAF7F1] py-6">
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
