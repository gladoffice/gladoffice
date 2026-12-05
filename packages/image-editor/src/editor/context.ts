// SPDX-License-Identifier: Apache-2.0
// What the image editor's tools, commands and panels get (`ToolContext`), and its dialogs
// (docs/spec/image-editor.md, Code layout).
import type { CommandDef, ToolContext } from '../tools/context'
import { draw, recomposite } from './canvas'
import {
  captureSelection,
  choose,
  editing,
  enterMode,
  exitMode,
  pendingOp,
  redo,
  undo,
} from './commands'
import { hexRgb, select, setSelection } from './select'
import type { DialogComponent, EditorState } from './state.svelte'

export function makeContext(ed: EditorState): ToolContext {
  const { doc, colors } = ed
  return {
    doc,
    get view() {
      return ed.view
    },
    colors,
    brush: ed.brush,
    get version() {
      return ed.version
    },
    get busy() {
      return ed.busy
    },
    hold: ed.hold,
    enqueue: ed.enqueue,
    release: (owner) => {
      ed.release(owner)
      // the stoppable job ends with the last hold
      if (!ed.busy) ed.longJob = null
    },
    cancellable: ed.cancellable,
    percent: ed.percent,
    select: (mask, mode, label, previous) => select(ed, mask, mode, label, previous),
    setSelection: (mask, label) => setSelection(ed, mask, true, label),
    recomposite: (box) => recomposite(ed, box),
    draw: () => draw(ed),
    notice: (message) => {
      ed.notice = message
    },
    t: ed.t,
    snapshot: () => doc.flatten(),
    rgb: (which) => {
      const c = hexRgb(colors[which])
      if (doc.layer === doc.layers[doc.active]) return c
      // a layer mask is painted in greys
      const grey = Math.round(0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2])
      return [grey, grey, grey]
    },
    dialog: (component, props, options) => {
      // the request this one replaces is answered (cancelled) now, mounted or not
      if (ed.lifetime.signal.aborted || options?.signal?.aborted) return options?.replaced?.()
      closeDialog(ed, 'cancel')
      const signal = options?.signal
      const cancel = () => {
        if (ed.dialog === request) closeDialog(ed, 'cancel')
      }
      const request = {
        component: component as unknown as DialogComponent,
        holdsTurn: ed.queue.running,
        props: typeof props === 'function' ? props() : props,
        replaced: () => {
          signal?.removeEventListener('abort', cancel)
          options?.replaced?.()
        },
      }
      ed.dialog = request
      signal?.addEventListener('abort', cancel, { once: true })
      if (request.holdsTurn) turnDialogOpened(ed, request)
      ed.dialogCentred = options?.centred ?? false
      ed.dialogModal = options?.modal ?? false
      // on a phone the Layers sheet would cover a dialog opened from it (Layer style, adjustment layers)
      ed.layersOpen = false
    },
    undo: () => undo(ed),
    redo: () => redo(ed),
    get pending() {
      void ed.ticks
      void ed.moving
      void ed.mode
      return !!pendingOp(ed)
    },
    get lang() {
      return ed.code
    },
    pixel: ed.pixel,
    chooseTool: (id) => void choose(ed, id),
    enterMode: (next) => enterMode(ed, next),
    exitMode: () => exitMode(ed),
    setLastFilter: (run) => {
      ed.lastFilter = run
    },
  }
}

/** Enter or Escape in a command's dialog: its `ok` or `cancel`, then it closes */
/**
 * A command opened a dialog in its turn: the Saves waiting behind it hear of it once the
 * dialog is set up (a Save cancels it, bytes for elsewhere answer "not ready": Busy)
 */
function turnDialogOpened(ed: EditorState, request: EditorState['dialog']) {
  queueMicrotask(() => {
    if (ed.dialog !== request) return
    for (const watcher of [...ed.turnDialogWatchers]) watcher()
  })
}
export function closeDialog(ed: EditorState, how: 'ok' | 'cancel') {
  const request = ed.dialog
  if (!request) return
  try {
    request.api?.[how]?.()
  } finally {
    ed.dismissDialog(request)
  }
}
/** Standalone modals use the same request slot. Replacing it aborts the modal's own UI. */
export async function modalAnswer<T>(
  ed: EditorState,
  open: (signal: AbortSignal) => Promise<T | null>,
) {
  if (ed.lifetime.signal.aborted) return null
  closeDialog(ed, 'cancel')
  const stop = new AbortController()
  const request = { props: {}, holdsTurn: ed.queue.running, replaced: () => stop.abort() }
  ed.dialog = request
  if (request.holdsTurn) turnDialogOpened(ed, request)
  try {
    return await open(stop.signal)
  } finally {
    ed.dismissDialog(request)
  }
}
export function runCommand(ed: EditorState, command: CommandDef) {
  if (command.enabled && !command.enabled(ed.ctx)) return
  // a dialog an earlier command waits on in its turn is replaced, not waited for (Busy)
  if (ed.dialog?.holdsTurn && !ed.busy) closeDialog(ed, 'cancel')
  captureSelection(ed)
  // what is under way (a crop, a transform) is applied first in the command's own turn; the
  // command then acts on its requested layer in the document that leaves (Busy)
  const surface = ed.doc.requestSurface(editing(ed))
  void ed.enqueue(() => command.run(ed.ctx, surface()))
}
