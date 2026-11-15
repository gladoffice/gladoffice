// SPDX-License-Identifier: Apache-2.0
// The scroll module's page half (docs/spec/motion.md, 9.11): `artboardScroll` puts the
// pure functions of `scrollMath` (./scroll) on an exported page; it reaches the DOM, so it
// lives outside the model layer (docs/spec/architecture.md, Artboard layers).
import type { Player } from './player'
import { scrollMath } from './scroll'
import type { Timeline } from './timeline'

interface Scroll {
  /** measure for scale `k` (on load and resize): the page grows; returns by how much (page px) */
  fit(k: number): number
  /** a point of the page as designed, on the page as scrolled (page px); with the viewport's
   * top `v` (page px), where it is then */
  at(y: number, v?: number): number
}

/**
 * Puts the scroll module's steps (`timeline.scrub`, `timeline.pins`) on the page inside
 * `frame`: on fit it grows the page by its pins and places what is below them lower; on each
 * scroll (one read a frame) it moves pinned sections and sticking elements, sets the
 * scrubbed animations' time (from `player`), writes counted text and the page's colour.
 *
 * Self-contained on purpose: it is serialized with toString() into exported HTML, so it
 * must not reference anything outside its own body (`math` is `scrollMath`).
 */
export function artboardScroll(
  frame: HTMLElement,
  player: Player,
  timeline: Timeline,
  math: typeof scrollMath,
): Scroll {
  const page = frame.querySelector('[data-artboard-page]') as HTMLElement | null
  const H = page ? parseFloat(page.style.height) || 0 : 0
  const bg = page ? page.style.background : ''
  const pins = timeline.pins || []
  const steps = timeline.scrub || []
  const nodes = (id: string): HTMLElement[] =>
    Array.prototype.filter.call(
      frame.querySelectorAll('[data-el-id]'),
      (n: HTMLElement) => n.getAttribute('data-el-id') === id,
    )
  const items = steps.map((s) => {
    const own = nodes(s.id)
    let text: Text | null = null
    let was = ''
    if (s.count && own[0]) {
      const walker = document.createTreeWalker(own[0], 4)
      for (let n = walker.nextNode(); n && !text; n = walker.nextNode())
        if ((n as Text).data.indexOf(s.count.number) >= 0) text = n as Text
      if (text) was = text.data
    }
    // a step may move only its parts (a scrubbed draw-on's stroke)
    return { s, own, anims: s.kf || s.parts ? player.animations(s) : [], text, was }
  })
  const themes = steps.filter((s) => s.color)
  if (page && themes.length && !themes.some((s) => s.blend))
    page.style.transition = 'background-color 1.1s'
  const pinned = pins.map((p) => nodes(p.id))
  /** the elements below the pins, their own places, and the pins above each (they move with them) */
  const moved = new Map<HTMLElement, { top: number; pins: number[]; y?: number }>()
  pins.forEach((p, j) => {
    for (const id of p.below || [])
      for (const n of nodes(id)) {
        const m = moved.get(n) || { top: parseFloat(n.style.top) || 0, pins: [] }
        m.pins.push(j)
        moved.set(n, m)
      }
  })
  let m = math(pins, innerHeight, H)
  let k = 1
  let top = 0
  let queued = 0
  const down = (n: HTMLElement, y: number) => (n.style.translate = y ? '0px ' + y + 'px' : '')
  const scrolled = () => {
    queued = 0
    const v = (scrollY - top) / k
    pins.forEach((_, j) => {
      for (const n of pinned[j]!) down(n, m.pinY(j, v))
    })
    moved.forEach((x, n) => {
      let y = x.top
      for (const j of x.pins) y += m.pinY(j, v)
      if (x.y !== y) n.style.top = (x.y = y) + 'px'
    })
    for (const it of items) {
      const s = it.s
      if (s.stick) for (const n of it.own) down(n, m.stickY(s, v))
      if (!s.w || s.color) continue
      const p = m.progress(s, v)
      for (const a of it.anims) a.currentTime = p * s.duration
      if (it.text && s.count) {
        const f = s.count.frames
        const i = it.was.indexOf(s.count.number)
        it.text.data =
          it.was.slice(0, i) +
          f[Math.round(p * (f.length - 1))] +
          it.was.slice(i + s.count.number.length)
      }
    }
    if (page && themes.length) page.style.background = m.theme(themes, v) || bg
  }
  addEventListener(
    'scroll',
    () => {
      if (!queued) queued = requestAnimationFrame(scrolled)
    },
    { passive: true },
  )
  return {
    fit(scale) {
      k = scale
      m = math(pins, innerHeight / k, H)
      top = frame.getBoundingClientRect().top + scrollY
      if (page) page.style.height = H + m.extra + 'px'
      scrolled()
      return m.extra
    },
    at: (y, v) => m.at(y, v),
  }
}

/** the scroll module's source, embedded in exported HTML when a page uses it */
export const SCROLL_SOURCE = `var scrollMath = ${scrollMath.toString()};
var artboardScroll = ${artboardScroll.toString()};`
