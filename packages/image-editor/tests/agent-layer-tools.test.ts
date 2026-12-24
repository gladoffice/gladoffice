// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Layer tools of image_apply (docs/spec/image-editor.md, AI → Layer tools): the lock, Fit canvas
// to content, Align, Flip of a layer, Edit shape, Rasterize, Ungroup, a selection from a layer,
// the Eyedropper as a read and Remove background by colour, each run by the editor's own code.
import { describe, expect, it } from 'vitest'
import { removeBackground } from '@gladoffice/cutout/colour'
import { applyImageOps, imageOpCatalogBody, readImage, type ApplyEnv } from '../src/agent'
import { PictureDoc } from '../src/doc'
import { fitCanvas } from '../src/size/fit'
import { drawShape } from '../src/shape/model'
import { opGroupTopics, readGuide } from '@gladoffice/platform/op-catalog'
import { at, solid } from './harness'

const ok = async (doc: PictureDoc, ops: unknown[], env: ApplyEnv = {}) => {
  const result = await applyImageOps(doc, ops, env)
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  return result
}
const refused = async (doc: PictureDoc, ops: unknown[]) => {
  const result = await applyImageOps(doc, ops)
  if (!('failure' in result)) throw new Error('not refused')
  return result.failure.error
}

const RED = [255, 0, 0, 255]
const WHITE = [255, 255, 255, 255]
const CLEAR = [0, 0, 0, 0]

/** a white 40 × 30 picture with a red 6 × 4 block at 4–10 × 4–8 on the layer above (active) */
function picture() {
  const doc = new PictureDoc(40, 30, solid(40, 30, WHITE))
  const red = solid(40, 30, CLEAR)
  for (let y = 4; y < 8; y++) for (let x = 4; x < 10; x++) red.data.set(RED, (y * 40 + x) * 4)
  doc.addLayer(red, 'red')
  return doc
}

