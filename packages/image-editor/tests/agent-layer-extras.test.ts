// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Layer extras and shape layers of image_apply (docs/spec/image-editor.md, AI → Layer extras
// and shape layers): layer via copy, delete selected, editing an adjustment layer and a text
// layer, and editable shape layers of every kind of the shape tools.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyImageOps, imageOpCatalogBody, type ApplyEnv } from '../src/agent'
import { createPictureAgentSurface } from '../src/agent/surface'
import { PictureDoc } from '../src/doc'
import { drawShape, type ShapeSource } from '../src/shape/model'
import { baseStyle, commitText, type TextSpec } from '../src/text/commit'
import { opGroupTopics, readGuide } from '@gladoffice/platform/op-catalog'
import { at, boxes, boxMask, solid } from './harness'

const ok = async (doc: PictureDoc, ops: unknown[], env: ApplyEnv = {}) => {
  const result = await applyImageOps(doc, ops, env)
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  return result
}
const same = (a: Uint8ClampedArray, b: Uint8ClampedArray) =>
  expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true)
const green = () => new PictureDoc(40, 30, solid(40, 30, [10, 200, 30, 255]))

describe('layer via copy and delete selected', () => {
  it('layer via copy copies the selected pixels to a new layer above', async () => {
    const doc = green()
    const result = await ok(doc, [
      { op: 'selectRect', x: 5, y: 5, width: 10, height: 8 },
      { op: 'layerViaCopy' },
    ])
    expect(doc.layers).toHaveLength(2)
    expect(doc.active).toBe(1)
    const copy = doc.layers[1]!.pixels
    expect(at(copy, 8, 8)).toEqual([10, 200, 30, 255])
    expect(at(copy, 20, 20)[3]).toBe(0)
    expect(doc.history.steps).toHaveLength(1)
    expect(result.summary[1]).toMatch(/^layer via copy: #1/)
    doc.undo()
    expect(doc.layers).toHaveLength(1)
    // without a selection the whole layer is copied
    await ok(doc, [{ op: 'layerViaCopy' }])
    same(doc.layers[1]!.pixels.data, doc.layers[0]!.pixels.data)
  })

  it('delete selected clears the selection and is rejected without one', async () => {
    const doc = green()
    const refused = await applyImageOps(doc, [{ op: 'deleteSelected' }])
    expect(refused).toMatchObject({
      failure: { error: expect.stringMatching(/no selection.*selectAll/) },
    })
    await ok(doc, [
      { op: 'selectEllipse', x: 10, y: 5, width: 20, height: 20 },
      { op: 'deleteSelected' },
    ])
    const p = doc.layers[0]!.pixels
    expect(at(p, 20, 15)[3]).toBe(0)
    expect(at(p, 2, 2)).toEqual([10, 200, 30, 255])
    expect(doc.selection).not.toBeNull()
    expect(doc.history.steps.at(-1)).toMatchObject({ prefix: 'AI', label: 'selectEllipse' })
    doc.undo()
    expect(at(p, 20, 15)).toEqual([10, 200, 30, 255])
    // layer via cut: copy, then delete on the source layer
    await ok(doc, [
      { op: 'selectRect', x: 0, y: 0, width: 10, height: 10 },
      { op: 'layerViaCopy' },
      { op: 'deleteSelected', layer: 0 },
    ])
    expect(at(doc.layers[0]!.pixels, 5, 5)[3]).toBe(0)
    expect(at(doc.layers[1]!.pixels, 5, 5)).toEqual([10, 200, 30, 255])
  })
})

describe('adjustment layers', () => {
  it('an adjustment op on an adjustment layer of the same kind changes its values', async () => {
    const doc = green()
    await ok(doc, [{ op: 'brightnessContrast', brightness: 20, contrast: 12, asLayer: true }])
    const layer = doc.layers[1]!
    const before = doc.flatten().data.slice()
    const result = await ok(doc, [{ op: 'brightnessContrast', layer: 1, brightness: -40 }])
    expect(layer.adjustment).toMatchObject({
      id: 'brightnessContrast',
      values: { brightness: -40, contrast: 12 },
    })
    expect(doc.layers).toHaveLength(2)
    expect(result.summary[0]).toMatch(/adjustment layer #1 changed/)
    // the composite is darker now; the pixel layer is untouched
    expect(doc.flatten().data[1]!).toBeLessThan(before[1]!)
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([10, 200, 30, 255])
    expect(doc.history.steps.at(-1)).toMatchObject({ prefix: 'AI', label: 'brightnessContrast' })
    doc.undo()
    expect(layer.adjustment!.values).toMatchObject({ brightness: 20 })
    same(doc.flatten().data, before)
  })

  it("an adjustment op on another adjustment's layer is rejected", async () => {
    const doc = green()
    await ok(doc, [{ op: 'invertColors', asLayer: true }])
    const wrong = await applyImageOps(doc, [{ op: 'brightnessContrast', layer: 1, brightness: 10 }])
    expect(wrong).toMatchObject({
      failure: { error: expect.stringMatching(/#1 holds the invertColors adjustment/) },
    })
  })
})

describe('edit text', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      return boxes(this) as unknown as CanvasRenderingContext2D
    } as never)
  })
  afterEach(() => vi.restoreAllMocks())

  const env: ApplyEnv = {
    text: (doc, spec) => commitText({ doc }, spec),
  }
  const ink = (doc: PictureDoc, x: number, y: number) => at(doc.layers[1]!.pixels, x, y)[3]! > 0

  it('edit text redraws a text layer with the new text and style', async () => {
    const doc = new PictureDoc(60, 30, solid(60, 30, [255, 255, 255, 255]))
    const surface = createPictureAgentSurface({
      doc: () => doc,
      colors: () => ({ foreground: '#000000', background: '#ffffff' }),
      readsPictures: () => false,
      selectionChanged: () => {},
      finishPending: () => {},
      undo: () => doc.undo(),
    })
    await surface.inspect({})
    await surface.beginRun({ runId: 'text', attachmentIds: [] })
    const apply = (...ops: unknown[]) =>
      surface.execute({
        runId: 'text',
        call: { id: 'apply', name: 'image_apply', input: { ops } },
      } as never)
    expect(
      await apply({ op: 'text', text: 'Hi', x: 2, y: 2, size: 4, color: '#ff0000' }),
    ).toMatchObject({
      ok: true,
      value: { mutated: true },
    })
    // two 4 px cells: x 2–10
    expect(ink(doc, 3, 3)).toBe(true)
    expect(ink(doc, 12, 3)).toBe(false)
    expect(
      await apply({
        op: 'editText',
        layer: 1,
        text: 'Hello',
        size: 6,
        color: '#004488',
        font: 'serif',
      }),
    ).toMatchObject({ ok: true, value: { mutated: true } })
    const layer = doc.layers[1]!
    expect(layer.text!.spec).toMatchObject({
      value: 'Hello',
      size: 6,
      color: '#004488',
      font: 'serif',
      x: 2,
      y: 2,
    })
    expect(layer.name).toBe('Hello')
    const read = await surface.execute({
      runId: 'text',
      call: { id: 'read', name: 'image_read', input: { section: 'layers' } },
    } as never)
    expect(read.ok && read.value.output).toContain('#1 * "Hello", text')
    // five 6 px cells now: x 2–32
    expect(ink(doc, 30, 4)).toBe(true)
    expect(doc.history.steps.at(-1)).toMatchObject({ prefix: 'AI', label: 'editText' })
    // a move keeps the text
    expect(await apply({ op: 'editText', layer: 1, x: 20 })).toMatchObject({
      ok: true,
      value: { mutated: true },
    })
    expect(ink(doc, 3, 4)).toBe(false)
    expect(ink(doc, 21, 4)).toBe(true)
    expect(layer.text!.spec.value).toBe('Hello')
    doc.undo()
    doc.undo()
    expect(layer.text!.spec.value).toBe('Hi')
    expect(ink(doc, 12, 3)).toBe(false)
    surface.dispose()
  })

  it('edit text keeps unedited run styles when changing the font', async () => {
    const doc = green()
    const style = baseStyle({ font: 'sans-serif', size: 6, color: '#000000', bold: false })
    await commitText(
      { doc },
      {
        ...style,
        x: 2,
        y: 2,
        value: 'Hi',
        runs: [
          { text: 'H', style: { ...style, bold: true } },
          { text: 'i', style: { ...style, color: '#001122' } },
        ],
        box: { css: '', extra: {} },
      },
    )
    await ok(doc, [{ op: 'editText', font: 'serif' }], env)
    const layer = doc.layers[1]!
    expect(layer.text?.spec.runs).toEqual([
      { text: 'H', style: { ...style, font: 'serif', bold: true } },
      { text: 'i', style: { ...style, font: 'serif', color: '#001122' } },
    ])
    doc.undo()
    expect(layer.text?.spec.runs?.map((run) => run.style.font)).toEqual([
      'sans-serif',
      'sans-serif',
    ])
    // a Photoshop text's own settings: the result names what the drawing here loses
    layer.psdKept = { text: { text: 'Hi', style: { tracking: 100 } } }
    const told = await applyImageOps(doc, [{ op: 'editText', layer: 1, font: 'serif' }], env)
    expect(told).toMatchObject({ summary: [expect.stringContaining('tracking')] })
  })

  it('edit text sets italic, underline, vertical, stroke and shadow', async () => {
    const doc = green()
    const base = baseStyle({ font: 'sans-serif', size: 6, color: '#000000', bold: false })
    await commitText(
      { doc },
      { ...base, x: 2, y: 2, value: 'Hi', box: { css: '', extra: { shadowBlur: 9 } } },
    )
    await ok(
      doc,
      [
        {
          op: 'editText',
          italic: true,
          underline: true,
          vertical: true,
          strokeWidth: 2,
          strokeColor: '#112233',
          shadow: true,
        },
      ],
      env,
    )
    const spec = doc.layers[1]!.text!.spec
    expect(spec).toMatchObject({ value: 'Hi', italic: true, underline: true })
    expect(spec.box.extra).toEqual({
      shadowBlur: 9,
      vertical: true,
      strokeWidth: 2,
      strokeColor: '#112233',
      shadow: true,
    })
    expect(spec.box.css).toMatch(/vertical-rl/)
    await ok(doc, [{ op: 'editText', vertical: false }], env)
    expect(doc.layers[1]!.text!.spec.box.css).toBe('')
    await ok(
      doc,
      [{ op: 'text', text: 'B', x: 2, y: 20, size: 4, italic: true, vertical: true }],
      env,
    )
    const added = doc.layers[2]!.text!.spec
    expect(added).toMatchObject({ italic: true })
    expect(added.box).toEqual({
      extra: { vertical: true },
      css: expect.stringMatching(/vertical-rl/),
    })
  })

  it('edit text is rejected on a layer that is not text', async () => {
    const doc = green()
    const notText = await applyImageOps(doc, [{ op: 'editText', layer: 0, text: 'x' }], env)
    expect(notText).toMatchObject({
      failure: { error: expect.stringMatching(/#0 is not a text layer/) },
    })
    await ok(doc, [{ op: 'text', text: 'A', x: 2, y: 2, size: 4 }], env)
    const nothing = await applyImageOps(doc, [{ op: 'editText', layer: 1 }], env)
    expect(nothing).toMatchObject({ failure: { error: expect.stringMatching(/give text, x, y/) } })
    // without the browser's text drawing (the command line) it is refused with that reason
    const cli = await applyImageOps(green(), [{ op: 'editText', text: 'x' }])
    expect(cli).toMatchObject({ failure: { error: expect.stringMatching(/browser/) } })
  })
})

describe('shape layers', () => {
  const colors = { foreground: '#112233', background: '#ffffff' }
  it('shape layer makes editable shape layers of every kind, drawn as the shape tools draw them', async () => {
    const cases: [Record<string, unknown>, ShapeSource][] = [
      [
        {
          shape: 'rectangle',
          x: 2,
          y: 3,
          width: 20,
          height: 10,
          stroke: '#ff0000',
          strokeWidth: 2,
        },
        {
          geometry: { kind: 'rect', box: [2, 3, 22, 13] },
          fill: '#112233',
          stroke: { color: '#ff0000', width: 2 },
        },
      ],
      [
        {
          shape: 'roundedRectangle',
          x: 2,
          y: 3,
          width: 20,
          height: 10,
          radius: 4,
          fill: '#00ff00',
        },
        {
          geometry: { kind: 'rounded', box: [2, 3, 22, 13], radius: 4 },
          fill: '#00ff00',
          stroke: null,
        },
      ],
      [
        { shape: 'ellipse', x: 0, y: 0, width: 30, height: 20 },
        { geometry: { kind: 'ellipse', box: [0, 0, 30, 20] }, fill: '#112233', stroke: null },
      ],
      [
        { shape: 'polygon', x: 5, y: 5, width: 20, height: 20, sides: 6 },
        {
          geometry: { kind: 'polygon', box: [5, 5, 25, 25], sides: 6 },
          fill: '#112233',
          stroke: null,
        },
      ],
      [
        { shape: 'star', x: 5, y: 5, width: 20, height: 20 },
        {
          geometry: { kind: 'star', box: [5, 5, 25, 25], points: 5 },
          fill: '#112233',
          stroke: null,
        },
      ],
      [
        { shape: 'line', from: [2, 2], to: [35, 25], lineWidth: 3 },
        {
          geometry: { kind: 'line', from: [2, 2], to: [35, 25], width: 3 },
          fill: '#112233',
          stroke: null,
        },
      ],
      [
        { shape: 'arrow', from: [2, 15], to: [38, 15], fill: '#0000ff' },
        {
          geometry: { kind: 'arrow', from: [2, 15], to: [38, 15], width: 4 },
          fill: '#0000ff',
          stroke: null,
        },
      ],
    ]
    for (const [fields, source] of cases) {
      const doc = green()
      await ok(doc, [{ op: 'shapeLayer', ...fields }], { colors })
      const layer = doc.layers[1]!
      expect(layer.shape, String(fields.shape)).toEqual(source)
      same(layer.pixels.data, drawShape(source, 40, 30).data)
      expect(
        layer.pixels.data.some((v, i) => i % 4 === 3 && v > 0),
        String(fields.shape),
      ).toBe(true)
      // the pixel layer below is untouched; one undo removes the shape layer
      expect(at(doc.layers[0]!.pixels, 10, 10)).toEqual([10, 200, 30, 255])
      doc.undo()
      expect(doc.layers, String(fields.shape)).toHaveLength(1)
    }
    // named as the tools name them, one number up each time
    const doc = green()
    await ok(doc, [
      { op: 'shapeLayer', shape: 'star', x: 0, y: 0, width: 10, height: 10 },
      { op: 'shapeLayer', shape: 'star', x: 10, y: 10, width: 10, height: 10 },
    ])
    expect(doc.layers.map((l) => l.name).slice(1)).toEqual(['Star 1', 'Star 2'])
    expect(doc.history.steps.at(-1)).toMatchObject({ prefix: 'AI', label: 'shapeStar' })
  })

  it('shape layer rejects a missing box or ends and an empty shape', async () => {
    const doc = green()
    expect(
      await applyImageOps(doc, [{ op: 'shapeLayer', shape: 'star', x: 1, y: 1 }]),
    ).toMatchObject({
      failure: { error: expect.stringMatching(/x, y, width and height/) },
    })
    expect(
      await applyImageOps(doc, [{ op: 'shapeLayer', shape: 'line', from: [1, 1] }]),
    ).toMatchObject({
      failure: { error: expect.stringMatching(/from and to/) },
    })
    expect(
      await applyImageOps(doc, [{ op: 'shapeLayer', shape: 'arrow', from: [5, 5], to: [5, 5] }]),
    ).toMatchObject({
      failure: { error: expect.stringMatching(/nothing to draw/) },
    })
    expect(
      await applyImageOps(doc, [
        { op: 'shapeLayer', shape: 'polygon', x: 1, y: 1, width: 5, height: 5, sides: 20 },
      ]),
    ).toMatchObject({
      failure: { error: expect.stringMatching(/sides/) },
    })
    expect(doc.layers).toHaveLength(1)
  })
})

describe('the guide', () => {
  it('the text op types on a path given as points from an offset', async () => {
    const doc = new PictureDoc(60, 30, solid(60, 30, [255, 255, 255, 255]))
    const specs: TextSpec[] = []
    const env: ApplyEnv = { text: async (_, spec) => void specs.push(spec) }
    const path = [
      [2, 20],
      [50, 20],
    ]
    await ok(doc, [{ op: 'text', text: 'Hi', x: 2, y: 2, path, pathOffset: 5 }], env)
    expect(specs[0]!.path).toEqual({
      path: {
        closed: false,
        anchors: path.map(([x, y]) => ({ x, y, in: null, out: null, smooth: false })),
      },
      offset: 5,
    })
    expect(specs[0]!.box.extra).toEqual({})
  })

  it('the text op makes paragraph text with width and height', async () => {
    const doc = new PictureDoc(60, 30, solid(60, 30, [255, 255, 255, 255]))
    const specs: TextSpec[] = []
    const env: ApplyEnv = { text: async (_, spec) => void specs.push(spec) }
    await ok(doc, [{ op: 'text', text: 'Hi there', x: 2, y: 2, width: 30, height: 20 }], env)
    expect(specs[0]!.frame).toEqual({ width: 30, height: 20 })
    expect(specs[0]!.box.extra).toEqual({})
    const one = await applyImageOps(doc, [{ op: 'text', text: 'Hi', x: 2, y: 2, width: 30 }], env)
    expect(one).toMatchObject({
      failure: { error: expect.stringMatching(/both width and height/) },
    })
  })

  it('the text op warps text, and editText changes or removes the warp', async () => {
    const doc = new PictureDoc(60, 30, solid(60, 30, [255, 255, 255, 255]))
    const specs: TextSpec[] = []
    const env: ApplyEnv = { text: async (_, spec) => void specs.push(spec) }
    await ok(
      doc,
      [{ op: 'text', text: 'Hi', x: 2, y: 2, warp: { style: 'arc', distortV: 10 } }],
      env,
    )
    expect(specs[0]!.warp).toEqual({ style: 'arc', bend: 50, h: 0, v: 10 })
    expect(specs[0]!.box.extra).toEqual({})
    // a text layer: editText sets, keeps and removes its warp
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      return boxes(this) as unknown as CanvasRenderingContext2D
    } as never)
    await commitText({ doc }, { ...specs[0]!, x: 2, y: 2 })
    const layer = doc.layers.at(-1)!
    await ok(
      doc,
      [
        {
          op: 'editText',
          layer: doc.layers.length - 1,
          warp: { style: 'flag', bend: -20, vertical: true },
        },
      ],
      env,
    )
    expect(layer.text!.spec.warp).toEqual({ style: 'flag', bend: -20, h: 0, v: 0, vertical: true })
    await ok(doc, [{ op: 'editText', layer: doc.layers.length - 1, size: 12 }], env)
    expect(layer.text!.spec.warp).toMatchObject({ style: 'flag' })
    await ok(doc, [{ op: 'editText', layer: doc.layers.length - 1, warp: { style: 'none' } }], env)
    expect(layer.text!.spec.warp).toBeUndefined()
    vi.restoreAllMocks()
  })

  it('the guide lists the layer extras and shapeLayer', () => {
    const body = imageOpCatalogBody()
    const group = (name: string) => body.groups.find((g) => g.name === name)!.ops
    expect(group('layer')).toEqual(expect.arrayContaining(['layerViaCopy', 'deleteSelected']))
    expect(group('paint')).toEqual(expect.arrayContaining(['editText', 'shapeLayer']))
    const topics = opGroupTopics(body)
    const paint = readGuide(topics, { topic: 'paint' }).output
    expect(paint).toMatch(/shapeLayer: .*editable/)
    expect(paint).toMatch(/shape: .*shapeLayer/)
    expect(readGuide(topics, { topic: 'adjust' }).output).toMatch(/adjustment layer/)
  })
})

// a selection-only check: the masks the ops read are the editor's own
it('delete selected keeps to a soft selection', async () => {
  const doc = green()
  const soft = boxMask(40, 30, [0, 0, 10, 10]).map((v) => (v ? 128 : 0))
  doc.selection = soft
  await ok(doc, [{ op: 'deleteSelected' }])
  expect(at(doc.layers[0]!.pixels, 5, 5)[3]).toBe(127)
})
