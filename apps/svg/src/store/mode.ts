// SPDX-License-Identifier: Apache-2.0
import type { Project } from '../model/types'
import type { Editor, EditorMode } from './editor.svelte'

/** Opening a document with animation lands in Animate, a static one in Design. */
export function defaultModeForProject(project: Project): EditorMode {
  return project.tracks.length > 0 ? 'animate' : 'design'
}

/**
 * Switches mode and applies the side effects Design mode implies: the timeline
 * is gone, so playback must not keep running behind it, the playhead rewinds to
 * the base state, and auto-key stays off until it is re-enabled in Animate mode.
 */
export function enterMode(editor: Editor, mode: EditorMode): void {
  if (mode === 'design') {
    editor.playback.pause()
    editor.playback.seek(0)
    editor.timeline.setAutoKey(false)
  } else if (editor.tool.active === 'bone') {
    // The Bone tool draws the setup pose only (docs/spec/svg-bones.md, Editing).
    editor.tool.setTool('select')
  }
  editor.mode.setMode(mode)
}

export function toggleMode(editor: Editor): void {
  enterMode(editor, editor.mode.mode === 'design' ? 'animate' : 'design')
}
