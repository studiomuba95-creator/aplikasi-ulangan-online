import { useState } from 'react';

export interface BarChartDatum {
  label: string;
  value: number;
  subLabel?: string;
  accent?: 'royal' | 'sky' | 'navy' | 'success';
}

interface ModernBarChartProps {
  data: BarChartDatum[];
  maxValue?: number;
  unitSuffix?: string;
  emptyText?: string;
  height?: number;
}

export function ModernBarChart({
  data,
  maxValue,
  unitSuffix = '',
  emptyText = 'Belum ada data untuk ditampilkan pada grafik.',
  height = 200,
}: ModernBarChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (data.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-[#F4F7FC]/60 px-4 text-center text-xs text-[#64748B]">
        {emptyText}
      </div>
    );
  }

  const rawMax = Math.max(...data.map((d) => d.value), 0);
  const ceiling = maxValue ?? Math.max(4, Math.ceil(rawMax * 1.2));
  const ticks = [0, Math.round(ceiling * 0.5), ceiling];

  const barGradients: Record<NonNullable<BarChartDatum['accent']>, string> = {
    royal: 'from-[#2563EB] to-[#38BDF8]',
    sky: 'from-[#0284C7] to-[#38BDF8]',
    navy: 'from-[#102A56] to-[#2563EB]',
    success: 'from-[#16A34A] to-[#4ADE80]',
  };

  return (
    <div className="space-y-3">
      <div className="relative flex gap-3" style={{ height }}>
        {/* Y-Axis Scale */}
        <div className="flex flex-col justify-between pb-6 text-right font-mono text-[11px] text-[#64748B] tabular-nums">
          <span>
            {ticks[2]}
            {unitSuffix}
          </span>
          <span>
            {ticks[1]}
            {unitSuffix}
          </span>
          <span>
            {ticks[0]}
            {unitSuffix}
          </span>
        </div>

        {/* Plot Area */}
        <div className="relative flex-1">
          {/* Horizontal gridlines */}
          <div className="pointer-events-none absolute inset-x-0 top-1 bottom-6 flex flex-col justify-between">
            <div className="border-b border-dashed border-slate-200" />
            <div className="border-b border-dashed border-slate-200" />
            <div className="border-b border-slate-200" />
          </div>

          <div
            className="relative z-10 grid h-full items-end gap-2 sm:gap-3"
            style={{ gridTemplateColumns: `repeat(${data.length}, minmax(0, 1fr))` }}
          >
            {data.map((item, idx) => {
              const pct = ceiling > 0 ? Math.min(100, Math.max(4, (item.value / ceiling) * 100)) : 4;
              const isHovered = hoveredIdx === idx;
              const grad = barGradients[item.accent ?? (idx % 2 === 0 ? 'royal' : 'sky')];

              return (
                <div
                  key={`${item.label}-${idx}`}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  className="flex h-full flex-col items-center justify-end"
                >
                  <div className="relative flex w-full flex-1 items-end justify-center pb-1">
                    {/* Numeric value above bar */}
                    <span
                      className={`mb-1 font-mono text-[11px] font-semibold tabular-nums transition-opacity ${
                        isHovered || item.value > 0 ? 'text-[#172B4D]' : 'text-[#64748B]'
                      }`}
                    >
                      {item.value}
                      {unitSuffix}
                    </span>

                    {/* Bar */}
                    <div
                      className={`absolute bottom-0 w-full max-w-10 rounded-t-lg bg-gradient-to-t ${grad} transition-all duration-200 ${
                        isHovered ? 'opacity-100 shadow-md shadow-[#2563EB]/20' : 'opacity-90'
                      }`}
                      style={{ height: `calc(${pct}% - 20px)`, minHeight: item.value > 0 ? 10 : 4 }}
                    />
                  </div>
                  <span
                    className="mt-1.5 max-w-full truncate text-[11px] font-medium text-[#64748B]"
                    title={item.subLabel ? `${item.label} — ${item.subLabel}` : item.label}
                  >
                    {item.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {hoveredIdx !== null && data[hoveredIdx]?.subLabel && (
        <p className="text-right text-xs text-[#64748B] tabular-nums">
          <span className="font-semibold text-[#172B4D]">{data[hoveredIdx].label}:</span>{' '}
          {data[hoveredIdx].subLabel} ({data[hoveredIdx].value}
          {unitSuffix})
        </p>
      )}
    </div>
  );
}
