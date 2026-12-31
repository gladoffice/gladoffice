// SPDX-License-Identifier: Apache-2.0
// docs/spec/gladimage.md
import { zlibSync } from 'fflate'
import { expect, it } from 'vitest'
import { concat, pngChunk, pngHeader, PNG_SIGNATURE } from '@gladoffice/platform/png'
import { dec, enc } from '@gladoffice/gladformat'
import { newerFormatOf } from '@gladoffice/platform/newer-format'
import { listingOf } from '@gladoffice/platform/package-entries'
import { editorLimits } from '../src/doc'
import { carried } from '../src/formats/carry'
import { LARGEST, LARGEST_LAYER } from '../src/whole'
import type { LayerData } from '../src/codec'
import {
  gladImageEntries,
  gladimageFolderFormat,
  packGladImage,
  readGladImage,
  unpackGladImage,
  type GladImage,
} from '../src/formats/gladimage'
import { isGladimagePackage as isGladImageZip } from '@gladoffice/platform/zip-head'
import type { Pixels } from '../src/pixels'

const W = 3
const H = 2
function filled(r: number, g: number, b: number, a = 255): Pixels {
  const data = new Uint8ClampedArray(W * H * 4)
  for (let i = 0; i < data.length; i += 4) data.set([r, g, b, a], i)
  return { width: W, height: H, data }
}
const empty = (): Pixels => ({ width: W, height: H, data: new Uint8ClampedArray(W * H * 4) })

const entriesOf = (layers: LayerData[], rest: Partial<GladImage> = {}) =>
  gladImageEntries({ width: W, height: H, layers, ...rest })
/** the entries with image.json changed by `edit` */
const edited = (edit: (manifest: Record<string, any>) => void, layers = stack()) => {
  const files = entriesOf(layers)
  const manifest = JSON.parse(dec(files.get('image.json')!))
  edit(manifest)
  return files.set('image.json', enc(JSON.stringify(manifest)))
}

/** bottom first, a group above its two layers, one with a mask, and an adjustment layer */
function stack(): LayerData[] {
  return [
    { name: 'Background', visible: true, opacity: 1, pixels: filled(255, 255, 255) },
    {
      name: 'Red',
      visible: true,
      opacity: 0.5,
      pixels: filled(255, 0, 0),
      parent: 7,
      blend: 'multiply',
      locked: true,
    },
    {
      name: 'Blue',
      visible: false,
      opacity: 1,
      pixels: filled(0, 0, 255, 128),
      parent: 7,
      mask: { visible: true, pixels: filled(200, 200, 200) },
      style: { stroke: { color: '#000000', size: 2, position: 'outside', opacity: 100 } },
    },
    {
      name: 'Group',
      visible: true,
      opacity: 1,
      pixels: empty(),
      kind: 'group',
      id: 7,
      folded: true,
      blend: 'passThrough',
    },
    {
      name: 'Levels',
      visible: true,
      opacity: 0.8,
      pixels: empty(),
      kind: 'adjustment',
      adjustment: { id: 'brightness', values: { brightness: 20 } },
      active: true,
    },
  ]
}

const comparable = (layers: LayerData[]) =>
  layers.map(({ pixels, mask, id: _id, key: _key, parent, ...rest }) => ({
    ...rest,
    pixels: rest.kind ? null : [...pixels.data],
    mask: mask && { visible: mask.visible, pixels: [...mask.pixels.data] },
    inGroup: parent !== undefined,
  }))

it('a layered picture survives a .gladimage round trip', () => {
  const zip = packGladImage(entriesOf(stack()))
  expect(isGladImageZip(zip)).toBe(true)
  const back = readGladImage(unpackGladImage(zip))
  expect([back.width, back.height]).toEqual([W, H])
  expect(comparable(back.layers)).toEqual(comparable(stack()))
  // the group's layers name the group's new id
  const group = back.layers.find((l) => l.kind === 'group')!
  expect(back.layers.filter((l) => l.parent === group.id).map((l) => l.name)).toEqual([
    'Red',
    'Blue',
  ])
})

