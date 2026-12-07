// SPDX-License-Identifier: Apache-2.0
/**
 * From a pitch track to notes (docs/spec/music/hum.md › Analysis, step 4): MIDI values
 * smoothed by a median, the singer's tuning offset removed, notes split with hysteresis on
 * pitch and at energy dips, glides folded into the note they lead to or from, each note's
 * pitch from its middle, lone octave slips repaired.
 */
import type { PitchTrack } from './pitch'

export interface HumNote {
  /** seconds */
  start: number
  end: number
  /** the written MIDI pitch */
  midi: number
  /** how far the sung pitch was from `midi`, after the tuning offset, in cents */
  cents: number
}

const SPLIT = 0.75 // semitones away from the note's recent median …
const SPLIT_FRAMES = 4 // … for 40 ms
const CENTER_FRAMES = 25 // the median of the note's last 250 ms
// a pitch piece under 200 ms joins a neighbour, under half an eighth when the metronome's tempo
// is known, so fast legato eighths stay notes (owner decisions 2026-12-07, hum.md step 4)
const GLIDE_FRAMES = 20
const VIBRATO_HALF = 8 // frames each side: a 170 ms window, one cycle of a 6 Hz vibrato
const DIP_DB = 4
const DIP_FRAMES = 15 // the fall before and the rise after a dip come within 150 ms
const MIN_FRAMES = 4 // shorter voiced runs are not notes

const midiOf = (f: number) => 69 + 12 * Math.log2(f / 440)

function median(values: ArrayLike<number>): number {
  const s = Array.from(values).sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}

/** 5-frame median over each voiced run; unvoiced frames stay NaN. */
function smoothRuns(midi: Float64Array): Float64Array {
  const out = new Float64Array(midi.length).fill(NaN)
  for (let i = 0; i < midi.length; i++) {
    if (Number.isNaN(midi[i]!)) continue
    const win: number[] = []
    for (let k = i - 2; k <= i + 2; k++)
      if (k >= 0 && k < midi.length && !Number.isNaN(midi[k]!)) win.push(midi[k]!)
    out[i] = median(win)
  }
  return out
}

/** The singer's offset from equal temperament: the circular mean of every frame's fraction. */
function tuningOffset(midi: Float64Array): number {
  let x = 0
  let y = 0
  for (const m of midi) {
    if (Number.isNaN(m)) continue
    const a = 2 * Math.PI * (m - Math.round(m))
    x += Math.cos(a)
    y += Math.sin(a)
  }
  return x || y ? Math.atan2(y, x) / (2 * Math.PI) : 0
}

/** Frames where a repeated note starts: a level dip with a rise of DIP_DB on both sides. */
function energyDips(db: Float32Array, from: number, to: number): number[] {
  const dips: number[] = []
  for (let i = from + 1; i < to - 1; i++) {
    if (!(db[i]! <= db[i - 1]! && db[i]! < db[i + 1]!)) continue
    let before = -Infinity
    let after = -Infinity
    for (let k = Math.max(from, i - DIP_FRAMES); k < i; k++) before = Math.max(before, db[k]!)
    for (let k = i + 1; k <= Math.min(to - 1, i + DIP_FRAMES); k++) after = Math.max(after, db[k]!)
    if (before - db[i]! >= DIP_DB && after - db[i]! >= DIP_DB) {
      if (dips.length && i - dips[dips.length - 1]! < MIN_FRAMES) continue
      dips.push(i)
    }
  }
  return dips
}

/**
 * Split [from, to) into pieces where the pitch leaves the note's recent median (hysteresis).
 * The pitch compared is a moving mean over one vibrato cycle, so a singer's ±1 semitone
 * vibrato stays one note; the cut is then put at the steepest raw change near it.
 */
function splitByPitch(m: Float64Array, from: number, to: number): [number, number][] {
  const mean = new Float64Array(to - from)
  for (let i = from; i < to; i++) {
    const a = Math.max(from, i - VIBRATO_HALF)
    const b = Math.min(to, i + VIBRATO_HALF + 1)
    let s = 0
    for (let k = a; k < b; k++) s += m[k]!
    mean[i - from] = s / (b - a)
  }
  const out: [number, number][] = []
  let start = from
  let away = 0
  for (let i = from; i < to; i++) {
    const end = Math.max(start + 1, i - away)
    const center = median(mean.subarray(Math.max(start, end - CENTER_FRAMES) - from, end - from))
    if (Math.abs(mean[i - from]! - center) > SPLIT) away++
    else away = 0
    if (away >= SPLIT_FRAMES) {
      let cut = i - away + 1
      let steep = 0
      for (
        let k = Math.max(start + 1, cut - VIBRATO_HALF);
        k <= Math.min(to - 1, cut + VIBRATO_HALF);
        k++
      ) {
        const d = Math.abs(m[k]! - m[k - 1]!)
        if (d > steep) {
          steep = d
          cut = k
        }
      }
      out.push([start, cut])
      start = cut
      away = 0
    }
  }
  out.push([start, to])
  return out.filter(([a, b]) => b > a)
}

