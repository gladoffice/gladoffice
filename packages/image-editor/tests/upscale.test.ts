// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// AI Upscale & Enhance (docs/spec/image-editor.md, AI Upscale & Enhance): the dialog (mocked here)
// hands back the model's result, which goes into the picture as one undo step.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeLayer, PictureDoc } from '../src/doc'
import { select } from '../src/packs/select'
import { size } from '../src/packs/size'
import { blank, type Pixels } from '../src/pixels'
import { at, clickMenu, found, mountEditor, stubBrowser } from './harness'

/** what the mocked dialog was given and answers: the layer's colours at `scale`, all green */
const dialog = vi.hoisted(() => ({
  scale: 2 as 1 | 2 | 4,
  given: null as { width: number; height: number; maxSide: number } | null,
}))
vi.mock('@gladoffice/cutout/upscale-dialog', () => ({
  openUpscale: async (o: { pixels: Pixels; maxSide: number }) => {
    dialog.given = { width: o.pixels.width, height: o.pixels.height, maxSide: o.maxSide }
    const width = o.pixels.width * dialog.scale
    const height = o.pixels.height * dialog.scale
    const data = new Uint8ClampedArray(width * height * 4)
    for (let i = 0; i < data.length; i += 4) data.set([0, 255, 0, 255], i)
    return { scale: dialog.scale, pixels: { width, height, data } }
  },
}))

beforeEach(() => {
  stubBrowser()
  dialog.given = null
})
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

/** 4 × 3: a red layer, transparent on its right half, and a grey layer with a mask */
function picture(): PictureDoc {
  const base = blank(4, 3)
  for (let y = 0; y < 3; y++)
    for (let x = 0; x < 4; x++) base.data.set([255, 0, 0, x < 2 ? 255 : 0], (y * 4 + x) * 4)
  const doc = new PictureDoc(4, 3, base)
  const second = makeLayer(blank(4, 3), 'Layer 2')
  second.pixels.data.fill(200)
  second.mask = makeLayer(blank(4, 3), '')
  second.mask.pixels.data.fill(255)
  doc.layers.push(second)
  doc.active = 0
  return doc
}

async function upscaleFromMenu($: (s: string) => Element | null) {
  await clickMenu($, 'image')
  await fireEvent.click(await found($, '[data-pe-command-upscale]'))
}

describe('AI Upscale & Enhance', () => {
  it('upscaling 2x resizes every layer and replaces the active one in one undo step', async () => {
    dialog.scale = 2
    const doc = picture()
    const before = doc.layers.map((l) => [...l.pixels.data])
    const { $ } = mountEditor({ doc, packs: [size] })
    await upscaleFromMenu($)
    // the command and the dialog load on use
    await waitFor(() => expect(doc.width).toBe(8), { timeout: 10_000 })
    expect(dialog.given).toEqual({ width: 4, height: 3, maxSide: 4096 })
    expect([doc.width, doc.height]).toEqual([8, 6])
    // the step is named by the late string, in the user's language (English here)
    expect(doc.history.steps.map((s) => s.label)).toEqual(['AI Upscale'])
    // the active layer is the model's colours with its own alpha resized
    const active = doc.layers[0]!.pixels
    expect([active.width, active.height]).toEqual([8, 6])
    expect(at(active, 0, 0)).toEqual([0, 255, 0, 255])
    expect(at(active, 7, 5)).toEqual([0, 255, 0, 0])
    // every other pixel layer and mask is resized as Image size does
    expect([doc.layers[1]!.pixels.width, doc.layers[1]!.mask!.pixels.height]).toEqual([8, 6])
    expect(at(doc.layers[1]!.pixels, 5, 3)).toEqual([200, 200, 200, 200])
    // one undo brings back the size and every layer
    doc.undo()
    expect([doc.width, doc.height]).toEqual([4, 3])
    expect(doc.layers.map((l) => [...l.pixels.data])).toEqual(before)
  })

  it('keep size changes only the active layer', async () => {
    dialog.scale = 1
    const doc = picture()
    const second = [...doc.layers[1]!.pixels.data]
    const { $ } = mountEditor({ doc, packs: [size] })
    await upscaleFromMenu($)
    await waitFor(() => expect(doc.history.steps.length).toBe(1), { timeout: 10_000 })
    expect(doc.history.steps.map((s) => s.label)).toEqual(['AI Enhance'])
    expect([doc.width, doc.height]).toEqual([4, 3])
    // the colours are the model's; the alpha stays the layer's
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([0, 255, 0, 255])
    expect(at(doc.layers[0]!.pixels, 3, 2)).toEqual([0, 255, 0, 0])
    expect([...doc.layers[1]!.pixels.data]).toEqual(second)
  })

  it('the row is off on a group and the Crop flyout runs the same command', async () => {
    dialog.scale = 2
    const doc = picture()
    doc.layers.push({
      id: 999,
      name: 'Group',
      visible: true,
      opacity: 1,
      kind: 'group',
      pixels: blank(0, 0),
    })
    doc.active = 2
    const { $ } = mountEditor({ doc, packs: [select, size] })
    await clickMenu($, 'image')
    expect((await found<HTMLButtonElement>($, '[data-pe-command-upscale]')).disabled).toBe(true)
    await fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    doc.active = 0
    // the Crop group has a flyout for the command, which never becomes the shown tool
    const crop = $('[data-pe-group="crop"]')!
    expect(crop.getAttribute('aria-haspopup')).toBe('menu')
    await fireEvent.contextMenu(crop)
    const row = await found($, '[data-pe-flyout-command="upscale"]')
    expect(row.getAttribute('role')).toBe('menuitem')
    expect(row.textContent).toContain('AI Upscale & Enhance…')
    await fireEvent.click(row)
    await waitFor(() => expect(doc.width).toBe(8), { timeout: 10_000 })
    expect($('[data-pe-group="crop"]')!.getAttribute('data-pe-tool')).toBe('crop')
  })
})
