import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Flag,
  MessageSquarePlus,
  Printer,
  RefreshCw,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import type { AdminTransactionDetailDTO, AuthActorDTO } from '../../types/index.ts';
import { formatMinorAmount } from '../../utils/currency.ts';
import { getProviderDisplayLabel } from '../../utils/paymentRecovery.ts';
import { ResilientImage } from '../../components/ResilientImage.tsx';

interface TransactionDetailDrawerProps {
  reference: string | null;
  actor: AuthActorDTO;
  api: ReturnType<typeof import('../../services/api.ts').createAdminApi>;
  onClose: () => void;
  onUpdated?: () => void;
  onOpenCreatorAnalytics?: (creatorId: number) => void;
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function TransactionDetailDrawer({
  reference,
  actor,
  api,
  onClose,
  onUpdated,
  onOpenCreatorAnalytics,
}: TransactionDetailDrawerProps) {
  const [detail, setDetail] = useState<AdminTransactionDetailDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reconciling, setReconciling] = useState(false);

  const [noteInput, setNoteInput] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  const [flagOpen, setFlagOpen] = useState(false);
  const [flagReason, setFlagReason] = useState('');
  const [savingFlag, setSavingFlag] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [captureIdInput, setCaptureIdInput] = useState('');
  const [verifyingCapture, setVerifyingCapture] = useState(false);

  const isOwner = actor.role === 'owner';

  const loadDetail = useCallback(async () => {
    if (!reference) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.getTransactionDetail(reference);
      setDetail(res);
      setFlagReason(res.transaction.flagReason || '');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [api, reference]);

  useEffect(() => {
    if (reference) {
      setNotice(null);
      setFlagOpen(false);
      void loadDetail();
    } else {
      setDetail(null);
    }
  }, [reference, loadDetail]);

  if (!reference) return null;

  const tx = detail?.transaction;

  const handleCopy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(label);
      setTimeout(() => setCopiedField(null), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleRefreshVerification = async () => {
    if (!tx) return;
    setReconciling(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.reconcileTransaction(tx.reference);
      if (res.detail) {
        setDetail(res.detail);
      } else {
        await loadDetail();
      }
      setNotice(
        `Verified directly with ${getProviderDisplayLabel(tx.providerCode)}: status is ${res.transaction.status}.`
      );
      onUpdated?.();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setReconciling(false);
    }
  };

  const handleVerifyHostedCapture = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tx || !captureIdInput.trim()) return;
    setVerifyingCapture(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.verifyHostedCapture(tx.reference, captureIdInput.trim());
      if (res.detail) {
        setDetail(res.detail);
      } else {
        await loadDetail();
      }
      setCaptureIdInput('');
      setNotice(
        res.verified
          ? `PayPal Capture verified (${res.captureStatus}) and transaction marked succeeded.`
          : `PayPal Capture checked: status is ${res.captureStatus}.`
      );
      onUpdated?.();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setVerifyingCapture(false);
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tx || !noteInput.trim()) return;
    setSavingNote(true);
    setError(null);
    try {
      await api.addTransactionNote(tx.reference, noteInput.trim());
      setNoteInput('');
      setNotice('Internal note saved.');
      await loadDetail();
      onUpdated?.();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingNote(false);
    }
  };

  const handleToggleFlag = async (nextFlagged: boolean) => {
    if (!tx) return;
    setSavingFlag(true);
    setError(null);
    try {
      const res = await api.flagTransaction(
        tx.reference,
        nextFlagged,
        nextFlagged ? flagReason.trim() || 'Flagged for review' : ''
      );
      setDetail(res.detail);
      setFlagOpen(false);
      setNotice(
        nextFlagged
          ? 'Transaction flagged for investigation.'
          : 'Investigation flag cleared.'
      );
      onUpdated?.();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingFlag(false);
    }
  };

