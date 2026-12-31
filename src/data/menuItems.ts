import type { MenuItem } from '../types/calculator';

export const MENU_ITEMS: MenuItem[] = [
  { code: '1', title: '1: Tính thường', shortLabel: 'Tính thường', iconKey: 'calc' },
  { code: '2', title: '2: Số phức', shortLabel: 'Số phức', iconKey: 'complex' },
  { code: '3', title: '3: Hệ đếm cơ số n', shortLabel: 'Hệ cơ số n', iconKey: 'basen' },
  { code: '4', title: '4: Ma trận', shortLabel: 'Ma trận', iconKey: 'matrix' },
  { code: '5', title: '5: Vectơ', shortLabel: 'Vectơ', iconKey: 'vector' },
  { code: '6', title: '6: Thống kê', shortLabel: 'Thống kê', iconKey: 'stats' },
  { code: '7', title: '7: Phân phối', shortLabel: 'Phân phối', iconKey: 'dist' },
  { code: '8', title: '8: Bảng giá trị', shortLabel: 'Bảng giá trị', iconKey: 'table' },
  { code: '9', title: '9: Ptrinh/HệPtrinh', shortLabel: 'PT/Hệ PT', iconKey: 'eq' },
  { code: 'A', title: 'A: Bất Ptrinh', shortLabel: 'Bất PT', iconKey: 'ineq' },
  { code: 'B', title: 'B: Đúng/Sai', shortLabel: 'Đúng/Sai', iconKey: 'verify' },
  { code: 'C', title: 'C: Tỉ lệ thức', shortLabel: 'Tỉ lệ thức', iconKey: 'ratio' },
];
