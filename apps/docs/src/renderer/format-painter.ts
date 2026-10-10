// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: share ribbon Format Painter gestures and cancel stale work.
import type { Editor, EditorEvents } from '@tiptap/core'
import type { DocsCommand } from '@gladoffice/docs-core/commands'
import {
  applyPainterFormat,
  pickUpPainterFormat,
  painterWordRangeAt,
  type PainterFormat,
  type PainterSource,
} from '@gladoffice/docs-core/editor/format-painter'

export interface PainterState {
  locked: boolean
}
interface PainterContext {
  editor: Editor
  source(): PainterSource
  canEdit(): boolean
  changed(state: PainterState | null): void
}
interface Stroke extends PainterState {
  format: PainterFormat
  idle: { from: number; to: number }
}

export function createFormatPainter(context: PainterContext) {
  const editor = context.editor
  const dom = editor.view.dom
  const owner = dom.ownerDocument.defaultView!
  let active: Stroke | null = null
  let clipboard: PainterFormat | null = null
  let presses: boolean[] = []
  let disposed = false
  let applying = false
  let downAt: { x: number; y: number } | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let frame: number | null = null
  const enabled = () => !disposed && !editor.isDestroyed && editor.isEditable && context.canEdit()
  const selection = () => ({ from: editor.state.selection.from, to: editor.state.selection.to })
  const clearTimer = () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }
  const clearFrame = () => {
    if (frame !== null) owner.cancelAnimationFrame(frame)
    frame = null
  }
  const cancel = () => {
    const wasActive = !!active
    active = null
    downAt = null
    clearTimer()
    clearFrame()
    dom.classList.remove('doc-painter-cursor')
    if (wasActive) context.changed(null)
  }
  const refresh = () => {
    if (!enabled()) cancel()
  }
  const arm = (locked: boolean) => {
    if (!enabled()) return false
    const format = pickUpPainterFormat(editor, context.source())
    if (!format) return false
    cancel()
    clipboard = format
    active = { format, locked, idle: selection() }
    dom.classList.add('doc-painter-cursor')
    context.changed({ locked })
    return true
  }
  const apply = (format: PainterFormat, from: number, to: number, caret: number | null) => {
    applying = true
    try {
      applyPainterFormat(editor, format, from, to, caret)
    } finally {
      applying = false
    }
    if (active && !editor.isDestroyed) active.idle = selection()
  }
  const brush = (stroke: Stroke, from: number, to: number, caret: number | null) => {
    if (active !== stroke || applying) return
    if (!enabled()) {
      cancel()
      return
    }
    clearTimer()
    if (!stroke.locked) cancel()
    apply(stroke.format, from, to, caret)
  }
  const onMouseDown = (event: MouseEvent) => {
    if (!active || !enabled() || event.button !== 0) return
    downAt = { x: event.clientX, y: event.clientY }
    clearTimer()
    clearFrame()
  }
  const onMouseUp = (event: MouseEvent) => {
    const stroke = active
    const press = downAt
    downAt = null
    if (!stroke || !press) return
    const distance = Math.abs(event.clientX - press.x) + Math.abs(event.clientY - press.y)
    frame = owner.requestAnimationFrame(() => {
      frame = null
      if (active !== stroke) return
      if (!enabled()) {
        cancel()
        return
      }
      const { from, to } = editor.state.selection
      if (from !== to && (from !== stroke.idle.from || to !== stroke.idle.to)) {
        brush(stroke, from, to, null)
        return
      }
      if (distance >= 5) return
      // A blurred editor may not have placed the caret yet; use the press coordinates.
      const hit = editor.view.posAtCoords({ left: press.x, top: press.y })
      if (!hit) return
      const word = painterWordRangeAt(editor.state.doc.resolve(hit.pos))
      if (word) brush(stroke, word.from, word.to, hit.pos)
    })
  }
  const onSelection = () => {
    const stroke = active
    if (!stroke || downAt || applying) return
    clearTimer()
    timer = setTimeout(() => {
      timer = null
      if (active !== stroke) return
      if (!enabled()) {
        cancel()
        return
      }
      const { from, to } = editor.state.selection
      if (from === stroke.idle.from && to === stroke.idle.to) return
      if (from !== to) brush(stroke, from, to, null)
    }, 180)
  }
  const onTransaction = ({ transaction }: EditorEvents['transaction']) => {
    if (!active || applying || !transaction.docChanged) return
    clearTimer()
    clearFrame()
    downAt = null
    // Undo, Redo and other edits invalidate gestures queued against the previous document.
    active = { ...active, idle: selection() }
  }
  const onEscape = (event: KeyboardEvent) => {
    if (!active || event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
    event.preventDefault()
    cancel()
  }
  const dispose = () => {
    if (disposed) return
    disposed = true
    cancel()
    clipboard = null
    presses = []
    dom.removeEventListener('mousedown', onMouseDown)
    dom.removeEventListener('keydown', onEscape, true)
    owner.removeEventListener('mouseup', onMouseUp)
    owner.removeEventListener('keydown', onEscape)
    editor.off('selectionUpdate', onSelection)
    editor.off('transaction', onTransaction)
    editor.off('update', refresh)
    editor.off('destroy', dispose)
  }
  dom.addEventListener('mousedown', onMouseDown)
  // ProseMirror prevents every native Escape, even when no editor command handles it.
  dom.addEventListener('keydown', onEscape, true)
  owner.addEventListener('mouseup', onMouseUp)
  owner.addEventListener('keydown', onEscape)
  editor.on('selectionUpdate', onSelection)
  editor.on('transaction', onTransaction)
  editor.on('update', refresh)
  editor.on('destroy', dispose)

  return {
    enabled,
    state: (): PainterState | null => (active ? { locked: active.locked } : null),
    hasFormat: () => clipboard !== null,
    refresh,
    cancel,
    dispose,
    click() {
      if (!enabled()) return false
      presses = [...presses.slice(-1), !!active]
      if (active) {
        cancel()
        return true
      }
      return arm(false)
    },
    doubleClick() {
      if (!enabled()) return false
      const wasActive = presses[0] ?? !!active
      presses = []
      if (wasActive) {
        cancel()
        return true
      }
      return arm(true)
    },
    copy() {
      if (!enabled()) return false
      clipboard = pickUpPainterFormat(editor, context.source())
      return clipboard !== null
    },
    paste() {
      if (!enabled() || !clipboard) return false
      const { from, to, empty, $from } = editor.state.selection
      if (!empty) {
        apply(clipboard, from, to, null)
        return true
      }
      const word = painterWordRangeAt($from)
      if (!word) return false
      apply(clipboard, word.from, word.to, from)
      return true
    },
  }
}

export function formatPainterCommands(
  painter: ReturnType<typeof createFormatPainter>,
  isMac: boolean,
): DocsCommand[] {
  return [
    {
      id: 'copy-format',
      labelKey: 'ribbonCopyFormat',
      group: 'clipboard',
      enabled: painter.enabled,
      shortcuts: [{ code: 'KeyC', modifier: 'mod', shift: true }],
      run: painter.copy,
    },
    {
      id: 'paste-format',
      labelKey: 'ribbonPasteFormat',
      group: 'clipboard',
      enabled: () => painter.enabled() && painter.hasFormat(),
      shortcuts: [{ code: 'KeyV', modifier: 'mod', shift: true, alt: !isMac }],
      run: painter.paste,
    },
  ]
}
