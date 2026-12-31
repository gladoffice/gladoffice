// SPDX-License-Identifier: Apache-2.0
/**
 * The arranger's tempo map (docs/spec/music.md, Arranger; score-model.md, Schema 2 and Played
 * tempo and loudness): bar tempos, mid-bar tempos and ramps in seconds.
 */
import { EPS } from './arrange-pedal'
import { TICKS_PER_QUARTER, sectionContexts, type Bar, type MusicDoc, type Section } from './model'
import { playedBpm } from './preset-compat'

/** From `beat` on, each beat lasts `spb` seconds; `seconds` is the time at `beat`. */
export interface TempoSegment {
  beat: number
  seconds: number
  spb: number
}

/** a drum step: a 16th; a ramp also steps its tempo by it */
export const STEP_BEATS = 0.25

/**
 * From `beat` to `until` (beats into its bar) the tempo goes linearly from `from` to `to`;
 * `reached`: a ramp arrives at its target at `until` (one that a written tempo cut short
 * never does), which the score measures its next tempo mark against.
 */
interface TempoPiece {
  beat: number
  until: number
  from: number
  to: number
  reached?: true
}

/** The tempo playing between bars: held, or a ramp under way. */
interface TempoState {
  bpm: number
  ramp: { from: number; to: number; total: number; done: number } | null
}
const now = ({ bpm, ramp }: TempoState) =>
  ramp ? ramp.from + ((ramp.to - ramp.from) * Math.min(ramp.done, ramp.total)) / ramp.total : bpm

/** How many of a section's bars the ramp of bar `b` is spread over: to the section's end at most. */
export const rampBars = (bars: Bar[], b: number) => Math.min(bars[b]!.ramp!.bars, bars.length - b)

/** Bar `b` of a section played from `state` (which it moves on): its pieces, covering it. */
function barTempo(section: Section, beats: number[], b: number, state: TempoState): TempoPiece[] {
  const bar = section.bars[b]!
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
    const from = now(state)
    let reached = false
    if (state.ramp) {
      state.ramp.done += until - at
      if (state.ramp.done >= state.ramp.total - EPS) {
        state.bpm = state.ramp.to
        state.ramp = null
        reached = true
      }
    }
    pieces.push({ beat: at, until, from, to: now(state), ...(reached && { reached: true }) })
    at = until
  }
  for (const change of changes) {
    play(change.beat)
    if (change.bpm !== undefined) {
      state.bpm = playedBpm(change.bpm)
      state.ramp = null
    } else if (bar.ramp) {
      const total =
        beats.slice(b, b + rampBars(section.bars, b)).reduce((a, x) => a + x, 0) - change.beat
      state.bpm = now(state)
      state.ramp = { from: state.bpm, to: playedBpm(bar.ramp.bpm), total, done: 0 }
    }
  }
  play(beats[b]!)
  return pieces
}

const barBeatsOf = (doc: MusicDoc, section: Section) =>
  sectionContexts(doc, section).map((c) => c.ticks / TICKS_PER_QUARTER)

/** Each written bar's tempo pieces, played in written order from the section's start. */
export function sectionTempo(doc: MusicDoc, section: Section): TempoPiece[][] {
  const beats = barBeatsOf(doc, section)
  const state: TempoState = { bpm: playedBpm(doc.global.bpm), ramp: null }
  return section.bars.map((_, b) => barTempo(section, beats, b, state))
}

/** Whether a volta group starts at bar `i`. */
export const opensGroup = (bars: Bar[], i: number) =>
  bars[i]!.ending?.includes(1) && !bars[i - 1]?.ending?.includes(1)

/**
 * The tempo where playback jumps to bar `b` (a repeat, a volta, D.C. or D.S., a new section):
 * the section's marks before it in written order, without the bars of other endings, so a
 * rit. in a first ending never slows the second (score-model.md, Played tempo and loudness).
 * Of the endings it has left behind the last counts, which was played last.
 */
function jumpState(doc: MusicDoc, section: Section, beats: number[], b: number): TempoState {
  const state: TempoState = { bpm: playedBpm(doc.global.bpm), ramp: null }
  const own = section.bars[b]!.ending
  for (let i = 0; i < b; i++) {
    const ending = section.bars[i]!.ending
    let last = i
    while (last < b && section.bars[last + 1]!.ending && !opensGroup(section.bars, last + 1)) last++
    const played = last < b ? section.bars[last]!.ending : own
    if (ending && !ending.some((pass) => played!.includes(pass))) continue
    barTempo(section, beats, i, state)
  }
  return state
}

/**
 * The tempo map of a timeline, in play order: a ramp goes on only through the bars played
 * after it in a row; a fermata's span plays at half speed.
 */
export function tempoMap(
  doc: MusicDoc,
  bars: { section: Section; bar: number; pass: number; start: number }[],
  end: number,
  fermatas: [number, number][],
): TempoSegment[] {
  const beatsBySection = new Map<Section, number[]>()
  const base: { beat: number; spb: number }[] = []
  let state: TempoState = { bpm: playedBpm(doc.global.bpm), ramp: null }
  bars.forEach((t, i) => {
    let beats = beatsBySection.get(t.section)
    if (!beats) beatsBySection.set(t.section, (beats = barBeatsOf(doc, t.section)))
    const prev = bars[i - 1]
    const inRow =
      prev && prev.section === t.section && prev.pass === t.pass && prev.bar + 1 === t.bar
    if (!inRow) state = jumpState(doc, t.section, beats, t.bar - 1)
    for (const { beat, until, from, to } of barTempo(t.section, beats, t.bar - 1, state)) {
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
  })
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
