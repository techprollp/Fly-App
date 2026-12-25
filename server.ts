import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const ROOT_DIR = process.cwd();
const DATA_DIR = path.resolve(ROOT_DIR, 'data');
const DB_FILE = path.resolve(DATA_DIR, 'flybook-db.json');

// Session signing key from env, or cryptographically random in-memory fallback
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

// Optional env-configured admin password (always overrides claimed hash when non-empty)
const ENV_ADMIN_PASSWORD = (process.env.ADMIN_PASSWORD || '').trim();

const VALID_CURRENCIES = new Set(['AED', 'USD', 'EUR', 'GBP', 'SAR', 'INR']);
const VALID_PRIORITIES = new Set(['low', 'medium', 'high']);
const DATE_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const TIME_RE = /^[0-9]{2}:[0-9]{2}$/;
const USERNAME_RE = /^[a-zA-Z0-9._-]{3,32}$/;
const ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

const DENOM_VALUES: Record<string, number> = {
  d1000: 1000,
  d500: 500,
  d200: 200,
  d100: 100,
  d50: 50,
  d20: 20,
  d10: 10,
  d5: 5,
  d1: 1,
  d050: 0.5,
  d025: 0.25,
};

interface StoredUser {
  id: string;
  username: string;
  displayName: string;
  role: 'admin' | 'user';
  active: boolean;
  passwordHash: string; // salt:scryptHex
  createdAt: string;
  updatedAt: string;
}

interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  role: 'admin' | 'user';
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

interface DatabaseShape {
  settings: {
    currency: string;
    dualDbEnabled: boolean;
    updatedAt: string;
  };
  users: StoredUser[];
  bills: Array<Record<string, unknown>>;
  coins: Array<Record<string, unknown>>;
  notes: Array<Record<string, unknown>>;
  denominations: Array<Record<string, unknown>>;
  dayStates: Array<Record<string, unknown>>;
  ncndSettlements: Array<Record<string, unknown>>;
  members: Array<Record<string, unknown>>;
}

interface AuthedRequest extends Request {
  user?: PublicUser;
}

// ---------- Password Hashing (scrypt + timingSafeEqual) ----------
function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const keyBuf = Buffer.from(keyHex, 'hex');
    if (derived.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derived, keyBuf);
  } catch {
    return false;
  }
}

function verifyEnvAdminPassword(input: string): boolean {
  if (!ENV_ADMIN_PASSWORD) return false;
  const a = crypto.createHash('sha256').update(input).digest();
  const b = crypto.createHash('sha256').update(ENV_ADMIN_PASSWORD).digest();
  return crypto.timingSafeEqual(a, b);
}

// ---------- Signed Bearer Session Tokens (HMAC-SHA256) ----------
function base64UrlEncode(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(str: string): Buffer {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  return Buffer.from(str.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}

function signToken(user: PublicUser): string {
  const payload = {
    sub: user.id,
    username: user.username,
    role: user.role,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const payloadB64 = base64UrlEncode(Buffer.from(JSON.stringify(payload), 'utf8'));
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payloadB64).digest();
  return `${payloadB64}.${base64UrlEncode(sig)}`;
}

function verifyToken(token: string): { sub: string; username: string; role: string; exp: number } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;
  try {
    const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payloadB64).digest();
    const provided = base64UrlDecode(sigB64);
    if (expected.length !== provided.length || !crypto.timingSafeEqual(expected, provided)) {
      return null;
    }
    const decoded = JSON.parse(base64UrlDecode(payloadB64).toString('utf8'));
    if (!decoded || typeof decoded.sub !== 'string' || typeof decoded.exp !== 'number') return null;
    if (decoded.exp < Date.now()) return null;
    return decoded;
  } catch {
    return null;
  }
}

