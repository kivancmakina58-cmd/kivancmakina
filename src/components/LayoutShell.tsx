import { useState } from 'react';
import {
  TableProperties,
  BookOpenText,
  Truck,
  BarChart3,
  ClipboardCheck,
  ChevronDown,
  ChevronRight,
  Settings,
  Plus,
  LogOut,
  Menu,
  X,
  HardHat,
} from 'lucide-react';
import {
  KONTROL_SUBPAGES,
  REPORT_SUBPAGES,
  type KontrolSubPageId,
  type NavTab,
  type ReportSubPageId,
} from '../types/finance';

interface LayoutShellProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  activeReport?: ReportSubPageId;
  onSelectReport?: (reportId: ReportSubPageId) => void;
  activeKontrol?: KontrolSubPageId;
  onSelectKontrol?: (kontrolId: KontrolSubPageId) => void;
  userEmail: string;
  userName: string;
  onSignOut: () => void;
  onOpenNewTransaction: () => void;
  allowedTabs?: NavTab[];
  allowedReports?: ReportSubPageId[];
  canCreate?: boolean;
  isSubUser?: boolean;
  subUserRoleTitle?: string;
  children: React.ReactNode;
}

const NAV_ITEMS: { id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'data_entry', label: 'Hareketler', icon: TableProperties },
  { id: 'chart_of_accounts', label: 'Hesap Planı', icon: BookOpenText },
  { id: 'machines', label: 'İş Makinaları', icon: Truck },
  { id: 'reports', label: 'Raporlar', icon: BarChart3 },
  { id: 'kontrol', label: 'Kontrol', icon: ClipboardCheck },
  { id: 'settings', label: 'Ayarlar & Yetkiler', icon: Settings },
];

export function LayoutShell({
  activeTab,
  onSelectTab,
  activeReport = 'cari_bakiye',
  onSelectReport,
  activeKontrol = 'fatura_kesilmeyenler',
  onSelectKontrol,
  userEmail,
  userName,
  onSignOut,
  onOpenNewTransaction,
  allowedTabs,
  allowedReports,
  canCreate = true,
  isSubUser = false,
  subUserRoleTitle = '',
  children,
}: LayoutShellProps) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const visibleNavItems = allowedTabs
    ? NAV_ITEMS.filter((item) => allowedTabs.includes(item.id))
    : NAV_ITEMS;

  const visibleReports = allowedReports
    ? REPORT_SUBPAGES.filter((r) => allowedReports.includes(r.id))
    : REPORT_SUBPAGES;

  const currentNav =
    visibleNavItems.find((i) => i.id === activeTab) ??
    NAV_ITEMS.find((i) => i.id === activeTab) ??
    NAV_ITEMS[0];

  const currentReportLabel =
    activeTab === 'reports'
      ? visibleReports.find((r) => r.id === activeReport)?.label ?? ''
      : activeTab === 'kontrol'
        ? KONTROL_SUBPAGES.find((k) => k.id === activeKontrol)?.label ?? ''
        : '';

  function handleSelect(id: NavTab) {
    onSelectTab(id);
    setMobileNavOpen(false);
  }

  function handleSelectSubReport(reportId: ReportSubPageId) {
    onSelectTab('reports');
    onSelectReport?.(reportId);
    setMobileNavOpen(false);
  }

  function handleSelectSubKontrol(kontrolId: KontrolSubPageId) {
    onSelectTab('kontrol');
    onSelectKontrol?.(kontrolId);
    setMobileNavOpen(false);
  }

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200">
      <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2.5">
        <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-700 shrink-0">
          <HardHat className="w-4 h-4" />
        </div>
        <span className="font-display font-bold text-sm text-slate-900 whitespace-nowrap truncate">
          Kıvanç Makina
        </span>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          const isReports = item.id === 'reports';
          const isKontrol = item.id === 'kontrol';
          const hasSubMenu = isReports || isKontrol;
          return (
            <div key={item.id} className="space-y-1">
              <button
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      active ? 'text-amber-400' : 'text-slate-400'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {hasSubMenu &&
                  (active ? (
                    <ChevronDown className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  ))}
              </button>

              {isReports && active && visibleReports.length > 0 && (
                <div className="pl-5 space-y-1">
                  {visibleReports.map((sub) => {
                    const subActive = activeReport === sub.id;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => handleSelectSubReport(sub.id)}
                        className={`w-full text-left px-3 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap truncate ${
                          subActive
                            ? 'bg-amber-50 text-amber-800 font-semibold border border-amber-200/80'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        {sub.label}
                      </button>
                    );
                  })}
                </div>
              )}

              {isKontrol && active && KONTROL_SUBPAGES.length > 0 && (
                <div className="pl-5 space-y-1">
                  {KONTROL_SUBPAGES.map((sub) => {
                    const subActive = activeKontrol === sub.id;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => handleSelectSubKontrol(sub.id)}
                        className={`w-full text-left px-3 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap truncate ${
                          subActive
                            ? 'bg-amber-50 text-amber-800 font-semibold border border-amber-200/80'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        {sub.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      <div className="p-3 border-t border-slate-200">
        <div className="px-3 py-2 mb-1">
          <div className="text-xs font-semibold text-slate-900 truncate">
            {userName || 'Kullanıcı'}
          </div>
          <div className="text-xs text-slate-500 truncate">{userEmail}</div>
          {isSubUser && subUserRoleTitle && (
            <div className="text-[11px] font-medium text-amber-700 truncate mt-0.5">
              Görev: {subUserRoleTitle}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap"
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" />
          <span>Çıkış Yap</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden bg-slate-900/40"
          onClick={() => setMobileNavOpen(false)}
        >
          <div
            className="w-64 h-full bg-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-end p-2 border-b border-slate-100 lg:hidden">
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900"
                aria-label="Menüyü Kapat"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-8 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
              aria-label="Menü"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap">
                Filo Muhasebe
              </span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <h1 className="font-display font-semibold text-slate-900 truncate">
                {currentNav.label}
              </h1>
              {currentReportLabel && (
                <>
                  <span className="text-slate-300 hidden md:inline">/</span>
                  <span className="text-slate-600 hidden md:inline truncate">
                    {currentReportLabel}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {visibleNavItems.some((item) => item.id === 'settings') && (
              <button
                type="button"
                onClick={() => handleSelect('settings')}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === 'settings'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Settings className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Ayarlar</span>
              </button>
            )}
            {canCreate && visibleNavItems.some((item) => item.id === 'data_entry') && (
              <button
                type="button"
                onClick={onOpenNewTransaction}
                className="inline-flex items-center gap-2 px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>Yeni Evrak</span>
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-[1360px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
