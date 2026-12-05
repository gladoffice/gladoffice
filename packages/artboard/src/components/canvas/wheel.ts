// SPDX-License-Identifier: Apache-2.0
// The mouse wheel on the canvas (docs/spec/editors/design-editing.md, PowerPoint and Canva
// habits, Pages from the canvas): Ctrl/⌘+wheel zooms about the pointer; at a fit with the
// whole page in view the wheel turns the page, one per notch or swipe; else it scrolls.
import type { Attachment } from 'svelte/attachments'
import { editor, FIT_MARGIN } from '../../store/editorStore.svelte'
import { clamp } from '../../utils/geometry'
import { pageHeight } from '../../utils/pages'
import { preview } from '../responsive/preview.svelte'

/** px per `deltaMode` unit: pixels, lines, pages */
const UNIT = [1, 16, 800]

type Pager = ReturnType<typeof import('@gladoffice/ui/wheel-zoom').createWheelPager>

export const canvasWheel: Attachment<HTMLDivElement> = (el) => {
  // loaded with the first wheel that turns a page: the pager sits in the colour chunk Docs and
  // Sheets open with, which the artboard editor's opening does without (quality.md, budgets)
  let pager: Pager | undefined
  let loading: Promise<Pager> | undefined
  const turn = (p: Pager, delta: number, at: number) => {
    const flip = p.feed(delta, at)
    if (flip) editor.setPageIndex(editor.pageIndex + flip)
  }
  const onWheel = (e: WheelEvent) => {
    e.preventDefault()
    if (e.ctrlKey || e.metaKey) {
      const rect = el.getBoundingClientRect()
      editor.zoomBy(Math.exp(-e.deltaY * 0.0022), {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      })
      return
    }
    // the page as drawn: at a preview width, its laid-out height (0 too), not the desktop one
    const laid = preview.active ? preview.layout?.height : undefined
    const ph = (laid ?? pageHeight(editor.doc, editor.page)) * editor.zoom
    const vh = el.clientHeight
    // a fitted page wholly in view, top and bottom: the wheel turns the page, as PowerPoint's
    if (!e.shiftKey && editor.isFitted() && editor.pan.y >= 0 && editor.pan.y + ph <= vh) {
      const delta = e.deltaY * (UNIT[e.deltaMode] ?? 1)
      if (pager) turn(pager, delta, e.timeStamp)
      else {
        loading ??= import('@gladoffice/ui/wheel-zoom').then((m) => (pager = m.createWheelPager()))
        void loading.then((p) => turn(p, delta, e.timeStamp))
      }
      return
    }
    const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX
    const dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY
    let y = editor.pan.y - dy
    // a page taller than the viewport scrolls like a document: stop at its ends
    if (ph > vh - FIT_MARGIN * 2) y = clamp(y, vh - ph - FIT_MARGIN, FIT_MARGIN)
    editor.pan = { x: editor.pan.x - dx, y }
  }
  el.addEventListener('wheel', onWheel, { passive: false })
  return () => el.removeEventListener('wheel', onWheel)
}
