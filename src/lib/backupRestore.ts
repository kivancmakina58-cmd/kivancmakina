import {
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type WriteBatch,
} from 'firebase/firestore';
import { DEFAULT_CHART_OF_ACCOUNTS } from '../data/defaultChartOfAccounts';
import {
  DEFAULT_MACHINES,
  buildPartnersFromShareRate,
} from '../data/defaultMachines';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  buildChartAccountDocId,
  buildMachineSeedDocId,
  getNextEntryNoForPrefix,
  getVoucherKey,
  parseFlexibleDateISO,
  sanitizeStr,
  todayISO,
} from './format';
import {
  REPORT_SUBPAGES,
  FIELD_LIMITS,
  type ChartAccount,
  type ChartAccountAPType,
  type JournalBA,
  type JournalEntry,
  type Machine,
  type MachinePartner,
  type MachineStatus,
  type NavTab,
  type ReportSubPageId,
  type SubUserGrant,
  type SubUserStatus,
} from '../types/finance';

export type RestoreMode = 'replace' | 'merge';

export interface ParsedBackupSettings {
  mainOwnerIdPrefix: string;
  provisionalTaxRate?: number;
  enabledVatRates?: number[];
  defaultVatRate?: number;
  subUserGrants: Omit<SubUserGrant, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>[];
}

export interface ParsedAccountingBackup {
  filename: string;
  fileType: 'zip' | 'json';
  exportedAt: string;
  exportedBy: string;
  sourceOwnerId: string;
  hasJournalEntries: boolean;
  hasChartAccounts: boolean;
  hasMachines: boolean;
  hasSettings: boolean;
  journalEntries: Omit<JournalEntry, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>[];
  voucherCount: number;
  chartAccounts: Omit<ChartAccount, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>[];
  machines: Omit<Machine, 'ownerId' | 'createdAt' | 'updatedAt'>[];
  settings: ParsedBackupSettings | null;
  skippedRows: number;
}

export interface RestoreBackupOptions {
  mode: RestoreMode;
  includeJournalEntries: boolean;
  includeChartAccounts: boolean;
  includeMachines: boolean;
  includeSettings: boolean;
}

export interface RestoreBackupSummary {
  restoredJournalLines: number;
  restoredVouchers: number;
  restoredChartAccounts: number;
  restoredMachines: number;
  restoredSubUsers: number;
  restoredSettings: boolean;
  warnings: string[];
}

const VALID_AP_TYPES = new Set<ChartAccountAPType>([
  'Aktif',
  'Pasif',
  'Z Sermaye',
  'Gel/Gid',
]);

const VALID_MACHINE_STATUSES = new Set<MachineStatus>([
  'active',
  'passive',
  'maintenance',
  'idle',
]);

const VALID_NAV_TABS = new Set<NavTab>([
  'data_entry',
  'chart_of_accounts',
  'machines',
  'reports',
  'kontrol',
  'settings',
]);

const VALID_REPORT_IDS = new Set<ReportSubPageId>(
  REPORT_SUBPAGES.map((r) => r.id),
);

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function asString(val: unknown): string {
  if (typeof val === 'string') return val;
  if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  return '';
}

function asNumber(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeIsoDate(val: unknown, fallback = ''): string {
  const raw = asString(val).trim();
  if (!raw) return fallback;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const parsed = parseFlexibleDateISO(raw);
  if (parsed) return parsed;
  if (/^\d{4}-\d{2}-\d{2}T/.test(raw)) return raw.slice(0, 10);
  return fallback;
}

function normalizePeriod(val: unknown, dateIso: string): string {
  const raw = asString(val).trim();
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(raw)) return raw;
  if (/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(dateIso)) {
    return dateIso.slice(0, 7);
  }
  return todayISO().slice(0, 7);
}

