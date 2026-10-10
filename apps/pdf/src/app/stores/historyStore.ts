import { pdfMutationGate } from '@/app/document/mutation-reservation';
import { create } from 'zustand';
import { deferStagedPublications } from '@/app/document/commit-publication';

export interface Snapshot {
  label: string;
  bytes: Uint8Array;
}

export const MAX_ENTRIES = 20;

export interface HistoryState {
  past: Snapshot[];
  future: Snapshot[];
  /** Record the state *before* an operation. */
  push(label: string, bytes: Uint8Array): void;
  /** Pop the last snapshot, storing `current` for redo. Returns the bytes to restore. */
  popUndo(current: Uint8Array): Snapshot | null;
  popRedo(current: Uint8Array): Snapshot | null;
  clear(): void;
}

export const useHistoryStore = create<HistoryState>((set, get, api) => {
  deferStagedPublications(api);
  return {
    past: [],
    future: [],
    push(label, bytes) {
      const mutationLease = pdfMutationGate.enter();
      try {
        const past = [...get().past, { label, bytes }].slice(-MAX_ENTRIES);
        set({ past, future: [] });
      } finally {
        mutationLease?.release();
      }
    },
    popUndo(current) {
      const mutationLease = pdfMutationGate.enter();
      try {
        const { past, future } = get();
        const snap = past[past.length - 1];
        if (!snap) return null;
        set({
          past: past.slice(0, -1),
          future: [...future, { label: snap.label, bytes: current }],
        });
        return snap;
      } finally {
        mutationLease?.release();
      }
    },
    popRedo(current) {
      const mutationLease = pdfMutationGate.enter();
      try {
        const { past, future } = get();
        const snap = future[future.length - 1];
        if (!snap) return null;
        set({
          future: future.slice(0, -1),
          past: [...past, { label: snap.label, bytes: current }],
        });
        return snap;
      } finally {
        mutationLease?.release();
      }
    },
    clear() {
      const mutationLease = pdfMutationGate.enter();
      try {
        set({ past: [], future: [] });
      } finally {
        mutationLease?.release();
      }
    },
  };
});
