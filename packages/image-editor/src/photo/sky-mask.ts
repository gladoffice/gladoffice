// SPDX-License-Identifier: Apache-2.0
// The sky of a picture as an exact mask (docs/spec/image-editor.md, Smooth Skin and Replace
// Sky): Living Photo's Detect finds it roughly, then each pixel near its edge is sky by how
// close its colour is to the sky's own there. A feathered edge would keep a rim of the old
// sky round everything, which a sky of another colour shows as a glow.
import { boxBlur, components, detect, luminance, smooth } from '@gladoffice/living-photo/analyse'
import { fitInto } from '../fit-into'
import { scaleMask } from '../mask-scale'
import type { Pixels } from '../pixels'

/** the long side the sky is looked for at */
const FIND_SIDE = 800
/** how far from the rough edge the colour decides, in pixels of that copy */
const BAND = 9
/** how often the edge is found again from the last one: sky between leaves is reached step by step */
const ROUNDS = 8

/**
 * Detect's sky put right by its parts: a dark smooth place at the top (a tree's shade) that it
 * took for sky goes, and a cloud it left out because it touches the picture's side comes in,
 * when it is as light as the sky and does not touch the ground
 */
function tidy(sky: Uint8Array, luma: Float32Array, w: number, h: number): void {
  /** the connected parts of what is `on`, with their mean lightness */
  const parts = (on: Uint8Array) => {
    const { label, sizes } = components(on, w, h)
    const light = sizes.map(() => 0)
    for (let q = 0; q < on.length; q++) if (on[q]) light[label[q]!]! += luma[q]! / sizes[label[q]!]!
    return { label, sizes, light }
  }
  const own = parts(sky)
  const large = Math.max(...own.sizes) / 5
  const lightest = Math.max(...own.light.filter((_, l) => own.sizes[l]! >= large))
  for (let q = 0; q < sky.length; q++)
    if (sky[q] && own.light[own.label[q]!]! < lightest - 0.25) sky[q] = 0
  const rest = parts(sky.map((v) => 1 - v))
  const ground = new Set(rest.label.subarray((h - 1) * w))
  for (let q = 0; q < sky.length; q++) {
    const l = rest.label[q]!
    if (!sky[q] && !ground.has(l) && rest.light[l]! >= lightest - 0.03) sky[q] = 1
  }
}

/** whether the place's mean colour can be a sky's: no lawn (green) and no soil or dark room (dark and not blue) */
function skyColoured({ data }: Pixels, sky: Uint8Array): boolean {
  let [r, g, b] = [0, 0, 0]
  for (let q = 0; q < sky.length; q++)
    if (sky[q]) {
      r += data[q * 4]!
      g += data[q * 4 + 1]!
      b += data[q * 4 + 2]!
    }
  const n = sky.reduce((sum, v) => sum + v, 0)
  const light = (0.299 * r + 0.587 * g + 0.114 * b) / n
  return n > 0 && g < 1.06 * Math.max(r, b) && (light > 110 || b > 1.05 * r)
}

/** the mask (0–255) of `rough` (0 or 1 a pixel of `small`) at the size of `to`, its edge by colour */
function keyed(small: Pixels, rough: Uint8Array, to: Pixels): Uint8Array {
  const { width: w, height: h } = small
  const { width, height, data } = to
  // 1 well inside the sky, 0 well outside it
  const inside = boxBlur(rough, w, h, BAND)
  /** the mean colour (to `power`) round each pixel of those `sure` takes, −1 where there are none */
  const local = (radius: number, sure: (v: number) => boolean, power = 1) => {
    const on = inside.map((v) => (sure(v) ? 1 : 0))
    const count = boxBlur(on, w, h, radius)
    return [0, 1, 2].map((c) => {
      const sum = boxBlur(
        on.map((v, q) => v * small.data[q * 4 + c]! ** power),
        w,
        h,
        radius,
      )
      return sum.map((v, q) => (count[q]! > 1e-5 ? v / count[q]! : -1))
    })
  }
  // the sky changes slowly, so its colour is known far into a tree's gaps
  const sky = local(BAND * 6, (v) => v > 0.999)
  const squares = local(BAND * 6, (v) => v > 0.999, 2)
  const land = local(BAND * 2, (v) => v < 0.001)
  const soft = boxBlur(rough, w, h, 1).map((v) => v * 255)
  const mask = scaleMask(soft, w, h, width, height)
  for (let y = 0; y < height; y++) {
    const row = Math.floor((y * h) / height) * w
    for (let x = 0; x < width; x++) {
      const s = row + Math.floor((x * w) / width)
      if (inside[s]! < 0.001 || inside[s]! > 0.999 || sky[0]![s]! < 0 || land[0]![s]! < 0) continue
      const q = y * width + x
      let own = 0
      let apart = 0
      let spread = 0
      for (let c = 0; c < 3; c++) {
        own += (data[q * 4 + c]! - sky[c]![s]!) ** 2
        apart += (land[c]![s]! - sky[c]![s]!) ** 2
        spread += Math.max(0, squares[c]![s]! - sky[c]![s]! ** 2)
      }
      const far = Math.sqrt(apart)
      const key = 255 * (1 - smooth(0.18 * far, 0.62 * far, Math.sqrt(own)))
      // where land and sky have one colour (a white wall on a white sky), or no more apart than the
      // sky's own clouds are (snow under them), the rough edge stays; 3 times the spread would also
      // keep it round the dark leaves of a tree under such clouds
      const clouds = 2 * Math.sqrt(spread)
      mask[q]! += (key - mask[q]!) * smooth(18 + clouds, 40 + clouds, far)
    }
  }
  return mask
}

/** `picture` with the colour below it in each transparent pixel, so space above the sky is no land */
function filledDown({ width, height, data }: Pixels): Pixels {
  const out = new Uint32Array(data.slice().buffer)
  for (let q = out.length - width - 1; q >= 0; q--) if (!data[q * 4 + 3]) out[q] = out[q + width]!
  return { width, height, data: new Uint8ClampedArray(out.buffer) }
}

/** the sky of `picture`, 0–255 a pixel; null when none is found */
export function skyMask(picture: Pixels): Uint8Array | null {
  const src = filledDown(picture)
  const { width, height } = src
  const k = Math.min(1, FIND_SIDE / Math.max(width, height))
  const w = Math.max(1, Math.round(width * k))
  const h = Math.max(1, Math.round(height * k))
  const small = k < 1 ? fitInto(src, w, h) : src
  const binary = (m: ArrayLike<number>) => Uint8Array.from(m, (v) => (v > 127 ? 1 : 0))
  let rough = binary(detect(small.data, w, h).masks.sky)
  if (!rough.includes(1)) return null
  tidy(rough, luminance(small.data, w, h), w, h)
  if (!skyColoured(small, rough)) return null
  for (let n = 1; n < ROUNDS; n++) rough = binary(keyed(small, rough, small))
  return keyed(small, rough, src).map((v, q) => (picture.data[q * 4 + 3] ? v : 0))
}
