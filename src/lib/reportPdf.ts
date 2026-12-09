import { jsPDF } from 'jspdf';
import { formatMonthLabel, formatNumber, todayISO } from './format';

export interface ReportPdfDocument {
  title: string;
  subtitle: string;
  filename: string;
  orientation: 'portrait' | 'landscape';
  pageDataUrls: string[];
  pdfBlob: Blob;
}

type CellAlign = 'left' | 'right';

interface PdfColDef {
  key: string;
  label: string;
  subLabel?: string;
  align: CellAlign;
  width: number;
  isTotalCol?: boolean;
}

interface PdfCellValue {
  text: string;
  sub?: string;
  color?: string;
  mono?: boolean;
  bold?: boolean;
}

type PdfRowKind =
  | 'section'
  | 'sub_header'
  | 'detail'
  | 'subtotal'
  | 'grand_total';

interface PdfMatrixRow {
  kind: PdfRowKind;
  indent?: number;
  cells: Record<string, PdfCellValue>;
}

const PORTRAIT_W = 1654;
const PORTRAIT_H = 2339;
const LANDSCAPE_W = 2339;
const LANDSCAPE_H = 1654;
const MARGIN_X = 76;

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function formatDateTRFull(iso: string): string {
  if (!iso || iso.length < 10) return iso || '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  if (!y || !m || !d) return iso;
  return `${d}.${m}.${y}`;
}

function formatBalanceBA(balance: number): {
  text: string;
  color: string;
  darkColor: string;
} {
  if (balance > 0.005) {
    return {
      text: `${formatNumber(balance)} B`,
      color: '#047857',
      darkColor: '#6ee7b7',
    };
  }
  if (balance < -0.005) {
    return {
      text: `${formatNumber(Math.abs(balance))} A`,
      color: '#be123c',
      darkColor: '#fda4af',
    };
  }
  return {
    text: '0,00',
    color: '#64748b',
    darkColor: '#94a3b8',
  };
}

function formatSignedAmount(val: number): {
  text: string;
  color: string;
  darkColor: string;
} {
  if (val > 0.005) {
    return {
      text: formatNumber(val),
      color: '#047857',
      darkColor: '#6ee7b7',
    };
  }
  if (val < -0.005) {
    return {
      text: `-${formatNumber(Math.abs(val))}`,
      color: '#be123c',
      darkColor: '#fda4af',
    };
  }
  return {
    text: '0,00',
    color: '#64748b',
    darkColor: '#94a3b8',
  };
}

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('PDF oluşturma için canvas bağlamı başlatılamadı.');
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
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

