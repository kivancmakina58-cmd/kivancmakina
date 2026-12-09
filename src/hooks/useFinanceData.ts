import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  documentId,
  getDocs,
  getDocsFromCache,
  limit,
  orderBy,
  query,
  startAfter,
  where,
  type Query,
  type QueryDocumentSnapshot,
  type DocumentData,
} from 'firebase/firestore';
import {
  db,
  extractIndexUrl,
  handleFirestoreError,
  isIndexRequiredError,
  isQuotaExceededError,
  OperationType,
} from '../lib/firebase';
import { buildMachineSeedDocId, getQuarterLabel } from '../lib/format';
import { DEFAULT_CHART_OF_ACCOUNTS } from '../data/defaultChartOfAccounts';
import {
  DEFAULT_MACHINES,
  buildPartnersFromShareRate,
} from '../data/defaultMachines';
import type {
  Account,
  Cari,
  ChartAccount,
  CheckInstrument,
  FinanceTransaction,
  JournalEntry,
  Loan,
  LoanInstallment,
  Machine,
  PartnerSettlement,
  Personnel,
  PersonnelTransaction,
  SubUserGrant,
  TaxPayment,
} from '../types/finance';

export interface AccountBalanceStat {
  debit: number;
  credit: number;
  balance: number; // Borç - Alacak
  entryCount: number;
}

export interface MachinePartnerLedger {
  partnerName: string;
  phone: string;
  sharePercent: number;
  grossIncomeShare: number;
  expenseShare: number;
  taxDeductionShare: number;
  netProfitShare: number;
  paidToPartner: number;
  receivedFromPartner: number;
  remainingBalance: number;
}

export interface MachineFinancialSummary {
  machine: Machine;
  totalIncome: number;
  totalExpense: number;
  calculatedVat: number;
  deductibleVat: number;
  payableVat: number;
  officialTaxBase: number;
  provisionalTax: number;
  grossNetProfit: number;
  netProfit: number;
  officialIncome: number;
  officialExpense: number;
  unofficialIncome: number;
  unofficialExpense: number;
  partnerLedgers: MachinePartnerLedger[];
}

export interface CariStatementEntry {
  tx: FinanceTransaction;
  machineName: string;
  machinePlate: string;
  debit: number; // Borç (Müşteriye yazılan gelir veya tedarikçiye yapılan ödeme)
  credit: number; // Alacak (Müşteriden alınan tahsilat veya tedarikçiden alınan fatura/gider)
  runningBalance: number; // + = Cari bize borçlu, - = Biz cariye borçluyuz
}

export interface CariFinancialSummary {
  cari: Cari;
  totalReceivableBilled: number;
  totalCollected: number;
  totalPayableBilled: number;
  totalPaid: number;
  netBalance: number; // + = Alacağımız, - = Borcumuz
  entries: CariStatementEntry[];
}

export interface PersonnelStatementEntry {
  tx: PersonnelTransaction;
  accruedOrBonus: number; // Maaş tahakkuku + Prim (+)
  paidOrDeducted: number; // Ödeme + Avans + Kesinti (-)
  runningBalance: number; // + = Personele borcumuz (ödenecek), - = Personel avans borçlu
}

export interface PersonnelFinancialSummary {
  personnel: Personnel;
  assignedMachine: Machine | null;
  totalAccrued: number;
  totalBonus: number;
  totalSalaryPaid: number;
  totalAdvances: number;
  totalDeductions: number;
  remainingBalance: number;
  entries: PersonnelStatementEntry[];
}

export interface BusinessCategoryRow {
  category: string;
  txType: 'income' | 'expense';
  amount: number;
  count: number;
}

