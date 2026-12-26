import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  FIELD_LIMITS,
  calcDenomTotal,
  memberIdFromName,
  type BillType,
  type CurrencyCode,
  type DayStatus,
  type DenomCounts,
  type TaskPriority,
} from '../types/flybook';
import { db, handleFirestoreError, OperationType } from './firebase';
import { mirrorDelete, mirrorPut } from './secondaryMirror';
import {
  clampNonNegInt,
  clampNonNegNumber,
  clampPositiveAmount,
  clampStr,
  isValidDateKey,
  isValidTimeHM,
} from './validation';

// ---------- Settings ----------
export async function updateUserSettings(
  uid: string,
  updates: { displayName: string; currency: CurrencyCode; dualDbEnabled: boolean },
  isAdmin: boolean
): Promise<void> {
  const cleanName = clampStr(updates.displayName, FIELD_LIMITS.DISPLAY_NAME_MAX) || 'User';
  try {
    await updateDoc(doc(db, 'workspaceUsers', uid), {
      displayName: cleanName,
      updatedAt: serverTimestamp(),
    });
    if (isAdmin) {
      await setDoc(
        doc(db, 'workspaceSettings', 'main'),
        {
          currency: updates.currency,
          dualDbEnabled: Boolean(updates.dualDbEnabled),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `workspaceUsers/${uid}`);
  }
}

// ---------- Daily Bills ----------
export interface BillInput {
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
}

export async function createBill(uid: string, input: BillInput, dualDb: boolean): Promise<string> {
  const amount = clampPositiveAmount(input.amount);
  const title = clampStr(input.title, FIELD_LIMITS.TITLE_MAX);
  const memberName = clampStr(input.memberName ?? '', FIELD_LIMITS.MEMBER_NAME_MAX).replace(/\s+/g, ' ');
  if (!isValidDateKey(input.date)) throw new Error('Invalid date format.');
  if (!isValidTimeHM(input.time)) throw new Error('Invalid time format.');
  if (!title) throw new Error('Bill name is required.');
  if (amount <= 0) throw new Error('Amount must be greater than zero.');

  const payload = {
    ownerId: uid,
    date: input.date,
    time: input.time,
    type: input.type,
    title,
    memberName,
    category: clampStr(input.category, FIELD_LIMITS.CATEGORY_MAX),
    amount,
    reference: clampStr(input.reference, FIELD_LIMITS.REFERENCE_MAX),
    note: clampStr(input.note, FIELD_LIMITS.BILL_NOTE_MAX),
    checked: Boolean(input.checked),
  };

  try {
    const billRef = doc(collection(db, 'wsBills'));
    const batch = writeBatch(db);
    batch.set(billRef, {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    if (memberName) {
      const memberId = memberIdFromName(memberName);
      const memberRef = doc(db, 'wsMembers', memberId);
      const memberSnap = await getDoc(memberRef);
      if (!memberSnap.exists()) {
        batch.set(memberRef, {
          ownerId: uid,
          name: memberName,
          nameLower: memberName.toLowerCase(),
          phone: '',
          note: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
    void mirrorPut(dualDb, 'bills', billRef.id, { id: billRef.id, ...payload }, 'create');
    return billRef.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'wsBills');
  }
}

export async function updateBill(uid: string, id: string, input: BillInput, dualDb: boolean): Promise<void> {
  const amount = clampPositiveAmount(input.amount);
  const title = clampStr(input.title, FIELD_LIMITS.TITLE_MAX);
  const memberName = clampStr(input.memberName ?? '', FIELD_LIMITS.MEMBER_NAME_MAX).replace(/\s+/g, ' ');
  if (!isValidDateKey(input.date)) throw new Error('Invalid date format.');
  if (!isValidTimeHM(input.time)) throw new Error('Invalid time format.');
  if (!title) throw new Error('Bill name is required.');
  if (amount <= 0) throw new Error('Amount must be greater than zero.');

  const payload = {
    date: input.date,
    time: input.time,
    type: input.type,
    title,
    memberName,
    category: clampStr(input.category, FIELD_LIMITS.CATEGORY_MAX),
    amount,
    reference: clampStr(input.reference, FIELD_LIMITS.REFERENCE_MAX),
    note: clampStr(input.note, FIELD_LIMITS.BILL_NOTE_MAX),
    ...(input.checked !== undefined ? { checked: Boolean(input.checked) } : {}),
  };

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'wsBills', id), {
      ...payload,
      updatedAt: serverTimestamp(),
    });
    if (memberName) {
      const memberId = memberIdFromName(memberName);
      const memberRef = doc(db, 'wsMembers', memberId);
      const memberSnap = await getDoc(memberRef);
      if (!memberSnap.exists()) {
        batch.set(memberRef, {
          ownerId: uid,
          name: memberName,
          nameLower: memberName.toLowerCase(),
          phone: '',
          note: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
    void mirrorPut(dualDb, 'bills', id, { id, ...payload }, 'update');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `wsBills/${id}`);
  }
}

export async function toggleBillChecked(
  _uid: string,
  id: string,
  checked: boolean,
  dualDb: boolean
): Promise<void> {
  try {
    await updateDoc(doc(db, 'wsBills', id), {
      checked: Boolean(checked),
      updatedAt: serverTimestamp(),
    });
    void mirrorPut(dualDb, 'bills', id, { id, checked: Boolean(checked) }, 'update');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `wsBills/${id}`);
  }
}

export async function deleteBill(_uid: string, id: string, dualDb: boolean): Promise<void> {
  try {
    await deleteDoc(doc(db, 'wsBills', id));
    void mirrorDelete(dualDb, 'bills', id);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `wsBills/${id}`);
  }
}

// ---------- Unique Members (Duplicate-Proof Auto-Save) ----------
export interface MemberSaveResult {
  id: string;
  created: boolean;
  duplicate: boolean;
}

export async function createMemberUnique(
  uid: string,
  input: { name: string; phone?: string; note?: string },
  dualDb: boolean
): Promise<MemberSaveResult> {
  const cleanName = clampStr(input.name, FIELD_LIMITS.MEMBER_NAME_MAX).replace(/\s+/g, ' ');
  if (!cleanName) throw new Error('Member name is required.');
  const id = memberIdFromName(cleanName);
  const ref = doc(db, 'wsMembers', id);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return { id, created: false, duplicate: true };
    }
    const payload = {
      ownerId: uid,
      name: cleanName,
      nameLower: cleanName.toLowerCase(),
      phone: clampStr(input.phone ?? '', FIELD_LIMITS.MEMBER_PHONE_MAX),
      note: clampStr(input.note ?? '', FIELD_LIMITS.COIN_NOTE_MAX),
    };
    await setDoc(ref, {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    void mirrorPut(dualDb, 'members', id, { id, ...payload }, 'create');
    return { id, created: true, duplicate: false };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `wsMembers/${id}`);
  }
}

export async function updateMemberDetails(
  _uid: string,
  memberId: string,
  input: { name: string; phone: string; note: string },
  dualDb: boolean
): Promise<void> {
  const cleanName = clampStr(input.name, FIELD_LIMITS.MEMBER_NAME_MAX).replace(/\s+/g, ' ');
  if (!cleanName) throw new Error('Member name is required.');
  const payload = {
    name: cleanName,
    phone: clampStr(input.phone, FIELD_LIMITS.MEMBER_PHONE_MAX),
    note: clampStr(input.note, FIELD_LIMITS.COIN_NOTE_MAX),
  };
  try {
    await updateDoc(doc(db, 'wsMembers', memberId), {
      ...payload,
      updatedAt: serverTimestamp(),
    });
    void mirrorPut(dualDb, 'members', memberId, { id: memberId, ...payload }, 'update');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `wsMembers/${memberId}`);
  }
}

export async function deleteMember(_uid: string, memberId: string, dualDb: boolean): Promise<void> {
  try {
    await deleteDoc(doc(db, 'wsMembers', memberId));
    void mirrorDelete(dualDb, 'members', memberId);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `wsMembers/${memberId}`);
  }
}

// ---------- Fly NCND Settlements ----------
export async function saveNcndSettlement(
  uid: string,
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
  const billAmount = clampNonNegNumber(input.billAmount);
  const cashReceived = clampNonNegNumber(input.cashReceived);
  const status = cashReceived <= 0 ? 'pending' : cashReceived >= billAmount ? 'received' : 'partial';
  const ref = doc(db, 'wsNcndSettlements', input.billId);
  const baseFields = {
    billAmount,
    cashReceived,
    receivedDate: input.receivedDate,
    status,
    note: clampStr(input.note, FIELD_LIMITS.NCND_NOTE_MAX),
  };
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        ...baseFields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        billId: input.billId,
        ...baseFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    void mirrorPut(
      dualDb,
      'ncndSettlements',
      input.billId,
      { id: input.billId, ownerId: uid, billId: input.billId, ...baseFields },
      'update'
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `wsNcndSettlements/${input.billId}`);
  }
}

// ---------- Daily Coins (Auto-saves unique member atomically) ----------
export interface CoinInput {
  date: string;
  memberName: string;
  branch?: string;
  todayCount?: number;
  oldCount?: number;
  coins: number;
  valuePerCoin: number;
  totalAmountOverride?: number;
  note: string;
}

export async function createCoin(uid: string, input: CoinInput, dualDb: boolean): Promise<string> {
  const memberName = clampStr(input.memberName, FIELD_LIMITS.MEMBER_NAME_MAX).replace(/\s+/g, ' ');
  if (!isValidDateKey(input.date)) throw new Error('Invalid date format.');
  if (!memberName) throw new Error('Member name is required.');

  const branch = clampStr(input.branch ?? '', FIELD_LIMITS.CATEGORY_MAX);
  const todayCount = clampNonNegNumber(input.todayCount ?? 0, FIELD_LIMITS.COINS_MAX);
  const oldCount = clampNonNegNumber(input.oldCount ?? 0, FIELD_LIMITS.COINS_MAX);
  const coins = clampNonNegNumber(input.coins, FIELD_LIMITS.COINS_MAX);
  const valuePerCoin = clampNonNegNumber(input.valuePerCoin, FIELD_LIMITS.VALUE_PER_COIN_MAX);
  const totalAmount =
    input.totalAmountOverride !== undefined
      ? Math.round(clampNonNegNumber(input.totalAmountOverride, FIELD_LIMITS.AMOUNT_MAX) * 100) / 100
      : Math.round(coins * valuePerCoin * 100) / 100;
  const memberId = memberIdFromName(memberName);
  const coinRef = doc(collection(db, 'wsCoins'));
  const memberRef = doc(db, 'wsMembers', memberId);

  const payload = {
    ownerId: uid,
    date: input.date,
    memberName,
    branch,
    todayCount,
    oldCount,
    coins,
    valuePerCoin,
    totalAmount,
    note: clampStr(input.note, FIELD_LIMITS.COIN_NOTE_MAX),
  };

  try {
    const memberSnap = await getDoc(memberRef);
    const batch = writeBatch(db);
    batch.set(coinRef, {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    if (!memberSnap.exists()) {
      batch.set(memberRef, {
        ownerId: uid,
        name: memberName,
        nameLower: memberName.toLowerCase(),
        phone: '',
        note: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    void mirrorPut(dualDb, 'coins', coinRef.id, { id: coinRef.id, ...payload }, 'create');
    return coinRef.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'wsCoins');
  }
}

export async function updateCoin(uid: string, id: string, input: CoinInput, dualDb: boolean): Promise<void> {
  const memberName = clampStr(input.memberName, FIELD_LIMITS.MEMBER_NAME_MAX).replace(/\s+/g, ' ');
  if (!isValidDateKey(input.date)) throw new Error('Invalid date format.');
  if (!memberName) throw new Error('Member name is required.');

  const branch = clampStr(input.branch ?? '', FIELD_LIMITS.CATEGORY_MAX);
  const todayCount = clampNonNegNumber(input.todayCount ?? 0, FIELD_LIMITS.COINS_MAX);
  const oldCount = clampNonNegNumber(input.oldCount ?? 0, FIELD_LIMITS.COINS_MAX);
  const coins = clampNonNegNumber(input.coins, FIELD_LIMITS.COINS_MAX);
  const valuePerCoin = clampNonNegNumber(input.valuePerCoin, FIELD_LIMITS.VALUE_PER_COIN_MAX);
  const totalAmount =
    input.totalAmountOverride !== undefined
      ? Math.round(clampNonNegNumber(input.totalAmountOverride, FIELD_LIMITS.AMOUNT_MAX) * 100) / 100
      : Math.round(coins * valuePerCoin * 100) / 100;
  const memberId = memberIdFromName(memberName);
  const memberRef = doc(db, 'wsMembers', memberId);

  const payload = {
    date: input.date,
    memberName,
    branch,
    todayCount,
    oldCount,
    coins,
    valuePerCoin,
    totalAmount,
    note: clampStr(input.note, FIELD_LIMITS.COIN_NOTE_MAX),
  };

  try {
    const memberSnap = await getDoc(memberRef);
    const batch = writeBatch(db);
    batch.update(doc(db, 'wsCoins', id), {
      ...payload,
      updatedAt: serverTimestamp(),
    });
    if (!memberSnap.exists()) {
      batch.set(memberRef, {
        ownerId: uid,
        name: memberName,
        nameLower: memberName.toLowerCase(),
        phone: '',
        note: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    void mirrorPut(dualDb, 'coins', id, { id, ...payload }, 'update');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `wsCoins/${id}`);
  }
}

export async function deleteCoin(_uid: string, id: string, dualDb: boolean): Promise<void> {
  try {
    await deleteDoc(doc(db, 'wsCoins', id));
    void mirrorDelete(dualDb, 'coins', id);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `wsCoins/${id}`);
  }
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

export async function createNoteTask(uid: string, input: NoteTaskInput, dualDb: boolean): Promise<string> {
  const title = clampStr(input.title, FIELD_LIMITS.TITLE_MAX);
  if (!isValidDateKey(input.date)) throw new Error('Invalid date format.');
  if (!title) throw new Error('Title is required.');

  const payload = {
    ownerId: uid,
    date: input.date,
    title,
    content: clampStr(input.content, FIELD_LIMITS.CONTENT_MAX),
    isTask: Boolean(input.isTask),
    completed: Boolean(input.completed),
    priority: input.priority,
  };

  try {
    const ref = await addDoc(collection(db, 'wsNotes'), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    void mirrorPut(dualDb, 'notes', ref.id, { id: ref.id, ...payload }, 'create');
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'wsNotes');
  }
}

export async function updateNoteTask(_uid: string, id: string, input: NoteTaskInput, dualDb: boolean): Promise<void> {
  const title = clampStr(input.title, FIELD_LIMITS.TITLE_MAX);
  if (!isValidDateKey(input.date)) throw new Error('Invalid date format.');
  if (!title) throw new Error('Title is required.');

  const payload = {
    date: input.date,
    title,
    content: clampStr(input.content, FIELD_LIMITS.CONTENT_MAX),
    isTask: Boolean(input.isTask),
    completed: Boolean(input.completed),
    priority: input.priority,
  };

  try {
    await updateDoc(doc(db, 'wsNotes', id), {
      ...payload,
      updatedAt: serverTimestamp(),
    });
    void mirrorPut(dualDb, 'notes', id, { id, ...payload }, 'update');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `wsNotes/${id}`);
  }
}

export async function toggleTaskCompleted(_uid: string, id: string, completed: boolean, dualDb: boolean): Promise<void> {
  try {
    await updateDoc(doc(db, 'wsNotes', id), {
      completed: Boolean(completed),
      updatedAt: serverTimestamp(),
    });
    void mirrorPut(dualDb, 'notes', id, { id, completed: Boolean(completed) }, 'update');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `wsNotes/${id}`);
  }
}

export async function deleteNoteTask(_uid: string, id: string, dualDb: boolean): Promise<void> {
  try {
    await deleteDoc(doc(db, 'wsNotes', id));
    void mirrorDelete(dualDb, 'notes', id);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `wsNotes/${id}`);
  }
}

// ---------- Cash Denomination (AED) ----------
export type DenomSaveScope = 'all' | 'notes' | 'coins';
export type DenomSaveMode = 'replace' | 'add';

const NOTE_KEYS: Array<keyof DenomCounts> = ['d1000', 'd500', 'd200', 'd100', 'd50', 'd20', 'd10', 'd5'];
const COIN_KEYS: Array<keyof DenomCounts> = ['d1', 'd050', 'd025'];

function normalizeDenomCounts(raw?: Partial<DenomCounts> | null): DenomCounts {
  return {
    d1000: clampNonNegInt(raw?.d1000 ?? 0),
    d500: clampNonNegInt(raw?.d500 ?? 0),
    d200: clampNonNegInt(raw?.d200 ?? 0),
    d100: clampNonNegInt(raw?.d100 ?? 0),
    d50: clampNonNegInt(raw?.d50 ?? 0),
    d20: clampNonNegInt(raw?.d20 ?? 0),
    d10: clampNonNegInt(raw?.d10 ?? 0),
    d5: clampNonNegInt(raw?.d5 ?? 0),
    d1: clampNonNegInt(raw?.d1 ?? 0),
    d050: clampNonNegInt(raw?.d050 ?? 0),
    d025: clampNonNegInt(raw?.d025 ?? 0),
  };
}

export async function saveDenominationSection(
  uid: string,
  dateKey: string,
  scope: DenomSaveScope,
  mode: DenomSaveMode,
  rawCounts: Partial<DenomCounts>,
  note: string | undefined,
  dualDb: boolean
): Promise<DenomCounts> {
  if (!isValidDateKey(dateKey)) throw new Error('Invalid date format.');
  const targetKeys =
    scope === 'notes' ? NOTE_KEYS : scope === 'coins' ? COIN_KEYS : [...NOTE_KEYS, ...COIN_KEYS];
  const ref = doc(db, 'wsDenominations', dateKey);

  try {
    const result = await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const exists = snap.exists();
      const existingData = exists ? (snap.data() as { counts?: Partial<DenomCounts>; note?: string }) : null;
      const merged = normalizeDenomCounts(existingData?.counts);

      for (const key of targetKeys) {
        const incomingVal = clampNonNegInt(rawCounts[key] ?? 0);
        const nextVal = mode === 'add' ? merged[key] + incomingVal : incomingVal;
        merged[key] = Math.min(nextVal, FIELD_LIMITS.DENOM_COUNT_MAX);
      }

      const totalAmount = calcDenomTotal(merged);
      const cleanNote =
        note !== undefined
          ? clampStr(note, FIELD_LIMITS.DENOM_NOTE_MAX)
          : clampStr(existingData?.note ?? '', FIELD_LIMITS.DENOM_NOTE_MAX);

      if (exists) {
        tx.update(ref, {
          counts: merged,
          totalAmount,
          note: cleanNote,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(ref, {
          ownerId: uid,
          date: dateKey,
          counts: merged,
          totalAmount,
          note: cleanNote,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      return { merged, totalAmount, cleanNote };
    });

    void mirrorPut(
      dualDb,
      'denominations',
      dateKey,
      {
        id: dateKey,
        ownerId: uid,
        date: dateKey,
        counts: result.merged,
        totalAmount: result.totalAmount,
        note: result.cleanNote,
      },
      'update'
    );
    return result.merged;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `wsDenominations/${dateKey}`);
  }
}

export async function saveDenomination(
  uid: string,
  dateKey: string,
  rawCounts: DenomCounts,
  note: string,
  dualDb: boolean
): Promise<void> {
  await saveDenominationSection(uid, dateKey, 'all', 'replace', rawCounts, note, dualDb);
}

// ---------- Day Open / Close ----------
export async function setDayState(
  uid: string,
  dateKey: string,
  status: DayStatus,
  note: string,
  updatedBy: string,
  dualDb: boolean
): Promise<void> {
  if (!isValidDateKey(dateKey)) throw new Error('Invalid date format.');
  const cleanNote = clampStr(note, FIELD_LIMITS.DAY_NOTE_MAX);
  const cleanBy = clampStr(updatedBy, FIELD_LIMITS.DISPLAY_NAME_MAX);
  const ref = doc(db, 'wsDayStates', dateKey);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        status,
        note: cleanNote,
        updatedBy: cleanBy,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        date: dateKey,
        status,
        note: cleanNote,
        updatedBy: cleanBy,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    void mirrorPut(
      dualDb,
      'dayStates',
      dateKey,
      { id: dateKey, ownerId: uid, date: dateKey, status, note: cleanNote, updatedBy: cleanBy },
      'update'
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `wsDayStates/${dateKey}`);
  }
}

// ---------- Above 10k Payments ----------
export interface Above10kInput {
  date: string;
  memberName: string;
  pvNo: string;
  customerName: string;
  amount: number;
  note: string;
}

export async function createAbove10kEntry(
  uid: string,
  input: Above10kInput,
  dualDb: boolean
): Promise<string> {
  if (!isValidDateKey(input.date)) throw new Error('Invalid date format.');
  const memberName = clampStr(input.memberName, FIELD_LIMITS.MEMBER_NAME_MAX).replace(/\s+/g, ' ');
  const pvNo = clampStr(input.pvNo, FIELD_LIMITS.PV_NO_MAX);
  const customerName = clampStr(input.customerName, FIELD_LIMITS.CUSTOMER_NAME_MAX);
  const amount = clampPositiveAmount(input.amount);
  const note = clampStr(input.note, FIELD_LIMITS.BILL_NOTE_MAX);

  if (!memberName) throw new Error('Member name is required.');
  if (!pvNo) throw new Error('PV No is required.');
  if (!customerName) throw new Error('Customer name is required.');
  if (amount <= 0) throw new Error('Enter a valid amount greater than 0.');

  const ref = doc(collection(db, 'wsAbove10k'));
  const payload = {
    ownerId: uid,
    date: input.date,
    memberName,
    pvNo,
    customerName,
    amount,
    note,
  };

  try {
    await setDoc(ref, {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    void mirrorPut(dualDb, 'above10k', ref.id, { id: ref.id, ...payload }, 'create');
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `wsAbove10k/${ref.id}`);
  }
}

export async function updateAbove10kEntry(
  uid: string,
  id: string,
  input: Above10kInput,
  dualDb: boolean
): Promise<void> {
  if (!isValidDateKey(input.date)) throw new Error('Invalid date format.');
  const memberName = clampStr(input.memberName, FIELD_LIMITS.MEMBER_NAME_MAX).replace(/\s+/g, ' ');
  const pvNo = clampStr(input.pvNo, FIELD_LIMITS.PV_NO_MAX);
  const customerName = clampStr(input.customerName, FIELD_LIMITS.CUSTOMER_NAME_MAX);
  const amount = clampPositiveAmount(input.amount);
  const note = clampStr(input.note, FIELD_LIMITS.BILL_NOTE_MAX);

  if (!memberName) throw new Error('Member name is required.');
  if (!pvNo) throw new Error('PV No is required.');
  if (!customerName) throw new Error('Customer name is required.');
  if (amount <= 0) throw new Error('Enter a valid amount greater than 0.');

  const updates = {
    date: input.date,
    memberName,
    pvNo,
    customerName,
    amount,
    note,
  };

  try {
    await updateDoc(doc(db, 'wsAbove10k', id), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
    void mirrorPut(dualDb, 'above10k', id, { id, ownerId: uid, ...updates }, 'update');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `wsAbove10k/${id}`);
  }
}

export async function deleteAbove10kEntry(_uid: string, id: string, dualDb: boolean): Promise<void> {
  try {
    await deleteDoc(doc(db, 'wsAbove10k', id));
    void mirrorDelete(dualDb, 'above10k', id);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `wsAbove10k/${id}`);
  }
}

