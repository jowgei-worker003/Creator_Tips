import { useCallback, useEffect, useState } from 'react';
import { Download, Flag, RefreshCw, RotateCcw } from 'lucide-react';
import type {
  AdminCreatorDTO,
  AdminTransactionDTO,
  AuthActorDTO,
} from '../../types/index.ts';
import { formatMinorAmount } from '../../utils/currency.ts';
import { getProviderDisplayLabel } from '../../utils/paymentRecovery.ts';
import type { TransactionDrilldownFilter } from './AdminOverviewTab.tsx';

interface AdminTransactionsTabProps {
  actor: AuthActorDTO;
  api: ReturnType<typeof import('../../services/api.ts').createAdminApi>;
  initialFilter?: TransactionDrilldownFilter | null;
  refreshKey?: number;
  onSelectTransaction: (reference: string) => void;
  onOpenCreatorAnalytics?: (creatorId: number) => void;
}

export function AdminTransactionsTab({
  actor,
  api,
  initialFilter,
  refreshKey = 0,
  onSelectTransaction,
  onOpenCreatorAnalytics,
}: AdminTransactionsTabProps) {
  const [items, setItems] = useState<AdminTransactionDTO[]>([]);
  const [creators, setCreators] = useState<AdminCreatorDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [creatorId, setCreatorId] = useState(
    initialFilter?.creatorId ? String(initialFilter.creatorId) : ''
  );
  const [providerCode, setProviderCode] = useState(initialFilter?.providerCode || '');
  const [currencyCode, setCurrencyCode] = useState(initialFilter?.currencyCode || '');
  const [status, setStatus] = useState(initialFilter?.status || '');
  const [flaggedOnly, setFlaggedOnly] = useState(Boolean(initialFilter?.flaggedOnly));
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'amount_desc' | 'amount_asc'>(
    'newest'
  );
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  useEffect(() => {
    if (!initialFilter) return;
    setCreatorId(initialFilter.creatorId ? String(initialFilter.creatorId) : '');
    setProviderCode(initialFilter.providerCode || '');
    setCurrencyCode(initialFilter.currencyCode || '');
    setStatus(initialFilter.status || '');
    setFlaggedOnly(Boolean(initialFilter.flaggedOnly));
    setPage(1);
  }, [initialFilter]);

  const pageSize = 20;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [txRes, creatorRes] = await Promise.all([
        api.getTransactions({
          search,
          creatorId: creatorId ? Number(creatorId) : undefined,
          providerCode: providerCode || undefined,
          currencyCode: currencyCode || undefined,
          status: status || undefined,
          flaggedOnly: flaggedOnly ? 'true' : undefined,
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
          sortBy,
          page,
          pageSize,
        }),
        api.getCreators(),
      ]);
      setItems(txRes.items);
      setTotal(txRes.total);
      setCreators(creatorRes.creators);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [
    api,
    search,
    creatorId,
    providerCode,
    currencyCode,
    status,
    flaggedOnly,
    fromDate,
    toDate,
    sortBy,
    page,
    refreshKey,
  ]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleExportCsv = async () => {
    try {
      await api.downloadTransactionsCsv({
        search,
        creatorId: creatorId ? Number(creatorId) : undefined,
        providerCode: providerCode || undefined,
        currencyCode: currencyCode || undefined,
        status: status || undefined,
        flaggedOnly: flaggedOnly ? 'true' : undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
      });
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleReconcile = async (reference: string) => {
    setError(null);
    setNotice(null);
    try {
      const res = await api.reconcileTransaction(reference);
      setNotice(`Reconciled ${reference}: status is now "${res.transaction.status}".`);
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const resetFilters = () => {
    setSearch('');
    setCreatorId('');
    setProviderCode('');
    setCurrencyCode('');
    setStatus('');
    setFlaggedOnly(false);
    setSortBy('newest');
    setFromDate('');
    setToDate('');
    setPage(1);
  };

  const hasActiveFilters = Boolean(
    search ||
      creatorId ||
      providerCode ||
      currencyCode ||
      status ||
      flaggedOnly ||
      fromDate ||
      toDate
  );

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-medium text-[#141413]">
            Transactions
          </h1>
          <p className="text-xs text-[#57534E]">
            {total} matching transactions · Click any row to inspect full payment, customer, verification, and audit details.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E5E5E0] bg-white px-3.5 text-xs font-medium text-[#57534E] hover:bg-[#F4F4F2]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Clear filters
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleExportCsv()}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#E5E5E0] bg-white px-4 text-xs font-semibold text-[#141413] hover:bg-[#F4F4F2]"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export CSV
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-[#1B4332]/20 bg-[#F0FDF4] px-4 py-3 text-xs font-medium text-[#166534]">
          {notice}
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#DC2626]/25 bg-[#FEF2F2] px-4 py-3 text-xs font-medium text-[#991B1B]"
        >
          {error}
        </div>
      )}

      {/* Filter Bar */}
      <div className="space-y-3 rounded-xl border border-[#E5E5E0] bg-white p-4">
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
          <input
            type="search"
            aria-label="Search transactions"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search ref, payer, email, creator, message..."
            className="min-h-[40px] rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] px-3 text-xs focus:border-[#1B4332] focus:bg-white focus:outline-none lg:col-span-2"
          />

          <select
            aria-label="Filter by creator"
            value={creatorId}
            onChange={(e) => {
              setCreatorId(e.target.value);
              setPage(1);
            }}
            className="min-h-[40px] rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] px-2.5 text-xs"
          >
            <option value="">All creators</option>
            {creators.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by provider"
            value={providerCode}
            onChange={(e) => {
              setProviderCode(e.target.value);
              setPage(1);
            }}
            className="min-h-[40px] rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] px-2.5 text-xs"
          >
            <option value="">All providers</option>
            <option value="paystack">Paystack</option>
            <option value="paypal">PayPal REST API</option>
            <option value="paypal_hosted">PayPal Hosted Checkout</option>
          </select>

          <select
            aria-label="Filter by currency"
            value={currencyCode}
            onChange={(e) => {
              setCurrencyCode(e.target.value);
              setPage(1);
            }}
            className="min-h-[40px] rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] px-2.5 text-xs"
          >
            <option value="">All currencies</option>
            {['USD', 'EUR', 'GBP', 'KES'].map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className="min-h-[40px] rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] px-2.5 text-xs"
          >
            <option value="">All statuses</option>
            <option value="succeeded">Verified</option>
            <option value="pending">Pending</option>
            <option value="failed">Failed</option>
            <option value="cancelled">Cancelled</option>
            <option value="failed_or_cancelled">Failed &amp; Cancelled</option>
            <option value="refunded">Refunded</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1 border-t border-[#F4F4F2]">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              aria-label="From date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
              className="min-h-[36px] rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] px-2.5 text-xs"
            />
            <span className="text-xs text-[#78716C]">to</span>
            <input
              type="date"
              aria-label="To date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
              className="min-h-[36px] rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] px-2.5 text-xs"
            />

            <label className="ml-1 inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 text-xs font-medium text-[#991B1B]">
              <input
                type="checkbox"
                checked={flaggedOnly}
                onChange={(e) => {
                  setFlaggedOnly(e.target.checked);
                  setPage(1);
                }}
                className="h-4 w-4 rounded accent-[#B91C1C]"
              />
              Flagged only
            </label>
          </div>

          <select
            aria-label="Sort transactions"
            value={sortBy}
            onChange={(e) => {
              setSortBy(
                e.target.value as 'newest' | 'oldest' | 'amount_desc' | 'amount_asc'
              );
              setPage(1);
            }}
            className="min-h-[36px] rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] px-2.5 text-xs"
          >
            <option value="newest">Sort: Newest first</option>
            <option value="oldest">Sort: Oldest first</option>
            <option value="amount_desc">Sort: Highest amount</option>
            <option value="amount_asc">Sort: Lowest amount</option>
          </select>
        </div>
      </div>

      {/* Ledger Table */}
      <div className="overflow-hidden rounded-xl border border-[#E5E5E0] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-[#ECECE6] bg-[#FAFAF9] text-xs font-medium text-[#57534E]">
                <th className="px-4 py-3">Description &amp; Reference</th>
                <th className="px-4 py-3">Creator</th>
                <th className="px-4 py-3">Supporter</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3">Provider</th>
                <th className="px-4 py-3">Status</th>
                {actor.role === 'owner' && (
                  <th className="px-4 py-3 text-right">Action</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0EFEA]">
              {loading ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-8 text-center text-sm text-[#57534E]"
                  >
                    Loading transactions...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-10 text-center text-sm text-[#57534E]"
                  >
                    No transactions match these filters.
                  </td>
                </tr>
              ) : (
                items.map((tx) => (
                  <tr
                    key={tx.id}
                    onClick={() => onSelectTransaction(tx.reference)}
                    className="cursor-pointer transition-colors hover:bg-[#FAFAF9]"
                  >
                    <td className="px-4 py-3 align-top">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-semibold text-[#141413]">
                          {tx.paymentDescription}
                        </p>
                        {tx.isFlagged && (
                          <Flag
                            className="h-3.5 w-3.5 shrink-0 text-[#B91C1C]"
                            aria-label="Flagged"
                          />
                        )}
                      </div>
                      <p className="font-mono-tabular text-[11px] text-[#57534E]">
                        {tx.reference}
                      </p>
                      <p className="font-mono-tabular text-[11px] text-[#78716C]">
                        {new Date(tx.createdAt).toLocaleString()}
                      </p>
                    </td>
                    <td className="px-4 py-3 align-top">
                      {onOpenCreatorAnalytics ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenCreatorAnalytics(tx.creatorId);
                          }}
                          className="font-medium text-[#141413] hover:text-[#1B4332] hover:underline text-left"
                        >
                          {tx.creatorName}
                        </button>
                      ) : (
                        <p className="font-medium text-[#141413]">{tx.creatorName}</p>
                      )}
                      <p className="text-[11px] text-[#78716C]">
                        {tx.categoryNameSnapshot}
                      </p>
                    </td>
                    <td className="max-w-[200px] px-4 py-3 align-top text-xs text-[#57534E]">
                      <p className="font-medium text-[#141413] truncate">
                        {tx.supporterDisplayLabel}
                      </p>
                      {(tx.supporterEmail || tx.providerPayerEmail) && (
                        <p className="font-mono-tabular text-[11px] text-[#78716C] truncate">
                          {tx.supporterEmail || tx.providerPayerEmail}
                        </p>
                      )}
                      {tx.message && (
                        <p className="line-clamp-1 italic text-[#57534E]">
                          &ldquo;{tx.message}&rdquo;
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right align-top font-mono-tabular whitespace-nowrap">
                      <p className="font-semibold text-[#141413]">
                        {formatMinorAmount(tx.grossAmountMinor, tx.currencyCode)}{' '}
                        <span className="text-[11px] font-normal text-[#78716C]">
                          {tx.currencyCode}
                        </span>
                      </p>
                      {tx.providerFeeMinor > 0 && (
                        <p className="text-[11px] text-[#78716C]">
                          Net {formatMinorAmount(tx.netAmountMinor, tx.currencyCode)}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-[#57534E]">
                      <p className="font-medium text-[#141413]">
                        {getProviderDisplayLabel(tx.providerCode)}
                      </p>
                      <p className="text-[11px] capitalize text-[#78716C]">
                        {tx.paymentMethod.replace(/_/g, ' ')}
                      </p>
                    </td>
                    <td className="px-4 py-3 align-top text-xs">
                      <span
                        className={`font-semibold capitalize ${
                          tx.status === 'succeeded'
                            ? 'text-[#166534]'
                            : tx.status === 'pending'
                              ? 'text-[#92400E]'
                              : tx.status === 'failed' || tx.status === 'cancelled'
                                ? 'text-[#B91C1C]'
                                : 'text-[#57534E]'
                        }`}
                      >
                        {tx.status === 'succeeded'
                          ? 'Verified'
                          : tx.status.replace(/_/g, ' ')}
                      </span>
                      <p className="text-[11px] text-[#78716C]">
                        {tx.verificationSource === 'none'
                          ? 'Unverified'
                          : tx.verificationSource.replace(/_/g, ' ')}
                      </p>
                    </td>
                    {actor.role === 'owner' && (
                      <td className="px-4 py-3 text-right align-top">
                        {(tx.providerCode === 'paystack' ||
                          tx.providerCode === 'paypal') &&
                          tx.status === 'pending' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleReconcile(tx.reference);
                              }}
                              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#E5E5E0] bg-white px-2.5 text-xs font-medium text-[#1B4332] hover:bg-[#F4F4F2]"
                            >
                              <RefreshCw className="h-3 w-3" />
                              Verify
                            </button>
                          )}
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between border-t border-[#ECECE6] px-4 py-3 text-xs text-[#57534E]">
          <span>
            Page {page} of {totalPages} ({total} total)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="min-h-[34px] rounded-lg border border-[#E5E5E0] px-3 disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="min-h-[34px] rounded-lg border border-[#E5E5E0] px-3 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
