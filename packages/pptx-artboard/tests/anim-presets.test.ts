// SPDX-License-Identifier: Apache-2.0
// PowerPoint's animation presets (docs/spec/pptx-mapping.md, Animation presets): each
// entrance, emphasis, exit and motion-path preset imports as its listed effect and saves
// with the same presetClass, presetID and presetSubtype.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { createDocument, createShape, effectOf } from '@gladoffice/artboard/model'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx } from '../src/index'
import { allPresets, keptPreset } from '../src/anim-presets'

const SLIDE = 'ppt/slides/slide1.xml'

/** presets the engine plays with its own writer: they keep their ids without the table */
const ENGINE: Record<string, number[]> = {
  entr: [1, 2, 10, 16, 22, 23, 26, 30],
  emph: [6, 8, 26, 32],
  exit: [1, 2, 10, 22, 23, 30],
  path: [0],
}

/** an effect of the class whose written ids are swapped for the preset's, as PowerPoint saves it */
const BASE: Record<string, { effect: string; ids: string; path?: string }> = {
  entr: { effect: 'fade', ids: 'presetID="10" presetClass="entr" presetSubtype="0"' },
  emph: { effect: 'pulse', ids: 'presetID="26" presetClass="emph" presetSubtype="0"' },
  exit: { effect: 'fade-out', ids: 'presetID="10" presetClass="exit" presetSubtype="0"' },
  path: {
    effect: 'path',
    ids: 'presetID="0" presetClass="path" presetSubtype="0"',
    path: 'M0 0 L100 0',
  },
}

async function presetDeck(cls: string, id: number, sub: number): Promise<Uint8Array> {
  const doc = createDocument({ width: 960, height: 540 })
  const shape = createShape({ shapeId: 'rect', x: 100, y: 100, width: 200, height: 100 })
  const base = BASE[cls]!
  shape.animation = {
    effect: base.effect,
    duration: 500,
    delay: 0,
    trigger: 'click',
    order: 1,
    ...(base.path ? { path: base.path } : {}),
  } as never
  doc.pages[0]!.elements.push(shape)
  const zip = unzipSync((await exportPptx(doc)).bytes)
  const xml = strFromU8(zip[SLIDE]!)
  expect(xml).toContain(base.ids)
  zip[SLIDE] = strToU8(
    xml.replace(base.ids, `presetID="${id}" presetClass="${cls}" presetSubtype="${sub}"`),
  )
  return zipSync(zip)
}

const writtenIds = (bytes: Uint8Array) =>
  [
    ...strFromU8(unzipSync(bytes)[SLIDE]!).matchAll(
      /presetID="(\d+)" presetClass="(\w+)" presetSubtype="(\d+)"/g,
    ),
  ].map((m) => `${m[2]}:${m[1]}:${m[3]}`)

const tabled = allPresets().filter(({ cls, id }) => !ENGINE[cls]!.includes(id))

describe.each(['entr', 'emph', 'exit', 'path'])('PowerPoint %s presets', (cls) => {
  const presets = tabled.filter((p) => p.cls === cls)

  it.each(presets.map((p) => [p.id, p.preset.name, p]))(
    'preset %i (%s) imports as its listed effect and saves with the same ids',
    async (id, _name, { preset }) => {
      // an iris shape's subtype is opening out (32) or closing in (16) only
      const sub = cls === 'path' ? 0 : preset.sides === 'iris' ? 32 : 4
      const { doc, report } = await importPptx(await presetDeck(cls, id as number, sub))
      const animation = doc.pages[0]!.elements[0]!.animation!
      expect(animation.effect).toBe(preset.effect)
      expect(animation.pptxPreset).toBe(`${cls}:${id}:${sub}`)
      if (preset.params) expect(animation.params).toEqual(preset.params)
      const approx = report.items.find((i) => i.code === 'animation.effect')?.severity
      expect(approx).toBe(preset.exact ? undefined : 'approx')
      const saved = await exportPptx(doc)
      expect(writtenIds(saved.bytes)).toEqual([`${cls}:${id}:${sub}`])
    },
  )
})

