import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ClipboardCheck,
  Eye,
  FileSpreadsheet,
  FileText,
  Info,
  Loader2,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  cleanAmount,
  formatDateTR,
  formatEntryId,
  formatNumber,
  getVoucherKey,
} from '../lib/format';
import { triggerBrowserDownload } from '../lib/muavinExport';
import {
  buildFaturaKesilmeyenlerPdf,
  buildTutariBilgisiOlmayanlarPdf,
  buildYinelemeKontrolPdf,
  type ReportPdfDocument,
} from '../lib/reportPdf';
import { ReportPdfPreviewModal } from '../components/ReportPdfPreviewModal';
import {
  KONTROL_SUBPAGES,
  type ChartAccount,
  type JournalBA,
  type JournalEntry,
  type KontrolSubPageId,
} from '../types/finance';

interface KontrolViewProps {
  activeSubPage: KontrolSubPageId;
  chartAccounts: ChartAccount[];
  chartAccountsByCode: Map<string, ChartAccount>;
  journalEntries: JournalEntry[];
  canExportPdf?: boolean;
  hasMoreJournalEntries?: boolean;
  loadingMoreJournal?: boolean;
  onLoadAllJournalEntries?: () => Promise<JournalEntry[]>;
  onNavigateToDataEntry: () => void;
  onToast?: (msg: string) => void;
}

interface UnbilledVatRow {
  id: string;
  entryIdLabel: string;
  entryNo: number;
  lineOrder: number;
  date: string;
  accountCode: string;
  accountName: string;
  ba: JournalBA;
  description: string;
  machine: string;
  baseAmount: number;
  vatAmount: number;
  totalAmount: number;
}

type SortField =
  | 'entryNo'
  | 'date'
  | 'accountCode'
  | 'accountName'
  | 'ba'
  | 'description'
  | 'machine'
  | 'baseAmount'
  | 'vatAmount'
  | 'totalAmount';

type SortDirection = 'asc' | 'desc';

const SORT_COLUMNS: {
  key: SortField;
  label: string;
  align: 'left' | 'right';
}[] = [
  { key: 'entryNo', label: 'ID kodu', align: 'left' },
  { key: 'date', label: 'Tarih', align: 'left' },
  { key: 'accountCode', label: 'Hesap Kodu', align: 'left' },
  { key: 'accountName', label: 'Hesap Adı', align: 'left' },
  { key: 'ba', label: 'B/A', align: 'left' },
  { key: 'description', label: 'Açıklama', align: 'left' },
  { key: 'machine', label: 'Makina', align: 'left' },
  { key: 'baseAmount', label: 'Matrah', align: 'right' },
  { key: 'vatAmount', label: 'KDV', align: 'right' },
  { key: 'totalAmount', label: 'Toplam', align: 'right' },
];

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function formatFullDateTR(iso: string): string {
  if (!iso || iso.length < 10) return '—';
  return formatDateTR(iso);
}