describe('layer tools', () => {
  it('setLayer locks and unlocks a layer, and image_read shows the lock and each box', async () => {
    const doc = picture()
    await ok(doc, [{ op: 'setLayer', layer: 1, locked: true }])
    expect(doc.layers[1]!.locked).toBe(true)
    expect(doc.history.steps.at(-1)).toMatchObject({ prefix: 'AI', label: 'stepLayerLock' })
    const read = readImage(doc, 'layers')
    expect(read).toContain('#1 * "red", pixels, locked, box [4, 4, 10, 8]')
    expect(read).toContain('#0 "Background", pixels, box [0, 0, 40, 30]')
    // the dock's context read scans no pixels for the boxes
    expect(readImage(doc, undefined, { boxes: false })).not.toContain('box [')
    expect(await refused(doc, [{ op: 'fill', color: '#00ff00' }])).toMatch(/locked: unlock/)
    expect(await refused(doc, [{ op: 'setLayer', layer: 1, opacity: 50 }])).toMatch(/locked/)
    // unlocked first, so the same op may change the opacity
    await ok(doc, [{ op: 'setLayer', layer: 1, locked: false, opacity: 50 }])
    expect(doc.layers[1]).toMatchObject({ locked: false, opacity: 0.5 })
  })

  it('fitCanvas trims the transparent edges as Fit canvas to content does', async () => {
    const make = () => {
      const doc = picture()
      doc.layers.splice(0, 1)
      doc.active = 0
      return doc
    }
    const doc = make()
    expect((await ok(doc, [{ op: 'fitCanvas' }])).summary[0]).toBe('canvas fitted: 6 × 4')
    const menu = make()
    fitCanvas(menu)
    expect([doc.width, doc.height]).toEqual([menu.width, menu.height])
    expect(doc.layers[0]!.pixels.data).toEqual(menu.layers[0]!.pixels.data)
    expect(doc.history.steps.at(-1)).toMatchObject({ prefix: 'AI', label: 'fitCanvas' })
    expect((await ok(doc, [{ op: 'fitCanvas' }])).summary[0]).toMatch(/fits its content already/)
  })

  it("alignLayer aligns the layer's content to the canvas or the selection in whole pixels", async () => {
    const doc = picture()
    await ok(doc, [{ op: 'alignLayer', align: 'right' }])
    expect(readImage(doc, 'layers')).toContain('box [34, 4, 40, 8]')
    await ok(doc, [
      { op: 'alignLayer', align: 'hCenter' },
      { op: 'alignLayer', align: 'bottom' },
    ])
    // centred: (40 - 6) / 2 = 17
    expect(readImage(doc, 'layers')).toContain('box [17, 26, 23, 30]')
    expect(doc.history.steps.at(-1)).toMatchObject({ prefix: 'AI', label: 'move' })
    // to the selection's box, which stays
    await ok(doc, [
      { op: 'selectRect', x: 2, y: 2, width: 10, height: 10 },
      { op: 'alignLayer', align: 'top', layer: 1 },
      { op: 'alignLayer', align: 'left', layer: 1 },
    ])
    expect(readImage(doc, 'layers')).toContain('box [2, 2, 8, 6]')
    expect(doc.selection).not.toBeNull()
    expect(at(doc.layers[1]!.pixels, 2, 2)).toEqual(RED)
  })

  it("flipLayer mirrors the layer's content in its box, or the selection's pixels", async () => {
    const doc = picture()
    // a blue column on the block's left edge
    doc.layers[1]!.pixels.data.set([0, 0, 255, 255], (5 * 40 + 4) * 4)
    await ok(doc, [{ op: 'flipLayer', direction: 'horizontal' }])
    expect(readImage(doc, 'layers')).toContain('box [4, 4, 10, 8]')
    expect(at(doc.layers[1]!.pixels, 9, 5)).toEqual([0, 0, 255, 255])
    expect(at(doc.layers[1]!.pixels, 4, 5)).toEqual(RED)
    // the background is untouched: not the whole picture's flip
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual(WHITE)
    expect(doc.history.steps.at(-1)).toMatchObject({ prefix: 'AI', label: 'flipH' })
    // the selection's pixels only: rows 0–5 turn upside down, so the block's rows 4 and 5
    // land on rows 1 and 0, and its rows 6 and 7 stay
    await ok(doc, [
      { op: 'selectRect', x: 0, y: 0, width: 40, height: 6 },
      { op: 'flipLayer', direction: 'vertical' },
    ])
    expect(at(doc.layers[1]!.pixels, 9, 0)).toEqual([0, 0, 255, 255])
    expect(at(doc.layers[1]!.pixels, 4, 1)).toEqual(RED)
    expect(at(doc.layers[1]!.pixels, 4, 4)[3]).toBe(0)
    expect(at(doc.layers[1]!.pixels, 4, 7)).toEqual(RED)
  })

  it("editShape changes a shape layer's fill, stroke and geometry as Edit shape does", async () => {
    const doc = picture()
    await ok(doc, [
      { op: 'shapeLayer', shape: 'star', x: 0, y: 0, width: 30, height: 30, fill: '#ffcc00' },
    ])
    await ok(doc, [
      { op: 'editShape', fill: '#00ff00', stroke: '#000000', strokeWidth: 3, points: 7 },
    ])
    const layer = doc.layers[2]!
    expect(layer.shape).toMatchObject({
      fill: '#00ff00',
      stroke: { color: '#000000', width: 3 },
      geometry: { kind: 'star', points: 7 },
    })
    expect(layer.pixels.data).toEqual(drawShape(layer.shape!, 40, 30).data)
    expect(doc.history.steps.at(-1)).toMatchObject({ prefix: 'AI', label: 'editShape' })
    await ok(doc, [{ op: 'editShape', strokeAlign: 'center' }])
    expect(layer.shape!.stroke).toEqual({ color: '#000000', width: 3, align: 'center' })
    await ok(doc, [{ op: 'editShape', strokeCap: 'butt', strokeJoin: 'miter', strokeDash: [2, 1] }])
    expect(layer.shape!.stroke).toEqual({
      color: '#000000',
      width: 3,
      align: 'center',
      cap: 'butt',
      join: 'miter',
      dash: [2, 1],
    })
    await ok(doc, [{ op: 'editShape', strokeDash: [], strokeJoin: 'round' }])
    expect(layer.shape!.stroke).toEqual({
      color: '#000000',
      width: 3,
      align: 'center',
      cap: 'butt',
    })
    await ok(doc, [{ op: 'editShape', noStroke: true }])
    expect(layer.shape!.stroke).toBeNull()
    doc.undo()
    expect(layer.shape!.stroke).toMatchObject({ width: 3 })
    expect(await refused(doc, [{ op: 'editShape', radius: 4 }])).toMatch(/radius .* star/)
    expect(await refused(doc, [{ op: 'editShape', layer: 1, fill: '#000000' }])).toMatch(
      /not a shape layer/,
    )
  })

  it("move and transform keep a shape layer's geometry, as the Move tool does", async () => {
    const doc = picture()
    await ok(doc, [{ op: 'shapeLayer', shape: 'rectangle', x: 2, y: 2, width: 10, height: 6 }])
    const layer = doc.layers[2]!
    const box = () => (layer.shape?.geometry as { box?: number[] } | undefined)?.box
    // partly off the canvas and back: the shape is whole again
    await ok(doc, [{ op: 'move', dx: -8, dy: 3 }])
    expect(box()).toEqual([-6, 5, 4, 11])
    await ok(doc, [{ op: 'move', dx: 8 }])
    expect(box()).toEqual([2, 5, 12, 11])
    expect(layer.pixels.data).toEqual(drawShape(layer.shape!, 40, 30).data)
    await ok(doc, [{ op: 'transform', scaleX: 200, scaleY: 100, center: [2, 5] }])
    expect(box()!.map(Math.round)).toEqual([2, 5, 22, 11])
    doc.undo()
    expect(box()).toEqual([2, 5, 12, 11])
    // with a selection its pixels move, so the layer is rasterized, as with the Move tool
    await ok(doc, [
      { op: 'selectRect', x: 0, y: 0, width: 6, height: 30 },
      { op: 'move', dx: 1 },
    ])
    expect(layer.shape).toBeUndefined()
  })

  it("rasterizeLayer drops a shape layer's source and ungroupLayer dissolves a group", async () => {
    const doc = picture()
    await ok(doc, [{ op: 'shapeLayer', shape: 'ellipse', x: 2, y: 2, width: 20, height: 10 }])
    const pixels = doc.layers[2]!.pixels.data.slice()
    await ok(doc, [{ op: 'rasterizeLayer' }])
    expect(doc.layers[2]!.shape).toBeUndefined()
    expect(doc.layers[2]!.pixels.data).toEqual(pixels)
    expect(doc.history.steps.at(-1)).toMatchObject({ prefix: 'AI', label: 'rasterizeLayer' })
    expect(await refused(doc, [{ op: 'rasterizeLayer' }])).toMatch(/not a shape or text layer/)
    await ok(doc, [{ op: 'groupLayer', layer: 1, name: 'G' }])
    expect(doc.layers.some((l) => l.kind === 'group')).toBe(true)
    await ok(doc, [{ op: 'ungroupLayer' }])
    expect(doc.layers.some((l) => l.kind === 'group')).toBe(false)
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'red', expect.any(String)])
    expect(doc.history.steps.at(-1)).toMatchObject({ prefix: 'AI', label: 'ungroupLayers' })
    expect(await refused(doc, [{ op: 'ungroupLayer' }])).toMatch(/neither a group nor in one/)
  })

  it("selectFromLayer selects a layer's opaque pixels and keeps the active layer", async () => {
    const doc = picture()
    await ok(doc, [{ op: 'activeLayer', layer: 0 }])
    await ok(doc, [{ op: 'selectFromLayer', layer: 1 }])
    expect(doc.active).toBe(0)
    expect(readImage(doc, 'selection')).toMatch(/box \[4, 4, 10, 8\]/)
    expect(doc.history.steps.at(-1)).toMatchObject({ prefix: 'AI', label: 'loadSelection' })
    // an empty layer selects nothing rather than leaving the whole picture to the next fill
    await ok(doc, [{ op: 'addLayer' }])
    expect(await refused(doc, [{ op: 'selectFromLayer' }])).toMatch(/empty/)
  })

  it('pickColor reads a pixel of the picture or of a layer and adds no history step', async () => {
    const doc = picture()
    const steps = doc.history.steps.length
    const result = await ok(doc, [
      { op: 'pickColor', point: [5, 5] },
      { op: 'pickColor', point: [20, 20] },
      { op: 'pickColor', point: [20.7, 20], layer: 1 },
    ])
    expect(result.summary).toEqual([
      'colour at 5, 5: #ff0000, alpha 255',
      'colour at 20, 20: #ffffff, alpha 255',
      'colour at 20, 20 of layer #1: #000000, alpha 0',
    ])
    expect(result.changed).toBe(false)
    expect(doc.history.steps.length).toBe(steps)
    expect(await refused(doc, [{ op: 'pickColor', point: [40, 0] }])).toMatch(/outside/)
  })

  it('removeColor clears the corner colour from the edges as Remove background by colour does', async () => {
    const make = () => {
      const doc = picture()
      doc.mergeDown(1)
      return doc
    }
    const doc = make()
    const result = await ok(doc, [{ op: 'removeColor' }])
    expect(result.summary[0]).toMatch(/^#ffffff removed from #0: 98% of it transparent/)
    const dialog = make().layers[0]!.pixels
    removeBackground(dialog, [255, 255, 255], 15, true)
    expect(doc.layers[0]!.pixels.data).toEqual(dialog.data)
    expect(at(doc.layers[0]!.pixels, 5, 5)).toEqual(RED)
    expect(doc.history.steps.at(-1)).toMatchObject({ prefix: 'AI', label: 'removeBackground' })
    expect(await refused(doc, [{ op: 'removeColor', color: '#0000ff' }])).toMatch(/nothing changed/)
  })

  it('the guide lists the layer tools in their groups', () => {
    const groups = imageOpCatalogBody().groups
    const of = (name: string) => groups.find((g) => g.name === name)!.ops
    expect(of('size')).toContain('fitCanvas')
    expect(of('layer')).toEqual(
      expect.arrayContaining(['alignLayer', 'flipLayer', 'rasterizeLayer', 'ungroupLayer']),
    )
    expect(of('select')).toContain('selectFromLayer')
    expect(of('paint')).toEqual(expect.arrayContaining(['editShape', 'pickColor']))
    expect(of('picture')).toContain('removeColor')
    const topics = opGroupTopics(imageOpCatalogBody())
    expect(readGuide(topics, { topic: 'paint' }).output).toMatch(/editShape.*noStroke/s)
  })
})
