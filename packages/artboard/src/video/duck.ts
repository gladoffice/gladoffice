// SPDX-License-Identifier: Apache-2.0
// A music clip ducking under the voice (docs/spec/video.md, 4, Ducking): while a voice clip
// plays the music is `amount` dB down, ramping down over `attack` ms before the voice starts
// and back up over `release` ms after it ends. One envelope for the export's mix and the
// preview; and the range of the film's loudness target. Pure.
import type { ArtboardDocument } from '../types'
import type { AudioClip } from '../types-video'
import { forEachElement } from '../utils/pages'
// the ranges and the reader's fit live with the document model (every design's file reader)
export {
  DUCK_AMOUNT,
  DUCK_ATTACK,
  DUCK_RELEASE,
  LOUDNESS_MIN,
  LOUDNESS_MAX,
  fitDuck,
} from './model'
import { clipSettings, duckOf, elementWindow, sceneLength } from './model'

/** an envelope: [ms on the video's clock, gain factor] points, linear between, 1 outside */
export type DuckPoints = [number, number][]

type Ducking = Pick<AudioClip, 'track' | 'start' | 'duration' | 'volume'>

/** the voices inside the scenes (docs/spec/video.md, 15) as `duckEnvelope` takes them */
export function sceneVoices({ pages }: Pick<ArtboardDocument, 'pages'>): Ducking[] {
  const voices: Ducking[] = []
  let from = 0
  for (const page of pages) {
    if (page.hidden) continue
    const scene = sceneLength(page)
    forEachElement(page, (el) => {
      if (el.type !== 'media' || !el.clip?.voice || el.hidden) return
      const { start, end } = elementWindow(el, scene)
      const volume = clipSettings(el).muted ? 0 : (el.volume ?? 1)
      const duration = Math.min(end, scene) - start
      voices.push({ track: 'voice', start: from + start, duration, volume })
    })
    from += scene
  }
  return voices
}

/**
 * The music clip's duck envelope under `clips`' voice clips (those with a volume above 0):
 * their spans merged where the gap is shorter than attack + release, each a dip of
 * `amount` dB from `attack` ms before its start to `release` ms after its end. Empty when the
 * clip does not duck or no voice plays.
 */
export function duckEnvelope(
  clip: Pick<AudioClip, 'track' | 'duck'>,
  clips: readonly Ducking[],
): DuckPoints {
  const duck = clip.track === 'music' ? duckOf(clip.duck) : undefined
  if (!duck) return []
  const spans = clips
    .filter((c) => c.track === 'voice' && c.duration > 0 && (c.volume ?? 1) > 0)
    .map((c) => [c.start, c.start + c.duration] as [number, number])
    .sort((a, b) => a[0] - b[0])
  const merged: [number, number][] = []
  for (const s of spans) {
    const last = merged[merged.length - 1]
    if (last && s[0] - last[1] < duck.attack + duck.release) last[1] = Math.max(last[1], s[1])
    else merged.push([...s])
  }
  const low = 10 ** (-duck.amount / 20)
  const out: DuckPoints = []
  for (const [a, b] of merged) {
    out.push([a - duck.attack, 1], [a, low], [b, low], [b + duck.release, 1])
  }
  return out
}

/** the envelope's gain at `t` ms (1 outside every dip) */
export function duckGain(points: DuckPoints, t: number): number {
  if (!points.length || t <= points[0]![0] || t >= points[points.length - 1]![0]) return 1
  let i = 1
  while (i < points.length && points[i]![0] < t) i++
  const [t0, g0] = points[i - 1]!
  const [t1, g1] = points[i]!
  return t1 > t0 ? g0 + ((g1 - g0) * (t - t0)) / (t1 - t0) : g1
}