it('identical layers share one media file and the bytes are the same on every save', () => {
  const twins: LayerData[] = [
    { name: 'A', visible: true, opacity: 1, pixels: filled(10, 20, 30) },
    { name: 'B', visible: true, opacity: 1, pixels: filled(10, 20, 30) },
  ]
  const files = entriesOf(twins)
  expect([...files.keys()].filter((k) => k.startsWith('media/'))).toHaveLength(1)
  expect(packGladImage(files)).toEqual(packGladImage(entriesOf(twins)))
})

it('image.json is stable pretty JSON, top first, groups nested', () => {
  const json = dec(entriesOf(stack()).get('image.json')!)
  const manifest = JSON.parse(json)
  expect(manifest).toMatchObject({ format: 'gladimage', schema: 1, width: W, height: H })
  expect(manifest.layers.map((l: { name: string }) => l.name)).toEqual([
    'Levels',
    'Group',
    'Background',
  ])
  expect(manifest.layers[1].layers.map((l: { name: string }) => l.name)).toEqual(['Blue', 'Red'])
  expect(manifest.layers[1].pixels).toBeUndefined()
  expect(Object.keys(manifest.layers[1].layers[0])).toEqual([
    'id',
    'name',
    'visible',
    'opacity',
    'pixels',
    'mask',
    'style',
  ])
  expect(json).toContain('\n    {\n')
  expect(json.endsWith('}\n')).toBe(true)
})

it('a layer keeps its id across saves; a duplicate and a new layer get their own', () => {
  const ids = (layers: LayerData[]) =>
    JSON.parse(dec(entriesOf(layers).get('image.json')!)).layers.map((l: { id: string }) => l.id)
  const plain: LayerData[] = [
    { name: 'A', visible: true, opacity: 1, pixels: filled(1, 2, 3) },
    { name: 'B', visible: true, opacity: 1, pixels: filled(4, 5, 6) },
  ]
  // without ids yet: derived, so the same picture gets the same ids
  const first = ids(plain)
  expect(first).toEqual(ids(plain))
  expect(first.every((id: string) => /^[a-km-z2-9]{6}$/.test(id))).toBe(true)
  // read back, the layers carry them; a layer added below and a duplicate of B
  const back = readGladImage(entriesOf(plain)).layers
  const [a, b] = back
  const edited = [{ ...a!, key: undefined, name: 'New' }, a!, b!, { ...b! }]
  const after = ids(edited)
  // top first: the duplicate (new id), B, A (both kept), the new layer (its own)
  expect(after.slice(1, 3)).toEqual(first)
  expect(new Set(after).size).toBe(4)
})

it('a .gladimage with a missing layer file is refused with its entry', () => {
  const files = entriesOf(stack())
  const media = [...files.keys()].find((k) => k.startsWith('media/'))!
  files.delete(media)
  expect(() => readGladImage(files)).toThrow(media)
  const wrong = entriesOf(stack())
  wrong.set('mimetype', new TextEncoder().encode('application/zip'))
  expect(() => readGladImage(wrong)).toThrow('mimetype')
})

it('a layer PNG saved by another program is read', () => {
  // an RGB PNG (no alpha) whose rows use the Sub and Up filters
  const rows = [
    [1, 10, 20, 30, 5, 5, 5, 5, 5, 5],
    [2, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  ]
  const raw = new Uint8Array(rows.flat())
  const png = concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', pngHeader(3, 2, 8, 2)),
    pngChunk('IDAT', zlibSync(raw)),
    pngChunk('IEND', []),
  ])
  const files = entriesOf([{ name: 'Edited', visible: true, opacity: 1, pixels: empty() }])
  const path = [...files.keys()].find((k) => k.startsWith('media/'))!
  files.set(path, png)
  const [layer] = readGladImage(files).layers
  expect([...layer!.pixels.data.slice(0, 12)]).toEqual([
    10, 20, 30, 255, 15, 25, 35, 255, 20, 30, 40, 255,
  ])
  expect([...layer!.pixels.data.slice(12, 16)]).toEqual([11, 21, 31, 255])
})

