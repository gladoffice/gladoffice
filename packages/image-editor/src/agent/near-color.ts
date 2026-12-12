// SPDX-License-Identifier: Apache-2.0
// The AI's selectColor without a point (docs/spec/image-editor.md, AI): a module of its own, so
// the first open's selection code does not carry it.
import type { Pixels } from '../pixels'
import { MAX_DISTANCE } from '../selection'

/** the opaque pixels within `tolerance` % of a colour, wherever they are (the agent's selectColor) */
export function nearColor(p: Pixels, rgb: readonly number[], tolerance: number): Uint8Array {
  const max = (tolerance / 100) * MAX_DISTANCE
  const mask = new Uint8Array(p.width * p.height)
  for (let q = 0; q < mask.length; q++) {
    const i = q * 4
    if (
      p.data[i + 3] &&
      Math.hypot(p.data[i]! - rgb[0]!, p.data[i + 1]! - rgb[1]!, p.data[i + 2]! - rgb[2]!) <= max
    )
      mask[q] = 255
  }
  return mask
}
