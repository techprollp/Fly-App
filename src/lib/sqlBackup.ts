import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  CURRENCIES,
  FIELD_LIMITS,
  calcDenomTotal,
  isFlyNcndBill,
  memberIdFromName,
  type Above10kEntry,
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

function sanitizeDbName(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_]/g, '_')
    .slice(0, 64);
}

function sqlVal(v: string | number | boolean | null | undefined): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '0';
  const safe = String(v).replace(/\r/g, '').replace(/'/g, "''");
  return `'${safe}'`;
}

export interface MysqlExportOptions {
  enabled: boolean;
  dbName: string;
  host?: string;
  user?: string;
}

export interface SqlBackupData {
  bills: BillEntry[];
  coins: CoinEntry[];
  members: MemberEntry[];
  notes: NoteTaskEntry[];
  denominations: DenominationEntry[];
  dayStates: DayStateEntry[];
  ncndSettlements: NcndSettlementEntry[];
  above10k: Above10kEntry[];
  currency: CurrencyCode;
  dualDbEnabled: boolean;
}

export function buildSqlDump(data: SqlBackupData, mysqlOpts?: MysqlExportOptions): string {
  const targetDb = mysqlOpts?.enabled ? sanitizeDbName(mysqlOpts.dbName) : '';
  const lines: string[] = [
    '-- FlyBook SQL Database Backup',
    `-- Generated: ${new Date().toISOString()}`,
    '-- Compatible with SQLite / PostgreSQL / MySQL and FlyBook SQL Restore',
  ];

  if (targetDb) {
    lines.push(`-- Target MySQL Database: ${targetDb}${mysqlOpts?.host ? ` (Host: ${mysqlOpts.host})` : ''}`);
    lines.push('');
    lines.push(`-- CREATE DATABASE IF NOT EXISTS \`${targetDb}\`;`);
    lines.push(`-- USE \`${targetDb}\`;`);
  }

  lines.push(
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
    'CREATE TABLE IF NOT EXISTS above_10k (',
    '  id TEXT PRIMARY KEY,',
    '  date TEXT NOT NULL,',
    '  member_name TEXT NOT NULL,',
    '  pv_no TEXT NOT NULL,',
    '  customer_name TEXT NOT NULL,',
    '  amount NUMERIC NOT NULL,',
    '  note TEXT',
    ');',
    '',
    `INSERT INTO settings (id, currency, dual_db_enabled) VALUES ('main', ${sqlVal(data.currency)}, ${sqlVal(data.dualDbEnabled)});`,
    ''
  );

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

  for (const a of data.above10k) {
    lines.push(
      `INSERT INTO above_10k (id, date, member_name, pv_no, customer_name, amount, note) VALUES (${sqlVal(a.id)}, ${sqlVal(a.date)}, ${sqlVal(a.memberName)}, ${sqlVal(a.pvNo)}, ${sqlVal(a.customerName)}, ${sqlVal(a.amount)}, ${sqlVal(a.note)});`
    );
  }
  if (data.above10k.length) lines.push('');

  lines.push('COMMIT;');
  return lines.join('\n');
}

type SqlScalar = string | number | boolean | null;

