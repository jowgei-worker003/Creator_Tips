import type {
  CurrencyTotalsDTO,
  ProviderPerformanceDTO,
  RevenueTimeSeriesPointDTO,
} from '../types/index.ts';
import { getCurrencySortRank } from '../utils/currency.ts';

export type DateRangePreset =
  | 'today'
  | '7d'
  | '30d'
  | 'this_month'
  | 'last_month'
  | '12m'
  | 'all'
  | 'custom';

export interface TxAnalyticsInput {
  id: number;
  creatorId: number;
  supporterId: number | null;
  supporterEmail: string;
  providerPayerEmail: string;
  supporterName: string;
  isAnonymous: boolean;
  status: string;
  providerCode: string;
  currencyCode: string;
  grossAmountMinor: number;
  providerFeeMinor: number;
  netAmountMinor: number;
  isFlagged: boolean;
  createdAt: Date;
}

export function resolveDateRangeWindow(params: {
  preset?: string;
  fromDate?: string;
  toDate?: string;
  now?: Date;
}): {
  preset: DateRangePreset;
  start: Date | null;
  end: Date;
  previousStart: Date | null;
  previousEnd: Date | null;
} {
  const now = params.now ? new Date(params.now.getTime()) : new Date();
  const endOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    23,
    59,
    59,
    999
  );
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    0,
    0,
    0,
    0
  );

  const rawPreset = (params.preset || '30d').toLowerCase() as DateRangePreset;

  if (rawPreset === 'custom' && (params.fromDate || params.toDate)) {
    const start = params.fromDate ? new Date(`${params.fromDate}T00:00:00`) : null;
    const end = params.toDate ? new Date(`${params.toDate}T23:59:59.999`) : endOfToday;
    const validStart = start && !Number.isNaN(start.getTime()) ? start : null;
    const validEnd = !Number.isNaN(end.getTime()) ? end : endOfToday;
    let previousStart: Date | null = null;
    let previousEnd: Date | null = null;
    if (validStart) {
      const span = Math.max(86_400_000, validEnd.getTime() - validStart.getTime());
      previousEnd = new Date(validStart.getTime() - 1);
      previousStart = new Date(validStart.getTime() - span);
    }
    return { preset: 'custom', start: validStart, end: validEnd, previousStart, previousEnd };
  }

  switch (rawPreset) {
    case 'today': {
      const prevStart = new Date(startOfToday.getTime() - 86_400_000);
      const prevEnd = new Date(startOfToday.getTime() - 1);
      return {
        preset: 'today',
        start: startOfToday,
        end: endOfToday,
        previousStart: prevStart,
        previousEnd: prevEnd,
      };
    }
    case '7d': {
      const start = new Date(startOfToday.getTime() - 6 * 86_400_000);
      const prevEnd = new Date(start.getTime() - 1);
      const prevStart = new Date(start.getTime() - 7 * 86_400_000);
      return { preset: '7d', start, end: endOfToday, previousStart: prevStart, previousEnd: prevEnd };
    }
    case 'this_month': {
      const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      const prevStart = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
      const prevEnd = new Date(start.getTime() - 1);
      return {
        preset: 'this_month',
        start,
        end: endOfToday,
        previousStart: prevStart,
        previousEnd: prevEnd,
      };
    }
    case 'last_month': {
      const start = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
      const end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
      const prevStart = new Date(now.getFullYear(), now.getMonth() - 2, 1, 0, 0, 0, 0);
      const prevEnd = new Date(start.getTime() - 1);
      return {
        preset: 'last_month',
        start,
        end,
        previousStart: prevStart,
        previousEnd: prevEnd,
      };
    }
    case '12m': {
      const start = new Date(now.getFullYear(), now.getMonth() - 11, 1, 0, 0, 0, 0);
      const prevStart = new Date(now.getFullYear(), now.getMonth() - 23, 1, 0, 0, 0, 0);
      const prevEnd = new Date(start.getTime() - 1);
      return {
        preset: '12m',
        start,
        end: endOfToday,
        previousStart: prevStart,
        previousEnd: prevEnd,
      };
    }
    case 'all':
      return {
        preset: 'all',
        start: null,
        end: endOfToday,
        previousStart: null,
        previousEnd: null,
      };
    case '30d':
    default: {
      const start = new Date(startOfToday.getTime() - 29 * 86_400_000);
      const prevEnd = new Date(start.getTime() - 1);
      const prevStart = new Date(start.getTime() - 30 * 86_400_000);
      return { preset: '30d', start, end: endOfToday, previousStart: prevStart, previousEnd: prevEnd };
    }
  }
}

