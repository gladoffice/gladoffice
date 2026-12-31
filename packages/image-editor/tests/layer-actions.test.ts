// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Layers column's buttons and clicks (docs/spec/image-editor.md, Layers and Layer model):
// move up and down, delete, opacity, Add image as layer, Ctrl/⌘-click for a selection, the
// mask thumbnail's clicks, and New adjustment layer's rows, each checked on the document.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { encodeTga } from '../src/formats/tga'
import { PictureDoc } from '../src/doc'
import * as model from '../src/layers/model'
import { at, boxMask, mountEditor, press, solid, stubBrowser } from './harness'

// the format worker's answers, on the page (jsdom has no Worker)
vi.mock('../src/formats/run', async () => ({
  runFormat: (await import('../src/formats/formats.worker')).answer,
}))

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

/** a white background and a 'Top' layer with a red square at [10, 5, 20, 15) */
function twoLayers(): PictureDoc {
  const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
  const top = solid(40, 30, [0, 0, 0, 0])
  for (let y = 5; y < 15; y++)
    for (let x = 10; x < 20; x++) top.data.set([255, 0, 0, 255], (y * 40 + x) * 4)
  doc.addLayer(top, 'Top')
  return doc
}

const button = (root: HTMLElement, label: string) =>
  root.querySelector<HTMLButtonElement>(`.pe-layer-actions button[aria-label="${label}"]`)!

describe('the Layers column', () => {
  it('Move up and Move down reorder the active layer, Delete layer removes it, each one undo step', async () => {
    const doc = twoLayers()
    doc.addLayer(solid(40, 30, [0, 0, 255, 255]), 'Blue')
    const { edit, root } = mountEditor({ doc })
    await edit(() => (doc.active = 1))
    doc.onChange?.()
    await waitFor(() => expect(button(root, 'Move up')).not.toBeNull())
    await fireEvent.click(button(root, 'Move up'))
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'Blue', 'Top'])
    expect(doc.active).toBe(2)
    await fireEvent.click(button(root, 'Move down'))
    await fireEvent.click(button(root, 'Move down'))
    expect(doc.layers.map((l) => l.name)).toEqual(['Top', 'Background', 'Blue'])
    expect(doc.active).toBe(0)
    await edit(() => doc.undo())
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'Top', 'Blue'])
    await edit(() => (doc.active = 2))
    doc.onChange?.()
    await fireEvent.click(button(root, 'Delete layer'))
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'Top'])
    await edit(() => doc.undo())
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'Top', 'Blue'])
  })

  it("the opacity field sets the active layer's opacity in one undo step", async () => {
    const doc = twoLayers()
    const { edit, root } = mountEditor({ doc })
    // the slider field loads right after the first paint (Budgets)
    const field = await waitFor(() => {
      const found = root.querySelector<HTMLInputElement>('[data-pe-opacity-field]')
      expect(found).not.toBeNull()
      return found!
    })
    await fireEvent.input(field, { target: { value: '40' } })
    expect(doc.layers[1]!.opacity).toBe(1)
    await fireEvent.change(field)
    expect(doc.layers[1]!.opacity).toBe(0.4)
    // half-covered red over white
    expect(at(doc.flatten(), 12, 8)).toEqual([255, 153, 153, 255])
    expect(doc.history.steps.at(-1)!.label).toBe('stepLayerOpacity')
    await edit(() => doc.undo())
    expect(doc.layers[1]!.opacity).toBe(1)
  })

  it('Add image as layer puts the chosen picture, fitted, on a new layer in one undo step', async () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    const file = new File([encodeTga(solid(80, 60, [0, 255, 0, 255])).slice()], 'green.tga')
    const { edit, root, component } = mountEditor({ doc, openPicture: async () => file })
    await fireEvent.click(button(root, 'Add image as layer'))
    await component.enqueue(() => {})
    expect(doc.layers).toHaveLength(2)
    expect(at(doc.layers[1]!.pixels, 20, 15)).toEqual([0, 255, 0, 255])
    expect([doc.layers[1]!.pixels.width, doc.layers[1]!.pixels.height]).toEqual([40, 30])
    expect(doc.history.steps.at(-1)!.label).toBe('addPicture')
    await edit(() => doc.undo())
    expect(doc.layers).toHaveLength(1)
    // without a host picker there is no button
    document.body.innerHTML = ''
    const plain = mountEditor()
    expect(
      plain.root.querySelector('.pe-layer-actions button[aria-label="Add image as layer"]'),
    ).toBeNull()
  })

  it("Ctrl/⌘-click on a layer's thumbnail selects its opaque pixels", async () => {
    const doc = twoLayers()
    const { edit, root } = mountEditor({ doc })
    await fireEvent.click(root.querySelector('[data-pe-layer="1"] [data-pe-layer-thumb]')!, {
      ctrlKey: true,
    })
    expect(doc.selection![8 * 40 + 12]).toBe(255)
    expect(doc.selection![0]).toBe(0)
    // the active layer stays
    expect(doc.active).toBe(1)
    await edit(() => (doc.active = 1))
    await fireEvent.click(root.querySelector('[data-pe-layer="0"] [data-pe-layer-thumb]')!, {
      metaKey: true,
    })
    expect(doc.selection!.every((v) => v === 255)).toBe(true)
  })
})

