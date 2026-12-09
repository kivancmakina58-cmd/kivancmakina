export type NavTab =
  | 'data_entry'
  | 'chart_of_accounts'
  | 'machines'
  | 'reports'
  | 'kontrol'
  | 'settings';

export const ALL_NAV_TABS: { id: NavTab; label: string }[] = [
  { id: 'data_entry', label: 'Hareketler' },
  { id: 'chart_of_accounts', label: 'Hesap Planı' },
  { id: 'machines', label: 'İş Makinaları' },
  { id: 'reports', label: 'Raporlar' },
  { id: 'kontrol', label: 'Kontrol' },
  { id: 'settings', label: 'Ayarlar & Yetkiler' },
];

export type KontrolSubPageId =
  | 'fatura_kesilmeyenler'
  | 'tutari_bilgisi_olmayanlar'
  | 'yineleme_kontrol';

export const KONTROL_SUBPAGES: {
  id: KontrolSubPageId;
  label: string;
  subtitle: string;
}[] = [
  {
    id: 'fatura_kesilmeyenler',
    label: 'Fatura Kesilmeyenler',
    subtitle:
      'KDV tutarı bulunduğu halde belge numarası girilmemiş hesap hareketlerinin kontrol listesi',
  },
  {
    id: 'tutari_bilgisi_olmayanlar',
    label: 'Tutarı Bilgisi Olmayanlar',
    subtitle:
      'Toplam tutarı 1,00 TL olarak kaydedilmiş hesap hareketlerinin kontrol listesi',
  },
  {
    id: 'yineleme_kontrol',
    label: 'Yineleme Kontrol',
    subtitle:
      'Aynı evrak içinde hesap kodu, açıklama ve toplam tutar bilgisi aynı olan satırların kontrol listesi',
  },
];

export type ReportSubPageId =
  | 'cari_bakiye'
  | 'cari_hareketler'
  | 'gelir_gider_kdvli'
  | 'gelir_gider_kdvsiz'
  | 'gelir_gider_detay_kdvli'
  | 'gelir_gider_detay_kdvsiz'
  | 'gelir_gider_detay_kdv'
  | 'ortak_makina'
  | 'vadeli_ba'
  | 'nakit_akisi';

export const REPORT_SUBPAGES: {
  id: ReportSubPageId;
  label: string;
  subtitle: string;
}[] = [
  {
    id: 'cari_bakiye',
    label: 'Cari Bakiye Raporu',
    subtitle:
      'Hesap planı A/P alanı altında Kısa Kod bazında gruplanmış borç, alacak ve bakiye dağılımı',
  },
  {
    id: 'cari_hareketler',
    label: 'Cari Hareketler Raporu',
    subtitle:
      'Kısa Kod veya Hesap Kodu bazında tarih aralıklı ve devreden bakiyeli muavin ekstresi',
  },
  {
    id: 'gelir_gider_kdvli',
    label: "Gelir Gider Raporu KDV'li",
    subtitle:
      "İş makinaları Cins 1 grubu altında makina bazlı ve dönem sütunlu KDV dahil gelir ve gider dağılımı",
  },
  {
    id: 'gelir_gider_kdvsiz',
    label: "Gelir Gider Raporu KDV'siz",
    subtitle:
      "İş makinaları Cins 1 grubu altında makina bazlı ve dönem sütunlu KDV hariç (matrah) gelir ve gider dağılımı",
  },
  {
    id: 'gelir_gider_detay_kdvli',
    label: "Gelir Gider Raporu Detay KDV'li",
    subtitle:
      "İş makinaları Cins 1 grubu altında makina ve hesap adı bazında dönem sütunlu KDV dahil detaylı gelir-gider raporu",
  },
  {
    id: 'gelir_gider_detay_kdvsiz',
    label: "Gelir Gider Raporu Detay KDV'siz",
    subtitle:
      "İş makinaları Cins 1 grubu altında makina ve hesap adı bazında dönem sütunlu KDV hariç (matrah) detaylı gelir-gider raporu",
  },
  {
    id: 'gelir_gider_detay_kdv',
    label: 'Gelir Gider Raporu Detay KDV',
    subtitle:
      'İş makinaları Cins 1 grubu altında makina ve hesap adı bazında dönem sütunlu hareket KDV tutarlı detaylı gelir-gider raporu',
  },
  {
    id: 'ortak_makina',
    label: 'Ortak Makina',
    subtitle:
      'Hisse oranı %100 olmayan iş makinalarının dönem bazında gelir ve giderlerinin matrah, KDV, toplam ve ara toplam dağılımı',
  },
  {
    id: 'vadeli_ba',
    label: 'Vadeli BA Raporu',
    subtitle:
      'Hesap planı grup kodu 05 olan hesapların vade yıl-ay dönemi ve vade tarihi altında Kısa Kod sütunlu borç/alacak bakiye dağılımı',
  },
  {
    id: 'nakit_akisi',
    label: 'Nakit Akışı Raporu',
    subtitle:
      'Hesap planı grup kodu 05 olan hesapların satır bazında, vade tarihine göre yıl-ay sütunlarında borç/alacak nakit akışı dağılımı',
  },
];

