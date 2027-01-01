// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Smooth Skin and Replace Sky (docs/spec/image-editor.md, Smooth Skin and Replace Sky). The
// pictures are drawn here.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyImageOps } from '../src/agent'
import { makeLayer, PictureDoc } from '../src/doc'
import { SKY_IDS } from '../src/filters/replace-sky'
import smoothSkin from '../src/filters/smooth-skin'
import { install } from '../src/layers/model'
import { filters } from '../src/packs/filters'
import { drawSky } from '../src/photo/skies'
import { skyMask } from '../src/photo/sky-mask'
import { smoothedSkin } from '../src/photo/smooth-skin'
import { blank, type Pixels } from '../src/pixels'
import { at, boxMask, clickMenu, found, mountEditor, solid, stubBrowser } from './harness'

vi.mock('../src/codec', async (original) => ({
  ...(await original<typeof import('../src/codec')>()),
  decode: async () => {
    await reading.until?.()
    return { pixels: solid(40, 30, [200, 40, 160, 255]), mime: 'image/png' }
  },
}))
/** what reading a picture file waits for */
const reading: { until?: () => Promise<void> } = {}

beforeEach(() => {
  stubBrowser()
  delete reading.until
})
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

const blueSky = (_: number, y: number) => [110 + y, 160 + y / 2, 235]
/** white and grey clouds */
const overcast = (x: number, y: number) =>
  [0, 1, 4].map((v) => 190 + v + 45 * Math.sin(x / 11 + y / 9))

