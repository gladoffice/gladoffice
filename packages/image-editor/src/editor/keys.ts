// SPDX-License-Identifier: Apache-2.0
// The image editor's keys: what each row of the key table does, Enter and Escape
// (docs/spec/image-editor.md, Code layout).
import { isComposing } from '@gladoffice/ui/composing'
import { isEditableTarget } from '@gladoffice/ui/editable-target'
import { eventKey, findRow, type KeyRow } from '../keys'
import { zoomAbout } from '../view'
import { contentAwareFill, newLayer } from './actions'
import { enqueueLayer } from './command-queue.svelte'
import { draw, moveCode } from './canvas'
import {
  captureSelection,
  choose,
  exitMode,
  redo,
  resetColors,
  setAmount,
  sizeStep,
  startMode,
  swapColors,
  undo,
  zoomBy,
} from './commands'
import { closeDialog, runCommand } from './context'
import { closePopups, popupKey } from './popups'
import {
  deleteSelected,
  deselect,
  fillWith,
  invert,
  layerViaCopy,
  reselect,
  selectAll,
} from './select'
import type { EditorState } from './state.svelte'
import { dropText } from './text.svelte'
import { cancelTransform, commitTransform, nudge, outsideCode, startTransform } from './transform'

/** Enter: what is under way is finished */
function commitKey(ed: EditorState): boolean {
  // a long action is under way: Enter waits for it (Escape stops it)
  if (ed.busy) return true
  if (ed.mode) {
    ed.mode.handler.commit?.()
    exitMode(ed)
    return true
  }
  if (ed.handler?.commit?.()) return true
  if (ed.moving) {
    commitTransform(ed)
    return true
  }
  if (ed.tool === 'contentAwareFill' && ed.doc.selection) {
    void contentAwareFill(ed)
    return true
  }
  return false
}

/** what each row of the key table does; false: nothing to do, the key goes on */
function keyActions(ed: EditorState): Record<string, (e: KeyboardEvent) => unknown> {
  const { brush, doc } = ed
  return {
    brushSize: (e) => {
      const up = eventKey(e) === ']'
      brush.size = Math.min(
        300,
        Math.max(1, brush.size + (up ? 1 : -1) * sizeStep(up ? brush.size : brush.size - 1)),
      )
    },
    hardness: (e) => {
      brush.hardness = Math.min(100, Math.max(0, brush.hardness + (eventKey(e) === ']' ? 25 : -25)))
    },
    amount: (e) => setAmount(ed, Number(eventKey(e)) * 10 || 100),
    flow: (e) => {
      if (ed.handler || (ed.tool !== 'brush' && ed.tool !== 'eraser')) return false
      brush.flow = Number(eventKey(e)) * 10 || 100
    },
    brushPreset: (e) => {
      if (ed.handler || !['brush', 'eraser', 'smudge'].includes(ed.tool)) return false
      const step = eventKey(e) === '.' ? 1 : -1
      const tool = ed.tool
      // a tool switched while the code loads keeps its own preset
      void import('../brush/choice').then((m) => {
        if (ed.tool === tool) m.stepPreset(ed, step)
      })
    },
    brushSettings: () =>
      ['brush', 'eraser', 'smudge'].includes(ed.tool) ? ed.toggleBrushSettings() : false,
    commit: () => ed.queue.input(() => commitKey(ed)),
    cancel: () => ed.queue.input(() => escape(ed)),
    swapColors: () => swapColors(ed),
    resetColors: () => resetColors(ed),
    fillForeground: () => fillWith(ed, 'foreground'),
    fillBackground: () => fillWith(ed, 'background'),
    // without a selection the fill says to select an area first
    contentAwareFill: () => void contentAwareFill(ed),
    selectAll: () => selectAll(ed),
    deselect: () => deselect(ed),
    reselect: () => reselect(ed),
    invert: () => invert(ed),
    deleteSelected: () => deleteSelected(ed),
    nudge: (e) => nudge(ed, e, 1),
    nudgeMore: (e) => nudge(ed, e, 10),
    freeTransform: () => {
      void choose(ed, 'move')
        .then(outsideCode)
        .then(moveCode)
        .then(() => ed.interact(() => ed.moving || startTransform(ed)))
    },
    layerViaCopy: () => layerViaCopy(ed),
    mergeDown: () => void (doc.several ?? enqueueLayer(ed.ctx, (i) => doc.mergeDown(i))),
    newLayer: () => newLayer(ed),
    fit: () => {
      ed.view = ed.fit(doc.width, doc.height, ed.vw, ed.vh)
    },
    actualSize: () => {
      ed.view = zoomAbout(ed.view, 1, ed.vw / 2, ed.vh / 2)
    },
    zoomIn: () => zoomBy(ed, 1),
    zoomOut: () => zoomBy(ed, -1),
    holdHand: () => {
      ed.held = 'hand'
    },
    holdZoom: () => {
      ed.held = 'zoom'
    },
    shortcuts: () => {
      ed.shortcutsOpen = true
    },
    undo: () => undo(ed),
    redo: () => redo(ed),
    stepBackward: () => undo(ed),
    repeatFilter: () => {
      if (!ed.lastFilter || doc.several) return false
      // a long action is under way: the filter waits (the key is still used)
      // an open polygon closes first: the filter captures its mask (Busy)
      if (!ed.busy) {
        captureSelection(ed)
        void ed.lastFilter(ed.ctx)
      }
    },
  }
}

