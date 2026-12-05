// SPDX-License-Identifier: Apache-2.0
// The image editor's pending operations, Undo and Redo, modes, layers and tool choice
// (docs/spec/image-editor.md, Code layout).
import type { Pending } from '../pending'
import type { ModeDef, ToolHandler } from '../tools/context'
import type { ToolId } from '../tools/registry'
import { step, zoomAbout } from '../view'
import { enqueueLayer } from './command-queue.svelte'
import { draw } from './canvas'
import { dropGesture, releaseHeld } from './pointer'
import type { EditorState } from './state.svelte'
import { commitText } from './text.svelte'
import { commitTransform, transformPending } from './transform'

// ---- modes (Liquify's full-canvas mode, Move's Warp) ----
export function enterMode(ed: EditorState, next: ToolHandler) {
  exitMode(ed)
  if (ed.text) void commitText(ed)
  commitTransform(ed)
  ed.mode = { handler: next, saved: ed.handler }
  ed.handler = next
  next.activate?.()
  draw(ed)
}
export function exitMode(ed: EditorState) {
  if (!ed.mode) return
  const { handler: ended, saved } = ed.mode
  ed.mode = null
  ended.deactivate?.()
  ed.handler = saved
  draw(ed)
}
/** a tool's mode button or keys: chooses the tool, then loads and starts the mode */
export async function startMode(ed: EditorState, def: ModeDef) {
  if (ed.mode) return
  if (ed.tool !== def.tool) await choose(ed, def.tool)
  if (ed.tool !== def.tool) return
  ed.loadingTool = true
  try {
    const target = ed.doc.captureTarget()
    await ed.enqueue(async () => {
      const create = await def.load()
      if (ed.tool === def.tool && target() === ed.doc.layer) enterMode(ed, create(ed.ctx))
    })
  } finally {
    ed.loadingTool = false
  }
}

// ---- the layer model (src/layers/, loaded when a document first needs it) ----
export async function layersModel(ed: EditorState) {
  const model = await import('../layers/model')
  model.install(ed.doc)
  // a document with shape layers (a PSD) moves and transforms their geometry (Shape layers); loaded
  // from the editor, not the model, which the AI and the command line load without the editor
  if (ed.doc.layers.some((l) => l.shape)) void import('../shape/layer')
  return model
}
export function selectLayer(ed: EditorState, index: number, target: 'pixels' | 'mask' = 'pixels') {
  const layer = ed.doc.layers[index]
  const select = () => {
    const at = layer ? ed.doc.layers.indexOf(layer) : -1
    if (at < 0) return
    ed.doc.active = at
    ed.doc.target = target
    ed.version++
    draw(ed)
  }
  if (editing(ed) || ed.grab) {
    releaseHeld(ed)
    void ed.enqueue(select)
  } else ed.interact(select)
}
export async function newAdjustmentLayer(ed: EditorState, id: string) {
  captureSelection(ed)
  const surface = ed.doc.captureSurface()
  await ed.enqueue(async () => {
    await layersModel(ed)
    await (await import('../layers/adjustment.svelte')).newAdjustmentLayer(ed.ctx, id, surface)
  })
}

// ---- commands ----
/** an edit that finishPending would apply and close: a mode, the Move frame, a text box or a tool's pending operation */
export function editing(ed: EditorState) {
  return !!ed.mode || !!ed.moving || !!ed.text || !!ed.handler?.pending?.()
}
/** applies what is under way (Save, Export, Apply in the modal) */
export function finishPending(ed: EditorState) {
  const pending = editing(ed)
  const text = ed.text ? commitText(ed, true) : undefined
  commitTransform(ed)
  if (!ed.handler?.pending || ed.handler.pending()) ed.handler?.commit?.()
  exitMode(ed)
  // the selection it leaves, for the commands requested over it (Busy)
  if (pending) ed.doc.noteSettled()
  return text
}
/**
 * Before any other step starts (`doc.settle`): the pending transform and the tool's
 * pending operation are applied, without a question (a mode stays: it has the canvas)
 */
export function settle(ed: EditorState) {
  if (ed.settling) return
  ed.settling = true
  const pending = !!ed.moving || (!ed.mode && !!ed.handler?.pending?.())
  try {
    commitTransform(ed)
    if (!ed.mode && ed.handler?.pending?.()) ed.handler.commit?.()
  } finally {
    ed.settling = false
  }
  if (pending) ed.doc.noteSettled()
}

/** Close a selection outline in its own input turn before capturing the requested mask. */
export function captureSelection(ed: EditorState) {
  if (!ed.mode && (ed.tool === 'lassoPolygon' || ed.tool === 'lassoMagnetic')) {
    ed.queue.input(() => ed.handler?.commit?.())
  }
  return ed.doc.selection
}

