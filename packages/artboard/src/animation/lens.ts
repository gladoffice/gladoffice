// SPDX-License-Identifier: Apache-2.0
// The axis lens (docs/spec/motion.md, 9.14): letters swell towards a variable font's axes by
// a Gaussian of their distance from a lens that follows the pointer (hover) or drifts on a
// seeded path (loop).
// A runtime piece of its own: an HTML export carries it only when a page uses it.

/** what the lens does to a text box: compiled from `axis-lens` (effects/axis.ts) */
export interface LensPlan {
  /** the weight and width (%) at the lens's centre, other axes by tag */
  w?: number
  s?: number
  v: Record<string, number>
  /** the lens's radius (σ) as a share of the box's width; the lift at its centre, em */
  r: number
  l: number
  /** a colour the letters take near its centre (hex) */
  c?: string
  /** the drift's seeded phases and its period, ms */
  sd: [number, number]
  d: number
  /** 1: no lens but a crest that passes through the letters in reading order (`axis-wave`) */
  wave?: 1
  /** 1: the lens drifts by itself (the loop trigger); else it follows the pointer */
  loop?: 1
  /** the periods the drift plays (a bounded loop, docs/spec/motion.md, 1.5); absent: endless */
  n?: number
}

export interface LensRuntime {
  /** e^(−d²/2r²): how much a letter `dist` (share of the box's width) from the lens swells */
  falloff(dist: number, r: number): number
  /** where the drifting lens is `t` ms into its loop (shares of the box) and its strength */
  point(plan: LensPlan, t: number): { x: number; y: number; k: number }
  /** how much a letter `at` (0–1 along the text) swells `t` ms into a wave's loop */
  crest(plan: LensPlan, t: number, at: number): number
  /**
   * The lens on `el` (a text box) `local` ms into its step: its graphemes wrapped in spans
   * for the run; `u` puts the element's own text nodes back.
   */
  mount(
    el: HTMLElement,
    plan: LensPlan,
    local: number,
    paused: boolean,
  ): { a: Animation[]; u: () => void }
  /**
   * The axis morph's keyframes on `node` (a text's paragraphs): weight, width and axes from
   * `from` to the text's own, `k` listing [offset, how far from `from` to its own]
   */
  axes(node: HTMLElement, sty: AxesPlan): Keyframe[]
}

/** an axis morph's style plan (pieces.ts StylePlan with `p: 'axes'`) */
export interface AxesPlan {
  e?: string
  from?: { w?: number; s?: number; v?: Record<string, number> }
  k?: [number, number][]
}

/**
 * The lens runtime; `segment` is the text segmenter (segment.ts).
 *
 * Self-contained on purpose: it is serialized with toString() into exported HTML, so it
 * must not reference anything outside its own body.
 */
