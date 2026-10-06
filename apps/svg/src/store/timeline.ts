import { createStore } from 'zustand/vanilla'
import type { NodeId } from '../model/types'

interface TimelineState {
  autoKey: boolean
  selectedKeyframeIds: string[]
  expandedNodeIds: NodeId[]
  setAutoKey(enabled: boolean): void
  selectKeyframes(ids: string[], additive?: boolean): void
  clearKeyframes(): void
  toggleNode(nodeId: NodeId): void
  revealNode(nodeId: NodeId): void
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)]
}

export const useTimelineStore = createStore<TimelineState>((set) => ({
  autoKey: false,
  selectedKeyframeIds: [],
  expandedNodeIds: [],
  setAutoKey: (autoKey) => set({ autoKey }),
  selectKeyframes: (ids, additive = false) => set((state) => ({
    selectedKeyframeIds: unique(additive ? [...state.selectedKeyframeIds, ...ids] : ids),
  })),
  clearKeyframes: () => set({ selectedKeyframeIds: [] }),
  toggleNode: (nodeId) => set((state) => ({
    expandedNodeIds: state.expandedNodeIds.includes(nodeId)
      ? state.expandedNodeIds.filter((id) => id !== nodeId)
      : [...state.expandedNodeIds, nodeId],
  })),
  revealNode: (nodeId) => set((state) => ({
    expandedNodeIds: state.expandedNodeIds.includes(nodeId)
      ? state.expandedNodeIds
      : [...state.expandedNodeIds, nodeId],
  })),
}))
