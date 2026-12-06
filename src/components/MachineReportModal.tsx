import { useMemo, useState } from 'react';
import { FileDown, X, CheckCircle2 } from 'lucide-react';
import { formatDateTR, formatTRY, todayISO } from '../lib/format';
import {
  buildMachineReportData,
  type ReportPeriodPreset,
} from '../lib/machineReportStats';
import { generateMachineReportPdf } from '../lib/machineReportPdf';
import { MachineCharts } from './MachineCharts';
import type {
  FinanceTransaction,
  Machine,
  PartnerSettlement,
} from '../types/finance';

interface MachineReportModalProps {
  open: boolean;
  onClose: () => void;
  machine: Machine | null;
  transactions: FinanceTransaction[];
  settlements: PartnerSettlement[];
  provisionalTaxRate: number;
  canExportPdf?: boolean;
}

export function MachineReportModal({
  open,
  onClose,
  machine,
  transactions,
  settlements,
  provisionalTaxRate,
  canExportPdf = true,
}: MachineReportModalProps) {
  const [preset, setPreset] = useState<ReportPeriodPreset>('all');
  const [customStart, setCustomStart] = useState(() => {
    const today = todayISO();
    return `${today.slice(0, 4)}-01-01`;
  });
  const [customEnd, setCustomEnd] = useState(() => todayISO());
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [exportedOnce, setExportedOnce] = useState(false);

  const report = useMemo(() => {
    if (!machine) return null;
    return buildMachineReportData(
      machine,
      transactions,
      settlements,
      provisionalTaxRate,
      preset,
      customStart,
      customEnd,
    );
  }, [
    machine,
    transactions,
    settlements,
    provisionalTaxRate,
    preset,
    customStart,
    customEnd,
  ]);

  if (!open || !machine || !report) return null;

  async function handleDownloadPdf() {
    if (!report) return;
    setExportError('');
    setExporting(true);
    try {
      await generateMachineReportPdf(report);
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
        className="w-full max-w-5xl bg-slate-50 border border-slate-200 rounded-xl shadow-2xl flex flex-col max-h-[92vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="bg-white px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="text-xs text-slate-500">
              {machine.machineType} · {machine.plateOrSerial} · Dönem:{' '}
              {report.periodLabel}
            </div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 truncate">
              {machine.name} — Gelir &amp; Gider Raporu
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
              aria-label="Raporu Kapat"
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

        {/* Report Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {exportError && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {exportError}
            </div>
          )}
          {exportedOnce && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                PDF raporu grafikler ve hareket dökümüyle birlikte indirildi.
              </span>
            </div>
          )}

          {/* 4 KPI Summary */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Toplam Gelir</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-emerald-700">
                {formatTRY(report.totalIncome)}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                Faturalı: {formatTRY(report.officialIncome)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Toplam Gider</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-red-700">
                {formatTRY(report.totalExpense)}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                Faturalı: {formatTRY(report.officialExpense)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">
                Ödenecek KDV &amp; Geçici V.
              </div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-amber-700">
                -{formatTRY(report.totalTaxDeduction)}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                KDV: {formatTRY(report.payableVat)} · G.V.:{' '}
                {formatTRY(report.provisionalTax)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Net Araç Kârı</div>
              <div
                className={`mt-1 text-lg font-bold font-mono tabular-nums ${
                  report.netProfit >= 0 ? 'text-slate-900' : 'text-red-700'
                }`}
              >
                {formatTRY(report.netProfit)}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                Vergi öncesi: {formatTRY(report.grossNetProfit)}
              </div>
            </div>
          </div>

          {/* Graphical Charts */}
          <MachineCharts report={report} compact />

          {/* Partner Ledger Summary */}
          {report.partnerLedgers.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200">
                <h3 className="text-sm font-semibold text-slate-900">
                  Dönem Ortaklık Paylaşım Özeti
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 bg-slate-50/70">
                      <th className="py-2.5 px-5">Ortak</th>
                      <th className="py-2.5 px-3 text-right">Hisse</th>
                      <th className="py-2.5 px-3 text-right">Vergi Payı</th>
                      <th className="py-2.5 px-3 text-right">Net Kâr Payı</th>
                      <th className="py-2.5 px-3 text-right">Ödenen</th>
                      <th className="py-2.5 px-5 text-right">Kalan Bakiye</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {report.partnerLedgers.map((pl) => (
                      <tr key={pl.partnerName}>
                        <td className="py-2.5 px-5 font-medium text-slate-900">
                          {pl.partnerName}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          %{pl.sharePercent}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700">
                          -{formatTRY(pl.taxDeductionShare)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                          {formatTRY(pl.netProfitShare)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                          {formatTRY(pl.paidToPartner - pl.receivedFromPartner)}
                        </td>
                        <td
                          className={`py-2.5 px-5 text-right font-mono tabular-nums font-semibold ${
                            pl.remainingBalance > 0
                              ? 'text-amber-700'
                              : pl.remainingBalance < 0
                                ? 'text-emerald-700'
                                : 'text-slate-500'
                          }`}
                        >
                          {formatTRY(pl.remainingBalance)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Transactions Table Preview */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Gelir &amp; Gider Dökümü ({report.transactions.length} Kayıt)
              </h3>
              <span className="text-xs text-slate-500">
                Tüm kayıtlar PDF dosyasına eksiksiz eklenir
              </span>
            </div>
            {report.transactions.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                Seçili dönemde gelir veya gider kaydı bulunmuyor.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 bg-slate-50/70">
                      <th className="py-2.5 px-5">Tarih</th>
                      <th className="py-2.5 px-4">Tür</th>
                      <th className="py-2.5 px-4">Kategori &amp; Detay</th>
                      <th className="py-2.5 px-4">Fatura / Ödeme</th>
                      <th className="py-2.5 px-4 text-right">KDV</th>
                      <th className="py-2.5 px-5 text-right">Tutar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {report.transactions.slice(0, 20).map((tx) => (
                      <tr key={tx.id}>
                        <td className="py-2.5 px-5 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                          {formatDateTR(tx.date)}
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
                          {tx.settlementMode === 'cari' ? 'Cari · ' : 'Peşin · '}
                          {tx.isOfficial
                            ? `Faturalı %${tx.vatRate}${
                                tx.invoiceNo ? ` · ${tx.invoiceNo}` : ''
                              }`
                            : 'Faturasız'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                          {formatTRY(tx.vatAmount)}
                        </td>
                        <td
                          className={`py-2.5 px-5 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                            tx.txType === 'income'
                              ? 'text-emerald-700'
                              : 'text-red-700'
                          }`}
                        >
                          {tx.txType === 'income' ? '+' : '-'}
                          {formatTRY(tx.grossAmount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