function act(
  ed: EditorState,
  actions: Record<string, (e: KeyboardEvent) => unknown>,
  row: KeyRow,
  e: KeyboardEvent,
): boolean {
  const { rail, modes, commands } = ed
  if (row.id.startsWith('tool:')) {
    const g = rail.find((x) => `tool:${x.group.id}` === row.id)!
    void choose(ed, ed.shownTool(g).id)
    return true
  }
  if (row.id === 'toolNext') {
    const g = rail.find((x) => x.group.letter === eventKey(e))!
    const tools = g.tools
    void choose(ed, tools[(tools.indexOf(ed.shownTool(g)) + 1) % tools.length]!.id)
    return true
  }
  if (row.id.startsWith('mode:')) {
    void startMode(
      ed,
      modes.find((m) => `mode:${m.id}` === row.id)!,
    )
    return true
  }
  if (row.id.startsWith('command:')) {
    const command = commands.find((c) => `command:${c.id}` === row.id)!
    runCommand(ed, command)
    return true
  }
  return actions[row.id]?.(e) !== false
}

/** a dialog over the editor that takes its own keys, busy or not (the job's notice is not one) */
const OWN_KEYS = '[role="dialog"][data-busy-exempt]'

/** the window's keydown (capture phase) and keyup */

export function keyHandlers(ed: EditorState) {
  const actions = keyActions(ed)
  function onKey(e: KeyboardEvent) {
    // an Image tab in the background stays mounted, hidden: the keys are the visible one's
    if (!ed.root || ed.root.closest('[hidden]')) return
    const target = e.target instanceof Element ? e.target : null
    if (isComposing(e) || e.getModifierState('AltGraph')) return
    // an open Select's list keeps its keys (letters search it, Escape closes it), as a select's did
    if (isEditableTarget(e.target) || target?.closest('[role="listbox"]')) return
    // Escape in Brush settings closes it (its own handler), not what is under way; its
    // arrows turn its dial and step its controls, never the selection
    if (
      (e.key === 'Escape' || e.key.startsWith('Arrow')) &&
      target?.closest('[data-pe-brush-panel]')
    )
      return
    // a paragraph frame's handle sizes the frame with its arrows (../text/TextBox.svelte)
    if (!e.ctrlKey && !e.metaKey && target?.closest('[data-pe-text-handle]')) return
    // the Layers list the keyboard brought the focus to (../layer-rows.ts)
    if (/^Arrow(Up|Down)$/.test(e.key) && target?.closest('[data-pe-keys]')) return
    // the status bar's zoom menu keeps its keys, and ArrowDown on a rail group with more tools
    // or on Zoom opens its menu (Tool rail; editors.md, View tools)
    if (
      target?.closest('[data-view-zoom-menu]') ||
      (e.key === 'ArrowDown' &&
        target?.closest('[data-pe-group][aria-expanded], [data-view-tool="zoom"]'))
    )
      return
    const used = () => {
      e.preventDefault()
      e.stopImmediatePropagation()
      // a key that runs a command stops an animation's playback (Animation, Playback)
      ed.anim?.edited()
    }
    // a long action is under way (Busy): first of all, before a dialog's Enter or a menu's
    // keys; the keys come to the window, past the editor's inert parts, so they wait here.
    // a dialog over the busy editor keeps its own (Smart Upscale & Enhance's, Remove
    // Background's); only the view's keys and Escape (the job's Cancel) work
    if (ed.busy) {
      if (target?.closest(OWN_KEYS)) return
      if (ed.zoomKey?.(e)?.()) return used()
      const row = findRow(ed.keyRows, e)
      if (!row || row.passive) return
      if (!(row.section === 'view' || row.id === 'cancel') || act(ed, actions, row, e)) used()
      return
    }
    // the menu bar's open menu takes its own keys (the shared MenuBar: arrows, Escape)
    if (ed.barMenu) return
    if (ed.flyout || ed.menu) {
      if (popupKey(ed, e)) used()
      return
    }
    if (ed.shortcutsOpen) {
      if (e.key === 'Escape') {
        ed.shortcutsOpen = false
        used()
      }
      return
    }
    // a focused button takes its own Enter; but a button of the options bar that is not a
    // Cancel or a menu (Flip, Rotate, Swap sides) leaves Enter to what is under way: Enter
    // applies it, as the hint says (usability review, 2026-11-13)
    if (e.key === 'Enter' && target?.closest('button, a')) {
      const own =
        !target.closest('.pe-options') || target.closest('[aria-haspopup], [data-pe-cancel]')
      if (!own && !ed.dialog && !e.repeat && ed.queue.input(() => commitKey(ed))) {
        draw(ed)
        used()
      }
      return
    }
    if (ed.dialog) {
      // a modal dialog's Enter is its focused control's (a picture of the library browser)
      if ((e.key === 'Enter' && !ed.dialogModal) || e.key === 'Escape') {
        closeDialog(ed, e.key === 'Enter' ? 'ok' : 'cancel')
        used()
      }
      return
    }
    // a dialog over the editor takes its own keys (by its mark: the Edit image modal that
    // holds the editor is aria-modal too, and keeps every shortcut)
    if (target?.closest(OWN_KEYS)) return
    if (e.key === 'Alt') ed.altDown = true
    if (ed.handler?.key?.(e)) return used()
    // the Ctrl/⌘ zoom keys by key or key code, so any layout works (editors.md, Zoom keys)
    if (ed.zoomKey?.(e)?.()) return used()
    const row = findRow(ed.keyRows, e)
    // the paste event after Ctrl/⌘+Shift+V is Paste in place (Cut, copy and paste)
    if (row?.id === 'paste' || row?.id === 'pasteInPlace')
      ed.pasteInPlace = row.id === 'pasteInPlace'
    if (!row || row.passive) return
    if (act(ed, actions, row, e)) used()
  }
  function onKeyUp(e: KeyboardEvent) {
    if (e.key === ' ') ed.held = null
    if (e.key === 'Alt') ed.altDown = false
  }
  return { onKey, onKeyUp }
}

/** what the host's Escape should do first: true when the editor used it */
export function escape(ed: EditorState): boolean {
  // a long job that can be stopped (a content-aware fill, a spot heal); not one that runs in
  // the background while the person works (Smart Upscale & Enhance: its notice's Cancel)
  if (ed.longJob && !('keep' in ed.longJob)) {
    ed.longJob.abort()
    return true
  }
  if (ed.shortcutsOpen) {
    ed.shortcutsOpen = false
    return true
  }
  if (ed.flyout || ed.menu || ed.barMenu) {
    closePopups(ed)
    return true
  }
  if (ed.dialog) {
    closeDialog(ed, 'cancel')
    return true
  }
  if (ed.mode) {
    ed.mode.handler.cancel?.()
    exitMode(ed)
    return true
  }
  if (ed.handler?.cancel?.()) {
    draw(ed)
    return true
  }
  if (ed.patchDrag || ed.marquee || ed.lasso) {
    ed.patchDrag = ed.marquee = ed.lasso = null
    draw(ed)
    return true
  }
  if (ed.text) {
    dropText(ed)
    return true
  }
  if (ed.moving) {
    cancelTransform(ed)
    return true
  }
  return false
}