function sanitizeJournalEntries(raw: unknown): {
  entries: ParsedAccountingBackup['journalEntries'];
  skipped: number;
} {
  if (!Array.isArray(raw)) return { entries: [], skipped: 0 };
  const entries: ParsedAccountingBackup['journalEntries'] = [];
  let skipped = 0;
  const fallbackDate = todayISO();

  for (const item of raw) {
    const rec = asRecord(item);
    if (!rec) {
      skipped += 1;
      continue;
    }

    const accountCode = sanitizeStr(
      asString(rec.accountCode),
      FIELD_LIMITS.chartCode,
    );
    const accountName = sanitizeStr(
      asString(rec.accountName),
      FIELD_LIMITS.chartName,
    );
    const rawBa = asString(rec.ba).trim();
    const ba: JournalBA | null =
      rawBa === 'Borç' || rawBa === 'Alacak' ? rawBa : null;
    const baseAmount = round2(Math.max(0, asNumber(rec.baseAmount, 0)));
    const vatAmount = round2(Math.max(0, asNumber(rec.vatAmount, 0)));
    const rawTotal = round2(asNumber(rec.totalAmount, 0));
    const totalAmount =
      rawTotal > 0 ? Math.min(1000000000, rawTotal) : round2(baseAmount + vatAmount);

    if (!accountCode || !accountName || !ba || totalAmount <= 0) {
      skipped += 1;
      continue;
    }

    const date = normalizeIsoDate(rec.date, fallbackDate);
    const dueDate = normalizeIsoDate(rec.dueDate, '');
    const period = normalizePeriod(rec.period, date);
    const entryNo = Math.min(
      100000000,
      Math.max(1, Math.round(asNumber(rec.entryNo, 1))),
    );
    const lineOrderRaw = rec.lineOrder != null ? Math.round(asNumber(rec.lineOrder, 1)) : 1;
    const lineOrder = Math.min(500, Math.max(1, lineOrderRaw));

    entries.push({
      entryNo,
      idPrefix: sanitizeStr(asString(rec.idPrefix), FIELD_LIMITS.idPrefix),
      lineOrder,
      date,
      period,
      docNo: sanitizeStr(asString(rec.docNo), FIELD_LIMITS.docNo),
      accountCode,
      accountName,
      ba,
      description: sanitizeStr(asString(rec.description), FIELD_LIMITS.description),
      machine: sanitizeStr(asString(rec.machine), FIELD_LIMITS.journalMachine),
      baseAmount: Math.min(1000000000, baseAmount),
      vatAmount: Math.min(1000000000, vatAmount),
      totalAmount,
      dueDate,
      subUnit: sanitizeStr(asString(rec.subUnit), FIELD_LIMITS.subUnit),
    });
  }

  return { entries, skipped };
}

function sanitizeChartAccounts(raw: unknown): {
  accounts: ParsedAccountingBackup['chartAccounts'];
  skipped: number;
} {
  if (!Array.isArray(raw)) return { accounts: [], skipped: 0 };
  const byCode = new Map<string, ParsedAccountingBackup['chartAccounts'][number]>();
  let skipped = 0;

  for (const item of raw) {
    const rec = asRecord(item);
    if (!rec) {
      skipped += 1;
      continue;
    }
    const code = sanitizeStr(asString(rec.code), FIELD_LIMITS.chartCode);
    const name = sanitizeStr(asString(rec.name), FIELD_LIMITS.chartName);
    if (!code || !name) {
      skipped += 1;
      continue;
    }
    const group = sanitizeStr(asString(rec.group) || '01', FIELD_LIMITS.chartGroup) || '01';
    const shortCode =
      sanitizeStr(asString(rec.shortCode) || code, FIELD_LIMITS.chartShortCode) || code;
    const rawAp = asString(rec.apType).trim() as ChartAccountAPType;
    const apType: ChartAccountAPType = VALID_AP_TYPES.has(rawAp)
      ? rawAp
      : 'Aktif';

    byCode.set(code, {
      code,
      name,
      group,
      shortCode,
      apType,
      isDeleted: Boolean(rec.isDeleted),
      isCustom: rec.isCustom !== undefined ? Boolean(rec.isCustom) : true,
      isSelectable: rec.isSelectable !== undefined ? Boolean(rec.isSelectable) : true,
      isPersisted: Boolean(rec.isPersisted),
    });
  }

  return { accounts: Array.from(byCode.values()), skipped };
}

function sanitizeMachinePartners(
  rawPartners: unknown,
  shareRate: number,
  notes: string,
): MachinePartner[] {
  if (Array.isArray(rawPartners) && rawPartners.length > 0) {
    const cleaned: MachinePartner[] = [];
    for (const p of rawPartners.slice(0, 10)) {
      const rec = asRecord(p);
      if (!rec) continue;
      const name =
        sanitizeStr(asString(rec.name), FIELD_LIMITS.partnerName) || 'Ortak';
      const sharePercent = round2(
        Math.min(100, Math.max(0.01, asNumber(rec.sharePercent, 0))),
      );
      const phone = sanitizeStr(asString(rec.phone), FIELD_LIMITS.phone);
      if (sharePercent > 0) {
        cleaned.push({ name, sharePercent, phone });
      }
    }
    if (cleaned.length > 0) return cleaned;
  }
  return buildPartnersFromShareRate(shareRate, notes);
}

