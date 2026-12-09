import { useState } from 'react';
import type { BudgetSplit } from '../shared/types';
import { formatInr } from '../utils/ics';

interface BudgetDonutPanelProps {
  budget: BudgetSplit;
  budgetCapInr: number;
  guestCount: number;
}

const CHART_COLORS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
  'var(--chart-6)',
] as const;

export function BudgetDonutPanel({
  budget,
  budgetCapInr,
  guestCount,
}: BudgetDonutPanelProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const total = Math.max(1, budget.totalAllocatedInr);
  const radius = 82;
  const circumference = 2 * Math.PI * radius;

  let cumulative = 0;
  const slices = budget.items.map((item, idx) => {
    const fraction = item.amountInr / total;
    const length = Math.max(fraction * circumference - 3, 2);
    const offset = -cumulative * circumference;
    cumulative += fraction;
    return {
      item,
      idx,
      color: CHART_COLORS[idx % CHART_COLORS.length],
      percent: Math.round(fraction * 100),
      length,
      offset,
    };
  });

  const focusedSlice = activeIndex !== null ? slices[activeIndex] : null;
  const remainingCap = Math.max(0, budgetCapInr - budget.totalAllocatedInr);

  return (
    <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
      {/* Interactive SVG Donut with >= 3:1 contrast marks & 2px white gap */}
      <div className="flex flex-col items-center lg:col-span-5">
        <div className="relative h-64 w-64">
          <svg
            viewBox="0 0 220 220"
            role="img"
            aria-label={`Budget allocation donut totaling ${formatInr(budget.totalAllocatedInr)}`}
            className="h-full w-full -rotate-90"
          >
            {slices.map((slice) => {
              const isFocused = activeIndex === slice.idx;
              const isDimmed = activeIndex !== null && !isFocused;
              return (
                <circle
                  key={slice.item.category}
                  cx="110"
                  cy="110"
                  r={radius}
                  fill="none"
                  stroke={slice.color}
                  strokeWidth={isFocused ? 34 : 28}
                  strokeDasharray={`${slice.length} ${circumference}`}
                  strokeDashoffset={slice.offset}
                  opacity={isDimmed ? 0.55 : 1}
                  className="cursor-pointer transition-all duration-200"
                  onMouseEnter={() => setActiveIndex(slice.idx)}
                  onMouseLeave={() => setActiveIndex(null)}
                  onClick={() =>
                    setActiveIndex((curr) =>
                      curr === slice.idx ? null : slice.idx,
                    )
                  }
                />
              );
            })}
            <circle
              cx="110"
              cy="110"
              r={66}
              fill="none"
              stroke="var(--chart-gap)"
              strokeWidth="2"
            />
          </svg>

          {/* Center dynamic readout */}
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-8 text-center">
            <span className="max-w-[130px] truncate text-[11px] font-semibold text-[var(--muted)]">
              {focusedSlice ? focusedSlice.item.category : 'Total Verified Plan'}
            </span>
            <span className="font-display tnum mt-0.5 text-2xl font-bold text-[var(--ink)]">
              {focusedSlice
                ? formatInr(focusedSlice.item.amountInr)
                : formatInr(budget.totalAllocatedInr)}
            </span>
            <span className="font-mono-num mt-0.5 text-xs text-[var(--muted)]">
              {focusedSlice
                ? `${focusedSlice.percent}% of total`
                : `${formatInr(budget.perGuestInr)} / guest`}
            </span>
          </div>
        </div>

        <p className="tnum mt-3 text-xs text-[var(--muted)]">
          Cap: {formatInr(budgetCapInr)} · {guestCount} guests
          {remainingCap > 0 ? ` · ${formatInr(remainingCap)} unspent` : ' · 100% within cap'}
        </p>
      </div>

      {/* Clean Tabular Breakdown List (no nested card sandwiches) */}
      <div className="divide-y divide-[var(--border)] border-y border-[var(--border)] lg:col-span-7">
        {slices.map((slice) => {
          const isFocused = activeIndex === slice.idx;
          return (
            <button
              key={slice.item.category}
              type="button"
              onMouseEnter={() => setActiveIndex(slice.idx)}
              onMouseLeave={() => setActiveIndex(null)}
              onClick={() =>
                setActiveIndex((curr) => (curr === slice.idx ? null : slice.idx))
              }
              className="flex w-full cursor-pointer items-start justify-between gap-4 px-3 py-3.5 text-left transition-colors"
              style={{
                backgroundColor: isFocused
                  ? 'var(--surface-subtle)'
                  : 'transparent',
              }}
            >
              <div className="flex min-w-0 items-start gap-3">
                <span
                  aria-hidden="true"
                  className="mt-1.5 h-3 w-3 shrink-0 rounded-xs"
                  style={{ backgroundColor: slice.color }}
                />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--ink)]">
                    {slice.item.category}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--muted)]">
                    {slice.item.notes}
                  </p>
                </div>
              </div>

              <div className="font-mono-num shrink-0 text-right">
                <p className="text-sm font-semibold text-[var(--ink)]">
                  {formatInr(slice.item.amountInr)}
                </p>
                <p className="text-xs text-[var(--muted)]">{slice.percent}%</p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