export function artboardLens(
  segment: (text: string, by: string) => { s: string; w: number }[],
): LensRuntime {
  const falloff = (dist: number, r: number) => (r > 0 ? Math.exp(-(dist * dist) / (2 * r * r)) : 0)
  const point = (plan: LensPlan, t: number) => {
    const u = (((t / plan.d) % 1) + 1) % 1
    return {
      x: 0.5 + 0.42 * Math.sin(2 * Math.PI * (u + plan.sd[0])),
      y: 0.5 + 0.3 * Math.sin(2 * Math.PI * (2 * u + plan.sd[1])),
      // it fades in over its first 600 ms
      k: Math.min(1, Math.max(0, t / 600)),
    }
  }
  // half the text wide; off either end as a period starts and ends, so the text rests there
  const crest = (plan: LensPlan, t: number, at: number) => {
    // before its delay is over the text rests
    const u = Math.max(0, t / plan.d) % 1
    const dist = Math.abs(at - (1.5 * u - 0.25))
    return dist < 0.25 ? Math.pow(Math.cos(2 * Math.PI * dist), 2) : 0
  }
  const rgb = (c: string): number[] | null => {
    const m = /^#([0-9a-f]{6})$/i.exec(c)
    if (m) {
      const n = parseInt(m[1]!, 16)
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
    }
    const p = /rgba?\(([^)]+)\)/.exec(c)
    return p ? p[1]!.split(',').slice(0, 3).map(Number) : null
  }

  function mount(el: HTMLElement, plan: LensPlan, local: number, paused: boolean) {
    const node = (el.firstElementChild as HTMLElement | null) || el
    const undos: (() => void)[] = []
    const spans: HTMLElement[] = []
    // the graphemes in spans (spaces stay text), the element's own text nodes kept aside
    const walker = document.createTreeWalker(node, 4)
    const texts: Text[] = []
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      // not a list marker or what another effect put there
      let skip = false
      for (let p = n.parentElement; p && p !== node; p = p.parentElement)
        if (p.hasAttribute('aria-hidden') || p.hasAttribute('data-list-marker')) skip = true
      if ((n as Text).data && !skip) texts.push(n as Text)
    }
    for (const t of texts) {
      const made: Node[] = []
      for (const g of segment(t.data, 'grapheme')) {
        if (g.w < 0) {
          made.push(document.createTextNode(g.s))
          continue
        }
        const span = document.createElement('span')
        span.setAttribute('data-lens', '')
        span.textContent = g.s
        made.push(span)
        spans.push(span)
      }
      const parent = t.parentNode
      if (!parent) continue
      for (const m of made) parent.insertBefore(m, t)
      parent.removeChild(t)
      undos.push(() => {
        const first = made[0]
        if (first && first.parentNode) first.parentNode.insertBefore(t, first)
        for (const m of made) if (m.parentNode) m.parentNode.removeChild(m)
      })
    }
    const undo = () => {
      for (let i = undos.length - 1; i >= 0; i--) undos[i]!()
    }
    if (!spans.length || spans.length > 160) {
      undo()
      return { a: [] as Animation[], u: () => undefined }
    }
    // the letters' centres at rest, once (shares of the box's width and height)
    const box = el.getBoundingClientRect()
    const bw = box.width || 1
    const bh = box.height || 1
    const at = spans.map((s) => {
      const r = s.getBoundingClientRect()
      return { x: (r.left + r.width / 2 - box.left) / bw, y: (r.top + r.height / 2 - box.top) / bh }
    })
    const cs = getComputedStyle(node)
    const ownW = parseFloat(cs.fontWeight) || 400
    const ownS = parseFloat(cs.fontStretch) || 100
    const ownV: Record<string, number> = {}
    String(cs.fontVariationSettings || '').replace(
      /["']([\w ]{4})["']\s+(-?[\d.]+)/g,
      (_: string, tag: string, v: string) => ((ownV[tag] = +v), ''),
    )
    for (const tag in plan.v) if (!(tag in ownV)) ownV[tag] = plan.v[tag]!
    const tags = Object.keys(ownV).sort()
    const from = rgb(cs.color)
    const to = plan.c ? rgb(plan.c) : null
    const aspect = bh / bw
    const round = (n: number) => Math.round(n * 100) / 100

    /** each letter as the lens at (x, y) with strength k makes it */
    const apply = (x: number, y: number, k: number) =>
      swell((i) => k * falloff(Math.hypot(at[i]!.x - x, (at[i]!.y - y) * aspect), plan.r))
    /** each letter swollen by `by` (0–1) */
    const swell = (by: (i: number) => number) => {
      spans.forEach((s, i) => {
        const f = by(i)
        const mix = (a: number, b: number | undefined) => (b === undefined ? a : a + (b - a) * f)
        const st = s.style
        if (f < 0.002) {
          st.cssText = ''
          return
        }
        st.fontWeight = String(round(mix(ownW, plan.w)))
        st.fontStretch = round(mix(ownS, plan.s)) + '%'
        if (tags.length)
          st.fontVariationSettings = tags
            .map((t) => '"' + t + '" ' + round(mix(ownV[t]!, plan.v[t])))
            .join(', ')
        st.position = 'relative'
        st.top = -round(plan.l * f * 100) / 100 + 'em'
        if (from && to)
          st.color = 'rgb(' + from.map((c, j) => Math.round(c + (to[j]! - c) * f)).join(',') + ')'
      })
    }

    let raf = 0
    let dead = false
    const next = (fn: (now: number) => void) => {
      if (!dead && typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(fn)
    }
    const anims: Animation[] = []
    if (plan.loop) {
      // the drift follows the step's clock: an animation that changes nothing, on a marker
      const mark = document.createElement('i')
      mark.setAttribute('aria-hidden', 'true')
      mark.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden'
      el.appendChild(mark)
      undos.push(() => mark.remove())
      const clock =
        typeof mark.animate === 'function'
          ? mark.animate([{ opacity: 1 }, { opacity: 1 }], {
              duration: plan.d,
              iterations: plan.n || Infinity,
              delay: -local,
            })
          : null
      if (clock) {
        if (paused) clock.pause()
        anims.push(clock)
      }
      const place = (n: number) => {
        if (plan.wave) return swell((i) => crest(plan, n, (i + 0.5) / spans.length))
        const q = point(plan, n)
        apply(q.x, q.y, q.k)
      }
      let last = NaN
      const tick = () => {
        raf = 0
        const t = clock ? clock.currentTime : 0
        if (!clock || t === null || clock.playState === 'idle') return
        const n = local + Number(t)
        if (n !== last) {
          place(n)
          last = n
        }
        next(tick)
      }
      place(local)
      next(tick)
    } else {
      // the pointer moves the lens; it eases after it and fades when the pointer leaves
      const now = { x: 0.5, y: 0.5, k: 0 }
      const goal = { x: 0.5, y: 0.5, k: 0 }
      const ease = () => {
        raf = 0
        let still = true
        for (const key of ['x', 'y', 'k'] as const) {
          const d = goal[key] - now[key]
          if (Math.abs(d) > 0.002) still = false
          now[key] = Math.abs(d) > 0.002 ? now[key] + d * 0.18 : goal[key]
        }
        apply(now.x, now.y, now.k)
        if (!still) next(ease)
      }
      const go = () => {
        if (!raf) next(ease)
      }
      const on: [string, (e: Event) => void][] = [
        [
          'pointermove',
          (e) => {
            const r = el.getBoundingClientRect()
            const p = e as PointerEvent
            goal.x = (p.clientX - r.left) / (r.width || 1)
            goal.y = (p.clientY - r.top) / (r.height || 1)
            goal.k = 1
            go()
          },
        ],
        ['pointerleave', () => ((goal.k = 0), go())],
        ['focusin', () => ((goal.x = 0.5), (goal.y = 0.5), (goal.k = 1), go())],
        ['focusout', () => ((goal.k = 0), go())],
      ]
      for (const [type, fn] of on) el.addEventListener(type, fn)
      undos.push(() => {
        for (const [type, fn] of on) el.removeEventListener(type, fn)
      })
    }
    return {
      a: anims,
      u: () => {
        dead = true
        if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf)
        for (const s of spans) s.style.cssText = ''
        undo()
      },
    }
  }

  function axes(node: HTMLElement, sty: AxesPlan): Keyframe[] {
    const cs = getComputedStyle(node)
    const w = parseFloat(cs.fontWeight) || 400
    const wd = parseFloat(cs.fontStretch) || 100
    const v: Record<string, number> = {}
    String(cs.fontVariationSettings || '').replace(
      /["']([\w ]{4})["']\s+(-?[\d.]+)/g,
      (_: string, tag: string, n: string) => ((v[tag] = +n), ''),
    )
    const f = sty.from || {}
    const fv = f.v || {}
    const r = (n: number) => Math.round(n * 100) / 100
    const tags = Object.keys(v).sort()
    return (
      sty.k || [
        [0, 0],
        [1, 1],
      ]
    ).map(([o, x]) => {
      const mix = (a: number | undefined, b: number) => r(a === undefined ? b : a + (b - a) * x)
      const k: Keyframe = {
        offset: o,
        easing: sty.e || 'linear',
        fontWeight: String(mix(f.w, w)),
        fontStretch: mix(f.s, wd) + '%',
      }
      if (tags.length)
        k.fontVariationSettings = tags.map((t) => '"' + t + '" ' + mix(fv[t], v[t]!)).join(', ')
      return k
    })
  }

  return { falloff, point, crest, mount, axes }
}

/** the lens's source, embedded in exported HTML when a page has an axis lens or morph */
export const LENS_SOURCE = artboardLens.toString()
