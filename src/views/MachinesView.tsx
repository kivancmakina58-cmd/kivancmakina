import { Suspense, lazy, useMemo, useState } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  Search,
  FileDown,
  Power,
  RotateCcw,
  Eye,
} from 'lucide-react';
import { ConfirmDialog, ModalDrawer } from '../components/ModalDrawer';

const MachineReportModal = lazy(() =>
  import('../components/MachineReportModal').then((m) => ({
    default: m.MachineReportModal,
  })),
);
import {
  createMachine,
  deleteMachineRecord,
  setMachineStatus,
  upsertSeedOrExistingMachine,
} from '../lib/firestoreActions';
import { buildPartnersFromShareRate } from '../data/defaultMachines';
import { formatEntryId, formatNumber, formatShortDateTR } from '../lib/format';
import {
  FULL_PERMISSIONS,
  MACHINE_TYPES,
  type FinanceTransaction,
  type JournalEntry,
  type Machine,
  type MachinePartner,
  type MachineStatus,
  type PartnerSettlement,
  type UserPermissions,
} from '../types/finance';
import type { MachineFinancialSummary } from '../hooks/useFinanceData';

interface MachinesViewProps {
  ownerId: string;
  machines: Machine[];
  deletedMachines: Machine[];
  seedMachineKeySet: Set<string>;
  machineSummaries: MachineFinancialSummary[];
  journalEntries: JournalEntry[];
  transactions: FinanceTransaction[];
  settlements: PartnerSettlement[];
  provisionalTaxRate: number;
  permissions?: UserPermissions;
  onMachinesMutated?: () => Promise<void>;
  onToast?: (msg: string) => void;
}

const STATUS_LABELS: Record<MachineStatus, string> = {
  active: 'Aktif',
  passive: 'Pasif',
  maintenance: 'Bakımda',
  idle: 'Boşta',
};

const STATUS_TEXT_CLASS: Record<MachineStatus, string> = {
  active: 'text-emerald-700',
  passive: 'text-slate-400',
  maintenance: 'text-amber-700',
  idle: 'text-sky-700',
};

const CINS1_OPTIONS = ['Makina', 'Nakliye'] as const;

