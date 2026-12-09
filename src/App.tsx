import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, getDoc, getDocFromCache } from 'firebase/firestore';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Info,
  LogOut,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  auth,
  db,
  FIRESTORE_UPGRADE_URL,
  isQuotaExceededError,
  logoutUser,
} from './lib/firebase';
import { saveWorkspaceMainOwnerIdPrefix } from './lib/firestoreActions';
import { getNextEntryNoForPrefix } from './lib/format';
import { useFinanceData } from './hooks/useFinanceData';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthGate } from './components/AuthGate';
import { LayoutShell } from './components/LayoutShell';

const DataEntryView = lazy(() =>
  import('./views/DataEntryView').then((m) => ({ default: m.DataEntryView })),
);
const ChartOfAccountsView = lazy(() =>
  import('./views/ChartOfAccountsView').then((m) => ({
    default: m.ChartOfAccountsView,
  })),
);
const MachinesView = lazy(() =>
  import('./views/MachinesView').then((m) => ({ default: m.MachinesView })),
);
const ReportsView = lazy(() =>
  import('./views/ReportsView').then((m) => ({ default: m.ReportsView })),
);
const KontrolView = lazy(() =>
  import('./views/KontrolView').then((m) => ({ default: m.KontrolView })),
);
const SettingsView = lazy(() =>
  import('./views/SettingsView').then((m) => ({ default: m.SettingsView })),
);
import {
  ALL_NAV_TABS,
  FIELD_LIMITS,
  FULL_PERMISSIONS,
  REPORT_SUBPAGES,
  type ChartAccount,
  type KontrolSubPageId,
  type NavTab,
  type ReportSubPageId,
  type SubUserGrant,
  type UserPermissions,
} from './types/finance';

