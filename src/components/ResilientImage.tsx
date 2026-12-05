import { useState } from 'react';
import { User } from 'lucide-react';

interface ResilientImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  fallbackLabel?: string;
  loading?: 'eager' | 'lazy';
}

/**
 * Image component with loading placeholder, no-referrer policy,
 * and graceful fallback when an image fails to load.
 */
export function ResilientImage({
  src,
  alt,
  className = '',
  fallbackLabel,
  loading = 'lazy',
}: ResilientImageProps) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    const initial = (fallbackLabel || alt || 'G').trim().charAt(0).toUpperCase();
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex flex-col items-center justify-center bg-[#EFEFEA] text-[#57534E] ${className}`}
      >
        {fallbackLabel ? (
          <span className="font-display text-2xl font-medium text-[#1B4332]">
            {initial}
          </span>
        ) : (
          <User className="h-6 w-6 opacity-60" aria-hidden="true" />
        )}
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden bg-[#EFEFEA] ${className}`}>
      {!loaded && (
        <div
          aria-hidden="true"
          className="absolute inset-0 animate-pulse bg-[#EAEAE4]"
        />
      )}
      <img
        src={src}
        alt={alt}
        loading={loading}
        referrerPolicy="no-referrer"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
        className={`h-full w-full object-cover transition-opacity duration-200 ${
          loaded ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
}
