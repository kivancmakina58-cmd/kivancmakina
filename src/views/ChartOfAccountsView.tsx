import { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  ArrowDown,
  ArrowDownUp,
  ArrowUp,
  Download,
  Edit2,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  deleteChartAccount,
  importChartAccountsBatch,
  upsertChartAccount,
} from '../lib/firestoreActions';
import {
  formatNumber,
  sanitizeStr,
} from '../lib/format';
import type { AccountBalanceStat } from '../hooks/useFinanceData';
import {
  FIELD_LIMITS,
  type ChartAccount,
  type ChartAccountAPType,
  type UserPermissions,
} from '../types/finance';

interface ChartOfAccountsViewProps {
  ownerId: string;
  chartAccounts: ChartAccount[];
  deletedChartAccounts: ChartAccount[];
  seedAccountCodeSet: Set<string>;
  persistedChartAccountIds: Set<string>;
  accountBalancesByCode: Map<string, AccountBalanceStat>;
  permissions: UserPermissions;
  onToast: (msg: string) => void;
}

const AP_OPTIONS: ChartAccountAPType[] = ['Aktif', 'Pasif', 'Z Sermaye', 'Gel/Gid'];
const PAGE_SIZE = 100;

type ChartSortKey =
  | 'code'
  | 'name'
  | 'group'
  | 'shortCode'
  | 'apType'
  | 'selectable'
  | 'debit'
  | 'credit'
  | 'balance';

type ChartColKey = ChartSortKey | 'actions';
type SortDir = 'asc' | 'desc';

const CHART_COL_STORAGE_KEY = 'hesap_plani_col_widths_v1';

const DEFAULT_CHART_COL_WIDTHS: Record<ChartColKey, number> = {
  code: 118,
  name: 265,
  group: 78,
  shortCode: 185,
  apType: 96,
  selectable: 124,
  debit: 124,
  credit: 124,
  balance: 128,
  actions: 112,
};

const CHART_COL_ORDER: ChartColKey[] = [
  'code',
  'name',
  'group',
  'shortCode',
  'apType',
  'selectable',
  'debit',
  'credit',
  'balance',
  'actions',
];

const CHART_COLUMN_META: Record<
  ChartColKey,
  { label: string; align: 'left' | 'center' | 'right'; sortable: boolean }
> = {
  code: { label: 'HESAP KODU', align: 'left', sortable: true },
  name: { label: 'HESAP ADI', align: 'left', sortable: true },
  group: { label: 'GRUP', align: 'center', sortable: true },
  shortCode: { label: 'KISA_KODU', align: 'left', sortable: true },
  apType: { label: 'A/P', align: 'left', sortable: true },
  selectable: { label: 'SEÇİM GRUBU', align: 'center', sortable: true },
  debit: { label: 'BORÇ', align: 'right', sortable: true },
  credit: { label: 'ALACAK', align: 'right', sortable: true },
  balance: { label: 'BAKİYE', align: 'right', sortable: true },
  actions: { label: 'İŞLEM', align: 'right', sortable: false },
};

