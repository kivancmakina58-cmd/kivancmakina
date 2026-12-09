import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  ShieldCheck,
  UserPlus,
  Info,
  Percent,
  Check,
  Save,
  Archive,
  FileJson,
  Loader2,
  Upload,
  RotateCcw,
  AlertTriangle,
  X,
} from 'lucide-react';
import { ConfirmDialog, ModalDrawer } from '../components/ModalDrawer';
import type { JournalMutationRefreshOptions } from '../hooks/useFinanceData';
import {
  deleteAllChartAccounts,
  deleteJournalVoucher,
  deleteSubUserGrant,
  saveSubUserGrant,
} from '../lib/firestoreActions';
import {
  downloadAccountingBackupJson,
  downloadAccountingBackupZip,
} from '../lib/backupExport';
import {
  parseAccountingBackupFile,
  restoreAccountingBackup,
  type ParsedAccountingBackup,
  type RestoreBackupSummary,
  type RestoreMode,
} from '../lib/backupRestore';
import { getVoucherKey } from '../lib/format';
import {
  ALL_NAV_TABS,
  FIELD_LIMITS,
  REPORT_SUBPAGES,
  SUBUSER_ROLE_PRESETS,
  type ChartAccount,
  type JournalEntry,
  type Machine,
  type NavTab,
  type ReportSubPageId,
  type SubUserGrant,
  type SubUserStatus,
} from '../types/finance';

interface SettingsViewProps {
  ownerId: string;
  userEmail: string;
  isMainOwner: boolean;
  grants: SubUserGrant[];
  journalEntries: JournalEntry[];
  chartAccounts: ChartAccount[];
  machines: Machine[];
  mainOwnerIdPrefix: string;
  onChangeMainOwnerIdPrefix: (val: string) => Promise<string> | string;
  provisionalTaxRate: number;
  onChangeProvisionalTaxRate: (rate: number) => void;
  enabledVatRates: number[];
  defaultVatRate: number;
  onChangeEnabledVatRates: (rates: number[]) => void;
  onChangeDefaultVatRate: (rate: number) => void;
  hasMoreJournalEntries?: boolean;
  loadingMoreJournal?: boolean;
  onLoadAllJournalEntries?: () => Promise<JournalEntry[]>;
  onJournalMutated?: (opts?: JournalMutationRefreshOptions) => Promise<void>;
  onChartMutated?: () => Promise<void>;
  onMachinesMutated?: () => Promise<void>;
  onGrantsMutated?: () => Promise<void>;
  onToast?: (msg: string) => void;
}

const ASSIGNABLE_TABS = ALL_NAV_TABS;
const ALL_REPORT_IDS: ReportSubPageId[] = REPORT_SUBPAGES.map((r) => r.id);
const STANDARD_VAT_RATES = [0, 1, 8, 10, 18, 20];
const LAST_BACKUP_STORAGE_KEY = 'lastAccountingBackupAt';

