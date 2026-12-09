import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  FolderDown,
  Image as ImageIcon,
  Info,
  Loader2,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  formatEntryId,
  formatMonthLabel,
  formatNumber,
  getVoucherKey,
} from '../lib/format';
import {
  buildCombinedMuavinPdfData,
  exportMuavinLedgers,
  triggerBrowserDownload,
  type MuavinAccountLedger,
  type MuavinExportFormat,
  type MuavinExportRow,
} from '../lib/muavinExport';
import {
  buildCariBakiyePdf,
  buildGelirGiderDetayPdf,
  buildGelirGiderSummaryPdf,
  buildNakitAkisiPdf,
  buildOrtakMakinaPdf,
  buildVadeliBaPdf,
  type ReportPdfDocument,
} from '../lib/reportPdf';
import { ReportPdfPreviewModal } from '../components/ReportPdfPreviewModal';
import {
  REPORT_SUBPAGES,
  type ChartAccount,
  type ChartAccountAPType,
  type JournalEntry,
  type Machine,
  type ReportSubPageId,
} from '../types/finance';

interface ReportsViewProps {
  activeReport: ReportSubPageId;
  onSelectReport: (reportId: ReportSubPageId) => void;
  allowedReports?: ReportSubPageId[];
  chartAccounts: ChartAccount[];
  chartAccountsByCode: Map<string, ChartAccount>;
  journalEntries: JournalEntry[];
  machines: Machine[];
  canExportPdf?: boolean;
  hasMoreJournalEntries?: boolean;
  loadingMoreJournal?: boolean;
  onLoadAllJournalEntries?: () => Promise<JournalEntry[]>;
  onNavigateToDataEntry: () => void;
  onToast?: (msg: string) => void;
}

type ActivityMode = 'with_activity' | 'non_zero_balance' | 'all';
type ApSectionKey = ChartAccountAPType | 'Tanımsız';
type MuavinFilterMode = 'account' | 'shortCode';

const AP_SECTION_ORDER: ApSectionKey[] = [
  'Aktif',
  'Pasif',
  'Z Sermaye',
  'Gel/Gid',
  'Tanımsız',
];

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function formatFullDateTR(iso: string): string {
  if (!iso || iso.length < 10) return iso;
  const [y, m, d] = iso.slice(0, 10).split('-');
  if (!y || !m || !d) return iso;
  return `${d}.${m}.${y}`;
}

function getBalanceLabel(balance: number): {
  direction: 'B' | 'A' | 'S';
  textColor: string;
  formatted: string;
} {
  if (balance > 0.005) {
    return {
      direction: 'B',
      textColor: 'text-emerald-700',
      formatted: `${formatNumber(balance)} (B)`,
    };
  }
  if (balance < -0.005) {
    return {
      direction: 'A',
      textColor: 'text-rose-700',
      formatted: `-${formatNumber(Math.abs(balance))} (A)`,
    };
  }
  return {
    direction: 'S',
    textColor: 'text-slate-400',
    formatted: '0,00',
  };
}

interface AccountReportRow {
  code: string;
  name: string;
  shortCode: string;
  apType: ApSectionKey;
  debit: number;
  credit: number;
  balance: number;
  entryCount: number;
}

interface ShortCodeGroup {
  shortCode: string;
  apType: ApSectionKey;
  debit: number;
  credit: number;
  balance: number;
  entryCount: number;
  accounts: AccountReportRow[];
}

interface ApSectionGroup {
  apType: ApSectionKey;
  debit: number;
  credit: number;
  balance: number;
  entryCount: number;
  accountCount: number;
  shortGroups: ShortCodeGroup[];
}

interface GelirGiderMachineRow {
  key: string;
  machineName: string;
  cins1: string;
  cins2: string;
  incomeByPeriod: Record<string, number>;
  expenseByPeriod: Record<string, number>;
  netByPeriod: Record<string, number>;
  totalIncome: number;
  totalExpense: number;
  totalNet: number;
  hasActivity: boolean;
}

interface GelirGiderCins1Group {
  cins1: string;
  machines: GelirGiderMachineRow[];
  incomeByPeriod: Record<string, number>;
  expenseByPeriod: Record<string, number>;
  netByPeriod: Record<string, number>;
  totalIncome: number;
  totalExpense: number;
  totalNet: number;
}

interface GelirGiderDetayAccountRow {
  key: string;
  kind: 'income' | 'expense';
  accountCode: string;
  accountName: string;
  amountByPeriod: Record<string, number>;
  total: number;
}

interface GelirGiderDetayMachineNode {
  key: string;
  machineName: string;
  cins1: string;
  cins2: string;
  accounts: GelirGiderDetayAccountRow[];
  incomeByPeriod: Record<string, number>;
  expenseByPeriod: Record<string, number>;
  netByPeriod: Record<string, number>;
  totalIncome: number;
  totalExpense: number;
  totalNet: number;
}

interface GelirGiderDetayCins1Group {
  cins1: string;
  machines: GelirGiderDetayMachineNode[];
  incomeByPeriod: Record<string, number>;
  expenseByPeriod: Record<string, number>;
  netByPeriod: Record<string, number>;
  totalIncome: number;
  totalExpense: number;
  totalNet: number;
}

interface OrtakMakinaMachineRow {
  key: string;
  machineName: string;
  cins1: string;
  cins2: string;
  shareRate: number;
  partnerNote: string;
  incomeBase: number;
  incomeVat: number;
  incomeTotal: number;
  expenseBase: number;
  expenseVat: number;
  expenseTotal: number;
  netBase: number;
  netVat: number;
  netTotal: number;
  entryCount: number;
  hasActivity: boolean;
}

interface OrtakMakinaCins1Group {
  cins1: string;
  machines: OrtakMakinaMachineRow[];
  incomeBase: number;
  incomeVat: number;
  incomeTotal: number;
  expenseBase: number;
  expenseVat: number;
  expenseTotal: number;
  netBase: number;
  netVat: number;
  netTotal: number;
}

interface VadeliBaAccountRow {
  accountCode: string;
  accountName: string;
  shortCode: string;
  byShortCode: Record<string, number>;
  total: number;
}

interface VadeliBaDateGroup {
  dateKey: string; // YYYY-MM-DD or NO_DUE_DATE_KEY
  dateLabel: string; // DD.MM.YYYY or 'Vade Tarihi Yok'
  accounts: VadeliBaAccountRow[];
  byShortCode: Record<string, number>;
  total: number;
}

interface VadeliBaPeriodGroup {
  periodKey: string; // YYYY-MM or NO_DUE_DATE_KEY
  periodLabel: string; // e.g. 'Aralık 2026' or 'Vadesiz'
  dates: VadeliBaDateGroup[];
  byShortCode: Record<string, number>;
  total: number;
  accountCount: number;
}

interface NakitAkisiAccountRow {
  accountCode: string;
  accountName: string;
  shortCode: string;
  byPeriod: Record<string, number>;
  total: number;
}

const NO_DUE_DATE_KEY = '__NO_DUE_DATE__';
const UNASSIGNED_CINS1 = 'Genel İşletme (Makinasız)';
const OTHER_MACHINE_CINS1 = 'Diğer Makina';

function classifyJournalEntryGelirGider(
  entry: JournalEntry,
  apType: ChartAccountAPType | undefined,
  vouchersWithEmbeddedVat: Set<string>,
  amountMode: 'kdvli' | 'kdvsiz' | 'kdv' = 'kdvli',
): { kind: 'income' | 'expense'; amount: number } | null {
  const code = entry.accountCode.trim();
  if (!code) return null;
  const rawBase = Number.isFinite(entry.baseAmount) ? entry.baseAmount : 0;
  const rawTotal = Number.isFinite(entry.totalAmount) ? entry.totalAmount : 0;
  const rawVat = Number.isFinite(entry.vatAmount) ? entry.vatAmount : 0;

  // KDV'li veya KDV modunda fişteki 6xx/7xx satırlarında KDV tutulmadıysa ayrı 391/191 KDV satırlarını ekle
  if (
    (amountMode === 'kdvli' || amountMode === 'kdv') &&
    !vouchersWithEmbeddedVat.has(getVoucherKey(entry.entryNo, entry.idPrefix))
  ) {
    const standaloneVatAmt =
      amountMode === 'kdv'
        ? Math.abs(rawVat) > 0.0001
          ? rawVat
          : rawTotal
        : rawTotal;
    if (Math.abs(standaloneVatAmt) >= 0.0001) {
      if (code.startsWith('391') && entry.ba === 'Alacak') {
        return { kind: 'income', amount: standaloneVatAmt };
      }
      if (code.startsWith('191') && entry.ba === 'Borç') {
        return { kind: 'expense', amount: standaloneVatAmt };
      }
    }
  }

  const amt =
    amountMode === 'kdvsiz'
      ? rawBase > 0
        ? rawBase
        : Math.max(0, round2(rawTotal - rawVat))
      : amountMode === 'kdv'
        ? rawVat
        : rawTotal;
  if (Math.abs(amt) < 0.0001) return null;

  // Satış / Gelir hesapları (60x, 64x, 67x)
  if (code.startsWith('60') || code.startsWith('64') || code.startsWith('67')) {
    return {
      kind: 'income',
      amount: entry.ba === 'Alacak' ? amt : -amt,
    };
  }

  // Satıştan İade / İskonto (61x) -> Gelirden düşülür
  if (code.startsWith('61')) {
    return {
      kind: 'income',
      amount: entry.ba === 'Borç' ? -amt : amt,
    };
  }

  // Maliyet ve Gider hesapları (7xx, 62x, 63x, 65x, 66x, 68x)
  if (
    code.startsWith('7') ||
    code.startsWith('62') ||
    code.startsWith('63') ||
    code.startsWith('65') ||
    code.startsWith('66') ||
    code.startsWith('68')
  ) {
    return {
      kind: 'expense',
      amount: entry.ba === 'Borç' ? amt : -amt,
    };
  }

  // Özel açılmış Gel/Gid hesapları (391/191 KDV hesapları hariç)
  if (apType === 'Gel/Gid' && !code.startsWith('391') && !code.startsWith('191')) {
    return {
      kind: entry.ba === 'Alacak' ? 'income' : 'expense',
      amount: amt,
    };
  }

  return null;
}

