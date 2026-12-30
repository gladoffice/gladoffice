// SPDX-License-Identifier: Apache-2.0
import { Extension } from '@tiptap/core'
import { Plugin, TextSelection, type Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { isComposing } from '@gladoffice/ui/composing'

/**
 * Keep the caret a mouse press places when that press also focuses the editor.
 *
 * When the editor gains focus, ProseMirror restores its own (previous) selection about
 * 20 ms later unless it has read a newer one from the page by then. Firefox reports a
 * press's selection only when the button is released, so a press that focuses the
 * editor, or follows a focus whose restore has not run yet, lands at the old caret.
 */
export const PressSelectionSync = Extension.create({
  name: 'pressSelectionSync',
  addProseMirrorPlugins() {
    // ProseMirror's restore runs 20 ms after the editor gains focus; timers fire in
    // order, so this flag stays up until that restore has run.
    let restorePending = false
    let restoreTimer: ReturnType<typeof setTimeout> | undefined
    /** the press whose selection ProseMirror has not read from the page yet */
    let unread: { view: EditorView; event: MouseEvent } | undefined
    /** where a press puts the caret; null when that is the browser's to say */
    const placeOf = (view: EditorView, event: MouseEvent): number | null => {
      if (event.detail > 1 || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey)
        return null
      const hit = view.posAtCoords({ left: event.clientX, top: event.clientY })
      if (!hit) return null
      const { doc } = view.state
      const inside = hit.inside >= 0 ? doc.nodeAt(hit.inside) : null
      if (inside?.isAtom || !doc.resolve(hit.pos).parent.inlineContent) return null
      // A press inside the current range may start dragging it; leave that to the browser.
      const { empty, from, to, head } = view.state.selection
      return (empty ? head === hit.pos : hit.pos >= from && hit.pos <= to) ? null : hit.pos
    }
    const caretAt = (tr: Transaction, pos: number) =>
      tr.setSelection(TextSelection.near(tr.doc.resolve(pos))).setMeta('pointer', true)
    return [
      new Plugin({
        // A redraw that changes the document (pagination, a note's number) before the press is
        // read would write the old caret back to the page: it takes the press along.
        appendTransaction(transactions, _, state) {
          if (!unread || !transactions.some((tr) => tr.docChanged)) return null
          if (transactions.some((tr) => tr.selectionSet)) return null
          // a handle or a picture that takes the press itself prevents the browser's part
          const place = unread.event.defaultPrevented ? null : placeOf(unread.view, unread.event)
          unread = undefined
          if (place === null) return null
          return caretAt(
            state.tr,
            transactions.reduce((pos, tr) => tr.mapping.map(pos), place),
          )
        },
        // A busy browser runs a waiting key before the `selectionchange` of the click it follows:
        // Backspace would then delete at the old caret. The state takes the browser's selection
        // first, on the window, as Docs' own shortcuts listen there too; and at the release, as
        // a redraw before that `selectionchange` would put the old caret back on the page.
        view(view) {
          const { domObserver } = view as unknown as { domObserver: { flush(): void } }
          const read = (event: Event & { isComposing?: boolean }) => {
            if (!view.composing && !isComposing(event)) domObserver.flush()
            unread = undefined
          }
          const types = ['mouseup', 'keydown', 'beforeinput', 'paste', 'cut', 'copy']
          for (const type of types) window.addEventListener(type, read, true)
          return {
            destroy() {
              for (const type of types) window.removeEventListener(type, read, true)
            },
          }
        },
        props: {
          handleDOMEvents: {
            focus() {
              restorePending = true
              clearTimeout(restoreTimer)
              restoreTimer = setTimeout(() => (restorePending = false), 40)
              return false
            },
            mousedown(view, event) {
              if (event.button !== 0) return false
              // A focus restore is already queued: move the selection to the press so the
              // restore keeps it, wherever the press's own selection report lands.
              const place = restorePending ? placeOf(view, event) : null
              if (place !== null) view.dispatch(caretAt(view.state.tr, place))
              const press = (unread = { view, event })
              // A press that focuses the editor queues the restore after this timer, so
              // announcing the press's selection here lets ProseMirror read it first.
              const document = view.dom.ownerDocument
              setTimeout(() => {
                if (unread === press) unread = undefined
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
