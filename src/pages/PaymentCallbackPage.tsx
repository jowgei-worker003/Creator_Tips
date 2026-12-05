import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import {
  cancelPendingPayment,
  verifyPaymentByReference,
  type VerifiedPaymentDTO,
} from '../services/api.ts';
import { formatMinorAmount } from '../utils/currency.ts';
import {
  evaluatePaymentRecoveryAction,
  getProviderDisplayLabel,
} from '../utils/paymentRecovery.ts';

interface PaymentCallbackPageProps {
  onNavigate: (path: string) => void;
}

export function PaymentCallbackPage({ onNavigate }: PaymentCallbackPageProps) {
  const params = new URLSearchParams(window.location.search);
  const reference = params.get('reference') || params.get('trxref') || '';
  const isCancelledReturn = params.get('cancelled') === '1';
  const urlCancelToken = params.get('cancelToken') || '';

  const [tx, setTx] = useState<VerifiedPaymentDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [acting, setActing] = useState(false);

  const loadStatus = useCallback(async () => {
    if (!reference) {
      setError('No transaction reference was provided in the callback URL.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      if (isCancelledReturn) {
        const storedToken =
          urlCancelToken ||
          sessionStorage.getItem(`gratilo_cancel_token_${reference}`) ||
          '';
        if (storedToken) {
          await cancelPendingPayment(reference, storedToken).catch(() => undefined);
        }
      }
      const result = await verifyPaymentByReference(reference);
      setTx(result);
    } catch (err) {
      setError((err as Error).message || 'Could not verify transaction.');
    } finally {
      setLoading(false);
    }
  }, [reference, isCancelledReturn]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleCancel = async () => {
    if (!tx) return;
    setActing(true);
    try {
      const storedToken =
        urlCancelToken ||
        sessionStorage.getItem(`gratilo_cancel_token_${tx.reference}`) ||
        '';
      await cancelPendingPayment(tx.reference, storedToken);
      await loadStatus();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setActing(false);
    }
  };

  const providerLabel = tx ? getProviderDisplayLabel(tx.providerCode) : 'Payment provider';
  const recoveryDecision = tx
    ? evaluatePaymentRecoveryAction({
        failedProvider: tx.providerCode as 'paystack' | 'paypal' | 'paypal_hosted',
        transactionStatus: tx.status,
        availableProviders: ['paypal', 'paystack', 'paypal_hosted'],
      })
    : null;

  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAF9] text-[#141413]">
      <header className="border-b border-[#ECECE6] bg-white">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4 sm:px-6">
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
          <span className="text-xs text-[#57534E]">Payment verification</span>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-4 py-10 sm:px-6">
        <div className="rounded-2xl border border-[#E5E5E0] bg-white p-6 sm:p-8 space-y-6">
          {loading ? (
            <div className="space-y-3 py-6 text-center">
              <RefreshCw className="mx-auto h-6 w-6 animate-spin text-[#1B4332]" />
              <p className="text-sm font-medium text-[#141413]">
                Verifying payment directly with server...
              </p>
              <p className="text-xs text-[#57534E]">
                Transactions are only confirmed after trusted server-side verification.
              </p>
            </div>
          ) : error || !tx ? (
            <div className="space-y-4 text-center">
              <AlertCircle className="mx-auto h-8 w-8 text-[#B91C1C]" />
              <h1 className="font-display text-2xl font-medium">
                Verification unavailable
              </h1>
              <p className="text-sm text-[#57534E]">
                {error || 'Transaction not found.'}
              </p>
              <button
                type="button"
                onClick={() => onNavigate('/')}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#1B4332] px-5 text-sm font-medium text-white"
              >
                <ArrowLeft className="h-4 w-4" />
                Return to Gratilo
              </button>
            </div>
          ) : (
            <>
              <div className="space-y-2 text-center">
                {tx.status === 'succeeded' && (
                  <CheckCircle2 className="mx-auto h-9 w-9 text-[#1B4332]" />
                )}
                {tx.status === 'pending' && (
                  <Clock className="mx-auto h-9 w-9 text-[#92400E]" />
                )}
                {(tx.status === 'failed' || tx.status === 'cancelled') && (
                  <XCircle className="mx-auto h-9 w-9 text-[#B91C1C]" />
                )}

                <h1 className="font-display text-2xl font-medium">
                  {tx.status === 'succeeded' &&
                    `Thank you for appreciating ${tx.creator.name}`}
                  {tx.status === 'pending' && 'Payment pending verification'}
                  {(tx.status === 'failed' || tx.status === 'cancelled') &&
                    "We couldn't complete that payment"}
                  {tx.status === 'refunded' && 'Payment refunded'}
                </h1>

                <p className="text-sm text-[#57534E]">
                  {tx.status === 'succeeded' &&
                    `Your appreciation has been independently verified with ${providerLabel} and recorded.`}
                  {tx.status === 'pending' &&
                    (tx.providerCode === 'paypal_hosted'
                      ? 'Opening PayPal Hosted Checkout or scanning a QR code does not automatically confirm payment. Status updates once PayPal confirms the completed capture.'
                      : tx.providerCode === 'paypal'
                        ? tx.paypalConfigured
                          ? 'We are awaiting confirmation from PayPal. Please check status below before attempting another payment.'
                          : 'PayPal REST API credentials are not yet connected on the server, so this reference remains pending until live verification is enabled.'
                        : tx.paystackConfigured
                          ? 'We are awaiting confirmation from Paystack. Please check status below before attempting another payment.'
                          : 'Paystack server API credentials are not yet connected, so this reference remains pending until verification is enabled.')}
                  {(tx.status === 'failed' || tx.status === 'cancelled') &&
                    "We couldn't complete that payment. You can try another payment option while keeping your details intact."}
                  {tx.status === 'refunded' &&
                    'This payment has been refunded by the payment provider.'}
                </p>
              </div>

              <dl className="divide-y divide-[#F0EFEA] rounded-xl bg-[#FAFAF9] px-4 py-1 text-sm">
                <div className="flex items-center justify-between py-3">
                  <dt className="text-[#57534E]">Creator</dt>
                  <dd className="font-medium text-[#141413]">{tx.creator.name}</dd>
                </div>
                <div className="flex items-center justify-between py-3">
                  <dt className="text-[#57534E]">Gesture</dt>
                  <dd className="text-[#141413]">{tx.categoryName}</dd>
                </div>
                <div className="flex items-center justify-between py-3">
                  <dt className="text-[#57534E]">Amount</dt>
                  <dd className="font-mono-tabular font-semibold text-[#141413]">
                    {formatMinorAmount(tx.amountMinor, tx.currencyCode)} ({tx.currencyCode})
                  </dd>
                </div>
                <div className="flex items-center justify-between py-3">
                  <dt className="text-[#57534E]">Payment option</dt>
                  <dd className="text-xs font-medium text-[#141413]">
                    {providerLabel}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-3">
                  <dt className="text-[#57534E]">Reference</dt>
                  <dd className="font-mono-tabular text-xs text-[#141413]">
                    {tx.reference}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-3">
                  <dt className="text-[#57534E]">Verification</dt>
                  <dd className="text-xs font-medium text-[#57534E]">
                    {tx.verificationSource === 'none'
                      ? 'Pending confirmation'
                      : `Verified with ${providerLabel}`}
                  </dd>
                </div>
                {tx.message && (
                  <div className="py-3 space-y-1">
                    <dt className="text-xs text-[#57534E]">Note included</dt>
                    <dd className="text-sm italic text-[#141413]">“{tx.message}”</dd>
                  </div>
                )}
              </dl>

              <div className="flex flex-col gap-2.5 sm:flex-row">
                {tx.status === 'pending' && (
                  <>
                    <button
                      type="button"
                      onClick={() => void loadStatus()}
                      className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#1B4332] px-4 text-sm font-semibold text-white hover:bg-[#143326]"
                    >
                      <RefreshCw className="h-4 w-4" />
                      Re-check status
                    </button>
                    <button
                      type="button"
                      disabled={acting}
                      onClick={() => void handleCancel()}
                      className="inline-flex min-h-[46px] items-center justify-center rounded-xl border border-[#E5E5E0] bg-white px-4 text-sm font-medium text-[#57534E] hover:bg-[#F4F4F2]"
                    >
                      Cancel attempt
                    </button>
                  </>
                )}

                {recoveryDecision?.allowNewAttempt && (
                  <button
                    type="button"
                    data-testid="callback-try-another-method"
                    onClick={() =>
                      onNavigate(
                        `/${tx.creator.slug}?recover=${encodeURIComponent(
                          tx.reference
                        )}&failedProvider=${encodeURIComponent(
                          tx.providerCode
                        )}&status=${encodeURIComponent(tx.status)}`
                      )
                    }
                    className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#1B4332] px-5 text-sm font-semibold text-white hover:bg-[#143326]"
                  >
                    Try another payment option
                    <ArrowRight className="h-4 w-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onNavigate(`/${tx.creator.slug}`)}
                  className={`inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold ${
                    tx.status === 'pending' || recoveryDecision?.allowNewAttempt
                      ? 'border border-[#E5E5E0] bg-white text-[#141413] hover:bg-[#F4F4F2]'
                      : 'flex-1 bg-[#1B4332] text-white hover:bg-[#143326]'
                  }`}
                >
                  <ArrowLeft className="h-4 w-4" />
                  Back to {tx.creator.name}
                </button>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
