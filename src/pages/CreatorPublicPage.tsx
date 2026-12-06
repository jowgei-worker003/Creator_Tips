import { useEffect, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Expand,
  ExternalLink,
  Images,
  Share2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { fetchPublicCreator } from '../services/api.ts';
import type { PublicCreatorPageData } from '../types/index.ts';
import { ResilientImage } from '../components/ResilientImage.tsx';
import { TippingCheckoutCard } from '../features/tipping/TippingCheckoutCard.tsx';
import { CreatorGallery } from '../features/tipping/CreatorGallery.tsx';
import { GratiloBrandMark } from '../components/PaymentBrandIcons.tsx';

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
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setNotFound(false);
    setError(null);
    setActivePhotoIndex(0);
    setLightboxIndex(null);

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
      <div className="editorial-backdrop min-h-screen">
        <header className="border-b border-[#DFD7C8] bg-[#F4EFE6]/85 backdrop-blur-xl">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
            <div className="inline-flex items-center gap-2.5">
              <GratiloBrandMark size="sm" />
              <span className="font-display text-lg font-medium text-[#141413]">Gratilo</span>
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
          <div className="grid gap-8 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-5">
              <div className="h-24 w-full animate-pulse rounded-3xl bg-[#E8E1D4] lg:aspect-[3/4] lg:h-auto" />
            </div>
            <div className="space-y-4 lg:col-span-7">
              <div className="h-[500px] animate-pulse rounded-3xl border border-[#DFD7C8] bg-[#FFFEFC]" />
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (notFound || !data) {
    return (
      <div className="editorial-backdrop flex min-h-screen flex-col">
        <header className="border-b border-[#DFD7C8] bg-[#F4EFE6]/85 backdrop-blur-xl">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/');
              }}
              className="inline-flex items-center gap-2.5 font-display text-lg font-medium text-[#141413]"
            >
              <GratiloBrandMark size="sm" />
              <span>Gratilo</span>
            </a>
          </div>
        </header>
        <main className="mx-auto flex flex-1 max-w-md flex-col items-center justify-center px-4 text-center">
          <h1 className="font-display text-2xl font-medium text-[#141413]">
            Creator page not found
          </h1>
          <p className="mt-2 text-sm text-[#57534E]">
            {error ||
              'Double-check the link you received — this creator page may have moved or been archived.'}
          </p>
        </main>
      </div>
    );
  }

  const { creator, images, brand } = data;
  const safeActiveIdx =
    images.length > 0 ? Math.max(0, Math.min(images.length - 1, activePhotoIndex)) : 0;
  const activeImage = images[safeActiveIdx] || null;
  const galleryImages = images.length > 1 ? images.slice(1) : [];
  const isInactive = creator.status !== 'active';

  const socialEntries = Object.entries(creator.socialLinks || {}).filter(
    ([, url]) => typeof url === 'string' && url.trim().length > 0
  );

  const cyclePhoto = (delta: number) => {
    if (images.length <= 1) return;
    setActivePhotoIndex((prev) => (prev + delta + images.length) % images.length);
  };

  const lightboxImage =
    lightboxIndex !== null && images[lightboxIndex] ? images[lightboxIndex] : null;

  return (
    <div className="editorial-backdrop flex min-h-screen flex-col text-[#141413]">
      {/* 1. Minimal Brand Navigation — single clean row, no creator directory */}
      <header className="sticky top-0 z-30 border-b border-[#DFD7C8]/85 bg-[#F4EFE6]/85 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="inline-flex items-center gap-2.5 font-display text-lg font-medium tracking-tight text-[#141413] whitespace-nowrap shrink-0"
          >
            <GratiloBrandMark size="sm" />
            <span>{brand.siteName}</span>
          </a>
          <div className="flex items-center gap-2.5">
            <a
              href="/policy"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/policy');
              }}
              className="hidden sm:inline-flex items-center rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#57534E] transition-colors hover:bg-[#EAE3D5] hover:text-[#141413]"
            >
              Contribution Policy
            </a>
            <button
              type="button"
              onClick={handleShare}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#D8CEBC] bg-[#FFFEFC] px-3.5 text-xs font-medium text-[#141413] shadow-2xs transition-colors hover:bg-[#EFE9DE] whitespace-nowrap shrink-0"
            >
              {copiedLink ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#1B4332]" aria-hidden="true" />
                  <span>Link copied</span>
                </>
              ) : (
                <>
                  <Share2 className="h-3.5 w-3.5 text-[#57534E]" aria-hidden="true" />
                  <span>Share page</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-16 pt-5 sm:px-6 sm:pt-9">
        <div className="grid items-start gap-7 lg:grid-cols-12 lg:gap-10">
          {/* LEFT SHOWCASE: Sticky Portrait + Instant Photo Switcher + Bio */}
          <div className="lg:col-span-5 lg:sticky lg:top-24 space-y-4">
            {/* Mobile Compact Header + Mini Photo Strip (keeps checkout above the fold) */}
            <div className="rounded-3xl border border-[#DED6C8] bg-[#FAF7F1] p-4 shadow-xs lg:hidden space-y-3.5">
              <div className="flex items-center gap-3.5">
                <button
                  type="button"
                  onClick={() => {
                    if (images.length > 0) setLightboxIndex(safeActiveIdx);
                  }}
                  aria-label={`View ${creator.name} portrait`}
                  className="relative shrink-0 overflow-hidden rounded-2xl border border-[#D8CEBC]"
                >
                  <ResilientImage
                    src={activeImage?.url}
                    alt={activeImage?.altText || `${creator.name} portrait`}
                    fallbackLabel={creator.name}
                    loading="eager"
                    className="h-20 w-20"
                  />
                </button>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <h1 className="font-display text-2xl font-medium tracking-tight text-[#141413] truncate">
                      {creator.name}
                    </h1>
                    <ShieldCheck
                      className="h-4 w-4 shrink-0 text-[#1B4332]"
                      aria-label="Verified creator"
                    />
                  </div>
                  <p className="text-xs sm:text-sm leading-relaxed text-[#57534E] line-clamp-2">
                    {creator.shortIntro}
                  </p>
                </div>
              </div>

              {images.length > 1 && (
                <div className="flex items-center gap-2 border-t border-[#E6DFD2] pt-3">
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#57534E] shrink-0 pr-1">
                    <Images className="h-3.5 w-3.5 text-[#1B4332]" aria-hidden="true" />
                    {images.length}
                  </span>
                  <div className="no-scrollbar flex flex-1 items-center gap-2 overflow-x-auto">
                    {images.map((img, idx) => {
                      const selected = idx === safeActiveIdx;
                      return (
                        <button
                          key={img.id}
                          type="button"
                          onClick={() => {
                            setActivePhotoIndex(idx);
                            setLightboxIndex(idx);
                          }}
                          aria-label={`Open photo ${idx + 1} of ${images.length}`}
                          className={`relative h-11 w-11 shrink-0 overflow-hidden rounded-xl border transition-all ${
                            selected
                              ? 'border-[#1B4332] ring-2 ring-[#1B4332]/25'
                              : 'border-[#D8CEBC] opacity-80 hover:opacity-100'
                          }`}
                        >
                          <ResilientImage
                            src={img.url}
                            alt={img.altText || `${creator.name} thumbnail ${idx + 1}`}
                            fallbackLabel={creator.name}
                            className="h-full w-full"
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Desktop Luxury Portrait Showcase Card */}
            <div className="hidden lg:block overflow-hidden rounded-3xl border border-[#DDD4C4] bg-[#FFFEFC] shadow-[0_24px_60px_-28px_rgba(20,30,24,0.2)]">
              <div className="relative aspect-[3/4] w-full bg-[#EAE3D5]">
                <ResilientImage
                  src={activeImage?.url}
                  alt={activeImage?.altText || `${creator.name} portrait`}
                  fallbackLabel={creator.name}
                  loading="eager"
                  className="h-full w-full"
                />

                {/* Top Floating Pill + Expand */}
                <div className="absolute inset-x-3.5 top-3.5 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-black/45 px-3 py-1 text-[11px] font-medium text-white backdrop-blur-md">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#D8B878]" aria-hidden="true" />
                    <span>Verified Creator</span>
                  </span>

                  {images.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setLightboxIndex(safeActiveIdx)}
                      aria-label="Open full-screen photo gallery"
                      className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-black/45 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-md transition-colors hover:bg-black/65"
                    >
                      <span className="font-mono-tabular">
                        {safeActiveIdx + 1}/{images.length}
                      </span>
                      <Expand className="h-3 w-3" aria-hidden="true" />
                    </button>
                  )}
                </div>

                {/* Prev / Next Arrows on Portrait */}
                {images.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() => cyclePhoto(-1)}
                      aria-label="Previous creator photo"
                      className="absolute left-3 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full border border-white/25 bg-black/40 text-white backdrop-blur-md transition-all hover:bg-black/65"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => cyclePhoto(1)}
                      aria-label="Next creator photo"
                      className="absolute right-3 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full border border-white/25 bg-black/40 text-white backdrop-blur-md transition-all hover:bg-black/65"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </>
                )}

                {/* Bottom Gradient Identity Overlay */}
                <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0D1E15]/85 via-[#0D1E15]/35 to-transparent px-5 pb-5 pt-16 text-white">
                  <h1 className="font-display text-3xl font-medium tracking-tight text-white">
                    {creator.name}
                  </h1>
                  <p className="mt-1 text-xs leading-relaxed text-[#E6E2D8]">
                    {creator.shortIntro}
                  </p>
                </div>
              </div>

              {/* Immediately Visible Thumbnail Switcher Right Inside Sticky Card */}
              {images.length > 1 && (
                <div
                  aria-label="Creator photo switcher"
                  className="border-t border-[#ECE6DA] bg-[#FAF7F1] px-4 py-3"
                >
                  <div className="grid grid-cols-5 gap-2">
                    {images.map((img, idx) => {
                      const active = idx === safeActiveIdx;
                      return (
                        <button
                          key={img.id}
                          type="button"
                          onClick={() => setActivePhotoIndex(idx)}
                          onDoubleClick={() => setLightboxIndex(idx)}
                          aria-label={`Show ${creator.name} photo ${idx + 1}`}
                          aria-pressed={active}
                          className={`group relative aspect-square overflow-hidden rounded-xl border transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332] ${
                            active
                              ? 'border-[#1B4332] ring-2 ring-[#1B4332]/30 shadow-xs'
                              : 'border-[#DFD7C8] opacity-75 hover:opacity-100'
                          }`}
                        >
                          <ResilientImage
                            src={img.url}
                            alt={img.altText || `${creator.name} photo ${idx + 1}`}
                            fallbackLabel={creator.name}
                            className="h-full w-full transition-transform duration-200 group-hover:scale-105"
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Bio & Social Links inside Showcase Card */}
              {(creator.bio || socialEntries.length > 0) && (
                <div className="space-y-4 border-t border-[#ECE6DA] bg-[#FFFEFC] p-5">
                  {creator.bio && (
                    <div className="space-y-1.5">
                      <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#6D665C]">
                        About {creator.name}
                      </h2>
                      <p className="text-sm leading-relaxed text-[#3D3A34]">
                        {creator.bio}
                      </p>
                    </div>
                  )}

                  {socialEntries.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {socialEntries.map(([network, url]) => (
                        <a
                          key={network}
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-full border border-[#D8CEBC] bg-[#FAF7F1] px-3 py-1 text-xs font-medium capitalize text-[#1B4332] transition-colors hover:bg-[#EBF3EE]"
                        >
                          <span>{network}</span>
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* RIGHT SCROLLING COLUMN: Appreciation Checkout + Bio (mobile) + Moments Gallery */}
          <div className="lg:col-span-7 space-y-8">
            {isInactive ? (
              <div className="rounded-3xl border border-[#DDD4C4] bg-[#FFFEFC] p-6 sm:p-8 text-center shadow-sm space-y-2">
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

            {/* Mobile Biography & Social Info */}
            {(creator.bio || socialEntries.length > 0) && (
              <section className="rounded-3xl border border-[#DFD7C8] bg-[#FFFEFC] p-5 shadow-2xs space-y-4 lg:hidden">
                {creator.bio && (
                  <div className="space-y-1.5">
                    <h2 className="font-display text-lg font-medium text-[#141413]">
                      About {creator.name}
                    </h2>
                    <p className="text-sm leading-relaxed text-[#44403C]">
                      {creator.bio}
                    </p>
                  </div>
                )}

                {socialEntries.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    {socialEntries.map(([network, url]) => (
                      <a
                        key={network}
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-[#D8CEBC] bg-[#FAF7F1] px-3 text-xs font-medium capitalize text-[#1B4332] hover:bg-[#EBF3EE]"
                      >
                        <span>{network}</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* Moments Gallery Section */}
            {galleryImages.length > 0 && (
              <div className="rounded-3xl border border-[#DFD7C8] bg-[#FFFEFC] p-5 sm:p-6 shadow-2xs">
                <CreatorGallery creatorName={creator.name} images={galleryImages} />
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Minimal Footer */}
      <footer className="border-t border-[#DFD7C8] bg-[#FAF7F1] py-5">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 text-xs text-[#6B655D] sm:px-6">
          <span>
            {brand.siteName} · {brand.domain}
          </span>
          <div className="flex items-center gap-4">
            <a
              href="/policy"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/policy');
              }}
              className="hover:text-[#141413] underline underline-offset-2"
            >
              Contribution &amp; Refund Policy
            </a>
            <span>Direct appreciation · Managed centrally</span>
          </div>
        </div>
      </footer>

      {/* Interactive Lightbox with Prev / Next */}
      {lightboxImage && lightboxIndex !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Photograph ${lightboxIndex + 1} of ${creator.name}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
          onClick={() => setLightboxIndex(null)}
        >
          <div
            className="relative max-h-[88vh] w-full max-w-2xl overflow-hidden rounded-3xl border border-white/15 bg-[#121614]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="absolute inset-x-4 top-3 z-10 flex items-center justify-between">
              <span className="rounded-full bg-black/60 px-3 py-1 font-mono-tabular text-xs text-white backdrop-blur-md">
                {lightboxIndex + 1} / {images.length}
              </span>
              <button
                type="button"
                onClick={() => setLightboxIndex(null)}
                aria-label="Close photograph preview"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white transition-colors hover:bg-black/80"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {images.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setLightboxIndex((lightboxIndex - 1 + images.length) % images.length)
                  }
                  aria-label="Previous photograph"
                  className="absolute left-3 top-1/2 z-10 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/85"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxIndex((lightboxIndex + 1) % images.length)}
                  aria-label="Next photograph"
                  className="absolute right-3 top-1/2 z-10 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/85"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              </>
            )}

            <img
              src={lightboxImage.url}
              alt={lightboxImage.altText || creator.name}
              referrerPolicy="no-referrer"
              className="max-h-[85vh] w-full object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