export function SettingsView({
  ownerId,
  userEmail,
  isMainOwner,
  grants,
  journalEntries,
  chartAccounts,
  machines,
  mainOwnerIdPrefix,
  onChangeMainOwnerIdPrefix,
  provisionalTaxRate,
  onChangeProvisionalTaxRate,
  enabledVatRates,
  defaultVatRate,
  onChangeEnabledVatRates,
  onChangeDefaultVatRate,
  hasMoreJournalEntries = false,
  loadingMoreJournal = false,
  onLoadAllJournalEntries,
  onJournalMutated,
  onChartMutated,
  onMachinesMutated,
  onGrantsMutated,
  onToast,
}: SettingsViewProps) {
  const [customVatInput, setCustomVatInput] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingGrant, setEditingGrant] = useState<SubUserGrant | null>(null);
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [roleTitle, setRoleTitle] = useState('Ön Muhasebe');
  const [idPrefix, setIdPrefix] = useState('');
  const [status, setStatus] = useState<SubUserStatus>('active');
  const [allowedTabs, setAllowedTabs] = useState<NavTab[]>([
    'data_entry',
    'chart_of_accounts',
    'machines',
  ]);
  const [allowedReports, setAllowedReports] = useState<ReportSubPageId[]>([
    ...ALL_REPORT_IDS,
  ]);
  const [canCreate, setCanCreate] = useState(true);
  const [canEdit, setCanEdit] = useState(true);
  const [canDelete, setCanDelete] = useState(false);
  const [canExportPdf, setCanExportPdf] = useState(true);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [confirmDelete, setConfirmDelete] = useState<SubUserGrant | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [draftOwnerIdPrefix, setDraftOwnerIdPrefix] = useState(mainOwnerIdPrefix);
  const [savingOwnerPrefix, setSavingOwnerPrefix] = useState(false);
  const [backupBusy, setBackupBusy] = useState<'zip' | 'json' | null>(null);
  const [lastBackupAt, setLastBackupAt] = useState<string>(() => {
    try {
      return window.localStorage.getItem(LAST_BACKUP_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });

  const restoreFileInputRef = useRef<HTMLInputElement | null>(null);
  const [restoreDragOver, setRestoreDragOver] = useState(false);
  const [parsingBackup, setParsingBackup] = useState(false);
  const [parsedBackup, setParsedBackup] =
    useState<ParsedAccountingBackup | null>(null);
  const [parseBackupError, setParseBackupError] = useState('');
  const [restoreMode, setRestoreMode] = useState<RestoreMode>('replace');
  const [includeJournalEntries, setIncludeJournalEntries] = useState(true);
  const [includeChartAccounts, setIncludeChartAccounts] = useState(true);
  const [includeMachines, setIncludeMachines] = useState(true);
  const [includeSettings, setIncludeSettings] = useState(true);
  const [confirmRestoreOpen, setConfirmRestoreOpen] = useState(false);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [restoreProgress, setRestoreProgress] = useState('');
  const [restoreResult, setRestoreResult] =
    useState<RestoreBackupSummary | null>(null);
  const [confirmDeleteAllVouchersOpen, setConfirmDeleteAllVouchersOpen] =
    useState(false);
  const [deletingAllVouchers, setDeletingAllVouchers] = useState(false);
  const [
    confirmDeleteAllChartAccountsOpen,
    setConfirmDeleteAllChartAccountsOpen,
  ] = useState(false);
  const [deletingAllChartAccounts, setDeletingAllChartAccounts] =
    useState(false);

  const voucherCount = useMemo(() => {
    const keys = new Set<string>();
    for (const e of journalEntries) {
      keys.add(getVoucherKey(e.entryNo, e.idPrefix));
    }
    return keys.size;
  }, [journalEntries]);

  useEffect(() => {
    setDraftOwnerIdPrefix(mainOwnerIdPrefix);
  }, [mainOwnerIdPrefix]);

  function recordBackupTime(iso: string) {
    setLastBackupAt(iso);
    try {
      window.localStorage.setItem(LAST_BACKUP_STORAGE_KEY, iso);
    } catch {
      // ignore storage errors
    }
  }

  async function handleDownloadZipBackup() {
    if (backupBusy !== null) return;
    setBackupBusy('zip');
    try {
      const entriesForBackup =
        hasMoreJournalEntries && onLoadAllJournalEntries
          ? await onLoadAllJournalEntries()
          : journalEntries;
      const res = await downloadAccountingBackupZip({
        ownerId,
        exportedBy: userEmail,
        journalEntries: entriesForBackup,
        chartAccounts,
        machines,
        grants,
        settings: {
          mainOwnerIdPrefix,
          provisionalTaxRate,
          enabledVatRates,
          defaultVatRate,
        },
      });
      recordBackupTime(res.exportedAt);
      onToast?.(`${res.filename} indirildi.`);
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'ZIP yedeği oluşturulamadı.',
      );
    } finally {
      setBackupBusy(null);
    }
  }

  async function handleDownloadJsonBackup() {
    if (backupBusy !== null) return;
    setBackupBusy('json');
    try {
      const entriesForBackup =
        hasMoreJournalEntries && onLoadAllJournalEntries
          ? await onLoadAllJournalEntries()
          : journalEntries;
      const res = downloadAccountingBackupJson({
        ownerId,
        exportedBy: userEmail,
        journalEntries: entriesForBackup,
        chartAccounts,
        machines,
        grants,
        settings: {
          mainOwnerIdPrefix,
          provisionalTaxRate,
          enabledVatRates,
          defaultVatRate,
        },
      });
      recordBackupTime(res.exportedAt);
      onToast?.(`${res.filename} indirildi.`);
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'JSON yedeği oluşturulamadı.',
      );
    } finally {
      setBackupBusy(null);
    }
  }

  async function handleSelectBackupFile(file: File | null) {
    if (!file || parsingBackup || restoreBusy) return;
    setParsingBackup(true);
    setParseBackupError('');
    setRestoreResult(null);
    try {
      const parsed = await parseAccountingBackupFile(file);
      setParsedBackup(parsed);
      setIncludeJournalEntries(parsed.hasJournalEntries);
      setIncludeChartAccounts(parsed.hasChartAccounts);
      setIncludeMachines(parsed.hasMachines);
      setIncludeSettings(parsed.hasSettings && isMainOwner);
    } catch (err) {
      setParsedBackup(null);
      setParseBackupError(
        err instanceof Error ? err.message : 'Yedek dosyası okunamadı.',
      );
    } finally {
      setParsingBackup(false);
      if (restoreFileInputRef.current) {
        restoreFileInputRef.current.value = '';
      }
    }
  }

  function clearSelectedBackup() {
    if (restoreBusy) return;
    setParsedBackup(null);
    setParseBackupError('');
    if (restoreFileInputRef.current) {
      restoreFileInputRef.current.value = '';
    }
  }

  const hasAnyRestoreSectionSelected = Boolean(
    parsedBackup &&
      ((parsedBackup.hasJournalEntries && includeJournalEntries) ||
        (parsedBackup.hasChartAccounts && includeChartAccounts) ||
        (parsedBackup.hasMachines && includeMachines) ||
        (parsedBackup.hasSettings && includeSettings)),
  );

  async function handleConfirmRestoreBackup() {
    if (!parsedBackup || restoreBusy || !hasAnyRestoreSectionSelected) return;
    setRestoreBusy(true);
    setRestoreProgress('Geri yükleme başlatılıyor...');
    setParseBackupError('');
    try {
      const summary = await restoreAccountingBackup({
        ownerId,
        userEmail,
        backup: parsedBackup,
        options: {
          mode: restoreMode,
          includeJournalEntries:
            parsedBackup.hasJournalEntries && includeJournalEntries,
          includeChartAccounts:
            parsedBackup.hasChartAccounts && includeChartAccounts,
          includeMachines: parsedBackup.hasMachines && includeMachines,
          includeSettings: parsedBackup.hasSettings && includeSettings,
        },
        onApplySettings: async (s) => {
          await onChangeMainOwnerIdPrefix(s.mainOwnerIdPrefix);
          if (s.provisionalTaxRate !== undefined) {
            onChangeProvisionalTaxRate(s.provisionalTaxRate);
          }
          if (s.enabledVatRates && s.enabledVatRates.length > 0) {
            onChangeEnabledVatRates(s.enabledVatRates);
          }
          if (s.defaultVatRate !== undefined) {
            onChangeDefaultVatRate(s.defaultVatRate);
          }
        },
        onProgress: setRestoreProgress,
      });
      const refreshTasks: Promise<void>[] = [];
      if (parsedBackup.hasJournalEntries && includeJournalEntries && onJournalMutated) {
        refreshTasks.push(onJournalMutated());
      }
      if (parsedBackup.hasChartAccounts && includeChartAccounts && onChartMutated) {
        refreshTasks.push(onChartMutated());
      }
      if (parsedBackup.hasMachines && includeMachines && onMachinesMutated) {
        refreshTasks.push(onMachinesMutated());
      }
      if (parsedBackup.hasSettings && includeSettings && onGrantsMutated) {
        refreshTasks.push(onGrantsMutated());
      }
      await Promise.all(refreshTasks);
      setConfirmRestoreOpen(false);
      setParsedBackup(null);
      setRestoreResult(summary);
      onToast?.('Yedek verileri başarıyla geri yüklendi.');
    } catch (err) {
      setConfirmRestoreOpen(false);
      setParseBackupError(
        err instanceof Error
          ? err.message
          : 'Geri yükleme sırasında beklenmeyen bir hata oluştu.',
      );
    } finally {
      setRestoreBusy(false);
      setRestoreProgress('');
    }
  }

  async function handleConfirmDeleteAllVouchers() {
    if (!isMainOwner || deletingAllVouchers || journalEntries.length === 0) {
      return;
    }
    setDeletingAllVouchers(true);
    try {
      const entriesToDelete =
        hasMoreJournalEntries && onLoadAllJournalEntries
          ? await onLoadAllJournalEntries()
          : journalEntries;
      const ids = entriesToDelete.map((e) => e.id);
      const totalVouchers = new Set(
        entriesToDelete.map((e) => getVoucherKey(e.entryNo, e.idPrefix)),
      ).size;
      await deleteJournalVoucher(ids);
      await onJournalMutated?.({ removedIds: ids });
      setConfirmDeleteAllVouchersOpen(false);
      onToast?.(
        `Tüm evraklar (${totalVouchers} evrak · ${ids.length} satır) kalıcı olarak silindi.`,
      );
    } catch (err) {
      onToast?.(
        err instanceof Error
          ? err.message
          : 'Evraklar silinirken bir hata oluştu.',
      );
    } finally {
      setDeletingAllVouchers(false);
    }
  }

  async function handleConfirmDeleteAllChartAccounts() {
    if (
      !isMainOwner ||
      deletingAllChartAccounts ||
      chartAccounts.length === 0
    ) {
      return;
    }
    setDeletingAllChartAccounts(true);
    try {
      const totalAccounts = chartAccounts.length;
      await deleteAllChartAccounts(ownerId);
      await onChartMutated?.();
      setConfirmDeleteAllChartAccountsOpen(false);
      onToast?.(
        `Tüm hesap planı kayıtları (${totalAccounts} hesap) silindi.`,
      );
    } catch (err) {
      onToast?.(
        err instanceof Error
          ? err.message
          : 'Hesap planı verileri silinirken bir hata oluştu.',
      );
    } finally {
      setDeletingAllChartAccounts(false);
    }
  }

  async function saveOwnerIdPrefix(showToast = true) {
    const cleaned = draftOwnerIdPrefix.trim().slice(0, FIELD_LIMITS.idPrefix);
    if (savingOwnerPrefix) return;
    if (cleaned === mainOwnerIdPrefix.trim() && draftOwnerIdPrefix === mainOwnerIdPrefix) {
      if (showToast) {
        onToast?.(
          cleaned
            ? `Ana yönetici ID başlığı aktif: "${cleaned}"`
            : 'Ana yönetici ID başlığı boş olarak ayarlı.',
        );
      }
      return;
    }
    setSavingOwnerPrefix(true);
    try {
      const saved = await onChangeMainOwnerIdPrefix(cleaned);
      setDraftOwnerIdPrefix(saved);
      if (showToast) {
        onToast?.(
          saved
            ? `Ana yönetici ID başlığı "${saved}" olarak kaydedildi.`
            : 'Ana yönetici ID başlığı temizlendi.',
        );
      }
    } catch (err) {
      onToast?.(
        err instanceof Error
          ? err.message
          : 'Ana yönetici ID başlığı kaydedilemedi.',
      );
    } finally {
      setSavingOwnerPrefix(false);
    }
  }

  function applyPreset(presetId: string) {
    const found = SUBUSER_ROLE_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setRoleTitle(found.roleTitle);
    setAllowedTabs([...found.allowedTabs]);
    setAllowedReports([...found.allowedReports]);
    setCanCreate(found.canCreate);
    setCanEdit(found.canEdit);
    setCanDelete(found.canDelete);
    setCanExportPdf(found.canExportPdf);
  }

  function openNewModal(presetId = 'accountant') {
    setEditingGrant(null);
    setEmail('');
    setDisplayName('');
    setIdPrefix('');
    setStatus('active');
    setNotes('');
    setError('');
    applyPreset(presetId);
    setModalOpen(true);
  }

  function openEditModal(grant: SubUserGrant) {
    setEditingGrant(grant);
    setEmail(grant.email);
    setDisplayName(grant.displayName);
    setRoleTitle(grant.roleTitle);
    setIdPrefix(grant.idPrefix || '');
    setStatus(grant.status);
    const validTabIds = new Set(ASSIGNABLE_TABS.map((t) => t.id));
    const filteredTabs = grant.allowedTabs.filter((t) => validTabIds.has(t));
    setAllowedTabs(filteredTabs);
    if (Array.isArray(grant.allowedReports)) {
      const validReportSet = new Set(ALL_REPORT_IDS);
      setAllowedReports(grant.allowedReports.filter((r) => validReportSet.has(r)));
    } else if (filteredTabs.includes('reports')) {
      setAllowedReports([...ALL_REPORT_IDS]);
    } else {
      setAllowedReports([]);
    }
    setCanCreate(grant.canCreate);
    setCanEdit(grant.canEdit);
    setCanDelete(grant.canDelete);
    setCanExportPdf(grant.canExportPdf);
    setNotes(grant.notes || '');
    setError('');
    setModalOpen(true);
  }

  function toggleTab(tabId: NavTab) {
    setAllowedTabs((prev) => {
      const exists = prev.includes(tabId);
      if (exists) {
        return prev.filter((t) => t !== tabId);
      }
      if (tabId === 'reports' && allowedReports.length === 0) {
        setAllowedReports([...ALL_REPORT_IDS]);
      }
      return [...prev, tabId];
    });
  }

  function toggleReport(reportId: ReportSubPageId) {
    setAllowedReports((prev) =>
      prev.includes(reportId)
        ? prev.filter((r) => r !== reportId)
        : [...prev, reportId],
    );
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError('Geçerli bir Google / e-posta adresi girin.');
      return;
    }
    if (normalizedEmail === userEmail.trim().toLowerCase()) {
      setError('Kendi ana yönetici e-posta adresinizi alt kullanıcı olarak ekleyemezsiniz.');
      return;
    }
    if (!displayName.trim() || !roleTitle.trim()) {
      setError('Ad soyad ve görev unvanı zorunludur.');
      return;
    }
    if (allowedTabs.length === 0) {
      setError('Alt kullanıcıya en az 1 sayfa/modül yetkisi vermelisiniz.');
      return;
    }
    if (allowedTabs.includes('reports') && allowedReports.length === 0) {
      setError('Raporlar sayfası yetkiliyse en az 1 alt rapor seçmelisiniz.');
      return;
    }

    setBusy(true);
    try {
      await saveSubUserGrant(ownerId, {
        isNew: !editingGrant,
        email: normalizedEmail,
        displayName: displayName.trim(),
        roleTitle: roleTitle.trim(),
        idPrefix: idPrefix.trim(),
        status,
        allowedTabs,
        allowedReports: allowedTabs.includes('reports') ? allowedReports : [],
        canCreate,
        canEdit,
        canDelete,
        canExportPdf,
        notes: notes.trim(),
      });
      await onGrantsMutated?.();
      setModalOpen(false);
      onToast?.(
        editingGrant
          ? `${displayName.trim()} yetkileri güncellendi.`
          : `${displayName.trim()} alt kullanıcı olarak eklendi.`,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Alt kullanıcı kaydedilemedi.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDelete() {
    if (!confirmDelete) return;
    setDeleteBusy(true);
    try {
      await deleteSubUserGrant(confirmDelete.email);
      await onGrantsMutated?.();
      setConfirmDelete(null);
      onToast?.('Alt kullanıcı yetkisi kaldırıldı.');
    } finally {
      setDeleteBusy(false);
    }
  }

  const allDisplayVatRates = Array.from(
    new Set([...STANDARD_VAT_RATES, ...enabledVatRates]),
  ).sort((a, b) => a - b);

  function toggleVatRate(rate: number) {
    if (enabledVatRates.includes(rate)) {
      if (enabledVatRates.length <= 1) {
        onToast?.('En az 1 adet aktif KDV oranı seçili kalmalıdır.');
        return;
      }
      onChangeEnabledVatRates(enabledVatRates.filter((r) => r !== rate));
      onToast?.(`%${rate} KDV oranı listeden kaldırıldı.`);
    } else {
      onChangeEnabledVatRates([...enabledVatRates, rate]);
      onToast?.(`%${rate} KDV oranı eklendi.`);
    }
  }

  function handleAddCustomVatRate(e: React.FormEvent) {
    e.preventDefault();
    const num = Math.round(Number(customVatInput.replace(',', '.')) * 100) / 100;
    if (!Number.isFinite(num) || num < 0 || num > 100) {
      onToast?.('Geçerli bir KDV oranı girin (0 - 100 arası).');
      return;
    }
    if (!enabledVatRates.includes(num)) {
      onChangeEnabledVatRates([...enabledVatRates, num]);
    }
    setCustomVatInput('');
    onToast?.(`%${num} KDV oranı aktif oranlara eklendi.`);
  }

  return (
    <div className="space-y-6">
      {/* Workspace & Tax Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 flex items-start gap-4">
          <div className="w-10 h-10 rounded-lg bg-slate-900 text-amber-400 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <h2 className="text-sm font-bold text-slate-900">
              Çalışma Alanı &amp; Yetki Seviyesi
            </h2>
            <p className="text-xs text-slate-500">
              Oturum E-postası:{' '}
              <strong className="font-mono text-slate-800">{userEmail}</strong>
            </p>
            <p className="text-xs text-slate-600 leading-relaxed">
              {isMainOwner
                ? 'Ana Yönetici hesabıyla oturum açtınız. KDV oranlarını seçebilir, alt kullanıcılar tanımlayabilir, ID başlığı belirleyebilir, sayfa/rapor erişimlerini sınırlayabilirsiniz.'
                : 'Alt kullanıcı hesabıyla bağlısınız. Alt kullanıcı ekleme ve yetki düzenleme işlemleri yalnızca ana şirket yöneticisi tarafından yapılabilir.'}
            </p>
            {isMainOwner && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void saveOwnerIdPrefix(true);
                }}
                className="pt-3 border-t border-slate-100 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="main-owner-id-prefix"
                    className="text-xs font-bold text-slate-800"
                  >
                    Ana Yönetici ID Başlığı
                  </label>
                  <span className="text-[11px] font-mono font-semibold text-amber-700">
                    Yeni Evrak Önizleme: #{draftOwnerIdPrefix.trim() || ''}1
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    id="main-owner-id-prefix"
                    type="text"
                    maxLength={FIELD_LIMITS.idPrefix}
                    value={draftOwnerIdPrefix}
                    onChange={(e) => setDraftOwnerIdPrefix(e.target.value)}
                    onBlur={() => {
                      if (draftOwnerIdPrefix.trim() !== mainOwnerIdPrefix.trim()) {
                        void saveOwnerIdPrefix(true);
                      }
                    }}
                    placeholder="Örn: AY- veya YNT-"
                    className="w-40 px-3 py-1.5 text-xs font-mono font-semibold bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                  />
                  <button
                    type="submit"
                    disabled={savingOwnerPrefix}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingOwnerPrefix ? 'Kaydediliyor...' : 'Kaydet'}</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-500">
                  Hareketler sayfasında yeni evrak kaydı yapılırken otomatik Evrak ID numarasının önünde bu başlık yer alır.
                </p>
              </form>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Varsayılan Geçici Vergi Oranı
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Araç net kârı ve vergi merkezinde kullanılan geçici vergi oranı
            </p>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-slate-700">Oran Seçimi:</span>
            <select
              value={provisionalTaxRate}
              onChange={(e) => {
                onChangeProvisionalTaxRate(Number(e.target.value));
                onToast?.('Geçici vergi oranı güncellendi.');
              }}
              className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg font-mono font-semibold text-slate-900"
            >
              <option value={15}>%15 (Şahıs İlk Dilim)</option>
              <option value={20}>%20</option>
              <option value={25}>%25 (Kurumlar Vergisi)</option>
              <option value={27}>%27</option>
              <option value={35}>%35</option>
            </select>
          </div>
        </div>
      </div>

      {/* KDV Oranları Yönetimi */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
              <Percent className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                KDV Oranları Seçimi
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Hareketler ve işlemlerde hızlı seçim için kullanılacak aktif KDV oranlarını ve varsayılan oranı seçin.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="text-xs font-medium text-slate-700">
              Varsayılan KDV:
            </label>
            <select
              value={defaultVatRate}
              onChange={(e) => {
                const nextRate = Number(e.target.value);
                onChangeDefaultVatRate(nextRate);
                onToast?.(`Varsayılan KDV oranı %${nextRate} olarak ayarlandı.`);
              }}
              className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg font-mono font-semibold text-slate-900"
            >
              {enabledVatRates.map((rate) => (
                <option key={rate} value={rate}>
                  %{rate}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            {allDisplayVatRates.map((rate) => {
              const active = enabledVatRates.includes(rate);
              const isDefault = defaultVatRate === rate;
              return (
                <button
                  key={rate}
                  type="button"
                  onClick={() => toggleVatRate(rate)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-mono font-semibold rounded-lg border transition-colors cursor-pointer ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {active && <Check className="w-3.5 h-3.5 text-amber-400" />}
                  <span>%{rate}</span>
                  {isDefault && (
                    <span className="text-[10px] font-sans font-medium text-amber-300">
                      (Varsayılan)
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <form
            onSubmit={handleAddCustomVatRate}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              inputMode="decimal"
              value={customVatInput}
              onChange={(e) => setCustomVatInput(e.target.value)}
              placeholder="Özel % (örn. 12)"
              className="w-32 px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/30"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Oran Ekle</span>
            </button>
          </form>
        </div>
      </div>

      {/* Veri Yedekleme & Geri Yükleme (ZIP / JSON) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-slate-900 text-amber-400 flex items-center justify-center shrink-0">
              <Archive className="w-4 h-4" />
            </div>
            <div className="space-y-1 min-w-0">
              <h2 className="text-sm font-bold text-slate-900">
                Veri Yedekleme &amp; Geri Yükleme (ZIP / JSON)
              </h2>
              <p className="text-xs text-slate-500">
                Fişler, hesap planı, iş makinaları ve çalışma alanı ayarlarını tek tuşla yedekleyin veya aldığınız yedek dosyasından geri yükleyin.
              </p>
              <div className="text-[11px] text-slate-600 font-medium tabular-nums pt-0.5">
                {voucherCount} Evrak ({journalEntries.length} satır{hasMoreJournalEntries ? ' yüklü · Yedeklemede tümü otomatik alınır' : ''}) · {chartAccounts.length} Hesap · {machines.length} İş Makinası
                {lastBackupAt && (
                  <>
                    {' '}
                    · Son yedekleme:{' '}
                    <span className="font-mono text-slate-800">
                      {new Date(lastBackupAt).toLocaleString('tr-TR', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleDownloadZipBackup()}
              disabled={backupBusy !== null || restoreBusy || loadingMoreJournal}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
            >
              {backupBusy === 'zip' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Archive className="w-3.5 h-3.5 text-amber-400" />
              )}
              <span>ZIP Olarak Yedekle</span>
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadJsonBackup()}
              disabled={backupBusy !== null || restoreBusy || loadingMoreJournal}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
            >
              {backupBusy === 'json' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileJson className="w-3.5 h-3.5 text-amber-700" />
              )}
              <span>JSON Olarak Yedekle</span>
            </button>
          </div>
        </div>

        {/* Yedekten Geri Yükle */}
        <div className="pt-4 border-t border-slate-100 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-slate-700" />
              <h3 className="text-xs font-bold text-slate-900">
                Yedekten Geri Yükle (.zip / .json)
              </h3>
            </div>
            <span className="text-[11px] text-slate-500">
              Tam yedek (.zip / .json) veya tekil modül JSON dosyaları desteklenir
            </span>
          </div>

          <input
            ref={restoreFileInputRef}
            type="file"
            accept=".zip,.json,application/zip,application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0] ?? null;
              void handleSelectBackupFile(file);
            }}
          />

          {!parsedBackup && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                if (!restoreBusy && !parsingBackup) setRestoreDragOver(true);
              }}
              onDragLeave={() => setRestoreDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setRestoreDragOver(false);
                const file = e.dataTransfer.files?.[0] ?? null;
                void handleSelectBackupFile(file);
              }}
              className={`rounded-xl border border-dashed p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 transition-colors ${
                restoreDragOver
                  ? 'border-amber-500 bg-amber-50/50'
                  : 'border-slate-300 bg-slate-50/70'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-white border border-slate-200 text-slate-700 flex items-center justify-center shrink-0">
                  {parsingBackup ? (
                    <Loader2 className="w-4 h-4 animate-spin text-amber-600" />
                  ) : (
                    <Upload className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-800">
                    {parsingBackup
                      ? 'Yedek dosyası çözümleniyor...'
                      : 'Yedek dosyasını buraya sürükleyip bırakın veya bilgisayarınızdan seçin'}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Desteklenen dosyalar: muhasebe-yedek-*.zip, muhasebe-yedek-*.json, tam-yedek.json
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={parsingBackup || restoreBusy}
                onClick={() => restoreFileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-slate-900 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>ZIP / JSON Dosyası Seç</span>
              </button>
            </div>
          )}

          {parseBackupError && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{parseBackupError}</span>
            </div>
          )}

          {restoreResult && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1.5">
              <div className="font-bold flex items-center gap-1.5">
                <Check className="w-4 h-4 text-emerald-700" />
                <span>Geri Yükleme Tamamlandı</span>
              </div>
              <div className="text-[11px] text-emerald-800 tabular-nums">
                {restoreResult.restoredVouchers > 0 || restoreResult.restoredJournalLines > 0
                  ? `${restoreResult.restoredVouchers} Evrak (${restoreResult.restoredJournalLines} satır) · `
                  : ''}
                {restoreResult.restoredChartAccounts > 0
                  ? `${restoreResult.restoredChartAccounts} Hesap · `
                  : ''}
                {restoreResult.restoredMachines > 0
                  ? `${restoreResult.restoredMachines} İş Makinası · `
                  : ''}
                {restoreResult.restoredSettings
                  ? `Ayarlar ve ${restoreResult.restoredSubUsers} Alt Kullanıcı`
                  : 'Seçili veriler güncellendi'}
              </div>
              {restoreResult.warnings.length > 0 && (
                <div className="text-[11px] text-amber-800 pt-1 border-t border-emerald-200/70">
                  {restoreResult.warnings.join(' ')}
                </div>
              )}
            </div>
          )}

          {parsedBackup && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-200">
                <div className="space-y-1 min-w-0">
                  <div className="text-xs font-bold text-slate-900 font-mono truncate">
                    {parsedBackup.filename}
                  </div>
                  <div className="text-[11px] text-slate-600 tabular-nums">
                    {parsedBackup.exportedAt ? (
                      <>
                        Yedek Tarihi:{' '}
                        <span className="font-mono text-slate-800">
                          {new Date(parsedBackup.exportedAt).toLocaleString('tr-TR', {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                        </span>
                      </>
                    ) : (
                      'Modül JSON Yedeği'
                    )}
                    {parsedBackup.exportedBy && (
                      <>
                        {' '}
                        · Oluşturan:{' '}
                        <span className="font-mono text-slate-800">
                          {parsedBackup.exportedBy}
                        </span>
                      </>
                    )}
                    {parsedBackup.skippedRows > 0 && (
                      <span className="text-amber-700 font-medium">
                        {' '}
                        · {parsedBackup.skippedRows} geçersiz satır atlandı
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={restoreBusy}
                  onClick={clearSelectedBackup}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded-lg cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Dosyayı Kaldır</span>
                </button>
              </div>

              {/* Section checkboxes */}
              <div className="space-y-2">
                <div className="text-[11px] font-bold text-slate-700">
                  Geri Yüklenecek Bölümler
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <label
                    className={`flex items-start gap-2.5 p-3 rounded-lg border bg-white text-xs ${
                      parsedBackup.hasJournalEntries
                        ? 'border-slate-200 cursor-pointer hover:border-slate-300'
                        : 'border-slate-100 opacity-50 cursor-not-allowed'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={!parsedBackup.hasJournalEntries || restoreBusy}
                      checked={parsedBackup.hasJournalEntries && includeJournalEntries}
                      onChange={(e) => setIncludeJournalEntries(e.target.checked)}
                      className="mt-0.5 w-3.5 h-3.5 accent-slate-900"
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">
                        Fişler / Hareketler
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {parsedBackup.hasJournalEntries
                          ? `${parsedBackup.voucherCount} Evrak (${parsedBackup.journalEntries.length} satır)`
                          : 'Yedekte yok'}
                      </div>
                    </div>
                  </label>

                  <label
                    className={`flex items-start gap-2.5 p-3 rounded-lg border bg-white text-xs ${
                      parsedBackup.hasChartAccounts
                        ? 'border-slate-200 cursor-pointer hover:border-slate-300'
                        : 'border-slate-100 opacity-50 cursor-not-allowed'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={!parsedBackup.hasChartAccounts || restoreBusy}
                      checked={parsedBackup.hasChartAccounts && includeChartAccounts}
                      onChange={(e) => setIncludeChartAccounts(e.target.checked)}
                      className="mt-0.5 w-3.5 h-3.5 accent-slate-900"
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">
                        Hesap Planı
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {parsedBackup.hasChartAccounts
                          ? `${parsedBackup.chartAccounts.length} Hesap`
                          : 'Yedekte yok'}
                      </div>
                    </div>
                  </label>

                  <label
                    className={`flex items-start gap-2.5 p-3 rounded-lg border bg-white text-xs ${
                      parsedBackup.hasMachines
                        ? 'border-slate-200 cursor-pointer hover:border-slate-300'
                        : 'border-slate-100 opacity-50 cursor-not-allowed'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={!parsedBackup.hasMachines || restoreBusy}
                      checked={parsedBackup.hasMachines && includeMachines}
                      onChange={(e) => setIncludeMachines(e.target.checked)}
                      className="mt-0.5 w-3.5 h-3.5 accent-slate-900"
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">
                        İş Makinaları
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {parsedBackup.hasMachines
                          ? `${parsedBackup.machines.length} İş Makinası`
                          : 'Yedekte yok'}
                      </div>
                    </div>
                  </label>

                  <label
                    className={`flex items-start gap-2.5 p-3 rounded-lg border bg-white text-xs ${
                      parsedBackup.hasSettings && isMainOwner
                        ? 'border-slate-200 cursor-pointer hover:border-slate-300'
                        : 'border-slate-100 opacity-50 cursor-not-allowed'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={!parsedBackup.hasSettings || !isMainOwner || restoreBusy}
                      checked={parsedBackup.hasSettings && isMainOwner && includeSettings}
                      onChange={(e) => setIncludeSettings(e.target.checked)}
                      className="mt-0.5 w-3.5 h-3.5 accent-slate-900"
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">
                        Ayarlar &amp; Yetkiler
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {!isMainOwner
                          ? 'Yalnızca ana yönetici'
                          : parsedBackup.hasSettings && parsedBackup.settings
                            ? `KDV, ID Başlık, ${parsedBackup.settings.subUserGrants.length} Alt Kullanıcı`
                            : 'Yedekte yok'}
                      </div>
                    </div>
                  </label>
                </div>
              </div>

              {/* Restore Mode */}
              <div className="space-y-2">
                <div className="text-[11px] font-bold text-slate-700">
                  Geri Yükleme Yöntemi
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  <label
                    className={`flex items-start gap-2.5 p-3 rounded-lg border cursor-pointer text-xs ${
                      restoreMode === 'replace'
                        ? 'border-slate-900 bg-white'
                        : 'border-slate-200 bg-white/70 hover:bg-white'
                    }`}
                  >
                    <input
                      type="radio"
                      name="restoreMode"
                      value="replace"
                      disabled={restoreBusy}
                      checked={restoreMode === 'replace'}
                      onChange={() => setRestoreMode('replace')}
                      className="mt-0.5 accent-slate-900"
                    />
                    <div>
                      <div className="font-semibold text-slate-900">
                        Mevcut Verilerin Yerine Yükle (Tam Geri Yükleme)
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Seçili bölümlerdeki mevcut kayıtlar yedekteki verilerle değiştirilir; Evrak ID numaraları korunur.
                      </div>
                    </div>
                  </label>

                  <label
                    className={`flex items-start gap-2.5 p-3 rounded-lg border cursor-pointer text-xs ${
                      restoreMode === 'merge'
                        ? 'border-slate-900 bg-white'
                        : 'border-slate-200 bg-white/70 hover:bg-white'
                    }`}
                  >
                    <input
                      type="radio"
                      name="restoreMode"
                      value="merge"
                      disabled={restoreBusy}
                      checked={restoreMode === 'merge'}
                      onChange={() => setRestoreMode('merge')}
                      className="mt-0.5 accent-slate-900"
                    />
                    <div>
                      <div className="font-semibold text-slate-900">
                        Mevcut Verilere Ekle / Birleştir
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Mevcut kayıtlar silinmez; yedekteki fişler sıradaki yeni Evrak ID ile eklenir, hesap ve makinalar güncellenir.
                      </div>
                    </div>
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="text-[11px] text-slate-600 flex items-center gap-1.5">
                  {restoreBusy && restoreProgress ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-700" />
                      <span className="font-medium text-slate-800">
                        {restoreProgress}
                      </span>
                    </>
                  ) : restoreMode === 'replace' ? (
                    <>
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>
                        Tam geri yükleme seçili bölümlerdeki mevcut verilerin üzerine yazar. Öncesinde güncel bir yedek almanız önerilir.
                      </span>
                    </>
                  ) : (
                    <span>
                      Seçili yedek kayıtları mevcut çalışma alanınıza eklenecektir.
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    disabled={restoreBusy}
                    onClick={clearSelectedBackup}
                    className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg cursor-pointer"
                  >
                    Vazgeç
                  </button>
                  <button
                    type="button"
                    disabled={restoreBusy || !hasAnyRestoreSectionSelected}
                    onClick={() => setConfirmRestoreOpen(true)}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    {restoreBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="w-3.5 h-3.5" />
                    )}
                    <span>Seçili Verileri Geri Yükle</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Hareketler Verilerini Temizle */}
        {isMainOwner && (
          <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="space-y-0.5">
              <div className="text-xs font-bold text-rose-800">
                Hareketler Verilerini Temizle
              </div>
              <p className="text-[11px] text-slate-600">
                Hareketler sayfasındaki kayıtlı tüm evrakları (
                {hasMoreJournalEntries
                  ? `şu an ${voucherCount} evrak · ${journalEntries.length} satır yüklü, silme sırasında tüm kayıtlar yüklenip silinir`
                  : `${voucherCount} evrak · ${journalEntries.length} satır`}
                ) kalıcı olarak siler. Hesap Planı ve İş Makinaları kayıtları korunur.
              </p>
            </div>
            <button
              type="button"
              disabled={
                journalEntries.length === 0 ||
                deletingAllVouchers ||
                deletingAllChartAccounts ||
                restoreBusy
              }
              onClick={() => setConfirmDeleteAllVouchersOpen(true)}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>
                {deletingAllVouchers
                  ? 'Siliniyor...'
                  : `Tüm Evrakları Sil (${voucherCount})`}
              </span>
            </button>
          </div>
        )}

        {/* Hesap Planı Verilerini Temizle */}
        {isMainOwner && (
          <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="space-y-0.5">
              <div className="text-xs font-bold text-rose-800">
                Hesap Planı Verilerini Temizle
              </div>
              <p className="text-[11px] text-slate-600">
                Hesap Planı sayfasındaki aktif tüm hesap kayıtlarını (
                {chartAccounts.length} hesap) temizler. Hareketler ve İş
                Makinaları kayıtları korunur.
              </p>
            </div>
            <button
              type="button"
              disabled={
                chartAccounts.length === 0 ||
                deletingAllChartAccounts ||
                deletingAllVouchers ||
                restoreBusy
              }
              onClick={() => setConfirmDeleteAllChartAccountsOpen(true)}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>
                {deletingAllChartAccounts
                  ? 'Siliniyor...'
                  : `Tüm Hesap Planını Sil (${chartAccounts.length})`}
              </span>
            </button>
          </div>
        )}
      </div>

      {!isMainOwner ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
          <p className="text-sm font-medium text-slate-800">
            Alt kullanıcı yönetimi yalnızca ana şirket hesabına açıktır.
          </p>
        </div>
      ) : (
        <>
          {/* Quick Role Presets */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Alt Kullanıcı &amp; Görev Sınırlama Yönetimi
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Alt kullanıcının Google hesabı e-postasını tanımlayın; giriş yaptığında yalnızca izin verdiğiniz sayfa ve işlemleri görür.
                </p>
              </div>
              <button
                type="button"
                onClick={() => openNewModal('accountant')}
                className="inline-flex items-center gap-2 px-4 py-2 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Yeni Alt Kullanıcı Ekle</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3">
              {SUBUSER_ROLE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => openNewModal(preset.id)}
                  className="text-left p-3.5 rounded-lg border border-slate-200 hover:border-amber-400 hover:bg-amber-50/40 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900">
                      {preset.roleTitle}
                    </span>
                    <UserPlus className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">
                    {preset.description}
                  </p>
                </button>
              ))}
            </div>
          </div>

          {/* Defined Sub-users Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Tanımlı Alt Kullanıcılar ({grants.length})
              </h3>
            </div>

            {grants.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Henüz alt kullanıcı tanımlanmadı. Yukarıdan hazır bir görev şablonu seçerek veya &ldquo;Yeni Alt Kullanıcı Ekle&rdquo; diyerek başlayabilirsiniz.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 bg-slate-50/70">
                      <th className="py-2.5 px-5">Kullanıcı &amp; E-posta</th>
                      <th className="py-2.5 px-4">Görev Unvanı</th>
                      <th className="py-2.5 px-4">Erişebildiği Modüller</th>
                      <th className="py-2.5 px-4">İşlem Yetkileri</th>
                      <th className="py-2.5 px-4">Durum</th>
                      <th className="py-2.5 px-5 text-right">İşlem</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                    {grants.map((g) => {
                      const permList = [
                        g.canCreate ? 'Ekleme' : null,
                        g.canEdit ? 'Düzenleme' : null,
                        g.canDelete ? 'Silme' : null,
                        g.canExportPdf ? 'PDF' : null,
                      ].filter(Boolean);

                      const validTabs = g.allowedTabs.filter((tid) =>
                        ALL_NAV_TABS.some((t) => t.id === tid),
                      );
                      const tabNames = validTabs
                        .map(
                          (tid) =>
                            ALL_NAV_TABS.find((t) => t.id === tid)?.label ?? tid,
                        )
                        .join(', ');
                      const validReportIds = validTabs.includes('reports')
                        ? Array.isArray(g.allowedReports)
                          ? g.allowedReports.filter((rid) =>
                              ALL_REPORT_IDS.includes(rid),
                            )
                          : ALL_REPORT_IDS
                        : [];
                      const reportNames = validReportIds
                        .map(
                          (rid) =>
                            REPORT_SUBPAGES.find((r) => r.id === rid)?.label ??
                            rid,
                        )
                        .join(', ');

                      return (
                        <tr key={g.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-5">
                            <div className="font-semibold text-slate-900">
                              {g.displayName}
                            </div>
                            <div className="text-xs font-mono text-slate-500">
                              {g.email}
                            </div>
                            {g.idPrefix && (
                              <div className="text-[11px] font-mono font-semibold text-amber-700 mt-0.5">
                                ID Başlık: {g.idPrefix} (Örn: #{g.idPrefix}1)
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-xs font-medium text-slate-800">
                            {g.roleTitle}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600 max-w-xs">
                            <div className="font-medium text-slate-800">
                              {validTabs.length} Sayfa
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {tabNames || '—'}
                            </div>
                            {validTabs.includes('reports') && (
                              <div className="text-[11px] text-amber-700 truncate mt-0.5">
                                Raporlar: {reportNames || 'Yetki yok'}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-700">
                            {permList.length > 0
                              ? permList.join(' · ')
                              : 'Sadece Görüntüleme'}
                          </td>
                          <td className="py-3 px-4 text-xs font-semibold">
                            <span
                              className={
                                g.status === 'active'
                                  ? 'text-emerald-700'
                                  : 'text-slate-400'
                              }
                            >
                              {g.status === 'active' ? 'Aktif' : 'Pasif'}
                            </span>
                          </td>
                          <td className="py-3 px-5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditModal(g)}
                                className="p-1.5 text-slate-400 hover:text-slate-900 cursor-pointer"
                                aria-label="Yetkiyi Düzenle"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDelete(g)}
                                className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                                aria-label="Alt Kullanıcıyı Sil"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="p-4 rounded-xl bg-slate-100 border border-slate-200 flex items-start gap-2.5 text-xs text-slate-600">
            <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
            <span>
              Tanımladığınız alt kullanıcı bu uygulamaya kendi Google hesabıyla (e-posta adresi birebir eşleşecek şekilde) giriş yaptığında doğrudan sizin şirket verilerinize yalnızca verdiğiniz yetkiler çerçevesinde erişir.
            </span>
          </div>
        </>
      )}

      {/* Add/Edit Sub-User Modal */}
      <ModalDrawer
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editingGrant
            ? 'Alt Kullanıcı Yetkisini Düzenle'
            : 'Yeni Alt Kullanıcı Tanımla'
        }
        subtitle="Sayfa erişimlerini ve işlem yetkilerini belirleyin"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {!editingGrant && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Hazır Görev Şablonu Uygula
              </label>
              <div className="flex flex-wrap gap-1.5">
                {SUBUSER_ROLE_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applyPreset(p.id)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-md border cursor-pointer ${
                      roleTitle === p.roleTitle
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {p.roleTitle}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Google / E-posta Adresi
              </label>
              <input
                type="email"
                required
                disabled={Boolean(editingGrant)}
                maxLength={128}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="muhasebe@firma.com"
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Ad Soyad
              </label>
              <input
                type="text"
                required
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Örn. Mehmet Kaya"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Görev Unvanı
              </label>
              <input
                type="text"
                required
                maxLength={60}
                value={roleTitle}
                onChange={(e) => setRoleTitle(e.target.value)}
                placeholder="Ön Muhasebe / Şantiye Şefi"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                ID Başlık (Opsiyonel)
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.idPrefix}
                value={idPrefix}
                onChange={(e) => setIdPrefix(e.target.value)}
                placeholder="Örn: KM-"
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
              />
              <span className="block text-[10px] font-mono text-slate-500 mt-1">
                Önizleme: #{idPrefix.trim() || ''}1
              </span>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Erişim Durumu
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as SubUserStatus)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
              >
                <option value="active">Aktif (Girebilir)</option>
                <option value="inactive">Pasif (Erişim Durduruldu)</option>
              </select>
            </div>
          </div>

          {/* Allowed Tabs */}
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900">
                Görebileceği Sayfalar ({allowedTabs.length})
              </span>
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setAllowedTabs(ASSIGNABLE_TABS.map((t) => t.id));
                    if (allowedReports.length === 0) {
                      setAllowedReports([...ALL_REPORT_IDS]);
                    }
                  }}
                  className="text-amber-700 font-semibold hover:underline cursor-pointer"
                >
                  Tümünü Seç
                </button>
                <button
                  type="button"
                  onClick={() => setAllowedTabs([])}
                  className="text-slate-500 hover:underline cursor-pointer"
                >
                  Temizle
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {ASSIGNABLE_TABS.map((t) => (
                <label
                  key={t.id}
                  className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={allowedTabs.includes(t.id)}
                    onChange={() => toggleTab(t.id)}
                    className="w-3.5 h-3.5 accent-slate-900"
                  />
                  <span className="truncate">{t.label}</span>
                </label>
              ))}
            </div>

            {allowedTabs.includes('reports') && (
              <div className="pt-2.5 mt-2 border-t border-slate-200 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-800">
                    Raporlar Alt Sayfa Yetkileri ({allowedReports.length}/
                    {REPORT_SUBPAGES.length})
                  </span>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setAllowedReports([...ALL_REPORT_IDS])}
                      className="text-amber-700 font-semibold hover:underline cursor-pointer"
                    >
                      Tüm Raporlar
                    </button>
                    <button
                      type="button"
                      onClick={() => setAllowedReports([])}
                      className="text-slate-500 hover:underline cursor-pointer"
                    >
                      Temizle
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {REPORT_SUBPAGES.map((rep) => (
                    <label
                      key={rep.id}
                      className="flex items-center gap-2 text-xs text-slate-700 bg-white px-2.5 py-1.5 rounded border border-slate-200 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={allowedReports.includes(rep.id)}
                        onChange={() => toggleReport(rep.id)}
                        className="w-3.5 h-3.5 accent-slate-900"
                      />
                      <span className="truncate">{rep.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Action Permissions */}
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
            <div className="text-xs font-semibold text-slate-900">
              İşlem &amp; Görev Yetkileri
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={canCreate}
                  onChange={(e) => setCanCreate(e.target.checked)}
                  className="w-3.5 h-3.5 accent-slate-900"
                />
                <span>Yeni Kayıt Ekleme</span>
              </label>
              <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={canEdit}
                  onChange={(e) => setCanEdit(e.target.checked)}
                  className="w-3.5 h-3.5 accent-slate-900"
                />
                <span>Kayıt Düzenleme</span>
              </label>
              <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={canDelete}
                  onChange={(e) => setCanDelete(e.target.checked)}
                  className="w-3.5 h-3.5 accent-slate-900"
                />
                <span>Kayıt Silme</span>
              </label>
              <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={canExportPdf}
                  onChange={(e) => setCanExportPdf(e.target.checked)}
                  className="w-3.5 h-3.5 accent-slate-900"
                />
                <span>PDF Ekstre / Sunum İndirme</span>
              </label>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Not (Opsiyonel)
            </label>
            <input
              type="text"
              maxLength={300}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Sorumluluk alanı notu..."
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
            />
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg cursor-pointer"
            >
              Vazgeç
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
            >
              {busy ? 'Kaydediliyor...' : 'Yetkiyi Kaydet'}
            </button>
          </div>
        </form>
      </ModalDrawer>

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title="Alt Kullanıcıyı Kaldır"
        description={`"${confirmDelete?.displayName}" (${confirmDelete?.email}) kullanıcısının şirket verilerinize erişimi tamamen kaldırılacaktır.`}
        busy={deleteBusy}
        onCancel={() => setConfirmDelete(null)}
        onConfirm={handleConfirmDelete}
      />

      <ConfirmDialog
        open={confirmRestoreOpen}
        title="Yedekten Geri Yüklemeyi Onayla"
        description={
          restoreMode === 'replace'
            ? `"${parsedBackup?.filename ?? ''}" dosyasındaki seçili veriler mevcut kayıtların yerine yüklenecektir. Seçili bölümlerdeki mevcut veriler silinip yedekle değiştirilecektir.`
            : `"${parsedBackup?.filename ?? ''}" dosyasındaki seçili veriler mevcut çalışma alanınıza eklenecektir.`
        }
        confirmLabel="Geri Yükle"
        busy={restoreBusy}
        onCancel={() => {
          if (!restoreBusy) setConfirmRestoreOpen(false);
        }}
        onConfirm={() => void handleConfirmRestoreBackup()}
      />

      <ConfirmDialog
        open={confirmDeleteAllVouchersOpen}
        title="Tüm Evrakları Sil"
        description={`Hareketler sayfasındaki kayıtlı tüm evraklar (${voucherCount} evrak · ${journalEntries.length} satır) kalıcı olarak silinecektir. Hesap Planı ve İş Makinaları kayıtlarınız korunur. Devam etmek istiyor musunuz?`}
        confirmLabel="Tümünü Sil"
        busy={deletingAllVouchers}
        onCancel={() => {
          if (!deletingAllVouchers) setConfirmDeleteAllVouchersOpen(false);
        }}
        onConfirm={() => void handleConfirmDeleteAllVouchers()}
      />

      <ConfirmDialog
        open={confirmDeleteAllChartAccountsOpen}
        title="Tüm Hesap Planını Sil"
        description={`Hesap Planı sayfasındaki aktif tüm hesap kayıtları (${chartAccounts.length} hesap) temizlenecektir. Hareketler ve İş Makinaları kayıtlarınız korunur. Devam etmek istiyor musunuz?`}
        confirmLabel="Tümünü Sil"
        busy={deletingAllChartAccounts}
        onCancel={() => {
          if (!deletingAllChartAccounts) {
            setConfirmDeleteAllChartAccountsOpen(false);
          }
        }}
        onConfirm={() => void handleConfirmDeleteAllChartAccounts()}
      />
    </div>
  );
}
