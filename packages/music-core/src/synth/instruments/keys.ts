// SPDX-License-Identifier: Apache-2.0
/** Measured keys and mallets (docs/spec/music-keys.md); models contain parameters only. */
import { measuredKey } from './keys-model'
import { biquad, type Voice } from './voice'
import type { ParamSpec } from '../../model'

const author = 'GPT 6.1 Sol xhigh'
const common = {
  brightness: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
  decay: { default: 1, min: 0.3, max: 2, step: 0.05, unit: '' },
  release: { default: 0.18, min: 0.02, max: 1, step: 0.01, unit: 's' },
  noise: { default: 0.04, min: 0, max: 0.15, step: 0.005, unit: '' },
  level: { default: 0.85, min: 0.1, max: 1, step: 0.01, unit: '' },
} satisfies Record<string, ParamSpec>
const attack = (value: number): ParamSpec => ({
  default: value,
  min: 0.001,
  max: 0.03,
  step: 0.001,
  unit: 's',
})

const harpsichord = measuredKey(
  'keys-harpsichord.bin',
  {
    group: 'keys',
    author,
    source: 'VCSL, Italian harpsichord stop 1 (Versilian Studios LLC, CC0)',
    range: [29, 89],
    params: {
      ...common,
      attack: attack(0.001),
      release: { default: 0.04, min: 0.01, max: 0.3, step: 0.01, unit: 's' },
      coupler: { default: 0, min: 0, max: 0.5, step: 0.01, unit: '' },
    },
  },
  { harmonic: true },
)

export const KEYS = {
  harpsichord: {
    ...harpsichord,
    render(v) {
      // The quill has little velocity-dependent timbre; one recorded 8-foot stop.
      const out = harpsichord.render({ ...v, vel: 0.6 })
      if (v.p.coupler! > 0) {
        const octave = harpsichord.render({ ...v, f: v.f * 2, midi: v.midi + 12, vel: 0.6 })
        for (let i = 0; i < out.length; i++) out[i] = out[i]! + octave[i]! * v.p.coupler!
      }
      if (v.p.brightness !== 0.5) biquad(out, 'peak', 2000, 0.6, v.sr, 12 * (v.p.brightness! - 0.5))
      return out
    },
  },
  celesta: measuredKey('keys-celesta.bin', {
    group: 'keys',
    author,
    source: 'stamperadam, Celeste Samples (CC0)',
    range: [60, 108],
    params: { ...common, attack: attack(0.003) },
  }),
  musicBox: measuredKey('keys-music-box.bin', {
    group: 'keys',
    author,
    source: 'Joseph Sardin, BigSoundBank music box (CC0)',
    range: [60, 108],
    params: { ...common, attack: attack(0.001) },
  }),
  vibraphone: measuredKey('keys-vibraphone.bin', {
    group: 'keys',
    author,
    source: 'University of Iowa MIS, vibraphone sustain',
    range: [48, 89],
    params: {
      ...common,
      attack: attack(0.003),
      tremolo: { default: 0, min: 0, max: 1, step: 0.01, unit: '' },
      tremoloRate: { default: 5.5, min: 0.5, max: 12, step: 0.1, unit: 'Hz' },
    },
  }),
  marimba: measuredKey('keys-marimba.bin', {
    group: 'keys',
    author,
    source: 'University of Iowa MIS, marimba yarn mallets',
    range: [36, 96],
    params: { ...common, attack: attack(0.003) },
  }),
  xylophone: measuredKey(
    'keys-xylophone.bin',
    {
      group: 'keys',
      author,
      source: 'University of Iowa MIS, xylophone hard rubber mallets',
      range: [65, 108],
      params: { ...common, attack: attack(0.001) },
    },
    { detailedNoise: true },
  ),
  glockenspiel: measuredKey('keys-glockenspiel.bin', {
    group: 'keys',
    author,
    source: 'University of Iowa MIS, bells plastic mallets (sounding pitch)',
    range: [72, 112],
    params: { ...common, attack: attack(0.001) },
  }),
} satisfies Record<string, Voice>
