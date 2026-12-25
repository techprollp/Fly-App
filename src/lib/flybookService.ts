import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  FIELD_LIMITS,
  calcDenomTotal,
  memberIdFromName,
  type BillType,
  type CurrencyCode,
  type DayStatus,
  type DenomCounts,
  type NcndStatus,
  type TaskPriority,
} from '../types/flybook';
import { db, handleFirestoreError, OperationType } from './firebase';
import { mirrorDelete, mirrorPut } from './secondaryMirror';
import { clampNonNegInt, clampNonNegNumber, clampPositiveAmount, clampStr, isValidDateKey, isValidTimeHM } from './validation';

// ---------- User Profile ----------
export async function ensureUserProfile(
  uid: string,
  displayName: string,
  email: string
): Promise<void> {
  const path = `users/${uid}/profile/info`;
  const ref = doc(db, 'users', uid, 'profile', 'info');
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const payload = {
        ownerId: uid,
        displayName: clampStr(displayName || 'FlyBook User', FIELD_LIMITS.DISPLAY_NAME_MAX) || 'FlyBook User',
        email: clampStr(email || '', FIELD_LIMITS.EMAIL_MAX),
        currency: 'AED' as CurrencyCode,
        dualDbEnabled: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, payload);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateUserSettings(
  uid: string,
  updates: { displayName: string; currency: CurrencyCode; dualDbEnabled: boolean }
): Promise<void> {
  const path = `users/${uid}/profile/info`;
  try {
    await updateDoc(doc(db, 'users', uid, 'profile', 'info'), {
      displayName: clampStr(updates.displayName, FIELD_LIMITS.DISPLAY_NAME_MAX) || 'FlyBook User',
      currency: updates.currency,
      dualDbEnabled: Boolean(updates.dualDbEnabled),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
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

export async function createBill(uid: string, input: BillInput, dualDb: boolean): Promise<string> {
  const path = `users/${uid}/bills`;
  const amount = clampPositiveAmount(input.amount);
  const title = clampStr(input.title, FIELD_LIMITS.TITLE_MAX);
  if (!isValidDateKey(input.date)) throw new Error('Invalid date format.');
  if (!isValidTimeHM(input.time)) throw new Error('Invalid time format.');
  if (!title) throw new Error('Title is required.');
  if (amount <= 0) throw new Error('Amount must be greater than zero.');

  const payload = {
    ownerId: uid,
    date: input.date,
    time: input.time,
    type: input.type,
    title,
    category: clampStr(input.category, FIELD_LIMITS.CATEGORY_MAX),
    amount,
    reference: clampStr(input.reference, FIELD_LIMITS.REFERENCE_MAX),
    note: clampStr(input.note, FIELD_LIMITS.BILL_NOTE_MAX),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const docRef = await addDoc(collection(db, 'users', uid, 'bills'), payload);
    void mirrorPut(dualDb, 'bills', docRef.id, payload, 'create');
    return docRef.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateBill(uid: string, id: string, input: BillInput, dualDb: boolean): Promise<void> {
  const path = `users/${uid}/bills/${id}`;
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
    updatedAt: serverTimestamp(),
  };

  try {
    await updateDoc(doc(db, 'users', uid, 'bills', id), payload);
    void mirrorPut(dualDb, 'bills', id, { ...payload, ownerId: uid }, 'update');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteBill(uid: string, id: string, dualDb: boolean): Promise<void> {
  const path = `users/${uid}/bills/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'bills', id));
    void mirrorDelete(dualDb, 'bills', id);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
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
  const nameLower = cleanName.toLowerCase();
  const memberId = memberIdFromName(cleanName);
  const path = `users/${uid}/members/${memberId}`;
  const ref = doc(db, 'users', uid, 'members', memberId);

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      return { id: memberId, created: false, duplicate: true };
    }
    const payload = {
      ownerId: uid,
      name: cleanName,
      nameLower,
      phone: clampStr(input.phone ?? '', FIELD_LIMITS.MEMBER_PHONE_MAX),
      note: clampStr(input.note ?? '', FIELD_LIMITS.COIN_NOTE_MAX),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, payload);
    void mirrorPut(dualDb, 'members', memberId, payload, 'create');
    return { id: memberId, created: true, duplicate: false };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateMemberDetails(
  uid: string,
  memberId: string,
  input: { name: string; phone: string; note: string },
  dualDb: boolean
): Promise<void> {
  const cleanName = clampStr(input.name, FIELD_LIMITS.MEMBER_NAME_MAX).replace(/\s+/g, ' ');
  if (!cleanName) throw new Error('Member name is required.');
  const path = `users/${uid}/members/${memberId}`;
  const payload = {
    name: cleanName,
    phone: clampStr(input.phone, FIELD_LIMITS.MEMBER_PHONE_MAX),
    note: clampStr(input.note, FIELD_LIMITS.COIN_NOTE_MAX),
    updatedAt: serverTimestamp(),
  };
  try {
    await updateDoc(doc(db, 'users', uid, 'members', memberId), payload);
    void mirrorPut(dualDb, 'members', memberId, { ...payload, ownerId: uid }, 'update');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteMember(uid: string, memberId: string, dualDb: boolean): Promise<void> {
  const path = `users/${uid}/members/${memberId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'members', memberId));
    void mirrorDelete(dualDb, 'members', memberId);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ---------- Fly NCND Cash Received Settlements ----------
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
  const status: NcndStatus =
    cashReceived <= 0 ? 'pending' : cashReceived >= billAmount ? 'received' : 'partial';
  const safeNote = clampStr(input.note, FIELD_LIMITS.NCND_NOTE_MAX);
  const path = `users/${uid}/ncndSettlements/${input.billId}`;
  const ref = doc(db, 'users', uid, 'ncndSettlements', input.billId);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const payload = {
        billAmount,
        cashReceived,
        receivedDate: input.receivedDate,
        status,
        note: safeNote,
        updatedAt: serverTimestamp(),
      };
      await updateDoc(ref, payload);
      void mirrorPut(
        dualDb,
        'ncndSettlements',
        input.billId,
        { ...payload, ownerId: uid, billId: input.billId },
        'update'
      );
    } else {
      const payload = {
        ownerId: uid,
        billId: input.billId,
        billAmount,
        cashReceived,
        receivedDate: input.receivedDate,
        status,
        note: safeNote,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, payload);
      void mirrorPut(dualDb, 'ncndSettlements', input.billId, payload, 'create');
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// ---------- Daily Coins ----------
export interface CoinInput {
  date: string;
  memberName: string;
  coins: number;
  valuePerCoin: number;
  note: string;
}

export async function createCoin(uid: string, input: CoinInput, dualDb: boolean): Promise<string> {
  const path = `users/${uid}/coins`;
  const memberName = clampStr(input.memberName, FIELD_LIMITS.MEMBER_NAME_MAX).replace(/\s+/g, ' ');
  if (!isValidDateKey(input.date)) throw new Error('Invalid date format.');
  if (!memberName) throw new Error('Member name is required.');

  const coins = clampNonNegNumber(input.coins, FIELD_LIMITS.COINS_MAX);
  const valuePerCoin = clampNonNegNumber(input.valuePerCoin, FIELD_LIMITS.VALUE_PER_COIN_MAX);
  const totalAmount = Math.round(coins * valuePerCoin * 100) / 100;

  const payload = {
    ownerId: uid,
    date: input.date,
    memberName,
    coins,
    valuePerCoin,
    totalAmount,
    note: clampStr(input.note, FIELD_LIMITS.COIN_NOTE_MAX),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const docRef = await addDoc(collection(db, 'users', uid, 'coins'), payload);
    void mirrorPut(dualDb, 'coins', docRef.id, payload, 'create');
    // Auto-save unique member name into Members directory (duplicates silently skipped)
    void createMemberUnique(uid, { name: memberName }, dualDb).catch(() => {});
    return docRef.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateCoin(uid: string, id: string, input: CoinInput, dualDb: boolean): Promise<void> {
  const path = `users/${uid}/coins/${id}`;
  const memberName = clampStr(input.memberName, FIELD_LIMITS.MEMBER_NAME_MAX).replace(/\s+/g, ' ');
  if (!isValidDateKey(input.date)) throw new Error('Invalid date format.');
  if (!memberName) throw new Error('Member name is required.');

  const coins = clampNonNegNumber(input.coins, FIELD_LIMITS.COINS_MAX);
  const valuePerCoin = clampNonNegNumber(input.valuePerCoin, FIELD_LIMITS.VALUE_PER_COIN_MAX);
  const totalAmount = Math.round(coins * valuePerCoin * 100) / 100;

  const payload = {
    date: input.date,
    memberName,
    coins,
    valuePerCoin,
    totalAmount,
    note: clampStr(input.note, FIELD_LIMITS.COIN_NOTE_MAX),
    updatedAt: serverTimestamp(),
  };

  try {
    await updateDoc(doc(db, 'users', uid, 'coins', id), payload);
    void mirrorPut(dualDb, 'coins', id, { ...payload, ownerId: uid }, 'update');
    void createMemberUnique(uid, { name: memberName }, dualDb).catch(() => {});
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteCoin(uid: string, id: string, dualDb: boolean): Promise<void> {
  const path = `users/${uid}/coins/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'coins', id));
    void mirrorDelete(dualDb, 'coins', id);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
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
  const path = `users/${uid}/notes`;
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
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const docRef = await addDoc(collection(db, 'users', uid, 'notes'), payload);
    void mirrorPut(dualDb, 'notes', docRef.id, payload, 'create');
    return docRef.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateNoteTask(uid: string, id: string, input: NoteTaskInput, dualDb: boolean): Promise<void> {
  const path = `users/${uid}/notes/${id}`;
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
    updatedAt: serverTimestamp(),
  };

  try {
    await updateDoc(doc(db, 'users', uid, 'notes', id), payload);
    void mirrorPut(dualDb, 'notes', id, { ...payload, ownerId: uid }, 'update');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function toggleTaskCompleted(uid: string, id: string, completed: boolean, dualDb: boolean): Promise<void> {
  const path = `users/${uid}/notes/${id}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'notes', id), {
      completed,
      updatedAt: serverTimestamp(),
    });
    void mirrorPut(dualDb, 'notes', id, { completed, ownerId: uid }, 'update');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteNoteTask(uid: string, id: string, dualDb: boolean): Promise<void> {
  const path = `users/${uid}/notes/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'notes', id));
    void mirrorDelete(dualDb, 'notes', id);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ---------- Cash Denomination (AED) ----------
export async function saveDenomination(
  uid: string,
  dateKey: string,
  rawCounts: DenomCounts,
  note: string,
  dualDb: boolean
): Promise<void> {
  if (!isValidDateKey(dateKey)) throw new Error('Invalid date format.');
  const path = `users/${uid}/denominations/${dateKey}`;
  const ref = doc(db, 'users', uid, 'denominations', dateKey);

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
  const totalAmount = calcDenomTotal(counts);
  const safeNote = clampStr(note, FIELD_LIMITS.DENOM_NOTE_MAX);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const payload = {
        counts,
        totalAmount,
        note: safeNote,
        updatedAt: serverTimestamp(),
      };
      await updateDoc(ref, payload);
      void mirrorPut(dualDb, 'denominations', dateKey, { ...payload, ownerId: uid, date: dateKey }, 'update');
    } else {
      const payload = {
        ownerId: uid,
        date: dateKey,
        counts,
        totalAmount,
        note: safeNote,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, payload);
      void mirrorPut(dualDb, 'denominations', dateKey, payload, 'create');
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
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
  const path = `users/${uid}/dayStates/${dateKey}`;
  const ref = doc(db, 'users', uid, 'dayStates', dateKey);
  const safeNote = clampStr(note, FIELD_LIMITS.DAY_NOTE_MAX);
  const safeUpdatedBy = clampStr(updatedBy, FIELD_LIMITS.DISPLAY_NAME_MAX);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const payload = {
        status,
        note: safeNote,
        updatedBy: safeUpdatedBy,
        updatedAt: serverTimestamp(),
      };
      await updateDoc(ref, payload);
      void mirrorPut(dualDb, 'dayStates', dateKey, { ...payload, ownerId: uid, date: dateKey }, 'update');
    } else {
      const payload = {
        ownerId: uid,
        date: dateKey,
        status,
        note: safeNote,
        updatedBy: safeUpdatedBy,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, payload);
      void mirrorPut(dualDb, 'dayStates', dateKey, payload, 'create');
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}
