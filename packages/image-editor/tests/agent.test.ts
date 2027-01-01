// SPDX-License-Identifier: Apache-2.0
// The image editor's AI (docs/spec/image-editor.md, AI): image_read, image_apply and the
// guide, from the same op catalogue, without a browser; and the Image tab's agent surface.
import { describe, expect, it, vi } from 'vitest'
import { agentUpscale } from '../src/agent/upscale'
import { ADJUSTMENTS } from '../src/adjust/registry'
import { docFrom, PictureDoc } from '../src/doc'
import { applyImageOps, imageOpCatalogBody, imageOps, readImage, type ApplyEnv } from '../src/agent'
import { previewOf } from '../src/agent/read'
import { FILTERS } from '../src/agent/catalog'
import { filters } from '../src/packs/filters'
import { SAVE_THROUGH_WORKSPACE } from '@gladoffice/platform/agent-surface'
import { createPictureAgentSurface } from '../src/agent/surface'
import { createLazyPictureAgentSurface } from '../src/agent/lazy'
import { opGroupTopics, readGuide } from '@gladoffice/platform/op-catalog'
import { at, solid } from './harness'

/** the upscale model the agent's op loads (`agentUpscale`), mocked */
const upscaleModel = vi.hoisted(() => ({
  answer: async (): Promise<unknown> => null,
  signal: undefined as AbortSignal | undefined,
}))
vi.mock('@gladoffice/cutout/upscale', () => ({
  upscale: (_p: unknown, _scale: number, opts: { signal?: AbortSignal }) => {
    upscaleModel.signal = opts.signal
    return upscaleModel.answer()
  },
}))

/** a 40 × 30 picture: red left half, blue right half */
function picture(): PictureDoc {
  const p = solid(40, 30, [0, 0, 255, 255])
  for (let y = 0; y < 30; y++)
    for (let x = 0; x < 20; x++) p.data.set([255, 0, 0, 255], (y * 40 + x) * 4)
  return new PictureDoc(40, 30, p)
}

const ok = async (doc: PictureDoc, ops: unknown[], env?: ApplyEnv) => {
  const result = await applyImageOps(doc, ops, env)
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  return result
}

