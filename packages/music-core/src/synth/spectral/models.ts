// SPDX-License-Identifier: Apache-2.0
/**
 * Decoded spectral models (docs/spec/music.md, Realism): `models/<name>.bin`, loaded as a
 * data file (../data.ts) and decoded once per loaded copy.
 */
import { dataOf } from '../data'
import { decodeModel, type SpectralModel } from './format'

const decoded = new WeakMap<Uint8Array, SpectralModel>()

/** The held models `holdSustain` repairs; the winds' released sounds still have the fault. */
const BOWED = new Set(['violin', 'viola', 'cello', 'doubleBass', 'erhu'])

/** dB: a sustain point this far under the point before it lies in the recording's release */
const RELEASED_DB = 6

/**
 * A held note's file stores silence after its sustain point, and recordings of different
 * lengths have different ones. A pitch between two recordings blends both at one point, so
 * the shorter recording would add its silence and pull the note down by up to 48 dB.
 */
function holdSustain(model: SpectralModel) {
  for (const note of model.notes) {
    if (note.sustain < 0) continue
    const level = (j: number) =>
      10 * Math.log10(note.partials.reduce((sum, { env }) => sum + 10 ** (env[j]! / 10), 0))
    while (note.sustain > 0 && level(note.sustain) < level(note.sustain - 1) - RELEASED_DB)
      note.sustain--
    for (const env of [...note.partials.map((partial) => partial.env), ...note.noise])
      env.fill(env[note.sustain]!, note.sustain + 1)
  }
  return model
}

/** The model `name` (file `<name>.bin`); throws if the file is not loaded. */
export function modelOf(name: string): SpectralModel {
  const bytes = dataOf(`${name}.bin`)
  let model = decoded.get(bytes)
  if (!model) {
    model = decodeModel(bytes)
    if (BOWED.has(name)) holdSustain(model)
    decoded.set(bytes, model)
  }
  return model
}
