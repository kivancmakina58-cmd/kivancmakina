import { formatMonthLabel, todayISO } from './format';
import type {
  FinanceTransaction,
  Machine,
  PartnerSettlement,
} from '../types/finance';
import type { MachinePartnerLedger } from '../hooks/useFinanceData';

export type ReportPeriodPreset =
  | 'all'
  | 'this_year'
  | 'last_3_months'
  | 'this_month'
  | 'custom';

export interface MonthlyChartPoint {
  monthKey: string;
  shortLabel: string;
  fullLabel: string;
  income: number;
  expense: number;
  taxes: number;
  netProfit: number;
  officialIncome: number;
  unofficialIncome: number;
}

export interface CategoryBreakdownItem {
  category: string;
  amount: number;
  percent: number;
  count: number;
  color: string;
}

export interface MachineReportData {
  machine: Machine;
  periodLabel: string;
  startDate: string;
  endDate: string;
  provisionalTaxRate: number;
  transactions: FinanceTransaction[];
  totalIncome: number;
  totalExpense: number;
  officialIncome: number;
  officialExpense: number;
  officialNetIncome: number;
  officialNetExpense: number;
  unofficialIncome: number;
  unofficialExpense: number;
  calculatedVat: number;
  deductibleVat: number;
  payableVat: number;
  officialTaxBase: number;
  provisionalTax: number;
  totalTaxDeduction: number;
  grossNetProfit: number;
  netProfit: number;
  profitMarginPercent: number;
  cariIncome: number;
  cashIncome: number;
  cariExpense: number;
  cashExpense: number;
  monthlySeries: MonthlyChartPoint[];
  expenseCategories: CategoryBreakdownItem[];
  incomeCategories: CategoryBreakdownItem[];
  partnerLedgers: MachinePartnerLedger[];
}

const EXPENSE_PALETTE = [
  '#DC2626',
  '#D97706',
  '#2563EB',
  '#7C3AED',
  '#0891B2',
  '#475569',
  '#EA580C',
];

const INCOME_PALETTE = [
  '#16A34A',
  '#0D9488',
  '#2563EB',
  '#D97706',
  '#059669',
  '#475569',
];

const SHORT_MONTHS = [
  'Oca',
  'Şub',
  'Mar',
  'Nis',
  'May',
  'Haz',
  'Tem',
  'Ağu',
  'Eyl',
  'Eki',
  'Kas',
  'Ara',
];

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function formatShortMonth(monthKey: string): string {
  const [y, m] = monthKey.split('-');
  const idx = Number(m) - 1;
  return `${SHORT_MONTHS[idx] ?? m} '${(y ?? '').slice(2)}`;
}

export function resolveReportPeriodRange(
  preset: ReportPeriodPreset,
  customStart: string,
  customEnd: string,
): { startDate: string; endDate: string; periodLabel: string } {
  const today = todayISO();
  const [yStr, mStr] = today.split('-');
  const y = Number(yStr);
  const m = Number(mStr);

  if (preset === 'this_month') {
    const start = `${yStr}-${mStr}-01`;
    return {
      startDate: start,
      endDate: today,
      periodLabel: formatMonthLabel(`${yStr}-${mStr}`),
    };
  }

  if (preset === 'last_3_months') {
    const startDt = new Date(y, m - 3, 1);
    const sy = startDt.getFullYear();
    const sm = String(startDt.getMonth() + 1).padStart(2, '0');
    return {
      startDate: `${sy}-${sm}-01`,
      endDate: today,
      periodLabel: 'Son 3 Ay',
    };
  }

  if (preset === 'this_year') {
    return {
      startDate: `${yStr}-01-01`,
      endDate: today,
      periodLabel: `${yStr} Yılı`,
    };
  }

  if (preset === 'custom') {
    return {
      startDate: customStart || '',
      endDate: customEnd || '',
      periodLabel:
        customStart && customEnd
          ? `${customStart.split('-').reverse().join('.')} – ${customEnd.split('-').reverse().join('.')}`
          : customStart
            ? `${customStart.split('-').reverse().join('.')} sonrası`
            : customEnd
              ? `${customEnd.split('-').reverse().join('.')} öncesi`
              : 'Özel Dönem',
    };
  }

  return {
    startDate: '',
    endDate: '',
    periodLabel: 'Tüm Zamanlar',
  };
}

