// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: extract framework-free canvas thumbnail snapshots.
/** page paper edges in unzoomed canvas px, measured from the live page gaps */
export interface ThumbPage {
  top: number
  height: number
}

interface ThumbBlock {
  el: HTMLElement
  top: number
  left: number
  width: number
  height: number
}

export interface ThumbSnapshot {
  pageW: number
  pages: ThumbPage[]
  blocks: ThumbBlock[]
  /** the canvas' page-geometry custom properties, so clones lay out like the page */
  vars: string
}

const FALLBACK_PAGE_H = 1056

/**
 * Word's Pages tab reads the printed pages; ours reads the canvas: every non-carry
 * page gap ends one paper and starts the next, so the thumbnails show exactly what
 * the canvas shows (in-table cuts and mid-paragraph breaks included).
 */
export function snapshotPages(pm: HTMLElement, zoom: number): ThumbSnapshot | null {
  const wrap = pm.closest<HTMLElement>('.page-wrap')
  const docZoom = wrap?.parentElement
  if (!wrap || !docZoom || zoom <= 0) return null
  const wrapRect = wrap.getBoundingClientRect()
  if (wrapRect.width === 0) return null
  const pageW = wrapRect.width / zoom
  const pageH =
    parseFloat(getComputedStyle(docZoom).getPropertyValue('--page-h')) || FALLBACK_PAGE_H
  const starts = [0]
  const ends: number[] = []
  for (const gap of pm.querySelectorAll<HTMLElement>('.page-gap:not(.page-gap-carry)')) {
    const r = gap.getBoundingClientRect()
    if (r.height === 0) continue
    const cs = getComputedStyle(gap)
    const mb = parseFloat(cs.getPropertyValue('--gap-mb')) || 0
    const mt = parseFloat(cs.getPropertyValue('--gap-mt')) || 0
    ends.push((r.top - wrapRect.top) / zoom + mb)
    starts.push((r.bottom - wrapRect.top) / zoom - mt)
  }
  ends.push(starts[starts.length - 1] + pageH)
  const pages = starts.map((top, i) => ({ top, height: Math.max(1, ends[i] - top) }))
  const blocks: ThumbBlock[] = []
  for (const el of Array.from(pm.children) as HTMLElement[]) {
    const r = el.getBoundingClientRect()
    if (r.height === 0 || r.width === 0) continue
    blocks.push({
      el,
      top: (r.top - wrapRect.top) / zoom,
      left: (r.left - wrapRect.left) / zoom,
      width: r.width / zoom,
      height: r.height / zoom,
    })
  }
  const vars = (docZoom.getAttribute('style') ?? '')
    .split(';')
    .filter((d) => d.trim().startsWith('--'))
    .join(';')
  return { pageW, pages, blocks, vars }
}

/** index of the page whose paper contains canvas y */
export function pageIndexAtY(pages: ThumbPage[], y: number): number {
  let idx = 0
  for (let i = 1; i < pages.length; i++) if (pages[i].top <= y) idx = i
  return idx
}
