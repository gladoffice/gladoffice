// SPDX-License-Identifier: Apache-2.0
// The beat grid (docs/spec/video.md, 3, Beat grid): the beats and bars of a video's music
// on the video's clock, from the earliest-starting Music clip with a tempo. Pure: used by
// the timeline (ruler marks, snap targets), the AI ops and the template tools.
import type { ArtboardDocument, AudioClip } from '../types'
import { clampRate, validBeatsPerBar, validBpm } from './model'

/** a music clip's tempo: beats a minute and, when known, beats in a bar */
export type Tempo = Pick<AudioClip, 'bpm' | 'beatsPerBar'> & { bpm: number }

interface BeatGrid {
  bpm: number
  beatsPerBar: number
  /** where beat 0 is, ms on the video's clock (where the music's piece starts) */
  origin: number
  /** ms a beat */
  beat: number
}

/** a beat on the video's clock: whole ms, its number from the grid's origin, whether a bar starts */
interface BeatMark {
  ms: number
  beat: number
  bar: boolean
}

/** a bar has this many beats when the clip does not say */
const DEFAULT_BEATS_PER_BAR = 4
/** marks closer than this are left out */
const MARK_MIN_PX = 6
/** the most marks one call gives (30 minutes at 300 bpm, played 4 times as fast: 36 000 beats) */
const MAX_MARKS = 40_000

/**
 * A music library catalogue entry's tempo as a clip keeps it: its `bpm` and the numerator
 * of its `meter` ("6/8": 6); null when the bpm is outside 20–300.
 */
export function tempoOf(entry: { bpm: number; meter?: string }): Tempo | null {
  if (!validBpm(entry.bpm)) return null
  const beats = Number(/^\s*(\d+)\s*\//.exec(entry.meter ?? '')?.[1])
  return { bpm: entry.bpm, ...(validBeatsPerBar(beats) ? { beatsPerBar: beats } : {}) }
}

/** a lookup of library pieces' tempos by id (the beat grid's `lookup`), from catalogue entries */
export function tempoLookup(
  pieces: readonly { id: string; bpm: number; meter?: string }[],
): (piece: string) => Tempo | null | undefined {
  const byId = new Map(pieces.map((p) => [p.id, p]))
  return (piece) => {
    const entry = byId.get(piece)
    return entry ? tempoOf(entry) : undefined
  }
}

/**
 * The video's beat grid: the earliest-starting Music clip with a tempo (its own, else what
 * `lookup` gives for its piece), beat 0 where its piece starts (`start − offset −
 * pieceStart`, that time and the beats shorter by the clip's rate); null
 * when no Music clip has a tempo (an uploaded or recorded clip has none).
 */
export function beatGrid(
  doc: Pick<ArtboardDocument, 'audio'>,
  lookup?: (piece: string) => Tempo | null | undefined,
): BeatGrid | null {
  let best: { clip: AudioClip; tempo: Tempo } | null = null
  for (const clip of doc.audio ?? []) {
    if (clip.track !== 'music' || (best && best.clip.start <= clip.start)) continue
    const tempo = validBpm(clip.bpm)
      ? { bpm: clip.bpm, beatsPerBar: clip.beatsPerBar }
      : clip.piece
        ? lookup?.(clip.piece)
        : null
    if (tempo && validBpm(tempo.bpm)) best = { clip, tempo }
  }
  if (!best) return null
  const { beatsPerBar } = best.tempo
  const rate = clampRate(best.clip.rate)
  // rounded, as 122 × 1.1 is no whole number of tenths
  const bpm = Number((best.tempo.bpm * rate).toFixed(6))
  return {
    bpm,
    beatsPerBar: validBeatsPerBar(beatsPerBar) ? beatsPerBar : DEFAULT_BEATS_PER_BAR,
    origin: best.clip.start - ((best.clip.offset ?? 0) + (best.clip.pieceStart ?? 0)) / rate,
    beat: 60_000 / bpm,
  }
}

/** ms on the video's clock of beat `beats` (fractions too) */
export const beatsToMs = (grid: BeatGrid, beats: number): number => grid.origin + beats * grid.beat

/** beats from the grid's origin at `ms` on the video's clock (a fraction between beats) */
export const msToBeats = (grid: BeatGrid, ms: number): number => (ms - grid.origin) / grid.beat

/** the beat nearest `ms`, whole ms on the video's clock */
export const nearestBeat = (grid: BeatGrid, ms: number): number =>
  Math.round(beatsToMs(grid, Math.round(msToBeats(grid, ms))))

/** every beat from `from` to `to` (ms on the video's clock, both included) */
export function beatTimes(grid: BeatGrid, from: number, to: number): BeatMark[] {
  const out: BeatMark[] = []
  const first = Math.ceil(msToBeats(grid, from) - 1e-9)
  const last = Math.floor(msToBeats(grid, to) + 1e-9)
  for (let n = first; n <= last && out.length < MAX_MARKS; n++)
    out.push({
      ms: Math.round(beatsToMs(grid, n)),
      beat: n,
      bar: ((n % grid.beatsPerBar) + grid.beatsPerBar) % grid.beatsPerBar === 0,
    })
  return out
}

/**
 * The beats as snap targets on a scene's clock: `from` to `to` on that clock, the scene
 * starting at `sceneStart` on the video's clock.
 */
export function beatTargets(grid: BeatGrid, from: number, to: number, sceneStart = 0): number[] {
  return beatTimes(grid, sceneStart + from, sceneStart + to).map((m) => m.ms - sceneStart)
}

/**
 * The marks the ruler draws from `from` to `to` (ms on the video's clock) at `pxPerSecond`:
 * beats and bars, without the beats when they are closer than 6 px, and without the bars
 * too when those are.
 */
export function rulerMarks(
  grid: BeatGrid,
  from: number,
  to: number,
  pxPerSecond: number,
): BeatMark[] {
  const beatPx = (grid.beat / 1000) * pxPerSecond
  if (beatPx * grid.beatsPerBar < MARK_MIN_PX) return []
  const marks = beatTimes(grid, from, to)
  return beatPx < MARK_MIN_PX ? marks.filter((m) => m.bar) : marks
}
