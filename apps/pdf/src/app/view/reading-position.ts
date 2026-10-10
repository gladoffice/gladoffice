// SPDX-License-Identifier: Apache-2.0
import type { ZoomMode } from '@/app/stores/viewStore';
export const READING_STORAGE_KEY = 'gladoffice-pdf-reading-v1';
export interface ReadingPosition {
  page: number;
  fraction: number;
  zoom: number;
  zoomMode: ZoomMode;
  facing: boolean;
}
interface StoragePort {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
const MAX_ENTRIES = 100,
  MAX_BYTES = 65536;
function validId(id: unknown): id is string {
  return typeof id === 'string' && id.length > 0 && id.length <= 512;
}
function sanitize(value: unknown): ReadingPosition | null {
  if (!value || typeof value !== 'object') return null;
  const s = value as ReadingPosition;
  if (
    ![s.page, s.fraction, s.zoom].every((v) => typeof v === 'number' && Number.isFinite(v)) ||
    !['custom', 'fit-width', 'fit-page'].includes(s.zoomMode) ||
    typeof s.facing !== 'boolean'
  )
    return null;
  return {
    page: Math.max(0, Math.floor(s.page)),
    fraction: Math.max(0, Math.min(1, s.fraction)),
    zoom: Math.max(0.1, Math.min(8, s.zoom)),
    zoomMode: s.zoomMode,
    facing: s.facing,
  };
}
export function createReadingPositionStore(storage?: StoragePort) {
  const entries = new Map<string, ReadingPosition>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let dirty = false;
  const changedIds = new Set<string>();
  const load = () => {
    const loaded = new Map<string, ReadingPosition>();
    try {
      const text = storage?.getItem(READING_STORAGE_KEY);
      if (text && text.length <= MAX_BYTES) {
        const parsed = JSON.parse(text);
        if (parsed.version === 1 && Array.isArray(parsed.entries)) {
          for (const entry of parsed.entries.slice(-MAX_ENTRIES)) {
            const state = sanitize(entry?.state);
            if (validId(entry?.id) && state) loaded.set(entry.id, state);
          }
        }
      }
    } catch {
      /* Browsing can continue with unavailable or corrupt storage. */
    }
    return loaded;
  };
  for (const [id, state] of load()) entries.set(id, state);
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    if (!dirty) return;
    try {
      // Each PDF lives in its own iframe. Merge only this frame's dirty records
      // into the latest shared list so another tab's recent reading is retained.
      const merged = load();
      for (const id of changedIds) {
        const state = entries.get(id);
        if (state) {
          merged.delete(id);
          merged.set(id, state);
        }
      }
      while (merged.size > MAX_ENTRIES) merged.delete(merged.keys().next().value!);
      entries.clear();
      for (const [id, state] of merged) entries.set(id, state);
      let serialized = JSON.stringify({
        version: 1,
        entries: [...entries].map(([id, state]) => ({ id, state })),
      });
      while (new TextEncoder().encode(serialized).byteLength > MAX_BYTES && entries.size) {
        entries.delete(entries.keys().next().value!);
        serialized = JSON.stringify({
          version: 1,
          entries: [...entries].map(([id, state]) => ({ id, state })),
        });
      }
      storage?.setItem(READING_STORAGE_KEY, serialized);
      dirty = false;
      changedIds.clear();
    } catch {
      /* A quota/security failure must not block reading or disposal. */
    }
  };
  const capture = (id: string, value: ReadingPosition) => {
    const state = sanitize(value);
    if (!validId(id) || !state) return;
    entries.delete(id);
    entries.set(id, state);
    while (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value!);
    dirty = true;
    changedIds.add(id);
    if (timer === undefined) timer = setTimeout(flush, 250);
  };
  return {
    capture,
    read(id: string, pageCount: number): ReadingPosition | null {
      const state = entries.get(id);
      return state
        ? { ...state, page: Math.max(0, Math.min(Math.max(0, pageCount - 1), state.page)) }
        : null;
    },
    copy(from: string, to: string) {
      const state = entries.get(from);
      if (state) {
        capture(to, state);
        flush();
      }
    },
    flush,
    dispose: flush,
  };
}
let shared: ReturnType<typeof createReadingPositionStore> | undefined;
function store() {
  if (!shared) {
    let storage: StoragePort | undefined;
    try {
      storage = globalThis.localStorage;
    } catch {
      /* Private browsing can deny storage. */
    }
    shared = createReadingPositionStore(storage);
  }
  return shared;
}
export const readReadingPosition = (id: string, pageCount: number) => store().read(id, pageCount);
export const captureReadingPosition = (id: string, position: ReadingPosition) =>
  store().capture(id, position);
export const copyReadingPosition = (from: string, to: string) => store().copy(from, to);
export const flushReadingPositions = () => shared?.flush();