export function buildMachineReportData(
  machine: Machine,
  allTransactions: FinanceTransaction[],
  allSettlements: PartnerSettlement[],
  provisionalTaxRate: number,
  preset: ReportPeriodPreset = 'all',
  customStart = '',
  customEnd = '',
): MachineReportData {
  const { startDate, endDate, periodLabel } = resolveReportPeriodRange(
    preset,
    customStart,
    customEnd,
  );

  const inRange = (isoDate: string) => {
    if (startDate && isoDate < startDate) return false;
    if (endDate && isoDate > endDate) return false;
    return true;
  };

  const machineTxs = allTransactions
    .filter(
      (t) =>
        t.machineId === machine.id &&
        (t.txType === 'income' || t.txType === 'expense') &&
        inRange(t.date),
    )
    .sort((a, b) => b.date.localeCompare(a.date));

  let totalIncome = 0;
  let totalExpense = 0;
  let officialIncome = 0;
  let officialExpense = 0;
  let officialNetIncome = 0;
  let officialNetExpense = 0;
  let unofficialIncome = 0;
  let unofficialExpense = 0;
  let calculatedVat = 0;
  let deductibleVat = 0;
  let cariIncome = 0;
  let cashIncome = 0;
  let cariExpense = 0;
  let cashExpense = 0;

  const monthlyMap = new Map<
    string,
    {
      income: number;
      expense: number;
      officialNetIncome: number;
      officialNetExpense: number;
      calculatedVat: number;
      deductibleVat: number;
      officialIncome: number;
      unofficialIncome: number;
    }
  >();

  const expenseCatMap = new Map<string, { amount: number; count: number }>();
  const incomeCatMap = new Map<string, { amount: number; count: number }>();

  for (const tx of machineTxs) {
    const mKey = tx.date.slice(0, 7);
    let mRow = monthlyMap.get(mKey);
    if (!mRow) {
      mRow = {
        income: 0,
        expense: 0,
        officialNetIncome: 0,
        officialNetExpense: 0,
        calculatedVat: 0,
        deductibleVat: 0,
        officialIncome: 0,
        unofficialIncome: 0,
      };
      monthlyMap.set(mKey, mRow);
    }

    if (tx.txType === 'income') {
      totalIncome += tx.grossAmount;
      mRow.income += tx.grossAmount;
      if (tx.settlementMode === 'cari') {
        cariIncome += tx.grossAmount;
      } else {
        cashIncome += tx.grossAmount;
      }
      if (tx.isOfficial) {
        officialIncome += tx.grossAmount;
        officialNetIncome += tx.netAmount;
        calculatedVat += tx.vatAmount;
        mRow.officialIncome += tx.grossAmount;
        mRow.officialNetIncome += tx.netAmount;
        mRow.calculatedVat += tx.vatAmount;
      } else {
        unofficialIncome += tx.grossAmount;
        mRow.unofficialIncome += tx.grossAmount;
      }

      const catKey = tx.category || 'Diğer Gelir';
      const existing = incomeCatMap.get(catKey) ?? { amount: 0, count: 0 };
      existing.amount += tx.grossAmount;
      existing.count += 1;
      incomeCatMap.set(catKey, existing);
    } else if (tx.txType === 'expense') {
      totalExpense += tx.grossAmount;
      mRow.expense += tx.grossAmount;
      if (tx.settlementMode === 'cari') {
        cariExpense += tx.grossAmount;
      } else {
        cashExpense += tx.grossAmount;
      }
      if (tx.isOfficial) {
        officialExpense += tx.grossAmount;
        officialNetExpense += tx.netAmount;
        deductibleVat += tx.vatAmount;
        mRow.officialNetExpense += tx.netAmount;
        mRow.deductibleVat += tx.vatAmount;
      } else {
        unofficialExpense += tx.grossAmount;
      }

      const catKey = tx.category || 'Diğer Gider';
      const existing = expenseCatMap.get(catKey) ?? { amount: 0, count: 0 };
      existing.amount += tx.grossAmount;
      existing.count += 1;
      expenseCatMap.set(catKey, existing);
    }
  }

  const payableVat = round2(Math.max(0, calculatedVat - deductibleVat));
  const officialTaxBase = round2(officialNetIncome - officialNetExpense);
  const provisionalTax =
    officialTaxBase > 0
      ? round2((officialTaxBase * provisionalTaxRate) / 100)
      : 0;
  const totalTaxDeduction = round2(payableVat + provisionalTax);
  const grossNetProfit = round2(totalIncome - totalExpense);
  const netProfit = round2(grossNetProfit - totalTaxDeduction);
  const profitMarginPercent =
    totalIncome > 0 ? round2((netProfit / totalIncome) * 100) : 0;

  const monthlySeries: MonthlyChartPoint[] = Array.from(monthlyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([monthKey, m]) => {
      const mPayableVat = round2(Math.max(0, m.calculatedVat - m.deductibleVat));
      const mTaxBase = m.officialNetIncome - m.officialNetExpense;
      const mProvTax =
        mTaxBase > 0 ? round2((mTaxBase * provisionalTaxRate) / 100) : 0;
      const mTaxes = round2(mPayableVat + mProvTax);
      return {
        monthKey,
        shortLabel: formatShortMonth(monthKey),
        fullLabel: formatMonthLabel(monthKey),
        income: round2(m.income),
        expense: round2(m.expense),
        taxes: mTaxes,
        netProfit: round2(m.income - m.expense - mTaxes),
        officialIncome: round2(m.officialIncome),
        unofficialIncome: round2(m.unofficialIncome),
      };
    });

  const buildBreakdown = (
    map: Map<string, { amount: number; count: number }>,
    total: number,
    palette: string[],
  ): CategoryBreakdownItem[] =>
    Array.from(map.entries())
      .map(([category, info]) => ({
        category,
        amount: round2(info.amount),
        percent: total > 0 ? round2((info.amount / total) * 100) : 0,
        count: info.count,
      }))
      .sort((a, b) => b.amount - a.amount)
      .map((item, idx) => ({
        ...item,
        color: palette[idx % palette.length],
      }));

  const mSettlements = allSettlements.filter(
    (s) => s.machineId === machine.id && inRange(s.date),
  );

  const partnerLedgers: MachinePartnerLedger[] = machine.partners.map((p) => {
    const ratio = p.sharePercent / 100;
    const grossIncomeShare = round2(totalIncome * ratio);
    const expenseShare = round2(totalExpense * ratio);
    const taxDeductionShare = round2(totalTaxDeduction * ratio);
    const netProfitShare = round2(netProfit * ratio);

    const pSettlements = mSettlements.filter(
      (s) => s.partnerName.toLowerCase() === p.name.toLowerCase(),
    );
    const paidToPartner = pSettlements
      .filter((s) => s.direction === 'paid_to_partner')
      .reduce((sum, s) => sum + s.amount, 0);
    const receivedFromPartner = pSettlements
      .filter((s) => s.direction === 'received_from_partner')
      .reduce((sum, s) => sum + s.amount, 0);

    const remainingBalance = round2(
      netProfitShare - paidToPartner + receivedFromPartner,
    );

    return {
      partnerName: p.name,
      phone: p.phone,
      sharePercent: p.sharePercent,
      grossIncomeShare,
      expenseShare,
      taxDeductionShare,
      netProfitShare,
      paidToPartner,
      receivedFromPartner,
      remainingBalance,
    };
  });

  return {
    machine,
    periodLabel,
    startDate,
    endDate,
    provisionalTaxRate,
    transactions: machineTxs,
    totalIncome: round2(totalIncome),
    totalExpense: round2(totalExpense),
    officialIncome: round2(officialIncome),
    officialExpense: round2(officialExpense),
    officialNetIncome: round2(officialNetIncome),
    officialNetExpense: round2(officialNetExpense),
    unofficialIncome: round2(unofficialIncome),
    unofficialExpense: round2(unofficialExpense),
    calculatedVat: round2(calculatedVat),
    deductibleVat: round2(deductibleVat),
    payableVat,
    officialTaxBase,
    provisionalTax,
    totalTaxDeduction,
    grossNetProfit,
    netProfit,
    profitMarginPercent,
    cariIncome: round2(cariIncome),
    cashIncome: round2(cashIncome),
    cariExpense: round2(cariExpense),
    cashExpense: round2(cashExpense),
    monthlySeries,
    expenseCategories: buildBreakdown(
      expenseCatMap,
      totalExpense,
      EXPENSE_PALETTE,
    ),
    incomeCategories: buildBreakdown(incomeCatMap, totalIncome, INCOME_PALETTE),
    partnerLedgers,
  };
}
