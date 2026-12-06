import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import { formatEntryId, formatNumber, todayISO } from './format';
import type { JournalBA } from '../types/finance';

export interface MuavinExportRow {
  key: string;
  isOpening: boolean;
  entryNo: number | null;
  idPrefix?: string;
  date: string;
  docNo: string;
  accountCode: string;
  accountName: string;
  ba: JournalBA | '—';
  description: string;
  debitAmount: number;
  creditAmount: number;
  runningBalance: number;
}

export interface MuavinAccountLedger {
  accountCode: string;
  accountName: string;
  shortCode: string;
  rows: MuavinExportRow[];
  openingBalance: number;
  priorCount: number;
  periodDebit: number;
  periodCredit: number;
  finalBalance: number;
  hiddenZeroCount: number;
}

export type MuavinExportFormat = 'pdf' | 'excel' | 'jpeg' | 'all';

export interface MuavinExportMeta {
  dateFrom?: string;
  dateTo?: string;
}

interface WritableFileStreamLike {
  write: (data: Blob | BufferSource | string) => Promise<void>;
  close: () => Promise<void>;
}

interface FileSystemFileHandleLike {
  createWritable: () => Promise<WritableFileStreamLike>;
}

interface FileSystemDirectoryHandleLike {
  name: string;
  getFileHandle: (
    name: string,
    options?: { create?: boolean },
  ) => Promise<FileSystemFileHandleLike>;
}

interface DirectoryPickerWindow extends Window {
  showDirectoryPicker?: (options?: {
    mode?: 'read' | 'readwrite';
    startIn?: 'desktop' | 'documents' | 'downloads';
  }) => Promise<FileSystemDirectoryHandleLike>;
}

const PAGE_W = 1654; // A4 @ 200 DPI
const PAGE_H = 2339;
const MARGIN_X = 88;
const CONTENT_W = PAGE_W - MARGIN_X * 2;

function formatDateTRFull(iso: string): string {
  if (!iso || iso.length < 10) return iso || '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  if (!y || !m || !d) return iso;
  return `${d}.${m}.${y}`;
}

function formatMuavinBalance(balance: number): {
  text: string;
  color: string;
} {
  if (balance > 0.005) {
    return {
      text: `${formatNumber(balance)} (B)`,
      color: '#047857',
    };
  }
  if (balance < -0.005) {
    return {
      text: `-${formatNumber(Math.abs(balance))} (A)`,
      color: '#be123c',
    };
  }
  return {
    text: '0,00',
    color: '#64748b',
  };
}

export function sanitizeAccountFilename(name: string, fallback = 'Hesap'): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/g, '')
    .trim();
  return cleaned || fallback;
}

export function resolveUniqueBaseFilenames(
  ledgers: MuavinAccountLedger[],
): Map<string, string> {
  const nameCounts = new Map<string, number>();
  for (const l of ledgers) {
    const base = sanitizeAccountFilename(l.accountName, l.accountCode);
    const key = base.toLocaleLowerCase('tr');
    nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
  }

  const used = new Set<string>();
  const result = new Map<string, string>();
  for (const l of ledgers) {
    const base = sanitizeAccountFilename(l.accountName, l.accountCode);
    const dupCount = nameCounts.get(base.toLocaleLowerCase('tr')) ?? 0;
    let candidate = dupCount > 1 ? `${base} (${sanitizeAccountFilename(l.accountCode, 'Kod')})` : base;
    let counter = 2;
    while (used.has(candidate.toLocaleLowerCase('tr'))) {
      candidate = `${base} (${counter})`;
      counter += 1;
    }
    used.add(candidate.toLocaleLowerCase('tr'));
    result.set(l.accountCode, candidate);
  }
  return result;
}

function createCanvas(height = PAGE_H): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Dışa aktarma için canvas bağlamı başlatılamadı.');
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, PAGE_W, height);
  return [canvas, ctx];
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (!text) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

async function waitForFonts() {
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }
}

