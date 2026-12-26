import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mysql from 'mysql2/promise';
import type { Connection, RowDataPacket } from 'mysql2/promise';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Load Firebase projectId (non-secret identifier) from firebase-applet-config.json
let FIREBASE_PROJECT_ID = '';
try {
  const cfgRaw = fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf8');
  const cfg = JSON.parse(cfgRaw) as { projectId?: string };
  FIREBASE_PROJECT_ID = typeof cfg.projectId === 'string' ? cfg.projectId : '';
} catch {
  FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || '';
}

// ---------- Firebase ID Token Verification (no private key needed) ----------
const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let certCache: { certs: Record<string, string>; expiresAt: number } | null = null;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (certCache && certCache.expiresAt > now) return certCache.certs;

  const res = await fetch(GOOGLE_CERTS_URL);
  if (!res.ok) throw new Error('Unable to fetch token signing certificates.');
  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const ttlMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600_000;
  certCache = { certs, expiresAt: now + Math.min(ttlMs, 6 * 3600_000) };
  return certs;
}

function base64UrlToBuffer(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

interface VerifiedUser {
  uid: string;
  email?: string;
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedUser> {
  if (!FIREBASE_PROJECT_ID) {
    throw new Error('Firebase project configuration missing on server.');
  }
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Malformed auth token.');

  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(base64UrlToBuffer(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Invalid token algorithm.');
  }

  const certs = await getGooglePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    // Force refresh once in case keys rotated
    certCache = null;
    const fresh = await getGooglePublicCerts();
    if (!fresh[header.kid]) throw new Error('Unknown token signing key.');
    return verifyWithCert(headerB64, payloadB64, sigB64, fresh[header.kid]);
  }
  return verifyWithCert(headerB64, payloadB64, sigB64, certPem);
}

function verifyWithCert(
  headerB64: string,
  payloadB64: string,
  sigB64: string,
  certPem: string
): VerifiedUser {
  const signedData = `${headerB64}.${payloadB64}`;
  const sigBuf = base64UrlToBuffer(sigB64);
  const valid = crypto.verify('RSA-SHA256', Buffer.from(signedData), certPem, sigBuf);
  if (!valid) throw new Error('Invalid token signature.');

  const payload = JSON.parse(base64UrlToBuffer(payloadB64).toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
  };
  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIss = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
  if (payload.aud !== FIREBASE_PROJECT_ID) throw new Error('Token audience mismatch.');
  if (payload.iss !== expectedIss) throw new Error('Token issuer mismatch.');
  if (!payload.sub || payload.sub.length > 128) throw new Error('Invalid token subject.');
  if (!payload.exp || payload.exp <= nowSec) throw new Error('Token expired.');

  return { uid: payload.sub, email: payload.email };
}

interface AuthedRequest extends Request {
  user?: VerifiedUser;
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ ok: false, error: 'Authentication required. Please sign in.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  try {
    req.user = await verifyFirebaseIdToken(token);
    next();
  } catch {
    res.status(401).json({ ok: false, error: 'Session expired or invalid. Please sign in again.' });
  }
}

// ---------- MySQL Config Validation ----------
interface MysqlConfigInput {
  host?: unknown;
  port?: unknown;
  database?: unknown;
  user?: unknown;
  password?: unknown;
  ssl?: unknown;
}

interface ResolvedMysqlConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  ssl: boolean;
}

const DB_NAME_RE = /^[a-zA-Z0-9_$-]{1,64}$/;
const HOST_RE = /^[a-zA-Z0-9._:\-\[\]]{1,253}$/;

function isBlockedMetadataHost(host: string): boolean {
  const h = host.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'metadata.google.internal' || h === 'metadata') return true;
  if (h.startsWith('169.254.')) return true;
  return false;
}

function hasServerEnvMysql(): boolean {
  return Boolean(
    process.env.MYSQL_HOST &&
      process.env.MYSQL_DATABASE &&
      process.env.MYSQL_USER !== undefined
  );
}

