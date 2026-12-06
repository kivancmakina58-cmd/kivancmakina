import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { CheckCircle2, LogOut, ShieldAlert } from 'lucide-react';
import { auth, db, logoutUser } from './lib/firebase';
import { saveWorkspaceMainOwnerIdPrefix } from './lib/firestoreActions';
import { getNextEntryNoForPrefix } from './lib/format';
import { useFinanceData } from './hooks/useFinanceData';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthGate } from './components/AuthGate';
import { LayoutShell } from './components/LayoutShell';
import { DataEntryView } from './views/DataEntryView';
import { ChartOfAccountsView } from './views/ChartOfAccountsView';
import { MachinesView } from './views/MachinesView';
import { ReportsView } from './views/ReportsView';
import { KontrolView } from './views/KontrolView';
import { SettingsView } from './views/SettingsView';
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
  const [activeTab, setActiveTab] = useState<NavTab>('data_entry');
  const [activeReport, setActiveReport] = useState<ReportSubPageId>('cari_bakiye');
  const [activeKontrol, setActiveKontrol] = useState<KontrolSubPageId>(
    'fatura_kesilmeyenler',
  );
  const [toast, setToast] = useState('');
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
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!user || !user.emailVerified || !user.email) {
      setActiveGrant(null);
      setGrantResolved(true);
      return;
    }

    setGrantResolved(false);
    const emailLower = user.email.trim().toLowerCase();
    const grantRef = doc(db, 'subUserGrants', emailLower);
    const unsub = onSnapshot(
      grantRef,
      (snap) => {
        if (snap.exists()) {
          setActiveGrant({ id: snap.id, ...snap.data() } as SubUserGrant);
        } else {
          setActiveGrant(null);
        }
        setGrantResolved(true);
      },
      () => {
        setActiveGrant(null);
        setGrantResolved(true);
      },
    );

    return () => unsub();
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

    const settingsRef = doc(db, 'workspaceSettings', workspaceOwnerId);
    const unsub = onSnapshot(
      settingsRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as { mainOwnerIdPrefix?: unknown };
          const remotePrefix =
            typeof data.mainOwnerIdPrefix === 'string'
              ? data.mainOwnerIdPrefix.trim().slice(0, FIELD_LIMITS.idPrefix)
              : '';
          setMainOwnerIdPrefix(remotePrefix);
          try {
            window.localStorage.setItem('mainOwnerIdPrefix', remotePrefix);
          } catch {
            // ignore storage errors
          }
        }
      },
      () => {
        // Fallback to localStorage value if workspaceSettings read fails
      },
    );

    return () => unsub();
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
      {data.loading ? (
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
      ) : (
        <>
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
              onOpenSettings={
                allowedTabs.includes('settings')
                  ? () => setActiveTab('settings')
                  : undefined
              }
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
              onQuickEntryForAccount={(acc) => {
                setPrefilledChartAccount(acc);
                setActiveTab('data_entry');
              }}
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
              onToast={(msg) => setToast(msg)}
            />
          )}
        </>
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
