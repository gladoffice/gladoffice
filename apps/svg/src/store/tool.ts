import { createStore } from 'zustand/vanilla'

export type ToolName = 'select' | 'node' | 'hand' | 'rect' | 'ellipse' | 'line' | 'polygon' | 'pen' | 'text';
export interface ToolState { active: ToolName; setTool(t: ToolName): void }

export const useToolStore = createStore<ToolState>((set) => ({
  active: 'select',
  setTool(active) {
    set({ active })
  },
}))
