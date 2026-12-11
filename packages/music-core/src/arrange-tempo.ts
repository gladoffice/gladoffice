// SPDX-License-Identifier: Apache-2.0
/**
 * The arranger's tempo map (docs/spec/music.md, Arranger; score-model.md, Schema 2 and Played
 * tempo and loudness): bar tempos, mid-bar tempos and ramps in seconds.
 */
import { EPS } from './arrange-pedal'
import { TICKS_PER_QUARTER, sectionContexts, type MusicDoc, type Section } from './model'
import { playedBpm } from './preset-compat'

/** From `beat` on, each beat lasts `spb` seconds; `seconds` is the time at `beat`. */
export interface TempoSegment {
  beat: number
  seconds: number
  spb: number
}

/** a drum step: a 16th; a ramp also steps its tempo by it */
export const STEP_BEATS = 0.25

/** From `beat` to `until` (beats into its bar) the tempo goes linearly from `from` to `to`. */
interface TempoPiece {
  beat: number
  until: number
  from: number
  to: number
}

/** Each written bar's tempo pieces, in order and covering the bar. */
export function sectionTempo(doc: MusicDoc, section: Section): TempoPiece[][] {
  const beats = sectionContexts(doc, section).map((c) => c.ticks / TICKS_PER_QUARTER)
  let bpm = playedBpm(doc.global.bpm)
  let ramp: { from: number; to: number; total: number; done: number } | null = null
  const now = () =>
    ramp ? ramp.from + ((ramp.to - ramp.from) * Math.min(ramp.done, ramp.total)) / ramp.total : bpm
  return section.bars.map((bar, b) => {
    // the bar's changes in time order; at one place a tempo comes before the ramp it starts
    const changes: { beat: number; bpm?: number; ramp?: true }[] = []
    if (bar.tempo !== undefined) changes.push({ beat: 0, bpm: bar.tempo })
    for (const t of bar.tempoAt ?? []) changes.push({ beat: t.at / TICKS_PER_QUARTER, bpm: t.bpm })
    if (bar.ramp) changes.push({ beat: (bar.ramp.at ?? 0) / TICKS_PER_QUARTER, ramp: true })
    changes.sort((x, y) => x.beat - y.beat || (x.ramp ? 1 : 0) - (y.ramp ? 1 : 0))
    const pieces: TempoPiece[] = []
    let at = 0
    const play = (until: number) => {
      if (until <= at + EPS) return
      const from = now()
      if (ramp) {
        ramp.done += until - at
        if (ramp.done >= ramp.total - EPS) {
          bpm = ramp.to
          ramp = null
        }
      }
      pieces.push({ beat: at, until, from, to: now() })
      at = until
    }
    for (const change of changes) {
      play(change.beat)
      if (change.bpm !== undefined) {
        bpm = playedBpm(change.bpm)
        ramp = null
      } else if (bar.ramp) {
        const total = beats.slice(b, b + bar.ramp.bars).reduce((a, x) => a + x, 0) - change.beat
        bpm = now()
        ramp = { from: bpm, to: playedBpm(bar.ramp.bpm), total, done: 0 }
      }
    }
    play(beats[b]!)
    return pieces
  })
}

/** The tempo map of a timeline; a fermata's span plays at half speed. */
export function tempoMap(
  doc: MusicDoc,
  bars: { section: Section; bar: number; start: number }[],
  end: number,
  fermatas: [number, number][],
): TempoSegment[] {
  const bySection = new Map<Section, TempoPiece[][]>()
  const base: { beat: number; spb: number }[] = []
  for (const t of bars) {
    let tempo = bySection.get(t.section)
    if (!tempo) bySection.set(t.section, (tempo = sectionTempo(doc, t.section)))
    for (const { beat, until, from, to } of tempo[t.bar - 1]!) {
      if (Math.abs(from - to) < EPS) {
        base.push({ beat: t.start + beat, spb: 60 / from })
        continue
      }
      // a ramp steps every 16th, each step at the tempo of its middle
      const length = until - beat
      for (let k = 0; k * STEP_BEATS < length - EPS; k++) {
        const mid = Math.min(length, (k + 0.5) * STEP_BEATS)
        base.push({
          beat: t.start + beat + k * STEP_BEATS,
          spb: 60 / (from + ((to - from) * mid) / length),
        })
      }
    }
  }
  if (!base.length) base.push({ beat: 0, spb: 60 / playedBpm(doc.global.bpm) })
  const cuts = [
    ...new Set([...base.map((b) => b.beat), ...fermatas.flat().filter((x) => x < end)]),
  ].sort((a, b) => a - b)
  const out: TempoSegment[] = []
  let k = 0
  for (const [i, beat] of cuts.entries()) {
    const next = cuts[i + 1] ?? beat + 1
    while (k + 1 < base.length && base[k + 1]!.beat <= beat + EPS) k++
    const mid = (beat + next) / 2
    const spb = base[k]!.spb * (fermatas.some(([a, b]) => a <= mid && mid < b) ? 2 : 1)
    const last = out.at(-1)
    if (last && Math.abs(last.spb - spb) < 1e-12) continue
    out.push({
      beat,
      seconds: last ? last.seconds + (beat - last.beat) * last.spb : beat * spb,
      spb,
    })
  }
  return out
}

/** The index of the last segment whose `key` is at or before `value`. */
function segmentIndex(tempo: TempoSegment[], key: 'beat' | 'seconds', value: number): number {
  let lo = 0
  let hi = tempo.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (tempo[mid]![key] <= value + EPS) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** The time in seconds at a beat of the arrangement. */
export function secondsAt(arrangement: { tempo: TempoSegment[] }, beat: number): number {
  const s = arrangement.tempo[segmentIndex(arrangement.tempo, 'beat', beat)]!
  return s.seconds + (beat - s.beat) * s.spb
}

/** Seconds that `beats` last from `start` (exactly `beats × spb` inside one segment). */
export function secondsFor(
  arrangement: { tempo: TempoSegment[] },
  start: number,
  beats: number,
): number {
  const i = segmentIndex(arrangement.tempo, 'beat', start)
  const next = arrangement.tempo[i + 1]
  if (!next || start + beats <= next.beat + EPS) return beats * arrangement.tempo[i]!.spb
  return secondsAt(arrangement, start + beats) - secondsAt(arrangement, start)
}

/** The beat at a time in seconds (the inverse of `secondsAt`). */
export function beatAt(arrangement: { tempo: TempoSegment[] }, seconds: number): number {
  const s = arrangement.tempo[segmentIndex(arrangement.tempo, 'seconds', seconds)]!
  return s.beat + (seconds - s.seconds) / s.spb
}
