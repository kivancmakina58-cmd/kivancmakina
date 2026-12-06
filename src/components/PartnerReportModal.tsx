import { useMemo, useState } from 'react';
import { FileDown, X, CheckCircle2 } from 'lucide-react';
import { formatDateTR, formatTRY, todayISO } from '../lib/format';
import { type ReportPeriodPreset } from '../lib/machineReportStats';
import {
  buildPartnerReportData,
  type PartnerReportData,
} from '../lib/partnerReportStats';
import { generatePartnerReportPdf } from '../lib/partnerReportPdf';
import type {
  FinanceTransaction,
  Machine,
  PartnerSettlement,
} from '../types/finance';

interface PartnerReportModalProps {
  open: boolean;
  onClose: () => void;
  partnerName: string | null;
  machines: Machine[];
  transactions: FinanceTransaction[];
  settlements: PartnerSettlement[];
  provisionalTaxRate: number;
  canExportPdf?: boolean;
}

function formatCompactAxis(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}₺${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}₺${Math.round(abs / 1_000)}B`;
  return `${sign}₺${Math.round(abs)}`;
}

function PartnerCharts({ report }: { report: PartnerReportData }) {
  const [hoveredMonthIdx, setHoveredMonthIdx] = useState<number | null>(null);
  const series = report.monthlySeries.slice(-12);

  const maxPositive = Math.max(
    1,
    ...series.flatMap((p) => [
      p.partnerIncome,
      p.partnerExpense + p.partnerTax,
      Math.max(0, p.partnerNetProfit),
    ]),
  );
  const minNegative = Math.min(0, ...series.map((p) => p.partnerNetProfit));
  const valueSpan = Math.max(1, maxPositive - minNegative);

  const svgWidth = 760;
  const svgHeight = 225;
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
      return `${cx},${yForValue(p.partnerNetProfit)}`;
    })
    .join(' ');

  const maxMachineVal = Math.max(
    1,
    ...report.machines.flatMap((m) => [
      m.partnerIncomeShare,
      m.partnerExpenseShare + m.partnerTaxShare,
      Math.abs(m.partnerNetProfitShare),
    ]),
  );

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
      {/* Vehicle Share Comparison */}
      <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
        <div className="mb-4">
          <h3 className="text-sm font-semibold text-slate-900">
            Araç Bazlı Hisse (%) &amp; Kâr Paylaşımı
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Sahip olunan araçlara göre ortak gelir payı, gider+vergi ve net hak ediş
          </p>
        </div>

        <div className="space-y-4 flex-1 flex flex-col justify-center">
          {report.machines.map((m) => {
            const incW = Math.min(
              100,
              (Math.max(0, m.partnerIncomeShare) / maxMachineVal) * 100,
            );
            const expTax = m.partnerExpenseShare + m.partnerTaxShare;
            const expW = Math.min(
              100,
              (Math.max(0, expTax) / maxMachineVal) * 100,
            );
            const netW = Math.min(
              100,
              (Math.max(0, m.partnerNetProfitShare) / maxMachineVal) * 100,
            );
            return (
              <div key={m.machine.id} className="space-y-1.5 pb-3 border-b border-slate-100 last:border-b-0 last:pb-0">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <span className="font-semibold text-slate-900">
                      {m.machine.name}
                    </span>
                    <span className="ml-1.5 font-mono text-[11px] text-amber-700 font-semibold">
                      %{m.sharePercent} Hisse
                    </span>
                    <div className="text-[11px] text-slate-400 font-mono">
                      {m.machine.plateOrSerial}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div
                      className={`font-bold ${
                        m.partnerNetProfitShare >= 0
                          ? 'text-slate-900'
                          : 'text-red-700'
                      }`}
                    >
                      {formatTRY(m.partnerNetProfitShare)}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Kalan: {formatTRY(m.remainingBalance)}
                    </div>
                  </div>
                </div>

                <div className="space-y-1 text-[11px]">
                  <div className="flex items-center gap-2">
                    <span className="w-16 text-slate-500 shrink-0">Gelir</span>
                    <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-600 rounded-full"
                        style={{ width: `${incW}%` }}
                      />
                    </div>
                    <span className="w-24 text-right font-mono tabular-nums text-emerald-700">
                      {formatTRY(m.partnerIncomeShare)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-16 text-slate-500 shrink-0">Gider+Vrg</span>
                    <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-red-600 rounded-full"
                        style={{ width: `${expW}%` }}
                      />
                    </div>
                    <span className="w-24 text-right font-mono tabular-nums text-red-700">
                      {formatTRY(expTax)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-16 text-slate-500 shrink-0">Net Pay</span>
                    <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          m.partnerNetProfitShare >= 0
                            ? 'bg-slate-900'
                            : 'bg-red-700'
                        }`}
                        style={{ width: `${netW}%` }}
                      />
                    </div>
                    <span className="w-24 text-right font-mono tabular-nums text-slate-900 font-semibold">
                      {formatTRY(m.partnerNetProfitShare)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Monthly Partner Chart */}
      <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Aylık Ortak Gelir, Gider ve Net Hak Ediş Grafiği
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Ortağın hissesine düşen aylık nakit akışı ve vergi sonrası net kâr seyri
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" />
              <span>Gelir Payı</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-red-600 inline-block" />
              <span>Gider Payı</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-amber-600 inline-block" />
              <span>Vergi Payı</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-slate-900 inline-block" />
              <span>Net Pay</span>
            </span>
          </div>
        </div>

        {series.length === 0 ? (
          <div className="flex-1 flex items-center justify-center py-10 text-xs text-slate-500">
            Seçili dönemde aylık grafik oluşturacak gelir veya gider kaydı bulunmuyor.
          </div>
        ) : (
          <div className="space-y-3 flex-1 flex flex-col justify-between">
            <div className="w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                className="w-full min-w-[500px] h-auto select-none"
                role="img"
                aria-label="Aylık Ortak Gelir, Gider ve Net Hak Ediş Grafiği"
              >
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

                <line
                  x1={padLeft}
                  y1={zeroY}
                  x2={svgWidth - padRight}
                  y2={zeroY}
                  stroke="#94a3b8"
                  strokeWidth={1}
                />

                {series.map((p, idx) => {
                  const slotW = plotW / series.length;
                  const barW = Math.min(24, Math.max(10, slotW * 0.28));
                  const groupCenter = padLeft + idx * slotW + slotW / 2;
                  const incomeX = groupCenter - barW - 2;
                  const expenseX = groupCenter + 2;

                  const incomeTop = yForValue(p.partnerIncome);
                  const incomeH = Math.max(0, zeroY - incomeTop);

                  const expenseTop = yForValue(p.partnerExpense);
                  const expenseH = Math.max(0, zeroY - expenseTop);

                  const taxTop = yForValue(p.partnerExpense + p.partnerTax);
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
                      <rect
                        x={expenseX}
                        y={expenseTop}
                        width={barW}
                        height={expenseH}
                        rx={p.partnerTax > 0 ? 0 : 3}
                        fill="#dc2626"
                        opacity={
                          hoveredMonthIdx !== null && !isHovered ? 0.45 : 0.9
                        }
                      />
                      {p.partnerTax > 0 && (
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
                  const cy = yForValue(p.partnerNetProfit);
                  const isHovered = hoveredMonthIdx === idx;
                  return (
                    <circle
                      key={`pt-${p.monthKey}`}
                      cx={cx}
                      cy={cy}
                      r={isHovered ? 5 : 3.5}
                      fill={p.partnerNetProfit >= 0 ? '#0f172a' : '#dc2626'}
                      stroke="#ffffff"
                      strokeWidth={1.5}
                      className="pointer-events-none"
                    />
                  );
                })}
              </svg>
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="font-medium text-slate-700">
                {activePoint ? activePoint.fullLabel : 'Dönem Toplamı'}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono tabular-nums">
                <span className="text-emerald-700">
                  Gelir:{' '}
                  <strong>
                    {formatTRY(
                      activePoint
                        ? activePoint.partnerIncome
                        : report.partnerIncomeShare,
                    )}
                  </strong>
                </span>
                <span className="text-red-700">
                  Gider:{' '}
                  <strong>
                    {formatTRY(
                      activePoint
                        ? activePoint.partnerExpense
                        : report.partnerExpenseShare,
                    )}
                  </strong>
                </span>
                <span className="text-amber-700">
                  Vergi:{' '}
                  <strong>
                    {formatTRY(
                      activePoint
                        ? activePoint.partnerTax
                        : report.partnerTaxShare,
                    )}
                  </strong>
                </span>
                <span
                  className={
                    (activePoint
                      ? activePoint.partnerNetProfit
                      : report.partnerNetProfitShare) >= 0
                      ? 'text-slate-900'
                      : 'text-red-700'
                  }
                >
                  Net:{' '}
                  <strong>
                    {formatTRY(
                      activePoint
                        ? activePoint.partnerNetProfit
                        : report.partnerNetProfitShare,
                    )}
                  </strong>
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function PartnerReportModal({
  open,
  onClose,
  partnerName,
  machines,
  transactions,
  settlements,
  provisionalTaxRate,
  canExportPdf = true,
}: PartnerReportModalProps) {
  const [preset, setPreset] = useState<ReportPeriodPreset>('all');
  const [customStart, setCustomStart] = useState(() => {
    const today = todayISO();
    return `${today.slice(0, 4)}-01-01`;
  });
  const [customEnd, setCustomEnd] = useState(() => todayISO());
  const [selectedMachineFilter, setSelectedMachineFilter] = useState('all');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [exportedOnce, setExportedOnce] = useState(false);

  const report = useMemo(() => {
    if (!partnerName) return null;
    return buildPartnerReportData(
      partnerName,
      machines,
      transactions,
      settlements,
      provisionalTaxRate,
      preset,
      customStart,
      customEnd,
    );
  }, [
    partnerName,
    machines,
    transactions,
    settlements,
    provisionalTaxRate,
    preset,
    customStart,
    customEnd,
  ]);

  const filteredTransactions = useMemo(() => {
    if (!report) return [];
    if (selectedMachineFilter === 'all') return report.transactions;
    return report.transactions.filter(
      (item) => item.tx.machineId === selectedMachineFilter,
    );
  }, [report, selectedMachineFilter]);

  if (!open || !partnerName || !report) return null;

  async function handleDownloadPdf() {
    if (!report) return;
    setExportError('');
    setExporting(true);
    try {
      await generatePartnerReportPdf(report);
      setExportedOnce(true);
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : 'PDF oluşturulurken beklenmeyen bir hata oluştu.',
      );
    } finally {
      setExporting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-2 sm:p-6 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-6xl bg-slate-50 border border-slate-200 rounded-xl shadow-2xl flex flex-col max-h-[92vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="bg-white px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="text-xs text-slate-500">
              {report.machines.length} İş Makinası Ortağı · Dönem:{' '}
              {report.periodLabel}
            </div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 truncate">
              {report.partnerName} — Ortaklık Sunumu &amp; Gelir-Gider Dökümü
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {canExportPdf && (
              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={exporting}
                className="inline-flex items-center gap-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                <FileDown className="w-4 h-4 shrink-0" />
                <span>{exporting ? 'PDF Hazırlanıyor...' : 'PDF Olarak İndir'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
              aria-label="Sunumu Kapat"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Period Filter Toolbar */}
        <div className="bg-white px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'all', label: 'Tüm Zamanlar' },
                { id: 'this_year', label: 'Bu Yıl' },
                { id: 'last_3_months', label: 'Son 3 Ay' },
                { id: 'this_month', label: 'Bu Ay' },
                { id: 'custom', label: 'Özel Tarih' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setPreset(opt.id);
                  setExportedOnce(false);
                }}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  preset === opt.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {preset === 'custom' ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="px-2.5 py-1 bg-white border border-slate-200 rounded-md font-mono text-xs"
              />
              <span className="text-slate-400">–</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="px-2.5 py-1 bg-white border border-slate-200 rounded-md font-mono text-xs"
              />
            </div>
          ) : (
            <div className="text-xs text-slate-500 font-mono tabular-nums">
              {report.transactions.length} işlem · Geçici V. %{provisionalTaxRate}
            </div>
          )}
        </div>

        {/* Body: Top Presentation + Bottom Ledger */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {exportError && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {exportError}
            </div>
          )}
          {exportedOnce && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                Ortaklık sunumu ve araçlara ait gelir-gider dökümü PDF olarak indirildi.
              </span>
            </div>
          )}

          {/* ÜST TARAF: SUNUM */}
          <section className="space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Üst Bölüm · Ortaklık Sunumu ve Araç Paylaşımı
              </h3>
            </div>

            {/* 4 KPI Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs text-slate-500">Ortak Gelir Payı</div>
                <div className="mt-1 text-lg font-bold font-mono tabular-nums text-emerald-700">
                  {formatTRY(report.partnerIncomeShare)}
                </div>
                <div className="text-[11px] text-slate-400 mt-1">
                  Araç Toplamı: {formatTRY(report.totalMachineIncome)}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs text-slate-500">Ortak Gider Payı</div>
                <div className="mt-1 text-lg font-bold font-mono tabular-nums text-red-700">
                  {formatTRY(report.partnerExpenseShare)}
                </div>
                <div className="text-[11px] text-slate-400 mt-1">
                  Araç Toplamı: {formatTRY(report.totalMachineExpense)}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs text-slate-500">
                  Vergi Payı (KDV &amp; G.V.)
                </div>
                <div className="mt-1 text-lg font-bold font-mono tabular-nums text-amber-700">
                  -{formatTRY(report.partnerTaxShare)}
                </div>
                <div className="text-[11px] text-slate-400 mt-1">
                  Ödenecek KDV ve %{provisionalTaxRate} G.V.
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs text-slate-500">Net Hak Ediş</div>
                <div
                  className={`mt-1 text-lg font-bold font-mono tabular-nums ${
                    report.partnerNetProfitShare >= 0
                      ? 'text-slate-900'
                      : 'text-red-700'
                  }`}
                >
                  {formatTRY(report.partnerNetProfitShare)}
                </div>
                <div className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
                  Ödenen: {formatTRY(report.netPaidToPartner)} · Kalan:{' '}
                  <strong
                    className={
                      report.netRemainingBalance > 0
                        ? 'text-amber-700'
                        : report.netRemainingBalance < 0
                          ? 'text-emerald-700'
                          : 'text-slate-600'
                    }
                  >
                    {formatTRY(report.netRemainingBalance)}
                  </strong>
                </div>
              </div>
            </div>

            {/* Graphical Charts */}
            <PartnerCharts report={report} />

            {/* Vehicle Share Table */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200">
                <h3 className="text-sm font-semibold text-slate-900">
                  Sahip Olduğu Araçlar ve % Hisse Paylaşım Tablosu
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Araç toplam gelir-giderinden KDV ve Geçici Vergi düşüldükten sonraki ortak net payı
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 bg-slate-50/70">
                      <th className="py-2.5 px-5">İş Makinası</th>
                      <th className="py-2.5 px-3 text-right">Hisse %</th>
                      <th className="py-2.5 px-3 text-right">Araç Geliri</th>
                      <th className="py-2.5 px-3 text-right">Araç Gideri</th>
                      <th className="py-2.5 px-3 text-right">KDV + G.V.</th>
                      <th className="py-2.5 px-3 text-right">Ortak Net Payı</th>
                      <th className="py-2.5 px-3 text-right">Ödenen</th>
                      <th className="py-2.5 px-5 text-right">Kalan Bakiye</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {report.machines.map((m) => (
                      <tr key={m.machine.id}>
                        <td className="py-2.5 px-5">
                          <div className="font-semibold text-slate-900">
                            {m.machine.name}
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono">
                            {m.machine.plateOrSerial}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-amber-700">
                          %{m.sharePercent}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700">
                          {formatTRY(m.machineIncome)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-red-700">
                          {formatTRY(m.machineExpense)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700">
                          -{formatTRY(m.machineTotalTax)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {formatTRY(m.partnerNetProfitShare)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                          {formatTRY(m.paidToPartner - m.receivedFromPartner)}
                        </td>
                        <td
                          className={`py-2.5 px-5 text-right font-mono tabular-nums font-semibold ${
                            m.remainingBalance > 0
                              ? 'text-amber-700'
                              : m.remainingBalance < 0
                                ? 'text-emerald-700'
                                : 'text-slate-500'
                          }`}
                        >
                          {formatTRY(m.remainingBalance)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* ALT TARAF: GELİR GİDER DÖKÜMÜ */}
          <section className="space-y-3 pt-2 border-t border-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Alt Bölüm · Araçlara Ait Gelir &amp; Gider Dökümü
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Ortağın hissesi bulunduğu araçlara işlenen tüm gelir ve gider kalemleri (PDF’e eksiksiz eklenir)
                </p>
              </div>

              {report.machines.length > 1 && (
                <select
                  value={selectedMachineFilter}
                  onChange={(e) => setSelectedMachineFilter(e.target.value)}
                  className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700"
                >
                  <option value="all">
                    Tüm Araçları ({report.transactions.length} kayıt)
                  </option>
                  {report.machines.map((m) => (
                    <option key={m.machine.id} value={m.machine.id}>
                      {m.machine.name} (%{m.sharePercent})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              {filteredTransactions.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  Seçili dönem ve araç filtresinde gelir veya gider kaydı bulunmuyor.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 bg-slate-50/70">
                        <th className="py-2.5 px-5">Tarih</th>
                        <th className="py-2.5 px-4">Araç (% Hisse)</th>
                        <th className="py-2.5 px-4">Tür</th>
                        <th className="py-2.5 px-4">Kategori &amp; Detay</th>
                        <th className="py-2.5 px-4">Ödeme / Fatura</th>
                        <th className="py-2.5 px-4 text-right">Araç Tutarı</th>
                        <th className="py-2.5 px-5 text-right">Ortak Payı</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {filteredTransactions.map((item) => {
                        const {
                          tx,
                          machineName,
                          machinePlate,
                          sharePercent,
                          partnerShareAmount,
                        } = item;
                        return (
                          <tr key={tx.id}>
                            <td className="py-2.5 px-5 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                              {formatDateTR(tx.date)}
                            </td>
                            <td className="py-2.5 px-4 whitespace-nowrap">
                              <div className="font-medium text-slate-900">
                                {machineName}{' '}
                                <span className="font-mono text-amber-700">
                                  (%{sharePercent})
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-400 font-mono">
                                {machinePlate}
                              </div>
                            </td>
                            <td className="py-2.5 px-4 font-semibold whitespace-nowrap">
                              <span
                                className={
                                  tx.txType === 'income'
                                    ? 'text-emerald-700'
                                    : 'text-red-700'
                                }
                              >
                                {tx.txType === 'income' ? 'Gelir' : 'Gider'}
                              </span>
                            </td>
                            <td className="py-2.5 px-4">
                              <div className="font-medium text-slate-900">
                                {tx.category}
                              </div>
                              {(tx.counterparty || tx.description) && (
                                <div className="text-[11px] text-slate-500 truncate max-w-xs">
                                  {[tx.counterparty, tx.description]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                              {tx.settlementMode === 'cari'
                                ? 'Cari · '
                                : 'Peşin · '}
                              {tx.isOfficial
                                ? `Faturalı %${tx.vatRate}${
                                    tx.invoiceNo ? ` · ${tx.invoiceNo}` : ''
                                  }`
                                : 'Faturasız'}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                              {formatTRY(tx.grossAmount)}
                            </td>
                            <td
                              className={`py-2.5 px-5 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                                tx.txType === 'income'
                                  ? 'text-emerald-700'
                                  : 'text-red-700'
                              }`}
                            >
                              {tx.txType === 'income' ? '+' : '-'}
                              {formatTRY(partnerShareAmount)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
