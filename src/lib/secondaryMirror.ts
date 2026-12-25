/**
 * Secondary Backup Mirror (IndexedDB)
 * Mirrors every CREATE / UPDATE / DELETE write from the primary cloud database (Firestore)
 * to a secondary local database, following the FlyBook dual-database architecture.
 * Reads always come from the primary Firestore database; mirror errors never block primary writes.
 */

const DB_NAME = 'flybook_secondary_mirror';
const DB_VERSION = 1;
const STORE_NAME = 'records';

export interface MirrorRecord {
  key: string; // `${collection}:${id}`
  collection: string;
  id: string;
  data: Record<string, unknown>;
  mirroredAt: string;
  operation: 'create' | 'update';
}

export interface MirrorStats {
  active: boolean;
  count: number;
  lastMirroredAt: string | null;
  lastError: string | null;
}

let lastMirroredAt: string | null = null;
let lastError: string | null = null;

function openMirrorDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable in this environment'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'key' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open mirror DB'));
  });
}

function sanitizeForMirror(data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v && typeof v === 'object' && 'toDate' in v && typeof (v as { toDate: () => Date }).toDate === 'function') {
      out[k] = (v as { toDate: () => Date }).toDate().toISOString();
    } else if (v && typeof v === 'object' && '_methodName' in v) {
      out[k] = new Date().toISOString();
    } else {
      out[k] = v;
    }
  }
  return out;
}

export async function mirrorPut(
  enabled: boolean,
  collection: string,
  id: string,
  data: Record<string, unknown>,
  operation: 'create' | 'update'
): Promise<void> {
  if (!enabled) return;
  try {
    const db = await openMirrorDB();
    const record: MirrorRecord = {
      key: `${collection}:${id}`,
      collection,
      id,
      data: sanitizeForMirror(data),
      mirroredAt: new Date().toISOString(),
      operation,
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    lastMirroredAt = record.mirroredAt;
    lastError = null;
    db.close();
  } catch (err) {
    lastError = err instanceof Error ? err.message : 'Mirror write failed';
    console.warn('Secondary mirror write skipped:', lastError);
  }
}

export async function mirrorDelete(
  enabled: boolean,
  collection: string,
  id: string
): Promise<void> {
  if (!enabled) return;
  try {
    const db = await openMirrorDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(`${collection}:${id}`);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    lastMirroredAt = new Date().toISOString();
    lastError = null;
    db.close();
  } catch (err) {
    lastError = err instanceof Error ? err.message : 'Mirror delete failed';
    console.warn('Secondary mirror delete skipped:', lastError);
  }
}

export async function mirrorBulkReplace(
  collection: string,
  items: Array<{ id: string } & Record<string, unknown>>
): Promise<number> {
  try {
    const db = await openMirrorDB();
    const now = new Date().toISOString();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const item of items) {
        const record: MirrorRecord = {
          key: `${collection}:${item.id}`,
          collection,
          id: item.id,
          data: sanitizeForMirror(item),
          mirroredAt: now,
          operation: 'update',
        };
        store.put(record);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    lastMirroredAt = now;
    lastError = null;
    db.close();
    return items.length;
  } catch (err) {
    lastError = err instanceof Error ? err.message : 'Mirror bulk sync failed';
    console.warn('Secondary mirror bulk sync skipped:', lastError);
    return 0;
  }
}

export async function getMirrorStats(): Promise<MirrorStats> {
  try {
    const db = await openMirrorDB();
    const count = await new Promise<number>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).count();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return { active: true, count, lastMirroredAt, lastError };
  } catch (err) {
    return {
      active: false,
      count: 0,
      lastMirroredAt,
      lastError: err instanceof Error ? err.message : 'Mirror unavailable',
    };
  }
}

export async function exportMirrorJson(): Promise<string> {
  const db = await openMirrorDB();
  const records = await new Promise<MirrorRecord[]>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve(req.result as MirrorRecord[]);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return JSON.stringify(
    {
      app: 'FlyBook',
      exportedAt: new Date().toISOString(),
      source: 'secondary_indexeddb_mirror',
      recordCount: records.length,
      records,
    },
    null,
    2
  );
}

export async function clearMirror(): Promise<void> {
  const db = await openMirrorDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  lastMirroredAt = null;
  db.close();
}
