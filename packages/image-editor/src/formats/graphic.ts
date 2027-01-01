// SPDX-License-Identifier: Apache-2.0
// What tells a graphic from a photo for an AVIF save (docs/spec/native-compute.md, Graphics go to
// the web encoder): its encoder (avif-native.ts, on the page) and its chroma (avif-encode.ts, in
// the format worker).
import type { Pixels } from '../pixels'

const SMOOTH_SHARE = 0.7

/** Most pixels are like their left neighbour: a graphic, a screenshot or a photo on a plain ground. */
export function isGraphic({ width, height, data }: Pixels): boolean {
  const rows = Math.ceil(height / 256)
  let smooth = 0
  let compared = 0
  for (let y = 0; y < height; y += rows) {
    const end = (y + 1) * width * 4
    for (let i = y * width * 4 + 4; i < end; i += 4) {
      compared++
      if (
        (data[i + 3] === 0 && data[i - 1] === 0) ||
        (Math.abs(data[i]! - data[i - 4]!) <= 1 &&
          Math.abs(data[i + 1]! - data[i - 3]!) <= 1 &&
          Math.abs(data[i + 2]! - data[i - 2]!) <= 1)
      )
        smooth++
    }
  }
  return smooth > compared * SMOOTH_SHARE
}
