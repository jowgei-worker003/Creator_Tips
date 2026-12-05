import { useCallback, useEffect, useState } from 'react';
import { Download, Flag, Save, Search, UserCheck, X } from 'lucide-react';
import type {
  CurrencyTotalsDTO,
  SupporterDetailDTO,
  SupporterSummaryDTO,
} from '../../types/index.ts';
import { formatMinorAmount } from '../../utils/currency.ts';

interface AdminSupportersTabProps {
  api: ReturnType<typeof import('../../services/api.ts').createAdminApi>;
  onSelectTransaction: (reference: string) => void;
}

function formatTotals(map: Record<string, CurrencyTotalsDTO>): string {
  const entries = Object.entries(map);
  if (entries.length === 0) return 'No verified tips yet';
  return entries
    .map(([code, v]) => formatMinorAmount(v.grossMinor, code))
    .join(' · ');
}

export function AdminSupportersTab({
  api,
  onSelectTransaction,
}: AdminSupportersTabProps) {
  const [supporters, setSupporters] = useState<SupporterSummaryDTO[]>([]);
  const [anonymousCount, setAnonymousCount] = useState(0);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Detail Drawer
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<SupporterDetailDTO | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [notesDraft, setNotesDraft] = useState('');
  const [flaggedDraft, setFlaggedDraft] = useState(false);
  const [savingNotes, setSavingNotes] = useState(false);

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getSupporters(search);
      setSupporters(res.supporters);
      setAnonymousCount(res.anonymousTransactionsCount);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [api, search]);

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  const openSupporterDetail = async (id: number) => {
    setSelectedId(id);
    setLoadingDetail(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.getSupporterDetail(id);
      setDetail(res);
      setNotesDraft(res.supporter.internalNotes || '');
      setFlaggedDraft(res.supporter.isFlagged);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleSaveSupporter = async () => {
    if (!selectedId) return;
    setSavingNotes(true);
    setError(null);
    try {
      const res = await api.updateSupporter(selectedId, {
        internalNotes: notesDraft,
        isFlagged: flaggedDraft,
      });
      setDetail(res.detail);
      setNotice('Supporter follow-up notes updated.');
      await loadDirectory();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingNotes(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-medium text-[#141413]">
            Supporters &amp; Customers
          </h1>
          <p className="text-xs text-[#57534E]">
            Deduplicated by verified or checkout email · {supporters.length} identified{' '}
            {supporters.length === 1 ? 'supporter' : 'supporters'} · {anonymousCount}{' '}
            anonymous {anonymousCount === 1 ? 'transaction' : 'transactions'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void api.downloadReportCsv('supporters')}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E5E5E0] bg-white px-4 text-xs font-semibold text-[#141413] hover:bg-[#F4F4F2]"
        >
          <Download className="h-3.5 w-3.5" />
          Export Supporters CSV
        </button>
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

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
        <input
          type="search"
          aria-label="Search supporters"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by supporter name, email, or note..."
          className="min-h-[42px] w-full rounded-xl border border-[#E5E5E0] bg-white pl-10 pr-4 text-sm text-[#141413] placeholder:text-[#8C877F] focus:border-[#1B4332] focus:outline-none"
        />
      </div>

      <div className="overflow-x-auto rounded-xl border border-[#E5E5E0] bg-white">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-12 animate-pulse rounded-lg bg-[#FAFAF9]" />
            ))}
          </div>
        ) : supporters.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <UserCheck className="mx-auto h-7 w-7 text-[#A8A29E]" />
            <p className="text-sm font-medium text-[#141413]">
              No identified supporters yet
            </p>
            <p className="mx-auto max-w-md text-xs text-[#57534E]">
              Supporters automatically appear here when they enter an email at checkout or when Paystack / PayPal returns verified payer details. Anonymous tips ({anonymousCount}) are never fabricated into fake customer records.
            </p>
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#ECECE6] bg-[#FAFAF9] text-[#57534E]">
              <tr>
                <th className="px-4 py-3 font-medium">Supporter</th>
                <th className="px-4 py-3 font-medium">Transactions</th>
                <th className="px-4 py-3 font-medium">Verified Totals</th>
                <th className="px-4 py-3 font-medium">Creators Supported</th>
                <th className="px-4 py-3 font-medium">Most Recent</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0EFEA]">
              {supporters.map((s) => (
                <tr
                  key={s.id}
                  onClick={() => void openSupporterDetail(s.id)}
                  className="cursor-pointer transition-colors hover:bg-[#FAFAF9]"
                >
                  <td className="px-4 py-3.5">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-[#141413]">{s.displayName}</span>
                      {s.isFlagged && (
                        <Flag className="h-3.5 w-3.5 text-[#B91C1C]" aria-label="Flagged" />
                      )}
                    </div>
                    <p className="font-mono-tabular text-[11px] text-[#57534E]">
                      {s.normalizedEmail || 'No email'}
                    </p>
                  </td>
                  <td className="px-4 py-3.5 font-mono-tabular text-[#141413]">
                    {s.verifiedCount} verified / {s.transactionCount} total
                  </td>
                  <td className="px-4 py-3.5 font-mono-tabular font-semibold text-[#141413]">
                    {formatTotals(s.totalsByCurrency)}
                  </td>
                  <td className="px-4 py-3.5 text-[#57534E]">
                    {s.creatorsSupported.length > 0
                      ? s.creatorsSupported.map((c) => c.name).join(', ')
                      : '—'}
                  </td>
                  <td className="px-4 py-3.5 font-mono-tabular text-[#57534E] whitespace-nowrap">
                    {s.mostRecentTransactionAt
                      ? new Date(s.mostRecentTransactionAt).toLocaleDateString()
                      : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Supporter Detail Slide-over */}
      {selectedId !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Supporter details"
          className="fixed inset-0 z-40 flex justify-end bg-black/45 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedId(null);
          }}
        >
          <div className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E5E5E0] px-5 py-4 sm:px-6">
              <div>
                <h2 className="font-display text-xl font-medium text-[#141413]">
                  {detail?.supporter.displayName || 'Supporter Profile'}
                </h2>
                <p className="font-mono-tabular text-xs text-[#57534E]">
                  {detail?.supporter.normalizedEmail || ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                aria-label="Close supporter profile"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#57534E] hover:bg-[#F4F4F2]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6 space-y-6">
              {loadingDetail || !detail ? (
                <div className="h-40 animate-pulse rounded-xl bg-[#FAFAF9]" />
              ) : (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] p-4 space-y-1">
                      <p className="text-xs text-[#57534E]">Verified totals</p>
                      <p className="font-mono-tabular text-sm font-semibold text-[#141413]">
                        {formatTotals(detail.supporter.totalsByCurrency)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] p-4 space-y-1">
                      <p className="text-xs text-[#57534E]">Activity</p>
                      <p className="font-mono-tabular text-sm font-semibold text-[#141413]">
                        {detail.supporter.verifiedCount} verified ·{' '}
                        {detail.supporter.transactionCount} total
                      </p>
                    </div>
                  </div>

                  {/* Editable Owner Follow-Up Notes */}
                  <div className="space-y-3 rounded-xl border border-[#E5E5E0] p-4">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="supporter-notes"
                        className="text-xs font-semibold uppercase tracking-wide text-[#57534E]"
                      >
                        Internal follow-up notes
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#991B1B]">
                        <input
                          type="checkbox"
                          checked={flaggedDraft}
                          onChange={(e) => setFlaggedDraft(e.target.checked)}
                          className="h-4 w-4 rounded accent-[#B91C1C]"
                        />
                        Flag supporter
                      </label>
                    </div>
                    <textarea
                      id="supporter-notes"
                      rows={3}
                      value={notesDraft}
                      onChange={(e) => setNotesDraft(e.target.value)}
                      placeholder="Private customer support notes, VIP context, or dispute tracking..."
                      className="w-full rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] p-3 text-xs focus:border-[#1B4332] focus:bg-white focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={savingNotes}
                      onClick={() => void handleSaveSupporter()}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1B4332] px-4 text-xs font-semibold text-white hover:bg-[#143326] disabled:opacity-55"
                    >
                      <Save className="h-3.5 w-3.5" />
                      {savingNotes ? 'Saving...' : 'Save Notes'}
                    </button>
                  </div>

                  {/* Complete Clickable Transaction History */}
                  <div className="space-y-2.5">
                    <h3 className="font-display text-lg font-medium text-[#141413]">
                      Transaction History ({detail.transactions.length})
                    </h3>
                    <div className="divide-y divide-[#F0EFEA] rounded-xl border border-[#E5E5E0]">
                      {detail.transactions.map((tx) => (
                        <button
                          key={tx.id}
                          type="button"
                          onClick={() => onSelectTransaction(tx.reference)}
                          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-xs hover:bg-[#FAFAF9]"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-[#141413]">
                              {tx.paymentDescription}
                            </p>
                            <p className="font-mono-tabular text-[11px] text-[#78716C] truncate">
                              {tx.reference} ·{' '}
                              {new Date(tx.createdAt).toLocaleDateString()}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="font-mono-tabular font-semibold text-[#141413]">
                              {formatMinorAmount(tx.grossAmountMinor, tx.currencyCode)}
                            </p>
                            <p
                              className={`text-[11px] font-medium capitalize ${
                                tx.status === 'succeeded'
                                  ? 'text-[#166534]'
                                  : tx.status === 'pending'
                                    ? 'text-[#92400E]'
                                    : 'text-[#B91C1C]'
                              }`}
                            >
                              {tx.status === 'succeeded' ? 'Verified' : tx.status}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
