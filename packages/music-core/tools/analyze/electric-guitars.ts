// SPDX-License-Identifier: Apache-2.0
/**
 * Fit electric strings and octave-band pickup/cabinet responses to CC0 corpus notes.
 * Run: bun tools/analyze/electric-guitars.ts <preset> <corpus> [--refine | --harmonics | --envelope] [--notes 40,64]
 * Only string controls, modal gains, filter gains and envelopes are retained, never waveforms.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ELECTRIC_BANDS,
  ELECTRIC_ENVELOPE_TIMES,
  GUITARS,
  renderElectric,
  type ElectricModel,
  type ElectricStyle,
} from '../../src/synth/instruments/guitars'
import { biquad, mtof, type Params } from '../../src/synth/instruments/voice'
import { mulberry32 } from '../../src/synth/prng'
import { corpusAudio, corpusIndex, soundingSeconds, SR, VELOCITY } from './audio'
import { distance } from './score'
import { fft, hann, melFilters, stft } from './dsp'

/**
 * The shared score's log-mel objective on every fourth frame, with the reference
 * prepared once. Sparse mel filters omit exact zero weights; the final reported
 * score still uses every frame and both envelope/MFCC metrics in score.ts.
 */
const filters = melFilters(40, 2048, SR).map((band) =>
  Array.from(band, (weight, bin) => ({ weight, bin })).filter((v) => v.weight > 0),
)
function spectra(x: Float64Array, frames: number, hop: number) {
  return stft(x, 2048, hop, frames).map((power) =>
    Float64Array.from(filters, (band) => {
      let energy = 0
      for (const { weight, bin } of band) energy += weight * power[bin]!
      return 10 * Math.log10(energy + 1e-20)
    }),
  )
}
function normalized(x: Float64Array, n: number) {
  const out = x.slice(0, n)
  biquad(out, 'highpass', 25, Math.SQRT1_2, SR)
  biquad(out, 'highpass', 25, Math.SQRT1_2, SR)
  let energy = 0
  for (const v of out) energy += v * v
  const gain = Math.sqrt(out.length / energy) || 1
  for (let i = 0; i < out.length; i++) out[i] = out[i]! * gain
  return out
}
function objective(reference: Float64Array, stride = 4) {
  const n = Math.min(3 * SR, reference.length)
  const frames = Math.max(1, Math.floor(n / 512))
  const full = spectra(normalized(reference, n), frames, 512)
  let top = -Infinity
  for (const frame of full) for (const v of frame) top = Math.max(top, v)
  const floors = Float64Array.from({ length: 40 }, (_, k) => {
    const levels = full.map((f) => f[k]!).sort((a, b) => a - b)
    return Math.max(top - 60, levels[Math.floor(levels.length * 0.1)]! + 3)
  })
  const ref = full.filter((_, i) => i % stride === 0)
  const weights = ref.map((frame) => Math.max(0, ...frame.map((v, k) => v - floors[k]!)))
  const total = weights.reduce((sum, w) => sum + w, 0)
  return (x: Float64Array) => {
    const trial = spectra(normalized(x, n), ref.length, 512 * stride)
    let error = 0
    for (let t = 0; t < ref.length; t++) {
      let sum = 0
      for (let k = 0; k < 40; k++) {
        const delta = Math.max(trial[t]![k]!, floors[k]!) - Math.max(ref[t]![k]!, floors[k]!)
        sum += delta * delta
      }
      error += weights[t]! * Math.sqrt(sum / 40)
    }
    return error / total
  }
}

/** Relative modal power near each harmonic during the pluck's first quarter second. */
function partialLevels(x: Float64Array, midi: number) {
  const size = 16384
  const length = Math.min(Math.round(0.23 * SR), x.length - Math.round(0.02 * SR))
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  const window = hann(length)
  for (let i = 0; i < length; i++) re[i] = x[i + Math.round(0.02 * SR)]! * window[i]!
  fft(re, im)
  const f = mtof(midi)
  const power = Array.from({ length: 48 }, (_, h) => {
    const hz = (h + 1) * f
    if (hz > SR * 0.45) return 0
    const width = Math.min(0.4 * f, 5 + 0.015 * hz)
    let peak = 0
    for (
      let k = Math.max(1, Math.round(((hz - width) * size) / SR));
      k <= Math.round(((hz + width) * size) / SR);
      k++
    ) {
      peak = Math.max(peak, re[k]! ** 2 + im[k]! ** 2)
    }
    return peak
  })
  const total = power.reduce((sum, v) => sum + v, 0)
  return power.map((v) => 10 * Math.log10(v / total + 1e-8))
}

const styles = {
  cleanGuitar: 'clean',
  distortionGuitar: 'distorted',
  fingerBass: 'finger',
  slapBass: 'slap',
} satisfies Record<string, ElectricStyle>