export function ChartOfAccountsView({
  ownerId,
  chartAccounts,
  deletedChartAccounts,
  seedAccountCodeSet,
  persistedChartAccountIds,
  accountBalancesByCode,
  permissions,
  onToast,
}: ChartOfAccountsViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [search, setSearch] = useState('');
  const [shortCodeFilter, setShortCodeFilter] = useState('ALL');
  const [apFilter, setApFilter] = useState<'ALL' | ChartAccountAPType>('ALL');
  const [selectableFilter, setSelectableFilter] = useState<
    'ALL' | 'selectable' | 'non_selectable'
  >('ALL');
  const [groupFilter, setGroupFilter] = useState('ALL');
  const [onlyWithActivity, setOnlyWithActivity] = useState(false);
  const [showDeleted, setShowDeleted] = useState(false);
  const [page, setPage] = useState(1);
  const [sortKey, setSortKey] = useState<ChartSortKey>('code');
  const [sortDir, setSortDir] = useState<SortDir>('asc');

  const [colWidths, setColWidths] = useState<Record<ChartColKey, number>>(() => {
    try {
      const raw = window.localStorage.getItem(CHART_COL_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Record<ChartColKey, unknown>>;
        const merged = { ...DEFAULT_CHART_COL_WIDTHS };
        for (const key of CHART_COL_ORDER) {
          const val = Number(parsed[key]);
          if (Number.isFinite(val) && val >= 54 && val <= 700) {
            merged[key] = Math.round(val);
          }
        }
        return merged;
      }
    } catch {
      // ignore storage errors
    }
    return { ...DEFAULT_CHART_COL_WIDTHS };
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(
        CHART_COL_STORAGE_KEY,
        JSON.stringify(colWidths),
      );
    } catch {
      // ignore storage errors
    }
  }, [colWidths]);

  const totalTableWidth = useMemo(
    () => CHART_COL_ORDER.reduce((sum, key) => sum + colWidths[key], 0),
    [colWidths],
  );

  const hasCustomColWidths = useMemo(
    () =>
      CHART_COL_ORDER.some(
        (key) => colWidths[key] !== DEFAULT_CHART_COL_WIDTHS[key],
      ),
    [colWidths],
  );

  function startColResize(col: ChartColKey, e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startW = colWidths[col];

    const onMove = (ev: MouseEvent) => {
      const nextW = Math.min(
        700,
        Math.max(54, Math.round(startW + (ev.clientX - startX))),
      );
      setColWidths((prev) =>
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

  function resetColWidth(col: ChartColKey) {
    setColWidths((prev) => ({
      ...prev,
      [col]: DEFAULT_CHART_COL_WIDTHS[col],
    }));
  }

  function resetAllColWidths() {
    setColWidths({ ...DEFAULT_CHART_COL_WIDTHS });
  }

  function toggleSort(key: ChartSortKey) {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      const isNumericCol =
        key === 'debit' || key === 'credit' || key === 'balance';
      setSortDir(isNumericCol ? 'desc' : 'asc');
    }
    setPage(1);
  }

  const [modalOpen, setModalOpen] = useState(false);
  const [editingCode, setEditingCode] = useState<string | null>(null);
  const [formCode, setFormCode] = useState('');
  const [formName, setFormName] = useState('');
  const [formGroup, setFormGroup] = useState('01');
  const [formShortCode, setFormShortCode] = useState('');
  const [formApType, setFormApType] = useState<ChartAccountAPType>('Aktif');
  const [formIsSelectable, setFormIsSelectable] = useState(true);
  const [saving, setSaving] = useState(false);
  const [togglingCode, setTogglingCode] = useState<string | null>(null);
  const [formError, setFormError] = useState('');
  const [confirmDeleteCode, setConfirmDeleteCode] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [shortPickerOpen, setShortPickerOpen] = useState(false);
  const [shortActiveIndex, setShortActiveIndex] = useState(0);
  const shortOptionRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const shortCodeOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const acc of chartAccounts) {
      counts.set(acc.shortCode, (counts.get(acc.shortCode) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) =>
      a[0].localeCompare(b[0], 'tr', { numeric: true }),
    );
  }, [chartAccounts]);

  const filteredShortCodeOptions = useMemo(() => {
    const q = formShortCode.trim().toLocaleLowerCase('tr');
    if (!q) return shortCodeOptions;
    return shortCodeOptions.filter(([sc]) =>
      sc.toLocaleLowerCase('tr').includes(q),
    );
  }, [shortCodeOptions, formShortCode]);

  const groupOptions = useMemo(() => {
    const set = new Set<string>();
    for (const acc of chartAccounts) {
      if (acc.group) set.add(acc.group);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'tr'));
  }, [chartAccounts]);

  const activeList = showDeleted ? deletedChartAccounts : chartAccounts;

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr');
    return activeList.filter((acc) => {
      if (shortCodeFilter !== 'ALL' && acc.shortCode !== shortCodeFilter) {
        return false;
      }
      if (apFilter !== 'ALL' && acc.apType !== apFilter) {
        return false;
      }
      if (selectableFilter === 'selectable' && acc.isSelectable === false) {
        return false;
      }
      if (selectableFilter === 'non_selectable' && acc.isSelectable !== false) {
        return false;
      }
      if (groupFilter !== 'ALL' && acc.group !== groupFilter) {
        return false;
      }
      if (onlyWithActivity && !accountBalancesByCode.has(acc.code)) {
        return false;
      }
      if (q) {
        const hay = `${acc.code} ${acc.name} ${acc.shortCode} ${acc.group}`.toLocaleLowerCase('tr');
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    activeList,
    search,
    shortCodeFilter,
    apFilter,
    selectableFilter,
    groupFilter,
    onlyWithActivity,
    accountBalancesByCode,
  ]);

  const sortedAccounts = useMemo(() => {
    const mult = sortDir === 'asc' ? 1 : -1;
    const list = [...filteredAccounts];
    list.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'code') {
        cmp = a.code.localeCompare(b.code, 'tr', { numeric: true });
      } else if (sortKey === 'name') {
        cmp = a.name.localeCompare(b.name, 'tr');
      } else if (sortKey === 'group') {
        cmp = a.group.localeCompare(b.group, 'tr', { numeric: true });
      } else if (sortKey === 'shortCode') {
        cmp = a.shortCode.localeCompare(b.shortCode, 'tr', { numeric: true });
      } else if (sortKey === 'apType') {
        cmp = a.apType.localeCompare(b.apType, 'tr');
      } else if (sortKey === 'selectable') {
        const av = a.isSelectable !== false ? 1 : 0;
        const bv = b.isSelectable !== false ? 1 : 0;
        cmp = bv - av;
      } else {
        const statA = accountBalancesByCode.get(a.code);
        const statB = accountBalancesByCode.get(b.code);
        const av =
          sortKey === 'debit'
            ? (statA?.debit ?? 0)
            : sortKey === 'credit'
              ? (statA?.credit ?? 0)
              : (statA?.balance ?? 0);
        const bv =
          sortKey === 'debit'
            ? (statB?.debit ?? 0)
            : sortKey === 'credit'
              ? (statB?.credit ?? 0)
              : (statB?.balance ?? 0);
        cmp = av - bv;
      }
      if (cmp !== 0) return cmp * mult;
      return a.code.localeCompare(b.code, 'tr', { numeric: true });
    });
    return list;
  }, [filteredAccounts, sortKey, sortDir, accountBalancesByCode]);

  const totalPages = Math.max(1, Math.ceil(sortedAccounts.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedAccounts = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return sortedAccounts.slice(start, start + PAGE_SIZE);
  }, [sortedAccounts, safePage]);

  const summaryStats = useMemo(() => {
    let customCount = 0;
    let selectableCount = 0;
    let nonSelectableCount = 0;
    let activeMovementCount = 0;
    let totalDebit = 0;
    let totalCredit = 0;
    for (const acc of chartAccounts) {
      if (acc.isCustom) customCount += 1;
      if (acc.isSelectable === false) nonSelectableCount += 1;
      else selectableCount += 1;
      const stat = accountBalancesByCode.get(acc.code);
      if (stat && stat.entryCount > 0) {
        activeMovementCount += 1;
        totalDebit += stat.debit;
        totalCredit += stat.credit;
      }
    }
    return {
      total: chartAccounts.length,
      customCount,
      selectableCount,
      nonSelectableCount,
      activeMovementCount,
      totalDebit,
      totalCredit,
    };
  }, [chartAccounts, accountBalancesByCode]);

  function openNewModal() {
    if (!permissions.canCreate) return;
    setEditingCode(null);
    setFormCode('');
    setFormName('');
    setFormGroup('01');
    setFormShortCode(shortCodeFilter !== 'ALL' ? shortCodeFilter : '120 Alacaklar');
    setFormApType('Aktif');
    setFormIsSelectable(selectableFilter === 'non_selectable' ? false : true);
    setFormError('');
    setModalOpen(true);
  }

  function openEditModal(acc: ChartAccount) {
    if (!permissions.canEdit) return;
    setEditingCode(acc.code);
    setFormCode(acc.code);
    setFormName(acc.name);
    setFormGroup(acc.group);
    setFormShortCode(acc.shortCode);
    setFormApType(acc.apType);
    setFormIsSelectable(acc.isSelectable !== false);
    setFormError('');
    setModalOpen(true);
  }

  function openDuplicateModal(acc: ChartAccount) {
    if (!permissions.canCreate) return;
    setEditingCode(null);
    setFormCode(acc.code);
    setFormName(acc.name);
    setFormGroup(acc.group);
    setFormShortCode(acc.shortCode);
    setFormApType(acc.apType);
    setFormIsSelectable(acc.isSelectable !== false);
    setFormError('');
    setModalOpen(true);
  }

  async function handleSaveAccount(e: React.FormEvent) {
    e.preventDefault();
    const cleanCode = sanitizeStr(formCode, FIELD_LIMITS.chartCode);
    const cleanName = sanitizeStr(formName, FIELD_LIMITS.chartName);
    const cleanGroup = sanitizeStr(formGroup || '01', FIELD_LIMITS.chartGroup) || '01';
    const cleanShort =
      sanitizeStr(formShortCode || cleanCode, FIELD_LIMITS.chartShortCode) ||
      cleanCode;

    if (!cleanCode || !cleanName) {
      setFormError('Hesap kodu ve hesap adı zorunludur.');
      return;
    }

    if (
      !editingCode &&
      chartAccounts.some(
        (a) => a.code.toLowerCase() === cleanCode.toLowerCase(),
      )
    ) {
      setFormError(`"${cleanCode}" hesap kodu zaten mevcut.`);
      return;
    }

    setSaving(true);
    setFormError('');
    try {
      await upsertChartAccount(ownerId, {
        code: cleanCode,
        name: cleanName,
        group: cleanGroup,
        shortCode: cleanShort,
        apType: formApType,
        isDeleted: false,
        isCustom: true,
        isSelectable: formIsSelectable,
      });
      setModalOpen(false);
      onToast(
        editingCode
          ? `${cleanCode} hesabı güncellendi.`
          : `${cleanCode} hesap planına eklendi.`,
      );
    } catch (err) {
      let detail = '';
      if (err instanceof Error && err.message) {
        try {
          const parsed = JSON.parse(err.message) as { error?: string };
          detail = parsed.error || err.message;
        } catch {
          detail = err.message;
        }
      }
      setFormError(
        detail
          ? `Kayıt sırasında hata oluştu: ${detail}`
          : 'Kayıt sırasında hata oluştu. Lütfen tekrar deneyin.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(acc: ChartAccount) {
    if (!permissions.canDelete) return;
    await deleteChartAccount(ownerId, acc, seedAccountCodeSet.has(acc.code));
    setConfirmDeleteCode(null);
    onToast(`${acc.code} hesabı kaldırıldı.`);
  }

  async function handleRestore(acc: ChartAccount) {
    if (!permissions.canEdit) return;
    await upsertChartAccount(ownerId, {
      code: acc.code,
      name: acc.name,
      group: acc.group,
      shortCode: acc.shortCode,
      apType: acc.apType,
      isDeleted: false,
      isCustom: false,
      isSelectable: acc.isSelectable !== false,
    });
    onToast(`${acc.code} hesabı tekrar etkinleştirildi.`);
  }

  async function handleToggleSelectable(acc: ChartAccount) {
    if (!permissions.canEdit || togglingCode) return;
    const nextSelectable = acc.isSelectable === false;
    setTogglingCode(acc.code);
    try {
      await upsertChartAccount(ownerId, {
        code: acc.code,
        name: acc.name,
        group: acc.group,
        shortCode: acc.shortCode,
        apType: acc.apType,
        isDeleted: false,
        isCustom: true,
        isSelectable: nextSelectable,
      });
      onToast(
        `${acc.code} hesabı "${nextSelectable ? 'Seçilebilir' : 'Seçilemez'}" grubuna alındı.`,
      );
    } catch {
      onToast('Hesap seçim grubu güncellenemedi.');
    } finally {
      setTogglingCode(null);
    }
  }

  function normalizeExcelApType(rawAp: string): ChartAccountAPType {
    const trimmed = rawAp.trim();
    if (
      trimmed === 'Aktif' ||
      trimmed === 'Pasif' ||
      trimmed === 'Z Sermaye' ||
      trimmed === 'Gel/Gid'
    ) {
      return trimmed;
    }
    const lower = trimmed.toLocaleLowerCase('tr');
    if (lower.includes('gel') || lower.includes('gid')) return 'Gel/Gid';
    if (lower.includes('sermaye')) return 'Z Sermaye';
    if (lower.includes('pasif')) return 'Pasif';
    return 'Aktif';
  }

  function normalizeExcelSelectable(rawVal: string): boolean {
    const lower = rawVal.trim().toLocaleLowerCase('tr');
    if (!lower) return true;
    if (
      lower === 'seçilemez' ||
      lower === 'secilemez' ||
      lower === 'hayır' ||
      lower === 'hayir' ||
      lower === 'pasif' ||
      lower === 'false' ||
      lower === '0' ||
      lower === 'no'
    ) {
      return false;
    }
    return true;
  }

  async function handleImportExcel(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !permissions.canCreate) return;
    setImporting(true);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const firstSheetName = wb.SheetNames[0];
      const firstSheet = firstSheetName ? wb.Sheets[firstSheetName] : undefined;
      if (!firstSheet) {
        onToast('Excel dosyasında geçerli sayfa bulunamadı.');
        return;
      }

      const matrix = XLSX.utils.sheet_to_json<unknown[]>(firstSheet, {
        header: 1,
        defval: '',
      });
      const nonEmptyRows = matrix.filter((row) =>
        Array.isArray(row) &&
        row.some((cell) => String(cell ?? '').trim().length > 0),
      );
      if (nonEmptyRows.length === 0) {
        onToast('Excel dosyasında geçerli hesap planı satırı bulunamadı.');
        return;
      }

      const cleanCell = (val: unknown) =>
        String(val ?? '')
          .replace(/\u00A0/g, ' ')
          .trim();

      const headerCandidates = nonEmptyRows[0].map((c) =>
        cleanCell(c).toLocaleUpperCase('tr'),
      );
      const isHeaderRow = headerCandidates.some(
        (h) =>
          h === 'HESAP KODU' ||
          h === 'HESAP ADI' ||
          h === 'KOD' ||
          h === 'KODU' ||
          h === 'CODE' ||
          h === 'KISA_KODU' ||
          h === 'A/P' ||
          h.startsWith('HESAP K') ||
          h.startsWith('HESAP A'),
      );

      let codeIdx = 0;
      let nameIdx = 1;
      let groupIdx = 2;
      let shortCodeIdx = 3;
      let apIdx = 4;
      let selectableIdx = -1;
      let startRow = 0;

      if (isHeaderRow) {
        startRow = 1;
        const findCol = (...targets: string[]) =>
          headerCandidates.findIndex((h) =>
            targets.some((t) => h === t || h.startsWith(t)),
          );
        const detectedCode = findCol('HESAP KODU', 'HESAP_KODU', 'HESAP K', 'KODU', 'KOD', 'CODE');
        const detectedName = findCol('HESAP ADI', 'HESAP_ADI', 'HESAP A', 'ADI', 'AD', 'NAME');
        const detectedGroup = findCol('GRUP KODU', 'GRUP', 'GROUP');
        const detectedShort = findCol('KISA_KODU', 'KISA KODU', 'KISA_KOD', 'KISA KOD', 'ANA GRUP', 'SHORT');
        const detectedAp = findCol('A/P TÜRÜ', 'A/P TURU', 'A/P', 'AP', 'TÜR', 'TUR');
        const detectedSelectable = findCol(
          'SEÇİM GRUBU',
          'SECIM GRUBU',
          'SEÇİM DURUMU',
          'SECIM DURUMU',
          'SEÇİLEBİLİR',
          'SECILEBILIR',
          'SEÇİM',
          'SECIM',
        );

        if (detectedCode !== -1) codeIdx = detectedCode;
        if (detectedName !== -1) nameIdx = detectedName;
        if (detectedGroup !== -1) groupIdx = detectedGroup;
        if (detectedShort !== -1) shortCodeIdx = detectedShort;
        if (detectedAp !== -1) apIdx = detectedAp;
        if (detectedSelectable !== -1) selectableIdx = detectedSelectable;
      } else {
        selectableIdx = 5;
      }

      const deduped = new Map<
        string,
        {
          code: string;
          name: string;
          group: string;
          shortCode: string;
          apType: ChartAccountAPType;
          isSelectable: boolean;
        }
      >();

      for (let i = startRow; i < nonEmptyRows.length; i++) {
        const row = nonEmptyRows[i];
        const code = sanitizeStr(cleanCell(row[codeIdx]), FIELD_LIMITS.chartCode);
        const name = sanitizeStr(cleanCell(row[nameIdx]), FIELD_LIMITS.chartName);
        if (!code || !name) continue;

        const rawGroup = groupIdx >= 0 ? cleanCell(row[groupIdx]) : '';
        const rawShort = shortCodeIdx >= 0 ? cleanCell(row[shortCodeIdx]) : '';
        const rawAp = apIdx >= 0 ? cleanCell(row[apIdx]) : '';
        const rawSelectable = selectableIdx >= 0 ? cleanCell(row[selectableIdx]) : '';

        const group =
          sanitizeStr(rawGroup || '01', FIELD_LIMITS.chartGroup) || '01';
        const shortCode =
          sanitizeStr(
            rawShort || code.split('.')[0] || 'Genel',
            FIELD_LIMITS.chartShortCode,
          ) || 'Genel';
        const apType = normalizeExcelApType(rawAp);
        const isSelectable = normalizeExcelSelectable(rawSelectable);

        deduped.set(code, { code, name, group, shortCode, apType, isSelectable });
      }

      const parsed = Array.from(deduped.values());
      if (parsed.length === 0) {
        onToast('Excel dosyasında geçerli hesap planı satırı bulunamadı.');
        return;
      }
      const count = await importChartAccountsBatch(
        ownerId,
        parsed,
        persistedChartAccountIds,
      );
      onToast(`${count} hesap planı satırı Excel dosyasından içe aktarıldı.`);
    } catch {
      onToast('Excel dosyası okunamadı.');
    } finally {
      setImporting(false);
    }
  }

  function handleExportExcel() {
    const rows = sortedAccounts.map((acc) => {
      const stat = accountBalancesByCode.get(acc.code);
      return {
        'HESAP KODU': acc.code,
        'HESAP ADI': acc.name,
        GRUP: acc.group,
        KISA_KODU: acc.shortCode,
        'A/P': acc.apType,
        'SEÇİM GRUBU': acc.isSelectable === false ? 'Seçilemez' : 'Seçilebilir',
        'BORÇ TOPLAM': stat?.debit ?? 0,
        'ALACAK TOPLAM': stat?.credit ?? 0,
        BAKİYE: stat?.balance ?? 0,
      };
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Hesap Planı');
    XLSX.writeFile(wb, 'hesap-plani.xlsx');
  }

  return (
    <div className="space-y-5">
      {/* Top Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="text-lg font-display font-bold text-slate-900">
            Tekdüzen Hesap Planı
          </h2>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
            <span>{summaryStats.total.toLocaleString('tr-TR')} Aktif Hesap</span>
            <span aria-hidden="true">·</span>
            <span className="text-emerald-700 font-medium">
              {summaryStats.selectableCount.toLocaleString('tr-TR')} Seçilebilir
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-rose-700 font-medium">
              {summaryStats.nonSelectableCount.toLocaleString('tr-TR')} Seçilemez
            </span>
            <span aria-hidden="true">·</span>
            <span>{shortCodeOptions.length} Ana Grup</span>
            <span aria-hidden="true">·</span>
            <span>{summaryStats.activeMovementCount} Hareketli Hesap</span>
            {summaryStats.customCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-700 font-medium">
                  {summaryStats.customCount} Özel/Düzenlenmiş
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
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
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{importing ? 'Aktarılıyor...' : 'Excel İçe Aktar'}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Excel İndir</span>
          </button>

          {permissions.canCreate && (
            <button
              type="button"
              onClick={openNewModal}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Yeni Hesap Ekle</span>
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Hesap kodu, hesap adı veya grup ara (ör. 100.01, Kasa, 253)..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
            />
          </div>

          <div className="md:col-span-4">
            <select
              value={shortCodeFilter}
              onChange={(e) => {
                setShortCodeFilter(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
            >
              <option value="ALL">Tüm Ana Hesap Grupları ({chartAccounts.length})</option>
              {shortCodeOptions.map(([sc, cnt]) => (
                <option key={sc} value={sc}>
                  {sc} ({cnt})
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              value={groupFilter}
              onChange={(e) => {
                setGroupFilter(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
            >
              <option value="ALL">Tüm Grup Kodları</option>
              {groupOptions.map((g) => (
                <option key={g} value={g}>
                  Grup {g}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['ALL', ...AP_OPTIONS] as const).map((ap) => (
                <button
                  key={ap}
                  type="button"
                  onClick={() => {
                    setApFilter(ap);
                    setPage(1);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    apFilter === ap
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {ap === 'ALL' ? 'Tümü' : ap}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'ALL', label: 'Tüm Seçim Grupları' },
                  {
                    id: 'selectable',
                    label: `Seçilebilir (${summaryStats.selectableCount})`,
                  },
                  {
                    id: 'non_selectable',
                    label: `Seçilemez (${summaryStats.nonSelectableCount})`,
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setSelectableFilter(opt.id);
                    setPage(1);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    selectableFilter === opt.id
                      ? opt.id === 'selectable'
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : opt.id === 'non_selectable'
                          ? 'bg-rose-600 text-white shadow-sm'
                          : 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyWithActivity}
                onChange={(e) => {
                  setOnlyWithActivity(e.target.checked);
                  setPage(1);
                }}
                className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
              />
              <span>Sadece hareket görenler</span>
            </label>

            {deletedChartAccounts.length > 0 && (
              <label className="inline-flex items-center gap-2 text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showDeleted}
                  onChange={(e) => {
                    setShowDeleted(e.target.checked);
                    setPage(1);
                  }}
                  className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                />
                <span>Kaldırılanları göster ({deletedChartAccounts.length})</span>
              </label>
            )}

            {hasCustomColWidths && (
              <button
                type="button"
                onClick={resetAllColWidths}
                className="text-[11px] font-medium text-amber-700 hover:underline cursor-pointer whitespace-nowrap"
              >
                Sütun Genişliklerini Sıfırla
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Ledger Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table
            width={totalTableWidth}
            className="table-fixed min-w-full text-xs text-left border-collapse"
          >
            <colgroup>
              {CHART_COL_ORDER.map((colKey) => (
                <col key={colKey} width={colWidths[colKey]} />
              ))}
            </colgroup>
            <thead>
              <tr className="bg-slate-900 text-white border-b border-slate-200 select-none">
                {CHART_COL_ORDER.map((colKey) => {
                  const meta = CHART_COLUMN_META[colKey];
                  const isSorted = meta.sortable && sortKey === colKey;
                  const alignClass =
                    meta.align === 'right'
                      ? 'text-right'
                      : meta.align === 'center'
                        ? 'text-center'
                        : 'text-left';

                  return (
                    <th
                      key={colKey}
                      className={`relative px-3 pr-3.5 py-2 font-semibold whitespace-nowrap overflow-hidden ${alignClass}`}
                    >
                      {meta.sortable ? (
                        <button
                          type="button"
                          onClick={() => toggleSort(colKey as ChartSortKey)}
                          title={`${meta.label} sütununa göre sırala`}
                          className={`inline-flex items-center gap-1 cursor-pointer max-w-full truncate transition-colors ${
                            meta.align === 'right'
                              ? 'justify-end w-full'
                              : meta.align === 'center'
                                ? 'justify-center w-full'
                                : ''
                          } ${
                            isSorted
                              ? 'text-amber-300'
                              : 'text-white hover:text-amber-200'
                          }`}
                        >
                          <span className="truncate">{meta.label}</span>
                          {isSorted ? (
                            sortDir === 'asc' ? (
                              <ArrowUp className="w-3 h-3 shrink-0" />
                            ) : (
                              <ArrowDown className="w-3 h-3 shrink-0" />
                            )
                          ) : (
                            <ArrowDownUp className="w-3 h-3 opacity-55 shrink-0" />
                          )}
                        </button>
                      ) : (
                        <span className="block truncate">{meta.label}</span>
                      )}
                      <span
                        role="separator"
                        aria-orientation="vertical"
                        title="Sütun genişliğini sürükleyerek ayarlayın (çift tık: sıfırla)"
                        onMouseDown={(e) => startColResize(colKey, e)}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          resetColWidth(colKey);
                        }}
                        className="absolute top-0 right-0 h-full w-2.5 cursor-col-resize flex items-center justify-center group z-10"
                      >
                        <span className="w-[2px] h-4 rounded-full bg-slate-600/70 group-hover:bg-amber-400 transition-colors" />
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pagedAccounts.length === 0 ? (
                <tr>
                  <td
                    colSpan={10}
                    className="px-4 py-12 text-center text-slate-500"
                  >
                    Filtreye uygun hesap bulunamadı.
                  </td>
                </tr>
              ) : (
                pagedAccounts.map((acc) => {
                  const stat = accountBalancesByCode.get(acc.code);
                  const debit = stat?.debit ?? 0;
                  const credit = stat?.credit ?? 0;
                  const balance = stat?.balance ?? 0;
                  const isConfirming = confirmDeleteCode === acc.code;
                  const isSelectable = acc.isSelectable !== false;

                  return (
                    <tr
                      key={acc.code}
                      className={`hover:bg-slate-50/80 transition-colors ${
                        !isSelectable ? 'bg-slate-50/60' : ''
                      }`}
                    >
                      <td
                        title={acc.code}
                        className="px-3 py-1.5 font-mono font-semibold text-slate-900 whitespace-nowrap overflow-hidden text-ellipsis tabular-nums"
                      >
                        {acc.code}
                      </td>
                      <td
                        title={acc.name}
                        className="px-3 py-1.5 text-slate-800 font-medium whitespace-nowrap overflow-hidden text-ellipsis"
                      >
                        <span className={!isSelectable ? 'text-slate-500' : ''}>
                          {acc.name}
                        </span>
                        {acc.isCustom && (
                          <span className="ml-2 text-[11px] text-amber-700 font-normal">
                            · Özel
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-1.5 text-center font-mono text-slate-600 tabular-nums whitespace-nowrap overflow-hidden text-ellipsis">
                        {acc.group}
                      </td>
                      <td
                        title={acc.shortCode}
                        className="px-3 py-1.5 text-slate-600 whitespace-nowrap overflow-hidden text-ellipsis"
                      >
                        {acc.shortCode}
                      </td>
                      <td className="px-3 py-1.5 whitespace-nowrap overflow-hidden text-ellipsis">
                        <span
                          className={`font-medium ${
                            acc.apType === 'Aktif'
                              ? 'text-emerald-700'
                              : acc.apType === 'Pasif'
                                ? 'text-rose-700'
                                : acc.apType === 'Gel/Gid'
                                  ? 'text-amber-700'
                                  : 'text-slate-700'
                          }`}
                        >
                          {acc.apType}
                        </span>
                      </td>
                      <td className="px-3 py-1.5 text-center whitespace-nowrap overflow-hidden">
                        {permissions.canEdit && !showDeleted ? (
                          <button
                            type="button"
                            disabled={togglingCode === acc.code}
                            onClick={() => void handleToggleSelectable(acc)}
                            title={
                              isSelectable
                                ? 'Tıklayarak "Seçilemez" grubuna alın'
                                : 'Tıklayarak "Seçilebilir" grubuna alın'
                            }
                            className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors cursor-pointer disabled:opacity-50 ${
                              isSelectable
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                            }`}
                          >
                            {isSelectable ? 'Seçilebilir' : 'Seçilemez'}
                          </button>
                        ) : (
                          <span
                            className={`inline-block px-2.5 py-1 text-[11px] font-semibold rounded-md border ${
                              isSelectable
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-rose-50 text-rose-700 border-rose-200'
                            }`}
                          >
                            {isSelectable ? 'Seçilebilir' : 'Seçilemez'}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap overflow-hidden text-ellipsis">
                        {debit > 0 ? formatNumber(debit) : '—'}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap overflow-hidden text-ellipsis">
                        {credit > 0 ? formatNumber(credit) : '—'}
                      </td>
                      <td
                        className={`px-3 py-1.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap overflow-hidden text-ellipsis ${
                          balance > 0
                            ? 'text-emerald-700'
                            : balance < 0
                              ? 'text-rose-700'
                              : 'text-slate-400'
                        }`}
                      >
                        {balance !== 0 ? formatNumber(balance) : '0,00'}
                      </td>
                      <td className="px-3 py-1.5 text-right whitespace-nowrap overflow-hidden">
                        {showDeleted ? (
                          permissions.canEdit && (
                            <button
                              type="button"
                              onClick={() => void handleRestore(acc)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-50 rounded cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Geri Al</span>
                            </button>
                          )
                        ) : isConfirming ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleDelete(acc)}
                              className="px-2 py-1 text-[11px] font-semibold bg-rose-600 text-white rounded hover:bg-rose-700 cursor-pointer"
                            >
                              Sil
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteCode(null)}
                              className="px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 rounded cursor-pointer"
                            >
                              İptal
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            {permissions.canCreate && (
                              <button
                                type="button"
                                title={`${acc.code} bilgilerini yeni hesap kartına kopyala`}
                                onClick={() => openDuplicateModal(acc)}
                                className="p-1.5 text-emerald-700 hover:text-emerald-900 hover:bg-emerald-50 rounded cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {permissions.canEdit && (
                              <button
                                type="button"
                                title="Düzenle"
                                onClick={() => openEditModal(acc)}
                                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {permissions.canDelete && (
                              <button
                                type="button"
                                title="Sil / Kaldır"
                                onClick={() => setConfirmDeleteCode(acc.code)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-slate-600 tabular-nums">
          <div>
            Toplam <strong>{filteredAccounts.length.toLocaleString('tr-TR')}</strong>{' '}
            kayıttan{' '}
            <strong>
              {filteredAccounts.length === 0
                ? 0
                : (safePage - 1) * PAGE_SIZE + 1}
              –{Math.min(safePage * PAGE_SIZE, filteredAccounts.length)}
            </strong>{' '}
            arası gösteriliyor
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 bg-white border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
            >
              Önceki
            </button>
            <span className="px-2 font-medium text-slate-800">
              Sayfa {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1.5 bg-white border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
            >
              Sonraki
            </button>
          </div>
        </div>
      </div>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl w-full max-w-lg shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {editingCode
                  ? `Hesap Düzenle (${editingCode})`
                  : 'Yeni Hesap Kartı Ekle'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-800 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveAccount(e)} className="p-5 space-y-4">
              {formError && (
                <div className="px-3 py-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    HESAP KODU *
                  </label>
                  <input
                    type="text"
                    required
                    disabled={Boolean(editingCode)}
                    maxLength={FIELD_LIMITS.chartCode}
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value)}
                    placeholder="Örn: 120.A29"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    GRUP *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={FIELD_LIMITS.chartGroup}
                    value={formGroup}
                    onChange={(e) => setFormGroup(e.target.value)}
                    placeholder="01"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    A/P TÜRÜ *
                  </label>
                  <select
                    value={formApType}
                    onChange={(e) =>
                      setFormApType(e.target.value as ChartAccountAPType)
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                  >
                    {AP_OPTIONS.map((ap) => (
                      <option key={ap} value={ap}>
                        {ap}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  HESAP ADI *
                </label>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.chartName}
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Örn: ABC İnşaat Hafriyat Ltd."
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                />
              </div>

              <div className="relative">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  KISA_KODU (Ana Grup) *
                </label>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.chartShortCode}
                  value={formShortCode}
                  onFocus={() => {
                    setShortPickerOpen(true);
                    setShortActiveIndex(0);
                  }}
                  onBlur={() => {
                    window.setTimeout(() => setShortPickerOpen(false), 120);
                  }}
                  onChange={(e) => {
                    setFormShortCode(e.target.value);
                    setShortPickerOpen(true);
                    setShortActiveIndex(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setShortPickerOpen(true);
                      setShortActiveIndex((prev) => {
                        const next =
                          filteredShortCodeOptions.length === 0
                            ? 0
                            : Math.min(filteredShortCodeOptions.length - 1, prev + 1);
                        shortOptionRefs.current[next]?.scrollIntoView({ block: 'nearest' });
                        return next;
                      });
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setShortPickerOpen(true);
                      setShortActiveIndex((prev) => {
                        const next = Math.max(0, prev - 1);
                        shortOptionRefs.current[next]?.scrollIntoView({ block: 'nearest' });
                        return next;
                      });
                    } else if (e.key === 'Enter' && shortPickerOpen && filteredShortCodeOptions.length > 0) {
                      e.preventDefault();
                      const chosen =
                        filteredShortCodeOptions[
                          Math.min(shortActiveIndex, filteredShortCodeOptions.length - 1)
                        ];
                      if (chosen) {
                        setFormShortCode(chosen[0]);
                        setShortPickerOpen(false);
                      }
                    } else if (e.key === 'Escape' && shortPickerOpen) {
                      e.preventDefault();
                      e.stopPropagation();
                      setShortPickerOpen(false);
                    }
                  }}
                  placeholder="Örn: 120 Alacaklar"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                />
                {shortPickerOpen && filteredShortCodeOptions.length > 0 && (
                  <div className="absolute left-0 right-0 top-full mt-1 z-20 bg-white border border-slate-300 rounded-lg shadow-xl max-h-44 overflow-y-auto divide-y divide-slate-100">
                    {filteredShortCodeOptions.slice(0, 40).map(([sc, count], idx) => {
                      const isActive = idx === Math.min(shortActiveIndex, filteredShortCodeOptions.length - 1);
                      return (
                        <button
                          key={sc}
                          ref={(el) => {
                            shortOptionRefs.current[idx] = el;
                          }}
                          type="button"
                          onMouseEnter={() => setShortActiveIndex(idx)}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setFormShortCode(sc);
                            setShortPickerOpen(false);
                          }}
                          className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between cursor-pointer ${
                            isActive ? 'bg-amber-100 text-slate-900 font-semibold' : 'hover:bg-amber-50 text-slate-700'
                          }`}
                        >
                          <span className="truncate">{sc}</span>
                          <span className="text-[10px] font-mono text-slate-400 shrink-0 ml-2">
                            {count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  HAREKET SEÇİM GRUBU *
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setFormIsSelectable(true)}
                    className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                      formIsSelectable
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    Seçilebilir
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormIsSelectable(false)}
                    className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                      !formIsSelectable
                        ? 'bg-rose-600 text-white border-rose-600'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    Seçilemez
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  Hareketler sayfasında hesap seçilirken yalnızca &quot;Seçilebilir&quot; gruptaki hesaplar listelenir.
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  İptal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Kaydediliyor...' : 'Kaydet'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