function resolveMysqlConfig(raw?: MysqlConfigInput): ResolvedMysqlConfig {
  const hostRaw =
    typeof raw?.host === 'string' && raw.host.trim()
      ? raw.host.trim()
      : (process.env.MYSQL_HOST || '').trim();
  const dbRaw =
    typeof raw?.database === 'string' && raw.database.trim()
      ? raw.database.trim()
      : (process.env.MYSQL_DATABASE || '').trim();
  const userRaw =
    typeof raw?.user === 'string' && raw.user.trim()
      ? raw.user.trim()
      : (process.env.MYSQL_USER || '').trim();
  const hasClientPass = typeof raw?.password === 'string' && raw.password.length > 0;
  const passRaw = hasClientPass
    ? (raw?.password as string)
    : typeof process.env.MYSQL_PASSWORD === 'string'
      ? process.env.MYSQL_PASSWORD
      : '';
  const portNum = Number(raw?.port ?? process.env.MYSQL_PORT ?? 3306);
  const port = Number.isInteger(portNum) && portNum >= 1 && portNum <= 65535 ? portNum : 3306;
  const ssl = Boolean(raw?.ssl);

  if (!hostRaw || !HOST_RE.test(hostRaw)) {
    throw new Error('Enter a valid MySQL host (e.g. db.example.com or localhost).');
  }
  if (isBlockedMetadataHost(hostRaw)) {
    throw new Error('This host address is not allowed.');
  }
  if (!dbRaw || !DB_NAME_RE.test(dbRaw)) {
    throw new Error('Enter a valid database name (letters, numbers, underscores).');
  }
  if (!userRaw || userRaw.length > 100) {
    throw new Error('Enter a valid MySQL username.');
  }
  if (passRaw.length > 256) {
    throw new Error('Password exceeds maximum allowed length.');
  }

  return { host: hostRaw, port, database: dbRaw, user: userRaw, password: passRaw, ssl };
}

function friendlyMysqlError(err: unknown, host: string): string {
  const e = err as { code?: string; message?: string };
  const code = e?.code || '';
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  if (code === 'ECONNREFUSED' || code === 'ENOTFOUND' || code === 'ETIMEDOUT') {
    if (isLocal) {
      return `Cannot reach MySQL at ${host}. This app is running on a cloud server, so it cannot access a local computer's localhost MySQL directly. Enter a reachable remote MySQL host/IP, or run this app locally beside your MySQL server.`;
    }
    return `Unable to connect to MySQL at ${host} (${code}). Check host, port, and firewall rules.`;
  }
  if (code === 'ER_ACCESS_DENIED_ERROR') {
    return 'MySQL access denied. Check DB_USER and DB_PASS (and confirm remote access is enabled).';
  }
  if (code === 'ER_BAD_DB_ERROR') {
    return 'Database does not exist on that MySQL server. Create the database first or check DB_NAME.';
  }
  return e?.message ? `MySQL error: ${e.message}` : 'Unable to communicate with MySQL database.';
}

async function openMysqlConnection(cfg: ResolvedMysqlConfig): Promise<Connection> {
  return mysql.createConnection({
    host: cfg.host,
    port: cfg.port,
    database: cfg.database,
    user: cfg.user,
    password: cfg.password,
    connectTimeout: 6000,
    ...(cfg.ssl ? { ssl: { rejectUnauthorized: true } } : {}),
  });
}