function sanitizeMachines(raw: unknown): {
  machines: ParsedAccountingBackup['machines'];
  skipped: number;
} {
  if (!Array.isArray(raw)) return { machines: [], skipped: 0 };
  const machines: ParsedAccountingBackup['machines'] = [];
  let skipped = 0;

  for (const item of raw) {
    const rec = asRecord(item);
    if (!rec) {
      skipped += 1;
      continue;
    }
    const name = sanitizeStr(asString(rec.name), FIELD_LIMITS.machineName);
    if (!name) {
      skipped += 1;
      continue;
    }
    const cins1 = sanitizeStr(asString(rec.cins1), 50);
    const cins2 = sanitizeStr(asString(rec.cins2), 50);
    const machineType =
      sanitizeStr(
        asString(rec.machineType) || cins2 || cins1 || 'Diğer',
        FIELD_LIMITS.machineType,
      ) || 'Diğer';
    const plateOrSerial =
      sanitizeStr(asString(rec.plateOrSerial) || name, FIELD_LIMITS.plateOrSerial) ||
      name.slice(0, FIELD_LIMITS.plateOrSerial);
    const rawStatus = asString(rec.status).trim() as MachineStatus;
    const status: MachineStatus = VALID_MACHINE_STATUSES.has(rawStatus)
      ? rawStatus
      : 'active';
    const hourlyRate = round2(
      Math.min(10000000, Math.max(0, asNumber(rec.hourlyRate, 0))),
    );
    const notes = sanitizeStr(asString(rec.notes), FIELD_LIMITS.notes);
    const shareRate = Math.min(
      100,
      Math.max(0, Math.round(asNumber(rec.shareRate, 100))),
    );
    const seedKey = sanitizeStr(asString(rec.seedKey), 120);
    const partners = sanitizeMachinePartners(rec.partners, shareRate, notes);

    machines.push({
      id: sanitizeStr(asString(rec.id), 128),
      name,
      machineType,
      plateOrSerial,
      status,
      hourlyRate,
      notes,
      cins1,
      cins2,
      shareRate,
      seedKey,
      isDeleted: Boolean(rec.isDeleted),
      isPersisted: Boolean(rec.isPersisted),
      partners,
    });
  }

  return { machines, skipped };
}

function sanitizeSettings(raw: unknown): ParsedBackupSettings | null {
  const rec = asRecord(raw);
  if (!rec) return null;

  const mainOwnerIdPrefix = sanitizeStr(
    asString(rec.mainOwnerIdPrefix),
    FIELD_LIMITS.idPrefix,
  );
  const rawTax = asNumber(rec.provisionalTaxRate, NaN);
  const provisionalTaxRate = [15, 20, 25, 27, 35].includes(rawTax)
    ? rawTax
    : undefined;

  let enabledVatRates: number[] | undefined;
  if (Array.isArray(rec.enabledVatRates)) {
    const cleaned = Array.from(
      new Set(
        rec.enabledVatRates
          .map((v) => Math.round(Number(v) * 100) / 100)
          .filter((n) => Number.isFinite(n) && n >= 0 && n <= 100),
      ),
    ).sort((a, b) => a - b);
    if (cleaned.length > 0) enabledVatRates = cleaned;
  }

  const rawDefaultVat = asNumber(rec.defaultVatRate, NaN);
  const defaultVatRate =
    Number.isFinite(rawDefaultVat) && rawDefaultVat >= 0 && rawDefaultVat <= 100
      ? Math.round(rawDefaultVat * 100) / 100
      : undefined;

  const subUserGrants: ParsedBackupSettings['subUserGrants'] = [];
  if (Array.isArray(rec.subUserGrants)) {
    for (const item of rec.subUserGrants) {
      const g = asRecord(item);
      if (!g) continue;
      const email = sanitizeStr(asString(g.email), FIELD_LIMITS.email).toLowerCase();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
      const displayName = sanitizeStr(
        asString(g.displayName),
        FIELD_LIMITS.displayName,
      );
      const roleTitle = sanitizeStr(
        asString(g.roleTitle),
        FIELD_LIMITS.roleTitle,
      );
      if (!displayName || !roleTitle) continue;
      const rawTabs = Array.isArray(g.allowedTabs)
        ? g.allowedTabs
            .map((t) => asString(t) as NavTab)
            .filter((t) => VALID_NAV_TABS.has(t))
        : [];
      const allowedTabs: NavTab[] =
        rawTabs.length > 0 ? Array.from(new Set(rawTabs)) : ['data_entry'];
      const rawReports = Array.isArray(g.allowedReports)
        ? g.allowedReports
            .map((r) => asString(r) as ReportSubPageId)
            .filter((r) => VALID_REPORT_IDS.has(r))
        : [];
      const allowedReports = allowedTabs.includes('reports')
        ? Array.from(new Set(rawReports))
        : [];
      const status: SubUserStatus =
        asString(g.status) === 'inactive' ? 'inactive' : 'active';

      subUserGrants.push({
        email,
        displayName,
        roleTitle,
        idPrefix: sanitizeStr(asString(g.idPrefix), FIELD_LIMITS.idPrefix),
        status,
        allowedTabs,
        allowedReports,
        canCreate: Boolean(g.canCreate),
        canEdit: Boolean(g.canEdit),
        canDelete: Boolean(g.canDelete),
        canExportPdf: Boolean(g.canExportPdf),
        notes: sanitizeStr(asString(g.notes), FIELD_LIMITS.description),
      });
    }
  }

  return {
    mainOwnerIdPrefix,
    provisionalTaxRate,
    enabledVatRates,
    defaultVatRate,
    subUserGrants,
  };
}

