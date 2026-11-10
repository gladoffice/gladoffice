// SPDX-License-Identifier: Apache-2.0
/**
 * Dragging page thumbnails to reorder (docs/spec/editors.md, Dragging pages to reorder),
 * shared by the page strip, the slide rail (PagesBar) and the Slide Sorter.
 */
import { editor } from '../../store/editorStore.svelte'
import { movedOrder } from '../../utils/arrange'

type Box = { left: number; top: number; right: number; bottom: number }
/** where a drop lands: before or after thumbnail `index` */
type PageDrop = { index: number; after: boolean }

/**
 * The drop slot for a pointer at `x`, `y`: the thumbnail nearest it across the line of
 * thumbnails (the row of a grid), then along it; its first half drops before it, the
 * second half after. `axis` is the direction the thumbnails run.
 */
export function dropSlot(
  thumbs: { index: number; rect: Box }[],
  x: number,
  y: number,
  axis: 'x' | 'y',
  rtl = false,
): PageDrop | null {
  const gap = (p: number, a: number, b: number) => (p < a ? a - p : p > b ? p - b : 0)
  const along = (r: Box) => (axis === 'x' ? gap(x, r.left, r.right) : gap(y, r.top, r.bottom))
  const across = (r: Box) => (axis === 'x' ? gap(y, r.top, r.bottom) : gap(x, r.left, r.right))
  let best: (typeof thumbs)[number] | undefined
  for (const t of thumbs) {
    if (
      !best ||
      across(t.rect) < across(best.rect) ||
      (across(t.rect) === across(best.rect) && along(t.rect) < along(best.rect))
    )
      best = t
  }
  if (!best) return null
  const r = best.rect
  const past = axis === 'x' ? x > (r.left + r.right) / 2 : y > (r.top + r.bottom) / 2
  return { index: best.index, after: axis === 'x' && rtl ? !past : past }
}

/**
 * One list's drag: `start` on a thumbnail, `over`, `leave` and `drop` on the list. Only a
 * drag of these pages is handled; the line (`drop`) shows only where a drop moves pages.
 */
export class PageDrag {
  /** the pages being dragged, while a drag of pages is on */
  moving = $state.raw<number[] | null>(null)
  drop = $state.raw<PageDrop | null>(null)

  constructor(private axis: () => 'x' | 'y') {}

  start(e: DragEvent, i: number) {
    // a chosen page carries every chosen page; another page goes alone, and is chosen
    if (!editor.chosenPages.includes(i)) editor.choosePage(i, 'only')
    this.moving = editor.chosenPages
    e.dataTransfer?.setData('text/plain', String(i))
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
  }

  over(e: DragEvent, list: HTMLElement) {
    if (!this.moving) return
    const thumbs = [...list.querySelectorAll<HTMLElement>('[data-page-index]')].map((el) => ({
      index: Number(el.dataset.pageIndex),
      rect: el.getBoundingClientRect(),
    }))
    const rtl = getComputedStyle(list).direction === 'rtl'
    const at = dropSlot(thumbs, e.clientX, e.clientY, this.axis(), rtl)
    const slot = at ? at.index + (at.after ? 1 : 0) : -1
    if (!at || !movedOrder(editor.doc.pages.length, this.moving, slot)) {
      this.drop = null
      return
    }
    // a drop here moves pages
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
    if (this.drop?.index !== at.index || this.drop.after !== at.after) this.drop = at
  }

  leave(e: DragEvent, list: HTMLElement) {
    if (!list.contains(e.relatedTarget as Node | null)) this.drop = null
  }

  finish(e: DragEvent) {
    if (this.moving && this.drop) {
      e.preventDefault()
      editor.movePages(this.moving, this.drop.index + (this.drop.after ? 1 : 0))
    }
    this.end()
  }

  end() {
    this.moving = null
    this.drop = null
  }
}

/**
 * The insertion line's place on the thumbnail it belongs to: in the middle of the `gap`
 * (px) before or after it; across a vertical list, upright in a horizontal one.
 */
export function dropLineStyle(drop: PageDrop, axis: 'x' | 'y', gap: number): string {
  const off = `-${gap / 2 + 1}px`
  return axis === 'y'
    ? `left:0;right:0;height:2px;${drop.after ? 'bottom' : 'top'}:${off}`
    : `top:0;bottom:0;width:2px;inset-inline-${drop.after ? 'end' : 'start'}:${off}`
}
