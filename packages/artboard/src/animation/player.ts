// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// Modified by GladOffice.
import type { Step, Timeline } from './timeline'
import type { Pieces, PiecesHost } from './pieces'

/** exported HTML defines this when its pages need the runtime pieces (shells.ts) */
declare const motionPieces: ((host: PiecesHost) => Pieces) | undefined

export type Player = {
  /** hide every animated element (the page's start state) */
  reset(): void
  /** play the auto steps (and start the camera and loops); resolves when they have finished */
  playAuto(): Promise<void>
  /** play the next click step; false when there is none left */
  next(): boolean
  /** stop an editor preview and restore the elements it changed */
  cancel(): void
  /** jump to the end state: everything visible, no motion */
  finish(): void
  /** play these steps of `Timeline.triggers` now */
  run(steps: Step[]): void
  /** the clock: ms since the page started playing */
  time(): number
  /** show the moment `t` of what has been played so far, and stay there (paused) */
  seek(t: number): void
  /** go on playing from where the clock stands */
  resume(): void
  /** a step's Web Animations on its targets, paused at their start (hover and scroll hooks) */
  animations(step: Step): Animation[]
}

/**
 * Plays a page's timeline inside `root` (elements are found by `data-el-id`) on one clock:
 * each step's keyframes (timeline.ts) as Web Animations started from that clock, so the
 * motion runs on the compositor and any moment can be shown again (`seek`). Count-up text
 * follows the same clock. Without Web Animations, elements jump to their end states.
 *
 * Self-contained on purpose: it is serialized with toString() into exported HTML, so it
 * must not reference anything outside its own body (no imports, no helpers).
 */
