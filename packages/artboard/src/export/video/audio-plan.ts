// SPDX-License-Identifier: Apache-2.0
// The sounds of a video export (docs/spec/video.md, 4. Sound in the preview and in the
// export): every sound with its time on the video's clock, as the show plays it. Pure: no
// DOM and no Web Audio, so the tests and the mixer read the same list.
import type {
  ArtboardDocument,
  AudioClip,
  AudioSynth,
  CanvasElement,
  EffectSound,
  ElementTime,
  MediaElement,
} from '../../types'
import type { Step } from '../../animation/timeline'
import { loopSoundOf } from '../../sound/loop-sound'
import { documentSounds, isEffectSound } from '../../sound/sounds'
import { clipSettings, clipSource, isVideo, validRate } from '../../video/model'
import { duckEnvelope, sceneVoices, type DuckPoints } from '../../video/duck'
import { heldTime, pageClock, type PlannedPage, type VideoPlan } from './plan'

/** a sound on the video's clock */
export interface PlannedSound {
  /** effect and transition sounds, a page's background music, a clip's sound, an audio track's clip */
  role: 'effect' | 'transition' | 'music' | 'media' | 'track'
  /** the media element or audio clip it is */
  id?: string
  /** what the notice calls it when it cannot be read */
  name: string
  /**
   * a built-in sound's id (`@gladoffice/music-core/sfx`), the audio as a data or blob URL,
   * or a synthesized clip's sound key (`clipSource`)
   */
  src: string
  /** a synthesized clip's sound (docs/spec/video.md, 1), rendered by `src` once */
  synth?: AudioSynth
  /** ms on the video's clock when it starts */
  start: number
  /** ms played; absent: the source once, to its end */
  duration?: number
  /** ms into the source where it starts */
  offset: number
  /** 0 to 1 */
  volume: number
  /** ms */
  fadeIn: number
  fadeOut: number
  /**
   * one part of a sound that is paused, or that the video begins or ends within: ms of it
   * played before this part and after it. Its fades are those of the whole sound
   */
  before?: number
  after?: number
  /** the source repeats to fill `duration` */
  loop: boolean
  /** a video clip may have no sound at all: one that cannot be read is not named */
  quiet?: true
  /** an audio track's clip: the lane it sits on; `voice` for a scene's recorded voice too */
  lane?: AudioClip['track']
  /**
   * a video's media clip played faster or slower (docs/spec/video.md, 11): the source is
   * resampled, so its pitch follows; `offset` is in the source's ms. Absent: 1. An audio
   * clip's own `rate` too (docs/spec/video.md, 4, Per-clip rate)
   */
  rate?: number
  /** a music clip ducking under the voice: its gain envelope on the video's clock (video/duck.ts) */
  duck?: DuckPoints
}

const sound = (
  s: Pick<PlannedSound, 'role' | 'name' | 'src' | 'start'> & Partial<PlannedSound>,
): PlannedSound => ({ offset: 0, volume: 1, fadeIn: 0, fadeOut: 0, loop: false, ...s })

/** a transition or effect sound's name and source */
const named = (s: EffectSound) =>
  typeof s === 'string' ? { name: s, src: s } : { name: s.name, src: s.src }

/** each step of a group with its start (ms from the group's start), as the player sums delays */
function starts(steps: readonly Step[]): { at: number; step: Step }[] {
  let at = 0
  return steps.map((step) => ({ at: (at += step.delay), step }))
}

/** the page's media elements, groups included, hidden ones left out (they do not play) */
function mediaOf(els: readonly CanvasElement[], out: MediaElement[] = []): MediaElement[] {
  for (const el of els) {
    if (el.hidden) continue
    if (el.type === 'media') out.push(el)
    else if (el.type === 'group') mediaOf(el.children, out)
  }
  return out
}

/**
 * Where each element of a video's scene shows on the scene's clock (spec section 1), by
 * id: its own time, else its group's; elements shown the whole scene are left out.
 */
