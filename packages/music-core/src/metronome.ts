// SPDX-License-Identifier: Apache-2.0
/**
 * The metronome and count-in (docs/spec/music.md, Metronome and count-in): clicks made
 * at render time from the arrangement's bars and tempo map, never stored as notes. The
 * settings are the editor's preferences, not the document's.
 */
import { arrange, secondsAt, type Arrangement } from './arrange'
import { barBeats, type MusicDoc, type TimeSig } from './model'

export interface MetronomeOptions {
  /** bars of clicks before the piece starts: 0 (default), 1 or 2 */
  countIn?: 0 | 1 | 2
  /** the clicks' level in dB (default 0: an accent peaks at 0.5) */
  gainDb?: number
}
export interface Click {
  /** seconds from the piece's start; negative in the count-in */
  seconds: number
  /** quarter-note beats from the piece's start; negative in the count-in */
  beat: number
  /** beat 1 of a bar */
  accent: boolean
  countIn: boolean
}

/** The click unit in quarter beats: the dotted quarter in 6/8, 9/8 and 12/8, else the lower number's note. */
export function clickBeats(timeSig: TimeSig): number {
  const [n, d] = timeSig
  return d === 8 && n % 3 === 0 && n > 3 ? 1.5 : 4 / d
}

/**
 * Every click of a render: the count-in at the first bar's meter and opening tempo, then
 * each bar's beats through the tempo map (tempo changes, ramps and fermatas). A shorter
 * first bar of a section is a pickup: its clicks count back from its end, unaccented.
 */
export function metronomeClicks(
  arrangement: Pick<Arrangement, 'bars' | 'tempo'>,
  options: MetronomeOptions = {},
): { clicks: Click[]; countInSeconds: number } {
  const clicks: Click[] = []
  const first = arrangement.bars[0]
  const countIn = options.countIn ?? 0
  let countInSeconds = 0
  if (first && countIn > 0) {
    const unit = clickBeats(first.timeSig)
    const bar = barBeats(first.timeSig)
    const spb = arrangement.tempo[0]!.spb
    countInSeconds = countIn * bar * spb
    for (let b = 0; b < countIn; b++)
      for (let k = 0; k * unit < bar - 1e-9; k++) {
        const beat = -(countIn - b) * bar + k * unit
        clicks.push({ seconds: beat * spb, beat, accent: k === 0, countIn: true })
      }
  }
  for (const t of arrangement.bars) {
    const unit = clickBeats(t.timeSig)
    const full = barBeats(t.timeSig)
    const pickup = t.bar === 1 && t.beats < full - 1e-9
    const offsets: number[] = []
    if (pickup)
      for (let at = t.beats - unit; at > -1e-9; at -= unit) offsets.unshift(Math.max(0, at))
    else for (let at = 0; at < t.beats - 1e-9; at += unit) offsets.push(at)
    for (const at of offsets) {
      const beat = t.start + at
      clicks.push({
        seconds: secondsAt(arrangement, beat),
        beat,
        accent: !pickup && at === 0,
        countIn: false,
      })
    }
  }
  return { clicks, countInSeconds }
}

/** seconds a click lasts */
const CLICK_SECONDS = 0.06
/** One click's samples: a decaying sine, higher and louder on beat 1. */
export function clickSamples(accent: boolean, gain: number, sr: number): Float32Array {
  const n = Math.round(CLICK_SECONDS * sr)
  const out = new Float32Array(n)
  const freq = accent ? 1760 : 1320
  const amp = (accent ? 0.5 : 0.32) * gain
  const attack = Math.round(0.002 * sr)
  for (let i = 0; i < n; i++) {
    const t = i / sr
    const env = Math.min(1, i / attack) * Math.exp(-t / 0.012) * (1 - i / n)
    out[i] = amp * env * Math.sin(2 * Math.PI * freq * t)
  }
  return out
}

/**
 * The clicks alone as a centred stereo buffer whose first sample is the count-in's start
 * (`countInSeconds` before the piece's): the player mixes it under the score.
 */
export function renderMetronome(
  doc: MusicDoc,
  options: MetronomeOptions & { sampleRate?: number; arrangement?: Arrangement } = {},
): { left: Float32Array; right: Float32Array; sampleRate: number; countInSeconds: number } {
  const sr = options.sampleRate ?? 44_100
  const arrangement = options.arrangement ?? arrange(doc)
  const { clicks, countInSeconds } = metronomeClicks(arrangement, options)
  const gain = 10 ** ((options.gainDb ?? 0) / 20)
  const sounds = { true: clickSamples(true, gain, sr), false: clickSamples(false, gain, sr) }
  const offset = (seconds: number) => Math.round((seconds + countInSeconds) * sr)
  const end = clicks.length ? offset(clicks.at(-1)!.seconds) + sounds.true.length : 0
  const total = Math.max(
    end,
    Math.round((secondsAt(arrangement, totalBeats(arrangement)) + countInSeconds) * sr),
  )
  const mono = new Float32Array(total)
  for (const click of clicks) {
    const sound = sounds[`${click.accent}`]
    const at = offset(click.seconds)
    for (let i = 0; i < sound.length && at + i < total; i++)
      mono[at + i] = mono[at + i]! + sound[i]!
  }
  return { left: mono, right: mono.slice(), sampleRate: sr, countInSeconds }
}

const totalBeats = (a: Pick<Arrangement, 'bars'>) => {
  const last = a.bars.at(-1)
  return last ? last.start + last.beats : 0
}
