import {
  FIELD_LIMITS,
  calcDenomTotal,
  type BillType,
  type CurrencyCode,
  type DayStatus,
  type DenomCounts,
  type TaskPriority,
} from '../types/flybook';
import { api } from './apiClient';
import { mirrorDelete, mirrorPut } from './secondaryMirror';
import { clampNonNegInt, clampNonNegNumber, clampPositiveAmount, clampStr, isValidDateKey, isValidTimeHM } from './validation';

// ---------- Settings ----------
export async function updateUserSettings(
  _uid: string,
  updates: { displayName: string; currency: CurrencyCode; dualDbEnabled: boolean }
): Promise<void> {
  await api.patch('/api/settings', {
    displayName: clampStr(updates.displayName, FIELD_LIMITS.DISPLAY_NAME_MAX) || 'User',
    currency: updates.currency,
    dualDbEnabled: Boolean(updates.dualDbEnabled),
  });
}

// ---------- Daily Bills ----------
export interface BillInput {
  date: string;
  time: string;
  type: BillType;
  title: string;
  category: string;
  amount: number;
  reference: string;
  note: string;
}

export async function createBill(_uid: string, input: BillInput, dualDb: boolean): Promise<string> {
  const amount = clampPositiveAmount(input.amount);
  const title = clampStr(input.title, FIELD_LIMITS.TITLE_MAX);
  if (!isValidDateKey(input.date)) throw new Error('Invalid date format.');
  if (!isValidTimeHM(input.time)) throw new Error('Invalid time format.');
  if (!title) throw new Error('Title is required.');
  if (amount <= 0) throw new Error('Amount must be greater than zero.');

  const payload = {
    date: input.date,
    time: input.time,
    type: input.type,
    title,
    category: clampStr(input.category, FIELD_LIMITS.CATEGORY_MAX),
    amount,
    reference: clampStr(input.reference, FIELD_LIMITS.REFERENCE_MAX),
    note: clampStr(input.note, FIELD_LIMITS.BILL_NOTE_MAX),
  };

  const created = await api.post<{ id: string } & Record<string, unknown>>('/api/bills', payload);
  void mirrorPut(dualDb, 'bills', created.id, created, 'create');
  return created.id;
}

export async function updateBill(_uid: string, id: string, input: BillInput, dualDb: boolean): Promise<void> {
  const amount = clampPositiveAmount(input.amount);
  const title = clampStr(input.title, FIELD_LIMITS.TITLE_MAX);
  if (!isValidDateKey(input.date)) throw new Error('Invalid date format.');
  if (!isValidTimeHM(input.time)) throw new Error('Invalid time format.');
  if (!title) throw new Error('Title is required.');
  if (amount <= 0) throw new Error('Amount must be greater than zero.');

  const payload = {
    date: input.date,
    time: input.time,
    type: input.type,
    title,
    category: clampStr(input.category, FIELD_LIMITS.CATEGORY_MAX),
    amount,
    reference: clampStr(input.reference, FIELD_LIMITS.REFERENCE_MAX),
    note: clampStr(input.note, FIELD_LIMITS.BILL_NOTE_MAX),
  };

  const updated = await api.put<Record<string, unknown>>(`/api/bills/${encodeURIComponent(id)}`, payload);
  void mirrorPut(dualDb, 'bills', id, updated, 'update');
}

export async function deleteBill(_uid: string, id: string, dualDb: boolean): Promise<void> {
  await api.delete(`/api/bills/${encodeURIComponent(id)}`);
  void mirrorDelete(dualDb, 'bills', id);
}

// ---------- Unique Members (Duplicate-Proof Auto-Save) ----------
export interface MemberSaveResult {
  id: string;
  created: boolean;
  duplicate: boolean;
}

export async function createMemberUnique(
  _uid: string,
  input: { name: string; phone?: string; note?: string },
  dualDb: boolean
): Promise<MemberSaveResult> {
  const cleanName = clampStr(input.name, FIELD_LIMITS.MEMBER_NAME_MAX).replace(/\s+/g, ' ');
  if (!cleanName) throw new Error('Member name is required.');

  const res = await api.post<{
    id: string;
    created: boolean;
    duplicate: boolean;
    member?: Record<string, unknown>;
  }>('/api/members', {
    name: cleanName,
    phone: clampStr(input.phone ?? '', FIELD_LIMITS.MEMBER_PHONE_MAX),
    note: clampStr(input.note ?? '', FIELD_LIMITS.COIN_NOTE_MAX),
  });

  if (res.created && res.member) {
    void mirrorPut(dualDb, 'members', res.id, res.member, 'create');
  }
  return { id: res.id, created: res.created, duplicate: res.duplicate };
}

