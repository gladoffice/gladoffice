import { create } from 'zustand';

export interface Snapshot {
  label: string;
  bytes: Uint8Array;
  /** The AI run that made this edit; kept through undo and redo. */
  run?: string;
}

export const MAX_ENTRIES = 20;

export interface HistoryState {
  past: Snapshot[];
  future: Snapshot[];
  /** Record the state *before* an operation. */
  push(label: string, bytes: Uint8Array, run?: string): void;
  /** Pop the last snapshot, storing `current` for redo. Returns the bytes to restore. */
  popUndo(current: Uint8Array): Snapshot | null;
  popRedo(current: Uint8Array): Snapshot | null;
  clearFuture(): void;
  clear(): void;
}

const entry = (label: string, bytes: Uint8Array, run?: string): Snapshot =>
  run ? { label, bytes, run } : { label, bytes };

export const useHistoryStore = create<HistoryState>((set, get) => ({
  past: [],
  future: [],
  push(label, bytes, run) {
    const past = [...get().past, entry(label, bytes, run)].slice(-MAX_ENTRIES);
    set({ past, future: [] });
  },
  popUndo(current) {
    const { past, future } = get();
    const snap = past[past.length - 1];
    if (!snap) return null;
    set({
      past: past.slice(0, -1),
      future: [...future, entry(snap.label, current, snap.run)],
    });
    return snap;
  },
  popRedo(current) {
    const { past, future } = get();
    const snap = future[future.length - 1];
    if (!snap) return null;
    set({
      future: future.slice(0, -1),
      past: [...past, entry(snap.label, current, snap.run)],
    });
    return snap;
  },
  clearFuture() {
    if (get().future.length) set({ future: [] });
  },
  clear() {
    set({ past: [], future: [] });
  },
}));