function splitSqlStatements(sqlText: string): string[] {
  const stmts: string[] = [];
  let cur = '';
  let inSingle = false;
  let inBacktick = false;
  let inLineComment = false;
  let inBlockComment = false;

  const len = sqlText.length;
  for (let i = 0; i < len; i++) {
    const ch = sqlText[i];
    const next = sqlText[i + 1];

    if (inLineComment) {
      if (ch === '\n' || ch === '\r') inLineComment = false;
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
      // Handle MySQL backslash escapes (\', \\, \n, \r, etc.)
      if (ch === '\\' && i + 1 < len) {
        cur += sqlText[i + 1];
        i++;
        continue;
      }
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
    if (inBacktick) {
      cur += ch;
      if (ch === '`') {
        if (next === '`') {
          cur += next;
          i++;
        } else {
          inBacktick = false;
        }
      }
      continue;
    }

    if (ch === '-' && next === '-') {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === '#') {
      inLineComment = true;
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
    if (ch === '`') {
      inBacktick = true;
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

function decodeMysqlEscape(next: string): string {
  switch (next) {
    case 'n':
      return '\n';
    case 'r':
      return '\r';
    case 't':
      return '\t';
    case 'b':
      return '\b';
    case '0':
      return '';
    case 'Z':
      return '';
    case "'":
      return "'";
    case '"':
      return '"';
    case '\\':
      return '\\';
    default:
      return next;
  }
}

/**
 * Parses a MySQL/SQLite VALUES clause containing one OR MANY row tuples:
 *   (a, 'b', 1), (c, 'd\'e', 2), ...
 * Handles MySQL backslash escapes (\', \", \\, \r, \n, \t) and SQL '' escaping.
 */
function parseMultiRowValues(valuesClause: string): SqlScalar[][] {
  const rows: SqlScalar[][] = [];
  let i = 0;
  const n = valuesClause.length;

  const skipWs = () => {
    while (i < n && /\s/.test(valuesClause[i])) i++;
  };

  while (i < n) {
    skipWs();
    if (i >= n) break;
    if (valuesClause[i] !== '(') {
      // Stop if trailing clauses like ON DUPLICATE KEY UPDATE ... appear
      break;
    }
    i++; // consume '('

    const row: SqlScalar[] = [];
    while (i < n) {
      skipWs();
      if (i >= n) break;
      if (valuesClause[i] === ')') {
        i++;
        break;
      }

      if (valuesClause[i] === "'") {
        i++; // consume opening quote
        let str = '';
        while (i < n) {
          const ch = valuesClause[i];
          if (ch === '\\' && i + 1 < n) {
            str += decodeMysqlEscape(valuesClause[i + 1]);
            i += 2;
            continue;
          }
          if (ch === "'") {
            if (valuesClause[i + 1] === "'") {
              str += "'";
              i += 2;
            } else {
              i++; // consume closing quote
              break;
            }
          } else {
            str += ch;
            i++;
          }
        }
        row.push(str);
      } else {
        let token = '';
        while (i < n && valuesClause[i] !== ',' && valuesClause[i] !== ')') {
          token += valuesClause[i];
          i++;
        }
        const trimmed = token.trim();
        const upper = trimmed.toUpperCase();
        if (upper === 'NULL') {
          row.push(null);
        } else if (upper === 'TRUE') {
          row.push(true);
        } else if (upper === 'FALSE') {
          row.push(false);
        } else if (trimmed !== '') {
          const num = Number(trimmed);
          row.push(Number.isFinite(num) ? num : trimmed);
        } else {
          row.push(null);
        }
      }

      skipWs();
      if (i < n && valuesClause[i] === ',') {
        i++;
      } else if (i < n && valuesClause[i] === ')') {
        i++;
        break;
      }
    }

    if (row.length > 0) rows.push(row);

    skipWs();
    if (i < n && valuesClause[i] === ',') {
      i++;
    } else {
      break;
    }
  }

  return rows;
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

function normalizeDateKey(raw: string): string {
  const s = String(raw || '').trim();
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(s);
  return match ? match[1] : '';
}

function normalizeTimeHM(raw: string): string {
  const s = String(raw || '').trim();
  const match = /^(\d{2}:\d{2})/.exec(s);
  return match ? match[1] : '00:00';
}

function normalizeNewlines(raw: string): string {
  return String(raw || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function extractAwbFromNote(note: string, title: string, category: string): string {
  if (!isFlyNcndBill({ title, category })) return '';
  const cleaned = note.trim();
  // Pure digits AWB or AWB number token
  const match = /\b(\d{5,14})\b/.exec(cleaned);
  return match ? clampStr(match[1], FIELD_LIMITS.REFERENCE_MAX) : '';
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
  above10k: Record<string, SqlScalar>[];
  settings: Record<string, SqlScalar> | null;
  totalRows: number;
  sourceFormat: 'flybook' | 'mysql' | 'mixed';
  skippedDeleted: number;
  rawFlyNcndEntries: number;
  ignoredTables: Record<string, number>;
}

interface RawFlyNcndEntry {
  entryDate: string;
  awbNumber: string;
  memberName: string;
  amount: number;
  notes: string;
}

const DENOM_KEYS: Array<{ mysql: string; fly: keyof DenomCounts }> = [
  { mysql: 'n1000', fly: 'd1000' },
  { mysql: 'n500', fly: 'd500' },
  { mysql: 'n200', fly: 'd200' },
  { mysql: 'n100', fly: 'd100' },
  { mysql: 'n50', fly: 'd50' },
  { mysql: 'n20', fly: 'd20' },
  { mysql: 'n10', fly: 'd10' },
  { mysql: 'n5', fly: 'd5' },
  { mysql: 'c1', fly: 'd1' },
  { mysql: 'c050', fly: 'd050' },
  { mysql: 'c025', fly: 'd025' },
];

export function parseSqlDump(sqlText: string): ParsedSqlDump {
  const result: ParsedSqlDump = {
    bills: [],
    coins: [],
    members: [],
    notes: [],
    denominations: [],
    dayStates: [],
    ncndSettlements: [],
    above10k: [],
    settings: null,
    totalRows: 0,
    sourceFormat: 'flybook',
    skippedDeleted: 0,
    rawFlyNcndEntries: 0,
    ignoredTables: {},
  };

  let sawFlybook = false;
  let sawMysql = false;

  const mysqlDenomByDate = new Map<
    string,
    {
      counts: DenomCounts;
      notes: string[];
    }
  >();
  const flyNcndRaw: RawFlyNcndEntry[] = [];

  const statements = splitSqlStatements(sqlText);
  for (const stmt of statements) {
    const match = /^INSERT\s+(?:IGNORE\s+)?INTO\s+(?:[`"][^`"]+[`"]\.)?[`"]?([a-zA-Z0-9_]+)[`"]?\s*\(([^)]+)\)\s*VALUES\s*([\s\S]+)$/i.exec(
      stmt
    );
    if (!match) continue;

    const table = match[1].toLowerCase();
    const cols = match[2].split(',').map((c) => c.trim().replace(/[`"]/g, '').toLowerCase());
    const valueRows = parseMultiRowValues(match[3]);
    if (valueRows.length === 0) continue;

    for (let rIdx = 0; rIdx < valueRows.length; rIdx++) {
      const values = valueRows[rIdx];
      if (cols.length !== values.length) continue;

      const row: Record<string, SqlScalar> = {};
      cols.forEach((col, idx) => {
        row[col] = values[idx];
      });

      switch (table) {
        case 'bills':
          sawFlybook = true;
          result.bills.push(row);
          result.totalRows++;
          break;

        case 'transactions': {
          sawMysql = true;
          if (asBool(row.is_deleted, false)) {
            result.skippedDeleted++;
            break;
          }
          const amount = asNum(row.amount);
          const date = normalizeDateKey(asStr(row.transaction_date));
          const title = asStr(row.bill_name).trim();
          if (!date || !title || amount <= 0) break;

          const category = asStr(row.branch).trim();
          const note = normalizeNewlines(asStr(row.notes)).trim();
          const reference = extractAwbFromNote(note, title, category);

          result.bills.push({
            id: `tx_${asStr(row.id, `${result.bills.length + 1}`)}`,
            date,
            time: normalizeTimeHM(asStr(row.transaction_time, '00:00')),
            type: asStr(row.transaction_type, 'debit').toLowerCase() === 'credit' ? 'credit' : 'debit',
            title,
            member_name: asStr(row.member_name).trim(),
            category,
            amount,
            reference,
            note,
            checked: asBool(row.is_ticked, false),
          });
          result.totalRows++;
          break;
        }

        case 'coins':
          sawFlybook = true;
          result.coins.push(row);
          result.totalRows++;
          break;

        case 'member_coins': {
          sawMysql = true;
          const date = normalizeDateKey(asStr(row.coin_date));
          const memberName = asStr(row.member_name).trim();
          if (!date || !memberName) break;

          result.coins.push({
            id: `mc_${asStr(row.id, `${result.coins.length + 1}`)}`,
            date,
            member_name: memberName,
            branch: asStr(row.branch).trim(),
            today_count: asNum(row.today_payment),
            old_count: asNum(row.old_payment),
            coins: asNum(row.total_payment),
            value_per_coin: 0,
            total_amount: asNum(row.coin_balance),
            note: normalizeNewlines(asStr(row.notes)).trim(),
          });
          result.totalRows++;
          break;
        }

        case 'members': {
          const name = asStr(row.name).trim();
          if (!name) break;
          if ('notes' in row && !('note' in row)) {
            sawMysql = true;
          } else {
            sawFlybook = true;
          }
          result.members.push({
            id: row.id ?? null,
            name,
            name_lower: asStr(row.name_lower) || name.toLowerCase(),
            phone: asStr(row.phone).trim(),
            note: normalizeNewlines(asStr(row.note ?? row.notes)).trim(),
          });
          result.totalRows++;
          break;
        }

        case 'notes':
          sawFlybook = true;
          result.notes.push(row);
          result.totalRows++;
          break;

        case 'daily_notes': {
          sawMysql = true;
          const date = normalizeDateKey(asStr(row.note_date));
          if (!date) break;
          const title = asStr(row.title).trim() || 'Note';
          result.notes.push({
            id: `dn_${asStr(row.id, `${result.notes.length + 1}`)}`,
            date,
            title,
            content: normalizeNewlines(asStr(row.content)).trim(),
            is_task: false,
            completed: false,
            priority: 'medium',
          });
          result.totalRows++;
          break;
        }

        case 'denominations':
          sawFlybook = true;
          result.denominations.push(row);
          result.totalRows++;
          break;

        case 'daily_denomination': {
          sawMysql = true;
          const date = normalizeDateKey(asStr(row.denom_date));
          if (!date) break;
          const existing = mysqlDenomByDate.get(date) ?? {
            counts: {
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
            },
            notes: [],
          };
          for (const key of DENOM_KEYS) {
            existing.counts[key.fly] += clampNonNegInt(asNum(row[key.mysql]));
          }
          const c010 = asNum(row.c010);
          const c005 = asNum(row.c005);
          const noteParts: string[] = [];
          const rowNote = normalizeNewlines(asStr(row.notes)).trim();
          if (rowNote) noteParts.push(rowNote);
          if (c010 > 0) noteParts.push(`0.10x${c010}`);
          if (c005 > 0) noteParts.push(`0.05x${c005}`);
          if (noteParts.length) existing.notes.push(noteParts.join(' '));
          mysqlDenomByDate.set(date, existing);
          break;
        }

        case 'day_states':
          sawFlybook = true;
          result.dayStates.push(row);
          result.totalRows++;
          break;

        case 'day_status': {
          sawMysql = true;
          const date = normalizeDateKey(asStr(row.day_date));
          if (!date) break;
          result.dayStates.push({
            date,
            status: asBool(row.is_open, true) ? 'open' : 'closed',
            note: normalizeNewlines(asStr(row.notes)).trim(),
            updated_by: asStr(row.closed_by).trim() || asStr(row.opened_by).trim(),
          });
          result.totalRows++;
          break;
        }

        case 'ncnd_settlements':
          sawFlybook = true;
          result.ncndSettlements.push(row);
          result.totalRows++;
          break;

        case 'flyncnd_entries': {
          sawMysql = true;
          const entryDate = normalizeDateKey(asStr(row.entry_date));
          const amount = asNum(row.amount);
          if (!entryDate || amount <= 0) break;
          flyNcndRaw.push({
            entryDate,
            awbNumber: asStr(row.awb_number).trim(),
            memberName: asStr(row.member_name).trim(),
            amount,
            notes: normalizeNewlines(asStr(row.notes)).trim(),
          });
          break;
        }

        case 'above_10k':
          sawFlybook = true;
          result.above10k.push(row);
          result.totalRows++;
          break;

        case 'abou10k_entries':
        case 'above10k_entries': {
          sawMysql = true;
          const date = normalizeDateKey(asStr(row.entry_date ?? row.date));
          const memberName = asStr(row.member_name).trim();
          const pvNo = asStr(row.pv_no).trim();
          const customerName = asStr(row.customer_name).trim();
          const amount = asNum(row.amount);
          if (!date || !memberName || !pvNo || !customerName || amount <= 0) break;
          result.above10k.push({
            id: `a10k_${asStr(row.id, `${result.above10k.length + 1}`)}`,
            date,
            member_name: memberName,
            pv_no: pvNo,
            customer_name: customerName,
            amount,
            note: normalizeNewlines(asStr(row.notes ?? row.note)).trim(),
          });
          result.totalRows++;
          break;
        }

        case 'settings':
          sawFlybook = true;
          result.settings = row;
          result.totalRows++;
          break;

        default:
          result.ignoredTables[table] = (result.ignoredTables[table] || 0) + 1;
          break;
      }
    }
  }

  // Finalize merged MySQL daily denominations
  for (const [date, entry] of mysqlDenomByDate.entries()) {
    const totalAmount = calcDenomTotal(entry.counts);
    result.denominations.push({
      date,
      ...entry.counts,
      total_amount: totalAmount,
      note: entry.notes.join(' | ').slice(0, FIELD_LIMITS.DENOM_NOTE_MAX),
    });
    result.totalRows++;
  }

  // Match MySQL flyncnd_entries to restored Fly NCND bills (only matched bills satisfy Firestore exists() rule)
  result.rawFlyNcndEntries = flyNcndRaw.length;
  if (flyNcndRaw.length > 0 && result.bills.length > 0) {
    interface NcndBillRef {
      id: string;
      date: string;
      memberLower: string;
      amount: number;
      reference: string;
      note: string;
      received: number;
      lastDate: string;
      notes: string[];
    }
    const ncndBills: NcndBillRef[] = result.bills
      .filter((b) =>
        isFlyNcndBill({
          title: asStr(b.title),
          category: asStr(b.category),
        })
      )
      .map((b) => ({
        id: asStr(b.id),
        date: asStr(b.date),
        memberLower: asStr(b.member_name).trim().toLowerCase().replace(/\s+/g, ' '),
        amount: asNum(b.amount),
        reference: asStr(b.reference).trim(),
        note: asStr(b.note).trim(),
        received: 0,
        lastDate: asStr(b.date),
        notes: [],
      }));

    const matchedIds = new Set<string>();
    for (const entry of flyNcndRaw) {
      const awb = entry.awbNumber;
      const memberLower = entry.memberName.toLowerCase().replace(/\s+/g, ' ');

      // Prefer AWB match (with amount/member tie-breaker)
      let target: NcndBillRef | undefined;
      if (awb) {
        const awbMatches = ncndBills.filter(
          (b) => b.reference === awb || b.note.includes(awb)
        );
        if (awbMatches.length > 0) {
          target =
            awbMatches.find(
              (b) =>
                b.received < b.amount - 0.01 &&
                Math.abs(b.amount - entry.amount) < 0.01
            ) ||
            awbMatches.find((b) => b.received < b.amount - 0.01 && b.memberLower === memberLower) ||
            awbMatches.find((b) => b.received < b.amount - 0.01) ||
            awbMatches[0];
        }
      }

      // Fallback: exact member + amount match on an unsettled NCND bill on/before entry date
      if (!target && memberLower) {
        target = ncndBills.find(
          (b) =>
            b.received < b.amount - 0.01 &&
            b.memberLower === memberLower &&
            Math.abs(b.amount - entry.amount) < 0.01 &&
            b.date <= entry.entryDate
        );
      }

      if (target) {
        target.received = Math.round((target.received + entry.amount) * 100) / 100;
        if (entry.entryDate > target.lastDate) target.lastDate = entry.entryDate;
        const noteTag = [awb ? `AWB ${awb}` : '', entry.notes].filter(Boolean).join(' - ');
        if (noteTag && !target.notes.includes(noteTag)) target.notes.push(noteTag);
        matchedIds.add(target.id);
      }
    }

    for (const b of ncndBills) {
      if (!matchedIds.has(b.id) || b.received <= 0) continue;
      const status = b.received >= b.amount - 0.01 ? 'received' : 'partial';
      result.ncndSettlements.push({
        bill_id: b.id,
        bill_amount: b.amount,
        cash_received: b.received,
        received_date: b.lastDate,
        status,
        note: b.notes.join(' | ').slice(0, FIELD_LIMITS.NCND_NOTE_MAX),
      });
      result.totalRows++;
    }
  }

  result.sourceFormat =
    sawMysql && sawFlybook ? 'mixed' : sawMysql ? 'mysql' : 'flybook';

  return result;
}

interface WriteOp {
  collectionName: string;
  id: string;
  createData: Record<string, unknown>;
  updateData: Record<string, unknown>;
  mirrorStore: 'bills' | 'coins' | 'members' | 'notes' | 'denominations' | 'dayStates' | 'ncndSettlements' | 'above10k';
  mirrorData: { id: string } & Record<string, unknown>;
}

function dedupeOpsById(ops: WriteOp[]): WriteOp[] {
  const map = new Map<string, WriteOp>();
  for (const op of ops) {
    map.set(op.id, op);
  }
  return Array.from(map.values());
}

export type RestoreProgressCallback = (done: number, total: number, label: string) => void;

async function commitOpsInBatches(
  ops: WriteOp[],
  dualDb: boolean,
  label: string,
  progressState: { done: number; total: number },
  onProgress?: RestoreProgressCallback
): Promise<number> {
  const uniqueOps = dedupeOpsById(ops);
  let restored = 0;
  const CHUNK = 200;
  for (let i = 0; i < uniqueOps.length; i += CHUNK) {
    const slice = uniqueOps.slice(i, i + CHUNK);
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
    progressState.done += slice.length;
    onProgress?.(progressState.done, progressState.total, label);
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
  dualDb: boolean,
  onProgress?: RestoreProgressCallback
): Promise<number> {
  let totalRestored = 0;

  // Build ops upfront so we have accurate progress total and deduplication
  const billOps: WriteOp[] = [];
  const validBillIds = new Set<string>();
  parsed.bills.forEach((row, idx) => {
    const date = normalizeDateKey(asStr(row.date));
    const time = normalizeTimeHM(asStr(row.time, '00:00'));
    const title = clampStr(asStr(row.title), FIELD_LIMITS.TITLE_MAX);
    const amount = clampPositiveAmount(asNum(row.amount));
    if (!isValidDateKey(date) || !isValidTimeHM(time) || !title || amount <= 0) return;

    const id = sanitizeId(asStr(row.id), 'sql_bill', idx);
    validBillIds.add(id);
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

  const memberOps: WriteOp[] = [];
  parsed.members.forEach((row) => {
    const name = clampStr(asStr(row.name), FIELD_LIMITS.MEMBER_NAME_MAX).replace(/\s+/g, ' ');
    if (!name) return;
    const id = memberIdFromName(name);
    if (!id || !SAFE_ID_RE.test(id)) return;
    const updateData = {
      name,
      phone: clampStr(asStr(row.phone), FIELD_LIMITS.MEMBER_PHONE_MAX),
      note: clampStr(asStr(row.note ?? row.notes), FIELD_LIMITS.COIN_NOTE_MAX),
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

  const coinOps: WriteOp[] = [];
  parsed.coins.forEach((row, idx) => {
    const date = normalizeDateKey(asStr(row.date));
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

  const noteOps: WriteOp[] = [];
  parsed.notes.forEach((row, idx) => {
    const date = normalizeDateKey(asStr(row.date));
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

  const denomOps: WriteOp[] = [];
  parsed.denominations.forEach((row) => {
    const date = normalizeDateKey(asStr(row.date));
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

  const dayOps: WriteOp[] = [];
  parsed.dayStates.forEach((row) => {
    const date = normalizeDateKey(asStr(row.date));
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

  const candidateNcndOps: WriteOp[] = [];
  parsed.ncndSettlements.forEach((row) => {
    const billId = asStr(row.bill_id).trim();
    const receivedDate = normalizeDateKey(asStr(row.received_date));
    if (!billId || !SAFE_ID_RE.test(billId) || !isValidDateKey(receivedDate)) return;
    const billAmount = clampNonNegNumber(asNum(row.bill_amount));
    const cashReceived = clampNonNegNumber(asNum(row.cash_received));
    const status = cashReceived <= 0 ? 'pending' : cashReceived >= billAmount - 0.01 ? 'received' : 'partial';
    const updateData = {
      billAmount,
      cashReceived,
      receivedDate,
      status,
      note: clampStr(asStr(row.note), FIELD_LIMITS.NCND_NOTE_MAX),
    };
    candidateNcndOps.push({
      collectionName: 'wsNcndSettlements',
      id: billId,
      createData: { ownerId: uid, billId, ...updateData },
      updateData,
      mirrorStore: 'ncndSettlements',
      mirrorData: { id: billId, ownerId: uid, billId, ...updateData },
    });
  });

  const above10kOps: WriteOp[] = [];
  parsed.above10k.forEach((row, idx) => {
    const date = normalizeDateKey(asStr(row.date ?? row.entry_date));
    const memberName = clampStr(asStr(row.member_name), FIELD_LIMITS.MEMBER_NAME_MAX).replace(/\s+/g, ' ');
    const pvNo = clampStr(asStr(row.pv_no), FIELD_LIMITS.PV_NO_MAX);
    const customerName = clampStr(asStr(row.customer_name), FIELD_LIMITS.CUSTOMER_NAME_MAX);
    const amount = clampPositiveAmount(asNum(row.amount));
    if (!isValidDateKey(date) || !memberName || !pvNo || !customerName || amount <= 0) return;

    const id = sanitizeId(asStr(row.id), 'sql_a10k', idx);
    const updateData = {
      date,
      memberName,
      pvNo,
      customerName,
      amount,
      note: clampStr(asStr(row.note ?? row.notes), FIELD_LIMITS.BILL_NOTE_MAX),
    };
    above10kOps.push({
      collectionName: 'wsAbove10k',
      id,
      createData: { ownerId: uid, ...updateData },
      updateData,
      mirrorStore: 'above10k',
      mirrorData: { id, ownerId: uid, ...updateData },
    });
  });

  const uniqueBillOps = dedupeOpsById(billOps);
  const uniqueMemberOps = dedupeOpsById(memberOps);
  const uniqueCoinOps = dedupeOpsById(coinOps);
  const uniqueNoteOps = dedupeOpsById(noteOps);
  const uniqueDenomOps = dedupeOpsById(denomOps);
  const uniqueDayOps = dedupeOpsById(dayOps);
  const uniqueNcndOps = dedupeOpsById(candidateNcndOps);
  const uniqueAbove10kOps = dedupeOpsById(above10kOps);

  const progressState = {
    done: 0,
    total:
      uniqueBillOps.length +
      uniqueMemberOps.length +
      uniqueCoinOps.length +
      uniqueNoteOps.length +
      uniqueDenomOps.length +
      uniqueDayOps.length +
      uniqueNcndOps.length +
      uniqueAbove10kOps.length +
      (isAdmin && parsed.settings ? 1 : 0),
  };

  onProgress?.(0, progressState.total, 'Starting restore...');

  // 1. Bills FIRST so ncnd_settlements existence check succeeds in firestore.rules
  totalRestored += await commitOpsInBatches(uniqueBillOps, dualDb, 'bills', progressState, onProgress);

  // 2. Members
  totalRestored += await commitOpsInBatches(uniqueMemberOps, dualDb, 'members', progressState, onProgress);

  // 3. Coins
  totalRestored += await commitOpsInBatches(uniqueCoinOps, dualDb, 'coins', progressState, onProgress);

  // 4. Notes & Tasks
  totalRestored += await commitOpsInBatches(uniqueNoteOps, dualDb, 'notes', progressState, onProgress);

  // 5. Denominations
  totalRestored += await commitOpsInBatches(uniqueDenomOps, dualDb, 'denominations', progressState, onProgress);

  // 6. Day States
  totalRestored += await commitOpsInBatches(uniqueDayOps, dualDb, 'day statuses', progressState, onProgress);

  // 7. Fly NCND Settlements (verify bill exists if it wasn't part of this restore batch)
  const verifiedNcndOps: WriteOp[] = [];
  const needCheck: WriteOp[] = [];
  for (const op of uniqueNcndOps) {
    if (validBillIds.has(op.id)) {
      verifiedNcndOps.push(op);
    } else {
      needCheck.push(op);
    }
  }
  if (needCheck.length > 0) {
    const checks = await Promise.all(needCheck.map((op) => getDoc(doc(db, 'wsBills', op.id))));
    needCheck.forEach((op, idx) => {
      if (checks[idx].exists()) verifiedNcndOps.push(op);
      else progressState.done++;
    });
  }
  totalRestored += await commitOpsInBatches(
    verifiedNcndOps,
    dualDb,
    'Fly NCND settlements',
    progressState,
    onProgress
  );

  // 8. Above 10k Payments
  totalRestored += await commitOpsInBatches(
    uniqueAbove10kOps,
    dualDb,
    'Above 10k payments',
    progressState,
    onProgress
  );

  // 9. Settings (admin only)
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
    progressState.done++;
    onProgress?.(progressState.done, progressState.total, 'settings');
  }

  return totalRestored;
}
