// SPDX-License-Identifier: Apache-2.0
import { Extension } from '@tiptap/core'
import { AllSelection, Plugin, TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

/** a focus this soon after a press is the press's (a touch focuses on release) */
const PRESS_FOCUS_MS = 1000

/**
 * Focus coming back without a press (a dialog closing, Tab, a script): put the editor's
 * selection back on the page at once. While the editor was not focused ProseMirror redrew
 * nodes (a late pagination pass's page gaps) without writing its selection to the page, so
 * the page selection may be collapsed or moved; ProseMirror restores it only 20 ms after the
 * focus, and a page read before that would take the stale one into the state.
 */
function writeSelectionToPage(view: EditorView): void {
  const sel = view.state.selection
  if (!(sel instanceof TextSelection || sel instanceof AllSelection)) return
  const page = view.dom.ownerDocument.getSelection()
  if (!page) return
  try {
    const at = (node: Node | null, offset: number) =>
      node && view.dom.contains(node) ? view.posAtDOM(node, offset) : -1
    if (
      at(page.anchorNode, page.anchorOffset) === sel.anchor &&
      at(page.focusNode, page.focusOffset) === sel.head
    )
      return
    // in a text node where one touches the position, as ProseMirror places it (Go To
    // targets at a paragraph start are read from the text, not from the paragraph element)
    const textAt = (pos: number) => {
      const after = view.domAtPos(pos, 1)
      if (after.node.nodeType === Node.TEXT_NODE) return after
      const before = view.domAtPos(pos, -1)
      return before.node.nodeType === Node.TEXT_NODE ? before : after
    }
    const anchor = textAt(sel.anchor)
    const head = textAt(sel.head)
    page.setBaseAndExtent(anchor.node, anchor.offset, head.node, head.offset)
    // the page now holds the editor's own selection: nothing new to read from it
    ;(
      view as unknown as { domObserver?: { setCurSelection?: () => void } }
    ).domObserver?.setCurSelection?.()
  } catch {
    // positions the page cannot hold: ProseMirror's own restore follows
  }
}

/**
 * Keep the caret a mouse press places when that press also focuses the editor.
 *
 * When the editor gains focus, ProseMirror restores its own (previous) selection about
 * 20 ms later unless it has read a newer one from the page by then. Firefox reports a
 * press's selection only when the button is released, so a press that focuses the
 * editor, or follows a focus whose restore has not run yet, lands at the old caret.
 * A focus no press caused writes the editor's selection to the page at once instead
 * (writeSelectionToPage).
 */
export const PressSelectionSync = Extension.create({
  name: 'pressSelectionSync',
  addProseMirrorPlugins() {
    // ProseMirror's restore runs 20 ms after the editor gains focus; timers fire in
    // order, so this flag stays up until that restore has run.
    let restorePending = false
    let restoreTimer: ReturnType<typeof setTimeout> | undefined
    const followPress = (view: EditorView, event: MouseEvent) => {
      if (event.detail > 1 || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey)
        return
      const hit = view.posAtCoords({ left: event.clientX, top: event.clientY })
      if (!hit) return
      const { doc } = view.state
      const inside = hit.inside >= 0 ? doc.nodeAt(hit.inside) : null
      if (inside?.isAtom || !doc.resolve(hit.pos).parent.inlineContent) return
      // A press inside the current range may start dragging it; leave that to the browser.
      const { empty, from, to, head } = view.state.selection
      if (empty ? head === hit.pos : hit.pos >= from && hit.pos <= to) return
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(doc, hit.pos)).setMeta('pointer', true),
      )
    }
    // when the last press began: a focus that follows it is the press's own
    let pressedAt = -Infinity
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            pointerdown() {
              pressedAt = Date.now()
              return false
            },
            focus(view) {
              restorePending = true
              clearTimeout(restoreTimer)
              restoreTimer = setTimeout(() => (restorePending = false), 40)
              if (Date.now() - pressedAt > PRESS_FOCUS_MS) writeSelectionToPage(view)
              return false
            },
            mousedown(view, event) {
              if (event.button !== 0) return false
              // A focus restore is already queued: move the selection to the press so the
              // restore keeps it, wherever the press's own selection report lands.
              if (restorePending) followPress(view, event)
              // A press that focuses the editor queues the restore after this timer, so
              // announcing the press's selection here lets ProseMirror read it first.
              const document = view.dom.ownerDocument
              setTimeout(() => {
                if (!view.isDestroyed) document.dispatchEvent(new Event('selectionchange'))
              }, 0)
              return false
            },
          },
        },
      }),
    ]
  },
})