function buildParsedFromCombinedObject(
  filename: string,
  fileType: 'zip' | 'json',
  obj: Record<string, unknown>,
): ParsedAccountingBackup {
  const manifest = asRecord(obj.manifest);
  const hasJournalEntries = Array.isArray(obj.journalEntries);
  const hasChartAccounts = Array.isArray(obj.chartAccounts);
  const hasMachines = Array.isArray(obj.machines);
  const hasSettings = Boolean(asRecord(obj.settings));

  const j = sanitizeJournalEntries(obj.journalEntries);
  const c = sanitizeChartAccounts(obj.chartAccounts);
  const m = sanitizeMachines(obj.machines);
  const s = sanitizeSettings(obj.settings);

  const voucherKeys = new Set<string>();
  for (const e of j.entries) {
    voucherKeys.add(getVoucherKey(e.entryNo, e.idPrefix));
  }

  return {
    filename,
    fileType,
    exportedAt: asString(manifest?.exportedAt),
    exportedBy: asString(manifest?.exportedBy),
    sourceOwnerId: asString(manifest?.ownerId),
    hasJournalEntries,
    hasChartAccounts,
    hasMachines,
    hasSettings,
    journalEntries: j.entries,
    voucherCount: voucherKeys.size,
    chartAccounts: c.accounts,
    machines: m.machines,
    settings: s,
    skippedRows: j.skipped + c.skipped + m.skipped,
  };
}

function detectStandaloneJsonArray(
  filename: string,
  arr: unknown[],
): ParsedAccountingBackup | null {
  if (arr.length === 0) return null;
  const first = asRecord(arr[0]);
  if (!first) return null;

  if ('entryNo' in first && 'accountCode' in first && 'ba' in first) {
    return buildParsedFromCombinedObject(filename, 'json', {
      journalEntries: arr,
    });
  }
  if ('code' in first && 'apType' in first && 'shortCode' in first) {
    return buildParsedFromCombinedObject(filename, 'json', {
      chartAccounts: arr,
    });
  }
  if ('plateOrSerial' in first || ('partners' in first && 'machineType' in first)) {
    return buildParsedFromCombinedObject(filename, 'json', {
      machines: arr,
    });
  }
  return null;
}

