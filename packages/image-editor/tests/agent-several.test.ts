// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// `layers` in image_apply's layer ops (docs/spec/image-editor.md, Layer model › Several layers).
import { describe, expect, it } from 'vitest'
import { applyImageOps, readImage } from '../src/agent'
import { PictureDoc } from '../src/doc'
import { at, solid } from './harness'

const RED = [255, 0, 0, 255]
function picture() {
  const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
  for (const [x0, y0] of [
    [4, 4],
    [12, 8],
    [30, 20],
  ] as const) {
    const p = solid(40, 30, [0, 0, 0, 0])
    for (let y = y0; y < y0 + 4; y++)
      for (let x = x0; x < x0 + 4; x++) p.data.set(RED, (y * 40 + x) * 4)
    doc.addLayer(p, `at ${x0}`)
  }
  return doc
}
const apply = async (doc: PictureDoc, ...ops: unknown[]) => {
  const result = await applyImageOps(doc, ops)
  if ('failure' in result) throw new Error(result.failure.error)
  return result.summary
}
const shows = (doc: PictureDoc, i: number, x: number, y: number) =>
  at(doc.layers[i]!.pixels, x, y)[3] === 255

describe('image_apply on several layers', () => {
  it('layers takes several in one step', async () => {
    const doc = picture()
    await apply(doc, { op: 'move', layers: [1, 2], dx: 2, dy: 1 })
    expect([shows(doc, 1, 6, 5), shows(doc, 1, 4, 4), shows(doc, 2, 17, 12)]).toEqual([
      true,
      false,
      true,
    ])
    expect(shows(doc, 3, 30, 20)).toBe(true)
    await apply(doc, { op: 'alignLayer', align: 'top', layers: [1, 2] })
    expect(shows(doc, 2, 14, 5)).toBe(true)
    await apply(doc, { op: 'distributeLayers', axis: 'horizontal', layers: [1, 2, 3] })
    expect([shows(doc, 2, 18, 5), shows(doc, 2, 17, 5)]).toEqual([true, false])
    // the box 6–22 × 5–9 to half about its corner
    await apply(doc, { op: 'transform', layers: [1, 2], scaleX: 50, center: [6, 5] })
    expect([shows(doc, 1, 7, 6), shows(doc, 1, 9, 6), shows(doc, 2, 12, 6)]).toEqual([
      true,
      false,
      true,
    ])
    await apply(doc, {
      op: 'setLayer',
      layers: [1, 2],
      opacity: 40,
      visible: false,
      blend: 'multiply',
    })
    expect(doc.layers.slice(1, 3).map((l) => [l.opacity, l.visible, l.blend])).toEqual([
      [0.4, false, 'multiply'],
      [0.4, false, 'multiply'],
    ])
    await apply(doc, { op: 'duplicateLayer', layers: [1, 3] })
    expect(doc.layers.map((l) => l.name)).toEqual([
      'Background',
      'at 4',
      'at 4',
      'at 12',
      'at 30',
      'at 30',
    ])
    expect(readImage(doc, 'layers')).toMatch(/#5 \* "at 30"[^]*#2 \+ "at 4"/)
    await apply(doc, { op: 'groupLayer', layers: [2, 5], name: 'Copies' })
    expect(doc.layers.at(-1)).toMatchObject({ name: 'Copies', kind: 'group' })
    await apply(doc, { op: 'deleteLayer', layers: [1, 6] })
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'at 12', 'at 30'])
    // one undo step each
    expect(doc.history.steps).toHaveLength(3 + 8)
    for (let n = 0; n < 8; n++) doc.undo()
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'at 4', 'at 12', 'at 30'])
    expect(shows(doc, 1, 4, 4) && shows(doc, 2, 12, 8)).toBe(true)
  })

  it('a wrong list is refused', async () => {
    const doc = picture()
    const refused = async (op: object) => {
      const result = await applyImageOps(doc, [op])
      return 'failure' in result ? result.failure.error : 'applied'
    }
    expect(await refused({ op: 'move', layers: [1, 9], dx: 1 })).toMatch(/layer #9 does not exist/)
    expect(await refused({ op: 'move', layers: [1, 2], layer: 1, dx: 1 })).toMatch(
      /layer or layers/,
    )
    expect(await refused({ op: 'distributeLayers', axis: 'vertical', layers: [1, 2] })).toMatch(/3/)
    expect(doc.several).toBeNull()
    doc.layers[2]!.locked = true
    expect(await refused({ op: 'deleteLayer', layers: [1, 2] })).toMatch(/#2 is locked/)
    expect(await refused({ op: 'move', layers: [1, 2], dx: 1 })).toMatch(/#2 is locked/)
    expect(await refused({ op: 'groupLayer', layers: [1, 2] })).toMatch(/#2 is locked/)
    expect(await refused({ op: 'deleteLayer', layers: [0, 1, 3] })).toBe('applied')
    expect(await refused({ op: 'deleteLayer', layers: [0] })).not.toBe('applied')
    expect(doc.layers).toHaveLength(1)
    doc.addLayer(doc.layers[0]!.pixels, 'Locked')
    doc.layers[1]!.locked = true
    expect(await refused({ op: 'deleteLayer', layer: 1 })).toMatch(/#1 is locked/)
    // beside a layer without pixels of its own the last pixel layer stays, and the op says so
    const mixed = picture()
    await apply(mixed, { op: 'groupLayer', layers: [1, 2, 3], name: 'All' })
    await apply(mixed, { op: 'deleteLayer', layers: [1, 2, 3] })
    const last = await applyImageOps(mixed, [{ op: 'deleteLayer', layer: 0 }])
    expect('failure' in last && last.failure.error).toMatch(/last/)
  })

  it('one in the list aligns to the canvas, and a group locks with its layers', async () => {
    const doc = picture()
    await apply(doc, { op: 'alignLayer', align: 'left', layers: [2] })
    expect(shows(doc, 2, 0, 8)).toBe(true)
    await apply(doc, { op: 'groupLayer', layers: [1, 2] })
    for (const [layers, locked] of [
      [[3, 1], true],
      [[1, 3], false],
    ] as const) {
      await apply(doc, { op: 'setLayer', layers, opacity: 50, locked })
      expect([1, 3].map((i) => !!doc.layers[i]!.locked)).toEqual([locked, locked])
    }
  })
})