/**
 * Aggregates transactions STRICTLY grouped by currency code.
 * Never combines different currencies (e.g., USD and KES) into a single scalar total.
 */
export function aggregateTotalsByCurrency(
  rows: Array<{
    currencyCode: string;
    grossAmountMinor: number;
    providerFeeMinor: number;
    netAmountMinor: number;
  }>
): Record<string, CurrencyTotalsDTO> {
  const raw: Record<string, CurrencyTotalsDTO> = {};
  for (const tx of rows) {
    const code = tx.currencyCode.toUpperCase();
    const entry = raw[code] || {
      grossMinor: 0,
      feesMinor: 0,
      netMinor: 0,
      count: 0,
      averageMinor: 0,
    };
    entry.grossMinor += tx.grossAmountMinor;
    entry.feesMinor += tx.providerFeeMinor;
    entry.netMinor +=
      tx.netAmountMinor || Math.max(0, tx.grossAmountMinor - tx.providerFeeMinor);
    entry.count += 1;
    entry.averageMinor = Math.round(entry.grossMinor / entry.count);
    raw[code] = entry;
  }

  // Return keys sorted in canonical display order (USD, EUR, GBP, KES, ...)
  const sortedKeys = Object.keys(raw).sort(
    (a, b) => getCurrencySortRank(a) - getCurrencySortRank(b) || a.localeCompare(b)
  );
  const ordered: Record<string, CurrencyTotalsDTO> = {};
  for (const k of sortedKeys) {
    ordered[k] = raw[k];
  }
  return ordered;
}

export function extractAverageByCurrency(
  totals: Record<string, CurrencyTotalsDTO>
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [code, entry] of Object.entries(totals)) {
    if (entry.count > 0) {
      out[code] = Math.round(entry.grossMinor / entry.count);
    }
  }
  return out;
}

/**
 * Counts distinct supporters across verified transactions using supporterId,
 * normalized email, or non-anonymous display name, falling back to unique transaction ID
 * for unlinked anonymous tips so counts never collapse distinct anonymous supporters into 1.
 */
export function countUniqueSupporters(rows: TxAnalyticsInput[]): number {
  const keys = new Set<string>();
  for (const tx of rows) {
    if (tx.supporterId) {
      keys.add(`supporter:${tx.supporterId}`);
    } else if (tx.providerPayerEmail) {
      keys.add(`email:${tx.providerPayerEmail.trim().toLowerCase()}`);
    } else if (tx.supporterEmail) {
      keys.add(`email:${tx.supporterEmail.trim().toLowerCase()}`);
    } else if (!tx.isAnonymous && tx.supporterName && tx.supporterName.toLowerCase() !== 'supporter') {
      keys.add(`name:${tx.supporterName.trim().toLowerCase()}`);
    } else {
      keys.add(`anon-tx:${tx.id}`);
    }
  }
  return keys.size;
}

export function buildProviderBreakdown(
  rows: TxAnalyticsInput[]
): ProviderPerformanceDTO[] {
  const defs: Array<{ code: 'paystack' | 'paypal' | 'paypal_hosted'; label: string }> = [
    { code: 'paystack', label: 'Paystack' },
    { code: 'paypal', label: 'PayPal REST API' },
    { code: 'paypal_hosted', label: 'PayPal Hosted Checkout' },
  ];

  return defs.map(({ code, label }) => {
    const providerRows = rows.filter((t) => t.providerCode === code);
    const verified = providerRows.filter((t) => t.status === 'succeeded');
    const pending = providerRows.filter((t) => t.status === 'pending');
    const failed = providerRows.filter(
      (t) => t.status === 'failed' || t.status === 'cancelled'
    );
    const refunded = providerRows.filter((t) => t.status === 'refunded');

    return {
      providerCode: code,
      displayName: label,
      verifiedCount: verified.length,
      pendingCount: pending.length,
      failedCount: failed.length,
      refundedCount: refunded.length,
      volumeByCurrency: aggregateTotalsByCurrency(verified),
    };
  });
}

