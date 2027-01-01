// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Smooth Skin and Replace Sky (docs/spec/image-editor.md, Smooth Skin and Replace Sky). The
// pictures are drawn here.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyImageOps } from '../src/agent'
import { PictureDoc } from '../src/doc'
import smoothSkin from '../src/filters/smooth-skin'
import { filters } from '../src/packs/filters'
import { drawSky, SKY_IDS } from '../src/photo/skies'
import { skyMask } from '../src/photo/sky-mask'
import { smoothedSkin } from '../src/photo/smooth-skin'
import { blank, type Pixels } from '../src/pixels'
import { at, boxMask, clickMenu, found, mountEditor, solid, stubBrowser } from './harness'

vi.mock('../src/codec', async (original) => ({
  ...(await original<typeof import('../src/codec')>()),
  decode: async () => ({ pixels: solid(40, 30, [200, 40, 160, 255]), mime: 'image/png' }),
}))

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

const W = 160
const H = 120
/** the land's first row */
const LAND = 80

function draw(paint: (x: number, y: number) => number[]): Pixels {
  const p = blank(W, H)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) p.data.set([...paint(x, y), 255], (y * W + x) * 4)
  return p
}
/** −1 to 1, another at each pixel, the same on every run */
const grain = (x: number, y: number) => ((x * 7919 + y * 104729 + x * y * 31) % 201) / 100 - 1

/** leaves: 3 px dots with 5 px gaps in a crown that stands on the land */
const leaf = (x: number, y: number) =>
  y >= LAND || (x >= 90 && x < 130 && y >= 40 && (x % 8 < 3 || y % 8 < 3))

const landscape = () =>
  draw((x, y) => {
    if (leaf(x, y)) return [70, 75, 35].map((v) => v + 25 * grain(x, y))
    return [110 + y, 160 + y / 2, 235]
  })

/** skin with soft blotches 8 px wide, pores of a pixel, and a dark brow's edge at y = 60 */
const face = (tone: number[]) =>
  draw((x, y) => {
    if (y >= 60 && y < 70) return [40, 28, 24]
    const blotch = 9 * Math.sin(x / 2.5) * Math.sin(y / 2.5)
    return tone.map((v) => v + blotch + 5 * grain(x, y))
  })

/** the mean of each 4 × 4 block's green in [x0, x1) × [y0, y1), how far they spread */
function unevenness(p: Pixels): number {
  const means: number[] = []
  for (let y = 12; y < 48; y += 4)
    for (let x = 12; x < W - 12; x += 4) {
      let sum = 0
      for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) sum += at(p, x + i, y + j)[1]!
      means.push(sum / 16)
    }
  const mean = means.reduce((a, b) => a + b) / means.length
  return Math.sqrt(means.reduce((a, v) => a + (v - mean) ** 2, 0) / means.length)
}
/** the mean step between neighbours: the pores */
function pores(p: Pixels): number {
  let sum = 0
  for (let y = 12; y < 48; y++)
    for (let x = 12; x < W - 12; x++) sum += Math.abs(at(p, x + 1, y)[1]! - at(p, x, y)[1]!)
  return sum / (36 * (W - 24))
}

function smoothed(src: Pixels, amount = 100): Pixels {
  const out = blank(W, H)
  smoothSkin.render({ amount, size: 2 })(src, out)
  return out
}
const labels = (doc: PictureDoc) => doc.history.steps.map((s) => s.label)

async function openRow($: (selector: string) => Element | null, id: string) {
  await clickMenu($, 'filter')
  await fireEvent.click($(`[data-pe-command-${id}]`)!)
}

