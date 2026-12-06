import { jsPDF } from 'jspdf';
import {
  formatDateTR,
  formatMonthLabel,
  formatQuarterTitle,
  formatTRY,
  todayISO,
} from './format';
import type {
  Account,
  CheckInstrument,
  CheckStatus,
  FinanceTransaction,
  Loan,
  LoanInstallment,
  Machine,
  PersonnelTxKind,
} from '../types/finance';
import type {
  BusinessSummary,
  CariFinancialSummary,
  MachineFinancialSummary,
  PersonnelFinancialSummary,
} from '../hooks/useFinanceData';
import type { PartnerSettlement } from '../types/finance';

const PAGE_W = 1654; // A4 @ 200 DPI
const PAGE_H = 2339;
const MARGIN_X = 92;
const CONTENT_W = PAGE_W - MARGIN_X * 2;

function createCanvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('PDF oluşturma için canvas bağlamı başlatılamadı.');
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);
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

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

async function waitForFonts() {
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }
}

function finalizeAndSavePdf(
  pages: HTMLCanvasElement[],
  footerLabel: string,
  filePrefix: string,
) {
  pages.forEach((canvas, idx) => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const y = PAGE_H - 68;
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(MARGIN_X, y - 22);
    ctx.lineTo(PAGE_W - MARGIN_X, y - 22);
    ctx.stroke();

    ctx.fillStyle = '#64748b';
    ctx.font = '400 19px "DM Sans", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(
      truncateText(ctx, footerLabel, CONTENT_W - 220),
      MARGIN_X,
      y + 6,
    );

    ctx.textAlign = 'right';
    ctx.font = '500 19px "JetBrains Mono", monospace';
    ctx.fillText(`Sayfa ${idx + 1} / ${pages.length}`, PAGE_W - MARGIN_X, y + 6);
  });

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

  pdf.save(`${filePrefix}-${todayISO()}.pdf`);
}

