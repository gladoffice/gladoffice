// SPDX-License-Identifier: Apache-2.0
/** Reed winds from analysed recordings; see docs/spec/music-winds.md. */
import { biquad, type Voice } from './voice'
import { spectralVoice, type SpectralVoiceOptions } from '../spectral/voice'
import { modelOf } from '../spectral/models'
import { renderWind } from './winds-render'

/** A fitted reed, with an optional separately analysed straight-tone articulation. */
function reedVoice(model: string, options: SpectralVoiceOptions, straight?: string): Voice {
  const voice = spectralVoice(model, options)
  return {
    ...voice,
    data: straight ? [`${model}.bin`, `${straight}.bin`] : voice.data,
    render(v) {
      return renderWind(modelOf(straight && v.p.vibrato === 0 ? straight : model), v)
    },
  }
}

const harmonica = reedVoice('winds-harmonica', {
  group: 'winds',
  author: 'GPT 6 Astra xhigh',
  source: 'VCSL CC0, Hohner Special 20 C harmonica (Versilian Studios LLC)',
  range: [60, 96],
  params: {
    brightness: { default: 0.5, min: 0, max: 1, step: 0.01 },
    release: { default: 0.2, min: 0.03, max: 0.8, step: 0.01, unit: 's' },
    tone: { default: 1, min: 0, max: 1, step: 0.01 },
    vibrato: { default: 0, min: 0, max: 2, step: 0.05 },
  },
})

export const WINDS = {
  clarinet: reedVoice('winds-clarinet', {
    group: 'winds',
    author: 'GPT 6 Astra xhigh',
    source: 'University of Iowa MIS, Bb clarinet (Christine Bellomy)',
    // down to C♯3, the A clarinet's lowest sounding note (classical imports, 2026-12-11)
    range: [49, 94],
    params: {
      brightness: { default: 0.5, min: 0, max: 1, step: 0.01 },
      release: { default: 0.2, min: 0.03, max: 0.8, step: 0.01, unit: 's' },
      vibrato: { default: 0, min: 0, max: 2, step: 0.05 },
    },
  }),
  saxophone: reedVoice(
    'winds-saxophone',
    {
      group: 'winds',
      author: 'GPT 6 Astra xhigh',
      source: 'University of Iowa MIS, alto saxophone with and without vibrato (Michael Giles)',
      range: [44, 81],
      params: {
        brightness: { default: 0.5, min: 0, max: 1, step: 0.01 },
        release: { default: 0.2, min: 0.03, max: 0.8, step: 0.01, unit: 's' },
        vibrato: { default: 1, min: 0, max: 2, step: 0.05 },
      },
    },
    'winds-saxophone-novib',
  ),
  harmonica: {
    ...harmonica,
    render(v) {
      const out = harmonica.render(v)
      // Open hands retain the measured spectrum; cupping lowers the acoustic cutoff.
      if (v.p.tone! < 1) {
        const cutoff = Math.max(v.f * 1.2, 700 + 13_000 * v.p.tone! ** 2)
        biquad(out, 'lowpass', cutoff, Math.SQRT1_2, v.sr)
      }
      return out
    },
  },
} satisfies Record<string, Voice>
