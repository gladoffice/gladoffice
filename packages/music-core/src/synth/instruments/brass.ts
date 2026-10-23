// SPDX-License-Identifier: Apache-2.0
/** Brass fitted to Iowa MIS; see docs/spec/music-brass.md and tools/analyze/brass.ts. */
import { modelOf } from '../spectral/models'
import { renderSpectral } from '../spectral/voice'
import { renderBrassSpectral } from './brass-spectral'
import type { SpectralModel } from '../spectral/format'
import type { Voice, VoiceInput } from './voice'

const AUTHOR = 'GPT 6.1 Sol xhigh'
const TRUMPET = 'brass-trumpet'
const TRUMPET_VIB = 'brass-trumpet-vib'
const HORN = 'brass-horn'
const TROMBONE = 'brass-section-trombone'

const seconds: Voice['seconds'] = (p, hold) => Math.min(hold, 8) + p.release! + 0.01

/** Move the fitted attack and release grids while preserving the measured sustain. */
function articulated(model: SpectralModel, input: VoiceInput, attack: number): SpectralModel {
  const { p } = input
  const ratio = p.attack! / attack
  return {
    ...model,
    grid: model.grid.map((ms) => (ms <= 100 ? ms * ratio : ms + 100 * (ratio - 1))),
    releaseGrid: model.releaseGrid.map((ms) => (ms * p.release!) / 0.25),
  }
}

function solo(model: string, input: VoiceInput, attack: number) {
  const v = { ...input, hold: Math.min(input.hold, 8) }
  const fitted = articulated(modelOf(model), v, attack)
  // Low horn's resolved partial deviations matter audibly; keep their measured frequencies.
  const out =
    model === HORN && input.midi < 54
      ? renderSpectral(
          {
            ...fitted,
            notes: fitted.notes.map((note) => ({
              ...note,
              vibratoCents: v.p.vibratoDepth!,
              vibratoHz: v.p.vibratoRate!,
            })),
          },
          v,
        )
      : renderBrassSpectral(fitted, v)
  for (let i = 0; i < out.length; i++) out[i] = out[i]! * 1.5
  return out
}

export const BRASS = {
  trumpet: {
    group: 'winds',
    author: AUTHOR,
    source: 'University of Iowa MIS, Bb trumpet (Aren Van Houzen), vibrato and non-vibrato',
    data: [`${TRUMPET}.bin`, `${TRUMPET_VIB}.bin`],
    range: [54, 86],
    params: {
      attack: { default: 0.06, min: 0.005, max: 0.3, step: 0.005, unit: 's' },
      release: { default: 0.25, min: 0.04, max: 1, step: 0.01, unit: 's' },
      brightness: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
      vibratoDepth: { default: 5, min: 0, max: 30, step: 1, unit: 'cents' },
      vibratoRate: { default: 4.8, min: 3, max: 8, step: 0.1, unit: 'Hz' },
    },
    seconds,
    render: (input) => solo(input.p.vibratoDepth! > 0 ? TRUMPET_VIB : TRUMPET, input, 0.06),
  },
  brassSection: {
    group: 'winds',
    author: AUTHOR,
    source:
      'University of Iowa MIS, Bb trumpet and tenor trombone; independent synthesized players',
    data: [`${TRUMPET_VIB}.bin`, `${TROMBONE}.bin`],
    range: [40, 84],
    params: {
      attack: { default: 0.08, min: 0.02, max: 0.6, step: 0.01, unit: 's' },
      release: { default: 0.25, min: 0.04, max: 1, step: 0.01, unit: 's' },
      brightness: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
      spread: { default: 0.018, min: 0, max: 0.08, step: 0.001, unit: 's' },
      detune: { default: 5, min: 0, max: 18, step: 1, unit: 'cents' },
      voices: { default: 3, min: 3, max: 4, step: 1, unit: '' },
      vibratoDepth: { default: 3, min: 0, max: 25, step: 1, unit: 'cents' },
      vibratoRate: { default: 5, min: 3, max: 8, step: 0.1, unit: 'Hz' },
    },
    seconds,
    render(input) {
      const { f, midi, n, p, sr, hold } = input
      const out = new Float64Array(n)
      const count = Math.round(p.voices!)
      const gain = 1.2 / Math.sqrt(count)
      for (let player = 0; player < count; player++) {
        const position = player / (count - 1)
        const start = Math.round(position * p.spread! * sr)
        const cents = (2 * position - 1) * p.detune!
        // Use each instrument in its recorded register, mixing players in the overlap.
        const name = midi < 52 ? TROMBONE : midi > 70 || player % 2 === 0 ? TRUMPET_VIB : TROMBONE
        const v = {
          ...input,
          f: f * 2 ** (cents / 1200),
          n: Math.max(1, n - start),
          hold: Math.max(0, Math.min(hold, 8) - start / sr),
          p: { ...p, vibratoRate: p.vibratoRate! * (0.96 + 0.08 * position) },
        }
        const model = articulated(modelOf(name), v, 0.08)
        // Independent noise powers add; one noise render supplies their combined power.
        const x = renderBrassSpectral(model, v, player === 0 ? Math.sqrt(count) : 0)
        for (let i = 0; i < x.length && i + start < n; i++)
          out[i + start] = out[i + start]! + gain * x[i]!
      }
      return out
    },
  },
  frenchHorn: {
    group: 'winds',
    author: AUTHOR,
    source: 'University of Iowa MIS, French horn (Jessica Wiskus)',
    data: [`${HORN}.bin`],
    range: [34, 77],
    params: {
      attack: { default: 0.08, min: 0.02, max: 0.5, step: 0.01, unit: 's' },
      release: { default: 0.25, min: 0.04, max: 1, step: 0.01, unit: 's' },
      brightness: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
      vibratoDepth: { default: 3, min: 0, max: 25, step: 1, unit: 'cents' },
      vibratoRate: { default: 4.8, min: 3, max: 7, step: 0.1, unit: 'Hz' },
    },
    seconds,
    render: (input) => solo(HORN, input, 0.08),
  },
} satisfies Record<string, Voice>
