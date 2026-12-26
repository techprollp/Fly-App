import type { Timestamp } from 'firebase/firestore';

export type CurrencyCode = 'AED' | 'USD' | 'EUR' | 'GBP' | 'SAR' | 'INR';
export type BillType = 'debit' | 'credit';
export type TaskPriority = 'low' | 'medium' | 'high';
export type DayStatus = 'open' | 'closed';
export type AppTab =
  | 'bills'
  | 'fly-ncnd'
  | 'above-10k'
  | 'coins'
  | 'members'
  | 'notes'
  | 'denomination'
  | 'day-open'
  | 'reports'
  | 'users'
  | 'settings';

export type NcndStatus = 'pending' | 'partial' | 'received';

export const CURRENCIES: CurrencyCode[] = ['AED', 'USD', 'EUR', 'GBP', 'SAR', 'INR'];

export const BILL_CATEGORIES = [
  'Fly NCND',
  'Sales',
  'Purchase',
  'Expense',
  'Salary',
  'Rent',
  'Utilities',
  'Supplier',
  'Collection',
  'Transfer',
  'Other',
];

export const BRANCH_NAMES = [
  'Abu Dhabi',
  'Al Ain',
  'Dubai',
  'Fujairah',
  'Ras Al Khaimah',
  'Ras Al Khor',
  'Sharjah',
  'Ajman',
  'Umm Al Quwain',
  'Fly NCND',
];

export interface DenominationKeyDef {
  key: keyof DenomCounts;
  label: string;
  value: number;
  kind: 'note' | 'coin';
}

export interface DenomCounts {
  d1000: number;
  d500: number;
  d200: number;
  d100: number;
  d50: number;
  d20: number;
  d10: number;
  d5: number;
  d1: number;
  d050: number;
  d025: number;
}

export const AED_DENOMINATIONS: DenominationKeyDef[] = [
  { key: 'd1000', label: '1,000 AED Note', value: 1000, kind: 'note' },
  { key: 'd500', label: '500 AED Note', value: 500, kind: 'note' },
  { key: 'd200', label: '200 AED Note', value: 200, kind: 'note' },
  { key: 'd100', label: '100 AED Note', value: 100, kind: 'note' },
  { key: 'd50', label: '50 AED Note', value: 50, kind: 'note' },
  { key: 'd20', label: '20 AED Note', value: 20, kind: 'note' },
  { key: 'd10', label: '10 AED Note', value: 10, kind: 'note' },
  { key: 'd5', label: '5 AED Note', value: 5, kind: 'note' },
  { key: 'd1', label: '1 AED Coin', value: 1, kind: 'coin' },
  { key: 'd050', label: '0.50 AED Coin', value: 0.5, kind: 'coin' },
  { key: 'd025', label: '0.25 AED Coin', value: 0.25, kind: 'coin' },
];

export function emptyDenomCounts(): DenomCounts {
  return {
    d1000: 0,
    d500: 0,
    d200: 0,
    d100: 0,
    d50: 0,
    d20: 0,
    d10: 0,
    d5: 0,
    d1: 0,
    d050: 0,
    d025: 0,
  };
}

export function calcDenomTotal(counts: DenomCounts): number {
  const raw = AED_DENOMINATIONS.reduce(
    (sum, def) => sum + (Number(counts[def.key]) || 0) * def.value,
    0
  );
  return Math.round(raw * 100) / 100;
}

// Verbatim blueprint constraints synced with firebase-blueprint.json & firestore.rules
export const FIELD_LIMITS = {
  DISPLAY_NAME_MAX: 100,
  EMAIL_MAX: 150,
  TITLE_MAX: 160,
  CATEGORY_MAX: 60,
  REFERENCE_MAX: 80,
  BILL_NOTE_MAX: 500,
  MEMBER_NAME_MAX: 100,
  COIN_NOTE_MAX: 300,
  CONTENT_MAX: 2000,
  DENOM_NOTE_MAX: 400,
  DAY_NOTE_MAX: 300,
  NCND_NOTE_MAX: 300,
  MEMBER_PHONE_MAX: 40,
  PV_NO_MAX: 80,
  CUSTOMER_NAME_MAX: 160,
  DATE_PATTERN: /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/,
  TIME_PATTERN: /^[0-9]{2}:[0-9]{2}$/,
  AMOUNT_MAX: 100000000,
  COINS_MAX: 10000000,
  VALUE_PER_COIN_MAX: 100000,
  DENOM_COUNT_MAX: 1000000,
};

export interface UserProfile {
  ownerId: string;
  displayName: string;
  email: string;
  currency: CurrencyCode;
  dualDbEnabled: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface WorkspaceUser {
  uid: string;
  username: string;
  displayName: string;
  role: 'admin' | 'user';
  active: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface BillEntry {
  id: string;
  ownerId: string;
  date: string;
  time: string;
  type: BillType;
  title: string;
  memberName?: string;
  category: string;
  amount: number;
  reference: string;
  note: string;
  checked?: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CoinEntry {
  id: string;
  ownerId: string;
  date: string;
  memberName: string;
  branch?: string;
  todayCount?: number;
  oldCount?: number;
  coins: number;
  valuePerCoin: number;
  totalAmount: number;
  note: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface NoteTaskEntry {
  id: string;
  ownerId: string;
  date: string;
  title: string;
  content: string;
  isTask: boolean;
  completed: boolean;
  priority: TaskPriority;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface DenominationEntry {
  id: string;
  ownerId: string;
  date: string;
  counts: DenomCounts;
  totalAmount: number;
  note: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface DayStateEntry {
  id: string;
  ownerId: string;
  date: string;
  status: DayStatus;
  note: string;
  updatedBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface NcndSettlementEntry {
  id: string;
  ownerId: string;
  billId: string;
  billAmount: number;
  cashReceived: number;
  receivedDate: string;
  status: NcndStatus;
  note: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface MemberEntry {
  id: string;
  ownerId: string;
  name: string;
  nameLower: string;
  phone: string;
  note: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Above10kEntry {
  id: string;
  ownerId: string;
  date: string;
  memberName: string;
  pvNo: string;
  customerName: string;
  amount: number;
  note: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export function isFlyNcndBill(bill: Pick<BillEntry, 'category' | 'title'>): boolean {
  const cat = (bill.category || '').trim().toLowerCase();
  const title = (bill.title || '').trim().toLowerCase();
  const catCompact = cat.replace(/\s+/g, '');
  const titleCompact = title.replace(/\s+/g, '');
  return (
    cat === 'fly ncnd' ||
    cat.includes('ncnd') ||
    catCompact.includes('flyncnd') ||
    title.includes('fly ncnd') ||
    title.includes('ncnd') ||
    titleCompact.includes('flyncnd')
  );
}

export function memberIdFromName(rawName: string): string {
  const normalized = rawName.trim().toLowerCase().replace(/\s+/g, ' ');
  // Deterministic safe alphanumeric ID matching ^[a-zA-Z0-9_\-]+$ so duplicates collide cleanly
  let h1 = 5381;
  let h2 = 52711;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 = ((h1 << 5) + h1) ^ ch;
    h2 = ((h2 << 5) + h2) ^ ch;
  }
  const slug = normalized
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  const hash = `${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`;
  return `m_${slug ? `${slug}_` : ''}${hash}`.slice(0, 120);
}
