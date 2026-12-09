import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  Check,
  CheckCircle2,
  Download,
  Edit2,
  Filter,
  Loader2,
  Lock,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ModalDrawer';
import type { JournalMutationRefreshOptions } from '../hooks/useFinanceData';
import {
  createJournalVoucher,
  deleteJournalVoucher,
  importJournalVouchersBatch,
  updateJournalVoucher,
  type ImportJournalVoucherInput,
} from '../lib/firestoreActions';
import {
  cleanAmount,
  cleanSignedAmount,
  formatDateTimeTR,
  formatEntryId,
  formatNumber,
  formatShortDateTR,
  getNextEntryNoForPrefix,
  getVoucherKey,
  parseFlexibleDateISO,
  todayISO,
  toTimestampMillis,
} from '../lib/format';
import {
  FIELD_LIMITS,
  type ChartAccount,
  type JournalBA,
  type JournalEntry,
  type JournalVoucherLineInput,
  type Machine,
  type UserPermissions,
} from '../types/finance';

interface DataEntryViewProps {
  ownerId: string;
  journalEntries: JournalEntry[];
  nextEntryNo: number;
  userIdPrefix?: string;
  chartAccounts: ChartAccount[];
  chartAccountsByCode: Map<string, ChartAccount>;
  machines: Machine[];
  permissions: UserPermissions;
  vatRates: number[];
  defaultVatRate: number;
  prefilledAccount: ChartAccount | null;
  onClearPrefilledAccount: () => void;
  hasMoreJournalEntries?: boolean;
  loadingMoreJournal?: boolean;
  onLoadMoreJournalEntries?: (batchSize?: number) => Promise<number>;
  onLoadAllJournalEntries?: () => Promise<JournalEntry[]>;
  onSearchEntryById?: (entryNo: number) => Promise<JournalEntry[]>;
  onJournalMutated?: (opts?: JournalMutationRefreshOptions) => Promise<void>;
  onToast: (msg: string) => void;
}

interface DraftLine {
  key: string;
  date: string;
  period: string;
  periodCustomized?: boolean;
  docNo: string;
  accountCode: string;
  accountName: string;
  ba: JournalBA;
  description: string;
  machine: string;
  baseAmountStr: string;
  vatAmountStr: string;
  totalAmountStr: string;
  dueDate: string;
  subUnit: string;
}

type SortKey = 'entryNo' | 'date' | 'accountCode' | 'totalAmount' | 'dueDate' | 'createdAt';
type SortDir = 'asc' | 'desc';
type PickerKind = 'account' | 'headerMachine' | 'lineMachine' | 'lineSubUnit';

type SavedColKey =
  | 'entryNo'
  | 'date'
  | 'docNo'
  | 'accountCode'
  | 'accountName'
  | 'ba'
  | 'description'
  | 'machine'
  | 'baseAmount'
  | 'vatAmount'
  | 'totalAmount'
  | 'dueDate'
  | 'period'
  | 'subUnit'
  | 'createdAt'
  | 'actions';

const SAVED_COL_STORAGE_KEY = 'hareketler_saved_col_widths_v1';

const DEFAULT_SAVED_COL_WIDTHS: Record<SavedColKey, number> = {
  entryNo: 76,
  date: 96,
  docNo: 104,
  accountCode: 108,
  accountName: 195,
  ba: 52,
  description: 215,
  machine: 140,
  baseAmount: 112,
  vatAmount: 102,
  totalAmount: 122,
  dueDate: 96,
  period: 84,
  subUnit: 115,
  createdAt: 138,
  actions: 108,
};

const SAVED_COL_ORDER: SavedColKey[] = [
  'entryNo',
  'actions',
  'date',
  'docNo',
  'accountCode',
  'accountName',
  'ba',
  'description',
  'machine',
  'baseAmount',
  'vatAmount',
  'totalAmount',
  'dueDate',
  'period',
  'subUnit',
  'createdAt',
];

type BuilderColKey =
  | 'rowNo'
  | 'accountCode'
  | 'accountName'
  | 'ba'
  | 'description'
  | 'machine'
  | 'baseAmount'
  | 'vatAmount'
  | 'totalAmount'
  | 'dueDate'
  | 'period'
  | 'subUnit'
  | 'actions';

const BUILDER_COL_STORAGE_KEY = 'hareketler_builder_col_widths_v1';

const DEFAULT_BUILDER_COL_WIDTHS: Record<BuilderColKey, number> = {
  rowNo: 34,
  accountCode: 100,
  accountName: 190,
  ba: 74,
  description: 165,
  machine: 135,
  baseAmount: 105,
  vatAmount: 132,
  totalAmount: 112,
  dueDate: 114,
  period: 112,
  subUnit: 108,
  actions: 62,
};

const BUILDER_COL_ORDER: BuilderColKey[] = [
  'rowNo',
  'accountCode',
  'accountName',
  'ba',
  'description',
  'machine',
  'baseAmount',
  'vatAmount',
  'totalAmount',
  'dueDate',
  'period',
  'subUnit',
  'actions',
];

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function parseNum(raw: string): number {
  const cleaned = raw
    .replace(/\u00A0/g, '')
    .replace(/\s+/g, '')
    .replace(/(?:TL|₺|\$|€)/gi, '')
    .replace(/^[+-]+/, '');
  if (!cleaned) return 0;

  let normalized = cleaned;
  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');
  if (hasComma && hasDot) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (hasComma) {
    const commaCount = (cleaned.match(/,/g) || []).length;
    normalized = commaCount > 1 ? cleaned.replace(/,/g, '') : cleaned.replace(',', '.');
  } else if (hasDot) {
    const dotCount = (cleaned.match(/\./g) || []).length;
    if (dotCount > 1) {
      normalized = cleaned.replace(/\./g, '');
    }
  }

  const val = Number(normalized);
  return Number.isFinite(val) ? cleanAmount(val) : 0;
}

function parseExcelAmount(raw: unknown): number {
  if (raw == null || raw === '') return 0;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? cleanAmount(Math.abs(raw)) : 0;
  }
  return parseNum(String(raw));
}

function parseExcelEntryId(
  rawVal: unknown,
): { entryNo: number; idPrefix: string } | null {
  if (rawVal == null || rawVal === '') return null;
  if (typeof rawVal === 'number') {
    if (!Number.isFinite(rawVal)) return null;
    const rounded = Math.round(rawVal);
    if (
      Math.abs(rawVal - rounded) < 1e-6 &&
      rounded >= 1 &&
      rounded <= 100000000
    ) {
      return { entryNo: rounded, idPrefix: '' };
    }
    return null;
  }
  const cleaned = String(rawVal).trim().replace(/^#+/, '').trim();
  if (!cleaned) return null;

  if (/^\d{1,3}(?:\.\d{3})+$/.test(cleaned)) {
    const num = Number(cleaned.replace(/\./g, ''));
    if (Number.isInteger(num) && num >= 1 && num <= 100000000) {
      return { entryNo: num, idPrefix: '' };
    }
  }

  const m = cleaned.match(/^(.*?)(\d+)(?:[.,]0+)?$/);
  if (!m) return null;
  const num = Number(m[2]);
  if (!Number.isInteger(num) || num < 1 || num > 100000000) return null;
  const idPrefix = m[1].trim().slice(0, FIELD_LIMITS.idPrefix);
  return { entryNo: num, idPrefix };
}

function formatInputNum(n: number): string {
  const cleaned = cleanAmount(n);
  return cleaned > 0 ? String(cleaned).replace('.', ',') : '';
}

function getCurrentPeriodYM(): string {
  return todayISO().slice(0, 7);
}

function shiftPeriodYM(ym: string, deltaMonths: number): string {
  const [yStr, mStr] = ym.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) {
    return getCurrentPeriodYM();
  }
  const d = new Date(y, m - 1 + deltaMonths, 1);
  const nextY = d.getFullYear();
  const nextM = String(d.getMonth() + 1).padStart(2, '0');
  return `${nextY}-${nextM}`;
}

function formatSignedAmount(val: number, ba: JournalBA): string {
  if (val <= 0) return '';
  return ba === 'Alacak' ? `-${formatNumber(val)}` : formatNumber(val);
}

function formatNetSigned(val: number): string {
  if (Math.abs(val) < 0.005) return '0,00';
  return val < 0
    ? `-${formatNumber(Math.abs(val))}`
    : formatNumber(val);
}

function formatSignedSubUnit(subUnit: string, ba: JournalBA): string {
  const trimmed = subUnit.trim();
  if (!trimmed) return '';
  if (ba === 'Alacak') {
    return trimmed.startsWith('-') ? trimmed : `-${trimmed}`;
  }
  return trimmed;
}

