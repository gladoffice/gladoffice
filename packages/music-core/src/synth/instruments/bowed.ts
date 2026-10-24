// SPDX-License-Identifier: Apache-2.0
/** Bowed strings (docs/spec/music.md, Instrument families). */
import { biquad, fadeIn, highpass1, release, type Voice, type VoiceInput } from './voice'

type Resonance = readonly [frequency: number, strength: number, width: number]
type BowDefaults = {
  attack: number
  release: number
  brightness: number
  noise: number
  vibratoDepth: number
  vibratoRate: number
  vibratoDelay: number
}

/** Fixed body modes identify the instrument; bow pressure controls their excitation. */
const violinBody: readonly Resonance[] = [
  [280, 1.8, 2.5],
  [450, 1.1, 3],
  [1000, 1, 2.5],
  [2750, 2.8, 3],
]
const celloBody = violinBody.map(
  ([frequency, strength, width]) => [frequency / 2, strength, width] as const,
)

/**
 * Harmonic `k` at `hz` for a bow `pressure` (brightness scaled by velocity), linear, times
 * `taper` (the fade towards Nyquist).
 */
type Spectrum = (k: number, hz: number, pressure: number, taper: number) => number

/** A bowed saw spectrum through fixed body modes (Lorentzian peaks over a flat floor). */
const sawThrough =
  (modes: readonly Resonance[]): Spectrum =>
  (k, hz, pressure, taper) => {
    let body = 1
    for (const [center, strength, width] of modes) {
      const distance = ((hz - center) * width) / center
      body += strength / (1 + distance * distance)
    }
    return (body * taper) / k ** (1.8 - pressure)
  }

/**
 * Erhu harmonic levels in dB at third-octave steps from 200 Hz to 12.8 kHz, fitted to six
 * notes cut from two CC0 Freesound erhu recordings (Hybridkin #748144, irzirgpznj #477169):
 * the held part's harmonic medians, corrected three times by the mean log-mel difference
 * between render and recording, then a search on the realism score (tools/analyze/score.ts)
 * above 400 Hz. The python-skin membrane puts the body's main resonance near 500-650 Hz,
 * with a second one near 1.6 kHz and a dip around 1-1.3 kHz. Below 320 Hz the fit gave
 * about -15 dB; it is held at -3 dB so the fundamental is still heard as the pitch (the
 * recordings' weak low fundamentals are partly the room and the microphone).
 */
const ERHU_DB = [
  -3, -3, -3, 3.4, 4.8, 6.7, 1.4, -16, -18.3, 3.3, -23, -33.2, -31.3, -36.9, -37, -40.5, -42.8,
  -52.9, -56.2,
]
/** the bow pressure the table was measured at: default brightness at mezzo-forte */
const ERHU_PRESSURE = 0.62 * (0.55 + 0.45 * 0.6)

/** Harmonics at the fitted levels; more bow pressure tilts them up 12 dB/octave above 1 kHz. */
const erhuSpectrum: Spectrum = (_k, hz, pressure, taper) => {
  const x = Math.max(0, Math.min(ERHU_DB.length - 1, 3 * Math.log2(hz / 200)))
  const i = Math.min(ERHU_DB.length - 2, Math.floor(x))
  const db = ERHU_DB[i]! + (x - i) * (ERHU_DB[i + 1]! - ERHU_DB[i]!)
  const tilt = 12 * (pressure - ERHU_PRESSURE) * Math.max(0, Math.log2(hz / 1000))
  return taper * 10 ** ((db + tilt) / 20)
}

/**
 * A bowed string: harmonics shaped by `spectrum` in a wavetable, with a separate bow
 * scrape filtered around `scrapeHz`; `glide` cents slide up into the note over 80 ms.
 */
