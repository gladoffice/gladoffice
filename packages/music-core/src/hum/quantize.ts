// SPDX-License-Identifier: Apache-2.0
/**
 * Quantisation for hum to score (docs/spec/music/hum.md › Analysis, steps 5 and 7): notes
 * in seconds onto the beat grid, either the metronome's (a known tempo and downbeat) or,
 * with no metronome, a grid that follows the singer's own tempo; then bars of written
 * values with ties.
 */
import {
  barTicks,
  durationFor,
  fillTicks,
  TICKS_PER_QUARTER,
  type NoteEvent,
  type TimeSig,
} from '../model'
import type { HumNote } from './notes'

export interface QuantNote {
  midi: number
  /** ticks from the first bar's beat 1 */
  startTick: number
  ticks: number
}

export interface Grid {
  /** 8: eighths, 16: sixteenths */
  grid: 8 | 16
  timeSig: TimeSig
}

const stepTicks = (grid: 8 | 16) => (TICKS_PER_QUARTER * 4) / grid
const END_BIAS = 0.25 // of a step: sung notes end before their written end
const FOLLOW = 0.15 // how far the beat follows each interval without a metronome

/** Resolve collisions and overlaps, drop what has no length, sort by onset. */
function tidy(raw: QuantNote[]): QuantNote[] {
  const byStart = new Map<number, QuantNote>()
  for (const n of raw) {
    if (n.ticks <= 0) continue
    const other = byStart.get(n.startTick)
    if (!other || other.ticks < n.ticks) byStart.set(n.startTick, n)
  }
  const out = [...byStart.values()].sort((a, b) => a.startTick - b.startTick)
  for (let i = 0; i + 1 < out.length; i++)
    out[i]!.ticks = Math.min(out[i]!.ticks, out[i + 1]!.startTick - out[i]!.startTick)
  return out
}

/** Notes on the metronome's grid: `downbeat` is the time of the first bar's beat 1. */
export function quantizeToClicks(
  notes: HumNote[],
  { bpm, downbeat, grid }: { bpm: number; downbeat: number; grid: 8 | 16 },
): QuantNote[] {
  const step = (60 / bpm) * (4 / grid)
  const ticks = stepTicks(grid)
  const raw: QuantNote[] = []
  for (const n of notes) {
    if (n.end - n.start < step / 2) continue
    let s = Math.round((n.start - downbeat) / step)
    if (s < 0 && (n.start - downbeat) / step > -1) s = 0
    if (s < 0) continue
    const e = Math.max(s + 1, Math.round((n.end - downbeat) / step + END_BIAS))
    raw.push({ midi: n.midi, startTick: s * ticks, ticks: (e - s) * ticks })
  }
  return tidy(raw)
}

/**
 * The singer's quarter-note length in seconds when no metronome played: the inter-onset
 * interval that, taken as the grid's multiple, explains the onsets with the least error,
 * preferring the plain quarter (most hummed notes are quarters and eighths).
 */
export function estimateBeat(notes: HumNote[]): number | undefined {
  if (notes.length < 3) return undefined
  const iois: number[] = []
  for (let i = 0; i + 1 < notes.length; i++) iois.push(notes[i + 1]!.start - notes[i]!.start)
  let best: { q: number; cost: number } | undefined
  for (let bpm = 50; bpm <= 200; bpm += 0.5) {
    const q = 60 / bpm
    let cost = 0
    for (const ioi of iois) {
      // in eighths, at least one
      const k = Math.max(1, Math.round(ioi / (q / 2)))
      const err = (ioi - (k * q) / 2) / (q / 2)
      // an eighth that is not a quarter's half, or long values, cost a little more
      cost += err * err + (k % 2 ? 0.15 : 0) + (k > 8 ? 0.1 : 0)
    }
    // hummed tunes sit near 100 BPM: halving or doubling the beat must explain much more
    cost = cost / iois.length + 0.5 * Math.log2(bpm / 100) ** 2
    if (!best || cost < best.cost - 1e-9) best = { q, cost }
  }
  return best?.q
}

