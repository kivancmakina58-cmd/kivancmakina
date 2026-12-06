import { jsPDF } from 'jspdf';
import { formatDateTR, formatTRY, todayISO } from './format';
import type { PartnerReportData } from './partnerReportStats';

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
  report: PartnerReportData,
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
    `Kıvanç Makina · Ortaklık Sunumu · ${report.partnerName} (${report.machines.length} Araç)`,
    MARGIN_X,
    y + 6,
  );

  ctx.textAlign = 'right';
  ctx.font = '500 20px "JetBrains Mono", monospace';
  ctx.fillText(`Sayfa ${pageNumber} / ${totalPages}`, PAGE_W - MARGIN_X, y + 6);
}

function drawMonthlyPartnerChartOnCanvas(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  report: PartnerReportData,
) {
  drawRoundedRect(ctx, x, y, w, h, 16);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 24px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Aylık Ortak Gelir, Gider ve Net Hak Ediş Grafiği', x + 30, y + 44);

  ctx.fillStyle = '#64748b';
  ctx.font = '400 18px "DM Sans", sans-serif';
  ctx.fillText(
    'Ortağın hissesine düşen aylık gelir, gider + vergi yükü ve net hak ediş seyri',
    x + 30,
    y + 72,
  );

  const legendItems = [
    { label: 'Gelir Payı', color: '#16a34a', line: false },
    { label: 'Gider Payı', color: '#dc2626', line: false },
    { label: 'Vergi Payı', color: '#d97706', line: false },
    { label: 'Net Hak Ediş', color: '#0f172a', line: true },
  ];
  let lx = x + w - 30;
  ctx.font = '500 17px "DM Sans", sans-serif';
  for (let i = legendItems.length - 1; i >= 0; i--) {
    const item = legendItems[i];
    const tw = ctx.measureText(item.label).width;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#334155';
    ctx.fillText(item.label, lx, y + 44);
    if (item.line) {
      ctx.strokeStyle = item.color;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(lx - tw - 26, y + 37);
      ctx.lineTo(lx - tw - 8, y + 37);
      ctx.stroke();
    } else {
      ctx.fillStyle = item.color;
      drawRoundedRect(ctx, lx - tw - 22, y + 30, 15, 15, 4);
      ctx.fill();
    }
    lx -= tw + 48;
  }

  const series = report.monthlySeries.slice(-12);
  if (series.length === 0) {
    ctx.fillStyle = '#64748b';
    ctx.font = '400 21px "DM Sans", sans-serif';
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
  const padT = y + 108;
  const padB = y + h - 52;
  const plotW = padR - padL;
  const plotH = padB - padT;

  const maxPos = Math.max(
    1,
    ...series.flatMap((p) => [
      p.partnerIncome,
      p.partnerExpense + p.partnerTax,
      Math.max(0, p.partnerNetProfit),
    ]),
  );
  const minNeg = Math.min(0, ...series.map((p) => p.partnerNetProfit));
  const span = Math.max(1, maxPos - minNeg);

  const yFor = (v: number) => padT + ((maxPos - v) / span) * plotH;
  const zeroY = yFor(0);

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

  const slotW = plotW / series.length;
  const barW = Math.min(36, Math.max(14, slotW * 0.28));

  for (let i = 0; i < series.length; i++) {
    const p = series[i];
    const center = padL + i * slotW + slotW / 2;
    const incomeX = center - barW - 3;
    const expenseX = center + 3;

    const incomeTop = yFor(p.partnerIncome);
    const incomeH = Math.max(0, zeroY - incomeTop);
    ctx.fillStyle = '#16a34a';
    drawRoundedRect(ctx, incomeX, incomeTop, barW, incomeH, 4);
    ctx.fill();

    const expenseTop = yFor(p.partnerExpense);
    const expenseH = Math.max(0, zeroY - expenseTop);
    ctx.fillStyle = '#dc2626';
    drawRoundedRect(
      ctx,
      expenseX,
      expenseTop,
      barW,
      expenseH,
      p.partnerTax > 0 ? 0 : 4,
    );
    ctx.fill();

    if (p.partnerTax > 0) {
      const taxTop = yFor(p.partnerExpense + p.partnerTax);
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

  if (series.length > 1) {
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    series.forEach((p, idx) => {
      const cx = padL + idx * slotW + slotW / 2;
      const cy = yFor(p.partnerNetProfit);
      if (idx === 0) ctx.moveTo(cx, cy);
      else ctx.lineTo(cx, cy);
    });
    ctx.stroke();
  }

  series.forEach((p, idx) => {
    const cx = padL + idx * slotW + slotW / 2;
    const cy = yFor(p.partnerNetProfit);
    ctx.beginPath();
    ctx.arc(cx, cy, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = p.partnerNetProfit >= 0 ? '#0f172a' : '#dc2626';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  });
}

function drawMachineComparisonChartOnCanvas(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  report: PartnerReportData,
) {
  drawRoundedRect(ctx, x, y, w, h, 16);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 24px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Araç Bazlı Gelir, Gider ve Ortak Kâr Payı Grafiği', x + 30, y + 44);

  ctx.fillStyle = '#64748b';
  ctx.font = '400 18px "DM Sans", sans-serif';
  ctx.fillText(
    'Her iş makinasındaki % hisse oranına göre ortak gelir payı, gider+vergi ve net hak ediş karşılaştırması',
    x + 30,
    y + 72,
  );

  // Legend
  const items = [
    { label: 'Ortak Gelir Payı', color: '#16a34a' },
    { label: 'Gider + Vergi Payı', color: '#dc2626' },
    { label: 'Ortak Net Payı', color: '#0f172a' },
  ];
  let lx = x + w - 30;
  ctx.font = '500 17px "DM Sans", sans-serif';
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    const tw = ctx.measureText(item.label).width;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#334155';
    ctx.fillText(item.label, lx, y + 44);
    ctx.fillStyle = item.color;
    drawRoundedRect(ctx, lx - tw - 22, y + 30, 15, 15, 4);
    ctx.fill();
    lx -= tw + 46;
  }

  const rows = report.machines.slice(0, 5);
  if (rows.length === 0) {
    ctx.fillStyle = '#64748b';
    ctx.font = '400 20px "DM Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Araç bulunmuyor.', x + w / 2, y + h / 2 + 16);
    return;
  }

  const maxVal = Math.max(
    1,
    ...rows.flatMap((m) => [
      m.partnerIncomeShare,
      m.partnerExpenseShare + m.partnerTaxShare,
      Math.abs(m.partnerNetProfitShare),
    ]),
  );

  const labelW = 360;
  const valW = 210;
  const barAreaX = x + 30 + labelW;
  const barAreaW = w - 60 - labelW - valW;
  const startY = y + 114;
  const rowSpace = Math.min(72, Math.floor((h - 130) / rows.length));

  rows.forEach((m, idx) => {
    const ry = startY + idx * rowSpace;
    if (idx > 0) {
      ctx.strokeStyle = '#f1f5f9';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x + 28, ry - 18);
      ctx.lineTo(x + w - 28, ry - 18);
      ctx.stroke();
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.font = '600 18px "DM Sans", sans-serif';
    ctx.fillText(
      truncateText(ctx, `${m.machine.name} (%${m.sharePercent})`, labelW - 20),
      x + 30,
      ry + 8,
    );
    ctx.fillStyle = '#64748b';
    ctx.font = '400 15px "JetBrains Mono", monospace';
    ctx.fillText(
      truncateText(ctx, m.machine.plateOrSerial, labelW - 20),
      x + 30,
      ry + 32,
    );

    const bars = [
      { val: m.partnerIncomeShare, color: '#16a34a', offsetY: -6 },
      { val: m.partnerExpenseShare + m.partnerTaxShare, color: '#dc2626', offsetY: 11 },
      {
        val: Math.max(0, m.partnerNetProfitShare),
        color: m.partnerNetProfitShare >= 0 ? '#0f172a' : '#b91c1c',
        offsetY: 28,
      },
    ];

    bars.forEach((b) => {
      drawRoundedRect(ctx, barAreaX, ry + b.offsetY, barAreaW, 11, 5);
      ctx.fillStyle = '#f1f5f9';
      ctx.fill();

      const fillW = Math.min(
        barAreaW,
        Math.max(0, (Math.abs(b.val) / maxVal) * barAreaW),
      );
      if (fillW > 0) {
        drawRoundedRect(
          ctx,
          barAreaX,
          ry + b.offsetY,
          Math.max(10, fillW),
          11,
          5,
        );
        ctx.fillStyle = b.color;
        ctx.fill();
      }
    });

    ctx.textAlign = 'right';
    ctx.fillStyle = m.partnerNetProfitShare >= 0 ? '#0f172a' : '#b91c1c';
    ctx.font = '700 18px "JetBrains Mono", monospace';
    ctx.fillText(formatTRY(m.partnerNetProfitShare), x + w - 30, ry + 12);

    ctx.fillStyle = '#64748b';
    ctx.font = '400 15px "DM Sans", sans-serif';
    ctx.fillText(
      `Kalan: ${formatTRY(m.remainingBalance)}`,
      x + w - 30,
      ry + 34,
    );
  });
}

export async function generatePartnerReportPdf(
  report: PartnerReportData,
): Promise<void> {
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  const pages: HTMLCanvasElement[] = [];

  // ======================== PAGE 1: ÜST TARAF (SUNUM) ========================
  const [p1, ctx1] = createCanvas();
  pages.push(p1);

  const headerH = 176;
  drawRoundedRect(ctx1, MARGIN_X, 72, CONTENT_W, headerH, 18);
  ctx1.fillStyle = '#0f172a';
  ctx1.fill();

  ctx1.fillStyle = '#d97706';
  ctx1.fillRect(MARGIN_X, 72 + headerH - 8, CONTENT_W, 8);

  ctx1.textAlign = 'left';
  ctx1.fillStyle = '#fbbf24';
  ctx1.font = '600 18px "DM Sans", sans-serif';
  ctx1.fillText(
    'KIVANÇ MAKİNA · ORTAKLIK SUNUM VE GELİR-GİDER RAPORU',
    MARGIN_X + 36,
    114,
  );

  ctx1.fillStyle = '#ffffff';
  ctx1.font = '700 38px "Plus Jakarta Sans", sans-serif';
  ctx1.fillText(
    truncateText(ctx1, report.partnerName, CONTENT_W - 440),
    MARGIN_X + 36,
    162,
  );

  const shareSummaryLine = report.machines
    .map((m) => `${m.machine.name} (%${m.sharePercent})`)
    .join(' · ');
  ctx1.fillStyle = '#cbd5e1';
  ctx1.font = '400 19px "DM Sans", sans-serif';
  ctx1.fillText(
    truncateText(
      ctx1,
      `${report.machines.length} Araç Ortağı · ${shareSummaryLine}`,
      CONTENT_W - 440,
    ),
    MARGIN_X + 36,
    202,
  );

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
  const kpiY = 276;
  const kpiGap = 20;
  const kpiW = (CONTENT_W - kpiGap * 3) / 4;
  const kpiH = 148;
  const kpis = [
    {
      title: 'Ortak Gelir Payı',
      value: formatTRY(report.partnerIncomeShare),
      sub: `Araç Toplamı: ${formatTRY(report.totalMachineIncome)}`,
      color: '#15803d',
    },
    {
      title: 'Ortak Gider Payı',
      value: formatTRY(report.partnerExpenseShare),
      sub: `Araç Toplamı: ${formatTRY(report.totalMachineExpense)}`,
      color: '#b91c1c',
    },
    {
      title: 'Vergi Payı (KDV+G.V.)',
      value: `-${formatTRY(report.partnerTaxShare)}`,
      sub: `KDV ve %${report.provisionalTaxRate} G.V. hissesi`,
      color: '#b45309',
    },
    {
      title: 'Net Hak Ediş & Kalan',
      value: formatTRY(report.partnerNetProfitShare),
      sub: `Ödenen: ${formatTRY(report.netPaidToPartner)} · Kalan: ${formatTRY(report.netRemainingBalance)}`,
      color: report.partnerNetProfitShare >= 0 ? '#0f172a' : '#b91c1c',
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
    ctx1.font = '600 18px "DM Sans", sans-serif';
    ctx1.fillText(k.title, kx + 22, kpiY + 38);

    ctx1.fillStyle = k.color;
    ctx1.font = '700 27px "JetBrains Mono", monospace';
    ctx1.fillText(truncateText(ctx1, k.value, kpiW - 44), kx + 22, kpiY + 84);

    ctx1.fillStyle = '#64748b';
    ctx1.font = '400 15px "DM Sans", sans-serif';
    ctx1.fillText(truncateText(ctx1, k.sub, kpiW - 44), kx + 22, kpiY + 122);
  });

  // Vehicle & Share Table
  const tableY = 450;
  const visibleMachines = report.machines.slice(0, 8);
  const tableH = 128 + Math.max(1, visibleMachines.length) * 54;
  drawRoundedRect(ctx1, MARGIN_X, tableY, CONTENT_W, tableH, 16);
  ctx1.fillStyle = '#ffffff';
  ctx1.fill();
  ctx1.strokeStyle = '#e2e8f0';
  ctx1.lineWidth = 2;
  ctx1.stroke();

  ctx1.textAlign = 'left';
  ctx1.fillStyle = '#0f172a';
  ctx1.font = '700 23px "Plus Jakarta Sans", sans-serif';
  ctx1.fillText(
    'Sahip Olduğu Araçlar, Hisse (%) Oranları ve Mali Özet',
    MARGIN_X + 28,
    tableY + 42,
  );
  ctx1.fillStyle = '#64748b';
  ctx1.font = '400 17px "DM Sans", sans-serif';
  ctx1.fillText(
    'Araç toplam gelir/giderinden KDV ve Geçici Vergi düşüldükten sonraki ortak payı',
    MARGIN_X + 28,
    tableY + 68,
  );

  const thY = tableY + 104;
  ctx1.fillStyle = '#f8fafc';
  ctx1.fillRect(MARGIN_X + 2, thY - 26, CONTENT_W - 4, 42);
  ctx1.strokeStyle = '#e2e8f0';
  ctx1.lineWidth = 1.5;
  ctx1.beginPath();
  ctx1.moveTo(MARGIN_X, thY + 16);
  ctx1.lineTo(MARGIN_X + CONTENT_W, thY + 16);
  ctx1.stroke();

  const cols = {
    machine: MARGIN_X + 24,
    share: MARGIN_X + 430,
    mInc: MARGIN_X + 610,
    mExp: MARGIN_X + 785,
    mTax: MARGIN_X + 950,
    pNet: MARGIN_X + 1140,
    paid: MARGIN_X + 1300,
    rem: MARGIN_X + CONTENT_W - 24,
  };

  ctx1.fillStyle = '#475569';
  ctx1.font = '700 16px "DM Sans", sans-serif';
  ctx1.textAlign = 'left';
  ctx1.fillText('İş Makinası (Plaka)', cols.machine, thY);
  ctx1.textAlign = 'right';
  ctx1.fillText('Hisse %', cols.share, thY);
  ctx1.fillText('Araç Geliri', cols.mInc, thY);
  ctx1.fillText('Araç Gideri', cols.mExp, thY);
  ctx1.fillText('KDV+G.V.', cols.mTax, thY);
  ctx1.fillText('Ortak Net Payı', cols.pNet, thY);
  ctx1.fillText('Ödenen', cols.paid, thY);
  ctx1.fillText('Kalan', cols.rem, thY);

  let ry = thY + 48;
  visibleMachines.forEach((m, idx) => {
    if (idx > 0) {
      ctx1.strokeStyle = '#f1f5f9';
      ctx1.beginPath();
      ctx1.moveTo(MARGIN_X + 20, ry - 30);
      ctx1.lineTo(MARGIN_X + CONTENT_W - 20, ry - 30);
      ctx1.stroke();
    }
    ctx1.textAlign = 'left';
    ctx1.fillStyle = '#0f172a';
    ctx1.font = '600 17px "DM Sans", sans-serif';
    ctx1.fillText(
      truncateText(
        ctx1,
        `${m.machine.name} (${m.machine.plateOrSerial})`,
        330,
      ),
      cols.machine,
      ry,
    );

    ctx1.textAlign = 'right';
    ctx1.font = '700 17px "JetBrains Mono", monospace';
    ctx1.fillStyle = '#0f172a';
    ctx1.fillText(`%${m.sharePercent}`, cols.share, ry);

    ctx1.font = '500 16px "JetBrains Mono", monospace';
    ctx1.fillStyle = '#15803d';
    ctx1.fillText(formatTRY(m.machineIncome), cols.mInc, ry);

    ctx1.fillStyle = '#b91c1c';
    ctx1.fillText(formatTRY(m.machineExpense), cols.mExp, ry);

    ctx1.fillStyle = '#b45309';
    ctx1.fillText(`-${formatTRY(m.machineTotalTax)}`, cols.mTax, ry);

    ctx1.font = '700 17px "JetBrains Mono", monospace';
    ctx1.fillStyle = m.partnerNetProfitShare >= 0 ? '#0f172a' : '#b91c1c';
    ctx1.fillText(formatTRY(m.partnerNetProfitShare), cols.pNet, ry);

    ctx1.font = '500 16px "JetBrains Mono", monospace';
    ctx1.fillStyle = '#475569';
    ctx1.fillText(
      formatTRY(m.paidToPartner - m.receivedFromPartner),
      cols.paid,
      ry,
    );

    ctx1.font = '700 17px "JetBrains Mono", monospace';
    ctx1.fillStyle =
      m.remainingBalance > 0
        ? '#b45309'
        : m.remainingBalance < 0
          ? '#15803d'
          : '#64748b';
    ctx1.fillText(formatTRY(m.remainingBalance), cols.rem, ry);
    ry += 54;
  });

  // Charts on Page 1
  const chart1Y = tableY + tableH + 26;
  const remainingHeight = PAGE_H - 110 - chart1Y;
  const chartGap = 24;
  const compH = Math.min(440, Math.max(300, Math.floor((remainingHeight - chartGap) * 0.48)));
  const monthlyH = Math.min(460, Math.max(320, remainingHeight - chartGap - compH));

  drawMachineComparisonChartOnCanvas(
    ctx1,
    MARGIN_X,
    chart1Y,
    CONTENT_W,
    compH,
    report,
  );
  drawMonthlyPartnerChartOnCanvas(
    ctx1,
    MARGIN_X,
    chart1Y + compH + chartGap,
    CONTENT_W,
    monthlyH,
    report,
  );

  // ======================== PAGE 2+: ALT TARAF (GELİR-GİDER DÖKÜMÜ) ========================
  const txs = report.transactions;
  const rowsPerPage = 27;

  if (txs.length > 0) {
    for (let offset = 0; offset < txs.length; offset += rowsPerPage) {
      const chunk = txs.slice(offset, offset + rowsPerPage);
      const isLastChunk = offset + rowsPerPage >= txs.length;
      const [px, ctx] = createCanvas();
      pages.push(px);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f172a';
      ctx.font = '700 28px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(
        `${report.partnerName} — Araçlara Ait Gelir & Gider Dökümü`,
        MARGIN_X,
        104,
      );

      ctx.fillStyle = '#64748b';
      ctx.font = '400 19px "DM Sans", sans-serif';
      ctx.fillText(
        `${report.machines.length} İş Makinası · Dönem: ${report.periodLabel} · Toplam ${txs.length} işlem`,
        MARGIN_X,
        136,
      );

      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(MARGIN_X, 158);
      ctx.lineTo(PAGE_W - MARGIN_X, 158);
      ctx.stroke();

      const headerY = 204;
      ctx.fillStyle = '#0f172a';
      drawRoundedRect(ctx, MARGIN_X, headerY - 30, CONTENT_W, 46, 8);
      ctx.fill();

      const c = {
        date: MARGIN_X + 18,
        machine: MARGIN_X + 150,
        kind: MARGIN_X + 430,
        desc: MARGIN_X + 520,
        invoice: MARGIN_X + 940,
        fullAmt: MARGIN_X + 1255,
        shareAmt: MARGIN_X + CONTENT_W - 18,
      };

      ctx.fillStyle = '#ffffff';
      ctx.font = '600 17px "DM Sans", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('Tarih', c.date, headerY);
      ctx.fillText('Araç (% Hisse)', c.machine, headerY);
      ctx.fillText('Tür', c.kind, headerY);
      ctx.fillText('Kategori / Cari / Açıklama', c.desc, headerY);
      ctx.fillText('Ödeme & Fatura', c.invoice, headerY);
      ctx.textAlign = 'right';
      ctx.fillText('Araç Tutarı', c.fullAmt, headerY);
      ctx.fillText('Ortak Payı', c.shareAmt, headerY);

      let rowY = headerY + 52;
      const rowStep = 62;

      chunk.forEach((item, idx) => {
        const { tx, machineName, machinePlate, sharePercent, partnerShareAmount } =
          item;

        if (idx % 2 === 1) {
          ctx.fillStyle = '#f8fafc';
          ctx.fillRect(MARGIN_X, rowY - 34, CONTENT_W, rowStep);
        }

        ctx.textAlign = 'left';
        ctx.fillStyle = '#475569';
        ctx.font = '500 17px "JetBrains Mono", monospace';
        ctx.fillText(formatDateTR(tx.date), c.date, rowY);

        ctx.fillStyle = '#0f172a';
        ctx.font = '600 17px "DM Sans", sans-serif';
        ctx.fillText(
          truncateText(ctx, `${machineName} (%${sharePercent})`, 265),
          c.machine,
          rowY - 6,
        );
        ctx.fillStyle = '#64748b';
        ctx.font = '400 14px "JetBrains Mono", monospace';
        ctx.fillText(truncateText(ctx, machinePlate, 265), c.machine, rowY + 15);

        ctx.font = '700 17px "DM Sans", sans-serif';
        ctx.fillStyle = tx.txType === 'income' ? '#15803d' : '#b91c1c';
        ctx.fillText(tx.txType === 'income' ? 'GELİR' : 'GİDER', c.kind, rowY);

        ctx.fillStyle = '#0f172a';
        ctx.font = '600 17px "DM Sans", sans-serif';
        ctx.fillText(truncateText(ctx, tx.category, 405), c.desc, rowY - 6);

        const subDetail = [tx.counterparty, tx.description]
          .filter(Boolean)
          .join(' · ');
        if (subDetail) {
          ctx.fillStyle = '#64748b';
          ctx.font = '400 14px "DM Sans", sans-serif';
          ctx.fillText(truncateText(ctx, subDetail, 405), c.desc, rowY + 15);
        }

        ctx.fillStyle = '#475569';
        ctx.font = '400 16px "DM Sans", sans-serif';
        const modeTxt = tx.settlementMode === 'cari' ? 'Cari' : 'Peşin';
        const offTxt = tx.isOfficial ? `Faturalı %${tx.vatRate}` : 'Faturasız';
        ctx.fillText(`${modeTxt} · ${offTxt}`, c.invoice, rowY - 6);
        if (tx.invoiceNo) {
          ctx.fillStyle = '#64748b';
          ctx.font = '500 14px "JetBrains Mono", monospace';
          ctx.fillText(
            truncateText(ctx, tx.invoiceNo, 180),
            c.invoice,
            rowY + 15,
          );
        }

        ctx.textAlign = 'right';
        ctx.fillStyle = '#475569';
        ctx.font = '400 16px "JetBrains Mono", monospace';
        ctx.fillText(formatTRY(tx.grossAmount), c.fullAmt, rowY);

        ctx.font = '700 17px "JetBrains Mono", monospace';
        ctx.fillStyle = tx.txType === 'income' ? '#15803d' : '#b91c1c';
        ctx.fillText(
          `${tx.txType === 'income' ? '+' : '-'}${formatTRY(partnerShareAmount)}`,
          c.shareAmt,
          rowY,
        );

        rowY += rowStep;
      });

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
        ctx.fillText(
          `${report.partnerName} — Dönem Sonu Ortaklık Mali Özeti`,
          MARGIN_X + 28,
          boxY + 42,
        );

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
          ctx.font = '500 17px "DM Sans", sans-serif';
          ctx.fillText(label, lx, py);
          ctx.textAlign = 'right';
          ctx.fillStyle = valColor;
          ctx.font = '700 18px "JetBrains Mono", monospace';
          ctx.fillText(val, vx, py);
        };

        drawPair(
          col1X,
          col1Val,
          boxY + 92,
          'Araçlar Toplam Geliri:',
          formatTRY(report.totalMachineIncome),
        );
        drawPair(
          col1X,
          col1Val,
          boxY + 132,
          'Ortak Gelir Payı:',
          formatTRY(report.partnerIncomeShare),
          '#15803d',
        );
        drawPair(
          col1X,
          col1Val,
          boxY + 172,
          'Araçlar Toplam Gideri:',
          formatTRY(report.totalMachineExpense),
        );

        drawPair(
          col2X,
          col2Val,
          boxY + 92,
          'Ortak Gider Payı:',
          formatTRY(report.partnerExpenseShare),
          '#b91c1c',
        );
        drawPair(
          col2X,
          col2Val,
          boxY + 132,
          'Ortak Vergi Payı (KDV+G.V.):',
          `-${formatTRY(report.partnerTaxShare)}`,
          '#b45309',
        );
        drawPair(
          col2X,
          col2Val,
          boxY + 172,
          'Ortak Net Kâr Payı:',
          formatTRY(report.partnerNetProfitShare),
          report.partnerNetProfitShare >= 0 ? '#0f172a' : '#b91c1c',
        );

        drawPair(
          col3X,
          col3Val,
          boxY + 92,
          'Ortağa Ödenen:',
          formatTRY(report.paidToPartner),
        );
        drawPair(
          col3X,
          col3Val,
          boxY + 132,
          'Ortaktan Tahsil Edilen:',
          formatTRY(report.receivedFromPartner),
        );
        drawPair(
          col3X,
          col3Val,
          boxY + 172,
          'Kalan Bakiye:',
          formatTRY(report.netRemainingBalance),
          report.netRemainingBalance > 0
            ? '#b45309'
            : report.netRemainingBalance < 0
              ? '#15803d'
              : '#0f172a',
        );
      }
    }
  }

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

  const safeSlug = report.partnerName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  const fileName = `ortak-raporu-${safeSlug || 'ortak'}-${todayISO()}.pdf`;
  pdf.save(fileName);
}
