// SPDX-License-Identifier: Apache-2.0
/** Erhu spectra interpolated by absolute frequency, with measured portamento and vibrato. */
import { fadeIn, mtof, type Voice, type VoiceInput } from '../instruments/voice'
import { notePeak, PARTIAL_RANGE_DB, type SpectralModel } from './format'
import { modelOf } from './models'
import { blend, corners, dynamicPosition, renderSpectral, type BlendedNote } from './voice'

/**
 * Evaluate the measured spectral envelope at Hz, rather than transposing its peaks by
 * harmonic index. The low-register roll-off extends the measured weak fundamental;
 * the same fixed skin peaks are sampled by every target pitch, including extrapolation.
 */
export function erhuBlend(model: SpectralModel, midi: number, position: number): BlendedNote {
  const note = blend(model, midi, position)
  const near = corners(model, midi, position)
  const f = mtof(midi)
  const sources = near.map(({ note: source, weight }) => ({
    source,
    weight,
    floor: notePeak(source) - PARTIAL_RANGE_DB,
  }))
  note.partials = Array.from({ length: Math.min(96, Math.floor(18000 / f)) }, (_, i) => {
    const k = i + 1
    const samples = sources.map(({ source, weight, floor }) => {
      const index = (f * k) / mtof(source.midi)
      const a = source.partials.filter((p) => p.k <= index).at(-1) ?? source.partials[0]!
      const b = source.partials.find((p) => p.k >= index) ?? source.partials.at(-1)!
      const u = a.k === b.k ? 0 : Math.log(index / a.k) / Math.log(b.k / a.k)
      const roll =
        index < a.k ? 12 * Math.log2(index / a.k) : index > b.k ? -24 * Math.log2(index / b.k) : 0
      return { a, b, u, roll, floor, weight }
    })
    const envelope = (j: number, release = false) =>
      samples.reduce((sum, s) => {
        const floor = release ? -PARTIAL_RANGE_DB : s.floor
        const a = Math.max(floor, (release ? s.a.release : s.a.env)?.[j] ?? floor)
        const b = Math.max(floor, (release ? s.b.release : s.b.env)?.[j] ?? floor)
        return sum + s.weight * (a + s.u * (b - a) + (release ? 0 : s.roll))
      }, 0)
    return {
      k,
      cents: 0,
      env: Float64Array.from(model.grid, (_, j) => envelope(j)),
      release: Float64Array.from(model.releaseGrid, (_, j) => envelope(j, true)),
      beatHz: 0,
      beatDb: 0,
      beatPhase: 0,
    }
  })
  return note
}

/** A smooth log-pitch slide, with zero slope at either end. */
function glideMidi(midi: number, previousMidi: number | undefined, seconds: number, t: number) {
  if (previousMidi === undefined || seconds === 0) return midi
  const u = Math.min(1, t / seconds)
  return midi + (previousMidi - midi) * (1 - u * u * (3 - 2 * u))
}

/** Pitch controls sampled at the spectral engine's 64-sample block boundaries. */
function expression(v: VoiceInput): Float64Array {
  const { midi, previousMidi, p, n, sr, rng } = v
  const hz = p.vibratoRate! * (0.98 + 0.04 * rng.next())
  const phase = 2 * Math.PI * rng.next()
  const drift = 2 * Math.PI * rng.next()
  return Float64Array.from({ length: Math.ceil(n / 64) + 1 }, (_, b) => {
    const t = (b * 64) / sr
    const slide = 100 * (glideMidi(midi, previousMidi, p.glide!, t) - midi)
    // CC0 single notes: about 4–5 Hz, ±25–40 cents, growing over roughly one second.
    const ramp = Math.max(0, Math.min(1, (t - p.vibratoDelay!) / 0.95))
    const vibrato =
      p.vibratoDepth! *
      ramp *
      (1 + 0.12 * Math.sin(2 * Math.PI * 0.4 * t + drift)) *
      Math.sin(2 * Math.PI * hz * t + phase)
    return 2 ** ((slide + vibrato) / 1200)
  })
}

export const erhuVoice: Voice = {
  group: 'bowed',
  author: 'GPT 6.1 Sol xhigh',
  source: 'Freesound CC0: Hybridkin #748144, irzirgpznj #477169, tarane468 #569838–#569841',
  data: ['erhu.bin'],
  legato: true,
  range: [55, 91],
  params: {
    attack: { default: 0.045, min: 0.008, max: 0.3, step: 0.001, unit: 's' },
    release: { default: 0.16, min: 0.04, max: 0.8, step: 0.01, unit: 's' },
    brightness: { default: 0.62, min: 0, max: 1, step: 0.01 },
    glide: { default: 0.09, min: 0, max: 0.5, step: 0.005, unit: 's' },
    noise: { default: 0.1, min: 0, max: 0.2, step: 0.001 },
    vibratoDepth: { default: 32, min: 0, max: 80, step: 1, unit: 'cents' },
    vibratoRate: { default: 4.4, min: 3, max: 8, step: 0.1, unit: 'Hz' },
    vibratoDelay: { default: 0.22, min: 0, max: 1, step: 0.01, unit: 's' },
  },
  seconds: (p, hold) => hold + p.release! + 0.01,
  render(v) {
    const model = modelOf('erhu')
    const position = dynamicPosition(model, v.vel)
    const note = erhuBlend(model, v.midi, position)
    if (v.previousMidi !== undefined && v.p.glide! > 0) {
      // The membrane stays fixed in Hz even while the string slides into the note.
      model.grid.forEach((ms, j) => {
        if (ms >= v.p.glide! * 1000) return
        const pitch = glideMidi(v.midi, v.previousMidi, v.p.glide!, ms / 1000)
        const moving = erhuBlend(model, pitch, position)
        for (const partial of note.partials)
          partial.env[j] = moving.partials.find((p) => p.k === partial.k)?.env[j] ?? moving.floor
        note.noise.forEach((env, band) => {
          env[j] = moving.noise[band]![j]!
        })
      })
    }
    // Only mf was recorded. Pressure changes its spectral tilt without scaling velocity twice.
    const tilt = 8 * (v.p.brightness! - 0.62) + 3 * (v.vel - 0.6)
    for (const partial of note.partials)
      partial.env = partial.env.map(
        (db) => db + tilt * Math.log2(Math.max(200, v.f * partial.k) / 1000),
      )
    const out = renderSpectral(model, v, Infinity, v.p.noise! / 0.1, {
      note,
      pitchRatios: expression(v),
      tableResolution: 32,
    })
    fadeIn(out, v.sr, v.previousMidi === undefined ? v.p.attack! : Math.min(0.008, v.p.attack!))
    return out.map((sample) => sample * 1.6)
  },
}
