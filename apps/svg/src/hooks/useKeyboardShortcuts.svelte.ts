// SPDX-License-Identifier: Apache-2.0
import { on } from 'svelte/events'
import { deleteBone } from '../store/bone-actions'
import type { Editor } from '../store/editor.svelte'
import {
  convertSelectionToPath,
  copySelection,
  deleteSelection,
  duplicateSelection,
  groupSelection,
  pasteClipboard,
  ungroupSelection,
} from '../store/editor-actions'
import { toggleMode } from '../store/mode'
import { isEditableTarget } from '../utils/dom'
import { handleNodeEditKeyDown } from './useNodeEditing'

function isAnimationSurface(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest('.canvas-viewport, .timeline-dock'))
}

function onKeyDown(editor: Editor, event: KeyboardEvent): void {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault()
    if (event.shiftKey) editor.document.redo()
    else editor.document.undo()
    return
  }
  // Saving and opening stay available while a text field has focus; the shell
  // runs them, and a handled key is not run a second time by its own listener.
  if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 's') {
    event.preventDefault()
    editor.host.request(event.shiftKey ? 'save-as' : 'save')
    return
  }
  if (
    (event.ctrlKey || event.metaKey) &&
    !event.altKey &&
    !event.shiftKey &&
    event.key.toLowerCase() === 'o'
  ) {
    event.preventDefault()
    editor.host.request('open')
    return
  }
  if (isEditableTarget(event.target)) return

  if (event.key === 'Escape') {
    // The Node tool owns Escape: it drops the anchor selection first and
    // only leaves the tool once there is nothing left to deselect.
    if (editor.tool.active === 'node') {
      if (editor.nodeEdit.selected.length > 0) editor.nodeEdit.clear()
      else editor.tool.setTool('select')
      return
    }
    // Escape ends the Bone tool (docs/spec/svg-bones.md, Editing).
    if (editor.tool.active === 'bone') {
      editor.tool.setTool('select')
      return
    }
    editor.selection.clear()
    return
  }

  // The Node tool edits anchors with Delete, the arrows and Ctrl/Cmd+A.
  if (handleNodeEditKeyDown(editor, event)) return

  const designMode = editor.mode.mode === 'design'
  if (
    event.shiftKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    event.key.toLowerCase() === 'a'
  ) {
    event.preventDefault()
    toggleMode(editor)
    return
  }

  // Design mode has no timeline, so the transport keys stay inert there.
  if (!designMode && isAnimationSurface(event.target)) {
    const project = editor.document.project
    const playback = editor.playback
    if (event.code === 'Space') {
      event.preventDefault()
      if (playback.playing) playback.pause()
      else {
        if (playback.currentTime >= project.duration) playback.seek(0)
        playback.play()
      }
      return
    }
    if (event.key === ',' || event.key === '.') {
      event.preventDefault()
      const direction = event.key === ',' ? -1 : 1
      playback.seek(
        Math.min(
          project.duration,
          Math.max(0, playback.currentTime + direction * (1000 / Math.max(1, project.fps))),
        ),
      )
      return
    }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      playback.seek(event.key === 'Home' ? 0 : project.duration)
      return
    }
  }

  const modifier = event.ctrlKey || event.metaKey
  if (modifier && event.shiftKey && event.key.toLowerCase() === 'c') {
    event.preventDefault()
    convertSelectionToPath(editor)
    return
  }
  if (modifier && event.key.toLowerCase() === 'c') {
    event.preventDefault()
    copySelection(editor)
    return
  }
  if (modifier && event.key.toLowerCase() === 'v') {
    event.preventDefault()
    pasteClipboard(editor)
    return
  }
  if (modifier && event.key.toLowerCase() === 'd') {
    event.preventDefault()
    duplicateSelection(editor)
    return
  }
  if (modifier && event.key.toLowerCase() === 'g') {
    event.preventDefault()
    if (event.shiftKey) ungroupSelection(editor)
    else groupSelection(editor)
    return
  }
  if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault()
    const boneId = editor.selection.selectedBoneId
    if (boneId) deleteBone(editor, boneId)
    else deleteSelection(editor)
    return
  }

  const toolKey = event.key.toLowerCase()
  const shortcuts = {
    v: 'select',
    n: 'node',
    r: 'rect',
    e: 'ellipse',
    l: 'line',
    g: 'polygon',
    p: 'pen',
    t: 'text',
    h: 'hand',
  } as const
  const tool = shortcuts[toolKey as keyof typeof shortcuts]
  if (tool && !modifier && !event.altKey) editor.tool.setTool(tool)
  // The Bone tool draws the setup pose, so it works in Design mode only.
  if (toolKey === 'b' && designMode && !modifier && !event.altKey) editor.tool.setTool('bone')
}

/** The editor's shortcuts, on this tab's key target for as long as the caller lives. */
export function useKeyboardShortcuts(editor: Editor): void {
  $effect(() =>
    on(editor.keyTarget, 'keydown', (event) => onKeyDown(editor, event as KeyboardEvent)),
  )
}
