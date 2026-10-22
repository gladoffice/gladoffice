// SPDX-License-Identifier: Apache-2.0
// The scroll module of exported websites (docs/spec/motion.md, 9.11): pinned sections,
// sticking elements, scrubbed steps, values and page colours, all as pure functions of the
// viewport (`scrollMath`), which the sampler shares; `artboardScroll` puts them on the page.
import type { Player } from './player'
import type { Step, Timeline } from './timeline'

/** a pinned section: where it is (page px) and how long it stays, `d + dv·vh` page px */
export interface Pin {
  id: string
  top: number
  height: number
  d: number
  dv: number
  /**
   * the page's elements below it, at any depth (and those reaching below it from above),
   * which move down with it (docs/spec/motion.md, 9.24)
   */
  below?: string[]
}

export type ScrollMath = ReturnType<typeof scrollMath>

/**
 * The scroll positions of a page with these pins, for a viewport `vh` page px tall; `v`
 * is the viewport's top on the page as scrolled (page px). With the page's height as
 * designed `H`, a window that would end below the last scroll position ends there, so at
 * the end of the page every step is at its end (docs/spec/motion.md, 9.21).
 *
 * Self-contained on purpose: it is serialized with toString() into exported HTML.
 */
export function scrollMath(pins: Pin[], vh: number, H?: number) {
  const D = pins.map((p) => p.d + p.dv * vh)
  let extra = 0
  for (const d of D) extra += d
  const clamp = (n: number) => (n > 0 ? (n < 1 ? n : 1) : 0)
  /**
   * a point of the page as designed, on the page as scrolled: after the pins above it; with
   * the viewport's top `v`, where it is then (a pin carries what follows it, 9.24)
   */
  const at = (y: number, v?: number): number => {
    let out = y
    pins.forEach((p, i) => {
      if (p.top + p.height <= y) out += v == null ? D[i]! : pinY(i, v)
    })
    return out
  }
  /** how far pin `j` has carried its section down */
  const pinY = (j: number, v: number) => {
    const t = v - at(pins[j]!.top)
    return t > 0 ? Math.min(t, D[j]!) : 0
  }
  /** a step's progress over its window (or its slice of its pin) */
  const progress = (s: Pick<Step, 'w' | 'pin'>, v: number) => {
    const w = s.w
    if (!w) return 0
    let a: number
    let b: number
    let q = v
    if (s.pin != null) {
      // a pin's slice in its progress; `w[1]` viewports before it (a first slice playing
      // while the section comes in, 9.19) are progress below 0
      const d = D[s.pin]!
      const t = v - at(pins[s.pin]!.top)
      q = d ? (t < d ? t : d) / d : 0
      a = d ? w[0] + (w[1] * vh) / d : w[0]
      b = w[2]
    } else {
      a = at(w[0] + w[1] * vh)
      b = at(w[2] + w[3] * vh)
      const last = H ? H + extra - vh : b
      if (b > last) {
        b = last
        if (a > b) a = b
      }
    }
    return b > a ? clamp((q - a) / (b - a)) : q >= a ? 1 : 0
  }
  /** how far a sticking step has moved down with the viewport */
  const stickY = (s: Pick<Step, 'stick'>, v: number) => {
    const a = at(s.stick![0])
    const t = v - a
    return t > 0 ? Math.min(t, at(s.stick![1]) - a) : 0
  }
  const rgb = (c: string) => {
    const h = c.length < 5 ? c.replace(/\w/g, '$&$&') : c
    return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
  }
  /**
   * the page's colour (null: its own) from theme steps in order down the page, each one
   * taken when its window ends (its section's top at the viewport's centre, by the page's
   * end at the latest) and with `blend` mixed in over its window
   */
  const theme = (steps: Pick<Step, 'w' | 'color' | 'blend'>[], v: number): string | null => {
    let out: string | null = null
    for (const s of steps) {
      const k = progress(s, v)
      if (k >= 1) {
        out = s.color!
        continue
      }
      if (s.blend && out && k > 0) {
        const x = rgb(out)
        const y = rgb(s.color!)
        out = 'rgb(' + x.map((n, i) => Math.round(n + (y[i]! - n) * k)).join(',') + ')'
      }
      break
    }
    return out
  }
  return { D, extra, at, pinY, progress, stickY, theme }
}

export interface Scroll {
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

/** does a page's (reduced) timeline need the scroll module */
export const scrollNeeded = (t: Pick<Timeline, 'scrub' | 'pins'>) =>
  !!(t.scrub?.length || t.pins?.length)

/** the Animate pane's simulated scroll: page px a second, from the page's top */
const SPEED = 600

/**
 * The scroll module's scrubbed steps as the editor previews them (docs/spec/motion.md, 9.11):
 * the page scrolls from its top at 600 px/s with a viewport `vh` page px tall, and each
 * step plays over the time its window takes, in order of start (sticks and pins need a
 * real viewport and are left out). Delays are as in an auto group.
 */
export function simulatedScroll(
  timeline: Timeline,
  vh: number,
  keep: (s: Step) => boolean = () => true,
): Step[] {
  const pins = timeline.pins ?? []
  const m = scrollMath(pins, vh)
  const timed = (timeline.scrub ?? []).flatMap((s) => {
    // a step may move only its parts (a scrubbed draw-on's stroke, 9.21)
    if (!s.w || s.color || (!s.kf && !s.count && !s.parts) || !keep(s)) return []
    let a: number
    let b: number
    if (s.pin != null) {
      // a first slice starts `w[1]` viewports before the pin (the section's arrival, 9.21)
      const start = m.at(pins[s.pin]!.top)
      a = start + s.w[0] * m.D[s.pin]! + s.w[1] * vh
      b = start + s.w[2] * m.D[s.pin]!
    } else {
      a = m.at(s.w[0] + s.w[1] * vh)
      b = m.at(s.w[2] + s.w[3] * vh)
    }
    a = Math.max(0, a)
    const start = (a / SPEED) * 1000
    const duration = Math.max(1, ((Math.max(a, b) - a) / SPEED) * 1000)
    return [{ ...s, start, duration, hold: true as const }]
  })
  timed.sort((x, y) => x.start - y.start)
  let prev = 0
  return timed.map(({ start, ...s }) => {
    const step = { ...s, delay: start - prev }
    prev = start
    return step
  })
}

/** an auto group with the page's simulated scroll played alongside it, in order of start */
export function withSimulatedScroll(timeline: Timeline, vh: number): Timeline {
  const sim = simulatedScroll(timeline, vh)
  if (!sim.length) return timeline
  const starts = (steps: Step[]) => {
    let at = 0
    return steps.map((s) => ({ s, at: (at += s.delay) }))
  }
  const all = [...starts(timeline.auto), ...starts(sim)].sort((x, y) => x.at - y.at)
  let prev = 0
  const auto = all.map(({ s, at }) => {
    const step = { ...s, delay: at - prev }
    prev = at
    return step
  })
  return { ...timeline, auto }
}