export interface BusinessSummary {
  totalIncome: number;
  totalExpense: number;
  officialIncome: number;
  officialExpense: number;
  unofficialIncome: number;
  unofficialExpense: number;
  calculatedVat: number;
  deductibleVat: number;
  payableVat: number;
  officialTaxBase: number;
  provisionalTax: number;
  grossNetResult: number;
  netResult: number;
  categoryBreakdown: BusinessCategoryRow[];
  transactions: FinanceTransaction[];
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

export const STARTUP_JOURNAL_LIMIT = 300;
const LOAD_MORE_JOURNAL_LIMIT = 500;
const FULL_PAGE_BATCH_LIMIT = 2500;
const FALLBACK_JOURNAL_LIMIT = 15000;

type JournalQueryMode = 'indexed_double' | 'indexed_single' | 'unindexed_fallback';

export interface JournalMutationRefreshOptions {
  removedIds?: string[];
  optimisticReplacement?: JournalEntry[];
}

export interface UseFinanceDataOptions {
  loadMachineLegacy?: boolean;
  loadSubUserGrants?: boolean;
}

function mergeJournalEntries(
  existing: JournalEntry[],
  incoming: JournalEntry[],
  removedIdSet?: Set<string>,
): JournalEntry[] {
  const map = new Map<string, JournalEntry>();
  for (const item of existing) {
    if (removedIdSet && removedIdSet.has(item.id)) continue;
    map.set(item.id, item);
  }
  for (const item of incoming) {
    map.set(item.id, item);
  }
  return Array.from(map.values());
}

export function useFinanceData(
  uid: string | null,
  verified: boolean,
  provisionalTaxRate = 25,
  isMainOwner = true,
  options: UseFinanceDataOptions = {},
) {
  const { loadMachineLegacy = false, loadSubUserGrants = false } = options;

  const [rawMachines, setRawMachines] = useState<Machine[]>([]);
  const [caris] = useState<Cari[]>([]);
  const [settlements, setSettlements] = useState<PartnerSettlement[]>([]);
  const [accounts] = useState<Account[]>([]);
  const [transactions, setTransactions] = useState<FinanceTransaction[]>([]);
  const [taxPayments] = useState<TaxPayment[]>([]);
  const [checks] = useState<CheckInstrument[]>([]);
  const [loans] = useState<Loan[]>([]);
  const [loanInstallments] = useState<LoanInstallment[]>([]);
  const [personnel] = useState<Personnel[]>([]);
  const [personnelTransactions] = useState<PersonnelTransaction[]>([]);
  const [subUserGrants, setSubUserGrants] = useState<SubUserGrant[]>([]);
  const [rawChartAccounts, setRawChartAccounts] = useState<ChartAccount[]>([]);
  const [journalEntries, setJournalEntries] = useState<JournalEntry[]>([]);
  const [loadedFlags, setLoadedFlags] = useState<Record<string, boolean>>({});
  const [quotaError, setQuotaError] = useState<string | null>(null);
  const [indexRequiredUrl, setIndexRequiredUrl] = useState<string | null>(null);
  const [fatalError, setFatalError] = useState<Error | null>(null);
  const [hasMoreJournalEntries, setHasMoreJournalEntries] = useState(false);
  const [loadingMoreJournal, setLoadingMoreJournal] = useState(false);

  const journalCursorRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(
    null,
  );
  const journalModeRef = useRef<JournalQueryMode>('indexed_double');
  const machineLegacyLoadedForRef = useRef<string | null>(null);
  const grantsLoadedForRef = useRef<string | null>(null);

  if (fatalError) {
    throw fatalError;
  }

  const buildJournalQuery = useCallback(
    (
      targetUid: string,
      mode: JournalQueryMode,
      rowLimit: number,
      cursor?: QueryDocumentSnapshot<DocumentData> | null,
    ): Query<DocumentData> => {
      const colRef = collection(db, 'journalEntries');
      if (mode === 'indexed_double') {
        return cursor
          ? query(
              colRef,
              where('ownerId', '==', targetUid),
              orderBy('entryNo', 'desc'),
              orderBy(documentId(), 'desc'),
              startAfter(cursor),
              limit(rowLimit),
            )
          : query(
              colRef,
              where('ownerId', '==', targetUid),
              orderBy('entryNo', 'desc'),
              orderBy(documentId(), 'desc'),
              limit(rowLimit),
            );
      }
      if (mode === 'indexed_single') {
        return cursor
          ? query(
              colRef,
              where('ownerId', '==', targetUid),
              orderBy('entryNo', 'desc'),
              startAfter(cursor),
              limit(rowLimit),
            )
          : query(
              colRef,
              where('ownerId', '==', targetUid),
              orderBy('entryNo', 'desc'),
              limit(rowLimit),
            );
      }
      if (mode === 'unindexed_fallback') {
        return cursor
          ? query(
              colRef,
              where('ownerId', '==', targetUid),
              startAfter(cursor),
              limit(rowLimit),
            )
          : query(
              colRef,
              where('ownerId', '==', targetUid),
              limit(rowLimit),
            );
      }
      return query(
        colRef,
        where('ownerId', '==', targetUid),
        limit(rowLimit),
      );
    },
    [],
  );

  const fetchJournalPageWithFallback = useCallback(
    async (targetUid: string, rowLimit: number) => {
      const tryModes: JournalQueryMode[] = [
        journalModeRef.current,
        ...(journalModeRef.current !== 'indexed_single'
          ? (['indexed_single'] as JournalQueryMode[])
          : []),
        ...(journalModeRef.current !== 'unindexed_fallback'
          ? (['unindexed_fallback'] as JournalQueryMode[])
          : []),
      ];

      let lastErr: unknown = null;
      for (const mode of tryModes) {
        const effectiveLimit =
          mode === 'unindexed_fallback'
            ? Math.max(rowLimit, FALLBACK_JOURNAL_LIMIT)
            : rowLimit;
        const q = buildJournalQuery(targetUid, mode, effectiveLimit, null);
        try {
          const snap = await getDocs(q);
          journalModeRef.current = mode;
          if (mode !== 'unindexed_fallback') {
            setIndexRequiredUrl(null);
          }
          return { snap, mode, effectiveLimit };
        } catch (err) {
          lastErr = err;
          if (isIndexRequiredError(err)) {
            const url = extractIndexUrl(err);
            if (url) setIndexRequiredUrl(url);
            continue;
          }
          throw err;
        }
      }
      throw lastErr;
    },
    [buildJournalQuery],
  );

  const fetchCollectionOnce = useCallback(
    async <T>(
      colName: string,
      maxRows: number,
      targetUid: string,
      setter: React.Dispatch<React.SetStateAction<T[]>>,
    ) => {
      const q = query(
        collection(db, colName),
        where('ownerId', '==', targetUid),
        limit(maxRows),
      );
      try {
        const snap = await getDocs(q);
        const rows = snap.docs.map((d) => ({
          id: d.id,
          ...d.data(),
        })) as T[];
        setter(rows);
        setQuotaError(null);
      } catch (error) {
        if (isQuotaExceededError(error)) {
          try {
            const cachedSnap = await getDocsFromCache(q);
            if (!cachedSnap.empty) {
              const cachedRows = cachedSnap.docs.map((d) => ({
                id: d.id,
                ...d.data(),
              })) as T[];
              setter(cachedRows);
            }
          } catch {
            // cache empty
          }
          setQuotaError(
            error instanceof Error ? error.message : String(error),
          );
          return;
        }
        try {
          handleFirestoreError(error, OperationType.LIST, colName);
        } catch (wrapped) {
          setFatalError(
            wrapped instanceof Error ? wrapped : new Error(String(wrapped)),
          );
        }
      }
    },
    [],
  );

  // Core startup load: one-time bounded reads (only latest 300 journal lines on startup)
  useEffect(() => {
    setLoadedFlags({});
    setQuotaError(null);
    setIndexRequiredUrl(null);
    setFatalError(null);
    journalCursorRef.current = null;
    journalModeRef.current = 'indexed_double';
    setHasMoreJournalEntries(false);
    machineLegacyLoadedForRef.current = null;
    grantsLoadedForRef.current = null;

    if (!uid || !verified) {
      setRawMachines([]);
      setRawChartAccounts([]);
      setJournalEntries([]);
      return;
    }

    let cancelled = false;

    const loadMachines = async () => {
      await fetchCollectionOnce<Machine>('machines', 500, uid, setRawMachines);
      if (!cancelled) {
        setLoadedFlags((prev) =>
          prev.machines ? prev : { ...prev, machines: true },
        );
      }
    };

    const loadChartAccounts = async () => {
      await fetchCollectionOnce<ChartAccount>(
        'chartAccounts',
        5000,
        uid,
        setRawChartAccounts,
      );
      if (!cancelled) {
        setLoadedFlags((prev) =>
          prev.chartAccounts ? prev : { ...prev, chartAccounts: true },
        );
      }
    };

    const loadStartupJournals = async () => {
      try {
        const { snap, effectiveLimit } =
          await fetchJournalPageWithFallback(uid, STARTUP_JOURNAL_LIMIT);
        if (cancelled) return;
        const rows = snap.docs.map((d) => ({
          id: d.id,
          ...d.data(),
        })) as JournalEntry[];
        setJournalEntries(rows);
        setQuotaError(null);
        journalCursorRef.current =
          snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
        setHasMoreJournalEntries(snap.docs.length >= effectiveLimit);
      } catch (error) {
        if (cancelled) return;
        if (isQuotaExceededError(error)) {
          try {
            const fallbackQ = query(
              collection(db, 'journalEntries'),
              where('ownerId', '==', uid),
              limit(FALLBACK_JOURNAL_LIMIT),
            );
            const cachedSnap = await getDocsFromCache(fallbackQ);
            if (!cancelled && !cachedSnap.empty) {
              const cachedRows = cachedSnap.docs.map((d) => ({
                id: d.id,
                ...d.data(),
              })) as JournalEntry[];
              setJournalEntries(cachedRows);
            }
          } catch {
            // cache miss
          }
          setQuotaError(
            error instanceof Error ? error.message : String(error),
          );
        } else {
          try {
            handleFirestoreError(error, OperationType.LIST, 'journalEntries');
          } catch (wrapped) {
            if (!cancelled) {
              setFatalError(
                wrapped instanceof Error ? wrapped : new Error(String(wrapped)),
              );
            }
          }
        }
      } finally {
        if (!cancelled) {
          setLoadedFlags((prev) =>
            prev.journalEntries ? prev : { ...prev, journalEntries: true },
          );
        }
      }
    };

    void Promise.all([
      loadMachines(),
      loadChartAccounts(),
      loadStartupJournals(),
    ]);

    return () => {
      cancelled = true;
    };
  }, [uid, verified, fetchCollectionOnce, fetchJournalPageWithFallback]);

  // On-demand one-time read for legacy machine report data (only when Machines tab is visited)
  useEffect(() => {
    if (!uid || !verified) {
      setSettlements([]);
      setTransactions([]);
      machineLegacyLoadedForRef.current = null;
      return;
    }
    if (!loadMachineLegacy || machineLegacyLoadedForRef.current === uid) {
      return;
    }
    machineLegacyLoadedForRef.current = uid;
    void Promise.all([
      fetchCollectionOnce<PartnerSettlement>(
        'partnerSettlements',
        5000,
        uid,
        setSettlements,
      ),
      fetchCollectionOnce<FinanceTransaction>(
        'transactions',
        5000,
        uid,
        setTransactions,
      ),
    ]);
  }, [uid, verified, loadMachineLegacy, fetchCollectionOnce]);

  // On-demand one-time read for sub-user grants (only when main owner opens Settings)
  useEffect(() => {
    if (!uid || !verified || !isMainOwner) {
      setSubUserGrants([]);
      grantsLoadedForRef.current = null;
      return;
    }
    if (!loadSubUserGrants || grantsLoadedForRef.current === uid) {
      return;
    }
    grantsLoadedForRef.current = uid;
    void fetchCollectionOnce<SubUserGrant>(
      'subUserGrants',
      100,
      uid,
      setSubUserGrants,
    );
  }, [uid, verified, isMainOwner, loadSubUserGrants, fetchCollectionOnce]);

  const refreshMachines = useCallback(async () => {
    if (!uid || !verified) return;
    await fetchCollectionOnce<Machine>('machines', 500, uid, setRawMachines);
  }, [uid, verified, fetchCollectionOnce]);

  const refreshChartAccounts = useCallback(async () => {
    if (!uid || !verified) return;
    await fetchCollectionOnce<ChartAccount>(
      'chartAccounts',
      5000,
      uid,
      setRawChartAccounts,
    );
  }, [uid, verified, fetchCollectionOnce]);

  const refreshSubUserGrants = useCallback(async () => {
    if (!uid || !verified || !isMainOwner) return;
    await fetchCollectionOnce<SubUserGrant>(
      'subUserGrants',
      100,
      uid,
      setSubUserGrants,
    );
  }, [uid, verified, isMainOwner, fetchCollectionOnce]);

  const refreshRecentJournalEntries = useCallback(
    async (opts?: JournalMutationRefreshOptions) => {
      if (!uid || !verified) return;
      const removedSet =
        opts?.removedIds && opts.removedIds.length > 0
          ? new Set(opts.removedIds)
          : undefined;
      if (removedSet || opts?.optimisticReplacement) {
        setJournalEntries((prev) =>
          mergeJournalEntries(
            prev,
            opts?.optimisticReplacement ?? [],
            removedSet,
          ),
        );
      }

      try {
        const { snap, effectiveLimit } =
          await fetchJournalPageWithFallback(uid, STARTUP_JOURNAL_LIMIT);
        const freshRows = snap.docs.map((d) => ({
          id: d.id,
          ...d.data(),
        })) as JournalEntry[];
        setQuotaError(null);
        setJournalEntries((prev) =>
          mergeJournalEntries(prev, freshRows, removedSet),
        );
        if (!journalCursorRef.current && snap.docs.length > 0) {
          journalCursorRef.current = snap.docs[snap.docs.length - 1];
        }
        if (snap.docs.length < effectiveLimit) {
          setHasMoreJournalEntries(false);
        }
      } catch (error) {
        if (isQuotaExceededError(error)) {
          setQuotaError(
            error instanceof Error ? error.message : String(error),
          );
          return;
        }
        handleFirestoreError(error, OperationType.LIST, 'journalEntries');
      }
    },
    [uid, verified, fetchJournalPageWithFallback],
  );

  const findJournalEntriesByEntryNo = useCallback(
    async (entryNo: number): Promise<JournalEntry[]> => {
      if (
        !uid ||
        !verified ||
        !Number.isInteger(entryNo) ||
        entryNo < 1 ||
        entryNo > 100000000
      ) {
        return [];
      }
      const q = query(
        collection(db, 'journalEntries'),
        where('ownerId', '==', uid),
        where('entryNo', '==', entryNo),
        limit(500),
      );
      try {
        const snap = await getDocs(q);
        const found = snap.docs.map((d) => ({
          id: d.id,
          ...d.data(),
        })) as JournalEntry[];
        setQuotaError(null);
        if (found.length > 0) {
          setJournalEntries((prev) => mergeJournalEntries(prev, found));
        }
        return found;
      } catch (error) {
        if (isIndexRequiredError(error)) {
          const url = extractIndexUrl(error);
          if (url) setIndexRequiredUrl(url);
          return [];
        }
        if (isQuotaExceededError(error)) {
          try {
            const cachedSnap = await getDocsFromCache(q);
            if (!cachedSnap.empty) {
              const cached = cachedSnap.docs.map((d) => ({
                id: d.id,
                ...d.data(),
              })) as JournalEntry[];
              setJournalEntries((prev) => mergeJournalEntries(prev, cached));
              return cached;
            }
          } catch {
            // cache miss
          }
          setQuotaError(
            error instanceof Error ? error.message : String(error),
          );
          return [];
        }
        handleFirestoreError(
          error,
          OperationType.LIST,
          `journalEntries/entryNo-${entryNo}`,
        );
        return [];
      }
    },
    [uid, verified],
  );

  const loadMoreJournalEntries = useCallback(
    async (batchSize = LOAD_MORE_JOURNAL_LIMIT): Promise<number> => {
      if (!uid || !verified || loadingMoreJournal) return 0;
      const cursor = journalCursorRef.current;
      const mode = journalModeRef.current;
      if (!cursor) {
        setHasMoreJournalEntries(false);
        return 0;
      }

      setLoadingMoreJournal(true);
      try {
        const q = buildJournalQuery(uid, mode, batchSize, cursor);
        const snap = await getDocs(q);
        const nextRows = snap.docs.map((d) => ({
          id: d.id,
          ...d.data(),
        })) as JournalEntry[];
        setQuotaError(null);
        setJournalEntries((prev) => mergeJournalEntries(prev, nextRows));
        if (snap.docs.length > 0) {
          journalCursorRef.current = snap.docs[snap.docs.length - 1];
        }
        setHasMoreJournalEntries(snap.docs.length >= batchSize);
        return nextRows.length;
      } catch (error) {
        if (isQuotaExceededError(error)) {
          setQuotaError(
            error instanceof Error ? error.message : String(error),
          );
          return 0;
        }
        handleFirestoreError(error, OperationType.LIST, 'journalEntries');
        return 0;
      } finally {
        setLoadingMoreJournal(false);
      }
    },
    [uid, verified, loadingMoreJournal, buildJournalQuery],
  );

  const loadAllJournalEntries = useCallback(async (): Promise<JournalEntry[]> => {
    if (!uid || !verified) return [];
    const mode = journalModeRef.current;
    if (!hasMoreJournalEntries && loadedFlags.journalEntries) {
      return journalEntries;
    }

    setLoadingMoreJournal(true);
    try {
      let cursor = journalCursorRef.current;
      let accumulated = [...journalEntries];
      while (cursor) {
        const q = buildJournalQuery(uid, mode, FULL_PAGE_BATCH_LIMIT, cursor);
        const snap = await getDocs(q);
        const nextRows = snap.docs.map((d) => ({
          id: d.id,
          ...d.data(),
        })) as JournalEntry[];
        accumulated = mergeJournalEntries(accumulated, nextRows);
        if (snap.docs.length < FULL_PAGE_BATCH_LIMIT) {
          cursor = null;
          break;
        }
        cursor = snap.docs[snap.docs.length - 1];
      }
      journalCursorRef.current = null;
      setJournalEntries(accumulated);
      setHasMoreJournalEntries(false);
      setQuotaError(null);
      return accumulated;
    } catch (error) {
      if (isQuotaExceededError(error)) {
        setQuotaError(
          error instanceof Error ? error.message : String(error),
        );
        return journalEntries;
      }
      handleFirestoreError(error, OperationType.LIST, 'journalEntries');
      return journalEntries;
    } finally {
      setLoadingMoreJournal(false);
    }
  }, [
    uid,
    verified,
    hasMoreJournalEntries,
    loadedFlags.journalEntries,
    journalEntries,
    buildJournalQuery,
  ]);

  const loading =
    Boolean(uid && verified) && Object.keys(loadedFlags).length < 3;

  const normalizedTransactions = useMemo(
    () =>
      transactions.map((t) => ({
        ...t,
        settlementMode: t.settlementMode ?? 'cash_bank',
        cariId: t.cariId ?? '',
        invoiceNo: t.invoiceNo ?? '',
      })),
    [transactions],
  );

  const sortedTransactions = useMemo(
    () => [...normalizedTransactions].sort((a, b) => b.date.localeCompare(a.date)),
    [normalizedTransactions],
  );

  const sortedSettlements = useMemo(
    () => [...settlements].sort((a, b) => b.date.localeCompare(a.date)),
    [settlements],
  );

  const sortedChecks = useMemo(
    () =>
      checks
        .map((c) => ({
          ...c,
          cariId: c.cariId ?? '',
        }))
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [checks],
  );

  const sortedPersonnel = useMemo(
    () => [...personnel].sort((a, b) => a.fullName.localeCompare(b.fullName, 'tr')),
    [personnel],
  );

  const sortedPersonnelTransactions = useMemo(
    () =>
      [...personnelTransactions].sort((a, b) => b.date.localeCompare(a.date)),
    [personnelTransactions],
  );

  const sortedSubUserGrants = useMemo(
    () =>
      [...subUserGrants].sort((a, b) =>
        a.displayName.localeCompare(b.displayName, 'tr'),
      ),
    [subUserGrants],
  );

  const seedMachineKeySet = useMemo(
    () => new Set(DEFAULT_MACHINES.map((m) => m.seedKey)),
    [],
  );

  const { machines, deletedMachines } = useMemo(() => {
    const mergedMap = new Map<string, Machine>();

    for (const seed of DEFAULT_MACHINES) {
      mergedMap.set(seed.seedKey, {
        id: buildMachineSeedDocId(uid ?? 'local', seed.seedKey),
        ownerId: uid ?? '',
        name: seed.name,
        machineType: seed.cins2 || seed.cins1 || 'Diğer',
        plateOrSerial: seed.name.slice(0, 40),
        status: seed.status,
        hourlyRate: 0,
        notes: seed.notes,
        cins1: seed.cins1,
        cins2: seed.cins2,
        shareRate: seed.shareRate,
        seedKey: seed.seedKey,
        isDeleted: false,
        isPersisted: false,
        partners: buildPartnersFromShareRate(seed.shareRate, seed.notes),
      });
    }

    for (const raw of rawMachines) {
      const key = raw.seedKey && raw.seedKey.trim() ? raw.seedKey.trim() : raw.id;
      const fallbackShare =
        typeof raw.shareRate === 'number'
          ? raw.shareRate
          : raw.status === 'passive'
            ? 0
            : (raw.partners?.[0]?.sharePercent ?? 100);
      mergedMap.set(key, {
        ...raw,
        cins1: raw.cins1 ?? '',
        cins2: raw.cins2 ?? '',
        shareRate: fallbackShare,
        seedKey: raw.seedKey ?? '',
        isDeleted: Boolean(raw.isDeleted),
        isPersisted: true,
      });
    }

    const activeList: Machine[] = [];
    const deletedList: Machine[] = [];
    for (const m of mergedMap.values()) {
      if (m.isDeleted) deletedList.push(m);
      else activeList.push(m);
    }

    return {
      machines: activeList,
      deletedMachines: deletedList,
    };
  }, [rawMachines, uid]);

  const accountsById = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts],
  );

  const machinesById = useMemo(
    () => new Map(machines.map((m) => [m.id, m])),
    [machines],
  );

  const carisById = useMemo(
    () => new Map(caris.map((c) => [c.id, c])),
    [caris],
  );

  const totalCash = useMemo(
    () =>
      accounts
        .filter((a) => a.accountType === 'cash')
        .reduce((sum, a) => sum + a.currentBalance, 0),
    [accounts],
  );

  const totalBank = useMemo(
    () =>
      accounts
        .filter((a) => a.accountType === 'bank')
        .reduce((sum, a) => sum + a.currentBalance, 0),
    [accounts],
  );

  const machineSummaries = useMemo<MachineFinancialSummary[]>(() => {
    return machines.map((machine) => {
      const mTxs = normalizedTransactions.filter(
        (t) =>
          t.machineId === machine.id &&
          (t.txType === 'income' || t.txType === 'expense'),
      );
      let totalIncome = 0;
      let totalExpense = 0;
      let officialIncome = 0;
      let officialExpense = 0;
      let officialNetIncome = 0;
      let officialNetExpense = 0;
      let calculatedVat = 0;
      let deductibleVat = 0;
      let unofficialIncome = 0;
      let unofficialExpense = 0;

      for (const tx of mTxs) {
        if (tx.txType === 'income') {
          totalIncome += tx.grossAmount;
          if (tx.isOfficial) {
            officialIncome += tx.grossAmount;
            officialNetIncome += tx.netAmount;
            calculatedVat += tx.vatAmount;
          } else {
            unofficialIncome += tx.grossAmount;
          }
        } else if (tx.txType === 'expense') {
          totalExpense += tx.grossAmount;
          if (tx.isOfficial) {
            officialExpense += tx.grossAmount;
            officialNetExpense += tx.netAmount;
            deductibleVat += tx.vatAmount;
          } else {
            unofficialExpense += tx.grossAmount;
          }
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

      const mSettlements = settlements.filter((s) => s.machineId === machine.id);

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
        totalIncome: round2(totalIncome),
        totalExpense: round2(totalExpense),
        calculatedVat: round2(calculatedVat),
        deductibleVat: round2(deductibleVat),
        payableVat,
        officialTaxBase,
        provisionalTax,
        grossNetProfit,
        netProfit,
        officialIncome: round2(officialIncome),
        officialExpense: round2(officialExpense),
        unofficialIncome: round2(unofficialIncome),
        unofficialExpense: round2(unofficialExpense),
        partnerLedgers,
      };
    });
  }, [machines, normalizedTransactions, settlements, provisionalTaxRate]);

  const cariSummaries = useMemo<CariFinancialSummary[]>(() => {
    return caris.map((cari) => {
      const cariTxs = normalizedTransactions
        .filter(
          (t) =>
            t.cariId === cari.id &&
            (t.txType === 'income' ||
              t.txType === 'expense' ||
              t.txType === 'cari_collection' ||
              t.txType === 'cari_payment'),
        )
        .sort((a, b) => a.date.localeCompare(b.date));

      let totalReceivableBilled = 0;
      let totalCollected = 0;
      let totalPayableBilled = 0;
      let totalPaid = 0;
      let running = 0;

      const entries: CariStatementEntry[] = cariTxs.map((tx) => {
        let debit = 0;
        let credit = 0;

        if (tx.txType === 'income' && tx.settlementMode === 'cari') {
          debit = tx.grossAmount;
          totalReceivableBilled += tx.grossAmount;
          running += tx.grossAmount;
        } else if (tx.txType === 'income' && tx.settlementMode === 'cash_bank') {
          debit = tx.grossAmount;
          credit = tx.grossAmount;
          totalReceivableBilled += tx.grossAmount;
          totalCollected += tx.grossAmount;
        } else if (tx.txType === 'cari_collection') {
          credit = tx.grossAmount;
          totalCollected += tx.grossAmount;
          running -= tx.grossAmount;
        } else if (tx.txType === 'expense' && tx.settlementMode === 'cari') {
          credit = tx.grossAmount;
          totalPayableBilled += tx.grossAmount;
          running -= tx.grossAmount;
        } else if (tx.txType === 'expense' && tx.settlementMode === 'cash_bank') {
          debit = tx.grossAmount;
          credit = tx.grossAmount;
          totalPayableBilled += tx.grossAmount;
          totalPaid += tx.grossAmount;
        } else if (tx.txType === 'cari_payment') {
          debit = tx.grossAmount;
          totalPaid += tx.grossAmount;
          running += tx.grossAmount;
        }

        const machine = tx.machineId ? machinesById.get(tx.machineId) : null;

        return {
          tx,
          machineName: machine ? machine.name : '',
          machinePlate: machine ? machine.plateOrSerial : '',
          debit,
          credit,
          runningBalance: round2(running),
        };
      });

      return {
        cari,
        totalReceivableBilled: round2(totalReceivableBilled),
        totalCollected: round2(totalCollected),
        totalPayableBilled: round2(totalPayableBilled),
        totalPaid: round2(totalPaid),
        netBalance: round2(running),
        entries: entries.reverse(),
      };
    });
  }, [caris, normalizedTransactions, machinesById]);

  const personnelSummaries = useMemo<PersonnelFinancialSummary[]>(() => {
    return sortedPersonnel.map((person) => {
      const pTxs = personnelTransactions
        .filter((t) => t.personnelId === person.id)
        .sort((a, b) => a.date.localeCompare(b.date));

      let totalAccrued = 0;
      let totalBonus = 0;
      let totalSalaryPaid = 0;
      let totalAdvances = 0;
      let totalDeductions = 0;
      let running = 0;

      const entries: PersonnelStatementEntry[] = pTxs.map((tx) => {
        let accruedOrBonus = 0;
        let paidOrDeducted = 0;

        if (tx.txKind === 'salary_accrual') {
          accruedOrBonus = tx.amount;
          totalAccrued += tx.amount;
          running += tx.amount;
        } else if (tx.txKind === 'bonus') {
          accruedOrBonus = tx.amount;
          totalBonus += tx.amount;
          running += tx.amount;
        } else if (tx.txKind === 'salary_payment') {
          paidOrDeducted = tx.amount;
          totalSalaryPaid += tx.amount;
          running -= tx.amount;
        } else if (tx.txKind === 'advance') {
          paidOrDeducted = tx.amount;
          totalAdvances += tx.amount;
          running -= tx.amount;
        } else if (tx.txKind === 'deduction') {
          paidOrDeducted = tx.amount;
          totalDeductions += tx.amount;
          running -= tx.amount;
        }

        return {
          tx,
          accruedOrBonus: round2(accruedOrBonus),
          paidOrDeducted: round2(paidOrDeducted),
          runningBalance: round2(running),
        };
      });

      return {
        personnel: person,
        assignedMachine: person.assignedMachineId
          ? machinesById.get(person.assignedMachineId) ?? null
          : null,
        totalAccrued: round2(totalAccrued),
        totalBonus: round2(totalBonus),
        totalSalaryPaid: round2(totalSalaryPaid),
        totalAdvances: round2(totalAdvances),
        totalDeductions: round2(totalDeductions),
        remainingBalance: round2(running),
        entries: entries.reverse(),
      };
    });
  }, [sortedPersonnel, personnelTransactions, machinesById]);

  const businessSummary = useMemo<BusinessSummary>(() => {
    const bizTxs = sortedTransactions.filter(
      (t) =>
        t.machineId === '' &&
        (t.txType === 'income' || t.txType === 'expense'),
    );
    let totalIncome = 0;
    let totalExpense = 0;
    let officialIncome = 0;
    let officialExpense = 0;
    let officialNetIncome = 0;
    let officialNetExpense = 0;
    let calculatedVat = 0;
    let deductibleVat = 0;
    let unofficialIncome = 0;
    let unofficialExpense = 0;

    const catMap = new Map<string, BusinessCategoryRow>();

    for (const tx of bizTxs) {
      const txKind = tx.txType as 'income' | 'expense';
      const catKey = `${txKind}::${tx.category}`;
      const prevCat = catMap.get(catKey) ?? {
        category: tx.category,
        txType: txKind,
        amount: 0,
        count: 0,
      };
      prevCat.amount = round2(prevCat.amount + tx.grossAmount);
      prevCat.count += 1;
      catMap.set(catKey, prevCat);

      if (tx.txType === 'income') {
        totalIncome += tx.grossAmount;
        if (tx.isOfficial) {
          officialIncome += tx.grossAmount;
          officialNetIncome += tx.netAmount;
          calculatedVat += tx.vatAmount;
        } else {
          unofficialIncome += tx.grossAmount;
        }
      } else {
        totalExpense += tx.grossAmount;
        if (tx.isOfficial) {
          officialExpense += tx.grossAmount;
          officialNetExpense += tx.netAmount;
          deductibleVat += tx.vatAmount;
        } else {
          unofficialExpense += tx.grossAmount;
        }
      }
    }

    const payableVat = round2(Math.max(0, calculatedVat - deductibleVat));
    const officialTaxBase = round2(officialNetIncome - officialNetExpense);
    const provisionalTax =
      officialTaxBase > 0
        ? round2((officialTaxBase * provisionalTaxRate) / 100)
        : 0;
    const grossNetResult = round2(totalIncome - totalExpense);
    const netResult = round2(grossNetResult - payableVat - provisionalTax);

    const categoryBreakdown = Array.from(catMap.values()).sort(
      (a, b) => b.amount - a.amount,
    );

    return {
      totalIncome: round2(totalIncome),
      totalExpense: round2(totalExpense),
      officialIncome: round2(officialIncome),
      officialExpense: round2(officialExpense),
      unofficialIncome: round2(unofficialIncome),
      unofficialExpense: round2(unofficialExpense),
      calculatedVat: round2(calculatedVat),
      deductibleVat: round2(deductibleVat),
      payableVat,
      officialTaxBase,
      provisionalTax,
      grossNetResult,
      netResult,
      categoryBreakdown,
      transactions: bizTxs,
    };
  }, [sortedTransactions, provisionalTaxRate]);

  const totalCariReceivable = useMemo(
    () =>
      cariSummaries
        .filter((c) => c.netBalance > 0)
        .reduce((s, c) => s + c.netBalance, 0),
    [cariSummaries],
  );

  const totalCariPayable = useMemo(
    () =>
      cariSummaries
        .filter((c) => c.netBalance < 0)
        .reduce((s, c) => s + Math.abs(c.netBalance), 0),
    [cariSummaries],
  );

  const monthlyVatSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        monthKey: string;
        officialIncomeGross: number;
        officialIncomeNet: number;
        calculatedVat: number;
        officialExpenseGross: number;
        officialExpenseNet: number;
        deductibleVat: number;
        paidVat: number;
      }
    >();

    const ensure = (key: string) => {
      let row = map.get(key);
      if (!row) {
        row = {
          monthKey: key,
          officialIncomeGross: 0,
          officialIncomeNet: 0,
          calculatedVat: 0,
          officialExpenseGross: 0,
          officialExpenseNet: 0,
          deductibleVat: 0,
          paidVat: 0,
        };
        map.set(key, row);
      }
      return row;
    };

    for (const tx of normalizedTransactions) {
      if (
        !tx.isOfficial ||
        (tx.txType !== 'income' && tx.txType !== 'expense')
      ) {
        continue;
      }
      const row = ensure(tx.date.slice(0, 7));
      if (tx.txType === 'income') {
        row.officialIncomeGross += tx.grossAmount;
        row.officialIncomeNet += tx.netAmount;
        row.calculatedVat += tx.vatAmount;
      } else if (tx.txType === 'expense') {
        row.officialExpenseGross += tx.grossAmount;
        row.officialExpenseNet += tx.netAmount;
        row.deductibleVat += tx.vatAmount;
      }
    }

    for (const tp of taxPayments) {
      if (tp.taxType === 'kdv') {
        const row = ensure(tp.periodLabel);
        row.paidVat += tp.amount;
      }
    }

    return Array.from(map.values())
      .sort((a, b) => b.monthKey.localeCompare(a.monthKey))
      .map((row) => ({
        ...row,
        netVatBalance: row.calculatedVat - row.deductibleVat,
        remainingAfterPayment:
          Math.max(0, row.calculatedVat - row.deductibleVat) - row.paidVat,
      }));
  }, [normalizedTransactions, taxPayments]);

  const quarterlyProvisionalTax = useMemo(() => {
    const map = new Map<
      string,
      {
        quarterKey: string;
        officialNetIncome: number;
        officialNetExpense: number;
        taxBase: number;
        paidAmount: number;
      }
    >();

    const ensure = (key: string) => {
      let row = map.get(key);
      if (!row) {
        row = {
          quarterKey: key,
          officialNetIncome: 0,
          officialNetExpense: 0,
          taxBase: 0,
          paidAmount: 0,
        };
        map.set(key, row);
      }
      return row;
    };

    for (const tx of normalizedTransactions) {
      if (
        !tx.isOfficial ||
        (tx.txType !== 'income' && tx.txType !== 'expense')
      ) {
        continue;
      }
      const qKey = getQuarterLabel(tx.date);
      const row = ensure(qKey);
      if (tx.txType === 'income') {
        row.officialNetIncome += tx.netAmount;
      } else if (tx.txType === 'expense') {
        row.officialNetExpense += tx.netAmount;
      }
      row.taxBase = row.officialNetIncome - row.officialNetExpense;
    }

    for (const tp of taxPayments) {
      if (tp.taxType === 'gecici_vergi') {
        const row = ensure(tp.periodLabel);
        row.paidAmount += tp.amount;
      }
    }

    return Array.from(map.values()).sort((a, b) =>
      b.quarterKey.localeCompare(a.quarterKey),
    );
  }, [normalizedTransactions, taxPayments]);

  const seedAccountCodeSet = useMemo(
    () => new Set(DEFAULT_CHART_OF_ACCOUNTS.map((a) => a.code)),
    [],
  );

  const persistedChartAccountIds = useMemo(
    () => new Set(rawChartAccounts.map((a) => a.id)),
    [rawChartAccounts],
  );

  const { chartAccounts, deletedChartAccounts, chartAccountsByCode } = useMemo(() => {
    const mergedMap = new Map<string, ChartAccount>();
    for (const seed of DEFAULT_CHART_OF_ACCOUNTS) {
      mergedMap.set(seed.code, {
        ...seed,
        id: `seed_${seed.code}`,
        ownerId: uid ?? '',
        isDeleted: false,
        isCustom: false,
        isSelectable: seed.isSelectable !== false,
        isPersisted: false,
      });
    }
    for (const custom of rawChartAccounts) {
      mergedMap.set(custom.code, {
        ...custom,
        isSelectable: custom.isSelectable !== false,
        isPersisted: true,
      });
    }

    const active: ChartAccount[] = [];
    const deleted: ChartAccount[] = [];
    for (const acc of mergedMap.values()) {
      if (acc.isDeleted) deleted.push(acc);
      else active.push(acc);
    }

    const sortByCode = (a: ChartAccount, b: ChartAccount) =>
      a.code.localeCompare(b.code, 'tr', { numeric: true });

    active.sort(sortByCode);
    deleted.sort(sortByCode);

    const byCode = new Map(active.map((a) => [a.code, a]));
    return {
      chartAccounts: active,
      deletedChartAccounts: deleted,
      chartAccountsByCode: byCode,
    };
  }, [rawChartAccounts, uid]);

  const sortedJournalEntries = useMemo(
    () =>
      [...journalEntries].sort((a, b) => {
        if (a.entryNo !== b.entryNo) return a.entryNo - b.entryNo;
        const prefA = (a.idPrefix ?? '').trim();
        const prefB = (b.idPrefix ?? '').trim();
        if (prefA !== prefB) return prefA.localeCompare(prefB, 'tr', { numeric: true });
        const orderA = a.lineOrder ?? (a.ba === 'Borç' ? 0 : 1);
        const orderB = b.lineOrder ?? (b.ba === 'Borç' ? 0 : 1);
        if (orderA !== orderB) return orderA - orderB;
        return a.date.localeCompare(b.date);
      }),
    [journalEntries],
  );

  const nextJournalEntryNo = useMemo(() => {
    if (journalEntries.length === 0) return 1;
    let maxNo = 0;
    for (const entry of journalEntries) {
      if (entry.entryNo > maxNo) maxNo = entry.entryNo;
    }
    return maxNo + 1;
  }, [journalEntries]);

  const accountBalancesByCode = useMemo(() => {
    const map = new Map<string, AccountBalanceStat>();
    for (const entry of journalEntries) {
      const code = entry.accountCode;
      if (!code) continue;
      const prev = map.get(code) ?? {
        debit: 0,
        credit: 0,
        balance: 0,
        entryCount: 0,
      };
      if (entry.ba === 'Borç') {
        prev.debit = round2(prev.debit + entry.totalAmount);
      } else {
        prev.credit = round2(prev.credit + entry.totalAmount);
      }
      prev.balance = round2(prev.debit - prev.credit);
      prev.entryCount += 1;
      map.set(code, prev);
    }
    return map;
  }, [journalEntries]);

  return {
    loading,
    quotaError,
    indexRequiredUrl,
    hasMoreJournalEntries,
    loadingMoreJournal,
    loadMoreJournalEntries,
    loadAllJournalEntries,
    findJournalEntriesByEntryNo,
    refreshRecentJournalEntries,
    refreshMachines,
    refreshChartAccounts,
    refreshSubUserGrants,
    machines,
    deletedMachines,
    seedMachineKeySet,
    caris,
    settlements: sortedSettlements,
    accounts,
    accountsById,
    machinesById,
    carisById,
    transactions: sortedTransactions,
    taxPayments: [...taxPayments].sort((a, b) => b.date.localeCompare(a.date)),
    checks: sortedChecks,
    loans,
    loanInstallments: [...loanInstallments].sort(
      (a, b) => a.installmentNo - b.installmentNo,
    ),
    personnel: sortedPersonnel,
    personnelTransactions: sortedPersonnelTransactions,
    subUserGrants: sortedSubUserGrants,
    chartAccounts,
    deletedChartAccounts,
    chartAccountsByCode,
    seedAccountCodeSet,
    persistedChartAccountIds,
    journalEntries: sortedJournalEntries,
    nextJournalEntryNo,
    accountBalancesByCode,
    totalCash,
    totalBank,
    totalLiquidity: totalCash + totalBank,
    totalCariReceivable,
    totalCariPayable,
    machineSummaries,
    cariSummaries,
    personnelSummaries,
    businessSummary,
    monthlyVatSummary,
    quarterlyProvisionalTax,
  };
}
