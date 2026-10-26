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
  const node = (id: string) =>
    inner.querySelector('[data-el-id="' + id + '"]') as HTMLElement | null
  /** the top-level section (or pin wrapper) an element is in */
  const band = (n: HTMLElement | null): HTMLElement | null => {
    let b = n
    while (b && b.parentElement && b.parentElement !== page) b = b.parentElement
    return b && b.parentElement === page ? b : null
  }
  const clamp = (n: number) => (n > 0 ? (n < 1 ? n : 1) : 0)
  const pins = timeline.pins || []
  const wraps = pins.map(
    (_, j) => inner.querySelector('.al-pin[data-pin="' + j + '"]') as HTMLElement | null,
  )
  // below the desktop width pins and scrubs rest at their end, h-scroll at its start (a swipe
  // row there), read again on every resize; the page's colour follows at every width;
  // below the tablet width parallax is off
  const items = (timeline.scrub || []).map((s: Step) => {
    // sticking is CSS (`position: sticky`, the export's markup)
    if (s.stick) return null
    const n = node(s.id)
    const anims = s.kf || s.parts ? player.animations(s) : []
    const b = band(n)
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
      fixed: !!b && getComputedStyle(b).position === 'fixed',
      anchors: s.anchors?.map(([id, p]) => ({ n: node(id), p })),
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
        const b = band(node(s.id))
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
        for (const a of it.anims) a.currentTime = s.effect === 'h-scroll' ? 0 : s.duration
        count(it, 1)
        continue
      }
      if (!it.b) continue
      const w = s.w
      let p = 0
      if ((s.over === 'page' || s.count?.over === 'page') && pageBox) {
        p = clamp(pageScroll / Math.max(1, pageBox.height - vh))
        if (it.anchors?.length) {
          const anchors = it.anchors
            .filter((a) => a.n)
            .map((a) => {
              const r = a.n!.getBoundingClientRect()
              return { y: r.top + r.height / 2 - vh * 0.55, p: a.p }
            })
          const next = anchors.findIndex((a) => a.y >= 0)
          if (next === 0) p = anchors[0]!.p
          else if (next < 0) p = anchors.at(-1)!.p
          else {
            const a = anchors[next - 1]!,
              b = anchors[next]!
            p = a.p + (b.p - a.p) * clamp(-a.y / (b.y - a.y))
          }
        }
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
        // a window over the page, as designed, moved with its section
        const v = it.fixed ? pageScroll : -it.b.getBoundingClientRect().top + it.y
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