describe('presets the engine plays itself', () => {
  it.each([
    ['Bounce', 26, 0],
    ['Float', 30, 0],
  ] as const)('the %s entrance (%i:%i) keeps its ids', async (_name, id, sub) => {
    const { doc } = await importPptx(await presetDeck('entr', id, sub))
    const animation = doc.pages[0]!.elements[0]!.animation!
    expect(animation.pptxPreset).toBe(`entr:${id}:${sub}`)
    expect(writtenIds((await exportPptx(doc)).bytes)).toEqual([`entr:${id}:${sub}`])
  })
})

describe('Shrink & Turn and Float Out', () => {
  it('shrink-turn saves as Shrink & Turn', async () => {
    const doc = createDocument({ width: 960, height: 540 })
    const shape = createShape({ shapeId: 'rect', x: 100, y: 100, width: 200, height: 100 })
    shape.animation = { effect: 'shrink-turn', duration: 500, delay: 0, trigger: 'click', order: 1 }
    doc.pages[0]!.elements.push(shape)
    expect(writtenIds((await exportPptx(doc)).bytes)).toEqual(['exit:31:0'])
  })

  it('a Float Out (exit 30) keeps its id', async () => {
    const { doc } = await importPptx(await presetDeck('exit', 30, 0))
    const animation = doc.pages[0]!.elements[0]!.animation!
    expect(animation).toMatchObject({ effect: 'shrink-turn', pptxPreset: 'exit:30:0' })
    expect(writtenIds((await exportPptx(doc)).bytes)).toEqual(['exit:30:0'])
  })
})

describe('Box, Circle, Diamond and Plus as iris shapes', () => {
  it.each([
    [4, 'rectangle', 'box'],
    [6, 'circle', 'circle'],
    [8, 'diamond', 'diamond'],
    [13, 'cross', 'plus'],
  ] as const)('preset %i plays as iris %s and saves with its filter', async (id, shape, filter) => {
    const { doc, report } = await importPptx(await presetDeck('entr', id, 32))
    const animation = doc.pages[0]!.elements[0]!.animation!
    expect(animation.effect).toBe('iris')
    expect(animation.params?.shape ?? 'circle').toBe(shape)
    expect(report.items.find((i) => i.code === 'animation.effect')).toBeUndefined()
    const saved = await exportPptx(doc)
    expect(writtenIds(saved.bytes)).toEqual([`entr:${id}:32`])
    expect(strFromU8(unzipSync(saved.bytes)[SLIDE]!)).toContain(`filter="${filter}(out)"`)
    if (xmllintAvailable()) expect(await validatePptx(saved.bytes)).toEqual([])
  })

  it('an iris of the editor saves as its shape; off the centre it stays a zoom', async () => {
    const deck = async (params: Record<string, unknown>) => {
      const doc = createDocument({ width: 960, height: 540 })
      const shape = createShape({ shapeId: 'rect', x: 100, y: 100, width: 200, height: 100 })
      shape.animation = {
        effect: 'iris',
        duration: 500,
        delay: 0,
        trigger: 'click',
        order: 1,
        params,
      } as never
      doc.pages[0]!.elements.push(shape)
      return writtenIds((await exportPptx(doc)).bytes)
    }
    expect(await deck({ shape: 'diamond' })).toEqual(['entr:8:32'])
    expect(await deck({})).toEqual(['entr:6:32'])
    expect(await deck({ x: 20 })).toEqual(['entr:23:16'])
  })

  it('a changed shape drops the kept preset', () => {
    expect(keptPreset('entr:4:16', 'iris', { shape: 'rectangle' })).toEqual({
      cls: 'entr',
      id: 4,
      sub: 16,
    })
    expect(keptPreset('entr:4:16', 'iris', { shape: 'diamond' })).toBeNull()
  })

  it('iris opens a rectangle, a diamond or a cross from the centre', () => {
    const at = (params: Record<string, unknown>) =>
      effectOf('iris').keyframes!({ params, box: { width: 100, height: 50 } } as never)
    expect(at({ shape: 'rectangle' }).map((k) => k.inset)).toEqual([
      [50, 50, 50, 50],
      [0, 0, 0, 0],
    ])
    expect(at({ shape: 'diamond' })[1]!.polygon).toEqual([50, -50, 150, 50, 50, 150, -50, 50])
    const cross = at({ shape: 'cross' })
    expect(cross[0]!.polygon!.length).toBe(24)
    expect([...new Set(cross[1]!.polygon)].sort((a, b) => a - b)).toEqual([-50, 0, 100, 150])
    // halfway between the two keyframes, as the player draws it, it is a cross and no box
    const half = cross[0]!.polygon!.map((v, i) => (v + cross[1]!.polygon![i]!) / 2)
    expect([...new Set(half)].sort((a, b) => a - b)).toEqual([0, 25, 75, 100])
    expect(at({})[0]!.circle).toEqual([0, 50, 50])
  })
})

