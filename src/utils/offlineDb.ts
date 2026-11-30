import type { Holiday, PendingPunch, TimeEntry, UserProfile, Workplace } from '../types';

const DB_NAME = 'CronoPontoOfflineDB';
const DB_VERSION = 2;

const STORE_PENDING = 'pendingPunches';
const STORE_PROFILES = 'cachedProfiles';
const STORE_WORKPLACES = 'cachedWorkplaces';
const STORE_ENTRIES = 'cachedEntries';
const STORE_HOLIDAYS = 'cachedHolidays';

type CachedProfileRecord = Omit<UserProfile, 'createdAt' | 'updatedAt'>;
type CachedWorkplaceRecord = Omit<Workplace, 'createdAt' | 'updatedAt'>;
type CachedHolidayRecord = Omit<Holiday, 'createdAt' | 'updatedAt'>;
type CachedEntryRecord = Omit<TimeEntry, 'timestamp' | 'createdAt'> & {
  timestampMs: number | null;
};

function isIndexedDbSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isIndexedDbSupported()) {
      reject(new Error('IndexedDB indisponível neste navegador.'));
      return;
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_PENDING)) {
        const store = db.createObjectStore(STORE_PENDING, { keyPath: 'localId' });
        store.createIndex('byUserId', 'userId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_PROFILES)) {
        db.createObjectStore(STORE_PROFILES, { keyPath: 'uid' });
      }
      if (!db.objectStoreNames.contains(STORE_WORKPLACES)) {
        db.createObjectStore(STORE_WORKPLACES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_ENTRIES)) {
        const store = db.createObjectStore(STORE_ENTRIES, { keyPath: 'id' });
        store.createIndex('byUserId', 'userId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_HOLIDAYS)) {
        db.createObjectStore(STORE_HOLIDAYS, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Falha ao abrir IndexedDB.'));
  });
}

function runTransaction<T>(
  storeNames: string | string[],
  mode: IDBTransactionMode,
  executor: (tx: IDBTransaction) => Promise<T> | T
): Promise<T> {
  return openOfflineDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeNames, mode);
        let resultValue: T;

        Promise.resolve(executor(tx))
          .then((res) => {
            resultValue = res;
          })
          .catch((err) => {
            try {
              tx.abort();
            } catch {
              // ignore abort error
            }
            reject(err);
          });

        tx.oncomplete = () => {
          db.close();
          resolve(resultValue);
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error('Erro na transação do IndexedDB.'));
        };
      })
  );
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Erro de leitura/escrita no IndexedDB.'));
  });
}

// --- Pending Punches Queue ---

export async function savePendingPunch(punch: PendingPunch): Promise<void> {
  if (!isIndexedDbSupported()) return;
  await runTransaction(STORE_PENDING, 'readwrite', async (tx) => {
    await reqToPromise(tx.objectStore(STORE_PENDING).put(punch));
  });
}

export async function getPendingPunches(userId?: string): Promise<PendingPunch[]> {
  if (!isIndexedDbSupported()) return [];
  try {
    return await runTransaction(STORE_PENDING, 'readonly', async (tx) => {
      const store = tx.objectStore(STORE_PENDING);
      const items = userId
        ? ((await reqToPromise(store.index('byUserId').getAll(userId))) as PendingPunch[])
        : ((await reqToPromise(store.getAll())) as PendingPunch[]);
      return items.sort((a, b) => a.queuedAtMs - b.queuedAtMs);
    });
  } catch {
    return [];
  }
}

export async function updatePendingPunchStatus(
  localId: string,
  status: PendingPunch['status'],
  errorMessage?: string
): Promise<void> {
  if (!isIndexedDbSupported()) return;
  await runTransaction(STORE_PENDING, 'readwrite', async (tx) => {
    const store = tx.objectStore(STORE_PENDING);
    const existing = (await reqToPromise(store.get(localId))) as PendingPunch | undefined;
    if (!existing) return;
    await reqToPromise(
      store.put({
        ...existing,
        status,
        errorMessage,
      })
    );
  });
}

export async function removePendingPunch(localId: string): Promise<void> {
  if (!isIndexedDbSupported()) return;
  await runTransaction(STORE_PENDING, 'readwrite', async (tx) => {
    await reqToPromise(tx.objectStore(STORE_PENDING).delete(localId));
  });
}

// --- Cached Profile ---

export async function cacheProfile(profile: UserProfile): Promise<void> {
  if (!isIndexedDbSupported()) return;
  const record: CachedProfileRecord = {
    uid: profile.uid,
    displayName: profile.displayName,
    email: profile.email,
    department: profile.department,
    roleTitle: profile.roleTitle,
    role: profile.role,
    dailyTargetMinutes: profile.dailyTargetMinutes,
    inviteId: profile.inviteId,
    scheduledEntryTime: profile.scheduledEntryTime,
    scheduledExitTime: profile.scheduledExitTime,
    workDays: profile.workDays,
  };
  try {
    await runTransaction(STORE_PROFILES, 'readwrite', async (tx) => {
      await reqToPromise(tx.objectStore(STORE_PROFILES).put(record));
    });
  } catch {
    // non-fatal cache error
  }
}

export async function getCachedProfile(uid: string): Promise<UserProfile | null> {
  if (!isIndexedDbSupported()) return null;
  try {
    return await runTransaction(STORE_PROFILES, 'readonly', async (tx) => {
      const rec = (await reqToPromise(
        tx.objectStore(STORE_PROFILES).get(uid)
      )) as CachedProfileRecord | undefined;
      return rec ? { ...rec, createdAt: null, updatedAt: null } : null;
    });
  } catch {
    return null;
  }
}

