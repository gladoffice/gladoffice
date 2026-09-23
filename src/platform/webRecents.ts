/** Web recents: file handles or local byte snapshots survive reloads in IndexedDB. */
import type { RecentEntry, RecentStorage } from './recents';

const DB = 'gladoffice-pdf';
const STORE = 'recents';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('no indexedDB'));
      return;
    }
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export class IndexedDbRecentStorage implements RecentStorage {
  async load(): Promise<RecentEntry[]> {
    const db = await openDb();
    try {
      return await new Promise<RecentEntry[]>((resolve, reject) => {
        const req = db.transaction(STORE, 'readonly').objectStore(STORE).get('list');
        req.onsuccess = () => resolve((req.result as RecentEntry[] | undefined) ?? []);
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  }

  async save(entries: RecentEntry[]): Promise<void> {
    const db = await openDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(entries, 'list');
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  }
}

/** Read a persisted handle back (asks for permission when needed). Returns null when the file is gone. */
export async function readHandle(handle: unknown): Promise<{ name: string; bytes: Uint8Array } | null> {
  const h = handle as { name: string; getFile(): Promise<File>; queryPermission?: (o: { mode: string }) => Promise<string>; requestPermission?: (o: { mode: string }) => Promise<string> };
  if (!h || typeof h.getFile !== 'function') return null;
  try {
    let perm = (await h.queryPermission?.({ mode: 'readwrite' })) ?? 'granted';
    if (perm !== 'granted') perm = (await h.requestPermission?.({ mode: 'readwrite' })) ?? 'denied';
    if (perm !== 'granted') {
      // Read-only access still lets us open the file.
      const ro = (await h.requestPermission?.({ mode: 'read' })) ?? 'denied';
      if (ro !== 'granted') return null;
    }
    const file = await h.getFile();
    return { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
  } catch {
    return null;
  }
}