function drawBanner(
  ctx: CanvasRenderingContext2D,
  eyebrow: string,
  title: string,
  subtitle: string,
  rightTitle: string,
  rightSub: string,
) {
  const headerH = 166;
  drawRoundedRect(ctx, MARGIN_X, 68, CONTENT_W, headerH, 18);
  ctx.fillStyle = '#0f172a';
  ctx.fill();

  ctx.fillStyle = '#d97706';
  ctx.fillRect(MARGIN_X, 68 + headerH - 8, CONTENT_W, 8);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#fbbf24';
  ctx.font = '600 17px "DM Sans", sans-serif';
  ctx.fillText(truncateText(ctx, eyebrow, CONTENT_W - 400), MARGIN_X + 34, 108);

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 34px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(truncateText(ctx, title, CONTENT_W - 420), MARGIN_X + 34, 152);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '400 18px "DM Sans", sans-serif';
  ctx.fillText(
    truncateText(ctx, subtitle, CONTENT_W - 420),
    MARGIN_X + 34,
    190,
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = '#94a3b8';
  ctx.font = '400 16px "DM Sans", sans-serif';
  ctx.fillText('Düzenleme Tarihi', PAGE_W - MARGIN_X - 34, 110);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 22px "DM Sans", sans-serif';
  ctx.fillText(rightTitle, PAGE_W - MARGIN_X - 34, 144);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '400 16px "DM Sans", sans-serif';
  ctx.fillText(
    truncateText(ctx, rightSub, 340),
    PAGE_W - MARGIN_X - 34,
    186,
  );
}

interface KpiBox {
  title: string;
  value: string;
  sub: string;
  color?: string;
}

function drawKpiRow(
  ctx: CanvasRenderingContext2D,
  y: number,
  kpis: KpiBox[],
): number {
  const gap = 18;
  const w = (CONTENT_W - gap * (kpis.length - 1)) / kpis.length;
  const h = 136;

  kpis.forEach((k, idx) => {
    const kx = MARGIN_X + idx * (w + gap);
    drawRoundedRect(ctx, kx, y, w, h, 14);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#64748b';
    ctx.font = '600 17px "DM Sans", sans-serif';
    ctx.fillText(truncateText(ctx, k.title, w - 36), kx + 20, y + 36);

    ctx.fillStyle = k.color ?? '#0f172a';
    ctx.font = '700 25px "JetBrains Mono", monospace';
    ctx.fillText(truncateText(ctx, k.value, w - 36), kx + 20, y + 78);

    ctx.fillStyle = '#64748b';
    ctx.font = '400 15px "DM Sans", sans-serif';
    ctx.fillText(truncateText(ctx, k.sub, w - 36), kx + 20, y + 112);
  });

  return y + h;
}

interface TableColumn {
  label: string;
  x: number;
  align?: 'left' | 'right';
}

interface TableCell {
  text: string;
  sub?: string;
  color?: string;
  mono?: boolean;
  bold?: boolean;
}

function renderPaginatedTable(opts: {
  pages: HTMLCanvasElement[];
  firstPageCtx: CanvasRenderingContext2D;
  firstPageStartY: number;
  continuationTitle: string;
  continuationSub: string;
  columns: TableColumn[];
  rows: TableCell[][];
  emptyText: string;
  summaryLines?: { label: string; value: string; color?: string }[];
}) {
  const {
    pages,
    firstPageCtx,
    firstPageStartY,
    continuationTitle,
    continuationSub,
    columns,
    rows,
    emptyText,
    summaryLines,
  } = opts;

  const rowStep = 58;
  const bottomLimit = PAGE_H - 130;

  if (rows.length === 0) {
    drawRoundedRect(firstPageCtx, MARGIN_X, firstPageStartY, CONTENT_W, 110, 14);
    firstPageCtx.fillStyle = '#f8fafc';
    firstPageCtx.fill();
    firstPageCtx.strokeStyle = '#e2e8f0';
    firstPageCtx.lineWidth = 2;
    firstPageCtx.stroke();
    firstPageCtx.fillStyle = '#64748b';
    firstPageCtx.font = '400 20px "DM Sans", sans-serif';
    firstPageCtx.textAlign = 'center';
    firstPageCtx.fillText(emptyText, PAGE_W / 2, firstPageStartY + 62);
    return;
  }

  let ctx = firstPageCtx;
  let y = firstPageStartY;

  const drawHeader = (targetCtx: CanvasRenderingContext2D, hy: number) => {
    targetCtx.fillStyle = '#0f172a';
    drawRoundedRect(targetCtx, MARGIN_X, hy - 28, CONTENT_W, 44, 8);
    targetCtx.fill();

    targetCtx.fillStyle = '#ffffff';
    targetCtx.font = '600 16px "DM Sans", sans-serif';
    columns.forEach((col) => {
      targetCtx.textAlign = col.align ?? 'left';
      targetCtx.fillText(col.label, col.x, hy);
    });
    return hy + 46;
  };

  y = drawHeader(ctx, y);
  let rowIndexOnPage = 0;

  rows.forEach((cells, rIdx) => {
    if (y + rowStep > bottomLimit) {
      const [nextCanvas, nextCtx] = createCanvas();
      pages.push(nextCanvas);
      ctx = nextCtx;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f172a';
      ctx.font = '700 26px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(truncateText(ctx, continuationTitle, CONTENT_W), MARGIN_X, 98);
      ctx.fillStyle = '#64748b';
      ctx.font = '400 18px "DM Sans", sans-serif';
      ctx.fillText(truncateText(ctx, continuationSub, CONTENT_W), MARGIN_X, 128);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(MARGIN_X, 148);
      ctx.lineTo(PAGE_W - MARGIN_X, 148);
      ctx.stroke();

      y = drawHeader(ctx, 194);
      rowIndexOnPage = 0;
    }

    if (rowIndexOnPage % 2 === 1) {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(MARGIN_X, y - 32, CONTENT_W, rowStep);
    }

    cells.forEach((cell, cIdx) => {
      const col = columns[cIdx];
      const nextCol = columns[cIdx + 1];
      const align = col.align ?? 'left';
      const maxW =
        align === 'right'
          ? 240
          : nextCol
            ? Math.max(90, nextCol.x - col.x - 16)
            : 280;

      ctx.textAlign = align;
      ctx.fillStyle = cell.color ?? '#0f172a';
      ctx.font = `${cell.bold ? '700' : '500'} 16px ${
        cell.mono ? '"JetBrains Mono", monospace' : '"DM Sans", sans-serif'
      }`;

      if (cell.sub) {
        ctx.fillText(truncateText(ctx, cell.text, maxW), col.x, y - 6);
        ctx.fillStyle = '#64748b';
        ctx.font = `400 14px ${
          cell.mono ? '"JetBrains Mono", monospace' : '"DM Sans", sans-serif'
        }`;
        ctx.fillText(truncateText(ctx, cell.sub, maxW), col.x, y + 14);
      } else {
        ctx.fillText(truncateText(ctx, cell.text, maxW), col.x, y);
      }
    });

    y += rowStep;
    rowIndexOnPage += 1;

    if (rIdx === rows.length - 1 && summaryLines && summaryLines.length > 0) {
      const boxH = 54 + Math.ceil(summaryLines.length / 2) * 38;
      if (y + boxH + 20 > bottomLimit) {
        const [nextCanvas, nextCtx] = createCanvas();
        pages.push(nextCanvas);
        ctx = nextCtx;
        y = 110;
      } else {
        y += 18;
      }

      drawRoundedRect(ctx, MARGIN_X, y, CONTENT_W, boxH, 14);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.stroke();

      const colLeft = MARGIN_X + 30;
      const colLeftVal = MARGIN_X + CONTENT_W / 2 - 30;
      const colRight = MARGIN_X + CONTENT_W / 2 + 30;
      const colRightVal = MARGIN_X + CONTENT_W - 30;

      summaryLines.forEach((line, idx) => {
        const isLeft = idx % 2 === 0;
        const rowNum = Math.floor(idx / 2);
        const ly = y + 46 + rowNum * 38;
        ctx.textAlign = 'left';
        ctx.fillStyle = '#475569';
        ctx.font = '500 17px "DM Sans", sans-serif';
        ctx.fillText(line.label, isLeft ? colLeft : colRight, ly);
        ctx.textAlign = 'right';
        ctx.fillStyle = line.color ?? '#0f172a';
        ctx.font = '700 18px "JetBrains Mono", monospace';
        ctx.fillText(line.value, isLeft ? colLeftVal : colRightVal, ly);
      });
    }
  });
}

// 1. Cari Hesap Ekstresi PDF
export async function generateCariStatementPdf(
  summary: CariFinancialSummary,
  accountsById: Map<string, Account>,
): Promise<void> {
  await waitForFonts();
  const [p1, ctx1] = createCanvas();
  const pages: HTMLCanvasElement[] = [p1];

  const cariTypeLabel =
    summary.cari.cariType === 'customer'
      ? 'Müşteri'
      : summary.cari.cariType === 'supplier'
        ? 'Tedarikçi'
        : 'Müşteri & Tedarikçi';

  const taxMeta = [
    cariTypeLabel,
    summary.cari.phone ? `Tel: ${summary.cari.phone}` : '',
    summary.cari.taxOffice ? `V.D.: ${summary.cari.taxOffice}` : '',
    summary.cari.taxNumber ? `VKN/TCKN: ${summary.cari.taxNumber}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  drawBanner(
    ctx1,
    'KIVANÇ MAKİNA · CARİ HESAP EKSTRESİ',
    summary.cari.name,
    taxMeta || 'Cari Hesap Hareket Dökümü',
    formatDateTR(todayISO()),
    `${summary.entries.length} Hareket`,
  );

  const totalDebit = summary.entries.reduce((s, e) => s + e.debit, 0);
  const totalCredit = summary.entries.reduce((s, e) => s + e.credit, 0);
  const balLabel =
    summary.netBalance > 0
      ? 'Alacağımız (Cari Borçlu)'
      : summary.netBalance < 0
        ? 'Borcumuz (Cari Alacaklı)'
        : 'Hesap Kapalı';

  const kpiEnd = drawKpiRow(ctx1, 260, [
    {
      title: 'Toplam Borç (Fatura/Ödeme)',
      value: formatTRY(totalDebit),
      sub: `Tahakkuk + Ödemeler`,
      color: '#15803d',
    },
    {
      title: 'Toplam Alacak (Tahsilat/Gider)',
      value: formatTRY(totalCredit),
      sub: `Tahsilat + Alınan Faturalar`,
      color: '#b91c1c',
    },
    {
      title: 'Güncel Cari Bakiye',
      value: formatTRY(Math.abs(summary.netBalance)),
      sub: balLabel,
      color:
        summary.netBalance > 0
          ? '#15803d'
          : summary.netBalance < 0
            ? '#b91c1c'
            : '#0f172a',
    },
  ]);

  const rows: TableCell[][] = summary.entries.map((entry) => {
    const modeText =
      entry.tx.txType === 'income' || entry.tx.txType === 'expense'
        ? entry.tx.settlementMode === 'cash_bank'
          ? `Peşin (${accountsById.get(entry.tx.accountId)?.name ?? 'Kasa'})`
          : 'Cari (Vadeli)'
        : accountsById.get(entry.tx.accountId)?.name ?? 'Kasa/Banka';
    const sub = [modeText, entry.tx.description].filter(Boolean).join(' · ');
    const balSuffix =
      entry.runningBalance > 0 ? '(A)' : entry.runningBalance < 0 ? '(B)' : '';

    return [
      { text: formatDateTR(entry.tx.date), mono: true, color: '#475569' },
      { text: entry.tx.category, sub, bold: true },
      {
        text: entry.machinePlate || 'Genel',
        sub: entry.machineName || undefined,
      },
      {
        text: entry.tx.invoiceNo || (entry.tx.isOfficial ? 'Faturalı' : '—'),
        mono: true,
        color: '#475569',
      },
      {
        text: entry.debit > 0 ? formatTRY(entry.debit) : '—',
        mono: true,
        color: entry.debit > 0 ? '#15803d' : '#94a3b8',
      },
      {
        text: entry.credit > 0 ? formatTRY(entry.credit) : '—',
        mono: true,
        color: entry.credit > 0 ? '#b91c1c' : '#94a3b8',
      },
      {
        text: `${formatTRY(Math.abs(entry.runningBalance))} ${balSuffix}`.trim(),
        mono: true,
        bold: true,
        color:
          entry.runningBalance > 0
            ? '#15803d'
            : entry.runningBalance < 0
              ? '#b91c1c'
              : '#0f172a',
      },
    ];
  });

  renderPaginatedTable({
    pages,
    firstPageCtx: ctx1,
    firstPageStartY: kpiEnd + 44,
    continuationTitle: `${summary.cari.name} — Cari Ekstre (Devam)`,
    continuationSub: taxMeta,
    columns: [
      { label: 'Tarih', x: MARGIN_X + 16 },
      { label: 'İşlem & Açıklama', x: MARGIN_X + 145 },
      { label: 'Araç / Plaka', x: MARGIN_X + 540 },
      { label: 'Fatura No', x: MARGIN_X + 740 },
      { label: 'Borç', x: MARGIN_X + 1060, align: 'right' },
      { label: 'Alacak', x: MARGIN_X + 1255, align: 'right' },
      { label: 'Bakiye', x: MARGIN_X + CONTENT_W - 16, align: 'right' },
    ],
    rows,
    emptyText: 'Bu cari hesaba ait henüz hareket bulunmuyor.',
    summaryLines: [
      {
        label: 'Toplam Müşteri Hakedişi / Fatura:',
        value: formatTRY(summary.totalReceivableBilled),
      },
      {
        label: 'Toplam Tahsil Edilen:',
        value: formatTRY(summary.totalCollected),
        color: '#15803d',
      },
      {
        label: 'Toplam Tedarikçi Faturası:',
        value: formatTRY(summary.totalPayableBilled),
      },
      {
        label: `Güncel Net Bakiye (${balLabel}):`,
        value: formatTRY(Math.abs(summary.netBalance)),
        color: summary.netBalance >= 0 ? '#15803d' : '#b91c1c',
      },
    ],
  });

  finalizeAndSavePdf(
    pages,
    `Kıvanç Makina · Cari Hesap Ekstresi · ${summary.cari.name}`,
    `cari-ekstresi-${slugify(summary.cari.name) || 'cari'}`,
  );
}

// 2. Cari Özet Listesi PDF
export async function generateCariSummaryPdf(
  cariSummaries: CariFinancialSummary[],
  totalReceivable: number,
  totalPayable: number,
): Promise<void> {
  await waitForFonts();
  const [p1, ctx1] = createCanvas();
  const pages: HTMLCanvasElement[] = [p1];

  drawBanner(
    ctx1,
    'KIVANÇ MAKİNA · CARİ HESAPLAR',
    'Cari Hesaplar Özet Raporu',
    `Müşteri alacakları, tedarikçi borçları ve bakiye listesi`,
    formatDateTR(todayISO()),
    `${cariSummaries.length} Cari Hesap`,
  );

  const kpiEnd = drawKpiRow(ctx1, 260, [
    {
      title: 'Toplam Müşteri Alacağı',
      value: formatTRY(totalReceivable),
      sub: 'Tahsil edilecek açık alacaklar',
      color: '#15803d',
    },
    {
      title: 'Toplam Tedarikçi Borcu',
      value: formatTRY(totalPayable),
      sub: 'Ödenecek açık borçlar',
      color: '#b91c1c',
    },
    {
      title: 'Net Cari Pozisyon',
      value: formatTRY(totalReceivable - totalPayable),
      sub: `${cariSummaries.length} kayıtlı cari kartı`,
      color: totalReceivable - totalPayable >= 0 ? '#0f172a' : '#b91c1c',
    },
  ]);

  const rows: TableCell[][] = cariSummaries.map((cs) => [
    {
      text: cs.cari.name,
      sub: cs.cari.phone || cs.cari.taxOffice || undefined,
      bold: true,
    },
    {
      text:
        cs.cari.cariType === 'customer'
          ? 'Müşteri'
          : cs.cari.cariType === 'supplier'
            ? 'Tedarikçi'
            : 'Müşteri & Tedarikçi',
    },
    {
      text: formatTRY(cs.totalReceivableBilled),
      mono: true,
      color: '#15803d',
    },
    {
      text: formatTRY(cs.totalCollected),
      mono: true,
      color: '#475569',
    },
    {
      text: formatTRY(cs.totalPayableBilled),
      mono: true,
      color: '#b91c1c',
    },
    {
      text: `${formatTRY(Math.abs(cs.netBalance))} ${
        cs.netBalance > 0 ? '(Alacak)' : cs.netBalance < 0 ? '(Borç)' : ''
      }`,
      mono: true,
      bold: true,
      color:
        cs.netBalance > 0
          ? '#15803d'
          : cs.netBalance < 0
            ? '#b91c1c'
            : '#64748b',
    },
  ]);

  renderPaginatedTable({
    pages,
    firstPageCtx: ctx1,
    firstPageStartY: kpiEnd + 44,
    continuationTitle: 'Cari Hesaplar Özet Listesi (Devam)',
    continuationSub: 'Müşteri ve Tedarikçi Bakiye Özeti',
    columns: [
      { label: 'Cari Ünvanı', x: MARGIN_X + 16 },
      { label: 'Tür', x: MARGIN_X + 430 },
      { label: 'Kesilen Alacak', x: MARGIN_X + 800, align: 'right' },
      { label: 'Tahsil Edilen', x: MARGIN_X + 1010, align: 'right' },
      { label: 'Tedarikçi Borcu', x: MARGIN_X + 1230, align: 'right' },
      { label: 'Güncel Bakiye', x: MARGIN_X + CONTENT_W - 16, align: 'right' },
    ],
    rows,
    emptyText: 'Kayıtlı cari hesap bulunmuyor.',
  });

  finalizeAndSavePdf(
    pages,
    `Kıvanç Makina · Cari Hesaplar Özet Listesi`,
    'cari-hesaplar-ozeti',
  );
}

// 3. Genel Bakış Yönetici Sunumu PDF
export async function generateOverviewPresentationPdf(input: {
  periodLabel: string;
  totalCash: number;
  totalBank: number;
  totalLiquidity: number;
  income: number;
  expense: number;
  totalTaxes: number;
  netProfit: number;
  provisionalTaxRate: number;
  machineSummaries: MachineFinancialSummary[];
  upcomingObligations: {
    title: string;
    subtitle: string;
    dueDate: string;
    direction: 'in' | 'out';
    amount: number;
  }[];
}): Promise<void> {
  await waitForFonts();
  const [p1, ctx1] = createCanvas();
  const pages: HTMLCanvasElement[] = [p1];

  drawBanner(
    ctx1,
    'KIVANÇ MAKİNA · YÖNETİCİ SUNUMU',
    'Filo & İşletme Finansal Durum Raporu',
    `Dönem: ${input.periodLabel} · Geçici Vergi Oranı: %${input.provisionalTaxRate}`,
    formatDateTR(todayISO()),
    `${input.machineSummaries.length} İş Makinası`,
  );

  const kpiEnd = drawKpiRow(ctx1, 260, [
    {
      title: 'Toplam Nakit & Banka',
      value: formatTRY(input.totalLiquidity),
      sub: `Kasa: ${formatTRY(input.totalCash)} · Banka: ${formatTRY(input.totalBank)}`,
      color: '#0f172a',
    },
    {
      title: 'Dönem Geliri',
      value: formatTRY(input.income),
      sub: `${input.periodLabel} toplamı`,
      color: '#15803d',
    },
    {
      title: 'Dönem Gideri & Vergi',
      value: formatTRY(input.expense + input.totalTaxes),
      sub: `Gider: ${formatTRY(input.expense)} · Vergi: ${formatTRY(input.totalTaxes)}`,
      color: '#b91c1c',
    },
    {
      title: 'Net Kâr',
      value: formatTRY(input.netProfit),
      sub: 'KDV & Geçici Vergi düşülmüş',
      color: input.netProfit >= 0 ? '#15803d' : '#b91c1c',
    },
  ]);

  // Horizontal Bar Presentation for Machines
  const chartY = kpiEnd + 28;
  const shown = input.machineSummaries.slice(0, 6);
  const chartH = shown.length > 0 ? 110 + shown.length * 64 : 160;
  drawRoundedRect(ctx1, MARGIN_X, chartY, CONTENT_W, chartH, 16);
  ctx1.fillStyle = '#ffffff';
  ctx1.fill();
  ctx1.strokeStyle = '#e2e8f0';
  ctx1.lineWidth = 2;
  ctx1.stroke();

  ctx1.textAlign = 'left';
  ctx1.fillStyle = '#0f172a';
  ctx1.font = '700 22px "Plus Jakarta Sans", sans-serif';
  ctx1.fillText('Araç Bazlı Gelir / Gider / Net Kâr Karşılaştırması', MARGIN_X + 28, chartY + 42);
  ctx1.fillStyle = '#64748b';
  ctx1.font = '400 17px "DM Sans", sans-serif';
  ctx1.fillText('Yeşil: Gelir · Kırmızı: Gider+Vergi · Koyu: Vergi Sonrası Net Kâr', MARGIN_X + 28, chartY + 68);

  if (shown.length > 0) {
    const maxVal = Math.max(
      1,
      ...shown.flatMap((m) => [
        m.totalIncome,
        m.totalExpense + m.payableVat + m.provisionalTax,
        Math.abs(m.netProfit),
      ]),
    );
    const barX = MARGIN_X + 350;
    const barW = CONTENT_W - 580;

    shown.forEach((m, idx) => {
      const ry = chartY + 106 + idx * 64;
      ctx1.textAlign = 'left';
      ctx1.fillStyle = '#0f172a';
      ctx1.font = '600 17px "DM Sans", sans-serif';
      ctx1.fillText(truncateText(ctx1, `${m.machine.name} (${m.machine.plateOrSerial})`, 305), MARGIN_X + 28, ry + 12);

      const bars = [
        { val: m.totalIncome, color: '#16a34a', dy: -8 },
        { val: m.totalExpense + m.payableVat + m.provisionalTax, color: '#dc2626', dy: 6 },
        { val: Math.max(0, m.netProfit), color: '#0f172a', dy: 20 },
      ];
      bars.forEach((b) => {
        drawRoundedRect(ctx1, barX, ry + b.dy, barW, 9, 4);
        ctx1.fillStyle = '#f1f5f9';
        ctx1.fill();
        const fw = Math.min(barW, Math.max(0, (b.val / maxVal) * barW));
        if (fw > 0) {
          drawRoundedRect(ctx1, barX, ry + b.dy, Math.max(8, fw), 9, 4);
          ctx1.fillStyle = b.color;
          ctx1.fill();
        }
      });

      ctx1.textAlign = 'right';
      ctx1.fillStyle = m.netProfit >= 0 ? '#0f172a' : '#b91c1c';
      ctx1.font = '700 17px "JetBrains Mono", monospace';
      ctx1.fillText(formatTRY(m.netProfit), MARGIN_X + CONTENT_W - 28, ry + 14);
    });
  } else {
    ctx1.fillStyle = '#64748b';
    ctx1.font = '400 18px "DM Sans", sans-serif';
    ctx1.textAlign = 'center';
    ctx1.fillText('Henüz kayıtlı iş makinası bulunmuyor.', PAGE_W / 2, chartY + 115);
  }

  const rows: TableCell[][] = input.machineSummaries.map((m) => [
    {
      text: m.machine.name,
      sub: `${m.machine.plateOrSerial} · ${m.machine.partners.map((p) => `${p.name} %${p.sharePercent}`).join(', ')}`,
      bold: true,
    },
    { text: formatTRY(m.totalIncome), mono: true, color: '#15803d' },
    { text: formatTRY(m.totalExpense), mono: true, color: '#b91c1c' },
    {
      text: `-${formatTRY(m.payableVat + m.provisionalTax)}`,
      mono: true,
      color: '#b45309',
    },
    {
      text: formatTRY(m.netProfit),
      mono: true,
      bold: true,
      color: m.netProfit >= 0 ? '#0f172a' : '#b91c1c',
    },
  ]);

  renderPaginatedTable({
    pages,
    firstPageCtx: ctx1,
    firstPageStartY: chartY + chartH + 46,
    continuationTitle: 'İş Makinaları Kârlılık Dökümü (Devam)',
    continuationSub: `Dönem: ${input.periodLabel}`,
    columns: [
      { label: 'İş Makinası & Ortaklık', x: MARGIN_X + 16 },
      { label: 'Gelir', x: MARGIN_X + 780, align: 'right' },
      { label: 'Gider', x: MARGIN_X + 1000, align: 'right' },
      { label: 'KDV + G.V.', x: MARGIN_X + 1230, align: 'right' },
      { label: 'Net Kâr', x: MARGIN_X + CONTENT_W - 16, align: 'right' },
    ],
    rows,
    emptyText: 'Kayıtlı iş makinası bulunmuyor.',
  });

  if (input.upcomingObligations.length > 0) {
    const [pLast, ctxLast] = createCanvas();
    pages.push(pLast);
    ctxLast.textAlign = 'left';
    ctxLast.fillStyle = '#0f172a';
    ctxLast.font = '700 26px "Plus Jakarta Sans", sans-serif';
    ctxLast.fillText('Yaklaşan 45 Günlük Çek, Senet ve Kredi Vadeleri', MARGIN_X, 98);
    ctxLast.fillStyle = '#64748b';
    ctxLast.font = '400 18px "DM Sans", sans-serif';
    ctxLast.fillText('Gecikmiş ve önümüzdeki 45 gün içinde vadesi dolacak kalemler', MARGIN_X, 128);

    const obRows: TableCell[][] = input.upcomingObligations.map((ob) => [
      { text: formatDateTR(ob.dueDate), mono: true, color: '#475569' },
      { text: ob.title, bold: true },
      { text: ob.subtitle },
      {
        text: `${ob.direction === 'in' ? '+' : '-'}${formatTRY(ob.amount)}`,
        mono: true,
        bold: true,
        color: ob.direction === 'in' ? '#15803d' : '#b91c1c',
      },
    ]);

    renderPaginatedTable({
      pages,
      firstPageCtx: ctxLast,
      firstPageStartY: 184,
      continuationTitle: 'Yaklaşan Vadeler (Devam)',
      continuationSub: '45 Günlük Ödeme ve Tahsilat Takvimi',
      columns: [
        { label: 'Vade Tarihi', x: MARGIN_X + 16 },
        { label: 'Taraf / Kredi', x: MARGIN_X + 180 },
        { label: 'Tür & Detay', x: MARGIN_X + 640 },
        { label: 'Tutar', x: MARGIN_X + CONTENT_W - 16, align: 'right' },
      ],
      rows: obRows,
      emptyText: 'Yaklaşan vade bulunmuyor.',
    });
  }

  finalizeAndSavePdf(
    pages,
    `Kıvanç Makina · Yönetici Sunumu · ${input.periodLabel}`,
    'yonetici-sunumu',
  );
}

// 4. Filo Özeti PDF
export async function generateFleetSummaryPdf(
  machineSummaries: MachineFinancialSummary[],
  provisionalTaxRate: number,
): Promise<void> {
  await waitForFonts();
  const [p1, ctx1] = createCanvas();
  const pages: HTMLCanvasElement[] = [p1];

  const totInc = machineSummaries.reduce((s, m) => s + m.totalIncome, 0);
  const totExp = machineSummaries.reduce((s, m) => s + m.totalExpense, 0);
  const totTax = machineSummaries.reduce(
    (s, m) => s + m.payableVat + m.provisionalTax,
    0,
  );
  const totNet = machineSummaries.reduce((s, m) => s + m.netProfit, 0);

  drawBanner(
    ctx1,
    'KIVANÇ MAKİNA · FİLO KÂRLILIK ÖZETİ',
    'Tüm İş Makinaları Gelir, Gider & Vergi Raporu',
    `Geçici Vergi Oranı: %${provisionalTaxRate}`,
    formatDateTR(todayISO()),
    `${machineSummaries.length} Makina`,
  );

  const kpiEnd = drawKpiRow(ctx1, 260, [
    {
      title: 'Filo Toplam Geliri',
      value: formatTRY(totInc),
      sub: `${machineSummaries.length} iş makinası`,
      color: '#15803d',
    },
    {
      title: 'Filo Toplam Gideri',
      value: formatTRY(totExp),
      sub: 'Operasyon ve bakım giderleri',
      color: '#b91c1c',
    },
    {
      title: 'Ödenecek KDV + G.V.',
      value: `-${formatTRY(totTax)}`,
      sub: `KDV ve %${provisionalTaxRate} Geçici V.`,
      color: '#b45309',
    },
    {
      title: 'Filo Net Kârı',
      value: formatTRY(totNet),
      sub: 'Vergiler düşüldükten sonra',
      color: totNet >= 0 ? '#0f172a' : '#b91c1c',
    },
  ]);

  const rows: TableCell[][] = machineSummaries.map((m) => [
    {
      text: m.machine.name,
      sub: `${m.machine.machineType} · ${m.machine.plateOrSerial}`,
      bold: true,
    },
    {
      text: `${m.machine.partners.length} Ortak`,
      sub: m.machine.partners.map((p) => `${p.name} %${p.sharePercent}`).join(', '),
    },
    { text: formatTRY(m.totalIncome), mono: true, color: '#15803d' },
    { text: formatTRY(m.totalExpense), mono: true, color: '#b91c1c' },
    {
      text: `-${formatTRY(m.payableVat + m.provisionalTax)}`,
      mono: true,
      color: '#b45309',
    },
    {
      text: formatTRY(m.netProfit),
      mono: true,
      bold: true,
      color: m.netProfit >= 0 ? '#0f172a' : '#b91c1c',
    },
  ]);

  renderPaginatedTable({
    pages,
    firstPageCtx: ctx1,
    firstPageStartY: kpiEnd + 44,
    continuationTitle: 'Filo Kârlılık Özeti (Devam)',
    continuationSub: 'Araç Bazlı Mali Performans',
    columns: [
      { label: 'Makina & Plaka', x: MARGIN_X + 16 },
      { label: 'Ortaklık', x: MARGIN_X + 410 },
      { label: 'Gelir', x: MARGIN_X + 820, align: 'right' },
      { label: 'Gider', x: MARGIN_X + 1020, align: 'right' },
      { label: 'KDV + G.V.', x: MARGIN_X + 1235, align: 'right' },
      { label: 'Net Kâr', x: MARGIN_X + CONTENT_W - 16, align: 'right' },
    ],
    rows,
    emptyText: 'Kayıtlı iş makinası bulunmuyor.',
  });

  finalizeAndSavePdf(
    pages,
    'Kıvanç Makina · Filo Kârlılık Özeti',
    'filo-ozeti',
  );
}

// 5. Ortaklık Özeti PDF
export async function generatePartnersSummaryPdf(
  partners: {
    partnerName: string;
    machineCount: number;
    totalIncomeShare: number;
    totalExpenseShare: number;
    totalTaxShare: number;
    totalNetProfitShare: number;
    totalPaid: number;
    totalReceived: number;
    netRemaining: number;
  }[],
  settlements: PartnerSettlement[],
  accountsById: Map<string, Account>,
  machinesById: Map<string, Machine>,
): Promise<void> {
  await waitForFonts();
  const [p1, ctx1] = createCanvas();
  const pages: HTMLCanvasElement[] = [p1];

  const owedToPartners = partners
    .filter((p) => p.netRemaining > 0)
    .reduce((s, p) => s + p.netRemaining, 0);
  const owedFromPartners = partners
    .filter((p) => p.netRemaining < 0)
    .reduce((s, p) => s + Math.abs(p.netRemaining), 0);
  const paidOut = settlements
    .filter((s) => s.direction === 'paid_to_partner')
    .reduce((s, st) => s + st.amount, 0);

  drawBanner(
    ctx1,
    'KIVANÇ MAKİNA · ORTAKLIK HESABI ÖZETİ',
    'Konsolide Ortaklık Hak Ediş ve Ödeme Raporu',
    `${partners.length} Ortak · ${settlements.length} Ödeme/Tahsilat Hareketi`,
    formatDateTR(todayISO()),
    'Tüm Ortaklar',
  );

  const kpiEnd = drawKpiRow(ctx1, 260, [
    {
      title: 'Ortaklara Kalan Hak Ediş',
      value: formatTRY(owedToPartners),
      sub: 'Ödenmemiş net kâr payı',
      color: '#b45309',
    },
    {
      title: 'Ortaklardan Alacak',
      value: formatTRY(owedFromPartners),
      sub: 'Fazla ödeme / masraf payı',
      color: '#15803d',
    },
    {
      title: 'Toplam Ödenen Hak Ediş',
      value: formatTRY(paidOut),
      sub: `${settlements.length} işlem`,
      color: '#0f172a',
    },
  ]);

  const rows: TableCell[][] = partners.map((p) => [
    { text: p.partnerName, sub: `${p.machineCount} Makina Ortağı`, bold: true },
    { text: formatTRY(p.totalIncomeShare), mono: true, color: '#15803d' },
    { text: formatTRY(p.totalExpenseShare), mono: true, color: '#b91c1c' },
    { text: `-${formatTRY(p.totalTaxShare)}`, mono: true, color: '#b45309' },
    { text: formatTRY(p.totalNetProfitShare), mono: true, bold: true },
    {
      text: formatTRY(p.totalPaid - p.totalReceived),
      mono: true,
      color: '#475569',
    },
    {
      text: formatTRY(p.netRemaining),
      mono: true,
      bold: true,
      color:
        p.netRemaining > 0
          ? '#b45309'
          : p.netRemaining < 0
            ? '#15803d'
            : '#64748b',
    },
  ]);

  renderPaginatedTable({
    pages,
    firstPageCtx: ctx1,
    firstPageStartY: kpiEnd + 44,
    continuationTitle: 'Konsolide Ortaklık Özeti (Devam)',
    continuationSub: 'Ortak Bazlı Bakiye Dökümü',
    columns: [
      { label: 'Ortak Adı', x: MARGIN_X + 16 },
      { label: 'Gelir Payı', x: MARGIN_X + 490, align: 'right' },
      { label: 'Gider Payı', x: MARGIN_X + 680, align: 'right' },
      { label: 'Vergi Payı', x: MARGIN_X + 870, align: 'right' },
      { label: 'Net Hak Ediş', x: MARGIN_X + 1070, align: 'right' },
      { label: 'Net Ödenen', x: MARGIN_X + 1265, align: 'right' },
      { label: 'Kalan Bakiye', x: MARGIN_X + CONTENT_W - 16, align: 'right' },
    ],
    rows,
    emptyText: 'Henüz ortaklık tanımlanmadı.',
  });

  if (settlements.length > 0) {
    const [p2, ctx2] = createCanvas();
    pages.push(p2);
    ctx2.textAlign = 'left';
    ctx2.fillStyle = '#0f172a';
    ctx2.font = '700 26px "Plus Jakarta Sans", sans-serif';
    ctx2.fillText('Ortaklık Ödeme ve Tahsilat Geçmişi', MARGIN_X, 98);
    ctx2.fillStyle = '#64748b';
    ctx2.font = '400 18px "DM Sans", sans-serif';
    ctx2.fillText(`Toplam ${settlements.length} kayıt`, MARGIN_X, 128);

    const sRows: TableCell[][] = settlements.map((s) => [
      { text: formatDateTR(s.date), mono: true, color: '#475569' },
      {
        text: s.partnerName,
        sub: machinesById.get(s.machineId)?.name ?? 'Makina',
        bold: true,
      },
      {
        text: accountsById.get(s.accountId)?.name ?? 'Hesap',
        sub: s.description || undefined,
      },
      {
        text:
          s.direction === 'paid_to_partner'
            ? 'Ortağa Ödeme'
            : 'Ortaktan Tahsilat',
      },
      {
        text: `${s.direction === 'paid_to_partner' ? '-' : '+'}${formatTRY(s.amount)}`,
        mono: true,
        bold: true,
        color: s.direction === 'paid_to_partner' ? '#b91c1c' : '#15803d',
      },
    ]);

    renderPaginatedTable({
      pages,
      firstPageCtx: ctx2,
      firstPageStartY: 184,
      continuationTitle: 'Ortaklık Ödemeleri (Devam)',
      continuationSub: 'Ödeme ve Tahsilat Geçmişi',
      columns: [
        { label: 'Tarih', x: MARGIN_X + 16 },
        { label: 'Ortak & Makina', x: MARGIN_X + 165 },
        { label: 'Hesap & Açıklama', x: MARGIN_X + 560 },
        { label: 'Yön', x: MARGIN_X + 990 },
        { label: 'Tutar', x: MARGIN_X + CONTENT_W - 16, align: 'right' },
      ],
      rows: sRows,
      emptyText: 'Ödeme kaydı yok.',
    });
  }

  finalizeAndSavePdf(
    pages,
    'Kıvanç Makina · Konsolide Ortaklık Raporu',
    'ortaklik-ozeti',
  );
}

// 6. Kasa & Banka Hesap Ekstresi PDF
export async function generateAccountStatementPdf(
  account: Account,
  accountTxs: FinanceTransaction[],
  accountsById: Map<string, Account>,
): Promise<void> {
  await waitForFonts();
  const [p1, ctx1] = createCanvas();
  const pages: HTMLCanvasElement[] = [p1];

  const meta =
    account.accountType === 'cash'
      ? 'Nakit Kasa'
      : [account.bankName || 'Banka Hesabı', account.ibanLast4].filter(Boolean).join(' · ');

  drawBanner(
    ctx1,
    'KIVANÇ MAKİNA · KASA & BANKA HESAP EKSTRESİ',
    account.name,
    `${meta} · Açılış Bakiyesi: ${formatTRY(account.openingBalance)}`,
    formatDateTR(todayISO()),
    `${accountTxs.length} Hareket`,
  );

  let totalIn = 0;
  let totalOut = 0;
  for (const tx of accountTxs) {
    const isIncoming =
      tx.txType === 'income' ||
      tx.txType === 'cari_collection' ||
      (tx.txType === 'transfer' && tx.targetAccountId === account.id);
    if (isIncoming) totalIn += tx.grossAmount;
    else totalOut += tx.grossAmount;
  }

  const kpiEnd = drawKpiRow(ctx1, 260, [
    {
      title: 'Güncel Bakiye',
      value: formatTRY(account.currentBalance),
      sub: `Açılış: ${formatTRY(account.openingBalance)}`,
      color: account.currentBalance >= 0 ? '#0f172a' : '#b91c1c',
    },
    {
      title: 'Toplam Giriş (+)',
      value: formatTRY(totalIn),
      sub: 'Tahsilat ve gelen virmanlar',
      color: '#15803d',
    },
    {
      title: 'Toplam Çıkış (-)',
      value: formatTRY(totalOut),
      sub: 'Ödeme ve giden virmanlar',
      color: '#b91c1c',
    },
  ]);

  const rows: TableCell[][] = accountTxs.map((tx) => {
    const isIncoming =
      tx.txType === 'income' ||
      tx.txType === 'cari_collection' ||
      (tx.txType === 'transfer' && tx.targetAccountId === account.id);
    const otherAcc =
      tx.txType === 'transfer'
        ? isIncoming
          ? `Gelen Virman (${accountsById.get(tx.accountId)?.name ?? ''})`
          : `Giden Virman (${accountsById.get(tx.targetAccountId)?.name ?? ''})`
        : tx.counterparty || '—';

    return [
      { text: formatDateTR(tx.date), mono: true, color: '#475569' },
      { text: tx.category, sub: tx.description || undefined, bold: true },
      { text: otherAcc },
      {
        text: tx.isOfficial ? `Faturalı %${tx.vatRate}` : 'Faturasız',
        color: '#475569',
      },
      {
        text: `${isIncoming ? '+' : '-'}${formatTRY(tx.grossAmount)}`,
        mono: true,
        bold: true,
        color: isIncoming ? '#15803d' : '#b91c1c',
      },
    ];
  });

  renderPaginatedTable({
    pages,
    firstPageCtx: ctx1,
    firstPageStartY: kpiEnd + 44,
    continuationTitle: `${account.name} — Hesap Ekstresi (Devam)`,
    continuationSub: meta,
    columns: [
      { label: 'Tarih', x: MARGIN_X + 16 },
      { label: 'Kategori & Açıklama', x: MARGIN_X + 165 },
      { label: 'Karşı Taraf / Virman', x: MARGIN_X + 670 },
      { label: 'Resmiyet', x: MARGIN_X + 1050 },
      { label: 'Tutar', x: MARGIN_X + CONTENT_W - 16, align: 'right' },
    ],
    rows,
    emptyText: 'Bu hesapta henüz hareket bulunmuyor.',
  });

  finalizeAndSavePdf(
    pages,
    `Kıvanç Makina · Hesap Ekstresi · ${account.name}`,
    `hesap-ekstresi-${slugify(account.name) || 'hesap'}`,
  );
}

// 7. Gelir & Gider Defteri Ekstresi PDF
export async function generateTransactionsLedgerPdf(
  txs: FinanceTransaction[],
  accountsById: Map<string, Account>,
  machinesById: Map<string, Machine>,
  filterDescription = 'Tüm Hareketler',
): Promise<void> {
  await waitForFonts();
  const [p1, ctx1] = createCanvas();
  const pages: HTMLCanvasElement[] = [p1];

  let income = 0;
  let expense = 0;
  for (const tx of txs) {
    if (tx.txType === 'income') income += tx.grossAmount;
    else if (tx.txType === 'expense') expense += tx.grossAmount;
  }

  drawBanner(
    ctx1,
    'KIVANÇ MAKİNA · GELİR & GİDER EKSTRESİ',
    'Finansal Hareketler Dökümü',
    `Filtre: ${filterDescription}`,
    formatDateTR(todayISO()),
    `${txs.length} Kayıt`,
  );

  const kpiEnd = drawKpiRow(ctx1, 260, [
    {
      title: 'Listelenen Gelir',
      value: formatTRY(income),
      sub: 'Toplam brüt gelir',
      color: '#15803d',
    },
    {
      title: 'Listelenen Gider',
      value: formatTRY(expense),
      sub: 'Toplam brüt gider',
      color: '#b91c1c',
    },
    {
      title: 'Net Fark',
      value: formatTRY(income - expense),
      sub: `${txs.length} hareket`,
      color: income - expense >= 0 ? '#0f172a' : '#b91c1c',
    },
  ]);

  const rows: TableCell[][] = txs.map((tx) => {
    const m = tx.machineId ? machinesById.get(tx.machineId) : null;
    const accLabel =
      tx.txType === 'transfer'
        ? `${accountsById.get(tx.accountId)?.name ?? '?'} → ${
            accountsById.get(tx.targetAccountId)?.name ?? '?'
          }`
        : tx.settlementMode === 'cari'
          ? 'Cari (Vadeli)'
          : accountsById.get(tx.accountId)?.name ?? 'Hesap';
    const isPlus = tx.txType === 'income' || tx.txType === 'cari_collection';
    const isMinus = tx.txType === 'expense' || tx.txType === 'cari_payment';

    return [
      { text: formatDateTR(tx.date), mono: true, color: '#475569' },
      {
        text: tx.category,
        sub: [tx.counterparty, tx.description].filter(Boolean).join(' · ') || undefined,
        bold: true,
      },
      {
        text: m ? `${m.plateOrSerial} · ${m.name}` : 'Genel İşletme',
        sub: accLabel,
      },
      {
        text:
          tx.txType === 'transfer'
            ? 'Virman'
            : tx.isOfficial
              ? `Faturalı %${tx.vatRate}`
              : 'Faturasız',
        sub: tx.invoiceNo || undefined,
        color: '#475569',
      },
      {
        text: `${isPlus ? '+' : isMinus ? '-' : ''}${formatTRY(tx.grossAmount)}`,
        mono: true,
        bold: true,
        color: isPlus ? '#15803d' : isMinus ? '#b91c1c' : '#334155',
      },
    ];
  });

  renderPaginatedTable({
    pages,
    firstPageCtx: ctx1,
    firstPageStartY: kpiEnd + 44,
    continuationTitle: 'Finansal Hareketler Dökümü (Devam)',
    continuationSub: filterDescription,
    columns: [
      { label: 'Tarih', x: MARGIN_X + 16 },
      { label: 'Kategori & Açıklama', x: MARGIN_X + 145 },
      { label: 'Makina & Hesap', x: MARGIN_X + 640 },
      { label: 'Resmiyet / Fatura', x: MARGIN_X + 1020 },
      { label: 'Tutar', x: MARGIN_X + CONTENT_W - 16, align: 'right' },
    ],
    rows,
    emptyText: 'Seçili filtrelere uygun finansal hareket yok.',
  });

  finalizeAndSavePdf(
    pages,
    `Kıvanç Makina · Gelir & Gider Ekstresi`,
    'gelir-gider-ekstresi',
  );
}

// 8. İşletme Gelir & Gider Raporu PDF
export async function generateBusinessReportPdf(
  biz: BusinessSummary,
  fleetNetProfit: number,
  provisionalTaxRate: number,
): Promise<void> {
  await waitForFonts();
  const [p1, ctx1] = createCanvas();
  const pages: HTMLCanvasElement[] = [p1];

  const consolidatedNet = biz.netResult + fleetNetProfit;

  drawBanner(
    ctx1,
    'KIVANÇ MAKİNA · İŞLETME GELİR & GİDER RAPORU',
    'Genel İşletme (Makina Dışı) Mali Raporu',
    `Ofis, personel, kira, genel yönetim ve şirket konsolide sonucu`,
    formatDateTR(todayISO()),
    `${biz.transactions.length} Hareket`,
  );

  const kpiEnd = drawKpiRow(ctx1, 260, [
    {
      title: 'İşletme Geliri',
      value: formatTRY(biz.totalIncome),
      sub: `Resmi: ${formatTRY(biz.officialIncome)}`,
      color: '#15803d',
    },
    {
      title: 'İşletme Gideri',
      value: formatTRY(biz.totalExpense),
      sub: `Resmi: ${formatTRY(biz.officialExpense)}`,
      color: '#b91c1c',
    },
    {
      title: 'İşletme Net (Vergi Sonrası)',
      value: formatTRY(biz.netResult),
      sub: `KDV+G.V.(%${provisionalTaxRate}): -${formatTRY(biz.payableVat + biz.provisionalTax)}`,
      color: biz.netResult >= 0 ? '#0f172a' : '#b91c1c',
    },
    {
      title: 'Şirket Konsolide Net',
      value: formatTRY(consolidatedNet),
      sub: `Filo (${formatTRY(fleetNetProfit)}) + İşletme`,
      color: consolidatedNet >= 0 ? '#15803d' : '#b91c1c',
    },
  ]);

  // Category Breakdown Presentation Chart
  const topCats = biz.categoryBreakdown.slice(0, 6);
  const chartY = kpiEnd + 28;
  const chartH = topCats.length > 0 ? 105 + topCats.length * 52 : 140;
  drawRoundedRect(ctx1, MARGIN_X, chartY, CONTENT_W, chartH, 16);
  ctx1.fillStyle = '#ffffff';
  ctx1.fill();
  ctx1.strokeStyle = '#e2e8f0';
  ctx1.lineWidth = 2;
  ctx1.stroke();

  ctx1.textAlign = 'left';
  ctx1.fillStyle = '#0f172a';
  ctx1.font = '700 22px "Plus Jakarta Sans", sans-serif';
  ctx1.fillText('Kategori Bazlı İşletme Gelir & Gider Dağılımı', MARGIN_X + 28, chartY + 42);

  if (topCats.length > 0) {
    const maxCat = Math.max(1, ...topCats.map((c) => c.amount));
    const bx = MARGIN_X + 430;
    const bw = CONTENT_W - 650;
    topCats.forEach((c, idx) => {
      const cy = chartY + 92 + idx * 52;
      ctx1.textAlign = 'left';
      ctx1.fillStyle = '#0f172a';
      ctx1.font = '500 17px "DM Sans", sans-serif';
      ctx1.fillText(truncateText(ctx1, `${c.category} (${c.count})`, 380), MARGIN_X + 28, cy + 6);

      drawRoundedRect(ctx1, bx, cy - 8, bw, 16, 6);
      ctx1.fillStyle = '#f1f5f9';
      ctx1.fill();
      const fw = Math.min(bw, Math.max(10, (c.amount / maxCat) * bw));
      drawRoundedRect(ctx1, bx, cy - 8, fw, 16, 6);
      ctx1.fillStyle = c.txType === 'income' ? '#16a34a' : '#dc2626';
      ctx1.fill();

      ctx1.textAlign = 'right';
      ctx1.fillStyle = c.txType === 'income' ? '#15803d' : '#b91c1c';
      ctx1.font = '700 17px "JetBrains Mono", monospace';
      ctx1.fillText(formatTRY(c.amount), MARGIN_X + CONTENT_W - 28, cy + 6);
    });
  } else {
    ctx1.fillStyle = '#64748b';
    ctx1.font = '400 18px "DM Sans", sans-serif';
    ctx1.textAlign = 'center';
    ctx1.fillText('Henüz genel işletme kategorisi hareketi yok.', PAGE_W / 2, chartY + 95);
  }

  const rows: TableCell[][] = biz.transactions.map((tx) => [
    { text: formatDateTR(tx.date), mono: true, color: '#475569' },
    {
      text: tx.txType === 'income' ? 'GELİR' : 'GİDER',
      bold: true,
      color: tx.txType === 'income' ? '#15803d' : '#b91c1c',
    },
    {
      text: tx.category,
      sub: [tx.counterparty, tx.description].filter(Boolean).join(' · ') || undefined,
      bold: true,
    },
    {
      text: tx.isOfficial ? `Faturalı %${tx.vatRate}` : 'Faturasız',
      sub: tx.invoiceNo || undefined,
      color: '#475569',
    },
    {
      text: `${tx.txType === 'income' ? '+' : '-'}${formatTRY(tx.grossAmount)}`,
      mono: true,
      bold: true,
      color: tx.txType === 'income' ? '#15803d' : '#b91c1c',
    },
  ]);

  renderPaginatedTable({
    pages,
    firstPageCtx: ctx1,
    firstPageStartY: chartY + chartH + 42,
    continuationTitle: 'İşletme Gelir & Gider Dökümü (Devam)',
    continuationSub: 'Genel İşletme Hareketleri',
    columns: [
      { label: 'Tarih', x: MARGIN_X + 16 },
      { label: 'Tür', x: MARGIN_X + 165 },
      { label: 'Kategori & Açıklama', x: MARGIN_X + 275 },
      { label: 'Resmiyet', x: MARGIN_X + 1020 },
      { label: 'Tutar', x: MARGIN_X + CONTENT_W - 16, align: 'right' },
    ],
    rows,
    emptyText: 'Henüz makina dışı genel işletme hareketi girilmedi.',
  });

  finalizeAndSavePdf(
    pages,
    'Kıvanç Makina · İşletme Gelir & Gider Raporu',
    'isletme-gelir-gider-raporu',
  );
}

// 9. Personel Listesi PDF
export async function generatePersonnelListPdf(
  summaries: PersonnelFinancialSummary[],
): Promise<void> {
  await waitForFonts();
  const [p1, ctx1] = createCanvas();
  const pages: HTMLCanvasElement[] = [p1];

  const activeCount = summaries.filter((s) => s.personnel.status === 'active').length;
  const monthlyLoad = summaries
    .filter((s) => s.personnel.status === 'active')
    .reduce((sum, s) => sum + s.personnel.monthlySalary, 0);
  const payableTotal = summaries
    .filter((s) => s.remainingBalance > 0)
    .reduce((sum, s) => sum + s.remainingBalance, 0);

  drawBanner(
    ctx1,
    'KIVANÇ MAKİNA · PERSONEL TAKİP LİSTESİ',
    'Personel Kadrosu & Maaş / Avans Durumu',
    `${activeCount} Aktif Personel · Toplam ${summaries.length} Kayıt`,
    formatDateTR(todayISO()),
    'Kadro Özeti',
  );

  const kpiEnd = drawKpiRow(ctx1, 260, [
    {
      title: 'Aylık Net Maaş Yükü',
      value: formatTRY(monthlyLoad),
      sub: `${activeCount} aktif çalışan`,
      color: '#0f172a',
    },
    {
      title: 'Ödenecek Kalan Maaş',
      value: formatTRY(payableTotal),
      sub: 'Tahakkuk - (Ödeme + Avans + Kesinti)',
      color: '#b45309',
    },
    {
      title: 'Toplam Ödenen & Avans',
      value: formatTRY(
        summaries.reduce((s, p) => s + p.totalSalaryPaid + p.totalAdvances, 0),
      ),
      sub: 'Kasa/Bankadan ödenen',
      color: '#15803d',
    },
  ]);

  const rows: TableCell[][] = summaries.map((s) => [
    {
      text: s.personnel.fullName,
      sub: `${s.personnel.roleTitle}${s.personnel.phone ? ` · ${s.personnel.phone}` : ''}`,
      bold: true,
    },
    {
      text: s.assignedMachine
        ? `${s.assignedMachine.plateOrSerial} · ${s.assignedMachine.name}`
        : 'Genel İşletme',
    },
    {
      text: s.personnel.status === 'active' ? 'Aktif' : 'Pasif',
      color: s.personnel.status === 'active' ? '#15803d' : '#64748b',
    },
    { text: formatTRY(s.personnel.monthlySalary), mono: true },
    {
      text: formatTRY(s.totalSalaryPaid + s.totalAdvances),
      mono: true,
      color: '#475569',
    },
    {
      text: formatTRY(s.remainingBalance),
      mono: true,
      bold: true,
      color:
        s.remainingBalance > 0
          ? '#b45309'
          : s.remainingBalance < 0
            ? '#b91c1c'
            : '#15803d',
    },
  ]);

  renderPaginatedTable({
    pages,
    firstPageCtx: ctx1,
    firstPageStartY: kpiEnd + 44,
    continuationTitle: 'Personel Listesi (Devam)',
    continuationSub: 'Maaş ve Avans Bakiyeleri',
    columns: [
      { label: 'Ad Soyad & Görev', x: MARGIN_X + 16 },
      { label: 'Bağlı Makina', x: MARGIN_X + 430 },
      { label: 'Durum', x: MARGIN_X + 760 },
      { label: 'Aylık Maaş', x: MARGIN_X + 1010, align: 'right' },
      { label: 'Ödenen + Avans', x: MARGIN_X + 1235, align: 'right' },
      { label: 'Kalan Bakiye', x: MARGIN_X + CONTENT_W - 16, align: 'right' },
    ],
    rows,
    emptyText: 'Henüz personel kaydı bulunmuyor.',
  });

  finalizeAndSavePdf(
    pages,
    'Kıvanç Makina · Personel Kadrosu & Maaş Özeti',
    'personel-listesi',
  );
}

// 10. Bireysel Personel Ekstresi PDF
const PERSONNEL_KIND_LABELS: Record<PersonnelTxKind, string> = {
  salary_accrual: 'Maaş Tahakkuku',
  bonus: 'Prim / Mesai',
  salary_payment: 'Maaş Ödemesi',
  advance: 'Avans Ödemesi',
  deduction: 'Kesinti / Ceza',
};

export async function generatePersonnelStatementPdf(
  summary: PersonnelFinancialSummary,
  accountsById: Map<string, Account>,
  machinesById: Map<string, Machine>,
): Promise<void> {
  await waitForFonts();
  const [p1, ctx1] = createCanvas();
  const pages: HTMLCanvasElement[] = [p1];

  const meta = [
    summary.personnel.roleTitle,
    summary.assignedMachine
      ? `${summary.assignedMachine.name} (${summary.assignedMachine.plateOrSerial})`
      : 'Genel İşletme',
    summary.personnel.phone ? `Tel: ${summary.personnel.phone}` : '',
    summary.personnel.tcNo ? `TCKN: ${summary.personnel.tcNo}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  drawBanner(
    ctx1,
    'KIVANÇ MAKİNA · PERSONEL HESAP EKSTRESİ',
    summary.personnel.fullName,
    meta,
    formatDateTR(todayISO()),
    `Aylık Maaş: ${formatTRY(summary.personnel.monthlySalary)}`,
  );

  const kpiEnd = drawKpiRow(ctx1, 260, [
    {
      title: 'Toplam Hak Ediş (Maaş+Prim)',
      value: formatTRY(summary.totalAccrued + summary.totalBonus),
      sub: `Maaş: ${formatTRY(summary.totalAccrued)} · Prim: ${formatTRY(summary.totalBonus)}`,
      color: '#0f172a',
    },
    {
      title: 'Ödenen Maaş & Avans',
      value: formatTRY(summary.totalSalaryPaid + summary.totalAdvances),
      sub: `Avans: ${formatTRY(summary.totalAdvances)} · Kesinti: ${formatTRY(summary.totalDeductions)}`,
      color: '#15803d',
    },
    {
      title: 'Kalan Personel Bakiyesi',
      value: formatTRY(summary.remainingBalance),
      sub:
        summary.remainingBalance > 0
          ? 'Personele ödenecek'
          : summary.remainingBalance < 0
            ? 'Personel avans borçlu'
            : 'Bakiye kapalı',
      color:
        summary.remainingBalance > 0
          ? '#b45309'
          : summary.remainingBalance < 0
            ? '#b91c1c'
            : '#15803d',
    },
  ]);

  const rows: TableCell[][] = summary.entries.map((entry) => {
    const accName = entry.tx.accountId
      ? accountsById.get(entry.tx.accountId)?.name ?? 'Kasa/Banka'
      : 'Tahakkuk / Cari';
    const mach = entry.tx.machineId
      ? machinesById.get(entry.tx.machineId)?.plateOrSerial ?? ''
      : '';
    return [
      { text: formatDateTR(entry.tx.date), mono: true, color: '#475569' },
      { text: entry.tx.periodLabel, mono: true },
      {
        text: PERSONNEL_KIND_LABELS[entry.tx.txKind],
        sub: [accName, mach, entry.tx.description].filter(Boolean).join(' · '),
        bold: true,
      },
      {
        text: entry.accruedOrBonus > 0 ? `+${formatTRY(entry.accruedOrBonus)}` : '—',
        mono: true,
        color: entry.accruedOrBonus > 0 ? '#15803d' : '#94a3b8',
      },
      {
        text: entry.paidOrDeducted > 0 ? `-${formatTRY(entry.paidOrDeducted)}` : '—',
        mono: true,
        color: entry.paidOrDeducted > 0 ? '#b91c1c' : '#94a3b8',
      },
      {
        text: formatTRY(entry.runningBalance),
        mono: true,
        bold: true,
        color:
          entry.runningBalance > 0
            ? '#b45309'
            : entry.runningBalance < 0
              ? '#b91c1c'
              : '#0f172a',
      },
    ];
  });

  renderPaginatedTable({
    pages,
    firstPageCtx: ctx1,
    firstPageStartY: kpiEnd + 44,
    continuationTitle: `${summary.personnel.fullName} — Personel Ekstresi (Devam)`,
    continuationSub: meta,
    columns: [
      { label: 'Tarih', x: MARGIN_X + 16 },
      { label: 'Dönem', x: MARGIN_X + 150 },
      { label: 'İşlem & Açıklama', x: MARGIN_X + 275 },
      { label: 'Hak Ediş (+)', x: MARGIN_X + 1020, align: 'right' },
      { label: 'Ödeme/Avans (-)', x: MARGIN_X + 1245, align: 'right' },
      { label: 'Bakiye', x: MARGIN_X + CONTENT_W - 16, align: 'right' },
    ],
    rows,
    emptyText: 'Bu personele ait henüz maaş veya avans hareketi yok.',
  });

  finalizeAndSavePdf(
    pages,
    `Kıvanç Makina · Personel Ekstresi · ${summary.personnel.fullName}`,
    `personel-ekstresi-${slugify(summary.personnel.fullName) || 'personel'}`,
  );
}

// 11. KDV & Geçici Vergi Raporu PDF
export async function generateTaxesReportPdf(input: {
  monthlyVatSummary: {
    monthKey: string;
    officialIncomeNet: number;
    calculatedVat: number;
    deductibleVat: number;
    netVatBalance: number;
    paidVat: number;
  }[];
  quarterlyProvisionalTax: {
    quarterKey: string;
    officialNetIncome: number;
    officialNetExpense: number;
    taxBase: number;
    paidAmount: number;
  }[];
  provisionalRate: number;
}): Promise<void> {
  await waitForFonts();
  const [p1, ctx1] = createCanvas();
  const pages: HTMLCanvasElement[] = [p1];

  const calcVat = input.monthlyVatSummary.reduce((s, r) => s + r.calculatedVat, 0);
  const dedVat = input.monthlyVatSummary.reduce((s, r) => s + r.deductibleVat, 0);
  const paidVat = input.monthlyVatSummary.reduce((s, r) => s + r.paidVat, 0);

  drawBanner(
    ctx1,
    'KIVANÇ MAKİNA · VERGİ MERKEZİ RAPORU',
    'KDV Beyan & Geçici Vergi Raporu',
    `Yalnızca faturalı (resmi) işlemler üzerinden · Geçici Vergi Oranı: %${input.provisionalRate}`,
    formatDateTR(todayISO()),
    `${input.monthlyVatSummary.length} KDV Dönemi`,
  );

  const kpiEnd = drawKpiRow(ctx1, 260, [
    {
      title: 'Toplam Hesaplanan KDV',
      value: formatTRY(calcVat),
      sub: 'Kesilen satış/kira faturaları',
      color: '#b45309',
    },
    {
      title: 'Toplam İndirilecek KDV',
      value: formatTRY(dedVat),
      sub: 'Gider ve alış faturaları',
      color: '#15803d',
    },
    {
      title: 'Ödenen KDV',
      value: formatTRY(paidVat),
      sub: `Net KDV Farkı: ${formatTRY(calcVat - dedVat)}`,
      color: '#0f172a',
    },
  ]);

  const vatRows: TableCell[][] = input.monthlyVatSummary.map((r) => [
    { text: formatMonthLabel(r.monthKey), sub: r.monthKey, bold: true },
    { text: formatTRY(r.officialIncomeNet), mono: true },
    { text: formatTRY(r.calculatedVat), mono: true, color: '#b45309' },
    { text: formatTRY(r.deductibleVat), mono: true, color: '#15803d' },
    {
      text: `${formatTRY(Math.abs(r.netVatBalance))} (${
        r.netVatBalance > 0 ? 'Ödenecek' : 'Devreden'
      })`,
      mono: true,
      bold: true,
      color: r.netVatBalance > 0 ? '#b91c1c' : '#15803d',
    },
    { text: formatTRY(r.paidVat), mono: true },
  ]);

  renderPaginatedTable({
    pages,
    firstPageCtx: ctx1,
    firstPageStartY: kpiEnd + 44,
    continuationTitle: 'Aylık KDV Raporu (Devam)',
    continuationSub: 'Aylık KDV Beyan Özeti',
    columns: [
      { label: 'Dönem', x: MARGIN_X + 16 },
      { label: 'Resmi Gelir Matrahı', x: MARGIN_X + 490, align: 'right' },
      { label: 'Hesaplanan KDV', x: MARGIN_X + 730, align: 'right' },
      { label: 'İndirilecek KDV', x: MARGIN_X + 960, align: 'right' },
      { label: 'KDV Durumu', x: MARGIN_X + 1235, align: 'right' },
      { label: 'Ödenen', x: MARGIN_X + CONTENT_W - 16, align: 'right' },
    ],
    rows: vatRows,
    emptyText: 'Henüz faturalı (KDV’li) işlem bulunmuyor.',
  });

  if (input.quarterlyProvisionalTax.length > 0) {
    const [p2, ctx2] = createCanvas();
    pages.push(p2);
    ctx2.textAlign = 'left';
    ctx2.fillStyle = '#0f172a';
    ctx2.font = '700 26px "Plus Jakarta Sans", sans-serif';
    ctx2.fillText(
      `3 Aylık Geçici Vergi Dönem Hesaplaması (%${input.provisionalRate})`,
      MARGIN_X,
      98,
    );
    ctx2.fillStyle = '#64748b';
    ctx2.font = '400 18px "DM Sans", sans-serif';
    ctx2.fillText('KDV hariç net resmi gelir - gider matrahı', MARGIN_X, 128);

    const qRows: TableCell[][] = input.quarterlyProvisionalTax.map((q) => {
      const est = q.taxBase > 0 ? (q.taxBase * input.provisionalRate) / 100 : 0;
      return [
        { text: formatQuarterTitle(q.quarterKey), bold: true },
        { text: formatTRY(q.officialNetIncome), mono: true, color: '#15803d' },
        { text: formatTRY(q.officialNetExpense), mono: true, color: '#b91c1c' },
        { text: formatTRY(q.taxBase), mono: true, bold: true },
        { text: formatTRY(est), mono: true, bold: true, color: '#b45309' },
        { text: formatTRY(q.paidAmount), mono: true },
      ];
    });

    renderPaginatedTable({
      pages,
      firstPageCtx: ctx2,
      firstPageStartY: 184,
      continuationTitle: 'Geçici Vergi Dönemleri (Devam)',
      continuationSub: `Oran: %${input.provisionalRate}`,
      columns: [
        { label: 'Dönem', x: MARGIN_X + 16 },
        { label: 'Resmi Gelir (Net)', x: MARGIN_X + 510, align: 'right' },
        { label: 'Resmi Gider (Net)', x: MARGIN_X + 750, align: 'right' },
        { label: 'Matrah', x: MARGIN_X + 980, align: 'right' },
        { label: `Vergi (%${input.provisionalRate})`, x: MARGIN_X + 1235, align: 'right' },
        { label: 'Ödenen', x: MARGIN_X + CONTENT_W - 16, align: 'right' },
      ],
      rows: qRows,
      emptyText: 'Geçici vergi dönemi bulunmuyor.',
    });
  }

  finalizeAndSavePdf(
    pages,
    'Kıvanç Makina · KDV & Geçici Vergi Raporu',
    'vergi-raporu',
  );
}

// 12. Çek & Senet Ekstresi PDF
const CHECK_STATUS_LABEL: Record<CheckStatus, string> = {
  portfolio: 'Portföyde',
  collected: 'Tahsil Edildi',
  paid: 'Ödendi',
  endorsed: 'Ciro Edildi',
  bounced: 'Karşılıksız / Gecikmiş',
};

export async function generateChecksReportPdf(
  checks: CheckInstrument[],
  machinesById: Map<string, Machine>,
  filterLabel: string,
): Promise<void> {
  await waitForFonts();
  const [p1, ctx1] = createCanvas();
  const pages: HTMLCanvasElement[] = [p1];

  const rec = checks
    .filter((c) => c.direction === 'receivable' && c.status === 'portfolio')
    .reduce((s, c) => s + c.amount, 0);
  const pay = checks
    .filter((c) => c.direction === 'payable' && c.status === 'portfolio')
    .reduce((s, c) => s + c.amount, 0);

  drawBanner(
    ctx1,
    'KIVANÇ MAKİNA · ÇEK & SENET EKSTRESİ',
    'Çek ve Senet Portföy Raporu',
    `Filtre: ${filterLabel} · Toplam ${checks.length} Evrak`,
    formatDateTR(todayISO()),
    `${checks.length} Evrak`,
  );

  const kpiEnd = drawKpiRow(ctx1, 260, [
    {
      title: 'Portföydeki Alınan Evrak',
      value: formatTRY(rec),
      sub: 'Tahsil edilecek çek/senet',
      color: '#15803d',
    },
    {
      title: 'Ödenecek Verilen Evrak',
      value: formatTRY(pay),
      sub: 'Tedarikçilere verilen evraklar',
      color: '#b91c1c',
    },
    {
      title: 'Net Evrak Dengesi',
      value: formatTRY(rec - pay),
      sub: `${checks.length} listelenen evrak`,
      color: rec - pay >= 0 ? '#0f172a' : '#b91c1c',
    },
  ]);

  const rows: TableCell[][] = checks.map((c) => {
    const m = c.machineId ? machinesById.get(c.machineId) : null;
    return [
      { text: formatDateTR(c.dueDate), mono: true, color: '#475569' },
      {
        text: c.partyName,
        sub: `${c.instrumentType === 'check' ? 'Çek' : 'Senet'} · ${
          c.direction === 'receivable' ? 'Alınan' : 'Verilen'
        }${m ? ` · ${m.plateOrSerial}` : ''}`,
        bold: true,
      },
      {
        text: c.bankName || '—',
        sub: c.serialNumber ? `No: ${c.serialNumber}` : undefined,
      },
      { text: CHECK_STATUS_LABEL[c.status] },
      {
        text: `${c.direction === 'receivable' ? '+' : '-'}${formatTRY(c.amount)}`,
        mono: true,
        bold: true,
        color: c.direction === 'receivable' ? '#15803d' : '#b91c1c',
      },
    ];
  });

  renderPaginatedTable({
    pages,
    firstPageCtx: ctx1,
    firstPageStartY: kpiEnd + 44,
    continuationTitle: 'Çek & Senet Portföyü (Devam)',
    continuationSub: filterLabel,
    columns: [
      { label: 'Vade Tarihi', x: MARGIN_X + 16 },
      { label: 'Keşideci / Firma & Tür', x: MARGIN_X + 165 },
      { label: 'Banka / Seri No', x: MARGIN_X + 680 },
      { label: 'Durum', x: MARGIN_X + 1040 },
      { label: 'Tutar', x: MARGIN_X + CONTENT_W - 16, align: 'right' },
    ],
    rows,
    emptyText: 'Kayıtlı çek veya senet bulunmuyor.',
  });

  finalizeAndSavePdf(
    pages,
    'Kıvanç Makina · Çek & Senet Ekstresi',
    'cek-senet-ekstresi',
  );
}

// 13. Vadeli Krediler & Taksit Raporu PDF
export async function generateLoansReportPdf(
  loans: Loan[],
  installments: LoanInstallment[],
  machinesById: Map<string, Machine>,
): Promise<void> {
  await waitForFonts();
  const [p1, ctx1] = createCanvas();
  const pages: HTMLCanvasElement[] = [p1];

  const remainingTotal = installments
    .filter((i) => i.status === 'pending')
    .reduce((s, i) => s + i.amount, 0);
  const paidTotal = installments
    .filter((i) => i.status === 'paid')
    .reduce((s, i) => s + i.amount, 0);

  drawBanner(
    ctx1,
    'KIVANÇ MAKİNA · VADELİ KREDİLER RAPORU',
    'Kredi Dosyaları ve Taksit Ödeme Planı',
    `${loans.filter((l) => l.status === 'active').length} Aktif Kredi · ${loans.length} Toplam Dosya`,
    formatDateTR(todayISO()),
    `${installments.length} Taksit Satırı`,
  );

  const kpiEnd = drawKpiRow(ctx1, 260, [
    {
      title: 'Kalan Toplam Kredi Borcu',
      value: formatTRY(remainingTotal),
      sub: 'Ödenmemiş tüm taksitler',
      color: '#b91c1c',
    },
    {
      title: 'Ödenen Taksitler Toplamı',
      value: formatTRY(paidTotal),
      sub: `${installments.filter((i) => i.status === 'paid').length} ödenmiş taksit`,
      color: '#15803d',
    },
    {
      title: 'Aktif Kredi Sayısı',
      value: String(loans.filter((l) => l.status === 'active').length),
      sub: `Toplam ${loans.length} dosya`,
      color: '#0f172a',
    },
  ]);

  const loansById = new Map(loans.map((l) => [l.id, l]));
  const loanRows: TableCell[][] = loans.map((l) => {
    const m = l.machineId ? machinesById.get(l.machineId) : null;
    const rem = installments
      .filter((i) => i.loanId === l.id && i.status === 'pending')
      .reduce((s, i) => s + i.amount, 0);
    return [
      { text: l.name, sub: `${l.bankName}${m ? ` · ${m.name}` : ''}`, bold: true },
      { text: `${l.paidCount} / ${l.installmentCount}`, mono: true },
      { text: formatTRY(l.principalAmount), mono: true },
      { text: formatTRY(l.totalRepayment), mono: true },
      {
        text: formatTRY(rem),
        mono: true,
        bold: true,
        color: rem > 0 ? '#b91c1c' : '#15803d',
      },
    ];
  });

  renderPaginatedTable({
    pages,
    firstPageCtx: ctx1,
    firstPageStartY: kpiEnd + 44,
    continuationTitle: 'Kredi Dosyaları (Devam)',
    continuationSub: 'Vadeli Kredi Özeti',
    columns: [
      { label: 'Kredi Konusu & Banka', x: MARGIN_X + 16 },
      { label: 'Ödenen/Toplam', x: MARGIN_X + 640 },
      { label: 'Anapara', x: MARGIN_X + 940, align: 'right' },
      { label: 'Toplam Ödeme', x: MARGIN_X + 1200, align: 'right' },
      { label: 'Kalan Borç', x: MARGIN_X + CONTENT_W - 16, align: 'right' },
    ],
    rows: loanRows,
    emptyText: 'Kayıtlı vadeli kredi bulunmuyor.',
  });

  const pendingInsts = installments
    .filter((i) => i.status === 'pending')
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  if (pendingInsts.length > 0) {
    const [p2, ctx2] = createCanvas();
    pages.push(p2);
    ctx2.textAlign = 'left';
    ctx2.fillStyle = '#0f172a';
    ctx2.font = '700 26px "Plus Jakarta Sans", sans-serif';
    ctx2.fillText('Bekleyen Kredi Taksitleri Takvimi', MARGIN_X, 98);
    ctx2.fillStyle = '#64748b';
    ctx2.font = '400 18px "DM Sans", sans-serif';
    ctx2.fillText(`Toplam ${pendingInsts.length} bekleyen taksit`, MARGIN_X, 128);

    const instRows: TableCell[][] = pendingInsts.map((i) => {
      const loan = loansById.get(i.loanId);
      return [
        { text: formatDateTR(i.dueDate), mono: true, color: '#475569' },
        { text: loan?.name ?? 'Kredi', sub: loan?.bankName ?? '', bold: true },
        {
          text: `${i.installmentNo} / ${loan?.installmentCount ?? '-'}`,
          mono: true,
        },
        {
          text: formatTRY(i.amount),
          mono: true,
          bold: true,
          color: '#b91c1c',
        },
      ];
    });

    renderPaginatedTable({
      pages,
      firstPageCtx: ctx2,
      firstPageStartY: 184,
      continuationTitle: 'Bekleyen Taksitler (Devam)',
      continuationSub: 'Vade Sıralı Ödeme Takvimi',
      columns: [
        { label: 'Vade Tarihi', x: MARGIN_X + 16 },
        { label: 'Kredi & Banka', x: MARGIN_X + 190 },
        { label: 'Taksit No', x: MARGIN_X + 900 },
        { label: 'Tutar', x: MARGIN_X + CONTENT_W - 16, align: 'right' },
      ],
      rows: instRows,
      emptyText: 'Bekleyen taksit yok.',
    });
  }

  finalizeAndSavePdf(
    pages,
    'Kıvanç Makina · Vadeli Krediler & Taksit Planı',
    'vadeli-krediler-raporu',
  );
}

// 14. Banka Excel Ekstresi Önizleme PDF
export async function generateBankPreviewPdf(
  accountName: string,
  rowsData: {
    date: string;
    description: string;
    signedAmount: number;
    actionLabel: string;
  }[],
): Promise<void> {
  await waitForFonts();
  const [p1, ctx1] = createCanvas();
  const pages: HTMLCanvasElement[] = [p1];

  const totIn = rowsData
    .filter((r) => r.signedAmount > 0)
    .reduce((s, r) => s + r.signedAmount, 0);
  const totOut = rowsData
    .filter((r) => r.signedAmount < 0)
    .reduce((s, r) => s + Math.abs(r.signedAmount), 0);

  drawBanner(
    ctx1,
    'KIVANÇ MAKİNA · BANKA EKSTRESİ ÖNİZLEME',
    accountName || 'Banka Hesabı',
    `Excel dosyası eşleştirme ve aktarım özeti`,
    formatDateTR(todayISO()),
    `${rowsData.length} Satır`,
  );

  const kpiEnd = drawKpiRow(ctx1, 260, [
    {
      title: 'Toplam Giriş (+)',
      value: formatTRY(totIn),
      sub: 'Gelen havale / EFT',
      color: '#15803d',
    },
    {
      title: 'Toplam Çıkış (-)',
      value: formatTRY(totOut),
      sub: 'Giden ödeme / taksit',
      color: '#b91c1c',
    },
    {
      title: 'Net Fark',
      value: formatTRY(totIn - totOut),
      sub: `${rowsData.length} satır`,
      color: totIn - totOut >= 0 ? '#0f172a' : '#b91c1c',
    },
  ]);

  const rows: TableCell[][] = rowsData.map((r) => [
    { text: formatDateTR(r.date), mono: true, color: '#475569' },
    { text: r.description, bold: true },
    { text: r.actionLabel, color: '#475569' },
    {
      text: `${r.signedAmount >= 0 ? '+' : '-'}${formatTRY(Math.abs(r.signedAmount))}`,
      mono: true,
      bold: true,
      color: r.signedAmount >= 0 ? '#15803d' : '#b91c1c',
    },
  ]);

  renderPaginatedTable({
    pages,
    firstPageCtx: ctx1,
    firstPageStartY: kpiEnd + 44,
    continuationTitle: `${accountName} — Banka Ekstresi (Devam)`,
    continuationSub: 'Excel Satır Dökümü',
    columns: [
      { label: 'Tarih', x: MARGIN_X + 16 },
      { label: 'Banka Açıklaması', x: MARGIN_X + 165 },
      { label: 'Eşleştirme Türü', x: MARGIN_X + 860 },
      { label: 'Tutar', x: MARGIN_X + CONTENT_W - 16, align: 'right' },
    ],
    rows,
    emptyText: 'Yüklü banka ekstresi satırı yok.',
  });

  finalizeAndSavePdf(
    pages,
    `Kıvanç Makina · Banka Ekstresi · ${accountName}`,
    `banka-ekstresi-${slugify(accountName) || 'banka'}`,
  );
}
