// SPDX-License-Identifier: Apache-2.0
/** Brass (docs/spec/music.md, Instrument families). */
import { biquad, highpass1, release, type Voice, type VoiceInput } from './voice'

/** A lip buzz: pressure opens a band-limited harmonic series as the attack builds. */
function addBuzz(
  out: Float64Array,
  input: VoiceInput,
  frequency: number,
  onset: number,
  gain: number,
  bend: number,
  vibratoDepth: number,
  vibratoRate: number,
) {
  const { sr, p, vel, hold } = input
  const start = Math.round(onset * sr)
  const r = p.brightness! * vel
  // A finite geometric sine series leaves room for modulation below Nyquist.
  const top = frequency * 2 ** (vibratoDepth / 1200)
  const count = Math.floor((sr * 0.45) / top)
  // Small, local tables avoid evaluating the lip spectrum for every output sample.
  const size = 1024
  const mellow = new Float64Array(size + 1)
  const buzz = new Float64Array(size + 1)
  const tail = r ** count
  for (let j = 0; j < size; j++) {
    const phase = (2 * Math.PI * j) / size
    const sine = Math.sin(phase)
    mellow[j] = sine
    buzz[j] =
      ((1 - r * r) *
        (sine - tail * (Math.sin((count + 1) * phase) - r * Math.sin(count * phase)))) /
      (1 - 2 * r * Math.cos(phase) + r * r)
  }
  const step = (size * frequency) / sr
  const vibratoStep = (2 * Math.PI * vibratoRate) / sr
  const vc = Math.cos(vibratoStep)
  const vs = Math.sin(vibratoStep)
  let vibratoSine = 0
  let vibratoCosine = 1
  let phase = 0
  const held = Math.min(hold, 8) * sr
  const attackSamples = p.attack! * sr
  const releaseSamples = p.release! * sr
  const scoopSamples = Math.min(0.05, p.attack!) * sr
  const centsToLog = Math.LN2 / 1200

  for (let i = start; i < out.length; i++) {
    const elapsed = i - start
    const ramp = elapsed < attackSamples ? elapsed / attackSamples : 1
    const attack = ramp * ramp * (3 - 2 * ramp)
    const down = i <= held ? 1 : i < held + releaseSamples ? 1 - (i - held) / releaseSamples : 0
    const pressure = attack * down
    const index = phase | 0
    const fraction = phase - index
    const soft = mellow[index]! + fraction * (mellow[index + 1]! - mellow[index]!)
    const bright = buzz[index]! + fraction * (buzz[index + 1]! - buzz[index]!)
    out[i] = out[i]! + gain * attack * (soft + pressure * (bright - soft))

    const scoop = elapsed < scoopSamples ? 1 - elapsed / scoopSamples : 0
    const cents = vibratoDepth * attack * vibratoSine - bend * scoop * scoop
    // The cubic exponential is within 0.001 cent over the available pitch controls.
    const log = cents * centsToLog
    phase += step * (1 + log * (1 + log * (0.5 + log / 6)))
    if (phase >= size) phase -= size
    const nextCosine = vibratoCosine * vc - vibratoSine * vs
    vibratoSine = vibratoSine * vc + vibratoCosine * vs
    vibratoCosine = nextCosine
  }
}

const seconds: Voice['seconds'] = (p, hold) => Math.min(hold, 8) + p.release!

function finish(out: Float64Array, input: VoiceInput, cutoff: number) {
  highpass1(out, cutoff, input.sr)
  release(out, input.sr, Math.min(input.hold, 8), input.p.release!)
  out[out.length - 1] = 0
  return out
}

export const BRASS = {
  trumpet: {
    group: 'winds',
    author: 'GPT 6 Astra xhigh',
    range: [54, 86],
    params: {
      attack: { default: 0.09, min: 0.005, max: 0.3, step: 0.005, unit: 's' },
      release: { default: 0.16, min: 0.02, max: 1, step: 0.01, unit: 's' },
      brightness: { default: 0.86, min: 0.1, max: 0.94, step: 0.01, unit: '' },
      bend: { default: 28, min: 0, max: 80, step: 1, unit: 'cents' },
      vibratoDepth: { default: 9, min: 0, max: 30, step: 1, unit: 'cents' },
      vibratoRate: { default: 5.3, min: 3, max: 8, step: 0.1, unit: 'Hz' },
      cutoff: { default: 180, min: 40, max: 400, step: 10, unit: 'Hz' },
    },
    seconds,
    render(input) {
      const { f, n, p } = input
      const out = new Float64Array(n)
      addBuzz(out, input, f, 0, 0.6, p.bend!, p.vibratoDepth!, p.vibratoRate!)
      // The forward bell radiates high harmonics more readily than the fundamental.
      return finish(out, input, p.cutoff!)
    },
  },
  brassSection: {
    group: 'winds',
    author: 'GPT 6 Astra xhigh',
    range: [40, 84],
    params: {
      attack: { default: 0.16, min: 0.03, max: 0.6, step: 0.01, unit: 's' },
      release: { default: 0.25, min: 0.03, max: 1, step: 0.01, unit: 's' },
      brightness: { default: 0.8, min: 0.1, max: 0.94, step: 0.01, unit: '' },
      spread: { default: 0.018, min: 0, max: 0.08, step: 0.001, unit: 's' },
      detune: { default: 5, min: 0, max: 18, step: 1, unit: 'cents' },
      voices: { default: 3, min: 3, max: 4, step: 1, unit: '' },
      cutoff: { default: 100, min: 30, max: 300, step: 10, unit: 'Hz' },
    },
    seconds,
    render(input) {
      const { f, n, p } = input
      const out = new Float64Array(n)
      const players = Math.round(p.voices!)
      // Slightly detuned players begin separately, producing a broad unison section.
      for (let player = 0; player < players; player++) {
        const position = player / (players - 1)
        const frequency = f * 2 ** (((2 * position - 1) * p.detune!) / 1200)
        addBuzz(out, input, frequency, position * p.spread!, 0.75 / players, 0, 0, 0)
      }
      return finish(out, input, p.cutoff!)
    },
  },
  frenchHorn: {
    group: 'winds',
    author: 'GPT 6 Astra xhigh',
    range: [34, 77],
    params: {
      attack: { default: 0.14, min: 0.02, max: 0.5, step: 0.01, unit: 's' },
      release: { default: 0.23, min: 0.03, max: 1, step: 0.01, unit: 's' },
      brightness: { default: 0.65, min: 0.1, max: 0.85, step: 0.01, unit: '' },
      cutoff: { default: 1900, min: 1200, max: 3000, step: 50, unit: 'Hz' },
      vibratoDepth: { default: 6, min: 0, max: 25, step: 1, unit: 'cents' },
      vibratoRate: { default: 4.8, min: 3, max: 7, step: 0.1, unit: 'Hz' },
    },
    seconds,
    render(input) {
      const { f, n, p, sr } = input
      const out = new Float64Array(n)
      addBuzz(out, input, f, 0, 0.5, 0, p.vibratoDepth!, p.vibratoRate!)
      // A backward-facing bell removes the bright upper harmonics of the lip buzz.
      biquad(out, 'lowpass', p.cutoff!, Math.SQRT1_2, sr)
      return finish(out, input, 20)
    },
  },
} satisfies Record<string, Voice>