const landscape = (sky = blueSky) =>
  draw((x, y) => (leaf(x, y) ? [70, 75, 35].map((v) => v + 25 * grain(x, y)) : sky(x, y)))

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
/** a document of a copy of `src`: an edit changes its own pixels */
const of = (src: Pixels) => new PictureDoc(W, H, { ...src, data: src.data.slice() })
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

  it('Smooth Skin changes the layer’s own pixels in one step', async () => {
    const src = face([226, 178, 150])
    const { $, doc, edit } = mountEditor({ doc: of(src), packs: [filters] })
    await openRow($, 'smoothSkin')
    await fireEvent.click(await found($, '[data-pe-dialog] [data-pe-adjust-ok]'))
    await waitFor(() => expect(labels(doc)).toEqual(['smoothSkin']))
    expect(doc.layers).toHaveLength(1)
    const want = blank(W, H)
    smoothSkin.render(smoothSkin.defaults() as never)(src, want)
    expect(doc.layer.pixels.data).toEqual(want.data)
    await edit(() => doc.undo())
    expect(doc.layer.pixels.data).toEqual(src.data)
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

  it('grey and white clouds are found through the gaps of a tree too', () => {
    const mask = skyMask(landscape(overcast))!
    let gaps = 0
    let missed = 0
    for (let y = 40; y < LAND; y++)
      for (let x = 90; x < 130; x++)
        if (!leaf(x, y)) {
          gaps++
          if (mask[y * W + x]! <= 127) missed++
        }
    expect(missed / gaps).toBeLessThan(0.4)
  })

  it('snow on a ridge under grey and white clouds stays land, and the clouds over it are sky', () => {
    const ridge = (x: number) => 50 + Math.round(Math.abs(x - 80) / 4)
    const mask = skyMask(
      draw((x, y) => {
        if (y < ridge(x)) return overcast(x, y)
        const snow = Math.sin(x / 5) + Math.sin(y / 4) > 0.4
        return (snow ? [225, 228, 232] : [70, 74, 78]).map((v) => v + 8 * grain(x, y))
      }),
    )!
    let wrong = 0
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) if (mask[y * W + x]! > 127 !== y < ridge(x)) wrong++
    // Detect's rough edge is 2 % off here
    expect(wrong / (W * H)).toBeLessThan(0.03)
  })

  it('a lawn, a dark room and a picture without a smooth top have no sky', () => {
    expect(skyMask(draw((x, y) => [60, 140, 50].map((v) => v + 3 * grain(x, y))))).toBeNull()
    expect(skyMask(draw((_, y) => (y < 80 ? [18, 14, 12] : [120, 90, 60])))).toBeNull()
    expect(skyMask(draw((x, y) => [120, 120, 120].map((v) => v + 100 * grain(x, y))))).toBeNull()
  })

  it('transparent space above the picture is no land: the sky under it is found', () => {
    const src = blank(W, H)
    src.data.set(landscape().data.subarray(0, (H - 5) * W * 4), 5 * W * 4)
    const mask = skyMask(src)!
    expect([2, 7, 60, 110].map((y) => mask[y * W + 20])).toEqual([0, 255, 255, 0])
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

  it('Replace Sky puts the sky in and tones the land in the layer’s own pixels in one step, as the op does', async () => {
    const src = landscape()
    // translucent rows across the horizon's sky: they are sky too, and stay as translucent
    for (let i = 40 * W * 4; i < 80 * W * 4; i += 4) src.data[i + 3] = 127
    const { $, doc, edit } = mountEditor({ doc: of(src), packs: [filters] })
    await openRow($, 'replaceSky')
    await fireEvent.click(await found($, '[data-pe-dialog] [data-pe-sky="sunset"]'))
    await fireEvent.click($('[data-pe-dialog] [data-pe-adjust-ok]')!)
    await waitFor(() => expect(labels(doc)).toEqual(['replaceSky']))
    expect(doc.layers).toHaveLength(1)
    // the sky changed, the land only a little
    const made = doc.layer.pixels
    const change = (x: number, y: number) =>
      at(made, x, y).reduce((sum, v, c) => sum + Math.abs(v - at(src, x, y)[c]!), 0)
    expect(change(20, 10)).toBeGreaterThan(60)
    expect(change(20, 60)).toBeGreaterThan(60)
    expect(change(20, 110)).toBeGreaterThan(0)
    expect(change(20, 110)).toBeLessThan(40)
    expect(at(made, 20, 60)[3]).toBe(127)
    const other = of(src)
    await applyImageOps(other, [{ op: 'replaceSky', sky: 'sunset' }])
    expect(other.layer.pixels.data).toEqual(made.data)
    await edit(() => doc.undo())
    expect(doc.layer.pixels.data).toEqual(src.data)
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

  /** chooses a picture file in the open dialog */
  async function choose($: (selector: string) => Element | null, name: string) {
    const input = await found<HTMLInputElement>($, '[data-pe-dialog] [data-pe-sky-file]')
    const files = [new File(['x'], name, { type: 'image/png' })]
    Object.defineProperty(input, 'files', { value: files, configurable: true })
    await fireEvent.change(input)
  }

  it('the newest choice wins while a picture is still read, and OK waits for it', async () => {
    /** holds the next picture file back until the answer is called */
    const held = () => {
      let read!: () => void
      const until = new Promise<void>((done) => (read = done))
      reading.until = () => until
      return read
    }
    const first = held()
    const { $, doc, edit } = mountEditor({
      doc: new PictureDoc(W, H, landscape()),
      packs: [filters],
    })
    await openRow($, 'replaceSky')
    await choose($, 'Evening.png')
    await fireEvent.click($('[data-pe-dialog] [data-pe-sky="golden"]')!)
    first()
    await new Promise((done) => setTimeout(done, 20))
    expect($('[data-pe-sky="golden"]')!.getAttribute('aria-pressed')).toBe('true')
    expect($('.pe-sky-name')).toBeNull()

    const second = held()
    await choose($, 'Evening.png')
    await fireEvent.click($('[data-pe-dialog] [data-pe-adjust-ok]')!)
    await new Promise((done) => setTimeout(done, 20))
    expect(labels(doc)).toEqual([])
    second()
    await waitFor(() => expect(labels(doc)).toEqual(['replaceSky']))
    expect(at(doc.flatten(), 20, 10)).toEqual([200, 40, 160, 255])
    expect($('[data-pe-dialog]')).toBeNull()

    // a picture that cannot be read keeps the dialog open
    await edit(() => doc.undo())
    await openRow($, 'replaceSky')
    reading.until = () => Promise.reject(new Error('not a picture'))
    await choose($, 'Broken.png')
    await fireEvent.click($('[data-pe-dialog] [data-pe-adjust-ok]')!)
    await waitFor(() => expect($('[role="alert"]')?.textContent).toBe('not a picture'))
    expect($('[data-pe-dialog]')).not.toBeNull()
    expect(at(doc.flatten(), 20, 10)).toEqual([120, 165, 235, 255])
  })

  it('the dialog previews a sky, Cancel leaves the picture, and a picture of the user’s own is taken', async () => {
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
    await choose($, 'Evening.png')
    await waitFor(() => expect($('.pe-sky-name')?.textContent).toBe('Evening'))
    await fireEvent.click($('[data-pe-dialog] [data-pe-adjust-ok]')!)
    await waitFor(() => expect(labels(doc)).toEqual(['replaceSky']))
    expect(at(doc.flatten(), 20, 10)).toEqual([200, 40, 160, 255])
  })
})

describe('the ops', () => {
  it('on a hidden or masked layer over others neither shows anything new, and no layer is added', async () => {
    for (const op of ['smoothSkin', 'replaceSky'])
      for (const how of ['hidden', 'masked']) {
        const doc = new PictureDoc(W, H, solid(W, H, [128, 128, 128, 255]))
        install(doc)
        doc.addLayer(op === 'smoothSkin' ? face([226, 178, 150]) : landscape(), 'Photo')
        if (how === 'hidden') doc.layer.visible = false
        else doc.layer.mask = makeLayer(solid(W, H, [0, 0, 0, 255]), '')
        const was = doc.layer.pixels.data.slice()
        await applyImageOps(doc, [{ op }])
        expect(doc.layers, `${op} ${how}`).toHaveLength(2)
        expect(doc.layer.pixels.data).not.toEqual(was)
        expect(at(doc.flatten(), 40, 20), `${op} ${how}`).toEqual([128, 128, 128, 255])
      }
  })

  it('smoothSkin and replaceSky are ops inside the selection, and replaceSky is rejected without a sky', async () => {
    const env = {
      library: async () => ({ pixels: solid(40, 30, [200, 40, 160, 255]), title: 'Dusk' }),
    }
    const src = face([226, 178, 150])
    const doc = of(src)
    doc.selection = boxMask(W, H, [0, 0, 80, H])
    await applyImageOps(doc, [{ op: 'smoothSkin', amount: 40, size: 2 }], env)
    const want = smoothed(src, 40)
    for (const [x, from] of [
      [40, want],
      [120, src],
    ] as const)
      expect(at(doc.layer.pixels, x, 20)).toEqual(at(from, x, 20))
    expect(at(want, 40, 20)).not.toEqual(at(src, 40, 20))
    expect(doc.history.steps).toHaveLength(1)
    const lawn = new PictureDoc(W, H, solid(W, H, [60, 140, 50, 255]))
    expect(await applyImageOps(lawn, [{ op: 'replaceSky' }], env)).toMatchObject({
      failure: { error: /no sky was found in #0: nothing changed/ },
    })
    expect(lawn.layers).toHaveLength(1)

    const view = new PictureDoc(W, H, landscape())
    view.selection = boxMask(W, H, [0, 0, 80, H])
    await applyImageOps(view, [{ op: 'replaceSky', picture: 'dusk' }], env)
    expect(at(view.flatten(), 20, 10)).toEqual([200, 40, 160, 255])
    expect(at(view.flatten(), 85, 10)).toEqual([120, 165, 235, 255])
    expect(view.history.steps).toHaveLength(1)
  })
})
