// SPDX-License-Identifier: Apache-2.0
// Scroll motion on pages laid out by CSS (docs/spec/auto-layout.md, Scroll motion): pins
// are `position: sticky` in a taller wrapper (the export's markup and CSS); this progressive
// enhancement drives the scrubbed and parallax animations from live positions. It reads
// boxes and writes only animation time, `transform` (sticking) and the page's colour: never
// a size or a position (docs/spec/auto-layout.md, Pure CSS layout).
import type { Player } from './player'
import type { Step, Timeline } from './timeline'

/**
 * Self-contained on purpose: it is serialized with toString() into exported HTML.
 * `inner` holds the page (`.al-page`); top-level sections carry `data-al-y`, their top as
 * designed (page px), and pinned sections sit in `.al-pin[data-pin=j]` wrappers.
 */
export function artboardFlowScroll(inner: HTMLElement, player: Player, timeline: Timeline): void {
  const page = inner.querySelector('.al-page') as HTMLElement | null
  if (!page) return
  const below = (w: number) =>
    typeof matchMedia === 'function' && matchMedia('(max-width:' + w + 'px)').matches
  const fine = typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches
  const View = (globalThis as unknown as { ViewTimeline?: new (o: object) => AnimationTimeline })
    .ViewTimeline
  // ids are matched by value: an id with a quote never builds a selector that throws
  const ids = new Map<string, HTMLElement>()
  for (const e of inner.querySelectorAll<HTMLElement>('[data-el-id]')) {
    const id = e.getAttribute('data-el-id')!
    if (!ids.has(id)) ids.set(id, e)
  }
  const node = (id: string) => ids.get(id) || null
  /** the page, or a boxless wrapper on it (the semantic export's `main.gl-main`) */
  const top = (p: HTMLElement | null) =>
    p === page || (!!p && p.parentElement === page && getComputedStyle(p).display === 'contents')
  /** the top-level section (or pin wrapper) an element is in */
  const band = (n: HTMLElement | null): HTMLElement | null => {
    let b = n
    while (b && !top(b.parentElement)) b = b.parentElement
    return b
  }
  /**
   * the band a step is measured against: an element placed on the page itself moves over the
   * section the timeline measured it against (`s.sec`), as designed, not over its own box
   */
  const sectionOf = (s: Step, n: HTMLElement | null) => band((s.sec && node(s.sec)) || n)
  const clamp = (n: number) => (n > 0 ? (n < 1 ? n : 1) : 0)
  const pins = timeline.pins || []
  const wraps = pins.map(
    (_, j) => inner.querySelector('.al-pin[data-pin="' + j + '"]') as HTMLElement | null,
  )
  // below the desktop width pins and scrubs rest as designed: at their end, those that leave
  // the design at their start (h-scroll is a swipe row there), read again on every resize; the page's colour follows at every width;
  // below the tablet width parallax is off
  const items = (timeline.scrub || []).map((s: Step) => {
    // sticking is CSS (`position: sticky`, the export's markup)
    if (s.stick) return null
    const n = node(s.id)
    const anims = s.kf || s.parts ? player.animations(s) : []
    const b = sectionOf(s, n)
    let text: Text | null = null
    if (s.count && n) {
      const walker = document.createTreeWalker(n, 4)
      for (let part = walker.nextNode(); part && !text; part = walker.nextNode())
        if ((part as Text).data.includes(s.count.number)) text = part as Text
    }
    return {
      s,
      n,
      b,
      anims,
      text,
      was: text?.data ?? '',
      // the element that times the step: its section, when it names one
      fixed: !!b && getComputedStyle(b).position === 'fixed',
      y: b ? +(b.getAttribute('data-al-y') || 0) : 0,
    }
  })
  const pageWindow = items.some(
    (it) => it?.fixed || it?.s.over === 'page' || it?.s.count?.over === 'page',
  )
  const count = (it: NonNullable<(typeof items)[number]>, progress: number) => {
    const c = it.s.count
    if (!it.text || !c) return
    const at = it.was.indexOf(c.number)
    const next =
      it.was.slice(0, at) +
      c.frames[Math.round(progress * (c.frames.length - 1))] +
      it.was.slice(at + c.number.length)
    if (it.text.data !== next) it.text.data = next
  }
  const parallax = below(639.98)
    ? []
    : (timeline.scroll || []).map((s: Step) => {
        const b = sectionOf(s, node(s.id))
        const anims = player.animations(s)
        // where scroll-driven animations exist, the band's own view timeline drives them
        if (fine && View && b) {
          const view = new View({ subject: b, axis: 'block' })
          for (const a of anims) {
            a.timeline = view
            a.play()
          }
          return null
        }
        return { s, b, anims }
      })
  let queued = 0
  const frame = () => {
    queued = 0
    const vh = innerHeight
    const still = below(1023.98)
    const pageBox = pageWindow ? page.getBoundingClientRect() : null
    const pageScroll = pageBox ? -pageBox.top : 0
    for (const it of items) {
      if (!it) continue
      const s = it.s
      if (still && !s.color && s.over !== 'page' && s.count?.over !== 'page') {
        // an effect that leaves the design as the page scrolls on rests where it began
        const leaves = /^(h-scroll|scroll-fade|sticky-stack)$/.test(s.effect)
        for (const a of it.anims) a.currentTime = leaves ? 0 : s.duration
        count(it, 1)
        continue
      }
      if (!it.b) continue
      const w = s.w
      let p = 0
      if ((s.over === 'page' || s.count?.over === 'page') && pageBox) {
        p = clamp(pageScroll / Math.max(1, pageBox.height - vh))
      } else if (s.pin != null && wraps[s.pin]) {
        // a pin's slice: how far the wrapper has scrolled past its sticky section
        const wrap = wraps[s.pin]!.getBoundingClientRect()
        const first = wraps[s.pin]!.firstElementChild as HTMLElement
        const sec = first.getBoundingClientRect()
        // the scroll length is the wrapper beyond its section; the pin starts when the
        // section (below its top margin) reaches the viewport's top
        const mt = parseFloat(getComputedStyle(first).marginTop) || 0
        const d = wrap.height - mt - sec.height
        const q = d > 0 ? clamp((-wrap.top - mt) / d) : 0
        const a = w ? (d ? w[0] + (w[1] * vh) / d : w[0]) : 0
        const z = w ? w[2] : 1
        p = z > a ? clamp((q - a) / (z - a)) : q >= a ? 1 : 0
      } else if (w) {
        // a window over the page, as designed, moved with its section; a pin wrapper's
        // section starts below its top margin, as in a pin's slice above
        const first = it.b.classList.contains('al-pin')
          ? (it.b.firstElementChild as HTMLElement | null)
          : null
        const mt = first ? parseFloat(getComputedStyle(first).marginTop) || 0 : 0
        const v = it.fixed ? pageScroll : -it.b.getBoundingClientRect().top - mt + it.y
        const a = w[0] + w[1] * vh
        const z = w[2] + w[3] * vh
        p = z > a ? clamp((v - a) / (z - a)) : v >= a ? 1 : 0
      }
      if (s.color) {
        if (p >= 1) page.style.backgroundColor = s.color
        continue
      }
      for (const a of it.anims) a.currentTime = p * s.duration
      count(it, p)
    }
    for (const it of parallax) {
      if (!it || !it.b) continue
      const r = it.b.getBoundingClientRect()
      const p = clamp((vh - r.top) / (vh + r.height || 1))
      const q = fine ? p : 0.5 + (p - 0.5) * 0.5
      for (const a of it.anims) a.currentTime = q * it.s.duration
    }
  }
  addEventListener(
    'scroll',
    () => {
      if (!queued) queued = requestAnimationFrame(frame)
    },
    { passive: true },
  )
  addEventListener('resize', frame)
  frame()
}

/** the module's source, embedded in a flow page that scrolls its motion */
export const FLOW_SCROLL_SOURCE = `var artboardFlowScroll = ${artboardFlowScroll.toString()};`

/** does a timeline need it */
export const flowScrollNeeded = (t: Pick<Timeline, 'scrub' | 'pins' | 'scroll'>) =>
  !!(t.scrub?.length || t.pins?.length || t.scroll?.length)
