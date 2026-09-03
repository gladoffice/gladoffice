import { create } from 'zustand'
import type { NodeId } from '../model/types'

export interface SelectionState {
  selectedIds: NodeId[];
  select(ids: NodeId[], additive?: boolean): void;
  clear(): void;
}

function unique(ids: NodeId[]): NodeId[] {
  return [...new Set(ids)]
}

export const useSelectionStore = create<SelectionState>((set) => ({
  selectedIds: [],
  select(ids, additive = false) {
    set((state) => ({
      selectedIds: unique(additive ? [...state.selectedIds, ...ids] : ids),
    }))
  },
  clear() {
    set({ selectedIds: [] })
  },
}))
