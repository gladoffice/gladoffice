// SPDX-License-Identifier: Apache-2.0
// Run pictures at Docs' first open (docs-picture-tab-ui.md): a click selects one at once, while
// its resize handles (run-picture-handles.ts) and its move (run-picture-move.ts) load on first
// use, out of the first open (quality.md, Budgets). A failed load costs only that resize or move.
import { Extension } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { NodeSelection, Plugin } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { isEditableRunPicture, selectedPicture } from '../run-picture'
import { findFloatImageAt, runPicturePos } from './pictures'

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}
// Word's nudge: a tenth of an inch, a pixel with Alt
const NUDGE_PX = 9.6

export const floatingRunPicture = (node: PmNode | null | undefined) =>
  !!node && isEditableRunPicture(node) && !!node.attrs.wrap

export const zoomOf = (el: Element) => {
  const zoomEl = el.closest('.doc-zoom')
  return zoomEl ? parseFloat(getComputedStyle(zoomEl).zoom || '1') || 1 : 1
}

export const imgAt = (view: EditorView, pos: number) => {
  const dom = view.nodeDOM(pos)
  if (!(dom instanceof HTMLElement)) return null
  return dom.matches('img') ? dom : dom.querySelector<HTMLElement>('img')
}

// the picture is taken now: by the time the move loads, another may be selected
function moveBy(view: EditorView, dx: number, dy: number, target: { pos: number; node: PmNode }) {
  import('./run-picture-move').then(
    (m) => void (view.isDestroyed || m.moveBy(view, dx, dy, false, target)),
    () => {},
  )
}

/** the same for the text box and header editors, whose pictures are run pictures too */
export const RunPictureExtension = Extension.create({
  name: 'runPicture',
  addProseMirrorPlugins: () => [runPicturePlugin()],
})

export function runPicturePlugin(): Plugin {
  return new Plugin({
    view(view) {
      let handles: { update(): void; destroy(): void } | undefined
      let loading = false
      let gone = false
      // the paragraph indents a run picture's drawing takes off, from the move's code once a
      // run picture is drawn (run-picture-move.ts)
      let indents: ((view: EditorView) => void) | null | undefined
      const update = () => {
        if (indents) indents(view)
        else if (indents === undefined && view.dom.querySelector('.doc-inline-img')) {
          indents = null
          import('./run-picture-move').then(
            (m) => {
              indents = m.syncIndents
              if (!gone && !view.isDestroyed) m.syncIndents(view, true)
            },
            () => (indents = undefined),
          )
        }
        if (handles) return handles.update()
        const picture = selectedPicture(view.state)
        if (loading || !view.editable || picture?.node.type.name !== 'docInlineImage') return
        loading = true
        import('./run-picture-handles').then(
          (m) => {
            if (!gone && !view.isDestroyed) handles = m.runPictureHandles(view)
          },
          () => (loading = false),
        )
      }
      update()
      return {
        update,
        destroy() {
          gone = true
          handles?.destroy()
        },
      }
    },
    props: {
      handleKeyDown(view, event) {
        const step = ARROWS[event.key]
        if (!step || event.ctrlKey || event.metaKey || event.shiftKey) return false
        const picture = selectedPicture(view.state)
        if (!picture || !floatingRunPicture(picture.node) || !imgAt(view, picture.pos)) return false
        const px = (event.altKey ? 1 : NUDGE_PX) * zoomOf(view.dom)
        moveBy(view, step[0] * px, step[1] * px, picture)
        return true
      },
      handleDOMEvents: {
        mousedown(view, event) {
          if (event.button !== 0 || !view.editable) return false
          const target = event.target as HTMLElement
          const direct = target.closest<HTMLElement>('img.doc-inline-img')
          // a behind-text picture is grabbed where no glyph is hit
          const under = direct ? null : findFloatImageAt(event.clientX, event.clientY)
          const img = direct ?? (under?.matches('img') ? under : null)
          const pos = img ? runPicturePos(view, img) : -1
          if (!img || pos < 0) return false
          const node = view.state.doc.nodeAt(pos)
          // a picture in line with text keeps ProseMirror's own click
          if (direct && !floatingRunPicture(node)) return false
          event.preventDefault()
          view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)))
          view.focus()
          if (!floatingRunPicture(node)) return true
          const [x0, y0, zoom, prior] = [
            event.clientX,
            event.clientY,
            zoomOf(img),
            img.style.transform,
          ]
          const onMove = (e: MouseEvent) => {
            img.style.transform =
              `translate(${(e.clientX - x0) / zoom}px, ${(e.clientY - y0) / zoom}px) ${prior}`.trim()
          }
          const onUp = (e: MouseEvent) => {
            window.removeEventListener('mousemove', onMove)
            window.removeEventListener('mouseup', onUp)
            img.style.transform = prior
            const at = runPicturePos(view, img)
            const dragged = at < 0 ? null : view.state.doc.nodeAt(at)
            if (dragged && Math.abs(e.clientX - x0) + Math.abs(e.clientY - y0) > 3)
              moveBy(view, e.clientX - x0, e.clientY - y0, { pos: at, node: dragged })
          }
          window.addEventListener('mousemove', onMove)
          window.addEventListener('mouseup', onUp)
          return true
        },
      },
    },
  })
}
