import { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { CreatorImageDTO } from '../../types/index.ts';
import { ResilientImage } from '../../components/ResilientImage.tsx';

interface CreatorGalleryProps {
  creatorName: string;
  images: CreatorImageDTO[];
}

export function CreatorGallery({ creatorName, images }: CreatorGalleryProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [lightboxImage, setLightboxImage] = useState<CreatorImageDTO | null>(null);

  if (images.length === 0) return null;

  const scrollToIndex = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(images.length - 1, nextIdx));
    setActiveIndex(clamped);
    const el = scrollerRef.current;
    if (!el) return;
    const child = el.children[clamped] as HTMLElement | undefined;
    if (child) {
      child.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' });
    }
  };

  const handleScroll = () => {
    const el = scrollerRef.current;
    if (!el || el.clientWidth === 0) return;
    const itemWidth = el.scrollWidth / images.length;
    if (itemWidth > 0) {
      const idx = Math.round(el.scrollLeft / itemWidth);
      setActiveIndex(Math.max(0, Math.min(images.length - 1, idx)));
    }
  };

  return (
    <section aria-label={`${creatorName} photo gallery`} className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-display text-lg font-medium text-[#141413]">
            Moments
          </h2>
          <p className="text-xs text-[#57534E]">
            {images.length} {images.length === 1 ? 'photograph' : 'photographs'} · {creatorName}
          </p>
        </div>
        {images.length > 1 && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => scrollToIndex(activeIndex - 1)}
              disabled={activeIndex === 0}
              aria-label="Previous photograph"
              className="flex h-10 w-10 items-center justify-center rounded-full border border-[#E5E5E0] bg-white text-[#141413] transition-colors hover:bg-[#F4F4F2] disabled:opacity-35"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollToIndex(activeIndex + 1)}
              disabled={activeIndex === images.length - 1}
              aria-label="Next photograph"
              className="flex h-10 w-10 items-center justify-center rounded-full border border-[#E5E5E0] bg-white text-[#141413] transition-colors hover:bg-[#F4F4F2] disabled:opacity-35"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      <div
        ref={scrollerRef}
        onScroll={handleScroll}
        className="no-scrollbar flex snap-x snap-mandatory gap-4 overflow-x-auto pb-1"
      >
        {images.map((img, idx) => (
          <button
            key={img.id}
            type="button"
            onClick={() => setLightboxImage(img)}
            aria-label={`View photograph ${idx + 1} of ${creatorName}`}
            className={`group relative shrink-0 snap-start overflow-hidden rounded-2xl border border-[#E5E5E0] bg-[#EFEFEA] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332] ${
              images.length === 1 ? 'w-full sm:w-4/5' : 'w-[82%] sm:w-[62%]'
            }`}
          >
            <ResilientImage
              src={img.url}
              alt={img.altText || `${creatorName} gallery photo ${idx + 1}`}
              fallbackLabel={creatorName}
              loading="lazy"
              className="aspect-[4/3] w-full transition-transform duration-200 group-hover:scale-[1.02]"
            />
          </button>
        ))}
      </div>

      {images.length > 1 && (
        <div className="flex items-center justify-center gap-2 pt-1" role="tablist" aria-label="Gallery slides">
          {images.map((img, idx) => (
            <button
              key={img.id}
              type="button"
              role="tab"
              aria-selected={activeIndex === idx}
              aria-label={`Go to photograph ${idx + 1}`}
              onClick={() => scrollToIndex(idx)}
              className={`h-1.5 rounded-full transition-all duration-200 ${
                activeIndex === idx
                  ? 'w-6 bg-[#1B4332]'
                  : 'w-1.5 bg-[#D6D3CD] hover:bg-[#A8A29E]'
              }`}
            />
          ))}
        </div>
      )}

      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Photograph of ${creatorName}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="relative max-h-[85vh] w-full max-w-2xl overflow-hidden rounded-2xl bg-[#141413]"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              aria-label="Close photograph preview"
              className="absolute right-3 top-3 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white transition-colors hover:bg-black/80"
            >
              <X className="h-5 w-5" />
            </button>
            <img
              src={lightboxImage.url}
              alt={lightboxImage.altText || creatorName}
              referrerPolicy="no-referrer"
              className="max-h-[82vh] w-full object-contain"
            />
          </div>
        </div>
      )}
    </section>
  );
}
