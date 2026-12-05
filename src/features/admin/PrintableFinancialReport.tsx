import { useState } from 'react';
import { Download, FileSpreadsheet, Printer, X } from 'lucide-react';
import type { AdminOverviewDTO, CurrencyTotalsDTO } from '../../types/index.ts';
import { formatMinorAmount } from '../../utils/currency.ts';

interface PrintableFinancialReportProps {
  open: boolean;
  overview: AdminOverviewDTO;
  api: ReturnType<typeof import('../../services/api.ts').createAdminApi>;
  onClose: () => void;
}

function formatCurrencyTotals(map?: Record<string, CurrencyTotalsDTO>): string {
  if (!map || Object.keys(map).length === 0) return 'None';
  return Object.entries(map)
    .map(([code, v]) => `${formatMinorAmount(v.grossMinor, code)} (${v.count})`)
    .join(' · ');
}

const REPORT_EXPORTS: Array<{
  type:
    | 'transactions'
    | 'daily'
    | 'monthly'
    | 'providers'
    | 'failed'
    | 'refunds'
    | 'supporters';
  label: string;
  desc: string;
}> = [
  {
    type: 'transactions',
    label: 'Complete Transactions CSV',
    desc: 'All transactions in the active date & currency filter',
  },
  {
    type: 'daily',
    label: 'Daily Revenue Summary CSV',
    desc: 'Verified totals grouped by day and currency',
  },
  {
    type: 'monthly',
    label: 'Monthly Revenue Summary CSV',
    desc: 'Verified totals grouped by month and currency',
  },
  {
    type: 'providers',
    label: 'Payment Provider Breakdown CSV',
    desc: 'Paystack vs PayPal volume, counts, and success rates',
  },
  {
    type: 'failed',
    label: 'Failed & Cancelled Payments CSV',
    desc: 'Incomplete checkout attempts for follow-up',
  },
  {
    type: 'refunds',
    label: 'Refunds Report CSV',
    desc: 'All refunded transactions',
  },
  {
    type: 'supporters',
    label: 'Supporters Directory CSV',
    desc: 'Deduplicated supporter records and verified totals',
  },
];

export function PrintableFinancialReport({
  open,
  overview,
  api,
  onClose,
}: PrintableFinancialReportProps) {
  const [downloading, setDownloading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleDownload = async (
    type: (typeof REPORT_EXPORTS)[number]['type']
  ) => {
    setDownloading(type);
    setError(null);
    try {
      await api.downloadReportCsv(type, {
        fromDate: overview.range.fromDate || undefined,
        toDate: overview.range.toDate || undefined,
        currencyCode: overview.range.currencyCode || undefined,
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Financial reports and print summary"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="print-sheet max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white p-5 sm:p-7 space-y-6">
        <div className="flex items-start justify-between gap-3 border-b border-[#ECECE6] pb-4">
          <div>
            <h2 className="font-display text-2xl font-medium text-[#141413]">
              Gratilo Financial Summary &amp; Exports
            </h2>
            <p className="font-mono-tabular text-xs text-[#57534E]">
              Period: {overview.range.fromDate || 'All time'} to{' '}
              {overview.range.toDate || 'Today'}
              {overview.range.currencyCode
                ? ` · Currency: ${overview.range.currencyCode}`
                : ' · All currencies (separated)'}
            </p>
          </div>
          <div className="no-print flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1B4332] px-3.5 text-xs font-semibold text-white hover:bg-[#143326]"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Report
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close reports modal"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#57534E] hover:bg-[#F4F4F2]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="no-print rounded-xl border border-[#DC2626]/25 bg-[#FEF2F2] px-4 py-3 text-xs font-medium text-[#991B1B]"
          >
            {error}
          </div>
        )}

        {/* Printable Summary Section */}
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] p-4 space-y-1">
              <p className="text-xs text-[#57534E]">Selected range verified gross</p>
              <p className="font-mono-tabular text-sm font-semibold text-[#141413]">
                {formatCurrencyTotals(overview.summary.rangeGrossByCurrency)}
              </p>
            </div>
            <div className="rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] p-4 space-y-1">
              <p className="text-xs text-[#57534E]">All-time verified gross</p>
              <p className="font-mono-tabular text-sm font-semibold text-[#141413]">
                {formatCurrencyTotals(overview.summary.totalGrossByCurrency)}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-[#E5E5E0]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#ECECE6] bg-[#FAFAF9] text-[#57534E]">
                <tr>
                  <th className="px-3.5 py-2.5 font-medium">Creator</th>
                  <th className="px-3.5 py-2.5 font-medium">Verified Tips</th>
                  <th className="px-3.5 py-2.5 font-medium">Verified Gross (by currency)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0EFEA]">
                {overview.creatorBreakdown.map((c) => (
                  <tr key={c.creatorId}>
                    <td className="px-3.5 py-2.5 font-medium text-[#141413]">{c.name}</td>
                    <td className="px-3.5 py-2.5 font-mono-tabular text-[#141413]">
                      {c.successfulTips ?? 0}
                    </td>
                    <td className="px-3.5 py-2.5 font-mono-tabular text-[#141413]">
                      {formatCurrencyTotals(c.totalsByCurrency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* CSV Exports Hub */}
        <div className="no-print space-y-3 border-t border-[#ECECE6] pt-4">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-[#1B4332]" />
            <h3 className="text-sm font-semibold text-[#141413]">
              Download Accounting CSV Exports
            </h3>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {REPORT_EXPORTS.map((rep) => (
              <button
                key={rep.type}
                type="button"
                disabled={downloading === rep.type}
                onClick={() => void handleDownload(rep.type)}
                className="flex items-center justify-between gap-3 rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] px-3.5 py-3 text-left transition-colors hover:border-[#1B4332]/40 hover:bg-white disabled:opacity-55"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#141413]">{rep.label}</p>
                  <p className="text-[11px] text-[#57534E]">{rep.desc}</p>
                </div>
                <Download className="h-4 w-4 shrink-0 text-[#1B4332]" />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