describe('picture agent ops', () => {
  it('image_read lists the size, layers, selection and history', async () => {
    const doc = picture()
    await ok(doc, [
      { op: 'addLayer', name: 'Top' },
      { op: 'selectRect', x: 0, y: 0, width: 20, height: 30 },
    ])
    const text = readImage(doc, undefined, {
      colors: { foreground: '#000000', background: '#ffffff' },
    })
    expect(text).toContain('picture 40 × 30 px, 2 layer(s)')
    expect(text).toMatch(/#1 \* "Top", pixels/)
    expect(text).toMatch(/#0 "Background", pixels/)
    // top first
    expect(text.indexOf('"Top"')).toBeLessThan(text.indexOf('"Background"'))
    expect(text).toContain('selection: box [0, 0, 20, 30], 50% of the picture')
    expect(text).toContain('history (1 of 1 steps done, [current]): Open, [AI: New layer]')
    expect(text).toContain('foreground #000000')
    const pixels = readImage(doc, 'pixels')
    expect(pixels).toMatch(/main colours: #ff0000 50%, #0000ff 50%; opaque/)
    expect(pixels).toMatch(/in the selection: #ff0000 100%/)
  })

  it('newImage is an undo step: a rejected batch keeps the picture, an applied one undoes', async () => {
    const doc = picture()
    const rejected = await applyImageOps(doc, [
      { op: 'newImage', width: 8, height: 6 },
      { op: 'renameLayer', layer: 5, name: 'None' },
    ])
    expect(rejected).toMatchObject({ failure: { index: 1 } })
    expect([doc.width, doc.height, doc.history.size]).toEqual([40, 30, 0])
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([255, 0, 0, 255])
    await ok(doc, [{ op: 'newImage', width: 8, height: 6 }])
    expect([doc.width, doc.height, doc.history.size]).toEqual([8, 6, 1])
    doc.undo()
    expect([doc.width, doc.height]).toEqual([40, 30])
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([255, 0, 0, 255])
  })

  it('newImage is refused on a picture opened from a file', async () => {
    const doc = docFrom({ pixels: picture().layers[0]!.pixels, type: 'png' }, 'Background')
    const result = await applyImageOps(doc, [{ op: 'newImage', width: 8, height: 6 }])
    expect(result).toMatchObject({ failure: { index: 0 } })
    expect([doc.width, doc.height, doc.history.size]).toEqual([40, 30, 0])
  })

  it('image_apply runs a batch as one undo step and rejects a bad op without changing the picture', async () => {
    const doc = picture()
    const result = await ok(doc, [
      { op: 'levels', channels: [{ black: 0, white: 128 }] },
      { op: 'crop', x: 10, y: 0, width: 20, height: 30 },
    ])
    expect(result.summary).toHaveLength(2)
    expect(doc.width).toBe(20)
    expect(doc.history.size).toBe(1)
    const step = doc.history.steps[0]!
    expect(`${step.prefix}: ${step.label}`).toBe('AI: levels')
    doc.undo()
    expect([doc.width, doc.height]).toEqual([40, 30])
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([255, 0, 0, 255])
    doc.redo()
    expect(doc.width).toBe(20)

    const before = [...doc.layers[0]!.pixels.data]
    const steps = doc.history.size
    // the second op is misspelt: nothing of the batch is applied
    const rejected = await applyImageOps(doc, [
      { op: 'invertColors' },
      { op: 'gausianBlur', radius: 3 },
    ])
    expect(rejected).toMatchObject({
      failure: { index: 1, op: 'gausianBlur', reason: 'unknown_op', did_you_mean: 'gaussianBlur' },
    })
    const range = await applyImageOps(doc, [{ op: 'gaussianBlur', radius: 900 }])
    expect(range).toMatchObject({ failure: { index: 0, reason: 'op_rejected' } })
    expect('failure' in range && range.failure.usage).toMatch(
      /^Usage: gaussianBlur \{radius\?, layer\?\} \(fields: guide image filter\)/,
    )
    // a failure while applying (a layer that is not there) rolls back the ops before it
    const late = await applyImageOps(doc, [{ op: 'invertColors' }, { op: 'deleteLayer', layer: 5 }])
    expect(late).toMatchObject({ failure: { index: 1, reason: 'target_not_found' } })
    expect(doc.history.size).toBe(steps)
    expect([...doc.layers[0]!.pixels.data]).toEqual(before)
  })

  it('every adjustment and filter of the registry is an op with a guide entry', () => {
    const body = imageOpCatalogBody()
    const topics = opGroupTopics(body)
    const guide = (topic: string) => readGuide(topics, { topic }).output
    expect(ADJUSTMENTS.length).toBeGreaterThanOrEqual(10)
    for (const def of ADJUSTMENTS) {
      expect(body.ops.find((e) => e.op === def.id)?.group).toBe('adjust')
      expect(guide('adjust')).toContain(`${def.id}:`)
    }
    // the Filter menu's commands are the filters the catalogue finds, and the picture group's:
    // Blur Background, the cut-out model's op, and Replace Sky, which finds the sky first
    const picture = ['blurBackground', 'replaceSky']
    expect([...FILTERS.map((f) => f.name), ...picture].sort()).toEqual(
      filters.commands.map((c) => c.id).sort(),
    )
    for (const op of picture) expect(body.ops.find((e) => e.op === op)?.group).toBe('picture')
    for (const def of FILTERS) {
      expect(body.ops.find((e) => e.op === def.name)?.group).toBe('filter')
      expect(guide('filter')).toContain(`${def.name}:`)
    }
    // every op is in its group's guide, with its fields
    for (const def of imageOps()) expect(guide(def.group)).toContain(`${def.op}`)
    expect(guide('filter')).toMatch(
      /gaussianBlur: .*\n {2}fields \{"radius":\{"type":"number","description":"px; 0.1 to 250"\}/,
    )
    expect(body.groups.map((g) => g.name)).toEqual([
      'adjust',
      'filter',
      'size',
      'select',
      'layer',
      'paint',
      'pixel',
      'retouch',
      'picture',
      'frames',
      'document',
    ])
    // the ops that need a browser or a model say so
    for (const op of [
      'selectSubject',
      'selectDescription',
      'removeBackground',
      'upscale',
      'smartDenoise',
      'text',
    ])
      expect(body.ops.find((e) => e.op === op)?.note).toMatch(/needs/)
  })

  it('crop, image size, flip and rotate change the picture through the agent', async () => {
    const doc = picture()
    await ok(doc, [{ op: 'crop', x: 10, y: 5, width: 20, height: 10 }])
    expect([doc.width, doc.height]).toEqual([20, 10])
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([255, 0, 0, 255])
    expect(at(doc.layers[0]!.pixels, 19, 0)).toEqual([0, 0, 255, 255])
    await ok(doc, [{ op: 'flip', direction: 'horizontal' }])
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([0, 0, 255, 255])
    await ok(doc, [{ op: 'rotate', direction: 'right' }])
    expect([doc.width, doc.height]).toEqual([10, 20])
    // turned clockwise: the left column (blue at the top) is now the top row
    expect(at(doc.layers[0]!.pixels, 9, 0)).toEqual([0, 0, 255, 255])
    expect(at(doc.layers[0]!.pixels, 9, 19)).toEqual([255, 0, 0, 255])
    await ok(doc, [{ op: 'imageSize', percent: 50 }])
    expect([doc.width, doc.height]).toEqual([5, 10])
    await ok(doc, [{ op: 'imageSize', width: 10 }])
    expect([doc.width, doc.height]).toEqual([10, 20])
    expect(doc.history.steps.map((s) => s.label)).toEqual([
      'crop',
      'flipH',
      'rotateRight',
      'imageSize',
      'imageSize',
    ])
    expect(
      await applyImageOps(doc, [{ op: 'crop', x: 100, y: 100, width: 5, height: 5 }]),
    ).toMatchObject({
      failure: { index: 0, reason: 'out_of_range' },
    })
  })

  it('move and transform shift, scale and rotate the pixels of a layer through the agent', async () => {
    const doc = picture()
    // a 10 × 10 green square at (0, 0) on a transparent layer
    await ok(doc, [
      { op: 'addLayer', name: 'Logo' },
      { op: 'selectRect', x: 0, y: 0, width: 10, height: 10 },
      { op: 'fill', color: '#00ff00' },
      { op: 'selectNone' },
    ])
    await ok(doc, [{ op: 'move', layer: 1, dx: 20, dy: 5 }])
    const logo = () => doc.layers[1]!.pixels
    expect(at(logo(), 25, 10)).toEqual([0, 255, 0, 255])
    expect(at(logo(), 5, 5)[3]).toBe(0)
    expect(doc.history.steps.at(-1)!.label).toBe('move')
    // scaled to 200 % about its own middle (25, 10): now 20 × 20, from (15, 0) to (35, 20)
    await ok(doc, [{ op: 'transform', layer: 1, scaleX: 200 }])
    expect(at(logo(), 16, 1)).toEqual([0, 255, 0, 255])
    expect(at(logo(), 34, 18)).toEqual([0, 255, 0, 255])
    expect(at(logo(), 13, 10)[3]).toBe(0)
    // turned 45° about its middle: the corners are cut, the middle stays
    await ok(doc, [{ op: 'transform', layer: 1, angle: 45 }])
    expect(at(logo(), 25, 10)).toEqual([0, 255, 0, 255])
    expect(at(logo(), 16, 1)[3]).toBe(0)
    // the background never moved
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([255, 0, 0, 255])
    expect(await applyImageOps(doc, [{ op: 'transform', layer: 1 }])).toMatchObject({
      failure: { index: 0, reason: 'op_rejected' },
    })
    expect(await applyImageOps(doc, [{ op: 'move', layer: 1, dx: 'far' }])).toMatchObject({
      failure: { index: 0 },
    })
  })

  it('canvas size extends about an anchor and fills the new area of the bottom layer', async () => {
    const doc = picture()
    await ok(doc, [
      { op: 'addLayer', name: 'Top' },
      { op: 'canvasSize', width: 60, height: 50, anchor: 'top-left', fill: '#ffffff' },
    ])
    expect([doc.width, doc.height]).toEqual([60, 50])
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([255, 0, 0, 255])
    expect(at(doc.layers[0]!.pixels, 50, 40)).toEqual([255, 255, 255, 255])
    // the upper layer's new area stays transparent
    expect(at(doc.layers[1]!.pixels, 50, 40)[3]).toBe(0)
    await ok(doc, [{ op: 'canvasSize', width: 20 }])
    // centred: 20 of 60 px about the middle keeps columns 20–39
    expect([doc.width, doc.height]).toEqual([20, 50])
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([0, 0, 255, 255])
    expect(await applyImageOps(doc, [{ op: 'canvasSize', anchor: 'left' }])).toMatchObject({
      failure: { index: 0 },
    })
    expect(imageOpCatalogBody().ops.find((e) => e.op === 'canvasSize')?.examples?.length).toBe(1)
  })

  it('select by colour and by rectangle set the selection through the agent', async () => {
    const doc = picture()
    await ok(doc, [{ op: 'selectColor', point: [5, 5], tolerance: 10 }])
    expect(doc.selection![5 * 40 + 5]).toBe(255)
    expect(doc.selection![5 * 40 + 30]).toBe(0)
    await ok(doc, [{ op: 'selectColor', color: '#0000ff', tolerance: 5 }])
    expect(doc.selection![30]).toBe(255)
    expect(doc.selection![0]).toBe(0)
    await ok(doc, [
      { op: 'selectRect', x: 0, y: 0, width: 10, height: 10 },
      { op: 'selectRect', x: 30, y: 20, width: 10, height: 10, mode: 'add' },
    ])
    expect(readImage(doc, 'selection')).toBe('selection: box [0, 0, 40, 30], 17% of the picture')
    await ok(doc, [{ op: 'selectInvert' }])
    expect(doc.selection![0]).toBe(0)
    expect(doc.selection![15 * 40 + 20]).toBe(255)
    // a fill keeps to the selection
    await ok(doc, [
      { op: 'selectRect', x: 0, y: 0, width: 5, height: 5 },
      { op: 'fill', color: '#00ff00' },
    ])
    expect(at(doc.layers[0]!.pixels, 1, 1)).toEqual([0, 255, 0, 255])
    expect(at(doc.layers[0]!.pixels, 6, 6)).toEqual([255, 0, 0, 255])
    await ok(doc, [{ op: 'selectNone' }])
    expect(doc.selection).toBeNull()
  })

  it('select by description is rejected without a model that reads pictures', async () => {
    const doc = picture()
    const subject = async (p: { width: number; height: number }) =>
      new Uint8Array(p.width * p.height).fill(255)
    const op = { op: 'selectDescription', box: [0, 0, 10, 10] }
    const without = await applyImageOps(doc, [op], { subject })
    expect(without).toMatchObject({ failure: { index: 0, reason: 'op_rejected' } })
    expect('failure' in without && without.failure.error).toMatch(
      /needs a model that reads pictures/,
    )
    expect(doc.selection).toBeNull()
    // the cut-out model alone is not enough; with a model that reads pictures it selects in the box
    await ok(doc, [op], { subject, readsPictures: true })
    expect(readImage(doc, 'selection')).toMatch(/box \[0, 0, 10, 10\]/)
    // the other model ops are rejected where no model runs (the command line)
    expect(await applyImageOps(doc, [{ op: 'selectSubject' }])).toMatchObject({
      failure: { error: /needs its model \(the cut-out, upscale, denoise or colorize model\)/ },
    })
  })

  it('layer ops add, reorder, group and mask layers', async () => {
    const doc = picture()
    await ok(doc, [
      { op: 'addLayer', name: 'Paint', fill: '#00ff00' },
      { op: 'addLayer', name: 'Top' },
      { op: 'moveLayer', layer: 2, by: -1 },
      { op: 'selectRect', x: 0, y: 0, width: 20, height: 30 },
      { op: 'addMask', layer: 2 },
      { op: 'setLayer', layer: 2, opacity: 50, blend: 'multiply' },
      { op: 'groupLayer', layer: 1, name: 'Group A' },
      { op: 'renameLayer', layer: 0, name: 'Photo' },
    ])
    expect(doc.history.size).toBe(1)
    const names = doc.layers.map((l) => l.name)
    expect(names).toEqual(['Photo', 'Top', 'Group A', 'Paint'])
    expect(doc.layers[1]!.parent).toBe(doc.layers[2]!.id)
    expect(doc.layers[2]!.kind).toBe('group')
    const paint = doc.layers[3]!
    expect(paint.mask).toBeDefined()
    expect(paint.blend).toBe('multiply')
    expect(paint.opacity).toBe(0.5)
    expect(readImage(doc, 'layers')).toMatch(/#3 "Paint", pixels, multiply, opacity 50%, mask/)
    // one undo takes the whole batch back
    doc.undo()
    expect(doc.layers.map((l) => l.name)).toEqual(['Background'])
    // an adjustment as an adjustment layer
    await ok(doc, [{ op: 'hueSaturation', saturation: -100, asLayer: true }])
    expect(doc.layers[1]).toMatchObject({
      kind: 'adjustment',
      adjustment: { id: 'hueSaturation', values: { hue: 0, saturation: -100 } },
    })
    expect(at(doc.flatten(), 0, 0)[0]).toBe(at(doc.flatten(), 0, 0)[1])
    await ok(doc, [
      { op: 'deleteLayer', layer: 1 },
      { op: 'duplicateLayer', layer: 0 },
      { op: 'mergeDown', layer: 1 },
    ])
    expect(doc.layers).toHaveLength(1)
  })

  it('editMask paints, inverts and turns off a mask inside the selection, deleteMask removes or applies it', async () => {
    const doc = picture()
    await ok(doc, [{ op: 'addMask' }])
    const layer = doc.layers[0]!
    const grey = (x: number, y: number) => at(layer.mask!.pixels, x, y)[0]
    expect(grey(5, 5)).toBe(255)
    // hide the left half: black inside the selection only; the pixels stay
    await ok(doc, [{ op: 'selectRect', x: 0, y: 0, width: 20, height: 30 }])
    await ok(doc, [{ op: 'editMask', fill: 0 }])
    expect(doc.history.steps.at(-1)!.label).toBe('editMask')
    expect([grey(5, 5), grey(30, 5)]).toEqual([0, 255])
    expect(at(layer.pixels, 5, 5)).toEqual([255, 0, 0, 255])
    expect(at(doc.flatten(), 5, 5)[3]).toBe(0)
    // half-way grey, then inverted there
    await ok(doc, [{ op: 'editMask', fill: 50, invert: true }])
    expect(grey(5, 5)).toBe(127)
    expect(grey(30, 5)).toBe(255)
    // off and on again, as the panel's Disable and Enable
    await ok(doc, [{ op: 'editMask', enabled: false }])
    expect(layer.mask!.visible).toBe(false)
    expect(at(doc.flatten(), 5, 5)[3]).toBe(255)
    await ok(doc, [{ op: 'editMask', enabled: true }])
    expect(layer.mask!.visible).toBe(true)
    // each batch is one undo step
    doc.undo()
    expect(layer.mask!.visible).toBe(false)
    doc.redo()
    // apply: the mask goes into the alpha
    await ok(doc, [{ op: 'selectAll' }])
    await ok(doc, [{ op: 'deleteMask', apply: true }])
    expect(layer.mask).toBeUndefined()
    expect(doc.history.steps.at(-1)!.label).toBe('applyMask')
    expect(Math.abs(at(layer.pixels, 5, 5)[3]! - 127)).toBeLessThanOrEqual(1)
    expect(at(layer.pixels, 30, 5)[3]).toBe(255)
    doc.undo()
    expect(layer.mask).toBeDefined()
    // delete: the mask goes, the pixels stay as they were
    await ok(doc, [{ op: 'deleteMask' }])
    expect(layer.mask).toBeUndefined()
    expect(doc.history.steps.at(-1)!.label).toBe('deleteMask')
    expect(at(layer.pixels, 5, 5)).toEqual([255, 0, 0, 255])
  })

  it('editMask invert inside a selection says so in a warning', async () => {
    const doc = picture()
    await ok(doc, [{ op: 'addMask' }, { op: 'selectRect', x: 0, y: 0, width: 20, height: 30 }])
    const limited = await applyImageOps(doc, [{ op: 'editMask', invert: true }])
    expect('warnings' in limited && limited.warnings).toEqual([
      {
        code: 'mask_invert_in_selection',
        message: expect.stringMatching(
          /only inside the current selection \(about 50 % of the canvas\).*selectNone/,
        ),
      },
    ])
    // the pixels' behaviour is as before: inverted inside the selection only
    expect([
      at(doc.layers[0]!.mask!.pixels, 5, 5)[0],
      at(doc.layers[0]!.mask!.pixels, 30, 5)[0],
    ]).toEqual([0, 255])
    // no selection: the whole mask, no warning
    const whole = await applyImageOps(doc, [{ op: 'selectNone' }, { op: 'editMask', invert: true }])
    expect('warnings' in whole && whole.warnings).toBeFalsy()
    // fill alone in a selection is what the selection is for: no warning
    const fill = await applyImageOps(doc, [
      { op: 'selectRect', x: 0, y: 0, width: 20, height: 30 },
      { op: 'editMask', fill: 0 },
    ])
    expect('warnings' in fill && fill.warnings).toBeFalsy()
  })

  it('the vignette recipe in the guide gives a vignette', async () => {
    const layer = readGuide(opGroupTopics(imageOpCatalogBody()), { topic: 'layer' }).output
    const edit = layer.split('\n').find((l) => l.trimStart().startsWith('editMask:'))!
    expect(edit).toMatch(/invert inverts it inside the selection only/)
    expect(edit).toMatch(
      /A vignette: addLayer \{fill:"#000000"\}, selectEllipse, feather, selectInvert, addMask, selectNone/,
    )
    // the same ops, in that order
    const doc = picture()
    await ok(doc, [
      { op: 'addLayer', fill: '#000000' },
      { op: 'selectEllipse', x: 0, y: 0, width: 40, height: 30 },
      { op: 'feather', radius: 4 },
      { op: 'selectInvert' },
      { op: 'addMask' },
      { op: 'selectNone' },
    ])
    const flat = doc.flatten()
    // (nearly) black in the corners, the picture in the middle
    for (const [x, y] of [
      [0, 0],
      [39, 29],
    ] as const)
      for (const c of at(flat, x, y).slice(0, 3)) expect(c).toBeLessThanOrEqual(2)
    expect(at(flat, 10, 15)).toEqual([255, 0, 0, 255])
    expect(at(flat, 30, 15)).toEqual([0, 0, 255, 255])
  })

  it('the mask ops reject a layer without a mask', async () => {
    const doc = picture()
    for (const op of [{ op: 'editMask', fill: 0 }, { op: 'deleteMask' }]) {
      const result = await applyImageOps(doc, [op])
      expect('failure' in result && result.failure.error).toMatch(/has no mask/)
    }
    // nothing to do
    await ok(doc, [{ op: 'addMask' }])
    const empty = await applyImageOps(doc, [{ op: 'editMask' }])
    expect('failure' in empty && empty.failure.error).toMatch(/fill, invert or enabled/)
    expect(doc.history.size).toBe(1)
  })

  it('a library picture is inserted as a layer by its name', async () => {
    const doc = picture()
    const library: ApplyEnv['library'] = async (name) =>
      name === 'cat-001.webp' ? { pixels: solid(80, 60, [0, 255, 0, 255]), title: 'A cat' } : null
    await ok(doc, [{ op: 'insertPicture', name: 'cat-001.webp' }], { library })
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'A cat'])
    // scaled down to fit the picture
    expect(at(doc.layers[1]!.pixels, 20, 15)).toEqual([0, 255, 0, 255])
    expect(doc.history.steps.at(-1)!.label).toBe('libraryInsert')
    expect(
      await applyImageOps(doc, [{ op: 'insertPicture', name: 'nope.webp' }], { library }),
    ).toMatchObject({
      failure: { reason: 'target_not_found', error: /use a name from picture_search/ },
    })
  })
})

describe('transparency and masks through the agent', () => {
  it('the preview shows transparency over a checkerboard and says its transparent share', () => {
    const doc = picture()
    // the right half (blue) made fully transparent, its colours kept
    const p = doc.layers[0]!.pixels
    for (let y = 0; y < 30; y++) for (let x = 20; x < 40; x++) p.data[(y * 40 + x) * 4 + 3] = 0
    const shown = previewOf(doc)
    expect(shown.scale).toBe(1)
    expect(shown.text).toMatch(/transparent 50%/)
    expect(shown.text).toMatch(/checkerboard/)
    // every preview pixel is opaque; the transparent half is light grey or white, never the hidden blue
    for (let i = 3; i < shown.pixels.data.length; i += 4) expect(shown.pixels.data[i]).toBe(255)
    const greys = new Set<number>()
    for (let y = 0; y < 30; y++)
      for (let x = 20; x < 40; x++) {
        const [r, g, b] = at(shown.pixels, x, y)
        expect(r).toBe(g)
        expect(g).toBe(b)
        expect(r).toBeGreaterThan(180)
        greys.add(r!)
      }
    // a checkerboard: two greys
    expect(greys.size).toBe(2)
    expect(at(shown.pixels, 0, 0)).toEqual([255, 0, 0, 255])
    // an opaque picture says so
    expect(previewOf(picture()).text).toMatch(/opaque/)
    // a large picture is scaled down to 1024 px
    expect(previewOf(new PictureDoc(2048, 100, solid(2048, 100, [0, 0, 0, 255]))).scale).toBe(0.5)
  })

  it('the guide says fill, gradient and shape paint pixels, never the mask', () => {
    const topics = opGroupTopics(imageOpCatalogBody())
    const paint = readGuide(topics, { topic: 'paint' }).output
    for (const op of ['fill', 'gradient', 'shape']) {
      const line = paint.split('\n').find((l) => l.trimStart().startsWith(`${op}:`))
      expect(line).toMatch(/pixels/)
      expect(line).toMatch(/never (its|the layer's|the) mask/)
    }
    const layer = readGuide(topics, { topic: 'layer' }).output
    const mask = layer.split('\n').find((l) => l.trimStart().startsWith('addMask:'))
    // how a mask is shaped: the selection first, then addMask or editMask
    expect(mask).toMatch(/selection first/)
    expect(mask).toMatch(/editMask/)
    const edit = layer.split('\n').find((l) => l.trimStart().startsWith('editMask:'))
    expect(edit).toMatch(/selection/)
  })

  it('remove background that changes nothing is rejected with that reason', async () => {
    const doc = picture()
    // a cut-out model that keeps everything
    const keep: ApplyEnv = { subject: async (p) => new Uint8Array(p.width * p.height).fill(255) }
    const none = await applyImageOps(doc, [{ op: 'removeBackground', layer: 0 }], keep)
    expect(none).toMatchObject({ failure: { index: 0, op: 'removeBackground' } })
    expect('failure' in none && none.failure.error).toMatch(/nothing/)
    expect(doc.history.size).toBe(0)
    // one that keeps the left half: the summary says how much is now transparent
    const half: ApplyEnv = {
      subject: async (p) =>
        Uint8Array.from({ length: p.width * p.height }, (_, q) => (q % p.width < 20 ? 255 : 0)),
    }
    const done = await ok(doc, [{ op: 'removeBackground', layer: 0 }], half)
    expect(done.summary[0]).toMatch(/50% of it transparent/)
    expect(at(doc.layers[0]!.pixels, 30, 0)[3]).toBe(0)
  })

  it('upscale doubles the picture through the agent and rejects a result above the largest side', async () => {
    const doc = picture()
    // an upscale model that enlarges by nearest neighbour
    const calls: number[] = []
    const env: ApplyEnv = {
      upscale: async (p, scale) => {
        calls.push(scale)
        const out = solid(p.width * scale, p.height * scale, [0, 0, 0, 255])
        for (let y = 0; y < out.height; y++)
          for (let x = 0; x < out.width; x++)
            out.data.set(
              at(p, Math.floor(x / scale), Math.floor(y / scale)).slice(0, 3),
              (y * out.width + x) * 4,
            )
        return out
      },
    }
    // where no upscale model runs (the command line), the op is rejected
    expect(await applyImageOps(doc, [{ op: 'upscale', scale: 2 }])).toMatchObject({
      failure: { op: 'upscale', error: /needs its model/ },
    })
    const done = await ok(doc, [{ op: 'upscale', scale: 2 }], env)
    expect(done.summary[0]).toMatch(/80 × 60/)
    expect([doc.width, doc.height]).toEqual([80, 60])
    expect(at(doc.layers[0]!.pixels, 79, 0)).toEqual([0, 0, 255, 255])
    // the step is named by the late string (English without the user's language)
    expect(doc.history.steps.map((s) => `${s.prefix}: ${s.label}`)).toEqual(['AI: Smart Upscale'])
    // 4096 px a side at most: 320 at 4× is 1280, again 5120: rejected, and the batch with it
    await ok(doc, [{ op: 'upscale', scale: 4 }], env)
    expect([doc.width, doc.height]).toEqual([320, 240])
    const big = await applyImageOps(
      doc,
      [
        { op: 'upscale', scale: 4 },
        { op: 'upscale', scale: 4 },
      ],
      env,
    )
    expect(big).toMatchObject({ failure: { index: 1, op: 'upscale', reason: 'out_of_range' } })
    expect('failure' in big && big.failure.error).toMatch(/at most 4096 px a side/)
    expect([doc.width, doc.height]).toEqual([320, 240])
    expect(calls).toEqual([2, 4, 4])
    // keep size: the same size, one step named Enhance
    await ok(doc, [{ op: 'upscale', scale: 1 }], env)
    expect([doc.width, doc.height]).toEqual([320, 240])
    expect(doc.history.steps.at(-1)!.label).toBe('Smart Enhance')
  })

  it('smartDenoise is an image_apply op that needs its model', async () => {
    const doc = picture()
    const before = at(doc.layers[0]!.pixels, 0, 0)
    // a denoise model that turns every colour black and keeps the alpha
    const env: ApplyEnv = {
      denoise: async (p) => {
        const out = { ...p, data: new Uint8ClampedArray(p.data) }
        for (let i = 0; i < out.data.length; i += 4) out.data.fill(0, i, i + 3)
        return out
      },
    }
    expect(await applyImageOps(doc, [{ op: 'smartDenoise' }])).toMatchObject({
      failure: { op: 'smartDenoise', error: /needs its model/ },
    })
    // inside the selection only, half the layer's grain kept
    doc.selection = new Uint8Array(40 * 30)
    doc.selection[0] = 255
    const done = await ok(doc, [{ op: 'smartDenoise', keepGrain: 50 }], env)
    expect(done.summary[0]).toMatch(/denoised inside the selection, 50% grain kept/)
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([
      ...before.slice(0, 3).map((v) => Math.round(v * (127 / 255))),
      before[3],
    ])
    expect(at(doc.layers[0]!.pixels, 1, 0)).toEqual(before)
    expect(doc.history.steps.map((s) => `${s.prefix}: ${s.label}`)).toEqual(['AI: Smart Denoise'])
    expect(await applyImageOps(doc, [{ op: 'smartDenoise', keepGrain: 101 }], env)).toMatchObject({
      failure: { op: 'smartDenoise', error: /keepGrain/ },
    })
  })

  it("upscale's scale is 1, 2 or 4 in the schema, and 3 is refused before the batch runs", async () => {
    const def = imageOpCatalogBody().ops.find((o) => o.op === 'upscale')!
    expect(JSON.stringify(def)).toContain('[1,2,4]')
    const doc = picture()
    const upscale = vi.fn()
    const rejected = await applyImageOps(
      doc,
      [
        { op: 'flip', direction: 'horizontal' },
        { op: 'upscale', scale: 3 },
      ],
      { upscale },
    )
    expect(rejected).toMatchObject({ failure: { index: 1, op: 'upscale' } })
    expect('failure' in rejected && rejected.failure.error).toMatch(/expected one of 1, 2, 4/)
    expect(upscale).not.toHaveBeenCalled()
    expect(doc.history.size).toBe(0)
  })

  it('an agent upscale the run stopped while it ran commits nothing', async () => {
    const stop = new AbortController()
    upscaleModel.answer = async () => {
      stop.abort()
      return solid(80, 60, [0, 255, 0, 255])
    }
    const doc = picture()
    // the stop reaches the run as a cancellation; the batch rolls back
    await expect(
      applyImageOps(doc, [{ op: 'upscale', scale: 2 }], {
        upscale: (p, scale) => agentUpscale(p, scale, stop.signal),
      }),
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(upscaleModel.signal).toBe(stop.signal)
    expect([doc.width, doc.height]).toEqual([40, 30])
    expect(doc.history.size).toBe(0)
  })
})

describe('the Image tab agent surface', () => {
  const host = (doc = picture(), pictures = false) => ({
    doc: () => doc,
    colors: () => ({ foreground: '#000000', background: '#ffffff' }),
    readsPictures: () => pictures,
    selectionChanged: () => {},
    finishPending: () => {},
    undo: () => doc.undo(),
  })

  it('offers image_read, image_apply, picture_search and guide, and applies one undo step a call', async () => {
    const doc = picture()
    const surface = createPictureAgentSurface(host(doc))
    await surface.inspect({})
    const begun = await surface.beginRun({ runId: 'r1', attachmentIds: [] })
    expect(begun.ok).toBe(true)
    const inspected = await surface.inspect({})
    expect(inspected.ok && inspected.value.manifest.tools.map((t) => t.name)).toEqual([
      'image_read',
      'image_apply',
      'picture_search',
      'guide',
    ])
    // the editor prompt sends saving and exporting to the workspace tools
    expect(inspected.ok && inspected.value.manifest.systemPrompt).toContain(SAVE_THROUGH_WORKSPACE)
    expect(inspected.ok && inspected.value.manifest.systemPrompt).not.toContain(
      'Never save, export',
    )
    const run = (name: string, input: Record<string, unknown>) =>
      surface.execute({ runId: 'r1', call: { id: name, name, input } } as never)
    const applied = await run('image_apply', {
      ops: [{ op: 'levels', channels: [{ white: 200 }] }],
    })
    expect(applied).toMatchObject({ ok: true, value: { mutated: true } })
    expect(doc.history.size).toBe(1)
    const read = await run('image_read', {})
    expect(read.ok && read.value.output).toContain('AI: Levels')
    const guide = await run('guide', { topic: 'size' })
    expect(guide.ok && guide.value.output).toContain('crop:')
    await surface.endRun({ runId: 'r1' } as never)
    expect(await surface.undoRun({ runId: 'r1' } as never)).toMatchObject({
      ok: true,
      value: 'undone',
    })
    expect(doc.history.position).toBe(0)
    surface.dispose()
  })

  it('the lazy surface assesses an edit, so the dock does not ask before an ordinary image_apply', async () => {
    const lazy = createLazyPictureAgentSurface(host())
    const call = { id: 'c', name: 'image_apply', input: { ops: [{ op: 'invertColors' }] } }
    expect(await lazy.assess!({ runId: 'r', call })).toEqual({ ok: true, value: null })
    lazy.dispose()
  })

  it('loads the surface on first use', async () => {
    const lazy = createLazyPictureAgentSurface(host())
    const inspected = await lazy.inspect({})
    expect(inspected.ok).toBe(true)
    lazy.dispose()
    expect(await lazy.inspect({})).toMatchObject({ ok: false, code: 'disposed' })
  })
})
