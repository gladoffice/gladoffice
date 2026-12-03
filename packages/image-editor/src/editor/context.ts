// SPDX-License-Identifier: Apache-2.0
// What the image editor's tools, commands and panels get (`ToolContext`), and its dialogs
// (docs/spec/image-editor.md, Code layout).
import type { CommandDef, ToolContext } from '../tools/context'
import { draw, recomposite } from './canvas'
import { quiesce } from './pointer'
import { choose, enterMode, exitMode, pendingOp, redo, settle, undo } from './commands'
import { endPress, hexRgb, select, setSelection } from './select'
import type { EditorState } from './state.svelte'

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
    quiesce: (owner, trackedInput) => {
      // The dab or outline is complete. Its worker can queue behind a command that
      // forced this release. The pointer dispatcher still tracks the whole release.
      if (trackedInput === 'release') endPress(ed)
      return quiesce(ed, owner, { earlier: trackedInput && [...ed.pending] })
    },
    track: ed.track,
    release: (owner) => {
      ed.release(owner)
      // the stoppable job ends with the last hold
      if (!ed.busy) ed.longJob = null
    },
    cancellable: ed.cancellable,
    percent: ed.percent,
    select: (mask, mode, label) => select(ed, mask, mode, label),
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
      ed.dialog?.replaced?.()
      ed.dialog = {
        component: component as unknown as NonNullable<EditorState['dialog']>['component'],
        props,
        replaced: options?.replaced,
      }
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
    chooseTool: (id) => void choose(ed, id),
    enterMode: (next) => enterMode(ed, next),
    exitMode: () => exitMode(ed),
    setLastFilter: (run) => {
      ed.lastFilter = run
    },
  }
}

/** Enter or Escape in a command's dialog: its `ok` or `cancel`, then it closes */
export function closeDialog(ed: EditorState, how: 'ok' | 'cancel') {
  ed.dialogApi?.[how]?.()
  ed.dialog = null
}
export function runCommand(ed: EditorState, command: CommandDef) {
  if (command.enabled && !command.enabled(ed.ctx)) return
  settle(ed)
  void command.run(ed.ctx)
}