function bowed(
  input: VoiceInput,
  spectrum: Spectrum,
  scrapeHz: number,
  brightness: number,
  glide: number,
) {
  const { f, hold, vel, p, sr, n, rng } = input
  const out = new Float64Array(n)
  const scratch = new Float64Array(n)
  const highest = f * 2 ** (p.vibratoDepth! / 1200)
  // Leave room for vibrato sidebands and taper towards Nyquist.
  const count = Math.min(96, Math.ceil((sr / 2 - 2 * p.vibratoRate!) / highest) - 1)
  const amplitudes = new Float64Array(count)
  const pressure = brightness * (0.55 + 0.45 * vel)
  let energy = 0
  for (let k = 1; k <= count; k++) {
    const amplitude = spectrum(k, k * f, pressure, 1 - ((k * highest) / (sr / 2)) ** 2)
    amplitudes[k - 1] = amplitude
    energy += amplitude * amplitude
  }
  // Normalize the harmonic energy, preserving bow dynamics for the caller to scale.
  const gain = 0.29 / Math.sqrt(energy / 2)
  const tableSize = 2048
  const table = new Float64Array(tableSize + 1)
  for (let i = 0; i < tableSize; i++) {
    const phase = (2 * Math.PI * i) / tableSize
    const twiceCos = 2 * Math.cos(phase)
    let previous = 0
    let current = Math.sin(phase)
    let sum = 0
    for (let k = 0; k < count; k++) {
      sum += amplitudes[k]! * current
      const next = twiceCos * current - previous
      previous = current
      current = next
    }
    table[i] = sum * gain
  }
  table[tableSize] = table[0]!
  const attackSamples = (p.attack! * sr) / (0.75 + 0.25 * vel)
  const scratchDecay = Math.exp(-1 / (p.attack! * sr * 0.7))
  const increment = f / sr
  const vibratoIncrement = (2 * Math.PI * p.vibratoRate!) / sr
  const delaySamples = p.vibratoDelay! * sr
  const pitchStep = (i: number) => {
    const vibratoEnvelope = Math.max(0, Math.min(1, (i - delaySamples) / attackSamples))
    const slide = Math.max(0, 1 - i / (0.08 * sr)) ** 3
    const pitch = p.vibratoDepth! * vibratoEnvelope * Math.sin(i * vibratoIncrement) - glide * slide
    return increment * 2 ** (pitch / 1200)
  }
  let phase = 0
  let scrape = 1
  let step = pitchStep(0)
  const noiseGain = p.noise! * (0.4 + 0.6 * vel)
  // Interpolate pitch controls every 32 samples, far faster than the bow or vibrato.
  for (let start = 0; start < n; start += 32) {
    const end = Math.min(n, start + 32)
    const nextStep = pitchStep(end)
    const stepDelta = (nextStep - step) / (end - start)
    for (let i = start; i < end; i++) {
      const x = phase * tableSize
      const at = Math.floor(x)
      const a = table[at]!
      out[i] = (a + (x - at) * (table[at + 1]! - a)) * Math.min(1, i / attackSamples)
      scratch[i] = (2 * rng.next() - 1) * noiseGain * (0.1 + scrape)
      scrape *= scratchDecay
      phase += step
      if (phase >= 1) phase -= 1
      step += stepDelta
    }
    step = nextStep
  }
  biquad(scratch, 'bandpass', scrapeHz, Math.SQRT1_2, sr)
  for (let i = 0; i < n; i++) out[i] = out[i]! + scratch[i]!
  highpass1(out, 20, sr)
  fadeIn(out, sr, 0.002)
  release(out, sr, hold, p.release!)
  return out
}

function stringVoice(
  range: [number, number],
  spectrum: Spectrum,
  scrapeHz: number,
  defaults: BowDefaults,
  glide = 0,
  credit: Pick<Voice, 'author' | 'source'> = { author: 'GPT 6.1 Sol xhigh' },
): Voice {
  return {
    group: 'bowed',
    ...credit,
    range,
    params: {
      attack: { default: defaults.attack, min: 0.008, max: 0.3, step: 0.001, unit: 's' },
      release: { default: defaults.release, min: 0.04, max: 0.8, step: 0.01, unit: 's' },
      brightness: { default: defaults.brightness, min: 0, max: 1, step: 0.01, unit: '' },
      glide: { default: glide, min: 0, max: 100, step: 1, unit: 'cents' },
      noise: { default: defaults.noise, min: 0, max: 0.2, step: 0.001, unit: '' },
      vibratoDepth: { default: defaults.vibratoDepth, min: 0, max: 100, step: 1, unit: 'cents' },
      vibratoRate: { default: defaults.vibratoRate, min: 3, max: 8, step: 0.1, unit: 'Hz' },
      vibratoDelay: { default: defaults.vibratoDelay, min: 0, max: 0.8, step: 0.01, unit: 's' },
    },
    seconds: (p, hold) => hold + p.release!,
    render: (input) => bowed(input, spectrum, scrapeHz, input.p.brightness!, input.p.glide!),
  }
}

export const BOWED = {
  violin: stringVoice([55, 103], sawThrough(violinBody), 2750, {
    attack: 0.07,
    release: 0.18,
    brightness: 0.58,
    noise: 0.045,
    vibratoDepth: 15,
    vibratoRate: 5.5,
    vibratoDelay: 0.22,
  }),
  cello: stringVoice([36, 76], sawThrough(celloBody), 1375, {
    attack: 0.11,
    release: 0.24,
    brightness: 0.25,
    noise: 0.04,
    vibratoDepth: 13,
    vibratoRate: 4.8,
    vibratoDelay: 0.26,
  }),
  erhu: stringVoice(
    [55, 91],
    erhuSpectrum,
    1600,
    {
      attack: 0.045,
      release: 0.16,
      brightness: 0.62,
      noise: 0.1,
      vibratoDepth: 30,
      vibratoRate: 4.8,
      vibratoDelay: 0.14,
    },
    35,
    {
      author: 'Claude Opus 5.5',
      source:
        'Freesound CC0 recordings: erhu phrases by Hybridkin (#748144) and irzirgpznj (#477169)',
    },
  ),
  fiddle: stringVoice([55, 96], sawThrough(violinBody), 2750, {
    attack: 0.018,
    release: 0.12,
    brightness: 0.95,
    noise: 0.095,
    vibratoDepth: 5,
    vibratoRate: 5,
    vibratoDelay: 0.3,
  }),
} satisfies Record<string, Voice>
