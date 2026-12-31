// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Light leak, Flare, Rainbow, Halation, Halftone, Glitch, Pencil sketch and Comic (docs/spec/image-editor.md,
// More adjustments and filters → Light and style effects).
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyImageOps } from '../src/agent'
import { FILTERS } from '../src/agent/catalog'
import { masked } from '../src/adjust/maths'
import { PictureDoc } from '../src/doc'
import type { FilterDef, FilterValues } from '../src/filters/def'
import comic from '../src/filters/comic'
import flare from '../src/filters/flare'
import glitch from '../src/filters/glitch'
import halation from '../src/filters/halation'
import halftone from '../src/filters/halftone'
import lightLeak from '../src/filters/light-leak'
import pencilSketch from '../src/filters/pencil-sketch'
import rainbow from '../src/filters/rainbow'
import { filters } from '../src/packs/filters'
import { blank, type Pixels } from '../src/pixels'
import { clickMenu, mountEditor, solid, stubBrowser } from './harness'

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

const EFFECTS = [lightLeak, flare, rainbow, halation, halftone, glitch, pencilSketch, comic]

const run = (def: FilterDef, src: Pixels, values: FilterValues = {}): Pixels => {
  const out = blank(src.width, src.height)
  def.render({ ...def.defaults(), ...values })(src, out)
  return out
}

/** a picture of `width` × `height` with the colour `at` gives each place */
function made(width: number, height: number, at: (x: number, y: number) => number[]): Pixels {
  const p = blank(width, height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [r, g, b, a = 255] = at(x, y)
      p.data.set([r!, g!, b!, a], (y * width + x) * 4)
    }
  return p
}
const pixel = (p: Pixels, x: number, y: number) => [
  ...p.data.slice((y * p.width + x) * 4, (y * p.width + x) * 4 + 4),
]
const mean = (p: Pixels, channel: number) => {
  let sum = 0
  for (let i = channel; i < p.data.length; i += 4) sum += p.data[i]!
  return sum / (p.data.length / 4)
}

