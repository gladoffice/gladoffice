// SPDX-License-Identifier: Apache-2.0
// The skies Replace Sky draws itself (docs/spec/image-editor.md, Smooth Skin and Replace Sky):
// a gradient from the horizon up, and clouds as noise on a flat layer seen from below, so they
// grow smaller and denser towards the horizon. No picture, the same on every run.
import { smoothNoise } from '../filters/light'
import { blank, type Pixels } from '../pixels'

type Rgb = readonly [number, number, number]
interface Sky {
  /** colours from the horizon (0) to the top (1) */
  air: readonly (readonly [number, Rgb])[]
  /** how much of the sky clouds cover, 0–1, and how soft their rims are */
  clouds?: { cover: number; soft: number; light: Rgb; dark: Rgb; stretch: number; layer: number }
}

export const SKIES = {
  clear: {
    air: [
      [0, [205, 224, 238]],
      [0.25, [150, 192, 228]],
      [1, [58, 116, 184]],
    ],
  },
  clouds: {
    air: [
      [0, [208, 224, 236]],
      [0.3, [140, 184, 224]],
      [1, [52, 108, 178]],
    ],
    clouds: {
      cover: 0.5,
      soft: 0.3,
      light: [252, 252, 252],
      dark: [168, 182, 200],
      stretch: 1.6,
      layer: 11,
    },
  },
  golden: {
    air: [
      [0, [255, 214, 158]],
      [0.3, [240, 200, 176]],
      [1, [122, 152, 190]],
    ],
    clouds: {
      cover: 0.42,
      soft: 0.4,
      light: [255, 226, 188],
      dark: [196, 160, 160],
      stretch: 3,
      layer: 23,
    },
  },
  sunset: {
    air: [
      [0, [255, 176, 96]],
      [0.22, [240, 132, 98]],
      [0.5, [168, 100, 124]],
      [1, [62, 66, 112]],
    ],
    clouds: {
      cover: 0.45,
      soft: 0.4,
      light: [255, 160, 112],
      dark: [104, 74, 104],
      stretch: 3.4,
      layer: 37,
    },
  },
} as const satisfies Record<string, Sky>
export type SkyId = keyof typeof SKIES
export const SKY_IDS = Object.keys(SKIES) as SkyId[]
/** its name's key (`skyClear`): the tile and the layer */
export const skyName = (id: SkyId) =>
  `sky${id[0]!.toUpperCase()}${id.slice(1)}` as `sky${Capitalize<SkyId>}`

const mix = (a: number, b: number, t: number) => a + (b - a) * t
const ramp = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** fractal noise, about 0–1 */
function fractal(x: number, y: number, layer: number, octaves: number): number {
  let sum = 0
  let size = 0.5
  for (let o = 0; o < octaves; o++) {
    sum += smoothNoise(x, y, layer + o) * size
    // turned a little each time, so the noise's grid does not show
    const nx = x * 1.62 + y * 1.18
    y = y * 1.62 - x * 1.18
    x = nx
    size *= 0.52
  }
  return 0.5 + sum * 0.75
}

/** the sky `id`, `width` × `height` px, its lowest row at the horizon */
export function drawSky(id: SkyId, width: number, height: number): Pixels {
  const sky: Sky = SKIES[id]
  const out = blank(width, height)
  const { air, clouds } = sky
  for (let y = 0; y < height; y++) {
    const up = 1 - (y + 0.5) / height
    const next = Math.max(
      1,
      air.findIndex(([at]) => at >= up),
    )
    const [a, from] = air[next - 1]!
    const [b, to] = air[next]!
    const base = from.map((v, c) => mix(v, to[c]!, (up - a) / (b - a)))
    // where the view through this row meets the flat layer of clouds
    const far = 1 / (up + 0.16)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      let cover = 0
      let shade = 0
      if (clouds) {
        const u = (((x - width / 2) / height) * far * 2.6) / clouds.stretch
        const v = far * 3.4
        const thick = fractal(u, v, clouds.layer, 8)
        // lit from above: a place is darker the more cloud lies over it
        const above = fractal(u, v - 0.16, clouds.layer, 5)
        cover = ramp(1 - clouds.cover, 1 - clouds.cover + clouds.soft, thick) * ramp(0, 0.18, up)
        shade = ramp(-0.25, 0.4, above - thick + (thick - 0.55) * 0.9)
      }
      // half a level of noise, or the slow gradient shows as bands
      const grain = smoothNoise(x, y, 3) * 0.7
      for (let c = 0; c < 3; c++) {
        const cloud = clouds ? mix(clouds.light[c]!, clouds.dark[c]!, shade) : 0
        out.data[i + c] = mix(base[c]!, cloud, cover) + grain
      }
      out.data[i + 3] = 255
    }
  }
  return out
}
