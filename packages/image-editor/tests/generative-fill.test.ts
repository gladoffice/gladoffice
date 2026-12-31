// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Generative fill (docs/spec/generated-pictures.md, What is stored): the answer goes on a layer
// of its own inside the selection. The provider and the canvas codecs are stand-ins.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { setAiMakes } from '@gladoffice/platform/ai-makes'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { fillLayer, fillMasks, fillRegion } from '../src/generative-fill'
import type { Pixels } from '../src/pixels'
import { at, clickMenu, mountEditor, solid, stubBrowser } from './harness'

const ai = vi.hoisted(() => ({
  ask: vi.fn(),
  encoded: [] as { width: number; height: number; data: Uint8ClampedArray }[],
  answer: null as unknown,
}))
vi.mock('@gladoffice/ai-web/picture-dialog', () => ({ askPicture: ai.ask }))
vi.mock('../src/convert', async (original) => ({
  ...(await original<typeof import('../src/convert')>()),
  encodeAs: async (p: Pixels) => {
    ai.encoded.push(p)
    return new Blob([String(ai.encoded.length)], { type: 'image/png' })
  },
}))
vi.mock('../src/codec', async (original) => ({
  ...(await original<typeof import('../src/codec')>()),
  decode: async () => ({ pixels: ai.answer }),
}))

const [W, H] = [40, 30]
const WHITE = [255, 255, 255, 255]
const RED = [255, 0, 0, 255]
beforeEach(() => {
  stubBrowser()
  setAiMakes('fill')
})
afterEach(() => {
  setAiMakes('none')
  ai.ask.mockReset()
  ai.encoded.length = 0
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

/** a selection of (10..20, 10..16), its first column half chosen, as a feathered one is */
function selected(doc: PictureDoc): Uint8Array {
  const mask = new Uint8Array(W * H)
  for (let y = 10; y < 16; y++) for (let x = 10; x < 20; x++) mask[y * W + x] = x === 10 ? 128 : 255
  doc.selection = mask
  return mask
}
const picture = () => new PictureDoc(W, H, solid(W, H, WHITE))
const row = '[data-pe-generative-fill]'

it('a fill changes no pixel outside the selection and is one layer and one undo step', async () => {
  const doc = picture()
  const mask = selected(doc)
  const { $, edit } = mountEditor({ doc })
  // larger than the part sent, as a provider's answer is, and red everywhere
  ai.answer = solid(96, 64, RED)
  ai.ask.mockImplementationOnce(async (ask: { fill(): Promise<object> }) => {
    const sent = await ask.fill()
    expect(Object.keys(sent)).toEqual(['image', 'transparent', 'white'])
    return { blob: new Blob(['x']), prompt: 'a kite', by: 'OpenAI', model: 'm' }
  })
  const before = doc.layers[0]!.pixels.data.slice()
  const steps = doc.history.canUndo
  await clickMenu($, 'edit')
  await fireEvent.click($(row)!)
  await waitFor(() => expect(doc.layers).toHaveLength(2))
  // all three pictures sent have one size
  expect(new Set(ai.encoded.map((p) => `${p.width}x${p.height}`)).size).toBe(1)
  const [below, fill] = doc.layers
  expect(fill!.name).toBe('Generative fill')
  expect(below!.pixels.data).toEqual(before)
  const flat = doc.flatten()
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const chosen = mask[y * W + x]!
      expect(at(fill!.pixels, x, y)[3], `${x}, ${y}`).toBe(chosen)
      if (!chosen) expect(at(flat, x, y)).toEqual(WHITE)
      else if (chosen === 255) expect(at(flat, x, y)).toEqual(RED)
    }
  await edit(() => doc.undo())
  expect(doc.layers).toHaveLength(1)
  expect(doc.history.canUndo).toBe(steps)
  expect(doc.layers[0]!.pixels.data).toEqual(before)
})

it('a cancelled fill leaves the picture as it was', async () => {
  const doc = picture()
  selected(doc)
  const { $ } = mountEditor({ doc })
  ai.ask.mockResolvedValueOnce(null)
  await clickMenu($, 'select')
  await fireEvent.click($(row)!)
  await waitFor(() => expect(ai.ask).toHaveBeenCalled())
  await waitFor(() => expect(doc.layers).toHaveLength(1))
  // nothing was read or encoded before the user pressed Generate
  expect(ai.encoded).toHaveLength(0)
})

it('the menu row shows only with a provider that fills', async () => {
  const doc = picture()
  const { $ } = mountEditor({ doc })
  const shown = async () => {
    await clickMenu($, 'edit')
    await waitFor(() => expect($('[data-pe-edit-fill]')).not.toBeNull())
    const found = $<HTMLButtonElement>(row)
    const state = found && { disabled: found.disabled }
    await clickMenu($, 'edit')
    return state
  }
  // without a selection it is there and disabled
  expect(await shown()).toEqual({ disabled: true })
  for (const makes of ['pictures', 'none'] as const) {
    setAiMakes(makes)
    expect(await shown()).toBeNull()
  }
})

it('the part sent is the selection with half its longer side round it, never squared', () => {
  const mask = new Uint8Array(1000 * 900)
  for (let y = 400; y < 440; y++) mask.fill(255, y * 1000 + 300, y * 1000 + 700)
  expect(fillRegion(mask, 1000, 900)).toEqual([100, 200, 900, 640])
  mask.fill(0)
  mask[0] = 1
  expect(fillRegion(mask, 1000, 900)).toEqual([0, 0, 129, 129])
  expect(fillRegion(new Uint8Array(4), 2, 2)).toBeNull()
})

it('each mask marks the selected area as its provider reads it', () => {
  const mask = new Uint8Array(W * H)
  mask[12 * W + 12] = 1
  const { transparent, white } = fillMasks(mask, W, [10, 10, 20, 20], { width: 10, height: 10 })
  expect(at(transparent, 2, 2)).toEqual([0, 0, 0, 0])
  expect(at(transparent, 3, 2)).toEqual([0, 0, 0, 255])
  expect(at(white, 2, 2)).toEqual([255, 255, 255, 255])
  expect(at(white, 3, 2)).toEqual([0, 0, 0, 255])
  // a transparent answer stays transparent
  const layer = fillLayer(solid(5, 5, [9, 9, 9, 0]), mask, W, H, [10, 10, 20, 20])
  expect(layer.data.every((v, i) => i % 4 !== 3 || v === 0)).toBe(true)
})