// ---------- Safe File Persistence ----------
function defaultDb(): DatabaseShape {
  return {
    settings: {
      currency: 'AED',
      dualDbEnabled: true,
      updatedAt: new Date().toISOString(),
    },
    users: [],
    bills: [],
    coins: [],
    notes: [],
    denominations: [],
    dayStates: [],
    ncndSettlements: [],
    members: [],
  };
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadDb(): DatabaseShape {
  ensureDataDir();
  if (!fs.existsSync(DB_FILE)) {
    return defaultDb();
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DatabaseShape>;
    return {
      settings: parsed.settings ?? defaultDb().settings,
      users: Array.isArray(parsed.users) ? parsed.users : [],
      bills: Array.isArray(parsed.bills) ? parsed.bills : [],
      coins: Array.isArray(parsed.coins) ? parsed.coins : [],
      notes: Array.isArray(parsed.notes) ? parsed.notes : [],
      denominations: Array.isArray(parsed.denominations) ? parsed.denominations : [],
      dayStates: Array.isArray(parsed.dayStates) ? parsed.dayStates : [],
      ncndSettlements: Array.isArray(parsed.ncndSettlements) ? parsed.ncndSettlements : [],
      members: Array.isArray(parsed.members) ? parsed.members : [],
    };
  } catch {
    return defaultDb();
  }
}

let dbState: DatabaseShape = loadDb();

function saveDb(): void {
  ensureDataDir();
  const tmpPath = path.resolve(DATA_DIR, `flybook-db.${crypto.randomBytes(4).toString('hex')}.tmp`);
  if (!tmpPath.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid storage path');
  }
  fs.writeFileSync(tmpPath, JSON.stringify(dbState, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_FILE);
}

// ---------- Helpers ----------
function toPublicUser(u: StoredUser): PublicUser {
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    role: u.role,
    active: u.active,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  };
}

function hasAdminUser(): boolean {
  return dbState.users.some((u) => u.role === 'admin');
}

function sanitizeStr(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function memberIdFromName(rawName: string): string {
  const normalized = rawName.trim().toLowerCase().replace(/\s+/g, ' ');
  let h1 = 5381;
  let h2 = 52711;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 = ((h1 << 5) + h1) ^ ch;
    h2 = ((h2 << 5) + h2) ^ ch;
  }
  const slug = normalized.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48);
  const hash = `${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`;
  return `m_${slug ? `${slug}_` : ''}${hash}`.slice(0, 120);
}

function clampPos(val: unknown, max = 100000000): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(Math.round(n * 100) / 100, max);
}

function clampNonNeg(val: unknown, max = 100000000): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(Math.round(n * 100) / 100, max);
}

function upsertAutoMember(rawName: string): void {
  const cleanName = sanitizeStr(rawName, 100).replace(/\s+/g, ' ');
  if (!cleanName) return;
  const id = memberIdFromName(cleanName);
  if (dbState.members.some((m) => m.id === id)) return;
  const now = new Date().toISOString();
  dbState.members.push({
    id,
    ownerId: 'workspace',
    name: cleanName,
    nameLower: cleanName.toLowerCase(),
    phone: '',
    note: '',
    createdAt: now,
    updatedAt: now,
  });
}

// ---------- Simple Login Rate Limiter ----------
const loginAttempts = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || entry.resetAt < now) {
    loginAttempts.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  entry.count += 1;
  return entry.count <= 20;
}

