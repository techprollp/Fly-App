import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  CURRENCIES,
  FIELD_LIMITS,
  calcDenomTotal,
  memberIdFromName,
  type BillEntry,
  type BillType,
  type CoinEntry,
  type CurrencyCode,
  type DayStateEntry,
  type DayStatus,
  type DenomCounts,
  type DenominationEntry,
  type MemberEntry,
  type NcndSettlementEntry,
  type NoteTaskEntry,
  type TaskPriority,
} from '../types/flybook';
import { db } from './firebase';
import { mirrorPut } from './secondaryMirror';
import {
  clampNonNegInt,
  clampNonNegNumber,
  clampPositiveAmount,
  clampStr,
  isValidDateKey,
  isValidTimeHM,
} from './validation';

const SAFE_ID_RE = /^[a-zA-Z0-9_\-]+$/;

function sanitizeId(raw: string, fallbackPrefix: string, index: number): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_\-]/g, '_')
    .slice(0, 120);
  if (cleaned && SAFE_ID_RE.test(cleaned)) return cleaned;
  return `${fallbackPrefix}_${Date.now().toString(36)}_${index}`;
}

function sqlVal(v: string | number | boolean | null | undefined): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '0';
  const safe = String(v).replace(/\r/g, '').replace(/'/g, "''");
  return `'${safe}'`;
}

export interface SqlBackupData {
  bills: BillEntry[];
  coins: CoinEntry[];
  members: MemberEntry[];
  notes: NoteTaskEntry[];
  denominations: DenominationEntry[];
  dayStates: DayStateEntry[];
  ncndSettlements: NcndSettlementEntry[];
  currency: CurrencyCode;
  dualDbEnabled: boolean;
}

