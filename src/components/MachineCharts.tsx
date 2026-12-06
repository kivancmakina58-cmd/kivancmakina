import { useState } from 'react';
import { formatTRY } from '../lib/format';
import type {
  CategoryBreakdownItem,
  MachineReportData,
} from '../lib/machineReportStats';

interface MachineChartsProps {
  report: MachineReportData;
  compact?: boolean;
}

function formatCompactAxis(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1_000_000) {
    return `${sign}₺${(abs / 1_000_000).toFixed(1)}M`;
  }
  if (abs >= 1_000) {
    return `${sign}₺${Math.round(abs / 1_000)}B`;
  }
  return `${sign}₺${Math.round(abs)}`;
}

function DonutBreakdownCard({
  title,
  subtitle,
  items,
  totalAmount,
  emptyMessage,
}: {
  title: string;
  subtitle: string;
  items: CategoryBreakdownItem[];
  totalAmount: number;
  emptyMessage: string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const radius = 54;
  const strokeWidth = 20;
  const circumference = 2 * Math.PI * radius;

  let cumulativePercent = 0;
  const segments = items.map((item) => {
    const startPercent = cumulativePercent;
    cumulativePercent += item.percent;
    return {
      ...item,
      startPercent,
    };
  });

  const activeItem =
    hoveredIdx !== null ? segments[hoveredIdx] ?? null : null;

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
      <div className="mb-4">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
      </div>

      {items.length === 0 ? (
        <div className="flex-1 flex items-center justify-center py-8 text-xs text-slate-500">
          {emptyMessage}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center flex-1">
          <div className="sm:col-span-5 flex items-center justify-center">
            <div className="relative w-40 h-40">
              <svg
                viewBox="0 0 150 150"
                className="w-full h-full -rotate-90"
                role="img"
                aria-label={title}
              >
                <circle
                  cx="75"
                  cy="75"
                  r={radius}
                  fill="none"
                  stroke="#f1f5f9"
                  strokeWidth={strokeWidth}
                />
                {segments.map((seg, idx) => {
                  const dashLen = (seg.percent / 100) * circumference;
                  const dashOffset = -(seg.startPercent / 100) * circumference;
                  const dimmed = hoveredIdx !== null && hoveredIdx !== idx;
                  return (
                    <circle
                      key={seg.category}
                      cx="75"
                      cy="75"
                      r={radius}
                      fill="none"
                      stroke={seg.color}
                      strokeWidth={hoveredIdx === idx ? strokeWidth + 3 : strokeWidth}
                      strokeDasharray={`${dashLen} ${circumference}`}
                      strokeDashoffset={dashOffset}
                      className="transition-opacity duration-150 cursor-pointer"
                      style={{ opacity: dimmed ? 0.35 : 1 }}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      onClick={() =>
                        setHoveredIdx((prev) => (prev === idx ? null : idx))
                      }
                    />
                  );
                })}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-4 pointer-events-none">
                <span className="text-[11px] text-slate-500 truncate max-w-full">
                  {activeItem ? activeItem.category : 'Toplam'}
                </span>
                <span className="text-xs font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                  {formatTRY(activeItem ? activeItem.amount : totalAmount)}
                </span>
                {activeItem && (
                  <span className="text-[10px] font-mono tabular-nums text-slate-500">
                    %{activeItem.percent.toFixed(1)}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="sm:col-span-7 space-y-2">
            {segments.slice(0, 6).map((seg, idx) => (
              <div
                key={seg.category}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className={`flex items-center justify-between gap-2 px-2 py-1 rounded-md text-xs transition-colors cursor-pointer ${
                  hoveredIdx === idx ? 'bg-slate-50' : ''
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-sm shrink-0"
                    style={{ backgroundColor: seg.color }}
                  />
                  <span className="text-slate-700 truncate font-medium">
                    {seg.category}
                  </span>
                  <span className="text-slate-400 shrink-0 font-mono tabular-nums">
                    ({seg.count})
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums">
                  <span className="text-slate-900 font-semibold">
                    {formatTRY(seg.amount)}
                  </span>
                  <span className="text-slate-500 w-11 text-right">
                    %{seg.percent.toFixed(0)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function MachineCharts({ report, compact = false }: MachineChartsProps) {
  const [hoveredMonthIdx, setHoveredMonthIdx] = useState<number | null>(null);
  const series = report.monthlySeries.slice(-12);

  // Compute Y-axis bounds for monthly chart
  const maxPositive = Math.max(
    1,
    ...series.flatMap((p) => [p.income, p.expense + p.taxes, Math.max(0, p.netProfit)]),
  );
  const minNegative = Math.min(0, ...series.map((p) => p.netProfit));
  const valueSpan = Math.max(1, maxPositive - minNegative);

  const svgWidth = 760;
  const svgHeight = compact ? 225 : 265;
  const padLeft = 64;
  const padRight = 18;
  const padTop = 20;
  const padBottom = 34;
  const plotW = svgWidth - padLeft - padRight;
  const plotH = svgHeight - padTop - padBottom;

  const yForValue = (v: number) =>
    padTop + ((maxPositive - v) / valueSpan) * plotH;
  const zeroY = yForValue(0);

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => {
    const v = minNegative + t * valueSpan;
    return { value: v, y: yForValue(v) };
  });

  const activePoint =
    hoveredMonthIdx !== null ? series[hoveredMonthIdx] ?? null : null;

  const netLinePoints = series
    .map((p, idx) => {
      const slotW = plotW / Math.max(1, series.length);
      const cx = padLeft + idx * slotW + slotW / 2;
      return `${cx},${yForValue(p.netProfit)}`;
    })
    .join(' ');

  const totalCashFlowBase = Math.max(
    1,
    report.totalIncome,
    report.totalExpense + report.totalTaxDeduction,
  );

  const officialTotal = report.officialIncome + report.officialExpense;
  const unofficialTotal = report.unofficialIncome + report.unofficialExpense;
  const allVolume = Math.max(1, officialTotal + unofficialTotal);
  const officialPct = Math.round((officialTotal / allVolume) * 100);
  const unofficialPct = 100 - officialPct;

  return (
    <div className="space-y-5">
      {/* 1. Monthly Income, Expense + Taxes & Net Profit Chart */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Aylık Gelir, Gider ve Net Araç Kârı Grafiği
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Aylara göre gelir, gider + vergi yükü ve vergi sonrası net kâr seyri
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" />
              <span>Gelir</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-red-600 inline-block" />
              <span>Gider</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-amber-600 inline-block" />
              <span>KDV + G.V.</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-slate-900 inline-block" />
              <span>Net Kâr</span>
            </span>
          </div>
        </div>

        {series.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            Seçili dönemde aylık grafik oluşturacak gelir veya gider kaydı bulunmuyor.
          </div>
        ) : (
          <div className="space-y-3">
            <div className="w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                className="w-full min-w-[540px] h-auto select-none"
                role="img"
                aria-label="Aylık Gelir, Gider ve Net Araç Kârı Grafiği"
              >
                {/* Horizontal gridlines */}
                {yTicks.map((tick, idx) => (
                  <g key={idx}>
                    <line
                      x1={padLeft}
                      y1={tick.y}
                      x2={svgWidth - padRight}
                      y2={tick.y}
                      stroke="#e2e8f0"
                      strokeDasharray={tick.value === 0 ? undefined : '3 3'}
                      strokeWidth={1}
                    />
                    <text
                      x={padLeft - 8}
                      y={tick.y + 4}
                      textAnchor="end"
                      className="fill-slate-400 text-[10px] font-mono tabular-nums"
                    >
                      {formatCompactAxis(tick.value)}
                    </text>
                  </g>
                ))}

                {/* Zero baseline */}
                <line
                  x1={padLeft}
                  y1={zeroY}
                  x2={svgWidth - padRight}
                  y2={zeroY}
                  stroke="#94a3b8"
                  strokeWidth={1}
                />

                {/* Bars */}
                {series.map((p, idx) => {
                  const slotW = plotW / series.length;
                  const barW = Math.min(24, Math.max(10, slotW * 0.28));
                  const groupCenter = padLeft + idx * slotW + slotW / 2;
                  const incomeX = groupCenter - barW - 2;
                  const expenseX = groupCenter + 2;

                  const incomeTop = yForValue(p.income);
                  const incomeH = Math.max(0, zeroY - incomeTop);

                  const expenseTop = yForValue(p.expense);
                  const expenseH = Math.max(0, zeroY - expenseTop);

                  const taxTop = yForValue(p.expense + p.taxes);
                  const taxH = Math.max(0, expenseTop - taxTop);

                  const isHovered = hoveredMonthIdx === idx;

                  return (
                    <g
                      key={p.monthKey}
                      onMouseEnter={() => setHoveredMonthIdx(idx)}
                      onMouseLeave={() => setHoveredMonthIdx(null)}
                      onClick={() =>
                        setHoveredMonthIdx((prev) => (prev === idx ? null : idx))
                      }
                      className="cursor-pointer"
                    >
                      <rect
                        x={padLeft + idx * slotW}
                        y={padTop}
                        width={slotW}
                        height={plotH}
                        fill={isHovered ? '#f8fafc' : 'transparent'}
                      />
                      {/* Income bar */}
                      <rect
                        x={incomeX}
                        y={incomeTop}
                        width={barW}
                        height={incomeH}
                        rx={3}
                        fill="#16a34a"
                        opacity={
                          hoveredMonthIdx !== null && !isHovered ? 0.45 : 0.92
                        }
                      />
                      {/* Expense bar */}
                      <rect
                        x={expenseX}
                        y={expenseTop}
                        width={barW}
                        height={expenseH}
                        rx={p.taxes > 0 ? 0 : 3}
                        fill="#dc2626"
                        opacity={
                          hoveredMonthIdx !== null && !isHovered ? 0.45 : 0.9
                        }
                      />
                      {/* Stacked Tax Deduction bar */}
                      {p.taxes > 0 && (
                        <rect
                          x={expenseX}
                          y={taxTop}
                          width={barW}
                          height={taxH}
                          rx={2}
                          fill="#d97706"
                          opacity={
                            hoveredMonthIdx !== null && !isHovered ? 0.45 : 0.92
                          }
                        />
                      )}
                      {/* Month label */}
                      <text
                        x={groupCenter}
                        y={svgHeight - 10}
                        textAnchor="middle"
                        className={`text-[10px] font-medium ${
                          isHovered ? 'fill-slate-900' : 'fill-slate-500'
                        }`}
                      >
                        {p.shortLabel}
                      </text>
                    </g>
                  );
                })}

                {/* Net Profit trend line */}
                {series.length > 1 && (
                  <polyline
                    fill="none"
                    stroke="#0f172a"
                    strokeWidth={2}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={netLinePoints}
                    className="pointer-events-none"
                  />
                )}
                {series.map((p, idx) => {
                  const slotW = plotW / series.length;
                  const cx = padLeft + idx * slotW + slotW / 2;
                  const cy = yForValue(p.netProfit);
                  const isHovered = hoveredMonthIdx === idx;
                  return (
                    <circle
                      key={`pt-${p.monthKey}`}
                      cx={cx}
                      cy={cy}
                      r={isHovered ? 5 : 3.5}
                      fill={p.netProfit >= 0 ? '#0f172a' : '#dc2626'}
                      stroke="#ffffff"
                      strokeWidth={1.5}
                      className="pointer-events-none"
                    />
                  );
                })}
              </svg>
            </div>

            {/* Interactive Month Detail Strip */}
            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="font-medium text-slate-700">
                {activePoint ? activePoint.fullLabel : 'Dönem Toplamı'}
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 font-mono tabular-nums">
                <span className="text-emerald-700">
                  Gelir:{' '}
                  <strong>
                    {formatTRY(
                      activePoint ? activePoint.income : report.totalIncome,
                    )}
                  </strong>
                </span>
                <span className="text-red-700">
                  Gider:{' '}
                  <strong>
                    {formatTRY(
                      activePoint ? activePoint.expense : report.totalExpense,
                    )}
                  </strong>
                </span>
                <span className="text-amber-700">
                  KDV+G.V.:{' '}
                  <strong>
                    {formatTRY(
                      activePoint ? activePoint.taxes : report.totalTaxDeduction,
                    )}
                  </strong>
                </span>
                <span
                  className={
                    (activePoint ? activePoint.netProfit : report.netProfit) >= 0
                      ? 'text-slate-900'
                      : 'text-red-700'
                  }
                >
                  Net Kâr:{' '}
                  <strong>
                    {formatTRY(
                      activePoint ? activePoint.netProfit : report.netProfit,
                    )}
                  </strong>
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 2. Breakdown Row: Expense Categories Donut + Financial Composition Waterfall */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <DonutBreakdownCard
          title="Gider Kalemleri Dağılımı"
          subtitle="Yakıt, bakım, operatör ve diğer giderlerin toplam gider içindeki payı"
          items={report.expenseCategories}
          totalAmount={report.totalExpense}
          emptyMessage="Seçili dönemde gider kaydı bulunmuyor."
        />

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-5">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Gelir, Vergi ve Net Kâr Dağılımı
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Brüt gelirin giderler, ödenecek KDV ve geçici vergi sonrası net kâra dönüşümü
            </p>
          </div>

          <div className="space-y-3">
            {[
              {
                label: 'Toplam Gelir',
                amount: report.totalIncome,
                barColor: 'bg-emerald-600',
                textColor: 'text-emerald-700',
              },
              {
                label: 'Toplam Gider',
                amount: report.totalExpense,
                barColor: 'bg-red-600',
                textColor: 'text-red-700',
              },
              {
                label: 'Ödenecek KDV',
                amount: report.payableVat,
                barColor: 'bg-amber-500',
                textColor: 'text-amber-700',
              },
              {
                label: `Geçici Vergi (%${report.provisionalTaxRate})`,
                amount: report.provisionalTax,
                barColor: 'bg-amber-700',
                textColor: 'text-amber-800',
              },
              {
                label: 'Net Araç Kârı',
                amount: report.netProfit,
                barColor:
                  report.netProfit >= 0 ? 'bg-slate-900' : 'bg-red-700',
                textColor:
                  report.netProfit >= 0 ? 'text-slate-900' : 'text-red-700',
              },
            ].map((row) => {
              const widthPct = Math.min(
                100,
                Math.max(0, (Math.abs(row.amount) / totalCashFlowBase) * 100),
              );
              return (
                <div key={row.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">
                      {row.label}
                    </span>
                    <span
                      className={`font-mono tabular-nums font-semibold ${row.textColor}`}
                    >
                      {formatTRY(row.amount)}
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${row.barColor}`}
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Official vs Unofficial & Cash vs Cari split */}
          <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <div className="flex items-center justify-between text-slate-600 mb-1.5">
                <span>Resmiyet Oranı</span>
                <span className="font-mono tabular-nums text-slate-900 font-medium">
                  %{officialPct} Faturalı / %{unofficialPct} Faturasız
                </span>
              </div>
              <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden flex">
                <div
                  className="bg-slate-900 h-full"
                  style={{ width: `${officialPct}%` }}
                />
                <div
                  className="bg-amber-400 h-full"
                  style={{ width: `${unofficialPct}%` }}
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-slate-600 mb-1.5">
                <span>Gelir Tahsilat Yapısı</span>
                <span className="font-mono tabular-nums text-slate-900 font-medium">
                  Kâr Marjı %{report.profitMarginPercent.toFixed(1)}
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono tabular-nums">
                <span>Peşin: {formatTRY(report.cashIncome)}</span>
                <span>Cari: {formatTRY(report.cariIncome)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 3. Income Breakdown & Partner Share Visuals */}
      {(report.incomeCategories.length > 0 ||
        report.partnerLedgers.length > 1) && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          <DonutBreakdownCard
            title="Gelir Kalemleri Dağılımı"
            subtitle="Kira, nakliye ve diğer gelir türlerinin dağılımı"
            items={report.incomeCategories}
            totalAmount={report.totalIncome}
            emptyMessage="Seçili dönemde gelir kaydı bulunmuyor."
          />

          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
            <div className="mb-4">
              <h3 className="text-sm font-semibold text-slate-900">
                Ortaklık Kâr Payı ve Tahsilat Karşılaştırması
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Vergi sonrası net kâr payı ile ortaklara yapılan ödemelerin görsel özeti
              </p>
            </div>

            <div className="space-y-4 flex-1 justify-center flex flex-col">
              {(() => {
                const maxPartnerVal = Math.max(
                  1,
                  ...report.partnerLedgers.map((pl) =>
                    Math.max(
                      Math.abs(pl.netProfitShare),
                      Math.abs(pl.paidToPartner - pl.receivedFromPartner),
                    ),
                  ),
                );
                return report.partnerLedgers.map((pl) => {
                  const paidNet = pl.paidToPartner - pl.receivedFromPartner;
                  const shareW = Math.min(
                    100,
                    (Math.max(0, pl.netProfitShare) / maxPartnerVal) * 100,
                  );
                  const paidW = Math.min(
                    100,
                    (Math.max(0, paidNet) / maxPartnerVal) * 100,
                  );
                  return (
                    <div key={pl.partnerName} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-900">
                          {pl.partnerName} (%{pl.sharePercent})
                        </span>
                        <span className="font-mono tabular-nums text-slate-600">
                          Kalan:{' '}
                          <strong
                            className={
                              pl.remainingBalance >= 0
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                            }
                          >
                            {formatTRY(pl.remainingBalance)}
                          </strong>
                        </span>
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 text-[11px]">
                          <span className="w-16 text-slate-500 shrink-0">
                            Hak Ediş
                          </span>
                          <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-slate-900 rounded-full"
                              style={{ width: `${shareW}%` }}
                            />
                          </div>
                          <span className="w-24 text-right font-mono tabular-nums text-slate-800">
                            {formatTRY(pl.netProfitShare)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-[11px]">
                          <span className="w-16 text-slate-500 shrink-0">
                            Ödenen
                          </span>
                          <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-emerald-600 rounded-full"
                              style={{ width: `${paidW}%` }}
                            />
                          </div>
                          <span className="w-24 text-right font-mono tabular-nums text-emerald-700">
                            {formatTRY(paidNet)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