export async function updateMemberDetails(
  _uid: string,
  memberId: string,
  input: { name: string; phone: string; note: string },
  dualDb: boolean
): Promise<void> {
  const cleanName = clampStr(input.name, FIELD_LIMITS.MEMBER_NAME_MAX).replace(/\s+/g, ' ');
  if (!cleanName) throw new Error('Member name is required.');

  const updated = await api.put<Record<string, unknown>>(
    `/api/members/${encodeURIComponent(memberId)}`,
    {
      name: cleanName,
      phone: clampStr(input.phone, FIELD_LIMITS.MEMBER_PHONE_MAX),
      note: clampStr(input.note, FIELD_LIMITS.COIN_NOTE_MAX),
    }
  );
  void mirrorPut(dualDb, 'members', memberId, updated, 'update');
}

export async function deleteMember(_uid: string, memberId: string, dualDb: boolean): Promise<void> {
  await api.delete(`/api/members/${encodeURIComponent(memberId)}`);
  void mirrorDelete(dualDb, 'members', memberId);
}

// ---------- Fly NCND Settlements ----------
export async function saveNcndSettlement(
  _uid: string,
  input: {
    billId: string;
    billAmount: number;
    cashReceived: number;
    receivedDate: string;
    note: string;
  },
  dualDb: boolean
): Promise<void> {
  if (!isValidDateKey(input.receivedDate)) throw new Error('Invalid payment date.');
  const updated = await api.put<Record<string, unknown>>(
    `/api/ncnd-settlements/${encodeURIComponent(input.billId)}`,
    {
      billAmount: clampNonNegNumber(input.billAmount),
      cashReceived: clampNonNegNumber(input.cashReceived),
      receivedDate: input.receivedDate,
      note: clampStr(input.note, FIELD_LIMITS.NCND_NOTE_MAX),
    }
  );
  void mirrorPut(dualDb, 'ncndSettlements', input.billId, updated, 'update');
}

// ---------- Daily Coins ----------
export interface CoinInput {
  date: string;
  memberName: string;
  coins: number;
  valuePerCoin: number;
  note: string;
}

export async function createCoin(_uid: string, input: CoinInput, dualDb: boolean): Promise<string> {
  const memberName = clampStr(input.memberName, FIELD_LIMITS.MEMBER_NAME_MAX).replace(/\s+/g, ' ');
  if (!isValidDateKey(input.date)) throw new Error('Invalid date format.');
  if (!memberName) throw new Error('Member name is required.');

  const created = await api.post<{ id: string } & Record<string, unknown>>('/api/coins', {
    date: input.date,
    memberName,
    coins: clampNonNegNumber(input.coins, FIELD_LIMITS.COINS_MAX),
    valuePerCoin: clampNonNegNumber(input.valuePerCoin, FIELD_LIMITS.VALUE_PER_COIN_MAX),
    note: clampStr(input.note, FIELD_LIMITS.COIN_NOTE_MAX),
  });
  void mirrorPut(dualDb, 'coins', created.id, created, 'create');
  return created.id;
}

export async function updateCoin(_uid: string, id: string, input: CoinInput, dualDb: boolean): Promise<void> {
  const memberName = clampStr(input.memberName, FIELD_LIMITS.MEMBER_NAME_MAX).replace(/\s+/g, ' ');
  if (!isValidDateKey(input.date)) throw new Error('Invalid date format.');
  if (!memberName) throw new Error('Member name is required.');

  const updated = await api.put<Record<string, unknown>>(`/api/coins/${encodeURIComponent(id)}`, {
    date: input.date,
    memberName,
    coins: clampNonNegNumber(input.coins, FIELD_LIMITS.COINS_MAX),
    valuePerCoin: clampNonNegNumber(input.valuePerCoin, FIELD_LIMITS.VALUE_PER_COIN_MAX),
    note: clampStr(input.note, FIELD_LIMITS.COIN_NOTE_MAX),
  });
  void mirrorPut(dualDb, 'coins', id, updated, 'update');
}

export async function deleteCoin(_uid: string, id: string, dualDb: boolean): Promise<void> {
  await api.delete(`/api/coins/${encodeURIComponent(id)}`);
  void mirrorDelete(dualDb, 'coins', id);
}