function windows(
  els: readonly CanvasElement[],
  out = new Map<string, { start: number; end: number }>(),
  inherited?: ElementTime,
): Map<string, { start: number; end: number }> {
  for (const el of els) {
    const time = el.time?.start !== undefined || el.time?.end !== undefined ? el.time : inherited
    if (time) out.set(el.id, { start: time.start ?? 0, end: time.end ?? Infinity })
    if (el.type === 'group') windows(el.children, out, time)
  }
  return out
}

/**
 * When a clip is heard on its page's clock, as the show plays it: from a Play on (from
 * where it was: a Pause keeps its place, a Stop goes back to its start) until a Pause or a
 * Stop, the page's end or the end of its time (video documents).
 */
export function mediaSpans(
  commands: readonly { at: number; effect: string }[],
  end: number,
): { from: number; to: number; offset: number }[] {
  const spans: { from: number; to: number; offset: number }[] = []
  let position = 0
  let playing: number | null = null
  const stop = (at: number) => {
    if (playing === null) return
    const to = Math.min(at, end)
    if (to > playing) spans.push({ from: playing, to, offset: position })
    position += Math.max(0, to - playing)
    playing = null
  }
  for (const c of [...commands].sort((a, b) => a.at - b.at)) {
    if (c.at >= end) break
    if (c.effect === 'play') {
      if (playing === null) playing = c.at
    } else {
      stop(c.at)
      if (c.effect === 'stop') position = 0
    }
  }
  stop(end)
  return spans
}

/** the parts of `from` to `to` between the pause points, where a clip stands still */
function betweenHolds({ holds = [] }: PlannedPage, from: number, to: number) {
  const cuts = [from, ...holds.map((h) => h.at).filter((at) => at > from && at < to), to]
  return cuts.slice(1).map((end, k) => ({ from: cuts[k]!, to: end }))
}

/** what is heard of a sound in a video of `end` ms that is a part of its page (`planPart`) */
function within(s: PlannedSound, end: number): PlannedSound[] {
  const lead = Math.max(0, -s.start)
  const start = s.start + lead
  const left = s.duration === undefined ? undefined : s.duration - lead
  if (start >= end || (left !== undefined && left <= 0)) return []
  const cut = { ...s, start, offset: s.offset + lead * (s.rate ?? 1) }
  if (left === undefined) return [cut]
  const duration = Math.min(left, end - start)
  const before = (s.before ?? 0) + lead
  return [{ ...cut, duration, before, after: (s.after ?? 0) + left - duration }]
}

/**
 * Every sound of the video `plan` of `doc`: effect sounds at their steps' starts,
 * transition sounds at their pages' starts, clips with a Play command (a page's
 * background music among them) while they play, and a video document's audio clips.
 */
