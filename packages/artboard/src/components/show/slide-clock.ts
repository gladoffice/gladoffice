// SPDX-License-Identifier: Apache-2.0
// How a slide with a timeline plays in a show (docs/spec/editors/design-animation.md, Animated
// presentations): from stop to stop, a click between them. One clock drives every window.
import type { Player } from '../../animation/player'
import { stopsOf } from '../../animation/slide-timeline'
import type { Step, Timeline } from '../../animation/timeline'
import { timedElements } from '../../animation/timeline-starts'
import type { Page, SlideTimeline } from '../../types'
import { ui } from '../uiState.svelte'
import { syncStageMedia } from '../video/stage-media'

/** where the slide stands: at `at` ms, moving on from there (`since`, performance.now) to `until`, or still */
export interface ClockMoment {
  at: number
  until: number
  run: boolean
  since: number
}

const now = () => performance.now()

export class SlideClock {
  readonly #stops: readonly number[]
  readonly #changed: (moment: ClockMoment) => void
  readonly #stopped: () => void
  /** the stop it plays to or waits at: the segment on show */
  #segment = 0
  #playing = false
  /** the farthest it came, two to a segment: it plays, it stands at its stop */
  #farthest = 0
  #timer: ReturnType<typeof setTimeout> | undefined

  /** `changed`: the slide goes on from, or stands at, another moment; `stopped`: at a stop */
  constructor(
    timeline: SlideTimeline,
    changed: (moment: ClockMoment) => void,
    stopped: () => void = () => undefined,
  ) {
    this.#stops = stopsOf(timeline)
    this.#changed = changed
    this.#stopped = stopped
  }

  get segment(): number {
    return this.#segment
  }

  start() {
    this.#play(0)
  }
  /** the slide's end, as going back to it shows it */
  finish() {
    this.#farthest = 2 * this.#stops.length - 1
    this.#stop(this.#stops.length - 1)
  }
  /** on to the pause point while it plays, past it while it waits; false at the slide's end */
  forward(): boolean {
    if (this.#playing) this.#stop(this.#segment)
    else if (this.#segment < this.#stops.length - 1) this.#play(this.#segment + 1)
    else return false
    return true
  }
  /** the pause point before; false in the first segment */
  back(): boolean {
    if (!this.#segment) return false
    this.#stop(this.#segment - 1)
    return true
  }
  close() {
    clearTimeout(this.#timer)
  }

  /** a talk being recorded hears each stop and each start of the next segment, the first time only */
  #tell() {
    const step = 2 * this.#segment + (this.#playing ? 0 : 1)
    if (step <= this.#farthest) return
    this.#farthest = step
    ui.talk?.click()
  }
  #play(segment: number) {
    clearTimeout(this.#timer)
    const at = this.#stops[segment - 1] ?? 0
    this.#segment = segment
    this.#playing = true
    this.#tell()
    const until = this.#stops[segment]!
    this.#timer = setTimeout(() => this.#stop(segment, true), until - at)
    this.#changed({ at, until, run: true, since: now() })
  }
  #stop(segment: number, arrived = false) {
    clearTimeout(this.#timer)
    this.#segment = segment
    this.#playing = false
    this.#tell()
    // the slide's end does not stand still: its loops go on
    const last = segment === this.#stops.length - 1
    const at = this.#stops[segment]!
    if (!(last && arrived)) this.#changed({ at, until: at, run: last, since: now() })
    this.#stopped()
  }
}

/** a slide on a clock: without its clips' commands, which `playMoment` follows itself */
export const withoutClips = (page: Page, timeline: Timeline): Timeline =>
  page.timeline
    ? {
        ...timeline,
        auto: timeline.auto.map((s) => (s.kind === 'media' ? { ...s, id: '' } : s)),
      }
    : timeline

/**
 * Put the slide in `root` at the clock's moment; returns what stops its clips' timers. A slide
 * that waits stands just before the moment, so that what starts there is not yet to be seen.
 */
export function playMoment(
  root: HTMLElement,
  player: Player,
  page: Page,
  timeline: Timeline,
  { at, until, run, since }: ClockMoment,
  silent = false,
): () => void {
  const from = run ? at + now() - since : Math.max(0, at - 1e-3)
  player.seek(from)
  if (run) player.resume()
  if (silent) return () => undefined
  const clips = (t: number) =>
    syncStageMedia(root, page, timeline, t, { playing: run, muted: false })
  clips(from)
  if (!run) return () => undefined
  const music = new Set(
    timedElements(page).flatMap(({ el }) => (el.type === 'media' && el.music ? [el.id] : [])),
  )
  const timers: ReturnType<typeof setTimeout>[] = []
  const then = (at: number, act: (at: number) => void) => {
    if (at > from && at < until) timers.push(setTimeout(act, at - from, at))
  }
  for (const time of Object.values(timeline.times ?? {}))
    for (const edge of [time.start, time.end]) if (edge !== undefined) then(edge, clips)
  let start = 0
  for (const s of timeline.auto) {
    start += s.delay
    if (s.kind !== 'media') continue
    if (!music.has(s.id)) then(start, clips)
    // background music goes on over the pause points: only its own commands reach it
    else if (start >= at) then(Math.max(start, from + 1e-3), () => command(root, s))
  }
  return () => timers.forEach(clearTimeout)
}

function command(root: HTMLElement, s: Step) {
  const media = root.querySelector<HTMLMediaElement>(
    `[data-el-id="${CSS.escape(s.id)}"] :is(video, audio)`,
  )
  if (s.effect === 'play') void media?.play().catch(() => undefined)
  else media?.pause()
}

/** a slide's clock in a window that plays it on its own (Present) */
export class StageClock extends SlideClock {
  #unclip = () => {}
  #closed = false

  /** it starts once the slide has `arrived`, or stands at its end when `back` */
  constructor(
    stage: { root: HTMLElement; player: Player; page: Page; timeline: Timeline },
    arrived: Promise<unknown> | null,
    back: boolean,
    changed: (moment: ClockMoment) => void,
    stopped: () => void,
  ) {
    const { root, player, page, timeline } = stage
    super(
      page.timeline!,
      (moment) => {
        this.#unclip()
        this.#unclip = playMoment(root, player, page, timeline, moment)
        changed(moment)
      },
      stopped,
    )
    player.reset()
    void Promise.resolve(arrived).then(() => {
      if (this.#closed) return
      void player.playAuto()
      if (back) this.finish()
      else this.start()
    })
  }
  override close() {
    super.close()
    this.#closed = true
    this.#unclip()
  }
}

/** the steps that start while the slide goes on from the moment, for their sounds */
export function stepsFrom(steps: readonly Step[], { at, until, run }: ClockMoment): Step[] {
  if (!run) return []
  let start = 0
  let prev = at
  return steps.flatMap((s) => {
    start += s.delay
    if (start < at || start >= until) return []
    const step = { ...s, delay: start - prev }
    prev = start
    return [step]
  })
}
