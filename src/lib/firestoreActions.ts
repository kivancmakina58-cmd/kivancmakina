import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  increment,
  type WriteBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { DEFAULT_CHART_OF_ACCOUNTS } from '../data/defaultChartOfAccounts';
import {
  addMonthsISO,
  buildChartAccountDocId,
  buildMachineSeedDocId,
  cleanAmount,
  sanitizeStr,
  splitGrossAmountWithVat,
  toTimestampMillis,
} from './format';
import {
  FIELD_LIMITS,
  type Account,
  type AccountType,
  type CariType,
  type ChartAccount,
  type ChartAccountAPType,
  type CheckDirection,
  type CheckInstrument,
  type CheckInstrumentType,
  type CheckStatus,
  type FinanceTransaction,
  type JournalBA,
  type JournalEntry,
  type JournalVoucherLineInput,
  type Loan,
  type LoanInstallment,
  type Machine,
  type MachinePartner,
  type MachineStatus,
  type NavTab,
  type PartnerSettlement,
  type Personnel,
  type PersonnelStatus,
  type PersonnelTransaction,
  type PersonnelTxKind,
  type SettlementDirection,
  type SettlementMode,
  type SubUserStatus,
  type TaxPayment,
  type TaxType,
  type TransactionType,
  type VatRate,
} from '../types/finance';

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function cleanPartners(partners: MachinePartner[]): MachinePartner[] {
  return partners.slice(0, 10).map((p) => ({
    name: sanitizeStr(p.name, FIELD_LIMITS.partnerName) || 'Ortak',
    sharePercent: round2(Math.min(100, Math.max(0.01, Number(p.sharePercent) || 0))),
    phone: sanitizeStr(p.phone || '', FIELD_LIMITS.phone),
  }));
}

// --- Machines ---

export interface MachineWriteInput {
  name: string;
  machineType: string;
  plateOrSerial: string;
  status: MachineStatus;
  hourlyRate: number;
  notes: string;
  cins1?: string;
  cins2?: string;
  shareRate?: number;
  seedKey?: string;
  isDeleted?: boolean;
  partners: MachinePartner[];
}

function buildMachineCorePayload(input: MachineWriteInput) {
  const cleanName = sanitizeStr(input.name, FIELD_LIMITS.machineName) || 'Makina';
  const cleanType =
    sanitizeStr(input.machineType || input.cins2 || input.cins1 || 'Diğer', FIELD_LIMITS.machineType) ||
    'Diğer';
  const cleanPlate =
    sanitizeStr(input.plateOrSerial || cleanName, FIELD_LIMITS.plateOrSerial) ||
    cleanName.slice(0, FIELD_LIMITS.plateOrSerial);
  const safeShare = Math.min(100, Math.max(0, Math.round(Number(input.shareRate ?? 100) || 0)));

  return {
    name: cleanName,
    machineType: cleanType,
    plateOrSerial: cleanPlate,
    status: input.status,
    hourlyRate: round2(Math.max(0, Number(input.hourlyRate) || 0)),
    notes: sanitizeStr(input.notes || '', FIELD_LIMITS.notes),
    cins1: sanitizeStr(input.cins1 || '', 50),
    cins2: sanitizeStr(input.cins2 || '', 50),
    shareRate: safeShare,
    seedKey: sanitizeStr(input.seedKey || '', 120),
    isDeleted: Boolean(input.isDeleted),
    partners: cleanPartners(input.partners),
  };
}

export async function createMachine(
  ownerId: string,
  input: MachineWriteInput,
) {
  const ref = doc(collection(db, 'machines'));
  const payload = {
    ownerId,
    ...buildMachineCorePayload(input),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(ref, payload);
    await batch.commit();
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `machines/${ref.id}`);
  }
}

export async function updateMachine(
  machineId: string,
  input: MachineWriteInput,
) {
  const ref = doc(db, 'machines', machineId);
  const payload = {
    ...buildMachineCorePayload(input),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.update(ref, payload);
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `machines/${machineId}`);
  }
}