async function ensureFlybookSchema(conn: Connection): Promise<void> {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS settings (
      id VARCHAR(64) PRIMARY KEY,
      currency VARCHAR(10) NOT NULL DEFAULT 'AED',
      dual_db_enabled TINYINT(1) NOT NULL DEFAULT 1,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS bills (
      id VARCHAR(128) PRIMARY KEY,
      date VARCHAR(10) NOT NULL,
      time VARCHAR(5) NOT NULL DEFAULT '00:00',
      type VARCHAR(16) NOT NULL DEFAULT 'debit',
      title VARCHAR(160) NOT NULL,
      member_name VARCHAR(100) NOT NULL DEFAULT '',
      category VARCHAR(60) NOT NULL DEFAULT '',
      amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      reference VARCHAR(80) NOT NULL DEFAULT '',
      note VARCHAR(500) NOT NULL DEFAULT '',
      checked TINYINT(1) NOT NULL DEFAULT 0,
      INDEX idx_bills_date (date)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS coins (
      id VARCHAR(128) PRIMARY KEY,
      date VARCHAR(10) NOT NULL,
      member_name VARCHAR(100) NOT NULL,
      branch VARCHAR(60) NOT NULL DEFAULT '',
      today_count DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      old_count DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      coins DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      value_per_coin DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      total_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      note VARCHAR(300) NOT NULL DEFAULT '',
      INDEX idx_coins_date (date)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS members (
      id VARCHAR(128) PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      name_lower VARCHAR(100) NOT NULL,
      phone VARCHAR(40) NOT NULL DEFAULT '',
      note VARCHAR(300) NOT NULL DEFAULT ''
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS notes (
      id VARCHAR(128) PRIMARY KEY,
      date VARCHAR(10) NOT NULL,
      title VARCHAR(160) NOT NULL,
      content TEXT,
      is_task TINYINT(1) NOT NULL DEFAULT 0,
      completed TINYINT(1) NOT NULL DEFAULT 0,
      priority VARCHAR(16) NOT NULL DEFAULT 'medium',
      INDEX idx_notes_date (date)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS denominations (
      date VARCHAR(10) PRIMARY KEY,
      d1000 INT NOT NULL DEFAULT 0,
      d500 INT NOT NULL DEFAULT 0,
      d200 INT NOT NULL DEFAULT 0,
      d100 INT NOT NULL DEFAULT 0,
      d50 INT NOT NULL DEFAULT 0,
      d20 INT NOT NULL DEFAULT 0,
      d10 INT NOT NULL DEFAULT 0,
      d5 INT NOT NULL DEFAULT 0,
      d1 INT NOT NULL DEFAULT 0,
      d050 INT NOT NULL DEFAULT 0,
      d025 INT NOT NULL DEFAULT 0,
      total_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      note VARCHAR(400) NOT NULL DEFAULT ''
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS day_states (
      date VARCHAR(10) PRIMARY KEY,
      status VARCHAR(16) NOT NULL DEFAULT 'open',
      note VARCHAR(300) NOT NULL DEFAULT '',
      updated_by VARCHAR(100) NOT NULL DEFAULT ''
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS ncnd_settlements (
      bill_id VARCHAR(128) PRIMARY KEY,
      bill_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      cash_received DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      received_date VARCHAR(10) NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'pending',
      note VARCHAR(300) NOT NULL DEFAULT ''
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS above_10k (
      id VARCHAR(128) PRIMARY KEY,
      date VARCHAR(10) NOT NULL,
      member_name VARCHAR(100) NOT NULL,
      pv_no VARCHAR(80) NOT NULL,
      customer_name VARCHAR(160) NOT NULL,
      amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      note VARCHAR(500) NOT NULL DEFAULT '',
      INDEX idx_above10k_date (date)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
}

function s(v: unknown, max: number): string {
  return String(v ?? '').trim().slice(0, max);
}
function n(v: unknown, min = 0): number {
  const num = Number(v);
  if (!Number.isFinite(num) || num < min) return min;
  return Math.round(num * 100) / 100;
}
function i(v: unknown): number {
  const num = Math.floor(Number(v));
  return Number.isFinite(num) && num >= 0 ? num : 0;
}

const app = express();
app.use(express.json({ limit: '15mb' }));

app.get('/api/mysql/status', requireAuth, (_req: Request, res: Response) => {
  res.json({
    ok: true,
    serverEnvConfigured: hasServerEnvMysql(),
    defaultHost: process.env.MYSQL_HOST || 'localhost',
    defaultDatabase: process.env.MYSQL_DATABASE || 'flybook_db',
    defaultUser: process.env.MYSQL_USER || 'root',
    defaultPort: Number(process.env.MYSQL_PORT || 3306),
  });
});

app.post('/api/mysql/test', requireAuth, async (req: Request, res: Response) => {
  let hostForError = 'localhost';
  let conn: Connection | null = null;
  try {
    const cfg = resolveMysqlConfig(req.body?.config);
    hostForError = cfg.host;
    conn = await openMysqlConnection(cfg);
    await ensureFlybookSchema(conn);

    const [verRows] = await conn.query<RowDataPacket[]>('SELECT VERSION() AS version');
    const version = String(verRows[0]?.version ?? 'MySQL');

    const tableNames = [
      'bills',
      'coins',
      'members',
      'notes',
      'denominations',
      'day_states',
      'ncnd_settlements',
      'above_10k',
    ];
    const counts: Record<string, number> = {};
    for (const tbl of tableNames) {
      const [rows] = await conn.query<RowDataPacket[]>(`SELECT COUNT(*) AS cnt FROM \`${tbl}\``);
      counts[tbl] = Number(rows[0]?.cnt ?? 0);
    }

    res.json({
      ok: true,
      serverVersion: version,
      database: cfg.database,
      host: cfg.host,
      tableCounts: counts,
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: friendlyMysqlError(err, hostForError) });
  } finally {
    if (conn) await conn.end().catch(() => {});
  }
});

app.post('/api/mysql/push', requireAuth, async (req: Request, res: Response) => {
  let hostForError = 'localhost';
  let conn: Connection | null = null;
  try {
    const cfg = resolveMysqlConfig(req.body?.config);
    hostForError = cfg.host;
    const data = req.body?.data as Record<string, unknown> | undefined;
    if (!data || typeof data !== 'object') {
      res.status(400).json({ ok: false, error: 'Missing FlyBook data payload.' });
      return;
    }

    conn = await openMysqlConnection(cfg);
    await ensureFlybookSchema(conn);
    await conn.beginTransaction();

    const syncedCounts = {
      bills: 0,
      coins: 0,
      members: 0,
      notes: 0,
      denominations: 0,
      dayStates: 0,
      ncndSettlements: 0,
      above10k: 0,
      settings: 0,
    };

    // Settings
    const currency = s(data.currency || 'AED', 10) || 'AED';
    const dualDbEnabled = data.dualDbEnabled ? 1 : 0;
    await conn.execute(
      `INSERT INTO settings (id, currency, dual_db_enabled) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE currency = VALUES(currency), dual_db_enabled = VALUES(dual_db_enabled)`,
      ['main', currency, dualDbEnabled]
    );
    syncedCounts.settings = 1;

    // Bills
    const bills = Array.isArray(data.bills) ? (data.bills as Record<string, unknown>[]) : [];
    for (const b of bills) {
      const id = s(b.id, 128);
      const date = s(b.date, 10);
      const title = s(b.title, 160);
      if (!id || !date || !title) continue;
      await conn.execute(
        `INSERT INTO bills (id, date, time, type, title, member_name, category, amount, reference, note, checked)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           date = VALUES(date), time = VALUES(time), type = VALUES(type), title = VALUES(title),
           member_name = VALUES(member_name), category = VALUES(category), amount = VALUES(amount),
           reference = VALUES(reference), note = VALUES(note), checked = VALUES(checked)`,
        [
          id,
          date,
          s(b.time || '00:00', 5),
          b.type === 'credit' ? 'credit' : 'debit',
          title,
          s(b.memberName, 100),
          s(b.category, 60),
          n(b.amount),
          s(b.reference, 80),
          s(b.note, 500),
          b.checked ? 1 : 0,
        ]
      );
      syncedCounts.bills++;
    }

    // Coins
    const coins = Array.isArray(data.coins) ? (data.coins as Record<string, unknown>[]) : [];
    for (const c of coins) {
      const id = s(c.id, 128);
      const date = s(c.date, 10);
      const memberName = s(c.memberName, 100);
      if (!id || !date || !memberName) continue;
      await conn.execute(
        `INSERT INTO coins (id, date, member_name, branch, today_count, old_count, coins, value_per_coin, total_amount, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           date = VALUES(date), member_name = VALUES(member_name), branch = VALUES(branch),
           today_count = VALUES(today_count), old_count = VALUES(old_count), coins = VALUES(coins),
           value_per_coin = VALUES(value_per_coin), total_amount = VALUES(total_amount), note = VALUES(note)`,
        [
          id,
          date,
          memberName,
          s(c.branch, 60),
          n(c.todayCount ?? c.coins),
          n(c.oldCount),
          n(c.coins),
          n(c.valuePerCoin),
          n(c.totalAmount),
          s(c.note, 300),
        ]
      );
      syncedCounts.coins++;
    }

    // Members
    const members = Array.isArray(data.members) ? (data.members as Record<string, unknown>[]) : [];
    for (const m of members) {
      const id = s(m.id, 128);
      const name = s(m.name, 100);
      if (!id || !name) continue;
      await conn.execute(
        `INSERT INTO members (id, name, name_lower, phone, note)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           name = VALUES(name), name_lower = VALUES(name_lower), phone = VALUES(phone), note = VALUES(note)`,
        [id, name, s(m.nameLower || name.toLowerCase(), 100), s(m.phone, 40), s(m.note, 300)]
      );
      syncedCounts.members++;
    }

    // Notes
    const notes = Array.isArray(data.notes) ? (data.notes as Record<string, unknown>[]) : [];
    for (const nt of notes) {
      const id = s(nt.id, 128);
      const date = s(nt.date, 10);
      const title = s(nt.title, 160);
      if (!id || !date || !title) continue;
      const pRaw = s(nt.priority, 16).toLowerCase();
      const priority = pRaw === 'low' || pRaw === 'high' ? pRaw : 'medium';
      await conn.execute(
        `INSERT INTO notes (id, date, title, content, is_task, completed, priority)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           date = VALUES(date), title = VALUES(title), content = VALUES(content),
           is_task = VALUES(is_task), completed = VALUES(completed), priority = VALUES(priority)`,
        [id, date, title, s(nt.content, 2000), nt.isTask ? 1 : 0, nt.completed ? 1 : 0, priority]
      );
      syncedCounts.notes++;
    }

    // Denominations
    const denoms = Array.isArray(data.denominations)
      ? (data.denominations as Record<string, unknown>[])
      : [];
    for (const d of denoms) {
      const date = s(d.date, 10);
      if (!date) continue;
      const counts = (d.counts || {}) as Record<string, unknown>;
      await conn.execute(
        `INSERT INTO denominations (date, d1000, d500, d200, d100, d50, d20, d10, d5, d1, d050, d025, total_amount, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           d1000 = VALUES(d1000), d500 = VALUES(d500), d200 = VALUES(d200), d100 = VALUES(d100),
           d50 = VALUES(d50), d20 = VALUES(d20), d10 = VALUES(d10), d5 = VALUES(d5),
           d1 = VALUES(d1), d050 = VALUES(d050), d025 = VALUES(d025),
           total_amount = VALUES(total_amount), note = VALUES(note)`,
        [
          date,
          i(counts.d1000),
          i(counts.d500),
          i(counts.d200),
          i(counts.d100),
          i(counts.d50),
          i(counts.d20),
          i(counts.d10),
          i(counts.d5),
          i(counts.d1),
          i(counts.d050),
          i(counts.d025),
          n(d.totalAmount),
          s(d.note, 400),
        ]
      );
      syncedCounts.denominations++;
    }

    // Day States
    const dayStates = Array.isArray(data.dayStates)
      ? (data.dayStates as Record<string, unknown>[])
      : [];
    for (const ds of dayStates) {
      const date = s(ds.date, 10);
      if (!date) continue;
      await conn.execute(
        `INSERT INTO day_states (date, status, note, updated_by)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           status = VALUES(status), note = VALUES(note), updated_by = VALUES(updated_by)`,
        [date, ds.status === 'closed' ? 'closed' : 'open', s(ds.note, 300), s(ds.updatedBy, 100)]
      );
      syncedCounts.dayStates++;
    }

    // NCND Settlements
    const settlements = Array.isArray(data.ncndSettlements)
      ? (data.ncndSettlements as Record<string, unknown>[])
      : [];
    for (const st of settlements) {
      const billId = s(st.billId, 128);
      const receivedDate = s(st.receivedDate, 10);
      if (!billId || !receivedDate) continue;
      const stRaw = s(st.status, 16).toLowerCase();
      const status = stRaw === 'received' || stRaw === 'partial' ? stRaw : 'pending';
      await conn.execute(
        `INSERT INTO ncnd_settlements (bill_id, bill_amount, cash_received, received_date, status, note)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           bill_amount = VALUES(bill_amount), cash_received = VALUES(cash_received),
           received_date = VALUES(received_date), status = VALUES(status), note = VALUES(note)`,
        [billId, n(st.billAmount), n(st.cashReceived), receivedDate, status, s(st.note, 300)]
      );
      syncedCounts.ncndSettlements++;
    }

    // Above 10k Payments
    const above10k = Array.isArray(data.above10k)
      ? (data.above10k as Record<string, unknown>[])
      : [];
    for (const a of above10k) {
      const id = s(a.id, 128);
      const date = s(a.date, 10);
      const memberName = s(a.memberName, 100);
      const pvNo = s(a.pvNo, 80);
      const customerName = s(a.customerName, 160);
      if (!id || !date || !memberName || !pvNo || !customerName) continue;
      await conn.execute(
        `INSERT INTO above_10k (id, date, member_name, pv_no, customer_name, amount, note)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           date = VALUES(date), member_name = VALUES(member_name), pv_no = VALUES(pv_no),
           customer_name = VALUES(customer_name), amount = VALUES(amount), note = VALUES(note)`,
        [id, date, memberName, pvNo, customerName, n(a.amount), s(a.note, 500)]
      );
      syncedCounts.above10k++;
    }

    await conn.commit();

    const totalSynced = Object.values(syncedCounts).reduce((sum, v) => sum + v, 0);
    res.json({
      ok: true,
      database: cfg.database,
      syncedCounts,
      totalSynced,
      syncedAt: new Date().toISOString(),
    });
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    res.status(400).json({ ok: false, error: friendlyMysqlError(err, hostForError) });
  } finally {
    if (conn) await conn.end().catch(() => {});
  }
});

app.post('/api/mysql/pull', requireAuth, async (req: Request, res: Response) => {
  let hostForError = 'localhost';
  let conn: Connection | null = null;
  try {
    const cfg = resolveMysqlConfig(req.body?.config);
    hostForError = cfg.host;
    conn = await openMysqlConnection(cfg);
    await ensureFlybookSchema(conn);

    const [settingsRows] = await conn.query<RowDataPacket[]>('SELECT * FROM settings WHERE id = ?', ['main']);
    const [bills] = await conn.query<RowDataPacket[]>('SELECT * FROM bills');
    const [coins] = await conn.query<RowDataPacket[]>('SELECT * FROM coins');
    const [members] = await conn.query<RowDataPacket[]>('SELECT * FROM members');
    const [notes] = await conn.query<RowDataPacket[]>('SELECT * FROM notes');
    const [denominations] = await conn.query<RowDataPacket[]>('SELECT * FROM denominations');
    const [dayStates] = await conn.query<RowDataPacket[]>('SELECT * FROM day_states');
    const [ncndSettlements] = await conn.query<RowDataPacket[]>('SELECT * FROM ncnd_settlements');
    const [above10k] = await conn.query<RowDataPacket[]>('SELECT * FROM above_10k');

    const totalRows =
      bills.length +
      coins.length +
      members.length +
      notes.length +
      denominations.length +
      dayStates.length +
      ncndSettlements.length +
      above10k.length +
      (settingsRows.length ? 1 : 0);

    res.json({
      ok: true,
      database: cfg.database,
      totalRows,
      tables: {
        settings: settingsRows[0] || null,
        bills,
        coins,
        members,
        notes,
        denominations,
        dayStates,
        ncndSettlements,
        above10k,
      },
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: friendlyMysqlError(err, hostForError) });
  } finally {
    if (conn) await conn.end().catch(() => {});
  }
});

// Ensure /api/* routes always return structured JSON (never empty body or HTML)
app.all('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ ok: false, error: 'API endpoint not found.' });
});

app.use('/api', (err: { status?: number; type?: string; message?: string }, _req: Request, res: Response, _next: NextFunction) => {
  if (err?.type === 'entity.too.large') {
    res.status(413).json({
      ok: false,
      error: 'Sync payload is too large for a single request (max 15 MB). Export an SQL file instead.',
    });
    return;
  }
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ ok: false, error: 'Invalid JSON request payload.' });
    return;
  }
  const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
  res.status(status).json({ ok: false, error: err?.message || 'Unexpected server error.' });
});

// Mount Vite dev server in development; serve built static assets in production
async function start() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });

    // Vite 8's /@vite/client still attempts a ws://...:24678 HMR connection in
    // middleware mode even when hmr/ws are false. Neutralize only the WS transport
    // while keeping updateStyle/removeStyle/createHotContext intact for CSS modules.
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const mod = await vite.transformRequest('/@vite/client');
        if (!mod?.code) {
          next();
          return;
        }
        const patched = mod.code
          .replace('transport.connect(createHMRHandler(handleMessage));', '/* hmr ws disabled */')
          .replaceAll('await wsTransport.connect(handlers);', 'return;')
          .replace('wsTransport.disconnect();', 'Promise.resolve();')
          .replace('wsTransport.send(data);', 'void 0;')
          .replace(/createConnection:\s*\(\)\s*=>\s*new WebSocket\([^)]*\)/g, 'createConnection: () => ({ addEventListener() {}, send() {}, close() {}, readyState: 3, OPEN: 1 })');
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FlyBook server listening on http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
