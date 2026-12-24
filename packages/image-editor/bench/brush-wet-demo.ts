// SPDX-License-Identifier: Apache-2.0
// Visual demo of the wet media (docs/spec/image-editor.md, Brush engine › Wet media), each
// next to the plain opacity brush with the same stroke. Run by hand:
//
//   bunx tsx packages/image-editor/bench/brush-wet-demo.ts <out dir>
//
// Writes oil-drag.png (a wet-mix drag across two colours), watercolour.png (washes with
// dark edges and granulation, one glazed over another) and grain.png (the stand-in grain).
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { encodePng } from '@gladoffice/platform/png'
import { Wash, WetMix, type Grain } from '../src/brush/wet'
import { TileEdit } from '../src/history'
import { Stroke } from '../src/stroke'
import { blank, type Pixels } from '../src/pixels'
import { dabsTo } from '../src/tools/retouch/dabs'

type RGB = [number, number, number]
type Dab = (x: number, y: number, r: number) => void

const out = process.argv[2] ?? '.'
mkdirSync(out, { recursive: true })

function fill(p: Pixels, colour: (x: number, y: number) => RGB) {
  for (let y = 0; y < p.height; y++)
    for (let x = 0; x < p.width; x++) p.data.set([...colour(x, y), 255], (y * p.width + x) * 4)
}

/** the dabs along a path an eighth of the size apart, as the Smudge and the wet brushes lay them */
function drag(points: [number, number][], r: number, dab: Dab) {
  let last: [number, number, number] | null = null
  for (const [x, y] of points) last = dabsTo(last, x, y, r, 0.25, dab)
}

/** a wavy path from (x0, y) to (x1, y) */
const wave = (x0: number, x1: number, y: number, amp: number, turns: number): [number, number][] =>
  Array.from({ length: 80 }, (_, i) => {
    const t = i / 79
    return [x0 + (x1 - x0) * t, y + amp * Math.sin(t * Math.PI * 2 * turns)]
  })

/** the plain Brush tool's stroke (src/paint.ts), for comparison */
function plain(p: Pixels, color: RGB, size: number, opacity: number, hardness: number): Dab {
  const stroke = new Stroke(p, new TileEdit(() => p, 'brush'), {
    mode: 'brush',
    size,
    opacity,
    hardness,
    color,
  })
  // Stroke spaces its own dabs; the path's points are fed one by one
  return (x, y) => stroke.to(x, y)
}

/** panels side by side with a gap */
function sheet(panels: Pixels[]): Pixels {
  const gap = 12
  const w = panels.reduce((s, p) => s + p.width, 0) + gap * (panels.length + 1)
  const h = Math.max(...panels.map((p) => p.height)) + 2 * gap
  const s = blank(w, h)
  fill(s, () => [60, 60, 60])
  let x = gap
  for (const p of panels) {
    for (let y = 0; y < p.height; y++)
      s.data.set(p.data.subarray(y * p.width * 4, (y + 1) * p.width * 4), ((gap + y) * w + x) * 4)
    x += p.width + gap
  }
  return s
}

const save = (name: string, p: Pixels) =>
  writeFileSync(join(out, name), encodePng(p.width, p.height, p.data))

/** a paper-like stand-in for batch 2's grains: three octaves of smooth value noise, tiled */
function paperGrain(size: number, seed = 11): Grain {
  let s = seed
  const rand = () => (s = (s * 1103515245 + 12345) >>> 0) / 2 ** 32
  const data = new Uint8Array(size * size)
  const acc = new Float32Array(size * size)
  let total = 0
  // cells that divide the size, so the grain tiles
  for (const [cell, weight] of [
    [8, 0.5],
    [4, 0.3],
    [2, 0.2],
  ] as const) {
    const n = size / cell
    const lattice = Array.from({ length: n * n }, rand)
    const at = (i: number, j: number) => lattice[((j + n) % n) * n + ((i + n) % n)]!
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const fx = x / cell
        const fy = y / cell
        const i = Math.floor(fx)
        const j = Math.floor(fy)
        const u = (fx - i) ** 2 * (3 - 2 * (fx - i))
        const v = (fy - j) ** 2 * (3 - 2 * (fy - j))
        const top = at(i, j) + (at(i + 1, j) - at(i, j)) * u
        const bottom = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * u
        acc[y * size + x]! += (top + (bottom - top) * v) * weight
      }
    total += weight
  }
  let lo = Infinity
  let hi = -Infinity
  for (const v of acc) {
    lo = Math.min(lo, v / total)
    hi = Math.max(hi, v / total)
  }
  for (let k = 0; k < acc.length; k++)
    data[k] = Math.round(((acc[k]! / total - lo) / (hi - lo)) * 255)
  return { width: size, height: size, data }
}