export function buildSqlDump(data: SqlBackupData): string {
  const lines: string[] = [
    '-- FlyBook SQL Database Backup',
    `-- Generated: ${new Date().toISOString()}`,
    '-- Compatible with SQLite / PostgreSQL and FlyBook SQL Restore',
    '',
    'BEGIN TRANSACTION;',
    '',
    'CREATE TABLE IF NOT EXISTS settings (',
    '  id TEXT PRIMARY KEY,',
    '  currency TEXT NOT NULL,',
    '  dual_db_enabled BOOLEAN NOT NULL',
    ');',
    '',
    'CREATE TABLE IF NOT EXISTS bills (',
    '  id TEXT PRIMARY KEY,',
    '  date TEXT NOT NULL,',
    '  time TEXT NOT NULL,',
    '  type TEXT NOT NULL,',
    '  title TEXT NOT NULL,',
    '  member_name TEXT,',
    '  category TEXT,',
    '  amount NUMERIC NOT NULL,',
    '  reference TEXT,',
    '  note TEXT,',
    '  checked BOOLEAN NOT NULL DEFAULT FALSE',
    ');',
    '',
    'CREATE TABLE IF NOT EXISTS coins (',
    '  id TEXT PRIMARY KEY,',
    '  date TEXT NOT NULL,',
    '  member_name TEXT NOT NULL,',
    '  branch TEXT,',
    '  today_count NUMERIC,',
    '  old_count NUMERIC,',
    '  coins NUMERIC NOT NULL,',
    '  value_per_coin NUMERIC NOT NULL,',
    '  total_amount NUMERIC NOT NULL,',
    '  note TEXT',
    ');',
    '',
    'CREATE TABLE IF NOT EXISTS members (',
    '  id TEXT PRIMARY KEY,',
    '  name TEXT NOT NULL,',
    '  name_lower TEXT NOT NULL,',
    '  phone TEXT,',
    '  note TEXT',
    ');',
    '',
    'CREATE TABLE IF NOT EXISTS notes (',
    '  id TEXT PRIMARY KEY,',
    '  date TEXT NOT NULL,',
    '  title TEXT NOT NULL,',
    '  content TEXT,',
    '  is_task BOOLEAN NOT NULL,',
    '  completed BOOLEAN NOT NULL,',
    '  priority TEXT NOT NULL',
    ');',
    '',
    'CREATE TABLE IF NOT EXISTS denominations (',
    '  date TEXT PRIMARY KEY,',
    '  d1000 INTEGER NOT NULL,',
    '  d500 INTEGER NOT NULL,',
    '  d200 INTEGER NOT NULL,',
    '  d100 INTEGER NOT NULL,',
    '  d50 INTEGER NOT NULL,',
    '  d20 INTEGER NOT NULL,',
    '  d10 INTEGER NOT NULL,',
    '  d5 INTEGER NOT NULL,',
    '  d1 INTEGER NOT NULL,',
    '  d050 INTEGER NOT NULL,',
    '  d025 INTEGER NOT NULL,',
    '  total_amount NUMERIC NOT NULL,',
    '  note TEXT',
    ');',
    '',
    'CREATE TABLE IF NOT EXISTS day_states (',
    '  date TEXT PRIMARY KEY,',
    '  status TEXT NOT NULL,',
    '  note TEXT,',
    '  updated_by TEXT',
    ');',
    '',
    'CREATE TABLE IF NOT EXISTS ncnd_settlements (',
    '  bill_id TEXT PRIMARY KEY,',
    '  bill_amount NUMERIC NOT NULL,',
    '  cash_received NUMERIC NOT NULL,',
    '  received_date TEXT NOT NULL,',
    '  status TEXT NOT NULL,',
    '  note TEXT',
    ');',
    '',
    `INSERT INTO settings (id, currency, dual_db_enabled) VALUES ('main', ${sqlVal(data.currency)}, ${sqlVal(data.dualDbEnabled)});`,
    '',
  ];

  for (const b of data.bills) {
    lines.push(
      `INSERT INTO bills (id, date, time, type, title, member_name, category, amount, reference, note, checked) VALUES (${sqlVal(b.id)}, ${sqlVal(b.date)}, ${sqlVal(b.time)}, ${sqlVal(b.type)}, ${sqlVal(b.title)}, ${sqlVal(b.memberName ?? '')}, ${sqlVal(b.category)}, ${sqlVal(b.amount)}, ${sqlVal(b.reference)}, ${sqlVal(b.note)}, ${sqlVal(Boolean(b.checked))});`
    );
  }
  if (data.bills.length) lines.push('');

  for (const c of data.coins) {
    lines.push(
      `INSERT INTO coins (id, date, member_name, branch, today_count, old_count, coins, value_per_coin, total_amount, note) VALUES (${sqlVal(c.id)}, ${sqlVal(c.date)}, ${sqlVal(c.memberName)}, ${sqlVal(c.branch ?? '')}, ${sqlVal(c.todayCount ?? c.coins)}, ${sqlVal(c.oldCount ?? 0)}, ${sqlVal(c.coins)}, ${sqlVal(c.valuePerCoin)}, ${sqlVal(c.totalAmount)}, ${sqlVal(c.note)});`
    );
  }
  if (data.coins.length) lines.push('');

  for (const m of data.members) {
    lines.push(
      `INSERT INTO members (id, name, name_lower, phone, note) VALUES (${sqlVal(m.id)}, ${sqlVal(m.name)}, ${sqlVal(m.nameLower)}, ${sqlVal(m.phone)}, ${sqlVal(m.note)});`
    );
  }
  if (data.members.length) lines.push('');

  for (const n of data.notes) {
    lines.push(
      `INSERT INTO notes (id, date, title, content, is_task, completed, priority) VALUES (${sqlVal(n.id)}, ${sqlVal(n.date)}, ${sqlVal(n.title)}, ${sqlVal(n.content)}, ${sqlVal(n.isTask)}, ${sqlVal(n.completed)}, ${sqlVal(n.priority)});`
    );
  }
  if (data.notes.length) lines.push('');

  for (const d of data.denominations) {
    const c = d.counts;
    lines.push(
      `INSERT INTO denominations (date, d1000, d500, d200, d100, d50, d20, d10, d5, d1, d050, d025, total_amount, note) VALUES (${sqlVal(d.date)}, ${sqlVal(c.d1000)}, ${sqlVal(c.d500)}, ${sqlVal(c.d200)}, ${sqlVal(c.d100)}, ${sqlVal(c.d50)}, ${sqlVal(c.d20)}, ${sqlVal(c.d10)}, ${sqlVal(c.d5)}, ${sqlVal(c.d1)}, ${sqlVal(c.d050)}, ${sqlVal(c.d025)}, ${sqlVal(d.totalAmount)}, ${sqlVal(d.note)});`
    );
  }
  if (data.denominations.length) lines.push('');

  for (const ds of data.dayStates) {
    lines.push(
      `INSERT INTO day_states (date, status, note, updated_by) VALUES (${sqlVal(ds.date)}, ${sqlVal(ds.status)}, ${sqlVal(ds.note)}, ${sqlVal(ds.updatedBy)});`
    );
  }
  if (data.dayStates.length) lines.push('');

  for (const s of data.ncndSettlements) {
    lines.push(
      `INSERT INTO ncnd_settlements (bill_id, bill_amount, cash_received, received_date, status, note) VALUES (${sqlVal(s.billId)}, ${sqlVal(s.billAmount)}, ${sqlVal(s.cashReceived)}, ${sqlVal(s.receivedDate)}, ${sqlVal(s.status)}, ${sqlVal(s.note)});`
    );
  }
  if (data.ncndSettlements.length) lines.push('');

  lines.push('COMMIT;');
  return lines.join('\n');
}

