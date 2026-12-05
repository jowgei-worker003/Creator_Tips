import { useEffect, useId, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Info,
  QrCode,
  ShieldCheck,
} from 'lucide-react';
import type { ResolvedPayPalHostedConfig } from '../../utils/paymentRecovery.ts';
import { formatMajorAmount } from '../../utils/currency.ts';

declare global {
  interface Window {
    paypal?: {
      HostedButtons?: (config: { hostedButtonId: string }) => {
        render: (selector: string) => Promise<void> | void;
      };
    };
  }
}

interface PayPalHostedCheckoutPanelProps {
  creatorName: string;
  hostedConfig: ResolvedPayPalHostedConfig;
  selectedAmountMajor: number;
  selectedCurrencyCode: string;
  submittingIntent: boolean;
  acknowledgementAccepted: boolean;
  trackedReference: string | null;
  onCreateTrackedIntent: () => Promise<void>;
  onSwitchToCustomPayPal?: () => void;
  onSwitchToPaystack?: () => void;
  onCheckStatus?: (reference: string) => void;
}

const loadedSdkPromises = new Map<string, Promise<void>>();

function loadPayPalHostedButtonsSdk(clientId: string, currency: string): Promise<void> {
  const sdkKey = `${clientId}::${currency}`;
  const existing = loadedSdkPromises.get(sdkKey);
  if (existing && window.paypal?.HostedButtons) {
    return existing;
  }

  const promise = new Promise<void>((resolve, reject) => {
    const existingScript = document.querySelector<HTMLScriptElement>(
      `script[data-gratilo-paypal-hosted-sdk="${sdkKey}"]`
    );
    if (existingScript && window.paypal?.HostedButtons) {
      resolve();
      return;
    }

    // Remove any previously injected hosted-buttons script for a different clientId/currency
    document
      .querySelectorAll('script[data-gratilo-paypal-hosted-sdk]')
      .forEach((node) => {
        if (node.getAttribute('data-gratilo-paypal-hosted-sdk') !== sdkKey) {
          node.remove();
        }
      });

    const script = document.createElement('script');
    script.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(
      clientId
    )}&components=hosted-buttons&disable-funding=venmo&currency=${encodeURIComponent(
      currency
    )}`;
    script.async = true;
    script.dataset.gratiloPaypalHostedSdk = sdkKey;
    script.onload = () => {
      if (window.paypal?.HostedButtons) {
        resolve();
      } else {
        reject(new Error('PayPal Hosted Buttons SDK loaded without HostedButtons component.'));
      }
    };
    script.onerror = () => {
      loadedSdkPromises.delete(sdkKey);
      reject(new Error('Unable to load PayPal Hosted Buttons right now.'));
    };
    document.head.appendChild(script);
  });

  loadedSdkPromises.set(sdkKey, promise);
  return promise;
}

export function PayPalHostedCheckoutPanel({
  creatorName,
  hostedConfig,
  selectedAmountMajor,
  selectedCurrencyCode,
  submittingIntent,
  acknowledgementAccepted,
  trackedReference,
  onCreateTrackedIntent,
  onSwitchToCustomPayPal,
  onSwitchToPaystack,
  onCheckStatus,
}: PayPalHostedCheckoutPanelProps) {
  const uniqueSuffix = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const containerId = `paypal-container-${hostedConfig.hostedButtonId}`;
  const fallbackContainerId = `paypal-container-${hostedConfig.hostedButtonId}-${uniqueSuffix}`;
  const [sdkState, setSdkState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [sdkError, setSdkError] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [copiedRef, setCopiedRef] = useState(false);

  // Use the official PayPal container id `#paypal-container-<buttonId>` when unique on page
  const activeContainerId =
    typeof document !== 'undefined' &&
    document.querySelectorAll(`#${containerId}`).length > 1
      ? fallbackContainerId
      : containerId;

  useEffect(() => {
    let cancelled = false;
    setSdkState('loading');
    setSdkError(null);

    // Defer by one macrotask so React StrictMode's immediate dev remount cancels
    // before PayPal's HostedButtons SDK starts mutating #spb-container inside the target div.
    const startTimer = window.setTimeout(() => {
      if (cancelled) return;

      loadPayPalHostedButtonsSdk(hostedConfig.sdkClientId, hostedConfig.currencyCode)
        .then(async () => {
          if (cancelled) return;
          const target = document.getElementById(activeContainerId);
          if (!target || !window.paypal?.HostedButtons) {
            throw new Error('PayPal Hosted Button container is unavailable.');
          }
          if (target.childElementCount > 0) {
            target.innerHTML = '';
          }
          await window.paypal
            .HostedButtons({
              hostedButtonId: hostedConfig.hostedButtonId,
            })
            .render(`#${activeContainerId}`);
          if (!cancelled) {
            const hasProviderError = Boolean(
              target.querySelector('[data-testid="form-fields-error"]')
            );
            if (hasProviderError) {
              target.innerHTML = '';
              setSdkState('error');
              setSdkError(
                'PayPal’s inline button preview is temporarily unavailable for this link. Use the direct PayPal button below, or choose PayPal (Custom Amount) or Paystack above.'
              );
            } else {
              setSdkState('ready');
            }
          }
        })
        .catch(() => {
          if (!cancelled) {
            const target = document.getElementById(activeContainerId);
            if (target?.querySelector('[data-testid="form-fields-error"]')) {
              target.innerHTML = '';
            }
            setSdkState('error');
            setSdkError(
              'PayPal’s inline button preview is temporarily unavailable for this link. Use the direct PayPal button below, or choose PayPal (Custom Amount) or Paystack above.'
            );
          }
        });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(startTimer);
    };
  }, [
    activeContainerId,
    hostedConfig.hostedButtonId,
    hostedConfig.sdkClientId,
    hostedConfig.currencyCode,
  ]);

  const handleCopyRef = async (ref: string) => {
    try {
      await navigator.clipboard.writeText(ref);
      setCopiedRef(true);
      setTimeout(() => setCopiedRef(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const isFixedPricing = hostedConfig.pricingMode === 'fixed';
  const hasSelectedCustomMismatch =
    isFixedPricing &&
    Number.isFinite(selectedAmountMajor) &&
    selectedAmountMajor > 0 &&
    (selectedCurrencyCode !== hostedConfig.currencyCode ||
      (hostedConfig.fixedAmountMajor != null &&
        Math.abs(selectedAmountMajor - hostedConfig.fixedAmountMajor) > 0.005));

  return (
    <div
      data-testid="paypal-hosted-panel"
      className="space-y-4 rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] p-4 sm:p-5"
    >
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#141413]">
            PayPal Hosted Checkout ({hostedConfig.currencyCode})
          </h3>
          <span className="font-mono-tabular text-[11px] font-medium text-[#57534E]">
            {isFixedPricing ? 'Fixed PayPal price' : 'Enter amount on PayPal'}
          </span>
        </div>
        <p className="text-xs leading-relaxed text-[#57534E]">
          {isFixedPricing
            ? `Pay directly via PayPal’s hosted checkout page in ${hostedConfig.currencyCode}${
                hostedConfig.fixedAmountMajor
                  ? ` (${formatMajorAmount(hostedConfig.fixedAmountMajor, hostedConfig.currencyCode)})`
                  : ''
              }. The final price is shown and controlled on PayPal before you confirm.`
            : `Pay directly via PayPal’s hosted checkout page in ${hostedConfig.currencyCode}. You can confirm or enter your appreciation amount directly on PayPal.`}
        </p>
      </div>

      {/* Honest pricing-mode disclosure when fixed-price button differs from selected custom amount */}
      {isFixedPricing && (
        <div
          data-testid="hosted-pricing-disclosure"
          className="flex items-start gap-2.5 rounded-xl border border-[#D6D3CD] bg-white px-3.5 py-3 text-xs text-[#44403C]"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#1B4332]" aria-hidden="true" />
          <div className="space-y-1.5">
            <p className="leading-relaxed">
              {hasSelectedCustomMismatch
                ? `This PayPal Hosted button uses a preset ${hostedConfig.currencyCode} price on PayPal rather than the custom amount selected above.`
                : `This PayPal Hosted button uses its configured ${hostedConfig.currencyCode} price on PayPal.`}
            </p>
            {(onSwitchToCustomPayPal || onSwitchToPaystack) && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5">
                {onSwitchToCustomPayPal && (
                  <button
                    type="button"
                    onClick={onSwitchToCustomPayPal}
                    className="font-semibold text-[#1B4332] underline underline-offset-2 hover:text-[#143326]"
                  >
                    Use custom-amount PayPal instead
                  </button>
                )}
                {onSwitchToPaystack && (
                  <button
                    type="button"
                    onClick={onSwitchToPaystack}
                    className="font-semibold text-[#1B4332] underline underline-offset-2 hover:text-[#143326]"
                  >
                    Pay with Card / M-Pesa (Paystack)
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Official PayPal Hosted Button Embed Container */}
      <div className="relative rounded-xl border border-[#E5E5E0] bg-white p-3.5 sm:p-4 space-y-2.5">
        {!acknowledgementAccepted && (
          <div className="rounded-lg border border-[#D97706]/30 bg-[#FFFBEB] px-3 py-2 text-xs font-medium text-[#92400E]">
            Please check the contribution acknowledgement box above to unlock PayPal Hosted Checkout.
          </div>
        )}
        <div className={!acknowledgementAccepted ? 'pointer-events-none opacity-45 select-none' : ''}>
        {sdkState === 'loading' && (
          <div className="flex min-h-[52px] items-center justify-center rounded-lg bg-[#FAFAF9] px-3 text-xs text-[#57534E]">
            Loading official PayPal Hosted Checkout button...
          </div>
        )}

        <div
          id={activeContainerId}
          data-hosted-button-id={hostedConfig.hostedButtonId}
          className={sdkState === 'error' ? '' : 'min-h-[44px]'}
        />

        {sdkState === 'error' && sdkError && (
          <p className="text-xs leading-relaxed text-[#57534E]">{sdkError}</p>
        )}

        {/* Direct Hosted Payment Link Fallback (always retained) */}
        <div className="flex flex-col gap-2 pt-1 sm:flex-row">
          <a
            href={hostedConfig.hostedPaymentUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="paypal-hosted-direct-link"
            className={`inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl px-4 text-xs sm:text-sm font-semibold transition-colors ${
              sdkState === 'error'
                ? 'bg-[#1B4332] text-white hover:bg-[#143326]'
                : 'border border-[#1B4332] bg-white text-[#1B4332] hover:bg-[#1B4332]/6'
            }`}
          >
            <span>Open PayPal Hosted Payment Page</span>
            <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </a>

          {hostedConfig.qrCodeImageUrl && (
            <button
              type="button"
              disabled={!acknowledgementAccepted}
              onClick={() => setShowQr((v) => !v)}
              aria-expanded={showQr}
              data-testid="paypal-hosted-qr-toggle"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] px-4 text-xs sm:text-sm font-medium text-[#141413] hover:bg-[#F0EFEA] disabled:opacity-50"
            >
              <QrCode className="h-4 w-4 text-[#1B4332]" aria-hidden="true" />
              <span>{showQr ? 'Hide QR Code' : 'Pay via QR Code'}</span>
            </button>
          )}
        </div>
        </div>
      </div>

      {/* Optional Scannable PayPal QR Code Panel */}
      {hostedConfig.qrCodeImageUrl && showQr && (
        <div
          data-testid="paypal-hosted-qr-panel"
          className="rounded-xl border border-[#E5E5E0] bg-white p-4 text-center space-y-3"
        >
          <p className="text-xs font-semibold text-[#141413]">
            Scan with another phone to open PayPal Hosted Checkout
          </p>
          <img
            src={hostedConfig.qrCodeImageUrl}
            alt={`PayPal Hosted Checkout QR code for ${creatorName}`}
            className="mx-auto h-48 w-48 rounded-xl border border-[#E5E5E0] bg-white object-contain p-2"
          />
          <p className="text-[11px] leading-relaxed text-[#57534E]">
            Prefer tapping directly? Use the &ldquo;Open PayPal Hosted Payment Page&rdquo; button above. Scanning or opening the link does not confirm payment until PayPal completes verification.
          </p>
        </div>
      )}

      {/* Optional Tracked Reference Recording (Never Marks Payment Succeeded) */}
      <div className="rounded-xl border border-[#ECECE6] bg-white p-3.5 space-y-2.5">
        {trackedReference ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#141413]">
                Tracked reference for {creatorName}
              </span>
              <div className="flex items-center gap-1.5">
                <code className="rounded-md bg-[#FAFAF9] px-2 py-1 font-mono-tabular text-xs font-semibold text-[#141413]">
                  {trackedReference}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyRef(trackedReference)}
                  className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-[#E5E5E0] px-2 text-[11px] font-medium text-[#57534E] hover:bg-[#F4F4F2]"
                >
                  {copiedRef ? (
                    <>
                      <Check className="h-3 w-3 text-[#1B4332]" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      Copy
                    </>
                  )}
                </button>
              </div>
            </div>
            <p className="text-[11px] leading-relaxed text-[#57534E]">
              If PayPal offers a note or reference field during checkout, paste this code to link your appreciation to {creatorName}. Status updates automatically after PayPal confirms the payment.
            </p>
            {onCheckStatus && (
              <button
                type="button"
                onClick={() => onCheckStatus(trackedReference)}
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] px-3.5 text-xs font-semibold text-[#141413] hover:bg-[#F0EFEA]"
              >
                Check verification status
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[11px] leading-relaxed text-[#57534E]">
              Want a receipt reference before paying on PayPal? Save your note and generate a tracked reference first.
            </p>
            <button
              type="button"
              disabled={submittingIntent || !acknowledgementAccepted}
              onClick={() => void onCreateTrackedIntent()}
              data-testid="paypal-hosted-track-btn"
              className="inline-flex min-h-[38px] shrink-0 items-center justify-center rounded-lg bg-[#1B4332] px-3.5 text-xs font-semibold text-white hover:bg-[#143326] disabled:cursor-not-allowed disabled:opacity-55"
            >
              {submittingIntent ? 'Creating reference...' : 'Save note & get reference'}
            </button>
          </div>
        )}
      </div>

      <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-[#78716C]">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1B4332]" aria-hidden="true" />
        <span>
          Opening PayPal or scanning a QR code does not mark a payment as completed. Payments are only confirmed after independent PayPal verification.
        </span>
      </p>
    </div>
  );
}
