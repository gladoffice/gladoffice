// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Remove Scratches & Dust's Smart fill (docs/spec/image-editor.md, Blur Background and Remove
// Scratches & Dust, Smart fill of the marks), with a stand-in for the model.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AI_SIZE, fillMarksByAi, MARK_CELL, type RunModel } from '../src/ai-fill'
import { PictureDoc } from '../src/doc'
import removeScratches from '../src/filters/remove-scratches'
import { filtered, smartFiltered } from '../src/filters/run'
import { filters } from '../src/packs/filters'
import { inpaint } from '../src/patchmatch'
import { findDefects, usePatchFill } from '../src/photo/scratches'
import type { Pixels } from '../src/pixels'
import { damage, PH, psnr, PW, scene } from './damaged-photo'
import { clickMenu, mountEditor, stubBrowser } from './harness'

const pack = { shipped: true }
vi.mock('@gladoffice/cutout/folder', () => ({
  aiFillShipped: () => pack.shipped,
  colorizeShipped: () => true,
  denoiseShipped: () => true,
  modelFolder: () => 'https://example.test/cutout/abc/',
  ortFolder: () => 'https://example.test/ort/def/',
}))
vi.mock('@gladoffice/heavy-files/native-page', () => ({ serveNativeOnnx: () => {} }))
// the editor's OK has no stand-in of its own: the page's AI fill is replaced
const page = { fill: undefined as RunModel | undefined }
vi.mock('../src/ai-fill', async (actual) => {
  const real = await actual<typeof import('../src/ai-fill')>()
  return {
    ...real,
    fillMarksByAi: (...[p, mask, run, progress, signal]: Parameters<typeof real.fillMarksByAi>) =>
      real.fillMarksByAi(p, mask, run ?? page.fill, progress, signal),
  }
})

usePatchFill(inpaint)
beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  pack.shipped = true
  page.fill = undefined
})

const GREEN = [0, 255, 0]

/** a stand-in model: paints its hole (mask 0) pure green, keeps the rest; counts its holes */
function greenModel() {
  const holes: number[] = []
  const run: RunModel = async ({ size, image, mask }) => {
    const out = new Uint8Array(image)
    let hole = 0
    for (let q = 0; q < size * size; q++)
      if (!mask[q]) {
        hole++
        out[q] = 0
        out[size * size + q] = 255
        out[2 * size * size + q] = 0
      }
    holes.push(hole)
    return out
  }
  return { run, holes }
}

const copy = (p: Pixels): Pixels => ({ ...p, data: p.data.slice() })
const values = (more: Record<string, unknown> = {}) =>
  ({ ...removeScratches.defaults(), ...more }) as never
const OPTIONS = { defects: 'dustAndScratches', sensitivity: 50, maxSize: 6 } as const
const rgb = (p: Pixels, q: number) => Array.from(p.data.subarray(q * 4, q * 4 + 3))

