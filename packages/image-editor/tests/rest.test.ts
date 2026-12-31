// SPDX-License-Identifier: Apache-2.0
// Layers at rest (docs/spec/image-editor.md, Beyond 8 bits and 50 megapixels › Layers at rest).
import { describe, expect, it } from 'vitest'
import { makeLayer, PictureDoc } from '../src/doc'
import { restOne } from '../src/editor/rest-layers'
import type { EditorState } from '../src/editor/state.svelte'
import { layersAt } from '../src/editor/transform'
import { decodePsd, encodePsd } from '../src/formats/psd'
import { composite } from '../src/layers/composite'
import { setBlend } from '../src/layers/model'
import { blank, clone, flatten, flattenBox, resting, type Layer } from '../src/pixels'
import { atRest, packed, rest, unpacked } from '../src/rest'
import { contentBox } from '../src/transform'
import { contentBounds, wholeLayer } from '../src/whole'
import { solid } from './harness'

/** a 40 × 30 layer with a half-transparent block at 10–18 × 5–11 and a hidden colour at (20, 12) */
function block() {
  const p = blank(40, 30)
  for (let y = 5; y < 11; y++)
    for (let x = 10; x < 18; x++) p.data.set([x * 9, y * 9, 40, 160], (y * 40 + x) * 4)
  p.data.set([7, 8, 9, 0], (12 * 40 + 20) * 4)
  return p
}
const layer = (pixels = block(), extra: Partial<Layer> = {}): Layer => ({
  ...makeLayer(pixels, 'block'),
  ...extra,
})
const white = () => makeLayer(solid(40, 30, [255, 255, 255, 255]), 'white')

describe('a layer at rest', () => {
  it('keeps every byte, a hidden colour too, in the same object', () => {
    const p = block()
    const { data } = clone(p)
    expect(rest(p)).toBe(true)
    expect(resting.get(p)).toMatchObject({ x: 10, y: 5, pixels: { width: 11, height: 8 } })
    expect(p.data).toEqual(data)
    expect(resting.has(p)).toBe(false)
    // what a tool writes now stays
    p.data[0] = 200
    expect(p.data[0]).toBe(200)
  })
  it('an empty layer keeps no pixels, and a full one does not rest', () => {
    const none = blank(40, 30)
    expect(rest(none)).toBe(true)
    expect(resting.get(none)!.pixels.data.length).toBe(0)
    expect(none.data.length).toBe(40 * 30 * 4)
    expect(rest(white().pixels)).toBe(false)
  })
  it('a spread, a copy and a post to a worker hold the same pixels', () => {
    const { data } = block()
    const p = block()
    rest(p)
    const copy = clone(p)
    expect(resting.has(copy)).toBe(true)
    const [there] = unpacked(structuredClone(packed([{ pixels: p }])))
    expect(resting.has(p) && resting.has(there!.pixels)).toBe(true)
    copy.data.fill(1)
    expect(there!.pixels.data).toEqual(data)
    expect({ ...p }.data).toEqual(data)
  })
  it('is drawn, measured and found without being woken, as when awake', () => {
    const boxes: [number, number, number, number][] = [
      [0, 0, 40, 30],
      [12, 7, 30, 20],
      [25, 20, 40, 30],
    ]
    const mask = makeLayer(solid(40, 30, [128, 128, 128, 255]), '')
    const looks: Partial<Layer>[] = [
      {},
      { opacity: 0.5 },
      { blend: 'multiply' },
      { mask },
      {
        style: { dropShadow: { color: '#102030', opacity: 80, angle: 120, distance: 4, size: 3 } },
      },
    ]
    for (const look of looks) {
      const l = layer(undefined, look)
      const read = () => [
        ...boxes.flatMap((box) => [
          composite([white(), l], 40, 30, box),
          composite([l], 40, 30, box),
          flattenBox([white(), l], 40, box),
          flattenBox([l], 40, box),
        ]),
        flatten([l, white()], 40, 30),
        contentBox(l.pixels),
        contentBounds(l),
        wholeLayer(l),
      ]
      const awake = read()
      expect(rest(l.pixels)).toBe(true)
      expect(read()).toEqual(awake)
      expect(resting.has(l.pixels)).toBe(true)
    }
    const doc = new PictureDoc(40, 30, white().pixels)
    const top = doc.addLayer(block(), 'block')
    rest(top.pixels)
    expect([layersAt(doc, 12, 7), layersAt(doc, 30, 20)]).toEqual([[1, 0], [0]])
    expect(resting.has(top.pixels)).toBe(true)
  })
  it('a change of the stack, its undo and its redo do not wake it', () => {
    const doc = new PictureDoc(40, 30, white().pixels)
    const l = doc.addLayer(block(), 'block')
    rest(l.pixels)
    setBlend(doc, 1, 'multiply')
    expect([l.blend, doc.history.last!.bytes]).toEqual(['multiply', 0])
    doc.undo()
    expect(l.blend).toBeUndefined()
    doc.redo()
    expect(resting.has(l.pixels)).toBe(true)
  })
  it('an edit made before it rested is undone, and the history counts what it keeps', () => {
    const doc = new PictureDoc(40, 30, white().pixels)
    const l = doc.addLayer(block(), 'block')
    const before = clone(l.pixels).data
    const whole = doc.history.bytes
    rest(l.pixels)
    expect([whole, doc.history.bytes]).toEqual([40 * 30 * 4, 11 * 8 * 4])
    doc.edit('brush', (p) => p.data.fill(9, 0, 4))
    const after = clone(l.pixels).data
    doc.edit('eraser', (p) => p.data.fill(0, 0, 4))
    rest(l.pixels)
    doc.undo()
    expect(l.pixels.data).toEqual(after)
    rest(l.pixels)
    doc.undo()
    expect(l.pixels.data).toEqual(before)
  })
})

describe('the editor', () => {
  it('lets a layer rest only while idle and never the one worked on', () => {
    const doc = new PictureDoc(40, 30, block())
    const top = doc.addLayer(block(), 'top')
    const ed = { doc, busy: true, queue: { running: false } } as unknown as EditorState
    expect(restOne(ed)).toBe(2000)
    Object.assign(ed, { busy: false })
    while (restOne(ed) !== null);
    expect(doc.layers.map((l) => resting.has(l.pixels))).toEqual([true, false])
    doc.active = 0
    while (restOne(ed) !== null);
    expect(resting.has(top.pixels)).toBe(true)
  })
})

describe('a PSD', () => {
  it('opens a layer smaller than the picture and an empty one at rest, and saves them so', () => {
    const layers = [white(), layer(), layer(blank(40, 30), { name: 'empty' })]
    for (const l of layers) rest(l.pixels)
    const file = encodePsd(layers, 40, 30, flatten(layers, 40, 30))
    expect(layers.map((l) => resting.has(l.pixels))).toEqual([false, true, true])
    const back = decodePsd(file).layers
    expect(back.map((l) => l.name)).toEqual(['white', 'block', 'empty'])
    expect(back.map((l) => resting.has(l.pixels))).toEqual([false, true, true])
    expect(resting.get(back[2]!.pixels)!.pixels.width).toBeLessThanOrEqual(1)
    expect(back.map((l) => l.pixels.data)).toEqual([
      white().pixels.data,
      block().data,
      blank(40, 30).data,
    ])
  })
  it('atRest puts its part in its place', () => {
    const p = atRest(4, 3, 1, 1, solid(2, 1, [5, 6, 7, 8]))
    expect([...p.data.subarray(16, 28)]).toEqual([0, 0, 0, 0, 5, 6, 7, 8, 5, 6, 7, 8])
  })
})