export async function renderMuavinPages(
  ledger: MuavinAccountLedger,
  meta: MuavinExportMeta,
): Promise<HTMLCanvasElement[]> {
  await waitForFonts();
  const [p1, ctx1] = createCanvas();
  const pages: HTMLCanvasElement[] = [p1];

  // Top Header Banner
  const headerH = 162;
  drawRoundedRect(ctx1, MARGIN_X, 64, CONTENT_W, headerH, 16);
  ctx1.fillStyle = '#0f172a';
  ctx1.fill();
  ctx1.fillStyle = '#d97706';
  ctx1.fillRect(MARGIN_X, 64 + headerH - 8, CONTENT_W, 8);

  ctx1.textAlign = 'left';
  ctx1.fillStyle = '#fbbf24';
  ctx1.font = '600 17px "DM Sans", sans-serif';
  ctx1.fillText('CARİ HAREKETLER RAPORU · HESAP MUAVİNİ', MARGIN_X + 32, 104);

  ctx1.fillStyle = '#ffffff';
  ctx1.font = '700 34px "Plus Jakarta Sans", sans-serif';
  ctx1.fillText(
    truncateText(ctx1, ledger.accountName, CONTENT_W - 420),
    MARGIN_X + 32,
    148,
  );

  const dateSpanLabel =
    meta.dateFrom || meta.dateTo
      ? `Tarih: ${meta.dateFrom ? formatDateTRFull(meta.dateFrom) : 'Başlangıç'} - ${
          meta.dateTo ? formatDateTRFull(meta.dateTo) : 'Bugün'
        }`
      : 'Tüm Tarihler';
  const subtitle = `Hesap Kodu: ${ledger.accountCode} · Kısa Kod: ${ledger.shortCode} · ${dateSpanLabel}`;
  ctx1.fillStyle = '#cbd5e1';
  ctx1.font = '400 17px "DM Sans", sans-serif';
  ctx1.fillText(
    truncateText(ctx1, subtitle, CONTENT_W - 420),
    MARGIN_X + 32,
    186,
  );

  ctx1.textAlign = 'right';
  ctx1.fillStyle = '#94a3b8';
  ctx1.font = '400 16px "DM Sans", sans-serif';
  ctx1.fillText('Düzenleme Tarihi', PAGE_W - MARGIN_X - 32, 106);
  ctx1.fillStyle = '#ffffff';
  ctx1.font = '700 22px "DM Sans", sans-serif';
  ctx1.fillText(formatDateTRFull(todayISO()), PAGE_W - MARGIN_X - 32, 140);
  ctx1.fillStyle = '#cbd5e1';
  ctx1.font = '400 16px "DM Sans", sans-serif';
  ctx1.fillText(`${ledger.rows.length} Satır`, PAGE_W - MARGIN_X - 32, 182);

  // KPI Strip (4 boxes)
  const kpiY = 252;
  const kpiGap = 16;
  const kpiW = (CONTENT_W - kpiGap * 3) / 4;
  const kpiH = 122;
  const openFmt = formatMuavinBalance(ledger.openingBalance);
  const finalFmt = formatMuavinBalance(ledger.finalBalance);

  const kpis = [
    {
      title: 'Devreden Bakiye',
      value: meta.dateFrom ? openFmt.text : '0,00',
      sub: meta.dateFrom
        ? `${formatDateTRFull(meta.dateFrom)} öncesi (${ledger.priorCount} kayıt)`
        : 'Başlangıç tarihi yok',
      color: meta.dateFrom ? openFmt.color : '#64748b',
    },
    {
      title: 'Dönem Borç',
      value: `${formatNumber(ledger.periodDebit)} TL`,
      sub: 'Seçilen dönem borç toplamı',
      color: '#047857',
    },
    {
      title: 'Dönem Alacak',
      value: `${formatNumber(ledger.periodCredit)} TL`,
      sub: 'Seçilen dönem alacak toplamı',
      color: '#be123c',
    },
    {
      title: 'Son Bakiye',
      value: finalFmt.text,
      sub: `${ledger.rows.length} muavin satırı`,
      color: finalFmt.color,
    },
  ];

  kpis.forEach((k, idx) => {
    const kx = MARGIN_X + idx * (kpiW + kpiGap);
    drawRoundedRect(ctx1, kx, kpiY, kpiW, kpiH, 12);
    ctx1.fillStyle = '#f8fafc';
    ctx1.fill();
    ctx1.strokeStyle = '#e2e8f0';
    ctx1.lineWidth = 2;
    ctx1.stroke();

    ctx1.textAlign = 'left';
    ctx1.fillStyle = '#64748b';
    ctx1.font = '600 16px "DM Sans", sans-serif';
    ctx1.fillText(truncateText(ctx1, k.title, kpiW - 32), kx + 18, kpiY + 34);

    ctx1.fillStyle = k.color;
    ctx1.font = '700 22px "JetBrains Mono", monospace';
    ctx1.fillText(truncateText(ctx1, k.value, kpiW - 32), kx + 18, kpiY + 72);

    ctx1.fillStyle = '#64748b';
    ctx1.font = '400 14px "DM Sans", sans-serif';
    ctx1.fillText(truncateText(ctx1, k.sub, kpiW - 32), kx + 18, kpiY + 102);
  });

  // Table Columns: EVRAK ID | TARİH | BELGE NO | HESAP ADI | B/A | AÇIKLAMA | BORÇ TUTAR | ALACAK TUTAR | BAKİYE
  const columns = [
    { label: 'EVRAK ID', x: MARGIN_X + 12, maxW: 78, align: 'left' as const },
    { label: 'TARİH', x: MARGIN_X + 98, maxW: 108, align: 'left' as const },
    { label: 'BELGE NO', x: MARGIN_X + 216, maxW: 102, align: 'left' as const },
    { label: 'HESAP ADI', x: MARGIN_X + 328, maxW: 200, align: 'left' as const },
    { label: 'B/A', x: MARGIN_X + 538, maxW: 66, align: 'left' as const },
    { label: 'AÇIKLAMA', x: MARGIN_X + 614, maxW: 315, align: 'left' as const },
    { label: 'BORÇ TUTAR', x: MARGIN_X + 1090, maxW: 148, align: 'right' as const },
    { label: 'ALACAK TUTAR', x: MARGIN_X + 1265, maxW: 160, align: 'right' as const },
    { label: 'BAKİYE', x: MARGIN_X + CONTENT_W - 12, maxW: 185, align: 'right' as const },
  ];

  const drawTableHeader = (ctx: CanvasRenderingContext2D, hy: number): number => {
    ctx.fillStyle = '#0f172a';
    drawRoundedRect(ctx, MARGIN_X, hy - 28, CONTENT_W, 44, 8);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = '600 15px "DM Sans", sans-serif';
    columns.forEach((col) => {
      ctx.textAlign = col.align;
      ctx.fillText(col.label, col.x, hy);
    });
    return hy + 46;
  };

  let ctx = ctx1;
  let y = drawTableHeader(ctx, kpiY + kpiH + 46);
  const rowStep = 52;
  const bottomLimit = PAGE_H - 125;
  let rowIndexOnPage = 0;

  ledger.rows.forEach((row) => {
    if (y + rowStep > bottomLimit) {
      const [nextCanvas, nextCtx] = createCanvas();
      pages.push(nextCanvas);
      ctx = nextCtx;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f172a';
      ctx.font = '700 25px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(
        truncateText(ctx, `${ledger.accountName} — Muavin (Devam)`, CONTENT_W),
        MARGIN_X,
        92,
      );
      ctx.fillStyle = '#64748b';
      ctx.font = '400 17px "DM Sans", sans-serif';
      ctx.fillText(truncateText(ctx, subtitle, CONTENT_W), MARGIN_X, 122);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(MARGIN_X, 142);
      ctx.lineTo(PAGE_W - MARGIN_X, 142);
      ctx.stroke();

      y = drawTableHeader(ctx, 186);
      rowIndexOnPage = 0;
    }

    if (row.isOpening) {
      ctx.fillStyle = '#fffbeb';
      ctx.fillRect(MARGIN_X, y - 30, CONTENT_W, rowStep);
    } else if (rowIndexOnPage % 2 === 1) {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(MARGIN_X, y - 30, CONTENT_W, rowStep);
    }

    // Row divider line
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(MARGIN_X, y + 22);
    ctx.lineTo(PAGE_W - MARGIN_X, y + 22);
    ctx.stroke();

    const balFmt = formatMuavinBalance(row.runningBalance);
    const baColor =
      row.ba === 'Borç' ? '#047857' : row.ba === 'Alacak' ? '#be123c' : '#64748b';

    // 1. EVRAK ID
    ctx.textAlign = 'left';
    ctx.fillStyle = row.entryNo !== null ? '#0f172a' : '#94a3b8';
    ctx.font = `${row.entryNo !== null ? '600' : '400'} 14px "JetBrains Mono", monospace`;
    ctx.fillText(
      row.entryNo !== null
        ? truncateText(
            ctx,
            formatEntryId(row.entryNo, row.idPrefix, true),
            columns[0].maxW,
          )
        : '—',
      columns[0].x,
      y,
    );

    // 2. TARİH
    ctx.fillStyle = '#334155';
    ctx.font = `${row.isOpening ? '700' : '500'} 14px "JetBrains Mono", monospace`;
    ctx.fillText(formatDateTRFull(row.date), columns[1].x, y);

    // 3. BELGE NO
    ctx.fillStyle = row.docNo ? '#334155' : '#94a3b8';
    ctx.font = '500 14px "JetBrains Mono", monospace';
    ctx.fillText(
      truncateText(ctx, row.docNo || '—', columns[2].maxW),
      columns[2].x,
      y,
    );

    // 4. HESAP ADI (always actual account name, never "Devreden Bakiye")
    ctx.fillStyle = row.isOpening ? '#92400e' : '#0f172a';
    ctx.font = `${row.isOpening ? '700' : '500'} 14px "DM Sans", sans-serif`;
    ctx.fillText(truncateText(ctx, row.accountName, columns[3].maxW), columns[3].x, y);

    // 5. B/A
    ctx.fillStyle = baColor;
    ctx.font = '700 14px "DM Sans", sans-serif';
    ctx.fillText(row.ba, columns[4].x, y);

    // 6. AÇIKLAMA
    ctx.fillStyle = row.isOpening ? '#78350f' : '#334155';
    ctx.font = `${row.isOpening ? '600' : '400'} 14px "DM Sans", sans-serif`;
    ctx.fillText(
      truncateText(ctx, row.description || '—', columns[5].maxW),
      columns[5].x,
      y,
    );

    // 7. BORÇ TUTAR
    ctx.textAlign = 'right';
    ctx.fillStyle = row.debitAmount > 0 ? '#047857' : '#94a3b8';
    ctx.font = `${row.debitAmount > 0 ? '600' : '400'} 14px "JetBrains Mono", monospace`;
    ctx.fillText(
      row.debitAmount > 0 ? formatNumber(row.debitAmount) : '—',
      columns[6].x,
      y,
    );

    // 8. ALACAK TUTAR
    ctx.fillStyle = row.creditAmount > 0 ? '#be123c' : '#94a3b8';
    ctx.font = `${row.creditAmount > 0 ? '600' : '400'} 14px "JetBrains Mono", monospace`;
    ctx.fillText(
      row.creditAmount > 0 ? formatNumber(row.creditAmount) : '—',
      columns[7].x,
      y,
    );

    // 9. BAKİYE
    ctx.fillStyle = balFmt.color;
    ctx.font = '700 14px "JetBrains Mono", monospace';
    ctx.fillText(balFmt.text, columns[8].x, y);

    y += rowStep;
    rowIndexOnPage += 1;
  });

  // Totals Footer Strip
  if (y + 66 > bottomLimit) {
    const [nextCanvas, nextCtx] = createCanvas();
    pages.push(nextCanvas);
    ctx = nextCtx;
    y = 110;
  } else {
    y += 12;
  }

  drawRoundedRect(ctx, MARGIN_X, y, CONTENT_W, 56, 10);
  ctx.fillStyle = '#f1f5f9';
  ctx.fill();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 16px "DM Sans", sans-serif';
  ctx.fillText(
    `DÖNEM TOPLAMI · Borç: ${formatNumber(ledger.periodDebit)} TL · Alacak: ${formatNumber(
      ledger.periodCredit,
    )} TL`,
    MARGIN_X + 20,
    y + 34,
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = finalFmt.color;
  ctx.font = '700 17px "JetBrains Mono", monospace';
  ctx.fillText(`Son Bakiye: ${finalFmt.text}`, MARGIN_X + CONTENT_W - 20, y + 34);

  // Page Footers
  pages.forEach((canvas, idx) => {
    const pctx = canvas.getContext('2d');
    if (!pctx) return;
    const fy = PAGE_H - 64;
    pctx.strokeStyle = '#e2e8f0';
    pctx.lineWidth = 1.5;
    pctx.beginPath();
    pctx.moveTo(MARGIN_X, fy - 20);
    pctx.lineTo(PAGE_W - MARGIN_X, fy - 20);
    pctx.stroke();

    pctx.fillStyle = '#64748b';
    pctx.font = '400 17px "DM Sans", sans-serif';
    pctx.textAlign = 'left';
    pctx.fillText(
      truncateText(
        pctx,
        `Cari Hareketler · ${ledger.accountCode} · ${ledger.accountName}`,
        CONTENT_W - 220,
      ),
      MARGIN_X,
      fy + 6,
    );

    pctx.textAlign = 'right';
    pctx.font = '500 17px "JetBrains Mono", monospace';
    pctx.fillText(`Sayfa ${idx + 1} / ${pages.length}`, PAGE_W - MARGIN_X, fy + 6);
  });

  return pages;
}