describe('Wheel as wheel', () => {
  it.each([1, 2, 3, 4, 8])(
    'Wheel with %i spokes plays as wheel and saves with its filter',
    async (spokes) => {
      const { doc, report } = await importPptx(await presetDeck('entr', 21, spokes))
      const animation = doc.pages[0]!.elements[0]!.animation!
      expect(animation.effect).toBe('wheel')
      expect(Number(animation.params?.spokes ?? 1)).toBe(spokes)
      expect(report.items.find((i) => i.code === 'animation.effect')).toBeUndefined()
      const saved = await exportPptx(doc)
      expect(writtenIds(saved.bytes)).toEqual([`entr:21:${spokes}`])
      expect(strFromU8(unzipSync(saved.bytes)[SLIDE]!)).toContain(`filter="wheel(${spokes})"`)
      if (xmllintAvailable()) expect(await validatePptx(saved.bytes)).toEqual([])
    },
  )

  it('wheel sweeps its spokes round the centre', () => {
    const at = (spokes: number, p: number) =>
      effectOf('wheel').sample!(p, { params: { spokes } } as never).polygon!
    // a wedge: the centre and 13 points on its arc, the same count at any progress
    expect(at(1, 0).length).toBe(28)
    expect(at(1, 1).length).toBe(28)
    expect(at(4, 0.5).length).toBe(4 * 28)
    expect(at(1, 0).slice(0, 4)).toEqual([50, 50, 50, -22])
  })
})

describe('Split as barn-door', () => {
  it.each([
    [21, { inward: true }, 'barn(inVertical)'],
    [26, { axis: 'horizontal', inward: true }, 'barn(inHorizontal)'],
    [37, undefined, 'barn(outVertical)'],
    [42, { axis: 'horizontal' }, 'barn(outHorizontal)'],
  ] as const)(
    'Split %i plays as barn-door %j and saves with its subtype and filter',
    async (sub, params, filter) => {
      const { doc, report } = await importPptx(await presetDeck('entr', 16, sub))
      const animation = doc.pages[0]!.elements[0]!.animation!
      expect(animation.effect).toBe('barn-door')
      expect(animation.params).toEqual(params)
      expect(report.items.find((i) => i.code === 'animation.effect')).toBeUndefined()
      const saved = await exportPptx(doc)
      expect(writtenIds(saved.bytes)).toEqual([`entr:16:${sub}`])
      expect(strFromU8(unzipSync(saved.bytes)[SLIDE]!)).toContain(`filter="${filter}"`)
      if (xmllintAvailable()) expect(await validatePptx(saved.bytes)).toEqual([])
    },
  )

  it('barn-door opens from the middle line, or closes in from the edges', () => {
    const at = (params: Record<string, unknown>) =>
      effectOf('barn-door').keyframes!({ params, box: { width: 100, height: 50 } } as never)
    expect(at({}).map((k) => k.polygon)).toEqual([
      [50, 0, 50, 0, 50, 100, 50, 100],
      [0, 0, 100, 0, 100, 100, 0, 100],
    ])
    expect(at({ axis: 'horizontal' })[0]!.polygon).toEqual([0, 50, 0, 50, 100, 50, 100, 50])
    const inward = at({ inward: true })
    expect(inward[0]!.polygon).toEqual([
      0, 0, 0, 0, 0, 100, 100, 100, 100, 0, 100, 0, 100, 100, 0, 100,
    ])
    expect(inward[1]!.polygon!.length).toBe(16)
  })
})

