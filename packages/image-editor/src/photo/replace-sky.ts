// SPDX-License-Identifier: Apache-2.0
// Replace Sky's pixels (docs/spec/image-editor.md, Smooth Skin and Replace Sky): the new sky
// fitted to the old one's place under a mask that thins towards the horizon, and the tone its
// light gives the land. Pure: no DOM, so the command line runs it too.
import { blank, sample, type Pixels } from '../pixels'
import { drawSky, type SkyId } from './skies'

/** a drawn sky's long side: it is soft, so a larger picture gets it scaled up */
const DRAW_SIDE = 1600
/** how much of the old sky shows through at the horizon, where haze lies before any sky */
const HAZE = 0.3
/** how far the land's mean colour follows the sky's */
const TONE = 0.22

/** the last row with sky on more than a fiftieth of it, counted from 1 */
function lastRow(mask: Uint8Array, width: number, height: number): number {
  for (let end = height; end > 1; end--) {
    let count = 0
    for (let q = (end - 1) * width; q < end * width; q++) if (mask[q]! > 127) count++
    if (count > width / 50) return end
  }
  return 1
}

/** a place kept on the pixels: past the last one `sample` fades to clear */
const inside = (v: number, side: number) => Math.min(side - 1, Math.max(0, v))

/** `sky` (one of ours or a picture) in the place of `src`'s own under `mask`, its alpha the mask */
export function newSky(src: Pixels, mask: Uint8Array, sky: SkyId | Pixels): Pixels {
  const { width, height } = src
  const end = lastRow(mask, width, height)
  const small = Math.min(1, DRAW_SIDE / Math.max(width, end))
  const from =
    typeof sky === 'string' ? drawSky(sky, Math.ceil(width * small), Math.ceil(end * small)) : sky
  // it covers the old sky's box, the middle of what is too wide or high
  const k = Math.max(width / from.width, end / from.height)
  const ox = (from.width - width / k) / 2 - 0.5
  const oy = (from.height - end / k) / 2 - 0.5
  const out = blank(width, height)
  for (let y = 0; y < height; y++) {
    const near = Math.min(1, Math.max(0, (y / end - 0.6) / 0.4))
    const thin = 1 - HAZE * near * near
    const sy = inside((Math.min(y, end - 1) + 0.5) / k + oy, from.height)
    for (let x = 0; x < width; x++) {
      const m = mask[y * width + x]!
      if (!m) continue
      const i = (y * width + x) * 4
      const px = sample(from, inside((x + 0.5) / k + ox, from.width), sy)
      out.data.set(px, i)
      out.data[i + 3] = (m * thin * px[3]!) / 255
    }
  }
  return out
}

/** the Levels gamma for red, green and blue that moves the land some way as `sky` changed `src`'s sky */
export function landTone(src: Pixels, sky: Pixels): [number, number, number] {
  const old = [0, 0, 0]
  const now = [0, 0, 0]
  // every fifth pixel is plenty for a mean
  for (let i = 0; i < src.data.length; i += 20) {
    const a = sky.data[i + 3]!
    if (!a) continue
    for (let c = 0; c < 3; c++) {
      old[c]! += src.data[i + c]! * a
      now[c]! += sky.data[i + c]! * a
    }
  }
  return old.map((v, c) => {
    const by = Math.min(1.5, Math.max(0.5, (now[c]! + 1) / (v + 1))) ** TONE
    return Math.round((Math.log(0.5) / Math.log(0.5 * by)) * 100) / 100
  }) as [number, number, number]
}
