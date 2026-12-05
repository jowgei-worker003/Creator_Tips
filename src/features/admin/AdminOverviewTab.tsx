import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  Flag,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import type {
  AdminOverviewDTO,
  AuthActorDTO,
  CurrencyTotalsDTO,
} from '../../types/index.ts';
import { formatMinorAmount, sortCurrenciesForDisplay } from '../../utils/currency.ts';
import { ResilientImage } from '../../components/ResilientImage.tsx';
import { RevenuePerformanceChart } from './RevenuePerformanceChart.tsx';
import { PrintableFinancialReport } from './PrintableFinancialReport.tsx';

export interface TransactionDrilldownFilter {
  status?: string;
  providerCode?: string;
  creatorId?: number;
  flaggedOnly?: boolean;
  currencyCode?: string;
}

interface AdminOverviewTabProps {
  actor: AuthActorDTO;
  api: ReturnType<typeof import('../../services/api.ts').createAdminApi>;
  onNavigate: (path: string) => void;
  onJumpToCreators: () => void;
  onOpenTransactionsWithFilter: (filter: TransactionDrilldownFilter) => void;
  onOpenTransactionDetail: (reference: string) => void;
  onOpenCreatorAnalytics: (creatorId: number) => void;
}

const DATE_PRESETS: Array<{ id: string; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7d' },
  { id: '30d', label: '30d' },
  { id: 'this_month', label: 'This month' },
  { id: 'last_month', label: 'Last month' },
  { id: '12m', label: '12m' },
  { id: 'all', label: 'All time' },
  { id: 'custom', label: 'Custom' },
];

function formatCurrencyBreakdown(
  map?: Record<string, CurrencyTotalsDTO>,
  emptyLabel = 'No verified tips'
): string {
  if (!map || Object.keys(map).length === 0) return emptyLabel;
  const sorted = sortCurrenciesForDisplay(
    Object.keys(map).map((code) => ({ code }))
  );
  return sorted
    .map(({ code }) => formatMinorAmount(map[code].grossMinor, code))
    .join(' · ');
}

function formatAverageMap(map?: Record<string, number>): string {
  if (!map || Object.keys(map).length === 0) return '—';
  const sorted = sortCurrenciesForDisplay(
    Object.keys(map).map((code) => ({ code }))
  );
  return sorted.map(({ code }) => formatMinorAmount(map[code], code)).join(' · ');
}