describe('the full Layers panel', () => {
  it('the mask thumbnail: a click targets the mask, Shift-click turns it off, Alt-click shows it alone, Ctrl-click selects it', async () => {
    const doc = twoLayers()
    model.install(doc)
    doc.selection = boxMask(40, 30, [0, 0, 20, 30])
    model.addMask(doc)
    doc.selection = null
    doc.target = 'pixels'
    const { root, $ } = mountEditor({ doc })
    await waitFor(() => expect($('[data-pe-mask-thumb]')).not.toBeNull(), { timeout: 10_000 })
    await fireEvent.click($('[data-pe-mask-thumb]')!)
    expect(doc.target).toBe('mask')
    await fireEvent.click($('[data-pe-mask-thumb]')!, { shiftKey: true })
    expect(doc.layers[1]!.mask!.visible).toBe(false)
    await fireEvent.click($('[data-pe-mask-thumb]')!, { shiftKey: true })
    expect(doc.layers[1]!.mask!.visible).toBe(true)
    await fireEvent.click($('[data-pe-mask-thumb]')!, { altKey: true })
    expect(model.maskAlone(doc)).toBe(doc.layers[1])
    await fireEvent.click($('[data-pe-mask-thumb]')!, { altKey: true })
    expect(model.maskAlone(doc)).toBeUndefined()
    await fireEvent.click($('[data-pe-mask-thumb]')!, { ctrlKey: true })
    expect(doc.selection![5 * 40 + 5]).toBe(255)
    expect(doc.selection![5 * 40 + 30]).toBe(0)
    // Ctrl-click on the layer's thumbnail: its alpha
    await fireEvent.click(root.querySelector('[data-pe-layer="1"] [data-pe-layer-thumb]')!, {
      ctrlKey: true,
    })
    expect(doc.selection![8 * 40 + 12]).toBe(255)
    expect(doc.selection![8 * 40 + 25]).toBe(0)
  })

  it('Ctrl+Shift+G ungroups: the layers keep their order and pixels, and undo brings the group back', async () => {
    const doc = twoLayers()
    model.install(doc)
    model.groupLayer(doc, 'Group')
    const { edit, $ } = mountEditor({ doc, packs: [(await import('../src/packs/layers')).layers] })
    await waitFor(() => expect($('[data-pe-full-layers]')).not.toBeNull(), { timeout: 10_000 })
    const look = [...doc.flatten().data]
    await press('g', { ctrlKey: true, shiftKey: true })
    await waitFor(() => expect(doc.layers.some((l) => l.kind === 'group')).toBe(false))
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'Top'])
    expect(doc.layers[1]!.parent).toBeUndefined()
    expect([...doc.flatten().data]).toEqual(look)
    expect(doc.history.steps.at(-1)!.label).toBe('ungroupLayers')
    await edit(() => doc.undo())
    expect(doc.layers.some((l) => l.kind === 'group')).toBe(true)
  })
})

describe('New adjustment layer', () => {
  it('every row adds its adjustment layer; a dialog one keeps it on OK and takes it back on Cancel', async () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, [180, 60, 40, 255]))
    const { $ } = mountEditor({ doc })
    const open = async () => {
      await fireEvent.click($('[data-pe-new-adjustment]')!)
      await waitFor(() => expect($('[data-pe-menu="adjustment"]')).not.toBeNull())
    }
    // Desaturate and Invert colors: no dialog, the layer at once
    await open()
    await fireEvent.click($('[data-pe-adjustment-desaturate]')!)
    await waitFor(() => expect(doc.layers).toHaveLength(2))
    expect(doc.layers[1]!.adjustment!.id).toBe('desaturate')
    const [r, g, b] = at(doc.flatten(), 5, 5)
    expect([r, g]).toEqual([b, b])
    expect(at(doc.layers[0]!.pixels, 5, 5)).toEqual([180, 60, 40, 255])
    // Curves: the layer and its dialog; Escape takes it back, OK keeps it
    await open()
    await fireEvent.click($('[data-pe-adjustment-curves]')!)
    await waitFor(() => expect($('[data-pe-dialog]')).not.toBeNull())
    expect(doc.layers).toHaveLength(3)
    expect(doc.layers[2]!.adjustment!.id).toBe('curves')
    await press('Escape')
    await waitFor(() => expect(doc.layers).toHaveLength(2))
    await open()
    await fireEvent.click($('[data-pe-adjustment-curves]')!)
    await waitFor(() => expect($('[data-pe-dialog]')).not.toBeNull())
    await press('Enter')
    await waitFor(() => expect($('[data-pe-dialog]')).toBeNull())
    expect(doc.layers.map((l) => l.adjustment?.id)).toEqual([undefined, 'desaturate', 'curves'])
    // the others: each row its own kind
    for (const id of ['hueSaturation', 'brightnessContrast', 'invertColors']) {
      await open()
      await fireEvent.click($(`[data-pe-adjustment-${id}]`)!)
      await waitFor(() => expect(doc.layers.at(-1)!.adjustment?.id, id).toBe(id))
      if ($('[data-pe-dialog]')) await press('Enter')
    }
    expect(doc.layers).toHaveLength(6)
  })
})
