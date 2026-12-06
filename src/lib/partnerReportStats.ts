import { formatMonthLabel } from './format';
import {
  resolveReportPeriodRange,
  type ReportPeriodPreset,
} from './machineReportStats';
import type {
  FinanceTransaction,
  Machine,
  PartnerSettlement,
} from '../types/finance';

export interface PartnerMachineShareSummary {
  machine: Machine;
  sharePercent: number;
  machineIncome: number;
  machineExpense: number;
  machinePayableVat: number;
  machineProvisionalTax: number;
  machineTotalTax: number;
  machineGrossNetProfit: number;
  machineNetProfit: number;
  partnerIncomeShare: number;
  partnerExpenseShare: number;
  partnerTaxShare: number;
  partnerNetProfitShare: number;
  paidToPartner: number;
  receivedFromPartner: number;
  remainingBalance: number;
}

export interface PartnerMonthlyPoint {
  monthKey: string;
  shortLabel: string;
  fullLabel: string;
  partnerIncome: number;
  partnerExpense: number;
  partnerTax: number;
  partnerNetProfit: number;
}

export interface PartnerTransactionItem {
  tx: FinanceTransaction;
  machineName: string;
  machinePlate: string;
  sharePercent: number;
  partnerShareAmount: number;
}

export interface PartnerReportData {
  partnerName: string;
  periodLabel: string;
  provisionalTaxRate: number;
  machines: PartnerMachineShareSummary[];
  totalMachineIncome: number;
  totalMachineExpense: number;
  partnerIncomeShare: number;
  partnerExpenseShare: number;
  partnerTaxShare: number;
  partnerNetProfitShare: number;
  paidToPartner: number;
  receivedFromPartner: number;
  netPaidToPartner: number;
  netRemainingBalance: number;
  monthlySeries: PartnerMonthlyPoint[];
  transactions: PartnerTransactionItem[];
  settlements: PartnerSettlement[];
}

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