  const handleExportSingleJson = () => {
    if (!detail) return;
    const blob = new Blob([JSON.stringify(detail, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gratilo-tx-${detail.transaction.reference}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Transaction details for ${reference}`}
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="print-sheet flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
        {/* Drawer Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#E5E5E0] px-5 py-4 sm:px-6">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-lg font-medium text-[#141413] truncate">
                {tx?.paymentDescription || 'Transaction Detail'}
              </h2>
              {tx?.isFlagged && (
                <span className="inline-flex items-center gap-1 rounded-md bg-[#FEF2F2] px-2 py-0.5 text-[11px] font-semibold text-[#B91C1C]">
                  <Flag className="h-3 w-3" />
                  Flagged
                </span>
              )}
            </div>
            <p className="font-mono-tabular text-xs text-[#57534E] truncate">
              {reference}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close transaction details"
            className="no-print flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#57534E] hover:bg-[#F4F4F2]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6 space-y-6">
          {notice && (
            <div className="no-print rounded-xl border border-[#1B4332]/20 bg-[#F0FDF4] px-4 py-3 text-xs font-medium text-[#166534]">
              {notice}
            </div>
          )}
          {error && (
            <div
              role="alert"
              className="no-print rounded-xl border border-[#DC2626]/25 bg-[#FEF2F2] px-4 py-3 text-xs font-medium text-[#991B1B]"
            >
              {error}
            </div>
          )}

          {loading ? (
            <div className="space-y-4">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-28 animate-pulse rounded-xl border border-[#E5E5E0] bg-[#FAFAF9]"
                />
              ))}
            </div>
          ) : !tx ? (
            <p className="py-10 text-center text-sm text-[#57534E]">
              Unable to load transaction details.
            </p>
          ) : (
            <>
              {/* Hero Amount + Status Bar */}
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-[#FAFAF9] p-4 border border-[#ECECE6]">
                <div>
                  <p className="text-xs text-[#57534E]">Amount paid</p>
                  <p className="font-mono-tabular text-2xl font-semibold text-[#141413]">
                    {formatMinorAmount(tx.grossAmountMinor, tx.currencyCode)}{' '}
                    <span className="text-sm font-normal text-[#57534E]">
                      {tx.currencyCode}
                    </span>
                  </p>
                  {tx.providerFeeMinor > 0 && (
                    <p className="font-mono-tabular text-[11px] text-[#57534E]">
                      Provider fee: {formatMinorAmount(tx.providerFeeMinor, tx.currencyCode)} · Net:{' '}
                      {formatMinorAmount(tx.netAmountMinor, tx.currencyCode)}
                    </p>
                  )}
                </div>
                <div className="text-right space-y-1">
                  <span
                    className={`inline-flex items-center gap-1.5 text-sm font-semibold capitalize ${
                      tx.status === 'succeeded'
                        ? 'text-[#166534]'
                        : tx.status === 'pending'
                          ? 'text-[#92400E]'
                          : 'text-[#B91C1C]'
                    }`}
                  >
                    {tx.status === 'succeeded' && <CheckCircle2 className="h-4 w-4" />}
                    {tx.status === 'pending' && <Clock className="h-4 w-4" />}
                    {(tx.status === 'failed' ||
                      tx.status === 'cancelled' ||
                      tx.status === 'refunded') && <XCircle className="h-4 w-4" />}
                    {tx.status === 'succeeded' ? 'Verified' : tx.status}
                  </span>
                  <p className="text-[11px] text-[#57534E]">
                    {getProviderDisplayLabel(tx.providerCode)} ·{' '}
                    {tx.paymentMethod.replace(/_/g, ' ')}
                  </p>
                </div>
              </div>

              {/* Owner Actions Toolbar */}
              <div className="no-print flex flex-wrap items-center gap-2">
                {isOwner && tx.providerCode !== 'paypal_hosted' && (
                  <button
                    type="button"
                    disabled={reconciling}
                    onClick={() => void handleRefreshVerification()}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1B4332] px-3.5 text-xs font-semibold text-white hover:bg-[#143326] disabled:opacity-55"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${reconciling ? 'animate-spin' : ''}`} />
                    {reconciling ? 'Checking provider...' : 'Refresh Verification'}
                  </button>
                )}

                {isOwner &&
                  (tx.isFlagged ? (
                    <button
                      type="button"
                      disabled={savingFlag}
                      onClick={() => void handleToggleFlag(false)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#DC2626]/30 bg-[#FEF2F2] px-3 text-xs font-medium text-[#991B1B]"
                    >
                      <Flag className="h-3.5 w-3.5" />
                      Clear flag
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setFlagOpen((v) => !v)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E5E5E0] bg-white px-3 text-xs font-medium text-[#141413] hover:bg-[#F4F4F2]"
                    >
                      <Flag className="h-3.5 w-3.5" />
                      Flag for review
                    </button>
                  ))}

                <button
                  type="button"
                  onClick={handleExportSingleJson}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E5E5E0] bg-white px-3 text-xs font-medium text-[#141413] hover:bg-[#F4F4F2]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export JSON
                </button>

                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E5E5E0] bg-white px-3 text-xs font-medium text-[#141413] hover:bg-[#F4F4F2]"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print
                </button>
              </div>

              {/* Flag Banner or Input */}
              {tx.isFlagged && (
                <div className="rounded-xl border border-[#DC2626]/30 bg-[#FEF2F2] p-3.5 text-xs text-[#991B1B] space-y-1">
                  <p className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Flagged for investigation
                  </p>
                  <p>{tx.flagReason || 'No reason provided.'}</p>
                  <p className="text-[11px] text-[#B91C1C]">
                    By {tx.flaggedByEmail || 'Owner'} · {formatDateTime(tx.flaggedAt)}
                  </p>
                </div>
              )}

              {flagOpen && isOwner && (
                <div className="no-print rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] p-4 space-y-3">
                  <label htmlFor="flag-reason-input" className="text-xs font-medium text-[#141413]">
                    Reason for flagging this transaction
                  </label>
                  <input
                    id="flag-reason-input"
                    type="text"
                    value={flagReason}
                    onChange={(e) => setFlagReason(e.target.value)}
                    placeholder="e.g. Supporter asked for receipt confirmation, potential duplicate attempt..."
                    className="min-h-[40px] w-full rounded-lg border border-[#E5E5E0] bg-white px-3 text-xs focus:border-[#1B4332] focus:outline-none"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={savingFlag}
                      onClick={() => void handleToggleFlag(true)}
                      className="min-h-[36px] rounded-lg bg-[#B91C1C] px-3.5 text-xs font-semibold text-white"
                    >
                      {savingFlag ? 'Saving...' : 'Confirm Flag'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setFlagOpen(false)}
                      className="min-h-[36px] rounded-lg border border-[#E5E5E0] bg-white px-3 text-xs text-[#57534E]"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {/* 1. Customer / Supporter Information */}
              <section className="space-y-2.5 border-t border-[#ECECE6] pt-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#57534E]">
                  Customer Information
                </h3>
                <dl className="divide-y divide-[#F4F4F2] text-xs">
                  <div className="flex items-center justify-between py-2 gap-4">
                    <dt className="text-[#57534E]">Display label</dt>
                    <dd className="font-medium text-[#141413]">
                      {tx.supporterDisplayLabel}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2 gap-4">
                    <dt className="text-[#57534E]">Entered name</dt>
                    <dd className="text-[#141413]">
                      {tx.isAnonymous
                        ? 'Anonymous requested'
                        : tx.supporterName || 'Not provided'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2 gap-4">
                    <dt className="text-[#57534E]">Entered email</dt>
                    <dd className="font-mono-tabular text-[#141413]">
                      {tx.supporterEmail || 'Not provided'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2 gap-4">
                    <dt className="text-[#57534E]">Provider payer name</dt>
                    <dd className="text-[#141413]">
                      {tx.providerPayerName || 'Not returned by provider'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2 gap-4">
                    <dt className="text-[#57534E]">Provider payer email</dt>
                    <dd className="font-mono-tabular text-[#141413]">
                      {tx.providerPayerEmail || 'Not returned by provider'}
                    </dd>
                  </div>
                  {tx.message && (
                    <div className="py-2.5 space-y-1">
                      <dt className="text-[#57534E]">Personal message</dt>
                      <dd className="rounded-lg bg-[#FAFAF9] p-2.5 text-sm italic text-[#141413]">
                        &ldquo;{tx.message}&rdquo;
                      </dd>
                    </div>
                  )}
                </dl>
              </section>

              {/* 2. Creator Information */}
              <section className="space-y-2.5 border-t border-[#ECECE6] pt-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#57534E]">
                  Creator Information
                </h3>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <ResilientImage
                      src={tx.creatorImageUrl}
                      alt={tx.creatorName}
                      fallbackLabel={tx.creatorName}
                      className="h-11 w-11 rounded-lg border border-[#E5E5E0]"
                    />
                    <div>
                      <p className="text-sm font-medium text-[#141413]">{tx.creatorName}</p>
                      <p className="font-mono-tabular text-xs text-[#57534E]">
                        /{tx.creatorSlug} · {tx.categoryNameSnapshot}
                      </p>
                    </div>
                  </div>
                  {onOpenCreatorAnalytics && (
                    <button
                      type="button"
                      onClick={() => onOpenCreatorAnalytics(tx.creatorId)}
                      className="no-print min-h-[34px] rounded-lg border border-[#E5E5E0] px-3 text-xs font-medium text-[#1B4332] hover:bg-[#F4F4F2]"
                    >
                      View creator analytics
                    </button>
                  )}
                </div>
              </section>

              {/* 3. Payment Information */}
              <section className="space-y-2.5 border-t border-[#ECECE6] pt-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#57534E]">
                  Payment Information
                </h3>
                <dl className="divide-y divide-[#F4F4F2] text-xs">
                  <div className="flex items-center justify-between py-2 gap-4">
                    <dt className="text-[#57534E]">Payment description</dt>
                    <dd className="font-medium text-[#141413]">{tx.paymentDescription}</dd>
                  </div>
                  <div className="flex items-center justify-between py-2 gap-4">
                    <dt className="text-[#57534E]">Internal reference</dt>
                    <dd className="flex items-center gap-1.5 font-mono-tabular text-[#141413]">
                      <span>{tx.reference}</span>
                      <button
                        type="button"
                        onClick={() => void handleCopy('ref', tx.reference)}
                        className="no-print text-[#78716C] hover:text-[#141413]"
                        aria-label="Copy internal reference"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                      {copiedField === 'ref' && (
                        <span className="text-[10px] text-[#1B4332]">Copied</span>
                      )}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2 gap-4">
                    <dt className="text-[#57534E]">Provider reference / Order ID</dt>
                    <dd className="font-mono-tabular text-[#141413]">
                      {tx.providerReference || '—'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2 gap-4">
                    <dt className="text-[#57534E]">Provider transaction / Capture ID</dt>
                    <dd className="font-mono-tabular text-[#141413]">
                      {tx.providerTransactionId || '—'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2 gap-4">
                    <dt className="text-[#57534E]">Currency (selected / processed)</dt>
                    <dd className="font-mono-tabular text-[#141413]">
                      {tx.currencyCode} / {tx.processingCurrency}
                    </dd>
                  </div>
                  {tx.attributionMode && (
                    <div className="flex items-center justify-between py-2 gap-4">
                      <dt className="text-[#57534E]">Attribution mode</dt>
                      <dd className="text-xs font-medium text-[#141413]">
                        {tx.attributionMode === 'creator_dedicated_button'
                          ? 'Dedicated creator hosted button'
                          : tx.attributionMode === 'shared_hosted_button'
                            ? 'Shared hosted button (verify capture)'
                            : 'Direct server order attribution'}
                      </dd>
                    </div>
                  )}
                  {tx.recoveryFromReference && (
                    <div className="flex items-center justify-between py-2 gap-4">
                      <dt className="text-[#57534E]">Recovered from attempt</dt>
                      <dd className="font-mono-tabular text-[#141413]">
                        {tx.recoveryFromReference}
                      </dd>
                    </div>
                  )}
                  <div className="flex items-center justify-between py-2 gap-4">
                    <dt className="text-[#57534E]">Created at</dt>
                    <dd className="font-mono-tabular text-[#141413]">
                      {formatDateTime(tx.createdAt)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2 gap-4">
                    <dt className="text-[#57534E]">Completed at</dt>
                    <dd className="font-mono-tabular text-[#141413]">
                      {formatDateTime(tx.completedAt)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2 gap-4">
                    <dt className="text-[#57534E]">Contribution policy acceptance</dt>
                    <dd className="text-right font-mono-tabular text-[#141413]">
                      {tx.acknowledgementAccepted
                        ? `Accepted (${tx.acknowledgementPolicyVersion || 'recorded'}) · ${formatDateTime(tx.acknowledgementAcceptedAt)}`
                        : 'Not recorded (legacy pre-policy tx)'}
                    </dd>
                  </div>
                </dl>
              </section>

              {/* Owner-only Server-Side PayPal Capture Verification for Pending Hosted Payments */}
              {isOwner &&
                tx.providerCode === 'paypal_hosted' &&
                tx.status === 'pending' && (
                  <section className="no-print space-y-2.5 rounded-xl border border-[#1B4332]/25 bg-[#F4F8F5] p-4">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-[#1B4332]">
                      Verify PayPal Hosted Capture (Server API)
                    </h3>
                    <p className="text-xs leading-relaxed text-[#57534E]">
                      If a supporter paid via PayPal Hosted Checkout and the webhook did not auto-match this reference, paste the PayPal Transaction / Capture ID from your PayPal Dashboard. Gratilo will verify it directly with PayPal’s Captures API before updating status.
                    </p>
                    <form onSubmit={handleVerifyHostedCapture} className="flex flex-col gap-2 sm:flex-row">
                      <input
                        type="text"
                        required
                        value={captureIdInput}
                        onChange={(e) => setCaptureIdInput(e.target.value)}
                        placeholder="Paste PayPal Capture ID (e.g. 8AB12345CD678901E)"
                        className="min-h-[38px] flex-1 rounded-lg border border-[#E5E5E0] bg-white px-3 font-mono-tabular text-xs focus:border-[#1B4332] focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={verifyingCapture || !captureIdInput.trim()}
                        className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg bg-[#1B4332] px-4 text-xs font-semibold text-white hover:bg-[#143326] disabled:opacity-55"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        {verifyingCapture ? 'Verifying...' : 'Verify Capture'}
                      </button>
                    </form>
                  </section>
                )}

              {/* 4. Verification & Webhook Events */}
              <section className="space-y-2.5 border-t border-[#ECECE6] pt-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-[#57534E]">
                    Verification &amp; Provider Events
                  </h3>
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1B4332]">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {tx.verificationSource === 'none'
                      ? 'Unverified'
                      : tx.verificationSource.replace(/_/g, ' ')}
                  </span>
                </div>
                <p className="font-mono-tabular text-[11px] text-[#57534E]">
                  Verified timestamp: {formatDateTime(tx.verifiedAt)}
                </p>

                {detail.events.length === 0 ? (
                  <p className="rounded-lg bg-[#FAFAF9] px-3 py-2.5 text-xs text-[#78716C]">
                    No provider webhook or verification events recorded yet.{' '}
                    {tx.providerCode === 'paypal_hosted'
                      ? 'Status updates automatically on verified PayPal capture webhooks or via Capture ID verification above.'
                      : `Use Refresh Verification above to query ${getProviderDisplayLabel(tx.providerCode)} directly.`}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {detail.events.map((ev) => (
                      <div
                        key={ev.id}
                        className="rounded-lg border border-[#ECECE6] bg-[#FAFAF9] px-3 py-2.5 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono-tabular font-semibold text-[#141413]">
                            {ev.eventType}
                          </span>
                          <span
                            className={`text-[11px] font-medium ${
                              ev.signatureValid ? 'text-[#166534]' : 'text-[#B91C1C]'
                            }`}
                          >
                            {ev.signatureValid ? 'Signature valid' : 'Signature failed'}
                          </span>
                        </div>
                        <p className="font-mono-tabular text-[11px] text-[#78716C] truncate">
                          {ev.providerEventId} · {formatDateTime(ev.processedAt)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* 5. Internal Notes & Audit History */}
              <section className="space-y-3 border-t border-[#ECECE6] pt-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#57534E]">
                  Internal Notes ({detail.notes.length})
                </h3>

                {isOwner && (
                  <form onSubmit={handleAddNote} className="no-print flex gap-2">
                    <input
                      type="text"
                      value={noteInput}
                      onChange={(e) => setNoteInput(e.target.value)}
                      placeholder="Add private operational note for this transaction..."
                      maxLength={1000}
                      className="min-h-[40px] flex-1 rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] px-3 text-xs focus:border-[#1B4332] focus:bg-white focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={savingNote || !noteInput.trim()}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#141413] px-3.5 text-xs font-semibold text-white disabled:opacity-45"
                    >
                      <MessageSquarePlus className="h-3.5 w-3.5" />
                      Save
                    </button>
                  </form>
                )}

                {detail.notes.length === 0 ? (
                  <p className="text-xs text-[#78716C]">No internal notes yet.</p>
                ) : (
                  <div className="space-y-2">
                    {detail.notes.map((n) => (
                      <div
                        key={n.id}
                        className="rounded-lg bg-[#FAFAF9] px-3.5 py-2.5 text-xs space-y-1"
                      >
                        <p className="text-[#141413] leading-relaxed">{n.note}</p>
                        <p className="text-[11px] text-[#78716C]">
                          {n.authorEmail} · {formatDateTime(n.createdAt)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {detail.auditHistory.length > 0 && (
                  <div className="pt-2 space-y-1.5">
                    <h4 className="text-[11px] font-semibold uppercase tracking-wide text-[#78716C]">
                      Audit Trail
                    </h4>
                    <div className="divide-y divide-[#F4F4F2] text-[11px]">
                      {detail.auditHistory.map((a) => (
                        <div key={a.id} className="flex items-center justify-between py-1.5 gap-2">
                          <span className="font-mono-tabular text-[#141413]">{a.action}</span>
                          <span className="text-[#78716C] truncate">
                            {a.actorEmail} · {formatDateTime(a.createdAt)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