const box = (x: number, y: number, width: number, height: number, grey = 0) => ({
  x,
  y,
  pixels: {
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4).map((_, i) => (i % 4 === 3 ? 255 : grey)),
  },
})

it('pixels outside the canvas survive the round trip, a layer’s and a mask’s, cut to what a layer keeps', () => {
  const layer: LayerData = {
    name: 'Wide',
    visible: true,
    opacity: 1,
    pixels: filled(1, 2, 3),
    outside: box(-2, 0, 2, 1, 9),
    mask: { visible: true, pixels: filled(255, 255, 255), outside: box(W, 1, 1, 1) },
  }
  const back = readGladImage(unpackGladImage(packGladImage(entriesOf([layer])))).layers[0]!
  expect(back.outside).toEqual(layer.outside)
  expect(back.mask!.outside).toEqual(layer.mask!.outside)
  // a file from elsewhere that keeps more: only what the editor keeps comes in
  const far = { ...layer, outside: box(W - LARGEST_LAYER.side - 5, 0, 6, 1, 9) }
  expect(readGladImage(entriesOf([far])).layers[0]!.outside).toMatchObject({
    x: W - LARGEST_LAYER.side,
    pixels: { width: 1, height: 1 },
  })
})

it('a picture whose layers a reader would refuse as too large together is not written', () => {
  // the sizes alone are counted, before a pixel is read
  const pixels = { width: 8192, height: 6100, data: new Uint8ClampedArray(0) }
  const layers = Array.from({ length: 22 }, (_, i) => ({
    name: `L${i}`,
    visible: true,
    opacity: 1,
    pixels,
  }))
  expect(() => gladImageEntries({ width: 8192, height: 6100, layers })).toThrow(
    'the layers are too large to open together',
  )
})

it('the paper and the Info survive the round trip', () => {
  const info = { title: 'Harbour', authors: [{ name: 'Ada Lovelace' }] }
  expect(readGladImage(entriesOf(stack(), { paper: 'canvas', info }))).toMatchObject({
    paper: 'canvas',
    info,
  })
  expect(dec(entriesOf(stack(), { paper: 'smooth' }).get('image.json')!)).not.toContain('paper')
})

it('a newer major version is refused as every format’s, a newer minor opens and is named', () => {
  let error: unknown
  try {
    readGladImage(edited((m) => (m.schema = 2)))
  } catch (e) {
    error = e
  }
  expect(newerFormatOf(error)).toEqual({ format: 'gladimage', fileSchema: 2, appSchema: 1 })
  const minor = edited((m) => Object.assign(m, { minor: 3, sparkle: true }))
  expect(readGladImage(minor)).toMatchObject({ newer: true, width: W })
})

it('an unknown field is ignored, and a save keeps it on the picture, its Info and its layer', () => {
  const media = 'media/0123456789abcdef.bin'
  const opened = edited((m) => {
    m.sparkle = { glow: media }
    m.info = { title: 'Harbour', shelf: 4 }
    m.layers[1].sparkle = 'group'
    m.layers[1].layers[0].sparkle = 'child'
  }).set(media, new Uint8Array([1, 2, 3]))
  const picture = readGladImage(opened)
  expect(picture.layers).toHaveLength(5)
  expect(picture.info).toEqual({ title: 'Harbour' })
  // saved after the group's layer above went: what it had goes with it, the rest stays
  const group = picture.layers.find((l) => l.kind === 'group')!
  const child = picture.layers.filter((l) => l.parent === group.id).at(-1)!
  const save = (layers: LayerData[]) => {
    const { width, height } = picture
    // the Info edited meanwhile: the save's own values win
    const info = { title: 'Pier' }
    const zip = packGladImage(gladImageEntries({ width, height, layers, info }))
    const files = unpackGladImage(carried(zip, packGladImage(opened)))
    return { files, manifest: JSON.parse(dec(files.get('image.json')!)) }
  }
  const { files, manifest } = save(picture.layers)
  expect(manifest).toMatchObject({ sparkle: { glow: media }, info: { title: 'Pier', shelf: 4 } })
  expect(files.get(media)).toEqual(new Uint8Array([1, 2, 3]))
  expect(manifest.layers[1].sparkle).toBe('group')
  expect(manifest.layers[1].layers[0].sparkle).toBe('child')
  const less = save(picture.layers.filter((l) => l !== child)).manifest
  expect(less.layers[1].sparkle).toBe('group')
  expect(JSON.stringify(less)).not.toContain('"child"')
  // of a newer version's file a copy holds what this version knows
  const newer = edited((m) => Object.assign(m, { minor: 1, sparkle: 1 }))
  const copy = carried(packGladImage(entriesOf(stack())), packGladImage(newer))
  expect(dec(unpackGladImage(copy).get('image.json')!)).not.toContain('sparkle')
})

