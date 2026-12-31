// SPDX-License-Identifier: Apache-2.0
// What the photo pages need to know of a photo (docs/spec/photo-film.md, The pages): its shape,
// its colours and where in it there is something to see. Pure: the app and the CLI give the pixels.
import { readLogo, type Logo, type LogoPixels } from '../restyle/brand'
import { formatColor } from '../utils/color'
import { hexToOklch } from '../utils/ramp'

export interface PhotoRead extends Pick<Logo, 'aspect' | 'inks'> {
  /** how much there is to see in each of the even columns and rows, left to right, top down */
  columns: number[]
  rows: number[]
}

const GRID = 32
/** pixels read across a cell */
const ACROSS = 8
/**
 * What skin adds, against the OKLab distance a subject has from its photo's mean. While it is
 * less than `RARE` of the photo it is a face or hands, which outrank the busiest floor; more
 * of it is as well wood or sand.
 */
const SKIN = 0.1
const FACE = 2
const RARE = 0.25

export function readPhoto(pixels: LogoPixels): PhotoRead {
  const { w, h, data } = pixels
  const sums = Array.from({ length: GRID * GRID }, () => [0, 0, 0, 0, 0, 0] as number[])
  const stepX = Math.max(1, Math.floor(w / (GRID * ACROSS)))
  const stepY = Math.max(1, Math.floor(h / (GRID * ACROSS)))
  for (let y = 0; y < h; y += stepY)
    for (let x = 0; x < w; x += stepX) {
      const i = (y * w + x) * 4
      if (data[i + 3]! < 128) continue
      const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!]
      const light = (0.3 * r + 0.59 * g + 0.11 * b) / 255
      const sum = sums[Math.floor((y * GRID) / h) * GRID + Math.floor((x * GRID) / w)]!
      ;[1, r, g, b, light, light * light].forEach((v, k) => (sum[k]! += v))
    }
  const cells = sums.map(([n, r, g, b, light, squares]) => {
    if (!n) return null
    const [l, c, hue] = hexToOklch(formatColor({ r: r! / n, g: g! / n, b: b! / n, a: 1 }))
    const turn = (hue * Math.PI) / 180
    return {
      lab: [l, c * Math.cos(turn), c * Math.sin(turn)],
      detail: Math.sqrt(Math.max(0, squares! / n - (light! / n) ** 2)),
      // skin of every shade has nearly one hue
      skin: hue > 25 && hue < 75 && c > 0.035 && c < 0.15 && l > 0.25 && l < 0.92,
    }
  })
  const seen = cells.filter((c) => c !== null)
  const mean = [0, 1, 2].map((k) => seen.reduce((s, c) => s + c.lab[k]!, 0) / (seen.length || 1))
  const rare = seen.filter((c) => c.skin).length < RARE * seen.length
  const worth = cells.map((c) =>
    c ? Math.hypot(...c.lab.map((v, k) => v - mean[k]!)) + c.detail + (c.skin ? SKIN : 0) : 0,
  )
  // what is no more than usual in this photo is its surroundings
  const usual = worth.reduce((s, v) => s + v, 0) / worth.length
  const columns = new Array<number>(GRID).fill(0)
  const rows = new Array<number>(GRID).fill(0)
  worth.forEach((v, i) => {
    const more = Math.max(0, v - usual) + (rare && cells[i]?.skin ? FACE : 0)
    columns[i % GRID]! += more
    rows[Math.floor(i / GRID)]! += more
  })
  const { aspect, inks } = readLogo(pixels)
  return { aspect, inks, columns, rows }
}

/**
 * The middle (0–1) of the part of `profile`, `share` of it long, that holds the most to see,
 * the best of it near the part's own middle; `rest` when nothing stands out. `lean` is how much
 * less a part counts for each photo length it is away from `rest`.
 */
export function sight(profile: readonly number[], share: number, rest = 0.5, lean = 0.1): number {
  const span = share * profile.length
  const total = profile.reduce((s, v) => s + v, 0) || 1
  let best = { at: rest, worth: -1 }
  for (let i = 0; i <= GRID; i++) {
    const middle = span / 2 + ((profile.length - span) * i) / GRID
    let held = 0.01
    profile.forEach((v, k) => {
      const off = Math.abs(k + 0.5 - middle) / (span / 2)
      // a cell the part's edge cuts is not held
      if (off <= 1 - 1 / span) held += (v / total) * (1 - 0.4 * off)
    })
    const at = middle / profile.length
    const worth = held * (1 - lean * Math.abs(at - rest))
    if (worth > best.worth) best = { at, worth }
  }
  return best.at
}
