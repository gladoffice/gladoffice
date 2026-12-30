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
  type TimeSig,
} from './model'
import { DRUM_PARTS } from './tracks'

export const ACCOMPANIMENT_STYLE_IDS = [
  'pop',
  'ballad',
  'rock',
  'disco',
  'bossa',
  'latin',
  'funk',
  'reggae',
  'country',
  'waltz',
  'ballad68',
  'fiveFour',
] as const
export type AccompanimentStyleId = (typeof ACCOMPANIMENT_STYLE_IDS)[number]

interface StyleBand {
  arp: Pick<ArpPattern, 'order' | 'rate' | 'velocities'>
  bass: BassHit[]
  /** a drum part's row of 16ths, repeated or cut to the bar */
  drums: Record<'kick' | 'snare' | 'hat', number[]>
}

export interface AccompanimentStyle {
  id: AccompanimentStyleId
  /** the meter the style is written for */
  meter: TimeSig
  /** its pattern says nothing in half its meter */
  whole?: true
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
  { id: 'pop', meter: [4, 4], band: popBand() },
  {
    id: 'ballad',
    meter: [4, 4],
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
    meter: [4, 4],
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
    meter: [4, 4],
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
    meter: [4, 4],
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
    id: 'latin',
    meter: [4, 4],
    band: {
      arp: { order: [0, 2, 1, 2], rate: 8, velocities: [0.9, 0.6, 0.6, 0.9, 0.5, 0.9, 0.5, 0.8] },
      // a tumbao: the fifth before the third beat, the root on the fourth. The fifth ends with
      // the half bar, where the chord may change
      bass: [
        { beat: 0, dur: 1, interval: 0 },
        { beat: 1.5, dur: 0.5, interval: 7 },
        { beat: 3, dur: 1, interval: 12 },
      ],
      drums: {
        kick: drumSteps(16, { 0: 0.8, 6: 0.6, 8: 0.8, 14: 0.6 }),
        snare: drumSteps(16, { 0: 0.6, 6: 0.7, 12: 0.7 }),
        hat: drumSteps(16, { 0: 1, 4: 0.7, 6: 0.5, 8: 0.9, 10: 0.5, 14: 0.7 }),
      },
    },
  },
  {
    id: 'funk',
    meter: [4, 4],
    band: {
      arp: {
        order: [0, 1, 2, 3],
        rate: 16,
        velocities: [1, 0, 0, 0.7, 0, 0, 0.9, 0, 0, 0.7, 0, 0, 0.9, 0, 0.6, 0],
      },
      bass: [
        { beat: 0, dur: 0.5, interval: 0 },
        { beat: 0.75, dur: 0.25, interval: 0 },
        { beat: 1.5, dur: 0.5, interval: 12 },
        { beat: 2.25, dur: 0.25, interval: 0 },
        { beat: 2.5, dur: 0.5, interval: 7 },
        { beat: 3.5, dur: 0.5, interval: 12 },
      ],
      drums: {
        kick: drumSteps(16, { 0: 1, 3: 0.6, 6: 0.9, 10: 0.9 }),
        // the quiet strokes between the two loud ones
        snare: drumSteps(16, { 4: 1, 7: 0.3, 9: 0.3, 12: 1, 15: 0.3 }),
        hat: Array.from({ length: 16 }, (_, i) => (i % 2 ? 0.5 : 0.9)),
      },
    },
  },
  {
    id: 'reggae',
    meter: [4, 4],
    whole: true,
    band: {
      // the off-beats alone
      arp: { order: [2, 0, 2, 1, 2, 2, 2, 1], rate: 8, velocities: [0, 1] },
      bass: [
        { beat: 0.5, dur: 0.5, interval: 0 },
        { beat: 1, dur: 0.5, interval: 7 },
        { beat: 2, dur: 1, interval: 0 },
        { beat: 3, dur: 0.5, interval: 7 },
        { beat: 3.5, dur: 0.5, interval: 12 },
      ],
      // one drop: nothing on the first beat, kick and snare together on the third
      drums: {
        kick: drumSteps(16, { 8: 1 }),
        snare: drumSteps(16, { 8: 0.9 }),
        hat: eighths(0.5, 0.9),
      },
    },
  },
  {
    id: 'country',
    meter: [4, 4],
    band: {
      arp: { order: [0, 1, 2, 1], rate: 8, velocities: [0.6, 1] },
      bass: [
        { beat: 0, dur: 1, interval: 0 },
        { beat: 2, dur: 1, interval: 7 },
      ],
      drums: {
        kick: drumSteps(16, { 0: 1, 8: 1 }),
        // a train beat: brushed 16ths, loud on the second and fourth beats
        snare: Array.from({ length: 16 }, (_, i) => (i % 8 === 4 ? 1 : i % 2 ? 0.25 : 0.4)),
        hat: drumSteps(16, { 4: 0.6, 12: 0.6 }),
      },
    },
  },
  {
    id: 'waltz',
    meter: [3, 4],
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
  {
    id: 'ballad68',
    meter: [6, 8],
    band: {
      arp: { order: [0, 1, 2, 3, 2, 1], rate: 8, velocities: [0.9, 0.5, 0.6, 0.8, 0.5, 0.6] },
      bass: [
        { beat: 0, dur: 1.5, interval: 0 },
        { beat: 1.5, dur: 1.5, interval: 7 },
      ],
      drums: {
        kick: drumSteps(12, { 0: 1 }),
        snare: drumSteps(12, { 6: 0.7 }),
        hat: drumSteps(12, { 0: 0.6, 2: 0.35, 4: 0.35, 6: 0.6, 8: 0.35, 10: 0.35 }),
      },
    },
  },
  {
    id: 'fiveFour',
    meter: [5, 4],
    // three beats and two
    band: {
      arp: {
        order: [0, 1, 2, 0, 1, 2, 0, 2, 1, 2],
        rate: 8,
        velocities: [1, 0.5, 0.6, 0.9, 0.5, 0.6, 1, 0.5, 0.8, 0.5],
      },
      bass: [
        { beat: 0, dur: 1.5, interval: 0 },
        { beat: 1.5, dur: 1.5, interval: 7 },
        { beat: 3, dur: 1, interval: 0 },
        { beat: 4, dur: 1, interval: 7 },
      ],
      drums: {
        kick: drumSteps(20, { 0: 1, 12: 1 }),
        snare: drumSteps(20, { 8: 0.8, 16: 0.8 }),
        hat: Array.from({ length: 20 }, (_, i) => (i % 4 === 0 ? 0.8 : i % 2 ? 0 : 0.5)),
      },
    },
  },
]

/** The styles that fit the song's meter: the same unit, the counts dividing one another. */
export function fittingStyles(doc: MusicDoc): AccompanimentStyle[] {
  const [count, unit] = doc.global.timeSig
  return ACCOMPANIMENT_STYLES.filter(
    ({ meter: [n, u], whole }) => u === unit && (count % n === 0 || (n % count === 0 && !whole)),
  )
}

/** A style's bass over a bar of `beats` quarter beats: again in a longer bar, cut in a shorter one. */
function bassOver({ meter: [n, unit], band }: AccompanimentStyle, beats: number): BassHit[] {
  const own = (n * 4) / unit
  const times = Math.max(1, Math.round(beats / own))
  return Array.from({ length: times }, (_, i) =>
    band.bass.map((hit) => (i ? { ...hit, beat: hit.beat + i * own } : hit)),
  )
    .flat()
    .filter((hit) => hit.beat < beats)
    .map((hit) => ({ ...hit, dur: Math.min(hit.dur, beats - hit.beat) }))
}

interface StyleOp {
  op: 'setTrackPattern'
  track: string
  pattern: Record<string, unknown> | 'inherit'
  section?: string
}

/**
 * The ops that give the score's auto tracks a style's patterns (one undoable batch): their
 * defaults, or with `section` that section's overrides, where a track the style leaves
 * alone and the section silenced inherits again (Accompaniment styles › One section).
 */
export function accompanimentStyleOps(
  doc: MusicDoc,
  id: AccompanimentStyleId,
  section?: string,
): StyleOp[] {
  const style = ACCOMPANIMENT_STYLES.find((s) => s.id === id)
  if (!style) return []
  const steps = barSteps(doc.global.timeSig)
  const bass = bassOver(style, steps / 4)
  const overrides =
    section === undefined ? undefined : doc.sections.find((s) => s.id === section)?.patterns
  const ops: StyleOp[] = []
  for (const track of doc.tracks) {
    if (track.kind !== 'auto' || !track.pattern) continue
    const override = overrides?.[track.id]
    const pattern = override ?? track.pattern
    const at = section === undefined ? {} : { section }
    const part = DRUM_PARTS.find((p) => p === track.instrument.preset)
    const styled =
      pattern.role === 'arp'
        ? { ...pattern, ...style.band.arp }
        : pattern.role === 'bass'
          ? { ...pattern, hits: bass }
          : pattern.role === 'drums' && part
            ? {
                ...pattern,
                steps: Array.from(
                  { length: steps },
                  (_, i) => style.band.drums[part][i % style.band.drums[part].length]!,
                ),
              }
            : undefined
    if (styled) ops.push({ op: 'setTrackPattern', track: track.id, pattern: styled, ...at })
    else if (override === null)
      ops.push({ op: 'setTrackPattern', track: track.id, pattern: 'inherit', ...at })
  }
  return ops
}