export function buildPartnerReportData(
  partnerName: string,
  allMachines: Machine[],
  allTransactions: FinanceTransaction[],
  allSettlements: PartnerSettlement[],
  provisionalTaxRate: number,
  preset: ReportPeriodPreset = 'all',
  customStart = '',
  customEnd = '',
): PartnerReportData {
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

  const partnerKey = partnerName.trim().toLowerCase();

  const partnerMachines: { machine: Machine; sharePercent: number }[] = [];
  for (const m of allMachines) {
    const p = m.partners.find(
      (item) => item.name.trim().toLowerCase() === partnerKey,
    );
    if (p) {
      partnerMachines.push({ machine: m, sharePercent: p.sharePercent });
    }
  }

  const shareByMachineId = new Map(
    partnerMachines.map((pm) => [pm.machine.id, pm]),
  );

  const partnerSettlements = allSettlements
    .filter(
      (s) =>
        s.partnerName.trim().toLowerCase() === partnerKey &&
        shareByMachineId.has(s.machineId) &&
        inRange(s.date),
    )
    .sort((a, b) => b.date.localeCompare(a.date));

  const monthlyMap = new Map<
    string,
    {
      partnerIncome: number;
      partnerExpense: number;
      machineBuckets: Map<
        string,
        {
          ratio: number;
          calcVat: number;
          dedVat: number;
          offNetIn: number;
          offNetOut: number;
        }
      >;
    }
  >();

  const machinesSummary: PartnerMachineShareSummary[] = partnerMachines.map(
    ({ machine, sharePercent }) => {
      const ratio = sharePercent / 100;
      const mTxs = allTransactions.filter(
        (t) =>
          t.machineId === machine.id &&
          (t.txType === 'income' || t.txType === 'expense') &&
          inRange(t.date),
      );

      let machineIncome = 0;
      let machineExpense = 0;
      let offNetIn = 0;
      let offNetOut = 0;
      let calcVat = 0;
      let dedVat = 0;

      for (const tx of mTxs) {
        const mKey = tx.date.slice(0, 7);
        let mRow = monthlyMap.get(mKey);
        if (!mRow) {
          mRow = {
            partnerIncome: 0,
            partnerExpense: 0,
            machineBuckets: new Map(),
          };
          monthlyMap.set(mKey, mRow);
        }
        let bucket = mRow.machineBuckets.get(machine.id);
        if (!bucket) {
          bucket = {
            ratio,
            calcVat: 0,
            dedVat: 0,
            offNetIn: 0,
            offNetOut: 0,
          };
          mRow.machineBuckets.set(machine.id, bucket);
        }

        if (tx.txType === 'income') {
          machineIncome += tx.grossAmount;
          mRow.partnerIncome += tx.grossAmount * ratio;
          if (tx.isOfficial) {
            offNetIn += tx.netAmount;
            calcVat += tx.vatAmount;
            bucket.offNetIn += tx.netAmount;
            bucket.calcVat += tx.vatAmount;
          }
        } else {
          machineExpense += tx.grossAmount;
          mRow.partnerExpense += tx.grossAmount * ratio;
          if (tx.isOfficial) {
            offNetOut += tx.netAmount;
            dedVat += tx.vatAmount;
            bucket.offNetOut += tx.netAmount;
            bucket.dedVat += tx.vatAmount;
          }
        }
      }

      const machinePayableVat = round2(Math.max(0, calcVat - dedVat));
      const taxBase = offNetIn - offNetOut;
      const machineProvisionalTax =
        taxBase > 0 ? round2((taxBase * provisionalTaxRate) / 100) : 0;
      const machineTotalTax = round2(machinePayableVat + machineProvisionalTax);
      const machineGrossNetProfit = round2(machineIncome - machineExpense);
      const machineNetProfit = round2(machineGrossNetProfit - machineTotalTax);

      const partnerIncomeShare = round2(machineIncome * ratio);
      const partnerExpenseShare = round2(machineExpense * ratio);
      const partnerTaxShare = round2(machineTotalTax * ratio);
      const partnerNetProfitShare = round2(machineNetProfit * ratio);

      const mSets = partnerSettlements.filter((s) => s.machineId === machine.id);
      const paidToPartner = round2(
        mSets
          .filter((s) => s.direction === 'paid_to_partner')
          .reduce((sum, s) => sum + s.amount, 0),
      );
      const receivedFromPartner = round2(
        mSets
          .filter((s) => s.direction === 'received_from_partner')
          .reduce((sum, s) => sum + s.amount, 0),
      );
      const remainingBalance = round2(
        partnerNetProfitShare - paidToPartner + receivedFromPartner,
      );

      return {
        machine,
        sharePercent,
        machineIncome: round2(machineIncome),
        machineExpense: round2(machineExpense),
        machinePayableVat,
        machineProvisionalTax,
        machineTotalTax,
        machineGrossNetProfit,
        machineNetProfit,
        partnerIncomeShare,
        partnerExpenseShare,
        partnerTaxShare,
        partnerNetProfitShare,
        paidToPartner,
        receivedFromPartner,
        remainingBalance,
      };
    },
  );

  const monthlySeries: PartnerMonthlyPoint[] = Array.from(monthlyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([monthKey, m]) => {
      let partnerTax = 0;
      for (const b of m.machineBuckets.values()) {
        const vat = Math.max(0, b.calcVat - b.dedVat);
        const base = b.offNetIn - b.offNetOut;
        const prov = base > 0 ? (base * provisionalTaxRate) / 100 : 0;
        partnerTax += (vat + prov) * b.ratio;
      }
      const pIn = round2(m.partnerIncome);
      const pOut = round2(m.partnerExpense);
      const pTax = round2(partnerTax);
      return {
        monthKey,
        shortLabel: formatShortMonth(monthKey),
        fullLabel: formatMonthLabel(monthKey),
        partnerIncome: pIn,
        partnerExpense: pOut,
        partnerTax: pTax,
        partnerNetProfit: round2(pIn - pOut - pTax),
      };
    });

  const transactions: PartnerTransactionItem[] = allTransactions
    .filter(
      (t) =>
        shareByMachineId.has(t.machineId) &&
        (t.txType === 'income' || t.txType === 'expense') &&
        inRange(t.date),
    )
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((tx) => {
      const info = shareByMachineId.get(tx.machineId)!;
      return {
        tx,
        machineName: info.machine.name,
        machinePlate: info.machine.plateOrSerial,
        sharePercent: info.sharePercent,
        partnerShareAmount: round2((tx.grossAmount * info.sharePercent) / 100),
      };
    });

  const totalMachineIncome = round2(
    machinesSummary.reduce((s, m) => s + m.machineIncome, 0),
  );
  const totalMachineExpense = round2(
    machinesSummary.reduce((s, m) => s + m.machineExpense, 0),
  );
  const partnerIncomeShare = round2(
    machinesSummary.reduce((s, m) => s + m.partnerIncomeShare, 0),
  );
  const partnerExpenseShare = round2(
    machinesSummary.reduce((s, m) => s + m.partnerExpenseShare, 0),
  );
  const partnerTaxShare = round2(
    machinesSummary.reduce((s, m) => s + m.partnerTaxShare, 0),
  );
  const partnerNetProfitShare = round2(
    machinesSummary.reduce((s, m) => s + m.partnerNetProfitShare, 0),
  );
  const paidToPartner = round2(
    machinesSummary.reduce((s, m) => s + m.paidToPartner, 0),
  );
  const receivedFromPartner = round2(
    machinesSummary.reduce((s, m) => s + m.receivedFromPartner, 0),
  );
  const netPaidToPartner = round2(paidToPartner - receivedFromPartner);
  const netRemainingBalance = round2(
    machinesSummary.reduce((s, m) => s + m.remainingBalance, 0),
  );

  return {
    partnerName,
    periodLabel,
    provisionalTaxRate,
    machines: machinesSummary,
    totalMachineIncome,
    totalMachineExpense,
    partnerIncomeShare,
    partnerExpenseShare,
    partnerTaxShare,
    partnerNetProfitShare,
    paidToPartner,
    receivedFromPartner,
    netPaidToPartner,
    netRemainingBalance,
    monthlySeries,
    transactions,
    settlements: partnerSettlements,
  };
}