export async function buildMuavinPdfBlob(
  ledger: MuavinAccountLedger,
  meta: MuavinExportMeta,
): Promise<Blob> {
  const pages = await renderMuavinPages(ledger, meta);
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  pages.forEach((canvas, idx) => {
    if (idx > 0) pdf.addPage();
    const imgData = canvas.toDataURL('image/png');
    pdf.addImage(imgData, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
  });

  return pdf.output('blob');
}

export async function buildCombinedMuavinPdfData(
  ledgers: MuavinAccountLedger[],
  meta: MuavinExportMeta,
): Promise<{
  title: string;
  subtitle: string;
  filename: string;
  orientation: 'portrait';
  pageDataUrls: string[];
  pdfBlob: Blob;
}> {
  const allCanvases: HTMLCanvasElement[] = [];
  for (const ledger of ledgers) {
    const pages = await renderMuavinPages(ledger, meta);
    allCanvases.push(...pages);
  }

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageDataUrls: string[] = [];
  allCanvases.forEach((canvas, idx) => {
    if (idx > 0) pdf.addPage();
    const imgData = canvas.toDataURL('image/png');
    pageDataUrls.push(imgData);
    pdf.addImage(imgData, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
  });

  const isSingle = ledgers.length === 1;
  const first = ledgers[0];
  const dateLabel =
    meta.dateFrom || meta.dateTo
      ? `${meta.dateFrom ? formatDateTRFull(meta.dateFrom) : 'Başlangıç'} - ${
          meta.dateTo ? formatDateTRFull(meta.dateTo) : 'Bugün'
        }`
      : 'Tüm Tarihler';

  const title = isSingle
    ? `${first.accountName} — Cari Hareketler`
    : `Cari Hareketler Raporu (${ledgers.length} Hesap)`;
  const subtitle = isSingle
    ? `Hesap Kodu: ${first.accountCode} · Kısa Kod: ${first.shortCode} · ${dateLabel}`
    : `${ledgers.length} hesap muavin ekstresi · ${dateLabel}`;
  const filename = isSingle
    ? `${sanitizeAccountFilename(first.accountName, first.accountCode)}.pdf`
    : `cari-hareketler-${todayISO()}.pdf`;

  return {
    title,
    subtitle,
    filename,
    orientation: 'portrait',
    pageDataUrls,
    pdfBlob: pdf.output('blob'),
  };
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality = 0.92): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('JPEG dosyası oluşturulamadı.'));
      },
      'image/jpeg',
      quality,
    );
  });
}