export async function parseAccountingBackupFile(
  file: File,
): Promise<ParsedAccountingBackup> {
  const lower = file.name.toLowerCase();

  if (lower.endsWith('.zip')) {
    const { default: JSZip } = await import('jszip');
    const zip = await JSZip.loadAsync(file);
    const findZipJson = async (targetName: string): Promise<unknown | null> => {
      const exact = zip.file(targetName);
      const matched =
        exact ||
        zip.file(new RegExp(`(^|/)${targetName.replace('.', '\\.')}$`, 'i'))[0];
      if (!matched) return null;
      const text = await matched.async('string');
      return JSON.parse(text) as unknown;
    };

    const fullObj = asRecord(await findZipJson('tam-yedek.json'));
    if (fullObj) {
      const parsed = buildParsedFromCombinedObject(file.name, 'zip', fullObj);
      if (
        !parsed.hasJournalEntries &&
        !parsed.hasChartAccounts &&
        !parsed.hasMachines &&
        !parsed.hasSettings
      ) {
        throw new Error('ZIP arşivindeki tam-yedek.json geçerli veri içermiyor.');
      }
      return parsed;
    }

    const combined: Record<string, unknown> = {};
    const manifest = await findZipJson('ozet-manifest.json');
    const entries = await findZipJson('fisler-hareketler.json');
    const accounts = await findZipJson('hesap-plani.json');
    const machines = await findZipJson('is-makinalari.json');
    const settings = await findZipJson('ayarlar-yetkiler.json');

    if (manifest) combined.manifest = manifest;
    if (entries) combined.journalEntries = entries;
    if (accounts) combined.chartAccounts = accounts;
    if (machines) combined.machines = machines;
    if (settings) combined.settings = settings;

    const parsed = buildParsedFromCombinedObject(file.name, 'zip', combined);
    if (
      !parsed.hasJournalEntries &&
      !parsed.hasChartAccounts &&
      !parsed.hasMachines &&
      !parsed.hasSettings
    ) {
      throw new Error(
        'Seçilen ZIP dosyasında tanınabilir muhasebe yedeği dosyaları bulunamadı.',
      );
    }
    return parsed;
  }

  if (lower.endsWith('.json')) {
    const rawText = await file.text();
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      throw new Error('JSON dosyası okunamadı. Dosya formatı bozuk olabilir.');
    }

    if (Array.isArray(parsedJson)) {
      const standalone = detectStandaloneJsonArray(file.name, parsedJson);
      if (standalone) return standalone;
      throw new Error(
        'JSON dizisi tanınabilir muhasebe kaydı (fiş, hesap planı veya makina) içermiyor.',
      );
    }

    const obj = asRecord(parsedJson);
    if (!obj) {
      throw new Error('Geçersiz yedek JSON dosyası.');
    }

    // Handle individual ayarlar-yetkiler.json if selected directly
    if (
      !('journalEntries' in obj) &&
      !('chartAccounts' in obj) &&
      !('machines' in obj) &&
      !('settings' in obj) &&
      ('mainOwnerIdPrefix' in obj || 'subUserGrants' in obj)
    ) {
      return buildParsedFromCombinedObject(file.name, 'json', { settings: obj });
    }

    const parsed = buildParsedFromCombinedObject(file.name, 'json', obj);
    if (
      !parsed.hasJournalEntries &&
      !parsed.hasChartAccounts &&
      !parsed.hasMachines &&
      !parsed.hasSettings
    ) {
      throw new Error(
        'JSON dosyasında geri yüklenecek muhasebe verisi bulunamadı.',
      );
    }
    return parsed;
  }

  throw new Error('Lütfen yalnızca .zip veya .json uzantılı yedek dosyası seçin.');
}

async function runBatchWrites(
  operations: ((batch: WriteBatch) => void)[],
  chunkSize = 300,
) {
  for (let offset = 0; offset < operations.length; offset += chunkSize) {
    const chunk = operations.slice(offset, offset + chunkSize);
    const batch = writeBatch(db);
    for (const op of chunk) {
      op(batch);
    }
    await batch.commit();
  }
}

