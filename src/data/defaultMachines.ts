import type { MachinePartner, MachineStatus } from '../types/finance';

export interface MachineSeed {
  seedKey: string;
  name: string;
  shareRate: number;
  cins1: string;
  cins2: string;
  notes: string;
  status: MachineStatus;
}

const RAW_MACHINE_ROWS: [string, number, string, string, string][] = [
  ['20F4936', 100, 'Nakliye', 'Kamyon', ''],
  ['34CRR039', 100, 'Nakliye', 'Kamyon', ''],
  ['34ECM293', 100, 'Nakliye', 'Kamyon', ''],
  ['34EDU911', 100, 'Nakliye', 'Kamyon', ''],
  ['34GR1481', 100, 'Nakliye', 'Kamyon', ''],
  ['34KDE409', 100, 'Nakliye', 'Kamyon', ''],
  ['34KKJ423', 100, 'Nakliye', 'Kamyon', ''],
  ['34KV6485', 100, 'Nakliye', 'Kamyon', ''],
  ['34MLB375', 100, 'Nakliye', 'Kamyon', ''],
  ['54SL511', 100, 'Nakliye', 'Kamyon', ''],
  ['Amman Asc110 2006', 100, 'Makina', 'Toprak Silindiri', ''],
  ['Amman Asc110 2007', 100, 'Makina', 'Toprak Silindiri', ''],
  ['Amman Asc110 2008', 50, 'Makina', 'Toprak Silindiri', '01.09.2018 %50 özcan'],
  ['Amman Asc110 2010', 50, 'Makina', 'Toprak Silindiri', '18.03.2022 %50 özcan'],
  ['Bobcat 1840 2024', 50, 'Makina', 'Telehandler', '26.04.2024 %50 özcan'],
  ['Bobcat s175 2012', 50, 'Makina', 'Bobcat', '11.03.2020 %50 özcan'],
  ['Bobcat s550 2023', 50, 'Makina', 'Bobcat', '16.03.2023 %50 özcan'],
  ['Bobcat s590 1 2023 11565', 50, 'Makina', 'Bobcat', '28.03.2023 %50 özcan'],
  ['Bobcat s590 2 2023 11671', 50, 'Makina', 'Bobcat', '12.05.2023 %50 özcan'],
  ['Bobcat s590 3 2023 11696', 50, 'Makina', 'Bobcat', '15.06.2023 %50 özcan'],
  ['Bomag 2017 Bw120 1 421152', 50, 'Makina', 'Yama Silindiri', '10.08.2023 %50 özcan'],
  ['Bomag 2018 Bw120 1 21915', 50, 'Makina', 'Yama Silindiri', '10.02.2022 %50 özcan'],
  ['Bomag 2018 Bw120 3 21939', 50, 'Makina', 'Yama Silindiri', '10.02.2022 %50 özcan'],
  ['Bomag 2022 Bw100', 50, 'Makina', 'Yama Silindiri', '06.05.2026 %50 özcan'],
  ['Bomag 2022 Bw120 423005', 50, 'Makina', 'Yama Silindiri', '10.11.2022 %50 özcan'],
  ['Bomag 213D-4 2013', 50, 'Makina', 'Toprak Silindiri', '22.04.2025 %50 özcan'],
  ['Cat 262c 2010', 50, 'Makina', 'Bobcat', '07.06.2022 %50 özcan'],
  ['Gehl 4640 2012', 50, 'Makina', 'Bobcat', '13.01.2021 %50 özcan'],
  ['Gehl 4640 2014', 50, 'Makina', 'Bobcat', '08.10.2022 %50 özcan'],
  ['Gehl 5640 2012', 50, 'Makina', 'Bobcat', '29.11.2022 %50 özcan'],
  ['Gehl 6640 1 2011', 50, 'Makina', 'Bobcat', '11.03.2020 %50 özcan'],
  ['Gehl 6640 3 2008', 50, 'Makina', 'Bobcat', '30.03.2022 %50 özcan'],
  ['Gehl 6640 4 2011', 50, 'Makina', 'Bobcat', '12.05.2022 %50 özcan'],
  ['Gehl 6640 5 2010', 50, 'Makina', 'Bobcat', '24.02.2023 %50 özcan'],
  ['Gehl r190 2015', 50, 'Makina', 'Bobcat', '27.12.2021 %50 özcan'],
  ['Gehl v270 2013 1', 50, 'Makina', 'Bobcat', '29.11.2022 %50 özcan'],
  ['Gehl v270 2015 1', 50, 'Makina', 'Bobcat', '07.03.2023 %50 özcan'],
  ['Gehl v270 2015 2', 50, 'Makina', 'Bobcat', '17.07.2024 %50 özcan'],
  ['Hitachi zx48u 2022', 50, 'Makina', 'Ekskavatör', '10.06.2022 %50 özcan'],
  ['Kiralama', 100, 'Makina', '', ''],
  ['Kiralık Makina', 100, 'Makina', '', ''],
  ['Manitou 1840 2024 1', 50, 'Makina', 'Telehandler', '17.07.2024 %50 özcan'],
  ['Manitou 1840 2024 2', 50, 'Makina', 'Telehandler', '08.11.2024 %50 özcan'],
  ['Manitou 1840 2024 3', 50, 'Makina', 'Telehandler', '29.11.2024 %50 özcan'],
  ['Manitou 625 2025', 50, 'Makina', 'Telehandler', '11.04.2025 %50 özcan'],
  ['Mustang SL2700 2014', 50, 'Makina', 'Bobcat', '18.08.2022 %50 özcan'],
  ['Nakliye', 100, 'Nakliye', '', ''],
  ['18AAP417 Traktör', 100, 'Makina', 'Traktör', ''],
  ['Kubota u17 2023 1', 0, 'Makina', 'Ekskavatör', '09.06.2023 %50 özcan'],
  ['Kubota u17 2023 2', 0, 'Makina', 'Ekskavatör', '13.06.2023 %50 özcan'],
  ['Bobcat s530', 0, 'Makina', '', '30.04.2020 satıldı'],
  ['Amman Av23 2012', 0, 'Makina', 'Yama Silindiri', '12.04.2021 %50 özcan'],
  ['Vibromax Silindir 132 2006', 0, 'Makina', 'Toprak Silindiri', '19.02.2018 %50 özcan'],
  ['Xcmg Silindir 2007', 0, 'Makina', '', "11.02.2020 satıldı azer'e"],
  ['Bomag Silindir 2009', 0, 'Makina', '', '15.07.2018 1/2 tolga'],
  ['Cat Mini Yükleyici 246C', 0, 'Makina', '', '01.01.2018 tolga öztürk %50'],
  ['Vibromax Silindir 1102 1994', 0, 'Makina', '', 'satıldı'],
  ['Yeni Vibromax Silindir 132 2006', 0, 'Makina', '', 'satıldı'],
  ['Gehl 4640 2007', 0, 'Makina', '', '12.12.2020 satıldı osman böyükelhan'],
  ['Bobcat s175', 0, 'Makina', '', '11.03.2020 1/2 özcan'],
  ['34BV6816', 0, 'Nakliye', '', 'satıldı'],
  ['Bomag 2012 213D', 0, 'Makina', '', 'satıldı 31.01.2022'],
  ['34DB2639', 0, 'Nakliye', '', '06.04.2022 satış'],
  ['Bomag Silindir 2011', 0, 'Makina', '', '11.04.2022 satış'],
  ['Bomag 2005 Bw120Ad4', 0, 'Makina', '', '13.12.2021 %50 özcan'],
  ['Bobcat s650 2014', 0, 'Makina', 'Bobcat', '01.10.2017 Kubilay %25'],
  ['Gehl 6640 2 2011', 0, 'Makina', 'Bobcat', '11.06.2021 %50 özcan'],
  ['Bomag 2018 Bw120 2 21934', 0, 'Makina', 'Yama Silindiri', '10.02.2022 %50 özcan'],
  ['Bobcat s205 2012', 0, 'Makina', 'Bobcat', '19.01.2021 %50 özcan'],
  ['Hamm HD12W 2009', 0, 'Makina', 'Yama Silindiri', '18.04.2022 %50 özcan'],
  ['Gehl v270 2013 2', 0, 'Makina', 'Bobcat', '01.06.2023 %50 eyüp'],
  ['14AB010', 0, 'Nakliye', 'Kamyon', '12.01.2021 %50 murat'],
  ['Gehl r220 2015', 0, 'Makina', 'Bobcat', '25.09.2023 %50 özcan'],
  ['Bomag 2017 Bw120 2', 0, 'Makina', 'Yama Silindiri', '16.08.2023'],
  ['Bobcat 853', 0, 'Makina', 'Bobcat', '02.04.2026 satış'],
  ['34BG2318', 0, 'Nakliye', 'Kamyon', '12.12.2023 %50 murat'],
];

