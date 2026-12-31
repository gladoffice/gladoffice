// SPDX-License-Identifier: Apache-2.0
// The sampler (docs/spec/motion.md, 1.7): what every animated element of a page looks like
// at time `t`, as a pure function of the page, the time and the options. The live player
// plays the same compiled timeline; the video export steps `t` frame by frame.
import type { Page } from '../types'
import { easing } from './easing'
import { countFrame } from './countup'
import { combine, frameAt, type MotionFrame, type MotionKeyframe } from './frame'
import type { Piece } from './registry'
import { reduceTimeline, type MotionLevel } from './reduce'
import { buildTimeline, groupEnd, shownAt, type Step, type Timeline } from './timeline'
import { scrollMath } from './scroll'

interface SampleOptions {
  /** the page's size */
  width: number
  height: number
  /** the document's motion seed (random.ts documentSeed) */
  seed?: string
  /** when each click group started, in ms on the page's clock; later clicks have not played */
  clicks?: number[]
  motion?: MotionLevel
  /** websites: the scroll progress (0–1) of a step's band (default 0.5, at rest) */
  scroll?: (range: { top: number; height: number }) => number
  /**
   * websites: the viewport in page px, its top on the page as scrolled (pins included), for
   * the scroll module's steps (docs/spec/motion.md, 9.11); without it they are at rest
   */
  view?: { top: number; height: number; page?: number }
  /** the elements the pointer or keyboard focus is on (their hover steps at full) */
  hover?: string[]
  /** the static state that exports draw (1.6): every entrance done, no exit, all at rest */
  final?: boolean
}

/** an element (or one paragraph of it, keyed `id#paragraph`) at one moment */
export interface ElementState extends MotionFrame {
  /** shown: false before its entrance and after its exit */
  visible: boolean
  /** outside its time in a video (docs/spec/video.md, 1): not drawn at all */
  out?: true
  /** the opacity factor is on top of this, the target's own */
  base: number
  /** a count up: the element's text as it reads at this moment */
  text?: string
  /** generated pieces in play (docs/spec/motion.md, 9.8): each with its frame now */
  pieces?: (Omit<Piece, 'kf'> & { frame: MotionFrame })[]
  /** a segmented effect (9.9): each segment's frame, in play order */
  segments?: MotionFrame[]
}

/**
 * The run of each of `n` segments of an effect lasting `duration` ms (pieces.ts plays the
 * same): a segment's own run and the stagger, shrunk so the last ends with the effect.
 */
export function segmentTiming(
  seg: Pick<NonNullable<Step['seg']>, 'st' | 'd' | 'm'>,
  duration: number,
  n: number,
): { d: number; st: number } {
  const D = Math.max(1, duration)
  const st0 = seg.st || 0
  let d = Math.min(D, seg.d || Math.max(D * (seg.m || 0.5), D - st0 * (n - 1)))
  const st = n > 1 ? Math.min(st0, (D - d) / (n - 1)) : 0
  if (!seg.d && n > 1) d = D - st * (n - 1)
  return { d, st }
}

/** each segment's frame `local` ms into a segmented step */
export function segmentFrames(s: Step, local: number): MotionFrame[] {
  const seg = s.seg
  if (!seg?.n) return []
  const at = (kf: MotionKeyframe[], e: string | undefined, t: number, d: number) =>
    frameAt(kf, d > 0 ? Math.min(1, Math.max(0, t / d)) : 1, easing(e))
  if (seg.per)
    return Array.from({ length: seg.n }, (_, i) => {
      const cell = seg.per![i]
      return cell?.k ? at(cell.k, cell.e, local, s.duration) : {}
    })
  if (!seg.kf) return []
  const { d, st } = segmentTiming(seg, s.duration, seg.n)
  return Array.from({ length: seg.n }, (_, i) => at(seg.kf!, seg.e, local - i * st, d))
}

const keyOf = (s: { id: string; paragraph?: number }) =>
  s.paragraph == null ? s.id : `${s.id}#${s.paragraph}`

/** the frame of a compiled step `local` ms into it (before: its first frame) */
export function stepFrame(s: Step, local: number): MotionFrame {
  if (!s.kf?.length) return {}
  const loop = s.kind === 'loop' && s.duration > 0
  const p = s.duration > 0 ? (loop ? (local % s.duration) / s.duration : local / s.duration) : 1
  return frameAt(s.kf, local < 0 ? 0 : p, easing(s.ease), s.curve ? easing(s.curve) : undefined)
}

/**
 * Each step that plays and its start on the page's clock, in the order the player starts
 * them: the automatic sequence and the camera from 0, loops after the automatic sequence,
 * each click group from its time (`clicks`) once that time is at or before `t`.
 */