/** what Undo and Redo can do now: they follow a pending operation (the Edit menu, the hosts' buttons, the command search) */
export function canStep(ed: EditorState): [undo: boolean, redo: boolean] {
  if (ed.busy) return [false, false]
  const pending = pendingOp(ed)
  return [
    !!pending || ed.queue.pending || ed.doc.history.canUndo,
    pending ? pending.canRedo : ed.queue.pending || ed.doc.history.canRedo,
  ]
}

/**
 * What is pending that Ctrl/⌘+Z steps back through before the history (docs/spec/
 * image-editor.md, Pending operations): the mode, the Move tool's transform or the tool's own
 */
export function pendingOp(ed: EditorState): Pending | null {
  if (ed.mode) {
    const { handler: modal } = ed.mode
    return (
      modal.pending?.() ?? {
        undo: () => {
          modal.cancel?.()
          exitMode(ed)
        },
        redo: () => {},
        canRedo: false,
      }
    )
  }
  // an open text box steps back its own changes (Tools › Text)
  if (ed.text && ed.textEdit) return ed.textEdit.pending()
  return transformPending(ed) ?? ed.handler?.pending?.() ?? null
}
/** a pointer gesture under way (a stroke, an outline, a drag) */
const gesture = (ed: EditorState) =>
  Boolean(ed.pointerTool || ed.stroke || ed.marquee || ed.lasso || ed.patchDrag)
/** Undo and Redo follow a pending operation's adjustments, then the document history. */
function stepHistory(ed: EditorState, direction: 'undo' | 'redo') {
  if (ed.busy) return
  const pending = pendingOp(ed)
  if (pending) {
    if (direction === 'undo' || pending.canRedo) ed.queue.input(() => pending[direction]())
    return draw(ed)
  }
  if (gesture(ed)) {
    if (direction === 'undo') ed.queue.input(() => dropGesture(ed))
    return
  }
  return ed.enqueue(() => ed.doc[direction]())
}
export const undo = (ed: EditorState) => stepHistory(ed, 'undo')
export const redo = (ed: EditorState) => stepHistory(ed, 'redo')

// ---- choosing tools ----
/** another tool: what is pending is applied first, without a question (Pending operations) */
export async function choose(ed: EditorState, next: ToolId) {
  const def = ed.toolDefs.get(next)
  if (!def || ed.mode) return
  ed.lastUsed[def.group] = next
  if (next === ed.tool) return
  const release = releaseHeld(ed)
  if (release) await release
  if (ed.text) void commitText(ed)
  ed.queue.input(() => commitTransform(ed))
  if (ed.handler) {
    // a tool that says what it has pending is committed only when something is
    ed.queue.input(() => {
      if (!ed.handler?.pending || ed.handler.pending()) ed.handler?.commit?.()
    })
    ed.handler.deactivate?.()
  }
  ed.patchDrag = ed.marquee = ed.lasso = null
  ed.tool = next
  ed.handler = null
  if ('builtin' in def) return draw(ed)
  let made = ed.handlers.get(next)
  if (!made) {
    let factory = 'create' in def ? def.create : null
    if ('load' in def) {
      ed.loadingTool = true
      try {
        factory = await def.load()
      } finally {
        ed.loadingTool = false
      }
    }
    if (!factory || ed.tool !== next) return
    made = factory(ed.ctx)
    ed.handlers.set(next, made)
  }
  ed.handler = made
  made.activate?.()
  draw(ed)
}

export function swapColors(ed: EditorState) {
  const { colors } = ed
  ;[colors.foreground, colors.background] = [colors.background, colors.foreground]
}
/** black on white, the start values */
export function resetColors(ed: EditorState) {
  ed.colors.foreground = '#000000'
  ed.colors.background = '#ffffff'
}
/** the digit keys: the tool's opacity (its strength), else the active layer's */
export function setAmount(ed: EditorState, percent: number) {
  const { handler, tool, brush, doc } = ed
  if (handler?.amount?.(percent)) return
  if (!handler && (tool === 'brush' || tool === 'eraser')) brush.opacity = percent
  else if (!handler && tool === 'smudge') brush.strength = percent
  else void enqueueLayer(ed.ctx, (i) => doc.setLayer(i, { opacity: percent / 100 }))
}
export const sizeStep = (size: number) => (size < 10 ? 1 : size < 50 ? 5 : size < 100 ? 10 : 25)
export const zoomBy = (ed: EditorState, dir: 1 | -1) =>
  (ed.view = zoomAbout(ed.view, step(ed.view.zoom, dir), ed.vw / 2, ed.vh / 2))
