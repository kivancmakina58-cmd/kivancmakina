import type { VatRate } from '../types/finance';

const tryFormatter = new Intl.NumberFormat('tr-TR', {
  style: 'currency',
  currency: 'TRY',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const numberFormatter = new Intl.NumberFormat('tr-TR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const exactNumberFormatter = new Intl.NumberFormat('tr-TR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 10,
});

export function cleanAmount(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Number(value.toFixed(10));
}

export function cleanSignedAmount(value: number): number {
  if (!Number.isFinite(value) || value === 0) return 0;
  return Number(value.toFixed(10));
}

export function formatTRY(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return tryFormatter.format(safe);
}

export function formatNumber(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return numberFormatter.format(safe);
}

export function formatExactNumber(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return exactNumberFormatter.format(safe);
}

export function formatDateTR(isoDate: string): string {
  if (!isoDate || isoDate.length < 10) return '—';
  const [y, m, d] = isoDate.slice(0, 10).split('-');
  if (!y || !m || !d) return isoDate;
  return `${d}.${m}.${y}`;
}

export function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function currentMonthKey(): string {
  return todayISO().slice(0, 7);
}

export function addMonthsISO(isoDate: string, monthsToAdd: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(y, (m || 1) - 1 + monthsToAdd, d || 1);
  const ry = date.getFullYear();
  const rm = String(date.getMonth() + 1).padStart(2, '0');
  const rd = String(date.getDate()).padStart(2, '0');
  return `${ry}-${rm}-${rd}`;
}

export function daysUntil(isoDate: string): number {
  const today = new Date(todayISO() + 'T00:00:00');
  const target = new Date(isoDate + 'T00:00:00');
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export function splitGrossAmountWithVat(
  grossAmount: number,
  isOfficial: boolean,
  vatRate: VatRate,
): { grossAmount: number; netAmount: number; vatAmount: number; effectiveVatRate: VatRate } {
  const cleanGross = Math.round(Math.max(0, grossAmount) * 100) / 100;
  if (!isOfficial || vatRate === 0) {
    return {
      grossAmount: cleanGross,
      netAmount: cleanGross,
      vatAmount: 0,
      effectiveVatRate: 0,
    };
  }
  const net = Math.round((cleanGross / (1 + vatRate / 100)) * 100) / 100;
  const vat = Math.round((cleanGross - net) * 100) / 100;
  return {
    grossAmount: cleanGross,
    netAmount: net,
    vatAmount: vat,
    effectiveVatRate: vatRate,
  };
}

export function getQuarterLabel(isoDate: string): string {
  const year = isoDate.slice(0, 4);
  const month = Number(isoDate.slice(5, 7));
  const q = Math.ceil(month / 3);
  return `${year}-Q${q}`;
}

export function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-');
  const months = [
    'Ocak',
    'Şubat',
    'Mart',
    'Nisan',
    'Mayıs',
    'Haziran',
    'Temmuz',
    'Ağustos',
    'Eylül',
    'Ekim',
    'Kasım',
    'Aralık',
  ];
  const idx = Number(m) - 1;
  return `${months[idx] ?? m} ${y}`;
}

export function formatQuarterTitle(quarterKey: string): string {
  const [year, q] = quarterKey.split('-');
  const map: Record<string, string> = {
    Q1: '1. Geçici Vergi (Oca–Mar)',
    Q2: '2. Geçici Vergi (Nis–Haz)',
    Q3: '3. Geçici Vergi (Tem–Eyl)',
    Q4: '4. Geçici Vergi (Eki–Ara)',
  };
  return `${year} · ${map[q] ?? q}`;
}

export function sanitizeStr(val: string, maxLen: number): string {
  return val.trim().slice(0, maxLen);
}

export function formatShortDateTR(isoDate: string): string {
  if (!isoDate || isoDate.length < 10) return '';
  const [y, m, d] = isoDate.slice(0, 10).split('-');
  if (!y || !m || !d) return isoDate;
  return `${d}.${m}.${y.slice(-2)}`;
}

export function parseFlexibleDateISO(raw: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dotMatch = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/);
  if (dotMatch) {
    const day = dotMatch[1].padStart(2, '0');
    const month = dotMatch[2].padStart(2, '0');
    let year = dotMatch[3];
    if (year.length === 2) {
      year = Number(year) >= 70 ? `19${year}` : `20${year}`;
    }
    const iso = `${year}-${month}-${day}`;
    const dt = new Date(`${iso}T00:00:00`);
    if (!Number.isNaN(dt.getTime())) return iso;
  }
  return '';
}