describe('light and style effects', () => {
  it('each gives the same picture on every run', () => {
    const src = made(48, 32, (x, y) => [x * 5, y * 7, 120, x < 8 ? 100 : 255])
    for (const def of EFFECTS) expect(run(def, src).data, def.name).toEqual(run(def, src).data)
  })

  it('all but Glitch keep the alpha', () => {
    const src = made(48, 32, (x, y) => [x * 5, y * 7, 120, (x * 5) & 255])
    for (const def of EFFECTS.filter((d) => d !== glitch)) {
      const out = run(def, src)
      for (let i = 3; i < out.data.length; i += 4)
        if (out.data[i] !== src.data[i]) throw new Error(`${def.name} changes the alpha`)
    }
  })

  it('the colour of transparent pixels changes nothing beside them', () => {
    const over = (v: number) => made(80, 20, (x) => (x < 40 ? [80, 80, 80, 255] : [v, v, v, 0]))
    for (const def of EFFECTS) {
      const [black, white] = [0, 255].map((v) => run(def, over(v)))
      for (let x = 0; x < 80; x++)
        if (pixel(black!, x, 10)[3])
          expect(pixel(white!, x, 10), `${def.name} at ${x}`).toEqual(pixel(black!, x, 10))
    }
  })

  it('half selected, a colour moved over transparency keeps its strength', () => {
    const out = solid(1, 1, [0, 255, 0, 255])
    masked(blank(1, 1), out, Uint8Array.of(128))
    expect(pixel(out, 0, 0)).toEqual([0, 255, 0, 128])
  })

  it('light leak lights the side its angle names, red furthest in, and only ever adds light', () => {
    const src = made(80, 60, () => [60, 60, 60])
    const column = (p: Pixels, x: number, c: number) => {
      let sum = 0
      for (let y = 0; y < p.height; y++) sum += pixel(p, x, y)[c]!
      return sum / p.height
    }
    const right = run(lightLeak, src, { amount: 100 })
    expect(column(right, 78, 0)).toBeGreaterThan(column(right, 2, 0) + 40)
    expect(column(right, 50, 0)).toBeGreaterThan(column(right, 50, 2))
    const left = run(lightLeak, src, { amount: 100, angle: 180 })
    expect(column(left, 2, 0)).toBeGreaterThan(column(left, 78, 0) + 40)
    expect(Math.min(...right.data)).toBeGreaterThanOrEqual(59)
    expect(run(lightLeak, src, { amount: 0 }).data).toEqual(src.data)
    expect(run(lightLeak, src, { variation: 2 }).data).not.toEqual(run(lightLeak, src).data)
  })

  it('a flare is brightest at its place, with a streak along its angle, and only adds light', () => {
    const src = made(120, 80, () => [40, 40, 40])
    const values = { amount: 100, placeX: 25, placeY: 50 }
    const out = run(flare, src, values)
    const light = (p: Pixels, x: number, y: number) => pixel(p, x, y)[1]!
    expect(light(out, 30, 40)).toBeGreaterThan(250)
    expect(Math.min(...out.data)).toBeGreaterThanOrEqual(39)
    // as far from the light, more along the streak than across it; turned, the other way round
    expect(light(out, 60, 40)).toBeGreaterThan(light(out, 30, 70) + 20)
    const upright = run(flare, src, { ...values, angle: 90 })
    expect(light(upright, 30, 70)).toBeGreaterThan(light(out, 30, 70) + 20)
    // from outside the picture its glow still comes in
    const outside = run(flare, src, { ...values, placeX: -10 })
    expect(light(outside, 2, 40)).toBeGreaterThan(light(outside, 60, 20) + 20)
    expect(run(flare, src, { amount: 0 }).data).toEqual(src.data)
  })

  it('a rainbow has its top at its place, red outside and violet inside, and fades at its ends', () => {
    const src = made(200, 200, () => [40, 40, 40])
    const values = { amount: 100, placeX: 50, placeY: 25, size: 40, width: 30 }
    const out = run(rainbow, src, values)
    // the band is 24 px wide round y = 50: red above, green in the middle, blue below
    const [red, green, blue] = [41, 49, 56].map((y) => pixel(out, 100, y))
    expect(red![0]).toBeGreaterThan(Math.max(red![1]!, red![2]!) + 40)
    expect(green![1]).toBeGreaterThan(Math.max(green![0]!, green![2]!) + 20)
    expect(blue![2]).toBeGreaterThan(Math.max(blue![0]!, blue![1]!) + 40)
    expect(pixel(out, 100, 20)).toEqual(pixel(src, 100, 20))
    // its middle is 80 px below: at that height the ends are gone
    expect(pixel(out, 18, 140)).toEqual(pixel(src, 18, 140))
    // turned by 90° its middle lies to the right: the band stands upright at its place
    const turned = run(rainbow, src, { ...values, angle: 90 })
    const beside = pixel(turned, 91, 50)
    expect(beside[0]).toBeGreaterThan(Math.max(beside[1]!, beside[2]!) + 40)
    expect(run(rainbow, src, { amount: 0 }).data).toEqual(src.data)
  })

  it('flare and rainbow on a reduced copy look like the reduced picture', () => {
    const at = (k: number) => made(320 * k, 200 * k, () => [70, 90, 120])
    for (const def of [flare, rainbow]) {
      const [small, large] = [run(def, at(1)), run(def, at(4))]
      let worst = 0
      for (let y = 0; y < 200; y++)
        for (let x = 0; x < 320; x++)
          for (let c = 0; c < 3; c++) {
            let sum = 0
            for (let v = 0; v < 4; v++)
              for (let u = 0; u < 4; u++)
                sum += large.data[((y * 4 + v) * large.width + x * 4 + u) * 4 + c]!
            worst = Math.max(worst, Math.abs(sum / 16 - small.data[(y * 320 + x) * 4 + c]!))
          }
      // the narrow streak and the discs' rims are a pixel or two wide on the copy
      expect(worst, def.name).toBeLessThan(12)
    }
  })

  it('the handles on the canvas and the fields set the same place, angle and size', async () => {
    const { $, doc } = mountEditor({
      doc: new PictureDoc(100, 50, solid(100, 50, [40, 40, 40, 255])),
      packs: [filters],
    })
    await clickMenu($, 'filter')
    await fireEvent.click($('[data-command="image.filter.rainbow"]')!)
    await waitFor(() => expect($('[data-pe-place]')).not.toBeNull())
    // over the canvas, not in the dialog
    expect($('[data-pe-dialog] [data-pe-place]')).toBeNull()
    const field = (key: string) => $(`[data-pe-filter-field="${key}"]`) as HTMLInputElement
    const handle = (id: string) => $(`[data-pe-place-handle="${id}"]`) as HTMLElement
    const at = (id: string) => [handle(id).style.left, handle(id).style.top].map(parseFloat)
    const drag = async (id: string, dx: number, dy: number) => {
      const node = handle(id)
      await fireEvent.pointerDown(node, { button: 0, pointerId: 1, clientX: 5, clientY: 5 })
      await fireEvent.pointerMove(node, { pointerId: 1, clientX: 5 + dx, clientY: 5 + dy })
      await fireEvent.pointerUp(node, { pointerId: 1 })
    }
    // the second handle hangs below the first, half the bow's radius away
    const [[x, y], [x2, y2]] = [at('place'), at('reach')]
    expect(x2).toBeCloseTo(x!, 3)
    // 60 % of 100 px, half of it: 30 px of a picture whose 50 px are 100 % of its height
    const zoom = (y2! - y!) / 30
    await drag('place', 10 * zoom, 5 * zoom)
    expect([field('placeX').value, field('placeY').value]).toEqual(['60', '30'])
    expect(at('place')[0]).toBeCloseTo(x! + 10 * zoom, 3)
    // drawn out to the right, level with the place: turned by 90° and larger
    await drag('reach', 40 * zoom, -30 * zoom)
    expect([field('angle').value, field('size').value]).toEqual(['90', '80'])
    // a field moves the handle; Preview off takes them away, as closing does
    await fireEvent.input(field('placeX'), { target: { value: '50' } })
    expect(at('place')[0]).toBeCloseTo(x!, 3)
    await fireEvent.click($('[data-pe-dialog] input[type="checkbox"]')!)
    expect($('[data-pe-place]')).toBeNull()
    await fireEvent.click($('[data-pe-dialog] input[type="checkbox"]')!)
    expect($('[data-pe-place]')).not.toBeNull()
    await fireEvent.click($('[data-pe-dialog] [data-pe-dialog-close]')!)
    expect($('[data-pe-place]')).toBeNull()
    expect(doc.history.steps).toHaveLength(0)
  })

  it('halation glows red round a light and leaves a picture without lights as it is', () => {
    const src = made(60, 60, (x, y) =>
      Math.hypot(x - 30, y - 30) < 6 ? [255, 255, 255] : [20, 20, 20],
    )
    const out = run(halation, src, { amount: 100, radius: 6 })
    const [r, g, b] = pixel(out, 40, 30)
    expect(r).toBeGreaterThan(g! + 10)
    expect(g).toBeGreaterThan(b!)
    expect(r).toBeGreaterThan(pixel(out, 55, 30)[0]!)
    const dim = solid(20, 20, [120, 120, 120, 255])
    expect(run(halation, dim).data).toEqual(dim.data)
  })

  it('halftone prints dots whose cover is the tone, white stays plain', () => {
    const values = { cellSize: 8, inks: 'blackAndWhite', angle: 30 }
    for (const v of [40, 128, 210]) {
      const out = run(halftone, solid(160, 160, [v, v, v, 255]), values)
      expect(Math.abs(mean(out, 0) - v)).toBeLessThan(20)
    }
    // a reduced preview, whose cells are too small for dots, has the same tone
    const grey = solid(160, 160, [128, 128, 128, 255])
    for (const cellSize of [1, 2, 2.5]) {
      const small = mean(run(halftone, grey, { ...values, cellSize, angle: 0 }), 0)
      expect(Math.abs(small - 137), `cell ${cellSize}`).toBeLessThan(12)
    }
    const white = solid(20, 20, [255, 255, 255, 255])
    expect(run(halftone, white, values).data).toEqual(white.data)
    // a colour's own inks: red has no cyan, so its red stays full
    const red = run(halftone, solid(80, 80, [255, 60, 60, 255]))
    expect(mean(red, 0)).toBe(255)
    expect(Math.abs(mean(red, 1) - 60)).toBeLessThan(20)
  })

  it('glitch moves whole rows and parts the colours; an even picture stays even', () => {
    const src = made(200, 100, (x) => (x === 100 ? [255, 255, 255] : [0, 0, 0]))
    const out = run(glitch, src, { amount: 100 })
    const places = (c: number) =>
      Array.from({ length: 100 }, (_, y) =>
        Array.from({ length: 200 }, (_, x) => x).find((x) => pixel(out, x, y)[c] === 255),
      )
    const [red, green] = [places(0), places(1)]
    expect(new Set(green).size).toBeGreaterThan(1)
    expect(green.some((x, y) => x !== red[y])).toBe(true)
    const even = solid(30, 30, [10, 120, 90, 255])
    expect(run(glitch, even, { amount: 100 }).data).toEqual(even.data)
  })

  it('pencil sketch draws a dark line at an edge on white paper', () => {
    const src = made(80, 40, (x) => (x < 40 ? [255, 255, 255] : [120, 40, 40]))
    const out = run(pencilSketch, src, { shading: 0 })
    expect(pixel(out, 5, 20)).toEqual([255, 255, 255, 255])
    expect(pixel(out, 41, 20)[0]).toBeLessThan(200)
    expect(pixel(out, 78, 20)[0]).toBeGreaterThan(235)
    const [r, g] = pixel(run(pencilSketch, src, { shading: 0, monochromatic: false }), 78, 20)
    expect(r).toBeGreaterThan(g! + 30)
    // a reduced copy's strokes shrink with it
    const dark = solid(60, 60, [90, 90, 90, 255])
    expect(run(pencilSketch, dark, { scale: 0.5 }).data).not.toEqual(run(pencilSketch, dark).data)
  })

  it('comic flattens the tones to its steps and inks the edges', () => {
    const ramp = made(256, 20, (x) => [x, x, x])
    const plateaus = (colorSteps: number) => {
      const out = run(comic, ramp, { colorSteps, amount: 0 })
      const counts = new Map<number, number>()
      for (let x = 0; x < 256; x++) {
        const tone = pixel(out, x, 10)[0]!
        counts.set(tone, (counts.get(tone) ?? 0) + 1)
      }
      return [...counts.values()].filter((n) => n > 8).length
    }
    expect(plateaus(3)).toBe(4)
    expect(plateaus(8)).toBe(9)
    const edge = made(80, 40, (x) => (x < 40 ? [240, 240, 240] : [90, 90, 90]))
    const inked = run(comic, edge, { amount: 100 })
    const plain = run(comic, edge, { amount: 0 })
    expect(pixel(inked, 41, 20)[0]).toBeLessThan(pixel(plain, 41, 20)[0]! - 30)
    expect(pixel(inked, 5, 20)).toEqual(pixel(plain, 5, 20))
  })

  it('the light and style effects are Filter menu rows and image_apply ops', async () => {
    const names = EFFECTS.map((def) => def.name)
    expect(filters.commands.map((c) => c.name)).toEqual(expect.arrayContaining(names))
    expect(FILTERS.map((def) => def.name)).toEqual(expect.arrayContaining(names))
    const src = made(60, 60, (x, y) => [x * 4, y * 4, 200])
    const before = src.data.slice()
    const doc = new PictureDoc(60, 60, src)
    const op = { op: 'halftone', cellSize: 6, inks: 'blackAndWhite' }
    expect(await applyImageOps(doc, [op])).not.toHaveProperty('failure')
    expect(doc.layers[0]!.pixels.data).not.toEqual(before)
    expect(doc.history.steps).toHaveLength(1)
  })
})
