// SPDX-License-Identifier: Apache-2.0
// Export frames… (docs/spec/picture-editor.md, Full picture editor → Formats): every pixel
// layer, bottom first, as frame-001.png … in one ZIP (fflate, loaded with this module).
import { zipSync } from 'fflate'
import type { LayerData } from '../codec'
import type { Pixels } from '../pixels'

/** the ZIP of the layers' PNGs; `png` encodes one picture */
export async function framesZip(
  layers: readonly Pick<LayerData, 'kind' | 'pixels'>[],
  png: (p: Pixels) => Promise<Uint8Array>,
): Promise<Uint8Array> {
  const files: Record<string, Uint8Array> = {}
  let n = 0
  for (const layer of layers)
    if (!layer.kind) files[`frame-${String(++n).padStart(3, '0')}.png`] = await png(layer.pixels)
  // PNG is compressed already
  return zipSync(files, { level: 0 })
}
