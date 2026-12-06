// SPDX-License-Identifier: Apache-2.0
import { on } from 'svelte/events'
import { deleteBone } from '../store/bone-actions'
import type { Editor } from '../store/editor.svelte'
import {
  arrangeSelection,
  convertSelectionToPath,
  copySelection,
  cutSelection,
  deleteSelection,
  duplicateSelection,
  groupSelection,
  nudgeSelection,
  hasClipboardContent,
  pasteClipboard,
  selectAll,
  ungroupSelection,
} from '../store/editor-actions'
import { toggleMode } from '../store/mode'
import { pictureFileOf, placeDomFile } from '../store/place-image'
import { isEditableTarget } from '@gladoffice/ui/editable-target'
import type { ZoomKey } from '@gladoffice/ui/zoom-keys'
import { handleNodeEditKeyDown } from './useNodeEditing'

/** a row of a Select's open list: its keys (letters, arrows, Space) are the list's, as a select's were */
export function inOpenList(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest('[role="listbox"]'))
}

function isAnimationSurface(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest('.canvas-viewport, .timeline-dock'))
}

/** Arrow key steps of the selected layers, in document units. */
const NUDGE_STEP = 1
const NUDGE_STEP_LARGE = 10

/** Zoom in and out: one step is 125 %. */
export const ZOOM_STEP = 1.25