export function AdminOverviewTab({
  actor,
  api,
  onNavigate,
  onJumpToCreators,
  onOpenTransactionsWithFilter,
  onOpenTransactionDetail,
  onOpenCreatorAnalytics,
}: AdminOverviewTabProps) {
  const [preset, setPreset] = useState<string>('30d');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [currencyCode, setCurrencyCode] = useState<string>('');

  const [data, setData] = useState<AdminOverviewDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reportModalOpen, setReportModalOpen] = useState(false);

  const isOwner = actor.role === 'owner';

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getOverview({
        preset,
        fromDate: preset === 'custom' ? fromDate || undefined : undefined,
        toDate: preset === 'custom' ? toDate || undefined : undefined,
        currencyCode: currencyCode || undefined,
      });
      setData(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [api, preset, fromDate, toDate, currencyCode]);

  useEffect(() => {
    if (preset === 'custom' && !fromDate && !toDate) return;
    void load();
  }, [load, preset, fromDate, toDate]);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-28 animate-pulse rounded-xl border border-[#E5E5E0] bg-white"
            />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-xl border border-[#E5E5E0] bg-white" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-xl border border-[#DC2626]/25 bg-[#FEF2F2] p-5 text-sm text-[#991B1B]">
        {error || 'Unable to load overview.'}
      </div>
    );
  }

  const s = data.summary;
  const restricted = Boolean(s.restrictedFinancials);
  const availableCurrencies = sortCurrenciesForDisplay(
    (s.availableCurrencies || ['USD', 'EUR', 'GBP', 'KES']).map((code) => ({ code }))
  ).map((c) => c.code);

  return (
    <div className="space-y-6">
      {/* Header & Global Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-medium text-[#141413]">
            Financial Overview
          </h1>
          <p className="text-xs text-[#57534E]">
            Live database figures · {actor.displayName} (
            {isOwner ? 'Owner / Super Admin' : 'Staff'})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E5E5E0] bg-white px-3 text-xs font-medium text-[#141413] hover:bg-[#F4F4F2]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          {isOwner && !restricted && (
            <button
              type="button"
              onClick={() => setReportModalOpen(true)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E5E5E0] bg-white px-3.5 text-xs font-semibold text-[#141413] hover:bg-[#F4F4F2]"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#1B4332]" />
              Reports &amp; Print
            </button>
          )}

          <button
            type="button"
            onClick={onJumpToCreators}
            className="min-h-[38px] rounded-lg bg-[#1B4332] px-4 text-xs font-semibold text-white hover:bg-[#143326]"
          >
            Add Creator
          </button>
        </div>
      </div>

      {/* Date Range & Currency Filter Bar */}
      {!restricted && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E5E0] bg-white p-3">
          <div className="flex flex-wrap items-center gap-1">
            {DATE_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPreset(p.id)}
                className={`min-h-[32px] rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  preset === p.id
                    ? 'bg-[#1B4332] text-white'
                    : 'text-[#57534E] hover:bg-[#F4F4F2] hover:text-[#141413]'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {preset === 'custom' && (
              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  aria-label="Range start date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="min-h-[32px] rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] px-2 text-xs"
                />
                <span className="text-xs text-[#78716C]">to</span>
                <input
                  type="date"
                  aria-label="Range end date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="min-h-[32px] rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] px-2 text-xs"
                />
              </div>
            )}

            <select
              aria-label="Filter dashboard by currency"
              value={currencyCode}
              onChange={(e) => setCurrencyCode(e.target.value)}
              className="min-h-[32px] rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] px-2.5 font-mono-tabular text-xs font-medium text-[#141413]"
            >
              <option value="">All currencies (separated)</option>
              {availableCurrencies.map((code) => (
                <option key={code} value={code}>
                  {code} only
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* Primary KPI Grid */}
      {restricted ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-[#E5E5E0] bg-white p-5 space-y-1">
            <p className="text-xs text-[#57534E]">Active creators</p>
            <p className="font-mono-tabular text-2xl font-semibold text-[#141413]">
              {s.activeCreators}
            </p>
            <p className="text-xs text-[#78716C]">{s.totalCreators} total registered</p>
          </div>
          <div className="rounded-xl border border-[#E5E5E0] bg-white p-5 sm:col-span-3 flex items-center">
            <p className="text-sm text-[#57534E]">
              Financial figures and supporter records are restricted by your staff permissions. Ask the platform owner if you need read-only transaction visibility.
            </p>
          </div>
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <button
              type="button"
              onClick={() =>
                onOpenTransactionsWithFilter({
                  status: 'succeeded',
                  currencyCode: currencyCode || undefined,
                })
              }
              className="rounded-xl border border-[#E5E5E0] bg-white p-5 text-left transition-colors hover:border-[#1B4332]/40 space-y-1.5"
            >
              <p className="text-xs text-[#57534E]">
                Selected range verified gross
              </p>
              <p className="font-mono-tabular text-lg font-semibold text-[#141413]">
                {formatCurrencyBreakdown(s.rangeGrossByCurrency, 'None in range')}
              </p>
              <p className="text-xs text-[#166534]">
                {s.successfulTransactions ?? 0} verified payments · All-time:{' '}
                <span className="font-mono-tabular text-[#57534E]">
                  {formatCurrencyBreakdown(s.totalGrossByCurrency, '0')}
                </span>
              </p>
            </button>

            <div className="rounded-xl border border-[#E5E5E0] bg-white p-5 space-y-1.5">
              <p className="text-xs text-[#57534E]">Today · Last 7 days · Month</p>
              <p className="font-mono-tabular text-lg font-semibold text-[#141413]">
                {formatCurrencyBreakdown(s.todayByCurrency, 'None today')}
              </p>
              <p className="font-mono-tabular text-[11px] text-[#57534E]">
                7d: {formatCurrencyBreakdown(s.weekByCurrency, '0')} · Month:{' '}
                {formatCurrencyBreakdown(s.monthByCurrency, '0')}
              </p>
            </div>

            <div className="rounded-xl border border-[#E5E5E0] bg-white p-5 space-y-1.5">
              <p className="text-xs text-[#57534E]">Average tip · Unique supporters</p>
              <p className="font-mono-tabular text-lg font-semibold text-[#141413]">
                {formatAverageMap(s.averageTipByCurrency)}
              </p>
              <p className="text-xs text-[#57534E]">
                {s.uniqueSupporters ?? 0} unique supporters · {s.activeCreators}/
                {s.totalCreators} active creators
              </p>
            </div>

            <div className="rounded-xl border border-[#E5E5E0] bg-white p-5 space-y-2">
              <p className="text-xs text-[#57534E]">Transaction statuses (in range)</p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono-tabular text-xs">
                <button
                  type="button"
                  onClick={() => onOpenTransactionsWithFilter({ status: 'pending' })}
                  className="font-semibold text-[#92400E] hover:underline"
                >
                  {s.pendingTransactions ?? 0} pending
                </button>
                <span className="text-[#D6D3CD]">·</span>
                <button
                  type="button"
                  onClick={() =>
                    onOpenTransactionsWithFilter({ status: 'failed_or_cancelled' })
                  }
                  className="font-semibold text-[#B91C1C] hover:underline"
                >
                  {s.failedTransactions ?? 0} failed
                </button>
                <span className="text-[#D6D3CD]">·</span>
                <button
                  type="button"
                  onClick={() => onOpenTransactionsWithFilter({ status: 'refunded' })}
                  className="font-medium text-[#57534E] hover:underline"
                >
                  {s.refundedTransactions ?? 0} refunded
                </button>
              </div>
              {(s.flaggedTransactions ?? 0) > 0 && (
                <button
                  type="button"
                  onClick={() => onOpenTransactionsWithFilter({ flaggedOnly: true })}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#B91C1C] hover:underline"
                >
                  <Flag className="h-3 w-3" />
                  {s.flaggedTransactions} flagged for review
                </button>
              )}
            </div>
          </div>

          {/* Revenue Chart */}
          {data.timeSeries && (
            <RevenuePerformanceChart
              timeSeries={data.timeSeries}
              availableCurrencies={availableCurrencies}
              activeCurrencyFilter={currencyCode || null}
            />
          )}

          {/* Provider Performance + Recent Activity */}
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Payment Provider Performance */}
            <section className="rounded-xl border border-[#E5E5E0] bg-white p-5 space-y-4 lg:col-span-5">
              <div>
                <h2 className="font-display text-lg font-medium text-[#141413]">
                  Payment Providers
                </h2>
                <p className="text-xs text-[#57534E]">
                  Paystack vs PayPal verified volume and conversion in selected range
                </p>
              </div>
              <div className="space-y-3">
                {(data.providerBreakdown || []).map((prov) => {
                  const attempts =
                    prov.verifiedCount +
                    prov.pendingCount +
                    prov.failedCount +
                    prov.refundedCount;
                  const successPct =
                    attempts > 0
                      ? Math.round((prov.verifiedCount / attempts) * 100)
                      : 0;
                  return (
                    <button
                      key={prov.providerCode}
                      type="button"
                      onClick={() =>
                        onOpenTransactionsWithFilter({
                          providerCode: prov.providerCode,
                        })
                      }
                      className="w-full rounded-xl border border-[#ECECE6] bg-[#FAFAF9] p-4 text-left transition-colors hover:border-[#1B4332]/40 hover:bg-white space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[#141413]">
                          {prov.displayName}
                        </span>
                        <span className="font-mono-tabular text-xs font-semibold text-[#166534]">
                          {prov.verifiedCount} verified ({successPct}%)
                        </span>
                      </div>
                      <p className="font-mono-tabular text-sm font-medium text-[#141413]">
                        {formatCurrencyBreakdown(prov.volumeByCurrency, 'No verified volume')}
                      </p>
                      <p className="text-[11px] text-[#78716C]">
                        {prov.pendingCount} pending · {prov.failedCount} failed/cancelled ·{' '}
                        {prov.refundedCount} refunded
                      </p>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Recent Activity Feed */}
            <section className="rounded-xl border border-[#E5E5E0] bg-white p-5 space-y-3 lg:col-span-7">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-display text-lg font-medium text-[#141413]">
                    Recent Activity
                  </h2>
                  <p className="text-xs text-[#57534E]">
                    Latest verified tips, pending checkouts, and webhook security alerts
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenTransactionsWithFilter({})}
                  className="text-xs font-medium text-[#1B4332] hover:underline"
                >
                  All transactions
                </button>
              </div>

              {(data.recentActivity || []).length === 0 ? (
                <p className="py-8 text-center text-xs text-[#57534E]">
                  No activity recorded yet.
                </p>
              ) : (
                <div className="divide-y divide-[#F0EFEA] max-h-72 overflow-y-auto">
                  {(data.recentActivity || []).map((item) => {
                    const clickable = Boolean(item.transactionReference);
                    return (
                      <div
                        key={item.id}
                        onClick={() => {
                          if (item.transactionReference) {
                            onOpenTransactionDetail(item.transactionReference);
                          }
                        }}
                        className={`flex items-center justify-between gap-3 py-2.5 text-xs ${
                          clickable
                            ? 'cursor-pointer hover:bg-[#FAFAF9] -mx-2 px-2 rounded-lg'
                            : ''
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          {item.type === 'tip_verified' && (
                            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#166534]" />
                          )}
                          {item.type === 'tip_pending' && (
                            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#92400E]" />
                          )}
                          {(item.type === 'tip_failed' ||
                            item.type === 'tip_refunded') && (
                            <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B91C1C]" />
                          )}
                          {item.type === 'webhook_failed' && (
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B91C1C]" />
                          )}
                          <div className="min-w-0">
                            <p className="font-medium text-[#141413] truncate">
                              {item.title}
                            </p>
                            <p className="text-[11px] text-[#78716C] truncate">
                              {item.subtitle} ·{' '}
                              {new Date(item.timestamp).toLocaleString(undefined, {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </p>
                          </div>
                        </div>

                        {item.amountMinor !== undefined && item.currencyCode && (
                          <span className="font-mono-tabular font-semibold text-[#141413] shrink-0">
                            {formatMinorAmount(item.amountMinor, item.currencyCode)}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </>
      )}

      {/* Creator Performance Breakdown Table — Clickable to Creator Analytics */}
      <section className="rounded-xl border border-[#E5E5E0] bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECECE6] px-5 py-4">
          <div>
            <h2 className="font-display text-lg font-medium text-[#141413]">
              Creator Performance
            </h2>
            <p className="text-xs text-[#57534E]">
              {restricted
                ? 'Active creator directory.'
                : 'Click any creator or their verified tip count to inspect full creator analytics and clickable transaction history.'}
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-[#ECECE6] bg-[#FAFAF9] text-xs font-medium text-[#57534E]">
                <th className="px-5 py-3">Creator</th>
                <th className="px-4 py-3">Status</th>
                {!restricted && (
                  <>
                    <th className="px-4 py-3 text-right">Verified Tips</th>
                    <th className="px-4 py-3 text-right">Gross (Range)</th>
                    <th className="px-4 py-3 text-right">Today · Month</th>
                    <th className="px-4 py-3 text-right">Supporters</th>
                    <th className="px-4 py-3 text-right">Trend</th>
                  </>
                )}
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0EFEA]">
              {data.creatorBreakdown.length === 0 ? (
                <tr>
                  <td
                    colSpan={restricted ? 3 : 8}
                    className="px-5 py-8 text-center text-sm text-[#57534E]"
                  >
                    No creators yet. Click &ldquo;Add Creator&rdquo; to publish your first page.
                  </td>
                </tr>
              ) : (
                data.creatorBreakdown.map((row) => (
                  <tr
                    key={row.creatorId}
                    onClick={() => {
                      if (!restricted) onOpenCreatorAnalytics(row.creatorId);
                    }}
                    className={!restricted ? 'cursor-pointer hover:bg-[#FAFAF9]' : ''}
                  >
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        <ResilientImage
                          src={row.primaryImageUrl}
                          alt={row.name}
                          fallbackLabel={row.name}
                          className="h-9 w-9 shrink-0 rounded-lg border border-[#E5E5E0]"
                        />
                        <div className="min-w-0">
                          <p className="font-medium text-[#141413] truncate">
                            {row.name}
                          </p>
                          <p className="font-mono-tabular text-[11px] text-[#78716C]">
                            /{row.slug}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs capitalize">
                      <span
                        className={
                          row.status === 'active'
                            ? 'font-medium text-[#166534]'
                            : 'text-[#78716C]'
                        }
                      >
                        {row.status}
                      </span>
                    </td>
                    {!restricted && (
                      <>
                        <td className="px-4 py-3.5 text-right font-mono-tabular">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenCreatorAnalytics(row.creatorId);
                            }}
                            className="font-semibold text-[#1B4332] underline-offset-4 hover:underline"
                          >
                            {row.successfulTips ?? 0} verified
                          </button>
                          <p className="text-[11px] text-[#78716C]">
                            {row.pendingTips ?? 0} pend · {row.failedTips ?? 0} fail
                          </p>
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono-tabular font-semibold text-[#141413]">
                          {formatCurrencyBreakdown(row.totalsByCurrency, '—')}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono-tabular text-[11px] text-[#57534E]">
                          <p>{formatCurrencyBreakdown(row.todayByCurrency, '0 today')}</p>
                          <p className="text-[#78716C]">
                            Mo: {formatCurrencyBreakdown(row.monthByCurrency, '0')}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono-tabular text-xs text-[#141413]">
                          {row.uniqueSupporters ?? 0}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono-tabular text-xs">
                          {row.trendPercent === null ||
                          row.trendPercent === undefined ? (
                            <span className="text-[#78716C]">—</span>
                          ) : row.trendPercent >= 0 ? (
                            <span className="inline-flex items-center gap-0.5 text-[#166534]">
                              <TrendingUp className="h-3.5 w-3.5" />+{row.trendPercent}%
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 text-[#B91C1C]">
                              <TrendingDown className="h-3.5 w-3.5" />
                              {row.trendPercent}%
                            </span>
                          )}
                        </td>
                      </>
                    )}
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-3">
                        {!restricted && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenCreatorAnalytics(row.creatorId);
                            }}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#1B4332] hover:underline"
                          >
                            <BarChart3 className="h-3.5 w-3.5" />
                            Details
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onNavigate(`/${row.slug}`);
                          }}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#57534E] hover:text-[#141413]"
                        >
                          Page
                          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {isOwner && !restricted && (
        <PrintableFinancialReport
          open={reportModalOpen}
          overview={data}
          api={api}
          onClose={() => setReportModalOpen(false)}
        />
      )}
    </div>
  );
}