/**
 * Notes on a grid that follows the singer: each inter-onset interval becomes a whole
 * number of steps, and the quarter's length follows the intervals (FOLLOW of the way each
 * note, within 15 % of the estimate), so a hum that slows down stays on the grid.
 */
export function quantizeFree(
  notes: HumNote[],
  { quarter, grid, timeSig }: Grid & { quarter: number },
): { notes: QuantNote[]; bpm: number; pickup: number } {
  const ticks = stepTicks(grid)
  const steps = 4 / grid // quarters per step
  let q = quarter
  let qSum = 0
  const kept = notes.filter((n) => n.end - n.start >= (q * steps) / 2)
  const raw: QuantNote[] = []
  let at = 0
  for (let i = 0; i < kept.length; i++) {
    const n = kept[i]!
    const next = kept[i + 1]
    const lenSteps = Math.max(1, Math.round((n.end - n.start) / (q * steps) + END_BIAS))
    let k = lenSteps
    if (next) {
      const ioi = next.start - n.start
      k = Math.max(1, Math.round(ioi / (q * steps)))
      q += FOLLOW * (ioi / (k * steps) - q)
      // an uneven singer must not walk the beat away: within 15 % of the estimate
      q = Math.min(quarter * 1.15, Math.max(quarter / 1.15, q))
    }
    qSum += q
    // the note lasts to the next onset unless a gap of a step or more was left
    raw.push({ midi: n.midi, startTick: at * ticks, ticks: Math.min(k, lenSteps) * ticks })
    at += k
  }
  const placed = tidy(raw)
  const pickup = pickupShift(placed, barTicks(timeSig), ticks)
  for (const n of placed) n.startTick += pickup
  return { notes: placed, bpm: kept.length ? 60 / (qSum / kept.length) : 0, pickup }
}

/**
 * Where the first bar line falls when nothing marked it: the offset that puts the most
 * note length on the bars' first beats (long notes land on downbeats), as a pickup.
 */
function pickupShift(notes: QuantNote[], bar: number, step: number): number {
  let best = { shift: 0, score: -Infinity }
  for (let shift = 0; shift < bar; shift += step) {
    let score = 0
    for (const n of notes) {
      const pos = (n.startTick + shift) % bar
      if (pos === 0) score += n.ticks
      else if (pos % TICKS_PER_QUARTER === 0) score += n.ticks * 0.25
    }
    // a shorter pickup is likelier than a longer one
    score -= shift === 0 ? 0 : ((bar - shift) / bar) * 0.01
    if (score > best.score) best = { shift, score }
  }
  return best.shift
}

/** Written values for `ticks` from `at` in a bar: one value, or tied values longest first. */
function values(ticks: number): NoteEvent['dur'][] {
  const one = durationFor(ticks)
  return one && (one.dots ?? 0) < 2 ? [one] : fillTicks(ticks)
}

/** Bars of the time signature: rests between notes, notes split and tied at bar lines. */
export function toBars(notes: QuantNote[], timeSig: TimeSig): NoteEvent[][] {
  const bar = barTicks(timeSig)
  const end = notes.reduce((m, n) => Math.max(m, n.startTick + n.ticks), 0)
  const count = Math.max(1, Math.ceil(end / bar))
  const bars: NoteEvent[][] = Array.from({ length: count }, () => [])
  const put = (pitch: number | null, from: number, ticks: number) => {
    let at = from
    let left = ticks
    while (left > 0) {
      const b = Math.floor(at / bar)
      const room = Math.min(left, (b + 1) * bar - at)
      const parts = values(room)
      for (const dur of parts)
        bars[b]!.push(pitch === null ? { pitch, dur } : { pitch, dur, tie: true })
      at += room
      left -= room
    }
    if (pitch !== null) {
      // the last piece of a note is not tied onwards
      const last = bars[Math.floor((at - 1) / bar)]!
      delete last[last.length - 1]!.tie
    }
  }
  let at = 0
  for (const n of notes) {
    if (n.startTick > at) put(null, at, n.startTick - at)
    put(n.midi, n.startTick, n.ticks)
    at = n.startTick + n.ticks
  }
  if (at < count * bar) put(null, at, count * bar - at)
  return bars
}
