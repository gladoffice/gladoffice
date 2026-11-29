// SPDX-License-Identifier: Apache-2.0
/**
 * A road website's sections as its boards (docs/spec/fly-through.md, 2.5): where each stop's
 * rest ends on the scroll, and the transform that holds a section in the viewport at its plane.
 * Only the road's runtime (`./road.ts`) brings this module, so the other runtimes stay small.
 */
import type { PlaneShot } from '../kind'

/** a section as the runtime measures it, without the transform it lays on it */
export interface SectionBox {
  /** its top on the page (scroll px) */
  top: number
  /** its left in the viewport (px) */
  left: number
  /** its height in viewport px */
  height: number
  /** viewport px per layout px (a page scaled to the viewport's width; 1 when laid out by CSS) */
  scale: number
}

/**
 * The scroll at which each stop's rest ends: a section taller than the viewport rests while its
 * extra height scrolls past, never past the next stop's top or the end of the scroll
 */
export function restEnds(
  tops: readonly number[],
  heights: readonly number[],
  view: number,
  max: number,
): number[] {
  return tops.map((top, i) =>
    Math.max(top, Math.min(top + Math.max(0, heights[i]! - view), tops[i + 1] ?? max, max)),
  )
}

const px = (v: number) => `${Math.round(v * 100) / 100}px`

/**
 * The CSS transform (origin 0 0) of a section at `scroll` whose stop is reached at `top` and
 * rests until `end`: held in the viewport (its top at the viewport's top, or where its rest has
 * scrolled it) and carrying `plane`, a frame-sized plane's transform about the viewport's middle
 */
export function boardTransform(
  box: SectionBox,
  top: number,
  end: number,
  scroll: number,
  frame: { width: number; height: number },
  plane: string,
): string {
  // the section's height scrolled past the viewport's top during its rest
  const rested = Math.min(Math.max(scroll - top, 0), end - top)
  const lift = scroll - box.top - rested
  const ox = frame.width / 2 - box.left
  const oy = rested + frame.height / 2
  const s = box.scale
  const body = `translate(${px(ox)}, ${px(lift + oy)}) ${plane} translate(${px(-ox)}, ${px(-oy)})`
  return s === 1 ? body : `scale(${1 / s}) ${body} scale(${s})`
}

/** a road website's sections laid out as its boards, for the scroll runtime (2.5) */
export interface SiteBoards {
  /** the sections back in flow, as the page wrote them */
  unlay(): void
  /** measured with the sections in flow: each stop's rest end, kept for `lay` */
  ends(tops: readonly number[], max: number): number[]
  /** the sections in `shots` held in the viewport at their planes, the others hidden */
  lay(shots: readonly PlaneShot[], scroll: number): void
}

/** the boards of `sections` (in stop order) on the page of `win` */
export function siteBoards(sections: readonly HTMLElement[], win: Window): SiteBoards {
  const own = sections.map((el) => el.style.opacity)
  let boxes: SectionBox[] = []
  let tops: readonly number[] = []
  let ends: number[] = []
  return {
    unlay() {
      sections.forEach((el, i) => {
        for (const k of ['transform', 'transform-origin', 'visibility', 'z-index'])
          el.style.removeProperty(k)
        el.style.opacity = own[i]!
      })
    },
    ends(at, max) {
      tops = at
      boxes = sections.map((el) => {
        const r = el.getBoundingClientRect()
        const scale = el.offsetWidth ? r.width / el.offsetWidth : 1
        return { top: r.top + win.scrollY, left: r.left, height: r.height, scale }
      })
      ends = restEnds(
        tops,
        boxes.map((b) => b.height),
        win.innerHeight,
        max,
      )
      return ends
    },
    lay(shots, scroll) {
      const frame = { width: win.innerWidth, height: win.innerHeight }
      sections.forEach((el, i) => {
        const shot = shots.find((p) => p.index === i)
        if (!shot) {
          el.style.visibility = 'hidden'
          return
        }
        el.style.removeProperty('visibility')
        el.style.transformOrigin = '0 0'
        el.style.transform = boardTransform(
          boxes[i]!,
          tops[i]!,
          ends[i]!,
          scroll,
          frame,
          shot.transform,
        )
        el.style.opacity = String((own[i] === '' ? 1 : Number(own[i])) * shot.opacity)
        el.style.zIndex = String(shot.z)
      })
    },
  }
}