export function artboardPlayer(
  root: HTMLElement,
  timeline: Timeline,
  pieces?: (host: PiecesHost) => Pieces,
): Player {
  const HIDDEN = 'artboard-anim-hidden'
  let clickIndex = 0
  let timers: ReturnType<typeof setTimeout>[] = []
  let raf = 0
  /** the steps the page plays by itself and by its next clicks */
  const main = timeline.auto.concat(...timeline.clicks)
  const all = main.concat(
    ...(timeline.triggers || []).map((t) => ([] as Step[]).concat(...t.clicks)),
  )
  /** a step played at clock time `at` on its targets, with the animations it runs */
  type Run = {
    s: Step
    at: number
    nodes: HTMLElement[]
    anims: Animation[][]
    /** the step's generated pieces on the page */
    bits?: HTMLElement[]
    /** a media step's command was scheduled */
    sent?: true
  }
  let runs: Run[] = []
  /** where the motion paths played so far leave their elements */
  let stands: ReturnType<typeof pathEnds> = new Map()
  /** parts held at their first frame until their step plays (docs/spec/motion.md, 9.7) */
  let held: { node: Element; a: Animation }[] = []
  const perf = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())
  let origin = perf()
  let pausedAt: number | null = null
  const time = () => (pausedAt !== null ? pausedAt : perf() - origin)
  const nextFrame = (fn: () => void): number =>
    typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame(fn)
      : (setTimeout(fn, 16) as unknown as number)
  const cancelFrame = (id: number) =>
    typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(id) : clearTimeout(id)

  /** what a step plays on: its element, or one paragraph of it (By Paragraph builds) */
  function target(s: { id: string; paragraph?: number }): string {
    return s.paragraph == null ? s.id : s.id + '#' + s.paragraph
  }
  /**
   * a target's first entrance or exit, or the last of the page's own steps (an emphasis, a
   * loop, a path do not count)
   */
  function edgeKind(of: { id: string; paragraph?: number }, last: boolean): string | null {
    let found: string | null = null
    for (const s of last ? main : all) {
      const kind = s.kind || 'entrance'
      if (target(s) !== target(of) || (kind !== 'entrance' && kind !== 'exit')) continue
      if (!last) return kind
      found = kind
    }
    return found
  }
  function nodes(s: { id: string; paragraph?: number }): HTMLElement[] {
    // compared, not put in a selector: an id from a file may hold any character
    const own: HTMLElement[] = Array.prototype.filter.call(
      root.querySelectorAll('[data-el-id]'),
      (n: HTMLElement) => n.getAttribute('data-el-id') === s.id,
    )
    if (s.paragraph == null) return own
    const at = String(s.paragraph)
    const out: HTMLElement[] = []
    for (const n of own)
      Array.prototype.forEach.call(n.querySelectorAll('[data-para-index]'), (p: HTMLElement) => {
        if (p.getAttribute('data-para-index') === at) out.push(p)
      })
    return out
  }
  /** a part of a target: its SVG geometry (`stroke`, `fill`) or what the renderer marked */
  function partNodes(el: HTMLElement, part: string): HTMLElement[] {
    const geometry = part === 'stroke' || part === 'fill'
    let found = el.querySelectorAll(
      geometry
        ? 'path,line,polyline,polygon,rect,circle,ellipse'
        : part === 'outline'
          ? '[data-shape-d]'
          : '[data-motion-part="' + part + '"]',
    )
    // a text's hover fill drawn by the button it lies on (docs/spec/motion.md, 9.33)
    if (part === 'hover-fill' && !found.length)
      found = root.querySelectorAll('[data-for="' + el.getAttribute('data-el-id') + '"]')
    return Array.prototype.filter.call(
      found,
      (n: HTMLElement) =>
        !geometry || !n.closest('mask,defs,clipPath,marker,pattern,filter,[data-motion-part]'),
    )
  }
  /**
   * a keyframe as CSS: opacity on the target's own, moves, scale, turn, clip and filter; `boxed`:
   * the clip in the margin box, for an element with an outset (motion/masks-blend.md 10.2)
   */
  function css(
    f: NonNullable<Step['kf']>[number],
    s: Step,
    length?: number,
    own?: string,
    boxed?: boolean,
  ): Keyframe {
    const out: Keyframe = { offset: f.o, easing: s.ease || 'linear' }
    const r = (n: number) => Math.round(n * 1e4) / 1e4
    /** a factor, 1 when unset */
    const one = (v?: number) => (v === undefined ? 1 : v)
    if (f.opacity !== undefined) out.opacity = String(r(f.opacity * one(s.base)))
    const len = (px?: number, pct?: number) =>
      pct ? (px ? 'calc(' + r(pct) + '% + ' + r(px) + 'px)' : r(pct) + '%') : r(px || 0) + 'px'
    if (f.x !== undefined || f.y !== undefined || f.xp !== undefined || f.yp !== undefined)
      out.translate = len(f.x, f.xp) + ' ' + len(f.y, f.yp)
    if (
      f.scale !== undefined ||
      f.squash !== undefined ||
      f.sy !== undefined ||
      f.sx !== undefined
    ) {
      const k = one(f.scale)
      const q = one(f.squash)
      const h = one(f.sy)
      const w = one(f.sx)
      out.scale =
        f.squash === undefined && f.sy === undefined && f.sx === undefined
          ? String(r(k))
          : r((k / q) * w) + ' ' + r(k * q * h)
    }
    // batch 2: a turn in perspective, before the element's own rotation (docs/spec/motion.md, 9.10);
    // the gallery effects' shear after it (9.13)
    const turn = f.rx !== undefined || f.ry !== undefined
    if (turn || f.skew || f.wh)
      out.transform =
        (turn ? 'perspective(' + r(f.pz || 1600) + 'px) ' : '') +
        (own || '') +
        (turn ? ' rotateX(' + r(f.rx || 0) + 'deg) rotateY(' + r(f.ry || 0) + 'deg)' : '') +
        (f.wh ? ' scale(' + f.wh.map(r) + ')' : '') +
        (f.skew ? ' skew(' + r(f.skew[0]) + 'deg,' + r(f.skew[1]) + 'deg)' : '')
    if (f.pts) {
      const d: string[] = []
      for (let i = 0; i + 1 < f.pts.length; i += 2) d.push(r(f.pts[i]!) + ' ' + r(f.pts[i + 1]!))
      out.d = 'path("M' + d.join('L') + 'Z")'
    }
    if (f.rotate !== undefined) out.rotate = r(f.rotate) + 'deg'
    if (f.inset)
      out.clipPath =
        'inset(' +
        f.inset.map((n) => r(n) + '%').join(' ') +
        (f.round ? ' round ' + r(f.round) + 'px' : '') +
        ')'
    if (f.circle)
      out.clipPath =
        'circle(' + r(f.circle[0]) + '% at ' + r(f.circle[1]) + '% ' + r(f.circle[2]) + '%)'
    // the clip shapes of motion/masks-blend.md 10.3
    if (f.ellipse) {
      const e = f.ellipse
      out.clipPath =
        'ellipse(' + r(e[0]) + '% ' + r(e[1]) + '% at ' + r(e[2]) + '% ' + r(e[3]) + '%)'
    }
    if (f.polygon) {
      const pts: string[] = []
      for (let i = 0; i + 1 < f.polygon.length; i += 2)
        pts.push(r(f.polygon[i]!) + '% ' + r(f.polygon[i + 1]!) + '%')
      out.clipPath = 'polygon(' + pts.join(',') + ')'
    }
    // batch 1, part 2: a soft radial mask, a mask sprite's frame (docs/spec/motion.md, 9.9)
    if (f.spot)
      out.maskImage =
        'radial-gradient(circle ' +
        r(f.spot[0]) +
        'px at ' +
        r(f.spot[1]) +
        '% ' +
        r(f.spot[2]) +
        '%,#000 ' +
        r(f.spot[0] * (1 - f.spot[3] / 100)) +
        'px,transparent ' +
        r(f.spot[0]) +
        'px)'
    if (f.mk !== undefined && s.mask) {
      const n = s.mask.n - 1
      out.maskPosition = (n > 0 ? (Math.round(f.mk * n) / n) * 100 : 0) + '% 0%'
    }
    if (boxed && out.clipPath) out.clipPath += ' margin-box'
    if (s.origin) out.transformOrigin = s.origin
    // one CSS filter from every field that draws through it
    const filter: string[] = []
    if (f.bright !== undefined || f.gray !== undefined || f.sepia !== undefined)
      filter.push(
        'brightness(' +
          r(one(f.bright)) +
          ') grayscale(' +
          r(f.gray || 0) +
          ') sepia(' +
          r(f.sepia || 0) +
          ')',
      )
    if (
      f.blur !== undefined ||
      f.saturate !== undefined ||
      f.contrast !== undefined ||
      f.hue !== undefined
    )
      filter.push(
        'blur(' +
          r(f.blur || 0) +
          'px) saturate(' +
          r(one(f.saturate)) +
          ') contrast(' +
          r(one(f.contrast)) +
          ') hue-rotate(' +
          r(f.hue || 0) +
          'deg)',
      )
    // batch 1, part 1 (docs/spec/motion.md, 9.7)
    if (f.lift !== undefined)
      filter.push(
        'drop-shadow(0 ' +
          r(f.lift * 0.6) +
          'px ' +
          r(f.lift) +
          'px rgba(0,0,0,' +
          r(Math.min(0.28, f.lift * 0.02)) +
          '))',
      )
    if (f.plates) {
      const [dx, dy] = f.plates
      const a = r(Math.min(0.55, Math.hypot(dx, dy) / 12))
      filter.push(
        'drop-shadow(' + r(dx) + 'px ' + r(dy) + 'px 0 rgba(255,72,176,' + a + '))',
        'drop-shadow(' + r(-dx) + 'px ' + r(-dy) + 'px 0 rgba(0,120,191,' + a + '))',
      )
    }
    if (f.glow !== undefined) filter.push('drop-shadow(0 0 ' + r(f.glow) + 'px currentColor)')
    if (f.hard) filter.push('drop-shadow(' + r(f.hard) + 'px ' + r(f.hard) + 'px 0 #000)')
    if (f.boil !== undefined && f.boil >= 0)
      filter.push('url(#gb-' + s.id.replace(/[^\w-]/g, '_') + '-' + Math.round(f.boil) + ')')
    // batch 3: the carve's lighting, drawn by the renderer (docs/spec/motion.md, 9.12)
    if (f.carve !== undefined && f.carve >= 0)
      filter.push('url(#gc-' + s.id.replace(/[^\w-]/g, '_') + '-' + Math.round(f.carve) + ')')
    if (filter.length) out.filter = filter.join(' ')
    else if (f.boil !== undefined || f.carve !== undefined) out.filter = 'none'
    // undrawn, the dash lies wholly before the path's start (a dash ending on it paints a
    // round cap's dot) and the gap covers a length measured short (motion.md, 9.36)
    // a draw range shows drawFrom..draw, its dash and offset linear in both (Draw range)
    const from = f.drawFrom
    if (f.draw !== undefined && length && from !== undefined && f.draw > from) {
      out.strokeDasharray = r(length * (f.draw - from)) + ' ' + r(length * (3 - f.draw + from))
      out.strokeDashoffset = String(r(-length * from))
    } else if (f.draw !== undefined && length) {
      out.strokeDasharray = r(length) + ' ' + r(length * 2)
      out.strokeDashoffset = String(r(length * 1.01 * (1 - (from !== undefined ? 0 : f.draw))))
    }
    if (f.mark !== undefined) out.backgroundSize = r(f.mark * 100) + '% 100%'
    if (f.fill !== undefined) out.fillOpacity = String(r(f.fill))
    if (f.fs !== undefined) out.fontSize = r(f.fs) + 'em'
    if (f.fw !== undefined) out.fontWeight = f.fw ? (f.fw > 0 ? '700' : '400') : 'inherit'
    if (f.ul !== undefined) out.textDecorationLine = f.ul ? 'underline' : 'none'
    return out
  }
  /** a colour of a frame field, from its number `i` on */
  const rgba = (c: number[], i: number) =>
    'rgba(' + [0, 1, 2].map((k) => Math.round(c[i + k]!)) + ',' + c[i + 3] + ')'
  const P = (pieces || (typeof motionPieces === 'function' ? motionPieces : null))?.({
    css: (f, ease) => ({
      ...css(f, { ease } as Step),
      ...(f.fc && { color: rgba(f.fc, 0) }),
    }),
    paused: () => pausedAt !== null,
  })
  /** how long a step runs: a loop until the page leaves, or its periods (`reps`) */
  function span(s: Step): number {
    return s.kind === 'loop' ? (s.reps ? s.reps * s.duration : Infinity) : s.duration
  }
  /** Web Animations options for a step `local` ms into it */
  function timing(s: Step, local: number, fill: FillMode): KeyframeAnimationOptions {
    return {
      duration: Math.max(0, s.duration),
      delay: -local,
      fill,
      easing: s.curve || 'linear',
      iterations: s.kind === 'loop' ? s.reps || Infinity : 1,
      composite: s.add ? 'add' : 'replace',
    }
  }
  /**
   * The step's page shake (caption slam) on the root and its pieces (typing dots, sparks,
   * trail copies) beside `el`, played on the same clock
   */
  function extras(run: Run, el: HTMLElement, local: number): Animation[] {
    const s = run.s
    const out: Animation[] = []
    const kf = s.kf || []
    if (kf.some((f) => f.shake) && typeof root.animate === 'function') {
      const shake = root.animate(
        kf.map((f) => ({
          offset: f.o,
          easing: s.ease || 'linear',
          translate: f.shake ? f.shake[0] + 'px ' + f.shake[1] + 'px' : '0px 0px',
        })),
        { ...timing(s, local, 'both'), composite: 'add' },
      )
      out.push(shake)
    }
    const parent = el.parentNode
    // in order after the element
    let after: Node = el
    for (const p of s.pieces || []) {
      if (!parent || typeof el.animate !== 'function') break
      let n: HTMLElement
      if (p.look === 'ghost') {
        n = el.cloneNode(true) as HTMLElement
        n.removeAttribute('data-el-id')
        n.classList.remove(HIDDEN)
        // a copy to look at: no links to follow or focus, no second video or sound
        n.setAttribute('inert', '')
        Array.prototype.forEach.call(
          n.querySelectorAll('[data-el-id],video,audio'),
          (c: HTMLElement) =>
            c.localName === 'video' || c.localName === 'audio'
              ? c.remove()
              : c.removeAttribute('data-el-id'),
        )
      } else {
        n = document.createElement('i')
        n.style.background = p.color || 'currentColor'
        // batch 2's paper, leaves, petals and bubbles have rounded corners of their own
        const round = (
          {
            dot: '50%',
            paper: '1px',
            leaf: '0 80%',
            petal: '0 70%',
            bubble: '50%',
            ring: '50%',
          } as Record<string, string>
        )[p.look]
        if (round) n.style.borderRadius = round
        else
          n.style.clipPath =
            'polygon(50% 0,61% 39%,100% 50%,61% 61%,50% 100%,39% 61%,0 50%,39% 39%)'
        if (p.look === 'bubble' || p.look === 'ring') {
          n.style.background = 'transparent'
          n.style.border = (p.line || 1.5) + 'px solid ' + (p.color || 'currentColor')
          n.style.boxSizing = 'border-box'
        }
      }
      n.setAttribute('aria-hidden', 'true')
      n.style.position = 'absolute'
      n.style.left = (parseFloat(el.style.left) || 0) + p.x + 'px'
      n.style.top = (parseFloat(el.style.top) || 0) + p.y + 'px'
      n.style.width = p.w + 'px'
      n.style.height = p.h + 'px'
      n.style.pointerEvents = 'none'
      // unseen until its step starts; gone when it ends
      n.style.opacity = '0'
      parent.insertBefore(n, after.nextSibling)
      after = n
      ;(run.bits = run.bits || []).push(n)
      const a = n.animate(
        p.kf.map((f) => css(f, { ease: 'linear' } as Step)),
        timing({ ...s, add: undefined }, local, 'forwards'),
      )
      if (pausedAt !== null) a.pause()
      out.push(a)
    }
    return out
  }
  /** the step's animation on one node, `local` ms into it (negative: not started yet) */
  function animate(el: HTMLElement, s: Step, local: number): Animation | null {
    if (!s.kf || !s.kf.length || typeof el.animate !== 'function') return null
    // a stroke draws along the node's own length
    const geometry = el as unknown as { getTotalLength?: () => number }
    let len = s.len || 0
    if (!len && s.kf[0]!.draw !== undefined && typeof geometry.getTotalLength === 'function')
      try {
        len = geometry.getTotalLength()
      } catch {
        len = 0
      }
    // a video element's time (timeSteps, timeline.ts) adds -1 to hide it, but WebKit clamps
    // an added opacity to 0..1 before adding it: replace with 0 instead, and leave out an
    // added 0 (the value underneath)
    const time = s.effect === 'time'
    const a = el.animate(
      s.kf.map((f) => {
        const k = css(f, s, len, el.style.transform, el.hasAttribute('data-outset'))
        if (time) {
          if (f.opacity === -1) k.opacity = '0'
          else delete k.opacity
        }
        return k
      }),
      timing(time ? { ...s, add: undefined } : s, local, s.fwd ? 'forwards' : 'both'),
    )
    if (pausedAt !== null) a.pause()
    return a
  }
  /**
   * Colour keyframes (docs/spec/motion/custom-motion-extras.md, 12.9) on the nodes painted in
   * the element's own colours (`s.paint`): each node with the CSS property it takes, the
   * frame field and the field's first number (a gradient stop's)
   */
  function painted(el: HTMLElement, s: Step): [Element, string, 'fc' | 'sc' | 'gc', number][] {
    const p = s.paint
    const out: [Element, string, 'fc' | 'sc' | 'gc', number][] = []
    if (!p || typeof document === 'undefined') return out
    const probe = document.createElement('i')
    /** a colour as the browser writes it, '' when it is none */
    const norm = (c: string | null) => {
      probe.style.color = ''
      probe.style.color = c || ''
      return probe.style.color
    }
    const fill = p.fill ? norm(p.fill) : ''
    const stroke = p.stroke ? norm(p.stroke) : ''
    const all: Element[] = [el].concat(Array.prototype.slice.call(el.querySelectorAll('*')))
    for (const n of all) {
      // a run with a colour of its own keeps it; masks, clips and fills' tiles are not paint
      if (n.hasAttribute('data-run') || n.closest('mask,clipPath,marker,pattern,filter')) continue
      const f = n.getAttribute('fill')
      const k = n.getAttribute('stroke')
      const own = (n as HTMLElement).style && (n as HTMLElement).style.color
      if (fill && f && norm(f) === fill) out.push([n, 'fill', 'fc', 0])
      if (fill && p.text && own && norm(own) === fill) out.push([n, 'color', 'fc', 0])
      if (stroke && k && norm(k) === stroke) out.push([n, 'stroke', 'sc', 0])
      if (stroke && p.line && f && norm(f) === stroke) out.push([n, 'fill', 'sc', 0])
    }
    if (p.stops) {
      const shape = el.querySelector('[data-shape-d]')
      const m = /url\(#([^)]+)\)/.exec((shape && shape.getAttribute('fill')) || '')
      const grad = m
        ? Array.prototype.find.call(
            el.querySelectorAll('linearGradient,radialGradient'),
            (g: Element) => g.id === m[1],
          )
        : null
      if (grad)
        Array.prototype.forEach.call(grad.querySelectorAll('stop'), (n: Element, i: number) => {
          if (i < (p.stops || 0)) out.push([n, 'stopColor', 'gc', i * 4])
        })
    }
    return out
  }
  /** the step's colour keyframes on the element's painted nodes, `local` ms into it */
  function paint(el: HTMLElement, s: Step, local: number): Animation[] {
    const out: Animation[] = []
    for (const [n, prop, field, i] of painted(el, s)) {
      if (typeof (n as HTMLElement).animate !== 'function') continue
      const frames: Keyframe[] = []
      for (const f of s.kf || []) {
        const c = f[field]
        if (c && c.length > i + 3)
          frames.push({
            offset: f.o,
            easing: s.ease || 'linear',
            [prop]: rgba(c, i),
          })
      }
      if (!frames.length) continue
      const a = (n as HTMLElement).animate(frames, timing(s, local, s.fwd ? 'forwards' : 'both'))
      if (pausedAt !== null) a.pause()
      out.push(a)
    }
    return out
  }
  /** a step has played on a node: an exit leaves it hidden; what does not stay is dropped */
  function ended(run: Run, i: number) {
    if (run.s.kind === 'exit') {
      const el = run.nodes[i]!
      // shown again while it left: it stays
      if (
        runs.some(
          (r) => entrance(r.s) && r.at > run.at && r.at <= time() && r.nodes.indexOf(el) >= 0,
        )
      )
        return
      el.classList.add(HIDDEN)
    }
    if (!run.s.hold) clear(run, i)
  }
  function entrance(s: Step): boolean {
    return (s.kind || 'entrance') === 'entrance'
  }
  /** take a run's animations and pieces off a node */
  function clear(run: Run, i: number) {
    for (const a of run.anims[i] || []) a.cancel()
    run.anims[i] = []
    if (i === 0) drop(run)
    // the pieces on it are a split exit's that has taken over: they stay until its own end
    const el = run.nodes[i]!
    const left = (r: Run) => r !== run && r.s.kind === 'exit' && !!r.s.seg
    if (runs.some((r) => left(r) && (r.anims[r.nodes.indexOf(el)] || []).length)) return
    if (P) P.restore(el)
    relay(el)
  }
  /** the letters whose look has changed (`seg.i`), again in a text that was put back or split anew */
  function relay(el: HTMLElement) {
    for (const r of runs) {
      const i = r.nodes.indexOf(el)
      if (P && r.s.seg && r.s.seg.i && (r.anims[i] || []).length)
        r.anims[i] = P.mount(el, r.s, time() - r.at)
    }
  }
  /** an entrance starts on a node: an exit it was still playing would take it away again */
  function show(run: Run, el: HTMLElement) {
    el.classList.remove(HIDDEN)
    for (const r of runs) {
      const i = r.s.kind === 'exit' && r.at < run.at ? r.nodes.indexOf(el) : -1
      if (i >= 0 && r.anims[i] && r.anims[i]!.length) clear(r, i)
    }
  }
  /** take a run's pieces off the page */
  function drop(run: Run) {
    for (const n of run.bits || []) if (n.parentNode) n.parentNode.removeChild(n)
    run.bits = []
  }
  /** put a run on the page as the clock stands: its animations, and timers for its end */
  function mount(run: Run) {
    const s = run.s
    const local = time() - run.at
    if (s.kind === 'media') {
      // the clock has moved on since the step started (by microseconds when cross-origin
      // isolated), so only a rebuild leaves out a command whose time has passed
      if (pausedAt !== null || (run.sent && local > 0)) return
      run.sent = true
      for (const el of run.nodes) {
        const media = el.querySelector('video, audio') as HTMLMediaElement | null
        if (!media) continue
        timers.push(
          setTimeout(() => {
            if (s.effect === 'play') void Promise.resolve(media.play()).catch(() => undefined)
            else {
              media.pause()
              if (s.effect === 'stop') media.currentTime = 0
            }
          }, -local),
        )
      }
      return
    }
    // segments wrap the text anew: an exit's wait for its start, not to undo the entrance's (9.39)
    if (s.seg && (s.kind === 'exit' || s.fwd) && local < 0) {
      if (pausedAt === null) timers.push(setTimeout(() => mount(run), -local))
      return
    }
    run.nodes.forEach((el, i) => {
      // an entrance shows the element when it starts (never its first frame while it
      // waits: a clipped or moved copy); an emphasis or an exit plays on what is there
      if (entrance(s)) {
        if (local >= 0) show(run, el)
        else if (pausedAt === null) timers.push(setTimeout(() => show(run, el), -local))
      }
      const end = span(s)
      const done = local >= end
      const list: Animation[] = []
      const moving = !done || s.hold
      // segments, masks, overlays, a shader's canvas, a drifting lens and a living picture's
      // live canvas (docs/spec/living-photo.md, 3.2) first: the element's own animation steps
      // the mask
      if (moving && P && (s.seg || s.mask || s.ov || s.sty || s.gl || s.lens || s.lp)) {
        list.push(...P.mount(el, s, local))
        if (!s.seg || !s.seg.i) relay(el)
      }
      const a = moving ? animate(el, s, local) : null
      if (a) list.push(a)
      if (moving && s.paint) list.push(...paint(el, s, local))
      for (const p of s.parts || [])
        for (const n of partNodes(el, p.part)) {
          // its step has started: the part stops waiting at its first frame
          held = held.filter((h) => h.node !== n || (h.a.cancel(), false))
          const b = moving
            ? animate(n, { ...s, kf: p.kf, ease: p.ease, curve: p.curve, len: p.len }, local)
            : null
          if (b) list.push(b)
        }
      run.anims[i] = list
      if (!done && i === 0) run.anims[i] = run.anims[i]!.concat(extras(run, el, local))
      if (done) ended(run, i)
      else if (pausedAt === null && end < Infinity)
        timers.push(setTimeout(() => ended(run, i), end - local))
    })
  }

  /** text a count up is changing, with what it said (put back when the count ends) */
  const counted = new Map<Text, string>()
  function countText(el: HTMLElement, number: string): Text | null {
    const walker = document.createTreeWalker(el, 4)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n as Text
      const was = counted.has(text) ? (counted.get(text) as string) : text.data
      if (was.indexOf(number) >= 0) return text
    }
    return null
  }
  /** count-up text for the clock's time; on the next frame again while a count runs */
  function tick() {
    raf = 0
    let running = false
    const now = time()
    for (const run of runs) {
      const count = run.s.count
      if (!count || !count.frames.length) continue
      const local = now - run.at
      const last = count.frames.length - 1
      for (const el of run.nodes) {
        const text = countText(el, count.number)
        if (!text) continue
        const original = counted.has(text) ? (counted.get(text) as string) : text.data
        if (local >= run.s.duration) {
          text.data = original
          counted.delete(text)
          continue
        }
        counted.set(text, original)
        running = true
        const t = run.s.duration > 0 ? local / run.s.duration : 1
        const i = Math.min(last, Math.max(0, Math.floor(t * last)))
        const at = original.indexOf(count.number)
        text.data =
          original.slice(0, at) + count.frames[i] + original.slice(at + count.number.length)
      }
    }
    if (running && pausedAt === null) raf = nextFrame(tick)
  }
  /** playAuto's promises, and the clock time their sequence ends */
  let waiting: (() => void)[] = []
  let until = 0
  /** resolve them (the sequence has ended, or the show was stopped) */
  function settle() {
    const w = waiting
    waiting = []
    for (const f of w) f()
  }
  /** resolve them when the sequence ends on the clock, unless paused */
  function wait() {
    if (waiting.length && pausedAt === null) timers.push(setTimeout(settle, until - time()))
  }
  /** stop timers, frames and animations; put counted text back */
  function stop() {
    for (const t of timers) clearTimeout(t)
    timers = []
    if (raf) cancelFrame(raf)
    raf = 0
    for (const run of runs) {
      for (const list of run.anims) for (const a of list) a.cancel()
      drop(run)
    }
    for (const h of held) h.a.cancel()
    held = []
    if (P) P.restoreAll()
    counted.forEach((data, node) => (node.data = data))
    counted.clear()
  }
  /** each target's state before anything plays: hidden until its entrance */
  function hideAll() {
    for (const s of all) {
      if (s.kind === 'media') continue
      for (const el of nodes(s)) {
        if (edgeKind(s, false) === 'entrance') el.classList.add(HIDDEN)
        else el.classList.remove(HIDDEN)
        // a part waits at its first frame (an underline is not there before it is drawn)
        for (const p of s.parts || [])
          for (const n of partNodes(el, p.part)) {
            const first = p.kf[0]
            if (!first) continue
            const still = { ...s, kind: 'entrance' as const, duration: 1, curve: undefined }
            const a = animate(
              n,
              { ...still, kf: [first, { ...first, o: 1 }], ease: 'linear', len: p.len },
              1,
            )
            if (a) held.push({ node: n, a })
          }
      }
    }
  }
  /** everything played so far, put back on the page for the clock's time */
  function rebuild() {
    stop()
    hideAll()
    for (const run of runs) {
      run.anims = []
      mount(run)
    }
    tick()
    wait()
  }
  /**
   * start a group of steps at clock time `at` (`later`: the caller mounts them); returns the
   * ms until the last one ends
   */
  /** an additive Custom motion step: made after the others of its group (11.3) */
  function top(s: Step): boolean {
    return !!s.add && s.kind === 'emphasis' && !s.win
  }
  function play(steps: Step[], at: number, later?: 1): number {
    let start = 0
    let end = 0
    const tops: Run[] = []
    for (const step of steps) {
      const s = placed(step)
      start += s.delay
      const run: Run = { s, at: at + start, nodes: nodes(s), anims: [] }
      runs.push(run)
      if (!later) {
        if (top(s)) tops.push(run)
        else mount(run)
      }
      end = Math.max(end, start + s.duration)
    }
    tops.forEach(mount)
    if (!raf) tick()
    return end
  }
  /** back at rest: no element moved along its paths, every clip paused at its start */
  function rest() {
    pathEnds(all).forEach((_, el) => {
      el.style.translate = ''
      el.style.rotate = ''
    })
    for (const s of all)
      if (s.kind === 'media')
        for (const el of nodes(s)) {
          const media = el.querySelector('video, audio') as HTMLMediaElement | null
          if (media) {
            media.pause()
            media.currentTime = 0
          }
        }
  }
  /**
   * where an element's motion paths leave it (the last one that ran on it), and its turn
   * when the path orients it (custom-motion-extras.md, 12.4)
   */
  function pathEnds(steps: Step[]): Map<HTMLElement, [number, number, string]> {
    const out = new Map<HTMLElement, [number, number, string]>()
    for (const s of steps)
      if (s.kind === 'path' && s.kf && s.kf.length) {
        const end = s.kf[s.kf.length - 1]!
        const turn = end.rotate === undefined ? '' : end.rotate + 'deg'
        for (const el of nodes(s)) out.set(el, [end.x || 0, end.y || 0, turn])
      }
    return out
  }
  /**
   * A motion path from where its element stands: clicks on elements play theirs in any order,
   * and a path is compiled from where the slide's own order leaves the element (from its place
   * for a click on an element)
   */
  function placed(s: Step): Step {
    if (!timeline.triggers || s.kind !== 'path' || !s.kf || !s.kf.length) return s
    const el = nodes(s)[0]
    if (!el) return s
    const from = pathEnds(main.slice(0, Math.max(0, main.indexOf(s)))).get(el) || [0, 0]
    const at = stands.get(el) || [0, 0]
    const [dx, dy] = [at[0] - from[0], at[1] - from[1]]
    const out = { ...s, kf: s.kf.map((f) => ({ ...f, x: (f.x || 0) + dx, y: (f.y || 0) + dy })) }
    pathEnds([out]).forEach((end, node) => stands.set(node, end))
    return out
  }

  return {
    reset() {
      stop()
      settle()
      runs = []
      stands.clear()
      clickIndex = 0
      pausedAt = null
      rest()
      hideAll()
    },
    playAuto() {
      origin = perf()
      pausedAt = null
      const ms = play(timeline.auto, 0, 1)
      if (timeline.camera) play(timeline.camera, 0, 1)
      // loops start after the automatic sequence and repeat until the page leaves
      if (timeline.loops) play(timeline.loops, ms, 1)
      // what plays under the elements' other effects is made first, as the browser stacks
      // animations by when they were made (loops, the camera's clip; 9.26); after a reset
      // these are all the runs there are
      // and a video element's time over all of them (`win`: video.md, 1)
      // an additive Custom motion step on top of the others (custom-motion-extras.md, 12.3)
      const rank = (s: Step) => (s.win ? 3 : s.under ? 0 : top(s) ? 2 : 1)
      runs.sort((a, b) => rank(a.s) - rank(b.s)).forEach(mount)
      until = ms
      return new Promise((resolve) => {
        waiting.push(resolve)
        wait()
      })
    },
    next() {
      if (clickIndex >= timeline.clicks.length) return false
      play(timeline.clicks[clickIndex]!, time())
      clickIndex += 1
      return true
    },
    cancel() {
      stop()
      settle()
      runs = []
      for (const s of all) for (const el of nodes(s)) el.classList.remove(HIDDEN)
      rest()
    },
    finish() {
      stop()
      settle()
      runs = []
      clickIndex = timeline.clicks.length
      // every motion path played: each element where its paths end; the camera at rest
      stands = pathEnds(main)
      stands.forEach(([x, y, turn], el) => {
        el.style.translate = x + 'px ' + y + 'px'
        el.style.rotate = turn
      })
      // what else stays as its effect left it, long over
      play(
        main.filter((s) => s.hold && s.kind !== 'path'),
        -1e9,
      )
      for (const s of all) {
        if (s.kind === 'media') continue
        for (const el of nodes(s)) {
          // the end state: gone after an exit, there otherwise; what only a click on an
          // element brings in still waits for it
          const edge = edgeKind(s, true)
          if (edge === 'exit' || (!edge && edgeKind(s, false) === 'entrance'))
            el.classList.add(HIDDEN)
          else el.classList.remove(HIDDEN)
        }
      }
    },
    run(steps) {
      play(steps, time())
    },
    time,
    seek(t) {
      pausedAt = t
      rebuild()
    },
    resume() {
      if (pausedAt === null) return
      origin = perf() - pausedAt
      pausedAt = null
      rebuild()
    },
    animations(step) {
      const out: Animation[] = []
      const was = pausedAt
      pausedAt = 0
      for (const el of nodes(step)) {
        const a = animate(el, step, 0)
        if (a) out.push(a)
        for (const p of step.parts || [])
          for (const n of partNodes(el, p.part)) {
            // a stroke dashes by its length on the page, as a played entrance does (9.21)
            const b = animate(n, { ...step, kf: p.kf, ease: p.ease, curve: p.curve, len: p.len }, 0)
            if (b) out.push(b)
          }
      }
      pausedAt = was
      return out
    },
  }
}

/** the player's source, embedded in exported HTML */
export const PLAYER_SOURCE = artboardPlayer.toString()