type SqlScalar = string | number | boolean | null;

function splitSqlStatements(sqlText: string): string[] {
  const stmts: string[] = [];
  let cur = '';
  let inSingle = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < sqlText.length; i++) {
    const ch = sqlText[i];
    const next = sqlText[i + 1];

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inSingle) {
      cur += ch;
      if (ch === "'") {
        if (next === "'") {
          cur += next;
          i++;
        } else {
          inSingle = false;
        }
      }
      continue;
    }
    if (ch === '-' && next === '-') {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      cur += ch;
      continue;
    }
    if (ch === ';') {
      const trimmed = cur.trim();
      if (trimmed) stmts.push(trimmed);
      cur = '';
      continue;
    }
    cur += ch;
  }
  const tail = cur.trim();
  if (tail) stmts.push(tail);
  return stmts;
}

function parseSqlValueList(raw: string): SqlScalar[] {
  const vals: SqlScalar[] = [];
  let i = 0;
  const n = raw.length;

  const skipWs = () => {
    while (i < n && /\s/.test(raw[i])) i++;
  };

  while (i < n) {
    skipWs();
    if (i >= n) break;

    if (raw[i] === "'") {
      i++;
      let str = '';
      while (i < n) {
        if (raw[i] === "'") {
          if (raw[i + 1] === "'") {
            str += "'";
            i += 2;
          } else {
            i++;
            break;
          }
        } else {
          str += raw[i];
          i++;
        }
      }
      vals.push(str);
    } else {
      let token = '';
      while (i < n && raw[i] !== ',') {
        token += raw[i];
        i++;
      }
      const trimmed = token.trim();
      const upper = trimmed.toUpperCase();
      if (upper === 'NULL') {
        vals.push(null);
      } else if (upper === 'TRUE') {
        vals.push(true);
      } else if (upper === 'FALSE') {
        vals.push(false);
      } else {
        const num = Number(trimmed);
        vals.push(Number.isFinite(num) ? num : trimmed);
      }
    }

    skipWs();
    if (i < n && raw[i] === ',') i++;
  }
  return vals;
}

export interface ParsedSqlRow {
  table: string;
  row: Record<string, SqlScalar>;
}

export interface ParsedSqlDump {
  bills: Record<string, SqlScalar>[];
  coins: Record<string, SqlScalar>[];
  members: Record<string, SqlScalar>[];
  notes: Record<string, SqlScalar>[];
  denominations: Record<string, SqlScalar>[];
  dayStates: Record<string, SqlScalar>[];
  ncndSettlements: Record<string, SqlScalar>[];
  settings: Record<string, SqlScalar> | null;
  totalRows: number;
}

