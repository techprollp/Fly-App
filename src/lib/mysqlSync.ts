import { auth } from './firebase';
import type {
  Above10kEntry,
  BillEntry,
  CoinEntry,
  CurrencyCode,
  DayStateEntry,
  DenominationEntry,
  MemberEntry,
  NcndSettlementEntry,
  NoteTaskEntry,
} from '../types/flybook';
import type { ParsedSqlDump } from './sqlBackup';

export interface MysqlConnectionConfig {
  enabled: boolean;
  autoSync: boolean;
  host: string;
  port: number;
  dbName: string;
  user: string;
  pass: string;
  ssl: boolean;
}

export const MYSQL_CONFIG_STORAGE_KEY = 'flybook_mysql_config';

export const DEFAULT_MYSQL_CONFIG: MysqlConnectionConfig = {
  enabled: true,
  autoSync: false,
  host: 'localhost',
  port: 3306,
  dbName: 'flybook_db',
  user: 'root',
  pass: '',
  ssl: false,
};

// Keep password in memory only — never persist plaintext DB passwords to localStorage or Firestore
export function loadMysqlConfigMeta(): MysqlConnectionConfig {
  try {
    const raw = localStorage.getItem(MYSQL_CONFIG_STORAGE_KEY);
    if (!raw) return DEFAULT_MYSQL_CONFIG;
    const parsed = JSON.parse(raw) as Partial<MysqlConnectionConfig>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      autoSync: typeof parsed.autoSync === 'boolean' ? parsed.autoSync : false,
      host: typeof parsed.host === 'string' && parsed.host.trim() ? parsed.host : 'localhost',
      port: Number.isInteger(Number(parsed.port)) && Number(parsed.port) > 0 ? Number(parsed.port) : 3306,
      dbName: typeof parsed.dbName === 'string' && parsed.dbName.trim() ? parsed.dbName : 'flybook_db',
      user: typeof parsed.user === 'string' ? parsed.user : 'root',
      pass: '',
      ssl: Boolean(parsed.ssl),
    };
  } catch {
    return DEFAULT_MYSQL_CONFIG;
  }
}

export function saveMysqlConfigMeta(cfg: MysqlConnectionConfig): void {
  try {
    // Strip password before persisting locally
    const { pass: _pass, ...safeMeta } = cfg;
    localStorage.setItem(MYSQL_CONFIG_STORAGE_KEY, JSON.stringify(safeMeta));
  } catch {
    // ignore storage errors
  }
}

export interface MysqlSyncPayload {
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

export interface MysqlStatusResponse {
  ok: boolean;
  serverEnvConfigured: boolean;
  apiAvailable?: boolean;
  error?: string;
  defaultHost: string;
  defaultDatabase: string;
  defaultUser: string;
  defaultPort: number;
}

export interface MysqlTestResponse {
  ok: boolean;
  error?: string;
  serverVersion?: string;
  database?: string;
  host?: string;
  tableCounts?: Record<string, number>;
}

export interface MysqlPushResponse {
  ok: boolean;
  error?: string;
  database?: string;
  totalSynced?: number;
  syncedAt?: string;
  syncedCounts?: Record<string, number>;
}

export interface MysqlPullResponse {
  ok: boolean;
  error?: string;
  database?: string;
  totalRows?: number;
  tables?: {
    settings: Record<string, string | number | boolean | null> | null;
    bills: Record<string, string | number | boolean | null>[];
    coins: Record<string, string | number | boolean | null>[];
    members: Record<string, string | number | boolean | null>[];
    notes: Record<string, string | number | boolean | null>[];
    denominations: Record<string, string | number | boolean | null>[];
    dayStates: Record<string, string | number | boolean | null>[];
    ncndSettlements: Record<string, string | number | boolean | null>[];
    above10k: Record<string, string | number | boolean | null>[];
  };
}

async function getAuthHeaders(): Promise<HeadersInit> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in first.');
  const token = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

function toApiConfig(cfg: MysqlConnectionConfig) {
  return {
    host: cfg.host.trim(),
    port: cfg.port || 3306,
    database: cfg.dbName.trim(),
    user: cfg.user.trim(),
    password: cfg.pass,
    ssl: cfg.ssl,
  };
}

async function parseMysqlResponse<T extends { ok: boolean; error?: string }>(
  res: Response,
  fallbackMessage: string
): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  const text = await res.text().catch(() => '');

  if (!text || !text.trim()) {
    if (res.status === 404 || res.status === 405) {
      return {
        ok: false,
        error:
          'MySQL sync API is not available on this host. Run the app with the Express server (npm run dev or npm start) to connect to MySQL.',
      } as T;
    }
    if (res.status >= 500) {
      return {
        ok: false,
        error: `MySQL sync server returned an empty response (HTTP ${res.status}). Make sure the backend server is running and try again.`,
      } as T;
    }
    return {
      ok: false,
      error: `${fallbackMessage} (empty response from server, HTTP ${res.status}).`,
    } as T;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    const looksHtml =
      contentType.includes('text/html') || /^\s*<!doctype|^\s*<html/i.test(text);
    return {
      ok: false,
      error: looksHtml
        ? `MySQL sync API is not running on this URL (received HTML instead of JSON, HTTP ${res.status}). Use the server-backed app URL or run the app locally with npm run dev.`
        : `${fallbackMessage} (invalid JSON response from server, HTTP ${res.status}).`,
    } as T;
  }