export const DEFAULT_MACHINES: MachineSeed[] = RAW_MACHINE_ROWS.map(
  ([name, shareRate, cins1, cins2, notes], idx) => ({
    seedKey: `m_${String(idx + 1).padStart(2, '0')}`,
    name,
    shareRate,
    cins1,
    cins2,
    notes,
    status: shareRate === 0 ? 'passive' : 'active',
  }),
);

export function buildPartnersFromShareRate(
  shareRate: number,
  notes = '',
): MachinePartner[] {
  const safeShare = Math.min(100, Math.max(0, Math.round(Number(shareRate) || 0)));
  if (safeShare === 0) {
    return [{ name: 'Pasif / Satıldı', sharePercent: 100, phone: '' }];
  }
  if (safeShare >= 100) {
    return [{ name: 'Şirket', sharePercent: 100, phone: '' }];
  }
  const lowered = notes.toLowerCase();
  let partnerName = 'Ortak';
  if (lowered.includes('özcan')) partnerName = 'Özcan';
  else if (lowered.includes('tolga')) partnerName = 'Tolga';
  else if (lowered.includes('eyüp')) partnerName = 'Eyüp';
  else if (lowered.includes('murat')) partnerName = 'Murat';
  else if (lowered.includes('kubilay')) partnerName = 'Kubilay';

  return [
    { name: 'Şirket', sharePercent: safeShare, phone: '' },
    { name: partnerName, sharePercent: 100 - safeShare, phone: '' },
  ];
}