export function KontrolView({
  activeSubPage,
  chartAccounts,
  chartAccountsByCode,
  journalEntries,
  canExportPdf = true,
  hasMoreJournalEntries = false,
  loadingMoreJournal = false,
  onLoadAllJournalEntries,
  onNavigateToDataEntry,
  onToast,
}: KontrolViewProps) {
  const [selectedAccountCode, setSelectedAccountCode] = useState<string>('ALL');
  const [baFilter, setBaFilter] = useState<'ALL' | JournalBA>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortField, setSortField] = useState<SortField>('date');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');

  const [pdfPreviewDoc, setPdfPreviewDoc] = useState<ReportPdfDocument | null>(
    null,
  );
  const [pdfBusy, setPdfBusy] = useState<'preview' | 'download' | null>(null);

  const subPageMeta =
    KONTROL_SUBPAGES.find((p) => p.id === activeSubPage) ?? KONTROL_SUBPAGES[0];
  const isTutariOlmayanlar = activeSubPage === 'tutari_bilgisi_olmayanlar';
  const isYinelemeKontrol = activeSubPage === 'yineleme_kontrol';

  useEffect(() => {
    setSelectedAccountCode('ALL');
  }, [activeSubPage]);

  // Base rows depend on active Kontrol sub-page:
  // - fatura_kesilmeyenler: KDV tutarı > 0 ve belge numarası boş
  // - tutari_bilgisi_olmayanlar: Toplam tutarı 1,00 olan hareketler
  // - yineleme_kontrol: Aynı evrak için hesap kodu, açıklama ve toplam tutarı aynı olan hareketler
  const baseRows = useMemo<UnbilledVatRow[]>(() => {
    const toRow = (e: JournalEntry): UnbilledVatRow => {
      const vat = round2(e.vatAmount || 0);
      const total = round2(e.totalAmount || 0);
      const code = (e.accountCode || '').trim();
      const resolvedName =
        (e.accountName || '').trim() ||
        chartAccountsByCode.get(code)?.name ||
        '—';

      return {
        id: e.id,
        entryIdLabel: formatEntryId(e.entryNo, e.idPrefix, true),
        entryNo: e.entryNo ?? 0,
        lineOrder: e.lineOrder ?? 0,
        date: e.date || '',
        accountCode: code,
        accountName: resolvedName,
        ba: e.ba,
        description: (e.description || '').trim(),
        machine: (e.machine || '').trim(),
        baseAmount: round2(e.baseAmount || 0),
        vatAmount: vat,
        totalAmount: total,
      };
    };

    const list: UnbilledVatRow[] = [];

    if (isYinelemeKontrol) {
      const groups = new Map<string, JournalEntry[]>();
      for (const e of journalEntries) {
        const voucherKey = getVoucherKey(e.entryNo, e.idPrefix);
        const code = (e.accountCode || '').trim();
        const descNorm = (e.description || '')
          .replace(/\s+/g, ' ')
          .trim()
          .toLocaleLowerCase('tr');
        const totalExact = cleanAmount(e.totalAmount || 0);
        const dupKey = `${voucherKey}\u0000${code}\u0000${descNorm}\u0000${totalExact}`;
        const bucket = groups.get(dupKey);
        if (bucket) {
          bucket.push(e);
        } else {
          groups.set(dupKey, [e]);
        }
      }

      for (const bucket of groups.values()) {
        if (bucket.length < 2) continue;
        for (const e of bucket) {
          list.push(toRow(e));
        }
      }
    } else {
      for (const e of journalEntries) {
        const vat = round2(e.vatAmount || 0);
        const total = round2(e.totalAmount || 0);
        if (isTutariOlmayanlar) {
          if (Math.abs(total - 1) >= 0.005) continue;
        } else {
          const docNo = (e.docNo || '').trim();
          if (vat <= 0.005 || docNo !== '') continue;
        }
        list.push(toRow(e));
      }
    }

    list.sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      if (a.entryNo !== b.entryNo) return b.entryNo - a.entryNo;
      const idCmp = b.entryIdLabel.localeCompare(a.entryIdLabel, 'tr', {
        numeric: true,
      });
      if (idCmp !== 0) return idCmp;
      if (isYinelemeKontrol) {
        const codeCmp = a.accountCode.localeCompare(b.accountCode, 'tr', {
          numeric: true,
        });
        if (codeCmp !== 0) return codeCmp;
      }
      return a.lineOrder - b.lineOrder;
    });

    return list;
  }, [
    journalEntries,
    chartAccountsByCode,
    isTutariOlmayanlar,
    isYinelemeKontrol,
  ]);

  // Account code options: only accounts present in baseRows
  const matchingAccounts = useMemo(() => {
    const countByCode = new Map<string, { name: string; count: number }>();
    for (const r of baseRows) {
      const key = r.accountCode;
      if (!key) continue;
      const prev = countByCode.get(key);
      if (prev) {
        prev.count += 1;
      } else {
        countByCode.set(key, { name: r.accountName, count: 1 });
      }
    }

    const matched: { code: string; name: string; count: number }[] = [];
    for (const [code, info] of countByCode.entries()) {
      matched.push({ code, name: info.name, count: info.count });
    }
    matched.sort((a, b) =>
      a.code.localeCompare(b.code, 'tr', { numeric: true }),
    );

    return matched;
  }, [baseRows]);

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return baseRows.filter((r) => {
      if (
        selectedAccountCode !== 'ALL' &&
        r.accountCode !== selectedAccountCode
      ) {
        return false;
      }
      if (baFilter !== 'ALL' && r.ba !== baFilter) {
        return false;
      }
      if (dateFrom && r.date < dateFrom) return false;
      if (dateTo && r.date > dateTo) return false;
      if (q) {
        const hay = [
          r.entryIdLabel,
          r.accountCode,
          r.accountName,
          r.description,
          r.machine,
          r.ba,
          formatFullDateTR(r.date),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    baseRows,
    selectedAccountCode,
    baFilter,
    dateFrom,
    dateTo,
    searchTerm,
  ]);

  function handleSort(field: SortField) {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
      return;
    }
    setSortField(field);
    const defaultDesc =
      field === 'date' ||
      field === 'entryNo' ||
      field === 'baseAmount' ||
      field === 'vatAmount' ||
      field === 'totalAmount';
    setSortDirection(defaultDesc ? 'desc' : 'asc');
  }

  const sortedRows = useMemo(() => {
    const copy = [...filteredRows];
    const dir = sortDirection === 'asc' ? 1 : -1;
    copy.sort((a, b) => {
      let cmp = 0;
      switch (sortField) {
        case 'entryNo':
          cmp =
            a.entryNo - b.entryNo ||
            a.entryIdLabel.localeCompare(b.entryIdLabel, 'tr', {
              numeric: true,
            }) ||
            a.lineOrder - b.lineOrder;
          break;
        case 'date':
          cmp = a.date.localeCompare(b.date);
          break;
        case 'accountCode':
          cmp = a.accountCode.localeCompare(b.accountCode, 'tr', {
            numeric: true,
          });
          break;
        case 'accountName':
          cmp = a.accountName.localeCompare(b.accountName, 'tr', {
            sensitivity: 'base',
          });
          break;
        case 'ba':
          cmp = a.ba.localeCompare(b.ba, 'tr', { sensitivity: 'base' });
          break;
        case 'description':
          cmp = (a.description || '').localeCompare(b.description || '', 'tr', {
            sensitivity: 'base',
          });
          break;
        case 'machine':
          cmp = (a.machine || '').localeCompare(b.machine || '', 'tr', {
            sensitivity: 'base',
          });
          break;
        case 'baseAmount':
          cmp = a.baseAmount - b.baseAmount;
          break;
        case 'vatAmount':
          cmp = a.vatAmount - b.vatAmount;
          break;
        case 'totalAmount':
          cmp = a.totalAmount - b.totalAmount;
          break;
      }
      if (cmp !== 0) return cmp * dir;
      // Deterministic tie-breaker
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      if (a.entryNo !== b.entryNo) return b.entryNo - a.entryNo;
      const idCmp = b.entryIdLabel.localeCompare(a.entryIdLabel, 'tr', {
        numeric: true,
      });
      if (idCmp !== 0) return idCmp;
      if (isYinelemeKontrol) {
        const codeCmp = a.accountCode.localeCompare(b.accountCode, 'tr', {
          numeric: true,
        });
        if (codeCmp !== 0) return codeCmp;
      }
      return a.lineOrder - b.lineOrder;
    });
    return copy;
  }, [filteredRows, sortField, sortDirection, isYinelemeKontrol]);

  const totals = useMemo(() => {
    let baseAmount = 0;
    let vatAmount = 0;
    let totalAmount = 0;
    for (const r of sortedRows) {
      baseAmount += r.baseAmount;
      vatAmount += r.vatAmount;
      totalAmount += r.totalAmount;
    }
    return {
      baseAmount: round2(baseAmount),
      vatAmount: round2(vatAmount),
      totalAmount: round2(totalAmount),
    };
  }, [sortedRows]);

  const hasActiveFilter =
    selectedAccountCode !== 'ALL' ||
    baFilter !== 'ALL' ||
    searchTerm.trim() !== '' ||
    dateFrom !== '' ||
    dateTo !== '';

  function clearFilters() {
    setSelectedAccountCode('ALL');
    setBaFilter('ALL');
    setSearchTerm('');
    setDateFrom('');
    setDateTo('');
  }

  const selectedAccountLabel = useMemo(() => {
    if (selectedAccountCode === 'ALL') return 'Tüm Hesap Kodları';
    const matched = matchingAccounts.find(
      (a) => a.code === selectedAccountCode,
    );
    if (matched) return `${matched.code} · ${matched.name}`;
    const acc = chartAccountsByCode.get(selectedAccountCode);
    return acc ? `${acc.code} · ${acc.name}` : selectedAccountCode;
  }, [selectedAccountCode, matchingAccounts, chartAccountsByCode]);

  async function handlePdfAction(action: 'preview' | 'download') {
    if (!canExportPdf) {
      onToast?.('PDF dışa aktarma yetkiniz bulunmuyor.');
      return;
    }
    if (sortedRows.length === 0) {
      onToast?.('Dışa aktarılacak kayıt bulunamadı.');
      return;
    }
    try {
      setPdfBusy(action);
      const pdfBuilder = isYinelemeKontrol
        ? buildYinelemeKontrolPdf
        : isTutariOlmayanlar
          ? buildTutariBilgisiOlmayanlarPdf
          : buildFaturaKesilmeyenlerPdf;
      const doc = await pdfBuilder({
        rows: sortedRows.map((r) => ({
          entryIdLabel: r.entryIdLabel,
          date: r.date,
          accountCode: r.accountCode,
          accountName: r.accountName,
          ba: r.ba,
          description: r.description || '—',
          machine: r.machine || '—',
          baseAmount: r.baseAmount,
          vatAmount: r.vatAmount,
          totalAmount: r.totalAmount,
        })),
        totals,
        accountLabel: selectedAccountLabel,
        dateFrom,
        dateTo,
      });

      if (action === 'preview') {
        setPdfPreviewDoc(doc);
      } else {
        triggerBrowserDownload(doc.pdfBlob, doc.filename);
        onToast?.(`PDF indirildi: ${doc.filename}`);
      }
    } catch (err) {
      console.error(err);
      onToast?.('PDF oluşturulurken bir hata oluştu.');
    } finally {
      setPdfBusy(null);
    }
  }

  async function handleExportExcel() {
    if (sortedRows.length === 0) {
      onToast?.('Dışa aktarılacak kayıt bulunamadı.');
      return;
    }

    const XLSX = await import('xlsx');

    const aoa: (string | number)[][] = [
      [
        'ID Kodu',
        'Tarih',
        'Hesap Kodu',
        'Hesap Adı',
        'B/A',
        'Açıklama',
        'Makina',
        'Matrah',
        'KDV',
        'Toplam',
      ],
      ...sortedRows.map((r) => [
        r.entryIdLabel,
        formatFullDateTR(r.date),
        r.accountCode,
        r.accountName,
        r.ba,
        r.description || '—',
        r.machine || '—',
        r.baseAmount,
        r.vatAmount,
        r.totalAmount,
      ]),
      [
        'TOPLAM',
        `${sortedRows.length} Kayıt`,
        '',
        '',
        '',
        '',
        '',
        totals.baseAmount,
        totals.vatAmount,
        totals.totalAmount,
      ],
    ];

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [
      { wch: 12 },
      { wch: 13 },
      { wch: 16 },
      { wch: 32 },
      { wch: 9 },
      { wch: 38 },
      { wch: 24 },
      { wch: 16 },
      { wch: 15 },
      { wch: 17 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      ws,
      isYinelemeKontrol
        ? 'Yineleme Kontrol'
        : isTutariOlmayanlar
          ? 'Tutarı Bilgisi Olmayanlar'
          : 'Fatura Kesilmeyenler',
    );
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([out], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const dateTag = new Date().toISOString().slice(0, 10);
    const filename = `${
      isYinelemeKontrol
        ? 'yineleme-kontrol'
        : isTutariOlmayanlar
          ? 'tutari-bilgisi-olmayanlar'
          : 'fatura-kesilmeyenler'
    }-${dateTag}.xlsx`;
    triggerBrowserDownload(blob, filename);
    onToast?.(`Excel indirildi: ${filename}`);
  }

  return (
    <div className="space-y-6">
      {/* Sub-page header & export controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <ClipboardCheck className="w-5 h-5 text-amber-600 shrink-0" />
            <h2 className="font-display text-lg font-bold text-slate-900">
              {subPageMeta.label}
            </h2>
          </div>
          <p className="text-xs text-slate-500">{subPageMeta.subtitle}</p>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          {canExportPdf && (
            <>
              <button
                type="button"
                onClick={() => void handlePdfAction('preview')}
                disabled={pdfBusy !== null || filteredRows.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 hover:text-slate-900 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                {pdfBusy === 'preview' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Eye className="w-3.5 h-3.5 text-slate-500" />
                )}
                <span>PDF Görüntüle</span>
              </button>
              <button
                type="button"
                onClick={() => void handlePdfAction('download')}
                disabled={pdfBusy !== null || filteredRows.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-900 text-white hover:bg-slate-800 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                {pdfBusy === 'download' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileText className="w-3.5 h-3.5 text-amber-400" />
                )}
                <span>PDF İndir</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={filteredRows.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-emerald-700 text-white hover:bg-emerald-800 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Excel İndir</span>
          </button>
        </div>
      </div>

      {hasMoreJournalEntries && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              Hızlı açılış ve kota koruması için şu an yalnızca{' '}
              <strong>son {journalEntries.length.toLocaleString('tr-TR')} hareket satırı</strong>{' '}
              yüklüdür. Tüm geçmiş kayıtları denetlemek için tüm hareketleri yükleyebilirsiniz.
            </div>
          </div>
          {onLoadAllJournalEntries && (
            <button
              type="button"
              disabled={loadingMoreJournal}
              onClick={() => void onLoadAllJournalEntries()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              {loadingMoreJournal && (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              )}
              <span>
                {loadingMoreJournal ? 'Yükleniyor...' : 'Tüm Hareketleri Yükle'}
              </span>
            </button>
          )}
        </div>
      )}

      {/* Filters bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
            <span>Hesap Kodu ve Hareket Filtreleri</span>
          </div>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 hover:text-amber-900 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Filtreleri Temizle</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-3">
          {/* Hesap Kodu Seçeneği */}
          <div className="xl:col-span-4 space-y-1">
            <label
              htmlFor="kontrol-account-select"
              className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500"
            >
              Hesap Kodu
            </label>
            <select
              id="kontrol-account-select"
              value={selectedAccountCode}
              onChange={(e) => setSelectedAccountCode(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500"
            >
              <option value="ALL">
                Tüm Hesap Kodları ({baseRows.length} kayıt)
              </option>
              {matchingAccounts.map((acc) => (
                <option key={acc.code} value={acc.code}>
                  {acc.code} — {acc.name} ({acc.count})
                </option>
              ))}
            </select>
          </div>

          {/* Search */}
          <div className="xl:col-span-3 space-y-1">
            <label
              htmlFor="kontrol-search-input"
              className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500"
            >
              Arama
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="kontrol-search-input"
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="ID, hesap, açıklama, makina..."
                className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500"
              />
            </div>
          </div>

          {/* B/A Filter */}
          <div className="xl:col-span-1 space-y-1">
            <label
              htmlFor="kontrol-ba-select"
              className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500"
            >
              B/A
            </label>
            <select
              id="kontrol-ba-select"
              value={baFilter}
              onChange={(e) =>
                setBaFilter(e.target.value as 'ALL' | JournalBA)
              }
              className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500"
            >
              <option value="ALL">Tümü</option>
              <option value="Borç">Borç</option>
              <option value="Alacak">Alacak</option>
            </select>
          </div>

          {/* Date From */}
          <div className="xl:col-span-2 space-y-1">
            <label
              htmlFor="kontrol-date-from"
              className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500"
            >
              Başlangıç Tarihi
            </label>
            <input
              id="kontrol-date-from"
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500"
            />
          </div>

          {/* Date To */}
          <div className="xl:col-span-2 space-y-1">
            <label
              htmlFor="kontrol-date-to"
              className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500"
            >
              Bitiş Tarihi
            </label>
            <input
              id="kontrol-date-to"
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500"
            />
          </div>
        </div>
      </div>

      {/* Summary strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            {isYinelemeKontrol
              ? 'Yinelenen Hareket'
              : isTutariOlmayanlar
                ? 'Tutarı 1,00 Olan Hareket'
                : 'Fatura Kesilmeyen Hareket'}
          </div>
          <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900">
            {filteredRows.length}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 truncate">
            {selectedAccountLabel}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Toplam Matrah
          </div>
          <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900">
            {formatNumber(totals.baseAmount)} ₺
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            {isYinelemeKontrol
              ? 'Aynı evrakta tekrar eden satırlar'
              : isTutariOlmayanlar
                ? 'Toplam tutarı 1,00 olan satırlar'
                : 'Belge numarası boş satırlar'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Toplam KDV Tutarı
          </div>
          <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-amber-700">
            {formatNumber(totals.vatAmount)} ₺
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            {isYinelemeKontrol
              ? 'Tekrar eden satırların KDV toplamı'
              : isTutariOlmayanlar
                ? 'Toplam tutarı 1,00 olan satırlar'
                : 'KDV > 0 ve belge no yok'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Genel Toplam
          </div>
          <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900">
            {formatNumber(totals.totalAmount)} ₺
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            Matrah + KDV toplamı
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filteredRows.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <div className="text-sm font-semibold text-slate-800">
              {baseRows.length === 0
                ? isYinelemeKontrol
                  ? 'Aynı evrakta hesap kodu, açıklama ve toplam tutarı aynı olan yinelenen hareket bulunmuyor.'
                  : isTutariOlmayanlar
                    ? 'Toplam tutarı 1,00 olan hareket bulunmuyor.'
                    : 'KDV tutarı olup belge numarası eksik hareket bulunmuyor.'
                : 'Seçilen filtrelere uygun kayıt bulunamadı.'}
            </div>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {isYinelemeKontrol
                ? 'Bu listede aynı evrak içinde hesap kodu, açıklama ve toplam tutar bilgisi birden fazla kez kaydedilmiş muhasebe satırları gösterilir.'
                : isTutariOlmayanlar
                  ? 'Bu listede yalnızca toplam tutarı 1,00 olarak kaydedilmiş muhasebe satırları gösterilir.'
                  : 'Bu listede yalnızca KDV tutarı sıfırdan büyük olup belge numarası alanı boş bırakılmış muhasebe satırları gösterilir.'}
            </p>
            <div className="pt-1 flex items-center justify-center gap-2">
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="px-3.5 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Filtreleri Temizle
                </button>
              )}
              <button
                type="button"
                onClick={onNavigateToDataEntry}
                className="px-3.5 py-2 text-xs font-semibold bg-amber-600 text-white hover:bg-amber-700 rounded-lg cursor-pointer"
              >
                Hareketlere Git
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-900 text-slate-100 border-b border-slate-800">
                  {SORT_COLUMNS.map((col) => {
                    const isActive = sortField === col.key;
                    const Icon = !isActive
                      ? ArrowUpDown
                      : sortDirection === 'asc'
                        ? ArrowUp
                        : ArrowDown;
                    return (
                      <th
                        key={col.key}
                        aria-sort={
                          isActive
                            ? sortDirection === 'asc'
                              ? 'ascending'
                              : 'descending'
                            : 'none'
                        }
                        className={`p-0 font-semibold uppercase tracking-wider text-[11px] whitespace-nowrap select-none ${
                          col.align === 'right' ? 'text-right' : 'text-left'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSort(col.key)}
                          title={`${col.label} alanına göre sırala`}
                          className={`w-full px-3 py-3 inline-flex items-center gap-1.5 cursor-pointer transition-colors hover:bg-slate-800/80 ${
                            col.align === 'right'
                              ? 'justify-end'
                              : 'justify-start'
                          } ${isActive ? 'text-amber-300' : 'text-slate-100'}`}
                        >
                          <span>{col.label}</span>
                          <Icon
                            className={`w-3.5 h-3.5 shrink-0 ${
                              isActive ? 'text-amber-400' : 'text-slate-400'
                            }`}
                          />
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sortedRows.map((row) => (
                  <tr
                    key={row.id}
                    className="hover:bg-amber-50/40 transition-colors"
                  >
                    <td className="px-3 py-2.5 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      {row.entryIdLabel}
                    </td>
                    <td className="px-3 py-2.5 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatFullDateTR(row.date)}
                    </td>
                    <td className="px-3 py-2.5 font-mono font-semibold text-slate-800 whitespace-nowrap">
                      {row.accountCode}
                    </td>
                    <td className="px-3 py-2.5 text-slate-900 font-medium min-w-[180px]">
                      {row.accountName}
                    </td>
                    <td
                      className={`px-3 py-2.5 font-semibold whitespace-nowrap ${
                        row.ba === 'Borç'
                          ? 'text-emerald-700'
                          : 'text-rose-700'
                      }`}
                    >
                      {row.ba}
                    </td>
                    <td className="px-3 py-2.5 text-slate-700 min-w-[200px]">
                      {row.description || '—'}
                    </td>
                    <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap">
                      {row.machine || '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                      {formatNumber(row.baseAmount)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-amber-700 whitespace-nowrap">
                      {formatNumber(row.vatAmount)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                      {formatNumber(row.totalAmount)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-900 text-white border-t border-slate-800">
                  <td
                    colSpan={7}
                    className="px-3 py-3 text-left font-semibold text-xs"
                  >
                    TOPLAM ({filteredRows.length} Kayıt)
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                    {formatNumber(totals.baseAmount)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums font-bold text-amber-300 whitespace-nowrap">
                    {formatNumber(totals.vatAmount)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums font-bold text-emerald-300 whitespace-nowrap">
                    {formatNumber(totals.totalAmount)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      <ReportPdfPreviewModal
        doc={pdfPreviewDoc}
        onClose={() => setPdfPreviewDoc(null)}
        onDownload={(d) => {
          triggerBrowserDownload(d.pdfBlob, d.filename);
          onToast?.(`PDF indirildi: ${d.filename}`);
        }}
      />
    </div>
  );
}
