export function GratiloBrandMark({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const dim = size === 'sm' ? 'h-8 w-8 rounded-lg' : 'h-9 w-9 rounded-xl';
  return (
    <span
      className={`inline-flex ${dim} shrink-0 items-center justify-center overflow-hidden border border-[#C8A86B]/45 bg-[#1B4332] shadow-xs`}
    >
      <img
        src="/gratilo-mark.jpg"
        alt="Gratilo emblem"
        className="h-full w-full object-cover"
      />
    </span>
  );
}

/**
 * Recognizable PayPal double-P emblem so supporters immediately recognize PayPal
 * whether active or temporarily paused.
 */
export function PayPalLogoIcon({ className = 'h-6 w-6' }: { className?: string }) {
  return (
    <span
      className={`inline-flex items-center justify-center rounded-lg bg-[#EEF4FF] px-1.5 py-1 border border-[#003087]/15 shrink-0 ${className}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none">
        <path
          d="M7.8 20.5H4.9a.7.7 0 0 1-.69-.81l2.24-14.2A1 1 0 0 1 7.44 4.6h5.52c2.85 0 4.65 1.38 4.2 4.18-.44 2.74-2.36 4.12-5.16 4.12H9.65l-.88 5.6a.7.7 0 0 1-.69.6Z"
          fill="#003087"
        />
        <path
          d="M19.1 8.8c-.48 3-2.66 4.65-5.76 4.65h-1.88l-.92 5.83a.65.65 0 0 1-.64.55H7.65a.55.55 0 0 1-.54-.64l.42-2.65h1.9a.7.7 0 0 0 .69-.59l.63-4h1.95c2.95 0 4.95-1.5 5.42-4.4.07-.42.1-.8.08-1.15.6.5 1 1.32.9 2.4Z"
          fill="#0079C1"
        />
      </svg>
    </span>
  );
}

/**
 * International Card & Bank payments emblem (dark botanical emerald & champagne card badge).
 */
export function CardBankIcon({ className = 'h-6 w-6' }: { className?: string }) {
  return (
    <span
      className={`inline-flex items-center justify-center rounded-lg bg-[#EBF3EE] px-1.5 py-1 border border-[#1B4332]/15 shrink-0 ${className}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none">
        <rect x="2.5" y="5.5" width="19" height="13" rx="2.5" stroke="#1B4332" strokeWidth="1.75" />
        <path d="M2.5 9.5h19" stroke="#1B4332" strokeWidth="1.75" />
        <circle cx="15.5" cy="14" r="1.6" fill="#C6A463" />
        <circle cx="17.8" cy="14" r="1.6" fill="#1B4332" fillOpacity="0.82" />
        <rect x="5.5" y="13" width="4.5" height="1.8" rx="0.7" fill="#1B4332" fillOpacity="0.65" />
      </svg>
    </span>
  );
}