export async function upsertSeedOrExistingMachine(
  ownerId: string,
  machine: Machine,
  input: MachineWriteInput,
) {
  const targetId =
    machine.isPersisted && machine.id
      ? machine.id
      : machine.seedKey
        ? buildMachineSeedDocId(ownerId, machine.seedKey)
        : '';

  if (!targetId) {
    return createMachine(ownerId, input);
  }

  const ref = doc(db, 'machines', targetId);
  const core = buildMachineCorePayload({
    ...input,
    seedKey: input.seedKey ?? machine.seedKey ?? '',
  });

  try {
    const snap = await getDoc(ref);
    const batch = writeBatch(db);
    if (snap.exists()) {
      batch.update(ref, {
        ...core,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(ref, {
        ownerId,
        ...core,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return targetId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `machines/${targetId}`);
  }
}

export async function setMachineStatus(
  ownerId: string,
  machine: Machine,
  nextStatus: MachineStatus,
) {
  return upsertSeedOrExistingMachine(ownerId, machine, {
    name: machine.name,
    machineType: machine.machineType,
    plateOrSerial: machine.plateOrSerial,
    status: nextStatus,
    hourlyRate: machine.hourlyRate,
    notes: machine.notes,
    cins1: machine.cins1 ?? '',
    cins2: machine.cins2 ?? '',
    shareRate: machine.shareRate ?? 100,
    seedKey: machine.seedKey ?? '',
    isDeleted: false,
    partners: machine.partners,
  });
}

export async function deleteMachineRecord(
  ownerId: string,
  machine: Machine,
  isSeedMachine: boolean,
) {
  if (isSeedMachine && machine.seedKey) {
    return upsertSeedOrExistingMachine(ownerId, machine, {
      name: machine.name,
      machineType: machine.machineType,
      plateOrSerial: machine.plateOrSerial,
      status: machine.status,
      hourlyRate: machine.hourlyRate,
      notes: machine.notes,
      cins1: machine.cins1 ?? '',
      cins2: machine.cins2 ?? '',
      shareRate: machine.shareRate ?? 100,
      seedKey: machine.seedKey,
      isDeleted: true,
      partners: machine.partners,
    });
  }

  const ref = doc(db, 'machines', machine.id);
  try {
    const batch = writeBatch(db);
    batch.delete(ref);
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `machines/${machine.id}`);
  }
}

export async function deleteMachine(machineId: string) {
  const ref = doc(db, 'machines', machineId);
  try {
    const batch = writeBatch(db);
    batch.delete(ref);
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `machines/${machineId}`);
  }
}

// --- Caris (Müşteri / Tedarikçi) ---

export async function createCari(
  ownerId: string,
  input: {
    name: string;
    cariType: CariType;
    phone: string;
    taxOffice: string;
    taxNumber: string;
    notes: string;
  },
) {
  const ref = doc(collection(db, 'caris'));
  try {
    const batch = writeBatch(db);
    batch.set(ref, {
      ownerId,
      name: sanitizeStr(input.name, FIELD_LIMITS.counterparty),
      cariType: input.cariType,
      phone: sanitizeStr(input.phone || '', FIELD_LIMITS.phone),
      taxOffice: sanitizeStr(input.taxOffice || '', FIELD_LIMITS.taxOffice),
      taxNumber: sanitizeStr(input.taxNumber || '', FIELD_LIMITS.taxNumber),
      notes: sanitizeStr(input.notes || '', FIELD_LIMITS.description),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `caris/${ref.id}`);
  }
}

export async function updateCari(
  cariId: string,
  input: {
    name: string;
    cariType: CariType;
    phone: string;
    taxOffice: string;
    taxNumber: string;
    notes: string;
  },
) {
  const ref = doc(db, 'caris', cariId);
  try {
    const batch = writeBatch(db);
    batch.update(ref, {
      name: sanitizeStr(input.name, FIELD_LIMITS.counterparty),
      cariType: input.cariType,
      phone: sanitizeStr(input.phone || '', FIELD_LIMITS.phone),
      taxOffice: sanitizeStr(input.taxOffice || '', FIELD_LIMITS.taxOffice),
      taxNumber: sanitizeStr(input.taxNumber || '', FIELD_LIMITS.taxNumber),
      notes: sanitizeStr(input.notes || '', FIELD_LIMITS.description),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `caris/${cariId}`);
  }
}

export async function deleteCari(cariId: string) {
  const ref = doc(db, 'caris', cariId);
  try {
    const batch = writeBatch(db);
    batch.delete(ref);
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `caris/${cariId}`);
  }
}

// --- Accounts ---

export async function createAccount(
  ownerId: string,
  input: {
    name: string;
    accountType: AccountType;
    bankName: string;
    ibanLast4: string;
    openingBalance: number;
  },
) {
  const ref = doc(collection(db, 'accounts'));
  const opening = round2(Number(input.openingBalance) || 0);
  const payload = {
    ownerId,
    name: sanitizeStr(input.name, FIELD_LIMITS.accountName),
    accountType: input.accountType,
    bankName: sanitizeStr(input.bankName || '', FIELD_LIMITS.bankName),
    ibanLast4: sanitizeStr(input.ibanLast4 || '', FIELD_LIMITS.ibanLast4),
    openingBalance: opening,
    currentBalance: opening,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(ref, payload);
    await batch.commit();
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `accounts/${ref.id}`);
  }
}

export async function updateAccountInfo(
  accountId: string,
  input: {
    name: string;
    accountType: AccountType;
    bankName: string;
    ibanLast4: string;
  },
) {
  const ref = doc(db, 'accounts', accountId);
  try {
    const batch = writeBatch(db);
    batch.update(ref, {
      name: sanitizeStr(input.name, FIELD_LIMITS.accountName),
      accountType: input.accountType,
      bankName: sanitizeStr(input.bankName || '', FIELD_LIMITS.bankName),
      ibanLast4: sanitizeStr(input.ibanLast4 || '', FIELD_LIMITS.ibanLast4),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `accounts/${accountId}`);
  }
}

export async function deleteAccount(accountId: string) {
  const ref = doc(db, 'accounts', accountId);
  try {
    const batch = writeBatch(db);
    batch.delete(ref);
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `accounts/${accountId}`);
  }
}

// --- Transactions ---

export async function createTransaction(
  ownerId: string,
  input: {
    txType: TransactionType;
    settlementMode: SettlementMode;
    category: string;
    accountId: string;
    targetAccountId: string;
    cariId: string;
    machineId: string;
    counterparty: string;
    isOfficial: boolean;
    invoiceNo: string;
    vatRate: VatRate;
    grossAmount: number;
    date: string;
    description: string;
  },
) {
  const ref = doc(collection(db, 'transactions'));
  const isTransfer = input.txType === 'transfer';
  const isCariSettle =
    input.txType === 'cari_collection' || input.txType === 'cari_payment';
  const isCariMode =
    (input.txType === 'income' || input.txType === 'expense') &&
    input.settlementMode === 'cari';

  const effectiveMode: SettlementMode = isCariMode ? 'cari' : 'cash_bank';
  const effectiveOfficial =
    isTransfer || isCariSettle ? false : input.isOfficial;
  const effectiveInvoiceNo = effectiveOfficial
    ? sanitizeStr(input.invoiceNo || '', FIELD_LIMITS.invoiceNo)
    : '';
  const { grossAmount, netAmount, vatAmount, effectiveVatRate } =
    splitGrossAmountWithVat(input.grossAmount, effectiveOfficial, input.vatRate);

  const defaultCategory = isTransfer
    ? 'Virman'
    : input.txType === 'cari_collection'
      ? 'Cariden Tahsilat'
      : input.txType === 'cari_payment'
        ? 'Cariye Ödeme'
        : input.category;

  const payload = {
    ownerId,
    txType: input.txType,
    settlementMode: effectiveMode,
    category: sanitizeStr(defaultCategory, FIELD_LIMITS.category),
    accountId: isCariMode ? '' : input.accountId,
    targetAccountId: isTransfer ? input.targetAccountId : '',
    cariId: input.cariId || '',
    machineId: isTransfer ? '' : input.machineId || '',
    counterparty: sanitizeStr(input.counterparty || '', FIELD_LIMITS.counterparty),
    isOfficial: effectiveOfficial,
    invoiceNo: effectiveInvoiceNo,
    vatRate: effectiveVatRate,
    grossAmount,
    netAmount,
    vatAmount,
    date: input.date,
    description: sanitizeStr(input.description || '', FIELD_LIMITS.description),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(ref, payload);

    if (!isCariMode && input.accountId) {
      const srcRef = doc(db, 'accounts', input.accountId);
      if (input.txType === 'income' || input.txType === 'cari_collection') {
        batch.update(srcRef, {
          currentBalance: increment(grossAmount),
          updatedAt: serverTimestamp(),
        });
      } else if (
        input.txType === 'expense' ||
        input.txType === 'cari_payment'
      ) {
        batch.update(srcRef, {
          currentBalance: increment(-grossAmount),
          updatedAt: serverTimestamp(),
        });
      } else if (isTransfer && input.targetAccountId) {
        batch.update(srcRef, {
          currentBalance: increment(-grossAmount),
          updatedAt: serverTimestamp(),
        });
        const dstRef = doc(db, 'accounts', input.targetAccountId);
        batch.update(dstRef, {
          currentBalance: increment(grossAmount),
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `transactions/${ref.id}`);
  }
}

export async function updateTransaction(
  existingTx: FinanceTransaction,
  accountsById: Map<string, Account>,
  input: {
    settlementMode: SettlementMode;
    accountId: string;
    category: string;
    machineId: string;
    cariId: string;
    counterparty: string;
    isOfficial: boolean;
    invoiceNo: string;
    vatRate: VatRate;
    grossAmount: number;
    date: string;
    description: string;
  },
) {
  const ref = doc(db, 'transactions', existingTx.id);
  const isTransfer = existingTx.txType === 'transfer';
  const isCariSettle =
    existingTx.txType === 'cari_collection' ||
    existingTx.txType === 'cari_payment';
  const effectiveOfficial =
    isTransfer || isCariSettle ? false : input.isOfficial;
  const effectiveInvoiceNo = effectiveOfficial
    ? sanitizeStr(input.invoiceNo || '', FIELD_LIMITS.invoiceNo)
    : '';
  const { grossAmount, netAmount, vatAmount, effectiveVatRate } =
    splitGrossAmountWithVat(input.grossAmount, effectiveOfficial, input.vatRate);

  const oldMode: SettlementMode =
    existingTx.settlementMode ??
    (existingTx.accountId === '' && existingTx.cariId ? 'cari' : 'cash_bank');
  const newMode: SettlementMode =
    isTransfer || isCariSettle ? 'cash_bank' : input.settlementMode;

  const oldAccountId = oldMode === 'cari' ? '' : existingTx.accountId;
  const newAccountId = isTransfer
    ? existingTx.accountId
    : newMode === 'cari'
      ? ''
      : input.accountId;

  const delta = round2(grossAmount - existingTx.grossAmount);
  const sign =
    existingTx.txType === 'income' || existingTx.txType === 'cari_collection'
      ? 1
      : -1;

  try {
    const batch = writeBatch(db);
    batch.update(ref, {
      settlementMode: newMode,
      accountId: newAccountId,
      category: sanitizeStr(input.category, FIELD_LIMITS.category),
      machineId: isTransfer ? '' : input.machineId || '',
      cariId: isTransfer ? '' : input.cariId || '',
      counterparty: sanitizeStr(input.counterparty || '', FIELD_LIMITS.counterparty),
      isOfficial: effectiveOfficial,
      invoiceNo: effectiveInvoiceNo,
      vatRate: effectiveVatRate,
      grossAmount,
      netAmount,
      vatAmount,
      date: input.date,
      description: sanitizeStr(input.description || '', FIELD_LIMITS.description),
      updatedAt: serverTimestamp(),
    });

    if (isTransfer) {
      if (delta !== 0) {
        if (existingTx.accountId && accountsById.has(existingTx.accountId)) {
          batch.update(doc(db, 'accounts', existingTx.accountId), {
            currentBalance: increment(-delta),
            updatedAt: serverTimestamp(),
          });
        }
        if (
          existingTx.targetAccountId &&
          accountsById.has(existingTx.targetAccountId)
        ) {
          batch.update(doc(db, 'accounts', existingTx.targetAccountId), {
            currentBalance: increment(delta),
            updatedAt: serverTimestamp(),
          });
        }
      }
    } else if (oldAccountId === newAccountId) {
      if (newAccountId && delta !== 0 && accountsById.has(newAccountId)) {
        batch.update(doc(db, 'accounts', newAccountId), {
          currentBalance: increment(round2(sign * delta)),
          updatedAt: serverTimestamp(),
        });
      }
    } else {
      if (oldAccountId && accountsById.has(oldAccountId)) {
        batch.update(doc(db, 'accounts', oldAccountId), {
          currentBalance: increment(round2(-sign * existingTx.grossAmount)),
          updatedAt: serverTimestamp(),
        });
      }
      if (newAccountId && accountsById.has(newAccountId)) {
        batch.update(doc(db, 'accounts', newAccountId), {
          currentBalance: increment(round2(sign * grossAmount)),
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `transactions/${existingTx.id}`);
  }
}

export async function deleteTransaction(
  tx: FinanceTransaction,
  accountsById: Map<string, Account>,
) {
  const ref = doc(db, 'transactions', tx.id);
  const isCariMode = tx.settlementMode === 'cari';

  try {
    const batch = writeBatch(db);
    batch.delete(ref);

    if (!isCariMode && tx.accountId && accountsById.has(tx.accountId)) {
      const srcRef = doc(db, 'accounts', tx.accountId);
      const isInbound =
        tx.txType === 'income' || tx.txType === 'cari_collection';
      const reverseDelta = isInbound ? -tx.grossAmount : tx.grossAmount;
      batch.update(srcRef, {
        currentBalance: increment(round2(reverseDelta)),
        updatedAt: serverTimestamp(),
      });
    }

    if (
      tx.txType === 'transfer' &&
      tx.targetAccountId &&
      accountsById.has(tx.targetAccountId)
    ) {
      const dstRef = doc(db, 'accounts', tx.targetAccountId);
      batch.update(dstRef, {
        currentBalance: increment(round2(-tx.grossAmount)),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `transactions/${tx.id}`);
  }
}

// --- Partner Settlements ---

export async function createPartnerSettlement(
  ownerId: string,
  input: {
    machineId: string;
    partnerName: string;
    direction: SettlementDirection;
    amount: number;
    accountId: string;
    date: string;
    description: string;
  },
) {
  const ref = doc(collection(db, 'partnerSettlements'));
  const amount = round2(Math.max(0.01, Number(input.amount) || 0));

  try {
    const batch = writeBatch(db);
    batch.set(ref, {
      ownerId,
      machineId: input.machineId,
      partnerName: sanitizeStr(input.partnerName, FIELD_LIMITS.partnerName),
      direction: input.direction,
      amount,
      accountId: input.accountId,
      date: input.date,
      description: sanitizeStr(input.description || '', FIELD_LIMITS.description),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const accRef = doc(db, 'accounts', input.accountId);
    const delta = input.direction === 'paid_to_partner' ? -amount : amount;
    batch.update(accRef, {
      currentBalance: increment(delta),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `partnerSettlements/${ref.id}`);
  }
}

export async function updatePartnerSettlement(
  existing: PartnerSettlement,
  accountsById: Map<string, Account>,
  input: {
    partnerName: string;
    direction: SettlementDirection;
    amount: number;
    date: string;
    description: string;
  },
) {
  const ref = doc(db, 'partnerSettlements', existing.id);
  const newAmount = round2(Math.max(0.01, Number(input.amount) || 0));
  const oldSigned =
    existing.direction === 'paid_to_partner'
      ? -existing.amount
      : existing.amount;
  const newSigned =
    input.direction === 'paid_to_partner' ? -newAmount : newAmount;
  const delta = round2(newSigned - oldSigned);

  try {
    const batch = writeBatch(db);
    batch.update(ref, {
      partnerName: sanitizeStr(input.partnerName, FIELD_LIMITS.partnerName),
      direction: input.direction,
      amount: newAmount,
      date: input.date,
      description: sanitizeStr(input.description || '', FIELD_LIMITS.description),
      updatedAt: serverTimestamp(),
    });

    if (delta !== 0 && accountsById.has(existing.accountId)) {
      const accRef = doc(db, 'accounts', existing.accountId);
      batch.update(accRef, {
        currentBalance: increment(delta),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `partnerSettlements/${existing.id}`);
  }
}

export async function deletePartnerSettlement(
  settlementId: string,
  accountId: string,
  direction: SettlementDirection,
  amount: number,
  accountsById: Map<string, Account>,
) {
  const ref = doc(db, 'partnerSettlements', settlementId);
  try {
    const batch = writeBatch(db);
    batch.delete(ref);

    if (accountsById.has(accountId)) {
      const accRef = doc(db, 'accounts', accountId);
      const reverseDelta = direction === 'paid_to_partner' ? amount : -amount;
      batch.update(accRef, {
        currentBalance: increment(round2(reverseDelta)),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `partnerSettlements/${settlementId}`);
  }
}

// --- Tax Payments ---

export async function createTaxPayment(
  ownerId: string,
  input: {
    taxType: TaxType;
    periodLabel: string;
    amount: number;
    accountId: string;
    date: string;
    receiptNo: string;
    notes: string;
  },
) {
  const ref = doc(collection(db, 'taxPayments'));
  const amount = round2(Math.max(0.01, Number(input.amount) || 0));

  try {
    const batch = writeBatch(db);
    batch.set(ref, {
      ownerId,
      taxType: input.taxType,
      periodLabel: sanitizeStr(input.periodLabel, FIELD_LIMITS.periodLabel),
      amount,
      accountId: input.accountId,
      date: input.date,
      receiptNo: sanitizeStr(input.receiptNo || '', FIELD_LIMITS.receiptNo),
      notes: sanitizeStr(input.notes || '', FIELD_LIMITS.description),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const accRef = doc(db, 'accounts', input.accountId);
    batch.update(accRef, {
      currentBalance: increment(-amount),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `taxPayments/${ref.id}`);
  }
}

export async function updateTaxPayment(
  existing: TaxPayment,
  accountsById: Map<string, Account>,
  input: {
    taxType: TaxType;
    periodLabel: string;
    amount: number;
    date: string;
    receiptNo: string;
    notes: string;
  },
) {
  const ref = doc(db, 'taxPayments', existing.id);
  const newAmount = round2(Math.max(0.01, Number(input.amount) || 0));
  const delta = round2(existing.amount - newAmount);

  try {
    const batch = writeBatch(db);
    batch.update(ref, {
      taxType: input.taxType,
      periodLabel: sanitizeStr(input.periodLabel, FIELD_LIMITS.periodLabel),
      amount: newAmount,
      date: input.date,
      receiptNo: sanitizeStr(input.receiptNo || '', FIELD_LIMITS.receiptNo),
      notes: sanitizeStr(input.notes || '', FIELD_LIMITS.description),
      updatedAt: serverTimestamp(),
    });

    if (delta !== 0 && accountsById.has(existing.accountId)) {
      const accRef = doc(db, 'accounts', existing.accountId);
      batch.update(accRef, {
        currentBalance: increment(delta),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `taxPayments/${existing.id}`);
  }
}

export async function deleteTaxPayment(
  paymentId: string,
  accountId: string,
  amount: number,
  accountsById: Map<string, Account>,
) {
  const ref = doc(db, 'taxPayments', paymentId);
  try {
    const batch = writeBatch(db);
    batch.delete(ref);

    if (accountsById.has(accountId)) {
      const accRef = doc(db, 'accounts', accountId);
      batch.update(accRef, {
        currentBalance: increment(round2(amount)),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `taxPayments/${paymentId}`);
  }
}

// --- Checks & Promissory Notes ---

export async function createCheck(
  ownerId: string,
  input: {
    instrumentType: CheckInstrumentType;
    direction: CheckDirection;
    cariId: string;
    partyName: string;
    bankName: string;
    serialNumber: string;
    amount: number;
    issueDate: string;
    dueDate: string;
    machineId: string;
    notes: string;
  },
) {
  const ref = doc(collection(db, 'checks'));
  const amount = round2(Math.max(0.01, Number(input.amount) || 0));

  try {
    const batch = writeBatch(db);
    batch.set(ref, {
      ownerId,
      instrumentType: input.instrumentType,
      direction: input.direction,
      cariId: input.cariId || '',
      partyName: sanitizeStr(input.partyName, FIELD_LIMITS.counterparty),
      bankName: sanitizeStr(input.bankName || '', FIELD_LIMITS.bankName),
      serialNumber: sanitizeStr(input.serialNumber || '', FIELD_LIMITS.serialNumber),
      amount,
      issueDate: input.issueDate,
      dueDate: input.dueDate,
      status: 'portfolio',
      machineId: input.machineId || '',
      settledAccountId: '',
      settledDate: '',
      notes: sanitizeStr(input.notes || '', FIELD_LIMITS.description),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `checks/${ref.id}`);
  }
}

export async function settleCheck(
  check: CheckInstrument,
  input: {
    status: CheckStatus;
    settledAccountId: string;
    settledDate: string;
    notes: string;
  },
) {
  const ref = doc(db, 'checks', check.id);
  try {
    const batch = writeBatch(db);
    batch.update(ref, {
      status: input.status,
      settledAccountId:
        input.status === 'collected' || input.status === 'paid'
          ? input.settledAccountId
          : '',
      settledDate: input.settledDate || '',
      notes: sanitizeStr(input.notes || check.notes, FIELD_LIMITS.description),
      updatedAt: serverTimestamp(),
    });

    if (input.status === 'collected' && input.settledAccountId) {
      const accRef = doc(db, 'accounts', input.settledAccountId);
      batch.update(accRef, {
        currentBalance: increment(check.amount),
        updatedAt: serverTimestamp(),
      });
    } else if (input.status === 'paid' && input.settledAccountId) {
      const accRef = doc(db, 'accounts', input.settledAccountId);
      batch.update(accRef, {
        currentBalance: increment(-check.amount),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `checks/${check.id}`);
  }
}

export async function updateCheckPortfolio(
  checkId: string,
  input: {
    instrumentType: CheckInstrumentType;
    direction: CheckDirection;
    cariId: string;
    partyName: string;
    bankName: string;
    serialNumber: string;
    amount: number;
    issueDate: string;
    dueDate: string;
    machineId: string;
    notes: string;
  },
) {
  const ref = doc(db, 'checks', checkId);
  const amount = round2(Math.max(0.01, Number(input.amount) || 0));

  try {
    const batch = writeBatch(db);
    batch.update(ref, {
      instrumentType: input.instrumentType,
      direction: input.direction,
      cariId: input.cariId || '',
      partyName: sanitizeStr(input.partyName, FIELD_LIMITS.counterparty),
      bankName: sanitizeStr(input.bankName || '', FIELD_LIMITS.bankName),
      serialNumber: sanitizeStr(input.serialNumber || '', FIELD_LIMITS.serialNumber),
      amount,
      issueDate: input.issueDate,
      dueDate: input.dueDate,
      machineId: input.machineId || '',
      notes: sanitizeStr(input.notes || '', FIELD_LIMITS.description),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `checks/${checkId}`);
  }
}

export async function deleteCheck(
  check: CheckInstrument,
  accountsById: Map<string, Account>,
) {
  const ref = doc(db, 'checks', check.id);
  try {
    const batch = writeBatch(db);
    batch.delete(ref);

    if (
      (check.status === 'collected' || check.status === 'paid') &&
      check.settledAccountId &&
      accountsById.has(check.settledAccountId)
    ) {
      const accRef = doc(db, 'accounts', check.settledAccountId);
      const reverseDelta =
        check.status === 'collected' ? -check.amount : check.amount;
      batch.update(accRef, {
        currentBalance: increment(round2(reverseDelta)),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `checks/${check.id}`);
  }
}

// --- Loans & Installments ---

export async function createLoanWithSchedule(
  ownerId: string,
  input: {
    name: string;
    bankName: string;
    machineId: string;
    principalAmount: number;
    totalRepayment: number;
    installmentCount: number;
    startDate: string;
  },
) {
  const loanRef = doc(collection(db, 'loans'));
  const count = Math.min(120, Math.max(1, Math.round(input.installmentCount)));
  const principal = round2(Math.max(1, Number(input.principalAmount) || 0));
  const totalRepayment = round2(Math.max(1, Number(input.totalRepayment) || 0));
  const monthlyAmount = round2(totalRepayment / count);

  try {
    const batch = writeBatch(db);
    batch.set(loanRef, {
      ownerId,
      name: sanitizeStr(input.name, FIELD_LIMITS.counterparty),
      bankName: sanitizeStr(input.bankName, FIELD_LIMITS.bankName),
      machineId: input.machineId || '',
      principalAmount: principal,
      totalRepayment,
      installmentCount: count,
      paidCount: 0,
      monthlyAmount,
      startDate: input.startDate,
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    let allocated = 0;
    for (let i = 1; i <= count; i++) {
      const instRef = doc(collection(db, 'loanInstallments'));
      const amount =
        i === count ? round2(totalRepayment - allocated) : monthlyAmount;
      allocated = round2(allocated + amount);

      batch.set(instRef, {
        ownerId,
        loanId: loanRef.id,
        installmentNo: i,
        dueDate: addMonthsISO(input.startDate, i - 1),
        amount: Math.max(0.01, amount),
        status: 'pending',
        paidDate: '',
        accountId: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return loanRef.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `loans/${loanRef.id}`);
  }
}

export async function payLoanInstallment(
  ownerId: string,
  loan: Loan,
  installment: LoanInstallment,
  input: {
    accountId: string;
    paidDate: string;
    recordAsMachineExpense: boolean;
  },
) {
  const instRef = doc(db, 'loanInstallments', installment.id);
  const loanRef = doc(db, 'loans', loan.id);
  const accRef = doc(db, 'accounts', input.accountId);
  const nextPaidCount = Math.min(loan.installmentCount, loan.paidCount + 1);
  const nextStatus = nextPaidCount >= loan.installmentCount ? 'completed' : 'active';

  try {
    const batch = writeBatch(db);
    batch.update(instRef, {
      status: 'paid',
      paidDate: input.paidDate,
      accountId: input.accountId,
      updatedAt: serverTimestamp(),
    });

    batch.update(loanRef, {
      paidCount: nextPaidCount,
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });

    batch.update(accRef, {
      currentBalance: increment(-installment.amount),
      updatedAt: serverTimestamp(),
    });

    if (input.recordAsMachineExpense) {
      const txRef = doc(collection(db, 'transactions'));
      batch.set(txRef, {
        ownerId,
        txType: 'expense',
        settlementMode: 'cash_bank',
        category: 'Kredi Taksit Ödemesi',
        accountId: input.accountId,
        targetAccountId: '',
        cariId: '',
        machineId: loan.machineId || '',
        counterparty: sanitizeStr(loan.bankName, FIELD_LIMITS.counterparty),
        isOfficial: false,
        invoiceNo: '',
        vatRate: 0,
        grossAmount: installment.amount,
        netAmount: installment.amount,
        vatAmount: 0,
        date: input.paidDate,
        description: sanitizeStr(
          `${loan.name} · ${installment.installmentNo}/${loan.installmentCount} Taksit`,
          FIELD_LIMITS.description,
        ),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `loanInstallments/${installment.id}`);
  }
}

export async function updateLoanInfo(
  loanId: string,
  input: {
    name: string;
    bankName: string;
    machineId: string;
  },
) {
  const ref = doc(db, 'loans', loanId);
  try {
    const batch = writeBatch(db);
    batch.update(ref, {
      name: sanitizeStr(input.name, FIELD_LIMITS.counterparty),
      bankName: sanitizeStr(input.bankName, FIELD_LIMITS.bankName),
      machineId: input.machineId || '',
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `loans/${loanId}`);
  }
}

export async function updateLoanInstallment(
  installmentId: string,
  input: {
    dueDate: string;
    amount: number;
  },
) {
  const ref = doc(db, 'loanInstallments', installmentId);
  const amount = round2(Math.max(0.01, Number(input.amount) || 0));
  try {
    const batch = writeBatch(db);
    batch.update(ref, {
      dueDate: input.dueDate,
      amount,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `loanInstallments/${installmentId}`);
  }
}

export async function revertLoanInstallment(
  loan: Loan,
  installment: LoanInstallment,
  accountsById: Map<string, Account>,
) {
  const instRef = doc(db, 'loanInstallments', installment.id);
  const loanRef = doc(db, 'loans', loan.id);
  const nextPaidCount = Math.max(0, loan.paidCount - 1);

  try {
    const batch = writeBatch(db);
    batch.update(instRef, {
      status: 'pending',
      paidDate: '',
      accountId: '',
      updatedAt: serverTimestamp(),
    });

    batch.update(loanRef, {
      paidCount: nextPaidCount,
      status: 'active',
      updatedAt: serverTimestamp(),
    });

    if (installment.accountId && accountsById.has(installment.accountId)) {
      const accRef = doc(db, 'accounts', installment.accountId);
      batch.update(accRef, {
        currentBalance: increment(round2(installment.amount)),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `loanInstallments/${installment.id}`);
  }
}

export async function deleteLoanWithInstallments(
  loanId: string,
  installments: LoanInstallment[],
) {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'loans', loanId));
    for (const inst of installments) {
      batch.delete(doc(db, 'loanInstallments', inst.id));
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `loans/${loanId}`);
  }
}

// --- Bank Statement Excel Import ---

export type BankImportActionInput =
  | {
      kind: 'cari';
      date: string;
      signedAmount: number;
      description: string;
      cariId: string;
      cariName: string;
      machineId: string;
    }
  | {
      kind: 'direct';
      date: string;
      signedAmount: number;
      description: string;
      category: string;
      machineId: string;
      cariId: string;
      counterparty: string;
      isOfficial: boolean;
      invoiceNo: string;
      vatRate: VatRate;
    }
  | {
      kind: 'check_existing';
      date: string;
      description: string;
      check: CheckInstrument;
    }
  | {
      kind: 'check_new';
      date: string;
      signedAmount: number;
      description: string;
      instrumentType: CheckInstrumentType;
      cariId: string;
      partyName: string;
      bankName: string;
      serialNumber: string;
      machineId: string;
    }
  | {
      kind: 'loan_installment';
      date: string;
      signedAmount: number;
      description: string;
      loan: Loan;
      installment: LoanInstallment;
      recordAsExpense: boolean;
    };

export async function importBankStatementRows(
  ownerId: string,
  bankAccountId: string,
  items: BankImportActionInput[],
) {
  if (!bankAccountId || items.length === 0) return 0;

  const CHUNK_SIZE = 150;
  let processed = 0;
  const seenInstallmentIds = new Set<string>();
  const runningPaidCountByLoan = new Map<string, number>();

  try {
    for (let offset = 0; offset < items.length; offset += CHUNK_SIZE) {
      const chunk = items.slice(offset, offset + CHUNK_SIZE);
      const batch = writeBatch(db);
      let accountDelta = 0;
      const chunkLoanIncrements = new Map<string, { loan: Loan; count: number }>();

      for (const item of chunk) {
        if (item.kind === 'cari') {
          const absAmount = round2(Math.abs(item.signedAmount));
          if (absAmount <= 0 || !item.cariId) continue;
          const isInbound = item.signedAmount > 0;
          const txRef = doc(collection(db, 'transactions'));
          batch.set(txRef, {
            ownerId,
            txType: isInbound ? 'cari_collection' : 'cari_payment',
            settlementMode: 'cash_bank',
            category: isInbound ? 'Cariden Tahsilat' : 'Cariye Ödeme',
            accountId: bankAccountId,
            targetAccountId: '',
            cariId: item.cariId,
            machineId: item.machineId || '',
            counterparty: sanitizeStr(item.cariName, FIELD_LIMITS.counterparty),
            isOfficial: false,
            invoiceNo: '',
            vatRate: 0,
            grossAmount: absAmount,
            netAmount: absAmount,
            vatAmount: 0,
            date: item.date,
            description: sanitizeStr(item.description || '', FIELD_LIMITS.description),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          accountDelta = round2(
            accountDelta + (isInbound ? absAmount : -absAmount),
          );
          processed += 1;
        } else if (item.kind === 'direct') {
          const absAmount = round2(Math.abs(item.signedAmount));
          if (absAmount <= 0) continue;
          const isInbound = item.signedAmount > 0;
          const { grossAmount, netAmount, vatAmount, effectiveVatRate } =
            splitGrossAmountWithVat(absAmount, item.isOfficial, item.vatRate);
          const txRef = doc(collection(db, 'transactions'));
          batch.set(txRef, {
            ownerId,
            txType: isInbound ? 'income' : 'expense',
            settlementMode: 'cash_bank',
            category: sanitizeStr(
              item.category || (isInbound ? 'Diğer Gelir' : 'Diğer Gider'),
              FIELD_LIMITS.category,
            ),
            accountId: bankAccountId,
            targetAccountId: '',
            cariId: item.cariId || '',
            machineId: item.machineId || '',
            counterparty: sanitizeStr(item.counterparty || '', FIELD_LIMITS.counterparty),
            isOfficial: item.isOfficial,
            invoiceNo: item.isOfficial
              ? sanitizeStr(item.invoiceNo || '', FIELD_LIMITS.invoiceNo)
              : '',
            vatRate: effectiveVatRate,
            grossAmount,
            netAmount,
            vatAmount,
            date: item.date,
            description: sanitizeStr(item.description || '', FIELD_LIMITS.description),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          accountDelta = round2(
            accountDelta + (isInbound ? grossAmount : -grossAmount),
          );
          processed += 1;
        } else if (item.kind === 'check_existing') {
          const nextStatus: CheckStatus =
            item.check.direction === 'receivable' ? 'collected' : 'paid';
          const chkRef = doc(db, 'checks', item.check.id);
          batch.update(chkRef, {
            status: nextStatus,
            settledAccountId: bankAccountId,
            settledDate: item.date,
            notes: sanitizeStr(
              item.description || item.check.notes,
              FIELD_LIMITS.description,
            ),
            updatedAt: serverTimestamp(),
          });
          accountDelta = round2(
            accountDelta +
              (item.check.direction === 'receivable'
                ? item.check.amount
                : -item.check.amount),
          );
          processed += 1;
        } else if (item.kind === 'check_new') {
          const absAmount = round2(Math.abs(item.signedAmount));
          if (absAmount <= 0 || !item.partyName.trim()) continue;
          const isInbound = item.signedAmount > 0;
          const chkRef = doc(collection(db, 'checks'));
          batch.set(chkRef, {
            ownerId,
            instrumentType: item.instrumentType,
            direction: isInbound ? 'receivable' : 'payable',
            cariId: item.cariId || '',
            partyName: sanitizeStr(item.partyName, FIELD_LIMITS.counterparty),
            bankName: sanitizeStr(item.bankName || '', FIELD_LIMITS.bankName),
            serialNumber: sanitizeStr(
              item.serialNumber || '',
              FIELD_LIMITS.serialNumber,
            ),
            amount: absAmount,
            issueDate: item.date,
            dueDate: item.date,
            status: isInbound ? 'collected' : 'paid',
            machineId: item.machineId || '',
            settledAccountId: bankAccountId,
            settledDate: item.date,
            notes: sanitizeStr(item.description || '', FIELD_LIMITS.description),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          accountDelta = round2(
            accountDelta + (isInbound ? absAmount : -absAmount),
          );
          processed += 1;
        } else if (item.kind === 'loan_installment') {
          const absAmount = round2(Math.abs(item.signedAmount));
          if (
            absAmount <= 0 ||
            item.installment.status !== 'pending' ||
            seenInstallmentIds.has(item.installment.id)
          ) {
            continue;
          }
          seenInstallmentIds.add(item.installment.id);

          const instRef = doc(db, 'loanInstallments', item.installment.id);
          batch.update(instRef, {
            status: 'paid',
            paidDate: item.date,
            accountId: bankAccountId,
            updatedAt: serverTimestamp(),
          });

          const existingInc = chunkLoanIncrements.get(item.loan.id);
          if (existingInc) {
            existingInc.count += 1;
          } else {
            chunkLoanIncrements.set(item.loan.id, { loan: item.loan, count: 1 });
          }

          if (item.recordAsExpense) {
            const txRef = doc(collection(db, 'transactions'));
            batch.set(txRef, {
              ownerId,
              txType: 'expense',
              settlementMode: 'cash_bank',
              category: 'Kredi Taksit Ödemesi',
              accountId: bankAccountId,
              targetAccountId: '',
              cariId: '',
              machineId: item.loan.machineId || '',
              counterparty: sanitizeStr(
                item.loan.bankName,
                FIELD_LIMITS.counterparty,
              ),
              isOfficial: false,
              invoiceNo: '',
              vatRate: 0,
              grossAmount: absAmount,
              netAmount: absAmount,
              vatAmount: 0,
              date: item.date,
              description: sanitizeStr(
                item.description ||
                  `${item.loan.name} · ${item.installment.installmentNo}/${item.loan.installmentCount} Taksit`,
                FIELD_LIMITS.description,
              ),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }

          accountDelta = round2(accountDelta - absAmount);
          processed += 1;
        }
      }

      for (const { loan, count } of chunkLoanIncrements.values()) {
        const basePaid = runningPaidCountByLoan.get(loan.id) ?? loan.paidCount;
        const nextPaidCount = Math.min(loan.installmentCount, basePaid + count);
        runningPaidCountByLoan.set(loan.id, nextPaidCount);
        const nextStatus =
          nextPaidCount >= loan.installmentCount ? 'completed' : 'active';
        batch.update(doc(db, 'loans', loan.id), {
          paidCount: nextPaidCount,
          status: nextStatus,
          updatedAt: serverTimestamp(),
        });
      }

      if (accountDelta !== 0) {
        batch.update(doc(db, 'accounts', bankAccountId), {
          currentBalance: increment(accountDelta),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
    }

    return processed;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'transactions/bank-import');
    return 0;
  }
}

// --- Sub-User Grants (Alt Kullanıcı Yetkilendirme) ---

export async function saveSubUserGrant(
  ownerId: string,
  input: {
    isNew: boolean;
    email: string;
    displayName: string;
    roleTitle: string;
    idPrefix?: string;
    status: SubUserStatus;
    allowedTabs: NavTab[];
    allowedReports?: import('../types/finance').ReportSubPageId[];
    canCreate: boolean;
    canEdit: boolean;
    canDelete: boolean;
    canExportPdf: boolean;
    notes: string;
  },
) {
  const emailLower = sanitizeStr(input.email, FIELD_LIMITS.email).toLowerCase();
  const ref = doc(db, 'subUserGrants', emailLower);
  const safeTabs: NavTab[] =
    input.allowedTabs.length > 0 ? input.allowedTabs : ['data_entry'];
  const validReportIds = new Set([
    'cari_bakiye',
    'cari_hareketler',
    'gelir_gider_kdvli',
    'gelir_gider_kdvsiz',
    'gelir_gider_detay_kdvli',
    'gelir_gider_detay_kdvsiz',
    'gelir_gider_detay_kdv',
    'ortak_makina',
    'vadeli_ba',
    'nakit_akisi',
  ]);
  const safeReports = safeTabs.includes('reports')
    ? Array.from(
        new Set(
          (input.allowedReports ?? []).filter((r) => validReportIds.has(r)),
        ),
      )
    : [];
  const safeIdPrefix = sanitizeStr(input.idPrefix || '', FIELD_LIMITS.idPrefix);

  try {
    const batch = writeBatch(db);
    if (input.isNew) {
      batch.set(ref, {
        ownerId,
        email: emailLower,
        displayName: sanitizeStr(input.displayName, FIELD_LIMITS.displayName),
        roleTitle: sanitizeStr(input.roleTitle, FIELD_LIMITS.roleTitle),
        idPrefix: safeIdPrefix,
        status: input.status,
        allowedTabs: safeTabs,
        allowedReports: safeReports,
        canCreate: Boolean(input.canCreate),
        canEdit: Boolean(input.canEdit),
        canDelete: Boolean(input.canDelete),
        canExportPdf: Boolean(input.canExportPdf),
        notes: sanitizeStr(input.notes || '', FIELD_LIMITS.description),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(ref, {
        displayName: sanitizeStr(input.displayName, FIELD_LIMITS.displayName),
        roleTitle: sanitizeStr(input.roleTitle, FIELD_LIMITS.roleTitle),
        idPrefix: safeIdPrefix,
        status: input.status,
        allowedTabs: safeTabs,
        allowedReports: safeReports,
        canCreate: Boolean(input.canCreate),
        canEdit: Boolean(input.canEdit),
        canDelete: Boolean(input.canDelete),
        canExportPdf: Boolean(input.canExportPdf),
        notes: sanitizeStr(input.notes || '', FIELD_LIMITS.description),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return emailLower;
  } catch (err) {
    handleFirestoreError(
      err,
      input.isNew ? OperationType.CREATE : OperationType.UPDATE,
      `subUserGrants/${emailLower}`,
    );
  }
}

export async function deleteSubUserGrant(emailLower: string) {
  const id = emailLower.trim().toLowerCase();
  const ref = doc(db, 'subUserGrants', id);
  try {
    const batch = writeBatch(db);
    batch.delete(ref);
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `subUserGrants/${id}`);
  }
}

export async function saveWorkspaceMainOwnerIdPrefix(
  ownerId: string,
  mainOwnerIdPrefix: string,
): Promise<string> {
  const safePrefix = sanitizeStr(mainOwnerIdPrefix, FIELD_LIMITS.idPrefix);
  const ref = doc(db, 'workspaceSettings', ownerId);
  let exists = false;
  try {
    const snap = await getDoc(ref);
    exists = snap.exists();
    if (exists) {
      await updateDoc(ref, {
        mainOwnerIdPrefix: safePrefix,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId,
        mainOwnerIdPrefix: safePrefix,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return safePrefix;
  } catch (err) {
    handleFirestoreError(
      err,
      exists ? OperationType.UPDATE : OperationType.CREATE,
      `workspaceSettings/${ownerId}`,
    );
  }
}

// --- Personnel & Payroll (Personel Takibi) ---

export async function createPersonnel(
  ownerId: string,
  input: {
    fullName: string;
    roleTitle: string;
    phone: string;
    tcNo: string;
    assignedMachineId: string;
    monthlySalary: number;
    startDate: string;
    status: PersonnelStatus;
    notes: string;
  },
) {
  const ref = doc(collection(db, 'personnel'));
  try {
    const batch = writeBatch(db);
    batch.set(ref, {
      ownerId,
      fullName: sanitizeStr(input.fullName, FIELD_LIMITS.fullName),
      roleTitle: sanitizeStr(input.roleTitle, FIELD_LIMITS.roleTitle),
      phone: sanitizeStr(input.phone || '', FIELD_LIMITS.phone),
      tcNo: sanitizeStr(input.tcNo || '', FIELD_LIMITS.tcNo),
      assignedMachineId: input.assignedMachineId || '',
      monthlySalary: round2(Math.max(0, Number(input.monthlySalary) || 0)),
      startDate: input.startDate,
      status: input.status,
      notes: sanitizeStr(input.notes || '', FIELD_LIMITS.description),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `personnel/${ref.id}`);
  }
}

export async function updatePersonnel(
  personnelId: string,
  input: {
    fullName: string;
    roleTitle: string;
    phone: string;
    tcNo: string;
    assignedMachineId: string;
    monthlySalary: number;
    startDate: string;
    status: PersonnelStatus;
    notes: string;
  },
) {
  const ref = doc(db, 'personnel', personnelId);
  try {
    const batch = writeBatch(db);
    batch.update(ref, {
      fullName: sanitizeStr(input.fullName, FIELD_LIMITS.fullName),
      roleTitle: sanitizeStr(input.roleTitle, FIELD_LIMITS.roleTitle),
      phone: sanitizeStr(input.phone || '', FIELD_LIMITS.phone),
      tcNo: sanitizeStr(input.tcNo || '', FIELD_LIMITS.tcNo),
      assignedMachineId: input.assignedMachineId || '',
      monthlySalary: round2(Math.max(0, Number(input.monthlySalary) || 0)),
      startDate: input.startDate,
      status: input.status,
      notes: sanitizeStr(input.notes || '', FIELD_LIMITS.description),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `personnel/${personnelId}`);
  }
}

export async function deletePersonnel(personnelId: string) {
  const ref = doc(db, 'personnel', personnelId);
  try {
    const batch = writeBatch(db);
    batch.delete(ref);
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `personnel/${personnelId}`);
  }
}

export async function createPersonnelTransaction(
  ownerId: string,
  personnel: Personnel,
  input: {
    txKind: PersonnelTxKind;
    amount: number;
    accountId: string;
    machineId: string;
    date: string;
    periodLabel: string;
    description: string;
    recordAsExpense: boolean;
  },
) {
  const ref = doc(collection(db, 'personnelTransactions'));
  const amount = round2(Math.max(0.01, Number(input.amount) || 0));
  const isCashOut =
    input.txKind === 'salary_payment' || input.txKind === 'advance';
  const effectiveAccountId = isCashOut ? input.accountId : '';
  const effectiveMachineId = input.machineId || '';

  try {
    const batch = writeBatch(db);
    batch.set(ref, {
      ownerId,
      personnelId: personnel.id,
      txKind: input.txKind,
      amount,
      accountId: effectiveAccountId,
      machineId: effectiveMachineId,
      date: input.date,
      periodLabel: sanitizeStr(
        input.periodLabel || input.date.slice(0, 7),
        FIELD_LIMITS.periodLabel,
      ),
      description: sanitizeStr(input.description || '', FIELD_LIMITS.description),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (isCashOut && effectiveAccountId) {
      batch.update(doc(db, 'accounts', effectiveAccountId), {
        currentBalance: increment(-amount),
        updatedAt: serverTimestamp(),
      });

      if (input.recordAsExpense) {
        const txRef = doc(collection(db, 'transactions'));
        const kindLabel =
          input.txKind === 'advance' ? 'Personel Avansı' : 'Maaş Ödemesi';
        batch.set(txRef, {
          ownerId,
          txType: 'expense',
          settlementMode: 'cash_bank',
          category: effectiveMachineId
            ? 'Operatör Maaşı & Harcırah'
            : 'Personel Maaş & Avans',
          accountId: effectiveAccountId,
          targetAccountId: '',
          cariId: '',
          machineId: effectiveMachineId,
          counterparty: sanitizeStr(
            personnel.fullName,
            FIELD_LIMITS.counterparty,
          ),
          isOfficial: false,
          invoiceNo: '',
          vatRate: 0,
          grossAmount: amount,
          netAmount: amount,
          vatAmount: 0,
          date: input.date,
          description: sanitizeStr(
            `${kindLabel} (${input.periodLabel || input.date.slice(0, 7)})${
              input.description ? ` · ${input.description}` : ''
            }`,
            FIELD_LIMITS.description,
          ),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
    return ref.id;
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.CREATE,
      `personnelTransactions/${ref.id}`,
    );
  }
}

export async function updatePersonnelTransaction(
  existing: PersonnelTransaction,
  accountsById: Map<string, Account>,
  input: {
    amount: number;
    machineId: string;
    date: string;
    periodLabel: string;
    description: string;
  },
) {
  const ref = doc(db, 'personnelTransactions', existing.id);
  const newAmount = round2(Math.max(0.01, Number(input.amount) || 0));
  const isCashOut =
    existing.txKind === 'salary_payment' || existing.txKind === 'advance';
  const accountDelta = round2(existing.amount - newAmount);

  try {
    const batch = writeBatch(db);
    batch.update(ref, {
      amount: newAmount,
      machineId: input.machineId || '',
      date: input.date,
      periodLabel: sanitizeStr(
        input.periodLabel || input.date.slice(0, 7),
        FIELD_LIMITS.periodLabel,
      ),
      description: sanitizeStr(input.description || '', FIELD_LIMITS.description),
      updatedAt: serverTimestamp(),
    });

    if (
      isCashOut &&
      existing.accountId &&
      accountDelta !== 0 &&
      accountsById.has(existing.accountId)
    ) {
      batch.update(doc(db, 'accounts', existing.accountId), {
        currentBalance: increment(accountDelta),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.UPDATE,
      `personnelTransactions/${existing.id}`,
    );
  }
}

export async function deletePersonnelTransaction(
  tx: PersonnelTransaction,
  accountsById: Map<string, Account>,
) {
  const ref = doc(db, 'personnelTransactions', tx.id);
  const isCashOut = tx.txKind === 'salary_payment' || tx.txKind === 'advance';

  try {
    const batch = writeBatch(db);
    batch.delete(ref);

    if (isCashOut && tx.accountId && accountsById.has(tx.accountId)) {
      batch.update(doc(db, 'accounts', tx.accountId), {
        currentBalance: increment(round2(tx.amount)),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.DELETE,
      `personnelTransactions/${tx.id}`,
    );
  }
}

export async function batchAccrueMonthlySalaries(
  ownerId: string,
  personnelList: Personnel[],
  periodLabel: string,
  date: string,
) {
  const eligible = personnelList.filter(
    (p) => p.status === 'active' && p.monthlySalary > 0,
  );
  if (eligible.length === 0) return 0;

  try {
    const batch = writeBatch(db);
    for (const p of eligible) {
      const ref = doc(collection(db, 'personnelTransactions'));
      batch.set(ref, {
        ownerId,
        personnelId: p.id,
        txKind: 'salary_accrual',
        amount: round2(p.monthlySalary),
        accountId: '',
        machineId: p.assignedMachineId || '',
        date,
        periodLabel: sanitizeStr(periodLabel, FIELD_LIMITS.periodLabel),
        description: sanitizeStr(
          `${periodLabel} Aylık Maaş Tahakkuku`,
          FIELD_LIMITS.description,
        ),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return eligible.length;
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.CREATE,
      'personnelTransactions/batch-accrual',
    );
    return 0;
  }
}

// --- Chart of Accounts (Hesap Planı) ---

export async function upsertChartAccount(
  ownerId: string,
  input: {
    code: string;
    name: string;
    group: string;
    shortCode: string;
    apType: ChartAccountAPType;
    isDeleted?: boolean;
    isCustom?: boolean;
    isSelectable?: boolean;
  },
) {
  const cleanCode = sanitizeStr(input.code, FIELD_LIMITS.chartCode);
  const docId = buildChartAccountDocId(ownerId, cleanCode);
  const ref = doc(db, 'chartAccounts', docId);

  try {
    const snap = await getDoc(ref);
    const batch = writeBatch(db);
    if (snap.exists()) {
      batch.update(ref, {
        name: sanitizeStr(input.name, FIELD_LIMITS.chartName),
        group: sanitizeStr(input.group || '01', FIELD_LIMITS.chartGroup) || '01',
        shortCode:
          sanitizeStr(input.shortCode || cleanCode, FIELD_LIMITS.chartShortCode) ||
          cleanCode,
        apType: input.apType,
        isDeleted: Boolean(input.isDeleted),
        isCustom: input.isCustom ?? true,
        isSelectable: input.isSelectable !== false,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(ref, {
        ownerId,
        code: cleanCode,
        name: sanitizeStr(input.name, FIELD_LIMITS.chartName),
        group: sanitizeStr(input.group || '01', FIELD_LIMITS.chartGroup) || '01',
        shortCode:
          sanitizeStr(input.shortCode || cleanCode, FIELD_LIMITS.chartShortCode) ||
          cleanCode,
        apType: input.apType,
        isDeleted: Boolean(input.isDeleted),
        isCustom: input.isCustom ?? true,
        isSelectable: input.isSelectable !== false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return docId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `chartAccounts/${docId}`);
  }
}

export async function deleteChartAccount(
  ownerId: string,
  account: ChartAccount,
  isSeedAccount: boolean,
) {
  const docId = buildChartAccountDocId(ownerId, account.code);
  const ref = doc(db, 'chartAccounts', docId);
  try {
    if (isSeedAccount) {
      await upsertChartAccount(ownerId, {
        code: account.code,
        name: account.name,
        group: account.group,
        shortCode: account.shortCode,
        apType: account.apType,
        isDeleted: true,
        isCustom: false,
        isSelectable: account.isSelectable !== false,
      });
    } else {
      const batch = writeBatch(db);
      batch.delete(ref);
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `chartAccounts/${docId}`);
  }
}

export async function importChartAccountsBatch(
  ownerId: string,
  rows: {
    code: string;
    name: string;
    group: string;
    shortCode: string;
    apType: ChartAccountAPType;
    isSelectable?: boolean;
  }[],
  existingPersistedIds: Set<string>,
) {
  if (rows.length === 0) return 0;
  const CHUNK_SIZE = 350;
  let count = 0;

  try {
    for (let offset = 0; offset < rows.length; offset += CHUNK_SIZE) {
      const chunk = rows.slice(offset, offset + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const row of chunk) {
        const cleanCode = sanitizeStr(row.code, FIELD_LIMITS.chartCode);
        const cleanName = sanitizeStr(row.name, FIELD_LIMITS.chartName);
        if (!cleanCode || !cleanName) continue;
        const docId = buildChartAccountDocId(ownerId, cleanCode);
        const ref = doc(db, 'chartAccounts', docId);
        const payload = {
          name: cleanName,
          group: sanitizeStr(row.group || '01', FIELD_LIMITS.chartGroup) || '01',
          shortCode:
            sanitizeStr(row.shortCode || cleanCode, FIELD_LIMITS.chartShortCode) ||
            cleanCode,
          apType: row.apType,
          isDeleted: false,
          isCustom: true,
          isSelectable: row.isSelectable !== false,
          updatedAt: serverTimestamp(),
        };
        if (existingPersistedIds.has(docId)) {
          batch.update(ref, payload);
        } else {
          batch.set(ref, {
            ownerId,
            code: cleanCode,
            ...payload,
            createdAt: serverTimestamp(),
          });
        }
        count += 1;
      }
      await batch.commit();
    }
    return count;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'chartAccounts/batch-import');
    return 0;
  }
}

export async function deleteAllChartAccounts(ownerId: string): Promise<number> {
  const CHUNK_SIZE = 350;
  const seedByCode = new Map(
    DEFAULT_CHART_OF_ACCOUNTS.map((s) => [s.code, s]),
  );

  try {
    const snap = await getDocs(
      query(collection(db, 'chartAccounts'), where('ownerId', '==', ownerId)),
    );

    const existingById = new Map<string, Record<string, unknown>>();
    for (const d of snap.docs) {
      existingById.set(d.id, d.data() as Record<string, unknown>);
    }

    const ops: ((batch: WriteBatch) => void)[] = [];

    for (const [docId, data] of existingById.entries()) {
      const code = typeof data.code === 'string' ? data.code : '';
      if (seedByCode.has(code)) {
        if (!data.isDeleted) {
          ops.push((batch) => {
            batch.update(doc(db, 'chartAccounts', docId), {
              isDeleted: true,
              isCustom: false,
              updatedAt: serverTimestamp(),
            });
          });
        }
      } else {
        ops.push((batch) => {
          batch.delete(doc(db, 'chartAccounts', docId));
        });
      }
    }

    for (const seed of DEFAULT_CHART_OF_ACCOUNTS) {
      const docId = buildChartAccountDocId(ownerId, seed.code);
      if (existingById.has(docId)) continue;
      const cleanCode = sanitizeStr(seed.code, FIELD_LIMITS.chartCode);
      const cleanName = sanitizeStr(seed.name, FIELD_LIMITS.chartName);
      if (!cleanCode || !cleanName) continue;
      ops.push((batch) => {
        batch.set(doc(db, 'chartAccounts', docId), {
          ownerId,
          code: cleanCode,
          name: cleanName,
          group:
            sanitizeStr(seed.group || '01', FIELD_LIMITS.chartGroup) || '01',
          shortCode:
            sanitizeStr(
              seed.shortCode || cleanCode,
              FIELD_LIMITS.chartShortCode,
            ) || cleanCode,
          apType: seed.apType,
          isDeleted: true,
          isCustom: false,
          isSelectable: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
    }

    for (let offset = 0; offset < ops.length; offset += CHUNK_SIZE) {
      const chunk = ops.slice(offset, offset + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const op of chunk) {
        op(batch);
      }
      await batch.commit();
    }

    return ops.length;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'chartAccounts/delete-all');
    return 0;
  }
}

// --- Journal Vouchers & Entries (Muhasebe Fişi / Veri Girişi) ---

function buildJournalLinePayload(
  line: JournalVoucherLineInput,
  lineOrder: number,
) {
  const safeBase = cleanAmount(Number(line.baseAmount) || 0);
  const safeVat = cleanAmount(Number(line.vatAmount) || 0);
  const computedTotal =
    Number(line.totalAmount) > 0
      ? cleanAmount(Number(line.totalAmount))
      : cleanAmount(safeBase + safeVat);
  const safeTotal = computedTotal > 0 ? computedTotal : 0.01;

  const rawPeriod = (line.period ?? '').trim();
  const dateYm = /^\d{4}-\d{2}-\d{2}$/.test(line.date)
    ? line.date.slice(0, 7)
    : new Date().toISOString().slice(0, 7);
  const safePeriod = /^\d{4}-(0[1-9]|1[0-2])$/.test(rawPeriod)
    ? rawPeriod
    : dateYm;

  return {
    idPrefix: sanitizeStr(line.idPrefix || '', FIELD_LIMITS.idPrefix),
    lineOrder: Math.min(500, Math.max(1, Math.round(lineOrder))),
    date: line.date,
    period: safePeriod,
    docNo: sanitizeStr(line.docNo || '', FIELD_LIMITS.docNo),
    accountCode: sanitizeStr(line.accountCode, FIELD_LIMITS.chartCode),
    accountName: sanitizeStr(line.accountName, FIELD_LIMITS.chartName),
    ba: line.ba,
    description: sanitizeStr(line.description || '', FIELD_LIMITS.description),
    machine: sanitizeStr(line.machine || '', FIELD_LIMITS.journalMachine),
    baseAmount: safeBase,
    vatAmount: safeVat,
    totalAmount: safeTotal,
    dueDate: line.dueDate || '',
    subUnit: sanitizeStr(line.subUnit || '', FIELD_LIMITS.subUnit),
  };
}

function assertBalancedVoucher(lines: JournalVoucherLineInput[]) {
  if (lines.length < 2) {
    throw new Error('Muhasebe fişi en az 2 satırdan (Borç ve Alacak) oluşmalıdır.');
  }
  let debit = 0;
  let credit = 0;
  for (const line of lines) {
    const t = cleanAmount(
      Number(line.totalAmount) > 0
        ? Number(line.totalAmount)
        : Number(line.baseAmount || 0) + Number(line.vatAmount || 0),
    );
    if (line.ba === 'Borç') debit = cleanAmount(debit + t);
    else credit = cleanAmount(credit + t);
  }
  if (debit <= 0 || credit <= 0 || Math.abs(debit - credit) >= 0.01) {
    throw new Error(
      `Borç (${debit.toFixed(2)}) ve Alacak (${credit.toFixed(2)}) toplamları eşit olmalıdır.`,
    );
  }
}

export async function createJournalVoucher(
  ownerId: string,
  entryNo: number,
  lines: JournalVoucherLineInput[],
) {
  assertBalancedVoucher(lines);
  const safeEntryNo = Math.max(1, Math.round(Number(entryNo) || 1));

  try {
    const batch = writeBatch(db);
    lines.forEach((line, idx) => {
      const ref = doc(collection(db, 'journalEntries'));
      const clean = buildJournalLinePayload(line, idx + 1);
      batch.set(ref, {
        ownerId,
        entryNo: safeEntryNo,
        ...clean,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
    return safeEntryNo;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `journalEntries/voucher-${safeEntryNo}`);
  }
}

export async function updateJournalVoucher(
  ownerId: string,
  entryNo: number,
  existingDocs: JournalEntry[],
  nextLines: JournalVoucherLineInput[],
) {
  assertBalancedVoucher(nextLines);
  const safeEntryNo = Math.max(1, Math.round(Number(entryNo) || 1));

  try {
    const orderedExisting = [...existingDocs].sort((a, b) => {
      const ams = toTimestampMillis(a.createdAt) ?? Number.MAX_SAFE_INTEGER;
      const bms = toTimestampMillis(b.createdAt) ?? Number.MAX_SAFE_INTEGER;
      return ams - bms;
    });

    const batch = writeBatch(db);
    const overlap = Math.min(orderedExisting.length, nextLines.length);

    for (let i = 0; i < overlap; i++) {
      const ref = doc(db, 'journalEntries', orderedExisting[i].id);
      const clean = buildJournalLinePayload(nextLines[i], i + 1);
      batch.update(ref, {
        entryNo: safeEntryNo,
        ...clean,
        updatedAt: serverTimestamp(),
      });
    }

    for (let i = overlap; i < nextLines.length; i++) {
      const ref = doc(collection(db, 'journalEntries'));
      const clean = buildJournalLinePayload(nextLines[i], i + 1);
      batch.set(ref, {
        ownerId,
        entryNo: safeEntryNo,
        ...clean,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (let i = overlap; i < orderedExisting.length; i++) {
      batch.delete(doc(db, 'journalEntries', orderedExisting[i].id));
    }

    await batch.commit();
    return safeEntryNo;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `journalEntries/voucher-${safeEntryNo}`);
  }
}

export async function deleteJournalVoucher(entryIds: string[]) {
  if (entryIds.length === 0) return;
  try {
    const CHUNK_SIZE = 350;
    for (let offset = 0; offset < entryIds.length; offset += CHUNK_SIZE) {
      const chunk = entryIds.slice(offset, offset + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const id of chunk) {
        batch.delete(doc(db, 'journalEntries', id));
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `journalEntries/${entryIds[0]}`);
  }
}

export interface ImportJournalVoucherInput {
  entryNo?: number;
  lines: JournalVoucherLineInput[];
}

export async function importJournalVouchersBatch(
  ownerId: string,
  startingEntryNo: number,
  vouchers: ImportJournalVoucherInput[],
) {
  if (vouchers.length === 0) {
    return { voucherCount: 0, lineCount: 0, createdEntries: [] as JournalEntry[] };
  }
  const CHUNK_SIZE = 350;
  let nextNo = Math.max(1, Math.round(startingEntryNo));
  const usedExplicitNos = new Set<number>();
  for (const v of vouchers) {
    if (
      typeof v.entryNo === 'number' &&
      Number.isInteger(v.entryNo) &&
      v.entryNo >= 1 &&
      v.entryNo <= 100000000
    ) {
      usedExplicitNos.add(v.entryNo);
    }
  }

  let voucherCount = 0;
  let lineCount = 0;
  const createdEntries: JournalEntry[] = [];

  try {
    let batch = writeBatch(db);
    let opsInBatch = 0;

    for (const voucher of vouchers) {
      const lines = voucher.lines;
      if (lines.length === 0) continue;

      let assignedNo: number;
      if (
        typeof voucher.entryNo === 'number' &&
        Number.isInteger(voucher.entryNo) &&
        voucher.entryNo >= 1 &&
        voucher.entryNo <= 100000000
      ) {
        assignedNo = voucher.entryNo;
      } else {
        while (usedExplicitNos.has(nextNo)) {
          nextNo += 1;
        }
        assignedNo = nextNo;
        usedExplicitNos.add(assignedNo);
        nextNo += 1;
      }
      voucherCount += 1;

      for (let i = 0; i < lines.length; i++) {
        const clean = buildJournalLinePayload(lines[i], i + 1);
        if (clean.totalAmount <= 0 || !clean.accountCode || !clean.accountName) {
          continue;
        }
        const ref = doc(collection(db, 'journalEntries'));
        batch.set(ref, {
          ownerId,
          entryNo: assignedNo,
          ...clean,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        createdEntries.push({
          id: ref.id,
          ownerId,
          entryNo: assignedNo,
          ...clean,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
        lineCount += 1;
        opsInBatch += 1;
        if (opsInBatch >= CHUNK_SIZE) {
          await batch.commit();
          batch = writeBatch(db);
          opsInBatch = 0;
        }
      }
    }

    if (opsInBatch > 0) {
      await batch.commit();
    }
    return { voucherCount, lineCount, createdEntries };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'journalEntries/batch-import');
    return { voucherCount: 0, lineCount: 0, createdEntries: [] as JournalEntry[] };
  }
}


