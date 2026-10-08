/** Recent-files list: bounded, most recent first, deduplicated by identity. */
export interface RecentEntry {
  name: string;
  /** Desktop: absolute path. */
  path?: string;
  /** Web: a persisted FileSystemFileHandle (structured-cloneable). */
  handle?: unknown;
  /** Web without file handles: a local snapshot and its stable identity. */
  snapshot?: Uint8Array;
  recentId?: string;
  openedAt: number;
}

export const MAX_RECENTS = 10;

export interface RecentStorage {
  load(): Promise<RecentEntry[]>;
  save(entries: RecentEntry[]): Promise<void>;
}

function sameFile(a: RecentEntry, b: RecentEntry): boolean {
  if (a.recentId || b.recentId) return !!a.recentId && a.recentId === b.recentId;
  if (a.path && b.path) return a.path === b.path;
  const ha = a.handle as { isSameEntry?: (o: unknown) => Promise<boolean> } | undefined;
  if (ha && b.handle && ha === b.handle) return true;
  return !a.path && !b.path && !a.handle && !b.handle && a.name === b.name;
}

/** Insert (or move to the front) an entry and trim the list. */
export function pushRecent(entries: RecentEntry[], entry: RecentEntry): RecentEntry[] {
  const rest = entries.filter((e) => !sameFile(e, entry));
  return [entry, ...rest].slice(0, MAX_RECENTS);
}

export function removeRecent(entries: RecentEntry[], entry: RecentEntry): RecentEntry[] {
  return entries.filter((e) => !sameFile(e, entry));
}

/** Async comparison for web handles (isSameEntry is async); falls back to the sync rule. */
export async function findRecent(entries: RecentEntry[], entry: RecentEntry): Promise<RecentEntry | undefined> {
  for (const e of entries) {
    if (sameFile(e, entry)) return e;
    const ha = e.handle as { isSameEntry?: (o: unknown) => Promise<boolean> } | undefined;
    if (ha?.isSameEntry && entry.handle) {
      try {
        if (await ha.isSameEntry(entry.handle)) return e;
      } catch {
        /* different origin / revoked */
      }
    }
  }
  return undefined;
}

/** A recents list backed by a storage adapter (web: IndexedDB, desktop: tauri store). */
export class Recents {
  private cache: RecentEntry[] | null = null;

  constructor(private storage: RecentStorage) {}

  async list(): Promise<RecentEntry[]> {
    if (!this.cache) {
      try {
        this.cache = (await this.storage.load()).filter((e) => e && typeof e.name === 'string').slice(0, MAX_RECENTS);
      } catch {
        this.cache = [];
      }
    }
    return this.cache;
  }

  async add(entry: Omit<RecentEntry, 'openedAt'>): Promise<void> {
    const list = await this.list();
    const existing = await findRecent(list, { ...entry, openedAt: 0 });
    const merged: RecentEntry = { ...entry, openedAt: Date.now() };
    this.cache = pushRecent(existing ? removeRecent(list, existing) : list, merged);
    await this.persist();
  }

  async remove(entry: RecentEntry): Promise<void> {
    this.cache = removeRecent(await this.list(), entry);
    await this.persist();
  }

  async clear(): Promise<void> {
    this.cache = [];
    await this.persist();
  }

  private async persist(): Promise<void> {
    try {
      await this.storage.save(this.cache ?? []);
    } catch {
      /* storage unavailable: the in-memory list still works for this session */
    }
  }
}

/** In-memory storage (tests, private browsing). */
export class MemoryRecentStorage implements RecentStorage {
  entries: RecentEntry[] = [];
  async load() {
    return this.entries;
  }
  async save(entries: RecentEntry[]) {
    this.entries = entries;
  }
}