describe('Remove Scratches & Dust: Smart fill', () => {
  const clean = scene()
  const { damaged } = damage(clean)

  it('marksOnly answers the marks as the alpha of the picture', async () => {
    const out = await filtered(removeScratches, values({ marksOnly: true }), damaged)
    const found = findDefects(damaged, OPTIONS)
    expect(found.some(Boolean)).toBe(true)
    for (let q = 0; q < found.length; q++) {
      expect(out.data[q * 4 + 3]).toBe(found[q] ? 255 : 0)
      expect(rgb(out, q)).toEqual(rgb(damaged, q))
    }
  })

  it("the Smart fill fills every mark at full size, cell by cell, writing only the cell's marks", async () => {
    const [w, h] = [1000, 600]
    const p: Pixels = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(200) }
    const mask = new Uint8Array(w * h)
    // a 2 px scratch across the first two cells of the top row, and one speck in the last cell
    for (let x = 100; x < 700; x++) mask[50 * w + x] = mask[51 * w + x] = 1
    for (let y = 500; y < 504; y++) for (let x = 900; x < 904; x++) mask[y * w + x] = 1
    const { run, holes } = greenModel()
    const shares: number[] = []
    await fillMarksByAi(p, mask, run, (s) => shares.push(s))
    // three cells hold marks (two for the scratch, one for the speck), each one model run
    expect(Math.ceil(w / MARK_CELL) * Math.ceil(h / MARK_CELL)).toBe(6)
    // at full size, never scaled: each hole is the window's marks (every one of them, not only
    // the cell's) grown by the model mask's one pixel. The first window is x 0–512 (the scratch's
    // 412 px, cut by the window's right edge), the second x 320–832 (380 px, cut by its left)
    expect(holes).toEqual([413 * 4, 381 * 4, 6 * 6])
    let wrong = 0
    for (let q = 0; q < w * h; q++) {
      const want = mask[q] ? GREEN : [200, 200, 200]
      if (
        p.data[q * 4] !== want[0] ||
        p.data[q * 4 + 1] !== want[1] ||
        p.data[q * 4 + 2] !== want[2]
      )
        wrong++
    }
    expect(wrong).toBe(0)
    expect(shares.at(-1)).toBe(1)
  })

  it('with the inpaint pack OK fills the marks with the Smart fill model', async () => {
    const { run, holes } = greenModel()
    const progress: number[] = []
    const out = await smartFiltered(
      removeScratches,
      values(),
      damaged,
      undefined,
      (s) => progress.push(s),
      run,
    )
    const found = findDefects(damaged, OPTIONS)
    // a picture smaller than the model is scaled to it and back, so the green is a little mixed
    const greenish = ([r, g, b]: number[]) => r! < 60 && g! > 200 && b! < 60
    for (let q = 0; q < found.length; q++)
      if (found[q]) expect(greenish(rgb(out, q))).toBe(true)
      else expect(rgb(out, q)).toEqual(rgb(damaged, q))
    expect(holes).toHaveLength(1)
    expect(progress.at(-1)).toBe(1)
    // the dialog's OK goes the same way, as one undo step
    page.fill = greenModel().run
    const { $, doc } = mountEditor({ doc: new PictureDoc(PW, PH, copy(damaged)), packs: [filters] })
    await clickMenu($, 'filter')
    await fireEvent.click($('[data-pe-command-removeScratches]')!)
    await waitFor(() => expect($('[data-pe-dialog] [data-pe-adjust-ok]')).not.toBeNull())
    await fireEvent.click($('[data-pe-dialog] [data-pe-adjust-ok]')!)
    await waitFor(() => expect(doc.history.steps.map((s) => s.label)).toEqual(['removeScratches']))
    const q = found.indexOf(1)
    expect(greenish(rgb(doc.layer.pixels, q))).toBe(true)
  })

  it('without the pack, or when the model fails, OK fills with the Content-aware fill', async () => {
    const patch = await filtered(removeScratches, values(), damaged)
    expect(psnr(patch, clean)).toBeGreaterThan(psnr(damaged, clean) + 4)
    pack.shipped = false
    const { run, holes } = greenModel()
    expect(
      (await smartFiltered(removeScratches, values(), damaged, undefined, undefined, run)).data,
    ).toEqual(patch.data)
    expect(holes).toHaveLength(0)
    pack.shipped = true
    const failing: RunModel = async () => {
      throw new Error('no backend could open the model')
    }
    expect(
      (await smartFiltered(removeScratches, values(), damaged, undefined, undefined, failing)).data,
    ).toEqual(patch.data)
  })

  it('a Cancel during the Smart fill leaves the layer as it was', async () => {
    const stop = new AbortController()
    const cancelling: RunModel = async () => {
      stop.abort()
      return new Uint8Array(3 * AI_SIZE * AI_SIZE)
    }
    const before = damaged.data.slice()
    await expect(
      smartFiltered(removeScratches, values(), damaged, stop.signal, undefined, cancelling),
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(damaged.data).toEqual(before)
  })
})
