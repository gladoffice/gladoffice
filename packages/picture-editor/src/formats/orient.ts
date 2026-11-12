// SPDX-License-Identifier: Apache-2.0
// A picture turned and mirrored as an EXIF orientation (1–8) says, so it shows upright: a
// camera RAW's preview carries the camera's orientation (docs/spec/picture-editor.md, Full
// picture editor → Formats).
import { blank, type Pixels } from '../pixels'

/** `p` as orientation `o` shows it (1 or an unknown value: unchanged) */
export function orient(p: Pixels, o: number): Pixels {
  if (!(o >= 2 && o <= 8)) return p
  const { width: w, height: h } = p
  const swap = o >= 5
  const out = blank(swap ? h : w, swap ? w : h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      // where the stored pixel (x, y) lands
      const [nx, ny] =
        o === 2 ? [w - 1 - x, y]
        : o === 3 ? [w - 1 - x, h - 1 - y]
        : o === 4 ? [x, h - 1 - y]
        : o === 5 ? [y, x]
        : o === 6 ? [h - 1 - y, x]
        : o === 7 ? [h - 1 - y, w - 1 - x]
        : [y, w - 1 - x]
      out.data.set(p.data.subarray((y * w + x) * 4, (y * w + x) * 4 + 4), (ny * out.width + nx) * 4)
    }
  return out
}
