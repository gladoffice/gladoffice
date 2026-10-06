import { createStore } from 'zustand/vanilla'
import type { AnchorRef } from '../engine/path-edit'
import type { NodeId } from '../model/types'

/** One anchor of one path: the unit the Node tool selects. */
export interface AnchorSelection extends AnchorRef { nodeId: NodeId }

export interface NodeEditState {
  selected: AnchorSelection[];
  select(refs: AnchorSelection[], additive?: boolean): void;
  toggle(ref: AnchorSelection): void;
  clear(): void;
}

function key(ref: AnchorSelection): string {
  return `${ref.nodeId}:${ref.subpath}:${ref.index}`
}

function unique(refs: AnchorSelection[]): AnchorSelection[] {
  const seen = new Set<string>()
  return refs.filter((ref) => {
    const id = key(ref)
    if (seen.has(id)) return false
    seen.add(id)
    return true
  })
}

/**
 * Anchor selection of the Node tool. It is UI state next to `selection` (which
 * holds layers): the two never replace each other, and leaving the Node tool
 * clears this one.
 */
export const useNodeEditStore = createStore<NodeEditState>((set) => ({
  selected: [],
  select(refs, additive = false) {
    set((state) => ({ selected: unique(additive ? [...state.selected, ...refs] : refs) }))
  },
  toggle(ref) {
    set((state) => {
      const id = key(ref)
      const without = state.selected.filter((candidate) => key(candidate) !== id)
      return { selected: without.length === state.selected.length ? [...state.selected, ref] : without }
    })
  },
  clear() {
    set((state) => (state.selected.length === 0 ? state : { selected: [] }))
  },
}))
