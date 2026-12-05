import { useCallback, useEffect, useState } from 'react';
import { Download, ExternalLink, X } from 'lucide-react';
import type { CreatorAnalyticsDTO, CurrencyTotalsDTO } from '../../types/index.ts';
import { formatMinorAmount } from '../../utils/currency.ts';
import { getProviderDisplayLabel } from '../../utils/paymentRecovery.ts';
import { ResilientImage } from '../../components/ResilientImage.tsx';

interface CreatorAnalyticsDrawerProps {
  creatorId: number | null;
  api: ReturnType<typeof import('../../services/api.ts').createAdminApi>;
  onClose: () => void;
  onSelectTransaction: (reference: string) => void;
  onNavigate?: (path: string) => void;
  canExport?: boolean;
}

function formatCurrencyMap(map?: Record<string, CurrencyTotalsDTO>): string {
  if (!map || Object.keys(map).length === 0) return 'None yet';
  return Object.entries(map)
    .map(([code, v]) => formatMinorAmount(v.grossMinor, code))
    .join(' · ');
}

export function CreatorAnalyticsDrawer({
  creatorId,
  api,
  onClose,
  onSelectTransaction,
  onNavigate,
  canExport = false,
}: CreatorAnalyticsDrawerProps) {
  const [data, setData] = useState<CreatorAnalyticsDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const loadAnalytics = useCallback(async () => {
    if (!creatorId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.getCreatorAnalytics(creatorId);
      setData(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [api, creatorId]);

  useEffect(() => {
    if (creatorId) {
      setStatusFilter('all');
      void loadAnalytics();
    } else {
      setData(null);
    }
  }, [creatorId, loadAnalytics]);

  if (!creatorId) return null;

  const filteredTransactions = (data?.transactions || []).filter((tx) => {
    if (statusFilter === 'all') return true;
    if (statusFilter === 'failed') {
      return tx.status === 'failed' || tx.status === 'cancelled';
    }
    return tx.status === statusFilter;
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Creator financial analytics"
      className="fixed inset-0 z-40 flex justify-end bg-black/45 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-3xl flex-col bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#E5E5E0] px-5 py-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <ResilientImage
              src={data?.creator.primaryImageUrl}
              alt={data?.creator.name || 'Creator'}
              fallbackLabel={data?.creator.name || 'C'}
              className="h-11 w-11 shrink-0 rounded-xl border border-[#E5E5E0]"
            />
            <div className="min-w-0">
              <h2 className="font-display text-xl font-medium text-[#141413] truncate">
                {data?.creator.name || 'Creator Analytics'}
              </h2>
              {data && (
                <p className="font-mono-tabular text-xs text-[#57534E]">
                  /{data.creator.slug} · {data.creator.status}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {data && onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate(`/${data.creator.slug}`)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E5E5E0] px-3 text-xs font-medium text-[#141413] hover:bg-[#F4F4F2]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Public page
              </button>
            )}
            {data && canExport && (
              <button
                type="button"
                onClick={() =>
                  void api.downloadReportCsv('creator', { creatorId: data.creator.id })
                }
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#1B4332] px-3 text-xs font-semibold text-white hover:bg-[#143326]"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close creator analytics"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#57534E] hover:bg-[#F4F4F2]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6 space-y-6">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-[#DC2626]/25 bg-[#FEF2F2] px-4 py-3 text-xs font-medium text-[#991B1B]"
            >
              {error}
            </div>
          )}

          {loading ? (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="h-24 animate-pulse rounded-xl border border-[#E5E5E0] bg-[#FAFAF9]"
                  />
                ))}
              </div>
              <div className="h-52 animate-pulse rounded-xl border border-[#E5E5E0] bg-[#FAFAF9]" />
            </div>
          ) : !data ? null : (
            <>
              {/* Financial KPI Strip */}
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] p-4 space-y-1">
                  <p className="text-xs text-[#57534E]">Total verified gross</p>
                  <p className="font-mono-tabular text-base font-semibold text-[#141413]">
                    {formatCurrencyMap(data.stats.totalsByCurrency)}
                  </p>
                  <p className="text-[11px] text-[#78716C]">
                    Today: {formatCurrencyMap(data.stats.todayByCurrency)}
                  </p>
                </div>

                <div className="rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] p-4 space-y-1">
                  <p className="text-xs text-[#57534E]">This month &amp; average</p>
                  <p className="font-mono-tabular text-base font-semibold text-[#141413]">
                    {formatCurrencyMap(data.stats.monthByCurrency)}
                  </p>
                  <p className="font-mono-tabular text-[11px] text-[#78716C]">
                    Avg:{' '}
                    {data.stats.averageByCurrency &&
                    Object.keys(data.stats.averageByCurrency).length > 0
                      ? Object.entries(data.stats.averageByCurrency)
                          .map(([c, avg]) => formatMinorAmount(avg, c))
                          .join(' · ')
                      : '—'}
                  </p>
                </div>

                <div className="rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] p-4 space-y-1">
                  <p className="text-xs text-[#57534E]">Tips &amp; supporters</p>
                  <p className="font-mono-tabular text-base font-semibold text-[#166534]">
                    {data.stats.successfulTips ?? 0} verified
                  </p>
                  <p className="text-[11px] text-[#57534E]">
                    {data.stats.uniqueSupporters ?? 0} unique supporters ·{' '}
                    {data.stats.pendingTips ?? 0} pending · {data.stats.failedTips ?? 0} failed
                  </p>
                </div>
              </div>

              {/* Provider Split */}
              <div className="grid gap-3 sm:grid-cols-3">
                {data.providerBreakdown.map((prov) => (
                  <div
                    key={prov.providerCode}
                    className="rounded-xl border border-[#E5E5E0] bg-white p-4 space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#141413]">
                        {prov.displayName}
                      </span>
                      <span className="font-mono-tabular text-xs text-[#166534]">
                        {prov.verifiedCount} verified
                      </span>
                    </div>
                    <p className="font-mono-tabular text-sm font-medium text-[#141413]">
                      {formatCurrencyMap(prov.volumeByCurrency)}
                    </p>
                    <p className="text-[11px] text-[#78716C]">
                      {prov.pendingCount} pending · {prov.failedCount} failed ·{' '}
                      {prov.refundedCount} refunded
                    </p>
                  </div>
                ))}
              </div>

              {/* Complete Clickable Transaction History for this Creator */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-lg font-medium text-[#141413]">
                    Transaction History ({filteredTransactions.length})
                  </h3>
                  <div className="inline-flex items-center gap-1 rounded-lg bg-[#F4F4F2] p-1">
                    {(['all', 'succeeded', 'pending', 'failed', 'refunded'] as const).map(
                      (st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setStatusFilter(st)}
                          className={`min-h-[30px] rounded-md px-2.5 text-xs font-medium capitalize ${
                            statusFilter === st
                              ? 'bg-white text-[#141413] shadow-xs'
                              : 'text-[#57534E] hover:text-[#141413]'
                          }`}
                        >
                          {st === 'succeeded' ? 'Verified' : st}
                        </button>
                      )
                    )}
                  </div>
                </div>

                {filteredTransactions.length === 0 ? (
                  <p className="rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] py-8 text-center text-xs text-[#57534E]">
                    No transactions match this filter for {data.creator.name}.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-[#E5E5E0]">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#ECECE6] bg-[#FAFAF9] text-[#57534E]">
                        <tr>
                          <th className="px-3.5 py-2.5 font-medium">Date</th>
                          <th className="px-3.5 py-2.5 font-medium">Supporter</th>
                          <th className="px-3.5 py-2.5 font-medium">Amount</th>
                          <th className="px-3.5 py-2.5 font-medium">Provider</th>
                          <th className="px-3.5 py-2.5 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F0EFEA]">
                        {filteredTransactions.map((tx) => (
                          <tr
                            key={tx.id}
                            onClick={() => onSelectTransaction(tx.reference)}
                            className="cursor-pointer transition-colors hover:bg-[#FAFAF9]"
                          >
                            <td className="px-3.5 py-3 font-mono-tabular text-[#57534E] whitespace-nowrap">
                              {new Date(tx.createdAt).toLocaleString(undefined, {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </td>
                            <td className="px-3.5 py-3">
                              <p className="font-medium text-[#141413]">
                                {tx.supporterDisplayLabel}
                              </p>
                              <p className="font-mono-tabular text-[11px] text-[#78716C] truncate max-w-[180px]">
                                {tx.reference}
                              </p>
                            </td>
                            <td className="px-3.5 py-3 font-mono-tabular font-semibold text-[#141413] whitespace-nowrap">
                              {formatMinorAmount(tx.grossAmountMinor, tx.currencyCode)}
                            </td>
                            <td className="px-3.5 py-3 text-[#57534E]">
                              {getProviderDisplayLabel(tx.providerCode)}
                            </td>
                            <td className="px-3.5 py-3">
                              <span
                                className={`font-semibold capitalize ${
                                  tx.status === 'succeeded'
                                    ? 'text-[#166534]'
                                    : tx.status === 'pending'
                                      ? 'text-[#92400E]'
                                      : 'text-[#B91C1C]'
                                }`}
                              >
                                {tx.status === 'succeeded' ? 'Verified' : tx.status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