describe('Smooth Skin', () => {
  it('smooth skin evens out blotches on light and dark skin and keeps pores and edges', () => {
    for (const tone of [
      [226, 178, 150],
      [120, 78, 58],
    ]) {
      const src = face(tone)
      const out = smoothed(src)
      expect(unevenness(out)).toBeLessThan(unevenness(src) * 0.6)
      expect(pores(out)).toBeGreaterThan(pores(src) * 0.75)
      // the brow stays as dark, up to its edge
      expect(Math.abs(at(out, 80, 61)[1]! - at(src, 80, 61)[1]!)).toBeLessThan(8)
    }
  })

  it('smooth skin leaves what has no skin colour alone', () => {
    const src = face([90, 140, 200])
    const out = smoothed(src)
    expect(unevenness(out)).toBeCloseTo(unevenness(src), 1)
    expect(Math.max(...smoothedSkin(src, 2).data.filter((_, i) => i % 4 === 3))).toBeLessThan(10)
  })

  it('Smooth Skin adds a layer with the skin as its mask, as the preview shows it, in one step', async () => {
    const src = face([226, 178, 150])
    const { $, doc, edit } = mountEditor({ doc: new PictureDoc(W, H, src), packs: [filters] })
    await openRow($, 'smoothSkin')
    await fireEvent.click(await found($, '[data-pe-dialog] [data-pe-adjust-ok]'))
    await waitFor(() => expect(labels(doc)).toEqual(['smoothSkin']))
    expect(doc.layers).toHaveLength(2)
    const layer = doc.layers[1]!
    expect([layer.name, layer.opacity, !!layer.mask]).toEqual(['Smooth Skin', 0.6, true])
    expect(doc.active).toBe(1)
    // the picture's own pixels stay, and together they look as the filter's own answer
    expect(doc.layers[0]!.pixels.data).toEqual(src.data)
    const want = blank(W, H)
    smoothSkin.render(smoothSkin.defaults() as never)(src, want)
    const shown = doc.flatten()
    let off = 0
    for (let i = 0; i < want.data.length; i++)
      off = Math.max(off, Math.abs(want.data[i]! - shown.data[i]!))
    expect(off).toBeLessThanOrEqual(2)
    await edit(() => doc.undo())
    expect(doc.layers).toHaveLength(1)
  })

  it('on a layer that is not plain Smooth Skin changes the pixels', async () => {
    const doc = new PictureDoc(W, H, face([226, 178, 150]))
    doc.layers[0]!.opacity = 0.5
    const { $ } = mountEditor({ doc, packs: [filters] })
    await openRow($, 'smoothSkin')
    await fireEvent.click(await found($, '[data-pe-dialog] [data-pe-adjust-ok]'))
    await waitFor(() => expect(labels(doc)).toEqual(['smoothSkin']))
    expect(doc.layers).toHaveLength(1)
    expect(unevenness(doc.layers[0]!.pixels)).toBeLessThan(unevenness(face([226, 178, 150])))
  })
})

