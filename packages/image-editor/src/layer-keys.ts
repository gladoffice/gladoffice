// SPDX-License-Identifier: Apache-2.0
// A layer's stable id in a .gladimage (docs/spec/gladimage.md, Layer ids): kept on the layer
// from open to save, so a git diff shows the same layer under the same id.
import { freshId, ID } from '@gladoffice/gladformat/ids'
import type { Layer } from './pixels'

/**
 * Each layer's id, bottom first: its own when it has one no layer below already took (a
 * duplicated layer copies its source's), else a new one derived from its place and name, so
 * the same picture saved twice gets the same ids.
 */
export function layerKeys(layers: readonly Pick<Layer, 'key' | 'name'>[]): string[] {
  const used = new Set<string>()
  const keys = layers.map((l) =>
    l.key && ID.test(l.key) && !used.has(l.key) && used.add(l.key) ? l.key : undefined,
  )
  return keys.map((key, i) => key ?? freshId(used, `${i}:${layers[i]!.name}`))
}

/** gives every layer of the picture its id (a save keeps them on the document) */
export function keyLayers(layers: Layer[]): void {
  layerKeys(layers).forEach((key, i) => (layers[i]!.key = key))
}