const JPEG_COMPANY_TITLE = 'Kıvanç İş Makinaları İnş.Nak.Ltd.Şti.';

async function renderMuavinCompactJpegCanvases(
  ledger: MuavinAccountLedger,
): Promise<HTMLCanvasElement[]> {
  await waitForFonts();

  const padX = 44;
  const contentW = PAGE_W - padX * 2;
  const topPad = 32;
  const titleH = 42;
  const tableHeaderH = 48;
  const rowStep = 52;
  const summaryGap = 18;
  const summaryH = 56;
  const bottomPad = 30;
  const maxRowsPerChunk = 240;

  const columns = [
    { label: 'EVRAK ID', x: padX + 14, maxW: 80, align: 'left' as const },
    { label: 'TARİH', x: padX + 104, maxW: 112, align: 'left' as const },
    { label: 'BELGE NO', x: padX + 226, maxW: 110, align: 'left' as const },
    { label: 'HESAP ADI', x: padX + 348, maxW: 220, align: 'left' as const },
    { label: 'B/A', x: padX + 578, maxW: 68, align: 'left' as const },
    { label: 'AÇIKLAMA', x: padX + 656, maxW: 350, align: 'left' as const },
    { label: 'BORÇ TUTAR', x: padX + 1165, maxW: 145, align: 'right' as const },
    { label: 'ALACAK TUTAR', x: padX + 1345, maxW: 165, align: 'right' as const },
    { label: 'BAKİYE', x: padX + contentW - 14, maxW: 190, align: 'right' as const },
  ];

  const rowChunks: MuavinExportRow[][] = [];
  if (ledger.rows.length === 0) {
    rowChunks.push([]);
  } else {
    for (let i = 0; i < ledger.rows.length; i += maxRowsPerChunk) {
      rowChunks.push(ledger.rows.slice(i, i + maxRowsPerChunk));
    }
  }

  const canvases: HTMLCanvasElement[] = [];

  rowChunks.forEach((chunkRows, chunkIdx) => {
    const isLastChunk = chunkIdx === rowChunks.length - 1;
    const rowsBlockH = chunkRows.length * rowStep;
    const summaryBlockH = isLastChunk ? summaryGap + summaryH : 0;
    const totalH =
      topPad + titleH + tableHeaderH + rowsBlockH + summaryBlockH + bottomPad;

    const [canvas, ctx] = createCanvas(totalH);

    // Company Title
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.font = '700 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(JPEG_COMPANY_TITLE, padX + 4, topPad + 22);

    // Table Header Bar
    const headerTop = topPad + titleH;
    ctx.fillStyle = '#0f172a';
    drawRoundedRect(ctx, padX, headerTop, contentW, tableHeaderH, 10);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = '600 15px "DM Sans", sans-serif';
    const headerTextY = headerTop + 30;
    columns.forEach((col) => {
      ctx.textAlign = col.align;
      ctx.fillText(col.label, col.x, headerTextY);
    });

    // Rows
    const rowsTop = headerTop + tableHeaderH;
    chunkRows.forEach((row, rIdx) => {
      const rowTop = rowsTop + rIdx * rowStep;
      const textY = rowTop + 32;

      if (row.isOpening) {
        ctx.fillStyle = '#fffbeb';
        ctx.fillRect(padX, rowTop, contentW, rowStep);
      } else if (rIdx % 2 === 1) {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(padX, rowTop, contentW, rowStep);
      }

      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padX, rowTop + rowStep);
      ctx.lineTo(padX + contentW, rowTop + rowStep);
      ctx.stroke();

      const balFmt = formatMuavinBalance(row.runningBalance);
      const baColor =
        row.ba === 'Borç' ? '#047857' : row.ba === 'Alacak' ? '#be123c' : '#64748b';

      // 1. EVRAK ID
      ctx.textAlign = 'left';
      ctx.fillStyle = row.entryNo !== null ? '#0f172a' : '#94a3b8';
      ctx.font = `${row.entryNo !== null ? '600' : '400'} 14px "JetBrains Mono", monospace`;
      ctx.fillText(
        row.entryNo !== null
          ? truncateText(
              ctx,
              formatEntryId(row.entryNo, row.idPrefix, true),
              columns[0].maxW,
            )
          : '—',
        columns[0].x,
        textY,
      );

      // 2. TARİH
      ctx.fillStyle = '#334155';
      ctx.font = `${row.isOpening ? '700' : '500'} 14px "JetBrains Mono", monospace`;
      ctx.fillText(formatDateTRFull(row.date), columns[1].x, textY);

      // 3. BELGE NO
      ctx.fillStyle = row.docNo ? '#334155' : '#94a3b8';
      ctx.font = '500 14px "JetBrains Mono", monospace';
      ctx.fillText(
        truncateText(ctx, row.docNo || '—', columns[2].maxW),
        columns[2].x,
        textY,
      );

      // 4. HESAP ADI
      ctx.fillStyle = row.isOpening ? '#92400e' : '#0f172a';
      ctx.font = `${row.isOpening ? '700' : '500'} 14px "DM Sans", sans-serif`;
      ctx.fillText(
        truncateText(ctx, row.accountName, columns[3].maxW),
        columns[3].x,
        textY,
      );

      // 5. B/A
      ctx.fillStyle = baColor;
      ctx.font = '700 14px "DM Sans", sans-serif';
      ctx.fillText(row.ba, columns[4].x, textY);

      // 6. AÇIKLAMA
      ctx.fillStyle = row.isOpening ? '#78350f' : '#334155';
      ctx.font = `${row.isOpening ? '600' : '400'} 14px "DM Sans", sans-serif`;
      ctx.fillText(
        truncateText(ctx, row.description || '—', columns[5].maxW),
        columns[5].x,
        textY,
      );

      // 7. BORÇ TUTAR
      ctx.textAlign = 'right';
      ctx.fillStyle = row.debitAmount > 0 ? '#047857' : '#94a3b8';
      ctx.font = `${row.debitAmount > 0 ? '600' : '400'} 14px "JetBrains Mono", monospace`;
      ctx.fillText(
        row.debitAmount > 0 ? formatNumber(row.debitAmount) : '—',
        columns[6].x,
        textY,
      );

      // 8. ALACAK TUTAR
      ctx.fillStyle = row.creditAmount > 0 ? '#be123c' : '#94a3b8';
      ctx.font = `${row.creditAmount > 0 ? '600' : '400'} 14px "JetBrains Mono", monospace`;
      ctx.fillText(
        row.creditAmount > 0 ? formatNumber(row.creditAmount) : '—',
        columns[7].x,
        textY,
      );

      // 9. BAKİYE
      ctx.fillStyle = balFmt.color;
      ctx.font = '700 14px "JetBrains Mono", monospace';
      ctx.fillText(balFmt.text, columns[8].x, textY);
    });

    // Bottom Summary Box (tight, no extra space below)
    if (isLastChunk) {
      const summaryTop = rowsTop + rowsBlockH + summaryGap;
      const finalFmt = formatMuavinBalance(ledger.finalBalance);

      drawRoundedRect(ctx, padX, summaryTop, contentW, summaryH, 10);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f172a';
      ctx.font = '700 16px "DM Sans", sans-serif';
      ctx.fillText(
        `DÖNEM TOPLAMI · Borç: ${formatNumber(ledger.periodDebit)} TL · Alacak: ${formatNumber(
          ledger.periodCredit,
        )} TL`,
        padX + 20,
        summaryTop + 34,
      );

      ctx.textAlign = 'right';
      ctx.fillStyle = finalFmt.color;
      ctx.font = '700 17px "JetBrains Mono", monospace';
      ctx.fillText(
        `Son Bakiye: ${finalFmt.text}`,
        padX + contentW - 20,
        summaryTop + 34,
      );
    }

    canvases.push(canvas);
  });

  return canvases;
}