export function stepRuns(
  timeline: Timeline,
  clicks?: readonly number[],
  t = Infinity,
): { s: Step; at: number; g: number }[] {
  const runs: { s: Step; at: number; g: number }[] = []
  // `g`: the group the player makes it with (0: the page's start, k + 1: click k)
  const group = (steps: Step[] | undefined, at: number, g = 0) => {
    let start = 0
    for (const s of steps ?? []) {
      start += s.delay
      runs.push({ s, at: at + start, g })
    }
  }
  group(timeline.auto, 0)
  group(timeline.camera, 0)
  group(timeline.loops, groupEnd(timeline.auto))
  timeline.clicks.forEach((steps, k) => {
    const at = clicks?.[k]
    if (at !== undefined && at <= t) group(steps, at, k + 1)
  })
  return runs
}

/**
 * Every animated element of a compiled timeline at `t` (ms on the page's clock, the auto
 * group starting at 0), as the player shows it: later animations replace a property,
 * the camera and scroll parallax add to it; loops and the camera's clip play under the rest.
 */
export function sampleTimeline(
  timeline: Timeline,
  t: number,
  opts: Pick<SampleOptions, 'clicks' | 'scroll' | 'hover' | 'final' | 'view'> & {
    /** a count up's element text, by element id */
    texts?: Map<string, string>
  } = {},
): Map<string, ElementState> {
  const all = timeline.auto.concat(...timeline.clicks)
  const out = new Map<string, ElementState>()
  const state = (s: Step) => {
    const key = keyOf(s)
    let st = out.get(key)
    if (!st) {
      st = { visible: true, base: s.base ?? 1 }
      out.set(key, st)
    }
    return st
  }
  // before anything plays: hidden when its first entrance or exit is an entrance (an
  // emphasis, a loop or a path before it plays on the hidden element; media commands and
  // the rest do not count)
  const first = new Map<string, string>()
  for (const s of all) {
    const kind = s.kind ?? 'entrance'
    if ((kind === 'entrance' || kind === 'exit') && !first.has(keyOf(s))) first.set(keyOf(s), kind)
  }
  for (const s of [
    ...all,
    ...(timeline.camera ?? []),
    ...(timeline.scroll ?? []),
    ...(timeline.hover ?? []),
    ...(timeline.scrub ?? []),
  ])
    if (s.kind !== 'media') state(s).visible = opts.final || first.get(keyOf(s)) !== 'entrance'
  if (opts.final) return out

  // what has started, in the order the player starts it
  const runs = stepRuns(timeline, opts.clicks, t)
  // what plays under the elements' other effects is made first (loops, the camera's clip;
  // 9.26), an additive Custom motion step after the others of its group (motion/
  // custom-motion-extras.md, 12.3)
  const rank = (r: { s: Step; g: number }) =>
    r.s.under ? -1 : r.g * 2 + +(!!r.s.add && r.s.kind === 'emphasis' && !r.s.win)
  runs.sort((a, b) => rank(a) - rank(b))

  const frames = new Map<string, { frame: MotionFrame; add?: boolean }[]>()
  /** the letters whose look has changed so far (`seg.i`), under a later effect's (player.ts relay) */
  const looks = new Map<string, MotionFrame[]>()
  const push = (s: Step, frame: MotionFrame, key = keyOf(s)) => {
    const list = frames.get(key) ?? []
    list.push({ frame, add: s.add })
    frames.set(key, list)
  }
  /** a step's parts (docs/spec/motion.md, 9.7), each as `id@part`, `local` ms into it */
  const parts = (s: Step, local: number) => {
    for (const p of s.parts ?? []) {
      const key = `${keyOf(s)}@${p.part}`
      if (!out.has(key)) out.set(key, { visible: true, base: 1 })
      push(s, stepFrame({ ...s, kf: p.kf, ease: p.ease, curve: p.curve }, local), key)
    }
  }
  // a part waits at its first frame until its step plays (a scroll step's follows the scroll)
  const started = new Set([...runs.map((r) => r.s), ...(timeline.scroll ?? [])])
  for (const s of all) if (!started.has(s)) parts(s, -1)
  for (const { s, at } of runs) {
    // a video's element times: the element is left out below, outside its time (`win`)
    if (s.kind === 'media' || s.win) continue
    const local = t - at
    const st = state(s)
    // an entrance shows its element once it starts, never its first frame while it waits
    if ((s.kind ?? 'entrance') === 'entrance' && local >= 0) st.visible = true
    // a loop runs until the page leaves, or for its periods (`reps`)
    const end = s.kind === 'loop' ? (s.reps ? s.reps * s.duration : Infinity) : s.duration
    const done = local >= end
    if (done && s.kind === 'exit') st.visible = false
    // a step in sequence waits at the earlier step's frames (12.12)
    if ((!done || s.hold) && !(s.fwd && local < 0)) {
      push(s, stepFrame(s, local))
      parts(s, local)
    }
    // an exit's segments take over from the entrance's when it starts (9.39)
    if (s.seg?.n && !((s.kind === 'exit' || s.fwd) && local < 0)) {
      const under = looks.get(keyOf(s))
      if (!done || s.hold)
        st.segments = segmentFrames(s, local).map((f, i) => {
          const look = under?.[i]
          return look ? { ...look, ...f, ...(look.fs && f.fs && { fs: look.fs * f.fs }) } : f
        })
      else if (under) st.segments = under
      else delete st.segments
      if (s.seg.i && s.hold) looks.set(keyOf(s), st.segments!)
    }
    if (s.pieces && !done && local >= 0) {
      const q = !(s.duration > 0)
        ? 1
        : s.kind === 'loop'
          ? (local % s.duration) / s.duration
          : local / s.duration
      st.pieces = s.pieces.map(({ kf, ...piece }) => ({
        ...piece,
        frame: frameAt(kf, Math.min(1, Math.max(0, q))),
      }))
    }
    // a count up: the number for this moment, the text as written once it has played
    const count = s.count
    const text = opts.texts?.get(s.id)
    if (count && count.frames.length && text !== undefined) {
      const n = text.indexOf(count.number)
      st.text =
        local >= s.duration || n < 0
          ? text
          : text.slice(0, n) +
            countFrame(count, local, s.duration) +
            text.slice(n + count.number.length)
    }
  }
  for (const s of timeline.scroll ?? []) {
    const p = Math.min(1, Math.max(0, opts.scroll && s.range ? opts.scroll(s.range) : 0.5))
    if (s.kf) push(s, stepFrame(s, p * s.duration))
    // a far picture's parallax pans its picture part (2.4, Inside the frame)
    parts(s, p * s.duration)
  }
  // the scroll module's steps and pins (docs/spec/motion.md, 9.11): moves add to the rest
  const view = opts.view
  if (view && (timeline.scrub || timeline.pins)) {
    const pins = timeline.pins ?? []
    const m = scrollMath(pins, view.height, view.page)
    const v = view.top
    const move = (id: string, y: number) => {
      if (!out.has(id)) out.set(id, { visible: true, base: 1 })
      push({ id, add: true } as Step, { y }, id)
    }
    // what follows a pinned section moves with it (docs/spec/motion.md, 9.24)
    pins.forEach((p, j) => {
      for (const id of [p.id, ...(p.below ?? [])]) move(id, m.pinY(j, v))
    })
    for (const s of timeline.scrub ?? []) {
      if (s.stick) move(s.id, m.stickY(s, v))
      if (!s.w || s.color) continue
      const p = m.progress(s, v)
      if (s.kf?.length) push(s, stepFrame(s, p * s.duration))
      parts(s, p * s.duration)
      const text = opts.texts?.get(s.id)
      if (s.count && text !== undefined) {
        const f = s.count.frames
        const i = text.indexOf(s.count.number)
        if (i >= 0)
          state(s).text =
            text.slice(0, i) +
            f[Math.round(p * (f.length - 1))] +
            text.slice(i + s.count.number.length)
      }
    }
  }
  for (const s of timeline.hover ?? []) {
    // a press plays when any element of its button is pressed (9.18)
    const local = (s.on ?? [s.id]).some((id) => opts.hover?.includes(id)) ? s.duration : 0
    push(s, stepFrame(s, local))
    parts(s, local)
  }
  for (const [key, list] of frames) Object.assign(out.get(key)!, combine(list))
  // a video's element outside its time is not drawn (docs/spec/video.md, 1)
  for (const [id, time] of Object.entries(timeline.times ?? {})) {
    if (shownAt(time, t)) continue
    const st = out.get(id) ?? { visible: true, base: 1 }
    st.visible = false
    st.out = true
    out.set(id, st)
  }
  return out
}

/**
 * Every animated element of `page` at `t` (docs/spec/motion.md, 1.7): the page's timeline
 * compiled for its size and seed, reduced to the motion level, then sampled.
 */
export function samplePage(page: Page, t: number, opts: SampleOptions): Map<string, ElementState> {
  const timeline = reduceTimeline(
    buildTimeline(page, { width: opts.width, height: opts.height, seed: opts.seed ?? '' }),
    opts.motion ?? 'full',
  )
  const texts = new Map<string, string>()
  const walk = (els: Page['elements']) => {
    for (const el of els) {
      if (el.type === 'text') texts.set(el.id, el.text)
      if (el.type === 'group') walk(el.children)
    }
  }
  walk(page.elements)
  // the page's height as designed: windows end by its last scroll position (9.19)
  const view = opts.view && { page: opts.height, ...opts.view }
  return sampleTimeline(timeline, t, { ...opts, texts, ...(view ? { view } : {}) })
}