describe('preset subtypes', () => {
  it.each([
    ['entr', 7, 8, 'fly-left', undefined],
    ['entr', 7, 1, 'fly-down', undefined],
    ['exit', 7, 1, 'fly-out-up', undefined],
    ['entr', 12, 2, 'wipe', { from: 'right' }],
    ['exit', 12, 8, 'wipe-out', { to: 'left' }],
    ['entr', 3, 10, 'blinds', { axis: 'vertical' }],
    ['entr', 3, 5, 'blinds', undefined],
    ['entr', 14, 10, 'blinds', { axis: 'vertical' }],
    ['entr', 18, 12, 'diagonal-wipe', { from: 'left' }],
    ['entr', 18, 3, 'diagonal-wipe', { from: 'right' }],
  ] as const)('%s:%i:%i plays as %s %j and keeps its ids', async (cls, id, sub, effect, params) => {
    const { doc } = await importPptx(await presetDeck(cls, id, sub))
    const animation = doc.pages[0]!.elements[0]!.animation!
    expect(animation.effect).toBe(effect)
    expect(animation.params).toEqual(params)
    expect(writtenIds((await exportPptx(doc)).bytes)).toEqual([`${cls}:${id}:${sub}`])
  })
})

describe('a kept preset', () => {
  it('is dropped once the effect changes to another one', () => {
    const vertical = { axis: 'vertical' }
    expect(keptPreset('entr:3:10', 'blinds', vertical)).toEqual({ cls: 'entr', id: 3, sub: 10 })
    expect(keptPreset('entr:3:10', 'zoom')).toBeNull()
    expect(keptPreset('exit:7:4', 'fly-out-down')).toEqual({ cls: 'exit', id: 7, sub: 4 })
    expect(keptPreset('entr:999:0', 'fade')).toBeNull()
    expect(keptPreset(undefined, 'fade')).toBeNull()
  })

  it('a changed side or axis writes the subtype that names it', () => {
    expect(keptPreset('exit:7:4', 'fly-out-left')).toEqual({ cls: 'exit', id: 7, sub: 8 })
    expect(keptPreset('entr:7:4', 'fly-down')).toEqual({ cls: 'entr', id: 7, sub: 1 })
    expect(keptPreset('entr:3:10', 'blinds')).toEqual({ cls: 'entr', id: 3, sub: 5 })
    // a subtype the table does not read stays while nothing changed
    expect(keptPreset('entr:7:0', 'fly-up')).toEqual({ cls: 'entr', id: 7, sub: 0 })
  })

  it.each([
    ['exit', 7, 4, { effect: 'fly-out-left' }, 8],
    ['entr', 7, 4, { effect: 'fly-right' }, 2],
    ['entr', 12, 4, { params: { from: 'right' } }, 2],
    ['exit', 12, 4, { params: { to: 'top' } }, 1],
    ['entr', 3, 5, { params: { axis: 'vertical' } }, 10],
    ['entr', 14, 10, { params: { axis: 'horizontal' } }, 5],
    ['entr', 18, 12, { params: { from: 'right' } }, 6],
  ] as const)(
    '%s:%i:%i edited to %j saves subtype %i and reopens the same',
    async (cls, id, sub, edit, next) => {
      const { doc } = await importPptx(await presetDeck(cls, id, sub))
      const animation = doc.pages[0]!.elements[0]!.animation!
      Object.assign(animation, edit)
      const saved = await exportPptx(doc)
      expect(writtenIds(saved.bytes)).toEqual([`${cls}:${id}:${next}`])
      const again = (await importPptx(saved.bytes)).doc.pages[0]!.elements[0]!.animation!
      expect(again.effect).toBe(animation.effect)
      expect(again.pptxPreset).toBe(`${cls}:${id}:${next}`)
      const params: Record<string, string> = 'params' in edit ? edit.params : {}
      // horizontal is the blinds' own axis, so it is not written into params
      if (params.axis !== 'horizontal') expect(again.params ?? {}).toMatchObject(params)
    },
  )

  it('an edited effect saves with its own preset', async () => {
    const { doc } = await importPptx(await presetDeck('entr', 3, 10))
    doc.pages[0]!.elements[0]!.animation!.effect = 'zoom'
    expect(writtenIds((await exportPptx(doc)).bytes)).toEqual(['entr:23:16'])
  })

  it.each([
    ['entr', 3, 10],
    ['emph', 1, 2],
    ['exit', 7, 4],
    ['path', 1, 0],
  ] as const)('timing written with kept presets is schema-valid (%s:%i)', async (cls, id, sub) => {
    const { doc } = await importPptx(await presetDeck(cls, id, sub))
    const saved = await exportPptx(doc)
    expect(writtenIds(saved.bytes)).toEqual([`${cls}:${id}:${sub}`])
    if (xmllintAvailable()) expect(await validatePptx(saved.bytes)).toEqual([])
  })
})