  if (!parsed || typeof parsed !== 'object') {
    return {
      ok: false,
      error: `${fallbackMessage} (unexpected response format, HTTP ${res.status}).`,
    } as T;
  }

  const obj = parsed as T;
  if (!res.ok && obj.ok !== false) {
    return {
      ...obj,
      ok: false,
      error: obj.error || `${fallbackMessage} (HTTP ${res.status}).`,
    };
  }
  return obj;
}

export async function fetchMysqlStatus(): Promise<MysqlStatusResponse> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/mysql/status', { headers });
    const parsed = await parseMysqlResponse<MysqlStatusResponse>(
      res,
      'SQL sync server is not ready'
    );
    if (!parsed.ok) {
      return {
        ok: false,
        serverEnvConfigured: false,
        apiAvailable: false,
        error: parsed.error,
        defaultHost: 'localhost',
        defaultDatabase: 'flybook_db',
        defaultUser: 'root',
        defaultPort: 3306,
      };
    }
    return { ...parsed, apiAvailable: true };
  } catch (err) {
    return {
      ok: false,
      serverEnvConfigured: false,
      apiAvailable: false,
      error: err instanceof Error ? err.message : 'Unable to reach SQL sync server.',
      defaultHost: 'localhost',
      defaultDatabase: 'flybook_db',
      defaultUser: 'root',
      defaultPort: 3306,
    };
  }
}

export async function testMysqlConnection(cfg: MysqlConnectionConfig): Promise<MysqlTestResponse> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/mysql/test', {
      method: 'POST',
      headers,
      body: JSON.stringify({ config: toApiConfig(cfg) }),
    });
    return await parseMysqlResponse<MysqlTestResponse>(res, 'Unable to test MySQL connection');
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Network error reaching MySQL sync server.',
    };
  }
}

export async function pushDataToMysql(
  cfg: MysqlConnectionConfig,
  data: MysqlSyncPayload
): Promise<MysqlPushResponse> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/mysql/push', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        config: toApiConfig(cfg),
        data: {
          currency: data.currency,
          dualDbEnabled: data.dualDbEnabled,
          bills: data.bills.map((b) => ({
            id: b.id,
            date: b.date,
            time: b.time,
            type: b.type,
            title: b.title,
            memberName: b.memberName ?? '',
            category: b.category,
            amount: b.amount,
            reference: b.reference,
            note: b.note,
            checked: Boolean(b.checked),
          })),
          coins: data.coins.map((c) => ({
            id: c.id,
            date: c.date,
            memberName: c.memberName,
            branch: c.branch ?? '',
            todayCount: c.todayCount ?? c.coins,
            oldCount: c.oldCount ?? 0,
            coins: c.coins,
            valuePerCoin: c.valuePerCoin,
            totalAmount: c.totalAmount,
            note: c.note,
          })),
          members: data.members.map((m) => ({
            id: m.id,
            name: m.name,
            nameLower: m.nameLower,
            phone: m.phone,
            note: m.note,
          })),
          notes: data.notes.map((n) => ({
            id: n.id,
            date: n.date,
            title: n.title,
            content: n.content,
            isTask: n.isTask,
            completed: n.completed,
            priority: n.priority,
          })),
          denominations: data.denominations.map((d) => ({
            date: d.date,
            counts: d.counts,
            totalAmount: d.totalAmount,
            note: d.note,
          })),
          dayStates: data.dayStates.map((ds) => ({
            date: ds.date,
            status: ds.status,
            note: ds.note,
            updatedBy: ds.updatedBy,
          })),
          ncndSettlements: data.ncndSettlements.map((s) => ({
            billId: s.billId,
            billAmount: s.billAmount,
            cashReceived: s.cashReceived,
            receivedDate: s.receivedDate,
            status: s.status,
            note: s.note,
          })),
          above10k: data.above10k.map((a) => ({
            id: a.id,
            date: a.date,
            memberName: a.memberName,
            pvNo: a.pvNo,
            customerName: a.customerName,
            amount: a.amount,
            note: a.note,
          })),
        },
      }),
    });
    return await parseMysqlResponse<MysqlPushResponse>(res, 'Sync to MySQL failed');
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Network error reaching MySQL sync server.',
    };
  }
}

export async function pullDataFromMysql(cfg: MysqlConnectionConfig): Promise<MysqlPullResponse> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/mysql/pull', {
      method: 'POST',
      headers,
      body: JSON.stringify({ config: toApiConfig(cfg) }),
    });
    return await parseMysqlResponse<MysqlPullResponse>(res, 'Pull from MySQL failed');
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Network error reaching MySQL sync server.',
    };
  }
}

export function mysqlPullToParsedSql(resp: MysqlPullResponse): ParsedSqlDump | null {
  if (!resp.ok || !resp.tables) return null;
  const t = resp.tables;
  return {
    bills: t.bills || [],
    coins: t.coins || [],
    members: t.members || [],
    notes: t.notes || [],
    denominations: t.denominations || [],
    dayStates: t.dayStates || [],
    ncndSettlements: t.ncndSettlements || [],
    above10k: t.above10k || [],
    settings: t.settings || null,
    totalRows: resp.totalRows || 0,
    sourceFormat: 'mysql',
    skippedDeleted: 0,
    rawFlyNcndEntries: 0,
    ignoredTables: {},
  };
}
