// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The further filters (docs/spec/image-editor.md, More adjustments and filters → Further filters):
// motion blur, high pass, median, emboss and find edges.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyImageOps, imageOpCatalogBody } from '../src/agent'
import { FILTERS } from '../src/agent/catalog'
import { PictureDoc } from '../src/doc'
import type { FilterDef, FilterValues } from '../src/filters/def'
import emboss from '../src/filters/emboss'
import findEdges from '../src/filters/find-edges'
import highPass from '../src/filters/high-pass'
import median from '../src/filters/median'
import motionBlur from '../src/filters/motion-blur'
import { filters } from '../src/packs/filters'
import { blank, type Pixels } from '../src/pixels'
import { at, clickMenu, mountEditor, press, solid, stubBrowser } from './harness'

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const run = (def: FilterDef, src: Pixels, values: FilterValues = {}): Pixels => {
  const out = blank(src.width, src.height)
  def.render({ ...def.defaults(), ...values })(src, out)
  return out
}

/** a white picture with one black pixel at (x, y) */
function dot(w: number, h: number, x: number, y: number): Pixels {
  const p = solid(w, h, [255, 255, 255, 255])
  p.data.set([0, 0, 0, 255], (y * w + x) * 4)
  return p
}

/** black on the left half, white on the right */
function halves(w: number, h: number): Pixels {
  const p = solid(w, h, [255, 255, 255, 255])
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w / 2; x++) p.data.set([0, 0, 0, 255], (y * w + x) * 4)
  return p
}

const NEW = ['motionBlur', 'highPass', 'median', 'emboss', 'findEdges']

describe('further filters', () => {
  it('motion blur smears along its angle and not across it', () => {
    const flat = run(motionBlur, dot(21, 21, 10, 10), { angle: 0, blurDistance: 8 })
    // horizontal: the dot spreads along its row, not up or down
    expect(at(flat, 13, 10)[0]).toBeLessThan(255)
    expect(at(flat, 10, 13)).toEqual([255, 255, 255, 255])
    expect(at(flat, 10, 10)[0]).toBeGreaterThan(200)
    const upright = run(motionBlur, dot(21, 21, 10, 10), { angle: 90, blurDistance: 8 })
    expect(at(upright, 10, 13)[0]).toBeLessThan(255)
    expect(at(upright, 13, 10)).toEqual([255, 255, 255, 255])
    // counter-clockwise with y down: 45° runs up and right
    const rising = run(motionBlur, dot(21, 21, 10, 10), { angle: 45, blurDistance: 8 })
    expect(at(rising, 12, 8)[0]).toBeLessThan(255)
    expect(at(rising, 8, 8)).toEqual([255, 255, 255, 255])
    expect(at(rising, 12, 12)).toEqual([255, 255, 255, 255])
  })

  it("motion blur's cost does not grow with its distance", () => {
    /** the source reads per pixel at `blurDistance` and `angle` */
    const reads = (blurDistance: number, angle: number) => {
      const src = dot(120, 90, 60, 45)
      let count = 0
      const data = new Proxy(src.data, {
        get(target, key) {
          if (typeof key === 'string' && /^\d+$/.test(key)) count++
          const value = Reflect.get(target, key) as unknown
          return typeof value === 'function' ? value.bind(target) : value
        },
      })
      run(motionBlur, { ...src, data }, { angle, blurDistance })
      return count / (120 * 90)
    }
    for (const angle of [0, 30, 90, -135])
      expect(reads(200, angle)).toBeLessThan(3 * reads(10, angle))
  })

  it('high pass turns flat areas grey and keeps the edges', () => {
    const out = run(highPass, halves(40, 10), { radius: 3 })
    expect(at(out, 2, 5)).toEqual([128, 128, 128, 255])
    expect(at(out, 37, 5)).toEqual([128, 128, 128, 255])
    expect(at(out, 19, 5)[0]).toBeLessThan(100)
    expect(at(out, 20, 5)[0]).toBeGreaterThan(156)
  })

  it('median removes a speck and keeps an edge', () => {
    expect(at(run(median, dot(9, 9, 4, 4), { radius: 1 }), 4, 4)).toEqual([255, 255, 255, 255])
    const edge = run(median, halves(20, 9), { radius: 2 })
    expect(at(edge, 9, 4)).toEqual([0, 0, 0, 255])
    expect(at(edge, 10, 4)).toEqual([255, 255, 255, 255])
  })

  it('emboss lights edges from its angle on grey', () => {
    const lit = run(emboss, halves(20, 9), { angle: 0, embossHeight: 1 })
    // flat areas mid grey; the light from the right brightens the edge's dark-to-light step
    expect(at(lit, 3, 4)).toEqual([128, 128, 128, 255])
    expect(at(lit, 16, 4)).toEqual([128, 128, 128, 255])
    expect(at(lit, 9, 4)[0]).toBe(255)
    const shade = run(emboss, halves(20, 9), { angle: 180, embossHeight: 1 })
    expect(at(shade, 9, 4)[0]).toBe(0)
  })

  it('find edges makes flat areas white and edges dark', () => {
    const out = run(findEdges, halves(20, 9))
    expect(at(out, 3, 4)).toEqual([255, 255, 255, 255])
    expect(at(out, 16, 4)).toEqual([255, 255, 255, 255])
    expect(at(out, 9, 4)[0]).toBeLessThan(50)
    expect(findEdges.fields).toEqual([])
  })

  it('the further filters are Filter menu rows and image_apply ops; find edges acts at once', async () => {
    const { $, doc } = mountEditor({ doc: new PictureDoc(20, 9, halves(20, 9)), packs: [filters] })
    await clickMenu($, 'filter')
    for (const id of NEW) expect($(`[data-pe-command-${id}]`), id).not.toBeNull()
    expect($('[data-pe-command-motionBlur]')!.textContent).toContain('…')
    expect($('[data-pe-command-findEdges]')!.textContent).not.toContain('…')
    ;($('[data-pe-command-findEdges]') as HTMLElement).click()
    await vi.waitFor(() => expect(doc.history.steps.map((s) => s.label)).toEqual(['findEdges']))
    expect(at(doc.layers[0]!.pixels, 3, 4)).toEqual([255, 255, 255, 255])
    expect($('[data-pe-dialog]')).toBeNull()
    await press('Escape')
    // the agent: every one an op of the filter group
    expect(FILTERS.map((f) => f.name)).toEqual(expect.arrayContaining(NEW))
    const body = imageOpCatalogBody()
    for (const id of NEW) expect(body.ops.find((e) => e.op === id)?.group, id).toBe('filter')
    const agent = new PictureDoc(20, 9, halves(20, 9))
    await applyImageOps(agent, [
      { op: 'median', radius: 2 },
      { op: 'highPass', radius: 2 },
    ])
    expect(at(agent.layers[0]!.pixels, 3, 4)).toEqual([128, 128, 128, 255])
    const bad = await applyImageOps(agent, [{ op: 'motionBlur', blurDistance: 500 }])
    expect(bad).toMatchObject({ failure: { error: expect.stringMatching(/blurDistance/) } })
  })
})