// ---------- Real-Time SSE Clients ----------
const sseClients = new Set<Response>();
function broadcastSync(collection: string): void {
  const msg = `data: ${JSON.stringify({ type: 'sync', collection, at: new Date().toISOString() })}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(msg);
    } catch {
      sseClients.delete(res);
    }
  }
}

// ---------- Express App ----------
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

// Minimal security headers (no X-Frame-Options so AI Studio preview iframe works)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Auth Middleware
function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = header.slice(7).trim();
  const claims = verifyToken(token);
  if (!claims) {
    res.status(401).json({ error: 'Session expired or invalid.' });
    return;
  }

  // Env-based admin virtual session
  if (claims.sub === 'env_admin' && ENV_ADMIN_PASSWORD) {
    req.user = {
      id: 'env_admin',
      username: 'admin',
      displayName: 'Administrator',
      role: 'admin',
      active: true,
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date().toISOString(),
    };
    next();
    return;
  }

  const found = dbState.users.find((u) => u.id === claims.sub);
  if (!found || !found.active) {
    res.status(401).json({ error: 'Account is disabled or no longer exists.' });
    return;
  }
  req.user = toPublicUser(found);
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Admin access required.' });
    return;
  }
  next();
}

// ---------- Auth Routes ----------
app.get('/api/auth/status', (_req, res) => {
  const needsSetup = !ENV_ADMIN_PASSWORD && !hasAdminUser();
  res.json({
    needsSetup,
    envAdminActive: Boolean(ENV_ADMIN_PASSWORD),
  });
});

app.post('/api/auth/setup-admin', (req, res) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(ip)) {
    res.status(429).json({ error: 'Too many attempts. Please wait a minute.' });
    return;
  }
  if (ENV_ADMIN_PASSWORD || hasAdminUser()) {
    res.status(409).json({ error: 'Admin account is already configured.' });
    return;
  }
  const username = sanitizeStr(req.body?.username || 'admin', 32).toLowerCase();
  const displayName = sanitizeStr(req.body?.displayName || 'Administrator', 100) || 'Administrator';
  const password = String(req.body?.password ?? '');
  if (!USERNAME_RE.test(username)) {
    res.status(400).json({ error: 'Username must be 3–32 characters (letters, numbers, dot, underscore, hyphen).' });
    return;
  }
  if (password.length < 6 || password.length > 128) {
    res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
    return;
  }
  const now = new Date().toISOString();
  const adminUser: StoredUser = {
    id: `u_${crypto.randomBytes(8).toString('hex')}`,
    username,
    displayName,
    role: 'admin',
    active: true,
    passwordHash: hashPassword(password),
    createdAt: now,
    updatedAt: now,
  };
  dbState.users.push(adminUser);
  saveDb();
  const pub = toPublicUser(adminUser);
  res.status(201).json({ token: signToken(pub), user: pub });
});

app.post('/api/auth/login', (req, res) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(ip)) {
    res.status(429).json({ error: 'Too many login attempts. Please wait a minute.' });
    return;
  }
  const username = sanitizeStr(req.body?.username, 32).toLowerCase();
  const password = String(req.body?.password ?? '');
  if (!username || !password) {
    res.status(400).json({ error: 'Enter both username and password.' });
    return;
  }

  // Configured ADMIN_PASSWORD env var always takes precedence for "admin"
  if (username === 'admin' && ENV_ADMIN_PASSWORD) {
    if (verifyEnvAdminPassword(password)) {
      const storedAdmin = dbState.users.find((u) => u.username === 'admin');
      const pub: PublicUser = storedAdmin
        ? { ...toPublicUser(storedAdmin), role: 'admin', active: true }
        : {
            id: 'env_admin',
            username: 'admin',
            displayName: 'Administrator',
            role: 'admin',
            active: true,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
      res.json({ token: signToken(pub), user: pub });
      return;
    }
    res.status(401).json({ error: 'Invalid username or password.' });
    return;
  }

  const user = dbState.users.find((u) => u.username === username);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    res.status(401).json({ error: 'Invalid username or password.' });
    return;
  }
  if (!user.active) {
    res.status(403).json({ error: 'This account has been disabled by an administrator.' });
    return;
  }
  const pub = toPublicUser(user);
  res.json({ token: signToken(pub), user: pub });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: req.user });
});

// ---------- Real-Time Sync Stream (Bearer-authenticated SSE) ----------
app.get('/api/events', requireAuth, (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(`data: ${JSON.stringify({ type: 'connected', at: new Date().toISOString() })}\n\n`);
  sseClients.add(res);

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(heartbeat);
      sseClients.delete(res);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    sseClients.delete(res);
  });
});

// ---------- Admin User Management Routes ----------
app.get('/api/admin/users', requireAuth, requireAdmin, (_req, res) => {
  res.json({ users: dbState.users.map(toPublicUser) });
});

app.post('/api/admin/users', requireAuth, requireAdmin, (req, res) => {
  const username = sanitizeStr(req.body?.username, 32).toLowerCase();
  const displayName = sanitizeStr(req.body?.displayName, 100);
  const password = String(req.body?.password ?? '');
  const role: 'admin' | 'user' = req.body?.role === 'admin' ? 'admin' : 'user';

  if (!USERNAME_RE.test(username)) {
    res.status(400).json({ error: 'Username must be 3–32 characters (letters, numbers, ., _, -).' });
    return;
  }
  if (!displayName) {
    res.status(400).json({ error: 'Display name is required.' });
    return;
  }
  if (password.length < 6 || password.length > 128) {
    res.status(400).json({ error: 'Password must be at least 6 characters.' });
    return;
  }
  if (dbState.users.some((u) => u.username === username)) {
    res.status(409).json({ error: `Username "${username}" already exists.` });
    return;
  }
  const now = new Date().toISOString();
  const newUser: StoredUser = {
    id: `u_${crypto.randomBytes(8).toString('hex')}`,
    username,
    displayName,
    role,
    active: true,
    passwordHash: hashPassword(password),
    createdAt: now,
    updatedAt: now,
  };
  dbState.users.push(newUser);
  saveDb();
  broadcastSync('users');
  res.status(201).json({ user: toPublicUser(newUser) });
});

app.patch('/api/admin/users/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const id = req.params.id;
  if (!ID_RE.test(id)) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }
  const user = dbState.users.find((u) => u.id === id);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (typeof req.body?.displayName === 'string' && req.body.displayName.trim()) {
    user.displayName = sanitizeStr(req.body.displayName, 100);
  }
  if (req.body?.role === 'admin' || req.body?.role === 'user') {
    if (user.role === 'admin' && req.body.role === 'user') {
      const otherAdmins = dbState.users.filter((u) => u.id !== user.id && u.role === 'admin' && u.active);
      if (otherAdmins.length === 0 && !ENV_ADMIN_PASSWORD) {
        res.status(400).json({ error: 'Cannot demote the last active admin.' });
        return;
      }
    }
    user.role = req.body.role;
  }
  if (typeof req.body?.active === 'boolean') {
    if (!req.body.active && req.user?.id === user.id) {
      res.status(400).json({ error: 'You cannot disable your own active session account.' });
      return;
    }
    if (!req.body.active && user.role === 'admin') {
      const otherAdmins = dbState.users.filter((u) => u.id !== user.id && u.role === 'admin' && u.active);
      if (otherAdmins.length === 0 && !ENV_ADMIN_PASSWORD) {
        res.status(400).json({ error: 'Cannot disable the last active admin.' });
        return;
      }
    }
    user.active = req.body.active;
  }
  if (typeof req.body?.password === 'string' && req.body.password.length > 0) {
    if (req.body.password.length < 6 || req.body.password.length > 128) {
      res.status(400).json({ error: 'New password must be 6–128 characters.' });
      return;
    }
    user.passwordHash = hashPassword(req.body.password);
  }
  user.updatedAt = new Date().toISOString();
  saveDb();
  broadcastSync('users');
  res.json({ user: toPublicUser(user) });
});

app.delete('/api/admin/users/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const id = req.params.id;
  if (!ID_RE.test(id)) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }
  const idx = dbState.users.findIndex((u) => u.id === id);
  if (idx === -1) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const target = dbState.users[idx];
  if (req.user?.id === target.id) {
    res.status(400).json({ error: 'You cannot delete your own account.' });
    return;
  }
  if (target.role === 'admin') {
    const otherAdmins = dbState.users.filter((u) => u.id !== target.id && u.role === 'admin' && u.active);
    if (otherAdmins.length === 0 && !ENV_ADMIN_PASSWORD) {
      res.status(400).json({ error: 'Cannot delete the last active admin.' });
      return;
    }
  }
  dbState.users.splice(idx, 1);
  saveDb();
  broadcastSync('users');
  res.json({ deleted: true });
});

// ---------- Bootstrap & Settings ----------
app.get('/api/bootstrap', requireAuth, (_req, res) => {
  res.json({
    settings: dbState.settings,
    bills: dbState.bills,
    coins: dbState.coins,
    notes: dbState.notes,
    denominations: dbState.denominations,
    dayStates: dbState.dayStates,
    ncndSettlements: dbState.ncndSettlements,
    members: dbState.members,
  });
});

app.patch('/api/settings', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  if (typeof req.body?.displayName === 'string' && req.body.displayName.trim()) {
    const stored = dbState.users.find((u) => u.id === user.id);
    if (stored) {
      stored.displayName = sanitizeStr(req.body.displayName, 100);
      stored.updatedAt = new Date().toISOString();
    }
  }
  if (user.role === 'admin') {
    if (typeof req.body?.currency === 'string' && VALID_CURRENCIES.has(req.body.currency)) {
      dbState.settings.currency = req.body.currency;
    }
    if (typeof req.body?.dualDbEnabled === 'boolean') {
      dbState.settings.dualDbEnabled = req.body.dualDbEnabled;
    }
    dbState.settings.updatedAt = new Date().toISOString();
  }
  saveDb();
  broadcastSync('settings');
  const refreshed = dbState.users.find((u) => u.id === user.id);
  res.json({ settings: dbState.settings, user: refreshed ? toPublicUser(refreshed) : user });
});

// ---------- Bills ----------
app.post('/api/bills', requireAuth, (req: AuthedRequest, res) => {
  const date = sanitizeStr(req.body?.date, 10);
  const time = sanitizeStr(req.body?.time, 5);
  const type = req.body?.type === 'credit' ? 'credit' : 'debit';
  const title = sanitizeStr(req.body?.title, 160);
  const amount = clampPos(req.body?.amount);
  if (!DATE_RE.test(date) || !TIME_RE.test(time) || !title || amount <= 0) {
    res.status(400).json({ error: 'Valid date, time, title, and positive amount are required.' });
    return;
  }
  const now = new Date().toISOString();
  const entry = {
    id: `b_${crypto.randomBytes(6).toString('hex')}`,
    ownerId: req.user!.id,
    date,
    time,
    type,
    title,
    category: sanitizeStr(req.body?.category, 60),
    amount,
    reference: sanitizeStr(req.body?.reference, 80),
    note: sanitizeStr(req.body?.note, 500),
    createdAt: now,
    updatedAt: now,
  };
  dbState.bills.push(entry);
  saveDb();
  broadcastSync('bills');
  res.status(201).json(entry);
});

app.put('/api/bills/:id', requireAuth, (req, res) => {
  const item = dbState.bills.find((b) => b.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Bill not found.' });
    return;
  }
  const date = sanitizeStr(req.body?.date, 10);
  const time = sanitizeStr(req.body?.time, 5);
  const title = sanitizeStr(req.body?.title, 160);
  const amount = clampPos(req.body?.amount);
  if (!DATE_RE.test(date) || !TIME_RE.test(time) || !title || amount <= 0) {
    res.status(400).json({ error: 'Valid date, time, title, and positive amount are required.' });
    return;
  }
  item.date = date;
  item.time = time;
  item.type = req.body?.type === 'credit' ? 'credit' : 'debit';
  item.title = title;
  item.category = sanitizeStr(req.body?.category, 60);
  item.amount = amount;
  item.reference = sanitizeStr(req.body?.reference, 80);
  item.note = sanitizeStr(req.body?.note, 500);
  item.updatedAt = new Date().toISOString();
  saveDb();
  broadcastSync('bills');
  res.json(item);
});

app.delete('/api/bills/:id', requireAuth, (req, res) => {
  const idx = dbState.bills.findIndex((b) => b.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Bill not found.' });
    return;
  }
  dbState.bills.splice(idx, 1);
  saveDb();
  broadcastSync('bills');
  res.json({ deleted: true });
});

// ---------- Coins (Auto-save unique member name) ----------
app.post('/api/coins', requireAuth, (req: AuthedRequest, res) => {
  const date = sanitizeStr(req.body?.date, 10);
  const memberName = sanitizeStr(req.body?.memberName, 100).replace(/\s+/g, ' ');
  if (!DATE_RE.test(date) || !memberName) {
    res.status(400).json({ error: 'Valid date and member name are required.' });
    return;
  }
  const coins = clampNonNeg(req.body?.coins, 10000000);
  const valuePerCoin = clampNonNeg(req.body?.valuePerCoin, 100000);
  const totalAmount = Math.round(coins * valuePerCoin * 100) / 100;
  const now = new Date().toISOString();
  const entry = {
    id: `c_${crypto.randomBytes(6).toString('hex')}`,
    ownerId: req.user!.id,
    date,
    memberName,
    coins,
    valuePerCoin,
    totalAmount,
    note: sanitizeStr(req.body?.note, 300),
    createdAt: now,
    updatedAt: now,
  };
  dbState.coins.push(entry);
  upsertAutoMember(memberName);
  saveDb();
  broadcastSync('coins');
  res.status(201).json(entry);
});

app.put('/api/coins/:id', requireAuth, (req, res) => {
  const item = dbState.coins.find((c) => c.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Coin entry not found.' });
    return;
  }
  const date = sanitizeStr(req.body?.date, 10);
  const memberName = sanitizeStr(req.body?.memberName, 100).replace(/\s+/g, ' ');
  if (!DATE_RE.test(date) || !memberName) {
    res.status(400).json({ error: 'Valid date and member name are required.' });
    return;
  }
  const coins = clampNonNeg(req.body?.coins, 10000000);
  const valuePerCoin = clampNonNeg(req.body?.valuePerCoin, 100000);
  item.date = date;
  item.memberName = memberName;
  item.coins = coins;
  item.valuePerCoin = valuePerCoin;
  item.totalAmount = Math.round(coins * valuePerCoin * 100) / 100;
  item.note = sanitizeStr(req.body?.note, 300);
  item.updatedAt = new Date().toISOString();
  upsertAutoMember(memberName);
  saveDb();
  broadcastSync('coins');
  res.json(item);
});

app.delete('/api/coins/:id', requireAuth, (req, res) => {
  const idx = dbState.coins.findIndex((c) => c.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Coin entry not found.' });
    return;
  }
  dbState.coins.splice(idx, 1);
  saveDb();
  broadcastSync('coins');
  res.json({ deleted: true });
});

// ---------- Notes & Tasks ----------
app.post('/api/notes', requireAuth, (req: AuthedRequest, res) => {
  const date = sanitizeStr(req.body?.date, 10);
  const title = sanitizeStr(req.body?.title, 160);
  if (!DATE_RE.test(date) || !title) {
    res.status(400).json({ error: 'Valid date and title are required.' });
    return;
  }
  const priority = VALID_PRIORITIES.has(req.body?.priority) ? req.body.priority : 'medium';
  const now = new Date().toISOString();
  const entry = {
    id: `n_${crypto.randomBytes(6).toString('hex')}`,
    ownerId: req.user!.id,
    date,
    title,
    content: sanitizeStr(req.body?.content, 2000),
    isTask: Boolean(req.body?.isTask),
    completed: Boolean(req.body?.completed),
    priority,
    createdAt: now,
    updatedAt: now,
  };
  dbState.notes.push(entry);
  saveDb();
  broadcastSync('notes');
  res.status(201).json(entry);
});

app.put('/api/notes/:id', requireAuth, (req, res) => {
  const item = dbState.notes.find((n) => n.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Note or task not found.' });
    return;
  }
  const date = sanitizeStr(req.body?.date, 10);
  const title = sanitizeStr(req.body?.title, 160);
  if (!DATE_RE.test(date) || !title) {
    res.status(400).json({ error: 'Valid date and title are required.' });
    return;
  }
  item.date = date;
  item.title = title;
  item.content = sanitizeStr(req.body?.content, 2000);
  item.isTask = Boolean(req.body?.isTask);
  item.completed = Boolean(req.body?.completed);
  item.priority = VALID_PRIORITIES.has(req.body?.priority) ? req.body.priority : 'medium';
  item.updatedAt = new Date().toISOString();
  saveDb();
  broadcastSync('notes');
  res.json(item);
});

app.patch('/api/notes/:id/toggle', requireAuth, (req, res) => {
  const item = dbState.notes.find((n) => n.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  item.completed = Boolean(req.body?.completed);
  item.updatedAt = new Date().toISOString();
  saveDb();
  broadcastSync('notes');
  res.json(item);
});

app.delete('/api/notes/:id', requireAuth, (req, res) => {
  const idx = dbState.notes.findIndex((n) => n.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Note or task not found.' });
    return;
  }
  dbState.notes.splice(idx, 1);
  saveDb();
  broadcastSync('notes');
  res.json({ deleted: true });
});

// ---------- Cash Denomination ----------
app.put('/api/denominations/:dateKey', requireAuth, (req: AuthedRequest, res) => {
  const dateKey = req.params.dateKey;
  if (!DATE_RE.test(dateKey)) {
    res.status(400).json({ error: 'Invalid date key.' });
    return;
  }
  const rawCounts = req.body?.counts ?? {};
  const counts: Record<string, number> = {};
  let total = 0;
  for (const [k, unit] of Object.entries(DENOM_VALUES)) {
    const n = Math.max(0, Math.min(Math.floor(Number(rawCounts[k]) || 0), 1000000));
    counts[k] = n;
    total += n * unit;
  }
  total = Math.round(total * 100) / 100;
  const now = new Date().toISOString();
  const existing = dbState.denominations.find((d) => d.date === dateKey);
  if (existing) {
    existing.counts = counts;
    existing.totalAmount = total;
    existing.note = sanitizeStr(req.body?.note, 400);
    existing.updatedAt = now;
    saveDb();
    broadcastSync('denominations');
    res.json(existing);
  } else {
    const entry = {
      id: dateKey,
      ownerId: req.user!.id,
      date: dateKey,
      counts,
      totalAmount: total,
      note: sanitizeStr(req.body?.note, 400),
      createdAt: now,
      updatedAt: now,
    };
    dbState.denominations.push(entry);
    saveDb();
    broadcastSync('denominations');
    res.json(entry);
  }
});

// ---------- Day Open / Close ----------
app.put('/api/day-states/:dateKey', requireAuth, (req: AuthedRequest, res) => {
  const dateKey = req.params.dateKey;
  if (!DATE_RE.test(dateKey)) {
    res.status(400).json({ error: 'Invalid date key.' });
    return;
  }
  const status = req.body?.status === 'closed' ? 'closed' : 'open';
  const note = sanitizeStr(req.body?.note, 300);
  const updatedBy = sanitizeStr(req.body?.updatedBy || req.user!.displayName, 100);
  const now = new Date().toISOString();
  const existing = dbState.dayStates.find((d) => d.date === dateKey);
  if (existing) {
    existing.status = status;
    existing.note = note;
    existing.updatedBy = updatedBy;
    existing.updatedAt = now;
    saveDb();
    broadcastSync('dayStates');
    res.json(existing);
  } else {
    const entry = {
      id: dateKey,
      ownerId: req.user!.id,
      date: dateKey,
      status,
      note,
      updatedBy,
      createdAt: now,
      updatedAt: now,
    };
    dbState.dayStates.push(entry);
    saveDb();
    broadcastSync('dayStates');
    res.json(entry);
  }
});

// ---------- Fly NCND Settlements ----------
app.put('/api/ncnd-settlements/:billId', requireAuth, (req: AuthedRequest, res) => {
  const billId = req.params.billId;
  if (!ID_RE.test(billId)) {
    res.status(400).json({ error: 'Invalid bill ID.' });
    return;
  }
  const billAmount = clampNonNeg(req.body?.billAmount);
  const cashReceived = clampNonNeg(req.body?.cashReceived);
  const receivedDate = sanitizeStr(req.body?.receivedDate, 10);
  if (!DATE_RE.test(receivedDate)) {
    res.status(400).json({ error: 'Invalid payment date.' });
    return;
  }
  const status = cashReceived <= 0 ? 'pending' : cashReceived >= billAmount ? 'received' : 'partial';
  const now = new Date().toISOString();
  const existing = dbState.ncndSettlements.find((s) => s.billId === billId);
  if (existing) {
    existing.billAmount = billAmount;
    existing.cashReceived = cashReceived;
    existing.receivedDate = receivedDate;
    existing.status = status;
    existing.note = sanitizeStr(req.body?.note, 300);
    existing.updatedAt = now;
    saveDb();
    broadcastSync('ncndSettlements');
    res.json(existing);
  } else {
    const entry = {
      id: billId,
      ownerId: req.user!.id,
      billId,
      billAmount,
      cashReceived,
      receivedDate,
      status,
      note: sanitizeStr(req.body?.note, 300),
      createdAt: now,
      updatedAt: now,
    };
    dbState.ncndSettlements.push(entry);
    saveDb();
    broadcastSync('ncndSettlements');
    res.json(entry);
  }
});

// ---------- Unique Members ----------
app.post('/api/members', requireAuth, (req: AuthedRequest, res) => {
  const name = sanitizeStr(req.body?.name, 100).replace(/\s+/g, ' ');
  if (!name) {
    res.status(400).json({ error: 'Member name is required.' });
    return;
  }
  const id = memberIdFromName(name);
  const existing = dbState.members.find((m) => m.id === id);
  if (existing) {
    res.status(200).json({ id, created: false, duplicate: true, member: existing });
    return;
  }
  const now = new Date().toISOString();
  const entry = {
    id,
    ownerId: req.user!.id,
    name,
    nameLower: name.toLowerCase(),
    phone: sanitizeStr(req.body?.phone, 40),
    note: sanitizeStr(req.body?.note, 300),
    createdAt: now,
    updatedAt: now,
  };
  dbState.members.push(entry);
  saveDb();
  broadcastSync('members');
  res.status(201).json({ id, created: true, duplicate: false, member: entry });
});

app.put('/api/members/:id', requireAuth, (req, res) => {
  const member = dbState.members.find((m) => m.id === req.params.id);
  if (!member) {
    res.status(404).json({ error: 'Member not found.' });
    return;
  }
  const name = sanitizeStr(req.body?.name, 100).replace(/\s+/g, ' ');
  if (!name) {
    res.status(400).json({ error: 'Member name is required.' });
    return;
  }
  const nameLower = name.toLowerCase();
  const conflict = dbState.members.find((m) => m.id !== member.id && String(m.nameLower ?? '').toLowerCase() === nameLower);
  if (conflict) {
    res.status(409).json({ error: `Member "${name}" already exists.` });
    return;
  }
  member.name = name;
  member.nameLower = nameLower;
  member.phone = sanitizeStr(req.body?.phone, 40);
  member.note = sanitizeStr(req.body?.note, 300);
  member.updatedAt = new Date().toISOString();
  saveDb();
  broadcastSync('members');
  res.json(member);
});

app.delete('/api/members/:id', requireAuth, (req, res) => {
  const idx = dbState.members.findIndex((m) => m.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Member not found.' });
    return;
  }
  dbState.members.splice(idx, 1);
  saveDb();
  broadcastSync('members');
  res.json({ deleted: true });
});

// Unknown API routes return clean JSON 404
app.all('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// ---------- Frontend Serving ----------
async function start() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FlyBook server running on http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start FlyBook server:', err);
  process.exit(1);
});