export async function restoreAccountingBackup(params: {
  ownerId: string;
  userEmail: string;
  backup: ParsedAccountingBackup;
  options: RestoreBackupOptions;
  onApplySettings: (settings: {
    mainOwnerIdPrefix: string;
    provisionalTaxRate?: number;
    enabledVatRates?: number[];
    defaultVatRate?: number;
  }) => Promise<void> | void;
  onProgress?: (msg: string) => void;
}): Promise<RestoreBackupSummary> {
  const { ownerId, userEmail, backup, options, onApplySettings, onProgress } = params;
  const warnings: string[] = [];
  const summary: RestoreBackupSummary = {
    restoredJournalLines: 0,
    restoredVouchers: 0,
    restoredChartAccounts: 0,
    restoredMachines: 0,
    restoredSubUsers: 0,
    restoredSettings: false,
    warnings,
  };

  // 1. Restore Machines (before journalEntries/settings)
  if (options.includeMachines && backup.hasMachines) {
    onProgress?.('İş makinaları geri yükleniyor...');
    try {
      const existingSnap = await getDocs(
        query(collection(db, 'machines'), where('ownerId', '==', ownerId)),
      );
      const existingById = new Map<string, Record<string, unknown>>();
      const existingBySeedKey = new Map<
        string,
        { id: string; data: Record<string, unknown> }
      >();
      for (const d of existingSnap.docs) {
        const data = d.data() as Record<string, unknown>;
        existingById.set(d.id, data);
        const sk = asString(data.seedKey).trim();
        if (sk) {
          existingBySeedKey.set(sk, { id: d.id, data });
        }
      }

      const seedMap = new Map(DEFAULT_MACHINES.map((m) => [m.seedKey, m]));
      const ops: ((batch: WriteBatch) => void)[] = [];
      const keptDocIds = new Set<string>();
      const keptSeedKeys = new Set<string>();

      for (const m of backup.machines) {
        const seedMatch = m.seedKey ? seedMap.get(m.seedKey) : undefined;
        const payload = {
          name: m.name,
          machineType: m.machineType,
          plateOrSerial: m.plateOrSerial,
          status: m.status,
          hourlyRate: m.hourlyRate,
          notes: m.notes,
          cins1: m.cins1 ?? '',
          cins2: m.cins2 ?? '',
          shareRate: m.shareRate ?? 100,
          seedKey: m.seedKey ?? '',
          isDeleted: Boolean(m.isDeleted),
          partners: m.partners,
        };

        if (m.seedKey) {
          keptSeedKeys.add(m.seedKey);
          const existingSeed = existingBySeedKey.get(m.seedKey);
          const targetId =
            existingSeed?.id || buildMachineSeedDocId(ownerId, m.seedKey);
          keptDocIds.add(targetId);

          if (existingSeed) {
            ops.push((batch) => {
              batch.update(doc(db, 'machines', targetId), {
                ...payload,
                updatedAt: serverTimestamp(),
              });
            });
          } else {
            const defaultPartners = buildPartnersFromShareRate(
              seedMatch?.shareRate ?? 100,
              seedMatch?.notes ?? '',
            );
            const differsFromSeed =
              !seedMatch ||
              seedMatch.name !== m.name ||
              seedMatch.status !== m.status ||
              seedMatch.cins1 !== (m.cins1 ?? '') ||
              seedMatch.cins2 !== (m.cins2 ?? '') ||
              seedMatch.shareRate !== (m.shareRate ?? 100) ||
              seedMatch.notes !== m.notes ||
              m.hourlyRate !== 0 ||
              m.plateOrSerial !== seedMatch.name.slice(0, FIELD_LIMITS.plateOrSerial) ||
              JSON.stringify(m.partners) !== JSON.stringify(defaultPartners) ||
              Boolean(m.isDeleted) ||
              Boolean(m.isPersisted);
            if (differsFromSeed) {
              ops.push((batch) => {
                batch.set(doc(db, 'machines', targetId), {
                  ownerId,
                  ...payload,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
              });
            }
          }
        } else {
          const validExistingId =
            m.id && existingById.has(m.id) ? m.id : null;
          if (validExistingId) {
            keptDocIds.add(validExistingId);
            ops.push((batch) => {
              batch.update(doc(db, 'machines', validExistingId), {
                ...payload,
                updatedAt: serverTimestamp(),
              });
            });
          } else {
            const ref = doc(collection(db, 'machines'));
            keptDocIds.add(ref.id);
            ops.push((batch) => {
              batch.set(ref, {
                ownerId,
                ...payload,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            });
          }
        }
        summary.restoredMachines += 1;
      }

      if (options.mode === 'replace') {
        for (const [docId, data] of existingById.entries()) {
          if (keptDocIds.has(docId)) continue;
          const sk = asString(data.seedKey).trim();
          if (sk && seedMap.has(sk)) {
            if (!data.isDeleted) {
              ops.push((batch) => {
                batch.update(doc(db, 'machines', docId), {
                  isDeleted: true,
                  updatedAt: serverTimestamp(),
                });
              });
            }
          } else {
            ops.push((batch) => {
              batch.delete(doc(db, 'machines', docId));
            });
          }
        }

        for (const seed of DEFAULT_MACHINES) {
          if (keptSeedKeys.has(seed.seedKey) || existingBySeedKey.has(seed.seedKey)) {
            continue;
          }
          const docId = buildMachineSeedDocId(ownerId, seed.seedKey);
          ops.push((batch) => {
            batch.set(doc(db, 'machines', docId), {
              ownerId,
              name: seed.name,
              machineType: seed.cins2 || seed.cins1 || 'Diğer',
              plateOrSerial: seed.name.slice(0, FIELD_LIMITS.plateOrSerial),
              status: seed.status,
              hourlyRate: 0,
              notes: seed.notes,
              cins1: seed.cins1,
              cins2: seed.cins2,
              shareRate: seed.shareRate,
              seedKey: seed.seedKey,
              isDeleted: true,
              partners: buildPartnersFromShareRate(seed.shareRate, seed.notes),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          });
        }
      }

      await runBatchWrites(ops);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'machines/restore');
    }
  }

  // 2. Restore Chart of Accounts
  if (options.includeChartAccounts && backup.hasChartAccounts) {
    onProgress?.('Hesap planı geri yükleniyor...');
    try {
      const existingSnap = await getDocs(
        query(collection(db, 'chartAccounts'), where('ownerId', '==', ownerId)),
      );
      const existingById = new Map<string, Record<string, unknown>>();
      for (const d of existingSnap.docs) {
        existingById.set(d.id, d.data() as Record<string, unknown>);
      }

      const seedByCode = new Map(
        DEFAULT_CHART_OF_ACCOUNTS.map((a) => [a.code, a]),
      );
      const ops: ((batch: WriteBatch) => void)[] = [];
      const keptCodes = new Set<string>();

      for (const acc of backup.chartAccounts) {
        keptCodes.add(acc.code);
        const docId = buildChartAccountDocId(ownerId, acc.code);
        const existingData = existingById.get(docId);
        const seedMatch = seedByCode.get(acc.code);

        if (existingData) {
          ops.push((batch) => {
            batch.update(doc(db, 'chartAccounts', docId), {
              name: acc.name,
              group: acc.group,
              shortCode: acc.shortCode,
              apType: acc.apType,
              isDeleted: Boolean(acc.isDeleted),
              isCustom: Boolean(acc.isCustom),
              isSelectable: acc.isSelectable !== false,
              updatedAt: serverTimestamp(),
            });
          });
        } else {
          const differsFromSeed =
            !seedMatch ||
            seedMatch.name !== acc.name ||
            seedMatch.group !== acc.group ||
            seedMatch.shortCode !== acc.shortCode ||
            seedMatch.apType !== acc.apType ||
            Boolean(acc.isDeleted) ||
            Boolean(acc.isCustom) ||
            acc.isSelectable === false;
          if (differsFromSeed) {
            ops.push((batch) => {
              batch.set(doc(db, 'chartAccounts', docId), {
                ownerId,
                code: acc.code,
                name: acc.name,
                group: acc.group,
                shortCode: acc.shortCode,
                apType: acc.apType,
                isDeleted: Boolean(acc.isDeleted),
                isCustom: Boolean(acc.isCustom),
                isSelectable: acc.isSelectable !== false,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            });
          }
        }
        summary.restoredChartAccounts += 1;
      }

      if (options.mode === 'replace') {
        for (const [docId, data] of existingById.entries()) {
          const code = asString(data.code);
          if (keptCodes.has(code)) continue;
          if (seedByCode.has(code)) {
            if (!data.isDeleted) {
              ops.push((batch) => {
                batch.update(doc(db, 'chartAccounts', docId), {
                  isDeleted: true,
                  isCustom: false,
                  updatedAt: serverTimestamp(),
                });
              });
            }
          } else {
            ops.push((batch) => {
              batch.delete(doc(db, 'chartAccounts', docId));
            });
          }
        }

        for (const seed of DEFAULT_CHART_OF_ACCOUNTS) {
          if (keptCodes.has(seed.code)) continue;
          const docId = buildChartAccountDocId(ownerId, seed.code);
          if (existingById.has(docId)) continue;
          ops.push((batch) => {
            batch.set(doc(db, 'chartAccounts', docId), {
              ownerId,
              code: seed.code,
              name: seed.name,
              group: seed.group,
              shortCode: seed.shortCode,
              apType: seed.apType,
              isDeleted: true,
              isCustom: false,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          });
        }
      }

      await runBatchWrites(ops);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'chartAccounts/restore');
    }
  }

  // 3. Restore Journal Entries
  if (options.includeJournalEntries && backup.hasJournalEntries) {
    onProgress?.('Fişler ve hareketler geri yükleniyor...');
    try {
      const existingSnap = await getDocs(
        query(collection(db, 'journalEntries'), where('ownerId', '==', ownerId)),
      );
      const ops: ((batch: WriteBatch) => void)[] = [];
      const existingEntries: { entryNo: number; idPrefix?: string }[] = [];

      for (const d of existingSnap.docs) {
        const data = d.data() as Record<string, unknown>;
        existingEntries.push({
          entryNo: asNumber(data.entryNo, 1),
          idPrefix: asString(data.idPrefix),
        });
        if (options.mode === 'replace') {
          ops.push((batch) => {
            batch.delete(doc(db, 'journalEntries', d.id));
          });
        }
      }

      const nextNoByPrefix = new Map<string, number>();
      const voucherRemap = new Map<string, number>();
      const restoredVoucherKeys = new Set<string>();

      for (const entry of backup.journalEntries) {
        const prefix = (entry.idPrefix ?? '').trim();
        let targetEntryNo = entry.entryNo;

        if (options.mode === 'merge') {
          const vKey = getVoucherKey(entry.entryNo, prefix);
          const mapped = voucherRemap.get(vKey);
          if (mapped != null) {
            targetEntryNo = mapped;
          } else {
            let nextNo = nextNoByPrefix.get(prefix);
            if (nextNo == null) {
              nextNo = getNextEntryNoForPrefix(existingEntries, prefix);
            }
            targetEntryNo = nextNo;
            nextNoByPrefix.set(prefix, nextNo + 1);
            voucherRemap.set(vKey, targetEntryNo);
          }
        }

        restoredVoucherKeys.add(getVoucherKey(targetEntryNo, prefix));
        const ref = doc(collection(db, 'journalEntries'));
        ops.push((batch) => {
          batch.set(ref, {
            ownerId,
            entryNo: targetEntryNo,
            idPrefix: prefix,
            lineOrder: entry.lineOrder ?? 1,
            date: entry.date,
            period: entry.period || entry.date.slice(0, 7),
            docNo: entry.docNo,
            accountCode: entry.accountCode,
            accountName: entry.accountName,
            ba: entry.ba,
            description: entry.description,
            machine: entry.machine,
            baseAmount: entry.baseAmount,
            vatAmount: entry.vatAmount,
            totalAmount: entry.totalAmount,
            dueDate: entry.dueDate,
            subUnit: entry.subUnit,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        });
        summary.restoredJournalLines += 1;
      }

      summary.restoredVouchers = restoredVoucherKeys.size;
      await runBatchWrites(ops);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'journalEntries/restore');
    }
  }

  // 4. Restore Settings & Sub-User Grants
  if (options.includeSettings && backup.settings) {
    onProgress?.('Ayarlar ve yetkiler geri yükleniyor...');
    await onApplySettings({
      mainOwnerIdPrefix: backup.settings.mainOwnerIdPrefix,
      provisionalTaxRate: backup.settings.provisionalTaxRate,
      enabledVatRates: backup.settings.enabledVatRates,
      defaultVatRate: backup.settings.defaultVatRate,
    });
    summary.restoredSettings = true;

    try {
      const existingSnap = await getDocs(
        query(collection(db, 'subUserGrants'), where('ownerId', '==', ownerId)),
      );
      const existingEmails = new Set(existingSnap.docs.map((d) => d.id));
      const keptEmails = new Set<string>();
      const selfEmail = userEmail.trim().toLowerCase();
      const ops: ((batch: WriteBatch) => void)[] = [];

      for (const grant of backup.settings.subUserGrants) {
        if (grant.email === selfEmail) {
          warnings.push(
            `Ana yönetici e-postası (${grant.email}) alt kullanıcı olarak eklenmedi.`,
          );
          continue;
        }
        keptEmails.add(grant.email);
        const ref = doc(db, 'subUserGrants', grant.email);
        const coreFields = {
          displayName: grant.displayName,
          roleTitle: grant.roleTitle,
          idPrefix: grant.idPrefix ?? '',
          status: grant.status,
          allowedTabs: grant.allowedTabs,
          allowedReports: grant.allowedReports ?? [],
          canCreate: grant.canCreate,
          canEdit: grant.canEdit,
          canDelete: grant.canDelete,
          canExportPdf: grant.canExportPdf,
          notes: grant.notes,
        };
        if (existingEmails.has(grant.email)) {
          ops.push((batch) => {
            batch.update(ref, {
              ...coreFields,
              updatedAt: serverTimestamp(),
            });
          });
        } else {
          ops.push((batch) => {
            batch.set(ref, {
              ownerId,
              email: grant.email,
              ...coreFields,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          });
        }
        summary.restoredSubUsers += 1;
      }

      if (options.mode === 'replace') {
        for (const existingEmail of existingEmails) {
          if (!keptEmails.has(existingEmail)) {
            ops.push((batch) => {
              batch.delete(doc(db, 'subUserGrants', existingEmail));
            });
          }
        }
      }

      await runBatchWrites(ops);
    } catch {
      warnings.push(
        'Bazı alt kullanıcı yetkileri başka bir çalışma alanında tanımlı olduğu için aktarılamadı.',
      );
    }
  }

  return summary;
}