interface Piece {
  a: number
  b: number
  /** starts at a silence or an energy dip, not at a pitch split */
  fresh: boolean
}

/** The pitch of frames [a, b): the median of the middle 60 %. */
function piecePitch(m: Float64Array, a: number, b: number): number {
  const cut = Math.floor((b - a) * 0.2)
  return median(m.subarray(a + cut, b - cut))
}

/** Fold short pitch pieces (glides, scoops) into the touching neighbour nearest in pitch. */
function foldGlides(m: Float64Array, pieces: Piece[], glide: number): Piece[] {
  const list = [...pieces]
  for (;;) {
    let pick = -1
    for (let i = 0; i < list.length; i++) {
      const p = list[i]!
      if (p.b - p.a >= glide) continue
      const prev = !p.fresh && list[i - 1]?.b === p.a
      const next = list[i + 1] && !list[i + 1]!.fresh && list[i + 1]!.a === p.b
      if ((prev || next) && (pick < 0 || p.b - p.a < list[pick]!.b - list[pick]!.a)) pick = i
    }
    if (pick < 0) return list
    const p = list[pick]!
    const pitch = piecePitch(m, p.a, p.b)
    const prev = !p.fresh && list[pick - 1]?.b === p.a ? list[pick - 1] : undefined
    const nextPiece = list[pick + 1]
    const next = nextPiece && !nextPiece.fresh && nextPiece.a === p.b ? nextPiece : undefined
    const dPrev = prev ? Math.abs(piecePitch(m, prev.a, prev.b) - pitch) : Infinity
    const dNext = next ? Math.abs(piecePitch(m, next.a, next.b) - pitch) : Infinity
    if (dPrev <= dNext) prev!.b = p.b
    else {
      next!.a = p.a
      next!.fresh = p.fresh
    }
    list.splice(pick, 1)
  }
}

/** `bpm`: the metronome's tempo, when one played. */
export function segmentNotes(track: PitchTrack, bpm?: number): HumNote[] {
  const n = track.f0.length
  const raw = new Float64Array(n).fill(NaN)
  for (let i = 0; i < n; i++) if (track.f0[i]! > 0) raw[i] = midiOf(track.f0[i]!)
  const offset = tuningOffset(raw)
  for (let i = 0; i < n; i++) raw[i]! -= offset
  const m = smoothRuns(raw)
  const pieces: Piece[] = []
  for (let i = 0; i < n;) {
    if (Number.isNaN(m[i]!)) {
      i++
      continue
    }
    let j = i
    while (j < n && !Number.isNaN(m[j]!)) j++
    if (j - i >= MIN_FRAMES) {
      let s = i
      for (const dip of [...energyDips(track.db, i, j), j]) {
        splitByPitch(m, s, dip).forEach(([a, b], k) => pieces.push({ a, b, fresh: k === 0 }))
        s = dip
      }
    }
    i = j
  }
  const notes: (HumNote & { fresh: boolean })[] = []
  const glide = bpm ? Math.min(GLIDE_FRAMES, 60 / bpm / 4 / track.hop) : GLIDE_FRAMES
  for (const { a, b, fresh } of foldGlides(m, pieces, glide)) {
    if (b - a < MIN_FRAMES) continue
    const pitch = piecePitch(m, a, b)
    const midi = Math.round(pitch)
    notes.push({
      start: a * track.hop,
      end: b * track.hop,
      midi,
      cents: Math.round((pitch - midi) * 100),
      fresh,
    })
  }
  return mergeAndRepair(notes)
}

/** Move lone short octave slips back, and join pitch-split neighbours that round to one pitch. */
function mergeAndRepair(notes: (HumNote & { fresh: boolean })[]): HumNote[] {
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i]!
    if (n.end - n.start >= 0.15) continue
    const near = [notes[i - 1], notes[i + 1]].filter((x): x is HumNote & { fresh: boolean } => !!x)
    // only between two neighbours: a short first or last note an octave away is sung so
    if (near.length < 2) continue
    for (const shift of [12, -12])
      if (
        near.every((x) => Math.abs(n.midi + shift - x.midi) < 6 && Math.abs(n.midi - x.midi) > 9)
      ) {
        n.midi += shift
        break
      }
  }
  const out: HumNote[] = []
  for (const { fresh, ...n } of notes) {
    const last = out[out.length - 1]
    if (last && !fresh && last.midi === n.midi) last.end = n.end
    else out.push(n)
  }
  return out
}
