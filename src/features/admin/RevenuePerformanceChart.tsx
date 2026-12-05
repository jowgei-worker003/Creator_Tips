import { useMemo, useState } from 'react';
import type { RevenueTimeSeriesPointDTO } from '../../types/index.ts';
import { formatMinorAmount, sortCurrenciesForDisplay } from '../../utils/currency.ts';

interface RevenuePerformanceChartProps {
  timeSeries: RevenueTimeSeriesPointDTO[];
  availableCurrencies: string[];
  activeCurrencyFilter: string | null;
}

export function RevenuePerformanceChart({
  timeSeries,
  availableCurrencies,
  activeCurrencyFilter,
}: RevenuePerformanceChartProps) {
  const sortedCurrencies = useMemo(() => {
    const codes = Array.from(
      new Set([
        ...availableCurrencies,
        ...timeSeries.flatMap((pt) => Object.keys(pt.byCurrency)),
      ])
    ).map((code) => ({ code }));
    return sortCurrenciesForDisplay(codes).map((c) => c.code);
  }, [availableCurrencies, timeSeries]);

  const [selectedCurrency, setSelectedCurrency] = useState<string>(
    () => activeCurrencyFilter || sortedCurrencies[0] || 'USD'
  );

  const effectiveCurrency =
    activeCurrencyFilter ||
    (sortedCurrencies.includes(selectedCurrency)
      ? selectedCurrency
      : sortedCurrencies[0] || 'USD');

  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const chartData = useMemo(() => {
    return timeSeries.map((pt) => {
      const entry = pt.byCurrency[effectiveCurrency];
      return {
        bucket: pt.bucket,
        label: pt.label,
        grossMinor: entry?.grossMinor ?? 0,
        count: entry?.count ?? 0,
      };
    });
  }, [timeSeries, effectiveCurrency]);

  const maxMinor = useMemo(
    () => Math.max(0, ...chartData.map((d) => d.grossMinor)),
    [chartData]
  );

  const totalRangeMinor = useMemo(
    () => chartData.reduce((sum, d) => sum + d.grossMinor, 0),
    [chartData]
  );

  const totalRangeCount = useMemo(
    () => chartData.reduce((sum, d) => sum + d.count, 0),
    [chartData]
  );

  const activePoint = hoveredIdx !== null ? chartData[hoveredIdx] : null;

  return (
    <section className="rounded-xl border border-[#E5E5E0] bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-medium text-[#141413]">
            Verified Revenue Performance
          </h2>
          <p className="text-xs text-[#57534E]">
            {activePoint ? (
              <span className="font-mono-tabular text-[#141413]">
                {activePoint.label}:{' '}
                <strong>
                  {formatMinorAmount(activePoint.grossMinor, effectiveCurrency)}
                </strong>{' '}
                ({activePoint.count} verified {activePoint.count === 1 ? 'tip' : 'tips'})
              </span>
            ) : (
              <span>
                {formatMinorAmount(totalRangeMinor, effectiveCurrency)} across{' '}
                {totalRangeCount} verified {totalRangeCount === 1 ? 'tip' : 'tips'} in{' '}
                {effectiveCurrency} (currencies are never combined)
              </span>
            )}
          </p>
        </div>

        {!activeCurrencyFilter && sortedCurrencies.length > 1 && (
          <div
            role="group"
            aria-label="Chart currency"
            className="inline-flex items-center gap-1 rounded-lg bg-[#F4F4F2] p-1"
          >
            {sortedCurrencies.map((code) => {
              const active = code === effectiveCurrency;
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => setSelectedCurrency(code)}
                  className={`min-h-[30px] rounded-md px-2.5 font-mono-tabular text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[#1B4332] text-white'
                      : 'text-[#57534E] hover:text-[#141413]'
                  }`}
                >
                  {code}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {chartData.length === 0 || maxMinor === 0 ? (
        <div className="flex h-44 flex-col items-center justify-center rounded-lg bg-[#FAFAF9] text-center px-4">
          <p className="text-sm font-medium text-[#57534E]">
            No verified {effectiveCurrency} transactions in this period
          </p>
          <p className="mt-1 text-xs text-[#78716C]">
            Switch currency or expand the date range above to inspect revenue trends.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="relative h-48 w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${Math.max(560, chartData.length * 36)} 180`}
              className="h-full w-full min-w-[420px]"
              role="img"
              aria-label={`Verified revenue chart in ${effectiveCurrency}`}
            >
              {/* Subtle horizontal gridlines */}
              {[0.25, 0.5, 0.75, 1].map((ratio) => {
                const y = 152 - ratio * 132;
                return (
                  <line
                    key={ratio}
                    x1={0}
                    x2={Math.max(560, chartData.length * 36)}
                    y1={y}
                    y2={y}
                    stroke="#F0EFEA"
                    strokeWidth={1}
                  />
                );
              })}

              {chartData.map((pt, idx) => {
                const totalWidth = Math.max(560, chartData.length * 36);
                const slotWidth = totalWidth / chartData.length;
                const barWidth = Math.min(28, Math.max(8, slotWidth * 0.58));
                const x = idx * slotWidth + (slotWidth - barWidth) / 2;
                const barHeight =
                  pt.grossMinor > 0
                    ? Math.max(6, (pt.grossMinor / maxMinor) * 132)
                    : 2;
                const y = 152 - barHeight;
                const isHovered = hoveredIdx === idx;
                const showTick =
                  chartData.length <= 12 ||
                  idx === 0 ||
                  idx === chartData.length - 1 ||
                  idx % Math.ceil(chartData.length / 8) === 0;

                return (
                  <g
                    key={pt.bucket}
                    tabIndex={0}
                    role="button"
                    aria-label={`${pt.label}: ${formatMinorAmount(
                      pt.grossMinor,
                      effectiveCurrency
                    )}, ${pt.count} verified tips`}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    onFocus={() => setHoveredIdx(idx)}
                    onBlur={() => setHoveredIdx(null)}
                    className="cursor-pointer focus:outline-none"
                  >
                    <rect
                      x={x}
                      y={y}
                      width={barWidth}
                      height={barHeight}
                      rx={3}
                      fill={
                        pt.grossMinor === 0
                          ? '#E5E5E0'
                          : isHovered
                            ? '#143326'
                            : '#1B4332'
                      }
                    />
                    {showTick && (
                      <text
                        x={x + barWidth / 2}
                        y={170}
                        textAnchor="middle"
                        fontSize="10"
                        fill="#78716C"
                        fontFamily="var(--font-mono)"
                      >
                        {pt.label}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono-tabular text-[#78716C]">
            <span>Peak period: {formatMinorAmount(maxMinor, effectiveCurrency)}</span>
            <span>Hover or focus any bar for exact figures</span>
          </div>
        </div>
      )}
    </section>
  );
}
