import * as XLSX from 'xlsx';
import { todayISO } from './format';

export interface ParsedBankRow {
  rowId: string;
  sourceRowNumber: number;
  date: string;
  description: string;
  signedAmount: number;
}

export interface ParsedWorkbookSheet {
  sheetName: string;
  rawRows: unknown[][];
  detectedHeaderRow: number;
  columnLabels: string[];
  detectedDateCol: number;
  detectedDescCol: number;
  detectedAmountCol: number;
  detectedDebitCol: number;
  detectedCreditCol: number;
}

function normalizeHeader(cell: unknown): string {
  return String(cell ?? '')
    .toLocaleLowerCase('tr')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseBankAmount(raw: unknown): number | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    return Math.round(raw * 100) / 100;
  }
  const str = String(raw ?? '').trim();
  if (!str) return null;

  let negative = false;
  let cleaned = str.replace(/\s+/g, '').replace(/(TL|TRY|₺|USD|EUR)/gi, '');
  if (cleaned.startsWith('(') && cleaned.endsWith(')')) {
    negative = true;
    cleaned = cleaned.slice(1, -1);
  }
  if (cleaned.startsWith('-')) {
    negative = true;
    cleaned = cleaned.slice(1);
  } else if (cleaned.startsWith('+')) {
    cleaned = cleaned.slice(1);
  }
  if (cleaned.endsWith('-')) {
    negative = true;
    cleaned = cleaned.slice(0, -1);
  }

  // Strip stray characters except digits, dot, comma
  cleaned = cleaned.replace(/[^0-9.,]/g, '');
  if (!cleaned) return null;

  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');

  let normalized = cleaned;
  if (lastComma !== -1 && lastDot !== -1) {
    // Whichever appears last is the decimal separator
    if (lastComma > lastDot) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (lastComma !== -1) {
    const decimals = cleaned.length - lastComma - 1;
    if (decimals === 1 || decimals === 2) {
      normalized = cleaned.replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (lastDot !== -1) {
    const decimals = cleaned.length - lastDot - 1;
    if (decimals === 3 && cleaned.split('.').length >= 2) {
      // Likely Turkish thousands separator e.g. 12.500
      normalized = cleaned.replace(/\./g, '');
    }
  }

  const num = Number(normalized);
  if (!Number.isFinite(num)) return null;
  const signed = negative ? -Math.abs(num) : num;
  return Math.round(signed * 100) / 100;
}

export function parseBankDate(raw: unknown): string | null {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const y = raw.getFullYear();
    const m = String(raw.getMonth() + 1).padStart(2, '0');
    const d = String(raw.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  if (typeof raw === 'number' && raw > 20000 && raw < 90000) {
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${String(parsed.y).padStart(4, '0')}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
  }

  const s = String(raw ?? '').trim();
  if (!s) return null;

  // YYYY-MM-DD or YYYY.MM.DD or YYYY/MM/DD
  const isoMatch = s.match(/^(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // DD.MM.YYYY or DD/MM/YYYY or DD-MM-YYYY (with optional time)
  const trMatch = s.match(/^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{2,4})/);
  if (trMatch) {
    const [, d, m, yRaw] = trMatch;
    const y = yRaw.length === 2 ? `20${yRaw}` : yRaw;
    const mi = Number(m);
    const di = Number(d);
    if (mi >= 1 && mi <= 12 && di >= 1 && di <= 31) {
      return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }
  }

  return null;
}

function detectColumns(rawRows: unknown[][]): Omit<ParsedWorkbookSheet, 'sheetName' | 'rawRows'> {
  let detectedHeaderRow = 0;
  let bestScore = -1;

  const limit = Math.min(rawRows.length, 25);
  for (let r = 0; r < limit; r++) {
    const row = rawRows[r] ?? [];
    let score = 0;
    for (const cell of row) {
      const h = normalizeHeader(cell);
      if (!h) continue;
      if (h.includes('tarih') || h.includes('valör') || h === 'date') score += 3;
      if (
        h.includes('açıklama') ||
        h.includes('aciklama') ||
        h.includes('izahat') ||
        h.includes('detay') ||
        h.includes('işlem') ||
        h.includes('description')
      ) {
        score += 2;
      }
      if (
        h.includes('tutar') ||
        h.includes('borç') ||
        h.includes('borc') ||
        h.includes('alacak') ||
        h.includes('bakiye') ||
        h.includes('miktar') ||
        h.includes('amount')
      ) {
        score += 2;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      detectedHeaderRow = r;
    }
  }

  const headerCells = rawRows[detectedHeaderRow] ?? [];
  const maxCols = Math.max(
    headerCells.length,
    ...rawRows.slice(detectedHeaderRow, detectedHeaderRow + 8).map((r) => r.length),
  );

  const columnLabels: string[] = [];
  for (let c = 0; c < maxCols; c++) {
    const label = String(headerCells[c] ?? '').trim();
    columnLabels.push(label || `Sütun ${c + 1}`);
  }

  let detectedDateCol = -1;
  let detectedDescCol = -1;
  let detectedAmountCol = -1;
  let detectedDebitCol = -1;
  let detectedCreditCol = -1;

  columnLabels.forEach((lbl, idx) => {
    const h = normalizeHeader(lbl);
    if (detectedDateCol === -1 && (h.includes('işlem tarih') || h.includes('tarih') || h === 'date')) {
      detectedDateCol = idx;
    }
    if (
      detectedDescCol === -1 &&
      (h.includes('açıklama') ||
        h.includes('aciklama') ||
        h.includes('izahat') ||
        h.includes('detay') ||
        h.includes('description') ||
        h.includes('karşı'))
    ) {
      detectedDescCol = idx;
    }
    if (h.includes('bakiye') || h.includes('balance')) {
      return;
    }
    if (
      detectedDebitCol === -1 &&
      (h.includes('borç') || h.includes('borc') || h.includes('çıkış') || h.includes('cikis') || h.includes('giden'))
    ) {
      detectedDebitCol = idx;
    }
    if (
      detectedCreditCol === -1 &&
      (h.includes('alacak') || h.includes('giriş') || h.includes('giris') || h.includes('gelen'))
    ) {
      detectedCreditCol = idx;
    }
    if (
      detectedAmountCol === -1 &&
      (h.includes('tutar') || h.includes('miktar') || h === 'amount')
    ) {
      detectedAmountCol = idx;
    }
  });

  // Fallback heuristics if column headers weren't explicit
  if (detectedDateCol === -1 && maxCols >= 1) detectedDateCol = 0;
  if (detectedDescCol === -1 && maxCols >= 2) detectedDescCol = 1;
  if (detectedAmountCol === -1 && detectedDebitCol === -1 && detectedCreditCol === -1 && maxCols >= 3) {
    detectedAmountCol = 2;
  }

  return {
    detectedHeaderRow,
    columnLabels,
    detectedDateCol,
    detectedDescCol,
    detectedAmountCol,
    detectedDebitCol,
    detectedCreditCol,
  };
}

export async function readBankExcelFile(file: File): Promise<ParsedWorkbookSheet[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  return workbook.SheetNames.map((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: '',
      blankrows: false,
    });
    const detected = detectColumns(rawRows);
    return {
      sheetName,
      rawRows,
      ...detected,
    };
  });
}

export function extractBankRows(
  sheet: ParsedWorkbookSheet,
  mapping: {
    headerRow: number;
    dateCol: number;
    descCol: number;
    amountCol: number;
    debitCol: number;
    creditCol: number;
  },
): ParsedBankRow[] {
  const rows: ParsedBankRow[] = [];
  const startIdx = Math.max(0, mapping.headerRow + 1);

  for (let i = startIdx; i < sheet.rawRows.length; i++) {
    const row = sheet.rawRows[i] ?? [];
    const dateVal = mapping.dateCol >= 0 ? parseBankDate(row[mapping.dateCol]) : null;
    const descRaw = mapping.descCol >= 0 ? String(row[mapping.descCol] ?? '').trim() : '';

    if (!dateVal) continue;
    const lowerDesc = descRaw.toLocaleLowerCase('tr');
    if (
      lowerDesc.startsWith('toplam') ||
      lowerDesc.startsWith('devir') ||
      lowerDesc === 'bakiye'
    ) {
      continue;
    }

    let signedAmount: number | null = null;
    if (mapping.debitCol >= 0 || mapping.creditCol >= 0) {
      const debit = mapping.debitCol >= 0 ? parseBankAmount(row[mapping.debitCol]) : 0;
      const credit = mapping.creditCol >= 0 ? parseBankAmount(row[mapping.creditCol]) : 0;
      const dVal = Math.abs(debit ?? 0);
      const cVal = Math.abs(credit ?? 0);
      if (cVal > 0 && dVal === 0) signedAmount = cVal;
      else if (dVal > 0 && cVal === 0) signedAmount = -dVal;
      else if (cVal > 0 || dVal > 0) signedAmount = Math.round((cVal - dVal) * 100) / 100;
    }

    if ((signedAmount === null || signedAmount === 0) && mapping.amountCol >= 0) {
      signedAmount = parseBankAmount(row[mapping.amountCol]);
    }

    if (signedAmount === null || Math.abs(signedAmount) < 0.01) continue;

    rows.push({
      rowId: `${sheet.sheetName}-${i}`,
      sourceRowNumber: i + 1,
      date: dateVal,
      description: descRaw || 'Banka Hareketi',
      signedAmount,
    });
  }

  return rows;
}

export function downloadSampleBankExcel() {
  const today = todayISO();
  const [y, m, d] = today.split('-');
  const trToday = `${d}.${m}.${y}`;

  const data = [
    ['Tarih', 'Açıklama', 'Tutar (TL)'],
    [trToday, 'ABC İnşaat A.Ş. Kira Tahsilatı Havale', 45000],
    [trToday, 'Akaryakıt İstasyonu Mazot Ödemesi', -12450.5],
    [trToday, 'Çek No: 459201 Tahsilatı', 85000],
    [trToday, 'Yedek Parça Tedarikçi EFT', -8750],
  ];

  const ws = XLSX.utils.aoa_to_sheet(data);
  ws['!cols'] = [{ wch: 14 }, { wch: 44 }, { wch: 16 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Banka Ekstresi');
  XLSX.writeFile(wb, `banka-ekstre-sablonu-${today}.xlsx`);
}
