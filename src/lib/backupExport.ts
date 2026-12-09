import { getVoucherKey, todayISO } from './format';
import type {
  ChartAccount,
  JournalEntry,
  Machine,
  SubUserGrant,
} from '../types/finance';

export interface AccountingBackupInput {
  ownerId: string;
  exportedBy: string;
  journalEntries: JournalEntry[];
  chartAccounts: ChartAccount[];
  machines: Machine[];
  grants: SubUserGrant[];
  settings: {
    mainOwnerIdPrefix: string;
    provisionalTaxRate: number;
    enabledVatRates: number[];
    defaultVatRate: number;
  };
}

function normalizeJsonValue(val: unknown): unknown {
  if (val == null) return val;
  if (
    typeof val === 'object' &&
    'toDate' in val &&
    typeof (val as { toDate?: unknown }).toDate === 'function'
  ) {
    try {
      return (val as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return null;
    }
  }
  if (Array.isArray(val)) {
    return val.map(normalizeJsonValue);
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      out[k] = normalizeJsonValue(v);
    }
    return out;
  }
  return val;
}

function buildBackupTimestampStamp(): string {
  const now = new Date();
  const datePart = todayISO();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${datePart}_${hh}-${mm}`;
}

export function buildAccountingBackupPayload(input: AccountingBackupInput) {
  const voucherKeys = new Set<string>();
  for (const e of input.journalEntries) {
    voucherKeys.add(getVoucherKey(e.entryNo, e.idPrefix));
  }

  const exportedAt = new Date().toISOString();
  const manifest = {
    format: 'muhasebe-yedek-v1',
    exportedAt,
    exportedBy: input.exportedBy,
    ownerId: input.ownerId,
    counts: {
      journalEntryLines: input.journalEntries.length,
      vouchers: voucherKeys.size,
      chartAccounts: input.chartAccounts.length,
      machines: input.machines.length,
      subUserGrants: input.grants.length,
    },
  };

  const normalizedEntries = normalizeJsonValue(input.journalEntries);
  const normalizedAccounts = normalizeJsonValue(input.chartAccounts);
  const normalizedMachines = normalizeJsonValue(input.machines);
  const normalizedSettings = normalizeJsonValue({
    ...input.settings,
    subUserGrants: input.grants,
  });

  return {
    manifest,
    journalEntries: normalizedEntries,
    chartAccounts: normalizedAccounts,
    machines: normalizedMachines,
    settings: normalizedSettings,
  };
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function downloadAccountingBackupZip(
  input: AccountingBackupInput,
): Promise<{ filename: string; exportedAt: string }> {
  const payload = buildAccountingBackupPayload(input);
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();

  zip.file('ozet-manifest.json', JSON.stringify(payload.manifest, null, 2));
  zip.file('fisler-hareketler.json', JSON.stringify(payload.journalEntries, null, 2));
  zip.file('hesap-plani.json', JSON.stringify(payload.chartAccounts, null, 2));
  zip.file('is-makinalari.json', JSON.stringify(payload.machines, null, 2));
  zip.file('ayarlar-yetkiler.json', JSON.stringify(payload.settings, null, 2));
  zip.file('tam-yedek.json', JSON.stringify(payload, null, 2));

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const filename = `muhasebe-yedek-${buildBackupTimestampStamp()}.zip`;
  triggerBlobDownload(blob, filename);
  return { filename, exportedAt: payload.manifest.exportedAt };
}

export function downloadAccountingBackupJson(
  input: AccountingBackupInput,
): { filename: string; exportedAt: string } {
  const payload = buildAccountingBackupPayload(input);
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const filename = `muhasebe-yedek-${buildBackupTimestampStamp()}.json`;
  triggerBlobDownload(blob, filename);
  return { filename, exportedAt: payload.manifest.exportedAt };
}