export interface UserPermissions {
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canExportPdf: boolean;
}

export const FULL_PERMISSIONS: UserPermissions = {
  canCreate: true,
  canEdit: true,
  canDelete: true,
  canExportPdf: true,
};

export type SubUserStatus = 'active' | 'inactive';

export interface SubUserGrant {
  id: string; // lowercase normalized email
  ownerId: string;
  email: string;
  displayName: string;
  roleTitle: string;
  idPrefix?: string;
  status: SubUserStatus;
  allowedTabs: NavTab[];
  allowedReports?: ReportSubPageId[];
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canExportPdf: boolean;
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const SUBUSER_ROLE_PRESETS: {
  id: string;
  roleTitle: string;
  description: string;
  allowedTabs: NavTab[];
  allowedReports: ReportSubPageId[];
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canExportPdf: boolean;
}[] = [
  {
    id: 'accountant',
    roleTitle: 'Ön Muhasebe',
    description: 'Hareketler, hesap planı, iş makinaları ve raporlar (silme hariç)',
    allowedTabs: ['data_entry', 'chart_of_accounts', 'machines', 'reports', 'kontrol'],
    allowedReports: [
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
    ],
    canCreate: true,
    canEdit: true,
    canDelete: false,
    canExportPdf: true,
  },
  {
    id: 'site_manager',
    roleTitle: 'Şantiye Şefi',
    description: 'Hareket girişi ve iş makinaları takibi',
    allowedTabs: ['data_entry', 'machines'],
    allowedReports: [],
    canCreate: true,
    canEdit: false,
    canDelete: false,
    canExportPdf: true,
  },
  {
    id: 'field_operator',
    roleTitle: 'Saha Operatörü',
    description: 'Sadece hareket girişi ve iş makinaları listesi',
    allowedTabs: ['data_entry', 'machines'],
    allowedReports: [],
    canCreate: true,
    canEdit: false,
    canDelete: false,
    canExportPdf: false,
  },
  {
    id: 'partner_viewer',
    roleTitle: 'Ortak / İzleyici',
    description: 'Salt okunur hesap planı, iş makinaları ve raporlar',
    allowedTabs: ['chart_of_accounts', 'machines', 'reports', 'kontrol'],
    allowedReports: [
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
    ],
    canCreate: false,
    canEdit: false,
    canDelete: false,
    canExportPdf: true,
  },
  {
    id: 'full_admin',
    roleTitle: 'Tam Yetkili Yönetici',
    description: 'Ayarlar hariç tüm modüllerde ekleme, düzenleme, silme, raporlar ve PDF',
    allowedTabs: ['data_entry', 'chart_of_accounts', 'machines', 'reports', 'kontrol'],
    allowedReports: [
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
    ],
    canCreate: true,
    canEdit: true,
    canDelete: true,
    canExportPdf: true,
  },
];

export type MachineStatus = 'active' | 'passive' | 'maintenance' | 'idle';

export interface MachinePartner {
  name: string;
  sharePercent: number;
  phone: string;
}

export interface Machine {
  id: string;
  ownerId: string;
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
  isPersisted?: boolean;
  partners: MachinePartner[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type CariType = 'customer' | 'supplier' | 'both';

export interface Cari {
  id: string;
  ownerId: string;
  name: string;
  cariType: CariType;
  phone: string;
  taxOffice: string;
  taxNumber: string;
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type SettlementDirection = 'paid_to_partner' | 'received_from_partner';

export interface PartnerSettlement {
  id: string;
  ownerId: string;
  machineId: string;
  partnerName: string;
  direction: SettlementDirection;
  amount: number;
  accountId: string;
  date: string;
  description: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AccountType = 'cash' | 'bank';

export interface Account {
  id: string;
  ownerId: string;
  name: string;
  accountType: AccountType;
  bankName: string;
  ibanLast4: string;
  openingBalance: number;
  currentBalance: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type TransactionType =
  | 'income'
  | 'expense'
  | 'transfer'
  | 'cari_collection'
  | 'cari_payment';

export type SettlementMode = 'cash_bank' | 'cari';

export type VatRate = 0 | 1 | 10 | 20;

export interface FinanceTransaction {
  id: string;
  ownerId: string;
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
  netAmount: number;
  vatAmount: number;
  date: string;
  description: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type TaxType = 'kdv' | 'gecici_vergi';

export interface TaxPayment {
  id: string;
  ownerId: string;
  taxType: TaxType;
  periodLabel: string;
  amount: number;
  accountId: string;
  date: string;
  receiptNo: string;
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type CheckInstrumentType = 'check' | 'promissory_note';
export type CheckDirection = 'receivable' | 'payable';
export type CheckStatus = 'portfolio' | 'collected' | 'paid' | 'endorsed' | 'bounced';

export interface CheckInstrument {
  id: string;
  ownerId: string;
  instrumentType: CheckInstrumentType;
  direction: CheckDirection;
  cariId: string;
  partyName: string;
  bankName: string;
  serialNumber: string;
  amount: number;
  issueDate: string;
  dueDate: string;
  status: CheckStatus;
  machineId: string;
  settledAccountId: string;
  settledDate: string;
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type LoanStatus = 'active' | 'completed';

export interface Loan {
  id: string;
  ownerId: string;
  name: string;
  bankName: string;
  machineId: string;
  principalAmount: number;
  totalRepayment: number;
  installmentCount: number;
  paidCount: number;
  monthlyAmount: number;
  startDate: string;
  status: LoanStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type InstallmentStatus = 'pending' | 'paid';

export interface LoanInstallment {
  id: string;
  ownerId: string;
  loanId: string;
  installmentNo: number;
  dueDate: string;
  amount: number;
  status: InstallmentStatus;
  paidDate: string;
  accountId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type PersonnelStatus = 'active' | 'inactive';

export interface Personnel {
  id: string;
  ownerId: string;
  fullName: string;
  roleTitle: string;
  phone: string;
  tcNo: string;
  assignedMachineId: string;
  monthlySalary: number;
  startDate: string;
  status: PersonnelStatus;
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type PersonnelTxKind =
  | 'salary_accrual'
  | 'salary_payment'
  | 'advance'
  | 'bonus'
  | 'deduction';

export interface PersonnelTransaction {
  id: string;
  ownerId: string;
  personnelId: string;
  txKind: PersonnelTxKind;
  amount: number;
  accountId: string;
  machineId: string;
  date: string;
  periodLabel: string;
  description: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const PERSONNEL_ROLES = [
  'Ekskavatör Operatörü',
  'Bekoloder Operatörü',
  'Kamyon / Tır Şoförü',
  'Vinç Operatörü',
  'Formen / Şantiye Şefi',
  'Bakım & Tamir Ustası',
  'Yağcı / Saha Yardımcısı',
  'Ön Muhasebe / Ofis',
  'Diğer Personel',
] as const;

export const MACHINE_TYPES = [
  'Kamyon',
  'Bobcat',
  'Toprak Silindiri',
  'Yama Silindiri',
  'Telehandler',
  'Ekskavatör',
  'Traktör',
  'Bekoloder',
  'Lastikli Yükleyici',
  'Vinç',
  'Diğer',
] as const;

export const INCOME_CATEGORIES = [
  'Kira Geliri (Saatlik / Günlük)',
  'Aylık Şantiye Kiralaması',
  'Nakliye / Mobilizasyon Geliri',
  'Ekipman / Kırıcı Farkı',
  'Diğer Gelir',
] as const;

export const EXPENSE_CATEGORIES = [
  'Yakıt / Mazot',
  'Bakım, Onarım & Yedek Parça',
  'Operatör Maaşı & Harcırah',
  'Nakliye / Lowbed',
  'Sigorta, Kasko & Muayene',
  'Kredi Taksit Ödemesi',
  'Genel Ofis & Muhasebe',
  'Diğer Gider',
] as const;

export const BUSINESS_INCOME_CATEGORIES = [
  'Taşeronluk / Proje Hakedişi',
  'Genel İşletme Hizmet Geliri',
  'Hurda / Malzeme Satışı',
  'Ekipman / Yan Gelir',
  'Diğer İşletme Geliri',
] as const;

export const BUSINESS_EXPENSE_CATEGORIES = [
  'Personel Maaş & Avans',
  'SGK & Muhtasar Primleri',
  'Ofis & Şantiye Kirası',
  'Elektrik, Su & İletişim',
  'Mali Müşavir & Muhasebe',
  'Binek Araç Yakıt & Giderleri',
  'Yemek, Kırtasiye & Genel Gider',
  'Kredi Taksit Ödemesi',
  'Diğer İşletme Gideri',
] as const;

export const FIELD_LIMITS = {
  machineName: 100,
  machineType: 50,
  plateOrSerial: 40,
  notes: 500,
  partnerName: 80,
  phone: 30,
  accountName: 80,
  bankName: 80,
  ibanLast4: 32,
  category: 60,
  counterparty: 100,
  description: 300,
  receiptNo: 60,
  invoiceNo: 60,
  serialNumber: 50,
  periodLabel: 20,
  taxOffice: 80,
  taxNumber: 30,
  fullName: 100,
  roleTitle: 60,
  tcNo: 20,
  email: 128,
  displayName: 80,
  chartCode: 24,
  chartName: 120,
  chartGroup: 10,
  chartShortCode: 40,
  docNo: 60,
  journalMachine: 100,
  subUnit: 80,
  period: 7,
  idPrefix: 16,
} as const;

export type ChartAccountAPType = 'Aktif' | 'Pasif' | 'Z Sermaye' | 'Gel/Gid';

export interface ChartAccountSeed {
  code: string;
  name: string;
  group: string;
  shortCode: string;
  apType: ChartAccountAPType;
  isSelectable?: boolean;
}

export interface ChartAccount extends ChartAccountSeed {
  id: string;
  ownerId: string;
  isDeleted: boolean;
  isCustom: boolean;
  isSelectable?: boolean;
  isPersisted?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type JournalBA = 'Borç' | 'Alacak';

export interface JournalEntry {
  id: string;
  ownerId: string;
  entryNo: number; // Fiş ID (otomatik artan: 1, 2, 3...; aynı fişteki tüm satırlarda ortaktır)
  idPrefix?: string; // Kullanıcı ID başlığı (örn. KM-, OM-)
  lineOrder?: number; // Fiş içi satır sırası (1, 2, 3...)
  date: string; // TARİH (ISO YYYY-MM-DD)
  period?: string; // DÖNEM (YYYY-MM)
  docNo: string; // BELGE NO
  accountCode: string; // HESAP KODU
  accountName: string; // HESAP ADI
  ba: JournalBA; // B/A
  description: string; // AÇIKLAMA
  machine: string; // MAKİNA
  baseAmount: number; // MATRAH
  vatAmount: number; // KDV TUTAR
  totalAmount: number; // TOPLAM TUTAR
  dueDate: string; // VADE (ISO YYYY-MM-DD veya '')
  subUnit: string; // ALT BİRİM
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface JournalVoucherLineInput {
  date: string;
  period?: string;
  idPrefix?: string;
  docNo: string;
  accountCode: string;
  accountName: string;
  ba: JournalBA;
  description: string;
  machine: string;
  baseAmount: number;
  vatAmount: number;
  totalAmount: number;
  dueDate: string;
  subUnit: string;
}
