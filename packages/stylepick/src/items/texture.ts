// SPDX-License-Identifier: Apache-2.0
/**
 * Texture options: page grounds drawn as small SVG tiles in one role colour, so a texture
 * follows the colour option (docs/spec/stylepick.md 4.2). The same seed always gives the same
 * tile; `strength` is the opacity of the marks.
 */
import { createRng, type Rng } from '../core/prng'
import type { ColourRole } from './types'

export const TEXTURE_KINDS = [
  'paper',
  'paper-fibre',
  'kraft',
  'canvas',
  'linen',
  'cloth-weave',
  'denim',
  'felt',
  'grain-fine',
  'grain-heavy',
  'noise',
  'halftone-fine',
  'halftone-bold',
  'riso-dots',
  'screen-lines',
  'dot-grid',
  'square-grid',
  'graph-paper',
  'ruled',
  'crosshatch',
  'stipple',
  'watercolour-wash',
  'marble',
  'concrete',
  'cork',
  'wood',
  'stars',
  'confetti',
  'scanlines',
] as const
export type TextureKind = (typeof TEXTURE_KINDS)[number]

export interface TextureValues {
  kind: TextureKind | 'none'
  /** tile size factor, 0.5–2 */
  scale: number
  /** mark opacity, 0–0.3 */
  strength: number
  role: ColourRole
}

const r1 = (n: number) => Math.round(n * 10) / 10

