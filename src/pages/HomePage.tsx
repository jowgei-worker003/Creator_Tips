import { useEffect, useState } from 'react';
import { ArrowUpRight, ShieldCheck, Smartphone, Globe } from 'lucide-react';
import { fetchPublicBootstrap } from '../services/api.ts';
import type { BrandConfig, PublicCreatorSummary } from '../types/index.ts';
import { DEFAULT_BRAND_CONFIG } from '../config/brand.ts';
import { ResilientImage } from '../components/ResilientImage.tsx';

interface HomePageProps {
  onNavigate: (path: string) => void;
}

export function HomePage({ onNavigate }: HomePageProps) {
  const [brand, setBrand] = useState<BrandConfig>(DEFAULT_BRAND_CONFIG);
  const [creators, setCreators] = useState<PublicCreatorSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetchPublicBootstrap()
      .then((res) => {
        if (!active) return;
        setBrand(res.brand);
        setCreators(res.creators);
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

  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAF9] text-[#141413]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-[#ECECE6] bg-[#FAFAF9]/92 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6">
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

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-[#57534E]"
          >
            <a
              href="#how-it-works"
              className="hover:text-[#141413] transition-colors whitespace-nowrap shrink-0"
            >
              How it works
            </a>
            <a
              href="#creator-links"
              className="hover:text-[#141413] transition-colors whitespace-nowrap shrink-0"
            >
              Live pages
            </a>
            <a
              href="#security"
              className="hover:text-[#141413] transition-colors whitespace-nowrap shrink-0"
            >
              Settlement
            </a>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('/admin')}
              className="min-h-[40px] rounded-xl bg-[#1B4332] px-4 text-xs sm:text-sm font-medium text-white transition-colors hover:bg-[#143326] whitespace-nowrap shrink-0"
            >
              Admin Console
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Editorial Hero */}
        <section className="mx-auto max-w-6xl px-4 pb-14 pt-12 sm:px-6 sm:pt-20">
          <div className="grid items-stretch gap-10 lg:grid-cols-12">
            <div className="flex flex-col justify-center space-y-6 lg:col-span-7">
              <p className="text-xs font-medium text-[#57534E]">
                {brand.domain} · Direct creator appreciation
              </p>
              <h1 className="font-display text-4xl sm:text-5xl font-medium leading-[1.1] tracking-tight text-[#141413]">
                Warm, effortless appreciation links for every creator you manage.
              </h1>
              <p className="max-w-xl text-base leading-relaxed text-[#57534E]">
                Each creator receives an individual mobile-first page built for instant sharing on Telegram and social channels — backed by one centralized Paystack merchant account, server-verified receipts, and role-based team access.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                {creators[0] && (
                  <button
                    type="button"
                    onClick={() => onNavigate(`/${creators[0].slug}`)}
                    className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#1B4332] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#143326]"
                  >
                    Open {creators[0].name}&apos;s Page
                    <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onNavigate('/admin')}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-[#E5E5E0] bg-white px-6 text-sm font-medium text-[#141413] transition-colors hover:bg-[#F4F4F2]"
                >
                  Manage Platform
                </button>
              </div>
            </div>

            <div className="lg:col-span-5">
              {creators[0]?.primaryImage ? (
                <div className="relative h-full min-h-[340px] overflow-hidden rounded-2xl border border-[#E5E5E0] bg-white">
                  <ResilientImage
                    src={creators[0].primaryImage.url}
                    alt={creators[0].primaryImage.altText || creators[0].name}
                    fallbackLabel={creators[0].name}
                    loading="eager"
                    className="h-full w-full"
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/35 to-transparent p-5 text-white">
                    <p className="font-mono-tabular text-xs text-white/80">
                      {brand.domain}/{creators[0].slug}
                    </p>
                    <p className="font-display text-xl font-medium">
                      {creators[0].name}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="flex h-full min-h-[320px] items-center justify-center rounded-2xl border border-[#E5E5E0] bg-[#F4F4F2] p-8 text-sm text-[#57534E]">
                  {brand.siteName}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Individual Creator Pages Preview Strip */}
        <section
          id="creator-links"
          className="border-y border-[#ECECE6] bg-white py-14"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6 space-y-8">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="space-y-1.5">
                <h2 className="font-display text-2xl sm:text-3xl font-medium text-[#141413]">
                  Individual Creator Pages
                </h2>
                <p className="max-w-xl text-sm text-[#57534E]">
                  When a visitor opens a creator&apos;s personal link directly, they see only that creator&apos;s dedicated appreciation page — never a public directory.
                </p>
              </div>
            </div>

            {loading ? (
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="h-72 animate-pulse rounded-2xl border border-[#E5E5E0] bg-[#F4F4F2]"
                  />
                ))}
              </div>
            ) : (
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {creators.map((creator) => (
                  <a
                    key={creator.id}
                    href={`/${creator.slug}`}
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate(`/${creator.slug}`);
                    }}
                    className="group flex flex-col overflow-hidden rounded-2xl border border-[#E5E5E0] bg-[#FAFAF9] transition-colors hover:border-[#C6C4BC] hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
                  >
                    <ResilientImage
                      src={creator.primaryImage?.url}
                      alt={creator.primaryImage?.altText || creator.name}
                      fallbackLabel={creator.name}
                      className="aspect-[4/3] w-full"
                    />
                    <div className="flex flex-1 flex-col justify-between p-5 space-y-3">
                      <div className="space-y-1">
                        <p className="font-mono-tabular text-xs text-[#57534E]">
                          /{creator.slug}
                        </p>
                        <h3 className="font-display text-xl font-medium text-[#141413]">
                          {creator.name}
                        </h3>
                        <p className="line-clamp-2 text-sm text-[#57534E]">
                          {creator.shortIntro}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1B4332] group-hover:underline underline-offset-4">
                        Visit appreciation page
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                    </div>
                  </a>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Architecture Pillars */}
        <section
          id="how-it-works"
          className="mx-auto max-w-6xl px-4 py-14 sm:px-6"
        >
          <div id="security" className="grid gap-8 md:grid-cols-3">
            <div className="space-y-2.5">
              <Smartphone className="h-5 w-5 text-[#1B4332]" aria-hidden="true" />
              <h3 className="font-display text-lg font-medium text-[#141413]">
                Built for Android &amp; Telegram
              </h3>
              <p className="text-sm leading-relaxed text-[#57534E]">
                Fast initial paint, creator-specific Open Graph preview cards for Telegram chats, and immediate above-the-fold tipping with zero distractions.
              </p>
            </div>
            <div className="space-y-2.5">
              <Globe className="h-5 w-5 text-[#1B4332]" aria-hidden="true" />
              <h3 className="font-display text-lg font-medium text-[#141413]">
                Dynamic Multi-Currency
              </h3>
              <p className="text-sm leading-relaxed text-[#57534E]">
                ISO 4217 currency precision with KES, USD, GBP, EUR, and configurable provider capabilities — transparent between fan currency and merchant settlement.
              </p>
            </div>
            <div className="space-y-2.5">
              <ShieldCheck className="h-5 w-5 text-[#1B4332]" aria-hidden="true" />
              <h3 className="font-display text-lg font-medium text-[#141413]">
                Central Settlement &amp; RBAC
              </h3>
              <p className="text-sm leading-relaxed text-[#57534E]">
                Every transaction is verified server-side via Paystack API and HMAC-SHA512 webhooks, attributed per creator for reporting while settled centrally by the owner.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#ECECE6] bg-white py-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 text-xs text-[#78716C] sm:px-6">
          <span>
            {brand.siteName} · {brand.domain} · {brand.contactEmail}
          </span>
          <a
            href="/admin"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/admin');
            }}
            className="font-medium text-[#57534E] hover:text-[#141413]"
          >
            Owner &amp; Staff Console
          </a>
        </div>
      </footer>
    </div>
  );
}