export function planAudio(doc: ArtboardDocument, plan: VideoPlan): PlannedSound[] {
  const out: PlannedSound[] = []
  const byKey = documentSounds(doc)
  const video = isVideo(doc)
  for (const p of plan.pages) {
    const page = doc.pages[p.index]!
    const length = pageClock(p, p.whole ?? p.duration)
    // the page's own sound as it appears (the show plays it going forward, first page too)
    if (isEffectSound(page.transitionSound))
      out.push(sound({ role: 'transition', ...named(page.transitionSound), start: p.start }))
    // the steps of each group at their times on the page's clock
    const groups: { at: number; steps: Step[] }[] = [{ at: 0, steps: p.timeline.auto }]
    p.timeline.clicks.forEach((steps, k) => {
      const at = p.clicks[k]
      if (at !== undefined) groups.push({ at, steps })
    })
    // outside its time an element makes no sound (video documents)
    const timed = video || !!page.timeline
    const shown = timed ? windows(page.elements) : new Map<string, { start: number; end: number }>()
    const commands = new Map<string, { at: number; effect: string }[]>()
    for (const g of groups)
      for (const { at, step } of starts(g.steps)) {
        const local = g.at + at
        // a scene is cut at its length: a step after it never plays
        if (local >= length) continue
        const s = step.sound ? byKey.get(step.sound) : undefined
        const w = shown.get(step.id)
        if (s !== undefined && (!w || (local >= w.start && local < w.end)))
          out.push(sound({ role: 'effect', ...named(s), start: p.start + heldTime(p, local) }))
        if (step.kind === 'media') {
          const list = commands.get(step.id) ?? []
          list.push({ at: local, effect: String(step.effect) })
          commands.set(step.id, list)
        }
      }
    for (const el of mediaOf(page.elements)) {
      const list = commands.get(el.id)
      if (!list) continue
      // background music plays on over the pause points: its times are on the video's clock
      const clock = (ms: number) => (el.music ? heldTime(p, ms) : ms)
      const from = clock(shown.get(el.id)?.start ?? 0)
      const until = clock(Math.min(length, shown.get(el.id)?.end ?? Infinity))
      // a video's clip (docs/spec/video.md, 11): from its offset, at its rate, its fades
      const clip = timed && !el.music ? clipSettings(el) : null
      if (clip?.muted) continue
      const rate = clip?.rate ?? 1
      const heard = list.map((c) => ({ ...c, at: clock(c.at) }))
      // the parts it is heard in each time it plays from its start, pauses and all
      const plays: { from: number; to: number; offset: number }[][] = []
      for (const span of mediaSpans(heard, until)) {
        if (span.offset === 0) plays.push([])
        // outside its time an element makes no sound
        const a = Math.max(span.from, from)
        if (span.to <= a) continue
        const parts = el.music ? [{ from: a, to: span.to }] : betweenHolds(p, a, span.to)
        for (const part of parts)
          plays.at(-1)!.push({ ...part, offset: span.offset + (part.from - span.from) })
      }
      for (const parts of plays) {
        let before = 0
        let after = parts.reduce((ms, part) => ms + part.to - part.from, 0)
        for (const part of parts) {
          const duration = part.to - part.from
          after -= duration
          out.push(
            sound({
              role: el.music ? 'music' : 'media',
              id: el.id,
              name: el.name ?? el.music?.name ?? el.kind,
              // by its id: resampling its file would bend the loop's join
              src: loopSoundOf(el) ?? el.src,
              start: p.start + (el.music ? part.from : heldTime(p, part.from)),
              duration,
              offset: (clip?.offset ?? 0) + part.offset * rate,
              volume: el.volume ?? 1,
              loop: !!el.loop,
              fadeIn: clip?.fadeIn ?? 0,
              fadeOut: clip?.fadeOut ?? 0,
              ...(parts.length > 1 ? { before, after } : {}),
              ...(rate !== 1 ? { rate } : {}),
              ...(el.kind === 'video' ? { quiet: true as const } : {}),
              ...(el.clip?.voice ? { lane: 'voice' as const } : {}),
            }),
          )
          before += duration
        }
      }
    }
  }
  const clips = doc.audio
  // the tracks are on the whole video's clock: only a video of every scene in order has them
  if (clips?.length && playsWholeDocument(doc, plan)) {
    const voices = [...clips, ...sceneVoices(doc)]
    for (const c of clips) {
      if (!(c.duration > 0) || c.start >= plan.duration) continue
      const duck = duckEnvelope(c, voices)
      const rate = validRate(c.rate) ? c.rate : 1
      out.push(
        sound({
          role: 'track',
          id: c.id,
          name: c.name,
          src: clipSource(c),
          ...(c.synth ? { synth: c.synth } : {}),
          start: c.start,
          duration: c.duration,
          offset: c.offset ?? 0,
          volume: c.volume ?? 1,
          fadeIn: c.fadeIn ?? 0,
          fadeOut: c.fadeOut ?? 0,
          loop: !!c.loop,
          lane: c.track,
          ...(duck.length ? { duck } : {}),
          ...(rate !== 1 ? { rate } : {}),
        }),
      )
    }
  }
  const part = plan.pages.some((p) => p.whole !== undefined)
  const heard = part ? out.flatMap((s) => within(s, plan.duration)) : out
  return heard.sort((a, b) => a.start - b.start)
}

/** the plan plays every shown page of the document, in order */
function playsWholeDocument(doc: ArtboardDocument, plan: VideoPlan): boolean {
  const shown = doc.pages.flatMap((page, i) => (page.hidden ? [] : [i]))
  return shown.length === plan.pages.length && shown.every((i, k) => plan.pages[k]!.index === i)
}