export function parseTsvChartText(rawText: string): {
  code: string;
  name: string;
  group: string;
  shortCode: string;
  apType: 'Aktif' | 'Pasif' | 'Z Sermaye' | 'Gel/Gid';
}[] {
  const lines = rawText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);

  const parseLine = (line: string): string[] => {
    const delimiter = line.includes('\t') ? '\t' : ';';
    const fields: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        fields.push(cur.replace(/\u00A0/g, ' ').trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    fields.push(cur.replace(/\u00A0/g, ' ').trim());
    return fields;
  };

  const results: {
    code: string;
    name: string;
    group: string;
    shortCode: string;
    apType: 'Aktif' | 'Pasif' | 'Z Sermaye' | 'Gel/Gid';
  }[] = [];

  for (let i = 0; i < lines.length; i++) {
    const cols = parseLine(lines[i]);
    if (cols.length < 2) continue;
    const c0 = cols[0].toUpperCase();
    if (i === 0 && (c0.includes('HESAP') || c0 === 'KOD' || c0 === 'CODE')) {
      continue;
    }
    const code = sanitizeStr(cols[0], 24);
    const name = sanitizeStr(cols[1] || '', 120);
    if (!code || !name) continue;
    const group = sanitizeStr(cols[2] || '01', 10) || '01';
    const shortCode = sanitizeStr(cols[3] || code.split('.')[0] || 'Genel', 40) || 'Genel';
    const rawAp = (cols[4] || '').trim();
    const apType: 'Aktif' | 'Pasif' | 'Z Sermaye' | 'Gel/Gid' =
      rawAp === 'Pasif' || rawAp === 'Z Sermaye' || rawAp === 'Gel/Gid'
        ? rawAp
        : rawAp.toLowerCase().includes('gel') || rawAp.toLowerCase().includes('gid')
          ? 'Gel/Gid'
          : rawAp.toLowerCase().includes('sermaye')
            ? 'Z Sermaye'
            : rawAp.toLowerCase().includes('pasif')
              ? 'Pasif'
              : 'Aktif';
    results.push({ code, name, group, shortCode, apType });
  }

  return results;
}

export function buildChartAccountDocId(ownerId: string, code: string): string {
  const normalized = code.trim();
  const slug = normalized
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, '0');
  const safeOwner = ownerId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  return `${safeOwner}__${slug || 'acct'}_${hex}`;
}

export function buildMachineSeedDocId(ownerId: string, seedKey: string): string {
  const safeOwner = ownerId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  const safeKey = seedKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
  return `${safeOwner}__machine_${safeKey || 'seed'}`;
}

export function formatEntryId(
  entryNo: number | null | undefined,
  idPrefix?: string,
  withHash = false,
): string {
  if (entryNo == null) return '—';
  const cleanPrefix = (idPrefix ?? '').trim();
  const base = `${cleanPrefix}${entryNo}`;
  return withHash ? `#${base}` : base;
}

export function getVoucherKey(entryNo: number, idPrefix?: string): string {
  return `${(idPrefix ?? '').trim()}::${entryNo}`;
}

export function getNextEntryNoForPrefix(
  entries: { entryNo: number; idPrefix?: string }[],
  idPrefix?: string,
): number {
  const targetPrefix = (idPrefix ?? '').trim();
  let maxNo = 0;
  for (const entry of entries) {
    if ((entry.idPrefix ?? '').trim() !== targetPrefix) continue;
    if (entry.entryNo > maxNo) maxNo = entry.entryNo;
  }
  return maxNo + 1;
}

export function toTimestampMillis(value: unknown): number | null {
  if (value == null) return null;
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === 'object') {
    const obj = value as {
      toDate?: () => Date;
      toMillis?: () => number;
      seconds?: number;
      nanoseconds?: number;
    };
    if (typeof obj.toMillis === 'function') {
      try {
        const ms = obj.toMillis();
        if (Number.isFinite(ms)) return ms;
      } catch {
        // ignore
      }
    }
    if (typeof obj.toDate === 'function') {
      try {
        const ms = obj.toDate().getTime();
        if (Number.isFinite(ms)) return ms;
      } catch {
        // ignore
      }
    }
    if (typeof obj.seconds === 'number' && Number.isFinite(obj.seconds)) {
      const ns = typeof obj.nanoseconds === 'number' ? obj.nanoseconds : 0;
      return Math.round(obj.seconds * 1000 + ns / 1_000_000);
    }
  }
  return null;
}

export function formatDateTimeTR(value: unknown): string {
  const ms = toTimestampMillis(value);
  if (ms === null) return '';
  const d = new Date(ms);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}.${mm}.${yyyy} ${hh}:${min}`;
}