export function ReportsView({
  activeReport,
  onSelectReport,
  allowedReports,
  chartAccounts,
  chartAccountsByCode,
  journalEntries,
  machines,
  canExportPdf = true,
  hasMoreJournalEntries = false,
  loadingMoreJournal = false,
  onLoadAllJournalEntries,
  onNavigateToDataEntry,
  onToast,
}: ReportsViewProps) {
  // --- Cari Bakiye Raporu State ---
  const [search, setSearch] = useState('');
  const [apFilter, setApFilter] = useState<'ALL' | ApSectionKey>('ALL');
  const [activityMode, setActivityMode] = useState<ActivityMode>('with_activity');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [collapsedApSections, setCollapsedApSections] = useState<Set<ApSectionKey>>(
    () => new Set(),
  );
  const [expandedShortGroups, setExpandedShortGroups] = useState<Set<string>>(
    () => new Set(),
  );

  // --- Cari Hareketler (Muavin) State ---
  const [muavinFilterMode, setMuavinFilterMode] =
    useState<MuavinFilterMode>('account');
  const [muavinQuery, setMuavinQuery] = useState('');
  const [selectedAccountCode, setSelectedAccountCode] = useState('');
  const [selectedShortCode, setSelectedShortCode] = useState('');
  const [muavinDateFrom, setMuavinDateFrom] = useState('');
  const [muavinDateTo, setMuavinDateTo] = useState('');
  const [hideBeforeZero, setHideBeforeZero] = useState(false);
  const [muavinPickerOpen, setMuavinPickerOpen] = useState(false);
  const [muavinActiveIdx, setMuavinActiveIdx] = useState(0);
  const [exportingFormat, setExportingFormat] = useState<MuavinExportFormat | null>(
    null,
  );
  const muavinPickerRef = useRef<HTMLDivElement | null>(null);
  const muavinOptionRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // --- Gelir Gider Raporu KDV'li State ---
  const [ggSearch, setGgSearch] = useState('');
  const [ggCins1Filter, setGgCins1Filter] = useState('ALL');
  const [ggPeriodFrom, setGgPeriodFrom] = useState('');
  const [ggPeriodTo, setGgPeriodTo] = useState('');
  const [ggOnlyWithActivity, setGgOnlyWithActivity] = useState(true);
  const [ggIncludeUnassigned, setGgIncludeUnassigned] = useState(true);
  const [collapsedCins1Groups, setCollapsedCins1Groups] = useState<Set<string>>(
    () => new Set(),
  );

  // --- Gelir Gider Raporu Detay KDV'li State ---
  const [ggdSearch, setGgdSearch] = useState('');
  const [ggdCins1Filter, setGgdCins1Filter] = useState('ALL');
  const [ggdKindFilter, setGgdKindFilter] = useState<'ALL' | 'income' | 'expense'>(
    'ALL',
  );
  const [ggdPeriodFrom, setGgdPeriodFrom] = useState('');
  const [ggdPeriodTo, setGgdPeriodTo] = useState('');
  const [ggdOnlyWithActivity, setGgdOnlyWithActivity] = useState(true);
  const [ggdIncludeUnassigned, setGgdIncludeUnassigned] = useState(true);
  const [collapsedDetayCins1, setCollapsedDetayCins1] = useState<Set<string>>(
    () => new Set(),
  );
  const [collapsedDetayMachines, setCollapsedDetayMachines] = useState<Set<string>>(
    () => new Set(),
  );

  // --- Ortak Makina Raporu State ---
  const [omSearch, setOmSearch] = useState('');
  const [omCins1Filter, setOmCins1Filter] = useState('ALL');
  const [omShareFilter, setOmShareFilter] = useState<'ALL' | 'PARTNER' | 'PASSIVE'>(
    'ALL',
  );
  const [omPeriodFrom, setOmPeriodFrom] = useState('');
  const [omPeriodTo, setOmPeriodTo] = useState('');
  const [omOnlyWithActivity, setOmOnlyWithActivity] = useState(true);
  const [collapsedOmCins1, setCollapsedOmCins1] = useState<Set<string>>(
    () => new Set(),
  );

  // --- Vadeli BA Raporu State ---
  const [vbaSearch, setVbaSearch] = useState('');
  const [vbaShortCodeFilter, setVbaShortCodeFilter] = useState('ALL');
  const [vbaDirectionFilter, setVbaDirectionFilter] = useState<'ALL' | 'B' | 'A'>(
    'ALL',
  );
  const [vbaDateFrom, setVbaDateFrom] = useState('');
  const [vbaDateTo, setVbaDateTo] = useState('');
  const [vbaHideZero, setVbaHideZero] = useState(false);
  const [vbaIncludeNoDueDate, setVbaIncludeNoDueDate] = useState(true);
  const [collapsedVbaPeriods, setCollapsedVbaPeriods] = useState<Set<string>>(
    () => new Set(),
  );
  const [collapsedVbaDates, setCollapsedVbaDates] = useState<Set<string>>(
    () => new Set(),
  );

  // --- Nakit Akışı Raporu State ---
  const [naSearch, setNaSearch] = useState('');
  const [naShortCodeFilter, setNaShortCodeFilter] = useState('ALL');
  const [naDirectionFilter, setNaDirectionFilter] = useState<'ALL' | 'B' | 'A'>(
    'ALL',
  );
  const [naDateFrom, setNaDateFrom] = useState('');
  const [naDateTo, setNaDateTo] = useState('');
  const [naHideZero, setNaHideZero] = useState(false);
  const [naIncludeNoDueDate, setNaIncludeNoDueDate] = useState(true);

  // --- Universal PDF Preview / Download State ---
  const [pdfPreviewDoc, setPdfPreviewDoc] = useState<ReportPdfDocument | null>(
    null,
  );
  const [pdfActionBusy, setPdfActionBusy] = useState<'preview' | 'download' | null>(
    null,
  );

  useEffect(() => {
    if (!muavinPickerOpen) return;
    const btn = muavinOptionRefs.current[muavinActiveIdx];
    btn?.scrollIntoView({ block: 'nearest' });
  }, [muavinActiveIdx, muavinPickerOpen, muavinFilterMode]);

  useEffect(() => {
    if (!muavinPickerOpen) return;
    function handleOutside(e: MouseEvent) {
      if (
        muavinPickerRef.current &&
        !muavinPickerRef.current.contains(e.target as Node)
      ) {
        setMuavinPickerOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [muavinPickerOpen]);

  // Aggregate journal entries within date range by accountCode (Cari Bakiye)
  const entryStatsByCode = useMemo(() => {
    const map = new Map<
      string,
      {
        debit: number;
        credit: number;
        balance: number;
        entryCount: number;
        fallbackName: string;
      }
    >();
    for (const e of journalEntries) {
      if (dateFrom && e.date < dateFrom) continue;
      if (dateTo && e.date > dateTo) continue;
      const code = e.accountCode.trim();
      if (!code) continue;
      const prev = map.get(code) ?? {
        debit: 0,
        credit: 0,
        balance: 0,
        entryCount: 0,
        fallbackName: e.accountName || code,
      };
      if (e.ba === 'Borç') {
        prev.debit = round2(prev.debit + e.totalAmount);
      } else {
        prev.credit = round2(prev.credit + e.totalAmount);
      }
      prev.balance = round2(prev.debit - prev.credit);
      prev.entryCount += 1;
      map.set(code, prev);
    }
    return map;
  }, [journalEntries, dateFrom, dateTo]);

  // All-time entry counts per account & shortCode (for Muavin picker sorting/hints)
  const allTimeStats = useMemo(() => {
    const byCode = new Map<string, { count: number; name: string }>();
    for (const e of journalEntries) {
      const code = e.accountCode.trim();
      if (!code) continue;
      const prev = byCode.get(code) ?? { count: 0, name: e.accountName || code };
      prev.count += 1;
      byCode.set(code, prev);
    }
    return byCode;
  }, [journalEntries]);

  // Build flat account rows (chartAccounts + any journal codes missing from chart)
  const allAccountRows = useMemo<AccountReportRow[]>(() => {
    const rows: AccountReportRow[] = [];
    const seenCodes = new Set<string>();

    for (const acc of chartAccounts) {
      seenCodes.add(acc.code);
      const st = entryStatsByCode.get(acc.code);
      const debit = st?.debit ?? 0;
      const credit = st?.credit ?? 0;
      rows.push({
        code: acc.code,
        name: acc.name,
        shortCode: acc.shortCode || 'Diğer',
        apType: acc.apType || 'Aktif',
        debit,
        credit,
        balance: round2(debit - credit),
        entryCount: st?.entryCount ?? 0,
      });
    }

    for (const [code, st] of entryStatsByCode.entries()) {
      if (seenCodes.has(code)) continue;
      const matched = chartAccountsByCode.get(code);
      rows.push({
        code,
        name: matched?.name || st.fallbackName,
        shortCode: matched?.shortCode || 'Tanımsız Grup',
        apType: matched?.apType ?? 'Tanımsız',
        debit: st.debit,
        credit: st.credit,
        balance: st.balance,
        entryCount: st.entryCount,
      });
    }

    return rows;
  }, [chartAccounts, chartAccountsByCode, entryStatsByCode]);

  // Group into A/P -> KISA_KODU -> Account hierarchy
  const { sections, grandTotals, totalShortGroups, totalAccounts } = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr');

    const apMap = new Map<ApSectionKey, Map<string, AccountReportRow[]>>();

    for (const row of allAccountRows) {
      if (apFilter !== 'ALL' && row.apType !== apFilter) continue;
      if (activityMode === 'with_activity' && row.entryCount === 0) continue;
      if (activityMode === 'non_zero_balance' && Math.abs(row.balance) <= 3) {
        continue;
      }
      if (q) {
        const hay = `${row.apType} ${row.shortCode} ${row.code} ${row.name}`.toLocaleLowerCase(
          'tr',
        );
        if (!hay.includes(q)) continue;
      }

      let shortMap = apMap.get(row.apType);
      if (!shortMap) {
        shortMap = new Map<string, AccountReportRow[]>();
        apMap.set(row.apType, shortMap);
      }
      const list = shortMap.get(row.shortCode) ?? [];
      list.push(row);
      shortMap.set(row.shortCode, list);
    }

    const builtSections: ApSectionGroup[] = [];
    let grandDebit = 0;
    let grandCredit = 0;
    let grandEntries = 0;
    let shortGroupCount = 0;
    let accountCount = 0;

    for (const apKey of AP_SECTION_ORDER) {
      const shortMap = apMap.get(apKey);
      if (!shortMap || shortMap.size === 0) continue;

      const shortGroups: ShortCodeGroup[] = [];
      let apDebit = 0;
      let apCredit = 0;
      let apEntries = 0;
      let apAccCount = 0;

      const sortedShortKeys = Array.from(shortMap.keys()).sort((a, b) =>
        a.localeCompare(b, 'tr', { numeric: true }),
      );

      for (const sc of sortedShortKeys) {
        const accs = (shortMap.get(sc) ?? []).sort((a, b) => {
          const nameCmp = a.name.localeCompare(b.name, 'tr', { numeric: true });
          if (nameCmp !== 0) return nameCmp;
          return a.code.localeCompare(b.code, 'tr', { numeric: true });
        });
        let scDebit = 0;
        let scCredit = 0;
        let scEntries = 0;
        for (const a of accs) {
          scDebit = round2(scDebit + a.debit);
          scCredit = round2(scCredit + a.credit);
          scEntries += a.entryCount;
        }
        shortGroups.push({
          shortCode: sc,
          apType: apKey,
          debit: scDebit,
          credit: scCredit,
          balance: round2(scDebit - scCredit),
          entryCount: scEntries,
          accounts: accs,
        });
        apDebit = round2(apDebit + scDebit);
        apCredit = round2(apCredit + scCredit);
        apEntries += scEntries;
        apAccCount += accs.length;
      }

      builtSections.push({
        apType: apKey,
        debit: apDebit,
        credit: apCredit,
        balance: round2(apDebit - apCredit),
        entryCount: apEntries,
        accountCount: apAccCount,
        shortGroups,
      });

      grandDebit = round2(grandDebit + apDebit);
      grandCredit = round2(grandCredit + apCredit);
      grandEntries += apEntries;
      shortGroupCount += shortGroups.length;
      accountCount += apAccCount;
    }

    return {
      sections: builtSections,
      grandTotals: {
        debit: grandDebit,
        credit: grandCredit,
        balance: round2(grandDebit - grandCredit),
        entryCount: grandEntries,
      },
      totalShortGroups: shortGroupCount,
      totalAccounts: accountCount,
    };
  }, [allAccountRows, apFilter, activityMode, search]);

  const allShortGroupKeys = useMemo(() => {
    const keys: string[] = [];
    for (const s of sections) {
      for (const g of s.shortGroups) {
        keys.push(`${s.apType}::${g.shortCode}`);
      }
    }
    return keys;
  }, [sections]);

  const isSearching = search.trim().length > 0;
  const allExpanded =
    allShortGroupKeys.length > 0 &&
    allShortGroupKeys.every((k) => expandedShortGroups.has(k));

  // --- Cari Hareketler (Muavin) Options & Computation ---
  const muavinAccountOptions = useMemo(() => {
    const list: { code: string; name: string; shortCode: string; count: number }[] = [];
    const seen = new Set<string>();
    for (const acc of chartAccounts) {
      seen.add(acc.code);
      list.push({
        code: acc.code,
        name: acc.name,
        shortCode: acc.shortCode || 'Diğer',
        count: allTimeStats.get(acc.code)?.count ?? 0,
      });
    }
    for (const [code, st] of allTimeStats.entries()) {
      if (seen.has(code)) continue;
      list.push({
        code,
        name: st.name,
        shortCode: 'Tanımsız Grup',
        count: st.count,
      });
    }
    return list.sort((a, b) => {
      if ((a.count > 0) !== (b.count > 0)) return a.count > 0 ? -1 : 1;
      return a.code.localeCompare(b.code, 'tr', { numeric: true });
    });
  }, [chartAccounts, allTimeStats]);

  const muavinShortCodeOptions = useMemo(() => {
    const map = new Map<string, { shortCode: string; accountCount: number; entryCount: number }>();
    for (const item of muavinAccountOptions) {
      const prev = map.get(item.shortCode) ?? {
        shortCode: item.shortCode,
        accountCount: 0,
        entryCount: 0,
      };
      prev.accountCount += 1;
      prev.entryCount += item.count;
      map.set(item.shortCode, prev);
    }
    return Array.from(map.values()).sort((a, b) => {
      if ((a.entryCount > 0) !== (b.entryCount > 0)) return a.entryCount > 0 ? -1 : 1;
      return a.shortCode.localeCompare(b.shortCode, 'tr', { numeric: true });
    });
  }, [muavinAccountOptions]);

  const muavinPickerItems = useMemo(() => {
    const q = muavinQuery.trim().toLocaleLowerCase('tr');
    if (muavinFilterMode === 'account') {
      const filtered = q
        ? muavinAccountOptions.filter((a) =>
            `${a.code} ${a.name} ${a.shortCode}`.toLocaleLowerCase('tr').includes(q),
          )
        : muavinAccountOptions;
      return filtered.slice(0, 60).map((a) => ({
        key: a.code,
        primary: a.code,
        secondary: a.name,
        meta: `${a.shortCode}${a.count > 0 ? ` · ${a.count} hareket` : ''}`,
        displayLabel: `${a.code} · ${a.name}`,
      }));
    }
    const filtered = q
      ? muavinShortCodeOptions.filter((s) =>
          s.shortCode.toLocaleLowerCase('tr').includes(q),
        )
      : muavinShortCodeOptions;
    return filtered.slice(0, 60).map((s) => ({
      key: s.shortCode,
      primary: s.shortCode,
      secondary: `${s.accountCount} hesap`,
      meta: s.entryCount > 0 ? `${s.entryCount} hareket` : 'Hareket yok',
      displayLabel: s.shortCode,
    }));
  }, [muavinFilterMode, muavinQuery, muavinAccountOptions, muavinShortCodeOptions]);

  const hasMuavinSelection =
    muavinFilterMode === 'account'
      ? Boolean(selectedAccountCode)
      : Boolean(selectedShortCode);

  const muavinResult = useMemo(() => {
    if (!hasMuavinSelection) {
      return {
        ledgers: [] as MuavinAccountLedger[],
        openingBalance: 0,
        priorCount: 0,
        periodDebit: 0,
        periodCredit: 0,
        finalBalance: 0,
        hiddenZeroCount: 0,
        totalRows: 0,
      };
    }

    // Determine target accounts separately (never mix separate accounts together)
    const targetAccounts: { code: string; name: string; shortCode: string }[] = [];
    const seenTarget = new Set<string>();

    if (muavinFilterMode === 'account') {
      const matched = chartAccountsByCode.get(selectedAccountCode);
      const fallback = muavinAccountOptions.find(
        (a) => a.code === selectedAccountCode,
      );
      targetAccounts.push({
        code: selectedAccountCode,
        name: matched?.name || fallback?.name || selectedAccountCode,
        shortCode: matched?.shortCode || fallback?.shortCode || 'Diğer',
      });
    } else {
      for (const acc of muavinAccountOptions) {
        if (acc.shortCode === selectedShortCode && !seenTarget.has(acc.code)) {
          seenTarget.add(acc.code);
          targetAccounts.push({
            code: acc.code,
            name: acc.name,
            shortCode: acc.shortCode,
          });
        }
      }
      for (const e of journalEntries) {
        const code = e.accountCode.trim();
        if (!code || seenTarget.has(code)) continue;
        const matched = chartAccountsByCode.get(code);
        const sc = matched?.shortCode || 'Tanımsız Grup';
        if (sc === selectedShortCode) {
          seenTarget.add(code);
          targetAccounts.push({
            code,
            name: matched?.name || e.accountName || code,
            shortCode: sc,
          });
        }
      }
      targetAccounts.sort((a, b) =>
        a.name.localeCompare(b.name, 'tr', { numeric: true }),
      );
    }

    // Group entries by accountCode
    const entriesByCode = new Map<string, JournalEntry[]>();
    for (const e of journalEntries) {
      const code = e.accountCode.trim();
      if (!code) continue;
      const list = entriesByCode.get(code);
      if (list) list.push(e);
      else entriesByCode.set(code, [e]);
    }

    const ledgers: MuavinAccountLedger[] = [];
    let totalOpening = 0;
    let totalPrior = 0;
    let totalPeriodDebit = 0;
    let totalPeriodCredit = 0;
    let totalFinal = 0;
    let totalHiddenZero = 0;
    let totalRows = 0;

    for (const acc of targetAccounts) {
      const rawEntries = [...(entriesByCode.get(acc.code) ?? [])].sort((a, b) => {
        const d = a.date.localeCompare(b.date);
        if (d !== 0) return d;
        if (a.entryNo !== b.entryNo) return a.entryNo - b.entryNo;
        const pa = (a.idPrefix ?? '').trim();
        const pb = (b.idPrefix ?? '').trim();
        if (pa !== pb) return pa.localeCompare(pb, 'tr', { numeric: true });
        const oa = a.lineOrder ?? (a.ba === 'Borç' ? 0 : 1);
        const ob = b.lineOrder ?? (b.ba === 'Borç' ? 0 : 1);
        return oa - ob;
      });

      // Find last chronological point where THIS account's cumulative balance hit 0
      let runningAll = 0;
      let lastZeroIndex = -1;
      for (let i = 0; i < rawEntries.length; i++) {
        const e = rawEntries[i];
        const delta = e.ba === 'Borç' ? e.totalAmount : -e.totalAmount;
        runningAll = round2(runningAll + delta);
        if (Math.abs(runningAll) < 0.005) {
          lastZeroIndex = i;
        }
      }

      const hiddenZeroCount =
        hideBeforeZero && lastZeroIndex >= 0 ? lastZeroIndex + 1 : 0;
      const effectiveEntries =
        hideBeforeZero && lastZeroIndex >= 0
          ? rawEntries.slice(lastZeroIndex + 1)
          : rawEntries;

      const priorEntries = muavinDateFrom
        ? effectiveEntries.filter((e) => e.date < muavinDateFrom)
        : [];
      const periodEntries = effectiveEntries.filter(
        (e) =>
          (!muavinDateFrom || e.date >= muavinDateFrom) &&
          (!muavinDateTo || e.date <= muavinDateTo),
      );

      let openingBalance = 0;
      for (const p of priorEntries) {
        openingBalance = round2(
          openingBalance + (p.ba === 'Borç' ? p.totalAmount : -p.totalAmount),
        );
      }

      const rows: MuavinExportRow[] = [];
      let running = openingBalance;

      if (
        muavinDateFrom &&
        (priorEntries.length > 0 || Math.abs(openingBalance) >= 0.005)
      ) {
        rows.push({
          key: `${acc.code}::opening`,
          isOpening: true,
          entryNo: null,
          date: muavinDateFrom,
          docNo: '',
          accountCode: acc.code,
          accountName: acc.name,
          ba:
            openingBalance > 0.005
              ? 'Borç'
              : openingBalance < -0.005
                ? 'Alacak'
                : '—',
          description: `${formatFullDateTR(muavinDateFrom)} öncesi devreden bakiye`,
          debitAmount: openingBalance > 0.005 ? openingBalance : 0,
          creditAmount: openingBalance < -0.005 ? Math.abs(openingBalance) : 0,
          runningBalance: openingBalance,
        });
      }

      let periodDebit = 0;
      let periodCredit = 0;
      for (const e of periodEntries) {
        const debitAmount = e.ba === 'Borç' ? e.totalAmount : 0;
        const creditAmount = e.ba === 'Alacak' ? e.totalAmount : 0;
        if (e.ba === 'Borç') {
          periodDebit = round2(periodDebit + e.totalAmount);
          running = round2(running + e.totalAmount);
        } else {
          periodCredit = round2(periodCredit + e.totalAmount);
          running = round2(running - e.totalAmount);
        }
        rows.push({
          key: e.id,
          isOpening: false,
          entryNo: e.entryNo,
          idPrefix: e.idPrefix,
          date: e.date,
          docNo: e.docNo || '',
          accountCode: acc.code,
          accountName: acc.name,
          ba: e.ba,
          description: e.description,
          debitAmount,
          creditAmount,
          runningBalance: running,
        });
      }

      totalHiddenZero += hiddenZeroCount;

      if (rows.length > 0) {
        ledgers.push({
          accountCode: acc.code,
          accountName: acc.name,
          shortCode: acc.shortCode,
          rows,
          openingBalance,
          priorCount: priorEntries.length,
          periodDebit,
          periodCredit,
          finalBalance: running,
          hiddenZeroCount,
        });
        totalOpening = round2(totalOpening + openingBalance);
        totalPrior += priorEntries.length;
        totalPeriodDebit = round2(totalPeriodDebit + periodDebit);
        totalPeriodCredit = round2(totalPeriodCredit + periodCredit);
        totalFinal = round2(totalFinal + running);
        totalRows += rows.length;
      }
    }

    return {
      ledgers,
      openingBalance: totalOpening,
      priorCount: totalPrior,
      periodDebit: totalPeriodDebit,
      periodCredit: totalPeriodCredit,
      finalBalance: totalFinal,
      hiddenZeroCount: totalHiddenZero,
      totalRows,
    };
  }, [
    hasMuavinSelection,
    muavinFilterMode,
    selectedAccountCode,
    selectedShortCode,
    muavinAccountOptions,
    journalEntries,
    hideBeforeZero,
    muavinDateFrom,
    muavinDateTo,
    chartAccountsByCode,
  ]);

  function selectMuavinOption(item: { key: string; displayLabel: string }) {
    if (muavinFilterMode === 'account') {
      setSelectedAccountCode(item.key);
    } else {
      setSelectedShortCode(item.key);
    }
    setMuavinQuery(item.displayLabel);
    setMuavinPickerOpen(false);
  }

  function clearMuavinSelection() {
    setSelectedAccountCode('');
    setSelectedShortCode('');
    setMuavinQuery('');
    setMuavinActiveIdx(0);
  }

  function openCariHareketlerForAccount(acc: { code: string; name: string }) {
    if (!visibleReports.some((r) => r.id === 'cari_hareketler')) {
      onToast?.('Cari Hareketler Raporuna erişim yetkiniz bulunmuyor.');
      return;
    }
    setMuavinFilterMode('account');
    setSelectedShortCode('');
    setSelectedAccountCode(acc.code);
    setMuavinQuery(`${acc.code} · ${acc.name}`);
    setMuavinPickerOpen(false);
    setMuavinDateFrom(dateFrom);
    setMuavinDateTo(dateTo);
    onSelectReport('cari_hareketler');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleMuavinKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!muavinPickerOpen) {
        setMuavinPickerOpen(true);
        setMuavinActiveIdx(0);
        return;
      }
      if (muavinPickerItems.length > 0) {
        setMuavinActiveIdx((prev) =>
          Math.min(muavinPickerItems.length - 1, prev + 1),
        );
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!muavinPickerOpen) {
        setMuavinPickerOpen(true);
        setMuavinActiveIdx(0);
        return;
      }
      if (muavinPickerItems.length > 0) {
        setMuavinActiveIdx((prev) => Math.max(0, prev - 1));
      }
    } else if (e.key === 'Enter' && muavinPickerOpen && muavinPickerItems.length > 0) {
      e.preventDefault();
      const chosen =
        muavinPickerItems[Math.min(muavinActiveIdx, muavinPickerItems.length - 1)];
      if (chosen) selectMuavinOption(chosen);
    } else if (e.key === 'Escape' && muavinPickerOpen) {
      e.preventDefault();
      setMuavinPickerOpen(false);
    } else if (e.key === 'Tab' && muavinPickerOpen) {
      setMuavinPickerOpen(false);
    }
  }

  function toggleApSection(apType: ApSectionKey) {
    setCollapsedApSections((prev) => {
      const next = new Set(prev);
      if (next.has(apType)) next.delete(apType);
      else next.add(apType);
      return next;
    });
  }

  function toggleShortGroup(key: string) {
    setExpandedShortGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleExpandAll() {
    setCollapsedApSections(new Set());
    if (allExpanded) {
      setExpandedShortGroups(new Set());
    } else {
      setExpandedShortGroups(new Set(allShortGroupKeys));
    }
  }

  async function handleExportCariBakiyeExcel() {
    const XLSX = await import('xlsx');
    const rows: Record<string, string | number>[] = [];

    for (const sec of sections) {
      const secDir = getBalanceLabel(sec.balance).direction;
      rows.push({
        'A/P': sec.apType,
        'KISA KOD': `${sec.apType} TOPLAMI`,
        'SATIR TÜRÜ': 'A/P Grubu',
        'HESAP ADI': '',
        BORÇ: sec.debit,
        ALACAK: sec.credit,
        BAKİYE: sec.balance,
        YÖN: secDir === 'B' ? 'Borç' : secDir === 'A' ? 'Alacak' : 'Sıfır',
      });

      for (const grp of sec.shortGroups) {
        const grpDir = getBalanceLabel(grp.balance).direction;
        rows.push({
          'A/P': sec.apType,
          'KISA KOD': grp.shortCode,
          'SATIR TÜRÜ': 'Kısa Kod Toplamı',
          'HESAP ADI': `${grp.accounts.length} hesap`,
          BORÇ: grp.debit,
          ALACAK: grp.credit,
          BAKİYE: grp.balance,
          YÖN: grpDir === 'B' ? 'Borç' : grpDir === 'A' ? 'Alacak' : 'Sıfır',
        });

        for (const acc of grp.accounts) {
          const accDir = getBalanceLabel(acc.balance).direction;
          rows.push({
            'A/P': sec.apType,
            'KISA KOD': grp.shortCode,
            'SATIR TÜRÜ': 'Hesap Detayı',
            'HESAP ADI': acc.name,
            BORÇ: acc.debit,
            ALACAK: acc.credit,
            BAKİYE: acc.balance,
            YÖN: accDir === 'B' ? 'Borç' : accDir === 'A' ? 'Alacak' : 'Sıfır',
          });
        }
      }
    }

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Cari Bakiye Raporu');
    XLSX.writeFile(wb, 'cari-bakiye-raporu.xlsx');
  }

  async function handleExportMuavin(
    format: MuavinExportFormat,
    targetLedgers: MuavinAccountLedger[] = muavinResult.ledgers,
  ) {
    if (targetLedgers.length === 0 || exportingFormat) return;
    setExportingFormat(format);
    try {
      const result = await exportMuavinLedgers({
        ledgers: targetLedgers,
        format,
        meta: {
          dateFrom: muavinDateFrom || undefined,
          dateTo: muavinDateTo || undefined,
        },
        askDirectory: format === 'all',
      });
      if (result.cancelled) return;
      if (result.usedFolderPicker) {
        onToast?.(
          `${result.savedCount} dosya "${result.folderName}" klasörüne hesap adı ile kaydedildi.`,
        );
      } else {
        onToast?.(
          `${result.savedCount} dosya hesap adı ile ayrı ayrı indirildi.`,
        );
      }
    } catch {
      onToast?.('Dosya dışa aktarma sırasında bir hata oluştu.');
    } finally {
      setExportingFormat(null);
    }
  }

  const visibleReports = useMemo(() => {
    if (!allowedReports) return REPORT_SUBPAGES;
    return REPORT_SUBPAGES.filter((r) => allowedReports.includes(r.id));
  }, [allowedReports]);

  const effectiveReport: ReportSubPageId | null = useMemo(() => {
    if (visibleReports.length === 0) return null;
    if (visibleReports.some((r) => r.id === activeReport)) return activeReport;
    return visibleReports[0].id;
  }, [visibleReports, activeReport]);

  const isSummaryGelirGiderReport =
    effectiveReport === 'gelir_gider_kdvli' ||
    effectiveReport === 'gelir_gider_kdvsiz';
  const summaryAmountMode: 'kdvli' | 'kdvsiz' =
    effectiveReport === 'gelir_gider_kdvsiz' ? 'kdvsiz' : 'kdvli';

  const isDetayReport =
    effectiveReport === 'gelir_gider_detay_kdvli' ||
    effectiveReport === 'gelir_gider_detay_kdvsiz' ||
    effectiveReport === 'gelir_gider_detay_kdv';
  const detayAmountMode: 'kdvli' | 'kdvsiz' | 'kdv' =
    effectiveReport === 'gelir_gider_detay_kdvsiz'
      ? 'kdvsiz'
      : effectiveReport === 'gelir_gider_detay_kdv'
        ? 'kdv'
        : 'kdvli';

  const currentReportMeta =
    (effectiveReport
      ? visibleReports.find((r) => r.id === effectiveReport)
      : undefined) ??
    REPORT_SUBPAGES.find((r) => r.id === activeReport) ??
    REPORT_SUBPAGES[0];

  const hasActiveFilters =
    Boolean(search) ||
    apFilter !== 'ALL' ||
    activityMode !== 'with_activity' ||
    Boolean(dateFrom) ||
    Boolean(dateTo);

  const activeAccountsQuickList = useMemo(
    () => muavinAccountOptions.filter((a) => a.count > 0).slice(0, 12),
    [muavinAccountOptions],
  );
  const activeShortCodesQuickList = useMemo(
    () => muavinShortCodeOptions.filter((s) => s.entryCount > 0).slice(0, 12),
    [muavinShortCodeOptions],
  );

  // --- Gelir Gider Raporu KDV'li Computation (Hareketler <-> İş Makinaları) ---
  const { machineLookup, allCins1Options } = useMemo(() => {
    const map = new Map<string, { name: string; cins1: string; cins2: string }>();
    const cinsSet = new Set<string>();

    for (const m of machines) {
      const cins1 = (m.cins1 || '').trim() || 'Makina';
      const cins2 = (m.cins2 || '').trim();
      cinsSet.add(cins1);
      const info = { name: m.name, cins1, cins2 };
      const normName = m.name.trim().toLocaleLowerCase('tr');
      if (normName && !map.has(normName)) {
        map.set(normName, info);
      }
      const normPlate = (m.plateOrSerial || '').trim().toLocaleLowerCase('tr');
      if (normPlate && !map.has(normPlate)) {
        map.set(normPlate, info);
      }
    }

    const sortedCins = Array.from(cinsSet).sort((a, b) =>
      a.localeCompare(b, 'tr', { numeric: true }),
    );
    return { machineLookup: map, allCins1Options: sortedCins };
  }, [machines]);

  const gelirGiderReport = useMemo(() => {
    // KDV'li modda hangi fişlerde 6xx/7xx satırlarının kendi vatAmount alanında KDV taşındığını belirle
    const vouchersWithEmbeddedVat = new Set<string>();
    if (summaryAmountMode === 'kdvli') {
      for (const e of journalEntries) {
        const code = e.accountCode.trim();
        const isIncomeExpenseLine =
          code.startsWith('6') ||
          code.startsWith('7') ||
          chartAccountsByCode.get(code)?.apType === 'Gel/Gid';
        if (isIncomeExpenseLine && (e.vatAmount || 0) > 0.005) {
          vouchersWithEmbeddedVat.add(getVoucherKey(e.entryNo, e.idPrefix));
        }
      }
    }

    const periodSet = new Set<string>();
    const machineRowMap = new Map<string, GelirGiderMachineRow>();
    const cins1FilterOptions = new Set<string>(allCins1Options);
    let hasUnassignedEntries = false;

    const ensureMachineRow = (
      cins1: string,
      machineName: string,
      cins2: string,
    ): GelirGiderMachineRow => {
      const key = `${cins1}::${machineName.toLocaleLowerCase('tr')}`;
      let row = machineRowMap.get(key);
      if (!row) {
        row = {
          key,
          machineName,
          cins1,
          cins2,
          incomeByPeriod: {},
          expenseByPeriod: {},
          netByPeriod: {},
          totalIncome: 0,
          totalExpense: 0,
          totalNet: 0,
          hasActivity: false,
        };
        machineRowMap.set(key, row);
      }
      return row;
    };

    if (!ggOnlyWithActivity) {
      for (const m of machines) {
        const cins1 = (m.cins1 || '').trim() || 'Makina';
        const cins2 = (m.cins2 || '').trim();
        ensureMachineRow(cins1, m.name, cins2);
      }
    }

    for (const e of journalEntries) {
      const acc = chartAccountsByCode.get(e.accountCode.trim());
      const classified = classifyJournalEntryGelirGider(
        e,
        acc?.apType,
        vouchersWithEmbeddedVat,
        summaryAmountMode,
      );
      if (!classified) continue;

      const period =
        e.period && /^\d{4}-(0[1-9]|1[0-2])$/.test(e.period)
          ? e.period
          : e.date.slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(period)) continue;
      if (ggPeriodFrom && period < ggPeriodFrom) continue;
      if (ggPeriodTo && period > ggPeriodTo) continue;

      const rawMachine = (e.machine || '').trim();
      let cins1: string;
      let machineName: string;
      let cins2 = '';

      if (!rawMachine) {
        hasUnassignedEntries = true;
        cins1FilterOptions.add(UNASSIGNED_CINS1);
        if (!ggIncludeUnassigned) continue;
        cins1 = UNASSIGNED_CINS1;
        machineName = 'Makinasız İşletme';
      } else {
        const matched = machineLookup.get(rawMachine.toLocaleLowerCase('tr'));
        if (matched) {
          cins1 = matched.cins1;
          machineName = matched.name;
          cins2 = matched.cins2;
        } else {
          cins1 = OTHER_MACHINE_CINS1;
          machineName = rawMachine;
          cins1FilterOptions.add(OTHER_MACHINE_CINS1);
        }
      }

      periodSet.add(period);
      const row = ensureMachineRow(cins1, machineName, cins2);
      row.hasActivity = true;

      if (classified.kind === 'income') {
        row.incomeByPeriod[period] = round2(
          (row.incomeByPeriod[period] ?? 0) + classified.amount,
        );
        row.totalIncome = round2(row.totalIncome + classified.amount);
      } else {
        row.expenseByPeriod[period] = round2(
          (row.expenseByPeriod[period] ?? 0) + classified.amount,
        );
        row.totalExpense = round2(row.totalExpense + classified.amount);
      }
    }

    const periods = Array.from(periodSet).sort();
    const q = ggSearch.trim().toLocaleLowerCase('tr');

    const groupedByCins1 = new Map<string, GelirGiderMachineRow[]>();
    for (const row of machineRowMap.values()) {
      if (ggOnlyWithActivity && !row.hasActivity) continue;
      if (ggCins1Filter !== 'ALL' && row.cins1 !== ggCins1Filter) continue;
      if (q) {
        const hay = `${row.cins1} ${row.machineName} ${row.cins2}`.toLocaleLowerCase(
          'tr',
        );
        if (!hay.includes(q)) continue;
      }
      const list = groupedByCins1.get(row.cins1) ?? [];
      list.push(row);
      groupedByCins1.set(row.cins1, list);
    }

    const sortCinsKeys = (a: string, b: string) => {
      const rank = (k: string) =>
        k === OTHER_MACHINE_CINS1 ? 1 : k === UNASSIGNED_CINS1 ? 2 : 0;
      const ra = rank(a);
      const rb = rank(b);
      if (ra !== rb) return ra - rb;
      return a.localeCompare(b, 'tr', { numeric: true });
    };

    const groups: GelirGiderCins1Group[] = [];
    const grandIncomeByPeriod: Record<string, number> = {};
    const grandExpenseByPeriod: Record<string, number> = {};
    const grandNetByPeriod: Record<string, number> = {};
    let grandTotalIncome = 0;
    let grandTotalExpense = 0;
    let totalMachineCount = 0;

    for (const cins1 of Array.from(groupedByCins1.keys()).sort(sortCinsKeys)) {
      const list = (groupedByCins1.get(cins1) ?? []).sort((a, b) =>
        a.machineName.localeCompare(b.machineName, 'tr', { numeric: true }),
      );
      const incomeByPeriod: Record<string, number> = {};
      const expenseByPeriod: Record<string, number> = {};
      const netByPeriod: Record<string, number> = {};
      let groupIncome = 0;
      let groupExpense = 0;

      for (const m of list) {
        groupIncome = round2(groupIncome + m.totalIncome);
        groupExpense = round2(groupExpense + m.totalExpense);
        m.totalNet = round2(m.totalIncome - m.totalExpense);
        for (const p of periods) {
          const inc = m.incomeByPeriod[p] ?? 0;
          const exp = m.expenseByPeriod[p] ?? 0;
          m.netByPeriod[p] = round2(inc - exp);
          if (inc !== 0) {
            incomeByPeriod[p] = round2((incomeByPeriod[p] ?? 0) + inc);
            grandIncomeByPeriod[p] = round2((grandIncomeByPeriod[p] ?? 0) + inc);
          }
          if (exp !== 0) {
            expenseByPeriod[p] = round2((expenseByPeriod[p] ?? 0) + exp);
            grandExpenseByPeriod[p] = round2((grandExpenseByPeriod[p] ?? 0) + exp);
          }
        }
      }

      for (const p of periods) {
        const inc = incomeByPeriod[p] ?? 0;
        const exp = expenseByPeriod[p] ?? 0;
        netByPeriod[p] = round2(inc - exp);
      }

      groups.push({
        cins1,
        machines: list,
        incomeByPeriod,
        expenseByPeriod,
        netByPeriod,
        totalIncome: groupIncome,
        totalExpense: groupExpense,
        totalNet: round2(groupIncome - groupExpense),
      });

      grandTotalIncome = round2(grandTotalIncome + groupIncome);
      grandTotalExpense = round2(grandTotalExpense + groupExpense);
      totalMachineCount += list.length;
    }

    for (const p of periods) {
      grandNetByPeriod[p] = round2(
        (grandIncomeByPeriod[p] ?? 0) - (grandExpenseByPeriod[p] ?? 0),
      );
    }

    return {
      periods,
      groups,
      totalMachineCount,
      hasUnassignedEntries,
      cins1FilterList: Array.from(cins1FilterOptions).sort(sortCinsKeys),
      grandTotals: {
        incomeByPeriod: grandIncomeByPeriod,
        expenseByPeriod: grandExpenseByPeriod,
        netByPeriod: grandNetByPeriod,
        totalIncome: grandTotalIncome,
        totalExpense: grandTotalExpense,
        totalNet: round2(grandTotalIncome - grandTotalExpense),
      },
    };
  }, [
    journalEntries,
    chartAccountsByCode,
    machines,
    machineLookup,
    allCins1Options,
    ggOnlyWithActivity,
    ggPeriodFrom,
    ggPeriodTo,
    ggIncludeUnassigned,
    ggCins1Filter,
    ggSearch,
    summaryAmountMode,
  ]);

  const ggAllCollapsed =
    gelirGiderReport.groups.length > 0 &&
    gelirGiderReport.groups.every((g) => collapsedCins1Groups.has(g.cins1));

  function toggleCins1Group(cins1: string) {
    setCollapsedCins1Groups((prev) => {
      const next = new Set(prev);
      if (next.has(cins1)) next.delete(cins1);
      else next.add(cins1);
      return next;
    });
  }

  function toggleAllCins1Groups() {
    if (ggAllCollapsed) {
      setCollapsedCins1Groups(new Set());
    } else {
      setCollapsedCins1Groups(new Set(gelirGiderReport.groups.map((g) => g.cins1)));
    }
  }

  async function handleExportGelirGiderExcel() {
    if (gelirGiderReport.groups.length === 0) return;
    const XLSX = await import('xlsx');
    const rows: Record<string, string | number>[] = [];
    const { periods, groups, grandTotals } = gelirGiderReport;

    const pushMatrixRow = (
      cins1: string,
      machineLabel: string,
      typeLabel: string,
      byPeriod: Record<string, number>,
      total: number,
    ) => {
      const rec: Record<string, string | number> = {
        'CİNS 1': cins1,
        'İŞ MAKİNASI': machineLabel,
        TÜR: typeLabel,
      };
      for (const p of periods) {
        rec[p] = round2(byPeriod[p] ?? 0);
      }
      rec[summaryAmountMode === 'kdvsiz' ? 'TOPLAM (MATRAH)' : 'TOPLAM'] =
        round2(total);
      rows.push(rec);
    };

    for (const grp of groups) {
      for (const m of grp.machines) {
        pushMatrixRow(grp.cins1, m.machineName, 'Gelir', m.incomeByPeriod, m.totalIncome);
        pushMatrixRow(grp.cins1, m.machineName, 'Gider', m.expenseByPeriod, m.totalExpense);
        pushMatrixRow(grp.cins1, m.machineName, 'Ara Toplam', m.netByPeriod, m.totalNet);
      }
      pushMatrixRow(
        grp.cins1,
        `${grp.cins1} Grup Toplamı`,
        'Grup Gelir Toplam',
        grp.incomeByPeriod,
        grp.totalIncome,
      );
      pushMatrixRow(
        grp.cins1,
        `${grp.cins1} Grup Toplamı`,
        'Grup Gider Toplam',
        grp.expenseByPeriod,
        grp.totalExpense,
      );
      pushMatrixRow(
        grp.cins1,
        `${grp.cins1} Grup Toplamı`,
        'Grup Net',
        grp.netByPeriod,
        grp.totalNet,
      );
    }

    pushMatrixRow(
      'GENEL TOPLAM',
      'Tüm Gruplar',
      'Genel Gelir Toplam',
      grandTotals.incomeByPeriod,
      grandTotals.totalIncome,
    );
    pushMatrixRow(
      'GENEL TOPLAM',
      'Tüm Gruplar',
      'Genel Gider Toplam',
      grandTotals.expenseByPeriod,
      grandTotals.totalExpense,
    );
    pushMatrixRow(
      'GENEL TOPLAM',
      'Tüm Gruplar',
      'Genel Net Sonuç',
      grandTotals.netByPeriod,
      grandTotals.totalNet,
    );

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      ws,
      summaryAmountMode === 'kdvsiz'
        ? 'Gelir Gider KDVsiz'
        : 'Gelir Gider KDVli',
    );
    XLSX.writeFile(
      wb,
      summaryAmountMode === 'kdvsiz'
        ? 'gelir-gider-kdvsiz-raporu.xlsx'
        : 'gelir-gider-kdvli-raporu.xlsx',
    );
  }

  // --- Gelir Gider Raporu Detay (KDV'li / KDV'siz Matrah / KDV) Computation ---
  const gelirGiderDetayReport = useMemo(() => {
    const vouchersWithEmbeddedVat = new Set<string>();
    if (detayAmountMode === 'kdvli' || detayAmountMode === 'kdv') {
      for (const e of journalEntries) {
        const code = e.accountCode.trim();
        const isIncomeExpenseLine =
          code.startsWith('6') ||
          code.startsWith('7') ||
          chartAccountsByCode.get(code)?.apType === 'Gel/Gid';
        if (isIncomeExpenseLine && (e.vatAmount || 0) > 0.005) {
          vouchersWithEmbeddedVat.add(getVoucherKey(e.entryNo, e.idPrefix));
        }
      }
    }

    interface RawMachineBucket {
      key: string;
      machineName: string;
      cins1: string;
      cins2: string;
      accountsMap: Map<string, GelirGiderDetayAccountRow>;
    }

    const bucketMap = new Map<string, RawMachineBucket>();
    const cins1FilterOptions = new Set<string>(allCins1Options);
    let hasUnassignedEntries = false;

    const ensureBucket = (
      cins1: string,
      machineName: string,
      cins2: string,
    ): RawMachineBucket => {
      const key = `${cins1}::${machineName.toLocaleLowerCase('tr')}`;
      let b = bucketMap.get(key);
      if (!b) {
        b = {
          key,
          machineName,
          cins1,
          cins2,
          accountsMap: new Map<string, GelirGiderDetayAccountRow>(),
        };
        bucketMap.set(key, b);
      }
      return b;
    };

    if (!ggdOnlyWithActivity) {
      for (const m of machines) {
        const cins1 = (m.cins1 || '').trim() || 'Makina';
        const cins2 = (m.cins2 || '').trim();
        ensureBucket(cins1, m.name, cins2);
      }
    }

    for (const e of journalEntries) {
      const code = e.accountCode.trim();
      const acc = chartAccountsByCode.get(code);
      const classified = classifyJournalEntryGelirGider(
        e,
        acc?.apType,
        vouchersWithEmbeddedVat,
        detayAmountMode,
      );
      if (!classified) continue;

      const period =
        e.period && /^\d{4}-(0[1-9]|1[0-2])$/.test(e.period)
          ? e.period
          : e.date.slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(period)) continue;
      if (ggdPeriodFrom && period < ggdPeriodFrom) continue;
      if (ggdPeriodTo && period > ggdPeriodTo) continue;

      const rawMachine = (e.machine || '').trim();
      let cins1: string;
      let machineName: string;
      let cins2 = '';

      if (!rawMachine) {
        hasUnassignedEntries = true;
        cins1FilterOptions.add(UNASSIGNED_CINS1);
        if (!ggdIncludeUnassigned) continue;
        cins1 = UNASSIGNED_CINS1;
        machineName = 'Makinasız İşletme';
      } else {
        const matched = machineLookup.get(rawMachine.toLocaleLowerCase('tr'));
        if (matched) {
          cins1 = matched.cins1;
          machineName = matched.name;
          cins2 = matched.cins2;
        } else {
          cins1 = OTHER_MACHINE_CINS1;
          machineName = rawMachine;
          cins1FilterOptions.add(OTHER_MACHINE_CINS1);
        }
      }

      const bucket = ensureBucket(cins1, machineName, cins2);
      const accountName = acc?.name || e.accountName?.trim() || code;
      const accKey = `${classified.kind}::${code}`;
      let accRow = bucket.accountsMap.get(accKey);
      if (!accRow) {
        accRow = {
          key: accKey,
          kind: classified.kind,
          accountCode: code,
          accountName,
          amountByPeriod: {},
          total: 0,
        };
        bucket.accountsMap.set(accKey, accRow);
      }
      accRow.amountByPeriod[period] = round2(
        (accRow.amountByPeriod[period] ?? 0) + classified.amount,
      );
      accRow.total = round2(accRow.total + classified.amount);
    }

    const q = ggdSearch.trim().toLocaleLowerCase('tr');
    const activePeriodsSet = new Set<string>();
    const groupedMachines = new Map<string, GelirGiderDetayMachineNode[]>();

    for (const bucket of bucketMap.values()) {
      if (ggdCins1Filter !== 'ALL' && bucket.cins1 !== ggdCins1Filter) continue;

      const machineHay = `${bucket.cins1} ${bucket.machineName} ${bucket.cins2}`.toLocaleLowerCase(
        'tr',
      );
      const machineMatchesSearch = !q || machineHay.includes(q);

      const matchedAccounts: GelirGiderDetayAccountRow[] = [];
      for (const accRow of bucket.accountsMap.values()) {
        if (ggdKindFilter !== 'ALL' && accRow.kind !== ggdKindFilter) continue;
        if (!machineMatchesSearch) {
          const accHay = `${accRow.accountCode} ${accRow.accountName}`.toLocaleLowerCase(
            'tr',
          );
          if (!accHay.includes(q)) continue;
        }
        matchedAccounts.push(accRow);
      }

      if (ggdOnlyWithActivity && matchedAccounts.length === 0) continue;
      if (!ggdOnlyWithActivity && !machineMatchesSearch && matchedAccounts.length === 0) {
        continue;
      }

      matchedAccounts.sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'income' ? -1 : 1;
        const codeCmp = a.accountCode.localeCompare(b.accountCode, 'tr', {
          numeric: true,
        });
        if (codeCmp !== 0) return codeCmp;
        return a.accountName.localeCompare(b.accountName, 'tr', { numeric: true });
      });

      const incomeByPeriod: Record<string, number> = {};
      const expenseByPeriod: Record<string, number> = {};
      const netByPeriod: Record<string, number> = {};
      let totalIncome = 0;
      let totalExpense = 0;

      for (const accRow of matchedAccounts) {
        for (const [p, val] of Object.entries(accRow.amountByPeriod)) {
          if (val !== 0) activePeriodsSet.add(p);
          if (accRow.kind === 'income') {
            incomeByPeriod[p] = round2((incomeByPeriod[p] ?? 0) + val);
          } else {
            expenseByPeriod[p] = round2((expenseByPeriod[p] ?? 0) + val);
          }
        }
        if (accRow.kind === 'income') {
          totalIncome = round2(totalIncome + accRow.total);
        } else {
          totalExpense = round2(totalExpense + accRow.total);
        }
      }

      const list = groupedMachines.get(bucket.cins1) ?? [];
      list.push({
        key: bucket.key,
        machineName: bucket.machineName,
        cins1: bucket.cins1,
        cins2: bucket.cins2,
        accounts: matchedAccounts,
        incomeByPeriod,
        expenseByPeriod,
        netByPeriod,
        totalIncome,
        totalExpense,
        totalNet: round2(totalIncome - totalExpense),
      });
      groupedMachines.set(bucket.cins1, list);
    }

    const periods = Array.from(activePeriodsSet).sort();

    const sortCinsKeys = (a: string, b: string) => {
      const rank = (k: string) =>
        k === OTHER_MACHINE_CINS1 ? 1 : k === UNASSIGNED_CINS1 ? 2 : 0;
      const ra = rank(a);
      const rb = rank(b);
      if (ra !== rb) return ra - rb;
      return a.localeCompare(b, 'tr', { numeric: true });
    };

    const groups: GelirGiderDetayCins1Group[] = [];
    const grandIncomeByPeriod: Record<string, number> = {};
    const grandExpenseByPeriod: Record<string, number> = {};
    const grandNetByPeriod: Record<string, number> = {};
    let grandTotalIncome = 0;
    let grandTotalExpense = 0;
    let totalMachineCount = 0;
    let totalAccountRowCount = 0;

    for (const cins1 of Array.from(groupedMachines.keys()).sort(sortCinsKeys)) {
      const list = (groupedMachines.get(cins1) ?? []).sort((a, b) =>
        a.machineName.localeCompare(b.machineName, 'tr', { numeric: true }),
      );
      const incomeByPeriod: Record<string, number> = {};
      const expenseByPeriod: Record<string, number> = {};
      const netByPeriod: Record<string, number> = {};
      let groupIncome = 0;
      let groupExpense = 0;

      for (const m of list) {
        groupIncome = round2(groupIncome + m.totalIncome);
        groupExpense = round2(groupExpense + m.totalExpense);
        totalAccountRowCount += m.accounts.length;
        for (const p of periods) {
          const inc = m.incomeByPeriod[p] ?? 0;
          const exp = m.expenseByPeriod[p] ?? 0;
          m.netByPeriod[p] = round2(inc - exp);
          if (inc !== 0) {
            incomeByPeriod[p] = round2((incomeByPeriod[p] ?? 0) + inc);
            grandIncomeByPeriod[p] = round2((grandIncomeByPeriod[p] ?? 0) + inc);
          }
          if (exp !== 0) {
            expenseByPeriod[p] = round2((expenseByPeriod[p] ?? 0) + exp);
            grandExpenseByPeriod[p] = round2((grandExpenseByPeriod[p] ?? 0) + exp);
          }
        }
      }

      for (const p of periods) {
        netByPeriod[p] = round2(
          (incomeByPeriod[p] ?? 0) - (expenseByPeriod[p] ?? 0),
        );
      }

      groups.push({
        cins1,
        machines: list,
        incomeByPeriod,
        expenseByPeriod,
        netByPeriod,
        totalIncome: groupIncome,
        totalExpense: groupExpense,
        totalNet: round2(groupIncome - groupExpense),
      });

      grandTotalIncome = round2(grandTotalIncome + groupIncome);
      grandTotalExpense = round2(grandTotalExpense + groupExpense);
      totalMachineCount += list.length;
    }

    for (const p of periods) {
      grandNetByPeriod[p] = round2(
        (grandIncomeByPeriod[p] ?? 0) - (grandExpenseByPeriod[p] ?? 0),
      );
    }

    return {
      periods,
      groups,
      totalMachineCount,
      totalAccountRowCount,
      hasUnassignedEntries,
      cins1FilterList: Array.from(cins1FilterOptions).sort(sortCinsKeys),
      grandTotals: {
        incomeByPeriod: grandIncomeByPeriod,
        expenseByPeriod: grandExpenseByPeriod,
        netByPeriod: grandNetByPeriod,
        totalIncome: grandTotalIncome,
        totalExpense: grandTotalExpense,
        totalNet: round2(grandTotalIncome - grandTotalExpense),
      },
    };
  }, [
    journalEntries,
    chartAccountsByCode,
    machines,
    machineLookup,
    allCins1Options,
    ggdOnlyWithActivity,
    ggdPeriodFrom,
    ggdPeriodTo,
    ggdIncludeUnassigned,
    ggdCins1Filter,
    ggdKindFilter,
    ggdSearch,
    detayAmountMode,
  ]);

  const ggdAllCinsCollapsed =
    gelirGiderDetayReport.groups.length > 0 &&
    gelirGiderDetayReport.groups.every((g) => collapsedDetayCins1.has(g.cins1));

  const ggdAllMachinesList = useMemo(
    () =>
      gelirGiderDetayReport.groups.flatMap((g) => g.machines.map((m) => m.key)),
    [gelirGiderDetayReport.groups],
  );

  const ggdAllMachinesCollapsed =
    ggdAllMachinesList.length > 0 &&
    ggdAllMachinesList.every((k) => collapsedDetayMachines.has(k));

  function toggleDetayCins1(cins1: string) {
    setCollapsedDetayCins1((prev) => {
      const next = new Set(prev);
      if (next.has(cins1)) next.delete(cins1);
      else next.add(cins1);
      return next;
    });
  }

  function toggleAllDetayCins1() {
    if (ggdAllCinsCollapsed) {
      setCollapsedDetayCins1(new Set());
    } else {
      setCollapsedDetayCins1(
        new Set(gelirGiderDetayReport.groups.map((g) => g.cins1)),
      );
    }
  }

  function toggleDetayMachine(machineKey: string) {
    setCollapsedDetayMachines((prev) => {
      const next = new Set(prev);
      if (next.has(machineKey)) next.delete(machineKey);
      else next.add(machineKey);
      return next;
    });
  }

  function toggleAllDetayMachines() {
    setCollapsedDetayCins1(new Set());
    if (ggdAllMachinesCollapsed) {
      setCollapsedDetayMachines(new Set());
    } else {
      setCollapsedDetayMachines(new Set(ggdAllMachinesList));
    }
  }

  async function handleExportGelirGiderDetayExcel() {
    if (gelirGiderDetayReport.groups.length === 0) return;
    const XLSX = await import('xlsx');
    const rows: Record<string, string | number>[] = [];
    const { periods, groups, grandTotals } = gelirGiderDetayReport;

    const pushDetayRow = (
      cins1: string,
      machineLabel: string,
      accountCode: string,
      accountName: string,
      typeLabel: string,
      byPeriod: Record<string, number>,
      total: number,
    ) => {
      const rec: Record<string, string | number> = {
        'CİNS 1': cins1,
        'İŞ MAKİNASI': machineLabel,
        'HESAP KODU': accountCode,
        'HESAP ADI': accountName,
        TÜR: typeLabel,
      };
      for (const p of periods) {
        rec[p] = round2(byPeriod[p] ?? 0);
      }
      rec[
        detayAmountMode === 'kdvsiz'
          ? 'TOPLAM (MATRAH)'
          : detayAmountMode === 'kdv'
            ? 'TOPLAM (KDV)'
            : 'TOPLAM'
      ] = round2(total);
      rows.push(rec);
    };

    for (const grp of groups) {
      for (const m of grp.machines) {
        for (const acc of m.accounts) {
          pushDetayRow(
            grp.cins1,
            m.machineName,
            acc.accountCode,
            acc.accountName,
            acc.kind === 'income' ? 'Gelir' : 'Gider',
            acc.amountByPeriod,
            acc.total,
          );
        }
        pushDetayRow(
          grp.cins1,
          m.machineName,
          '',
          `${m.machineName} Toplamı`,
          'Makina Gelir Toplam',
          m.incomeByPeriod,
          m.totalIncome,
        );
        pushDetayRow(
          grp.cins1,
          m.machineName,
          '',
          `${m.machineName} Toplamı`,
          'Makina Gider Toplam',
          m.expenseByPeriod,
          m.totalExpense,
        );
        pushDetayRow(
          grp.cins1,
          m.machineName,
          '',
          `${m.machineName} Toplamı`,
          'Makina Net',
          m.netByPeriod,
          m.totalNet,
        );
      }
      pushDetayRow(
        grp.cins1,
        `${grp.cins1} Grup Toplamı`,
        '',
        'Grup Özeti',
        'Grup Gelir Toplam',
        grp.incomeByPeriod,
        grp.totalIncome,
      );
      pushDetayRow(
        grp.cins1,
        `${grp.cins1} Grup Toplamı`,
        '',
        'Grup Özeti',
        'Grup Gider Toplam',
        grp.expenseByPeriod,
        grp.totalExpense,
      );
      pushDetayRow(
        grp.cins1,
        `${grp.cins1} Grup Toplamı`,
        '',
        'Grup Özeti',
        'Grup Net',
        grp.netByPeriod,
        grp.totalNet,
      );
    }

    pushDetayRow(
      'GENEL TOPLAM',
      'Tüm Gruplar',
      '',
      'Genel Özet',
      'Genel Gelir Toplam',
      grandTotals.incomeByPeriod,
      grandTotals.totalIncome,
    );
    pushDetayRow(
      'GENEL TOPLAM',
      'Tüm Gruplar',
      '',
      'Genel Özet',
      'Genel Gider Toplam',
      grandTotals.expenseByPeriod,
      grandTotals.totalExpense,
    );
    pushDetayRow(
      'GENEL TOPLAM',
      'Tüm Gruplar',
      '',
      'Genel Özet',
      'Genel Net Sonuç',
      grandTotals.netByPeriod,
      grandTotals.totalNet,
    );

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      ws,
      detayAmountMode === 'kdvsiz'
        ? 'Gelir Gider Detay KDVsiz'
        : detayAmountMode === 'kdv'
          ? 'Gelir Gider Detay KDV'
          : 'Gelir Gider Detay KDVli',
    );
    XLSX.writeFile(
      wb,
      detayAmountMode === 'kdvsiz'
        ? 'gelir-gider-detay-kdvsiz-raporu.xlsx'
        : detayAmountMode === 'kdv'
          ? 'gelir-gider-detay-kdv-raporu.xlsx'
          : 'gelir-gider-detay-kdvli-raporu.xlsx',
    );
  }

  // --- Ortak Makina Raporu Computation (Hisse Oranı %100 Olmayan Makinalar · Matrah / KDV / Toplam) ---
  const ortakMakinaReport = useMemo(() => {
    const getMachineShare = (m: Machine): number =>
      typeof m.shareRate === 'number'
        ? m.shareRate
        : m.status === 'passive'
          ? 0
          : (m.partners?.[0]?.sharePercent ?? 100);

    const partnerLookup = new Map<string, OrtakMakinaMachineRow>();
    const machineRows = new Map<string, OrtakMakinaMachineRow>();
    const cins1OptionsSet = new Set<string>();

    for (const m of machines) {
      const shareRate = getMachineShare(m);
      if (Math.abs(shareRate - 100) <= 0.001) continue;

      const cins1 = (m.cins1 || '').trim() || 'Makina';
      const cins2 = (m.cins2 || '').trim();
      cins1OptionsSet.add(cins1);

      const partnerNames = (m.partners ?? [])
        .filter((p) => p.name.trim())
        .map((p) => `${p.name.trim()} (%${p.sharePercent})`)
        .join(', ');
      const partnerNote = partnerNames || (m.notes || '').trim();

      const key = `${cins1}::${m.name.toLocaleLowerCase('tr')}`;
      let row = machineRows.get(key);
      if (!row) {
        row = {
          key,
          machineName: m.name,
          cins1,
          cins2,
          shareRate,
          partnerNote,
          incomeBase: 0,
          incomeVat: 0,
          incomeTotal: 0,
          expenseBase: 0,
          expenseVat: 0,
          expenseTotal: 0,
          netBase: 0,
          netVat: 0,
          netTotal: 0,
          entryCount: 0,
          hasActivity: false,
        };
        machineRows.set(key, row);
      }

      const normName = m.name.trim().toLocaleLowerCase('tr');
      if (normName && !partnerLookup.has(normName)) {
        partnerLookup.set(normName, row);
      }
      const normPlate = (m.plateOrSerial || '').trim().toLocaleLowerCase('tr');
      if (normPlate && !partnerLookup.has(normPlate)) {
        partnerLookup.set(normPlate, row);
      }
    }

    const vouchersWithEmbeddedVat = new Set<string>();
    for (const e of journalEntries) {
      const code = e.accountCode.trim();
      const isIncomeExpenseLine =
        code.startsWith('6') ||
        code.startsWith('7') ||
        chartAccountsByCode.get(code)?.apType === 'Gel/Gid';
      if (isIncomeExpenseLine && (e.vatAmount || 0) > 0.005) {
        vouchersWithEmbeddedVat.add(getVoucherKey(e.entryNo, e.idPrefix));
      }
    }

    const activePeriodsSet = new Set<string>();

    for (const e of journalEntries) {
      const rawMachine = (e.machine || '').trim();
      if (!rawMachine) continue;
      const targetRow = partnerLookup.get(rawMachine.toLocaleLowerCase('tr'));
      if (!targetRow) continue;

      const period =
        e.period && /^\d{4}-(0[1-9]|1[0-2])$/.test(e.period)
          ? e.period
          : e.date.slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(period)) continue;
      if (omPeriodFrom && period < omPeriodFrom) continue;
      if (omPeriodTo && period > omPeriodTo) continue;

      const acc = chartAccountsByCode.get(e.accountCode.trim());
      const totalRes = classifyJournalEntryGelirGider(
        e,
        acc?.apType,
        vouchersWithEmbeddedVat,
        'kdvli',
      );
      const baseRes = classifyJournalEntryGelirGider(
        e,
        acc?.apType,
        vouchersWithEmbeddedVat,
        'kdvsiz',
      );
      const vatRes = classifyJournalEntryGelirGider(
        e,
        acc?.apType,
        vouchersWithEmbeddedVat,
        'kdv',
      );
      const kind = totalRes?.kind ?? baseRes?.kind ?? vatRes?.kind;
      if (!kind) continue;

      const totalAmt = totalRes && totalRes.kind === kind ? totalRes.amount : 0;
      const baseAmt = baseRes && baseRes.kind === kind ? baseRes.amount : 0;
      const vatAmt = vatRes && vatRes.kind === kind ? vatRes.amount : 0;

      if (kind === 'income') {
        targetRow.incomeBase = round2(targetRow.incomeBase + baseAmt);
        targetRow.incomeVat = round2(targetRow.incomeVat + vatAmt);
        targetRow.incomeTotal = round2(targetRow.incomeTotal + totalAmt);
      } else {
        targetRow.expenseBase = round2(targetRow.expenseBase + baseAmt);
        targetRow.expenseVat = round2(targetRow.expenseVat + vatAmt);
        targetRow.expenseTotal = round2(targetRow.expenseTotal + totalAmt);
      }
      targetRow.entryCount += 1;
      targetRow.hasActivity = true;
      activePeriodsSet.add(period);
    }

    const q = omSearch.trim().toLocaleLowerCase('tr');
    const groupedMap = new Map<string, OrtakMakinaMachineRow[]>();

    for (const row of machineRows.values()) {
      if (omOnlyWithActivity && !row.hasActivity) continue;
      if (omCins1Filter !== 'ALL' && row.cins1 !== omCins1Filter) continue;
      if (omShareFilter === 'PARTNER' && (row.shareRate <= 0 || row.shareRate >= 100)) {
        continue;
      }
      if (omShareFilter === 'PASSIVE' && row.shareRate > 0) continue;
      if (q) {
        const hay =
          `${row.cins1} ${row.machineName} ${row.cins2} ${row.partnerNote} %${row.shareRate}`.toLocaleLowerCase(
            'tr',
          );
        if (!hay.includes(q)) continue;
      }

      row.netBase = round2(row.incomeBase - row.expenseBase);
      row.netVat = round2(row.incomeVat - row.expenseVat);
      row.netTotal = round2(row.incomeTotal - row.expenseTotal);

      const list = groupedMap.get(row.cins1) ?? [];
      list.push(row);
      groupedMap.set(row.cins1, list);
    }

    const sortedCinsKeys = Array.from(groupedMap.keys()).sort((a, b) =>
      a.localeCompare(b, 'tr', { numeric: true }),
    );

    const groups: OrtakMakinaCins1Group[] = [];
    let grandIncomeBase = 0;
    let grandIncomeVat = 0;
    let grandIncomeTotal = 0;
    let grandExpenseBase = 0;
    let grandExpenseVat = 0;
    let grandExpenseTotal = 0;
    let totalMachineCount = 0;

    for (const cins1 of sortedCinsKeys) {
      const list = (groupedMap.get(cins1) ?? []).sort((a, b) =>
        a.machineName.localeCompare(b.machineName, 'tr', { numeric: true }),
      );
      let gIncBase = 0;
      let gIncVat = 0;
      let gIncTot = 0;
      let gExpBase = 0;
      let gExpVat = 0;
      let gExpTot = 0;

      for (const m of list) {
        gIncBase = round2(gIncBase + m.incomeBase);
        gIncVat = round2(gIncVat + m.incomeVat);
        gIncTot = round2(gIncTot + m.incomeTotal);
        gExpBase = round2(gExpBase + m.expenseBase);
        gExpVat = round2(gExpVat + m.expenseVat);
        gExpTot = round2(gExpTot + m.expenseTotal);
      }

      groups.push({
        cins1,
        machines: list,
        incomeBase: gIncBase,
        incomeVat: gIncVat,
        incomeTotal: gIncTot,
        expenseBase: gExpBase,
        expenseVat: gExpVat,
        expenseTotal: gExpTot,
        netBase: round2(gIncBase - gExpBase),
        netVat: round2(gIncVat - gExpVat),
        netTotal: round2(gIncTot - gExpTot),
      });

      grandIncomeBase = round2(grandIncomeBase + gIncBase);
      grandIncomeVat = round2(grandIncomeVat + gIncVat);
      grandIncomeTotal = round2(grandIncomeTotal + gIncTot);
      grandExpenseBase = round2(grandExpenseBase + gExpBase);
      grandExpenseVat = round2(grandExpenseVat + gExpVat);
      grandExpenseTotal = round2(grandExpenseTotal + gExpTot);
      totalMachineCount += list.length;
    }

    return {
      groups,
      totalMachineCount,
      eligibleTotalCount: machineRows.size,
      activePeriodCount: activePeriodsSet.size,
      cins1FilterList: Array.from(cins1OptionsSet).sort((a, b) =>
        a.localeCompare(b, 'tr', { numeric: true }),
      ),
      grandTotals: {
        incomeBase: grandIncomeBase,
        incomeVat: grandIncomeVat,
        incomeTotal: grandIncomeTotal,
        expenseBase: grandExpenseBase,
        expenseVat: grandExpenseVat,
        expenseTotal: grandExpenseTotal,
        netBase: round2(grandIncomeBase - grandExpenseBase),
        netVat: round2(grandIncomeVat - grandExpenseVat),
        netTotal: round2(grandIncomeTotal - grandExpenseTotal),
      },
    };
  }, [
    machines,
    journalEntries,
    chartAccountsByCode,
    omPeriodFrom,
    omPeriodTo,
    omSearch,
    omCins1Filter,
    omShareFilter,
    omOnlyWithActivity,
  ]);

  const omAllCollapsed =
    ortakMakinaReport.groups.length > 0 &&
    ortakMakinaReport.groups.every((g) => collapsedOmCins1.has(g.cins1));

  function toggleOmCins1Group(cins1: string) {
    setCollapsedOmCins1((prev) => {
      const next = new Set(prev);
      if (next.has(cins1)) next.delete(cins1);
      else next.add(cins1);
      return next;
    });
  }

  function toggleAllOmCins1Groups() {
    if (omAllCollapsed) {
      setCollapsedOmCins1(new Set());
    } else {
      setCollapsedOmCins1(
        new Set(ortakMakinaReport.groups.map((g) => g.cins1)),
      );
    }
  }

  async function handleExportOrtakMakinaExcel() {
    if (ortakMakinaReport.groups.length === 0) return;
    const XLSX = await import('xlsx');
    const sheetRows: Record<string, string | number>[] = [];

    const pushOmRow = (
      cins1: string,
      machineName: string,
      cins2: string,
      shareLabel: string,
      partnerNote: string,
      typeLabel: string,
      base: number,
      vat: number,
      total: number,
    ) => {
      sheetRows.push({
        'CİNS 1': cins1,
        'MAKİNA': machineName,
        'CİNS 2': cins2,
        'HİSSE (%)': shareLabel,
        'ORTAK / NOT': partnerNote,
        TÜR: typeLabel,
        MATRAH: round2(base),
        KDV: round2(vat),
        TOPLAM: round2(total),
      });
    };

    for (const grp of ortakMakinaReport.groups) {
      for (const m of grp.machines) {
        const shareStr = `%${m.shareRate}`;
        pushOmRow(
          grp.cins1,
          m.machineName,
          m.cins2,
          shareStr,
          m.partnerNote,
          'Gelir',
          m.incomeBase,
          m.incomeVat,
          m.incomeTotal,
        );
        pushOmRow(
          grp.cins1,
          m.machineName,
          m.cins2,
          shareStr,
          m.partnerNote,
          'Gider',
          m.expenseBase,
          m.expenseVat,
          m.expenseTotal,
        );
        pushOmRow(
          grp.cins1,
          m.machineName,
          m.cins2,
          shareStr,
          m.partnerNote,
          'Ara Toplam',
          m.netBase,
          m.netVat,
          m.netTotal,
        );
      }
      pushOmRow(
        grp.cins1,
        `${grp.cins1} Grup Toplamı`,
        '',
        `${grp.machines.length} makina`,
        '',
        'Grup Gelir',
        grp.incomeBase,
        grp.incomeVat,
        grp.incomeTotal,
      );
      pushOmRow(
        grp.cins1,
        `${grp.cins1} Grup Toplamı`,
        '',
        `${grp.machines.length} makina`,
        '',
        'Grup Gider',
        grp.expenseBase,
        grp.expenseVat,
        grp.expenseTotal,
      );
      pushOmRow(
        grp.cins1,
        `${grp.cins1} Grup Toplamı`,
        '',
        `${grp.machines.length} makina`,
        '',
        'Grup Ara Toplam',
        grp.netBase,
        grp.netVat,
        grp.netTotal,
      );
    }

    const { grandTotals } = ortakMakinaReport;
    pushOmRow(
      'GENEL TOPLAM',
      'Tüm Ortak Makinalar',
      '',
      `${ortakMakinaReport.totalMachineCount} makina`,
      '',
      'Toplam Gelir',
      grandTotals.incomeBase,
      grandTotals.incomeVat,
      grandTotals.incomeTotal,
    );
    pushOmRow(
      'GENEL TOPLAM',
      'Tüm Ortak Makinalar',
      '',
      `${ortakMakinaReport.totalMachineCount} makina`,
      '',
      'Toplam Gider',
      grandTotals.expenseBase,
      grandTotals.expenseVat,
      grandTotals.expenseTotal,
    );
    pushOmRow(
      'GENEL TOPLAM',
      'Tüm Ortak Makinalar',
      '',
      `${ortakMakinaReport.totalMachineCount} makina`,
      '',
      'Genel Ara Toplam',
      grandTotals.netBase,
      grandTotals.netVat,
      grandTotals.netTotal,
    );

    const ws = XLSX.utils.json_to_sheet(sheetRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Ortak Makina');
    XLSX.writeFile(wb, 'ortak-makina-raporu.xlsx');
  }

  // --- Vadeli BA Raporu Computation (Grup Kodu 05 · Vade Yıl-Ay -> Vade Tarihi -> Hesap Adı x Kısa Kodu) ---
  const vadeliBaReport = useMemo(() => {
    const isGroup05 = (grp: string | undefined) => {
      const g = (grp || '').trim();
      return g === '05' || g === '5';
    };

    const allGroup05ShortCodes = new Set<string>();
    for (const acc of chartAccounts) {
      if (isGroup05(acc.group)) {
        allGroup05ShortCodes.add((acc.shortCode || '').trim() || 'Tanımsız Kısa Kod');
      }
    }

    let hasNoDueDateEntries = false;
    let totalMatchingEntries = 0;

    // periodKey -> dateKey -> accountCode -> bucket
    interface RawAccBucket {
      accountCode: string;
      accountName: string;
      shortCode: string;
      byShortCode: Record<string, number>;
      total: number;
    }
    const periodMap = new Map<string, Map<string, Map<string, RawAccBucket>>>();

    for (const e of journalEntries) {
      const code = e.accountCode.trim();
      if (!code) continue;
      const acc = chartAccountsByCode.get(code);
      if (!acc || !isGroup05(acc.group)) continue;

      totalMatchingEntries += 1;
      const shortCode = (acc.shortCode || '').trim() || 'Tanımsız Kısa Kod';
      allGroup05ShortCodes.add(shortCode);

      if (vbaShortCodeFilter !== 'ALL' && shortCode !== vbaShortCodeFilter) {
        continue;
      }

      const rawDue = (e.dueDate || '').trim().slice(0, 10);
      const hasValidDue = /^\d{4}-\d{2}-\d{2}$/.test(rawDue);
      let periodKey: string;
      let dateKey: string;

      if (hasValidDue) {
        periodKey = rawDue.slice(0, 7);
        dateKey = rawDue;
      } else {
        hasNoDueDateEntries = true;
        if (!vbaIncludeNoDueDate) continue;
        periodKey = NO_DUE_DATE_KEY;
        dateKey = NO_DUE_DATE_KEY;
      }

      if (vbaDateFrom && (dateKey === NO_DUE_DATE_KEY || dateKey < vbaDateFrom)) {
        continue;
      }
      if (vbaDateTo && (dateKey === NO_DUE_DATE_KEY || dateKey > vbaDateTo)) {
        continue;
      }

      const signed = round2(e.ba === 'Borç' ? e.totalAmount : -e.totalAmount);
      if (Math.abs(signed) < 0.0001) continue;

      let dateMap = periodMap.get(periodKey);
      if (!dateMap) {
        dateMap = new Map<string, Map<string, RawAccBucket>>();
        periodMap.set(periodKey, dateMap);
      }
      let accMap = dateMap.get(dateKey);
      if (!accMap) {
        accMap = new Map<string, RawAccBucket>();
        dateMap.set(dateKey, accMap);
      }
      let bucket = accMap.get(code);
      if (!bucket) {
        bucket = {
          accountCode: code,
          accountName: acc.name || e.accountName?.trim() || code,
          shortCode,
          byShortCode: {},
          total: 0,
        };
        accMap.set(code, bucket);
      }
      bucket.byShortCode[shortCode] = round2(
        (bucket.byShortCode[shortCode] ?? 0) + signed,
      );
      bucket.total = round2(bucket.total + signed);
    }

    const q = vbaSearch.trim().toLocaleLowerCase('tr');
    const activeShortCodesSet = new Set<string>();
    const builtPeriods: VadeliBaPeriodGroup[] = [];
    const grandByShortCode: Record<string, number> = {};
    let grandTotal = 0;
    let totalDateCount = 0;
    let totalAccountRowCount = 0;

    const sortedPeriodKeys = Array.from(periodMap.keys()).sort((a, b) => {
      if (a === NO_DUE_DATE_KEY) return 1;
      if (b === NO_DUE_DATE_KEY) return -1;
      return a.localeCompare(b);
    });

    for (const periodKey of sortedPeriodKeys) {
      const dateMap = periodMap.get(periodKey)!;
      const periodLabel =
        periodKey === NO_DUE_DATE_KEY ? 'Vadesiz' : formatMonthLabel(periodKey);

      const sortedDateKeys = Array.from(dateMap.keys()).sort((a, b) => {
        if (a === NO_DUE_DATE_KEY) return 1;
        if (b === NO_DUE_DATE_KEY) return -1;
        return a.localeCompare(b);
      });

      const dates: VadeliBaDateGroup[] = [];
      const periodByShortCode: Record<string, number> = {};
      let periodTotal = 0;
      let periodAccCount = 0;

      for (const dateKey of sortedDateKeys) {
        const accMap = dateMap.get(dateKey)!;
        const dateLabel =
          dateKey === NO_DUE_DATE_KEY
            ? 'Vade Tarihi Girilmemiş'
            : formatFullDateTR(dateKey);

        const accounts: VadeliBaAccountRow[] = [];
        for (const bucket of accMap.values()) {
          if (vbaHideZero && Math.abs(bucket.total) < 0.005) continue;
          if (vbaDirectionFilter === 'B' && bucket.total <= 0.005) continue;
          if (vbaDirectionFilter === 'A' && bucket.total >= -0.005) continue;
          if (q) {
            const hay = `${periodKey} ${periodLabel} ${dateLabel} ${bucket.accountCode} ${bucket.accountName} ${bucket.shortCode}`.toLocaleLowerCase(
              'tr',
            );
            if (!hay.includes(q)) continue;
          }
          accounts.push(bucket);
          activeShortCodesSet.add(bucket.shortCode);
        }

        if (accounts.length === 0) continue;

        accounts.sort((a, b) => {
          const nameCmp = a.accountName.localeCompare(b.accountName, 'tr', {
            numeric: true,
          });
          if (nameCmp !== 0) return nameCmp;
          return a.accountCode.localeCompare(b.accountCode, 'tr', { numeric: true });
        });

        const dateByShortCode: Record<string, number> = {};
        let dateTotal = 0;
        for (const accRow of accounts) {
          for (const [sc, val] of Object.entries(accRow.byShortCode)) {
            dateByShortCode[sc] = round2((dateByShortCode[sc] ?? 0) + val);
            periodByShortCode[sc] = round2((periodByShortCode[sc] ?? 0) + val);
            grandByShortCode[sc] = round2((grandByShortCode[sc] ?? 0) + val);
          }
          dateTotal = round2(dateTotal + accRow.total);
        }

        dates.push({
          dateKey,
          dateLabel,
          accounts,
          byShortCode: dateByShortCode,
          total: dateTotal,
        });

        periodTotal = round2(periodTotal + dateTotal);
        periodAccCount += accounts.length;
      }

      if (dates.length === 0) continue;

      builtPeriods.push({
        periodKey,
        periodLabel,
        dates,
        byShortCode: periodByShortCode,
        total: periodTotal,
        accountCount: periodAccCount,
      });

      grandTotal = round2(grandTotal + periodTotal);
      totalDateCount += dates.length;
      totalAccountRowCount += periodAccCount;
    }

    const shortCodeColumns = Array.from(activeShortCodesSet).sort((a, b) =>
      a.localeCompare(b, 'tr', { numeric: true }),
    );
    const shortCodeFilterList = Array.from(allGroup05ShortCodes).sort((a, b) =>
      a.localeCompare(b, 'tr', { numeric: true }),
    );

    return {
      shortCodeColumns,
      shortCodeFilterList,
      periods: builtPeriods,
      totalDateCount,
      totalAccountRowCount,
      hasNoDueDateEntries,
      totalMatchingEntries,
      grandTotals: {
        byShortCode: grandByShortCode,
        total: grandTotal,
      },
    };
  }, [
    journalEntries,
    chartAccounts,
    chartAccountsByCode,
    vbaShortCodeFilter,
    vbaIncludeNoDueDate,
    vbaDateFrom,
    vbaDateTo,
    vbaHideZero,
    vbaDirectionFilter,
    vbaSearch,
  ]);

  const vbaAllPeriodsCollapsed =
    vadeliBaReport.periods.length > 0 &&
    vadeliBaReport.periods.every((p) => collapsedVbaPeriods.has(p.periodKey));

  function toggleVbaPeriod(periodKey: string) {
    setCollapsedVbaPeriods((prev) => {
      const next = new Set(prev);
      if (next.has(periodKey)) next.delete(periodKey);
      else next.add(periodKey);
      return next;
    });
  }

  function toggleAllVbaPeriods() {
    if (vbaAllPeriodsCollapsed) {
      setCollapsedVbaPeriods(new Set());
    } else {
      setCollapsedVbaPeriods(
        new Set(vadeliBaReport.periods.map((p) => p.periodKey)),
      );
    }
  }

  function toggleVbaDate(dateCompositeKey: string) {
    setCollapsedVbaDates((prev) => {
      const next = new Set(prev);
      if (next.has(dateCompositeKey)) next.delete(dateCompositeKey);
      else next.add(dateCompositeKey);
      return next;
    });
  }

  async function handleExportVadeliBaExcel() {
    if (vadeliBaReport.periods.length === 0) return;
    const XLSX = await import('xlsx');
    const { shortCodeColumns, periods, grandTotals } = vadeliBaReport;
    const rows: Record<string, string | number>[] = [];

    const pushRow = (
      periodText: string,
      dateText: string,
      accountCode: string,
      accountName: string,
      byShortCode: Record<string, number>,
      total: number,
    ) => {
      const rec: Record<string, string | number> = {
        'VADE DÖNEMİ': periodText,
        'VADE TARİHİ': dateText,
        'HESAP KODU': accountCode,
        'HESAP ADI': accountName,
      };
      for (const sc of shortCodeColumns) {
        rec[sc] = round2(byShortCode[sc] ?? 0);
      }
      rec['TOPLAM (B/A)'] = round2(total);
      rec['B/A YÖNÜ'] =
        total > 0.005 ? 'Borç (B)' : total < -0.005 ? 'Alacak (A)' : 'Sıfır';
      rows.push(rec);
    };

    for (const p of periods) {
      const pLabel =
        p.periodKey === NO_DUE_DATE_KEY
          ? 'Vadesiz'
          : `${p.periodKey} (${p.periodLabel})`;
      for (const d of p.dates) {
        for (const acc of d.accounts) {
          pushRow(
            pLabel,
            d.dateLabel,
            acc.accountCode,
            acc.accountName,
            acc.byShortCode,
            acc.total,
          );
        }
      }
      pushRow(
        pLabel,
        'Dönem Toplamı',
        '',
        `${pLabel} Dönem Toplamı`,
        p.byShortCode,
        p.total,
      );
    }

    pushRow(
      'GENEL TOPLAM',
      'Tüm Vadeler',
      '',
      'GENEL TOPLAM',
      grandTotals.byShortCode,
      grandTotals.total,
    );

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Vadeli BA Raporu');
    XLSX.writeFile(wb, 'vadeli-ba-raporu.xlsx');
  }

  // --- Nakit Akışı Raporu Computation (Grup Kodu 05 · Satır: Hesap Adı x Sütun: Vade Yıl-Ay) ---
  const nakitAkisiReport = useMemo(() => {
    const isGroup05 = (grp: string | undefined) => {
      const g = (grp || '').trim();
      return g === '05' || g === '5';
    };

    const allGroup05ShortCodes = new Set<string>();
    for (const acc of chartAccounts) {
      if (isGroup05(acc.group)) {
        allGroup05ShortCodes.add((acc.shortCode || '').trim() || 'Tanımsız Kısa Kod');
      }
    }

    let hasNoDueDateEntries = false;
    let totalMatchingEntries = 0;

    const accMap = new Map<string, NakitAkisiAccountRow>();

    for (const e of journalEntries) {
      const code = e.accountCode.trim();
      if (!code) continue;
      const acc = chartAccountsByCode.get(code);
      if (!acc || !isGroup05(acc.group)) continue;

      totalMatchingEntries += 1;
      const shortCode = (acc.shortCode || '').trim() || 'Tanımsız Kısa Kod';
      allGroup05ShortCodes.add(shortCode);

      if (naShortCodeFilter !== 'ALL' && shortCode !== naShortCodeFilter) {
        continue;
      }

      const rawDue = (e.dueDate || '').trim().slice(0, 10);
      const hasValidDue = /^\d{4}-\d{2}-\d{2}$/.test(rawDue);
      let periodKey: string;

      if (hasValidDue) {
        periodKey = rawDue.slice(0, 7);
      } else {
        hasNoDueDateEntries = true;
        if (!naIncludeNoDueDate) continue;
        periodKey = NO_DUE_DATE_KEY;
      }

      if (naDateFrom && (!hasValidDue || rawDue < naDateFrom)) {
        continue;
      }
      if (naDateTo && (!hasValidDue || rawDue > naDateTo)) {
        continue;
      }

      const signed = round2(e.ba === 'Borç' ? e.totalAmount : -e.totalAmount);
      if (Math.abs(signed) < 0.0001) continue;

      let row = accMap.get(code);
      if (!row) {
        row = {
          accountCode: code,
          accountName: acc.name || e.accountName?.trim() || code,
          shortCode,
          byPeriod: {},
          total: 0,
        };
        accMap.set(code, row);
      }

      row.byPeriod[periodKey] = round2((row.byPeriod[periodKey] ?? 0) + signed);
      row.total = round2(row.total + signed);
    }

    const q = naSearch.trim().toLocaleLowerCase('tr');
    const filteredRows: NakitAkisiAccountRow[] = [];
    const activePeriodKeys = new Set<string>();
    const grandByPeriod: Record<string, number> = {};
    let grandTotal = 0;

    for (const row of accMap.values()) {
      if (naHideZero && Math.abs(row.total) < 0.005) continue;
      if (naDirectionFilter === 'B' && row.total <= 0.005) continue;
      if (naDirectionFilter === 'A' && row.total >= -0.005) continue;
      if (q) {
        const hay = `${row.accountCode} ${row.accountName} ${row.shortCode}`.toLocaleLowerCase(
          'tr',
        );
        if (!hay.includes(q)) continue;
      }

      filteredRows.push(row);
      for (const [pk, val] of Object.entries(row.byPeriod)) {
        if (Math.abs(val) >= 0.0001) {
          activePeriodKeys.add(pk);
          grandByPeriod[pk] = round2((grandByPeriod[pk] ?? 0) + val);
        }
      }
      grandTotal = round2(grandTotal + row.total);
    }

    filteredRows.sort((a, b) => {
      const nameCmp = a.accountName.localeCompare(b.accountName, 'tr', {
        numeric: true,
      });
      if (nameCmp !== 0) return nameCmp;
      return a.accountCode.localeCompare(b.accountCode, 'tr', { numeric: true });
    });

    const periods = Array.from(activePeriodKeys).sort((a, b) => {
      if (a === NO_DUE_DATE_KEY) return 1;
      if (b === NO_DUE_DATE_KEY) return -1;
      return a.localeCompare(b);
    });

    const shortCodeFilterList = Array.from(allGroup05ShortCodes).sort((a, b) =>
      a.localeCompare(b, 'tr', { numeric: true }),
    );

    return {
      periods,
      rows: filteredRows,
      shortCodeFilterList,
      hasNoDueDateEntries,
      totalMatchingEntries,
      grandTotals: {
        byPeriod: grandByPeriod,
        total: grandTotal,
      },
    };
  }, [
    journalEntries,
    chartAccounts,
    chartAccountsByCode,
    naShortCodeFilter,
    naIncludeNoDueDate,
    naDateFrom,
    naDateTo,
    naHideZero,
    naDirectionFilter,
    naSearch,
  ]);

  async function handleExportNakitAkisiExcel() {
    if (nakitAkisiReport.rows.length === 0) return;
    const XLSX = await import('xlsx');
    const { periods, rows, grandTotals } = nakitAkisiReport;
    const sheetRows: Record<string, string | number>[] = [];

    const pushRow = (
      accountCode: string,
      accountName: string,
      shortCode: string,
      byPeriod: Record<string, number>,
      total: number,
    ) => {
      const rec: Record<string, string | number> = {
        'HESAP KODU': accountCode,
        'HESAP ADI': accountName,
        'KISA KOD': shortCode,
      };
      for (const pk of periods) {
        const colLabel = pk === NO_DUE_DATE_KEY ? 'Vadesiz' : pk;
        rec[colLabel] = round2(byPeriod[pk] ?? 0);
      }
      rec['TOPLAM (B/A)'] = round2(total);
      rec['B/A YÖNÜ'] =
        total > 0.005 ? 'Borç (B)' : total < -0.005 ? 'Alacak (A)' : 'Sıfır';
      sheetRows.push(rec);
    };

    for (const r of rows) {
      pushRow(r.accountCode, r.accountName, r.shortCode, r.byPeriod, r.total);
    }

    pushRow(
      '',
      'GENEL TOPLAM (GRUP 05)',
      'Tümü',
      grandTotals.byPeriod,
      grandTotals.total,
    );

    const ws = XLSX.utils.json_to_sheet(sheetRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Nakit Akışı');
    XLSX.writeFile(wb, 'nakit-akisi-raporu.xlsx');
  }

  async function generateReportPdfDoc(
    overrideLedgers?: MuavinAccountLedger[],
  ): Promise<ReportPdfDocument | null> {
    if (!effectiveReport || !canExportPdf) return null;

    if (effectiveReport === 'cari_bakiye') {
      if (sections.length === 0) return null;
      const activityLabel =
        activityMode === 'with_activity'
          ? 'Hareket Görenler'
          : activityMode === 'non_zero_balance'
            ? 'Bakiyeliler (|Bakiye| > 3)'
            : 'Tüm Hesaplar';
      return buildCariBakiyePdf({
        sections,
        totals: {
          debit: grandTotals.debit,
          credit: grandTotals.credit,
          balance: grandTotals.balance,
          totalAccountCount: totalAccounts,
        },
        dateFrom,
        dateTo,
        activityLabel,
      });
    }

    if (effectiveReport === 'cari_hareketler') {
      const target = overrideLedgers ?? muavinResult.ledgers;
      if (target.length === 0) return null;
      return buildCombinedMuavinPdfData(target, {
        dateFrom: muavinDateFrom || undefined,
        dateTo: muavinDateTo || undefined,
      });
    }

    if (isSummaryGelirGiderReport) {
      if (gelirGiderReport.groups.length === 0) return null;
      return buildGelirGiderSummaryPdf({
        mode: summaryAmountMode,
        periods: gelirGiderReport.periods,
        groups: gelirGiderReport.groups,
        grandTotals: gelirGiderReport.grandTotals,
        totalMachineCount: gelirGiderReport.totalMachineCount,
        periodFrom: ggPeriodFrom,
        periodTo: ggPeriodTo,
      });
    }

    if (isDetayReport) {
      if (gelirGiderDetayReport.groups.length === 0) return null;
      return buildGelirGiderDetayPdf({
        mode: detayAmountMode,
        periods: gelirGiderDetayReport.periods,
        groups: gelirGiderDetayReport.groups,
        grandTotals: gelirGiderDetayReport.grandTotals,
        totalMachineCount: gelirGiderDetayReport.totalMachineCount,
        totalAccountLineCount: gelirGiderDetayReport.totalAccountRowCount,
        periodFrom: ggdPeriodFrom,
        periodTo: ggdPeriodTo,
      });
    }

    if (effectiveReport === 'ortak_makina') {
      if (ortakMakinaReport.groups.length === 0) return null;
      return buildOrtakMakinaPdf({
        groups: ortakMakinaReport.groups,
        grandTotals: ortakMakinaReport.grandTotals,
        totalMachineCount: ortakMakinaReport.totalMachineCount,
        periodFrom: omPeriodFrom,
        periodTo: omPeriodTo,
      });
    }

    if (effectiveReport === 'vadeli_ba') {
      if (vadeliBaReport.periods.length === 0) return null;
      return buildVadeliBaPdf({
        shortCodeColumns: vadeliBaReport.shortCodeColumns,
        periods: vadeliBaReport.periods,
        grandTotals: vadeliBaReport.grandTotals,
        totalDateCount: vadeliBaReport.totalDateCount,
        totalAccountRowCount: vadeliBaReport.totalAccountRowCount,
        dateFrom: vbaDateFrom,
        dateTo: vbaDateTo,
      });
    }

    if (effectiveReport === 'nakit_akisi') {
      if (nakitAkisiReport.rows.length === 0) return null;
      return buildNakitAkisiPdf({
        periods: nakitAkisiReport.periods,
        rows: nakitAkisiReport.rows,
        grandTotals: nakitAkisiReport.grandTotals,
        dateFrom: naDateFrom,
        dateTo: naDateTo,
      });
    }

    return null;
  }

  async function handlePreviewReportPdf(overrideLedgers?: MuavinAccountLedger[]) {
    if (!canExportPdf || pdfActionBusy !== null) return;
    setPdfActionBusy('preview');
    try {
      const doc = await generateReportPdfDoc(overrideLedgers);
      if (doc) {
        setPdfPreviewDoc(doc);
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'PDF önizleme oluşturulamadı.';
      onToast?.(msg);
    } finally {
      setPdfActionBusy(null);
    }
  }

  async function handleDownloadReportPdf(overrideLedgers?: MuavinAccountLedger[]) {
    if (!canExportPdf || pdfActionBusy !== null) return;
    setPdfActionBusy('download');
    try {
      const doc = await generateReportPdfDoc(overrideLedgers);
      if (doc) {
        triggerBrowserDownload(doc.pdfBlob, doc.filename);
        onToast?.(`${doc.filename} indirildi.`);
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'PDF dosyası indirilemedi.';
      onToast?.(msg);
    } finally {
      setPdfActionBusy(null);
    }
  }

  if (effectiveReport === null) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl px-6 py-12 text-center space-y-2">
        <h2 className="text-base font-display font-bold text-slate-900">
          Rapor Yetkisi Bulunmuyor
        </h2>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Hesabınıza tanımlı bir alt rapor yetkisi bulunmuyor. Erişim için şirket yöneticinizden Ayarlar &gt; Yetkiler bölümünden alt rapor izni isteyebilirsiniz.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {hasMoreJournalEntries && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              Hızlı açılış ve kota koruması için şu an yalnızca{' '}
              <strong>son {journalEntries.length.toLocaleString('tr-TR')} hareket satırı</strong>{' '}
              yüklüdür. Tüm dönemleri kapsayan eksiksiz raporlar için tüm hareketleri yükleyebilirsiniz.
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

      {/* Reports Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <h2 className="text-lg font-display font-bold text-slate-900">
              {currentReportMeta.label}
            </h2>
            <p className="text-xs text-slate-500">
              {currentReportMeta.subtitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {effectiveReport === 'cari_bakiye' ? (
              <>
                <button
                  type="button"
                  onClick={toggleExpandAll}
                  disabled={allShortGroupKeys.length === 0}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>{allExpanded ? 'Özet Görünüm' : 'Tüm Hesapları Aç'}</span>
                </button>
                {canExportPdf && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handlePreviewReportPdf()}
                      disabled={sections.length === 0 || pdfActionBusy !== null}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {pdfActionBusy === 'preview' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Eye className="w-3.5 h-3.5 text-slate-600" />
                      )}
                      <span>PDF Görüntüle</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadReportPdf()}
                      disabled={sections.length === 0 || pdfActionBusy !== null}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {pdfActionBusy === 'download' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FileText className="w-3.5 h-3.5 text-rose-600" />
                      )}
                      <span>PDF İndir</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={handleExportCariBakiyeExcel}
                  disabled={sections.length === 0}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Excel İndir</span>
                </button>
              </>
            ) : isSummaryGelirGiderReport ? (
              <>
                <button
                  type="button"
                  onClick={toggleAllCins1Groups}
                  disabled={gelirGiderReport.groups.length === 0}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>{ggAllCollapsed ? 'Tüm Grupları Aç' : 'Grup Özeti'}</span>
                </button>
                {canExportPdf && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handlePreviewReportPdf()}
                      disabled={
                        gelirGiderReport.groups.length === 0 ||
                        pdfActionBusy !== null
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {pdfActionBusy === 'preview' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Eye className="w-3.5 h-3.5 text-slate-600" />
                      )}
                      <span>PDF Görüntüle</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadReportPdf()}
                      disabled={
                        gelirGiderReport.groups.length === 0 ||
                        pdfActionBusy !== null
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {pdfActionBusy === 'download' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FileText className="w-3.5 h-3.5 text-rose-600" />
                      )}
                      <span>PDF İndir</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={handleExportGelirGiderExcel}
                  disabled={gelirGiderReport.groups.length === 0}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Excel İndir</span>
                </button>
              </>
            ) : isDetayReport ? (
              <>
                <button
                  type="button"
                  onClick={toggleAllDetayCins1}
                  disabled={gelirGiderDetayReport.groups.length === 0}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>{ggdAllCinsCollapsed ? 'Grupları Aç' : 'Grup Özeti'}</span>
                </button>
                <button
                  type="button"
                  onClick={toggleAllDetayMachines}
                  disabled={ggdAllMachinesList.length === 0}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>
                    {ggdAllMachinesCollapsed
                      ? 'Hesap Detaylarını Aç'
                      : 'Makina Özeti'}
                  </span>
                </button>
                {canExportPdf && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handlePreviewReportPdf()}
                      disabled={
                        gelirGiderDetayReport.groups.length === 0 ||
                        pdfActionBusy !== null
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {pdfActionBusy === 'preview' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Eye className="w-3.5 h-3.5 text-slate-600" />
                      )}
                      <span>PDF Görüntüle</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadReportPdf()}
                      disabled={
                        gelirGiderDetayReport.groups.length === 0 ||
                        pdfActionBusy !== null
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {pdfActionBusy === 'download' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FileText className="w-3.5 h-3.5 text-rose-600" />
                      )}
                      <span>PDF İndir</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={handleExportGelirGiderDetayExcel}
                  disabled={gelirGiderDetayReport.groups.length === 0}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Excel İndir</span>
                </button>
              </>
            ) : effectiveReport === 'ortak_makina' ? (
              <>
                <button
                  type="button"
                  onClick={toggleAllOmCins1Groups}
                  disabled={ortakMakinaReport.groups.length === 0}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>{omAllCollapsed ? 'Tüm Grupları Aç' : 'Grup Özeti'}</span>
                </button>
                {canExportPdf && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handlePreviewReportPdf()}
                      disabled={
                        ortakMakinaReport.groups.length === 0 ||
                        pdfActionBusy !== null
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {pdfActionBusy === 'preview' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Eye className="w-3.5 h-3.5 text-slate-600" />
                      )}
                      <span>PDF Görüntüle</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadReportPdf()}
                      disabled={
                        ortakMakinaReport.groups.length === 0 ||
                        pdfActionBusy !== null
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {pdfActionBusy === 'download' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FileText className="w-3.5 h-3.5 text-rose-600" />
                      )}
                      <span>PDF İndir</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={handleExportOrtakMakinaExcel}
                  disabled={ortakMakinaReport.groups.length === 0}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Excel İndir</span>
                </button>
              </>
            ) : effectiveReport === 'vadeli_ba' ? (
              <>
                <button
                  type="button"
                  onClick={toggleAllVbaPeriods}
                  disabled={vadeliBaReport.periods.length === 0}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>
                    {vbaAllPeriodsCollapsed ? 'Dönemleri Aç' : 'Dönem Özeti'}
                  </span>
                </button>
                {canExportPdf && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handlePreviewReportPdf()}
                      disabled={
                        vadeliBaReport.periods.length === 0 ||
                        pdfActionBusy !== null
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {pdfActionBusy === 'preview' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Eye className="w-3.5 h-3.5 text-slate-600" />
                      )}
                      <span>PDF Görüntüle</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadReportPdf()}
                      disabled={
                        vadeliBaReport.periods.length === 0 ||
                        pdfActionBusy !== null
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {pdfActionBusy === 'download' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FileText className="w-3.5 h-3.5 text-rose-600" />
                      )}
                      <span>PDF İndir</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={handleExportVadeliBaExcel}
                  disabled={vadeliBaReport.periods.length === 0}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Excel İndir</span>
                </button>
              </>
            ) : effectiveReport === 'nakit_akisi' ? (
              <>
                {canExportPdf && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handlePreviewReportPdf()}
                      disabled={
                        nakitAkisiReport.rows.length === 0 ||
                        pdfActionBusy !== null
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {pdfActionBusy === 'preview' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Eye className="w-3.5 h-3.5 text-slate-600" />
                      )}
                      <span>PDF Görüntüle</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadReportPdf()}
                      disabled={
                        nakitAkisiReport.rows.length === 0 ||
                        pdfActionBusy !== null
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {pdfActionBusy === 'download' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FileText className="w-3.5 h-3.5 text-rose-600" />
                      )}
                      <span>PDF İndir</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={handleExportNakitAkisiExcel}
                  disabled={nakitAkisiReport.rows.length === 0}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Excel İndir</span>
                </button>
              </>
            ) : (
              <>
                {canExportPdf && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handlePreviewReportPdf()}
                      disabled={
                        muavinResult.ledgers.length === 0 ||
                        exportingFormat !== null ||
                        pdfActionBusy !== null
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {pdfActionBusy === 'preview' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Eye className="w-3.5 h-3.5 text-slate-600" />
                      )}
                      <span>
                        PDF Görüntüle
                        {muavinResult.ledgers.length > 1
                          ? ` (${muavinResult.ledgers.length})`
                          : ''}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExportMuavin('pdf')}
                      disabled={
                        muavinResult.ledgers.length === 0 ||
                        exportingFormat !== null ||
                        pdfActionBusy !== null
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {exportingFormat === 'pdf' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FileText className="w-3.5 h-3.5 text-rose-600" />
                      )}
                      <span>
                        PDF İndir
                        {muavinResult.ledgers.length > 1
                          ? ` (${muavinResult.ledgers.length})`
                          : ''}
                      </span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => void handleExportMuavin('excel')}
                  disabled={
                    muavinResult.ledgers.length === 0 || exportingFormat !== null
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {exportingFormat === 'excel' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                  )}
                  <span>
                    Excel İndir
                    {muavinResult.ledgers.length > 1
                      ? ` (${muavinResult.ledgers.length})`
                      : ''}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportMuavin('jpeg')}
                  disabled={
                    muavinResult.ledgers.length === 0 || exportingFormat !== null
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {exportingFormat === 'jpeg' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ImageIcon className="w-3.5 h-3.5 text-amber-600" />
                  )}
                  <span>
                    JPEG İndir
                    {muavinResult.ledgers.length > 1
                      ? ` (${muavinResult.ledgers.length})`
                      : ''}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportMuavin('all')}
                  disabled={
                    muavinResult.ledgers.length === 0 || exportingFormat !== null
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {exportingFormat === 'all' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FolderDown className="w-3.5 h-3.5 text-amber-400" />
                  )}
                  <span>Klasöre Kaydet (Tümü)</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Sub-Report 1: Cari Bakiye Raporu */}
      {effectiveReport === 'cari_bakiye' && (
        <>
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
              <div className="md:col-span-4 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Kısa kod, hesap kodu veya hesap adı ara..."
                  className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                />
              </div>

              <div className="md:col-span-2">
                <select
                  value={apFilter}
                  onChange={(e) =>
                    setApFilter(e.target.value as 'ALL' | ApSectionKey)
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                >
                  <option value="ALL">A/P: Tümü</option>
                  <option value="Aktif">Aktif</option>
                  <option value="Pasif">Pasif</option>
                  <option value="Z Sermaye">Z Sermaye</option>
                  <option value="Gel/Gid">Gel/Gid</option>
                </select>
              </div>

              <div className="md:col-span-3 flex items-center gap-1.5">
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  title="Başlangıç tarihi"
                  className="w-full px-2 py-2 text-[11px] font-mono border border-slate-300 rounded-lg"
                />
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  title="Bitiş tarihi"
                  className="w-full px-2 py-2 text-[11px] font-mono border border-slate-300 rounded-lg"
                />
              </div>

              <div className="md:col-span-3 flex items-center justify-start md:justify-end">
                <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200">
                  {(
                    [
                      { id: 'with_activity', label: 'Hareketliler' },
                      { id: 'non_zero_balance', label: 'Bakiyeliler' },
                      { id: 'all', label: 'Tümü' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setActivityMode(opt.id)}
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        activityMode === opt.id
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {hasActiveFilters && (
              <div className="flex items-center justify-between text-xs text-slate-500 pt-1 border-t border-slate-100">
                <span className="tabular-nums">
                  {totalShortGroups} kısa kod grubu · {totalAccounts} hesap listeleniyor
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setApFilter('ALL');
                    setActivityMode('with_activity');
                    setDateFrom('');
                    setDateTo('');
                  }}
                  className="text-amber-700 font-medium hover:underline cursor-pointer"
                >
                  Filtreleri Temizle
                </button>
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {sections.length === 0 ? (
              <div className="px-6 py-14 text-center space-y-3">
                <div className="text-sm font-semibold text-slate-800">
                  {journalEntries.length === 0
                    ? 'Henüz hareket kaydı bulunmuyor'
                    : 'Seçilen filtrelere uygun bakiye kaydı bulunamadı'}
                </div>
                <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                  {journalEntries.length === 0
                    ? 'Hareketler sayfasından muhasebe fişi girdiğinizde tüm bakiyeler hesap planındaki A/P ve Kısa Kod grupları altında otomatik hesaplanır.'
                    : 'Hareket görmeyen hesap planı gruplarını da görmek için Tümü seçeneğini açabilir veya filtreleri temizleyebilirsiniz.'}
                </p>
                <div className="flex items-center justify-center gap-2.5 pt-1">
                  {journalEntries.length === 0 && (
                    <button
                      type="button"
                      onClick={onNavigateToDataEntry}
                      className="px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      Hareketlere Git
                    </button>
                  )}
                  {activityMode !== 'all' && (
                    <button
                      type="button"
                      onClick={() => setActivityMode('all')}
                      className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      Tüm Hesap Planını Göster
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-900 text-white border-b border-slate-800">
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">
                        A/P · KISA_KODU · HESAP ADI
                      </th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap text-right w-40">
                        BORÇ
                      </th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap text-right w-40">
                        ALACAK
                      </th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap text-right w-44">
                        BAKİYE (BORÇ - ALACAK)
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {sections.map((section) => {
                      const apCollapsed =
                        !isSearching && collapsedApSections.has(section.apType);
                      const apBal = getBalanceLabel(section.balance);

                      return (
                        <FragmentSection
                          key={section.apType}
                          section={section}
                          apCollapsed={apCollapsed}
                          apBal={apBal}
                          isSearching={isSearching}
                          expandedShortGroups={expandedShortGroups}
                          onToggleAp={() => toggleApSection(section.apType)}
                          onToggleShortGroup={toggleShortGroup}
                          onOpenAccountLedger={openCariHareketlerForAccount}
                        />
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-100 border-t-2 border-slate-300 font-bold text-slate-900 tabular-nums">
                      <td className="px-4 py-3 text-xs">
                        GENEL TOPLAM ({sections.length} A/P · {totalShortGroups}{' '}
                        Kısa Kod · {totalAccounts} Hesap)
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-emerald-700 whitespace-nowrap">
                        {formatNumber(grandTotals.debit)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-rose-700 whitespace-nowrap">
                        {formatNumber(grandTotals.credit)}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono whitespace-nowrap ${
                          getBalanceLabel(grandTotals.balance).textColor
                        }`}
                      >
                        {getBalanceLabel(grandTotals.balance).formatted}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Sub-Report 2: Cari Hareketler Raporu (Muavin) */}
      {effectiveReport === 'cari_hareketler' && (
        <>
          {/* Muavin Filters */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
              {/* Mode Toggle */}
              <div className="lg:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  FİLTRE TÜRÜ
                </label>
                <div className="grid grid-cols-2 p-0.5 bg-slate-100 rounded-lg border border-slate-200">
                  <button
                    type="button"
                    onClick={() => {
                      setMuavinFilterMode('account');
                      setMuavinQuery('');
                      setSelectedShortCode('');
                      setMuavinActiveIdx(0);
                    }}
                    className={`py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      muavinFilterMode === 'account'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Hesap Kodu
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMuavinFilterMode('shortCode');
                      setMuavinQuery('');
                      setSelectedAccountCode('');
                      setMuavinActiveIdx(0);
                    }}
                    className={`py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      muavinFilterMode === 'shortCode'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Kısa Kod
                  </button>
                </div>
              </div>

              {/* Searchable Keyboard-Navigable Selector */}
              <div className="lg:col-span-5 relative" ref={muavinPickerRef}>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {muavinFilterMode === 'account'
                    ? 'HESAP KODU / HESAP ADI SEÇİMİ'
                    : 'KISA KOD SEÇİMİ'}
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={muavinQuery}
                    onFocus={() => {
                      setMuavinPickerOpen(true);
                      setMuavinActiveIdx(0);
                    }}
                    onChange={(e) => {
                      setMuavinQuery(e.target.value);
                      if (muavinFilterMode === 'account') setSelectedAccountCode('');
                      else setSelectedShortCode('');
                      setMuavinPickerOpen(true);
                      setMuavinActiveIdx(0);
                    }}
                    onKeyDown={handleMuavinKeyDown}
                    placeholder={
                      muavinFilterMode === 'account'
                        ? 'Hesap kodu veya adı yazın (Ok / Enter ile seçin)...'
                        : 'Kısa kod yazın (Örn: 120 Alacaklar)...'
                    }
                    className="w-full pl-9 pr-8 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                  />
                  {(muavinQuery || hasMuavinSelection) && (
                    <button
                      type="button"
                      onClick={clearMuavinSelection}
                      aria-label="Seçimi temizle"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {muavinPickerOpen && muavinPickerItems.length > 0 && (
                  <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-slate-300 rounded-lg shadow-xl max-h-64 overflow-y-auto divide-y divide-slate-100">
                    {muavinPickerItems.map((item, idx) => {
                      const isActive =
                        idx === Math.min(muavinActiveIdx, muavinPickerItems.length - 1);
                      return (
                        <button
                          key={item.key}
                          ref={(el) => {
                            muavinOptionRefs.current[idx] = el;
                          }}
                          type="button"
                          onMouseEnter={() => setMuavinActiveIdx(idx)}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            selectMuavinOption(item);
                          }}
                          className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-3 cursor-pointer ${
                            isActive ? 'bg-amber-100 text-slate-900' : 'hover:bg-amber-50'
                          }`}
                        >
                          <div className="min-w-0 flex items-center gap-2">
                            <span className="font-mono font-semibold text-slate-900 shrink-0">
                              {item.primary}
                            </span>
                            <span className="text-slate-700 truncate">
                              {item.secondary}
                            </span>
                          </div>
                          <span className="text-[11px] text-slate-400 shrink-0">
                            {item.meta}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Date Range */}
              <div className="lg:col-span-4">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  TARİH ARALIĞI (ÖNCESİ DEVREDEN BAKİYE OLUR)
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    value={muavinDateFrom}
                    onChange={(e) => setMuavinDateFrom(e.target.value)}
                    title="Başlangıç tarihi"
                    className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                  />
                  <input
                    type="date"
                    value={muavinDateTo}
                    onChange={(e) => setMuavinDateTo(e.target.value)}
                    title="Bitiş tarihi"
                    className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                  />
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
              <label className="inline-flex items-center gap-2 text-slate-700 font-medium cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={hideBeforeZero}
                  onChange={(e) => setHideBeforeZero(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 accent-amber-600 cursor-pointer"
                />
                <span>Bakiye 0 olmuşsa öncekileri getirme</span>
              </label>

              <div className="flex items-center gap-3 text-slate-500">
                {hideBeforeZero && muavinResult.hiddenZeroCount > 0 && (
                  <span className="text-amber-700 font-medium tabular-nums">
                    Sıfırlanan {muavinResult.hiddenZeroCount} önceki hareket gizlendi
                  </span>
                )}
                {(hasMuavinSelection || muavinDateFrom || muavinDateTo || hideBeforeZero) && (
                  <button
                    type="button"
                    onClick={() => {
                      clearMuavinSelection();
                      setMuavinDateFrom('');
                      setMuavinDateTo('');
                      setHideBeforeZero(false);
                    }}
                    className="text-amber-700 font-medium hover:underline cursor-pointer"
                  >
                    Filtreleri Sıfırla
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Muavin KPI Strip when selected */}
          {hasMuavinSelection && (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
              <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-0.5">
                <div className="text-[10px] font-medium text-slate-500">
                  Devreden Bakiye
                </div>
                <div
                  className={`text-[15px] leading-tight font-display font-bold font-mono tabular-nums ${
                    getBalanceLabel(muavinResult.openingBalance).textColor
                  }`}
                >
                  {muavinDateFrom
                    ? getBalanceLabel(muavinResult.openingBalance).formatted
                    : '0,00'}
                </div>
                <div className="text-[10px] text-slate-400 tabular-nums">
                  {muavinDateFrom
                    ? `${formatFullDateTR(muavinDateFrom)} öncesi (${muavinResult.priorCount} kayıt)`
                    : 'Tarih başlangıcı seçilmedi'}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-0.5">
                <div className="text-[10px] font-medium text-slate-500">
                  Dönem Borç Toplamı
                </div>
                <div className="text-[15px] leading-tight font-display font-bold font-mono tabular-nums text-emerald-700">
                  {formatNumber(muavinResult.periodDebit)} TL
                </div>
                <div className="text-[10px] text-slate-400">
                  Filtrelenen aralık
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-0.5">
                <div className="text-[10px] font-medium text-slate-500">
                  Dönem Alacak Toplamı
                </div>
                <div className="text-[15px] leading-tight font-display font-bold font-mono tabular-nums text-rose-700">
                  {formatNumber(muavinResult.periodCredit)} TL
                </div>
                <div className="text-[10px] text-slate-400">
                  Filtrelenen aralık
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-0.5">
                <div className="text-[10px] font-medium text-slate-500">
                  Son Bakiye
                </div>
                <div
                  className={`text-[15px] leading-tight font-display font-bold font-mono tabular-nums ${
                    getBalanceLabel(muavinResult.finalBalance).textColor
                  }`}
                >
                  {getBalanceLabel(muavinResult.finalBalance).formatted}
                </div>
                <div className="text-[10px] text-slate-400 tabular-nums">
                  {muavinResult.ledgers.length} hesap · {muavinResult.totalRows} muavin satırı
                </div>
              </div>
            </div>
          )}

          {/* Short-Code Multi-Account Export Notice */}
          {hasMuavinSelection &&
            muavinFilterMode === 'shortCode' &&
            muavinResult.ledgers.length > 0 && (
              <div className="bg-amber-50/70 border border-amber-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs">
                <div className="text-slate-700 leading-relaxed">
                  <span className="font-semibold text-slate-900">
                    {selectedShortCode}
                  </span>{' '}
                  altında{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    {muavinResult.ledgers.length}
                  </span>{' '}
                  hesap ayrı ayrı listelenmektedir. Üstteki dışa aktarma butonları seçeceğiniz klasöre her hesabı kendi hesap adıyla ayrı PDF, Excel veya JPEG dosyası olarak kaydeder.
                </div>
              </div>
            )}

          {/* Muavin Tables (Per-Account Ledgers) */}
          <div className="space-y-4">
            {!hasMuavinSelection ? (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-12 space-y-4">
                <div className="text-center space-y-1.5">
                  <div className="text-sm font-semibold text-slate-800">
                    Muavin çekmek için Hesap Kodu veya Kısa Kod seçin
                  </div>
                  <p className="text-xs text-slate-500 max-w-lg mx-auto">
                    Yukarıdaki alana yazarak klavyeden aşağı/yukarı ok ve Enter ile seçim yapabilir veya aşağıdan hareket gören hesaplardan birine tıklayabilirsiniz.
                  </p>
                </div>

                {muavinFilterMode === 'account' && activeAccountsQuickList.length > 0 && (
                  <div className="max-w-3xl mx-auto pt-2">
                    <div className="text-[11px] font-semibold text-slate-500 mb-2">
                      Hareket Gören Hesaplar
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {activeAccountsQuickList.map((a) => (
                        <button
                          key={a.code}
                          type="button"
                          onClick={() =>
                            selectMuavinOption({
                              key: a.code,
                              displayLabel: `${a.code} · ${a.name}`,
                            })
                          }
                          className="px-3 py-2 text-left text-xs border border-slate-200 rounded-lg hover:border-amber-500 hover:bg-amber-50/60 transition-colors cursor-pointer flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0 truncate">
                            <span className="font-mono font-semibold text-slate-900 mr-1.5">
                              {a.code}
                            </span>
                            <span className="text-slate-700">{a.name}</span>
                          </div>
                          <span className="text-[11px] font-mono text-slate-400 shrink-0">
                            {a.count}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {muavinFilterMode === 'shortCode' && activeShortCodesQuickList.length > 0 && (
                  <div className="max-w-3xl mx-auto pt-2">
                    <div className="text-[11px] font-semibold text-slate-500 mb-2">
                      Hareket Gören Kısa Kodlar
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {activeShortCodesQuickList.map((sc) => (
                        <button
                          key={sc.shortCode}
                          type="button"
                          onClick={() =>
                            selectMuavinOption({
                              key: sc.shortCode,
                              displayLabel: sc.shortCode,
                            })
                          }
                          className="px-3 py-2 text-left text-xs border border-slate-200 rounded-lg hover:border-amber-500 hover:bg-amber-50/60 transition-colors cursor-pointer flex items-center justify-between gap-2"
                        >
                          <span className="font-semibold text-slate-800 truncate">
                            {sc.shortCode}
                          </span>
                          <span className="text-[11px] font-mono text-slate-400 shrink-0">
                            {sc.entryCount}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {journalEntries.length === 0 && (
                  <div className="text-center pt-2">
                    <button
                      type="button"
                      onClick={onNavigateToDataEntry}
                      className="px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg cursor-pointer"
                    >
                      Hareketlere Git
                    </button>
                  </div>
                )}
              </div>
              </div>
            ) : muavinResult.ledgers.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl px-6 py-12 text-center space-y-2">
                <div className="text-sm font-semibold text-slate-800">
                  {hideBeforeZero && muavinResult.hiddenZeroCount > 0
                    ? 'Bakiyesi sıfırlanan hesapların önceki hareketleri gizlendi'
                    : 'Seçilen kriterlere uygun muavin hareketi bulunamadı'}
                </div>
                <p className="text-xs text-slate-500">
                  {hideBeforeZero && muavinResult.hiddenZeroCount > 0
                    ? 'Tüm geçmişi görmek için "Bakiye 0 olmuşsa öncekileri getirme" seçeneğini kaldırabilirsiniz.'
                    : 'Tarih aralığını genişleterek tekrar deneyebilirsiniz.'}
                </p>
              </div>
            ) : (
              muavinResult.ledgers.map((ledger) => {
                const ledgerFinal = getBalanceLabel(ledger.finalBalance);
                return (
                  <div
                    key={ledger.accountCode}
                    className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                  >
                    {/* Account Ledger Header */}
                    <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                        <span className="font-mono text-xs font-bold text-slate-900 bg-white border border-slate-200 px-2 py-0.5 rounded">
                          {ledger.accountCode}
                        </span>
                        <span className="font-display font-bold text-sm text-slate-900 truncate">
                          {ledger.accountName}
                        </span>
                        <span className="text-xs text-slate-500 tabular-nums">
                          · {ledger.rows.length} satır
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`text-xs font-mono font-bold tabular-nums mr-2 ${ledgerFinal.textColor}`}
                        >
                          Bakiye: {ledgerFinal.formatted}
                        </span>
                        {canExportPdf && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handlePreviewReportPdf([ledger])}
                              disabled={
                                exportingFormat !== null || pdfActionBusy !== null
                              }
                              title={`${ledger.accountName}.pdf görüntüle`}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-100 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                            >
                              <Eye className="w-3 h-3 text-slate-600" />
                              <span>Görüntüle</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleExportMuavin('pdf', [ledger])}
                              disabled={
                                exportingFormat !== null || pdfActionBusy !== null
                              }
                              title={`${ledger.accountName}.pdf kaydet`}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-100 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                            >
                              <FileText className="w-3 h-3 text-rose-600" />
                              <span>PDF</span>
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleExportMuavin('excel', [ledger])}
                          disabled={exportingFormat !== null}
                          title={`${ledger.accountName}.xlsx kaydet`}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-100 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                        >
                          <FileSpreadsheet className="w-3 h-3 text-emerald-700" />
                          <span>Excel</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleExportMuavin('jpeg', [ledger])}
                          disabled={exportingFormat !== null}
                          title={`${ledger.accountName}.jpg kaydet`}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-100 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                        >
                          <ImageIcon className="w-3 h-3 text-amber-600" />
                          <span>JPEG</span>
                        </button>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-900 text-white border-b border-slate-800">
                            <th className="px-3 py-3 font-semibold whitespace-nowrap w-24">
                              EVRAK ID
                            </th>
                            <th className="px-4 py-3 font-semibold whitespace-nowrap w-28">
                              TARİH
                            </th>
                            <th className="px-3 py-3 font-semibold whitespace-nowrap w-28">
                              BELGE NO
                            </th>
                            <th className="px-4 py-3 font-semibold whitespace-nowrap min-w-[180px]">
                              HESAP ADI
                            </th>
                            <th className="px-3 py-3 font-semibold whitespace-nowrap w-24">
                              B/A
                            </th>
                            <th className="px-4 py-3 font-semibold whitespace-nowrap min-w-[200px]">
                              AÇIKLAMA
                            </th>
                            <th className="px-4 py-3 font-semibold whitespace-nowrap text-right w-36">
                              BORÇ TUTAR
                            </th>
                            <th className="px-4 py-3 font-semibold whitespace-nowrap text-right w-36">
                              ALACAK TUTAR
                            </th>
                            <th className="px-4 py-3 font-semibold whitespace-nowrap text-right w-40">
                              BAKİYE
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {ledger.rows.map((row) => {
                            const bal = getBalanceLabel(row.runningBalance);
                            return (
                              <tr
                                key={row.key}
                                className={
                                  row.isOpening
                                    ? 'bg-amber-50/70 font-semibold'
                                    : 'bg-white hover:bg-slate-50/80 transition-colors'
                                }
                              >
                                <td className="px-3 py-2.5 font-mono text-slate-800 tabular-nums whitespace-nowrap">
                                  {row.entryNo !== null ? (
                                    <span className="font-semibold">
                                      {formatEntryId(row.entryNo, row.idPrefix, true)}
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">—</span>
                                  )}
                                </td>
                                <td className="px-4 py-2.5 font-mono text-slate-700 tabular-nums whitespace-nowrap">
                                  {formatFullDateTR(row.date)}
                                </td>
                                <td className="px-3 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                                  {row.docNo || (
                                    <span className="text-slate-400">—</span>
                                  )}
                                </td>
                                <td className="px-4 py-2.5 text-slate-900 whitespace-nowrap">
                                  {row.isOpening ? (
                                    <span className="font-semibold text-amber-900">
                                      {row.accountName}
                                    </span>
                                  ) : (
                                    <span>{row.accountName}</span>
                                  )}
                                </td>
                                <td
                                  className={`px-3 py-2.5 font-semibold whitespace-nowrap ${
                                    row.ba === 'Borç'
                                      ? 'text-emerald-700'
                                      : row.ba === 'Alacak'
                                        ? 'text-rose-700'
                                        : 'text-slate-400'
                                  }`}
                                >
                                  {row.ba}
                                </td>
                                <td className="px-4 py-2.5 text-slate-700">
                                  {row.description || '—'}
                                </td>
                                <td className="px-4 py-2.5 text-right font-mono text-emerald-700 tabular-nums whitespace-nowrap">
                                  {row.debitAmount > 0 ? (
                                    formatNumber(row.debitAmount)
                                  ) : (
                                    <span className="text-slate-400">—</span>
                                  )}
                                </td>
                                <td className="px-4 py-2.5 text-right font-mono text-rose-700 tabular-nums whitespace-nowrap">
                                  {row.creditAmount > 0 ? (
                                    formatNumber(row.creditAmount)
                                  ) : (
                                    <span className="text-slate-400">—</span>
                                  )}
                                </td>
                                <td
                                  className={`px-4 py-2.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${bal.textColor}`}
                                >
                                  {bal.formatted}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot>
                          <tr className="bg-slate-100 border-t-2 border-slate-300 font-bold text-slate-900 tabular-nums">
                            <td colSpan={6} className="px-4 py-3 text-xs text-right">
                              DÖNEM TOPLAMI
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-emerald-700 whitespace-nowrap">
                              {formatNumber(ledger.periodDebit)}
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-rose-700 whitespace-nowrap">
                              {formatNumber(ledger.periodCredit)}
                            </td>
                            <td
                              className={`px-4 py-3 text-right font-mono whitespace-nowrap ${ledgerFinal.textColor}`}
                            >
                              {ledgerFinal.formatted}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}

      {/* Sub-Report 3 & 4: Gelir Gider Raporu (KDV'li / KDV'siz Matrah) */}
      {isSummaryGelirGiderReport && (
        <>
          {/* Filters */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
              <div className="md:col-span-4 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={ggSearch}
                  onChange={(e) => setGgSearch(e.target.value)}
                  placeholder="İş makinası adı veya Cins 1 ara..."
                  className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                />
              </div>

              <div className="md:col-span-3">
                <select
                  value={ggCins1Filter}
                  onChange={(e) => setGgCins1Filter(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                >
                  <option value="ALL">Cins 1 Grubu: Tümü</option>
                  {gelirGiderReport.cins1FilterList.map((c1) => (
                    <option key={c1} value={c1}>
                      {c1}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-5 flex items-center gap-2">
                <span className="text-[11px] font-semibold text-slate-500 whitespace-nowrap shrink-0">
                  DÖNEM:
                </span>
                <input
                  type="month"
                  value={ggPeriodFrom}
                  onChange={(e) => setGgPeriodFrom(e.target.value)}
                  title="Başlangıç dönemi"
                  className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                />
                <span className="text-slate-400 text-xs">—</span>
                <input
                  type="month"
                  value={ggPeriodTo}
                  onChange={(e) => setGgPeriodTo(e.target.value)}
                  title="Bitiş dönemi"
                  className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 text-slate-700 font-medium cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={ggOnlyWithActivity}
                    onChange={(e) => setGgOnlyWithActivity(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 accent-amber-600 cursor-pointer"
                  />
                  <span>Sadece hareket gören makinalar</span>
                </label>

                {gelirGiderReport.hasUnassignedEntries && (
                  <label className="inline-flex items-center gap-2 text-slate-700 font-medium cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={ggIncludeUnassigned}
                      onChange={(e) => setGgIncludeUnassigned(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 accent-amber-600 cursor-pointer"
                    />
                    <span>Makinasız işletme kayıtlarını dahil et</span>
                  </label>
                )}
              </div>

              <div className="flex items-center gap-3 text-slate-500">
                <span className="tabular-nums">
                  {gelirGiderReport.groups.length} Cins 1 grubu ·{' '}
                  {gelirGiderReport.totalMachineCount} makina ·{' '}
                  {gelirGiderReport.periods.length} dönem
                </span>
                {(ggSearch ||
                  ggCins1Filter !== 'ALL' ||
                  ggPeriodFrom ||
                  ggPeriodTo ||
                  !ggOnlyWithActivity ||
                  !ggIncludeUnassigned) && (
                  <button
                    type="button"
                    onClick={() => {
                      setGgSearch('');
                      setGgCins1Filter('ALL');
                      setGgPeriodFrom('');
                      setGgPeriodTo('');
                      setGgOnlyWithActivity(true);
                      setGgIncludeUnassigned(true);
                    }}
                    className="text-amber-700 font-medium hover:underline cursor-pointer"
                  >
                    Filtreleri Temizle
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Matrix Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {gelirGiderReport.groups.length === 0 ? (
              <div className="px-6 py-14 text-center space-y-3">
                <div className="text-sm font-semibold text-slate-800">
                  {journalEntries.length === 0
                    ? 'Henüz gelir veya gider hareketi bulunmuyor'
                    : 'Seçilen filtrelere uygun makina gelir-gider kaydı bulunamadı'}
                </div>
                <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                  {journalEntries.length === 0
                    ? 'Hareketler sayfasından iş makinası seçerek gelir (6xx) veya gider (7xx/6xx) fişleri girdiğinizde bu raporda Cins 1 grupları altında dönem bazında listelenir.'
                    : 'Hareket görmeyen makinaları da görmek için "Sadece hareket gören makinalar" seçeneğini kaldırabilir veya dönem filtrelerini temizleyebilirsiniz.'}
                </p>
                <div className="flex items-center justify-center gap-2.5 pt-1">
                  {journalEntries.length === 0 && (
                    <button
                      type="button"
                      onClick={onNavigateToDataEntry}
                      className="px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      Hareketlere Git
                    </button>
                  )}
                  {ggOnlyWithActivity && (
                    <button
                      type="button"
                      onClick={() => setGgOnlyWithActivity(false)}
                      className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      Tüm Makinaları Göster
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-900 text-white border-b border-slate-800">
                      <th className="sticky left-0 z-20 bg-slate-900 px-4 py-3 font-semibold whitespace-nowrap w-[240px] min-w-[240px] max-w-[240px] border-r border-slate-800">
                        CİNS 1 · İŞ MAKİNASI
                      </th>
                      <th className="sticky left-[240px] z-20 bg-slate-900 px-3 py-3 font-semibold whitespace-nowrap w-[120px] min-w-[120px] border-r border-slate-800">
                        TÜR
                      </th>
                      {gelirGiderReport.periods.map((period) => (
                        <th
                          key={period}
                          className="px-3.5 py-3 font-semibold whitespace-nowrap text-right min-w-[125px]"
                        >
                          <div>{formatMonthLabel(period)}</div>
                          <div className="text-[10px] font-mono font-normal text-slate-400">
                            {period}
                          </div>
                        </th>
                      ))}
                      <th className="px-4 py-3 font-semibold whitespace-nowrap text-right min-w-[140px] bg-slate-950 border-l border-slate-800">
                        {summaryAmountMode === 'kdvsiz'
                          ? "MATRAH (KDV'SİZ)"
                          : "TOPLAM (KDV'Lİ)"}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {gelirGiderReport.groups.map((grp) => {
                      const isCollapsed =
                        !ggSearch.trim() && collapsedCins1Groups.has(grp.cins1);
                      const periodColSpan = gelirGiderReport.periods.length + 1;

                      return (
                        <GelirGiderGroupRows
                          key={grp.cins1}
                          group={grp}
                          periods={gelirGiderReport.periods}
                          periodColSpan={periodColSpan}
                          isCollapsed={isCollapsed}
                          onToggle={() => toggleCins1Group(grp.cins1)}
                        />
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-900 text-white border-t-2 border-slate-950 font-semibold tabular-nums">
                      <td
                        rowSpan={3}
                        className="sticky left-0 z-10 bg-slate-900 px-4 py-3 align-middle w-[240px] min-w-[240px] max-w-[240px] border-r border-slate-800"
                      >
                        <div className="font-display font-bold text-xs tracking-wide uppercase">
                          GENEL TOPLAM
                        </div>
                        <div className="text-[11px] text-slate-400 font-normal mt-0.5">
                          {gelirGiderReport.groups.length} Cins 1 ·{' '}
                          {gelirGiderReport.totalMachineCount} Makina
                        </div>
                      </td>
                      <td className="sticky left-[240px] z-10 bg-slate-900 px-3 py-2 text-emerald-400 whitespace-nowrap w-[120px] min-w-[120px] border-r border-slate-800">
                        Toplam Gelir
                      </td>
                      {gelirGiderReport.periods.map((p) => {
                        const val = gelirGiderReport.grandTotals.incomeByPeriod[p] ?? 0;
                        return (
                          <td
                            key={p}
                            className="px-3.5 py-2 text-right font-mono text-emerald-300 whitespace-nowrap"
                          >
                            {val !== 0 ? formatNumber(val) : '—'}
                          </td>
                        );
                      })}
                      <td className="px-4 py-2 text-right font-mono font-bold text-emerald-300 bg-slate-950 border-l border-slate-800 whitespace-nowrap">
                        {formatNumber(gelirGiderReport.grandTotals.totalIncome)}
                      </td>
                    </tr>
                    <tr className="bg-slate-900 text-white font-semibold tabular-nums border-t border-slate-800">
                      <td className="sticky left-[240px] z-10 bg-slate-900 px-3 py-2 text-rose-400 whitespace-nowrap w-[120px] min-w-[120px] border-r border-slate-800">
                        Toplam Gider
                      </td>
                      {gelirGiderReport.periods.map((p) => {
                        const val =
                          gelirGiderReport.grandTotals.expenseByPeriod[p] ?? 0;
                        return (
                          <td
                            key={p}
                            className="px-3.5 py-2 text-right font-mono text-rose-300 whitespace-nowrap"
                          >
                            {val !== 0 ? formatNumber(val) : '—'}
                          </td>
                        );
                      })}
                      <td className="px-4 py-2 text-right font-mono font-bold text-rose-300 bg-slate-950 border-l border-slate-800 whitespace-nowrap">
                        {formatNumber(gelirGiderReport.grandTotals.totalExpense)}
                      </td>
                    </tr>
                    <tr className="bg-slate-950 text-white font-bold tabular-nums border-t border-slate-800">
                      <td className="sticky left-[240px] z-10 bg-slate-950 px-3 py-2.5 text-amber-300 whitespace-nowrap w-[120px] min-w-[120px] border-r border-slate-800">
                        Genel Net
                      </td>
                      {gelirGiderReport.periods.map((p) => {
                        const val = gelirGiderReport.grandTotals.netByPeriod[p] ?? 0;
                        return (
                          <td
                            key={p}
                            className={`px-3.5 py-2.5 text-right font-mono whitespace-nowrap ${
                              val > 0.005
                                ? 'text-emerald-300'
                                : val < -0.005
                                  ? 'text-rose-300'
                                  : 'text-slate-400'
                            }`}
                          >
                            {formatNumber(val)}
                          </td>
                        );
                      })}
                      <td
                        className={`px-4 py-2.5 text-right font-mono border-l border-slate-800 whitespace-nowrap ${
                          gelirGiderReport.grandTotals.totalNet > 0.005
                            ? 'text-emerald-300'
                            : gelirGiderReport.grandTotals.totalNet < -0.005
                              ? 'text-rose-300'
                              : 'text-slate-300'
                        }`}
                      >
                        {formatNumber(gelirGiderReport.grandTotals.totalNet)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Sub-Report 4 & 5: Gelir Gider Raporu Detay (KDV'li / KDV'siz Matrah) */}
      {isDetayReport && (
        <>
          {/* Filters */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
              <div className="md:col-span-3 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={ggdSearch}
                  onChange={(e) => setGgdSearch(e.target.value)}
                  placeholder="Makina, Cins 1 veya hesap adı ara..."
                  className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                />
              </div>

              <div className="md:col-span-2">
                <select
                  value={ggdCins1Filter}
                  onChange={(e) => setGgdCins1Filter(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                >
                  <option value="ALL">Cins 1: Tümü</option>
                  {gelirGiderDetayReport.cins1FilterList.map((c1) => (
                    <option key={c1} value={c1}>
                      {c1}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <select
                  value={ggdKindFilter}
                  onChange={(e) =>
                    setGgdKindFilter(e.target.value as 'ALL' | 'income' | 'expense')
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                >
                  <option value="ALL">Tür: Gelir + Gider</option>
                  <option value="income">Sadece Gelir</option>
                  <option value="expense">Sadece Gider</option>
                </select>
              </div>

              <div className="md:col-span-5 flex items-center gap-2">
                <span className="text-[11px] font-semibold text-slate-500 whitespace-nowrap shrink-0">
                  DÖNEM:
                </span>
                <input
                  type="month"
                  value={ggdPeriodFrom}
                  onChange={(e) => setGgdPeriodFrom(e.target.value)}
                  title="Başlangıç dönemi"
                  className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                />
                <span className="text-slate-400 text-xs">—</span>
                <input
                  type="month"
                  value={ggdPeriodTo}
                  onChange={(e) => setGgdPeriodTo(e.target.value)}
                  title="Bitiş dönemi"
                  className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 text-slate-700 font-medium cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={ggdOnlyWithActivity}
                    onChange={(e) => setGgdOnlyWithActivity(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 accent-amber-600 cursor-pointer"
                  />
                  <span>Sadece hareket gören makinalar</span>
                </label>

                {gelirGiderDetayReport.hasUnassignedEntries && (
                  <label className="inline-flex items-center gap-2 text-slate-700 font-medium cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={ggdIncludeUnassigned}
                      onChange={(e) => setGgdIncludeUnassigned(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 accent-amber-600 cursor-pointer"
                    />
                    <span>Makinasız işletme kayıtlarını dahil et</span>
                  </label>
                )}
              </div>

              <div className="flex items-center gap-3 text-slate-500">
                <span className="tabular-nums">
                  {gelirGiderDetayReport.groups.length} Cins 1 ·{' '}
                  {gelirGiderDetayReport.totalMachineCount} makina ·{' '}
                  {gelirGiderDetayReport.totalAccountRowCount} hesap kalemi ·{' '}
                  {gelirGiderDetayReport.periods.length} dönem
                </span>
                {(ggdSearch ||
                  ggdCins1Filter !== 'ALL' ||
                  ggdKindFilter !== 'ALL' ||
                  ggdPeriodFrom ||
                  ggdPeriodTo ||
                  !ggdOnlyWithActivity ||
                  !ggdIncludeUnassigned) && (
                  <button
                    type="button"
                    onClick={() => {
                      setGgdSearch('');
                      setGgdCins1Filter('ALL');
                      setGgdKindFilter('ALL');
                      setGgdPeriodFrom('');
                      setGgdPeriodTo('');
                      setGgdOnlyWithActivity(true);
                      setGgdIncludeUnassigned(true);
                    }}
                    className="text-amber-700 font-medium hover:underline cursor-pointer"
                  >
                    Filtreleri Temizle
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Matrix Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {gelirGiderDetayReport.groups.length === 0 ? (
              <div className="px-6 py-14 text-center space-y-3">
                <div className="text-sm font-semibold text-slate-800">
                  {journalEntries.length === 0
                    ? 'Henüz gelir veya gider hareketi bulunmuyor'
                    : 'Seçilen filtrelere uygun detaylı makina gelir-gider kaydı bulunamadı'}
                </div>
                <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                  {journalEntries.length === 0
                    ? 'Hareketler sayfasından iş makinası seçerek gelir (6xx) veya gider (7xx/6xx) fişleri girdiğinizde bu raporda Cins 1 ve makina altında hesap adı detaylarıyla dönem bazında listelenir.'
                    : 'Hareket görmeyen makinaları da görmek veya arama/dönem filtrelerini temizlemek için aşağıdaki seçenekleri kullanabilirsiniz.'}
                </p>
                <div className="flex items-center justify-center gap-2.5 pt-1">
                  {journalEntries.length === 0 && (
                    <button
                      type="button"
                      onClick={onNavigateToDataEntry}
                      className="px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      Hareketlere Git
                    </button>
                  )}
                  {ggdOnlyWithActivity && (
                    <button
                      type="button"
                      onClick={() => setGgdOnlyWithActivity(false)}
                      className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      Tüm Makinaları Göster
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-900 text-white border-b border-slate-800">
                      <th className="sticky left-0 z-20 bg-slate-900 px-4 py-3 font-semibold whitespace-nowrap w-[280px] min-w-[280px] max-w-[280px] border-r border-slate-800">
                        CİNS 1 · MAKİNA · HESAP ADI
                      </th>
                      <th className="sticky left-[280px] z-20 bg-slate-900 px-3 py-3 font-semibold whitespace-nowrap w-[125px] min-w-[125px] border-r border-slate-800">
                        TÜR
                      </th>
                      {gelirGiderDetayReport.periods.map((period) => (
                        <th
                          key={period}
                          className="px-3.5 py-3 font-semibold whitespace-nowrap text-right min-w-[125px]"
                        >
                          <div>{formatMonthLabel(period)}</div>
                          <div className="text-[10px] font-mono font-normal text-slate-400">
                            {period}
                          </div>
                        </th>
                      ))}
                      <th className="px-4 py-3 font-semibold whitespace-nowrap text-right min-w-[140px] bg-slate-950 border-l border-slate-800">
                        {detayAmountMode === 'kdvsiz'
                          ? "MATRAH (KDV'SİZ)"
                          : detayAmountMode === 'kdv'
                            ? 'TOPLAM (KDV)'
                            : "TOPLAM (KDV'Lİ)"}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {gelirGiderDetayReport.groups.map((grp) => {
                      const isCinsCollapsed =
                        !ggdSearch.trim() && collapsedDetayCins1.has(grp.cins1);
                      const periodColSpan = gelirGiderDetayReport.periods.length + 1;

                      return (
                        <GelirGiderDetayGroupRows
                          key={grp.cins1}
                          group={grp}
                          periods={gelirGiderDetayReport.periods}
                          periodColSpan={periodColSpan}
                          isCollapsed={isCinsCollapsed}
                          isSearching={Boolean(ggdSearch.trim())}
                          collapsedMachines={collapsedDetayMachines}
                          onToggleCins1={() => toggleDetayCins1(grp.cins1)}
                          onToggleMachine={toggleDetayMachine}
                        />
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-900 text-white border-t-2 border-slate-950 font-semibold tabular-nums">
                      <td
                        rowSpan={3}
                        className="sticky left-0 z-10 bg-slate-900 px-4 py-3 align-middle w-[280px] min-w-[280px] max-w-[280px] border-r border-slate-800"
                      >
                        <div className="font-display font-bold text-xs tracking-wide uppercase">
                          GENEL TOPLAM
                        </div>
                        <div className="text-[11px] text-slate-400 font-normal mt-0.5">
                          {gelirGiderDetayReport.groups.length} Cins 1 ·{' '}
                          {gelirGiderDetayReport.totalMachineCount} Makina ·{' '}
                          {gelirGiderDetayReport.totalAccountRowCount} Hesap
                        </div>
                      </td>
                      <td className="sticky left-[280px] z-10 bg-slate-900 px-3 py-2 text-emerald-400 whitespace-nowrap w-[125px] min-w-[125px] border-r border-slate-800">
                        Toplam Gelir
                      </td>
                      {gelirGiderDetayReport.periods.map((p) => {
                        const val =
                          gelirGiderDetayReport.grandTotals.incomeByPeriod[p] ?? 0;
                        return (
                          <td
                            key={p}
                            className="px-3.5 py-2 text-right font-mono text-emerald-300 whitespace-nowrap"
                          >
                            {val !== 0 ? formatNumber(val) : '—'}
                          </td>
                        );
                      })}
                      <td className="px-4 py-2 text-right font-mono font-bold text-emerald-300 bg-slate-950 border-l border-slate-800 whitespace-nowrap">
                        {formatNumber(gelirGiderDetayReport.grandTotals.totalIncome)}
                      </td>
                    </tr>
                    <tr className="bg-slate-900 text-white font-semibold tabular-nums border-t border-slate-800">
                      <td className="sticky left-[280px] z-10 bg-slate-900 px-3 py-2 text-rose-400 whitespace-nowrap w-[125px] min-w-[125px] border-r border-slate-800">
                        Toplam Gider
                      </td>
                      {gelirGiderDetayReport.periods.map((p) => {
                        const val =
                          gelirGiderDetayReport.grandTotals.expenseByPeriod[p] ?? 0;
                        return (
                          <td
                            key={p}
                            className="px-3.5 py-2 text-right font-mono text-rose-300 whitespace-nowrap"
                          >
                            {val !== 0 ? formatNumber(val) : '—'}
                          </td>
                        );
                      })}
                      <td className="px-4 py-2 text-right font-mono font-bold text-rose-300 bg-slate-950 border-l border-slate-800 whitespace-nowrap">
                        {formatNumber(gelirGiderDetayReport.grandTotals.totalExpense)}
                      </td>
                    </tr>
                    <tr className="bg-slate-950 text-white font-bold tabular-nums border-t border-slate-800">
                      <td className="sticky left-[280px] z-10 bg-slate-950 px-3 py-2.5 text-amber-300 whitespace-nowrap w-[125px] min-w-[125px] border-r border-slate-800">
                        Genel Net
                      </td>
                      {gelirGiderDetayReport.periods.map((p) => {
                        const val =
                          gelirGiderDetayReport.grandTotals.netByPeriod[p] ?? 0;
                        return (
                          <td
                            key={p}
                            className={`px-3.5 py-2.5 text-right font-mono whitespace-nowrap ${
                              val > 0.005
                                ? 'text-emerald-300'
                                : val < -0.005
                                  ? 'text-rose-300'
                                  : 'text-slate-400'
                            }`}
                          >
                            {formatNumber(val)}
                          </td>
                        );
                      })}
                      <td
                        className={`px-4 py-2.5 text-right font-mono border-l border-slate-800 whitespace-nowrap ${
                          gelirGiderDetayReport.grandTotals.totalNet > 0.005
                            ? 'text-emerald-300'
                            : gelirGiderDetayReport.grandTotals.totalNet < -0.005
                              ? 'text-rose-300'
                              : 'text-slate-300'
                        }`}
                      >
                        {formatNumber(gelirGiderDetayReport.grandTotals.totalNet)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Sub-Report: Ortak Makina (Hisse Oranı %100 Olmayanlar) */}
      {effectiveReport === 'ortak_makina' && (
        <>
          {/* Filters */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
              <div className="md:col-span-3 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={omSearch}
                  onChange={(e) => setOmSearch(e.target.value)}
                  placeholder="Makina, Cins 1, ortak veya not ara..."
                  className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                />
              </div>

              <div className="md:col-span-2">
                <select
                  value={omCins1Filter}
                  onChange={(e) => setOmCins1Filter(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                >
                  <option value="ALL">Cins 1: Tümü</option>
                  {ortakMakinaReport.cins1FilterList.map((c1) => (
                    <option key={c1} value={c1}>
                      {c1}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <select
                  value={omShareFilter}
                  onChange={(e) =>
                    setOmShareFilter(
                      e.target.value as 'ALL' | 'PARTNER' | 'PASSIVE',
                    )
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                >
                  <option value="ALL">Hisse: Tümü (%100 Hariç)</option>
                  <option value="PARTNER">Ortaklı (%1 – %99)</option>
                  <option value="PASSIVE">Pasif (%0)</option>
                </select>
              </div>

              <div className="md:col-span-5 flex items-center gap-2">
                <span className="text-[11px] font-semibold text-slate-500 whitespace-nowrap shrink-0">
                  DÖNEM:
                </span>
                <input
                  type="month"
                  value={omPeriodFrom}
                  onChange={(e) => setOmPeriodFrom(e.target.value)}
                  title="Başlangıç dönemi"
                  className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                />
                <span className="text-slate-400 text-xs">—</span>
                <input
                  type="month"
                  value={omPeriodTo}
                  onChange={(e) => setOmPeriodTo(e.target.value)}
                  title="Bitiş dönemi"
                  className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 text-slate-700 font-medium cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={omOnlyWithActivity}
                    onChange={(e) => setOmOnlyWithActivity(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 accent-amber-600 cursor-pointer"
                  />
                  <span>Sadece hareket gören makinalar</span>
                </label>
              </div>

              <div className="flex items-center gap-3 text-slate-500">
                <span className="tabular-nums">
                  {ortakMakinaReport.groups.length} Cins 1 ·{' '}
                  {ortakMakinaReport.totalMachineCount} /{' '}
                  {ortakMakinaReport.eligibleTotalCount} ortak makina ·{' '}
                  {ortakMakinaReport.activePeriodCount} dönem
                </span>
                {(omSearch ||
                  omCins1Filter !== 'ALL' ||
                  omShareFilter !== 'ALL' ||
                  omPeriodFrom ||
                  omPeriodTo ||
                  !omOnlyWithActivity) && (
                  <button
                    type="button"
                    onClick={() => {
                      setOmSearch('');
                      setOmCins1Filter('ALL');
                      setOmShareFilter('ALL');
                      setOmPeriodFrom('');
                      setOmPeriodTo('');
                      setOmOnlyWithActivity(true);
                    }}
                    className="text-amber-700 font-medium hover:underline cursor-pointer"
                  >
                    Filtreleri Temizle
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {ortakMakinaReport.groups.length === 0 ? (
              <div className="px-6 py-14 text-center space-y-3">
                <div className="text-sm font-semibold text-slate-800">
                  {ortakMakinaReport.eligibleTotalCount === 0
                    ? 'Hisse oranı %100 olmayan makina kaydı bulunmuyor'
                    : 'Seçilen dönem veya filtrelere uygun ortak makina hareketi bulunamadı'}
                </div>
                <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                  {ortakMakinaReport.eligibleTotalCount === 0
                    ? 'İş Makinaları sayfasında hisse oranı %100’den farklı olan makinalar tanımlandığında bu raporda gelir ve giderleri Matrah, KDV ve Toplam olarak listelenir.'
                    : 'Hareket görmeyen ortak makinaları da listelemek veya dönem/arama filtrelerini temizlemek için aşağıdaki seçenekleri kullanabilirsiniz.'}
                </p>
                <div className="flex items-center justify-center gap-2.5 pt-1">
                  {journalEntries.length === 0 && (
                    <button
                      type="button"
                      onClick={onNavigateToDataEntry}
                      className="px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      Hareketlere Git
                    </button>
                  )}
                  {omOnlyWithActivity && ortakMakinaReport.eligibleTotalCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setOmOnlyWithActivity(false)}
                      className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      Tüm Ortak Makinaları Göster
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-900 text-white border-b border-slate-800">
                      <th className="sticky left-0 z-20 bg-slate-900 px-4 py-3 font-semibold whitespace-nowrap w-[280px] min-w-[280px] max-w-[280px] border-r border-slate-800">
                        CİNS 1 · MAKİNA
                      </th>
                      <th className="sticky left-[280px] z-20 bg-slate-900 px-3 py-3 font-semibold whitespace-nowrap text-right w-[85px] min-w-[85px] border-r border-slate-800">
                        HİSSE
                      </th>
                      <th className="sticky left-[365px] z-20 bg-slate-900 px-3 py-3 font-semibold whitespace-nowrap w-[130px] min-w-[130px] border-r border-slate-800">
                        TÜR
                      </th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap text-right min-w-[140px]">
                        MATRAH
                      </th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap text-right min-w-[130px]">
                        KDV
                      </th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap text-right min-w-[150px] bg-slate-950 border-l border-slate-800">
                        TOPLAM
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {ortakMakinaReport.groups.map((grp) => {
                      const isCollapsed =
                        !omSearch.trim() && collapsedOmCins1.has(grp.cins1);
                      return (
                        <OrtakMakinaGroupRows
                          key={grp.cins1}
                          group={grp}
                          isCollapsed={isCollapsed}
                          onToggle={() => toggleOmCins1Group(grp.cins1)}
                        />
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-900 text-white border-t-2 border-slate-950 font-semibold tabular-nums">
                      <td
                        rowSpan={3}
                        className="sticky left-0 z-10 bg-slate-900 px-4 py-3 align-middle w-[280px] min-w-[280px] max-w-[280px] border-r border-slate-800"
                      >
                        <div className="font-display font-bold text-xs tracking-wide uppercase">
                          GENEL TOPLAM
                        </div>
                        <div className="text-[11px] text-slate-400 font-normal mt-0.5">
                          {ortakMakinaReport.groups.length} Cins 1 ·{' '}
                          {ortakMakinaReport.totalMachineCount} Ortak Makina
                        </div>
                      </td>
                      <td
                        rowSpan={3}
                        className="sticky left-[280px] z-10 bg-slate-900 px-3 py-3 align-middle text-right font-mono text-[11px] text-slate-400 w-[85px] min-w-[85px] border-r border-slate-800"
                      >
                        %100 Hariç
                      </td>
                      <td className="sticky left-[365px] z-10 bg-slate-900 px-3 py-2 text-emerald-400 whitespace-nowrap w-[130px] min-w-[130px] border-r border-slate-800">
                        Toplam Gelir
                      </td>
                      <td className="px-4 py-2 text-right font-mono text-emerald-300 whitespace-nowrap">
                        {formatNumber(ortakMakinaReport.grandTotals.incomeBase)}
                      </td>
                      <td className="px-4 py-2 text-right font-mono text-emerald-300 whitespace-nowrap">
                        {formatNumber(ortakMakinaReport.grandTotals.incomeVat)}
                      </td>
                      <td className="px-4 py-2 text-right font-mono font-bold text-emerald-300 bg-slate-950 border-l border-slate-800 whitespace-nowrap">
                        {formatNumber(ortakMakinaReport.grandTotals.incomeTotal)}
                      </td>
                    </tr>
                    <tr className="bg-slate-900 text-white font-semibold tabular-nums border-t border-slate-800">
                      <td className="sticky left-[365px] z-10 bg-slate-900 px-3 py-2 text-rose-400 whitespace-nowrap w-[130px] min-w-[130px] border-r border-slate-800">
                        Toplam Gider
                      </td>
                      <td className="px-4 py-2 text-right font-mono text-rose-300 whitespace-nowrap">
                        {formatNumber(ortakMakinaReport.grandTotals.expenseBase)}
                      </td>
                      <td className="px-4 py-2 text-right font-mono text-rose-300 whitespace-nowrap">
                        {formatNumber(ortakMakinaReport.grandTotals.expenseVat)}
                      </td>
                      <td className="px-4 py-2 text-right font-mono font-bold text-rose-300 bg-slate-950 border-l border-slate-800 whitespace-nowrap">
                        {formatNumber(ortakMakinaReport.grandTotals.expenseTotal)}
                      </td>
                    </tr>
                    <tr className="bg-slate-950 text-white font-bold tabular-nums border-t border-slate-800">
                      <td className="sticky left-[365px] z-10 bg-slate-950 px-3 py-2.5 text-amber-300 whitespace-nowrap w-[130px] min-w-[130px] border-r border-slate-800">
                        Genel Ara Toplam
                      </td>
                      {[
                        ortakMakinaReport.grandTotals.netBase,
                        ortakMakinaReport.grandTotals.netVat,
                        ortakMakinaReport.grandTotals.netTotal,
                      ].map((val, idx) => (
                        <td
                          key={idx}
                          className={`px-4 py-2.5 text-right font-mono whitespace-nowrap ${
                            idx === 2 ? 'bg-slate-950 border-l border-slate-800' : ''
                          } ${
                            val > 0.005
                              ? 'text-emerald-300'
                              : val < -0.005
                                ? 'text-rose-300'
                                : 'text-slate-300'
                          }`}
                        >
                          {formatNumber(val)}
                        </td>
                      ))}
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Sub-Report 7: Vadeli BA Raporu (Grup Kodu 05) */}
      {effectiveReport === 'vadeli_ba' && (
        <>
          {/* Filters */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
              <div className="md:col-span-3 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={vbaSearch}
                  onChange={(e) => setVbaSearch(e.target.value)}
                  placeholder="Hesap adı, kod veya kısa kod ara..."
                  className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                />
              </div>

              <div className="md:col-span-2">
                <select
                  value={vbaShortCodeFilter}
                  onChange={(e) => setVbaShortCodeFilter(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                >
                  <option value="ALL">Kısa Kodu: Tümü</option>
                  {vadeliBaReport.shortCodeFilterList.map((sc) => (
                    <option key={sc} value={sc}>
                      {sc}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <select
                  value={vbaDirectionFilter}
                  onChange={(e) =>
                    setVbaDirectionFilter(e.target.value as 'ALL' | 'B' | 'A')
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                >
                  <option value="ALL">Yön: Borç + Alacak</option>
                  <option value="B">Sadece Borç (B)</option>
                  <option value="A">Sadece Alacak (A)</option>
                </select>
              </div>

              <div className="md:col-span-5 flex items-center gap-2">
                <span className="text-[11px] font-semibold text-slate-500 whitespace-nowrap shrink-0">
                  VADE:
                </span>
                <input
                  type="date"
                  value={vbaDateFrom}
                  onChange={(e) => setVbaDateFrom(e.target.value)}
                  title="Başlangıç vade tarihi"
                  className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                />
                <span className="text-slate-400 text-xs">—</span>
                <input
                  type="date"
                  value={vbaDateTo}
                  onChange={(e) => setVbaDateTo(e.target.value)}
                  title="Bitiş vade tarihi"
                  className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 text-slate-700 font-medium cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={vbaHideZero}
                    onChange={(e) => setVbaHideZero(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 accent-amber-600 cursor-pointer"
                  />
                  <span>Bakiyesi 0 olanları gizle</span>
                </label>

                {vadeliBaReport.hasNoDueDateEntries && (
                  <label className="inline-flex items-center gap-2 text-slate-700 font-medium cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={vbaIncludeNoDueDate}
                      onChange={(e) => setVbaIncludeNoDueDate(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 accent-amber-600 cursor-pointer"
                    />
                    <span>Vade tarihi boş olanları dahil et</span>
                  </label>
                )}
              </div>

              <div className="flex items-center gap-3 text-slate-500">
                <span className="tabular-nums">
                  Grup 05 · {vadeliBaReport.periods.length} dönem ·{' '}
                  {vadeliBaReport.totalDateCount} vade tarihi ·{' '}
                  {vadeliBaReport.totalAccountRowCount} hesap ·{' '}
                  {vadeliBaReport.shortCodeColumns.length} kısa kod
                </span>
                {(vbaSearch ||
                  vbaShortCodeFilter !== 'ALL' ||
                  vbaDirectionFilter !== 'ALL' ||
                  vbaDateFrom ||
                  vbaDateTo ||
                  vbaHideZero ||
                  !vbaIncludeNoDueDate) && (
                  <button
                    type="button"
                    onClick={() => {
                      setVbaSearch('');
                      setVbaShortCodeFilter('ALL');
                      setVbaDirectionFilter('ALL');
                      setVbaDateFrom('');
                      setVbaDateTo('');
                      setVbaHideZero(false);
                      setVbaIncludeNoDueDate(true);
                    }}
                    className="text-amber-700 font-medium hover:underline cursor-pointer"
                  >
                    Filtreleri Temizle
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Matrix Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {vadeliBaReport.periods.length === 0 ? (
              <div className="px-6 py-14 text-center space-y-3">
                <div className="text-sm font-semibold text-slate-800">
                  {vadeliBaReport.totalMatchingEntries === 0
                    ? 'Grup kodu 05 olan hesaplarda henüz hareket bulunmuyor'
                    : 'Seçilen filtrelere uygun vadeli BA kaydı bulunamadı'}
                </div>
                <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                  {vadeliBaReport.totalMatchingEntries === 0
                    ? 'Hareketler sayfasından hesap planında grup kodu 05 olan hesaplar (ör. 101 Çek-Senet, 300 Krediler, 301 Kredi Kartı) için vade tarihi girerek kayıt eklediğinizde bu raporda vade yıl-ayı ve vade tarihi bazında listelenir.'
                    : 'Arama, kısa kod veya vade tarihi filtrelerini temizleyerek kayıtları görüntüleyebilirsiniz.'}
                </p>
                {vadeliBaReport.totalMatchingEntries === 0 && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={onNavigateToDataEntry}
                      className="px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      Hareketlere Git
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-900 text-white border-b border-slate-800">
                      <th className="sticky left-0 z-20 bg-slate-900 px-4 py-3 font-semibold whitespace-nowrap w-[300px] min-w-[300px] max-w-[300px] border-r border-slate-800">
                        VADE DÖNEMİ · VADE TARİHİ · HESAP ADI
                      </th>
                      {vadeliBaReport.shortCodeColumns.map((sc) => (
                        <th
                          key={sc}
                          className="px-3.5 py-3 font-semibold whitespace-nowrap text-right min-w-[145px]"
                        >
                          {sc}
                        </th>
                      ))}
                      <th className="px-4 py-3 font-semibold whitespace-nowrap text-right min-w-[155px] bg-slate-950 border-l border-slate-800">
                        TOPLAM (B/A)
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {vadeliBaReport.periods.map((periodGrp) => {
                      const isPeriodCollapsed =
                        !vbaSearch.trim() &&
                        collapsedVbaPeriods.has(periodGrp.periodKey);
                      return (
                        <VadeliBaPeriodRows
                          key={periodGrp.periodKey}
                          periodGroup={periodGrp}
                          shortCodeColumns={vadeliBaReport.shortCodeColumns}
                          isCollapsed={isPeriodCollapsed}
                          isSearching={Boolean(vbaSearch.trim())}
                          collapsedDates={collapsedVbaDates}
                          onTogglePeriod={() => toggleVbaPeriod(periodGrp.periodKey)}
                          onToggleDate={toggleVbaDate}
                        />
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-900 text-white border-t-2 border-slate-950 font-bold tabular-nums">
                      <td className="sticky left-0 z-10 bg-slate-900 px-4 py-3 w-[300px] min-w-[300px] max-w-[300px] border-r border-slate-800">
                        <div className="font-display font-bold text-xs tracking-wide uppercase">
                          GENEL TOPLAM (GRUP 05)
                        </div>
                        <div className="text-[11px] text-slate-400 font-normal mt-0.5">
                          {vadeliBaReport.periods.length} Dönem ·{' '}
                          {vadeliBaReport.totalDateCount} Vade Tarihi ·{' '}
                          {vadeliBaReport.totalAccountRowCount} Hesap
                        </div>
                      </td>
                      {vadeliBaReport.shortCodeColumns.map((sc) => {
                        const val = vadeliBaReport.grandTotals.byShortCode[sc] ?? 0;
                        const bal = getBalanceLabel(val);
                        const colorCls =
                          bal.direction === 'B'
                            ? 'text-emerald-300'
                            : bal.direction === 'A'
                              ? 'text-rose-300'
                              : 'text-slate-400';
                        return (
                          <td
                            key={sc}
                            className={`px-3.5 py-3 text-right font-mono whitespace-nowrap ${colorCls}`}
                          >
                            {Math.abs(val) >= 0.005 ? bal.formatted : '0,00'}
                          </td>
                        );
                      })}
                      {(() => {
                        const totalVal = vadeliBaReport.grandTotals.total;
                        const bal = getBalanceLabel(totalVal);
                        const colorCls =
                          bal.direction === 'B'
                            ? 'text-emerald-300'
                            : bal.direction === 'A'
                              ? 'text-rose-300'
                              : 'text-slate-300';
                        return (
                          <td
                            className={`px-4 py-3 text-right font-mono bg-slate-950 border-l border-slate-800 whitespace-nowrap ${colorCls}`}
                          >
                            {bal.formatted}
                          </td>
                        );
                      })()}
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Sub-Report 8: Nakit Akışı Raporu (Grup Kodu 05 · Satır: Hesap Adı x Sütun: Vade Yıl-Ay) */}
      {effectiveReport === 'nakit_akisi' && (
        <>
          {/* Filters */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
              <div className="md:col-span-3 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={naSearch}
                  onChange={(e) => setNaSearch(e.target.value)}
                  placeholder="Hesap adı, kod veya kısa kod ara..."
                  className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                />
              </div>

              <div className="md:col-span-2">
                <select
                  value={naShortCodeFilter}
                  onChange={(e) => setNaShortCodeFilter(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                >
                  <option value="ALL">Kısa Kodu: Tümü</option>
                  {nakitAkisiReport.shortCodeFilterList.map((sc) => (
                    <option key={sc} value={sc}>
                      {sc}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <select
                  value={naDirectionFilter}
                  onChange={(e) =>
                    setNaDirectionFilter(e.target.value as 'ALL' | 'B' | 'A')
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                >
                  <option value="ALL">Yön: Borç + Alacak</option>
                  <option value="B">Sadece Borç (B)</option>
                  <option value="A">Sadece Alacak (A)</option>
                </select>
              </div>

              <div className="md:col-span-5 flex items-center gap-2">
                <span className="text-[11px] font-semibold text-slate-500 whitespace-nowrap shrink-0">
                  VADE:
                </span>
                <input
                  type="date"
                  value={naDateFrom}
                  onChange={(e) => setNaDateFrom(e.target.value)}
                  title="Başlangıç vade tarihi"
                  className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                />
                <span className="text-slate-400 text-xs">—</span>
                <input
                  type="date"
                  value={naDateTo}
                  onChange={(e) => setNaDateTo(e.target.value)}
                  title="Bitiş vade tarihi"
                  className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 text-slate-700 font-medium cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={naHideZero}
                    onChange={(e) => setNaHideZero(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 accent-amber-600 cursor-pointer"
                  />
                  <span>Bakiyesi 0 olanları gizle</span>
                </label>

                {nakitAkisiReport.hasNoDueDateEntries && (
                  <label className="inline-flex items-center gap-2 text-slate-700 font-medium cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={naIncludeNoDueDate}
                      onChange={(e) => setNaIncludeNoDueDate(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 accent-amber-600 cursor-pointer"
                    />
                    <span>Vade tarihi boş olanları dahil et</span>
                  </label>
                )}
              </div>

              <div className="flex items-center gap-3 text-slate-500">
                <span className="tabular-nums">
                  Grup 05 · {nakitAkisiReport.rows.length} hesap ·{' '}
                  {nakitAkisiReport.periods.length} vade dönemi
                </span>
                {(naSearch ||
                  naShortCodeFilter !== 'ALL' ||
                  naDirectionFilter !== 'ALL' ||
                  naDateFrom ||
                  naDateTo ||
                  naHideZero ||
                  !naIncludeNoDueDate) && (
                  <button
                    type="button"
                    onClick={() => {
                      setNaSearch('');
                      setNaShortCodeFilter('ALL');
                      setNaDirectionFilter('ALL');
                      setNaDateFrom('');
                      setNaDateTo('');
                      setNaHideZero(false);
                      setNaIncludeNoDueDate(true);
                    }}
                    className="text-amber-700 font-medium hover:underline cursor-pointer"
                  >
                    Filtreleri Temizle
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Matrix Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {nakitAkisiReport.rows.length === 0 ? (
              <div className="px-6 py-14 text-center space-y-3">
                <div className="text-sm font-semibold text-slate-800">
                  {nakitAkisiReport.totalMatchingEntries === 0
                    ? 'Grup kodu 05 olan hesaplarda henüz hareket bulunmuyor'
                    : 'Seçilen filtrelere uygun nakit akışı kaydı bulunamadı'}
                </div>
                <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                  {nakitAkisiReport.totalMatchingEntries === 0
                    ? 'Hareketler sayfasından hesap planında grup kodu 05 olan hesaplar (ör. 101 Çek-Senet, 300 Krediler, 301 Kredi Kartı) için vade tarihi girerek kayıt eklediğinizde bu raporda hesap adı satırları ve vade yıl-ay sütunlarıyla listelenir.'
                    : 'Arama, kısa kod veya vade tarihi filtrelerini temizleyerek kayıtları görüntüleyebilirsiniz.'}
                </p>
                {nakitAkisiReport.totalMatchingEntries === 0 && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={onNavigateToDataEntry}
                      className="px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      Hareketlere Git
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-900 text-white border-b border-slate-800">
                      <th className="sticky left-0 z-20 bg-slate-900 px-4 py-3 font-semibold whitespace-nowrap w-[300px] min-w-[300px] max-w-[300px] border-r border-slate-800">
                        HESAP ADI
                      </th>
                      {nakitAkisiReport.periods.map((periodKey) => (
                        <th
                          key={periodKey}
                          className="px-3.5 py-3 font-semibold whitespace-nowrap text-right min-w-[140px]"
                        >
                          {periodKey === NO_DUE_DATE_KEY ? (
                            <div>Vadesiz</div>
                          ) : (
                            <>
                              <div>{formatMonthLabel(periodKey)}</div>
                              <div className="text-[10px] font-mono font-normal text-slate-400">
                                {periodKey}
                              </div>
                            </>
                          )}
                        </th>
                      ))}
                      <th className="px-4 py-3 font-semibold whitespace-nowrap text-right min-w-[155px] bg-slate-950 border-l border-slate-800">
                        TOPLAM (B/A)
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {nakitAkisiReport.rows.map((acc) => (
                      <tr
                        key={acc.accountCode}
                        className="bg-white hover:bg-slate-50/90 transition-colors"
                      >
                        <td className="sticky left-0 z-10 bg-white px-4 py-2.5 w-[300px] min-w-[300px] max-w-[300px] border-r border-slate-200">
                          <div
                            className="font-semibold text-slate-900 truncate"
                            title={`${acc.accountCode} · ${acc.accountName}`}
                          >
                            {acc.accountName}
                          </div>
                          <div className="text-[11px] font-mono text-slate-400 truncate">
                            {acc.accountCode} · {acc.shortCode}
                          </div>
                        </td>
                        {nakitAkisiReport.periods.map((pk) => (
                          <VadeliBaBalanceCell
                            key={pk}
                            value={acc.byPeriod[pk] ?? 0}
                          />
                        ))}
                        <VadeliBaBalanceCell
                          value={acc.total}
                          isTotal
                          highlightBg="bg-slate-50"
                        />
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-900 text-white border-t-2 border-slate-950 font-bold tabular-nums">
                      <td className="sticky left-0 z-10 bg-slate-900 px-4 py-3 w-[300px] min-w-[300px] max-w-[300px] border-r border-slate-800">
                        <div className="font-display font-bold text-xs tracking-wide uppercase">
                          GENEL TOPLAM (GRUP 05)
                        </div>
                        <div className="text-[11px] text-slate-400 font-normal mt-0.5">
                          {nakitAkisiReport.rows.length} Hesap ·{' '}
                          {nakitAkisiReport.periods.length} Vade Dönemi
                        </div>
                      </td>
                      {nakitAkisiReport.periods.map((pk) => {
                        const val = nakitAkisiReport.grandTotals.byPeriod[pk] ?? 0;
                        const bal = getBalanceLabel(val);
                        const colorCls =
                          bal.direction === 'B'
                            ? 'text-emerald-300'
                            : bal.direction === 'A'
                              ? 'text-rose-300'
                              : 'text-slate-400';
                        return (
                          <td
                            key={pk}
                            className={`px-3.5 py-3 text-right font-mono whitespace-nowrap ${colorCls}`}
                          >
                            {Math.abs(val) >= 0.005 ? bal.formatted : '0,00'}
                          </td>
                        );
                      })}
                      {(() => {
                        const totalVal = nakitAkisiReport.grandTotals.total;
                        const bal = getBalanceLabel(totalVal);
                        const colorCls =
                          bal.direction === 'B'
                            ? 'text-emerald-300'
                            : bal.direction === 'A'
                              ? 'text-rose-300'
                              : 'text-slate-300';
                        return (
                          <td
                            className={`px-4 py-3 text-right font-mono bg-slate-950 border-l border-slate-800 whitespace-nowrap ${colorCls}`}
                          >
                            {bal.formatted}
                          </td>
                        );
                      })()}
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      <ReportPdfPreviewModal
        doc={pdfPreviewDoc}
        onClose={() => setPdfPreviewDoc(null)}
        onDownload={(doc) => {
          triggerBrowserDownload(doc.pdfBlob, doc.filename);
          onToast?.(`${doc.filename} indirildi.`);
        }}
      />
    </div>
  );
}

interface FragmentSectionProps {
  section: ApSectionGroup;
  apCollapsed: boolean;
  apBal: { direction: 'B' | 'A' | 'S'; textColor: string; formatted: string };
  isSearching: boolean;
  expandedShortGroups: Set<string>;
  onToggleAp: () => void;
  onToggleShortGroup: (key: string) => void;
  onOpenAccountLedger?: (acc: { code: string; name: string }) => void;
}

function FragmentSection({
  section,
  apCollapsed,
  apBal,
  isSearching,
  expandedShortGroups,
  onToggleAp,
  onToggleShortGroup,
  onOpenAccountLedger,
}: FragmentSectionProps) {
  return (
    <>
      <tr
        onClick={onToggleAp}
        className="bg-slate-100/90 hover:bg-slate-200/70 transition-colors cursor-pointer select-none"
      >
        <td className="px-4 py-2.5">
          <div className="flex items-center gap-2">
            {apCollapsed ? (
              <ChevronRight className="w-4 h-4 text-slate-600 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-600 shrink-0" />
            )}
            <span className="font-display font-bold text-sm text-slate-900">
              {section.apType}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              · {section.shortGroups.length} kısa kod · {section.accountCount}{' '}
              hesap
            </span>
          </div>
        </td>
        <td className="px-4 py-2.5 text-right font-mono font-bold text-emerald-700 tabular-nums whitespace-nowrap">
          {formatNumber(section.debit)}
        </td>
        <td className="px-4 py-2.5 text-right font-mono font-bold text-rose-700 tabular-nums whitespace-nowrap">
          {formatNumber(section.credit)}
        </td>
        <td
          className={`px-4 py-2.5 text-right font-mono font-bold tabular-nums whitespace-nowrap ${apBal.textColor}`}
        >
          {apBal.formatted}
        </td>
      </tr>

      {!apCollapsed &&
        section.shortGroups.map((grp) => {
          const groupKey = `${section.apType}::${grp.shortCode}`;
          const isExpanded = isSearching || expandedShortGroups.has(groupKey);
          const grpBal = getBalanceLabel(grp.balance);

          return (
            <ShortCodeRows
              key={groupKey}
              group={grp}
              isExpanded={isExpanded}
              grpBal={grpBal}
              onToggle={() => onToggleShortGroup(groupKey)}
              onOpenAccountLedger={onOpenAccountLedger}
            />
          );
        })}
    </>
  );
}

interface ShortCodeRowsProps {
  group: ShortCodeGroup;
  isExpanded: boolean;
  grpBal: { direction: 'B' | 'A' | 'S'; textColor: string; formatted: string };
  onToggle: () => void;
  onOpenAccountLedger?: (acc: { code: string; name: string }) => void;
}

function ShortCodeRows({
  group,
  isExpanded,
  grpBal,
  onToggle,
  onOpenAccountLedger,
}: ShortCodeRowsProps) {
  return (
    <>
      <tr
        onClick={onToggle}
        className="bg-white hover:bg-amber-50/50 transition-colors cursor-pointer select-none"
      >
        <td className="pl-9 pr-4 py-2.5">
          <div className="flex items-center gap-2">
            {isExpanded ? (
              <ChevronDown className="w-3.5 h-3.5 text-amber-700 shrink-0" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            )}
            <span className="font-semibold text-slate-900">
              {group.shortCode}
            </span>
            <span className="text-[11px] text-slate-400 tabular-nums">
              · {group.accounts.length} hesap
            </span>
          </div>
        </td>
        <td className="px-4 py-2.5 text-right font-mono font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
          {group.debit > 0 ? formatNumber(group.debit) : '0,00'}
        </td>
        <td className="px-4 py-2.5 text-right font-mono font-semibold text-rose-700 tabular-nums whitespace-nowrap">
          {group.credit > 0 ? formatNumber(group.credit) : '0,00'}
        </td>
        <td
          className={`px-4 py-2.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${grpBal.textColor}`}
        >
          {grpBal.formatted}
        </td>
      </tr>

      {isExpanded &&
        group.accounts.map((acc) => {
          const accBal = getBalanceLabel(acc.balance);
          return (
            <tr
              key={`${group.apType}::${group.shortCode}::${acc.code}`}
              onDoubleClick={() => onOpenAccountLedger?.(acc)}
              title="Cari Hareketler raporunu açmak için çift tıklayın"
              className="bg-slate-50/60 hover:bg-amber-50/60 transition-colors cursor-pointer select-none"
            >
              <td className="pl-16 pr-4 py-2">
                <div className="flex items-center min-w-0">
                  <span className="font-medium text-slate-700 hover:text-amber-700 truncate">
                    {acc.name}
                  </span>
                </div>
              </td>
              <td className="px-4 py-2 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                {acc.debit > 0 ? formatNumber(acc.debit) : '—'}
              </td>
              <td className="px-4 py-2 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                {acc.credit > 0 ? formatNumber(acc.credit) : '—'}
              </td>
              <td
                className={`px-4 py-2 text-right font-mono font-medium tabular-nums whitespace-nowrap ${accBal.textColor}`}
              >
                {accBal.formatted}
              </td>
            </tr>
          );
        })}
    </>
  );
}

interface GelirGiderGroupRowsProps {
  group: GelirGiderCins1Group;
  periods: string[];
  periodColSpan: number;
  isCollapsed: boolean;
  onToggle: () => void;
}

function GelirGiderGroupRows({
  group,
  periods,
  periodColSpan,
  isCollapsed,
  onToggle,
}: GelirGiderGroupRowsProps) {
  return (
    <>
      {/* Cins 1 Group Header */}
      <tr
        onClick={onToggle}
        className="bg-slate-100 hover:bg-slate-200/70 transition-colors cursor-pointer select-none border-t-2 border-slate-300"
      >
        <td
          colSpan={2}
          className="sticky left-0 z-10 bg-slate-100 px-4 py-2.5 border-r border-slate-200"
        >
          <div className="flex items-center gap-2">
            {isCollapsed ? (
              <ChevronRight className="w-4 h-4 text-slate-600 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-600 shrink-0" />
            )}
            <span className="font-display font-bold text-sm text-slate-900">
              {group.cins1}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              · {group.machines.length} makina
            </span>
          </div>
        </td>
        <td colSpan={periodColSpan} className="px-3.5 py-2.5 bg-slate-100/80" />
      </tr>

      {/* Machines under this Cins 1 Group (Gelir + Gider stacked alt alta) */}
      {!isCollapsed &&
        group.machines.map((m) => (
          <GelirGiderMachinePairRows key={m.key} machine={m} periods={periods} />
        ))}

      {/* Cins 1 Group Totals (Gelir / Gider / Net) */}
      <tr className="bg-amber-50/70 font-semibold text-slate-900 tabular-nums border-t border-slate-300">
        <td
          rowSpan={3}
          className="sticky left-0 z-10 bg-amber-50 pl-9 pr-4 py-2.5 align-middle w-[240px] min-w-[240px] max-w-[240px] border-r border-slate-200"
        >
          <div className="font-display font-bold text-xs text-slate-900 truncate">
            {group.cins1} Grup Toplamı
          </div>
          <div className="text-[11px] font-normal text-slate-500 mt-0.5 tabular-nums">
            {group.machines.length} makina
          </div>
        </td>
        <td className="sticky left-[240px] z-10 bg-amber-50 px-3 py-1.5 text-emerald-700 whitespace-nowrap w-[120px] min-w-[120px] border-r border-slate-200">
          Grup Gelir
        </td>
        {periods.map((p) => {
          const val = group.incomeByPeriod[p] ?? 0;
          return (
            <td
              key={p}
              className="px-3.5 py-1.5 text-right font-mono text-emerald-700 whitespace-nowrap"
            >
              {val !== 0 ? formatNumber(val) : '—'}
            </td>
          );
        })}
        <td className="px-4 py-1.5 text-right font-mono font-bold text-emerald-800 bg-amber-100/70 border-l border-slate-200 whitespace-nowrap">
          {formatNumber(group.totalIncome)}
        </td>
      </tr>
      <tr className="bg-amber-50/70 font-semibold text-slate-900 tabular-nums">
        <td className="sticky left-[240px] z-10 bg-amber-50 px-3 py-1.5 text-rose-700 whitespace-nowrap w-[120px] min-w-[120px] border-r border-slate-200">
          Grup Gider
        </td>
        {periods.map((p) => {
          const val = group.expenseByPeriod[p] ?? 0;
          return (
            <td
              key={p}
              className="px-3.5 py-1.5 text-right font-mono text-rose-700 whitespace-nowrap"
            >
              {val !== 0 ? formatNumber(val) : '—'}
            </td>
          );
        })}
        <td className="px-4 py-1.5 text-right font-mono font-bold text-rose-800 bg-amber-100/70 border-l border-slate-200 whitespace-nowrap">
          {formatNumber(group.totalExpense)}
        </td>
      </tr>
      <tr className="bg-amber-100/70 font-bold text-slate-900 tabular-nums border-b border-slate-300">
        <td className="sticky left-[240px] z-10 bg-amber-100 px-3 py-2 text-slate-900 whitespace-nowrap w-[120px] min-w-[120px] border-r border-slate-200">
          Grup Net
        </td>
        {periods.map((p) => {
          const val = group.netByPeriod[p] ?? 0;
          return (
            <td
              key={p}
              className={`px-3.5 py-2 text-right font-mono whitespace-nowrap ${
                val > 0.005
                  ? 'text-emerald-800'
                  : val < -0.005
                    ? 'text-rose-800'
                    : 'text-slate-500'
              }`}
            >
              {formatNumber(val)}
            </td>
          );
        })}
        <td
          className={`px-4 py-2 text-right font-mono bg-amber-200/60 border-l border-slate-200 whitespace-nowrap ${
            group.totalNet > 0.005
              ? 'text-emerald-900'
              : group.totalNet < -0.005
                ? 'text-rose-900'
                : 'text-slate-700'
          }`}
        >
          {formatNumber(group.totalNet)}
        </td>
      </tr>
    </>
  );
}

function GelirGiderMachinePairRows({
  machine,
  periods,
}: {
  machine: GelirGiderMachineRow;
  periods: string[];
}) {
  return (
    <>
      <tr className="bg-white hover:bg-slate-50/70 transition-colors tabular-nums">
        <td
          rowSpan={3}
          className="sticky left-0 z-10 bg-white pl-9 pr-4 py-2 align-middle w-[240px] min-w-[240px] max-w-[240px] border-r border-slate-200 border-b border-slate-300"
        >
          <div className="font-semibold text-slate-900 truncate">
            {machine.machineName}
          </div>
          {machine.cins2 && (
            <div className="text-[11px] text-slate-400 truncate">
              {machine.cins2}
            </div>
          )}
        </td>
        <td className="sticky left-[240px] z-10 bg-white px-3 py-2 font-medium text-emerald-700 whitespace-nowrap w-[120px] min-w-[120px] border-r border-slate-200">
          Gelir
        </td>
        {periods.map((p) => {
          const val = machine.incomeByPeriod[p] ?? 0;
          return (
            <td
              key={p}
              className="px-3.5 py-2 text-right font-mono text-emerald-700 whitespace-nowrap"
            >
              {val !== 0 ? formatNumber(val) : <span className="text-slate-300">—</span>}
            </td>
          );
        })}
        <td className="px-4 py-2 text-right font-mono font-semibold text-emerald-800 bg-slate-50 border-l border-slate-200 whitespace-nowrap">
          {machine.totalIncome !== 0 ? (
            formatNumber(machine.totalIncome)
          ) : (
            <span className="text-slate-400">0,00</span>
          )}
        </td>
      </tr>
      <tr className="bg-slate-50/40 hover:bg-slate-50 transition-colors tabular-nums">
        <td className="sticky left-[240px] z-10 bg-slate-50 px-3 py-2 font-medium text-rose-700 whitespace-nowrap w-[120px] min-w-[120px] border-r border-slate-200">
          Gider
        </td>
        {periods.map((p) => {
          const val = machine.expenseByPeriod[p] ?? 0;
          return (
            <td
              key={p}
              className="px-3.5 py-2 text-right font-mono text-rose-700 whitespace-nowrap"
            >
              {val !== 0 ? formatNumber(val) : <span className="text-slate-300">—</span>}
            </td>
          );
        })}
        <td className="px-4 py-2 text-right font-mono font-semibold text-rose-800 bg-slate-100/70 border-l border-slate-200 whitespace-nowrap">
          {machine.totalExpense !== 0 ? (
            formatNumber(machine.totalExpense)
          ) : (
            <span className="text-slate-400">0,00</span>
          )}
        </td>
      </tr>
      <tr className="bg-slate-100/80 font-bold text-slate-900 tabular-nums border-b border-slate-300">
        <td className="sticky left-[240px] z-10 bg-slate-100 px-3 py-2 text-slate-900 whitespace-nowrap w-[120px] min-w-[120px] border-r border-slate-200">
          Ara Toplam
        </td>
        {periods.map((p) => {
          const val = machine.netByPeriod[p] ?? 0;
          return (
            <td
              key={p}
              className={`px-3.5 py-2 text-right font-mono whitespace-nowrap ${
                val > 0.005
                  ? 'text-emerald-800'
                  : val < -0.005
                    ? 'text-rose-800'
                    : 'text-slate-500'
              }`}
            >
              {formatNumber(val)}
            </td>
          );
        })}
        <td
          className={`px-4 py-2 text-right font-mono bg-slate-200/70 border-l border-slate-200 whitespace-nowrap ${
            machine.totalNet > 0.005
              ? 'text-emerald-900'
              : machine.totalNet < -0.005
                ? 'text-rose-900'
                : 'text-slate-700'
          }`}
        >
          {formatNumber(machine.totalNet)}
        </td>
      </tr>
    </>
  );
}

interface GelirGiderDetayGroupRowsProps {
  group: GelirGiderDetayCins1Group;
  periods: string[];
  periodColSpan: number;
  isCollapsed: boolean;
  isSearching: boolean;
  collapsedMachines: Set<string>;
  onToggleCins1: () => void;
  onToggleMachine: (machineKey: string) => void;
}

function GelirGiderDetayGroupRows({
  group,
  periods,
  periodColSpan,
  isCollapsed,
  isSearching,
  collapsedMachines,
  onToggleCins1,
  onToggleMachine,
}: GelirGiderDetayGroupRowsProps) {
  return (
    <>
      {/* Cins 1 Group Header */}
      <tr
        onClick={onToggleCins1}
        className="bg-slate-100 hover:bg-slate-200/70 transition-colors cursor-pointer select-none border-t-2 border-slate-300"
      >
        <td
          colSpan={2}
          className="sticky left-0 z-10 bg-slate-100 px-4 py-2.5 border-r border-slate-200"
        >
          <div className="flex items-center gap-2">
            {isCollapsed ? (
              <ChevronRight className="w-4 h-4 text-slate-600 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-600 shrink-0" />
            )}
            <span className="font-display font-bold text-sm text-slate-900">
              {group.cins1}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              · {group.machines.length} makina
            </span>
          </div>
        </td>
        <td colSpan={periodColSpan} className="px-3.5 py-2.5 bg-slate-100/80" />
      </tr>

      {/* Machines & Account Details under Cins 1 Group */}
      {!isCollapsed &&
        group.machines.map((m) => (
          <GelirGiderDetayMachineRows
            key={m.key}
            machine={m}
            periods={periods}
            periodColSpan={periodColSpan}
            isCollapsed={!isSearching && collapsedMachines.has(m.key)}
            onToggle={() => onToggleMachine(m.key)}
          />
        ))}

      {/* Cins 1 Group Totals */}
      <tr className="bg-amber-50/80 font-semibold text-slate-900 tabular-nums border-t-2 border-amber-300">
        <td
          rowSpan={3}
          className="sticky left-0 z-10 bg-amber-50 pl-7 pr-4 py-2.5 align-middle w-[280px] min-w-[280px] max-w-[280px] border-r border-slate-200"
        >
          <div className="font-display font-bold text-xs text-slate-900 truncate">
            {group.cins1} Grup Toplamı
          </div>
          <div className="text-[11px] font-normal text-slate-500 mt-0.5 tabular-nums">
            {group.machines.length} makina
          </div>
        </td>
        <td className="sticky left-[280px] z-10 bg-amber-50 px-3 py-1.5 text-emerald-700 whitespace-nowrap w-[125px] min-w-[125px] border-r border-slate-200">
          Grup Gelir
        </td>
        {periods.map((p) => {
          const val = group.incomeByPeriod[p] ?? 0;
          return (
            <td
              key={p}
              className="px-3.5 py-1.5 text-right font-mono text-emerald-700 whitespace-nowrap"
            >
              {val !== 0 ? formatNumber(val) : '—'}
            </td>
          );
        })}
        <td className="px-4 py-1.5 text-right font-mono font-bold text-emerald-800 bg-amber-100/80 border-l border-slate-200 whitespace-nowrap">
          {formatNumber(group.totalIncome)}
        </td>
      </tr>
      <tr className="bg-amber-50/80 font-semibold text-slate-900 tabular-nums">
        <td className="sticky left-[280px] z-10 bg-amber-50 px-3 py-1.5 text-rose-700 whitespace-nowrap w-[125px] min-w-[125px] border-r border-slate-200">
          Grup Gider
        </td>
        {periods.map((p) => {
          const val = group.expenseByPeriod[p] ?? 0;
          return (
            <td
              key={p}
              className="px-3.5 py-1.5 text-right font-mono text-rose-700 whitespace-nowrap"
            >
              {val !== 0 ? formatNumber(val) : '—'}
            </td>
          );
        })}
        <td className="px-4 py-1.5 text-right font-mono font-bold text-rose-800 bg-amber-100/80 border-l border-slate-200 whitespace-nowrap">
          {formatNumber(group.totalExpense)}
        </td>
      </tr>
      <tr className="bg-amber-100/80 font-bold text-slate-900 tabular-nums border-b border-slate-300">
        <td className="sticky left-[280px] z-10 bg-amber-100 px-3 py-2 text-slate-900 whitespace-nowrap w-[125px] min-w-[125px] border-r border-slate-200">
          Grup Net
        </td>
        {periods.map((p) => {
          const val = group.netByPeriod[p] ?? 0;
          return (
            <td
              key={p}
              className={`px-3.5 py-2 text-right font-mono whitespace-nowrap ${
                val > 0.005
                  ? 'text-emerald-800'
                  : val < -0.005
                    ? 'text-rose-800'
                    : 'text-slate-500'
              }`}
            >
              {formatNumber(val)}
            </td>
          );
        })}
        <td
          className={`px-4 py-2 text-right font-mono bg-amber-200/70 border-l border-slate-200 whitespace-nowrap ${
            group.totalNet > 0.005
              ? 'text-emerald-900'
              : group.totalNet < -0.005
                ? 'text-rose-900'
                : 'text-slate-700'
          }`}
        >
          {formatNumber(group.totalNet)}
        </td>
      </tr>
    </>
  );
}

function GelirGiderDetayMachineRows({
  machine,
  periods,
  periodColSpan,
  isCollapsed,
  onToggle,
}: {
  machine: GelirGiderDetayMachineNode;
  periods: string[];
  periodColSpan: number;
  isCollapsed: boolean;
  onToggle: () => void;
}) {
  return (
    <>
      {/* Machine Header */}
      <tr
        onClick={onToggle}
        className="bg-slate-50 hover:bg-slate-100/90 transition-colors cursor-pointer select-none border-t border-slate-300"
      >
        <td
          colSpan={2}
          className="sticky left-0 z-10 bg-slate-50 pl-7 pr-4 py-2 border-r border-slate-200"
        >
          <div className="flex items-center gap-2 min-w-0">
            {isCollapsed ? (
              <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            )}
            <span className="font-semibold text-slate-900 truncate">
              {machine.machineName}
            </span>
            {machine.cins2 && (
              <span className="text-[11px] text-slate-400 truncate">
                · {machine.cins2}
              </span>
            )}
            <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
              · {machine.accounts.length} hesap
            </span>
          </div>
        </td>
        <td colSpan={periodColSpan} className="px-3.5 py-2 bg-slate-50/70" />
      </tr>

      {/* Account Detail Lines (Gelir accounts then Gider accounts, alt alta) */}
      {!isCollapsed &&
        machine.accounts.map((acc) => {
          const isIncome = acc.kind === 'income';
          return (
            <tr
              key={`${machine.key}::${acc.key}`}
              className="bg-white hover:bg-slate-50/80 transition-colors tabular-nums"
            >
              <td className="sticky left-0 z-10 bg-white pl-12 pr-4 py-2 w-[280px] min-w-[280px] max-w-[280px] border-r border-slate-200">
                <div className="text-slate-800 font-medium truncate" title={`${acc.accountCode} · ${acc.accountName}`}>
                  {acc.accountName}
                </div>
                <div className="text-[11px] font-mono text-slate-400 truncate">
                  {acc.accountCode}
                </div>
              </td>
              <td
                className={`sticky left-[280px] z-10 bg-white px-3 py-2 font-medium whitespace-nowrap w-[125px] min-w-[125px] border-r border-slate-200 ${
                  isIncome ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {isIncome ? 'Gelir' : 'Gider'}
              </td>
              {periods.map((p) => {
                const val = acc.amountByPeriod[p] ?? 0;
                return (
                  <td
                    key={p}
                    className={`px-3.5 py-2 text-right font-mono whitespace-nowrap ${
                      val === 0
                        ? 'text-slate-300'
                        : isIncome
                          ? 'text-emerald-700'
                          : 'text-rose-700'
                    }`}
                  >
                    {val !== 0 ? formatNumber(val) : '—'}
                  </td>
                );
              })}
              <td
                className={`px-4 py-2 text-right font-mono font-semibold bg-slate-50 border-l border-slate-200 whitespace-nowrap ${
                  isIncome ? 'text-emerald-800' : 'text-rose-800'
                }`}
              >
                {formatNumber(acc.total)}
              </td>
            </tr>
          );
        })}

      {/* Machine Totals (Makina Gelir / Makina Gider / Makina Net) */}
      <tr className="bg-slate-50/90 font-semibold text-slate-800 tabular-nums border-t border-slate-200">
        <td
          rowSpan={3}
          className="sticky left-0 z-10 bg-slate-50 pl-10 pr-4 py-2 align-middle w-[280px] min-w-[280px] max-w-[280px] border-r border-slate-200"
        >
          <div className="text-xs font-semibold text-slate-800 truncate">
            {machine.machineName} Toplamı
          </div>
          <div className="text-[11px] font-normal text-slate-400">
            Makina özeti
          </div>
        </td>
        <td className="sticky left-[280px] z-10 bg-slate-50 px-3 py-1.5 text-emerald-700 whitespace-nowrap w-[125px] min-w-[125px] border-r border-slate-200">
          Makina Gelir
        </td>
        {periods.map((p) => {
          const val = machine.incomeByPeriod[p] ?? 0;
          return (
            <td
              key={p}
              className="px-3.5 py-1.5 text-right font-mono text-emerald-700 whitespace-nowrap"
            >
              {val !== 0 ? formatNumber(val) : '—'}
            </td>
          );
        })}
        <td className="px-4 py-1.5 text-right font-mono font-bold text-emerald-800 bg-slate-100 border-l border-slate-200 whitespace-nowrap">
          {formatNumber(machine.totalIncome)}
        </td>
      </tr>
      <tr className="bg-slate-50/90 font-semibold text-slate-800 tabular-nums">
        <td className="sticky left-[280px] z-10 bg-slate-50 px-3 py-1.5 text-rose-700 whitespace-nowrap w-[125px] min-w-[125px] border-r border-slate-200">
          Makina Gider
        </td>
        {periods.map((p) => {
          const val = machine.expenseByPeriod[p] ?? 0;
          return (
            <td
              key={p}
              className="px-3.5 py-1.5 text-right font-mono text-rose-700 whitespace-nowrap"
            >
              {val !== 0 ? formatNumber(val) : '—'}
            </td>
          );
        })}
        <td className="px-4 py-1.5 text-right font-mono font-bold text-rose-800 bg-slate-100 border-l border-slate-200 whitespace-nowrap">
          {formatNumber(machine.totalExpense)}
        </td>
      </tr>
      <tr className="bg-slate-100/90 font-bold text-slate-900 tabular-nums border-b border-slate-300">
        <td className="sticky left-[280px] z-10 bg-slate-100 px-3 py-1.5 text-slate-800 whitespace-nowrap w-[125px] min-w-[125px] border-r border-slate-200">
          Makina Net
        </td>
        {periods.map((p) => {
          const val = machine.netByPeriod[p] ?? 0;
          return (
            <td
              key={p}
              className={`px-3.5 py-1.5 text-right font-mono whitespace-nowrap ${
                val > 0.005
                  ? 'text-emerald-800'
                  : val < -0.005
                    ? 'text-rose-800'
                    : 'text-slate-500'
              }`}
            >
              {formatNumber(val)}
            </td>
          );
        })}
        <td
          className={`px-4 py-1.5 text-right font-mono bg-slate-200/70 border-l border-slate-200 whitespace-nowrap ${
            machine.totalNet > 0.005
              ? 'text-emerald-900'
              : machine.totalNet < -0.005
                ? 'text-rose-900'
                : 'text-slate-700'
          }`}
        >
          {formatNumber(machine.totalNet)}
        </td>
      </tr>
    </>
  );
}

function VadeliBaBalanceCell({
  value,
  isTotal = false,
  highlightBg = '',
}: {
  value: number;
  isTotal?: boolean;
  highlightBg?: string;
}) {
  if (Math.abs(value) < 0.005) {
    return (
      <td
        className={`px-3.5 py-2 text-right font-mono tabular-nums whitespace-nowrap text-slate-300 ${highlightBg}`}
      >
        {isTotal ? <span className="text-slate-500">0,00</span> : '—'}
      </td>
    );
  }
  const bal = getBalanceLabel(value);
  return (
    <td
      className={`px-3.5 py-2 text-right font-mono tabular-nums whitespace-nowrap ${
        isTotal ? 'font-bold border-l border-slate-200 px-4' : ''
      } ${bal.textColor} ${highlightBg}`}
    >
      {bal.formatted}
    </td>
  );
}

function VadeliBaPeriodRows({
  periodGroup,
  shortCodeColumns,
  isCollapsed,
  isSearching,
  collapsedDates,
  onTogglePeriod,
  onToggleDate,
}: {
  periodGroup: VadeliBaPeriodGroup;
  shortCodeColumns: string[];
  isCollapsed: boolean;
  isSearching: boolean;
  collapsedDates: Set<string>;
  onTogglePeriod: () => void;
  onToggleDate: (dateCompositeKey: string) => void;
}) {
  return (
    <>
      {/* Level 1: Vade Yıl-Ay Dönemi Header & Period Totals */}
      <tr
        onClick={onTogglePeriod}
        className="bg-amber-50/80 hover:bg-amber-100/70 transition-colors cursor-pointer select-none border-t-2 border-slate-300 font-semibold"
      >
        <td className="sticky left-0 z-10 bg-amber-50 px-4 py-2.5 w-[300px] min-w-[300px] max-w-[300px] border-r border-slate-200">
          <div className="flex items-center gap-2 min-w-0">
            {isCollapsed ? (
              <ChevronRight className="w-4 h-4 text-amber-700 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-amber-700 shrink-0" />
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-mono font-bold text-xs text-slate-900">
                  {periodGroup.periodKey === NO_DUE_DATE_KEY
                    ? 'Vadesiz'
                    : periodGroup.periodKey}
                </span>
                {periodGroup.periodKey !== NO_DUE_DATE_KEY && (
                  <span className="font-display font-bold text-xs text-amber-900 truncate">
                    · {periodGroup.periodLabel}
                  </span>
                )}
              </div>
              <div className="text-[11px] font-normal text-slate-500 tabular-nums">
                {periodGroup.dates.length} vade tarihi · {periodGroup.accountCount}{' '}
                hesap
              </div>
            </div>
          </div>
        </td>
        {shortCodeColumns.map((sc) => (
          <VadeliBaBalanceCell
            key={sc}
            value={periodGroup.byShortCode[sc] ?? 0}
          />
        ))}
        <VadeliBaBalanceCell
          value={periodGroup.total}
          isTotal
          highlightBg="bg-amber-100/70"
        />
      </tr>

      {/* Level 2: Vade Tarihleri under Dönem */}
      {!isCollapsed &&
        periodGroup.dates.map((dateGrp) => {
          const compositeKey = `${periodGroup.periodKey}::${dateGrp.dateKey}`;
          const isDateCollapsed = !isSearching && collapsedDates.has(compositeKey);
          return (
            <VadeliBaDateRows
              key={compositeKey}
              dateGroup={dateGrp}
              shortCodeColumns={shortCodeColumns}
              isCollapsed={isDateCollapsed}
              onToggle={() => onToggleDate(compositeKey)}
            />
          );
        })}
    </>
  );
}

function VadeliBaDateRows({
  dateGroup,
  shortCodeColumns,
  isCollapsed,
  onToggle,
}: {
  dateGroup: VadeliBaDateGroup;
  shortCodeColumns: string[];
  isCollapsed: boolean;
  onToggle: () => void;
}) {
  return (
    <>
      {/* Level 2: Vade Tarihi Row (header only, no group totals) */}
      <tr
        onClick={onToggle}
        className="bg-slate-100/80 hover:bg-slate-200/70 transition-colors cursor-pointer select-none font-semibold"
      >
        <td className="sticky left-0 z-10 bg-slate-100 pl-8 pr-4 py-2 w-[300px] min-w-[300px] max-w-[300px] border-r border-slate-200">
          <div className="flex items-center gap-2 min-w-0">
            {isCollapsed ? (
              <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            )}
            <span className="font-mono font-semibold text-slate-900 truncate">
              {dateGroup.dateLabel}
            </span>
            <span className="text-[11px] font-normal text-slate-500 tabular-nums shrink-0">
              · {dateGroup.accounts.length} hesap
            </span>
          </div>
        </td>
        <td
          colSpan={shortCodeColumns.length + 1}
          className="px-3.5 py-2 bg-slate-100/60"
        />
      </tr>

      {/* Level 3: Hesap Adı Rows under Vade Tarihi */}
      {!isCollapsed &&
        dateGroup.accounts.map((acc) => (
          <tr
            key={`${dateGroup.dateKey}::${acc.accountCode}`}
            className="bg-white hover:bg-slate-50/90 transition-colors"
          >
            <td className="sticky left-0 z-10 bg-white pl-14 pr-4 py-2 w-[300px] min-w-[300px] max-w-[300px] border-r border-slate-200">
              <div
                className="font-medium text-slate-800 truncate"
                title={`${acc.accountCode} · ${acc.accountName}`}
              >
                {acc.accountName}
              </div>
              <div className="text-[11px] font-mono text-slate-400 truncate">
                {acc.accountCode}
              </div>
            </td>
            {shortCodeColumns.map((sc) => (
              <VadeliBaBalanceCell
                key={sc}
                value={acc.byShortCode[sc] ?? 0}
              />
            ))}
            <VadeliBaBalanceCell
              value={acc.total}
              isTotal
              highlightBg="bg-slate-50"
            />
          </tr>
        ))}
    </>
  );
}

function OrtakMakinaGroupRows({
  group,
  isCollapsed,
  onToggle,
}: {
  group: OrtakMakinaCins1Group;
  isCollapsed: boolean;
  onToggle: () => void;
}) {
  return (
    <>
      <tr
        onClick={onToggle}
        className="bg-slate-100 hover:bg-slate-200/70 transition-colors cursor-pointer select-none border-t-2 border-slate-300"
      >
        <td
          colSpan={3}
          className="sticky left-0 z-10 bg-slate-100 px-4 py-2.5 border-r border-slate-200"
        >
          <div className="flex items-center gap-2">
            {isCollapsed ? (
              <ChevronRight className="w-4 h-4 text-slate-600 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-600 shrink-0" />
            )}
            <span className="font-display font-bold text-sm text-slate-900">
              {group.cins1}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              · {group.machines.length} ortak makina
            </span>
          </div>
        </td>
        <td colSpan={3} className="px-4 py-2.5 bg-slate-100/80" />
      </tr>

      {!isCollapsed &&
        group.machines.map((m) => (
          <OrtakMakinaMachinePairRows key={m.key} machine={m} />
        ))}

      {/* Cins 1 Group Subtotals */}
      <tr className="bg-amber-50/70 font-semibold text-slate-900 tabular-nums border-t border-slate-300">
        <td
          rowSpan={3}
          className="sticky left-0 z-10 bg-amber-50 pl-9 pr-4 py-2.5 align-middle w-[280px] min-w-[280px] max-w-[280px] border-r border-slate-200"
        >
          <div className="font-display font-bold text-xs text-slate-900 truncate">
            {group.cins1} Grup Toplamı
          </div>
          <div className="text-[11px] font-normal text-slate-500 mt-0.5 tabular-nums">
            {group.machines.length} ortak makina
          </div>
        </td>
        <td
          rowSpan={3}
          className="sticky left-[280px] z-10 bg-amber-50 px-3 py-2.5 align-middle text-right font-mono text-[11px] text-slate-500 w-[85px] min-w-[85px] border-r border-slate-200"
        >
          —
        </td>
        <td className="sticky left-[365px] z-10 bg-amber-50 px-3 py-1.5 text-emerald-700 whitespace-nowrap w-[130px] min-w-[130px] border-r border-slate-200">
          Grup Gelir
        </td>
        <td className="px-4 py-1.5 text-right font-mono text-emerald-700 whitespace-nowrap">
          {formatNumber(group.incomeBase)}
        </td>
        <td className="px-4 py-1.5 text-right font-mono text-emerald-700 whitespace-nowrap">
          {formatNumber(group.incomeVat)}
        </td>
        <td className="px-4 py-1.5 text-right font-mono font-bold text-emerald-800 bg-amber-100/70 border-l border-slate-200 whitespace-nowrap">
          {formatNumber(group.incomeTotal)}
        </td>
      </tr>
      <tr className="bg-amber-50/70 font-semibold text-slate-900 tabular-nums">
        <td className="sticky left-[365px] z-10 bg-amber-50 px-3 py-1.5 text-rose-700 whitespace-nowrap w-[130px] min-w-[130px] border-r border-slate-200">
          Grup Gider
        </td>
        <td className="px-4 py-1.5 text-right font-mono text-rose-700 whitespace-nowrap">
          {formatNumber(group.expenseBase)}
        </td>
        <td className="px-4 py-1.5 text-right font-mono text-rose-700 whitespace-nowrap">
          {formatNumber(group.expenseVat)}
        </td>
        <td className="px-4 py-1.5 text-right font-mono font-bold text-rose-800 bg-amber-100/70 border-l border-slate-200 whitespace-nowrap">
          {formatNumber(group.expenseTotal)}
        </td>
      </tr>
      <tr className="bg-amber-100/70 font-bold text-slate-900 tabular-nums border-b border-slate-300">
        <td className="sticky left-[365px] z-10 bg-amber-100 px-3 py-2 text-slate-900 whitespace-nowrap w-[130px] min-w-[130px] border-r border-slate-200">
          Grup Ara Toplam
        </td>
        {[group.netBase, group.netVat, group.netTotal].map((val, idx) => (
          <td
            key={idx}
            className={`px-4 py-2 text-right font-mono whitespace-nowrap ${
              idx === 2 ? 'bg-amber-200/60 border-l border-slate-200' : ''
            } ${
              val > 0.005
                ? 'text-emerald-800'
                : val < -0.005
                  ? 'text-rose-800'
                  : 'text-slate-600'
            }`}
          >
            {formatNumber(val)}
          </td>
        ))}
      </tr>
    </>
  );
}

function OrtakMakinaMachinePairRows({
  machine,
}: {
  machine: OrtakMakinaMachineRow;
}) {
  const subtitle = [machine.cins2, machine.partnerNote]
    .filter(Boolean)
    .join(' · ');

  return (
    <>
      <tr className="bg-white hover:bg-slate-50/70 transition-colors tabular-nums">
        <td
          rowSpan={3}
          className="sticky left-0 z-10 bg-white pl-9 pr-4 py-2 align-middle w-[280px] min-w-[280px] max-w-[280px] border-r border-slate-200 border-b border-slate-300"
        >
          <div className="font-semibold text-slate-900 truncate">
            {machine.machineName}
          </div>
          {subtitle && (
            <div
              className="text-[11px] text-slate-400 truncate"
              title={subtitle}
            >
              {subtitle}
            </div>
          )}
        </td>
        <td
          rowSpan={3}
          className="sticky left-[280px] z-10 bg-white px-3 py-2 align-middle text-right font-mono font-semibold text-amber-700 w-[85px] min-w-[85px] border-r border-slate-200 border-b border-slate-300"
        >
          %{machine.shareRate}
        </td>
        <td className="sticky left-[365px] z-10 bg-white px-3 py-2 font-medium text-emerald-700 whitespace-nowrap w-[130px] min-w-[130px] border-r border-slate-200">
          Gelir
        </td>
        <td className="px-4 py-2 text-right font-mono text-emerald-700 whitespace-nowrap">
          {machine.incomeBase !== 0 ? (
            formatNumber(machine.incomeBase)
          ) : (
            <span className="text-slate-300">—</span>
          )}
        </td>
        <td className="px-4 py-2 text-right font-mono text-emerald-700 whitespace-nowrap">
          {machine.incomeVat !== 0 ? (
            formatNumber(machine.incomeVat)
          ) : (
            <span className="text-slate-300">—</span>
          )}
        </td>
        <td className="px-4 py-2 text-right font-mono font-semibold text-emerald-800 bg-slate-50 border-l border-slate-200 whitespace-nowrap">
          {machine.incomeTotal !== 0 ? (
            formatNumber(machine.incomeTotal)
          ) : (
            <span className="text-slate-400">0,00</span>
          )}
        </td>
      </tr>
      <tr className="bg-slate-50/40 hover:bg-slate-50 transition-colors tabular-nums">
        <td className="sticky left-[365px] z-10 bg-slate-50 px-3 py-2 font-medium text-rose-700 whitespace-nowrap w-[130px] min-w-[130px] border-r border-slate-200">
          Gider
        </td>
        <td className="px-4 py-2 text-right font-mono text-rose-700 whitespace-nowrap">
          {machine.expenseBase !== 0 ? (
            formatNumber(machine.expenseBase)
          ) : (
            <span className="text-slate-300">—</span>
          )}
        </td>
        <td className="px-4 py-2 text-right font-mono text-rose-700 whitespace-nowrap">
          {machine.expenseVat !== 0 ? (
            formatNumber(machine.expenseVat)
          ) : (
            <span className="text-slate-300">—</span>
          )}
        </td>
        <td className="px-4 py-2 text-right font-mono font-semibold text-rose-800 bg-slate-100/70 border-l border-slate-200 whitespace-nowrap">
          {machine.expenseTotal !== 0 ? (
            formatNumber(machine.expenseTotal)
          ) : (
            <span className="text-slate-400">0,00</span>
          )}
        </td>
      </tr>
      <tr className="bg-slate-100/80 font-bold text-slate-900 tabular-nums border-b border-slate-300">
        <td className="sticky left-[365px] z-10 bg-slate-100 px-3 py-2 text-slate-900 whitespace-nowrap w-[130px] min-w-[130px] border-r border-slate-200">
          Ara Toplam
        </td>
        {[machine.netBase, machine.netVat, machine.netTotal].map((val, idx) => (
          <td
            key={idx}
            className={`px-4 py-2 text-right font-mono whitespace-nowrap ${
              idx === 2 ? 'bg-slate-200/70 border-l border-slate-200' : ''
            } ${
              val > 0.005
                ? 'text-emerald-800'
                : val < -0.005
                  ? 'text-rose-800'
                  : 'text-slate-500'
            }`}
          >
            {formatNumber(val)}
          </td>
        ))}
      </tr>
    </>
  );
}