/** The few characters a data URL must escape; double quotes become single quotes. */
const encodeSvg = (svg: string) =>
  svg
    .replace(/"/g, "'")
    .replace(/%/g, '%25')
    .replace(/#/g, '%23')
    .replace(/</g, '%3C')
    .replace(/>/g, '%3E')

type Draw = (size: number, rng: Rng, c: string, a: number) => string

const specks =
  (count: number, rMin: number, rMax: number, alphaJitter = 0.5): Draw =>
  (size, rng, c, a) =>
    Array.from({ length: count }, () => {
      const r = rMin + rng.next() * (rMax - rMin)
      const op = a * (1 - alphaJitter + rng.next() * alphaJitter)
      return `<circle cx="${r1(rng.next() * size)}" cy="${r1(rng.next() * size)}" r="${r1(r)}" fill="${c}" fill-opacity="${r1(op * 100) / 100}"/>`
    }).join('')

const strands =
  (count: number, len: number, width: number, angle?: number): Draw =>
  (size, rng, c, a) =>
    Array.from({ length: count }, () => {
      const x = rng.next() * size
      const y = rng.next() * size
      const t = angle ?? rng.next() * Math.PI
      const l = len * (0.5 + rng.next())
      return `<line x1="${r1(x)}" y1="${r1(y)}" x2="${r1(x + Math.cos(t) * l)}" y2="${r1(y + Math.sin(t) * l)}" stroke="${c}" stroke-opacity="${a}" stroke-width="${width}"/>`
    }).join('')

const lines =
  (gap: number, width: number, vertical: boolean, horizontal: boolean): Draw =>
  (size, _rng, c, a) => {
    const out: string[] = []
    for (let p = gap / 2; p < size; p += gap) {
      if (horizontal)
        out.push(
          `<rect x="0" y="${r1(p)}" width="${size}" height="${width}" fill="${c}" fill-opacity="${a}"/>`,
        )
      if (vertical)
        out.push(
          `<rect x="${r1(p)}" y="0" width="${width}" height="${size}" fill="${c}" fill-opacity="${a}"/>`,
        )
    }
    return out.join('')
  }

const dots =
  (gap: number, r: number, offsetRows: boolean): Draw =>
  (size, _rng, c, a) => {
    const out: string[] = []
    let row = 0
    for (let y = gap / 2; y < size; y += gap, row++)
      // offset rows sit on the tile edge: the dot at x = 0 is drawn once, and the tile's
      // wrapped copy completes it on the right (a second dot at x = size would double it)
      for (let x = offsetRows && row % 2 ? 0 : gap / 2; x < size; x += gap)
        out.push(`<circle cx="${r1(x)}" cy="${r1(y)}" r="${r}" fill="${c}" fill-opacity="${a}"/>`)
    return out.join('')
  }

const both =
  (...draws: Draw[]): Draw =>
  (size, rng, c, a) =>
    draws.map((d) => d(size, rng, c, a)).join('')
const softer =
  (d: Draw, f: number): Draw =>
  (size, rng, c, a) =>
    d(size, rng, c, a * f)

const blobs =
  (count: number, rMin: number, rMax: number): Draw =>
  (size, rng, c, a) =>
    Array.from({ length: count }, () => {
      const rx = rMin + rng.next() * (rMax - rMin)
      const ry = rx * (0.5 + rng.next() * 0.8)
      return `<ellipse cx="${r1(rng.next() * size)}" cy="${r1(rng.next() * size)}" rx="${r1(rx)}" ry="${r1(ry)}" fill="${c}" fill-opacity="${r1(a * 50) / 100}"/>`
    }).join('')

const waves =
  (count: number): Draw =>
  (size, rng, c, a) =>
    Array.from({ length: count }, (_, i) => {
      const y = ((i + 0.5) * size) / count
      const d = rng.next() * 6 + 2
      return `<path d="M0 ${r1(y)} Q ${r1(size / 4)} ${r1(y - d)} ${r1(size / 2)} ${r1(y)} T ${size} ${r1(y)}" fill="none" stroke="${c}" stroke-opacity="${a}" stroke-width="1"/>`
    }).join('')

const stars: Draw = (size, rng, c, a) =>
  Array.from({ length: 6 }, () => {
    const x = rng.next() * size
    const y = rng.next() * size
    const s = 1.5 + rng.next() * 2.5
    return `<path d="M${r1(x)} ${r1(y - s)}L${r1(x + s / 3)} ${r1(y - s / 3)}L${r1(x + s)} ${r1(y)}L${r1(x + s / 3)} ${r1(y + s / 3)}L${r1(x)} ${r1(y + s)}L${r1(x - s / 3)} ${r1(y + s / 3)}L${r1(x - s)} ${r1(y)}L${r1(x - s / 3)} ${r1(y - s / 3)}Z" fill="${c}" fill-opacity="${a}"/>`
  }).join('')

const confetti: Draw = (size, rng, c, a) =>
  Array.from({ length: 14 }, () => {
    const x = rng.next() * size
    const y = rng.next() * size
    return `<rect x="${r1(x)}" y="${r1(y)}" width="5" height="2" fill="${c}" fill-opacity="${a}" transform="rotate(${Math.round(rng.next() * 180)} ${r1(x)} ${r1(y)})"/>`
  }).join('')

const DRAW: Record<TextureKind, { base: number; draw: Draw }> = {
  paper: { base: 64, draw: specks(60, 0.3, 0.9) },
  'paper-fibre': { base: 72, draw: both(specks(30, 0.3, 0.7), strands(14, 6, 0.4)) },
  kraft: { base: 64, draw: both(specks(60, 0.3, 1.1), strands(10, 5, 0.5)) },
  canvas: { base: 16, draw: lines(4, 1.2, true, true) },
  linen: {
    base: 24,
    draw: both(lines(3, 0.6, false, true), softer(lines(3, 0.6, true, false), 0.6)),
  },
  'cloth-weave': {
    base: 12,
    draw: both(lines(6, 3, false, true), softer(lines(6, 3, true, false), 0.7)),
  },
  denim: { base: 16, draw: strands(18, 5, 0.8, Math.PI / 4) },
  felt: { base: 64, draw: strands(70, 3, 0.4) },
  'grain-fine': { base: 48, draw: specks(90, 0.25, 0.5) },
  'grain-heavy': { base: 48, draw: specks(70, 0.5, 1.2) },
  noise: { base: 40, draw: specks(80, 0.3, 0.6, 0.9) },
  'halftone-fine': { base: 16, draw: dots(4, 0.9, true) },
  'halftone-bold': { base: 32, draw: dots(8, 2.4, true) },
  'riso-dots': { base: 36, draw: both(dots(6, 1.4, true), specks(18, 0.4, 1)) },
  'screen-lines': { base: 8, draw: lines(4, 1, false, true) },
  'dot-grid': { base: 20, draw: dots(20, 1, false) },
  'square-grid': { base: 24, draw: lines(24, 0.75, true, true) },
  'graph-paper': { base: 40, draw: both(lines(8, 0.4, true, true), lines(40, 0.9, true, true)) },
  ruled: { base: 28, draw: lines(28, 0.75, false, true) },
  crosshatch: {
    base: 16,
    draw: both(strands(10, 8, 0.6, Math.PI / 4), strands(10, 8, 0.6, (3 * Math.PI) / 4)),
  },
  stipple: { base: 48, draw: specks(50, 0.6, 1, 0.2) },
  'watercolour-wash': { base: 120, draw: blobs(8, 18, 40) },
  marble: { base: 96, draw: both(waves(6), specks(20, 0.3, 0.6)) },
  concrete: { base: 64, draw: both(specks(70, 0.3, 1), blobs(4, 6, 14)) },
  cork: { base: 48, draw: specks(60, 0.6, 1.6, 0.3) },
  wood: { base: 80, draw: waves(10) },
  stars: { base: 64, draw: stars },
  confetti: { base: 64, draw: confetti },
  scanlines: { base: 6, draw: lines(3, 1, false, true) },
}

/** The tile for a texture option in `colour` (the hex of `values.role`); null for none. */
export function textureTile(
  values: TextureValues,
  colour: string,
  seed: number,
): { src: string; tile: { width: number; height: number } } | null {
  if (values.kind === 'none') return null
  const { base, draw } = DRAW[values.kind]
  const size = Math.max(4, Math.round(base * values.scale))
  const body = draw(size, createRng(seed), colour, values.strength)
  // the marks again one tile away on every side: a mark cut by an edge goes on across it,
  // so the tile is seamless (docs/spec/editors.md, Shades and procedural textures)
  const around = [-size, 0, size]
    .flatMap((x) => [-size, 0, size].map((y) => [x, y]))
    .filter(([x, y]) => x || y)
    .map(([x, y]) => `<use href="#t" x="${x}" y="${y}"/>`)
    .join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><g id="t">${body}</g>${around}</svg>`
  return { src: `data:image/svg+xml,${encodeSvg(svg)}`, tile: { width: size, height: size } }
}
