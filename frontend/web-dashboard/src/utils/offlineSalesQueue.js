const DB_NAME = 'autonomix_pos_offline_db';
const DB_VERSION = 1;
const STORE_NAME = 'offline_sales_queue';

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'idempotencyKey' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

export function generateIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `pos-${crypto.randomUUID()}`;
  }
  return `pos-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function enqueueOfflineSale(salePayload, meta = {}) {
  const idempotencyKey = salePayload.idempotency_key || generateIdempotencyKey();
  const record = {
    idempotencyKey,
    userId: meta?.userId ?? null,
    branchId: meta?.branchId ?? salePayload?.branch_id ?? null,
    payload: { ...salePayload, idempotency_key: idempotencyKey },
    meta,
    queuedAt: new Date().toISOString(),
    attempts: 0,
    lastError: null,
  };
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  return record;
}

const matchesScope = (row, scope) => {
  if (!scope) return true;
  if (scope.userId != null && row.userId != null && String(row.userId) !== String(scope.userId)) {
    return false;
  }
  if (scope.branchId != null && row.branchId != null && String(row.branchId) !== String(scope.branchId)) {
    return false;
  }
  return true;
};

export async function listOfflineSales(scope = null) {
  try {
    const db = await openDb();
    const rows = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rows
      .filter((r) => matchesScope(r, scope))
      .sort((a, b) => String(a.queuedAt).localeCompare(String(b.queuedAt)));
  } catch {
    return [];
  }
}

export async function removeOfflineSale(idempotencyKey) {
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(idempotencyKey);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function syncOfflineSales(submitFn, scope = null) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { synced: 0, failed: 0, remaining: (await listOfflineSales(scope)).length };
  }
  const items = await listOfflineSales(scope);
  let synced = 0;
  let failed = 0;
  for (const item of items) {
    try {
      await submitFn(item.payload, item.idempotencyKey);
      await removeOfflineSale(item.idempotencyKey);
      synced += 1;
    } catch (err) {
      failed += 1;
      try {
        const db = await openDb();
        await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          tx.objectStore(STORE_NAME).put({
            ...item,
            attempts: Number(item.attempts || 0) + 1,
            lastError: err?.message || 'Sync failed',
          });
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
        db.close();
      } catch {
        // Ignore IndexedDB update error on retry metadata
      }
    }
  }
  const remaining = (await listOfflineSales(scope)).length;
  return { synced, failed, remaining };
}