// Oil: a cream brush dragged three times across a red | blue ground
{
  const twoColours = () => {
    const p = blank(420, 300)
    fill(p, (x) => (x < 210 ? [190, 30, 40] : [30, 60, 170]))
    return p
  }
  const strokes = [wave(30, 390, 80, 20, 1.5), wave(390, 30, 150, 25, 1), wave(30, 390, 220, 15, 2)]
  const color: RGB = [240, 225, 180]
  const opaque = twoColours()
  for (const s of strokes) drag(s, 18, plain(opaque, color, 36, 1, 0.7))
  const glaze = twoColours()
  for (const s of strokes) drag(s, 18, plain(glaze, color, 36, 0.5, 0.7))
  const wet = twoColours()
  for (const s of strokes) {
    const mix = new WetMix(wet, {
      color,
      size: 36,
      opacity: 1,
      hardness: 0.7,
      pickup: 0.6,
      wetness: 0.8,
    })
    drag(s, 18, (x, y, r) => mix.dab(x, y, r))
  }
  const gouache = twoColours()
  for (const s of strokes) {
    const mix = new WetMix(gouache, {
      color,
      size: 36,
      opacity: 0.9,
      hardness: 0.9,
      pickup: 0.25,
      wetness: 0.4,
    })
    drag(s, 18, (x, y, r) => mix.dab(x, y, r))
  }
  // left to right: opaque brush, 50 % opacity brush, wet mix (oil), light pickup (gouache)
  save('oil-drag.png', sheet([opaque, glaze, wet, gouache]))
}

// Watercolour: two washes on white paper, the second glazed over the first
{
  const grain = paperGrain(128)
  const strokes: [RGB, [number, number][]][] = [
    [[40, 110, 190], wave(40, 380, 110, 40, 1)],
    [[220, 150, 40], wave(60, 360, 170, 35, 1.3)],
  ]
  const paper = () => {
    const p = blank(420, 280)
    fill(p, () => [250, 248, 242])
    return p
  }
  const flat = paper()
  for (const [c, s] of strokes) drag(s, 34, plain(flat, c, 68, 0.45, 0.5))
  const edges = paper()
  for (const [c, s] of strokes) {
    const wash = new Wash(edges, {
      color: c,
      size: 68,
      opacity: 0.45,
      hardness: 0.8,
      edgeDarkening: 0.9,
      granulation: 0,
    })
    drag(s, 34, (x, y, r) => wash.dab(x, y, r))
    wash.finish()
  }
  const full = paper()
  for (const [c, s] of strokes) {
    const wash = new Wash(full, {
      color: c,
      size: 68,
      opacity: 0.45,
      hardness: 0.8,
      edgeDarkening: 0.9,
      granulation: 0.7,
      grain,
    })
    drag(s, 34, (x, y, r) => wash.dab(x, y, r))
    wash.finish()
  }
  // left to right: 45 % opacity brush, wash with edge darkening, wash with edges and granulation
  save('watercolour.png', sheet([flat, edges, full]))
  const g = blank(grain.width, grain.height)
  fill(g, (x, y) => {
    const v = grain.data[y * grain.width + x]!
    return [v, v, v]
  })
  save('grain.png', g)
}
console.log(`wrote oil-drag.png, watercolour.png, grain.png to ${out}`)