export function parseSqlDump(sqlText: string): ParsedSqlDump {
  const result: ParsedSqlDump = {
    bills: [],
    coins: [],
    members: [],
    notes: [],
    denominations: [],
    dayStates: [],
    ncndSettlements: [],
    settings: null,
    totalRows: 0,
  };

  const statements = splitSqlStatements(sqlText);
  for (const stmt of statements) {
    const match = /^INSERT\s+INTO\s+[`"]?([a-zA-Z0-9_]+)[`"]?\s*\(([^)]+)\)\s*VALUES\s*\(([\s\S]*)\)$/i.exec(
      stmt
    );
    if (!match) continue;

    const table = match[1].toLowerCase();
    const cols = match[2].split(',').map((c) => c.trim().replace(/[`"]/g, '').toLowerCase());
    const values = parseSqlValueList(match[3]);
    if (cols.length !== values.length) continue;

    const row: Record<string, SqlScalar> = {};
    cols.forEach((col, idx) => {
      row[col] = values[idx];
    });

    switch (table) {
      case 'bills':
        result.bills.push(row);
        result.totalRows++;
        break;
      case 'coins':
        result.coins.push(row);
        result.totalRows++;
        break;
      case 'members':
        result.members.push(row);
        result.totalRows++;
        break;
      case 'notes':
        result.notes.push(row);
        result.totalRows++;
        break;
      case 'denominations':
        result.denominations.push(row);
        result.totalRows++;
        break;
      case 'day_states':
        result.dayStates.push(row);
        result.totalRows++;
        break;
      case 'ncnd_settlements':
        result.ncndSettlements.push(row);
        result.totalRows++;
        break;
      case 'settings':
        result.settings = row;
        result.totalRows++;
        break;
      default:
        break;
    }
  }

  return result;
}

const asStr = (v: SqlScalar, fallback = ''): string => (v === null || v === undefined ? fallback : String(v));
const asNum = (v: SqlScalar, fallback = 0): number => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const asBool = (v: SqlScalar, fallback = false): boolean => {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') return v.toLowerCase() === 'true' || v === '1';
  return fallback;
};

interface WriteOp {
  collectionName: string;
  id: string;
  createData: Record<string, unknown>;
  updateData: Record<string, unknown>;
  mirrorStore: 'bills' | 'coins' | 'members' | 'notes' | 'denominations' | 'dayStates' | 'ncndSettlements';
  mirrorData: { id: string } & Record<string, unknown>;
}

async function commitOpsInBatches(ops: WriteOp[], dualDb: boolean): Promise<number> {
  let restored = 0;
  const CHUNK = 300;
  for (let i = 0; i < ops.length; i += CHUNK) {
    const slice = ops.slice(i, i + CHUNK);
    const snaps = await Promise.all(slice.map((op) => getDoc(doc(db, op.collectionName, op.id))));
    const batch = writeBatch(db);
    slice.forEach((op, idx) => {
      const ref = doc(db, op.collectionName, op.id);
      if (snaps[idx].exists()) {
        batch.update(ref, { ...op.updateData, updatedAt: serverTimestamp() });
      } else {
        batch.set(ref, {
          ...op.createData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      restored++;
    });
    await batch.commit();
    slice.forEach((op) => {
      void mirrorPut(dualDb, op.mirrorStore, op.id, op.mirrorData, 'update');
    });
  }
  return restored;
}

export async function restoreSqlDump(
  uid: string,
  parsed: ParsedSqlDump,
  isAdmin: boolean,
  dualDb: boolean
): Promise<number> {
  let totalRestored = 0;

  // 1. Bills FIRST so ncnd_settlements existence check succeeds in firestore.rules
  const billOps: WriteOp[] = [];
  parsed.bills.forEach((row, idx) => {
    const date = asStr(row.date);
    const time = asStr(row.time, '00:00');
    const title = clampStr(asStr(row.title), FIELD_LIMITS.TITLE_MAX);
    const amount = clampPositiveAmount(asNum(row.amount));
    if (!isValidDateKey(date) || !isValidTimeHM(time) || !title || amount <= 0) return;

    const id = sanitizeId(asStr(row.id), 'sql_bill', idx);
    const typeRaw = asStr(row.type, 'debit').toLowerCase();
    const type: BillType = typeRaw === 'credit' ? 'credit' : 'debit';
    const updateData = {
      date,
      time,
      type,
      title,
      memberName: clampStr(asStr(row.member_name), FIELD_LIMITS.MEMBER_NAME_MAX),
      category: clampStr(asStr(row.category), FIELD_LIMITS.CATEGORY_MAX),
      amount,
      reference: clampStr(asStr(row.reference), FIELD_LIMITS.REFERENCE_MAX),
      note: clampStr(asStr(row.note), FIELD_LIMITS.BILL_NOTE_MAX),
      checked: asBool(row.checked, false),
    };
    billOps.push({
      collectionName: 'wsBills',
      id,
      createData: { ownerId: uid, ...updateData },
      updateData,
      mirrorStore: 'bills',
      mirrorData: { id, ownerId: uid, ...updateData },
    });
  });
  totalRestored += await commitOpsInBatches(billOps, dualDb);

  // 2. Members
  const memberOps: WriteOp[] = [];
  parsed.members.forEach((row) => {
    const name = clampStr(asStr(row.name), FIELD_LIMITS.MEMBER_NAME_MAX).replace(/\s+/g, ' ');
    if (!name) return;
    const id = memberIdFromName(name);
    const updateData = {
      name,
      phone: clampStr(asStr(row.phone), FIELD_LIMITS.MEMBER_PHONE_MAX),
      note: clampStr(asStr(row.note), FIELD_LIMITS.COIN_NOTE_MAX),
    };
    memberOps.push({
      collectionName: 'wsMembers',
      id,
      createData: { ownerId: uid, nameLower: name.toLowerCase(), ...updateData },
      updateData,
      mirrorStore: 'members',
      mirrorData: { id, ownerId: uid, nameLower: name.toLowerCase(), ...updateData },
    });
  });
  totalRestored += await commitOpsInBatches(memberOps, dualDb);

  // 3. Coins
  const coinOps: WriteOp[] = [];
  parsed.coins.forEach((row, idx) => {
    const date = asStr(row.date);
    const memberName = clampStr(asStr(row.member_name), FIELD_LIMITS.MEMBER_NAME_MAX).replace(/\s+/g, ' ');
    if (!isValidDateKey(date) || !memberName) return;

    const id = sanitizeId(asStr(row.id), 'sql_coin', idx);
    const coins = clampNonNegNumber(asNum(row.coins), FIELD_LIMITS.COINS_MAX);
    const updateData = {
      date,
      memberName,
      branch: clampStr(asStr(row.branch), FIELD_LIMITS.CATEGORY_MAX),
      todayCount: clampNonNegNumber(asNum(row.today_count, coins), FIELD_LIMITS.COINS_MAX),
      oldCount: clampNonNegNumber(asNum(row.old_count, 0), FIELD_LIMITS.COINS_MAX),
      coins,
      valuePerCoin: clampNonNegNumber(asNum(row.value_per_coin), FIELD_LIMITS.VALUE_PER_COIN_MAX),
      totalAmount: clampNonNegNumber(asNum(row.total_amount), FIELD_LIMITS.AMOUNT_MAX),
      note: clampStr(asStr(row.note), FIELD_LIMITS.COIN_NOTE_MAX),
    };
    coinOps.push({
      collectionName: 'wsCoins',
      id,
      createData: { ownerId: uid, ...updateData },
      updateData,
      mirrorStore: 'coins',
      mirrorData: { id, ownerId: uid, ...updateData },
    });
  });
  totalRestored += await commitOpsInBatches(coinOps, dualDb);

  // 4. Notes & Tasks
  const noteOps: WriteOp[] = [];
  parsed.notes.forEach((row, idx) => {
    const date = asStr(row.date);
    const title = clampStr(asStr(row.title), FIELD_LIMITS.TITLE_MAX);
    if (!isValidDateKey(date) || !title) return;

    const id = sanitizeId(asStr(row.id), 'sql_note', idx);
    const pRaw = asStr(row.priority, 'medium').toLowerCase();
    const priority: TaskPriority = pRaw === 'low' || pRaw === 'high' ? pRaw : 'medium';
    const updateData = {
      date,
      title,
      content: clampStr(asStr(row.content), FIELD_LIMITS.CONTENT_MAX),
      isTask: asBool(row.is_task, true),
      completed: asBool(row.completed, false),
      priority,
    };
    noteOps.push({
      collectionName: 'wsNotes',
      id,
      createData: { ownerId: uid, ...updateData },
      updateData,
      mirrorStore: 'notes',
      mirrorData: { id, ownerId: uid, ...updateData },
    });
  });
  totalRestored += await commitOpsInBatches(noteOps, dualDb);

  // 5. Denominations
  const denomOps: WriteOp[] = [];
  parsed.denominations.forEach((row) => {
    const date = asStr(row.date);
    if (!isValidDateKey(date)) return;
    const counts: DenomCounts = {
      d1000: clampNonNegInt(asNum(row.d1000)),
      d500: clampNonNegInt(asNum(row.d500)),
      d200: clampNonNegInt(asNum(row.d200)),
      d100: clampNonNegInt(asNum(row.d100)),
      d50: clampNonNegInt(asNum(row.d50)),
      d20: clampNonNegInt(asNum(row.d20)),
      d10: clampNonNegInt(asNum(row.d10)),
      d5: clampNonNegInt(asNum(row.d5)),
      d1: clampNonNegInt(asNum(row.d1)),
      d050: clampNonNegInt(asNum(row.d050)),
      d025: clampNonNegInt(asNum(row.d025)),
    };
    const totalAmount = calcDenomTotal(counts);
    const updateData = {
      counts,
      totalAmount,
      note: clampStr(asStr(row.note), FIELD_LIMITS.DENOM_NOTE_MAX),
    };
    denomOps.push({
      collectionName: 'wsDenominations',
      id: date,
      createData: { ownerId: uid, date, ...updateData },
      updateData,
      mirrorStore: 'denominations',
      mirrorData: { id: date, ownerId: uid, date, ...updateData },
    });
  });
  totalRestored += await commitOpsInBatches(denomOps, dualDb);

  // 6. Day States
  const dayOps: WriteOp[] = [];
  parsed.dayStates.forEach((row) => {
    const date = asStr(row.date);
    if (!isValidDateKey(date)) return;
    const statusRaw = asStr(row.status, 'open').toLowerCase();
    const status: DayStatus = statusRaw === 'closed' ? 'closed' : 'open';
    const updateData = {
      status,
      note: clampStr(asStr(row.note), FIELD_LIMITS.DAY_NOTE_MAX),
      updatedBy: clampStr(asStr(row.updated_by), FIELD_LIMITS.DISPLAY_NAME_MAX),
    };
    dayOps.push({
      collectionName: 'wsDayStates',
      id: date,
      createData: { ownerId: uid, date, ...updateData },
      updateData,
      mirrorStore: 'dayStates',
      mirrorData: { id: date, ownerId: uid, date, ...updateData },
    });
  });
  totalRestored += await commitOpsInBatches(dayOps, dualDb);

  // 7. Fly NCND Settlements (after bills)
  const ncndOps: WriteOp[] = [];
  parsed.ncndSettlements.forEach((row) => {
    const billId = asStr(row.bill_id).trim();
    const receivedDate = asStr(row.received_date);
    if (!billId || !SAFE_ID_RE.test(billId) || !isValidDateKey(receivedDate)) return;
    const billAmount = clampNonNegNumber(asNum(row.bill_amount));
    const cashReceived = clampNonNegNumber(asNum(row.cash_received));
    const status = cashReceived <= 0 ? 'pending' : cashReceived >= billAmount ? 'received' : 'partial';
    const updateData = {
      billAmount,
      cashReceived,
      receivedDate,
      status,
      note: clampStr(asStr(row.note), FIELD_LIMITS.NCND_NOTE_MAX),
    };
    ncndOps.push({
      collectionName: 'wsNcndSettlements',
      id: billId,
      createData: { ownerId: uid, billId, ...updateData },
      updateData,
      mirrorStore: 'ncndSettlements',
      mirrorData: { id: billId, ownerId: uid, billId, ...updateData },
    });
  });
  totalRestored += await commitOpsInBatches(ncndOps, dualDb);

  // 8. Settings (admin only)
  if (isAdmin && parsed.settings) {
    const curRaw = asStr(parsed.settings.currency, 'AED').toUpperCase();
    const currency: CurrencyCode = CURRENCIES.includes(curRaw as CurrencyCode)
      ? (curRaw as CurrencyCode)
      : 'AED';
    const dualDbEnabled = asBool(parsed.settings.dual_db_enabled, true);
    const settingsRef = doc(db, 'workspaceSettings', 'main');
    const batch = writeBatch(db);
    batch.set(
      settingsRef,
      { currency, dualDbEnabled, updatedAt: serverTimestamp() },
      { merge: true }
    );
    await batch.commit();
    totalRestored++;
  }

  return totalRestored;
}