describe('Replace Sky', () => {
  it('the sky is found to its edge, through the gaps of a tree', () => {
    const mask = skyMask(landscape())!
    let wrong = 0
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) if (mask[y * W + x]! > 127 === leaf(x, y)) wrong++
    expect(wrong / (W * H)).toBeLessThan(0.02)
    expect(mask[10 * W + 20]).toBe(255)
    expect(mask[110 * W + 20]).toBe(0)
    // a gap in the crown, and the leaf beside it
    expect(mask[45 * W + 101]).toBeGreaterThan(200)
    expect(mask[45 * W + 97]).toBeLessThan(60)
  })

  it('a lawn, a dark room and a picture without a smooth top have no sky', () => {
    expect(skyMask(draw((x, y) => [60, 140, 50].map((v) => v + 3 * grain(x, y))))).toBeNull()
    expect(skyMask(draw((_, y) => (y < 80 ? [18, 14, 12] : [120, 90, 60])))).toBeNull()
    expect(skyMask(draw((x, y) => [120, 120, 120].map((v) => v + 100 * grain(x, y))))).toBeNull()
  })

  it('the drawn skies are the same on every run and lighter at the horizon', () => {
    for (const id of SKY_IDS) {
      const sky = drawSky(id, 90, 60)
      expect(drawSky(id, 90, 60).data).toEqual(sky.data)
      const light = (y: number) => {
        let sum = 0
        for (let x = 0; x < 90; x++) sum += at(sky, x, y)[0]! + at(sky, x, y)[1]!
        return sum
      }
      expect(light(58), id).toBeGreaterThan(light(1))
    }
  })

  it('Replace Sky adds a group with the land’s tone and the masked sky, in one step', async () => {
    const src = landscape()
    const { $, doc, edit } = mountEditor({ doc: new PictureDoc(W, H, src), packs: [filters] })
    await openRow($, 'replaceSky')
    await fireEvent.click(await found($, '[data-pe-dialog] [data-pe-sky="sunset"]'))
    await fireEvent.click($('[data-pe-dialog] [data-pe-adjust-ok]')!)
    await waitFor(() => expect(labels(doc)).toEqual(['replaceSky']))
    const [picture, tone, sky, group] = doc.layers
    expect(doc.layers.map((l) => l.kind ?? 'pixels')).toEqual([
      'pixels',
      'adjustment',
      'pixels',
      'group',
    ])
    expect([tone!.parent, sky!.parent]).toEqual([group!.id, group!.id])
    expect([group!.name, sky!.name]).toEqual(['Replace Sky', 'Sunset'])
    expect(picture!.pixels.data).toEqual(src.data)
    expect(at(sky!.mask!.pixels, 20, 10)[0]).toBe(255)
    expect(at(sky!.mask!.pixels, 20, 110)[0]).toBe(0)
    // the sky changed, the land only a little
    const shown = doc.flatten()
    const change = (x: number, y: number) =>
      at(shown, x, y).reduce((sum, v, c) => sum + Math.abs(v - at(src, x, y)[c]!), 0)
    expect(change(20, 10)).toBeGreaterThan(60)
    expect(change(20, 110)).toBeLessThan(40)
    await edit(() => doc.undo())
    expect(doc.layers).toHaveLength(1)
  })

  it('Replace Sky without a sky says so, opens nothing and changes nothing', async () => {
    const lawn = draw((x, y) => [60, 140, 50].map((v) => v + 3 * grain(x, y)))
    const { $, doc } = mountEditor({ doc: new PictureDoc(W, H, lawn), packs: [filters] })
    await openRow($, 'replaceSky')
    await waitFor(() =>
      expect(document.body.textContent).toContain('No sky was found in this picture.'),
    )
    expect($('[data-pe-dialog]')).toBeNull()
    expect(doc.layers).toHaveLength(1)
    expect(doc.history.steps).toHaveLength(0)
  })

  it('the dialog previews a sky, Cancel leaves the picture, OK adds the layers, and a picture of the user’s own is taken', async () => {
    const { $, doc } = mountEditor({ doc: new PictureDoc(W, H, landscape()), packs: [filters] })
    const drawn = vi.spyOn(doc, 'flattenBox')
    const seen = () => drawn.mock.results.at(-1)?.value as Pixels | undefined
    await openRow($, 'replaceSky')
    const clouds = await found($, '[data-pe-dialog] [data-pe-sky="clouds"]')
    expect(clouds.getAttribute('aria-pressed')).toBe('true')
    await waitFor(() => expect(at(seen()!, 20, 10)).not.toEqual([120, 165, 235, 255]))
    expect(doc.layers).toHaveLength(1)
    await fireEvent.click($('[data-pe-dialog] .pe-adjust-actions button:nth-of-type(2)')!)
    await waitFor(() => expect($('[data-pe-dialog]')).toBeNull())
    expect([doc.layers.length, doc.history.steps.length]).toEqual([1, 0])

    await openRow($, 'replaceSky')
    const input = await found<HTMLInputElement>($, '[data-pe-dialog] [data-pe-sky-file]')
    const file = new File(['x'], 'Evening.png', { type: 'image/png' })
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    await fireEvent.change(input)
    await waitFor(() => expect($('.pe-sky-name')?.textContent).toBe('Evening'))
    await fireEvent.click($('[data-pe-dialog] [data-pe-adjust-ok]')!)
    await waitFor(() => expect(labels(doc)).toEqual(['replaceSky']))
    expect(doc.layers[2]!.name).toBe('Evening')
    expect(at(doc.flatten(), 20, 10)).toEqual([200, 40, 160, 255])
  })
})

describe('the ops', () => {
  it('smoothSkin and replaceSky are ops that add the same layers, and replaceSky is rejected without a sky', async () => {
    const env = {
      library: async () => ({ pixels: solid(40, 30, [200, 40, 160, 255]), title: 'Dusk' }),
    }
    const doc = new PictureDoc(W, H, face([226, 178, 150]))
    doc.selection = boxMask(W, H, [0, 0, 80, H])
    await applyImageOps(doc, [{ op: 'smoothSkin', amount: 40 }], env)
    expect(doc.layers.map((l) => l.opacity)).toEqual([1, 0.4])
    // the selection limits the mask
    expect(at(doc.layers[1]!.mask!.pixels, 40, 20)[0]).toBeGreaterThan(200)
    expect(at(doc.layers[1]!.mask!.pixels, 120, 20)[0]).toBe(0)
    expect(doc.history.steps).toHaveLength(1)
    const lawn = new PictureDoc(W, H, solid(W, H, [60, 140, 50, 255]))
    expect(await applyImageOps(lawn, [{ op: 'replaceSky' }], env)).toMatchObject({
      failure: { error: /no sky was found in #0: nothing changed/ },
    })
    expect(lawn.layers).toHaveLength(1)

    const view = new PictureDoc(W, H, landscape())
    await applyImageOps(view, [{ op: 'replaceSky', picture: 'dusk' }], env)
    expect(view.layers.map((l) => l.name)).toEqual(['Background', 'Levels', 'Dusk', 'Replace Sky'])
    expect(at(view.flatten(), 20, 10)).toEqual([200, 40, 160, 255])
    expect(view.history.steps).toHaveLength(1)
  })
})