it('an author listed twice, once as author in words, keeps the unknown field of each', () => {
  const authors = [
    { name: 'Sam', role: 'author', page: 1 },
    { name: 'Sam', role: 'editor', page: 2 },
  ]
  const opened = edited((m) => (m.info = { title: 'Harbour', authors }))
  const { width, height, layers, info } = readGladImage(opened)
  const zip = packGladImage(
    gladImageEntries({ width, height, layers, info: { ...info, title: 'Pier' } }),
  )
  const saved = unpackGladImage(carried(zip, packGladImage(opened)))
  expect(JSON.parse(dec(saved.get('image.json')!)).info).toEqual({
    title: 'Pier',
    authors: [
      { name: 'Sam', page: 1 },
      { name: 'Sam', role: 'editor', page: 2 },
    ],
  })
})

it('a folder of a newer version owns nothing, so no save writes over or removes its files', async () => {
  const owned = (files: Map<string, Uint8Array>) =>
    gladimageFolderFormat.listedEntries(listingOf(files))
  expect((await owned(entriesOf(stack())))!.size).toBeGreaterThan(3)
  expect(await owned(edited((m) => (m.schema = 2)))).toBeNull()
  expect(await owned(edited((m) => (m.minor = 1)))).toBeNull()
  expect(await owned(edited((m) => (m.format = 'other')))).toBeNull()
})

it('a file with a wrong size, value or layer file is refused before its pixels are read', () => {
  expect(LARGEST).toEqual(
    editorLimits({ userAgentData: { brands: [{ brand: 'Chromium' }], mobile: false } }),
  )
  expect(() => readGladImage(edited((m) => (m.width = 100_000)))).toThrow('size')
  expect(() => readGladImage(edited((m) => (m.width = 4)))).toThrow('the picture 4 × 2')
  expect(() => readGladImage(edited((m) => (m.layers[0].kind = 'folder')))).toThrow('kind')
  expect(() => readGladImage(edited((m) => (m.layers[2].pixels = '../../secret.png')))).toThrow(
    'names no layer file',
  )
  // rows cut short, and more of them than the picture has
  for (const rows of [1, 50]) {
    const files = entriesOf([{ name: 'A', visible: true, opacity: 1, pixels: empty() }])
    const path = [...files.keys()].find((k) => k.startsWith('media/'))!
    files.set(
      path,
      concat([
        PNG_SIGNATURE,
        pngChunk('IHDR', pngHeader(W, H, 8, 6)),
        pngChunk('IDAT', zlibSync(new Uint8Array((W * 4 + 1) * rows))),
        pngChunk('IEND', []),
      ]),
    )
    expect(() => readGladImage(files)).toThrow('damaged')
  }
})

it('a text box takes its CSS from us, never from the file', () => {
  const text = {
    spec: {
      ...{ x: 0, y: 0, value: 'Hi', font: 'Arial', size: 12, bold: false, color: '#000000' },
      box: { extra: { vertical: false }, css: 'background: url(https://example.com/x)' },
    },
    box: [0, 0, 1, 1] as [number, number, number, number],
  }
  const layer: LayerData = { name: 'Hi', visible: true, opacity: 1, pixels: empty(), text }
  expect(readGladImage(entriesOf([layer])).layers[0]!.text!.spec.box).toEqual({
    extra: { vertical: false },
    css: '',
  })
})