function main() {
  const preset = process.argv[2] as keyof typeof styles
  const instrument = process.argv[3]
  if (!(preset in styles) || !instrument)
    throw new Error('usage: electric-guitars.ts <preset> <corpus>')
  const voice = GUITARS[preset]
  const defaults: Params = Object.fromEntries(
    Object.entries(voice.params).map(([k, s]) => [k, s.default]),
  )
  const notes = corpusIndex(instrument).map((note) => ({
    ...note,
    x: corpusAudio(instrument, note),
  }))
  const file = join(import.meta.dirname, '../../models', `electric-${preset}.json`)
  const modal = process.argv.includes('--harmonics')
  const envelope = process.argv.includes('--envelope')
  const refine = process.argv.includes('--refine') || modal || envelope
  const at = process.argv.indexOf('--notes')
  const only = at < 0 ? null : process.argv[at + 1]!.split(',').map(Number)
  const model: ElectricModel = refine
    ? JSON.parse(readFileSync(file, 'utf8'))
    : { defaults, notes: [] }
  if (envelope) {
    const rmsAt = (x: Float64Array, t: number) => {
      const from = Math.max(0, Math.round((t - 0.04) * SR))
      const end = Math.min(x.length, Math.round((t + 0.04) * SR))
      let power = 0
      for (let i = from; i < end; i++) power += x[i]! ** 2
      return Math.sqrt(power / (end - from))
    }
    for (const entry of model.notes) {
      if (only && !only.includes(entry.midi)) continue
      const refs = notes
        .filter((ref) => ref.midi === entry.midi)
        .map((ref) => ({ ...ref, objective: objective(ref.x, 1) }))
      const render = (ref: (typeof refs)[number], shape: number[]) => {
        const hold = Math.max(0.1, soundingSeconds(ref.x) - 0.1)
        return renderElectric(
          {
            f: mtof(entry.midi),
            midi: entry.midi,
            p: entry.params,
            hold,
            n: Math.ceil(Math.min(3, voice.seconds(defaults, hold)) * SR),
            sr: SR,
            vel: VELOCITY[ref.dynamic],
            rng: mulberry32(1),
          },
          styles[preset],
          entry.eq,
          entry.harmonics,
          shape,
        )
      }
      const exact = (shape: number[]) =>
        refs.reduce((sum, ref) => sum + ref.objective(render(ref, shape)), 0) / refs.length
      entry.envelope = entry.envelope?.length
        ? entry.envelope
        : ELECTRIC_ENVELOPE_TIMES.map(() => 0)
      let best = exact(entry.envelope)
      const before = best
      for (let pass = 0; pass < 4; pass++) {
        const current: number[] = entry.envelope
        const correction = ELECTRIC_ENVELOPE_TIMES.map(() => 0)
        for (const ref of refs) {
          const ours = render(ref, current)
          ELECTRIC_ENVELOPE_TIMES.forEach((time, i) => {
            correction[i] =
              correction[i]! +
              (20 *
                Math.log10(
                  Math.max(1e-9, rmsAt(ref.x, time)) / Math.max(1e-9, rmsAt(ours, time)),
                )) /
                refs.length
          })
        }
        const mean = correction.reduce((sum, v) => sum + v, 0) / correction.length
        const old = best
        for (const strength of [0.5, 1]) {
          const trial = current.map(
            (gain, i) =>
              Math.round(
                Math.max(-18, Math.min(18, gain + strength * (correction[i]! - mean))) * 10,
              ) / 10,
          )
          const score = exact(trial)
          if (score < best) {
            best = score
            entry.envelope = trial
          }
        }
        if (old - best < 0.01) break
      }
      console.log(
        `${preset} envelope MIDI ${entry.midi}: ${before.toFixed(2)} -> ${best.toFixed(2)} dB`,
      )
    }
    writeFileSync(file, JSON.stringify(model) + '\n')
    return
  }
  if (modal) {
    for (const entry of model.notes) {
      if (only && !only.includes(entry.midi)) continue
      const refs = notes
        .filter((ref) => ref.midi === entry.midi)
        .map((ref) => ({ ...ref, objective: objective(ref.x, 1) }))
      const initial = entry.harmonics?.length ? entry.harmonics : Array(48).fill(0)
      const render = (ref: (typeof refs)[number], harmonics: number[]) => {
        const hold = Math.max(0.1, soundingSeconds(ref.x) - 0.1)
        return renderElectric(
          {
            f: mtof(entry.midi),
            midi: entry.midi,
            p: entry.params,
            hold,
            n: Math.ceil(Math.min(3, voice.seconds(defaults, hold)) * SR),
            sr: SR,
            vel: VELOCITY[ref.dynamic],
            rng: mulberry32(1),
          },
          styles[preset],
          entry.eq,
          harmonics,
          entry.envelope ?? [],
        )
      }
      const exact = (harmonics: number[]) =>
        refs.reduce((sum, ref) => sum + ref.objective(render(ref, harmonics)), 0) / refs.length
      let best = exact(initial)
      const before = best
      entry.harmonics = initial
      // Re-estimate the residual after each accepted change; stop at 0.01 dB.
      for (let pass = 0; pass < 8; pass++) {
        const current = entry.harmonics
        const correction = Array(48).fill(0)
        for (const ref of refs) {
          const actual = partialLevels(ref.x, entry.midi)
          const ours = partialLevels(render(ref, current), entry.midi)
          for (let h = 0; h < correction.length; h++)
            correction[h] += Math.max(-18, Math.min(18, actual[h]! - ours[h]!)) / refs.length
        }
        const old = best
        for (const strength of [0.5, 1]) {
          const trial = current.map(
            (gain, h) =>
              Math.round(Math.max(-30, Math.min(30, gain + strength * correction[h]!)) * 10) / 10,
          )
          const score = exact(trial)
          if (score < best) {
            best = score
            entry.harmonics = trial
          }
        }
        if (old - best < 0.01) break
      }
      console.log(
        `${preset} partials MIDI ${entry.midi}: ${before.toFixed(2)} -> ${best.toFixed(2)} dB`,
      )
    }
    writeFileSync(file, JSON.stringify(model) + '\n')
    return
  }
  const pitches = [...new Set(notes.map((n) => n.midi))].sort((a, b) => a - b)
  for (const midi of pitches) {
    if (only && !only.includes(midi)) continue
    const refs = notes
      .filter((n) => n.midi === midi)
      .map((ref) => ({ ...ref, objective: objective(ref.x) }))
    let params: Params = {
      ...defaults,
      ...(styles[preset] === 'slap' ? { clearance: 0.22, impactSeconds: 0.018 } : {}),
      loopLoss: styles[preset] === 'finger' ? defaults.damping! : 0.48,
    }
    const previous = refine ? model.notes.find((note) => note.midi === midi)! : null
    if (previous) params = { ...previous.params }
    const eq = previous ? [...previous.eq] : ELECTRIC_BANDS.map(() => 0)
    const score = (exact = false) => {
      let sum = 0
      for (const ref of refs) {
        const hold = Math.max(0.1, soundingSeconds(ref.x) - 0.1)
        const n = Math.ceil(Math.min(3, voice.seconds(defaults, hold)) * SR)
        const x = renderElectric(
          {
            f: mtof(midi),
            midi,
            p: params,
            hold,
            n,
            sr: SR,
            vel: VELOCITY[ref.dynamic],
            rng: mulberry32(1),
          },
          styles[preset],
          eq,
          previous?.harmonics ?? [],
          previous?.envelope ?? [],
        )
        sum += exact ? distance(x, ref.x).envelope : ref.objective(x)
      }
      return sum / refs.length
    }
    let best = score()
    const before = score(true)
    const initial = { ...params }
    const initialEq = [...eq]
    const search = (key: string, values: number[]) => {
      let choice = params[key]!
      for (const value of values) {
        params[key] = value
        const error = score()
        if (error < best) {
          best = error
          choice = value
        }
      }
      params[key] = choice
    }
    // The string/pickup fit precedes the broad response, so EQ cannot conceal bad decay.
    {
      search('decay', refine ? [params.decay! * 0.8, params.decay! * 1.2] : [1, 2, 3.5, 5, 7, 8])
      search(
        'brightness',
        refine
          ? [Math.max(0, params.brightness! - 0.1), Math.min(1, params.brightness! + 0.1)]
          : [0.15, 0.35, 0.55, 0.75, 1],
      )
      search('pluckPosition', [0.06, 0.1, 0.17, 0.25, 0.35, 0.43])
      search('pickupPosition', [0.06, 0.1, 0.17, 0.25, 0.35, 0.43])
      search('loopLoss', [0.02, 0.1, 0.25, 0.4, 0.48, 0.7])
      if (styles[preset] === 'distorted') search('drive', [2, 4, 7, 10, 16])
      if (styles[preset] === 'slap') search('buzz', [0, 0.03, 0.08, 0.16, 0.3])
      search(
        'cutoff',
        styles[preset] === 'finger' ? [600, 1200, 2000, 3500] : [2500, 3500, 5000, 7000],
      )
      for (const step of refine ? [1.5, 0.75] : [6, 3, 1.5]) {
        for (let i = 0; i < eq.length; i++) {
          const old = eq[i]!
          let choice = old
          for (const gain of [old - step, old + step]) {
            if (Math.abs(gain) > 18) continue
            eq[i] = gain
            const error = score()
            if (error < best) {
              best = error
              choice = gain
            }
          }
          eq[i] = choice
        }
      }
    }
    let exact = score(true)
    if (exact > before) {
      params = initial
      eq.splice(0, eq.length, ...initialEq)
      exact = before
    }
    model.notes = [
      ...model.notes.filter((note) => note.midi !== midi),
      {
        midi,
        params,
        eq,
        harmonics: previous?.harmonics ?? [],
        envelope: previous?.envelope ?? [],
      },
    ].sort((a, b) => a.midi - b.midi)
    console.log(
      `${preset} MIDI ${midi}: ${before.toFixed(2)} -> ${exact.toFixed(2)} dB (full frames)`,
    )
    writeFileSync(file, JSON.stringify(model) + '\n')
  }
}

main()
