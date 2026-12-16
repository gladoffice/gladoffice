// SPDX-License-Identifier: Apache-2.0
import type { Project } from '../model/types'
import type { Editor, EditorMode } from './editor.svelte'

/** What the mode switch and View offer: Code is Design with the code pane (svg-editor.md). */
export type ViewMode = EditorMode | 'code'
export const VIEW_MODES: readonly ViewMode[] = ['design', 'animate', 'code']

export const viewModeOf = (editor: Editor): ViewMode =>
  editor.mode.code ? 'code' : editor.mode.mode

/** Opening a document with animation lands in Animate, a static one in Design. */
export function defaultModeForProject(project: Project): EditorMode {
  return project.tracks.length > 0 ? 'animate' : 'design'
}

/**
 * Switches mode and applies its side effects. Design (and Code): the timeline is gone, so
 * playback must not keep running behind it, the playhead rewinds to the base
 * state, and auto-key goes off. Animate records by default: coming from Design
 * turns auto-key on; already in Animate, the user's choice stays.
 */
export function enterMode(editor: Editor, mode: ViewMode): void {
  if (mode !== 'animate') {
    editor.playback.pause()
    editor.playback.seek(0)
    editor.timeline.setAutoKey(false)
  } else {
    if (editor.mode.mode !== 'animate') editor.timeline.setAutoKey(true)
    // The Bone tool draws the setup pose only (docs/spec/svg-bones.md, Editing).
    if (editor.tool.active === 'bone') editor.tool.setTool('select')
  }
  editor.mode.setMode(mode === 'code' ? 'design' : mode, mode === 'code')
}

export function toggleMode(editor: Editor): void {
  enterMode(editor, editor.mode.mode === 'animate' ? 'design' : 'animate')
}