export async function buildMuavinJpegBlobs(
  ledger: MuavinAccountLedger,
  _meta: MuavinExportMeta,
): Promise<{ suffix: string; blob: Blob }[]> {
  const canvases = await renderMuavinCompactJpegCanvases(ledger);
  if (canvases.length === 1) {
    return [{ suffix: '', blob: await canvasToJpegBlob(canvases[0]) }];
  }

  const out: { suffix: string; blob: Blob }[] = [];
  for (let i = 0; i < canvases.length; i++) {
    out.push({
      suffix: ` (${i + 1})`,
      blob: await canvasToJpegBlob(canvases[i]),
    });
  }
  return out;
}

export function buildMuavinExcelBlob(ledger: MuavinAccountLedger): Blob {
  const rows = ledger.rows.map((r) => ({
    'EVRAK ID':
      r.entryNo !== null ? formatEntryId(r.entryNo, r.idPrefix) : '',
    TARİH: formatDateTRFull(r.date),
    'BELGE NO': r.docNo,
    'HESAP ADI': r.accountName,
    'B/A': r.ba,
    AÇIKLAMA: r.description,
    'BORÇ TUTAR': r.debitAmount,
    'ALACAK TUTAR': r.creditAmount,
    BAKİYE: r.runningBalance,
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 11 },
    { wch: 13 },
    { wch: 14 },
    { wch: 30 },
    { wch: 10 },
    { wch: 46 },
    { wch: 16 },
    { wch: 16 },
    { wch: 18 },
  ];

  const wb = XLSX.utils.book_new();
  const safeSheetName =
    sanitizeAccountFilename(ledger.accountName, 'Muavin').slice(0, 31) || 'Muavin';
  XLSX.utils.book_append_sheet(wb, ws, safeSheetName);
  const arrayBuffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([arrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export async function pickExportDirectory(): Promise<{
  supported: boolean;
  cancelled: boolean;
  handle: FileSystemDirectoryHandleLike | null;
}> {
  const win = window as DirectoryPickerWindow;
  if (typeof win.showDirectoryPicker !== 'function') {
    return { supported: false, cancelled: false, handle: null };
  }
  try {
    const handle = await win.showDirectoryPicker({
      mode: 'readwrite',
      startIn: 'documents',
    });
    return { supported: true, cancelled: false, handle };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { supported: true, cancelled: true, handle: null };
    }
    // SecurityError / NotAllowedError inside restricted iframes -> fallback to browser download
    return { supported: false, cancelled: false, handle: null };
  }
}

export interface ExportBatchResult {
  cancelled: boolean;
  savedCount: number;
  usedFolderPicker: boolean;
  folderName?: string;
}

export function triggerBrowserDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function exportMuavinLedgers(options: {
  ledgers: MuavinAccountLedger[];
  format: MuavinExportFormat;
  meta: MuavinExportMeta;
  askDirectory?: boolean;
}): Promise<ExportBatchResult> {
  const { ledgers, format, meta, askDirectory = true } = options;
  if (ledgers.length === 0) {
    return { cancelled: false, savedCount: 0, usedFolderPicker: false };
  }

  let dirHandle: FileSystemDirectoryHandleLike | null = null;
  if (askDirectory) {
    const picked = await pickExportDirectory();
    if (picked.cancelled) {
      return { cancelled: true, savedCount: 0, usedFolderPicker: true };
    }
    dirHandle = picked.handle;
  }

  const baseNames = resolveUniqueBaseFilenames(ledgers);
  const files: { filename: string; blob: Blob }[] = [];

  for (const ledger of ledgers) {
    const baseName = baseNames.get(ledger.accountCode) ?? sanitizeAccountFilename(ledger.accountName, ledger.accountCode);

    if (format === 'pdf' || format === 'all') {
      const pdfBlob = await buildMuavinPdfBlob(ledger, meta);
      files.push({ filename: `${baseName}.pdf`, blob: pdfBlob });
    }

    if (format === 'excel' || format === 'all') {
      const xlsxBlob = buildMuavinExcelBlob(ledger);
      files.push({ filename: `${baseName}.xlsx`, blob: xlsxBlob });
    }

    if (format === 'jpeg' || format === 'all') {
      const jpegs = await buildMuavinJpegBlobs(ledger, meta);
      for (const j of jpegs) {
        files.push({ filename: `${baseName}${j.suffix}.jpg`, blob: j.blob });
      }
    }
  }

  if (dirHandle) {
    for (const file of files) {
      const fileHandle = await dirHandle.getFileHandle(file.filename, {
        create: true,
      });
      const writable = await fileHandle.createWritable();
      await writable.write(file.blob);
      await writable.close();
    }
    return {
      cancelled: false,
      savedCount: files.length,
      usedFolderPicker: true,
      folderName: dirHandle.name,
    };
  }

  // Fallback for browsers / iframes without File System Access API
  for (let i = 0; i < files.length; i++) {
    triggerBrowserDownload(files[i].blob, files[i].filename);
    if (i < files.length - 1) {
      await new Promise((r) => window.setTimeout(r, 150));
    }
  }

  return {
    cancelled: false,
    savedCount: files.length,
    usedFolderPicker: false,
  };
}
