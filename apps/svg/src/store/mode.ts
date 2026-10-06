import { createStore } from 'zustand/vanilla'
import type { Project } from '../model/types'
import { usePlaybackStore } from './playback'
import { useTimelineStore } from './timeline'

export type EditorMode = 'design' | 'animate'

export interface ModeState {
  mode: EditorMode
  setMode(mode: EditorMode): void
}

/**
 * Which half of the editor is on screen. This is UI state: it never reaches the
 * project file, and the store never infers it — the action that loads a
 * document decides (see `defaultModeForProject`).
 */
export const useModeStore = createStore<ModeState>((set) => ({
  mode: 'animate',
  setMode: (mode) => set({ mode }),
}))

/** Opening a document with animation lands in Animate, a static one in Design. */
export function defaultModeForProject(project: Project): EditorMode {
  return project.tracks.length > 0 ? 'animate' : 'design'
}

/**
 * Switches mode and applies the side effects Design mode implies: the timeline
 * is gone, so playback must not keep running behind it, the playhead rewinds to
 * the base state, and auto-key stays off until it is re-enabled in Animate mode.
 */
export function enterMode(mode: EditorMode): void {
  if (mode === 'design') {
    usePlaybackStore.getState().pause()
    usePlaybackStore.getState().seek(0)
    useTimelineStore.getState().setAutoKey(false)
  }
  useModeStore.getState().setMode(mode)
}

export function toggleMode(): void {
  enterMode(useModeStore.getState().mode === 'design' ? 'animate' : 'design')
}
