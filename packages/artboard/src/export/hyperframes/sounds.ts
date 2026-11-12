// SPDX-License-Identifier: Apache-2.0
// Every sound of a HyperFrames composition on the video's clock (docs/spec/video.md, 4 and
// 5): a video's audio clips, each page's background music, effect and transition sounds,
// and the clips media elements play from their Play commands. Pure.
// TODO(video): use audio-plan once merged (export/video/audio-plan.ts lists the same sounds)
import type { Timeline } from '../../animation/timeline'
import type { ArtboardDocument, CanvasElement, EffectSound, MediaElement } from '../../types'
import { documentSounds, stepSounds } from '../../sound/sounds'
import type { VideoPlan } from '../video/plan'

export interface CompositionSound {
  /** a built-in sound's id, or audio bytes as a data URL */
  src: string
  name: string
  /** ms on the video's clock */
  start: number
  /** ms; absent: the source's own length */
  duration?: number
  /** ms into the source */
  offset?: number
  volume?: number
  fadeIn?: number
  fadeOut?: number
  loop?: boolean
  /** the editor lane it shows on (1 music, 2 effects, 3 voice) */
  track: number
}

const LANES = { music: 1, sfx: 2, voice: 3 } as const

const srcOf = (sound: EffectSound) => (typeof sound === 'string' ? sound : sound.src)
const nameOf = (sound: EffectSound) => (typeof sound === 'string' ? sound : sound.name)

/** each step's start, ms on the page's clock, as the player chains them */
export function stepStarts(timeline: Timeline, clicks: number[]) {
  const out: { id: string; effect: string; at: number }[] = []
  const group = (steps: Timeline['auto'], at: number) => {
    let start = at
    for (const s of steps) {
      start += s.delay
      out.push({ id: s.id, effect: String(s.effect), at: start })
    }
  }
  group(timeline.auto, 0)
  timeline.clicks.forEach((steps, k) => {
    if (clicks[k] !== undefined) group(steps, clicks[k]!)
  })
  return out
}

/**
 * When a media element plays on a page: from its first Play command (background music:
 * from the page's start, or its own time's start) to its first Pause or Stop after it, else
 * to `end`. Null: it never plays.
 */
export function mediaWindow(
  el: MediaElement,
  starts: ReturnType<typeof stepStarts>,
  end: number,
  time?: { start?: number; end?: number },
): { start: number; end: number } | null {
  const own = starts.filter((s) => s.id === el.id)
  const play = el.music ? (time?.start ?? 0) : own.find((s) => s.effect === 'play')?.at
  if (play === undefined) return null
  const stop = own.find((s) => (s.effect === 'pause' || s.effect === 'stop') && s.at > play)?.at
  const until = Math.min(stop ?? Infinity, time?.end ?? Infinity, end)
  return until > play ? { start: play, end: until } : null
}

function mediaElements(els: CanvasElement[], out: MediaElement[] = []): MediaElement[] {
  for (const el of els) {
    if (el.type === 'media') out.push(el)
    if (el.type === 'group') mediaElements(el.children, out)
  }
  return out
}

/** the composition's sounds, in time order */
export function compositionSounds(doc: ArtboardDocument, plan: VideoPlan): CompositionSound[] {
  const out: CompositionSound[] = []
  for (const c of doc.audio ?? []) {
    out.push({
      src: c.src,
      name: c.name,
      start: c.start,
      duration: Math.min(c.duration, Math.max(0, plan.duration - c.start)),
      ...(c.offset ? { offset: c.offset } : {}),
      ...(c.volume !== undefined && c.volume !== 1 ? { volume: c.volume } : {}),
      ...(c.fadeIn ? { fadeIn: c.fadeIn } : {}),
      ...(c.fadeOut ? { fadeOut: c.fadeOut } : {}),
      ...(c.loop ? { loop: true } : {}),
      track: LANES[c.track] ?? 1,
    })
  }
  const sounds = documentSounds(doc)
  for (const p of plan.pages) {
    const page = doc.pages[p.index]!
    const tr = page.transitionSound
    if (tr && p.transition) out.push({ src: srcOf(tr), name: nameOf(tr), start: p.start, track: 2 })
    const groups = [p.timeline.auto, ...p.timeline.clicks]
    groups.forEach((steps, k) => {
      const at = k === 0 ? 0 : p.clicks[k - 1]
      if (at === undefined) return
      for (const s of stepSounds(steps)) {
        const sound = sounds.get(s.key)
        if (sound)
          out.push({ src: srcOf(sound), name: nameOf(sound), start: p.start + at + s.at, track: 2 })
      }
    })
    // audio elements: background music and clips with a Play command (videos keep their
    // sound on their own clip, write.ts)
    const starts = stepStarts(p.timeline, p.clicks)
    for (const el of mediaElements(page.elements)) {
      if (el.kind !== 'audio') continue
      const w = mediaWindow(el, starts, p.duration, p.timeline.times?.[el.id])
      if (!w) continue
      out.push({
        src: el.src,
        name: el.music?.name ?? el.name ?? 'audio',
        start: p.start + w.start,
        duration: w.end - w.start,
        ...(el.volume !== undefined && el.volume !== 1 ? { volume: el.volume } : {}),
        ...(el.loop ? { loop: true } : {}),
        track: el.music ? 1 : 2,
      })
    }
  }
  return out.filter((s) => s.start < plan.duration).sort((a, b) => a.start - b.start)
}
