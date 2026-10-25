// SPDX-License-Identifier: Apache-2.0
import { createStore } from 'zustand/vanilla';

export interface Snapshot {
  label: string;
  bytes: Uint8Array;
  /** The AI run that made this edit; kept through undo and redo. */
  run?: string;
  /** The password that opens `bytes` (they may be encrypted with another one, or none). */
  password?: string;
}

export const MAX_ENTRIES = 20;

export interface HistoryState {
  past: Snapshot[];
  future: Snapshot[];
  /** Record the state *before* an operation. */
  push(label: string, bytes: Uint8Array, run?: string, password?: string): void;
  /**
   * Pop the last snapshot, storing `current` (opened with `password`) for redo. Returns
   * the snapshot to restore.
   */
  popUndo(current: Uint8Array, password?: string): Snapshot | null;
  popRedo(current: Uint8Array, password?: string): Snapshot | null;
  clearFuture(): void;
  clear(): void;
}

const entry = (label: string, bytes: Uint8Array, run?: string, password?: string): Snapshot => ({
  label,
  bytes,
  ...(run ? { run } : {}),
  ...(password !== undefined ? { password } : {}),
});

export const historyStore = createStore<HistoryState>((set, get) => ({
  past: [],
  future: [],
  push(label, bytes, run, password) {
    const past = [...get().past, entry(label, bytes, run, password)].slice(-MAX_ENTRIES);
    set({ past, future: [] });
  },
  popUndo(current, password) {
    const { past, future } = get();
    const snap = past[past.length - 1];
    if (!snap) return null;
    set({
      past: past.slice(0, -1),
      future: [...future, entry(snap.label, current, snap.run, password)],
    });
    return snap;
  },
  popRedo(current, password) {
    const { past, future } = get();
    const snap = future[future.length - 1];
    if (!snap) return null;
    set({
      future: future.slice(0, -1),
      past: [...past, entry(snap.label, current, snap.run, password)],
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
