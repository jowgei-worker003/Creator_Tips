import { useEffect, useState } from 'react';
import { Check, Share2, ExternalLink } from 'lucide-react';
import { fetchPublicCreator } from '../services/api.ts';
import type { PublicCreatorPageData } from '../types/index.ts';
import { ResilientImage } from '../components/ResilientImage.tsx';
import { TippingCheckoutCard } from '../features/tipping/TippingCheckoutCard.tsx';
import { CreatorGallery } from '../features/tipping/CreatorGallery.tsx';

interface CreatorPublicPageProps {
  slug: string;
  onNavigate: (path: string) => void;
}

export function CreatorPublicPage({ slug, onNavigate }: CreatorPublicPageProps) {
  const [data, setData] = useState<PublicCreatorPageData | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setNotFound(false);
    setError(null);

    fetchPublicCreator(slug)
      .then((res) => {
        if (!active) return;
        setData(res);
        document.title = `${res.creator.name} — ${res.creator.preferredWording || 'Send appreciation'} | ${res.brand.siteName}`;
      })
      .catch((err: Error) => {
        if (!active) return;
        if (err.message.toLowerCase().includes('not found')) {
          setNotFound(true);
        } else {
          setError(err.message);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug]);

  const handleShare = async () => {
    const shareUrl = window.location.href;
    if (navigator.share && data) {
      try {
        await navigator.share({
          title: `${data.creator.name} on ${data.brand.siteName}`,
          text: data.creator.shortIntro,
          url: shareUrl,
        });
        return;
      } catch {
        // Fallback to clipboard copy
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FAFAF9]">
        <header className="border-b border-[#ECECE6] bg-white/90">
          <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
            <span className="font-display text-lg font-medium text-[#141413]">Gratilo</span>
          </div>
        </header>
        <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
          <div className="grid gap-8 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-5">
              <div className="h-24 w-full animate-pulse rounded-2xl bg-[#EFEFEA] lg:aspect-[3/4] lg:h-auto" />
            </div>
            <div className="space-y-4 lg:col-span-7">
              <div className="h-[460px] animate-pulse rounded-2xl border border-[#E5E5E0] bg-white" />
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (notFound || !data) {
    return (
      <div className="flex min-h-screen flex-col bg-[#FAFAF9]">
        <header className="border-b border-[#ECECE6] bg-white">
          <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/');
              }}
              className="font-display text-lg font-medium text-[#141413]"
            >
              Gratilo
            </a>
          </div>
        </header>
        <main className="mx-auto flex flex-1 max-w-md flex-col items-center justify-center px-4 text-center">
          <h1 className="font-display text-2xl font-medium text-[#141413]">
            Creator page not found
          </h1>
          <p className="mt-2 text-sm text-[#57534E]">
            {error || 'Double-check the link you received — this creator page may have moved or been archived.'}
          </p>
        </main>
      </div>
    );
  }

  const { creator, images, brand } = data;
  const primaryImage = images[0] || null;
  const galleryImages = images.length > 1 ? images.slice(1) : [];
  const isInactive = creator.status !== 'active';

  const socialEntries = Object.entries(creator.socialLinks || {}).filter(
    ([, url]) => typeof url === 'string' && url.trim().length > 0
  );

  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAF9] text-[#141413]">
      {/* 1. Minimal Brand Navigation — single clean row, no creator directory */}
      <header className="sticky top-0 z-30 border-b border-[#ECECE6] bg-[#FAFAF9]/92 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
          <span className="font-display text-lg font-medium tracking-tight text-[#141413] whitespace-nowrap shrink-0">
            {brand.siteName}
          </span>
          <button
            type="button"
            onClick={handleShare}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-[#57534E] transition-colors hover:bg-[#EFEFEA] hover:text-[#141413] whitespace-nowrap shrink-0"
          >
            {copiedLink ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#1B4332]" aria-hidden="true" />
                <span>Link copied</span>
              </>
            ) : (
              <>
                <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Share</span>
              </>
            )}
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-16 pt-5 sm:px-6 sm:pt-8">
        <div className="grid items-start gap-7 lg:grid-cols-12 lg:gap-10">
          {/* MOBILE: Compact Creator Header FIRST (so Tipping Card sits above the fold!) */}
          <div className="lg:col-span-5 lg:sticky lg:top-20 space-y-6">
            <div className="flex items-center gap-4 lg:flex-col lg:items-start lg:gap-5">
              {/* Primary portrait: compact avatar on mobile, editorial portrait on desktop */}
              <ResilientImage
                src={primaryImage?.url}
                alt={primaryImage?.altText || `${creator.name} portrait`}
                fallbackLabel={creator.name}
                loading="eager"
                className="h-20 w-20 shrink-0 rounded-2xl border border-[#E5E5E0] lg:aspect-[3/4] lg:h-auto lg:w-full"
              />
              <div className="min-w-0 space-y-1.5">
                <h1 className="font-display text-2xl sm:text-3xl font-medium tracking-tight text-[#141413]">
                  {creator.name}
                </h1>
                <p className="text-sm leading-relaxed text-[#57534E]">
                  {creator.shortIntro}
                </p>
              </div>
            </div>

            {/* Desktop Biography placement */}
            <div className="hidden lg:block space-y-5 border-t border-[#E5E5E0] pt-5">
              {creator.bio && (
                <div className="space-y-2">
                  <h2 className="text-xs font-semibold text-[#57534E]">
                    About {creator.name}
                  </h2>
                  <p className="text-sm leading-relaxed text-[#3F3D39]">
                    {creator.bio}
                  </p>
                </div>
              )}

              {socialEntries.length > 0 && (
                <div className="flex flex-wrap items-center gap-4 pt-1 text-xs font-medium text-[#1B4332]">
                  {socialEntries.map(([network, url]) => (
                    <a
                      key={network}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 capitalize hover:underline underline-offset-4"
                    >
                      <span>{network}</span>
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* PRIMARY VISUAL PRIORITY: Appreciation / Tipping Interface */}
          <div className="lg:col-span-7 space-y-10">
            {isInactive ? (
              <div className="rounded-2xl border border-[#E5E5E0] bg-white p-6 sm:p-8 text-center space-y-2">
                <h2 className="font-display text-xl font-medium text-[#141413]">
                  Appreciation paused
                </h2>
                <p className="text-sm text-[#57534E]">
                  {creator.name}&apos;s page is currently inactive and not accepting new tips right now.
                </p>
              </div>
            ) : (
              <TippingCheckoutCard data={data} onNavigate={onNavigate} />
            )}

            {/* Mobile Biography & Social Info (placed AFTER tipping interface per Part 3) */}
            {(creator.bio || socialEntries.length > 0) && (
              <section className="space-y-4 border-t border-[#E5E5E0] pt-7 lg:hidden">
                {creator.bio && (
                  <div className="space-y-2">
                    <h2 className="font-display text-lg font-medium text-[#141413]">
                      About {creator.name}
                    </h2>
                    <p className="text-sm leading-relaxed text-[#44403C]">
                      {creator.bio}
                    </p>
                  </div>
                )}

                {socialEntries.length > 0 && (
                  <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-[#1B4332]">
                    {socialEntries.map(([network, url]) => (
                      <a
                        key={network}
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[36px] items-center gap-1 capitalize hover:underline underline-offset-4"
                      >
                        <span>{network}</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* Creator Photo Gallery (placed further down the page per Part 3) */}
            {galleryImages.length > 0 && (
              <div className="border-t border-[#E5E5E0] pt-7">
                <CreatorGallery creatorName={creator.name} images={galleryImages} />
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Minimal Footer */}
      <footer className="border-t border-[#ECECE6] bg-white py-5">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 text-xs text-[#78716C] sm:px-6">
          <span>
            {brand.siteName} · {brand.domain}
          </span>
          <span>Direct appreciation · Managed centrally</span>
        </div>
      </footer>
    </div>
  );
}
