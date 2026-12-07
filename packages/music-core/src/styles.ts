// SPDX-License-Identifier: Apache-2.0
/**
 * Accompaniment styles (docs/spec/music.md, Accompaniment styles): a style sets the band's
 * patterns at once, as `setTrackPattern` ops on the auto tracks' defaults. Pop is the
 * starter band's own patterns; registers, overrides and other drum voices are kept.
 */
import {
  barSteps,
  defaultTracks,
  drumSteps,
  type ArpPattern,
  type BassHit,
  type MusicDoc,
} from './model'
import { DRUM_PARTS } from './tracks'

export const ACCOMPANIMENT_STYLE_IDS = ['pop', 'ballad', 'rock', 'disco', 'bossa', 'waltz'] as const
export type AccompanimentStyleId = (typeof ACCOMPANIMENT_STYLE_IDS)[number]

interface StyleBand {
  arp: Pick<ArpPattern, 'order' | 'rate' | 'velocities'>
  bass: BassHit[]
  /** a drum part's row of 16ths, repeated or cut to the bar */
  drums: Record<'kick' | 'snare' | 'hat', number[]>
}

export interface AccompanimentStyle {
  id: AccompanimentStyleId
  /** quarter beats the style is written for */
  beats: 3 | 4
  band: StyleBand
}

const eighths = (on: number, off: number) =>
  drumSteps(16, { 0: on, 2: off, 4: on, 6: off, 8: on, 10: off, 12: on, 14: off })
const bassEighths = (intervals: number[]): BassHit[] =>
  intervals.map((interval, i) => ({ beat: i / 2, dur: 0.5, interval }))

/** Pop: the starter band's arpeggio, bass and kit (defaultTracks). */
function popBand(): StyleBand {
  const tracks = defaultTracks()
  const pattern = (id: string) => tracks.find((t) => t.id === id)!.pattern!
  const arp = pattern('arp') as ArpPattern
  const steps = (id: string) => (pattern(id) as { steps: number[] }).steps
  return {
    arp: { order: arp.order, rate: arp.rate, velocities: arp.velocities },
    bass: (pattern('bass') as { hits: BassHit[] }).hits,
    drums: { kick: steps('kick'), snare: steps('snare'), hat: steps('hat') },
  }
}

export const ACCOMPANIMENT_STYLES: readonly AccompanimentStyle[] = [
  { id: 'pop', beats: 4, band: popBand() },
  {
    id: 'ballad',
    beats: 4,
    band: {
      arp: { order: [0, 1, 2, 1], rate: 8, velocities: [0.9, 0.6] },
      bass: [
        { beat: 0, dur: 2, interval: 0 },
        { beat: 2, dur: 2, interval: 7 },
      ],
      drums: {
        kick: drumSteps(16, { 0: 1, 10: 0.6 }),
        snare: drumSteps(16, { 8: 0.7 }),
        hat: drumSteps(16, { 0: 0.5, 4: 0.5, 8: 0.5, 12: 0.5 }),
      },
    },
  },
  {
    id: 'rock',
    beats: 4,
    band: {
      arp: { order: [0, 1, 2, 1], rate: 8, velocities: [1, 0.8] },
      bass: bassEighths([0, 0, 0, 0, 0, 0, 0, 0]),
      drums: {
        kick: drumSteps(16, { 0: 1, 6: 0.8, 8: 1 }),
        snare: drumSteps(16, { 4: 1, 12: 1 }),
        hat: eighths(1, 0.7),
      },
    },
  },
  {
    id: 'disco',
    beats: 4,
    band: {
      arp: { order: [0, 1, 2, 3], rate: 16, velocities: [1, 0.6, 0.8, 0.6] },
      bass: bassEighths([0, 12, 0, 12, 0, 12, 0, 12]),
      drums: {
        kick: drumSteps(16, { 0: 1, 4: 1, 8: 1, 12: 1 }),
        snare: drumSteps(16, { 4: 1, 12: 1 }),
        hat: drumSteps(16, { 2: 1, 6: 1, 10: 1, 14: 1 }),
      },
    },
  },
  {
    id: 'bossa',
    beats: 4,
    band: {
      arp: { order: [0, 2, 1, 2], rate: 8, velocities: [0.8, 0.6] },
      bass: [
        { beat: 0, dur: 1.5, interval: 0 },
        { beat: 1.5, dur: 0.5, interval: 7 },
        { beat: 2, dur: 1.5, interval: 7 },
        { beat: 3.5, dur: 0.5, interval: 0 },
      ],
      drums: {
        kick: drumSteps(16, { 0: 1, 6: 0.6, 8: 1, 14: 0.6 }),
        snare: drumSteps(16, { 3: 0.7, 6: 0.7, 10: 0.7, 12: 0.7 }),
        hat: eighths(0.5, 0.4),
      },
    },
  },
  {
    id: 'waltz',
    beats: 3,
    band: {
      arp: { order: [0, 1, 2], rate: 4, velocities: [0.5, 1, 1] },
      bass: [{ beat: 0, dur: 1, interval: 0 }],
      drums: {
        kick: drumSteps(12, { 0: 1 }),
        snare: drumSteps(12, { 4: 0.5, 8: 0.5 }),
        hat: drumSteps(12, { 0: 0.4, 4: 0.6, 8: 0.6 }),
      },
    },
  },
]

/** The styles that fit the song's meter: quarter beats, the counts dividing one another. */
export function fittingStyles(doc: MusicDoc): AccompanimentStyle[] {
  const [count, unit] = doc.global.timeSig
  if (unit !== 4) return []
  return ACCOMPANIMENT_STYLES.filter((s) => count % s.beats === 0 || s.beats % count === 0)
}

/** The ops that give the score's auto tracks a style's patterns (one undoable batch). */
export function accompanimentStyleOps(
  doc: MusicDoc,
  id: AccompanimentStyleId,
): { op: 'setTrackPattern'; track: string; pattern: Record<string, unknown> }[] {
  const style = ACCOMPANIMENT_STYLES.find((s) => s.id === id)
  if (!style) return []
  const steps = barSteps(doc.global.timeSig)
  const ops: { op: 'setTrackPattern'; track: string; pattern: Record<string, unknown> }[] = []
  for (const track of doc.tracks) {
    const pattern = track.kind === 'auto' ? track.pattern : undefined
    if (!pattern) continue
    if (pattern.role === 'arp')
      ops.push({
        op: 'setTrackPattern',
        track: track.id,
        pattern: { ...pattern, ...style.band.arp },
      })
    else if (pattern.role === 'bass')
      ops.push({
        op: 'setTrackPattern',
        track: track.id,
        pattern: { ...pattern, hits: style.band.bass },
      })
    else if (pattern.role === 'drums') {
      const part = DRUM_PARTS.find((p) => p === track.instrument.preset)
      if (!part) continue
      const row = style.band.drums[part]
      ops.push({
        op: 'setTrackPattern',
        track: track.id,
        pattern: {
          ...pattern,
          steps: Array.from({ length: steps }, (_, i) => row[i % row.length]!),
        },
      })
    }
  }
  return ops
}