export function MachinesView({
  ownerId,
  machines,
  deletedMachines,
  seedMachineKeySet,
  machineSummaries,
  journalEntries,
  transactions,
  settlements,
  provisionalTaxRate,
  permissions = FULL_PERMISSIONS,
  onMachinesMutated,
  onToast,
}: MachinesViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'passive' | 'other'>('all');
  const [cins1Filter, setCins1Filter] = useState<'all' | 'Makina' | 'Nakliye'>('all');
  const [cins2Filter, setCins2Filter] = useState<string>('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editingMachine, setEditingMachine] = useState<Machine | null>(null);
  const [detailMachine, setDetailMachine] = useState<Machine | null>(null);
  const [reportMachine, setReportMachine] = useState<Machine | null>(null);
  const [showDeletedDrawer, setShowDeletedDrawer] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState<Machine | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);

  // Form state
  const [name, setName] = useState('');
  const [shareRateInput, setShareRateInput] = useState('100');
  const [cins1, setCins1] = useState<string>('Makina');
  const [cins2, setCins2] = useState<string>('Bobcat');
  const [plateOrSerial, setPlateOrSerial] = useState('');
  const [status, setStatus] = useState<MachineStatus>('active');
  const [hourlyRate, setHourlyRate] = useState('');
  const [notes, setNotes] = useState('');
  const [partners, setPartners] = useState<MachinePartner[]>([
    { name: 'Şirket', sharePercent: 100, phone: '' },
  ]);
  const [formBusy, setFormBusy] = useState(false);
  const [formError, setFormError] = useState('');

  // Journal stats grouped by lowercased machine name
  const journalByMachineName = useMemo(() => {
    const map = new Map<
      string,
      { count: number; debit: number; credit: number; entries: JournalEntry[] }
    >();
    for (const e of journalEntries) {
      const key = e.machine.trim().toLocaleLowerCase('tr');
      if (!key) continue;
      const prev = map.get(key) ?? { count: 0, debit: 0, credit: 0, entries: [] };
      prev.count += 1;
      if (e.ba === 'Borç') prev.debit += e.totalAmount;
      else prev.credit += e.totalAmount;
      prev.entries.push(e);
      map.set(key, prev);
    }
    return map;
  }, [journalEntries]);

  const distinctCins2 = useMemo(() => {
    const set = new Set<string>();
    for (const m of machines) {
      const c2 = (m.cins2 || '').trim();
      if (c2) set.add(c2);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'tr'));
  }, [machines]);

  const stats = useMemo(() => {
    let active = 0;
    let passive = 0;
    let makina = 0;
    let nakliye = 0;
    let linkedEntries = 0;

    for (const m of machines) {
      if (m.status === 'passive') passive += 1;
      else active += 1;
      if ((m.cins1 || '').toLowerCase() === 'nakliye') nakliye += 1;
      else makina += 1;

      const jStat = journalByMachineName.get(m.name.trim().toLocaleLowerCase('tr'));
      if (jStat) linkedEntries += jStat.count;
    }

    return {
      total: machines.length,
      active,
      passive,
      makina,
      nakliye,
      linkedEntries,
    };
  }, [machines, journalByMachineName]);

  const sortedMachines = useMemo(() => {
    return [...machines].sort((a, b) => {
      const aPass = a.status === 'passive' ? 1 : 0;
      const bPass = b.status === 'passive' ? 1 : 0;
      if (aPass !== bPass) return aPass - bPass;
      return a.name.localeCompare(b.name, 'tr', { numeric: true });
    });
  }, [machines]);

  const filteredMachines = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr');
    return sortedMachines.filter((m) => {
      if (statusFilter === 'active' && m.status !== 'active') return false;
      if (statusFilter === 'passive' && m.status !== 'passive') return false;
      if (
        statusFilter === 'other' &&
        m.status !== 'maintenance' &&
        m.status !== 'idle'
      ) {
        return false;
      }
      if (cins1Filter !== 'all' && (m.cins1 || 'Makina') !== cins1Filter) {
        return false;
      }
      if (cins2Filter !== 'all' && (m.cins2 || '') !== cins2Filter) {
        return false;
      }
      if (!q) return true;
      const haystack = `${m.name} ${m.plateOrSerial} ${m.cins1 ?? ''} ${m.cins2 ?? ''} ${m.notes ?? ''}`.toLocaleLowerCase('tr');
      return haystack.includes(q);
    });
  }, [sortedMachines, search, statusFilter, cins1Filter, cins2Filter]);

  function openNewModal() {
    setEditingMachine(null);
    setName('');
    setShareRateInput('100');
    setCins1('Makina');
    setCins2('Bobcat');
    setPlateOrSerial('');
    setStatus('active');
    setHourlyRate('');
    setNotes('');
    setPartners([{ name: 'Şirket', sharePercent: 100, phone: '' }]);
    setFormError('');
    setFormOpen(true);
  }

  function openEditModal(m: Machine) {
    setEditingMachine(m);
    setName(m.name);
    const share =
      typeof m.shareRate === 'number'
        ? m.shareRate
        : m.status === 'passive'
          ? 0
          : (m.partners?.[0]?.sharePercent ?? 100);
    setShareRateInput(String(share));
    setCins1(m.cins1 || (m.machineType === 'Kamyon' ? 'Nakliye' : 'Makina'));
    setCins2(m.cins2 ?? (m.machineType !== 'Makina' && m.machineType !== 'Nakliye' ? m.machineType : ''));
    setPlateOrSerial(m.plateOrSerial);
    setStatus(m.status);
    setHourlyRate(m.hourlyRate ? String(m.hourlyRate) : '');
    setNotes(m.notes || '');
    setPartners(
      m.partners.length > 0
        ? m.partners.map((p) => ({ ...p }))
        : buildPartnersFromShareRate(share, m.notes),
    );
    setFormError('');
    setFormOpen(true);
  }

  function handleShareRatePresetOrChange(val: string) {
    setShareRateInput(val);
    const num = Math.min(100, Math.max(0, Number(val.replace(',', '.')) || 0));
    setPartners(buildPartnersFromShareRate(num, notes));
    if (num === 0 && !editingMachine) {
      setStatus('passive');
    } else if (num > 0 && status === 'passive' && !editingMachine) {
      setStatus('active');
    }
  }

  function addPartnerRow() {
    if (partners.length >= 10) return;
    setPartners([...partners, { name: '', sharePercent: 0, phone: '' }]);
  }

  function removePartnerRow(idx: number) {
    if (partners.length <= 1) return;
    setPartners(partners.filter((_, i) => i !== idx));
  }

  function updatePartnerField(
    idx: number,
    field: keyof MachinePartner,
    val: string,
  ) {
    setPartners(
      partners.map((p, i) =>
        i === idx
          ? {
              ...p,
              [field]:
                field === 'sharePercent'
                  ? Number(val.replace(',', '.')) || 0
                  : val,
            }
          : p,
      ),
    );
  }

  const totalPartnerShare = partners.reduce(
    (sum, p) => sum + (Number(p.sharePercent) || 0),
    0,
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');

    const cleanName = name.trim();
    if (!cleanName) {
      setFormError('Makina adı veya plaka zorunludur.');
      return;
    }
    const parsedShare = Math.min(
      100,
      Math.max(0, Math.round((Number(shareRateInput.replace(',', '.')) || 0) * 100) / 100),
    );
    if (partners.some((p) => !p.name.trim() || p.sharePercent <= 0)) {
      setFormError('Her ortak satırı için ad ve %0’dan büyük hisse girin.');
      return;
    }
    if (Math.abs(totalPartnerShare - 100) > 0.05) {
      setFormError(
        `Ortaklık dağılımı toplamı %100 olmalıdır (Şu an: %${totalPartnerShare.toFixed(1)}).`,
      );
      return;
    }

    const effectivePlate = plateOrSerial.trim() || cleanName.slice(0, 40);
    const effectiveType = cins2.trim() || cins1.trim() || 'Diğer';

    setFormBusy(true);
    try {
      const payload = {
        name: cleanName,
        machineType: effectiveType,
        plateOrSerial: effectivePlate,
        status,
        hourlyRate: Number(hourlyRate) || 0,
        notes: notes.trim(),
        cins1: cins1.trim(),
        cins2: cins2.trim(),
        shareRate: parsedShare,
        isDeleted: false,
        partners,
      };

      if (editingMachine) {
        await upsertSeedOrExistingMachine(ownerId, editingMachine, {
          ...payload,
          seedKey: editingMachine.seedKey ?? '',
        });
        await onMachinesMutated?.();
        onToast?.(`"${cleanName}" güncellendi.`);
      } else {
        await createMachine(ownerId, payload);
        await onMachinesMutated?.();
        onToast?.(`"${cleanName}" eklendi.`);
      }
      setFormOpen(false);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Makina kaydedilemedi.',
      );
    } finally {
      setFormBusy(false);
    }
  }

  async function handleTogglePassive(m: Machine) {
    if (!permissions.canEdit) return;
    const nextStatus: MachineStatus = m.status === 'passive' ? 'active' : 'passive';
    setTogglingId(m.id);
    try {
      await setMachineStatus(ownerId, m, nextStatus);
      await onMachinesMutated?.();
      onToast?.(
        nextStatus === 'passive'
          ? `"${m.name}" pasife alındı.`
          : `"${m.name}" aktife alındı.`,
      );
    } finally {
      setTogglingId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!confirmDelete) return;
    setDeleteBusy(true);
    try {
      const isSeed = Boolean(
        confirmDelete.seedKey && seedMachineKeySet.has(confirmDelete.seedKey),
      );
      await deleteMachineRecord(ownerId, confirmDelete, isSeed);
      await onMachinesMutated?.();
      onToast?.(`"${confirmDelete.name}" silindi.`);
      if (detailMachine?.id === confirmDelete.id) setDetailMachine(null);
      setConfirmDelete(null);
    } finally {
      setDeleteBusy(false);
    }
  }

  async function handleRestoreDeleted(m: Machine) {
    setTogglingId(m.id);
    try {
      await upsertSeedOrExistingMachine(ownerId, m, {
        name: m.name,
        machineType: m.machineType,
        plateOrSerial: m.plateOrSerial,
        status: m.status,
        hourlyRate: m.hourlyRate,
        notes: m.notes,
        cins1: m.cins1 ?? '',
        cins2: m.cins2 ?? '',
        shareRate: m.shareRate ?? 100,
        seedKey: m.seedKey ?? '',
        isDeleted: false,
        partners: m.partners,
      });
      await onMachinesMutated?.();
      onToast?.(`"${m.name}" geri yüklendi.`);
    } finally {
      setTogglingId(null);
    }
  }

  const detailEntries = useMemo(() => {
    if (!detailMachine) return [];
    const stat = journalByMachineName.get(
      detailMachine.name.trim().toLocaleLowerCase('tr'),
    );
    return stat?.entries ?? [];
  }, [detailMachine, journalByMachineName]);

  return (
    <div className="space-y-6">
      {/* Top KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Toplam Filo</div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {stats.total}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {stats.makina} Makina · {stats.nakliye} Nakliye
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Aktif Makinalar</div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-emerald-700">
            {stats.active}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            Hareketlerde öncelikli seçilebilir
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">
            Pasif / Satılan
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-600">
            {stats.passive}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            Tek tıkla aktife veya pasife alınabilir
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">
            Bağlı Fiş Satırı
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {stats.linkedEntries}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            Hareketler defterinden eşleşen kayıt
          </div>
        </div>
      </div>

      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Makina adı, cins, plaka veya not ara..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:bg-white"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'all', label: `Tümü (${stats.total})` },
                  { id: 'active', label: `Aktif (${stats.active})` },
                  { id: 'passive', label: `Pasif (${stats.passive})` },
                  { id: 'other', label: 'Bakım / Boşta' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStatusFilter(item.id)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    statusFilter === item.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {deletedMachines.length > 0 && permissions.canEdit && (
              <button
                type="button"
                onClick={() => setShowDeletedDrawer(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Silinenler ({deletedMachines.length})</span>
              </button>
            )}
            {permissions.canExportPdf && machineSummaries.length > 0 && (
              <button
                type="button"
                disabled={pdfBusy}
                onClick={async () => {
                  setPdfBusy(true);
                  try {
                    const { generateFleetSummaryPdf } = await import(
                      '../lib/statementPdf'
                    );
                    await generateFleetSummaryPdf(
                      machineSummaries,
                      provisionalTaxRate,
                    );
                  } finally {
                    setPdfBusy(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-slate-200 text-slate-800 text-xs font-semibold rounded-lg hover:bg-slate-50 disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>{pdfBusy ? 'Hazırlanıyor...' : 'Filo Özeti PDF'}</span>
              </button>
            )}
            {permissions.canCreate && (
              <button
                type="button"
                onClick={openNewModal}
                className="inline-flex items-center gap-2 px-4 py-2 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Yeni Makina Ekle</span>
              </button>
            )}
          </div>
        </div>

        {/* Secondary Classification Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-slate-500">
              Cins 1:
            </span>
            <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
              {(['all', 'Makina', 'Nakliye'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCins1Filter(c)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                    cins1Filter === c
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {c === 'all' ? 'Tümü' : c}
                </button>
              ))}
            </div>

            <span className="text-[11px] font-medium text-slate-500 ml-2">
              Cins 2:
            </span>
            <select
              value={cins2Filter}
              onChange={(e) => setCins2Filter(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
            >
              <option value="all">Tüm Alt Türler</option>
              {distinctCins2.map((c2) => (
                <option key={c2} value={c2}>
                  {c2}
                </option>
              ))}
            </select>
          </div>

          <div className="text-xs text-slate-500 font-mono tabular-nums">
            Gösterilen: <strong className="text-slate-900">{filteredMachines.length}</strong> / {machines.length}
          </div>
        </div>
      </div>

      {/* Machines Data Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filteredMachines.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-medium text-slate-700">
              Arama veya filtre kriterlerine uyan iş makinası bulunamadı.
            </p>
            {permissions.canCreate && machines.length === 0 && (
              <button
                type="button"
                onClick={openNewModal}
                className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-amber-600 text-white rounded-lg hover:bg-amber-700 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Yeni Makina Ekle</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 bg-slate-50/80">
                  <th className="py-3 px-4 w-10 text-right">#</th>
                  <th className="py-3 px-4">MAKİNALAR</th>
                  <th className="py-3 px-3 text-right">Hisse Oranı</th>
                  <th className="py-3 px-3">Cins 1</th>
                  <th className="py-3 px-3">Cins 2</th>
                  <th className="py-3 px-3">Not / Açıklama</th>
                  <th className="py-3 px-3 text-right">Hareket</th>
                  <th className="py-3 px-3">Durum</th>
                  <th className="py-3 px-4 text-right">İşlemler</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                {filteredMachines.map((m, idx) => {
                  const isPassive = m.status === 'passive';
                  const share =
                    typeof m.shareRate === 'number'
                      ? m.shareRate
                      : isPassive
                        ? 0
                        : (m.partners?.[0]?.sharePercent ?? 100);
                  const jStat = journalByMachineName.get(
                    m.name.trim().toLocaleLowerCase('tr'),
                  );

                  return (
                    <tr
                      key={m.id}
                      className={`transition-colors ${
                        isPassive
                          ? 'bg-slate-50/50 text-slate-500 hover:bg-slate-100/70'
                          : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[11px] text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-4">
                        <button
                          type="button"
                          onClick={() => setDetailMachine(m)}
                          className={`text-left font-semibold hover:underline cursor-pointer ${
                            isPassive ? 'text-slate-500' : 'text-slate-900'
                          }`}
                        >
                          {m.name}
                        </button>
                        {m.plateOrSerial &&
                          m.plateOrSerial !== m.name &&
                          !m.name.startsWith(m.plateOrSerial) && (
                            <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                              {m.plateOrSerial}
                            </div>
                          )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                        <span
                          className={
                            share === 0
                              ? 'text-slate-400'
                              : share < 100
                                ? 'text-amber-700'
                                : 'text-slate-800'
                          }
                        >
                          %{share}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-xs text-slate-700">
                        {m.cins1 || '—'}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-xs text-slate-700">
                        {m.cins2 || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-600 max-w-xs truncate">
                        {m.notes || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                        {jStat && jStat.count > 0 ? (
                          <button
                            type="button"
                            onClick={() => setDetailMachine(m)}
                            className="text-amber-700 font-semibold hover:underline cursor-pointer"
                          >
                            {jStat.count} satır
                          </button>
                        ) : (
                          <span className="text-slate-300">0</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-xs font-semibold">
                        <span className={STATUS_TEXT_CLASS[m.status]}>
                          {STATUS_LABELS[m.status]}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setDetailMachine(m)}
                            className="p-1.5 text-slate-400 hover:text-slate-900 cursor-pointer"
                            title="Detay & Hareketler"
                            aria-label="Detay"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          {permissions.canEdit && (
                            <button
                              type="button"
                              disabled={togglingId === m.id}
                              onClick={() => handleTogglePassive(m)}
                              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border cursor-pointer disabled:opacity-50 ${
                                isPassive
                                  ? 'text-emerald-700 border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100'
                                  : 'text-slate-600 border-slate-200 bg-white hover:bg-slate-100'
                              }`}
                              title={isPassive ? 'Aktife Al' : 'Pasife Al'}
                            >
                              <Power className="w-3 h-3" />
                              <span>{isPassive ? 'Aktife Al' : 'Pasife Al'}</span>
                            </button>
                          )}
                          {permissions.canEdit && (
                            <button
                              type="button"
                              onClick={() => openEditModal(m)}
                              className="p-1.5 text-slate-400 hover:text-slate-900 cursor-pointer"
                              title="Güncelle / Düzenle"
                              aria-label="Düzenle"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {permissions.canDelete && (
                            <button
                              type="button"
                              onClick={() => setConfirmDelete(m)}
                              className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                              title="Sil"
                              aria-label="Sil"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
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

      {/* Machine Detail Drawer */}
      <ModalDrawer
        open={Boolean(detailMachine)}
        onClose={() => setDetailMachine(null)}
        title={detailMachine?.name ?? 'Makina Detayı'}
        subtitle={
          detailMachine
            ? `${detailMachine.cins1 || 'Makina'}${detailMachine.cins2 ? ` · ${detailMachine.cins2}` : ''} · ${STATUS_LABELS[detailMachine.status]}`
            : ''
        }
      >
        {detailMachine && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="text-slate-500">Hisse Oranı</div>
                <div className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900">
                  %{detailMachine.shareRate ?? detailMachine.partners?.[0]?.sharePercent ?? 100}
                </div>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="text-slate-500">Cins 1 / Cins 2</div>
                <div className="mt-1 text-sm font-semibold text-slate-900">
                  {detailMachine.cins1 || '—'} / {detailMachine.cins2 || '—'}
                </div>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="text-slate-500">Durum</div>
                <div className={`mt-1 text-sm font-bold ${STATUS_TEXT_CLASS[detailMachine.status]}`}>
                  {STATUS_LABELS[detailMachine.status]}
                </div>
              </div>
            </div>

            {detailMachine.notes && (
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg text-xs">
                <div className="font-semibold text-slate-700 mb-1">Not / Açıklama</div>
                <div className="text-slate-800">{detailMachine.notes}</div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {permissions.canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    const target = detailMachine;
                    setDetailMachine(null);
                    openEditModal(target);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Güncelle</span>
                </button>
              )}
              {permissions.canEdit && (
                <button
                  type="button"
                  onClick={() => handleTogglePassive(detailMachine)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  <Power className="w-3.5 h-3.5" />
                  <span>
                    {detailMachine.status === 'passive' ? 'Aktife Al' : 'Pasife Al'}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setReportMachine(detailMachine)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 cursor-pointer"
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>Araç Raporu</span>
              </button>
            </div>

            <div className="border-t border-slate-200 pt-4">
              <h4 className="text-xs font-semibold text-slate-900 mb-2">
                Bu Makinaya İşlenen Hareketler ({detailEntries.length})
              </h4>
              {detailEntries.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Hareketler sayfasında bu makina adına kayıtlı fiş satırı henüz yok.
                </p>
              ) : (
                <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                  {detailEntries.map((e) => (
                    <div
                      key={e.id}
                      className="px-3 py-2 text-xs flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 truncate">
                          {formatEntryId(e.entryNo, e.idPrefix, true)} · {e.accountCode}{' '}
                          {e.accountName}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {formatShortDateTR(e.date)} · {e.ba}
                          {e.description ? ` · ${e.description}` : ''}
                        </div>
                      </div>
                      <div
                        className={`font-mono tabular-nums font-semibold shrink-0 ${
                          e.ba === 'Alacak' ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {e.ba === 'Alacak' ? '-' : ''}
                        {formatNumber(e.totalAmount)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </ModalDrawer>

      {/* Add/Edit Machine Drawer */}
      <ModalDrawer
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingMachine ? 'İş Makinasını Güncelle' : 'Yeni İş Makinası Ekle'}
        subtitle="Makina adı, hisse oranı, cins ve not bilgilerini girin"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Makina Adı / Plaka *
              </label>
              <input
                type="text"
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Örn. 34CRR039 veya Bobcat s590"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/30"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Durum
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as MachineStatus)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/30"
              >
                <option value="active">Aktif</option>
                <option value="passive">Pasif</option>
                <option value="maintenance">Bakımda</option>
                <option value="idle">Boşta</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Hisse Oranı (%)
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="1"
                  value={shareRateInput}
                  onChange={(e) => handleShareRatePresetOrChange(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                />
                <div className="flex items-center gap-1 shrink-0">
                  {[100, 50, 0].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => handleShareRatePresetOrChange(String(v))}
                      className={`px-2 py-2 text-[11px] font-mono rounded-md border cursor-pointer ${
                        Number(shareRateInput) === v
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      %{v}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Cins 1
              </label>
              <select
                value={cins1}
                onChange={(e) => setCins1(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/30"
              >
                {CINS1_OPTIONS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Cins 2 (Alt Tür)
              </label>
              <input
                type="text"
                list="machine-cins2-options"
                maxLength={50}
                value={cins2}
                onChange={(e) => setCins2(e.target.value)}
                placeholder="Kamyon, Bobcat, Silindir..."
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/30"
              />
              <datalist id="machine-cins2-options">
                {MACHINE_TYPES.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Plaka / Seri No (Opsiyonel)
              </label>
              <input
                type="text"
                maxLength={40}
                value={plateOrSerial}
                onChange={(e) => setPlateOrSerial(e.target.value)}
                placeholder="Boş bırakılırsa makina adı kullanılır"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/30"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Saatlik Kira (TL, Opsiyonel)
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={hourlyRate}
                onChange={(e) => setHourlyRate(e.target.value)}
                placeholder="0.00"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/30"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Not / Açıklama
            </label>
            <input
              type="text"
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Örn. 10.02.2022 %50 özcan veya satış tarihi..."
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/30"
            />
          </div>

          {/* Partners Editor */}
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-slate-900">
                  Ortaklık Dağılımı
                </div>
                <div className="text-[11px] text-slate-500">
                  Toplam %100 olmalıdır (Şu an:{' '}
                  <strong
                    className={`font-mono ${
                      Math.abs(totalPartnerShare - 100) <= 0.05
                        ? 'text-emerald-700'
                        : 'text-red-700'
                    }`}
                  >
                    %{totalPartnerShare.toFixed(1)}
                  </strong>
                  )
                </div>
              </div>
              {partners.length < 10 && (
                <button
                  type="button"
                  onClick={addPartnerRow}
                  className="text-xs font-semibold text-amber-700 hover:text-amber-800 cursor-pointer whitespace-nowrap"
                >
                  + Ortak Ekle
                </button>
              )}
            </div>

            <div className="space-y-2">
              {partners.map((p, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={p.name}
                    onChange={(e) =>
                      updatePartnerField(idx, 'name', e.target.value)
                    }
                    placeholder="Ortak Adı"
                    className="col-span-5 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                  />
                  <input
                    type="number"
                    required
                    min="0.01"
                    max="100"
                    step="0.01"
                    value={p.sharePercent || ''}
                    onChange={(e) =>
                      updatePartnerField(idx, 'sharePercent', e.target.value)
                    }
                    placeholder="%"
                    className="col-span-3 px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-md"
                  />
                  <input
                    type="text"
                    maxLength={30}
                    value={p.phone}
                    onChange={(e) =>
                      updatePartnerField(idx, 'phone', e.target.value)
                    }
                    placeholder="Telefon"
                    className="col-span-3 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                  />
                  <button
                    type="button"
                    disabled={partners.length <= 1}
                    onClick={() => removePartnerRow(idx)}
                    className="col-span-1 text-slate-400 hover:text-red-600 disabled:opacity-30 cursor-pointer flex justify-center"
                    aria-label="Ortağı kaldır"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {formError && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {formError}
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Vazgeç
            </button>
            <button
              type="submit"
              disabled={formBusy}
              className="px-5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
            >
              {formBusy ? 'Kaydediliyor...' : 'Kaydet'}
            </button>
          </div>
        </form>
      </ModalDrawer>

      {/* Deleted Seed Machines Restore Drawer */}
      <ModalDrawer
        open={showDeletedDrawer}
        onClose={() => setShowDeletedDrawer(false)}
        title="Silinen İş Makinaları"
        subtitle="Silinmiş makinaları tek tıkla tekrar listeye geri yükleyebilirsiniz"
      >
        <div className="space-y-2 max-h-96 overflow-y-auto">
          {deletedMachines.length === 0 ? (
            <p className="text-xs text-slate-500">Silinmiş makina bulunmuyor.</p>
          ) : (
            deletedMachines.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between gap-3 p-3 border border-slate-200 rounded-lg"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 truncate">
                    {m.name}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">
                    {m.cins1 || 'Makina'} · {m.cins2 || '—'} · %{m.shareRate ?? 0}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={togglingId === m.id}
                  onClick={() => handleRestoreDeleted(m)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 cursor-pointer shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Geri Al</span>
                </button>
              </div>
            ))
          )}
        </div>
      </ModalDrawer>

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title="İş Makinasını Sil"
        description={`"${confirmDelete?.name}" kaydını silmek istediğinize emin misiniz? Geçmiş muhasebe hareketleri silinmez.`}
        busy={deleteBusy}
        onCancel={() => setConfirmDelete(null)}
        onConfirm={handleConfirmDelete}
      />

      {reportMachine && (
        <Suspense fallback={null}>
          <MachineReportModal
            open={Boolean(reportMachine)}
            onClose={() => setReportMachine(null)}
            machine={reportMachine}
            transactions={transactions}
            settlements={settlements}
            provisionalTaxRate={provisionalTaxRate}
            canExportPdf={permissions.canExportPdf}
          />
        </Suspense>
      )}
    </div>
  );
}
