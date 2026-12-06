import { jsPDF } from 'jspdf';
import { formatDateTR, formatTRY, todayISO } from './format';
import type { MachineReportData } from './machineReportStats';
import type { MachineStatus } from '../types/finance';

const PAGE_W = 1654; // A4 @ 200 DPI
const PAGE_H = 2339;
const MARGIN_X = 92;
const CONTENT_W = PAGE_W - MARGIN_X * 2;

const STATUS_LABELS: Record<MachineStatus, string> = {
  active: 'Aktif',
  passive: 'Pasif',
  maintenance: 'Bakımda',
  idle: 'Boşta',
};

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
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

function formatAxisCompact(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}₺${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}₺${Math.round(abs / 1_000)}B`;
  return `${sign}₺${Math.round(abs)}`;
}

function drawFooter(
  ctx: CanvasRenderingContext2D,
  pageNumber: number,
  totalPages: number,
  report: MachineReportData,
) {
  const y = PAGE_H - 68;
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(MARGIN_X, y - 22);
  ctx.lineTo(PAGE_W - MARGIN_X, y - 22);
  ctx.stroke();

  ctx.fillStyle = '#64748b';
  ctx.font = '400 20px "DM Sans", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(
    `Kıvanç Makina · ${report.machine.name} (${report.machine.plateOrSerial})`,
    MARGIN_X,
    y + 6,
  );

  ctx.textAlign = 'right';
  ctx.font = '500 20px "JetBrains Mono", monospace';
  ctx.fillText(`Sayfa ${pageNumber} / ${totalPages}`, PAGE_W - MARGIN_X, y + 6);
}

function drawMonthlyChartOnCanvas(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  report: MachineReportData,
) {
  // Container box
  drawRoundedRect(ctx, x, y, w, h, 16);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 25px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Aylık Gelir, Gider ve Net Araç Kârı Grafiği', x + 32, y + 48);

  ctx.fillStyle = '#64748b';
  ctx.font = '400 19px "DM Sans", sans-serif';
  ctx.fillText(
    'Aylara göre gelir, gider + vergi yükü ve vergi sonrası net kâr seyri',
    x + 32,
    y + 78,
  );

  // Legend top right
  const legendItems = [
    { label: 'Gelir', color: '#16a34a', line: false },
    { label: 'Gider', color: '#dc2626', line: false },
    { label: 'KDV + G.V.', color: '#d97706', line: false },
    { label: 'Net Kâr', color: '#0f172a', line: true },
  ];
  let lx = x + w - 32;
  ctx.font = '500 18px "DM Sans", sans-serif';
  for (let i = legendItems.length - 1; i >= 0; i--) {
    const item = legendItems[i];
    const tw = ctx.measureText(item.label).width;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#334155';
    ctx.fillText(item.label, lx, y + 48);
    if (item.line) {
      ctx.strokeStyle = item.color;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(lx - tw - 28, y + 41);
      ctx.lineTo(lx - tw - 8, y + 41);
      ctx.stroke();
    } else {
      ctx.fillStyle = item.color;
      drawRoundedRect(ctx, lx - tw - 24, y + 33, 16, 16, 4);
      ctx.fill();
    }
    lx -= tw + 56;
  }

  const series = report.monthlySeries.slice(-12);
  if (series.length === 0) {
    ctx.fillStyle = '#64748b';
    ctx.font = '400 22px "DM Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      'Seçili dönemde aylık grafik oluşturacak hareket bulunmuyor.',
      x + w / 2,
      y + h / 2 + 20,
    );
    return;
  }

  const padL = x + 115;
  const padR = x + w - 34;
  const padT = y + 112;
  const padB = y + h - 54;
  const plotW = padR - padL;
  const plotH = padB - padT;

  const maxPos = Math.max(
    1,
    ...series.flatMap((p) => [p.income, p.expense + p.taxes, Math.max(0, p.netProfit)]),
  );
  const minNeg = Math.min(0, ...series.map((p) => p.netProfit));
  const span = Math.max(1, maxPos - minNeg);

  const yFor = (v: number) => padT + ((maxPos - v) / span) * plotH;
  const zeroY = yFor(0);

  // Gridlines
  for (let i = 0; i <= 4; i++) {
    const val = minNeg + (i / 4) * span;
    const gy = yFor(val);
    ctx.strokeStyle = Math.abs(val) < 0.01 ? '#94a3b8' : '#e2e8f0';
    ctx.lineWidth = Math.abs(val) < 0.01 ? 1.8 : 1.2;
    ctx.setLineDash(Math.abs(val) < 0.01 ? [] : [5, 5]);
    ctx.beginPath();
    ctx.moveTo(padL, gy);
    ctx.lineTo(padR, gy);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#64748b';
    ctx.font = '400 17px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(formatAxisCompact(val), padL - 14, gy + 6);
  }

  // Bars
  const slotW = plotW / series.length;
  const barW = Math.min(38, Math.max(14, slotW * 0.28));

  for (let i = 0; i < series.length; i++) {
    const p = series[i];
    const center = padL + i * slotW + slotW / 2;
    const incomeX = center - barW - 3;
    const expenseX = center + 3;

    const incomeTop = yFor(p.income);
    const incomeH = Math.max(0, zeroY - incomeTop);
    ctx.fillStyle = '#16a34a';
    drawRoundedRect(ctx, incomeX, incomeTop, barW, incomeH, 4);
    ctx.fill();

    const expenseTop = yFor(p.expense);
    const expenseH = Math.max(0, zeroY - expenseTop);
    ctx.fillStyle = '#dc2626';
    drawRoundedRect(ctx, expenseX, expenseTop, barW, expenseH, p.taxes > 0 ? 0 : 4);
    ctx.fill();

    if (p.taxes > 0) {
      const taxTop = yFor(p.expense + p.taxes);
      const taxH = Math.max(0, expenseTop - taxTop);
      ctx.fillStyle = '#d97706';
      drawRoundedRect(ctx, expenseX, taxTop, barW, taxH, 3);
      ctx.fill();
    }

    ctx.fillStyle = '#475569';
    ctx.font = '500 18px "DM Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(p.shortLabel, center, padB + 32);
  }

  // Net profit line
  if (series.length > 1) {
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    series.forEach((p, idx) => {
      const cx = padL + idx * slotW + slotW / 2;
      const cy = yFor(p.netProfit);
      if (idx === 0) ctx.moveTo(cx, cy);
      else ctx.lineTo(cx, cy);
    });
    ctx.stroke();
  }

  series.forEach((p, idx) => {
    const cx = padL + idx * slotW + slotW / 2;
    const cy = yFor(p.netProfit);
    ctx.beginPath();
    ctx.arc(cx, cy, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = p.netProfit >= 0 ? '#0f172a' : '#dc2626';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  });
}

function drawDonutChartOnCanvas(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  report: MachineReportData,
) {
  drawRoundedRect(ctx, x, y, w, h, 16);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2;
  ctx.stroke();

  const useExpense = report.expenseCategories.length > 0;
  const items = useExpense ? report.expenseCategories : report.incomeCategories;
  const total = useExpense ? report.totalExpense : report.totalIncome;
  const title = useExpense
    ? 'Gider Kalemleri Dağılımı'
    : 'Gelir Kalemleri Dağılımı';
  const subtitle = useExpense
    ? 'Masraf türlerinin toplam gider içindeki payı'
    : 'Gelir türlerinin toplam gelir içindeki payı';

  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 23px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(title, x + 28, y + 44);

  ctx.fillStyle = '#64748b';
  ctx.font = '400 18px "DM Sans", sans-serif';
  ctx.fillText(subtitle, x + 28, y + 72);

  if (items.length === 0) {
    ctx.fillStyle = '#64748b';
    ctx.font = '400 20px "DM Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Kayıt bulunmuyor.', x + w / 2, y + h / 2 + 18);
    return;
  }

  const cx = x + 135;
  const cy = y + 225;
  const r = 84;
  const lineW = 32;

  // Base ring
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = '#f1f5f9';
  ctx.lineWidth = lineW;
  ctx.stroke();

  let startAngle = -Math.PI / 2;
  for (const item of items) {
    const slice = (item.percent / 100) * Math.PI * 2;
    if (slice <= 0) continue;
    ctx.beginPath();
    ctx.arc(cx, cy, r, startAngle, startAngle + slice);
    ctx.strokeStyle = item.color;
    ctx.lineWidth = lineW;
    ctx.stroke();
    startAngle += slice;
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = '#64748b';
  ctx.font = '500 16px "DM Sans", sans-serif';
  ctx.fillText(useExpense ? 'Toplam Gider' : 'Toplam Gelir', cx, cy - 8);
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 19px "JetBrains Mono", monospace';
  ctx.fillText(formatTRY(total), cx, cy + 18);

  // Legend list on the right
  const lx = x + 258;
  let ly = y + 124;
  const rightEdge = x + w - 26;

  items.slice(0, 6).forEach((item) => {
    ctx.fillStyle = item.color;
    drawRoundedRect(ctx, lx, ly - 13, 14, 14, 3);
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#1e293b';
    ctx.font = '500 18px "DM Sans", sans-serif';
    const label = truncateText(ctx, item.category, rightEdge - lx - 175);
    ctx.fillText(label, lx + 24, ly);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#0f172a';
    ctx.font = '600 17px "JetBrains Mono", monospace';
    ctx.fillText(formatTRY(item.amount), rightEdge - 58, ly);

    ctx.fillStyle = '#64748b';
    ctx.font = '400 17px "JetBrains Mono", monospace';
    ctx.fillText(`%${item.percent.toFixed(0)}`, rightEdge, ly);

    ly += 42;
  });
}

function drawCompositionChartOnCanvas(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  report: MachineReportData,
) {
  drawRoundedRect(ctx, x, y, w, h, 16);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 23px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Gelir, Vergi ve Net Kâr Dağılımı', x + 28, y + 44);

  ctx.fillStyle = '#64748b';
  ctx.font = '400 18px "DM Sans", sans-serif';
  ctx.fillText(
    'Giderler, Ödenecek KDV ve Geçici Vergi kesintisi özeti',
    x + 28,
    y + 72,
  );

  const base = Math.max(
    1,
    report.totalIncome,
    report.totalExpense + report.totalTaxDeduction,
  );

  const rows = [
    {
      label: 'Toplam Gelir',
      amount: report.totalIncome,
      bar: '#16a34a',
      text: '#15803d',
    },
    {
      label: 'Toplam Gider',
      amount: report.totalExpense,
      bar: '#dc2626',
      text: '#b91c1c',
    },
    {
      label: 'Ödenecek KDV',
      amount: report.payableVat,
      bar: '#f59e0b',
      text: '#b45309',
    },
    {
      label: `Geçici Vergi (%${report.provisionalTaxRate})`,
      amount: report.provisionalTax,
      bar: '#b45309',
      text: '#92400e',
    },
    {
      label: 'Net Araç Kârı',
      amount: report.netProfit,
      bar: report.netProfit >= 0 ? '#0f172a' : '#b91c1c',
      text: report.netProfit >= 0 ? '#0f172a' : '#b91c1c',
    },
  ];

  let ry = y + 114;
  const barX = x + 28;
  const barW = w - 56;

  for (const r of rows) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#334155';
    ctx.font = '500 18px "DM Sans", sans-serif';
    ctx.fillText(r.label, barX, ry);

    ctx.textAlign = 'right';
    ctx.fillStyle = r.text;
    ctx.font = '700 18px "JetBrains Mono", monospace';
    ctx.fillText(formatTRY(r.amount), x + w - 28, ry);

    drawRoundedRect(ctx, barX, ry + 10, barW, 12, 6);
    ctx.fillStyle = '#f1f5f9';
    ctx.fill();

    const fillW = Math.min(
      barW,
      Math.max(0, (Math.abs(r.amount) / base) * barW),
    );
    if (fillW > 0) {
      drawRoundedRect(ctx, barX, ry + 10, Math.max(12, fillW), 12, 6);
      ctx.fillStyle = r.bar;
      ctx.fill();
    }

    ry += 50;
  }

  // Resmiyet oranı footer strip
  const offTot = report.officialIncome + report.officialExpense;
  const unoffTot = report.unofficialIncome + report.unofficialExpense;
  const totVol = Math.max(1, offTot + unoffTot);
  const offPct = Math.round((offTot / totVol) * 100);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#64748b';
  ctx.font = '400 17px "DM Sans", sans-serif';
  ctx.fillText(
    `Resmiyet: %${offPct} Faturalı / %${100 - offPct} Faturasız`,
    barX,
    y + h - 22,
  );
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0f172a';
  ctx.font = '600 17px "JetBrains Mono", monospace';
  ctx.fillText(
    `Kâr Marjı: %${report.profitMarginPercent.toFixed(1)}`,
    x + w - 28,
    y + h - 22,
  );
}

export async function generateMachineReportPdf(
  report: MachineReportData,
): Promise<void> {
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  const pages: HTMLCanvasElement[] = [];

  // ======================== PAGE 1: SUMMARY & CHARTS ========================
  const [p1, ctx1] = createCanvas();
  pages.push(p1);

  // Header Banner
  const headerH = 176;
  drawRoundedRect(ctx1, MARGIN_X, 72, CONTENT_W, headerH, 18);
  ctx1.fillStyle = '#0f172a';
  ctx1.fill();

  // Accent bar at bottom of banner
  ctx1.fillStyle = '#d97706';
  ctx1.fillRect(MARGIN_X, 72 + headerH - 8, CONTENT_W, 8);

  ctx1.textAlign = 'left';
  ctx1.fillStyle = '#fbbf24';
  ctx1.font = '600 18px "DM Sans", sans-serif';
  ctx1.fillText('KIVANÇ MAKİNA · ARAÇ GELİR & GİDER RAPORU', MARGIN_X + 36, 114);

  ctx1.fillStyle = '#ffffff';
  ctx1.font = '700 38px "Plus Jakarta Sans", sans-serif';
  ctx1.fillText(
    truncateText(ctx1, report.machine.name, CONTENT_W - 420),
    MARGIN_X + 36,
    162,
  );

  ctx1.fillStyle = '#cbd5e1';
  ctx1.font = '400 21px "DM Sans", sans-serif';
  ctx1.fillText(
    `${report.machine.machineType} · ${report.machine.plateOrSerial} · ${STATUS_LABELS[report.machine.status]}`,
    MARGIN_X + 36,
    202,
  );

  // Header right metadata
  ctx1.textAlign = 'right';
  ctx1.fillStyle = '#94a3b8';
  ctx1.font = '400 18px "DM Sans", sans-serif';
  ctx1.fillText('Rapor Dönemi', PAGE_W - MARGIN_X - 36, 118);
  ctx1.fillStyle = '#ffffff';
  ctx1.font = '700 22px "DM Sans", sans-serif';
  ctx1.fillText(report.periodLabel, PAGE_W - MARGIN_X - 36, 148);
  ctx1.fillStyle = '#cbd5e1';
  ctx1.font = '400 18px "DM Sans", sans-serif';
  ctx1.fillText(
    `Geçici V. %${report.provisionalTaxRate} · Tarih: ${formatDateTR(todayISO())}`,
    PAGE_W - MARGIN_X - 36,
    202,
  );

  // 4 KPI Cards
  const kpiY = 278;
  const kpiGap = 20;
  const kpiW = (CONTENT_W - kpiGap * 3) / 4;
  const kpiH = 148;
  const kpis = [
    {
      title: 'Toplam Gelir',
      value: formatTRY(report.totalIncome),
      sub: `Resmi: ${formatTRY(report.officialIncome)}`,
      color: '#15803d',
    },
    {
      title: 'Toplam Gider',
      value: formatTRY(report.totalExpense),
      sub: `Resmi: ${formatTRY(report.officialExpense)}`,
      color: '#b91c1c',
    },
    {
      title: 'Ödenecek KDV & G.V.',
      value: `-${formatTRY(report.totalTaxDeduction)}`,
      sub: `KDV ${formatTRY(report.payableVat)} · G.V. ${formatTRY(report.provisionalTax)}`,
      color: '#b45309',
    },
    {
      title: 'Net Araç Kârı',
      value: formatTRY(report.netProfit),
      sub: `Vergi öncesi: ${formatTRY(report.grossNetProfit)}`,
      color: report.netProfit >= 0 ? '#0f172a' : '#b91c1c',
    },
  ];

  kpis.forEach((k, idx) => {
    const kx = MARGIN_X + idx * (kpiW + kpiGap);
    drawRoundedRect(ctx1, kx, kpiY, kpiW, kpiH, 14);
    ctx1.fillStyle = '#f8fafc';
    ctx1.fill();
    ctx1.strokeStyle = '#e2e8f0';
    ctx1.lineWidth = 2;
    ctx1.stroke();

    ctx1.textAlign = 'left';
    ctx1.fillStyle = '#64748b';
    ctx1.font = '600 19px "DM Sans", sans-serif';
    ctx1.fillText(k.title, kx + 22, kpiY + 38);

    ctx1.fillStyle = k.color;
    ctx1.font = '700 28px "JetBrains Mono", monospace';
    ctx1.fillText(truncateText(ctx1, k.value, kpiW - 44), kx + 22, kpiY + 86);

    ctx1.fillStyle = '#64748b';
    ctx1.font = '400 16px "DM Sans", sans-serif';
    ctx1.fillText(truncateText(ctx1, k.sub, kpiW - 44), kx + 22, kpiY + 122);
  });

  // Chart 1: Monthly Bar & Profit Line
  const monthlyY = 456;
  const monthlyH = 440;
  drawMonthlyChartOnCanvas(ctx1, MARGIN_X, monthlyY, CONTENT_W, monthlyH, report);

  // Chart 2 Row: Donut + Composition
  const row2Y = monthlyY + monthlyH + 28;
  const row2H = 400;
  const halfW = (CONTENT_W - 24) / 2;
  drawDonutChartOnCanvas(ctx1, MARGIN_X, row2Y, halfW, row2H, report);
  drawCompositionChartOnCanvas(
    ctx1,
    MARGIN_X + halfW + 24,
    row2Y,
    halfW,
    row2H,
    report,
  );

  // Partner Distribution Table on Page 1
  const partnerY = row2Y + row2H + 28;
  const partnerRows = report.partnerLedgers;
  if (partnerRows.length > 0) {
    const tableH = Math.min(810, 128 + partnerRows.length * 54);
    drawRoundedRect(ctx1, MARGIN_X, partnerY, CONTENT_W, tableH, 16);
    ctx1.fillStyle = '#ffffff';
    ctx1.fill();
    ctx1.strokeStyle = '#e2e8f0';
    ctx1.lineWidth = 2;
    ctx1.stroke();

    ctx1.textAlign = 'left';
    ctx1.fillStyle = '#0f172a';
    ctx1.font = '700 23px "Plus Jakarta Sans", sans-serif';
    ctx1.fillText('Araç Ortaklık Paylaşım Tablosu', MARGIN_X + 28, partnerY + 44);
    ctx1.fillStyle = '#64748b';
    ctx1.font = '400 17px "DM Sans", sans-serif';
    ctx1.fillText(
      'Ödenecek KDV ve Geçici Vergi düşüldükten sonraki ortak hak ediş ve bakiye özeti',
      MARGIN_X + 28,
      partnerY + 70,
    );

    const thY = partnerY + 106;
    ctx1.fillStyle = '#f8fafc';
    ctx1.fillRect(MARGIN_X + 2, thY - 26, CONTENT_W - 4, 42);
    ctx1.strokeStyle = '#e2e8f0';
    ctx1.lineWidth = 1.5;
    ctx1.beginPath();
    ctx1.moveTo(MARGIN_X, thY + 16);
    ctx1.lineTo(MARGIN_X + CONTENT_W, thY + 16);
    ctx1.stroke();

    const cols = {
      name: MARGIN_X + 28,
      share: MARGIN_X + 490,
      tax: MARGIN_X + 730,
      net: MARGIN_X + 980,
      paid: MARGIN_X + 1220,
      rem: MARGIN_X + CONTENT_W - 28,
    };

    ctx1.fillStyle = '#475569';
    ctx1.font = '700 18px "DM Sans", sans-serif';
    ctx1.textAlign = 'left';
    ctx1.fillText('Ortak', cols.name, thY);
    ctx1.textAlign = 'right';
    ctx1.fillText('Hisse', cols.share, thY);
    ctx1.fillText('Vergi Payı', cols.tax, thY);
    ctx1.fillText('Net Kâr Payı', cols.net, thY);
    ctx1.fillText('Ödenen', cols.paid, thY);
    ctx1.fillText('Kalan Bakiye', cols.rem, thY);

    let ry = thY + 50;
    partnerRows.slice(0, 10).forEach((pl, idx) => {
      if (idx > 0) {
        ctx1.strokeStyle = '#f1f5f9';
        ctx1.beginPath();
        ctx1.moveTo(MARGIN_X + 20, ry - 32);
        ctx1.lineTo(MARGIN_X + CONTENT_W - 20, ry - 32);
        ctx1.stroke();
      }
      ctx1.textAlign = 'left';
      ctx1.fillStyle = '#0f172a';
      ctx1.font = '600 19px "DM Sans", sans-serif';
      ctx1.fillText(truncateText(ctx1, pl.partnerName, 360), cols.name, ry);

      ctx1.textAlign = 'right';
      ctx1.font = '500 18px "JetBrains Mono", monospace';
      ctx1.fillStyle = '#334155';
      ctx1.fillText(`%${pl.sharePercent}`, cols.share, ry);
      ctx1.fillStyle = '#b45309';
      ctx1.fillText(`-${formatTRY(pl.taxDeductionShare)}`, cols.tax, ry);
      ctx1.fillStyle = '#0f172a';
      ctx1.fillText(formatTRY(pl.netProfitShare), cols.net, ry);
      ctx1.fillStyle = '#475569';
      ctx1.fillText(
        formatTRY(pl.paidToPartner - pl.receivedFromPartner),
        cols.paid,
        ry,
      );
      ctx1.font = '700 18px "JetBrains Mono", monospace';
      ctx1.fillStyle =
        pl.remainingBalance > 0
          ? '#b45309'
          : pl.remainingBalance < 0
            ? '#15803d'
            : '#64748b';
      ctx1.fillText(formatTRY(pl.remainingBalance), cols.rem, ry);
      ry += 54;
    });
  }

  // ======================== PAGE 2+: TRANSACTION LEDGER ========================
  const txs = report.transactions;
  const rowsPerPage = 27;

  if (txs.length > 0) {
    for (let offset = 0; offset < txs.length; offset += rowsPerPage) {
      const chunk = txs.slice(offset, offset + rowsPerPage);
      const isLastChunk = offset + rowsPerPage >= txs.length;
      const [px, ctx] = createCanvas();
      pages.push(px);

      // Subpage header
      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f172a';
      ctx.font = '700 28px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(
        `${report.machine.name} — Gelir & Gider Dökümü`,
        MARGIN_X,
        104,
      );

      ctx.fillStyle = '#64748b';
      ctx.font = '400 19px "DM Sans", sans-serif';
      ctx.fillText(
        `Plaka: ${report.machine.plateOrSerial} · Dönem: ${report.periodLabel} · Toplam ${txs.length} işlem`,
        MARGIN_X,
        136,
      );

      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(MARGIN_X, 158);
      ctx.lineTo(PAGE_W - MARGIN_X, 158);
      ctx.stroke();

      // Table Header
      const headerY = 204;
      ctx.fillStyle = '#0f172a';
      drawRoundedRect(ctx, MARGIN_X, headerY - 30, CONTENT_W, 46, 8);
      ctx.fill();

      const c = {
        date: MARGIN_X + 18,
        kind: MARGIN_X + 165,
        desc: MARGIN_X + 265,
        invoice: MARGIN_X + 820,
        net: MARGIN_X + 1140,
        vat: MARGIN_X + 1295,
        gross: MARGIN_X + CONTENT_W - 18,
      };

      ctx.fillStyle = '#ffffff';
      ctx.font = '600 18px "DM Sans", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('Tarih', c.date, headerY);
      ctx.fillText('Tür', c.kind, headerY);
      ctx.fillText('Kategori / Cari / Açıklama', c.desc, headerY);
      ctx.fillText('Ödeme & Fatura', c.invoice, headerY);
      ctx.textAlign = 'right';
      ctx.fillText('Matrah', c.net, headerY);
      ctx.fillText('KDV', c.vat, headerY);
      ctx.fillText('Toplam', c.gross, headerY);

      let rowY = headerY + 52;
      const rowStep = 62;

      chunk.forEach((tx, idx) => {
        if (idx % 2 === 1) {
          ctx.fillStyle = '#f8fafc';
          ctx.fillRect(MARGIN_X, rowY - 34, CONTENT_W, rowStep);
        }

        ctx.textAlign = 'left';
        ctx.fillStyle = '#475569';
        ctx.font = '500 18px "JetBrains Mono", monospace';
        ctx.fillText(formatDateTR(tx.date), c.date, rowY);

        ctx.font = '700 18px "DM Sans", sans-serif';
        ctx.fillStyle = tx.txType === 'income' ? '#15803d' : '#b91c1c';
        ctx.fillText(tx.txType === 'income' ? 'GELİR' : 'GİDER', c.kind, rowY);

        ctx.fillStyle = '#0f172a';
        ctx.font = '600 18px "DM Sans", sans-serif';
        ctx.fillText(truncateText(ctx, tx.category, 530), c.desc, rowY - 6);

        const subDetail = [tx.counterparty, tx.description]
          .filter(Boolean)
          .join(' · ');
        if (subDetail) {
          ctx.fillStyle = '#64748b';
          ctx.font = '400 15px "DM Sans", sans-serif';
          ctx.fillText(truncateText(ctx, subDetail, 530), c.desc, rowY + 16);
        }

        ctx.fillStyle = '#475569';
        ctx.font = '400 17px "DM Sans", sans-serif';
        const modeTxt = tx.settlementMode === 'cari' ? 'Cari' : 'Peşin';
        const offTxt = tx.isOfficial ? `Faturalı %${tx.vatRate}` : 'Faturasız';
        ctx.fillText(`${modeTxt} · ${offTxt}`, c.invoice, rowY - 6);
        if (tx.invoiceNo) {
          ctx.fillStyle = '#64748b';
          ctx.font = '500 15px "JetBrains Mono", monospace';
          ctx.fillText(
            truncateText(ctx, tx.invoiceNo, 190),
            c.invoice,
            rowY + 16,
          );
        }

        ctx.textAlign = 'right';
        ctx.fillStyle = '#475569';
        ctx.font = '400 17px "JetBrains Mono", monospace';
        ctx.fillText(formatTRY(tx.netAmount), c.net, rowY);
        ctx.fillText(formatTRY(tx.vatAmount), c.vat, rowY);

        ctx.font = '700 18px "JetBrains Mono", monospace';
        ctx.fillStyle = tx.txType === 'income' ? '#15803d' : '#b91c1c';
        ctx.fillText(
          `${tx.txType === 'income' ? '+' : '-'}${formatTRY(tx.grossAmount)}`,
          c.gross,
          rowY,
        );

        rowY += rowStep;
      });

      // Summary box on last page if there is room, else on a dedicated footer block
      if (isLastChunk) {
        const boxY = Math.min(rowY + 26, PAGE_H - 330);
        drawRoundedRect(ctx, MARGIN_X, boxY, CONTENT_W, 210, 14);
        ctx.fillStyle = '#f8fafc';
        ctx.fill();
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.fillStyle = '#0f172a';
        ctx.font = '700 21px "Plus Jakarta Sans", sans-serif';
        ctx.fillText('Dönem Sonu Mali & Vergi Özeti', MARGIN_X + 28, boxY + 42);

        const col1X = MARGIN_X + 28;
        const col1Val = MARGIN_X + 460;
        const col2X = MARGIN_X + 530;
        const col2Val = MARGIN_X + 960;
        const col3X = MARGIN_X + 1030;
        const col3Val = MARGIN_X + CONTENT_W - 28;

        const drawPair = (
          lx: number,
          vx: number,
          py: number,
          label: string,
          val: string,
          valColor = '#0f172a',
        ) => {
          ctx.textAlign = 'left';
          ctx.fillStyle = '#475569';
          ctx.font = '500 18px "DM Sans", sans-serif';
          ctx.fillText(label, lx, py);
          ctx.textAlign = 'right';
          ctx.fillStyle = valColor;
          ctx.font = '700 19px "JetBrains Mono", monospace';
          ctx.fillText(val, vx, py);
        };

        drawPair(col1X, col1Val, boxY + 92, 'Toplam Gelir:', formatTRY(report.totalIncome), '#15803d');
        drawPair(col1X, col1Val, boxY + 132, 'Toplam Gider:', formatTRY(report.totalExpense), '#b91c1c');
        drawPair(col1X, col1Val, boxY + 172, 'Vergi Öncesi Kâr:', formatTRY(report.grossNetProfit), '#0f172a');

        drawPair(col2X, col2Val, boxY + 92, 'Hesaplanan KDV:', formatTRY(report.calculatedVat));
        drawPair(col2X, col2Val, boxY + 132, 'İndirilecek KDV:', formatTRY(report.deductibleVat));
        drawPair(col2X, col2Val, boxY + 172, 'Ödenecek KDV:', formatTRY(report.payableVat), '#b45309');

        drawPair(col3X, col3Val, boxY + 92, 'Resmi Matrah Farkı:', formatTRY(report.officialTaxBase));
        drawPair(
          col3X,
          col3Val,
          boxY + 132,
          `Geçici Vergi (%${report.provisionalTaxRate}):`,
          formatTRY(report.provisionalTax),
          '#b45309',
        );
        drawPair(
          col3X,
          col3Val,
          boxY + 172,
          'Net Araç Kârı:',
          formatTRY(report.netProfit),
          report.netProfit >= 0 ? '#15803d' : '#b91c1c',
        );
      }
    }
  }

  // Stamp footers with total page count
  pages.forEach((canvas, idx) => {
    const ctx = canvas.getContext('2d');
    if (ctx) {
      drawFooter(ctx, idx + 1, pages.length, report);
    }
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

  const safeSlug = report.machine.plateOrSerial
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  const fileName = `arac-raporu-${safeSlug || 'makine'}-${todayISO()}.pdf`;
  pdf.save(fileName);
}
