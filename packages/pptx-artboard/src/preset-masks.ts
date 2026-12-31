// SPDX-License-Identifier: Apache-2.0
// What PowerPoint's reveal filters show (docs/spec/pptx-mapping.md, Animation presets), as one
// clip polygon in % of the box, drawn with the outlines of the effects and page transitions of
// the same names. The file names a filter only: how many bands, squares and strips it has is
// not in it.
import { doors } from '@gladoffice/artboard/animation/effects/barn-door'
import { shapePolygon } from '@gladoffice/artboard/animation/effects/iris'
import { slatPolygon } from '@gladoffice/artboard/animation/effects/kit'
import { checker } from '@gladoffice/artboard/animation/effects/kitsch-transitions'
import { blocks } from '@gladoffice/artboard/animation/effects/transitions-b2'
import { wheelPolygon } from '@gladoffice/artboard/animation/effects/wheel'
import { mulberry32 } from '@gladoffice/artboard/animation/random'
import type { AnimEffectProgram } from '@gladoffice/pptx-engine/anim-behaviors'

const BANDS = 6
const BARS = 32
const STRIPS = 16
const STEPS = 12
const ARC = 32

const rect = (x0: number, y0: number, x1: number, y1: number) => [x0, y0, x1, y0, x1, y1, x0, y1]

const pairs = (flat: number[]) =>
  Array.from({ length: flat.length / 2 }, (_, i) => [flat[2 * i]!, flat[2 * i + 1]!] as const)

/** columns for rows, still clockwise */
const across = (flat: number[]) =>
  pairs(flat)
    .reverse()
    .flatMap(([x, y]) => [y, x])

/** the box without what a clockwise polygon in it covers: a hole runs the other way round */
function without(flat: number[]): number[] {
  const hole = pairs(flat).reverse()
  return [...rect(0, 0, 100, 100), 0, 0, ...hole.flat(), ...hole[0]!]
}

const fan = (from: number, to: number, radius: (a: number) => [number, number]) =>
  Array.from({ length: ARC + 1 }, (_, i) => radius(from + ((to - from) * i) / ARC)).flat()

/** the shape of a Shape filter, open by `k`, for a box `ratio` times as wide as it is high */
function shape(name: string, k: number, ratio: number): number[] {
  if (name === 'box') return rect(50 - 50 * k, 50 - 50 * k, 50 + 50 * k, 50 + 50 * k)
  if (name !== 'circle') return shapePolygon(name === 'plus' ? 'cross' : name, k)
  // round on the page, past the corners at the end
  const r = (50 * k * Math.hypot(ratio, 1)) / Math.cos(Math.PI / ARC)
  return fan(0, 2 * Math.PI, (a) => [50 + (r / ratio) * Math.cos(a), 50 + r * Math.sin(a)])
}

/** whether a program shows its shape through a reveal filter */
export const uncovers = ({ behaviors }: AnimEffectProgram) =>
  behaviors.some((b) => b.type === 'filter' && b.filter !== 'fade')

/** the steps a filter comes in, all at once each; undefined: it moves */
export const maskSteps = (filter: string): number | undefined =>
  filter.startsWith('dissolve') ? STEPS : filter.startsWith('randombar') ? BARS : undefined

/** how many of `n` steps are done at `t`, a share of the whole that may be a hair too small */
const done = (t: number, n: number) => Math.floor(t * n + 1e-9)

let strewn: { seed: number; steps: number[][] } | undefined
/** the squares of each step of Dissolve; those of the last seed are kept, for its many samples */
function squares(seed: number): number[][] {
  if (strewn?.seed !== seed) strewn = { seed, steps: blocks(seed, STEPS, 20, 15) }
  return strewn.steps
}

/** what a filter has uncovered at `t` (0–1) */
function uncovered(filter: string, t: number, ratio: number, seed: number): number[] {
  const [, name, arg = ''] = /^(\w+)(?:\((\w+)\))?$/.exec(filter)!
  const down = /^(?:horizontal|across)$/.test(arg)
  switch (name) {
    // the side it travels to (anim-behaviors.ts wipeToward)
    case 'wipe':
      return rect(
        arg === 'left' ? 100 - 100 * t : 0,
        arg === 'up' ? 100 - 100 * t : 0,
        arg === 'right' ? 100 * t : 100,
        arg === 'down' ? 100 * t : 100,
      )
    case 'blinds': {
      const bands = slatPolygon(BANDS, true, () => t)
      return down ? bands : across(bands)
    }
    case 'checkerboard':
      return down ? checker(t) : across(checker(t))
    case 'randombar': {
      const rand = mulberry32(seed)
      const at = Array.from({ length: BARS }, () => rand())
      const turn = at.map((v) => at.filter((o) => o < v).length)
      const bars = slatPolygon(BARS, true, (i) => (turn[i]! < done(t, BARS) ? 1 : 0))
      return down ? bars : across(bars)
    }
    case 'dissolve':
      return squares(seed)[done(t, STEPS)]!
    case 'strips': {
      // a flight of steps down the diagonal, the first strip a whole width ahead of the last
      const left = arg.endsWith('Left')
      return Array.from({ length: STRIPS }, (_, i) => {
        const row = arg.startsWith('down') ? i : STRIPS - 1 - i
        const w = 100 * Math.min(1, Math.max(0, 2 * t - i / STRIPS))
        const [top, bottom] = [(row * 100) / STRIPS, ((row + 1) * 100) / STRIPS]
        // from the side it grows from and back to it, so that the strips join along that side
        return left
          ? [100, top, 100, bottom, 100 - w, bottom, 100 - w, top, 100, top]
          : [0, bottom, 0, top, w, top, w, bottom, 0, bottom]
      }).flat()
    }
    case 'wedge':
      return [
        ...[50, 50],
        ...fan(-Math.PI * t, Math.PI * t, (a) => [50 + 72 * Math.sin(a), 50 - 72 * Math.cos(a)]),
      ]
    case 'wheel':
      return wheelPolygon(Number(arg), t)
    case 'barn': {
      const open = doors(t, arg.startsWith('in'))
      return arg.endsWith('Vertical') ? open : across(open)
    }
    default:
      return arg === 'in' ? without(shape(name!, 1 - t, ratio)) : shape(name!, t, ratio)
  }
}

/** the polygon to clip to while a filter brings its target in, or takes it out, at `t` */
export function maskPolygon(
  { filter, t, out }: { filter: string; t: number; out: boolean },
  ratio: number,
  seed: number,
): number[] {
  if (!out) return uncovered(filter, t, ratio, seed)
  // what is left of speckles is speckles
  return /^(?:dissolve|randombar)/.test(filter)
    ? uncovered(filter, 1 - t, ratio, seed)
    : without(uncovered(filter, t, ratio, seed))
}