function formatDayKey(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function formatMonthKey(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${yyyy}-${mm}`;
}

export function buildRevenueTimeSeries(params: {
  succeededTransactions: TxAnalyticsInput[];
  preset: DateRangePreset;
  start: Date | null;
  end: Date;
}): RevenueTimeSeriesPointDTO[] {
  const { succeededTransactions, preset, start, end } = params;

  // Hourly buckets for 'today'
  if (preset === 'today') {
    const buckets: RevenueTimeSeriesPointDTO[] = [];
    for (let h = 0; h < 24; h += 2) {
      const key = `${String(h).padStart(2, '0')}:00`;
      buckets.push({ bucket: key, label: `${String(h).padStart(2, '0')}h`, byCurrency: {} });
    }
    for (const tx of succeededTransactions) {
      const idx = Math.min(11, Math.floor(tx.createdAt.getHours() / 2));
      const code = tx.currencyCode.toUpperCase();
      const curr = buckets[idx].byCurrency[code] || { grossMinor: 0, count: 0 };
      curr.grossMinor += tx.grossAmountMinor;
      curr.count += 1;
      buckets[idx].byCurrency[code] = curr;
    }
    return buckets;
  }

  // Monthly buckets for '12m' or 'all' (when span > 90 days)
  const useMonthly =
    preset === '12m' ||
    (preset === 'all' && succeededTransactions.length > 0) ||
    (start !== null && end.getTime() - start.getTime() > 95 * 86_400_000);

  if (useMonthly) {
    const startMonth = start
      ? new Date(start.getFullYear(), start.getMonth(), 1)
      : new Date(end.getFullYear(), end.getMonth() - 11, 1);
    const buckets: RevenueTimeSeriesPointDTO[] = [];
    const byKey = new Map<string, RevenueTimeSeriesPointDTO>();

    const cursor = new Date(startMonth.getFullYear(), startMonth.getMonth(), 1);
    let safety = 0;
    while (cursor <= end && safety < 24) {
      const key = formatMonthKey(cursor);
      const label = cursor.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
      const pt: RevenueTimeSeriesPointDTO = { bucket: key, label, byCurrency: {} };
      buckets.push(pt);
      byKey.set(key, pt);
      cursor.setMonth(cursor.getMonth() + 1);
      safety++;
    }

    for (const tx of succeededTransactions) {
      const key = formatMonthKey(tx.createdAt);
      const pt = byKey.get(key);
      if (!pt) continue;
      const code = tx.currencyCode.toUpperCase();
      const curr = pt.byCurrency[code] || { grossMinor: 0, count: 0 };
      curr.grossMinor += tx.grossAmountMinor;
      curr.count += 1;
      pt.byCurrency[code] = curr;
    }
    return buckets;
  }

  // Daily buckets (7d, 30d, this_month, last_month, short custom)
  const effectiveStart =
    start || new Date(end.getTime() - 29 * 86_400_000);
  const buckets: RevenueTimeSeriesPointDTO[] = [];
  const byKey = new Map<string, RevenueTimeSeriesPointDTO>();

  const cursor = new Date(
    effectiveStart.getFullYear(),
    effectiveStart.getMonth(),
    effectiveStart.getDate()
  );
  const lastDay = new Date(end.getFullYear(), end.getMonth(), end.getDate());
  let safety = 0;
  while (cursor <= lastDay && safety < 96) {
    const key = formatDayKey(cursor);
    const label = cursor.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const pt: RevenueTimeSeriesPointDTO = { bucket: key, label, byCurrency: {} };
    buckets.push(pt);
    byKey.set(key, pt);
    cursor.setDate(cursor.getDate() + 1);
    safety++;
  }

  for (const tx of succeededTransactions) {
    const key = formatDayKey(tx.createdAt);
    const pt = byKey.get(key);
    if (!pt) continue;
    const code = tx.currencyCode.toUpperCase();
    const curr = pt.byCurrency[code] || { grossMinor: 0, count: 0 };
    curr.grossMinor += tx.grossAmountMinor;
    curr.count += 1;
    pt.byCurrency[code] = curr;
  }

  return buckets;
}

export function computeCountTrendPercent(currentCount: number, previousCount: number): number | null {
  if (previousCount === 0 && currentCount === 0) return 0;
  if (previousCount === 0) return 100;
  return Math.round(((currentCount - previousCount) / previousCount) * 100);
}
