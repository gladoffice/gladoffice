// SPDX-License-Identifier: Apache-2.0
/**
 * Hum to score (docs/spec/music/hum.md): a hummed or sung melody line, as mono PCM, to
 * notes on the beat grid and bars to write. Our own analysis, DOM-free, for a Worker, Node
 * and tests; nothing is downloaded or uploaded.
 */
import { get as getNote } from '@tonaljs/note'
import {
  barTicks,
  durationTicks,
  newScore,
  type MusicDoc,
  type NoteEvent,
  type TimeSig,
} from '../model'
import { parseKey } from '../theory'
import type { MusicOp } from '../ops/schemas'
import { humInsertOps, humSetting, type HumTarget } from './insert'
import { hearHum, type Heard } from './hear'
import { estimateKey, keyDistance, snapToScale } from './key'
import type { HumNote } from './notes'
import type { PitchTrack } from './pitch'
import { estimateBeat, quantizeFree, quantizeToClicks, toBars, type QuantNote } from './quantize'

export { hearHum, MAX_HUM_SAMPLES, MAX_HUM_SECONDS, type Heard } from './hear'
export { estimateKey } from './key'
export type { HumNote } from './notes'
export type { PitchTrack } from './pitch'
export type { QuantNote } from './quantize'
export { humInsertOps, humSetting, humTargetError, type HumTarget } from './insert'

export interface HumOptions {
  /** quarter notes per minute; with no `downbeat` only the starting guess */
  bpm?: number
  timeSig: TimeSig
  /** seconds into the audio of the first bar's beat 1 (the first click after the count-in) */
  downbeat?: number
  grid?: 8 | 16
  /** this key instead of an estimate */
  key?: string
  /** octaves added after the analysis, −2 … 2 */
  octave?: number
  /** transpose from the sung key to this one, by the nearer direction */
  toKey?: string
  /** move every note to the key's scale, allowing for the singer's drift (default true) */
  inKey?: boolean
}

export interface HumResult {
  /** every note heard, in seconds, at the written pitch (after `octave` and `toKey`) */
  notes: HumNote[]
  /** the notes on the grid */
  quantized: QuantNote[]
  /** the bars to write, from the first bar's beat 1 (a pickup starts with rests) */
  bars: NoteEvent[][]
  /** ticks of rest before the first note in the first bar when no metronome marked it */
  pickup: number
  /** the key of the written notes */
  key: string
  /** the key the melody was sung in, and how sure (correlation −1 … 1; 1 when given) */
  sungKey: string
  keyScore: number
  /** the tempo heard (the metronome's when one played) */
  bpm: number
  /** the pitch track, when the result was heard here (not across a Worker) */
  track?: PitchTrack
}

/** The pitch class of a key's relative major tonic, so minor and major keys compare by signature. */
function majorTonic(key: string): number | undefined {
  const info = parseKey(key)
  if (!info) return undefined
  const chroma = getNote(info.tonic).chroma
  return chroma === undefined ? undefined : (chroma + (info.mode === 'minor' ? 3 : 0)) % 12
}

/** A meter a take can be written in: whole beats of a power-of-two note (Record checks it first). */
export const writableTimeSig = ([beats, unit]: TimeSig): boolean =>
  Number.isInteger(beats) && beats >= 1 && [1, 2, 4, 8, 16, 32].includes(unit)

/** Write what was heard with the preview's options (steps 5 to 7): quick, any number of times. */
export function writeHum(
  heard: Pick<Heard, 'notes'> & Partial<Heard>,
  options: HumOptions,
): HumResult {
  if (!writableTimeSig(options.timeSig))
    throw new RangeError(`${options.timeSig.join('/')} is not a time signature.`)
  const grid = options.grid ?? 8
  // with the metronome, sound in the count-in (a reference pitch) is no part of the melody:
  // what quantisation would drop must not sway the key or the snapping either
  const clicked = options.downbeat !== undefined && options.bpm
  const earliest = clicked ? options.downbeat! - (60 / options.bpm!) * (4 / grid) : -Infinity
  const sung = heard.notes.filter((n) => n.start >= earliest).map((n) => ({ ...n }))
  const estimate = estimateKey(sung.map((n) => ({ ...n, pitch: n.midi + n.cents / 100 })))
  const given = options.key ? parseKey(options.key) : undefined
  const sungKey = given ? options.key! : estimate.key
  const keyScore = given ? 1 : estimate.score
  if (options.inKey !== false) {
    const tonic = given ? (getNote(given.tonic).chroma ?? 0) : estimate.tonic
    const mode = given ? given.mode : estimate.mode
    const offset = given ? 0 : estimate.offset
    const snapped = snapToScale(
      sung.map((n) => ({ start: n.start, pitch: n.midi + n.cents / 100 - offset })),
      tonic,
      mode,
    )
    sung.forEach((n, i) => {
      n.cents = Math.round((n.midi + n.cents / 100 - snapped[i]!) * 100)
      n.midi = snapped[i]!
    })
  }
  let shift = 12 * Math.max(-2, Math.min(2, Math.round(options.octave ?? 0)))
  let key = sungKey
  if (options.toKey) {
    const from = majorTonic(sungKey)
    const to = majorTonic(options.toKey)
    if (from !== undefined && to !== undefined) {
      shift += keyDistance(from, to)
      key = options.toKey
    }
  }
  const notes = sung.map((n) => ({ ...n, midi: Math.max(0, Math.min(127, n.midi + shift)) }))
  let quantized: QuantNote[]
  let bpm: number
  let pickup = 0
  if (options.downbeat !== undefined && options.bpm) {
    bpm = options.bpm
    quantized = quantizeToClicks(notes, { bpm, downbeat: options.downbeat, grid })
  } else {
    const quarter = options.bpm ? 60 / options.bpm : (estimateBeat(notes) ?? 0.6)
    const free = quantizeFree(notes, { quarter, grid, timeSig: options.timeSig })
    quantized = free.notes
    bpm = Math.round(free.bpm)
    pickup = free.pickup
  }
  return {
    notes,
    quantized,
    bars: toBars(quantized, options.timeSig),
    pickup,
    key,
    sungKey,
    keyScore,
    bpm,
    ...(heard.track ? { track: heard.track } : {}),
  }
}