function parseExcelCellDate(val: unknown): string {
  if (val == null || val === '') return '';
  if (typeof val === 'number' && val > 20000 && val < 90000) {
    const utcDays = Math.floor(val - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    if (!Number.isNaN(d.getTime())) {
      const y = d.getUTCFullYear();
      const m = String(d.getUTCMonth() + 1).padStart(2, '0');
      const day = String(d.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }
  }
  return parseFlexibleDateISO(String(val));
}

function makeDraftLine(
  ba: JournalBA,
  defaults: {
    date: string;
    period?: string;
    docNo: string;
    description: string;
    machine: string;
    subUnit?: string;
  },
): DraftLine {
  const dateYm = /^\d{4}-\d{2}-\d{2}$/.test(defaults.date)
    ? defaults.date.slice(0, 7)
    : getCurrentPeriodYM();
  const period =
    defaults.period && /^\d{4}-(0[1-9]|1[0-2])$/.test(defaults.period)
      ? defaults.period
      : dateYm;
  return {
    key: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    date: defaults.date,
    period,
    periodCustomized: period !== dateYm,
    docNo: defaults.docNo,
    accountCode: '',
    accountName: '',
    ba,
    description: defaults.description,
    machine: defaults.machine,
    baseAmountStr: '',
    vatAmountStr: '',
    totalAmountStr: '',
    dueDate: '',
    subUnit: defaults.subUnit ?? '',
  };
}

function getLineTotal(line: DraftLine): number {
  const tot = parseNum(line.totalAmountStr);
  if (tot > 0) return tot;
  return cleanAmount(parseNum(line.baseAmountStr) + parseNum(line.vatAmountStr));
}

export function DataEntryView({
  ownerId,
  journalEntries,
  nextEntryNo,
  userIdPrefix = '',
  chartAccounts,
  chartAccountsByCode,
  machines,
  permissions,
  vatRates,
  defaultVatRate,
  prefilledAccount,
  onClearPrefilledAccount,
  hasMoreJournalEntries = false,
  loadingMoreJournal = false,
  onLoadMoreJournalEntries,
  onLoadAllJournalEntries,
  onSearchEntryById,
  onJournalMutated,
  onToast,
}: DataEntryViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Voucher header defaults
  const [editingVoucher, setEditingVoucher] = useState<{
    entryNo: number;
    idPrefix: string;
  } | null>(null);
  const [voucherDate, setVoucherDate] = useState(todayISO());
  const [headerDocNo, setHeaderDocNo] = useState('');
  const [headerDescription, setHeaderDescription] = useState('');
  const [headerMachine, setHeaderMachine] = useState('');
  const [lines, setLines] = useState<DraftLine[]>(() => [
    makeDraftLine('Borç', {
      date: todayISO(),
      docNo: '',
      description: '',
      machine: '',
    }),
    makeDraftLine('Alacak', {
      date: todayISO(),
      docNo: '',
      description: '',
      machine: '',
    }),
  ]);
  const [saving, setSaving] = useState(false);
  const [formWarning, setFormWarning] = useState('');

  // Unified Floating Autocomplete State (fixed coordinates so table overflow never clips)
  const [pickerState, setPickerState] = useState<{
    kind: PickerKind;
    lineKey?: string;
    query: string;
    top: number;
    left: number;
    width: number;
    activeIndex: number;
  } | null>(null);
  const pickerDropdownRef = useRef<HTMLDivElement | null>(null);
  const pickerOptionRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Table filter & sort state
  const [entryIdFilter, setEntryIdFilter] = useState('');
  const [search, setSearch] = useState('');
  const [machineFilter, setMachineFilter] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('entryNo');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [confirmDeleteVoucherKey, setConfirmDeleteVoucherKey] = useState<string | null>(
    null,
  );
  const [rangeDeleteOpen, setRangeDeleteOpen] = useState(false);
  const [rangeStartId, setRangeStartId] = useState('');
  const [rangeEndId, setRangeEndId] = useState('');
  const [rangePrefixFilter, setRangePrefixFilter] = useState<string>('ALL');
  const [confirmRangeDeleteOpen, setConfirmRangeDeleteOpen] = useState(false);
  const [deletingRange, setDeletingRange] = useState(false);
  const [importing, setImporting] = useState(false);
  const [searchingRemoteId, setSearchingRemoteId] = useState(false);
  const [remoteNotFoundId, setRemoteNotFoundId] = useState<number | null>(null);
  const searchedRemoteIdsRef = useRef<Set<number>>(new Set());

  // Manual column widths for saved vouchers table
  const [savedColWidths, setSavedColWidths] = useState<Record<SavedColKey, number>>(() => {
    try {
      const raw = window.localStorage.getItem(SAVED_COL_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Record<SavedColKey, unknown>>;
        const merged = { ...DEFAULT_SAVED_COL_WIDTHS };
        for (const key of SAVED_COL_ORDER) {
          const val = Number(parsed[key]);
          if (Number.isFinite(val) && val >= 48 && val <= 700) {
            merged[key] = Math.round(val);
          }
        }
        return merged;
      }
    } catch {
      // ignore storage errors
    }
    return { ...DEFAULT_SAVED_COL_WIDTHS };
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(
        SAVED_COL_STORAGE_KEY,
        JSON.stringify(savedColWidths),
      );
    } catch {
      // ignore storage errors
    }
  }, [savedColWidths]);

  const totalSavedTableWidth = useMemo(
    () => SAVED_COL_ORDER.reduce((sum, key) => sum + savedColWidths[key], 0),
    [savedColWidths],
  );

  function startColResize(col: SavedColKey, e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startW = savedColWidths[col];

    const onMove = (ev: MouseEvent) => {
      const nextW = Math.min(
        700,
        Math.max(48, Math.round(startW + (ev.clientX - startX))),
      );
      setSavedColWidths((prev) =>
        prev[col] === nextW ? prev : { ...prev, [col]: nextW },
      );
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.classList.remove('select-none', 'cursor-col-resize');
    };

    document.body.classList.add('select-none', 'cursor-col-resize');
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  function resetColWidth(col: SavedColKey) {
    setSavedColWidths((prev) => ({
      ...prev,
      [col]: DEFAULT_SAVED_COL_WIDTHS[col],
    }));
  }

  // Manual column widths for Evrak Builder table
  const [builderColWidths, setBuilderColWidths] = useState<
    Record<BuilderColKey, number>
  >(() => {
    try {
      const raw = window.localStorage.getItem(BUILDER_COL_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Record<BuilderColKey, unknown>>;
        const merged = { ...DEFAULT_BUILDER_COL_WIDTHS };
        for (const key of BUILDER_COL_ORDER) {
          const val = Number(parsed[key]);
          const minW = key === 'rowNo' ? 28 : 48;
          if (Number.isFinite(val) && val >= minW && val <= 700) {
            merged[key] = Math.round(val);
          }
        }
        return merged;
      }
    } catch {
      // ignore storage errors
    }
    return { ...DEFAULT_BUILDER_COL_WIDTHS };
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(
        BUILDER_COL_STORAGE_KEY,
        JSON.stringify(builderColWidths),
      );
    } catch {
      // ignore storage errors
    }
  }, [builderColWidths]);

  const totalBuilderTableWidth = useMemo(
    () => BUILDER_COL_ORDER.reduce((sum, key) => sum + builderColWidths[key], 0),
    [builderColWidths],
  );

  function startBuilderColResize(col: BuilderColKey, e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startW = builderColWidths[col];
    const minW = col === 'rowNo' ? 28 : 48;

    const onMove = (ev: MouseEvent) => {
      const nextW = Math.min(
        700,
        Math.max(minW, Math.round(startW + (ev.clientX - startX))),
      );
      setBuilderColWidths((prev) =>
        prev[col] === nextW ? prev : { ...prev, [col]: nextW },
      );
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.classList.remove('select-none', 'cursor-col-resize');
    };

    document.body.classList.add('select-none', 'cursor-col-resize');
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  function resetBuilderColWidth(col: BuilderColKey) {
    setBuilderColWidths((prev) => ({
      ...prev,
      [col]: DEFAULT_BUILDER_COL_WIDTHS[col],
    }));
  }

  // Close floating picker on outside click
  useEffect(() => {
    if (!pickerState) return;
    function handleOutside(e: MouseEvent) {
      const target = e.target as HTMLElement;
      if (
        pickerDropdownRef.current?.contains(target) ||
        target.dataset.floatingPickerInput === 'true'
      ) {
        return;
      }
      setPickerState(null);
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [pickerState]);

  // Keep keyboard-highlighted option scrolled into view
  useEffect(() => {
    if (!pickerState) return;
    const btn = pickerOptionRefs.current[pickerState.activeIndex];
    btn?.scrollIntoView({ block: 'nearest' });
  }, [pickerState?.activeIndex, pickerState?.kind, pickerState?.lineKey]);

  // Pre-fill from Hesap Planı into first empty line (or append a new line)
  useEffect(() => {
    if (!prefilledAccount) return;
    if (prefilledAccount.isSelectable === false) {
      onClearPrefilledAccount();
      return;
    }
    const suggestedBa: JournalBA =
      prefilledAccount.code.startsWith('600') || prefilledAccount.apType === 'Pasif'
        ? 'Alacak'
        : 'Borç';

    setLines((prev) => {
      const emptyIdx = prev.findIndex((l) => !l.accountCode.trim() && !l.accountName.trim());
      if (emptyIdx >= 0) {
        const copy = [...prev];
        copy[emptyIdx] = {
          ...copy[emptyIdx],
          accountCode: prefilledAccount.code,
          accountName: prefilledAccount.name,
          ba: suggestedBa,
        };
        return copy;
      }
      return [
        ...prev,
        {
          ...makeDraftLine(suggestedBa, {
            date: voucherDate,
            docNo: headerDocNo,
            description: headerDescription,
            machine: headerMachine,
          }),
          accountCode: prefilledAccount.code,
          accountName: prefilledAccount.name,
        },
      ];
    });
    onClearPrefilledAccount();
  }, [
    prefilledAccount,
    onClearPrefilledAccount,
    voucherDate,
    headerDocNo,
    headerDescription,
    headerMachine,
  ]);

  const parsedFilterId = useMemo(
    () => parseExcelEntryId(entryIdFilter),
    [entryIdFilter],
  );

  async function runRemoteIdSearch(targetEntryNo: number, force = false) {
    if (!onSearchEntryById) return;
    if (force) {
      searchedRemoteIdsRef.current.delete(targetEntryNo);
    }
    if (searchedRemoteIdsRef.current.has(targetEntryNo)) return;
    setSearchingRemoteId(true);
    setRemoteNotFoundId(null);
    try {
      const found = await onSearchEntryById(targetEntryNo);
      searchedRemoteIdsRef.current.add(targetEntryNo);
      setRemoteNotFoundId(found.length === 0 ? targetEntryNo : null);
    } finally {
      setSearchingRemoteId(false);
    }
  }

  useEffect(() => {
    if (!parsedFilterId) {
      setRemoteNotFoundId(null);
      return;
    }
    const targetNo = parsedFilterId.entryNo;
    const alreadyLoaded = journalEntries.some((e) => e.entryNo === targetNo);
    if (alreadyLoaded) {
      setRemoteNotFoundId(null);
      return;
    }
    if (!hasMoreJournalEntries) {
      setRemoteNotFoundId(targetNo);
      return;
    }
    if (!onSearchEntryById || searchedRemoteIdsRef.current.has(targetNo)) {
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!cancelled) {
        void runRemoteIdSearch(targetNo);
      }
    }, 450);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parsedFilterId?.entryNo, hasMoreJournalEntries, journalEntries, onSearchEntryById]);

  // Active machines strictly from İş Makinaları
  const activeMachines = useMemo(() => {
    return machines
      .filter((m) => m.status === 'active' && !m.isDeleted && m.name.trim())
      .sort((a, b) => a.name.localeCompare(b.name, 'tr', { numeric: true }));
  }, [machines]);

  const subUnitOptions = useMemo(() => {
    const set = new Set<string>();
    for (const e of journalEntries) {
      if (e.subUnit) set.add(e.subUnit);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'tr'));
  }, [journalEntries]);

  const usedMachinesInEntries = useMemo(() => {
    const set = new Set<string>();
    for (const e of journalEntries) {
      if (e.machine) set.add(e.machine);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'tr'));
  }, [journalEntries]);

  const selectableChartAccounts = useMemo(
    () => chartAccounts.filter((acc) => acc.isSelectable !== false),
    [chartAccounts],
  );

  const selectableChartAccountsByCode = useMemo(
    () => new Map(selectableChartAccounts.map((acc) => [acc.code, acc])),
    [selectableChartAccounts],
  );

  const accountPickerMatches = useMemo(() => {
    if (!pickerState || pickerState.kind !== 'account') return [];
    const q = pickerState.query.trim().toLocaleLowerCase('tr');
    if (!q) return selectableChartAccounts.slice(0, 40);
    const out: ChartAccount[] = [];
    for (const acc of selectableChartAccounts) {
      const hay = `${acc.code} ${acc.name} ${acc.shortCode}`.toLocaleLowerCase('tr');
      if (hay.includes(q)) {
        out.push(acc);
        if (out.length >= 50) break;
      }
    }
    return out;
  }, [selectableChartAccounts, pickerState]);

  const machinePickerMatches = useMemo(() => {
    if (
      !pickerState ||
      (pickerState.kind !== 'headerMachine' && pickerState.kind !== 'lineMachine')
    ) {
      return [];
    }
    const q = pickerState.query.trim().toLocaleLowerCase('tr');
    if (!q) return activeMachines;
    return activeMachines.filter((m) =>
      m.name.toLocaleLowerCase('tr').includes(q),
    );
  }, [activeMachines, pickerState]);

  const subUnitPickerMatches = useMemo(() => {
    if (!pickerState || pickerState.kind !== 'lineSubUnit') return [];
    const q = pickerState.query.trim().toLocaleLowerCase('tr');
    if (!q) return subUnitOptions.slice(0, 40);
    return subUnitOptions
      .filter((su) => su.toLocaleLowerCase('tr').includes(q))
      .slice(0, 40);
  }, [subUnitOptions, pickerState]);

  const pickerTotalCount = useMemo(() => {
    if (!pickerState) return 0;
    if (pickerState.kind === 'account') return accountPickerMatches.length;
    if (pickerState.kind === 'lineSubUnit') return subUnitPickerMatches.length;
    return machinePickerMatches.length;
  }, [
    pickerState,
    accountPickerMatches.length,
    machinePickerMatches.length,
    subUnitPickerMatches.length,
  ]);

  // Live voucher totals
  const voucherStats = useMemo(() => {
    let debit = 0;
    let credit = 0;
    let base = 0;
    let vat = 0;
    for (const l of lines) {
      const t = getLineTotal(l);
      if (l.ba === 'Borç') debit = cleanAmount(debit + t);
      else credit = cleanAmount(credit + t);
      base = cleanAmount(base + parseNum(l.baseAmountStr));
      vat = cleanAmount(vat + parseNum(l.vatAmountStr));
    }
    const diff = cleanSignedAmount(debit - credit);
    const isBalanced = debit > 0 && credit > 0 && Math.abs(diff) < 0.01;
    return { debit, credit, diff, base, vat, isBalanced };
  }, [lines]);

  // Group saved entries by (idPrefix + entryNo) for editing/deleting whole vouchers
  const entriesByVoucherKey = useMemo(() => {
    const map = new Map<string, JournalEntry[]>();
    for (const e of journalEntries) {
      const k = getVoucherKey(e.entryNo, e.idPrefix);
      const arr = map.get(k) ?? [];
      arr.push(e);
      map.set(k, arr);
    }
    return map;
  }, [journalEntries]);

  const voucherCreatedAtByKey = useMemo(() => {
    const map = new Map<string, { ms: number; formatted: string }>();
    for (const [k, docs] of entriesByVoucherKey.entries()) {
      let earliestMs: number | null = null;
      for (const d of docs) {
        const ms = toTimestampMillis(d.createdAt);
        if (ms !== null && (earliestMs === null || ms < earliestMs)) {
          earliestMs = ms;
        }
      }
      if (earliestMs !== null) {
        map.set(k, {
          ms: earliestMs,
          formatted: formatDateTimeTR(earliestMs),
        });
      }
    }
    return map;
  }, [entriesByVoucherKey]);

  const nextEntryNoForPrefix = useMemo(() => {
    const computed = getNextEntryNoForPrefix(journalEntries, userIdPrefix);
    return computed > 0 ? computed : nextEntryNo;
  }, [journalEntries, userIdPrefix, nextEntryNo]);

  function openPicker(
    kind: PickerKind,
    query: string,
    el: HTMLInputElement,
    lineKey?: string,
  ) {
    const rect = el.getBoundingClientRect();
    const width =
      kind === 'account'
        ? Math.min(440, Math.max(320, rect.width + 120))
        : Math.min(380, Math.max(230, rect.width + 80));
    const maxLeft = Math.max(12, window.innerWidth - width - 16);
    const estimatedHeight = 250;
    const flipUp =
      rect.bottom + estimatedHeight > window.innerHeight && rect.top > estimatedHeight;
    const top = flipUp ? Math.max(12, rect.top - estimatedHeight - 4) : rect.bottom + 4;
    setPickerState({
      kind,
      lineKey,
      query,
      top,
      left: Math.min(rect.left, maxLeft),
      width,
      activeIndex: 0,
    });
  }

  function updateLine(lineKey: string, patch: Partial<DraftLine>) {
    setLines((prev) =>
      prev.map((l) => (l.key === lineKey ? { ...l, ...patch } : l)),
    );
    setFormWarning('');
  }

  function selectAccountForLine(lineKey: string, acc: ChartAccount) {
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== lineKey) return l;
        const vatAllowed = acc.apType === 'Gel/Gid';
        const dueDateAllowed = isAccountGroup05(acc);
        const prevVat = parseNum(l.vatAmountStr);
        const nextDueDate = dueDateAllowed ? l.dueDate : '';
        if (!vatAllowed && prevVat > 0) {
          const base = parseNum(l.baseAmountStr);
          const total = parseNum(l.totalAmountStr);
          const nextAmount = base > 0 ? base : total;
          return {
            ...l,
            accountCode: acc.code,
            accountName: acc.name,
            dueDate: nextDueDate,
            vatAmountStr: '',
            baseAmountStr: nextAmount > 0 ? formatInputNum(nextAmount) : '',
            totalAmountStr: nextAmount > 0 ? formatInputNum(nextAmount) : '',
          };
        }
        return {
          ...l,
          accountCode: acc.code,
          accountName: acc.name,
          dueDate: nextDueDate,
        };
      }),
    );
    setPickerState(null);
    setFormWarning('');
  }

  function selectPickerItem(index: number) {
    if (!pickerState) return;
    if (pickerState.kind === 'account' && pickerState.lineKey) {
      const acc = accountPickerMatches[index];
      if (acc) selectAccountForLine(pickerState.lineKey, acc);
    } else if (pickerState.kind === 'headerMachine') {
      const m = machinePickerMatches[index];
      if (m) {
        applyHeaderMachine(m.name);
        setPickerState(null);
      }
    } else if (pickerState.kind === 'lineMachine' && pickerState.lineKey) {
      const m = machinePickerMatches[index];
      if (m) {
        updateLine(pickerState.lineKey, { machine: m.name });
        setPickerState(null);
      }
    } else if (pickerState.kind === 'lineSubUnit' && pickerState.lineKey) {
      const su = subUnitPickerMatches[index];
      if (su) {
        updateLine(pickerState.lineKey, { subUnit: su });
        setPickerState(null);
      }
    }
  }

  function handlePickerKeyDown(
    e: React.KeyboardEvent<HTMLInputElement>,
    kind: PickerKind,
    currentQuery: string,
    lineKey?: string,
  ) {
    const isSamePicker =
      pickerState &&
      pickerState.kind === kind &&
      pickerState.lineKey === lineKey;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isSamePicker) {
        openPicker(kind, currentQuery, e.currentTarget, lineKey);
        return;
      }
      if (pickerTotalCount > 0) {
        setPickerState((prev) =>
          prev
            ? {
                ...prev,
                activeIndex: Math.min(pickerTotalCount - 1, prev.activeIndex + 1),
              }
            : prev,
        );
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isSamePicker) {
        openPicker(kind, currentQuery, e.currentTarget, lineKey);
        return;
      }
      if (pickerTotalCount > 0) {
        setPickerState((prev) =>
          prev
            ? {
                ...prev,
                activeIndex: Math.max(0, prev.activeIndex - 1),
              }
            : prev,
        );
      }
    } else if (e.key === 'Enter' && isSamePicker && pickerTotalCount > 0) {
      e.preventDefault();
      const idx = Math.min(pickerState.activeIndex, pickerTotalCount - 1);
      selectPickerItem(idx);
    } else if (e.key === 'Escape' && isSamePicker) {
      e.preventDefault();
      setPickerState(null);
    } else if (e.key === 'Tab' && isSamePicker) {
      setPickerState(null);
    }
  }

  function handleCodeChange(
    line: DraftLine,
    val: string,
    el: HTMLInputElement,
  ) {
    const exact = selectableChartAccountsByCode.get(val.trim());
    const prevVat = parseNum(line.vatAmountStr);
    const dueDateAllowed = isAccountGroup05(exact);
    const nextDueDate = dueDateAllowed ? line.dueDate : '';
    if ((!exact || exact.apType !== 'Gel/Gid') && prevVat > 0) {
      const base = parseNum(line.baseAmountStr);
      const total = parseNum(line.totalAmountStr);
      const nextAmount = base > 0 ? base : total;
      updateLine(line.key, {
        accountCode: val,
        accountName: exact ? exact.name : line.accountName,
        dueDate: nextDueDate,
        vatAmountStr: '',
        baseAmountStr: nextAmount > 0 ? formatInputNum(nextAmount) : '',
        totalAmountStr: nextAmount > 0 ? formatInputNum(nextAmount) : '',
      });
    } else {
      updateLine(line.key, {
        accountCode: val,
        accountName: exact ? exact.name : line.accountName,
        ...(nextDueDate !== line.dueDate ? { dueDate: nextDueDate } : {}),
      });
    }
    openPicker('account', val, el, line.key);
  }

  function handleNameChange(
    line: DraftLine,
    val: string,
    el: HTMLInputElement,
  ) {
    const matched = getMatchedChartAccount(line.accountCode, val);
    const prevVat = parseNum(line.vatAmountStr);
    const dueDateAllowed = isAccountGroup05(matched);
    const nextDueDate = dueDateAllowed ? line.dueDate : '';
    if ((!matched || matched.apType !== 'Gel/Gid') && prevVat > 0) {
      const base = parseNum(line.baseAmountStr);
      const total = parseNum(line.totalAmountStr);
      const nextAmount = base > 0 ? base : total;
      updateLine(line.key, {
        accountName: val,
        dueDate: nextDueDate,
        vatAmountStr: '',
        baseAmountStr: nextAmount > 0 ? formatInputNum(nextAmount) : '',
        totalAmountStr: nextAmount > 0 ? formatInputNum(nextAmount) : '',
      });
    } else {
      updateLine(line.key, {
        accountName: val,
        ...(nextDueDate !== line.dueDate ? { dueDate: nextDueDate } : {}),
      });
    }
    openPicker('account', val, el, line.key);
  }

  function handleBaseChange(line: DraftLine, val: string) {
    const base = parseNum(val);
    const vat = parseNum(line.vatAmountStr);
    const sum = cleanAmount(base + vat);
    updateLine(line.key, {
      baseAmountStr: val,
      totalAmountStr: sum > 0 ? formatInputNum(sum) : '',
    });
  }

  function handleVatChange(line: DraftLine, val: string) {
    if (!isVatAllowedForLine(line.accountCode, line.accountName)) return;
    const base = parseNum(line.baseAmountStr);
    const vat = parseNum(val);
    const sum = cleanAmount(base + vat);
    updateLine(line.key, {
      vatAmountStr: val,
      totalAmountStr: sum > 0 ? formatInputNum(sum) : '',
    });
  }

  function handleTotalChange(line: DraftLine, val: string) {
    const total = parseNum(val);
    const vat = parseNum(line.vatAmountStr);
    const nextBase = total > 0 ? cleanAmount(total - vat) : 0;
    updateLine(line.key, {
      totalAmountStr: val,
      baseAmountStr: total > 0 ? formatInputNum(nextBase) : '',
    });
  }

  function applyLineVatRate(line: DraftLine, rate: number) {
    if (!isVatAllowedForLine(line.accountCode, line.accountName)) return;
    const base = parseNum(line.baseAmountStr);
    const total = parseNum(line.totalAmountStr);
    if (base > 0) {
      const vat = round2(base * (rate / 100));
      const sum = round2(base + vat);
      updateLine(line.key, {
        vatAmountStr: formatInputNum(vat),
        totalAmountStr: formatInputNum(sum),
      });
    } else if (total > 0) {
      const computedBase = round2(total / (1 + rate / 100));
      const vat = round2(total - computedBase);
      updateLine(line.key, {
        baseAmountStr: formatInputNum(computedBase),
        vatAmountStr: formatInputNum(vat),
      });
    }
  }

  function addRow() {
    const autoBa: JournalBA =
      voucherStats.diff > 0.009
        ? 'Alacak'
        : voucherStats.diff < -0.009
          ? 'Borç'
          : lines.length % 2 === 0
            ? 'Borç'
            : 'Alacak';
    setLines((prev) => [
      ...prev,
      makeDraftLine(autoBa, {
        date: voucherDate,
        docNo: headerDocNo,
        description: headerDescription,
        machine: headerMachine,
        subUnit: prev[prev.length - 1]?.subUnit ?? '',
      }),
    ]);
    setFormWarning('');
  }

  function balanceDifferenceIntoLine(line: DraftLine) {
    const othersDebit = lines.reduce(
      (s, l) =>
        l.key !== line.key && l.ba === 'Borç' ? cleanAmount(s + getLineTotal(l)) : s,
      0,
    );
    const othersCredit = lines.reduce(
      (s, l) =>
        l.key !== line.key && l.ba === 'Alacak' ? cleanAmount(s + getLineTotal(l)) : s,
      0,
    );
    const needed =
      line.ba === 'Borç'
        ? cleanSignedAmount(othersCredit - othersDebit)
        : cleanSignedAmount(othersDebit - othersCredit);
    if (needed <= 0) return;
    const vat = parseNum(line.vatAmountStr);
    const base = cleanAmount(needed - vat);
    updateLine(line.key, {
      baseAmountStr: formatInputNum(base),
      totalAmountStr: formatInputNum(needed),
    });
  }

  function removeRow(lineKey: string) {
    if (lines.length <= 2) {
      setFormWarning('Evrakta en az 2 satır (Borç ve Alacak) bulunmalıdır.');
      return;
    }
    setLines((prev) => prev.filter((l) => l.key !== lineKey));
    setFormWarning('');
  }

  function stepLinePeriod(line: DraftLine, deltaMonths: number) {
    const baseYm = /^\d{4}-(0[1-9]|1[0-2])$/.test(line.period.trim())
      ? line.period.trim()
      : /^\d{4}-\d{2}-\d{2}$/.test(line.date)
        ? line.date.slice(0, 7)
        : /^\d{4}-\d{2}-\d{2}$/.test(voucherDate)
          ? voucherDate.slice(0, 7)
          : getCurrentPeriodYM();
    const nextYm = shiftPeriodYM(baseYm, deltaMonths);
    const dateYm = (line.date || voucherDate).slice(0, 7);
    updateLine(line.key, {
      period: nextYm,
      periodCustomized: nextYm !== dateYm,
    });
  }

  function applyHeaderDate(nextDate: string) {
    setVoucherDate(nextDate);
    const nextPeriod = /^\d{4}-\d{2}-\d{2}$/.test(nextDate)
      ? nextDate.slice(0, 7)
      : null;
    setLines((prev) =>
      prev.map((l) => {
        const prevDateYm = /^\d{4}-\d{2}-\d{2}$/.test(l.date)
          ? l.date.slice(0, 7)
          : '';
        const shouldSyncPeriod =
          nextPeriod !== null &&
          (!l.periodCustomized ||
            !l.period.trim() ||
            l.period.trim() === prevDateYm);
        return {
          ...l,
          date: nextDate,
          ...(shouldSyncPeriod
            ? { period: nextPeriod, periodCustomized: false }
            : {}),
        };
      }),
    );
  }

  function applyHeaderDocNo(nextDoc: string) {
    setHeaderDocNo(nextDoc);
    setLines((prev) =>
      prev.map((l) => (l.docNo === headerDocNo || !l.docNo ? { ...l, docNo: nextDoc } : l)),
    );
  }

  function applyHeaderDescription(nextDesc: string) {
    setHeaderDescription(nextDesc);
    setLines((prev) =>
      prev.map((l) =>
        l.description === headerDescription || !l.description
          ? { ...l, description: nextDesc }
          : l,
      ),
    );
  }

  function applyHeaderMachine(nextMachine: string) {
    setHeaderMachine(nextMachine);
    setLines((prev) =>
      prev.map((l) =>
        l.machine === headerMachine || !l.machine ? { ...l, machine: nextMachine } : l,
      ),
    );
  }

  function resetVoucher(keepDate = true) {
    const d = keepDate ? voucherDate : todayISO();
    setEditingVoucher(null);
    if (!keepDate) {
      setVoucherDate(d);
    }
    setHeaderDocNo('');
    setHeaderDescription('');
    setLines([
      makeDraftLine('Borç', {
        date: d,
        docNo: '',
        description: '',
        machine: headerMachine,
      }),
      makeDraftLine('Alacak', {
        date: d,
        docNo: '',
        description: '',
        machine: headerMachine,
      }),
    ]);
    setFormWarning('');
  }

  function clearNewVoucherForm() {
    const today = todayISO();
    setEditingVoucher(null);
    setVoucherDate(today);
    setHeaderDocNo('');
    setHeaderDescription('');
    setHeaderMachine('');
    setLines([
      makeDraftLine('Borç', {
        date: today,
        docNo: '',
        description: '',
        machine: '',
      }),
      makeDraftLine('Alacak', {
        date: today,
        docNo: '',
        description: '',
        machine: '',
      }),
    ]);
    setPickerState(null);
    setFormWarning('');
  }

  function startEditVoucher(entryNo: number, idPrefix?: string) {
    if (!permissions.canEdit) return;
    const cleanPrefix = (idPrefix ?? '').trim();
    const voucherDocs = entriesByVoucherKey.get(getVoucherKey(entryNo, cleanPrefix));
    if (!voucherDocs || voucherDocs.length === 0) return;

    const first = voucherDocs[0];
    const allSameDesc = voucherDocs.every(
      (d) => d.description === first.description,
    );
    setEditingVoucher({
      entryNo,
      idPrefix: (first.idPrefix ?? cleanPrefix).trim(),
    });
    setVoucherDate(first.date);
    setHeaderDocNo(first.docNo);
    setHeaderDescription(allSameDesc ? first.description : '');
    setHeaderMachine(first.machine || '');
    setLines(
      voucherDocs.map((e) => {
        const fallbackYm = /^\d{4}-\d{2}-\d{2}$/.test(e.date)
          ? e.date.slice(0, 7)
          : getCurrentPeriodYM();
        const entryPeriod =
          e.period && /^\d{4}-(0[1-9]|1[0-2])$/.test(e.period)
            ? e.period
            : fallbackYm;
        return {
          key: e.id,
          date: e.date,
          period: entryPeriod,
          periodCustomized: entryPeriod !== fallbackYm,
          docNo: e.docNo,
          accountCode: e.accountCode,
          accountName: e.accountName,
          ba: e.ba,
          description: e.description,
          machine: e.machine,
          baseAmountStr: formatInputNum(e.baseAmount),
          vatAmountStr: formatInputNum(e.vatAmount),
          totalAmountStr: formatInputNum(e.totalAmount),
          dueDate: e.dueDate,
          subUnit: e.subUnit,
        };
      }),
    );
    setFormWarning('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function duplicateVoucherToNew(entryNo: number, idPrefix?: string) {
    if (!permissions.canCreate) return;
    const cleanPrefix = (idPrefix ?? '').trim();
    const voucherDocs = entriesByVoucherKey.get(getVoucherKey(entryNo, cleanPrefix));
    if (!voucherDocs || voucherDocs.length === 0) return;

    const first = voucherDocs[0];
    const allSameDesc = voucherDocs.every(
      (d) => d.description === first.description,
    );
    const stamp = Date.now();
    setEditingVoucher(null);
    setVoucherDate(first.date);
    setHeaderDocNo(first.docNo);
    setHeaderDescription(allSameDesc ? first.description : '');
    setHeaderMachine(first.machine || '');
    setLines(
      voucherDocs.map((e, lineIdx) => {
        const fallbackYm = /^\d{4}-\d{2}-\d{2}$/.test(e.date)
          ? e.date.slice(0, 7)
          : getCurrentPeriodYM();
        const entryPeriod =
          e.period && /^\d{4}-(0[1-9]|1[0-2])$/.test(e.period)
            ? e.period
            : fallbackYm;
        return {
          key: `dup_${stamp}_${lineIdx}_${Math.random().toString(36).slice(2, 7)}`,
          date: e.date,
          period: entryPeriod,
          periodCustomized: entryPeriod !== fallbackYm,
          docNo: e.docNo,
          accountCode: e.accountCode,
          accountName: e.accountName,
          ba: e.ba,
          description: e.description,
          machine: e.machine,
          baseAmountStr: formatInputNum(e.baseAmount),
          vatAmountStr: formatInputNum(e.vatAmount),
          totalAmountStr: formatInputNum(e.totalAmount),
          dueDate: e.dueDate,
          subUnit: e.subUnit,
        };
      }),
    );
    setFormWarning('');
    onToast(
      `Evrak ${formatEntryId(entryNo, (first.idPrefix ?? cleanPrefix).trim(), true)} kopyası yeni evrak formuna aktarıldı.`,
    );
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function getMatchedChartAccount(
    accountCode: string,
    accountName: string,
  ): ChartAccount | undefined {
    const code = accountCode.trim();
    const nameLower = accountName.trim().toLowerCase();
    return (
      (code ? chartAccountsByCode.get(code) : undefined) ??
      (nameLower
        ? chartAccounts.find((a) => a.name.trim().toLowerCase() === nameLower)
        : undefined)
    );
  }

  function isAccountGroup05(acc: ChartAccount | undefined): boolean {
    if (!acc) return false;
    const g = (acc.group || '').trim();
    return g === '05' || g === '5';
  }

  function isGroup05Account(accountCode: string, accountName: string): boolean {
    return isAccountGroup05(getMatchedChartAccount(accountCode, accountName));
  }

  function isVatAllowedForLine(accountCode: string, accountName: string): boolean {
    const matched = getMatchedChartAccount(accountCode, accountName);
    return matched?.apType === 'Gel/Gid';
  }

  async function handleSaveVoucher(e: React.FormEvent) {
    e.preventDefault();
    if (editingVoucher !== null && !permissions.canEdit) return;
    if (editingVoucher === null && !permissions.canCreate) return;

    // 1. Validate every row has account, valid period, dueDate (for group 05) & positive amount
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      const rowNum = i + 1;
      if (!l.date) {
        setFormWarning(`${rowNum}. satırda tarih eksik.`);
        return;
      }
      const trimmedPeriod = l.period.trim();
      if (trimmedPeriod && !/^\d{4}-(0[1-9]|1[0-2])$/.test(trimmedPeriod)) {
        setFormWarning(
          `${rowNum}. satırda Dönem YYYY-AA formatında olmalıdır (ör. 2026-11).`,
        );
        return;
      }
      if (!l.accountCode.trim() || !l.accountName.trim()) {
        setFormWarning(`${rowNum}. satırda Hesap Kodu ve Hesap Adı seçilmelidir.`);
        return;
      }
      const matchedChartAcc =
        chartAccountsByCode.get(l.accountCode.trim()) ??
        chartAccounts.find(
          (a) =>
            a.name.trim().toLowerCase() === l.accountName.trim().toLowerCase(),
        );
      if (matchedChartAcc && matchedChartAcc.isSelectable === false) {
        const originalLines =
          editingVoucher !== null
            ? entriesByVoucherKey.get(
                getVoucherKey(editingVoucher.entryNo, editingVoucher.idPrefix),
              ) ?? []
            : [];
        const wasOriginalLineAccount = originalLines.some(
          (orig) =>
            orig.accountCode.trim() === matchedChartAcc.code &&
            orig.accountName.trim().toLowerCase() ===
              l.accountName.trim().toLowerCase(),
        );
        if (!wasOriginalLineAccount) {
          setFormWarning(
            `Uyarı: ${rowNum}. satırdaki "${matchedChartAcc.code} - ${matchedChartAcc.name}" hesabı "Seçilemez" grubunda olduğu için hareketlerde seçilemez.`,
          );
          return;
        }
      }
      if (isGroup05Account(l.accountCode, l.accountName) && !l.dueDate.trim()) {
        setFormWarning(
          `Uyarı: ${rowNum}. satırdaki "${l.accountName.trim()}" hesabının grup kodu 05 olduğu için vade tarihi yazılması zorunludur. Evrak kaydedilmedi.`,
        );
        return;
      }
      if (!isGroup05Account(l.accountCode, l.accountName) && l.dueDate.trim()) {
        const originalLines =
          editingVoucher !== null
            ? entriesByVoucherKey.get(
                getVoucherKey(editingVoucher.entryNo, editingVoucher.idPrefix),
              ) ?? []
            : [];
        const wasOriginalDueDateLine =
          editingVoucher !== null &&
          originalLines.some(
            (orig) =>
              orig.accountCode.trim() === l.accountCode.trim() &&
              orig.dueDate.trim() === l.dueDate.trim(),
          );
        if (!wasOriginalDueDateLine) {
          setFormWarning(
            `Uyarı: ${rowNum}. satırdaki "${l.accountCode.trim()} - ${l.accountName.trim()}" hesabının grup kodu 05 olmadığı için vade tarihi girilemez.`,
          );
          return;
        }
      }
      const vatNum = parseNum(l.vatAmountStr);
      if (vatNum > 0 && !isVatAllowedForLine(l.accountCode, l.accountName)) {
        const originalLines =
          editingVoucher !== null
            ? entriesByVoucherKey.get(
                getVoucherKey(editingVoucher.entryNo, editingVoucher.idPrefix),
              ) ?? []
            : [];
        const wasOriginalVatLine =
          editingVoucher !== null &&
          originalLines.some(
            (orig) =>
              orig.accountCode.trim() === l.accountCode.trim() &&
              Math.abs(orig.vatAmount - vatNum) < 0.01,
          );
        if (!wasOriginalVatLine) {
          setFormWarning(
            `Uyarı: ${rowNum}. satırdaki "${l.accountCode.trim()} - ${l.accountName.trim()}" hesabının A/P grubu "Gel/Gid" olmadığı için KDV tutarı girilemez.`,
          );
          return;
        }
      }
      if (getLineTotal(l) <= 0) {
        setFormWarning(`${rowNum}. satırda Matrah veya Toplam Tutar 0’dan büyük olmalıdır.`);
        return;
      }
    }

    // 2. Validate Borç == Alacak equality
    const { debit, credit, diff } = voucherStats;
    if (debit <= 0 || credit <= 0) {
      setFormWarning(
        'Uyarı: Evrakın kaydedilebilmesi için hem Borç hem Alacak satırlarında tutar bulunmalıdır.',
      );
      return;
    }

    if (Math.abs(diff) >= 0.01) {
      setFormWarning(
        `Uyarı: Borç toplamı (${formatNumber(debit)} TL) ile Alacak toplamı (${formatNumber(credit)} TL) eşit değil! Fark: ${formatNumber(Math.abs(diff))} TL. Kaydetmek için toplamları eşitleyin.`,
      );
      return;
    }

    const normalizedPrefix =
      editingVoucher !== null
        ? editingVoucher.idPrefix
        : userIdPrefix.trim();

    const payloadLines: JournalVoucherLineInput[] = lines.map((l) => {
      const base = parseNum(l.baseAmountStr);
      const vat = parseNum(l.vatAmountStr);
      const total = getLineTotal(l);
      const effectiveBase = base > 0 ? base : cleanAmount(total - vat);
      const cleanSubUnit = l.subUnit.trim().replace(/^-+/, '');
      const effectiveDate = l.date || voucherDate;
      const effectivePeriod = /^\d{4}-(0[1-9]|1[0-2])$/.test(l.period.trim())
        ? l.period.trim()
        : effectiveDate.slice(0, 7);
      return {
        date: effectiveDate,
        period: effectivePeriod,
        idPrefix: normalizedPrefix,
        docNo: headerDocNo.trim(),
        accountCode: l.accountCode.trim(),
        accountName: l.accountName.trim(),
        ba: l.ba,
        description: l.description,
        machine: l.machine,
        baseAmount: effectiveBase,
        vatAmount: vat,
        totalAmount: total,
        dueDate: l.dueDate,
        subUnit: cleanSubUnit,
      };
    });

    setSaving(true);
    setFormWarning('');
    try {
      if (editingVoucher !== null) {
        const existingDocs =
          entriesByVoucherKey.get(
            getVoucherKey(editingVoucher.entryNo, editingVoucher.idPrefix),
          ) ?? [];
        if (existingDocs.length > payloadLines.length && !permissions.canDelete) {
          setFormWarning('Mevcut satır azaltmak için silme yetkiniz bulunmuyor.');
          setSaving(false);
          return;
        }
        await updateJournalVoucher(
          ownerId,
          editingVoucher.entryNo,
          existingDocs,
          payloadLines,
        );
        const removedIds = existingDocs.map((d) => d.id);
        const optimisticReplacement: JournalEntry[] = payloadLines.map((pl, idx) => ({
          id: existingDocs[idx]?.id ?? `temp_${editingVoucher.entryNo}_${idx}`,
          ownerId,
          entryNo: editingVoucher.entryNo,
          lineOrder: idx + 1,
          ...pl,
          createdAt: existingDocs[idx]?.createdAt ?? new Date(),
          updatedAt: new Date(),
        }));
        await onJournalMutated?.({ removedIds, optimisticReplacement });
        onToast(
          `Evrak ${formatEntryId(editingVoucher.entryNo, normalizedPrefix, true)} (${payloadLines.length} satır · ${formatNumber(debit)} TL) güncellendi.`,
        );
        resetVoucher(true);
      } else {
        const assignedNo = nextEntryNoForPrefix;
        await createJournalVoucher(ownerId, assignedNo, payloadLines);
        await onJournalMutated?.();
        onToast(
          `Evrak ${formatEntryId(assignedNo, normalizedPrefix, true)} (${payloadLines.length} satır · ${formatNumber(debit)} TL) tek ID ile kaydedildi.`,
        );
        resetVoucher(true);
      }
    } catch (err) {
      setFormWarning(
        err instanceof Error
          ? err.message
          : 'Evrak kaydedilirken bir hata oluştu.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteVoucher(entryNo: number, idPrefix?: string) {
    if (!permissions.canDelete) return;
    const vk = getVoucherKey(entryNo, idPrefix);
    const docs = entriesByVoucherKey.get(vk) ?? [];
    if (docs.length === 0) return;
    const prefix = docs[0]?.idPrefix ?? idPrefix;
    const deletedIds = docs.map((d) => d.id);
    await deleteJournalVoucher(deletedIds);
    await onJournalMutated?.({ removedIds: deletedIds });
    setConfirmDeleteVoucherKey(null);
    if (
      editingVoucher &&
      getVoucherKey(editingVoucher.entryNo, editingVoucher.idPrefix) === vk
    ) {
      resetVoucher(true);
    }
    onToast(`Evrak ${formatEntryId(entryNo, prefix, true)} (${docs.length} satır) silindi.`);
  }

  const distinctEntryPrefixes = useMemo(() => {
    const set = new Set<string>();
    for (const e of journalEntries) {
      set.add((e.idPrefix ?? '').trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'tr', { numeric: true }));
  }, [journalEntries]);

  const rangeMatchInfo = useMemo(() => {
    const parseIdPart = (raw: string) => {
      const cleaned = raw.trim().replace(/^#+/, '').trim();
      if (!cleaned) return null;
      const m = cleaned.match(/^(.*?)(\d+)$/);
      if (!m) return { invalid: true as const };
      const num = Number(m[2]);
      if (!Number.isInteger(num) || num < 1) return { invalid: true as const };
      return {
        invalid: false as const,
        prefix: m[1].trim(),
        num,
      };
    };

    const startTrim = rangeStartId.trim();
    const endTrim = rangeEndId.trim();
    if (!startTrim && !endTrim) {
      return {
        ready: false,
        error: '',
        entries: [] as JournalEntry[],
        voucherCount: 0,
        rangeLabel: '',
      };
    }

    const startParsed = parseIdPart(startTrim);
    const endParsed = parseIdPart(endTrim);

    if (!startParsed || !endParsed) {
      return {
        ready: false,
        error: 'Başlangıç ve Bitiş ID alanlarının ikisini de doldurun.',
        entries: [] as JournalEntry[],
        voucherCount: 0,
        rangeLabel: '',
      };
    }

    if (startParsed.invalid || endParsed.invalid) {
      return {
        ready: false,
        error: 'Geçerli bir Evrak ID girin (ör. 1, 25 veya KM-10).',
        entries: [] as JournalEntry[],
        voucherCount: 0,
        rangeLabel: '',
      };
    }

    if (
      startParsed.prefix &&
      endParsed.prefix &&
      startParsed.prefix !== endParsed.prefix
    ) {
      return {
        ready: false,
        error: `Başlangıç (${startParsed.prefix}) ve Bitiş (${endParsed.prefix}) ID başlıkları farklı olamaz.`,
        entries: [] as JournalEntry[],
        voucherCount: 0,
        rangeLabel: '',
      };
    }

    if (startParsed.num > endParsed.num) {
      return {
        ready: false,
        error: 'Başlangıç ID numarası Bitiş ID numarasından büyük olamaz.',
        entries: [] as JournalEntry[],
        voucherCount: 0,
        rangeLabel: '',
      };
    }

    const explicitPrefix = startParsed.prefix || endParsed.prefix;
    const effectiveFilter = explicitPrefix
      ? explicitPrefix
      : rangePrefixFilter === 'ALL'
        ? null
        : rangePrefixFilter;

    const matched = journalEntries.filter((e) => {
      if (e.entryNo < startParsed.num || e.entryNo > endParsed.num) return false;
      if (effectiveFilter !== null && (e.idPrefix ?? '').trim() !== effectiveFilter) {
        return false;
      }
      return true;
    });

    const voucherKeys = new Set<string>();
    for (const e of matched) {
      voucherKeys.add(getVoucherKey(e.entryNo, e.idPrefix));
    }

    const labelPrefix = effectiveFilter ?? '';
    const rangeLabel = `${formatEntryId(startParsed.num, labelPrefix, true)} – ${formatEntryId(endParsed.num, labelPrefix, true)}`;

    return {
      ready: true,
      error: '',
      entries: matched,
      voucherCount: voucherKeys.size,
      rangeLabel,
    };
  }, [journalEntries, rangeStartId, rangeEndId, rangePrefixFilter]);

  async function handleConfirmRangeDelete() {
    if (
      !permissions.canDelete ||
      deletingRange ||
      !rangeMatchInfo.ready ||
      rangeMatchInfo.entries.length === 0
    ) {
      return;
    }

    setDeletingRange(true);
    try {
      const ids = rangeMatchInfo.entries.map((e) => e.id);
      const deletedVoucherCount = rangeMatchInfo.voucherCount;
      const deletedLabel = rangeMatchInfo.rangeLabel;
      const editingWasDeleted =
        editingVoucher !== null &&
        rangeMatchInfo.entries.some(
          (e) =>
            getVoucherKey(e.entryNo, e.idPrefix) ===
            getVoucherKey(editingVoucher.entryNo, editingVoucher.idPrefix),
        );

      await deleteJournalVoucher(ids);
      await onJournalMutated?.({ removedIds: ids });
      setConfirmRangeDeleteOpen(false);
      setConfirmDeleteVoucherKey(null);
      setRangeStartId('');
      setRangeEndId('');
      if (editingWasDeleted) {
        resetVoucher(true);
      }
      onToast(
        `${deletedLabel} aralığındaki ${deletedVoucherCount} evrak (${ids.length} satır) silindi.`,
      );
    } catch (err) {
      onToast(
        err instanceof Error
          ? err.message
          : 'ID aralığı silinirken bir hata oluştu.',
      );
    } finally {
      setDeletingRange(false);
    }
  }

  // Filter & Sort saved entries
  const filteredEntries = useMemo(() => {
    const idQuery = entryIdFilter.trim().toLocaleLowerCase('tr');
    const q = search.trim().toLocaleLowerCase('tr');
    const list = journalEntries.filter((e) => {
      if (machineFilter !== 'ALL' && e.machine !== machineFilter) return false;
      if (dateFrom && e.date < dateFrom) return false;
      if (dateTo && e.date > dateTo) return false;
      if (idQuery) {
        const formattedId = formatEntryId(e.entryNo, e.idPrefix);
        const idHay = `${e.entryNo} ${formattedId} #${formattedId}`.toLocaleLowerCase('tr');
        if (!idHay.includes(idQuery)) return false;
      }
      if (q) {
        const hay = `${e.docNo} ${e.accountCode} ${e.accountName} ${e.description}`.toLocaleLowerCase(
          'tr',
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'entryNo') {
        cmp = a.entryNo - b.entryNo;
        if (cmp === 0) {
          cmp = (a.idPrefix ?? '')
            .trim()
            .localeCompare((b.idPrefix ?? '').trim(), 'tr', { numeric: true });
        }
      } else if (sortKey === 'date') {
        cmp = a.date.localeCompare(b.date);
      } else if (sortKey === 'accountCode') {
        cmp = a.accountCode.localeCompare(b.accountCode, 'tr', { numeric: true });
      } else if (sortKey === 'totalAmount') {
        cmp = a.totalAmount - b.totalAmount;
      } else if (sortKey === 'dueDate') {
        cmp = (a.dueDate || '9999-99-99').localeCompare(
          b.dueDate || '9999-99-99',
        );
      } else if (sortKey === 'createdAt') {
        const ams =
          voucherCreatedAtByKey.get(getVoucherKey(a.entryNo, a.idPrefix))?.ms ??
          toTimestampMillis(a.createdAt) ??
          0;
        const bms =
          voucherCreatedAtByKey.get(getVoucherKey(b.entryNo, b.idPrefix))?.ms ??
          toTimestampMillis(b.createdAt) ??
          0;
        cmp = ams - bms;
      }
      if (cmp !== 0) return sortDir === 'asc' ? cmp : -cmp;
      const vkA = getVoucherKey(a.entryNo, a.idPrefix);
      const vkB = getVoucherKey(b.entryNo, b.idPrefix);
      if (vkA !== vkB) {
        return sortDir === 'asc'
          ? vkA.localeCompare(vkB, 'tr', { numeric: true })
          : vkB.localeCompare(vkA, 'tr', { numeric: true });
      }
      // Preserve line order inside same voucher
      const oa = a.lineOrder ?? (a.ba === 'Borç' ? 0 : 1);
      const ob = b.lineOrder ?? (b.ba === 'Borç' ? 0 : 1);
      return oa - ob;
    });

    return list;
  }, [
    journalEntries,
    voucherCreatedAtByKey,
    entryIdFilter,
    search,
    machineFilter,
    dateFrom,
    dateTo,
    sortKey,
    sortDir,
  ]);

  const tableTotals = useMemo(() => {
    let debit = 0;
    let credit = 0;
    let signedBase = 0;
    let signedVat = 0;
    let signedTotal = 0;
    const voucherIds = new Set<string>();
    for (const e of filteredEntries) {
      voucherIds.add(getVoucherKey(e.entryNo, e.idPrefix));
      const sign = e.ba === 'Alacak' ? -1 : 1;
      if (e.ba === 'Borç') debit += e.totalAmount;
      else credit += e.totalAmount;
      signedBase += sign * e.baseAmount;
      signedVat += sign * e.vatAmount;
      signedTotal += sign * e.totalAmount;
    }
    return {
      voucherCount: voucherIds.size,
      debit: cleanAmount(debit),
      credit: cleanAmount(credit),
      diff: cleanSignedAmount(debit - credit),
      signedBase: cleanSignedAmount(signedBase),
      signedVat: cleanSignedAmount(signedVat),
      signedTotal: cleanSignedAmount(signedTotal),
    };
  }, [filteredEntries]);

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'entryNo' || key === 'createdAt' ? 'desc' : 'asc');
    }
  }

  async function handleExportExcel() {
    const XLSX = await import('xlsx');
    const rows = [...filteredEntries]
      .sort((a, b) => {
        if (a.entryNo !== b.entryNo) return a.entryNo - b.entryNo;
        const pa = (a.idPrefix ?? '').trim();
        const pb = (b.idPrefix ?? '').trim();
        if (pa !== pb) return pa.localeCompare(pb, 'tr', { numeric: true });
        return (a.lineOrder ?? 0) - (b.lineOrder ?? 0);
      })
      .map((e) => {
        const sign = e.ba === 'Alacak' ? -1 : 1;
        const createdLabel =
          voucherCreatedAtByKey.get(getVoucherKey(e.entryNo, e.idPrefix))
            ?.formatted ?? '';
        return {
          ID: formatEntryId(e.entryNo, e.idPrefix),
          TARİH: formatShortDateTR(e.date),
          'BELGE NO': e.docNo,
          'HESAP KODU': e.accountCode,
          'HESAP ADI': e.accountName,
          'B/A': e.ba,
          AÇIKLAMA: e.description,
          MAKİNA: e.machine,
          MATRAH: cleanSignedAmount(sign * e.baseAmount),
          'KDV TUTAR': cleanSignedAmount(sign * e.vatAmount),
          'TOPLAM TUTAR': cleanSignedAmount(sign * e.totalAmount),
          VADE: e.dueDate ? formatShortDateTR(e.dueDate) : '',
          DÖNEM: e.period || e.date.slice(0, 7),
          'ALT BİRİM': formatSignedSubUnit(e.subUnit, e.ba),
          'KAYIT TARİHİ / SAATİ': createdLabel,
        };
      });
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Hareketler');
    XLSX.writeFile(wb, 'hareketler-evraklar.xlsx');
  }

  async function handleImportExcel(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !permissions.canCreate) return;
    setImporting(true);
    try {
      const XLSX = await import('xlsx');
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
        firstSheet,
        { defval: '' },
      );

      const grouped = new Map<
        string,
        { entryNo?: number; lines: JournalVoucherLineInput[] }
      >();
      let fallbackSeq = 0;

      for (const r of rawRows) {
        const getVal = (...keys: string[]) => {
          const entries = Object.keys(r);
          for (const target of keys) {
            const exactKey = entries.find(
              (k) => k.trim().toLocaleUpperCase('tr') === target,
            );
            if (exactKey !== undefined) return r[exactKey];
          }
          for (const target of keys) {
            const prefixKey = entries.find((k) =>
              k.trim().toLocaleUpperCase('tr').startsWith(target),
            );
            if (prefixKey !== undefined) return r[prefixKey];
          }
          return '';
        };

        const code = String(getVal('HESAP KODU', 'HESAP K') || '').trim();
        const matchedAcc = chartAccountsByCode.get(code);
        const name =
          String(getVal('HESAP ADI') || '').trim() || matchedAcc?.name || '';
        const rawDate = getVal('TARİH', 'TARIH');
        const isoDate = parseExcelCellDate(rawDate) || todayISO();
        const rawBa = String(getVal('B/A') || 'Borç').trim();
        const baVal: JournalBA = rawBa.toLocaleLowerCase('tr').startsWith('a')
          ? 'Alacak'
          : 'Borç';
        const baseNum = parseExcelAmount(getVal('MATRAH'));
        const vatNum = parseExcelAmount(getVal('KDV TUTAR', 'KDV'));
        const totRaw = parseExcelAmount(getVal('TOPLAM TUTAR', 'TOPLAM'));
        const totalNum =
          totRaw > 0 ? totRaw : cleanAmount(baseNum + vatNum);
        const dueIso = parseExcelCellDate(getVal('VADE'));
        const rawSubUnit = String(
          getVal('ALT BİRİM', 'ALT BİR', 'ALT BIRIM') || '',
        ).trim();
        const cleanSubUnit =
          baVal === 'Alacak' ? rawSubUnit.replace(/^-+/, '') : rawSubUnit;

        if (!code || !name || totalNum <= 0) continue;

        const rawIdCell = getVal(
          'ID',
          'ID NO',
          'ID KODU',
          'EVRAK ID',
          'FİŞ ID',
          'FIS ID',
        );
        const parsedId = parseExcelEntryId(rawIdCell);
        const rawIdText = String(rawIdCell ?? '').trim();
        const groupKey = parsedId
          ? getVoucherKey(parsedId.entryNo, parsedId.idPrefix)
          : rawIdText
            ? `RAW_${rawIdText}`
            : `AUTO_${++fallbackSeq}`;
        const effectivePrefix = parsedId
          ? parsedId.idPrefix
          : userIdPrefix.trim();

        const rawPeriod = String(getVal('DÖNEM', 'DONEM') || '').trim();
        const periodVal = /^\d{4}-(0[1-9]|1[0-2])$/.test(rawPeriod)
          ? rawPeriod
          : isoDate.slice(0, 7);
        const group = grouped.get(groupKey) ?? {
          entryNo: parsedId?.entryNo,
          lines: [],
        };
        group.lines.push({
          date: isoDate,
          period: periodVal,
          idPrefix: effectivePrefix,
          docNo: String(getVal('BELGE NO') || '').trim(),
          accountCode: code,
          accountName: name,
          ba: baVal,
          description: String(getVal('AÇIKLAMA', 'ACIKLAMA') || '').trim(),
          machine: String(getVal('MAKİNA', 'MAKINA') || '').trim(),
          baseAmount: baseNum > 0 ? baseNum : cleanAmount(totalNum - vatNum),
          vatAmount: vatNum,
          totalAmount: totalNum,
          dueDate: dueIso,
          subUnit: cleanSubUnit,
        });
        grouped.set(groupKey, group);
      }

      const balancedVouchers: ImportJournalVoucherInput[] = [];
      let skippedUnbalanced = 0;

      for (const group of grouped.values()) {
        let d = 0;
        let c = 0;
        for (const l of group.lines) {
          if (l.ba === 'Borç') d = cleanAmount(d + l.totalAmount);
          else c = cleanAmount(c + l.totalAmount);
        }
        if (d > 0 && c > 0 && Math.abs(d - c) < 0.01) {
          balancedVouchers.push({
            entryNo: group.entryNo,
            lines: group.lines,
          });
        } else {
          skippedUnbalanced += 1;
        }
      }

      if (balancedVouchers.length === 0) {
        onToast(
          skippedUnbalanced > 0
            ? `${skippedUnbalanced} fiş Borç/Alacak eşit olmadığı için aktarılamadı.`
            : 'Excel dosyasında aktarılacak geçerli fiş bulunamadı.',
        );
        return;
      }

      const res = await importJournalVouchersBatch(
        ownerId,
        nextEntryNoForPrefix,
        balancedVouchers,
      );
      await onJournalMutated?.({ optimisticReplacement: res.createdEntries });
      onToast(
        `${res.voucherCount} fiş (${res.lineCount} satır) aktarıldı.${
          skippedUnbalanced > 0
            ? ` (${skippedUnbalanced} dengesiz fiş atlandı)`
            : ''
        }`,
      );
    } catch {
      onToast('Excel dosyası okunamadı.');
    } finally {
      setImporting(false);
    }
  }

  const activeEntryNo = editingVoucher?.entryNo ?? nextEntryNoForPrefix;
  const effectiveIdPrefix =
    editingVoucher !== null ? editingVoucher.idPrefix : userIdPrefix.trim();
  const editingVoucherKey = editingVoucher
    ? getVoucherKey(editingVoucher.entryNo, editingVoucher.idPrefix)
    : null;
  const canShowVoucherForm =
    permissions.canCreate || (editingVoucher !== null && permissions.canEdit);

  const actionButtons = (
    <>
      {permissions.canCreate && (
        <>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={(e) => void handleImportExcel(e)}
            className="hidden"
          />
          <button
            type="button"
            disabled={importing}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[13px] font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{importing ? 'Aktarılıyor...' : 'Excel İçe Aktar'}</span>
          </button>
        </>
      )}
      <button
        type="button"
        onClick={handleExportExcel}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[13px] font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5" />
        <span>Excel İndir</span>
      </button>
      {permissions.canDelete && journalEntries.length > 0 && (
        <button
          type="button"
          onClick={() => setRangeDeleteOpen((v) => !v)}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[13px] font-semibold rounded-md border cursor-pointer whitespace-nowrap shrink-0 ${
            rangeDeleteOpen
              ? 'bg-rose-600 text-white border-rose-600'
              : 'text-rose-700 bg-white border-rose-300 hover:bg-rose-50'
          }`}
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>ID Aralığı Sil</span>
        </button>
      )}
    </>
  );

  return (
    <div className="space-y-1.5 -mt-2 sm:-mt-5">
      {/* Fallback Action Bar when form is hidden (read-only users) */}
      {!canShowVoucherForm && (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {actionButtons}
        </div>
      )}

      {/* Multi-Line Evrak Builder */}
      {canShowVoucherForm && (
        <form
          onSubmit={(e) => void handleSaveVoucher(e)}
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          {/* Evrak Header Row */}
          <div className="px-3 py-2 border-b border-slate-200 bg-slate-50/70 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <h3 className="text-sm font-bold text-slate-900">
                  {editingVoucher !== null
                    ? `Evrakı Düzenle · Evrak ID ${formatEntryId(editingVoucher.entryNo, effectiveIdPrefix, true)}`
                    : 'Yeni Evrak'}
                </h3>

                <span className="text-[10px] font-mono font-semibold text-amber-700 tabular-nums">
                  Tek ID: {formatEntryId(activeEntryNo, effectiveIdPrefix, true)} (Otomatik
                  {effectiveIdPrefix ? ` · Başlık: ${effectiveIdPrefix}` : ''})
                </span>

                {editingVoucherKey && voucherCreatedAtByKey.get(editingVoucherKey)?.formatted && (
                  <span
                    title="Evrağın ilk kaydedildiği tarih ve saat güncellemede değiştirilemez"
                    className="inline-flex items-center gap-1.5 px-2 py-[3px] text-xs font-mono text-slate-700 bg-slate-200/80 border border-slate-300 rounded tabular-nums"
                  >
                    <Lock className="w-3 h-3 text-slate-500 shrink-0" />
                    <span>
                      İlk Kayıt: {voucherCreatedAtByKey.get(editingVoucherKey)?.formatted} (Sabit)
                    </span>
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {actionButtons}
                <button
                  type="button"
                  onClick={addRow}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-semibold text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Satır Ekle</span>
                </button>
              </div>
            </div>

            {permissions.canDelete && rangeDeleteOpen && journalEntries.length > 0 && (
              <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-rose-950">
                      Evrak ID Aralığına Göre Toplu Silme
                    </h3>
                    <p className="text-[11px] text-rose-800">
                      Silmek istediğiniz Evrak ID başlangıç ve bitiş numarasını girin (ör. Başlangıç: 1, Bitiş: 25 veya KM-1, KM-25).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRangeDeleteOpen(false)}
                    className="p-1 text-rose-700 hover:bg-rose-100 rounded cursor-pointer"
                    aria-label="Kapat"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex flex-wrap items-end gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-rose-900 mb-1">
                      Başlangıç ID
                    </label>
                    <input
                      type="text"
                      value={rangeStartId}
                      onChange={(e) => setRangeStartId(e.target.value)}
                      placeholder="Örn: 1"
                      className="w-32 px-3 py-1.5 text-xs font-mono bg-white border border-rose-300 rounded-lg focus:outline-none focus:border-rose-600"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-rose-900 mb-1">
                      Bitiş ID
                    </label>
                    <input
                      type="text"
                      value={rangeEndId}
                      onChange={(e) => setRangeEndId(e.target.value)}
                      placeholder="Örn: 25"
                      className="w-32 px-3 py-1.5 text-xs font-mono bg-white border border-rose-300 rounded-lg focus:outline-none focus:border-rose-600"
                    />
                  </div>

                  {distinctEntryPrefixes.length > 1 && (
                    <div>
                      <label className="block text-[11px] font-semibold text-rose-900 mb-1">
                        ID Başlığı
                      </label>
                      <select
                        value={rangePrefixFilter}
                        onChange={(e) => setRangePrefixFilter(e.target.value)}
                        className="px-3 py-1.5 text-xs font-mono bg-white border border-rose-300 rounded-lg focus:outline-none focus:border-rose-600"
                      >
                        <option value="ALL">Tümü</option>
                        {distinctEntryPrefixes.map((pref) => (
                          <option key={pref || '__empty__'} value={pref}>
                            {pref ? pref : 'Başlıksız (#1, #2...)'}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={
                      deletingRange ||
                      !rangeMatchInfo.ready ||
                      rangeMatchInfo.entries.length === 0
                    }
                    onClick={() => setConfirmRangeDeleteOpen(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>
                      {rangeMatchInfo.ready && rangeMatchInfo.voucherCount > 0
                        ? `Seçili Aralığı Sil (${rangeMatchInfo.voucherCount} Evrak)`
                        : 'Seçili Aralığı Sil'}
                    </span>
                  </button>

                  <div className="text-xs font-medium tabular-nums ml-auto">
                    {rangeMatchInfo.error ? (
                      <span className="text-rose-700">{rangeMatchInfo.error}</span>
                    ) : rangeMatchInfo.ready ? (
                      rangeMatchInfo.voucherCount > 0 ? (
                        <span className="text-rose-900 font-semibold">
                          {rangeMatchInfo.rangeLabel}: {rangeMatchInfo.voucherCount} evrak ·{' '}
                          {rangeMatchInfo.entries.length} satır eşleşti
                        </span>
                      ) : (
                        <span className="text-slate-600">
                          Bu ID aralığında kayıtlı evrak bulunamadı.
                        </span>
                      )
                    ) : null}
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-1.5">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-0.5">
                  EVRAK TARİHİ *
                </label>
                <input
                  type="date"
                  required
                  value={voucherDate}
                  onChange={(e) => applyHeaderDate(e.target.value)}
                  className="w-full px-2 py-[5px] text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-0.5">
                  BELGE NO (ORTAK)
                </label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.docNo}
                  value={headerDocNo}
                  onChange={(e) => applyHeaderDocNo(e.target.value)}
                  placeholder="Opsiyonel"
                  className="w-full px-2 py-[5px] text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-0.5">
                  VARSAYILAN AÇIKLAMA
                </label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.description}
                  value={headerDescription}
                  onChange={(e) => applyHeaderDescription(e.target.value)}
                  placeholder="Tüm satırlara uygula..."
                  className="w-full px-2 py-[5px] text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-0.5">
                  VARSAYILAN MAKİNA
                </label>
                <input
                  type="text"
                  data-floating-picker-input="true"
                  maxLength={FIELD_LIMITS.journalMachine}
                  value={headerMachine}
                  onFocus={(e) =>
                    openPicker('headerMachine', headerMachine, e.currentTarget)
                  }
                  onChange={(e) => {
                    applyHeaderMachine(e.target.value);
                    openPicker('headerMachine', e.target.value, e.currentTarget);
                  }}
                  onKeyDown={(e) =>
                    handlePickerKeyDown(e, 'headerMachine', headerMachine)
                  }
                  placeholder="Aktif iş makinası seçin..."
                  className="w-full px-2 py-[5px] text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                />
              </div>
            </div>
          </div>

          {/* Warning Banner when unbalanced or incomplete */}
          {formWarning && (
            <div className="mx-3 mt-2 px-3 py-2 text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-lg flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span className="font-medium leading-relaxed">{formWarning}</span>
            </div>
          )}

          {/* Editable Multi-Line Table (Tight column gaps & manually resizable columns) */}
          <div className="overflow-x-auto">
            <table
              width={totalBuilderTableWidth}
              className="table-fixed min-w-full text-xs text-left border-collapse"
            >
              <colgroup>
                {BUILDER_COL_ORDER.map((colKey) => (
                  <col key={colKey} width={builderColWidths[colKey]} />
                ))}
              </colgroup>
              <thead>
                <tr className="bg-slate-900 text-white select-none">
                  {(
                    [
                      { key: 'rowNo', label: '#', align: 'text-center' },
                      { key: 'accountCode', label: 'HESAP KODU *', align: '' },
                      { key: 'accountName', label: 'HESAP ADI *', align: '' },
                      { key: 'ba', label: 'B/A *', align: 'text-center' },
                      { key: 'description', label: 'AÇIKLAMA', align: '' },
                      { key: 'machine', label: 'MAKİNA', align: '' },
                      { key: 'baseAmount', label: 'MATRAH', align: 'text-right' },
                      { key: 'vatAmount', label: 'KDV TUTAR', align: 'text-right' },
                      { key: 'totalAmount', label: 'TOPLAM TUTAR *', align: 'text-right' },
                      { key: 'dueDate', label: 'VADE', align: '' },
                      { key: 'period', label: 'DÖNEM', align: 'text-center' },
                      { key: 'subUnit', label: 'ALT BİRİM', align: '' },
                      { key: 'actions', label: 'İŞLEM', align: 'text-center' },
                    ] as const
                  ).map((col) => (
                    <th
                      key={col.key}
                      className={`relative px-1 pr-2.5 py-2 font-semibold whitespace-nowrap overflow-hidden text-ellipsis ${col.align}`}
                    >
                      {col.label}
                      <span
                        role="separator"
                        aria-orientation="vertical"
                        title="Sütun genişliğini sürükleyerek ayarlayın (çift tık: sıfırla)"
                        onMouseDown={(e) => startBuilderColResize(col.key, e)}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          resetBuilderColWidth(col.key);
                        }}
                        className="absolute top-0 right-0 h-full w-2.5 cursor-col-resize flex items-center justify-center group z-10"
                      >
                        <span className="w-[2px] h-4 rounded-full bg-slate-600/80 group-hover:bg-amber-400 transition-colors" />
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {lines.map((line, idx) => {
                  const isCredit = line.ba === 'Alacak';
                  const needsDueDate = isGroup05Account(
                    line.accountCode,
                    line.accountName,
                  );
                  const missingDueDate = needsDueDate && !line.dueDate.trim();
                  const vatAllowed = isVatAllowedForLine(
                    line.accountCode,
                    line.accountName,
                  );
                  return (
                    <tr
                      key={line.key}
                      className={
                        isCredit ? 'bg-rose-50/20' : 'bg-emerald-50/20'
                      }
                    >
                      <td className="px-0.5 py-1 text-center font-mono font-semibold text-slate-500 tabular-nums">
                        {idx + 1}
                      </td>

                      <td className="px-0.5 py-1">
                        <input
                          type="text"
                          data-floating-picker-input="true"
                          maxLength={FIELD_LIMITS.chartCode}
                          value={line.accountCode}
                          onFocus={(e) =>
                            openPicker('account', line.accountCode, e.currentTarget, line.key)
                          }
                          onChange={(e) =>
                            handleCodeChange(line, e.target.value, e.currentTarget)
                          }
                          onKeyDown={(e) =>
                            handlePickerKeyDown(e, 'account', line.accountCode, line.key)
                          }
                          placeholder="100.01"
                          className="w-full min-w-0 px-1.5 py-1.5 text-xs font-mono font-semibold border border-slate-300 rounded bg-white focus:outline-none focus:border-amber-600"
                        />
                      </td>

                      <td className="px-0.5 py-1">
                        <input
                          type="text"
                          data-floating-picker-input="true"
                          maxLength={FIELD_LIMITS.chartName}
                          value={line.accountName}
                          onFocus={(e) =>
                            openPicker('account', line.accountName, e.currentTarget, line.key)
                          }
                          onChange={(e) =>
                            handleNameChange(line, e.target.value, e.currentTarget)
                          }
                          onKeyDown={(e) =>
                            handlePickerKeyDown(e, 'account', line.accountName, line.key)
                          }
                          placeholder="Hesap planından ara..."
                          className="w-full min-w-0 px-1.5 py-1.5 text-xs border border-slate-300 rounded bg-white focus:outline-none focus:border-amber-600"
                        />
                      </td>

                      <td className="px-0.5 py-1">
                        <div className="grid grid-cols-2 min-w-0 p-0.5 bg-slate-100 border border-slate-200 rounded">
                          {(['Borç', 'Alacak'] as const).map((side) => (
                            <button
                              key={side}
                              type="button"
                              title={side}
                              aria-label={side}
                              onClick={() => updateLine(line.key, { ba: side })}
                              className={`py-1 text-[11px] font-bold rounded transition-colors cursor-pointer ${
                                line.ba === side
                                  ? side === 'Borç'
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-rose-600 text-white'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {side === 'Borç' ? 'B' : 'A'}
                            </button>
                          ))}
                        </div>
                      </td>

                      <td className="px-0.5 py-1">
                        <input
                          type="text"
                          maxLength={FIELD_LIMITS.description}
                          value={line.description}
                          onChange={(e) =>
                            updateLine(line.key, { description: e.target.value })
                          }
                          placeholder="Açıklama"
                          className="w-full min-w-0 px-1.5 py-1.5 text-xs border border-slate-300 rounded bg-white focus:outline-none focus:border-amber-600"
                        />
                      </td>

                      <td className="px-0.5 py-1">
                        <input
                          type="text"
                          data-floating-picker-input="true"
                          maxLength={FIELD_LIMITS.journalMachine}
                          value={line.machine}
                          onFocus={(e) =>
                            openPicker('lineMachine', line.machine, e.currentTarget, line.key)
                          }
                          onChange={(e) => {
                            updateLine(line.key, { machine: e.target.value });
                            openPicker('lineMachine', e.target.value, e.currentTarget, line.key);
                          }}
                          onKeyDown={(e) =>
                            handlePickerKeyDown(e, 'lineMachine', line.machine, line.key)
                          }
                          placeholder="Aktif makina..."
                          className="w-full min-w-0 px-1.5 py-1.5 text-xs border border-slate-300 rounded bg-white focus:outline-none focus:border-amber-600"
                        />
                      </td>

                      <td className="px-0.5 py-1">
                        <div className="flex items-center min-w-0 border border-slate-300 rounded bg-white focus-within:border-amber-600 px-1.5">
                          {isCredit && line.baseAmountStr && (
                            <span className="text-xs font-mono font-bold text-rose-700 select-none">
                              -
                            </span>
                          )}
                          <input
                            type="text"
                            inputMode="decimal"
                            value={line.baseAmountStr}
                            onChange={(e) => handleBaseChange(line, e.target.value)}
                            placeholder={isCredit ? '-0,00' : '0,00'}
                            className={`w-full min-w-0 py-1.5 text-xs font-mono text-right bg-transparent tabular-nums focus:outline-none ${
                              isCredit ? 'text-rose-700' : 'text-slate-900'
                            }`}
                          />
                        </div>
                      </td>

                      <td className="px-0.5 py-1">
                        <div className="flex items-center gap-0.5 min-w-0">
                          <div
                            className={`flex-1 min-w-0 flex items-center border rounded px-1.5 ${
                              vatAllowed
                                ? 'border-slate-300 bg-white focus-within:border-amber-600'
                                : 'border-slate-200 bg-slate-100 cursor-not-allowed'
                            }`}
                            title={
                              vatAllowed
                                ? undefined
                                : 'KDV girişi sadece A/P grubu Gel/Gid olan hesaplarda yapılabilir'
                            }
                          >
                            {isCredit && line.vatAmountStr && (
                              <span className="text-xs font-mono font-bold text-rose-700 select-none">
                                -
                              </span>
                            )}
                            <input
                              type="text"
                              inputMode="decimal"
                              disabled={!vatAllowed}
                              value={line.vatAmountStr}
                              onChange={(e) => handleVatChange(line, e.target.value)}
                              placeholder={
                                vatAllowed ? (isCredit ? '-0,00' : '0,00') : '—'
                              }
                              className={`w-full min-w-0 py-1.5 text-xs font-mono text-right bg-transparent tabular-nums focus:outline-none disabled:text-slate-400 disabled:cursor-not-allowed ${
                                isCredit ? 'text-rose-700' : 'text-slate-900'
                              }`}
                            />
                          </div>
                          <select
                            aria-label="KDV Oranı Uygula"
                            disabled={!vatAllowed}
                            value=""
                            onChange={(e) => {
                              if (e.target.value !== '') {
                                applyLineVatRate(line, Number(e.target.value));
                              }
                            }}
                            className="w-11 shrink-0 px-0.5 py-1.5 text-[10px] font-mono border border-slate-300 rounded bg-slate-50 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                            title={
                              vatAllowed
                                ? `KDV oranı seçin (Varsayılan: %${defaultVatRate})`
                                : 'KDV girişi sadece A/P grubu Gel/Gid olan hesaplarda yapılabilir'
                            }
                          >
                            <option value="">%{defaultVatRate}</option>
                            {vatRates.map((rate) => (
                              <option key={rate} value={rate}>
                                %{rate}
                              </option>
                            ))}
                          </select>
                        </div>
                      </td>

                      <td className="px-0.5 py-1">
                        <div className="flex items-center min-w-0 border border-slate-300 rounded bg-white focus-within:border-amber-600 px-1.5">
                          {isCredit && line.totalAmountStr && (
                            <span className="text-xs font-mono font-bold text-rose-700 select-none">
                              -
                            </span>
                          )}
                          <input
                            type="text"
                            inputMode="decimal"
                            value={line.totalAmountStr}
                            onChange={(e) => handleTotalChange(line, e.target.value)}
                            placeholder={isCredit ? '-0,00' : '0,00'}
                            className={`w-full min-w-0 py-1.5 text-xs font-mono font-bold text-right bg-transparent tabular-nums focus:outline-none ${
                              isCredit ? 'text-rose-700' : 'text-slate-900'
                            }`}
                          />
                        </div>
                      </td>

                      <td className="px-0.5 py-1">
                        <input
                          type="date"
                          disabled={!needsDueDate}
                          value={line.dueDate}
                          onChange={(e) => {
                            if (!needsDueDate) return;
                            const val = e.target.value;
                            updateLine(line.key, { dueDate: val });
                            if (val && formWarning.includes('vade tarihi')) {
                              setFormWarning('');
                            }
                          }}
                          title={
                            needsDueDate
                              ? 'Grup kodu 05 hesaplar için vade tarihi zorunludur'
                              : 'Vade tarihi sadece grup kodu 05 olan hesaplarda girilebilir'
                          }
                          className={`w-full min-w-0 px-1 py-1.5 text-[11px] font-mono border rounded focus:outline-none disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed ${
                            missingDueDate
                              ? 'border-amber-500 bg-amber-50/50 focus:border-amber-600'
                              : 'border-slate-300 bg-white focus:border-amber-600'
                          }`}
                        />
                        {missingDueDate && (
                          <div className="mt-0.5 text-[10px] font-medium text-amber-700 leading-tight">
                            Vade zorunlu (Grup 05)
                          </div>
                        )}
                      </td>

                      <td className="px-0.5 py-1">
                        <div className="flex items-center justify-between min-w-0 border border-slate-300 rounded bg-white focus-within:border-amber-600 overflow-hidden h-[30px]">
                          <button
                            type="button"
                            onClick={() => stepLinePeriod(line, -1)}
                            aria-label={`${idx + 1}. satır önceki dönem`}
                            title="Önceki aya geç"
                            className="px-1 h-full text-slate-600 hover:bg-slate-100 cursor-pointer border-r border-slate-200 flex items-center justify-center shrink-0"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <input
                            type="text"
                            maxLength={FIELD_LIMITS.period}
                            aria-label={`${idx + 1}. satır dönem (YYYY-AA)`}
                            value={line.period}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              const dateYm = (line.date || voucherDate).slice(0, 7);
                              updateLine(line.key, {
                                period: nextVal,
                                periodCustomized: nextVal.trim() !== dateYm,
                              });
                            }}
                            onBlur={() => {
                              const trimmed = line.period.trim();
                              if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(trimmed)) {
                                const fallback = /^\d{4}-\d{2}-\d{2}$/.test(line.date)
                                  ? line.date.slice(0, 7)
                                  : /^\d{4}-\d{2}-\d{2}$/.test(voucherDate)
                                    ? voucherDate.slice(0, 7)
                                    : getCurrentPeriodYM();
                                updateLine(line.key, {
                                  period: fallback,
                                  periodCustomized: false,
                                });
                              }
                            }}
                            placeholder="YYYY-AA"
                            className="w-full min-w-0 text-center text-[11px] font-mono font-semibold text-slate-900 tabular-nums bg-transparent focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => stepLinePeriod(line, 1)}
                            aria-label={`${idx + 1}. satır sonraki dönem`}
                            title="Sonraki aya geç"
                            className="px-1 h-full text-slate-600 hover:bg-slate-100 cursor-pointer border-l border-slate-200 flex items-center justify-center shrink-0"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </td>

                      <td className="px-0.5 py-1">
                        <div className="flex items-center min-w-0 border border-slate-300 rounded bg-white focus-within:border-amber-600 px-1.5">
                          {isCredit && line.subUnit.trim() && (
                            <span className="text-xs font-mono font-bold text-rose-700 select-none">
                              -
                            </span>
                          )}
                          <input
                            type="text"
                            data-floating-picker-input="true"
                            maxLength={FIELD_LIMITS.subUnit}
                            value={line.subUnit}
                            onFocus={(e) =>
                              openPicker('lineSubUnit', line.subUnit, e.currentTarget, line.key)
                            }
                            onChange={(e) => {
                              const cleaned = e.target.value.replace(/^-+/, '');
                              updateLine(line.key, { subUnit: cleaned });
                              openPicker('lineSubUnit', cleaned, e.currentTarget, line.key);
                            }}
                            onKeyDown={(e) =>
                              handlePickerKeyDown(e, 'lineSubUnit', line.subUnit, line.key)
                            }
                            placeholder={isCredit ? '-Alt birim' : 'Alt birim'}
                            className={`w-full min-w-0 py-1.5 text-xs bg-transparent focus:outline-none ${
                              isCredit ? 'text-rose-700' : 'text-slate-900'
                            }`}
                          />
                        </div>
                      </td>

                      <td className="px-0.5 py-1 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-0.5">
                          <button
                            type="button"
                            title="Eksik tutarı bu satıra dengele"
                            onClick={() => balanceDifferenceIntoLine(line)}
                            className="p-1 text-slate-500 hover:text-amber-700 hover:bg-amber-50 rounded cursor-pointer"
                          >
                            <Scale className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Satırı kaldır"
                            onClick={() => removeRow(line.key)}
                            className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Live Borç/Alacak Equilibrium Footer & Save CTA */}
          <div className="px-3 py-2 border-t border-slate-200 bg-slate-50 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums">
              <div>
                <span className="text-slate-500">Borç Toplamı: </span>
                <strong className="font-mono text-xs text-emerald-700">
                  {formatNumber(voucherStats.debit)} TL
                </strong>
              </div>
              <div>
                <span className="text-slate-500">Alacak Toplamı: </span>
                <strong className="font-mono text-xs text-rose-700">
                  -{formatNumber(voucherStats.credit)} TL
                </strong>
              </div>
              <div className="flex items-center gap-1.5">
                {voucherStats.isBalanced ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span className="font-semibold text-emerald-700">
                      Borç ve Alacak Eşit · Kaydedilebilir
                    </span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span className="font-semibold text-amber-700">
                      {voucherStats.debit === 0 && voucherStats.credit === 0
                        ? 'Tutar bekleniyor'
                        : `Fark: ${formatNumber(Math.abs(voucherStats.diff))} TL (${
                            voucherStats.diff > 0 ? 'Alacak eksik' : 'Borç eksik'
                          })`}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              {editingVoucher !== null ? (
                <button
                  type="button"
                  onClick={() => resetVoucher(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Düzenlemeyi İptal Et</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={saving}
                  onClick={clearNewVoucherForm}
                  title="Yeni evrakta girilen ve kaydedilmeyen tüm verileri temizle"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Temizle</span>
                </button>
              )}
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5" />
                <span>
                  {saving
                    ? 'Kaydediliyor...'
                    : editingVoucher !== null
                      ? `Evrakı Güncelle (ID ${formatEntryId(editingVoucher.entryNo, effectiveIdPrefix, true)})`
                      : `Evrakı Kaydet (Tek ID ${formatEntryId(nextEntryNoForPrefix, effectiveIdPrefix, true)})`}
                </span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Unified Keyboard-Navigable Floating Picker Dropdown */}
      {pickerState && pickerTotalCount > 0 && (
        <div
          ref={pickerDropdownRef}
          style={{
            position: 'fixed',
            top: `${pickerState.top}px`,
            left: `${pickerState.left}px`,
            width: `${pickerState.width}px`,
          }}
          className="z-50 bg-white border border-slate-300 rounded-lg shadow-2xl max-h-60 overflow-y-auto divide-y divide-slate-100"
        >
          {pickerState.kind === 'account' &&
            accountPickerMatches.map((acc, idx) => {
              const isActive =
                idx === Math.min(pickerState.activeIndex, accountPickerMatches.length - 1);
              return (
                <button
                  key={acc.code}
                  ref={(el) => {
                    pickerOptionRefs.current[idx] = el;
                  }}
                  type="button"
                  onMouseEnter={() =>
                    setPickerState((prev) =>
                      prev ? { ...prev, activeIndex: idx } : prev,
                    )
                  }
                  onMouseDown={(e) => {
                    e.preventDefault();
                    selectPickerItem(idx);
                  }}
                  className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-3 cursor-pointer ${
                    isActive ? 'bg-amber-100 text-slate-900' : 'hover:bg-amber-50'
                  }`}
                >
                  <div className="min-w-0 flex items-center gap-2.5">
                    <span className="font-mono font-semibold text-slate-900 shrink-0">
                      {acc.code}
                    </span>
                    <span className="text-slate-700 truncate font-medium">
                      {acc.name}
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-400 shrink-0">
                    {acc.shortCode}
                  </span>
                </button>
              );
            })}

          {(pickerState.kind === 'headerMachine' ||
            pickerState.kind === 'lineMachine') &&
            machinePickerMatches.map((m, idx) => {
              const isActive =
                idx === Math.min(pickerState.activeIndex, machinePickerMatches.length - 1);
              return (
                <button
                  key={m.id}
                  ref={(el) => {
                    pickerOptionRefs.current[idx] = el;
                  }}
                  type="button"
                  onMouseEnter={() =>
                    setPickerState((prev) =>
                      prev ? { ...prev, activeIndex: idx } : prev,
                    )
                  }
                  onMouseDown={(e) => {
                    e.preventDefault();
                    selectPickerItem(idx);
                  }}
                  className={`w-full px-3 py-2 text-left text-xs flex items-center cursor-pointer ${
                    isActive ? 'bg-amber-100 text-slate-900' : 'hover:bg-amber-50'
                  }`}
                >
                  <span className="font-semibold text-slate-900 truncate">
                    {m.name}
                  </span>
                </button>
              );
            })}

          {pickerState.kind === 'lineSubUnit' &&
            subUnitPickerMatches.map((su, idx) => {
              const isActive =
                idx === Math.min(pickerState.activeIndex, subUnitPickerMatches.length - 1);
              return (
                <button
                  key={su}
                  ref={(el) => {
                    pickerOptionRefs.current[idx] = el;
                  }}
                  type="button"
                  onMouseEnter={() =>
                    setPickerState((prev) =>
                      prev ? { ...prev, activeIndex: idx } : prev,
                    )
                  }
                  onMouseDown={(e) => {
                    e.preventDefault();
                    selectPickerItem(idx);
                  }}
                  className={`w-full px-3 py-2 text-left text-xs cursor-pointer ${
                    isActive
                      ? 'bg-amber-100 text-slate-900 font-semibold'
                      : 'hover:bg-amber-50 text-slate-700'
                  }`}
                >
                  {su}
                </button>
              );
            })}
        </div>
      )}

      {/* Filter Toolbar for Saved Entries */}
      <div className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 space-y-1.5">
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-1.5">
          <div className="xl:col-span-2 relative min-w-0">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={entryIdFilter}
              onChange={(e) => setEntryIdFilter(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && parsedFilterId && onSearchEntryById) {
                  e.preventDefault();
                  void runRemoteIdSearch(parsedFilterId.entryNo, true);
                }
              }}
              placeholder="Evrak ID ara..."
              aria-label="Evrak ID filtresi"
              className="w-full pl-8 pr-7 py-1 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
            />
            {searchingRemoteId && (
              <Loader2 className="w-3.5 h-3.5 text-amber-600 animate-spin absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            )}
          </div>

          <div className="xl:col-span-4 relative min-w-0">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Belge no, hesap kodu/adı, açıklama ara..."
              aria-label="Belge no, hesap kodu/adı, açıklama filtresi"
              className="w-full pl-8 pr-2.5 py-1 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
            />
          </div>

          <select
            value={machineFilter}
            onChange={(e) => setMachineFilter(e.target.value)}
            aria-label="Makina filtresi"
            className="xl:col-span-2 min-w-0 px-2.5 py-1 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
          >
            <option value="ALL">Makina: Tümü</option>
            {usedMachinesInEntries.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          <div className="xl:col-span-4 grid grid-cols-2 gap-1.5 min-w-0">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              title="Başlangıç tarihi"
              aria-label="Başlangıç tarihi"
              className="w-full min-w-0 px-2 py-1 text-[11px] font-mono border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              title="Bitiş tarihi"
              aria-label="Bitiş tarihi"
              className="w-full min-w-0 px-2 py-1 text-[11px] font-mono border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
            />
          </div>
        </div>

        {(entryIdFilter ||
          search ||
          machineFilter !== 'ALL' ||
          dateFrom ||
          dateTo) && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5" />
              <span>
                {searchingRemoteId && parsedFilterId
                  ? `Veritabanında ID ${parsedFilterId.entryNo} aranıyor...`
                  : `${tableTotals.voucherCount} evrak · ${filteredEntries.length} satır filtrelendi`}
              </span>
            </span>
            <div className="flex items-center gap-3">
              {parsedFilterId &&
                onSearchEntryById &&
                filteredEntries.length === 0 &&
                !searchingRemoteId && (
                  <button
                    type="button"
                    onClick={() => void runRemoteIdSearch(parsedFilterId.entryNo, true)}
                    className="text-amber-800 hover:underline font-semibold cursor-pointer"
                  >
                    Veritabanında ID {parsedFilterId.entryNo} Ara
                  </button>
                )}
              {hasMoreJournalEntries && onLoadAllJournalEntries && (
                <button
                  type="button"
                  disabled={loadingMoreJournal}
                  onClick={() => void onLoadAllJournalEntries()}
                  className="text-sky-700 hover:underline font-medium cursor-pointer disabled:opacity-50"
                >
                  {loadingMoreJournal ? 'Yükleniyor...' : 'Tümünü Yükle'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setEntryIdFilter('');
                  setRemoteNotFoundId(null);
                  setSearch('');
                  setMachineFilter('ALL');
                  setDateFrom('');
                  setDateTo('');
                }}
                className="text-amber-700 hover:underline font-medium cursor-pointer"
              >
                Filtreleri Temizle
              </button>
            </div>
          </div>
        )}

        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="text-slate-500 tabular-nums">
            <span className="font-semibold text-slate-700">
              Son {journalEntries.length.toLocaleString('tr-TR')} satır yüklü
            </span>
            {hasMoreJournalEntries
              ? ' · Daha eski kayıtlar açılış hızı ve kota koruması için talep üzerine yüklenir'
              : ' · Tüm kayıtlar yüklü'}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onJournalMutated && (
              <button
                type="button"
                disabled={loadingMoreJournal}
                onClick={() => void onJournalMutated()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Yenile</span>
              </button>
            )}
            {hasMoreJournalEntries && onLoadMoreJournalEntries && (
              <button
                type="button"
                disabled={loadingMoreJournal}
                onClick={() => void onLoadMoreJournalEntries(500)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-300 rounded-md hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
              >
                {loadingMoreJournal && (
                  <Loader2 className="w-3 h-3 animate-spin" />
                )}
                <span>+500 Daha Yükle</span>
              </button>
            )}
            {hasMoreJournalEntries && onLoadAllJournalEntries && (
              <button
                type="button"
                disabled={loadingMoreJournal}
                onClick={() => void onLoadAllJournalEntries()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-300 rounded-md hover:bg-slate-200 disabled:opacity-50 cursor-pointer"
              >
                {loadingMoreJournal && (
                  <Loader2 className="w-3 h-3 animate-spin" />
                )}
                <span>Tümünü Yükle</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Saved 15-Column Ledger Table (Grouped by Voucher ID, Resizable Columns) */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table
            width={totalSavedTableWidth}
            className="table-fixed min-w-full text-xs text-left border-collapse"
          >
            <colgroup>
              {SAVED_COL_ORDER.map((colKey) => (
                <col key={colKey} width={savedColWidths[colKey]} />
              ))}
            </colgroup>
            <thead>
              <tr className="bg-blue-700 text-white border-b border-blue-800 select-none">
                <th className="relative px-2.5 pr-3.5 py-2 font-semibold whitespace-nowrap overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleSort('entryNo')}
                    className="inline-flex items-center gap-1 cursor-pointer hover:text-amber-200 max-w-full truncate"
                  >
                    <span className="truncate">ID</span>
                    <ArrowDownUp className="w-3 h-3 opacity-80 shrink-0" />
                  </button>
                  <span
                    role="separator"
                    aria-orientation="vertical"
                    title="Sütun genişliğini sürükleyerek ayarlayın (çift tık: sıfırla)"
                    onMouseDown={(e) => startColResize('entryNo', e)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      resetColWidth('entryNo');
                    }}
                    className="absolute top-0 right-0 h-full w-2.5 cursor-col-resize flex items-center justify-center group z-10"
                  >
                    <span className="w-[2px] h-4 rounded-full bg-blue-400/50 group-hover:bg-amber-300 transition-colors" />
                  </span>
                </th>
                <th className="relative px-2.5 pr-3.5 py-2 font-semibold whitespace-nowrap overflow-hidden text-ellipsis text-left">
                  EVRAK İŞLEM
                  <span
                    role="separator"
                    aria-orientation="vertical"
                    title="Sütun genişliğini sürükleyerek ayarlayın (çift tık: sıfırla)"
                    onMouseDown={(e) => startColResize('actions', e)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      resetColWidth('actions');
                    }}
                    className="absolute top-0 right-0 h-full w-2.5 cursor-col-resize flex items-center justify-center group z-10"
                  >
                    <span className="w-[2px] h-4 rounded-full bg-blue-400/50 group-hover:bg-amber-300 transition-colors" />
                  </span>
                </th>
                <th className="relative px-2.5 pr-3.5 py-2 font-semibold whitespace-nowrap overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleSort('date')}
                    className="inline-flex items-center gap-1 cursor-pointer hover:text-amber-200 max-w-full truncate"
                  >
                    <span className="truncate">TARİH</span>
                    <ArrowDownUp className="w-3 h-3 opacity-80 shrink-0" />
                  </button>
                  <span
                    role="separator"
                    aria-orientation="vertical"
                    title="Sütun genişliğini sürükleyerek ayarlayın (çift tık: sıfırla)"
                    onMouseDown={(e) => startColResize('date', e)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      resetColWidth('date');
                    }}
                    className="absolute top-0 right-0 h-full w-2.5 cursor-col-resize flex items-center justify-center group z-10"
                  >
                    <span className="w-[2px] h-4 rounded-full bg-blue-400/50 group-hover:bg-amber-300 transition-colors" />
                  </span>
                </th>
                <th className="relative px-2.5 pr-3.5 py-2 font-semibold whitespace-nowrap overflow-hidden text-ellipsis">
                  BELGE NO
                  <span
                    role="separator"
                    aria-orientation="vertical"
                    title="Sütun genişliğini sürükleyerek ayarlayın (çift tık: sıfırla)"
                    onMouseDown={(e) => startColResize('docNo', e)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      resetColWidth('docNo');
                    }}
                    className="absolute top-0 right-0 h-full w-2.5 cursor-col-resize flex items-center justify-center group z-10"
                  >
                    <span className="w-[2px] h-4 rounded-full bg-blue-400/50 group-hover:bg-amber-300 transition-colors" />
                  </span>
                </th>
                <th className="relative px-2.5 pr-3.5 py-2 font-semibold whitespace-nowrap overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleSort('accountCode')}
                    className="inline-flex items-center gap-1 cursor-pointer hover:text-amber-200 max-w-full truncate"
                  >
                    <span className="truncate">HESAP KODU</span>
                    <ArrowDownUp className="w-3 h-3 opacity-80 shrink-0" />
                  </button>
                  <span
                    role="separator"
                    aria-orientation="vertical"
                    title="Sütun genişliğini sürükleyerek ayarlayın (çift tık: sıfırla)"
                    onMouseDown={(e) => startColResize('accountCode', e)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      resetColWidth('accountCode');
                    }}
                    className="absolute top-0 right-0 h-full w-2.5 cursor-col-resize flex items-center justify-center group z-10"
                  >
                    <span className="w-[2px] h-4 rounded-full bg-blue-400/50 group-hover:bg-amber-300 transition-colors" />
                  </span>
                </th>
                <th className="relative px-2.5 pr-3.5 py-2 font-semibold whitespace-nowrap overflow-hidden text-ellipsis">
                  HESAP ADI
                  <span
                    role="separator"
                    aria-orientation="vertical"
                    title="Sütun genişliğini sürükleyerek ayarlayın (çift tık: sıfırla)"
                    onMouseDown={(e) => startColResize('accountName', e)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      resetColWidth('accountName');
                    }}
                    className="absolute top-0 right-0 h-full w-2.5 cursor-col-resize flex items-center justify-center group z-10"
                  >
                    <span className="w-[2px] h-4 rounded-full bg-blue-400/50 group-hover:bg-amber-300 transition-colors" />
                  </span>
                </th>
                <th className="relative px-2.5 pr-3.5 py-2 font-semibold whitespace-nowrap overflow-hidden text-ellipsis text-center">
                  B/A
                  <span
                    role="separator"
                    aria-orientation="vertical"
                    title="Sütun genişliğini sürükleyerek ayarlayın (çift tık: sıfırla)"
                    onMouseDown={(e) => startColResize('ba', e)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      resetColWidth('ba');
                    }}
                    className="absolute top-0 right-0 h-full w-2.5 cursor-col-resize flex items-center justify-center group z-10"
                  >
                    <span className="w-[2px] h-4 rounded-full bg-blue-400/50 group-hover:bg-amber-300 transition-colors" />
                  </span>
                </th>
                <th className="relative px-2.5 pr-3.5 py-2 font-semibold whitespace-nowrap overflow-hidden text-ellipsis">
                  AÇIKLAMA
                  <span
                    role="separator"
                    aria-orientation="vertical"
                    title="Sütun genişliğini sürükleyerek ayarlayın (çift tık: sıfırla)"
                    onMouseDown={(e) => startColResize('description', e)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      resetColWidth('description');
                    }}
                    className="absolute top-0 right-0 h-full w-2.5 cursor-col-resize flex items-center justify-center group z-10"
                  >
                    <span className="w-[2px] h-4 rounded-full bg-blue-400/50 group-hover:bg-amber-300 transition-colors" />
                  </span>
                </th>
                <th className="relative px-2.5 pr-3.5 py-2 font-semibold whitespace-nowrap overflow-hidden text-ellipsis">
                  MAKİNA
                  <span
                    role="separator"
                    aria-orientation="vertical"
                    title="Sütun genişliğini sürükleyerek ayarlayın (çift tık: sıfırla)"
                    onMouseDown={(e) => startColResize('machine', e)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      resetColWidth('machine');
                    }}
                    className="absolute top-0 right-0 h-full w-2.5 cursor-col-resize flex items-center justify-center group z-10"
                  >
                    <span className="w-[2px] h-4 rounded-full bg-blue-400/50 group-hover:bg-amber-300 transition-colors" />
                  </span>
                </th>
                <th className="relative px-2.5 pr-3.5 py-2 font-semibold whitespace-nowrap overflow-hidden text-ellipsis text-right">
                  MATRAH
                  <span
                    role="separator"
                    aria-orientation="vertical"
                    title="Sütun genişliğini sürükleyerek ayarlayın (çift tık: sıfırla)"
                    onMouseDown={(e) => startColResize('baseAmount', e)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      resetColWidth('baseAmount');
                    }}
                    className="absolute top-0 right-0 h-full w-2.5 cursor-col-resize flex items-center justify-center group z-10"
                  >
                    <span className="w-[2px] h-4 rounded-full bg-blue-400/50 group-hover:bg-amber-300 transition-colors" />
                  </span>
                </th>
                <th className="relative px-2.5 pr-3.5 py-2 font-semibold whitespace-nowrap overflow-hidden text-ellipsis text-right">
                  KDV TUTAR
                  <span
                    role="separator"
                    aria-orientation="vertical"
                    title="Sütun genişliğini sürükleyerek ayarlayın (çift tık: sıfırla)"
                    onMouseDown={(e) => startColResize('vatAmount', e)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      resetColWidth('vatAmount');
                    }}
                    className="absolute top-0 right-0 h-full w-2.5 cursor-col-resize flex items-center justify-center group z-10"
                  >
                    <span className="w-[2px] h-4 rounded-full bg-blue-400/50 group-hover:bg-amber-300 transition-colors" />
                  </span>
                </th>
                <th className="relative px-2.5 pr-3.5 py-2 font-semibold whitespace-nowrap overflow-hidden text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('totalAmount')}
                    className="inline-flex items-center justify-end gap-1 cursor-pointer hover:text-amber-200 max-w-full truncate"
                  >
                    <span className="truncate">TOPLAM TUTAR</span>
                    <ArrowDownUp className="w-3 h-3 opacity-80 shrink-0" />
                  </button>
                  <span
                    role="separator"
                    aria-orientation="vertical"
                    title="Sütun genişliğini sürükleyerek ayarlayın (çift tık: sıfırla)"
                    onMouseDown={(e) => startColResize('totalAmount', e)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      resetColWidth('totalAmount');
                    }}
                    className="absolute top-0 right-0 h-full w-2.5 cursor-col-resize flex items-center justify-center group z-10"
                  >
                    <span className="w-[2px] h-4 rounded-full bg-blue-400/50 group-hover:bg-amber-300 transition-colors" />
                  </span>
                </th>
                <th className="relative px-2.5 pr-3.5 py-2 font-semibold whitespace-nowrap overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleSort('dueDate')}
                    className="inline-flex items-center gap-1 cursor-pointer hover:text-amber-200 max-w-full truncate"
                  >
                    <span className="truncate">VADE</span>
                    <ArrowDownUp className="w-3 h-3 opacity-80 shrink-0" />
                  </button>
                  <span
                    role="separator"
                    aria-orientation="vertical"
                    title="Sütun genişliğini sürükleyerek ayarlayın (çift tık: sıfırla)"
                    onMouseDown={(e) => startColResize('dueDate', e)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      resetColWidth('dueDate');
                    }}
                    className="absolute top-0 right-0 h-full w-2.5 cursor-col-resize flex items-center justify-center group z-10"
                  >
                    <span className="w-[2px] h-4 rounded-full bg-blue-400/50 group-hover:bg-amber-300 transition-colors" />
                  </span>
                </th>
                <th className="relative px-2.5 pr-3.5 py-2 font-semibold whitespace-nowrap overflow-hidden text-ellipsis">
                  DÖNEM
                  <span
                    role="separator"
                    aria-orientation="vertical"
                    title="Sütun genişliğini sürükleyerek ayarlayın (çift tık: sıfırla)"
                    onMouseDown={(e) => startColResize('period', e)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      resetColWidth('period');
                    }}
                    className="absolute top-0 right-0 h-full w-2.5 cursor-col-resize flex items-center justify-center group z-10"
                  >
                    <span className="w-[2px] h-4 rounded-full bg-blue-400/50 group-hover:bg-amber-300 transition-colors" />
                  </span>
                </th>
                <th className="relative px-2.5 pr-3.5 py-2 font-semibold whitespace-nowrap overflow-hidden text-ellipsis">
                  ALT BİRİM
                  <span
                    role="separator"
                    aria-orientation="vertical"
                    title="Sütun genişliğini sürükleyerek ayarlayın (çift tık: sıfırla)"
                    onMouseDown={(e) => startColResize('subUnit', e)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      resetColWidth('subUnit');
                    }}
                    className="absolute top-0 right-0 h-full w-2.5 cursor-col-resize flex items-center justify-center group z-10"
                  >
                    <span className="w-[2px] h-4 rounded-full bg-blue-400/50 group-hover:bg-amber-300 transition-colors" />
                  </span>
                </th>
                <th className="relative px-2.5 pr-3.5 py-2 font-semibold whitespace-nowrap overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleSort('createdAt')}
                    title="Evrağın ilk kayıt tarih ve saatine göre sırala (güncellemede değişmez)"
                    className="inline-flex items-center gap-1 cursor-pointer hover:text-amber-200 max-w-full truncate"
                  >
                    <span className="truncate">KAYIT TARİH/SAAT</span>
                    <ArrowDownUp className="w-3 h-3 opacity-80 shrink-0" />
                  </button>
                  <span
                    role="separator"
                    aria-orientation="vertical"
                    title="Sütun genişliğini sürükleyerek ayarlayın (çift tık: sıfırla)"
                    onMouseDown={(e) => startColResize('createdAt', e)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      resetColWidth('createdAt');
                    }}
                    className="absolute top-0 right-0 h-full w-2.5 cursor-col-resize flex items-center justify-center group z-10"
                  >
                    <span className="w-[2px] h-4 rounded-full bg-blue-400/50 group-hover:bg-amber-300 transition-colors" />
                  </span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredEntries.length === 0 ? (
                <tr>
                  <td
                    colSpan={16}
                    className="px-4 py-12 text-center text-slate-500"
                  >
                    {journalEntries.length === 0 ? (
                      <>
                        Henüz kaydedilmiş evrak bulunmuyor. Yukarıdan Borç ve
                        Alacak satırlarını girip eşitliği sağlayarak ilk evrakı ID{' '}
                        {formatEntryId(1, userIdPrefix, true)} ile kaydedebilirsiniz.
                      </>
                    ) : searchingRemoteId && parsedFilterId ? (
                      <>Veritabanında ID {parsedFilterId.entryNo} aranıyor...</>
                    ) : parsedFilterId &&
                      remoteNotFoundId === parsedFilterId.entryNo ? (
                      <>
                        Veritabanında ID {parsedFilterId.entryNo} kodlu bir evrak
                        bulunamadı (silinmiş veya içe aktarımda dengesiz/eksik
                        olduğu için atlanmış olabilir).
                      </>
                    ) : hasMoreJournalEntries ? (
                      <>
                        Yüklü olan {journalEntries.length.toLocaleString('tr-TR')}{' '}
                        satır içinde eşleşen kayıt bulunamadı. Daha eski kayıtlar
                        için yukarıdan &ldquo;+500 Daha Yükle&rdquo; veya
                        &ldquo;Tümünü Yükle&rdquo; butonunu kullanabilirsiniz.
                      </>
                    ) : (
                      <>Seçilen filtrelere uygun kayıt bulunamadı.</>
                    )}
                  </td>
                </tr>
              ) : (
                filteredEntries.map((entry, idx) => {
                  const prevEntry = idx > 0 ? filteredEntries[idx - 1] : null;
                  const voucherKey = getVoucherKey(entry.entryNo, entry.idPrefix);
                  const prevVoucherKey = prevEntry
                    ? getVoucherKey(prevEntry.entryNo, prevEntry.idPrefix)
                    : null;
                  const isFirstOfVoucher = !prevEntry || prevVoucherKey !== voucherKey;
                  const voucherLineCount =
                    entriesByVoucherKey.get(voucherKey)?.length ?? 1;
                  const isConfirming = confirmDeleteVoucherKey === voucherKey;
                  const isEditing = editingVoucherKey === voucherKey;
                  const displayEntryId = formatEntryId(
                    entry.entryNo,
                    entry.idPrefix,
                  );
                  const displayEntryIdHash = formatEntryId(
                    entry.entryNo,
                    entry.idPrefix,
                    true,
                  );

                  return (
                    <tr
                      key={entry.id}
                      className={`transition-colors hover:bg-slate-50 ${
                        isEditing ? 'bg-amber-50/70' : ''
                      } ${
                        isFirstOfVoucher && idx > 0
                          ? 'border-t-2 border-slate-300'
                          : ''
                      }`}
                    >
                      <td className="px-2.5 py-1.5 font-mono font-semibold text-center bg-amber-50/60 text-slate-900 tabular-nums whitespace-nowrap overflow-hidden text-ellipsis border-r border-slate-100">
                        {displayEntryId}
                      </td>
                      <td className="px-2.5 py-1.5 text-left whitespace-nowrap overflow-hidden border-r border-slate-100">
                        {isFirstOfVoucher ? (
                          isConfirming ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  void handleDeleteVoucher(entry.entryNo, entry.idPrefix)
                                }
                                className="px-2 py-0.5 text-[11px] font-semibold bg-rose-600 text-white rounded hover:bg-rose-700 cursor-pointer"
                              >
                                Evrakı Sil ({voucherLineCount})
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteVoucherKey(null)}
                                className="px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100 rounded cursor-pointer"
                              >
                                İptal
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              {permissions.canCreate && (
                                <button
                                  type="button"
                                  title={`Evrak ${displayEntryIdHash} kopyasını yeni evraka aktar`}
                                  onClick={() =>
                                    duplicateVoucherToNew(entry.entryNo, entry.idPrefix)
                                  }
                                  className="p-0.5 text-emerald-700 hover:text-emerald-900 hover:bg-emerald-50 rounded cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {permissions.canEdit && (
                                <button
                                  type="button"
                                  title={`Evrak ${displayEntryIdHash} düzenle`}
                                  onClick={() =>
                                    startEditVoucher(entry.entryNo, entry.idPrefix)
                                  }
                                  className="p-0.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {permissions.canDelete && (
                                <button
                                  type="button"
                                  title={`Evrak ${displayEntryIdHash} sil`}
                                  onClick={() => setConfirmDeleteVoucherKey(voucherKey)}
                                  className="p-0.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          )
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            Evrak {displayEntryIdHash}
                          </span>
                        )}
                      </td>
                      <td className="px-2.5 py-1.5 font-mono text-slate-700 tabular-nums whitespace-nowrap overflow-hidden text-ellipsis">
                        {formatShortDateTR(entry.date)}
                      </td>
                      <td
                        title={entry.docNo || ''}
                        className="px-2.5 py-1.5 font-mono text-slate-600 whitespace-nowrap overflow-hidden text-ellipsis"
                      >
                        {entry.docNo || ''}
                      </td>
                      <td className="px-2.5 py-1.5 font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap overflow-hidden text-ellipsis">
                        {entry.accountCode}
                      </td>
                      <td
                        title={entry.accountName}
                        className="px-2.5 py-1.5 text-slate-800 whitespace-nowrap overflow-hidden text-ellipsis"
                      >
                        {entry.accountName}
                      </td>
                      <td
                        title={entry.ba}
                        className={`px-2.5 py-1.5 font-bold text-center whitespace-nowrap overflow-hidden ${
                          entry.ba === 'Borç'
                            ? 'bg-emerald-50/60 text-emerald-800'
                            : 'bg-rose-50/60 text-rose-800'
                        }`}
                      >
                        {entry.ba === 'Borç' ? 'B' : 'A'}
                      </td>
                      <td
                        title={entry.description}
                        className="px-2.5 py-1.5 text-slate-700 whitespace-nowrap overflow-hidden text-ellipsis"
                      >
                        {entry.description}
                      </td>
                      <td
                        title={entry.machine}
                        className="px-2.5 py-1.5 text-slate-700 whitespace-nowrap overflow-hidden text-ellipsis"
                      >
                        {entry.machine}
                      </td>
                      <td
                        className={`px-2.5 py-1.5 text-right font-mono tabular-nums bg-orange-50/40 whitespace-nowrap overflow-hidden text-ellipsis ${
                          entry.ba === 'Alacak' ? 'text-rose-700' : 'text-slate-900'
                        }`}
                      >
                        {formatSignedAmount(entry.baseAmount, entry.ba)}
                      </td>
                      <td
                        className={`px-2.5 py-1.5 text-right font-mono tabular-nums whitespace-nowrap overflow-hidden text-ellipsis ${
                          entry.ba === 'Alacak' ? 'text-rose-700' : 'text-slate-700'
                        }`}
                      >
                        {formatSignedAmount(entry.vatAmount, entry.ba)}
                      </td>
                      <td
                        className={`px-2.5 py-1.5 text-right font-mono font-semibold tabular-nums bg-orange-50/40 whitespace-nowrap overflow-hidden text-ellipsis ${
                          entry.ba === 'Alacak' ? 'text-rose-700' : 'text-slate-900'
                        }`}
                      >
                        {formatSignedAmount(entry.totalAmount, entry.ba)}
                      </td>
                      <td className="px-2.5 py-1.5 font-mono text-slate-600 tabular-nums whitespace-nowrap overflow-hidden text-ellipsis">
                        {entry.dueDate ? formatShortDateTR(entry.dueDate) : ''}
                      </td>
                      <td className="px-2.5 py-1.5 font-mono text-slate-600 tabular-nums whitespace-nowrap overflow-hidden text-ellipsis">
                        {entry.period || entry.date.slice(0, 7)}
                      </td>
                      <td
                        title={entry.subUnit}
                        className={`px-2.5 py-1.5 whitespace-nowrap overflow-hidden text-ellipsis ${
                          entry.ba === 'Alacak'
                            ? 'text-rose-700 font-medium'
                            : 'text-slate-700'
                        }`}
                      >
                        {formatSignedSubUnit(entry.subUnit, entry.ba)}
                      </td>
                      <td
                        title={
                          voucherCreatedAtByKey.get(voucherKey)?.formatted ||
                          'İlk kayıt zamanı'
                        }
                        className="px-2.5 py-1.5 font-mono text-[11px] text-slate-600 tabular-nums whitespace-nowrap overflow-hidden text-ellipsis"
                      >
                        {voucherCreatedAtByKey.get(voucherKey)?.formatted || '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {filteredEntries.length > 0 && (
              <tfoot>
                <tr className="bg-slate-100 border-t-2 border-slate-300 font-semibold text-slate-900 tabular-nums">
                  <td colSpan={9} className="px-3 py-2 text-right text-xs">
                    NET TOPLAM ({tableTotals.voucherCount} Evrak · {filteredEntries.length} Satır)
                  </td>
                  <td className="px-2.5 py-2 text-right font-mono whitespace-nowrap">
                    {formatNetSigned(tableTotals.signedBase)}
                  </td>
                  <td className="px-2.5 py-2 text-right font-mono whitespace-nowrap">
                    {formatNetSigned(tableTotals.signedVat)}
                  </td>
                  <td className="px-2.5 py-2 text-right font-mono whitespace-nowrap">
                    {formatNetSigned(tableTotals.signedTotal)}
                  </td>
                  <td colSpan={4} className="px-2.5 py-2 text-right text-xs">
                    Borç: {formatNumber(tableTotals.debit)} · Alacak: -
                    {formatNumber(tableTotals.credit)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      <ConfirmDialog
        open={confirmRangeDeleteOpen}
        title="ID Aralığındaki Evrakları Sil"
        description={`${rangeMatchInfo.rangeLabel} aralığında eşleşen ${rangeMatchInfo.voucherCount} evrak (${rangeMatchInfo.entries.length} satır) kalıcı olarak silinecektir. Bu işlem geri alınamaz. Devam etmek istiyor musunuz?`}
        confirmLabel="Aralığı Sil"
        busy={deletingRange}
        onCancel={() => {
          if (!deletingRange) setConfirmRangeDeleteOpen(false);
        }}
        onConfirm={() => void handleConfirmRangeDelete()}
      />
    </div>
  );
}
