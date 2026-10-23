// SPDX-License-Identifier: Apache-2.0
/**
 * Decoded spectral models (docs/spec/music.md, Realism): `models/<name>.bin`, loaded as a
 * data file (../data.ts) and decoded once per loaded copy.
 */
import { dataOf } from '../data'
import { decodeModel, type SpectralModel } from './format'

const decoded = new WeakMap<Uint8Array, SpectralModel>()

/** The model `name` (file `<name>.bin`); throws if the file is not loaded. */
export function modelOf(name: string): SpectralModel {
  const bytes = dataOf(`${name}.bin`)
  let model = decoded.get(bytes)
  if (!model) decoded.set(bytes, (model = decodeModel(bytes)))
  return model
}