// ---------- Daily Notes & Tasks ----------
export interface NoteTaskInput {
  date: string;
  title: string;
  content: string;
  isTask: boolean;
  completed: boolean;
  priority: TaskPriority;
}

export async function createNoteTask(_uid: string, input: NoteTaskInput, dualDb: boolean): Promise<string> {
  const title = clampStr(input.title, FIELD_LIMITS.TITLE_MAX);
  if (!isValidDateKey(input.date)) throw new Error('Invalid date format.');
  if (!title) throw new Error('Title is required.');

  const created = await api.post<{ id: string } & Record<string, unknown>>('/api/notes', {
    date: input.date,
    title,
    content: clampStr(input.content, FIELD_LIMITS.CONTENT_MAX),
    isTask: Boolean(input.isTask),
    completed: Boolean(input.completed),
    priority: input.priority,
  });
  void mirrorPut(dualDb, 'notes', created.id, created, 'create');
  return created.id;
}

export async function updateNoteTask(_uid: string, id: string, input: NoteTaskInput, dualDb: boolean): Promise<void> {
  const title = clampStr(input.title, FIELD_LIMITS.TITLE_MAX);
  if (!isValidDateKey(input.date)) throw new Error('Invalid date format.');
  if (!title) throw new Error('Title is required.');

  const updated = await api.put<Record<string, unknown>>(`/api/notes/${encodeURIComponent(id)}`, {
    date: input.date,
    title,
    content: clampStr(input.content, FIELD_LIMITS.CONTENT_MAX),
    isTask: Boolean(input.isTask),
    completed: Boolean(input.completed),
    priority: input.priority,
  });
  void mirrorPut(dualDb, 'notes', id, updated, 'update');
}

export async function toggleTaskCompleted(_uid: string, id: string, completed: boolean, dualDb: boolean): Promise<void> {
  const updated = await api.patch<Record<string, unknown>>(
    `/api/notes/${encodeURIComponent(id)}/toggle`,
    { completed }
  );
  void mirrorPut(dualDb, 'notes', id, updated, 'update');
}

export async function deleteNoteTask(_uid: string, id: string, dualDb: boolean): Promise<void> {
  await api.delete(`/api/notes/${encodeURIComponent(id)}`);
  void mirrorDelete(dualDb, 'notes', id);
}

// ---------- Cash Denomination (AED) ----------
export async function saveDenomination(
  _uid: string,
  dateKey: string,
  rawCounts: DenomCounts,
  note: string,
  dualDb: boolean
): Promise<void> {
  if (!isValidDateKey(dateKey)) throw new Error('Invalid date format.');
  const counts: DenomCounts = {
    d1000: clampNonNegInt(rawCounts.d1000),
    d500: clampNonNegInt(rawCounts.d500),
    d200: clampNonNegInt(rawCounts.d200),
    d100: clampNonNegInt(rawCounts.d100),
    d50: clampNonNegInt(rawCounts.d50),
    d20: clampNonNegInt(rawCounts.d20),
    d10: clampNonNegInt(rawCounts.d10),
    d5: clampNonNegInt(rawCounts.d5),
    d1: clampNonNegInt(rawCounts.d1),
    d050: clampNonNegInt(rawCounts.d050),
    d025: clampNonNegInt(rawCounts.d025),
  };
  const updated = await api.put<Record<string, unknown>>(
    `/api/denominations/${encodeURIComponent(dateKey)}`,
    {
      counts,
      totalAmount: calcDenomTotal(counts),
      note: clampStr(note, FIELD_LIMITS.DENOM_NOTE_MAX),
    }
  );
  void mirrorPut(dualDb, 'denominations', dateKey, updated, 'update');
}

// ---------- Day Open / Close ----------
export async function setDayState(
  _uid: string,
  dateKey: string,
  status: DayStatus,
  note: string,
  updatedBy: string,
  dualDb: boolean
): Promise<void> {
  if (!isValidDateKey(dateKey)) throw new Error('Invalid date format.');
  const updated = await api.put<Record<string, unknown>>(
    `/api/day-states/${encodeURIComponent(dateKey)}`,
    {
      status,
      note: clampStr(note, FIELD_LIMITS.DAY_NOTE_MAX),
      updatedBy: clampStr(updatedBy, FIELD_LIMITS.DISPLAY_NAME_MAX),
    }
  );
  void mirrorPut(dualDb, 'dayStates', dateKey, updated, 'update');
}