/** The metronome's tempo, when one played (a downbeat marks it), for hearing (step 4). */
export const clickedBpm = (o: { bpm?: number; downbeat?: number }): number | undefined =>
  o.bpm && o.downbeat !== undefined ? o.bpm : undefined

/** Hear and write in one go (the command line, tests). */
export const transcribeHum = (
  samples: Float32Array,
  sampleRate: number,
  options: HumOptions,
): HumResult => writeHum(hearHum(samples, sampleRate, undefined, clickedBpm(options)), options)

/**
 * A recording's tempo, whole quarter notes a minute, from the notes heard in it (`detectTempo`,
 * docs/spec/music/reference.md): the singer's beat of step 5; none from fewer than 3 notes.
 */
export function heardTempo(notes: HumNote[]): number | undefined {
  const guess = estimateBeat(notes)
  if (!guess) return undefined
  // the estimate leans towards 100 BPM to pick the beat, not to set it: with each interval's
  // eighths chosen, the quarter that fits them best (least squares)
  let sum = 0
  let weight = 0
  for (let i = 0; i + 1 < notes.length; i++) {
    const ioi = notes[i + 1]!.start - notes[i]!.start
    const halves = Math.max(1, Math.round(ioi / (guess / 2))) / 2
    sum += ioi * halves
    weight += halves * halves
  }
  return Math.round((60 * weight) / sum)
}

/** Where a `transcribeAudio` op writes: its track, or the score's first notes track. */
export const transcribeTarget = (
  doc: MusicDoc,
  op: Extract<MusicOp, { op: 'transcribeAudio' }>,
): HumTarget => ({
  section: op.section,
  bar: op.bar,
  track: op.track ?? doc.tracks.find((t) => t.kind === 'notes')?.id ?? '',
})

/**
 * The ops a `transcribeAudio` op stands for, once the host has decoded its file to mono
 * PCM (docs/spec/music/hum.md › Agent and command line). No ops: no melody was heard.
 */
export const transcribeOps = (
  doc: MusicDoc,
  op: Extract<MusicOp, { op: 'transcribeAudio' }>,
  samples: Float32Array,
  sampleRate: number,
): { ops: object[]; result: HumResult } =>
  transcribeHeard(doc, op, hearHum(samples, sampleRate, undefined, clickedBpm(op)))

/**
 * The ops of a `transcribeAudio` op from the notes heard (the editor hears them in Record
 * melody's Worker): the second half of `transcribeOps`.
 */
export function transcribeHeard(
  doc: MusicDoc,
  op: Extract<MusicOp, { op: 'transcribeAudio' }>,
  heard: Pick<Heard, 'notes'> & Partial<Heard>,
): { ops: object[]; result: HumResult } {
  const track = transcribeTarget(doc, op).track
  const setting = humSetting(doc, op)
  const result = writeHum(heard, {
    timeSig: setting.timeSig,
    ...(op.bpm ? { bpm: op.bpm } : {}),
    ...(op.bpm && op.downbeat !== undefined ? { downbeat: op.downbeat } : {}),
    grid: op.grid ?? 8,
    octave: op.octave ?? 0,
    ...(op.toKey ? { toKey: setting.key } : {}),
    inKey: !op.asSung,
  })
  return {
    ops: humInsertOps(doc, result.bars, { section: op.section, bar: op.bar, track }),
    result,
  }
}

/** A one-track score of a transcription (the phase 1 script's output). */
export function humScore(result: HumResult, title: string, timeSig: TimeSig): MusicDoc {
  const doc = newScore(title)
  const melody = doc.tracks.find((t) => t.id === 'melody')!
  doc.tracks = [melody]
  const pitches = result.quantized.map((n) => n.midi).sort((a, b) => a - b)
  if ((pitches[pitches.length >> 1] ?? 60) < 57) melody.clef = 'bass'
  doc.global = { bpm: result.bpm, key: result.key, timeSig }
  const bars = result.bars.map((events) => ({ notes: { melody: events } }))
  const first = bars[0]
  if (first && result.pickup > 0) {
    // the rests before a pickup go; the bar keeps what is left
    const events = first.notes.melody
    let left = result.pickup
    let count = 0
    while (left > 0 && events[count]?.pitch === null && durationTicks(events[count]!.dur) <= left)
      left -= durationTicks(events[count++]!.dur)
    if (left === 0) {
      events.splice(0, count)
      Object.assign(first, { partial: barTicks(timeSig) - result.pickup })
    }
  }
  doc.sections = [{ id: 'a', name: 'A', bars }]
  doc.form = ['a']
  return doc
}