// --- Cached Workplaces ---

export async function cacheWorkplaces(workplaces: Workplace[]): Promise<void> {
  if (!isIndexedDbSupported()) return;
  try {
    await runTransaction(STORE_WORKPLACES, 'readwrite', async (tx) => {
      const store = tx.objectStore(STORE_WORKPLACES);
      await reqToPromise(store.clear());
      for (const wp of workplaces) {
        const rec: CachedWorkplaceRecord = {
          id: wp.id,
          name: wp.name,
          address: wp.address,
          latitude: wp.latitude,
          longitude: wp.longitude,
          radiusMeters: wp.radiusMeters,
          allowRemoteException: wp.allowRemoteException,
          active: wp.active,
          createdBy: wp.createdBy,
        };
        await reqToPromise(store.put(rec));
      }
    });
  } catch {
    // non-fatal cache error
  }
}

export async function getCachedWorkplaces(): Promise<Workplace[]> {
  if (!isIndexedDbSupported()) return [];
  try {
    return await runTransaction(STORE_WORKPLACES, 'readonly', async (tx) => {
      const list = (await reqToPromise(
        tx.objectStore(STORE_WORKPLACES).getAll()
      )) as CachedWorkplaceRecord[];
      return list.map((w) => ({ ...w, createdAt: null, updatedAt: null }));
    });
  } catch {
    return [];
  }
}

// --- Cached Synced Entries ---

export async function cacheEntries(entries: TimeEntry[]): Promise<void> {
  if (!isIndexedDbSupported()) return;
  try {
    await runTransaction(STORE_ENTRIES, 'readwrite', async (tx) => {
      const store = tx.objectStore(STORE_ENTRIES);
      await reqToPromise(store.clear());
      for (const e of entries) {
        const timestampMs =
          e.timestamp && typeof e.timestamp.toMillis === 'function'
            ? e.timestamp.toMillis()
            : null;
        const rec: CachedEntryRecord = {
          id: e.id,
          userId: e.userId,
          userName: e.userName,
          userEmail: e.userEmail,
          date: e.date,
          type: e.type,
          clientTimeIso: e.clientTimeIso,
          latitude: e.latitude,
          longitude: e.longitude,
          accuracyMeters: e.accuracyMeters,
          workplaceId: e.workplaceId,
          workplaceName: e.workplaceName,
          distanceMeters: e.distanceMeters,
          geoVerified: e.geoVerified,
          notes: e.notes,
          offlineRecorded: e.offlineRecorded,
          timestampMs,
        };
        await reqToPromise(store.put(rec));
      }
    });
  } catch {
    // non-fatal cache error
  }
}

export async function getCachedEntries(userId?: string): Promise<TimeEntry[]> {
  if (!isIndexedDbSupported()) return [];
  try {
    return await runTransaction(STORE_ENTRIES, 'readonly', async (tx) => {
      const store = tx.objectStore(STORE_ENTRIES);
      const list = userId
        ? ((await reqToPromise(store.index('byUserId').getAll(userId))) as CachedEntryRecord[])
        : ((await reqToPromise(store.getAll())) as CachedEntryRecord[]);
      return list.map((rec) => {
        const effectiveIso =
          !rec.offlineRecorded && rec.timestampMs
            ? new Date(rec.timestampMs).toISOString()
            : rec.clientTimeIso;
        return {
          id: rec.id,
          userId: rec.userId,
          userName: rec.userName,
          userEmail: rec.userEmail,
          date: rec.date,
          type: rec.type,
          clientTimeIso: effectiveIso,
          latitude: rec.latitude,
          longitude: rec.longitude,
          accuracyMeters: rec.accuracyMeters,
          workplaceId: rec.workplaceId,
          workplaceName: rec.workplaceName,
          distanceMeters: rec.distanceMeters,
          geoVerified: rec.geoVerified,
          notes: rec.notes,
          offlineRecorded: rec.offlineRecorded,
          timestamp: null,
          createdAt: null,
          syncStatus: 'synced',
        };
      });
    });
  } catch {
    return [];
  }
}

// --- Cached Holidays ---

export async function cacheHolidays(holidays: Holiday[]): Promise<void> {
  if (!isIndexedDbSupported()) return;
  try {
    await runTransaction(STORE_HOLIDAYS, 'readwrite', async (tx) => {
      const store = tx.objectStore(STORE_HOLIDAYS);
      await reqToPromise(store.clear());
      for (const h of holidays) {
        const rec: CachedHolidayRecord = {
          id: h.id,
          date: h.date,
          name: h.name,
          scope: h.scope,
          recurring: h.recurring,
          notes: h.notes,
          createdBy: h.createdBy,
        };
        await reqToPromise(store.put(rec));
      }
    });
  } catch {
    // non-fatal cache error
  }
}

export async function getCachedHolidays(): Promise<Holiday[]> {
  if (!isIndexedDbSupported()) return [];
  try {
    return await runTransaction(STORE_HOLIDAYS, 'readonly', async (tx) => {
      const list = (await reqToPromise(
        tx.objectStore(STORE_HOLIDAYS).getAll()
      )) as CachedHolidayRecord[];
      return list.map((h) => ({ ...h, createdAt: null, updatedAt: null }));
    });
  } catch {
    return [];
  }
}