function onKeyDown(editor: Editor, event: KeyboardEvent): void {
  if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'z') {
    event.preventDefault()
    // A pen draft gives back its last point before the document is undone.
    if (event.shiftKey) editor.document.redo()
    else if (!editor.tool.removeDraftPoint()) editor.document.undo()
    return
  }
  if (
    (event.ctrlKey || event.metaKey) &&
    !event.altKey &&
    !event.shiftKey &&
    event.key.toLowerCase() === 'y'
  ) {
    event.preventDefault()
    editor.document.redo()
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
  if (isEditableTarget(event.target) || inOpenList(event.target)) return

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

  // View › Onion skin, in Animate mode (svg-bones.md, Onion skin and motion paths)
  if (
    !designMode &&
    event.shiftKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    event.key.toLowerCase() === 'o'
  ) {
    event.preventDefault()
    editor.view.onionSkin = !editor.view.onionSkin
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
  if (modifier && !event.altKey) {
    // Shift turns ] and [ into } and { on most layouts; `code` covers the others.
    const forward = event.key === ']' || event.key === '}' || event.code === 'BracketRight'
    const backward = event.key === '[' || event.key === '{' || event.code === 'BracketLeft'
    if (forward || backward) {
      event.preventDefault()
      arrangeSelection(
        editor,
        forward ? (event.shiftKey ? 'front' : 'forward') : event.shiftKey ? 'back' : 'backward',
      )
      return
    }
    // Ctrl/Cmd+1 is 100 % too (the shared zoom keys below have Ctrl/Cmd+Alt+1)
    if (!event.shiftKey && event.key === '1') {
      event.preventDefault()
      editor.viewport.zoomTo(1)
      return
    }
    if (!event.shiftKey && event.key.toLowerCase() === 'a') {
      event.preventDefault()
      selectAll(editor)
      return
    }
    if (!event.shiftKey && event.key.toLowerCase() === 'x') {
      event.preventDefault()
      cutSelection(editor)
      return
    }
  }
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
  // With no shapes copied the browser goes on to fire paste, which may hold a picture.
  if (modifier && event.key.toLowerCase() === 'v') {
    if (!hasClipboardContent(editor)) return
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
    if (event.key === 'Backspace' && editor.tool.removeDraftPoint()) return
    const boneId = editor.selection.selectedBoneId
    if (boneId) deleteBone(editor, boneId)
    else deleteSelection(editor)
    return
  }

  const step = event.shiftKey ? NUDGE_STEP_LARGE : NUDGE_STEP
  const nudge = {
    ArrowLeft: { x: -step, y: 0 },
    ArrowRight: { x: step, y: 0 },
    ArrowUp: { x: 0, y: -step },
    ArrowDown: { x: 0, y: step },
  }[event.key]
  if (nudge && !modifier && !event.altKey && editor.selection.selectedIds.length > 0) {
    event.preventDefault()
    nudgeSelection(editor, nudge)
    return
  }

  const toolKey = event.key.toLowerCase()
  const shortcuts = {
    v: 'select',
    n: 'node',
    r: 'rect',
    e: 'ellipse',
    l: 'line',
    p: 'pen',
    t: 'text',
    h: 'hand',
    z: 'zoom',
  } as const
  const tool = shortcuts[toolKey as keyof typeof shortcuts]
  if (tool && !modifier && !event.altKey) editor.tool.setTool(tool)
  // The Bone tool draws the setup pose, so it works in Design mode only.
  if (toolKey === 'b' && designMode && !modifier && !event.altKey) editor.tool.setTool('bone')
}

/** A picture on the system clipboard, pasted when no shapes are copied (Place image). */
function onPaste(editor: Editor, event: ClipboardEvent): void {
  if (isEditableTarget(event.target) || inOpenList(event.target) || hasClipboardContent(editor))
    return
  const file = pictureFileOf(event.clipboardData?.files)
  if (!file) return
  event.preventDefault()
  void placeDomFile(editor, file)
}

/**
 * The zoom keys (docs/spec/svg-editor.md, Zoom): the shared ones, wherever focus is in the
 * editor or on nothing, on the window's way down so no control keeps them; never the
 * browser's page zoom. They come with the zoom group, after the first open.
 */
function onZoomKey(editor: Editor, action: ZoomKey | undefined, event: KeyboardEvent): void {
  if (!action) return
  event.preventDefault()
  const { viewport } = editor
  if (action === 'fit') viewport.zoomToFit('page')
  else if (action === 'fitWidth') viewport.zoomToFit('width')
  else if (action === 'actual') viewport.zoomTo(1)
  else viewport.zoomTo(viewport.zoom * (action === 'in' ? ZOOM_STEP : 1 / ZOOM_STEP))
}

/** The editor's shortcuts, on this tab's key target for as long as the caller lives. */
/**
 * Ctrl or Cmd+S in a focused field leaves it first, so what was typed there (a number, a
 * bone's new name) is in the document and counted as a change, then asks for the save
 * itself: a field that keeps its keys to itself (the rename box) cannot swallow it. A key
 * pressed while an input method composes is the composition's.
 */
function saveFromField(editor: Editor, event: KeyboardEvent): void {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 's') return
  if (!isEditableTarget(event.target)) return
  // nothing saves while an input method composes: the key is the composition's
  if (event.isComposing) {
    event.stopPropagation()
    return
  }
  if (event.target instanceof HTMLElement) event.target.blur()
  event.preventDefault()
  event.stopPropagation()
  editor.host.request(event.shiftKey ? 'save-as' : 'save')
}

export function useKeyboardShortcuts(editor: Editor): void {
  $effect(() => {
    let zoomKey: ((event: KeyboardEvent) => ZoomKey | undefined) | undefined
    void import('@gladoffice/ui/svelte/ZoomGroup.svelte').then(({ editorZoomKey }) => {
      const root = editor.keyTarget instanceof Element ? editor.keyTarget : null
      zoomKey = (event) => editorZoomKey(event, root)
    })
    const offZoom = on(window, 'keydown', (event) => onZoomKey(editor, zoomKey?.(event), event), {
      capture: true,
    })
    const offSaveKey = on(
      editor.keyTarget,
      'keydown',
      (event) => saveFromField(editor, event as KeyboardEvent),
      {
        capture: true,
      },
    )
    const offKeyDown = on(editor.keyTarget, 'keydown', (event) =>
      onKeyDown(editor, event as KeyboardEvent),
    )
    const offPaste = on(editor.keyTarget, 'paste', (event) =>
      onPaste(editor, event as ClipboardEvent),
    )
    return () => {
      offZoom()
      offSaveKey()
      offKeyDown()
      offPaste()
    }
  })
}