function AppContent() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [activeGrant, setActiveGrant] = useState<SubUserGrant | null>(null);
  const [grantResolved, setGrantResolved] = useState(false);
  const [authQuotaError, setAuthQuotaError] = useState(false);
  const [activeTab, setActiveTab] = useState<NavTab>('data_entry');
  const [activeReport, setActiveReport] = useState<ReportSubPageId>('cari_bakiye');
  const [activeKontrol, setActiveKontrol] = useState<KontrolSubPageId>(
    'fatura_kesilmeyenler',
  );
  const [toast, setToast] = useState('');
  const [indexBannerDismissed, setIndexBannerDismissed] = useState(false);
  const [prefilledChartAccount, setPrefilledChartAccount] =
    useState<ChartAccount | null>(null);
  const [provisionalTaxRate, setProvisionalTaxRate] = useState<number>(() => {
    try {
      const saved = window.localStorage.getItem('provisionalTaxRate');
      const num = Number(saved);
      return [15, 20, 25, 27, 35].includes(num) ? num : 25;
    } catch {
      return 25;
    }
  });
  const [enabledVatRates, setEnabledVatRates] = useState<number[]>(() => {
    try {
      const raw = window.localStorage.getItem('enabledVatRates');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const valid = Array.from(
            new Set(
              parsed
                .map((n) => Number(n))
                .filter((n) => Number.isFinite(n) && n >= 0 && n <= 100),
            ),
          ).sort((a, b) => a - b);
          if (valid.length > 0) return valid;
        }
      }
    } catch {
      // ignore storage errors
    }
    return [0, 1, 8, 10, 18, 20];
  });
  const [defaultVatRate, setDefaultVatRate] = useState<number>(() => {
    try {
      const saved = window.localStorage.getItem('defaultVatRate');
      const num = Number(saved);
      return Number.isFinite(num) && num >= 0 && num <= 100 ? num : 20;
    } catch {
      return 20;
    }
  });
  const [mainOwnerIdPrefix, setMainOwnerIdPrefix] = useState<string>(() => {
    try {
      return (window.localStorage.getItem('mainOwnerIdPrefix') ?? '').slice(
        0,
        FIELD_LIMITS.idPrefix,
      );
    } catch {
      return '';
    }
  });

  async function handleChangeMainOwnerIdPrefix(prefix: string): Promise<string> {
    const cleaned = prefix.trim().slice(0, FIELD_LIMITS.idPrefix);
    setMainOwnerIdPrefix(cleaned);
    try {
      window.localStorage.setItem('mainOwnerIdPrefix', cleaned);
    } catch {
      // ignore storage errors
    }
    const targetOwnerId = activeGrant?.ownerId ?? user?.uid;
    if (user && user.emailVerified && isMainOwner && targetOwnerId) {
      return await saveWorkspaceMainOwnerIdPrefix(targetOwnerId, cleaned);
    }
    return cleaned;
  }

  function handleChangeProvisionalTaxRate(rate: number) {
    setProvisionalTaxRate(rate);
    try {
      window.localStorage.setItem('provisionalTaxRate', String(rate));
    } catch {
      // ignore storage errors
    }
  }

  function handleChangeEnabledVatRates(rates: number[]) {
    const cleaned = Array.from(
      new Set(
        rates
          .map((n) => Math.round(Number(n) * 100) / 100)
          .filter((n) => Number.isFinite(n) && n >= 0 && n <= 100),
      ),
    ).sort((a, b) => a - b);
    const next = cleaned.length > 0 ? cleaned : [0];
    setEnabledVatRates(next);
    if (!next.includes(defaultVatRate)) {
      const fallbackDefault = next[next.length - 1];
      setDefaultVatRate(fallbackDefault);
      try {
        window.localStorage.setItem('defaultVatRate', String(fallbackDefault));
      } catch {
        // ignore storage errors
      }
    }
    try {
      window.localStorage.setItem('enabledVatRates', JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }

  function handleChangeDefaultVatRate(rate: number) {
    setDefaultVatRate(rate);
    if (!enabledVatRates.includes(rate)) {
      handleChangeEnabledVatRates([...enabledVatRates, rate]);
    }
    try {
      window.localStorage.setItem('defaultVatRate', String(rate));
    } catch {
      // ignore storage errors
    }
  }

  useEffect(() => {
    void import('./views/DataEntryView');
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!user || !user.emailVerified || !user.email) {
      setActiveGrant(null);
      setAuthQuotaError(false);
      setGrantResolved(true);
      return;
    }

    let cancelled = false;
    setGrantResolved(false);
    setAuthQuotaError(false);
    const emailLower = user.email.trim().toLowerCase();
    const grantRef = doc(db, 'subUserGrants', emailLower);

    void (async () => {
      try {
        const snap = await getDoc(grantRef);
        if (cancelled) return;
        if (snap.exists()) {
          setActiveGrant({ id: snap.id, ...snap.data() } as SubUserGrant);
        } else {
          setActiveGrant(null);
        }
      } catch (err) {
        if (cancelled) return;
        if (isQuotaExceededError(err)) {
          setAuthQuotaError(true);
          try {
            const cached = await getDocFromCache(grantRef);
            if (!cancelled && cached.exists()) {
              setActiveGrant({ id: cached.id, ...cached.data() } as SubUserGrant);
            }
          } catch {
            // ignore missing cache
          }
        } else {
          setActiveGrant(null);
        }
      } finally {
        if (!cancelled) {
          setGrantResolved(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user?.uid, user?.email, user?.emailVerified]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(''), 3500);
    return () => window.clearTimeout(id);
  }, [toast]);

  const isSubUser = Boolean(activeGrant);
  const isMainOwner = !isSubUser;
  const isInactiveSubUser = activeGrant?.status === 'inactive';
  const workspaceOwnerId = activeGrant?.ownerId ?? user?.uid ?? null;

  useEffect(() => {
    if (
      !user ||
      !user.emailVerified ||
      !grantResolved ||
      isInactiveSubUser ||
      !workspaceOwnerId
    ) {
      return;
    }

    let cancelled = false;
    const settingsRef = doc(db, 'workspaceSettings', workspaceOwnerId);
    void (async () => {
      try {
        const snap = await getDoc(settingsRef);
        if (!cancelled && snap.exists()) {
          const settingsData = snap.data() as { mainOwnerIdPrefix?: unknown };
          const remotePrefix =
            typeof settingsData.mainOwnerIdPrefix === 'string'
              ? settingsData.mainOwnerIdPrefix
                  .trim()
                  .slice(0, FIELD_LIMITS.idPrefix)
              : '';
          setMainOwnerIdPrefix(remotePrefix);
          try {
            window.localStorage.setItem('mainOwnerIdPrefix', remotePrefix);
          } catch {
            // ignore storage errors
          }
        }
      } catch {
        // Fallback to localStorage value if workspaceSettings read fails
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user, grantResolved, isInactiveSubUser, workspaceOwnerId]);

  const allowedReports = useMemo<ReportSubPageId[]>(() => {
    const allIds = REPORT_SUBPAGES.map((r) => r.id);
    if (!activeGrant) return allIds;
    if (!activeGrant.allowedTabs.includes('reports')) return [];
    if (Array.isArray(activeGrant.allowedReports)) {
      const validSet = new Set(allIds);
      return activeGrant.allowedReports.filter((r) => validSet.has(r));
    }
    return allIds;
  }, [activeGrant]);

  const allowedTabs = useMemo<NavTab[]>(() => {
    const validIds = new Set(ALL_NAV_TABS.map((t) => t.id));
    if (activeGrant) {
      const filtered = activeGrant.allowedTabs.filter((t) => {
        if (!validIds.has(t)) return false;
        if (
          t === 'reports' &&
          Array.isArray(activeGrant.allowedReports) &&
          activeGrant.allowedReports.length === 0
        ) {
          return false;
        }
        return true;
      });
      return filtered.length > 0 ? filtered : ['data_entry'];
    }
    return ALL_NAV_TABS.map((t) => t.id);
  }, [activeGrant]);

  const activeIdPrefix = useMemo(
    () =>
      (activeGrant ? activeGrant.idPrefix ?? '' : mainOwnerIdPrefix)
        .trim()
        .slice(0, FIELD_LIMITS.idPrefix),
    [activeGrant, mainOwnerIdPrefix],
  );

  const permissions = useMemo<UserPermissions>(() => {
    if (activeGrant) {
      return {
        canCreate: activeGrant.canCreate,
        canEdit: activeGrant.canEdit,
        canDelete: activeGrant.canDelete,
        canExportPdf: activeGrant.canExportPdf,
      };
    }
    return FULL_PERMISSIONS;
  }, [activeGrant]);

  useEffect(() => {
    if (allowedTabs.length > 0 && !allowedTabs.includes(activeTab)) {
      setActiveTab(allowedTabs[0]);
    }
  }, [allowedTabs, activeTab]);

  useEffect(() => {
    if (allowedReports.length > 0 && !allowedReports.includes(activeReport)) {
      setActiveReport(allowedReports[0]);
    }
  }, [allowedReports, activeReport]);

  const data = useFinanceData(
    workspaceOwnerId,
    Boolean(user && user.emailVerified && grantResolved && !isInactiveSubUser),
    provisionalTaxRate,
    isMainOwner,
    {
      loadMachineLegacy: activeTab === 'machines',
      loadSubUserGrants: activeTab === 'settings',
    },
  );

  const nextEntryNoForActivePrefix = useMemo(
    () => getNextEntryNoForPrefix(data.journalEntries, activeIdPrefix),
    [data.journalEntries, activeIdPrefix],
  );

  if (!authReady || (user && user.emailVerified && !grantResolved)) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm text-slate-500">
          Oturum ve yetkiler kontrol ediliyor...
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthGate />;
  }

  if (isInactiveSubUser && activeGrant) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-base font-bold text-slate-900">
              Alt Kullanıcı Erişimi Pasif
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              <strong className="font-mono text-slate-800">
                {user.email}
              </strong>{' '}
              ({activeGrant.roleTitle}) hesabı şirket yöneticisi tarafından pasif
              duruma getirilmiştir. Tekrar erişim için yöneticinizle iletişime
              geçin.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void logoutUser()}
            className="inline-flex items-center justify-center gap-2 w-full px-4 py-2.5 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Çıkış Yap</span>
          </button>
        </div>
      </div>
    );
  }

  const effectiveOwnerId = workspaceOwnerId ?? user.uid;

  return (
    <LayoutShell
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      activeReport={activeReport}
      onSelectReport={setActiveReport}
      activeKontrol={activeKontrol}
      onSelectKontrol={setActiveKontrol}
      userEmail={user.email ?? ''}
      userName={activeGrant?.displayName || user.displayName || 'Kullanıcı'}
      onSignOut={() => void logoutUser()}
      onOpenNewTransaction={() => setActiveTab('data_entry')}
      allowedTabs={allowedTabs}
      allowedReports={allowedReports}
      canCreate={permissions.canCreate}
      isSubUser={isSubUser}
      subUserRoleTitle={activeGrant?.roleTitle ?? ''}
    >
      {(authQuotaError || data.quotaError) && (
        <div className="mb-4 bg-amber-50 border border-amber-300 rounded-xl p-4 text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-semibold text-amber-900">
                Günlük Ücretsiz Veritabanı Okuma Kotası Doldu
              </div>
              <p className="text-amber-800 leading-relaxed">
                Kayıtlarınız silinmemiştir ve veritabanında güvenle saklanmaktadır.
                Ücretsiz Firestore günlük okuma kotası (50.000 okuma/gün) Pasifik
                saatiyle gece yarısı (TSİ ~11:00) otomatik sıfırlanır.
                {data.journalEntries.length > 0
                  ? ' Şu an önbellekteki kayıtlar görüntüleniyor.'
                  : ''}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href={FIRESTORE_UPGRADE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-700 text-white font-semibold rounded-lg hover:bg-amber-800 whitespace-nowrap"
            >
              <span>Veritabanını Yükselt</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-amber-300 text-amber-900 font-semibold rounded-lg hover:bg-amber-100 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Yenile</span>
            </button>
          </div>
        </div>
      )}

      {data.indexRequiredUrl && !indexBannerDismissed && (
        <div className="mb-4 bg-sky-50 border border-sky-200 rounded-xl px-4 py-3 text-xs text-sky-950 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Info className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="font-semibold text-sky-900">
                En Hızlı Açılış (300 Satır Sıralama) İçin Tek Tık İndeks Önerilir
              </div>
              <p className="text-sky-800 leading-relaxed">
                150.000+ satırda açılışın yalnızca 300 okuma ile çalışması için Firestore bileşik indeksini tek tıkla oluşturabilirsiniz.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href={data.indexRequiredUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-sky-700 text-white font-semibold rounded-lg hover:bg-sky-800 whitespace-nowrap"
            >
              <span>İndeksi Oluştur</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <button
              type="button"
              onClick={() => setIndexBannerDismissed(true)}
              aria-label="Bildirimi kapat"
              className="inline-flex items-center justify-center p-1.5 bg-white border border-sky-200 text-sky-800 rounded-lg hover:bg-sky-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {data.loading ? (
        <div className="space-y-4">
          <div className="text-xs font-medium text-slate-500 px-1">
            Hareketler ve hesap planı yükleniyor, lütfen bekleyin...
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse"
              />
            ))}
          </div>
          <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
        </div>
      ) : (authQuotaError || data.quotaError) &&
        data.journalEntries.length === 0 &&
        activeTab !== 'chart_of_accounts' &&
        activeTab !== 'machines' &&
        activeTab !== 'settings' ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
          <AlertTriangle className="w-8 h-8 text-amber-600 mx-auto" />
          <h2 className="text-sm font-bold text-slate-900">
            Sunucu Kotası Dolduğu İçin Hareketler Şu An Alınamıyor
          </h2>
          <p className="text-xs text-slate-600 max-w-lg mx-auto leading-relaxed">
            Kayıtlı tüm evraklarınız ve hareketleriniz veritabanında eksiksiz
            durmaktadır. Ücretsiz günlük okuma kotası sıfırlandığında veya
            Firebase veritabanı planı yükseltildiğinde verileriniz otomatik
            olarak yüklenecektir.
          </p>
        </div>
      ) : (
        <Suspense
          fallback={
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse"
                  />
                ))}
              </div>
              <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
            </div>
          }
        >
          {activeTab === 'data_entry' && (
            <DataEntryView
              ownerId={effectiveOwnerId}
              journalEntries={data.journalEntries}
              nextEntryNo={nextEntryNoForActivePrefix}
              userIdPrefix={activeIdPrefix}
              chartAccounts={data.chartAccounts}
              chartAccountsByCode={data.chartAccountsByCode}
              machines={data.machines}
              permissions={permissions}
              vatRates={enabledVatRates}
              defaultVatRate={defaultVatRate}
              prefilledAccount={prefilledChartAccount}
              onClearPrefilledAccount={() => setPrefilledChartAccount(null)}
              hasMoreJournalEntries={data.hasMoreJournalEntries}
              loadingMoreJournal={data.loadingMoreJournal}
              onLoadMoreJournalEntries={data.loadMoreJournalEntries}
              onLoadAllJournalEntries={data.loadAllJournalEntries}
              onSearchEntryById={data.findJournalEntriesByEntryNo}
              onJournalMutated={data.refreshRecentJournalEntries}
              onToast={(msg) => setToast(msg)}
            />
          )}

          {activeTab === 'chart_of_accounts' && (
            <ChartOfAccountsView
              ownerId={effectiveOwnerId}
              chartAccounts={data.chartAccounts}
              deletedChartAccounts={data.deletedChartAccounts}
              seedAccountCodeSet={data.seedAccountCodeSet}
              persistedChartAccountIds={data.persistedChartAccountIds}
              accountBalancesByCode={data.accountBalancesByCode}
              permissions={permissions}
              onChartMutated={data.refreshChartAccounts}
              onToast={(msg) => setToast(msg)}
            />
          )}

          {activeTab === 'machines' && (
            <MachinesView
              ownerId={effectiveOwnerId}
              machines={data.machines}
              deletedMachines={data.deletedMachines}
              seedMachineKeySet={data.seedMachineKeySet}
              machineSummaries={data.machineSummaries}
              journalEntries={data.journalEntries}
              transactions={data.transactions}
              settlements={data.settlements}
              provisionalTaxRate={provisionalTaxRate}
              permissions={permissions}
              onMachinesMutated={data.refreshMachines}
              onToast={(msg) => setToast(msg)}
            />
          )}

          {activeTab === 'reports' && (
            <ReportsView
              activeReport={activeReport}
              onSelectReport={setActiveReport}
              allowedReports={allowedReports}
              chartAccounts={data.chartAccounts}
              chartAccountsByCode={data.chartAccountsByCode}
              journalEntries={data.journalEntries}
              machines={data.machines}
              canExportPdf={permissions.canExportPdf}
              hasMoreJournalEntries={data.hasMoreJournalEntries}
              loadingMoreJournal={data.loadingMoreJournal}
              onLoadAllJournalEntries={data.loadAllJournalEntries}
              onNavigateToDataEntry={() => setActiveTab('data_entry')}
              onToast={(msg) => setToast(msg)}
            />
          )}

          {activeTab === 'kontrol' && (
            <KontrolView
              activeSubPage={activeKontrol}
              chartAccounts={data.chartAccounts}
              chartAccountsByCode={data.chartAccountsByCode}
              journalEntries={data.journalEntries}
              canExportPdf={permissions.canExportPdf}
              hasMoreJournalEntries={data.hasMoreJournalEntries}
              loadingMoreJournal={data.loadingMoreJournal}
              onLoadAllJournalEntries={data.loadAllJournalEntries}
              onNavigateToDataEntry={() => setActiveTab('data_entry')}
              onToast={(msg) => setToast(msg)}
            />
          )}

          {activeTab === 'settings' && allowedTabs.includes('settings') && (
            <SettingsView
              ownerId={effectiveOwnerId}
              userEmail={user.email ?? ''}
              isMainOwner={isMainOwner}
              grants={data.subUserGrants}
              journalEntries={data.journalEntries}
              chartAccounts={data.chartAccounts}
              machines={data.machines}
              mainOwnerIdPrefix={mainOwnerIdPrefix}
              onChangeMainOwnerIdPrefix={handleChangeMainOwnerIdPrefix}
              provisionalTaxRate={provisionalTaxRate}
              onChangeProvisionalTaxRate={handleChangeProvisionalTaxRate}
              enabledVatRates={enabledVatRates}
              defaultVatRate={defaultVatRate}
              onChangeEnabledVatRates={handleChangeEnabledVatRates}
              onChangeDefaultVatRate={handleChangeDefaultVatRate}
              hasMoreJournalEntries={data.hasMoreJournalEntries}
              loadingMoreJournal={data.loadingMoreJournal}
              onLoadAllJournalEntries={data.loadAllJournalEntries}
              onJournalMutated={data.refreshRecentJournalEntries}
              onChartMutated={data.refreshChartAccounts}
              onMachinesMutated={data.refreshMachines}
              onGrantsMutated={data.refreshSubUserGrants}
              onToast={(msg) => setToast(msg)}
            />
          )}
        </Suspense>
      )}

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2 px-4 py-2.5 bg-slate-900 text-white text-xs font-medium rounded-lg shadow-lg">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}
    </LayoutShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
