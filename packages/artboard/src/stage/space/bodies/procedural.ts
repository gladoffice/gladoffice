// SPDX-License-Identifier: Apache-2.0
/**
 * The planets without a public-domain map, painted (docs/spec/slides-stage.md, 9.5): an
 * equirectangular RGBA picture (row 0 at the north pole) of colour bands by latitude whose
 * edges wave with longitude, fine seeded streaks along the bands, and a few spots. Pure and
 * seeded; seamless across longitude 180°. No DOM: the WebGL part makes a data texture of it.
 */
import { mulberry32 } from '../../../animation/random'

interface Look {
  /** [v, colour]: v 0 at the north pole, 1 at the south; sorted by v */
  bands: [number, string][]
  /** how far a band edge waves north and south, in v */
  wave: number
  /** fine streaks along the bands, 0–1 */
  streaks: number
  /** chevrons: the streaks slant away from the equator by this much (Venus's Y) */
  chevron?: number
  spots?: { u: number; v: number; ru: number; rv: number; color: string; strength: number }[]
}

const LOOKS: Record<string, Look> = {
  // the cloud tops in visible light: a pale haze with faint chevrons
  venus: {
    bands: [
      [0, '#efe4c6'],
      [0.2, '#e6d3a4'],
      [0.38, '#dcc38c'],
      [0.5, '#e9d7aa'],
      [0.62, '#d8bd85'],
      [0.8, '#e4cf9f'],
      [1, '#eee2c2'],
    ],
    wave: 0.02,
    streaks: 0.32,
    chevron: 0.35,
  },
  saturn: {
    bands: [
      [0, '#8f9a9a'],
      [0.1, '#a7a48b'],
      [0.2, '#c7b385'],
      [0.3, '#dcc796'],
      [0.38, '#cdb07a'],
      [0.44, '#e6d4a4'],
      [0.5, '#ecdcb0'],
      [0.56, '#d3b47c'],
      [0.62, '#e0ca97'],
      [0.7, '#cbb282'],
      [0.82, '#bba57a'],
      [0.92, '#a79e86'],
      [1, '#969688'],
    ],
    wave: 0.005,
    streaks: 0.22,
  },
  uranus: {
    bands: [
      [0, '#cdeef0'],
      [0.22, '#b8e3e8'],
      [0.4, '#a3d6de'],
      [0.6, '#9ccfd9'],
      [0.8, '#97cad6'],
      [1, '#93c6d3'],
    ],
    wave: 0.004,
    streaks: 0.05,
  },
  neptune: {
    bands: [
      [0, '#2f4ea6'],
      [0.18, '#4166c4'],
      [0.32, '#5a82dc'],
      [0.44, '#3e61c2'],
      [0.52, '#4a72d4'],
      [0.6, '#3b5cbc'],
      [0.7, '#5c86de'],
      [0.8, '#4062c2'],
      [1, '#2d4b9f'],
    ],
    wave: 0.012,
    streaks: 0.28,
    spots: [
      { u: 0.32, v: 0.64, ru: 0.055, rv: 0.035, color: '#1b2d78', strength: 0.75 },
      { u: 0.335, v: 0.695, ru: 0.03, rv: 0.009, color: '#e4ecff', strength: 0.7 },
      { u: 0.71, v: 0.78, ru: 0.02, rv: 0.008, color: '#dfe8ff', strength: 0.5 },
    ],
  },
}

/** the bodies painted here */
export const PROCEDURAL_BODIES: readonly string[] = Object.keys(LOOKS)

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

/** seeded value noise on a lattice that wraps every `period` cells in x */
function noise(seed: number, period: number) {
  const random = mulberry32(seed)
  const table = Float32Array.from({ length: 4096 }, () => random())
  const at = (x: number, y: number) =>
    table[((((x % period) + period) % period) * 73 + ((y * 157) & 4095)) & 4095]!
  return (x: number, y: number) => {
    const x0 = Math.floor(x)
    const y0 = Math.floor(y)
    const fx = x - x0
    const fy = y - y0
    const sx = fx * fx * (3 - 2 * fx)
    const sy = fy * fy * (3 - 2 * fy)
    const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx
    const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx
    return a + (b - a) * sy
  }
}

/** the body's picture, `width` × `height` RGBA; null for a body with a map or an unknown one */
export function paintBody(
  body: string,
  width: number,
  height: number,
  seed = 1,
): Uint8ClampedArray | null {
  const look = LOOKS[body]
  if (!look) return null
  const random = mulberry32(seed * 7919 + body.length)
  const phases = Array.from({ length: 6 }, () => random() * Math.PI * 2)
  const coarse = noise(seed * 31 + 1, 6)
  const fine = noise(seed * 31 + 2, 48)
  const bands = look.bands.map(([v, c]) => [v, rgb(c)] as const)
  const spots = (look.spots ?? []).map((s) => ({ ...s, rgb: rgb(s.color) }))
  const out = new Uint8ClampedArray(width * height * 4)
  const color = [0, 0, 0]
  for (let y = 0; y < height; y++) {
    const v = (y + 0.5) / height
    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width
      const a = u * Math.PI * 2
      // the band edges wave with longitude: a few seeded sines and a coarse noise
      const slant = look.chevron ? look.chevron * Math.abs(v - 0.5) : 0
      const dv =
        look.wave *
        (0.5 * Math.sin(3 * a + phases[0]! + v * 9) +
          0.3 * Math.sin(7 * a + phases[1]! + v * 23) +
          (coarse(u * 6 + slant * 6, v * 14) - 0.5) * 1.4)
      const w = Math.min(1, Math.max(0, v + dv))
      let i = 1
      while (i < bands.length - 1 && bands[i]![0] < w) i++
      const [v0, c0] = bands[i - 1]!
      const [v1, c1] = bands[i]!
      const f = Math.min(1, Math.max(0, (w - v0) / Math.max(1e-6, v1 - v0)))
      // streaks: long along the band, thin across it
      const streak =
        (fine(u * 48 + slant * 48, w * 260) - 0.5) * 0.7 +
        (fine(u * 24 + slant * 24 + 11, w * 90) - 0.5) * 0.6
      const shade = 1 + look.streaks * streak * 0.45
      for (let k = 0; k < 3; k++) color[k] = (c0[k]! + (c1[k]! - c0[k]!) * f) * shade
      for (const s of spots) {
        let du = Math.abs(u - s.u)
        du = Math.min(du, 1 - du)
        const d = (du / s.ru) ** 2 + ((v - s.v) / s.rv) ** 2
        if (d >= 1) continue
        const m = s.strength * (1 - d) ** 1.5
        for (let k = 0; k < 3; k++) color[k] = color[k]! + (s.rgb[k]! - color[k]!) * m
      }
      const o = (y * width + x) * 4
      out[o] = color[0]!
      out[o + 1] = color[1]!
      out[o + 2] = color[2]!
      out[o + 3] = 255
    }
  }
  return out
}