async function buildPaginatedMatrixPdf(opts: {
  title: string;
  subtitle: string;
  filename: string;
  orientation: 'portrait' | 'landscape';
  frozenColumns: PdfColDef[];
  dynamicColumns: PdfColDef[];
  trailingColumns: PdfColDef[];
  rows: PdfMatrixRow[];
  rightSummaryText?: string;
}): Promise<ReportPdfDocument> {
  await waitForFonts();

  const pageW = opts.orientation === 'landscape' ? LANDSCAPE_W : PORTRAIT_W;
  const pageH = opts.orientation === 'landscape' ? LANDSCAPE_H : PORTRAIT_H;
  const contentW = pageW - MARGIN_X * 2;

  const frozenWidth = opts.frozenColumns.reduce((s, c) => s + c.width, 0);
  const trailingWidth = opts.trailingColumns.reduce((s, c) => s + c.width, 0);
  const availDynWidth = Math.max(260, contentW - frozenWidth - trailingWidth);

  // Chunk dynamic columns if there are many so columns stay crisp & readable
  const dynSlices: PdfColDef[][] = [];
  if (opts.dynamicColumns.length === 0) {
    dynSlices.push([]);
  } else {
    let currentSlice: PdfColDef[] = [];
    let usedW = 0;
    for (const col of opts.dynamicColumns) {
      const colW = Math.max(110, col.width);
      if (currentSlice.length > 0 && usedW + colW > availDynWidth) {
        dynSlices.push(currentSlice);
        currentSlice = [col];
        usedW = colW;
      } else {
        currentSlice.push(col);
        usedW += colW;
      }
    }
    if (currentSlice.length > 0) dynSlices.push(currentSlice);
  }

  const allPages: HTMLCanvasElement[] = [];

  for (let sliceIdx = 0; sliceIdx < dynSlices.length; sliceIdx++) {
    const rawDyn = dynSlices[sliceIdx];
    // Expand dynamic columns proportionally to fill remaining space cleanly
    const rawDynSum = rawDyn.reduce((s, c) => s + c.width, 0);
    const scaledDyn: PdfColDef[] =
      rawDyn.length > 0 && rawDynSum > 0
        ? rawDyn.map((c) => ({
            ...c,
            width: Math.floor((c.width / rawDynSum) * availDynWidth),
          }))
        : [];
    // Adjust rounding remainder on first frozen col or last trailing col
    const activeColumns: PdfColDef[] = [
      ...opts.frozenColumns,
      ...scaledDyn,
      ...opts.trailingColumns,
    ];
    const totalW = activeColumns.reduce((s, c) => s + c.width, 0);
    if (totalW !== contentW && activeColumns.length > 0) {
      activeColumns[0] = {
        ...activeColumns[0],
        width: activeColumns[0].width + (contentW - totalW),
      };
    }

    // Compute x positions
    const colPositions: { def: PdfColDef; xLeft: number; xRight: number }[] = [];
    let cursorX = MARGIN_X;
    for (const col of activeColumns) {
      colPositions.push({
        def: col,
        xLeft: cursorX,
        xRight: cursorX + col.width,
      });
      cursorX += col.width;
    }

    const sliceLabel =
      dynSlices.length > 1
        ? ` · Sütun Bölümü ${sliceIdx + 1}/${dynSlices.length}`
        : '';

    const startPageForSlice = () => {
      const [canvas, ctx] = createCanvas(pageW, pageH);
      allPages.push(canvas);
      return { canvas, ctx };
    };

    const drawBanner = (ctx: CanvasRenderingContext2D, isContinuation: boolean) => {
      if (!isContinuation) {
        const bannerH = 148;
        drawRoundedRect(ctx, MARGIN_X, 54, contentW, bannerH, 14);
        ctx.fillStyle = '#0f172a';
        ctx.fill();
        ctx.fillStyle = '#d97706';
        ctx.fillRect(MARGIN_X, 54 + bannerH - 7, contentW, 7);

        ctx.textAlign = 'left';
        ctx.fillStyle = '#fbbf24';
        ctx.font = '600 16px "DM Sans", sans-serif';
        ctx.fillText(
          `KIVANÇ MAKİNA · FİNANSAL RAPOR${sliceLabel}`,
          MARGIN_X + 28,
          90,
        );

        ctx.fillStyle = '#ffffff';
        ctx.font = '700 30px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(
          truncateText(ctx, opts.title, contentW - 380),
          MARGIN_X + 28,
          132,
        );

        ctx.fillStyle = '#cbd5e1';
        ctx.font = '400 16px "DM Sans", sans-serif';
        ctx.fillText(
          truncateText(ctx, opts.subtitle, contentW - 380),
          MARGIN_X + 28,
          168,
        );

        ctx.textAlign = 'right';
        ctx.fillStyle = '#94a3b8';
        ctx.font = '400 15px "DM Sans", sans-serif';
        ctx.fillText('Düzenleme Tarihi', pageW - MARGIN_X - 28, 92);
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 20px "DM Sans", sans-serif';
        ctx.fillText(formatDateTRFull(todayISO()), pageW - MARGIN_X - 28, 124);
        if (opts.rightSummaryText) {
          ctx.fillStyle = '#cbd5e1';
          ctx.font = '400 15px "DM Sans", sans-serif';
          ctx.fillText(
            truncateText(ctx, opts.rightSummaryText, 320),
            pageW - MARGIN_X - 28,
            162,
          );
        }
        return 226;
      }

      // Continuation page header
      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f172a';
      ctx.font = '700 23px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(
        truncateText(ctx, `${opts.title} (Devam)${sliceLabel}`, contentW - 220),
        MARGIN_X,
        82,
      );
      ctx.fillStyle = '#64748b';
      ctx.font = '400 15px "DM Sans", sans-serif';
      ctx.fillText(
        truncateText(ctx, opts.subtitle, contentW - 220),
        MARGIN_X,
        108,
      );

      ctx.textAlign = 'right';
      ctx.fillStyle = '#64748b';
      ctx.font = '500 15px "DM Sans", sans-serif';
      ctx.fillText(formatDateTRFull(todayISO()), pageW - MARGIN_X, 82);

      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(MARGIN_X, 124);
      ctx.lineTo(pageW - MARGIN_X, 124);
      ctx.stroke();

      return 144;
    };

    const drawTableHeader = (ctx: CanvasRenderingContext2D, topY: number) => {
      const hasSub = activeColumns.some((c) => Boolean(c.subLabel));
      const hdrH = hasSub ? 54 : 42;
      ctx.fillStyle = '#0f172a';
      drawRoundedRect(ctx, MARGIN_X, topY, contentW, hdrH, 8);
      ctx.fill();

      colPositions.forEach(({ def, xLeft, xRight }) => {
        if (def.isTotalCol) {
          ctx.fillStyle = '#020617';
          ctx.fillRect(xLeft, topY, def.width, hdrH);
        }
        ctx.textAlign = def.align;
        ctx.fillStyle = '#ffffff';
        ctx.font = '600 13.5px "DM Sans", sans-serif';
        const tx = def.align === 'right' ? xRight - 10 : xLeft + 12;
        const maxW = def.width - 20;
        const labelY = def.subLabel ? topY + 23 : topY + 26;
        ctx.fillText(truncateText(ctx, def.label, maxW), tx, labelY);

        if (def.subLabel) {
          ctx.fillStyle = '#94a3b8';
          ctx.font = '500 11.5px "JetBrains Mono", monospace';
          ctx.fillText(truncateText(ctx, def.subLabel, maxW), tx, topY + 42);
        }
      });

      return topY + hdrH + 4;
    };

    let { ctx } = startPageForSlice();
    let y = drawBanner(ctx, false);
    y = drawTableHeader(ctx, y);

    const bottomLimit = pageH - 96;
    let zebraIdx = 0;

    for (const row of opts.rows) {
      const hasAnySub = Object.values(row.cells).some((c) => Boolean(c.sub));
      const rowH =
        row.kind === 'grand_total'
          ? 48
          : row.kind === 'section'
            ? 42
            : hasAnySub
              ? 46
              : 38;

      if (y + rowH > bottomLimit) {
        ({ ctx } = startPageForSlice());
        y = drawBanner(ctx, true);
        y = drawTableHeader(ctx, y);
        zebraIdx = 0;
      }

      // Row background
      if (row.kind === 'grand_total') {
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(MARGIN_X, y, contentW, rowH);
      } else if (row.kind === 'section') {
        ctx.fillStyle = '#f1f5f9';
        ctx.fillRect(MARGIN_X, y, contentW, rowH);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(MARGIN_X, y, contentW, 1.5);
      } else if (row.kind === 'sub_header') {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(MARGIN_X, y, contentW, rowH);
      } else if (row.kind === 'subtotal') {
        ctx.fillStyle = '#fef3c7';
        ctx.fillRect(MARGIN_X, y, contentW, rowH);
      } else {
        if (zebraIdx % 2 === 1) {
          ctx.fillStyle = '#f8fafc';
          ctx.fillRect(MARGIN_X, y, contentW, rowH);
        }
        zebraIdx += 1;
      }

      // Bottom border
      if (row.kind !== 'grand_total') {
        ctx.strokeStyle =
          row.kind === 'subtotal' || row.kind === 'section'
            ? '#cbd5e1'
            : '#e2e8f0';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(MARGIN_X, y + rowH);
        ctx.lineTo(pageW - MARGIN_X, y + rowH);
        ctx.stroke();
      }

      // Render cells
      colPositions.forEach(({ def, xLeft, xRight }, cIdx) => {
        const cell = row.cells[def.key];

        if (def.isTotalCol) {
          if (row.kind === 'grand_total') {
            ctx.fillStyle = '#020617';
            ctx.fillRect(xLeft, y, def.width, rowH - 1);
          } else if (row.kind === 'subtotal') {
            ctx.fillStyle = '#fde68a';
            ctx.fillRect(xLeft, y, def.width, rowH - 1);
          } else if (row.kind === 'detail') {
            ctx.fillStyle = '#f1f5f9';
            ctx.fillRect(xLeft, y, def.width, rowH - 1);
          }
        }

        if (!cell || !cell.text) return;

        const indentPad = cIdx === 0 && row.indent ? row.indent : 0;
        const tx =
          def.align === 'right' ? xRight - 10 : xLeft + 12 + indentPad;
        const maxW = Math.max(30, def.width - 20 - indentPad);

        const defaultColor =
          row.kind === 'grand_total' ? '#ffffff' : '#0f172a';
        const isBold =
          cell.bold ??
          (row.kind === 'grand_total' ||
            row.kind === 'subtotal' ||
            row.kind === 'section');

        const fontSize =
          row.kind === 'grand_total' || row.kind === 'section'
            ? 14
            : 13;
        const fontFamily = cell.mono
          ? '"JetBrains Mono", monospace'
          : '"DM Sans", sans-serif';

        ctx.textAlign = def.align;
        ctx.fillStyle = cell.color ?? defaultColor;
        ctx.font = `${isBold ? '700' : '500'} ${fontSize}px ${fontFamily}`;

        const mainY = cell.sub ? y + 19 : y + Math.round(rowH * 0.63);
        ctx.fillText(truncateText(ctx, cell.text, maxW), tx, mainY);

        if (cell.sub) {
          ctx.fillStyle =
            row.kind === 'grand_total' ? '#94a3b8' : '#64748b';
          ctx.font = '400 11.5px "JetBrains Mono", monospace';
          ctx.fillText(truncateText(ctx, cell.sub, maxW), tx, y + 36);
        }
      });

      y += rowH;
    }
  }

  // Draw footers with exact global page numbers
  allPages.forEach((canvas, idx) => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const fy = pageH - 46;
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(MARGIN_X, fy - 20);
    ctx.lineTo(pageW - MARGIN_X, fy - 20);
    ctx.stroke();

    ctx.fillStyle = '#64748b';
    ctx.font = '400 15px "DM Sans", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(
      truncateText(ctx, `${opts.title} · ${opts.subtitle}`, contentW - 220),
      MARGIN_X,
      fy + 4,
    );

    ctx.textAlign = 'right';
    ctx.font = '500 15px "JetBrains Mono", monospace';
    ctx.fillText(
      `Sayfa ${idx + 1} / ${allPages.length}`,
      pageW - MARGIN_X,
      fy + 4,
    );
  });

  const pdf = new jsPDF({
    orientation: opts.orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pdfW = opts.orientation === 'landscape' ? 297 : 210;
  const pdfH = opts.orientation === 'landscape' ? 210 : 297;
  const pageDataUrls: string[] = [];

  allPages.forEach((canvas, idx) => {
    if (idx > 0) pdf.addPage();
    const imgData = canvas.toDataURL('image/png');
    pageDataUrls.push(imgData);
    pdf.addImage(imgData, 'PNG', 0, 0, pdfW, pdfH, undefined, 'FAST');
  });

  return {
    title: opts.title,
    subtitle: opts.subtitle,
    filename: opts.filename,
    orientation: opts.orientation,
    pageDataUrls,
    pdfBlob: pdf.output('blob'),
  };
}

// ---------------------------------------------------------------------------
// 1. Cari Bakiye Raporu (Portrait A4)
// ---------------------------------------------------------------------------
export async function buildCariBakiyePdf(params: {
  sections: {
    apType: string;
    debit: number;
    credit: number;
    balance: number;
    accountCount: number;
    shortGroups: {
      shortCode: string;
      debit: number;
      credit: number;
      balance: number;
      accounts: {
        code: string;
        name: string;
        debit: number;
        credit: number;
        balance: number;
      }[];
    }[];
  }[];
  totals: {
    debit: number;
    credit: number;
    balance: number;
    totalAccountCount: number;
  };
  dateFrom: string;
  dateTo: string;
  activityLabel: string;
}): Promise<ReportPdfDocument> {
  const { sections, totals, dateFrom, dateTo, activityLabel } = params;
  const dateText =
    dateFrom || dateTo
      ? `Tarih: ${dateFrom ? formatDateTRFull(dateFrom) : 'Başlangıç'} - ${
          dateTo ? formatDateTRFull(dateTo) : 'Bugün'
        }`
      : 'Tüm Tarihler';

  const frozenColumns: PdfColDef[] = [
    { key: 'name', label: 'A/P · KISA KOD · HESAP ADI', align: 'left', width: 730 },
  ];
  const trailingColumns: PdfColDef[] = [
    { key: 'debit', label: 'BORÇ', align: 'right', width: 230 },
    { key: 'credit', label: 'ALACAK', align: 'right', width: 230 },
    {
      key: 'balance',
      label: 'BAKİYE (B/A)',
      align: 'right',
      width: 312,
      isTotalCol: true,
    },
  ];

  const rows: PdfMatrixRow[] = [];

  for (const sec of sections) {
    const secBal = formatBalanceBA(sec.balance);
    rows.push({
      kind: 'section',
      cells: {
        name: {
          text: `${sec.apType} (${sec.accountCount} hesap)`,
          bold: true,
        },
        debit: { text: formatNumber(sec.debit), mono: true, color: '#047857' },
        credit: { text: formatNumber(sec.credit), mono: true, color: '#be123c' },
        balance: { text: secBal.text, mono: true, color: secBal.color, bold: true },
      },
    });

    for (const grp of sec.shortGroups) {
      const grpBal = formatBalanceBA(grp.balance);
      rows.push({
        kind: 'subtotal',
        indent: 18,
        cells: {
          name: {
            text: `${grp.shortCode} · Kısa Kod Toplamı (${grp.accounts.length} hesap)`,
            bold: true,
          },
          debit: { text: formatNumber(grp.debit), mono: true, color: '#047857' },
          credit: { text: formatNumber(grp.credit), mono: true, color: '#be123c' },
          balance: { text: grpBal.text, mono: true, color: grpBal.color, bold: true },
        },
      });

      for (const acc of grp.accounts) {
        const accBal = formatBalanceBA(acc.balance);
        rows.push({
          kind: 'detail',
          indent: 38,
          cells: {
            name: { text: acc.name },
            debit: {
              text: acc.debit > 0 ? formatNumber(acc.debit) : '—',
              mono: true,
              color: acc.debit > 0 ? '#047857' : '#94a3b8',
            },
            credit: {
              text: acc.credit > 0 ? formatNumber(acc.credit) : '—',
              mono: true,
              color: acc.credit > 0 ? '#be123c' : '#94a3b8',
            },
            balance: {
              text: accBal.text,
              mono: true,
              color: accBal.color,
              bold: true,
            },
          },
        });
      }
    }
  }

  const grandBal = formatBalanceBA(totals.balance);
  rows.push({
    kind: 'grand_total',
    cells: {
      name: {
        text: `GENEL TOPLAM (${totals.totalAccountCount} Hesap)`,
        bold: true,
      },
      debit: {
        text: formatNumber(totals.debit),
        mono: true,
        color: '#6ee7b7',
        bold: true,
      },
      credit: {
        text: formatNumber(totals.credit),
        mono: true,
        color: '#fda4af',
        bold: true,
      },
      balance: {
        text: grandBal.text,
        mono: true,
        color: grandBal.darkColor,
        bold: true,
      },
    },
  });

  return buildPaginatedMatrixPdf({
    title: 'Cari Bakiye Raporu',
    subtitle: `${dateText} · ${activityLabel}`,
    filename: `cari-bakiye-raporu-${todayISO()}.pdf`,
    orientation: 'portrait',
    frozenColumns,
    dynamicColumns: [],
    trailingColumns,
    rows,
    rightSummaryText: `${totals.totalAccountCount} Hesap`,
  });
}

// ---------------------------------------------------------------------------
// 2 & 3. Gelir Gider Raporu KDV'li / KDV'siz (Landscape A4)
// ---------------------------------------------------------------------------
export async function buildGelirGiderSummaryPdf(params: {
  mode: 'kdvli' | 'kdvsiz';
  periods: string[];
  groups: {
    cins1: string;
    machines: {
      machineName: string;
      cins2: string;
      incomeByPeriod: Record<string, number>;
      expenseByPeriod: Record<string, number>;
      netByPeriod: Record<string, number>;
      totalIncome: number;
      totalExpense: number;
      totalNet: number;
    }[];
    incomeByPeriod: Record<string, number>;
    expenseByPeriod: Record<string, number>;
    netByPeriod: Record<string, number>;
    totalIncome: number;
    totalExpense: number;
    totalNet: number;
  }[];
  grandTotals: {
    incomeByPeriod: Record<string, number>;
    expenseByPeriod: Record<string, number>;
    netByPeriod: Record<string, number>;
    totalIncome: number;
    totalExpense: number;
    totalNet: number;
  };
  totalMachineCount: number;
  periodFrom: string;
  periodTo: string;
}): Promise<ReportPdfDocument> {
  const {
    mode,
    periods,
    groups,
    grandTotals,
    totalMachineCount,
    periodFrom,
    periodTo,
  } = params;
  const isKdvsiz = mode === 'kdvsiz';
  const periodLabel =
    periodFrom || periodTo
      ? `Dönem: ${periodFrom || 'Başlangıç'} - ${periodTo || 'Son'}`
      : 'Tüm Dönemler';

  const frozenColumns: PdfColDef[] = [
    { key: 'machine', label: 'CİNS 1 · İŞ MAKİNASI', align: 'left', width: 360 },
    { key: 'kind', label: 'TÜR', align: 'left', width: 135 },
  ];
  const dynamicColumns: PdfColDef[] = periods.map((p) => ({
    key: p,
    label: formatMonthLabel(p),
    subLabel: p,
    align: 'right',
    width: 155,
  }));
  const trailingColumns: PdfColDef[] = [
    {
      key: 'total',
      label: isKdvsiz ? "MATRAH (KDV'SİZ)" : "TOPLAM (KDV'Lİ)",
      align: 'right',
      width: 195,
      isTotalCol: true,
    },
  ];

  const rows: PdfMatrixRow[] = [];

  const makePeriodCells = (
    byPeriod: Record<string, number>,
    total: number,
    style: 'income' | 'expense' | 'net' | 'grand_income' | 'grand_expense' | 'grand_net',
  ): Record<string, PdfCellValue> => {
    const rec: Record<string, PdfCellValue> = {};
    const isGrand = style.startsWith('grand_');
    for (const p of periods) {
      const val = round2(byPeriod[p] ?? 0);
      if (style === 'income' || style === 'grand_income') {
        rec[p] = {
          text: val !== 0 ? formatNumber(val) : '—',
          mono: true,
          color: val !== 0 ? (isGrand ? '#6ee7b7' : '#047857') : '#94a3b8',
        };
      } else if (style === 'expense' || style === 'grand_expense') {
        rec[p] = {
          text: val !== 0 ? formatNumber(val) : '—',
          mono: true,
          color: val !== 0 ? (isGrand ? '#fda4af' : '#be123c') : '#94a3b8',
        };
      } else {
        const s = formatSignedAmount(val);
        rec[p] = {
          text: s.text,
          mono: true,
          color: isGrand ? s.darkColor : s.color,
          bold: true,
        };
      }
    }

    if (style === 'income' || style === 'grand_income') {
      rec.total = {
        text: formatNumber(total),
        mono: true,
        color: isGrand ? '#6ee7b7' : '#065f46',
        bold: true,
      };
    } else if (style === 'expense' || style === 'grand_expense') {
      rec.total = {
        text: formatNumber(total),
        mono: true,
        color: isGrand ? '#fda4af' : '#9f1239',
        bold: true,
      };
    } else {
      const s = formatSignedAmount(total);
      rec.total = {
        text: s.text,
        mono: true,
        color: isGrand ? s.darkColor : s.color,
        bold: true,
      };
    }
    return rec;
  };

  for (const grp of groups) {
    rows.push({
      kind: 'section',
      cells: {
        machine: { text: `${grp.cins1} (${grp.machines.length} makina)`, bold: true },
      },
    });

    for (const m of grp.machines) {
      rows.push({
        kind: 'detail',
        indent: 18,
        cells: {
          machine: { text: m.machineName, sub: m.cins2 || undefined, bold: true },
          kind: { text: 'Gelir', color: '#047857', bold: true },
          ...makePeriodCells(m.incomeByPeriod, m.totalIncome, 'income'),
        },
      });
      rows.push({
        kind: 'detail',
        indent: 18,
        cells: {
          machine: { text: '' },
          kind: { text: 'Gider', color: '#be123c', bold: true },
          ...makePeriodCells(m.expenseByPeriod, m.totalExpense, 'expense'),
        },
      });
      rows.push({
        kind: 'subtotal',
        indent: 18,
        cells: {
          machine: { text: `${m.machineName} Ara Toplam`, bold: true },
          kind: { text: 'Ara Toplam', color: '#0f172a', bold: true },
          ...makePeriodCells(m.netByPeriod, m.totalNet, 'net'),
        },
      });
    }

    rows.push({
      kind: 'subtotal',
      indent: 8,
      cells: {
        machine: { text: `${grp.cins1} Grup Toplamı`, bold: true },
        kind: { text: 'Grup Gelir', color: '#047857', bold: true },
        ...makePeriodCells(grp.incomeByPeriod, grp.totalIncome, 'income'),
      },
    });
    rows.push({
      kind: 'subtotal',
      indent: 8,
      cells: {
        machine: { text: '' },
        kind: { text: 'Grup Gider', color: '#be123c', bold: true },
        ...makePeriodCells(grp.expenseByPeriod, grp.totalExpense, 'expense'),
      },
    });
    rows.push({
      kind: 'subtotal',
      indent: 8,
      cells: {
        machine: { text: '' },
        kind: { text: 'Grup Net', color: '#0f172a', bold: true },
        ...makePeriodCells(grp.netByPeriod, grp.totalNet, 'net'),
      },
    });
  }

  rows.push({
    kind: 'grand_total',
    cells: {
      machine: { text: 'GENEL TOPLAM', bold: true },
      kind: { text: 'Toplam Gelir', color: '#6ee7b7', bold: true },
      ...makePeriodCells(
        grandTotals.incomeByPeriod,
        grandTotals.totalIncome,
        'grand_income',
      ),
    },
  });
  rows.push({
    kind: 'grand_total',
    cells: {
      machine: { text: `${groups.length} Cins 1 · ${totalMachineCount} Makina` },
      kind: { text: 'Toplam Gider', color: '#fda4af', bold: true },
      ...makePeriodCells(
        grandTotals.expenseByPeriod,
        grandTotals.totalExpense,
        'grand_expense',
      ),
    },
  });
  rows.push({
    kind: 'grand_total',
    cells: {
      machine: { text: '' },
      kind: { text: 'Genel Net', color: '#fcd34d', bold: true },
      ...makePeriodCells(
        grandTotals.netByPeriod,
        grandTotals.totalNet,
        'grand_net',
      ),
    },
  });

  return buildPaginatedMatrixPdf({
    title: isKdvsiz
      ? "Gelir Gider Raporu KDV'siz"
      : "Gelir Gider Raporu KDV'li",
    subtitle: `${periodLabel} · ${
      isKdvsiz ? 'KDV hariç (matrah) tutarlar' : 'KDV dahil tutarlar'
    }`,
    filename: isKdvsiz
      ? `gelir-gider-kdvsiz-${todayISO()}.pdf`
      : `gelir-gider-kdvli-${todayISO()}.pdf`,
    orientation: 'landscape',
    frozenColumns,
    dynamicColumns,
    trailingColumns,
    rows,
    rightSummaryText: `${groups.length} Grup · ${totalMachineCount} Makina`,
  });
}

// ---------------------------------------------------------------------------
// 4 & 5 & 6. Gelir Gider Raporu Detay KDV'li / KDV'siz / KDV (Landscape A4)
// ---------------------------------------------------------------------------
export async function buildGelirGiderDetayPdf(params: {
  mode: 'kdvli' | 'kdvsiz' | 'kdv';
  periods: string[];
  groups: {
    cins1: string;
    machines: {
      machineName: string;
      cins2: string;
      accounts: {
        kind: 'income' | 'expense';
        accountCode: string;
        accountName: string;
        amountByPeriod: Record<string, number>;
        total: number;
      }[];
      incomeByPeriod: Record<string, number>;
      expenseByPeriod: Record<string, number>;
      netByPeriod: Record<string, number>;
      totalIncome: number;
      totalExpense: number;
      totalNet: number;
    }[];
    incomeByPeriod: Record<string, number>;
    expenseByPeriod: Record<string, number>;
    netByPeriod: Record<string, number>;
    totalIncome: number;
    totalExpense: number;
    totalNet: number;
  }[];
  grandTotals: {
    incomeByPeriod: Record<string, number>;
    expenseByPeriod: Record<string, number>;
    netByPeriod: Record<string, number>;
    totalIncome: number;
    totalExpense: number;
    totalNet: number;
  };
  totalMachineCount: number;
  totalAccountLineCount: number;
  periodFrom: string;
  periodTo: string;
}): Promise<ReportPdfDocument> {
  const {
    mode,
    periods,
    groups,
    grandTotals,
    totalMachineCount,
    totalAccountLineCount,
    periodFrom,
    periodTo,
  } = params;
  const isKdvsiz = mode === 'kdvsiz';
  const isKdvOnly = mode === 'kdv';
  const periodLabel =
    periodFrom || periodTo
      ? `Dönem: ${periodFrom || 'Başlangıç'} - ${periodTo || 'Son'}`
      : 'Tüm Dönemler';

  const frozenColumns: PdfColDef[] = [
    {
      key: 'label',
      label: 'CİNS 1 · MAKİNA · HESAP ADI',
      align: 'left',
      width: 390,
    },
    { key: 'kind', label: 'TÜR', align: 'left', width: 135 },
  ];
  const dynamicColumns: PdfColDef[] = periods.map((p) => ({
    key: p,
    label: formatMonthLabel(p),
    subLabel: p,
    align: 'right',
    width: 150,
  }));
  const trailingColumns: PdfColDef[] = [
    {
      key: 'total',
      label: isKdvsiz
        ? "MATRAH (KDV'SİZ)"
        : isKdvOnly
          ? 'TOPLAM (KDV)'
          : "TOPLAM (KDV'Lİ)",
      align: 'right',
      width: 190,
      isTotalCol: true,
    },
  ];

  const rows: PdfMatrixRow[] = [];

  const makePeriodCells = (
    byPeriod: Record<string, number>,
    total: number,
    style: 'income' | 'expense' | 'net' | 'grand_income' | 'grand_expense' | 'grand_net',
  ): Record<string, PdfCellValue> => {
    const rec: Record<string, PdfCellValue> = {};
    const isGrand = style.startsWith('grand_');
    for (const p of periods) {
      const val = round2(byPeriod[p] ?? 0);
      if (style === 'income' || style === 'grand_income') {
        rec[p] = {
          text: val !== 0 ? formatNumber(val) : '—',
          mono: true,
          color: val !== 0 ? (isGrand ? '#6ee7b7' : '#047857') : '#94a3b8',
        };
      } else if (style === 'expense' || style === 'grand_expense') {
        rec[p] = {
          text: val !== 0 ? formatNumber(val) : '—',
          mono: true,
          color: val !== 0 ? (isGrand ? '#fda4af' : '#be123c') : '#94a3b8',
        };
      } else {
        const s = formatSignedAmount(val);
        rec[p] = {
          text: s.text,
          mono: true,
          color: isGrand ? s.darkColor : s.color,
          bold: true,
        };
      }
    }
    if (style === 'income' || style === 'grand_income') {
      rec.total = {
        text: formatNumber(total),
        mono: true,
        color: isGrand ? '#6ee7b7' : '#065f46',
        bold: true,
      };
    } else if (style === 'expense' || style === 'grand_expense') {
      rec.total = {
        text: formatNumber(total),
        mono: true,
        color: isGrand ? '#fda4af' : '#9f1239',
        bold: true,
      };
    } else {
      const s = formatSignedAmount(total);
      rec.total = {
        text: s.text,
        mono: true,
        color: isGrand ? s.darkColor : s.color,
        bold: true,
      };
    }
    return rec;
  };

  for (const grp of groups) {
    rows.push({
      kind: 'section',
      cells: {
        label: { text: `${grp.cins1} (${grp.machines.length} makina)`, bold: true },
      },
    });

    for (const m of grp.machines) {
      rows.push({
        kind: 'sub_header',
        indent: 14,
        cells: {
          label: {
            text: `${m.machineName}${m.cins2 ? ` · ${m.cins2}` : ''} (${m.accounts.length} hesap)`,
            bold: true,
          },
        },
      });

      for (const acc of m.accounts) {
        rows.push({
          kind: 'detail',
          indent: 30,
          cells: {
            label: { text: acc.accountName, sub: acc.accountCode },
            kind: {
              text: acc.kind === 'income' ? 'Gelir' : 'Gider',
              color: acc.kind === 'income' ? '#047857' : '#be123c',
              bold: true,
            },
            ...makePeriodCells(
              acc.amountByPeriod,
              acc.total,
              acc.kind === 'income' ? 'income' : 'expense',
            ),
          },
        });
      }

      rows.push({
        kind: 'subtotal',
        indent: 18,
        cells: {
          label: { text: `${m.machineName} Toplamı`, bold: true },
          kind: { text: 'Makina Gelir', color: '#047857', bold: true },
          ...makePeriodCells(m.incomeByPeriod, m.totalIncome, 'income'),
        },
      });
      rows.push({
        kind: 'subtotal',
        indent: 18,
        cells: {
          label: { text: '' },
          kind: { text: 'Makina Gider', color: '#be123c', bold: true },
          ...makePeriodCells(m.expenseByPeriod, m.totalExpense, 'expense'),
        },
      });
      rows.push({
        kind: 'subtotal',
        indent: 18,
        cells: {
          label: { text: '' },
          kind: { text: 'Makina Net', color: '#0f172a', bold: true },
          ...makePeriodCells(m.netByPeriod, m.totalNet, 'net'),
        },
      });
    }

    rows.push({
      kind: 'subtotal',
      indent: 8,
      cells: {
        label: { text: `${grp.cins1} Grup Toplamı`, bold: true },
        kind: { text: 'Grup Gelir', color: '#047857', bold: true },
        ...makePeriodCells(grp.incomeByPeriod, grp.totalIncome, 'income'),
      },
    });
    rows.push({
      kind: 'subtotal',
      indent: 8,
      cells: {
        label: { text: '' },
        kind: { text: 'Grup Gider', color: '#be123c', bold: true },
        ...makePeriodCells(grp.expenseByPeriod, grp.totalExpense, 'expense'),
      },
    });
    rows.push({
      kind: 'subtotal',
      indent: 8,
      cells: {
        label: { text: '' },
        kind: { text: 'Grup Net', color: '#0f172a', bold: true },
        ...makePeriodCells(grp.netByPeriod, grp.totalNet, 'net'),
      },
    });
  }

  rows.push({
    kind: 'grand_total',
    cells: {
      label: { text: 'GENEL TOPLAM', bold: true },
      kind: { text: 'Toplam Gelir', color: '#6ee7b7', bold: true },
      ...makePeriodCells(
        grandTotals.incomeByPeriod,
        grandTotals.totalIncome,
        'grand_income',
      ),
    },
  });
  rows.push({
    kind: 'grand_total',
    cells: {
      label: {
        text: `${groups.length} Cins 1 · ${totalMachineCount} Makina · ${totalAccountLineCount} Hesap`,
      },
      kind: { text: 'Toplam Gider', color: '#fda4af', bold: true },
      ...makePeriodCells(
        grandTotals.expenseByPeriod,
        grandTotals.totalExpense,
        'grand_expense',
      ),
    },
  });
  rows.push({
    kind: 'grand_total',
    cells: {
      label: { text: '' },
      kind: { text: 'Genel Net', color: '#fcd34d', bold: true },
      ...makePeriodCells(
        grandTotals.netByPeriod,
        grandTotals.totalNet,
        'grand_net',
      ),
    },
  });

  return buildPaginatedMatrixPdf({
    title: isKdvsiz
      ? "Gelir Gider Raporu Detay KDV'siz"
      : isKdvOnly
        ? 'Gelir Gider Raporu Detay KDV'
        : "Gelir Gider Raporu Detay KDV'li",
    subtitle: `${periodLabel} · ${
      isKdvsiz
        ? 'KDV hariç (matrah) hesap detayı'
        : isKdvOnly
          ? 'Hareketlerdeki KDV tutarları hesap detayı'
          : 'KDV dahil hesap detayı'
    }`,
    filename: isKdvsiz
      ? `gelir-gider-detay-kdvsiz-${todayISO()}.pdf`
      : isKdvOnly
        ? `gelir-gider-detay-kdv-${todayISO()}.pdf`
        : `gelir-gider-detay-kdvli-${todayISO()}.pdf`,
    orientation: 'landscape',
    frozenColumns,
    dynamicColumns,
    trailingColumns,
    rows,
    rightSummaryText: `${totalMachineCount} Makina · ${totalAccountLineCount} Satır`,
  });
}

// ---------------------------------------------------------------------------
// 6. Vadeli BA Raporu (Landscape A4)
// ---------------------------------------------------------------------------
export async function buildVadeliBaPdf(params: {
  shortCodeColumns: string[];
  periods: {
    periodKey: string;
    periodLabel: string;
    dates: {
      dateKey: string;
      dateLabel: string;
      accounts: {
        accountCode: string;
        accountName: string;
        byShortCode: Record<string, number>;
        total: number;
      }[];
    }[];
    byShortCode: Record<string, number>;
    total: number;
    accountCount: number;
  }[];
  grandTotals: {
    byShortCode: Record<string, number>;
    total: number;
  };
  totalDateCount: number;
  totalAccountRowCount: number;
  dateFrom: string;
  dateTo: string;
}): Promise<ReportPdfDocument> {
  const {
    shortCodeColumns,
    periods,
    grandTotals,
    totalDateCount,
    totalAccountRowCount,
    dateFrom,
    dateTo,
  } = params;
  const dateLabel =
    dateFrom || dateTo
      ? `Vade: ${dateFrom ? formatDateTRFull(dateFrom) : 'Başlangıç'} - ${
          dateTo ? formatDateTRFull(dateTo) : 'Son'
        }`
      : 'Tüm Vadeler';

  const frozenColumns: PdfColDef[] = [
    {
      key: 'label',
      label: 'VADE DÖNEMİ · VADE TARİHİ · HESAP ADI',
      align: 'left',
      width: 440,
    },
  ];
  const dynamicColumns: PdfColDef[] = shortCodeColumns.map((sc) => ({
    key: sc,
    label: sc,
    align: 'right',
    width: 165,
  }));
  const trailingColumns: PdfColDef[] = [
    {
      key: 'total',
      label: 'TOPLAM (B/A)',
      align: 'right',
      width: 195,
      isTotalCol: true,
    },
  ];

  const rows: PdfMatrixRow[] = [];

  const buildShortCells = (
    byShort: Record<string, number>,
    total: number,
    isGrand: boolean,
  ): Record<string, PdfCellValue> => {
    const rec: Record<string, PdfCellValue> = {};
    for (const sc of shortCodeColumns) {
      const val = byShort[sc] ?? 0;
      if (Math.abs(val) < 0.005) {
        rec[sc] = { text: '—', mono: true, color: '#94a3b8' };
      } else {
        const b = formatBalanceBA(val);
        rec[sc] = {
          text: b.text,
          mono: true,
          color: isGrand ? b.darkColor : b.color,
          bold: isGrand,
        };
      }
    }
    const tb = formatBalanceBA(total);
    rec.total = {
      text: tb.text,
      mono: true,
      color: isGrand ? tb.darkColor : tb.color,
      bold: true,
    };
    return rec;
  };

  for (const p of periods) {
    const pText =
      p.periodKey === '__NO_DUE_DATE__'
        ? 'Vadesiz'
        : `${p.periodKey} · ${p.periodLabel}`;
    rows.push({
      kind: 'subtotal',
      cells: {
        label: {
          text: pText,
          sub: `${p.dates.length} vade tarihi · ${p.accountCount} hesap`,
          bold: true,
        },
        ...buildShortCells(p.byShortCode, p.total, false),
      },
    });

    for (const d of p.dates) {
      rows.push({
        kind: 'sub_header',
        indent: 16,
        cells: {
          label: {
            text: `${d.dateLabel} (${d.accounts.length} hesap)`,
            bold: true,
          },
        },
      });

      for (const acc of d.accounts) {
        rows.push({
          kind: 'detail',
          indent: 34,
          cells: {
            label: { text: acc.accountName, sub: acc.accountCode },
            ...buildShortCells(acc.byShortCode, acc.total, false),
          },
        });
      }
    }
  }

  rows.push({
    kind: 'grand_total',
    cells: {
      label: {
        text: 'GENEL TOPLAM (GRUP 05)',
        sub: `${periods.length} Dönem · ${totalDateCount} Tarih · ${totalAccountRowCount} Hesap`,
        bold: true,
      },
      ...buildShortCells(grandTotals.byShortCode, grandTotals.total, true),
    },
  });

  return buildPaginatedMatrixPdf({
    title: 'Vadeli BA Raporu',
    subtitle: `Grup Kodu 05 · ${dateLabel}`,
    filename: `vadeli-ba-raporu-${todayISO()}.pdf`,
    orientation: 'landscape',
    frozenColumns,
    dynamicColumns,
    trailingColumns,
    rows,
    rightSummaryText: `${periods.length} Dönem · ${totalAccountRowCount} Hesap`,
  });
}

// ---------------------------------------------------------------------------
// 7. Nakit Akışı Raporu (Landscape A4)
// ---------------------------------------------------------------------------
export async function buildNakitAkisiPdf(params: {
  periods: string[];
  rows: {
    accountCode: string;
    accountName: string;
    shortCode: string;
    byPeriod: Record<string, number>;
    total: number;
  }[];
  grandTotals: {
    byPeriod: Record<string, number>;
    total: number;
  };
  dateFrom: string;
  dateTo: string;
}): Promise<ReportPdfDocument> {
  const { periods, rows: accRows, grandTotals, dateFrom, dateTo } = params;
  const dateLabel =
    dateFrom || dateTo
      ? `Vade: ${dateFrom ? formatDateTRFull(dateFrom) : 'Başlangıç'} - ${
          dateTo ? formatDateTRFull(dateTo) : 'Son'
        }`
      : 'Tüm Vadeler';

  const frozenColumns: PdfColDef[] = [
    { key: 'account', label: 'HESAP ADI', align: 'left', width: 420 },
  ];
  const dynamicColumns: PdfColDef[] = periods.map((pk) => ({
    key: pk,
    label: pk === '__NO_DUE_DATE__' ? 'Vadesiz' : formatMonthLabel(pk),
    subLabel: pk === '__NO_DUE_DATE__' ? undefined : pk,
    align: 'right',
    width: 160,
  }));
  const trailingColumns: PdfColDef[] = [
    {
      key: 'total',
      label: 'TOPLAM (B/A)',
      align: 'right',
      width: 195,
      isTotalCol: true,
    },
  ];

  const makePeriodCells = (
    byPeriod: Record<string, number>,
    total: number,
    isGrand: boolean,
  ): Record<string, PdfCellValue> => {
    const rec: Record<string, PdfCellValue> = {};
    for (const pk of periods) {
      const val = byPeriod[pk] ?? 0;
      if (Math.abs(val) < 0.005) {
        rec[pk] = { text: '—', mono: true, color: '#94a3b8' };
      } else {
        const b = formatBalanceBA(val);
        rec[pk] = {
          text: b.text,
          mono: true,
          color: isGrand ? b.darkColor : b.color,
          bold: isGrand,
        };
      }
    }
    const tb = formatBalanceBA(total);
    rec.total = {
      text: tb.text,
      mono: true,
      color: isGrand ? tb.darkColor : tb.color,
      bold: true,
    };
    return rec;
  };

  const matrixRows: PdfMatrixRow[] = accRows.map((acc) => ({
    kind: 'detail',
    cells: {
      account: {
        text: acc.accountName,
        sub: `${acc.accountCode} · ${acc.shortCode}`,
        bold: true,
      },
      ...makePeriodCells(acc.byPeriod, acc.total, false),
    },
  }));

  matrixRows.push({
    kind: 'grand_total',
    cells: {
      account: {
        text: 'GENEL TOPLAM (GRUP 05)',
        sub: `${accRows.length} Hesap · ${periods.length} Vade Dönemi`,
        bold: true,
      },
      ...makePeriodCells(grandTotals.byPeriod, grandTotals.total, true),
    },
  });

  return buildPaginatedMatrixPdf({
    title: 'Nakit Akışı Raporu',
    subtitle: `Grup Kodu 05 · ${dateLabel}`,
    filename: `nakit-akisi-raporu-${todayISO()}.pdf`,
    orientation: 'landscape',
    frozenColumns,
    dynamicColumns,
    trailingColumns,
    rows: matrixRows,
    rightSummaryText: `${accRows.length} Hesap · ${periods.length} Dönem`,
  });
}

// ---------------------------------------------------------------------------
// 8 & 9. Kontrol -> Fatura Kesilmeyenler / Tutarı Bilgisi Olmayanlar (Landscape A4)
// ---------------------------------------------------------------------------
interface KontrolEntryPdfParams {
  rows: {
    entryIdLabel: string;
    date: string;
    accountCode: string;
    accountName: string;
    ba: string;
    description: string;
    machine: string;
    baseAmount: number;
    vatAmount: number;
    totalAmount: number;
  }[];
  totals: {
    baseAmount: number;
    vatAmount: number;
    totalAmount: number;
  };
  accountLabel: string;
  dateFrom: string;
  dateTo: string;
}

async function buildKontrolEntriesPdf(
  params: KontrolEntryPdfParams & {
    title: string;
    subtitleRule: string;
    filenamePrefix: string;
  },
): Promise<ReportPdfDocument> {
  const {
    rows: items,
    totals,
    accountLabel,
    dateFrom,
    dateTo,
    title,
    subtitleRule,
    filenamePrefix,
  } = params;
  const dateLabel =
    dateFrom || dateTo
      ? `Tarih: ${dateFrom ? formatDateTRFull(dateFrom) : 'Başlangıç'} - ${
          dateTo ? formatDateTRFull(dateTo) : 'Son'
        }`
      : 'Tüm Tarihler';

  // Total landscape contentW = 2339 - 152 = 2187
  const frozenColumns: PdfColDef[] = [
    { key: 'entryId', label: 'ID KODU', align: 'left', width: 115 },
    { key: 'date', label: 'TARİH', align: 'left', width: 130 },
    { key: 'accountCode', label: 'HESAP KODU', align: 'left', width: 170 },
    { key: 'accountName', label: 'HESAP ADI', align: 'left', width: 320 },
    { key: 'ba', label: 'B/A', align: 'left', width: 95 },
    { key: 'description', label: 'AÇIKLAMA', align: 'left', width: 430 },
    { key: 'machine', label: 'MAKİNA', align: 'left', width: 280 },
  ];
  const trailingColumns: PdfColDef[] = [
    { key: 'base', label: 'MATRAH', align: 'right', width: 210 },
    { key: 'vat', label: 'KDV', align: 'right', width: 200 },
    {
      key: 'total',
      label: 'TOPLAM',
      align: 'right',
      width: 237,
      isTotalCol: true,
    },
  ];

  const matrixRows: PdfMatrixRow[] = items.map((r) => ({
    kind: 'detail',
    cells: {
      entryId: { text: r.entryIdLabel, mono: true, bold: true },
      date: { text: formatDateTRFull(r.date), mono: true },
      accountCode: { text: r.accountCode, mono: true, bold: true },
      accountName: { text: r.accountName },
      ba: {
        text: r.ba,
        bold: true,
        color: r.ba === 'Borç' ? '#047857' : '#be123c',
      },
      description: { text: r.description || '—', color: '#334155' },
      machine: { text: r.machine || '—', color: '#475569' },
      base: { text: formatNumber(r.baseAmount), mono: true },
      vat: {
        text: formatNumber(r.vatAmount),
        mono: true,
        color: '#b45309',
        bold: true,
      },
      total: {
        text: formatNumber(r.totalAmount),
        mono: true,
        bold: true,
      },
    },
  }));

  matrixRows.push({
    kind: 'grand_total',
    cells: {
      entryId: { text: 'TOPLAM', bold: true },
      accountName: { text: `${items.length} Kayıt`, color: '#cbd5e1' },
      base: {
        text: formatNumber(totals.baseAmount),
        mono: true,
        color: '#ffffff',
        bold: true,
      },
      vat: {
        text: formatNumber(totals.vatAmount),
        mono: true,
        color: '#fcd34d',
        bold: true,
      },
      total: {
        text: formatNumber(totals.totalAmount),
        mono: true,
        color: '#6ee7b7',
        bold: true,
      },
    },
  });

  return buildPaginatedMatrixPdf({
    title,
    subtitle: `${accountLabel} · ${dateLabel} · ${subtitleRule}`,
    filename: `${filenamePrefix}-${todayISO()}.pdf`,
    orientation: 'landscape',
    frozenColumns,
    dynamicColumns: [],
    trailingColumns,
    rows: matrixRows,
    rightSummaryText: `${items.length} Hareket`,
  });
}

export async function buildFaturaKesilmeyenlerPdf(
  params: KontrolEntryPdfParams,
): Promise<ReportPdfDocument> {
  return buildKontrolEntriesPdf({
    ...params,
    title: 'Kontrol · Fatura Kesilmeyenler',
    subtitleRule: 'KDV tutarı olup belge numarası olmayanlar',
    filenamePrefix: 'fatura-kesilmeyenler',
  });
}

export async function buildTutariBilgisiOlmayanlarPdf(
  params: KontrolEntryPdfParams,
): Promise<ReportPdfDocument> {
  return buildKontrolEntriesPdf({
    ...params,
    title: 'Kontrol · Tutarı Bilgisi Olmayanlar',
    subtitleRule: 'Toplam tutarı 1,00 olan hareketler',
    filenamePrefix: 'tutari-bilgisi-olmayanlar',
  });
}

export async function buildYinelemeKontrolPdf(
  params: KontrolEntryPdfParams,
): Promise<ReportPdfDocument> {
  return buildKontrolEntriesPdf({
    ...params,
    title: 'Kontrol · Yineleme Kontrol',
    subtitleRule:
      'Aynı evrakta hesap kodu, açıklama ve toplam tutarı aynı olan hareketler',
    filenamePrefix: 'yineleme-kontrol',
  });
}

// ---------------------------------------------------------------------------
// 10. Ortak Makina Raporu (Portrait A4 — Hisse oranı %100 olmayan makinalar)
// ---------------------------------------------------------------------------
export async function buildOrtakMakinaPdf(params: {
  groups: {
    cins1: string;
    machines: {
      machineName: string;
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
    }[];
    incomeBase: number;
    incomeVat: number;
    incomeTotal: number;
    expenseBase: number;
    expenseVat: number;
    expenseTotal: number;
    netBase: number;
    netVat: number;
    netTotal: number;
  }[];
  grandTotals: {
    incomeBase: number;
    incomeVat: number;
    incomeTotal: number;
    expenseBase: number;
    expenseVat: number;
    expenseTotal: number;
    netBase: number;
    netVat: number;
    netTotal: number;
  };
  totalMachineCount: number;
  periodFrom: string;
  periodTo: string;
}): Promise<ReportPdfDocument> {
  const { groups, grandTotals, totalMachineCount, periodFrom, periodTo } = params;
  const periodLabel =
    periodFrom || periodTo
      ? `Dönem: ${periodFrom ? formatMonthLabel(periodFrom) : 'Başlangıç'} - ${
          periodTo ? formatMonthLabel(periodTo) : 'Son'
        }`
      : 'Tüm Dönemler';

  // Portrait A4 contentW = 1502
  const frozenColumns: PdfColDef[] = [
    { key: 'machine', label: 'CİNS 1 · MAKİNA', align: 'left', width: 472 },
    { key: 'share', label: 'HİSSE', align: 'right', width: 110 },
    { key: 'kind', label: 'TÜR', align: 'left', width: 170 },
  ];
  const trailingColumns: PdfColDef[] = [
    { key: 'matrah', label: 'MATRAH', align: 'right', width: 250 },
    { key: 'kdv', label: 'KDV', align: 'right', width: 230 },
    {
      key: 'toplam',
      label: 'TOPLAM',
      align: 'right',
      width: 270,
      isTotalCol: true,
    },
  ];

  const makeAmountCells = (
    base: number,
    vat: number,
    total: number,
    style:
      | 'income'
      | 'expense'
      | 'net'
      | 'grand_income'
      | 'grand_expense'
      | 'grand_net',
  ): Record<string, PdfCellValue> => {
    const isGrand = style.startsWith('grand_');
    if (style === 'income' || style === 'grand_income') {
      const c = isGrand ? '#6ee7b7' : '#047857';
      return {
        matrah: {
          text: base !== 0 ? formatNumber(base) : '0,00',
          mono: true,
          color: base !== 0 ? c : '#94a3b8',
        },
        kdv: {
          text: vat !== 0 ? formatNumber(vat) : '0,00',
          mono: true,
          color: vat !== 0 ? c : '#94a3b8',
        },
        toplam: {
          text: formatNumber(total),
          mono: true,
          color: isGrand ? '#6ee7b7' : '#065f46',
          bold: true,
        },
      };
    }
    if (style === 'expense' || style === 'grand_expense') {
      const c = isGrand ? '#fda4af' : '#be123c';
      return {
        matrah: {
          text: base !== 0 ? formatNumber(base) : '0,00',
          mono: true,
          color: base !== 0 ? c : '#94a3b8',
        },
        kdv: {
          text: vat !== 0 ? formatNumber(vat) : '0,00',
          mono: true,
          color: vat !== 0 ? c : '#94a3b8',
        },
        toplam: {
          text: formatNumber(total),
          mono: true,
          color: isGrand ? '#fda4af' : '#9f1239',
          bold: true,
        },
      };
    }
    const sb = formatSignedAmount(base);
    const sv = formatSignedAmount(vat);
    const st = formatSignedAmount(total);
    return {
      matrah: {
        text: sb.text,
        mono: true,
        color: isGrand ? sb.darkColor : sb.color,
        bold: true,
      },
      kdv: {
        text: sv.text,
        mono: true,
        color: isGrand ? sv.darkColor : sv.color,
        bold: true,
      },
      toplam: {
        text: st.text,
        mono: true,
        color: isGrand ? st.darkColor : st.color,
        bold: true,
      },
    };
  };

  const rows: PdfMatrixRow[] = [];

  for (const grp of groups) {
    rows.push({
      kind: 'section',
      cells: {
        machine: { text: `${grp.cins1} (${grp.machines.length} makina)`, bold: true },
      },
    });

    for (const m of grp.machines) {
      const subParts = [m.cins2, m.partnerNote].filter(Boolean).join(' · ');
      rows.push({
        kind: 'detail',
        indent: 14,
        cells: {
          machine: {
            text: m.machineName,
            sub: subParts || undefined,
            bold: true,
          },
          share: { text: `%${m.shareRate}`, mono: true, bold: true, color: '#b45309' },
          kind: { text: 'Gelir', color: '#047857', bold: true },
          ...makeAmountCells(m.incomeBase, m.incomeVat, m.incomeTotal, 'income'),
        },
      });
      rows.push({
        kind: 'detail',
        indent: 14,
        cells: {
          machine: { text: '' },
          share: { text: '' },
          kind: { text: 'Gider', color: '#be123c', bold: true },
          ...makeAmountCells(m.expenseBase, m.expenseVat, m.expenseTotal, 'expense'),
        },
      });
      rows.push({
        kind: 'subtotal',
        indent: 14,
        cells: {
          machine: { text: '' },
          share: { text: '' },
          kind: { text: 'Ara Toplam', color: '#0f172a', bold: true },
          ...makeAmountCells(m.netBase, m.netVat, m.netTotal, 'net'),
        },
      });
    }

    rows.push({
      kind: 'subtotal',
      indent: 8,
      cells: {
        machine: { text: `${grp.cins1} Grup Toplamı`, bold: true },
        share: { text: `${grp.machines.length} mak.` },
        kind: { text: 'Grup Gelir', color: '#047857', bold: true },
        ...makeAmountCells(grp.incomeBase, grp.incomeVat, grp.incomeTotal, 'income'),
      },
    });
    rows.push({
      kind: 'subtotal',
      indent: 8,
      cells: {
        machine: { text: '' },
        share: { text: '' },
        kind: { text: 'Grup Gider', color: '#be123c', bold: true },
        ...makeAmountCells(grp.expenseBase, grp.expenseVat, grp.expenseTotal, 'expense'),
      },
    });
    rows.push({
      kind: 'subtotal',
      indent: 8,
      cells: {
        machine: { text: '' },
        share: { text: '' },
        kind: { text: 'Grup Ara Toplam', color: '#0f172a', bold: true },
        ...makeAmountCells(grp.netBase, grp.netVat, grp.netTotal, 'net'),
      },
    });
  }

  rows.push({
    kind: 'grand_total',
    cells: {
      machine: { text: 'GENEL TOPLAM', bold: true },
      share: { text: `${totalMachineCount} mak.`, color: '#cbd5e1' },
      kind: { text: 'Toplam Gelir', color: '#6ee7b7', bold: true },
      ...makeAmountCells(
        grandTotals.incomeBase,
        grandTotals.incomeVat,
        grandTotals.incomeTotal,
        'grand_income',
      ),
    },
  });
  rows.push({
    kind: 'grand_total',
    cells: {
      machine: { text: `${groups.length} Cins 1 · Hisse %100 Hariç` },
      share: { text: '' },
      kind: { text: 'Toplam Gider', color: '#fda4af', bold: true },
      ...makeAmountCells(
        grandTotals.expenseBase,
        grandTotals.expenseVat,
        grandTotals.expenseTotal,
        'grand_expense',
      ),
    },
  });
  rows.push({
    kind: 'grand_total',
    cells: {
      machine: { text: '' },
      share: { text: '' },
      kind: { text: 'Genel Ara Toplam', color: '#fcd34d', bold: true },
      ...makeAmountCells(
        grandTotals.netBase,
        grandTotals.netVat,
        grandTotals.netTotal,
        'grand_net',
      ),
    },
  });

  return buildPaginatedMatrixPdf({
    title: 'Ortak Makina Raporu',
    subtitle: `${periodLabel} · Hisse oranı %100 olmayan iş makinaları (Matrah, KDV ve Toplam)`,
    filename: `ortak-makina-raporu-${todayISO()}.pdf`,
    orientation: 'portrait',
    frozenColumns,
    dynamicColumns: [],
    trailingColumns,
    rows,
    rightSummaryText: `${totalMachineCount} Makina`,
  });
}
