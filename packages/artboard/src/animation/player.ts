// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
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
  const all = timeline.auto.concat(...timeline.clicks)
  /** a step played at clock time `at` on its targets, with the animations it runs */
  type Run = { s: Step; at: number; nodes: HTMLElement[]; anims: Animation[][] }
  let runs: Run[] = []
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
  /** a target's first or last effect that moves it (media commands do not) */
  function edgeKind(of: { id: string; paragraph?: number }, last: boolean): string | null {
    let found: string | null = null
    for (const s of all) {
      const kind = s.kind || 'entrance'
      if (target(s) !== target(of) || kind === 'media') continue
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
  /** a keyframe as CSS: opacity on the target's own, moves, scale, turn and clip */
  function css(f: NonNullable<Step['kf']>[number], s: Step): Keyframe {
    const out: Keyframe = { offset: f.o, easing: s.ease || 'linear' }
    const r = (n: number) => Math.round(n * 1e4) / 1e4
    if (f.opacity !== undefined)
      out.opacity = String(r(f.opacity * (s.base === undefined ? 1 : s.base)))
    const len = (px?: number, pct?: number) =>
      pct ? (px ? 'calc(' + r(pct) + '% + ' + r(px) + 'px)' : r(pct) + '%') : r(px || 0) + 'px'
    if (f.x !== undefined || f.y !== undefined || f.xp !== undefined || f.yp !== undefined)
      out.translate = len(f.x, f.xp) + ' ' + len(f.y, f.yp)
    if (f.scale !== undefined) out.scale = String(r(f.scale))
    if (f.rotate !== undefined) out.rotate = r(f.rotate) + 'deg'
    if (f.inset) out.clipPath = 'inset(' + f.inset.map((n) => r(n) + '%').join(' ') + ')'
    if (f.circle)
      out.clipPath =
        'circle(' + r(f.circle[0]) + '% at ' + r(f.circle[1]) + '% ' + r(f.circle[2]) + '%)'
    // masks, filters and clips of the batch 1 effects (docs/spec/motion.md, 9.7)
    if (f.sy !== undefined)
      out.scale =
        r(f.scale === undefined ? 1 : f.scale) +
        ' ' +
        r((f.scale === undefined ? 1 : f.scale) * f.sy)
    if (f.poly) {
      const pts: string[] = []
      for (let i = 0; i + 1 < f.poly.length; i += 2)
        pts.push(r(f.poly[i]!) + '% ' + r(f.poly[i + 1]!) + '%')
      out.clipPath = 'polygon(' + pts.join(',') + ')'
    }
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
    const fl: string[] = []
    if (f.blur !== undefined) fl.push('blur(' + r(f.blur) + 'px)')
    if (f.bright !== undefined) fl.push('brightness(' + r(f.bright) + ')')
    if (f.contrast !== undefined) fl.push('contrast(' + r(f.contrast) + ')')
    if (f.gray !== undefined) fl.push('grayscale(' + r(f.gray) + ')')
    if (f.sepia !== undefined) fl.push('sepia(' + r(f.sepia) + ')')
    if (f.sat !== undefined) fl.push('saturate(' + r(f.sat) + ')')
    if (f.hue !== undefined) fl.push('hue-rotate(' + r(f.hue) + 'deg)')
    if (f.glow !== undefined) fl.push('drop-shadow(0 0 ' + r(f.glow) + 'px currentColor)')
    if (f.shadow)
      fl.push(
        'drop-shadow(0 ' +
          r(f.shadow[0]) +
          'px ' +
          r(f.shadow[1]) +
          'px rgba(0,0,0,' +
          r(f.shadow[2]) +
          '))',
      )
    if (fl.length) out.filter = fl.join(' ')
    if (s.origin) out.transformOrigin = s.origin
    return out
  }
  const P = (pieces || (typeof motionPieces === 'function' ? motionPieces : null))?.({
    css: (f, ease) => css(f, { ease } as Step),
    paused: () => pausedAt !== null,
  })
  /** the step's animation on one node, `local` ms into it (negative: not started yet) */
  function animate(el: HTMLElement, s: Step, local: number): Animation | null {
    if (!s.kf || !s.kf.length || typeof el.animate !== 'function') return null
    const a = el.animate(
      s.kf.map((f) => css(f, s)),
      {
        duration: Math.max(0, s.duration),
        delay: -local,
        fill: 'both',
        easing: s.curve || 'linear',
        iterations: s.kind === 'loop' ? Infinity : 1,
        composite: s.add ? 'add' : 'replace',
      },
    )
    if (pausedAt !== null) a.pause()
    return a
  }
  /** a step has played on a node: an exit leaves it hidden; what does not stay is dropped */
  function ended(run: Run, i: number) {
    if (run.s.kind === 'exit') run.nodes[i]!.classList.add(HIDDEN)
    if (!run.s.hold) {
      for (const a of run.anims[i] || []) a.cancel()
      run.anims[i] = []
      if (P) P.restore(run.nodes[i]!)
    }
  }
  /** put a run on the page as the clock stands: its animations, and timers for its end */
  function mount(run: Run) {
    const s = run.s
    const local = time() - run.at
    if (s.kind === 'media') {
      if (pausedAt !== null || local > 0) return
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
    run.nodes.forEach((el, i) => {
      // an entrance shows the element (its first frame holds until it starts); an
      // emphasis or an exit plays on what is there
      if ((s.kind || 'entrance') === 'entrance') el.classList.remove(HIDDEN)
      const done = s.kind !== 'loop' && local >= s.duration
      const live = !done || !!s.hold
      // segments, masks and overlays first: the element's own animation steps the mask
      const more = live && P && (s.seg || s.mask || s.ov || s.sty) ? P.mount(el, s, local) : []
      const a = live ? animate(el, s, local) : null
      run.anims[i] = (a ? [a] : []).concat(more)
      if (done) ended(run, i)
      else if (pausedAt === null && s.kind !== 'loop')
        timers.push(setTimeout(() => ended(run, i), s.duration - local))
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
  /** stop timers, frames and animations; put counted text back */
  function stop() {
    for (const t of timers) clearTimeout(t)
    timers = []
    if (raf) cancelFrame(raf)
    raf = 0
    for (const run of runs) for (const list of run.anims) for (const a of list) a.cancel()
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
  }
  /** start a group of steps at clock time `at`; returns the ms until the last one ends */
  function play(steps: Step[], at: number): number {
    let start = 0
    let end = 0
    for (const s of steps) {
      start += s.delay
      const run: Run = { s, at: at + start, nodes: nodes(s), anims: [] }
      runs.push(run)
      mount(run)
      end = Math.max(end, start + s.duration)
    }
    if (!raf) tick()
    return end
  }
  function clips(pausing: boolean) {
    for (const s of all)
      if (s.kind === 'media')
        for (const el of nodes(s)) {
          const media = el.querySelector('video, audio') as HTMLMediaElement | null
          if (media && pausing) {
            media.pause()
            media.currentTime = 0
          }
        }
  }
  /** where an element's motion paths leave it (the last one that ran on it) */
  function pathEnds(): Map<HTMLElement, string> {
    const out = new Map<HTMLElement, string>()
    for (const s of all)
      if (s.kind === 'path' && s.kf && s.kf.length) {
        const end = s.kf[s.kf.length - 1]!
        for (const el of nodes(s)) out.set(el, (end.x || 0) + 'px ' + (end.y || 0) + 'px')
      }
    return out
  }

  return {
    reset() {
      stop()
      runs = []
      clickIndex = 0
      pausedAt = null
      pathEnds().forEach((_, el) => (el.style.translate = ''))
      clips(true)
      hideAll()
    },
    playAuto() {
      origin = perf()
      pausedAt = null
      const ms = play(timeline.auto, 0)
      if (timeline.camera) play(timeline.camera, 0)
      // loops start after the automatic sequence and repeat until the page leaves
      if (timeline.loops) play(timeline.loops, ms)
      return new Promise((resolve) => {
        timers.push(setTimeout(resolve, ms))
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
      runs = []
      pathEnds().forEach((_, el) => (el.style.translate = ''))
      for (const s of all) for (const el of nodes(s)) el.classList.remove(HIDDEN)
      clips(true)
    },
    finish() {
      stop()
      runs = []
      clickIndex = timeline.clicks.length
      // every motion path played: each element where its paths end; the camera at rest
      pathEnds().forEach((at, el) => (el.style.translate = at))
      for (const s of all) {
        if (s.kind === 'media') continue
        for (const el of nodes(s)) {
          // the end state: gone after an exit, there otherwise
          if (edgeKind(s, true) === 'exit') el.classList.add(HIDDEN)
          else el.classList.remove(HIDDEN)
        }
      }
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
      for (const el of nodes(step)) {
        const was = pausedAt
        pausedAt = 0
        const a = animate(el, step, 0)
        pausedAt = was
        if (a) out.push(a)
      }
      return out
    },
  }
}

/** the player's source, embedded in exported HTML */
export const PLAYER_SOURCE = artboardPlayer.toString()
