// SPDX-License-Identifier: Apache-2.0
/**
 * Synthetic hums with ground truth for the hum-to-score tests (docs/spec/music/hum.md):
 * a melody written in beats, sung as a sine or a band-limited sawtooth with vibrato,
 * scoops, noise, breath between notes, early and late onsets and a weak fundamental.
 */
import { mulberry32 } from '../../src/synth/prng'

export interface MelodyNote {
  /** MIDI pitch; null is a rest */
  midi: number | null
  /** length in quarter beats */
  beats: number
}

export interface HumVoice {
  wave?: 'sine' | 'saw'
  /** vibrato depth in cents (peak) at 5.5 Hz */
  vibrato?: number
  /** scoop into each note from this many cents below, over 70 ms */
  scoop?: number
  /** white noise level relative to the voice's peak (0.1 ≈ 20 dB SNR) */
  noise?: number
  /** breath noise in the gaps between notes */
  breath?: boolean
  /** onsets moved by up to ± this many seconds (uniform) */
  jitter?: number
  /** the fraction of each note that is sung (the rest is a gap) */
  legato?: number
  /** amplitude of the fundamental relative to the second harmonic (saw only) */
  fundamental?: number
  /** constant tuning offset in cents */
  detune?: number
  /** a dip in level at each note start (a repeated note), 0-1 */
  dip?: number
  /** an amateur's intonation: each note off by a random amount, this many cents (σ) */
  intonation?: number
  /** a slow sag and rise over the song, this many cents (peak, one cycle per 12 s) */
  drift?: number
  seed?: number
}

export interface Hum {
  samples: Float32Array
  sampleRate: number
  /** seconds per quarter */
  spb: number
  downbeat: number
  /** the true pitch per 10 ms frame (Hz, 0 = unvoiced) */
  truth: Float32Array
  /** every sung note: onset and end in seconds as sung, and in quarter beats as written */
  notes: { midi: number; start: number; end: number; beat: number; beats: number }[]
}

const hz = (midi: number, cents = 0) => 440 * 2 ** ((midi - 69 + cents / 100) / 12)

export function synthHum(
  melody: MelodyNote[],
  bpm: number,
  voice: HumVoice = {},
  sampleRate = 44100,
): Hum {
  const rand = mulberry32(voice.seed ?? 7)
  const spb = 60 / bpm
  const downbeat = 0.5
  const total = melody.reduce((s, n) => s + n.beats, 0)
  const length = Math.ceil((downbeat + total * spb + 0.6) * sampleRate)
  const samples = new Float32Array(length)
  const truth = new Float32Array(Math.ceil(length / sampleRate / 0.01))
  const notes: Hum['notes'] = []
  const legato = voice.legato ?? 0.88
  let beat = 0
  let phase = 0
  for (const note of melody) {
    if (note.midi !== null) {
      const jitter = ((voice.jitter ?? 0) * (rand.next() * 2 - 1)) as number
      const start = downbeat + beat * spb + jitter
      const end = start + note.beats * spb * legato
      notes.push({ midi: note.midi, start, end, beat, beats: note.beats })
      const s0 = Math.max(0, Math.round(start * sampleRate))
      const s1 = Math.min(length, Math.round(end * sampleRate))
      const off = (voice.intonation ?? 0) * rand.gaussian()
      for (let i = s0; i < s1; i++) {
        const t = (i - s0) / sampleRate
        const left = (s1 - i) / sampleRate
        let cents = (voice.detune ?? 0) + off
        if (voice.drift) cents -= voice.drift * Math.sin((2 * Math.PI * i) / sampleRate / 12)
        if (voice.vibrato)
          cents += voice.vibrato * Math.sin(2 * Math.PI * 5.5 * t) * Math.min(1, t / 0.15)
        if (voice.scoop) cents -= voice.scoop * Math.max(0, 1 - t / 0.07)
        const f = hz(note.midi, cents)
        phase += (2 * Math.PI * f) / sampleRate
        if (phase > 2 * Math.PI * 1e6) phase -= 2 * Math.PI * 1e6
        const env = Math.min(1, t / 0.03, left / 0.05)
        const dip = voice.dip ? 1 - voice.dip * Math.max(0, 1 - t / 0.06) : 1
        let v: number
        if (voice.wave === 'saw') {
          v = 0
          const top = Math.min(40, Math.floor(5000 / f))
          for (let h = 1; h <= top; h++) {
            const a = (h === 1 ? (voice.fundamental ?? 1) : 1) / h ** 1.2
            v += a * Math.sin(h * phase)
          }
          v *= 0.35
        } else v = Math.sin(phase)
        samples[i] = 0.5 * env * dip * v
        const frame = Math.floor(i / sampleRate / 0.01)
        if (env > 0.5 && dip > 0.5 && frame < truth.length) truth[frame] = f
      }
    } else phase = 0
    beat += note.beats
  }
  if (voice.breath)
    for (let k = 0; k + 1 < notes.length; k++) {
      const a = Math.round(notes[k]!.end * sampleRate)
      const b = Math.round(notes[k + 1]!.start * sampleRate)
      let lp = 0
      for (let i = a; i < b; i++) {
        lp += 0.3 * (rand.gaussian() - lp)
        samples[i]! += 0.03 * lp
      }
    }
  if (voice.noise)
    for (let i = 0; i < length; i++) samples[i]! += voice.noise * 0.5 * (rand.next() * 2 - 1)
  return { samples, sampleRate, spb, downbeat, truth, notes }
}

/** Ode to Joy's first phrases in D major, 4/4: quarters, a dotted quarter, an eighth, halves. */
export const ODE: MelodyNote[] = [
  [66, 1],
  [66, 1],
  [67, 1],
  [69, 1],
  [69, 1],
  [67, 1],
  [66, 1],
  [64, 1],
  [62, 1],
  [62, 1],
  [64, 1],
  [66, 1],
  [66, 1.5],
  [64, 0.5],
  [64, 2],
  [66, 1],
  [66, 1],
  [67, 1],
  [69, 1],
  [69, 1],
  [67, 1],
  [66, 1],
  [64, 1],
  [62, 1],
  [62, 1],
  [64, 1],
  [66, 1],
  [64, 1.5],
  [62, 0.5],
  [62, 2],
].map(([midi, beats]) => ({ midi: midi!, beats: beats! }))

/** A minor-key tune with eighths, leaps and a rest (A minor). */
export const MINOR: MelodyNote[] = [
  [57, 1],
  [60, 0.5],
  [64, 0.5],
  [69, 1],
  [68, 1],
  [69, 0.5],
  [71, 0.5],
  [72, 1],
  [71, 1],
  [null, 1],
  [69, 1],
  [64, 1],
  [65, 0.5],
  [64, 0.5],
  [62, 1],
  [60, 1],
  [59, 1],
  [57, 2],
].map(([midi, beats]) => ({ midi: midi as number | null, beats: beats! }))

/** Pitches only: the melody's notes and their written starts in quarter beats. */
export function writtenNotes(
  melody: MelodyNote[],
): { midi: number; beat: number; beats: number }[] {
  const out: { midi: number; beat: number; beats: number }[] = []
  let beat = 0
  for (const n of melody) {
    if (n.midi !== null) out.push({ midi: n.midi, beat, beats: n.beats })
    beat += n.beats
  }
  return out
}

export const transpose = (melody: MelodyNote[], by: number): MelodyNote[] =>
  melody.map((n) => ({ ...n, midi: n.midi === null ? null : n.midi + by }))
