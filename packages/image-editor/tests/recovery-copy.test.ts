// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// What a recovery copy holds and what a tab restored from it saves (docs/spec/image-editor.md,
// Recovery copies).
import { writePsdUint8Array } from 'ag-psd'
import { fireEvent } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EditorCapture, EditorHandle, OfficeFile } from '@gladoffice/platform'
import { encodePng } from '@gladoffice/platform/png'
import { adjustmentDef } from '../src/adjust/registry'
import { decode, recoveryBytes, saveBytes, type SaveType } from '../src/codec'
import { docFrom, makeLayer, PictureDoc } from '../src/doc'
import { ownParts, withOwnParts } from '../src/formats/carry'
import { gifFrames } from '../src/formats/gif-frames'
import { readPngInfo } from '../src/formats/png-info'
import { decodePsd } from '../src/formats/psd'
import { composite } from '../src/layers/composite'
import { decodeTga, encodeTga } from '../src/formats/tga'
import { decodeTiff } from '../src/formats/tiff'
import { addAdjustmentLayer, addMask, groupLayer } from '../src/layers/model'
import type { Layer } from '../src/pixels'
import { baseStyle } from '../src/text/runs'
import { mountEditor } from '../src/shell.svelte'
import { ascii, exifBlock, icc, jpegFile, page, tiffBlock, XMP_PACKET } from './file-parts'
import { at, clickMenu, found, press, solid, stubBrowser } from './harness'

vi.mock('@gladoffice/fonts', () => ({ ensureFont: vi.fn() }))
// the default tools, not Pixel art's, on a small picture
vi.mock('../src/pixel/mode', async (actual) => ({
  ...(await actual<typeof import('../src/pixel/mode')>()),
  opened: async () => {},
}))
// the format worker's answers, on the page (jsdom has no Worker), or no memory for a PSD
let psdFails = false
// as if Shadow were set on every text of the file opened
let shadowed = false
vi.mock('../src/formats/run', () => ({
  runFormat: async (request: { op: string }) => {
    if (psdFails && request.op === 'encode-psd')
      throw new RangeError('Array buffer allocation failed')
    const reply = await (await import('../src/formats/formats.worker')).answer(request as never)
    if (shadowed && request.op === 'decode-psd')
      for (const { text } of (reply as unknown as { layers: Layer[] }).layers)
        if (text) text.spec.box.extra.shadow = true
    return reply
  },
}))

const white = [255, 255, 255, 255]
const black = [0, 0, 0, 255]
const red = [255, 0, 0, 255]
const tabs: EditorHandle[] = []

beforeEach(() => {
  stubBrowser()
  // the canvas writes a file of the type without the picture in it
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return { putImageData() {}, fillRect() {}, drawImage() {} }
      }
      async convertToBlob({ type = 'image/png' } = {}) {
        const bytes =
          type === 'image/jpeg' ? jpegFile() : encodePng(1, 1, new Uint8Array(4).fill(255))
        return new Blob([bytes.slice()], { type })
      }
    },
  )
})
afterEach(async () => {
  psdFails = false
  shadowed = false
  for (const handle of tabs.splice(0)) handle.dispose()
  await new Promise((resolve) => setTimeout(resolve))
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

async function openTab(file?: OfficeFile) {
  const container = document.body.appendChild(document.createElement('div'))
  const onEdit = vi.fn<(rev: number) => void>()
  const onTitle = vi.fn<(title: string) => void>()
  const onSaveAsFirst = vi.fn()
  const context = { file, lang: 'en', platform: {}, onEdit, onTitle, onSaveAsFirst, onDirty() {} }
  const handle = await mountEditor(container, context as never)
  tabs.push(handle)
  const $ = (selector: string) => container.querySelector<HTMLElement>(selector)
  await found($, '[data-pe-canvas]')
  await vi.dynamicImportSettled()
  $('[data-image-editor]')!.focus()
  const layers = () => container.querySelectorAll('[data-pe-layer]').length
  return { handle, $, onEdit, onTitle, onSaveAsFirst, layers }
}
const picture = (): OfficeFile => ({
  id: 'picture',
  name: 'picture.tga',
  mimeType: 'image/x-tga',
  bytes: encodeTga(solid(40, 30, white)),
  lastModified: 1,
})
/** a tab with a black layer over its picture, and its recovery copy */
async function layered(file?: OfficeFile) {
  const tab = await openTab(file)
  await fireEvent.click(await found(tab.$, '[data-pe-new-layer]'))
  await vi.waitFor(() => expect(tab.onEdit).toHaveBeenCalled())
  await press('Backspace', { altKey: true })
  await vi.waitFor(() => expect(tab.onEdit.mock.calls.length).toBeGreaterThan(1))
  return { ...tab, copy: await tab.handle.save({ background: true }) }
}
/** the copy as the shell stores it */
const stored = ({ rev: _, ...file }: EditorCapture): OfficeFile => file

it.each([
  ['name', 'layer-rename'],
  ['opacity', 'opacity-field'],
  ['text', 'font-size'],
  ['stroke', 'text-stroke'],
  ['style', 'style-slider="dropShadow.distance"'],
  ['adjustment', 'adjust-ok'],
  ['imageSize', 'size-width'],
  ['canvasSize', 'canvas-width'],
])('confirming %s untouched keeps the opened PSD byte for byte', async (part, selector) => {
  const { doc } = adjusted()
  const layer = doc.layers[0]!
  layer.name = 'Pier '
  layer.opacity = 0.536
  layer.style = { dropShadow: { color: '#102030', opacity: 65, angle: 73, distance: 3, size: 2 } }
  const style = baseStyle({ font: 'Inter', size: 12.75, bold: false, color: '#123456' })
  const runs = [
    { text: 'Pi', style: { ...style, size: 48 } },
    { text: 'er', style },
  ]
  layer.text = {
    spec: { ...style, value: 'Pier', runs, x: 0, y: 0, box: { extra: {}, css: '' } },
    box: [0, 0, 4, 4],
  }
  doc.layers[2]!.adjustment!.values.level = 91
  const mimeType = 'image/vnd.adobe.photoshop'
  const bytes = await saveBytes(doc, mimeType, undefined, undefined)
  const { handle, $ } = await openTab({ ...picture(), name: 'pier.psd', mimeType, bytes })
  const row = await found($, '[data-pe-layer="0"] .pe-layer-name')
  await fireEvent.click(row)
  if (part === 'name') await fireEvent.dblClick(row)
  if (part === 'text' || part === 'stroke') await press('t')
  if (part === 'stroke') {
    const canvas = await found($, '[data-pe-canvas]')
    const at = { clientX: 200, clientY: 150, button: 0, pointerId: 1 }
    await fireEvent.pointerDown(canvas, { ...at, buttons: 1 })
    await fireEvent.pointerUp(canvas, at)
    await found($, '[data-pe-text]')
  }
  if (part === 'style') await fireEvent.click(await found($, '[data-pe-layer-style]'))
  if (part === 'adjustment') await fireEvent.dblClick(await found($, '[data-pe-layer="2"]'))
  if (part === 'imageSize' || part === 'canvasSize') {
    await clickMenu($, 'image')
    await fireEvent.click(await found($, `[data-pe-command-${part}]`))
  }
  const field = await found<HTMLInputElement>($, `[data-pe-${selector}]`)
  if (part === 'text') expect(field.value).toBe('')
  field.focus()
  if (part === 'adjustment') await fireEvent.click(field)
  else await press('Enter', {}, field)
  field.blur()
  await vi.dynamicImportSettled()
  expect(await handle.save()).toMatchObject({ rev: 0, bytes })
  if (part === 'text') {
    await fireEvent.input(field, { target: { value: '48' } })
    await fireEvent.change(field)
    const changed = await handle.save()
    const back = await decode(new Blob([changed.bytes.slice()]), { bytes: changed.bytes })
    expect(back.layers![0]!.text!.spec.size).toBe(48)
    expect(back.layers![0]!.text!.spec.runs).toBeUndefined()
  }
})

describe('a tab restored from its recovery copy', () => {
  it('shows the layers and saves in the format its name says, asking nothing', async () => {
    const { copy } = await layered(picture())
    expect(copy.name).toBe('picture.tga')
    const tab = await openTab(stored(copy))
    expect(tab.layers()).toBe(2)
    expect(tab.onTitle).toHaveBeenLastCalledWith('picture.tga')
    expect(tab.onSaveAsFirst).not.toHaveBeenCalled()
    // never edited since: still the picture's own format, not the copy's bytes
    const saved = await tab.handle.save()
    expect(saved.name).toBe('picture.tga')
    expect(at(decodeTga(saved.bytes), 20, 15)).toEqual(black)
    expect(tab.$('[data-pe-quality]')).toBeNull()
    expect((await tab.handle.save({ background: true })).bytes).toEqual(copy.bytes)
    const tiff = await tab.handle.save({ format: 'tiff', agent: true, copy: true })
    expect(at(decodeTiff(tiff.bytes), 20, 15)).toEqual(black)
    // the file once written is handed back as it is
    tab.handle.saved!(saved, saved.rev!)
    await vi.waitFor(async () => expect((await tab.handle.save()).bytes).toBe(saved.bytes))
  })

  it('a plain Save that names its own format asks nothing and keeps the spelling of the name', async () => {
    const { handle, $ } = await layered({
      ...picture(),
      name: 'picture.jpeg',
      mimeType: 'image/jpeg',
    })
    const saved = await handle.save({ format: 'jpeg', ownFormat: true })
    expect([saved.name, saved.mimeType]).toEqual(['picture.jpeg', 'image/jpeg'])
    expect($('[data-pe-quality]')).toBeNull()
  })

  it('a small copy, asked for when storage is full, is the flat picture', async () => {
    const { handle } = await layered(picture())
    const copy = await handle.save({ background: true, small: true })
    expect(at(decodeTga(copy.bytes), 20, 15)).toEqual(black)
  })

  it('reopens Temperature and tint with its saved values', async () => {
    const { doc, warm } = adjusted()
    warm.adjustment!.values.temperature = 53
    const mimeType = 'image/vnd.adobe.photoshop'
    const bytes = await recoveryBytes(doc, mimeType, undefined, undefined)
    const tab = await openTab({ ...picture(), name: 'picture.psd', mimeType, bytes })
    await fireEvent.dblClick(await found(tab.$, '[data-pe-layer="1"]'))
    const field = await found<HTMLInputElement>(tab.$, '[data-pe-slider="temperature"]')
    expect(field.value).toBe('53')
    // nothing to say where every layer came back
    expect(tab.$('.pe-notice')!.hidden).toBe(true)
    expect(tab.onSaveAsFirst).not.toHaveBeenCalled()
  })

  const pixels = 'These adjustment layers were saved as pixels in the PSD: '

  it('Save As PSD names the adjustments written as pixels from a TGA', async () => {
    noCanvas()
    const { handle, $ } = await openTab(picture())
    await fireEvent.click(await found($, '[data-pe-new-adjustment]'))
    await fireEvent.click(await found($, '[data-pe-adjustment-desaturate]'))
    await found($, '[data-pe-layer="1"]')
    const copy = await handle.save({ format: 'psd', copy: true })
    expect(copy.notices).toEqual([pixels + 'Desaturate'])
  })

  it('Save names the adjustments written as pixels in the PSD', async () => {
    const { doc } = adjusted()
    const mimeType = 'image/vnd.adobe.photoshop'
    const bytes = await recoveryBytes(doc, mimeType, undefined, undefined)
    const { handle, $ } = await openTab({ ...picture(), name: 'picture.psd', mimeType, bytes })
    const { notices, ...file } = await handle.save()
    expect(notices).toEqual([pixels + 'Warm'])
    handle.saved!(file)
    expect((await handle.save({ format: 'psd' })).notices).toBeUndefined()
    await fireEvent.click(await found($, '[data-pe-new-adjustment]'))
    await fireEvent.click(await found($, '[data-pe-adjustment-desaturate]'))
    await found($, '[data-pe-layer="3"]')
    expect((await handle.save()).notices).toEqual([pixels + 'Desaturate and Warm'])
  })

  it('Save As PSD names the texts that lose their shadow', async () => {
    const { doc } = adjusted()
    const style = baseStyle({ font: 'Inter', size: 12, bold: false, color: '#123456' })
    const text: NonNullable<Layer['text']> = {
      spec: { ...style, value: 'Pier', x: 0, y: 0, box: { extra: {}, css: '' } },
      box: [0, 0, 4, 4],
    }
    doc.layers.push({ ...makeLayer(solid(4, 4, red), 'Pier'), text })
    const mimeType = 'image/vnd.adobe.photoshop'
    const file = {
      ...picture(),
      name: 'picture.psd',
      mimeType,
      bytes: await recoveryBytes(doc, mimeType, undefined, undefined),
    }
    const plain = await openTab(file)
    expect((await plain.handle.save()).notices).toEqual([pixels + 'Warm'])
    shadowed = true
    const { handle } = await openTab(file)
    const shadow = 'These texts lose their shadow when they are edited in the reopened PSD: Pier'
    expect((await handle.save()).notices).toEqual([pixels + 'Warm', shadow])
    // each said once, until its layers change
    expect((await handle.save()).notices).toBeUndefined()
  })

  it('names the pixel layers from an older copy or an unknown adjustment', async () => {
    const { doc } = adjusted()
    const psd = await saveBytes(doc, 'image/vnd.adobe.photoshop', undefined, undefined)
    const old = { file: new Uint8Array(), chosen: [], timing: [], flattened: ['Warm'] }
    const newer = { ...old, adjustments: [{ index: 1, adjustment: { id: 'future', values: {} } }] }
    for (const own of [old, newer]) {
      const tab = await openTab({ ...picture(), bytes: withOwnParts(psd, own) })
      await vi.waitFor(() =>
        expect(tab.$('.pe-notice')?.textContent).toContain(
          'Restored from a recovery copy. These adjustment layers are now pixels: Warm',
        ),
      )
      expect(tab.layers()).toBe(3)
      expect(tab.$('[data-pe-layer="1"]')!.dataset.peLayerKind).toBe('pixels')
    }
  })

  it('keeps the layers and the name of a picture never saved', async () => {
    const { copy } = await layered()
    const tab = await openTab(stored(copy))
    expect([copy.name, tab.layers()]).toEqual(['Untitled.png', 2])
    const saved = await tab.handle.save()
    expect([saved.name, saved.bytes[1]]).toEqual(['Untitled.png', 'P'.charCodeAt(0)])
  })
})

/** a picture under Temperature and tint, which PSD has none of, and Threshold, which it has */
function adjusted() {
  noCanvas()
  const layer = (id: string, name: string): Layer => ({
    ...makeLayer(solid(0, 0, []), name),
    kind: 'adjustment',
    adjustment: { id, values: adjustmentDef(id)!.defaults({} as never) },
  })
  const doc = new PictureDoc(4, 4, solid(4, 4, white))
  const warm = layer('temperatureTint', 'Warm')
  doc.layers.push(warm, layer('threshold', 'Edge'))
  return { doc, warm }
}

/** what a tab restored from the recovery copy of `doc` has */
async function restored(
  doc: PictureDoc,
  type: SaveType,
  source?: Uint8Array,
  options?: Parameters<typeof recoveryBytes>[2],
) {
  const bytes = await recoveryBytes(doc, type, options, source)
  const decoded = await decode(new Blob([bytes.slice()]), { bytes })
  return { decoded, doc: docFrom(decoded, 'Background') }
}
const twoLayers = () => {
  const doc = new PictureDoc(4, 4, solid(4, 4, white))
  doc.layers.push(makeLayer(solid(4, 4, red), 'Red'))
  return doc
}
const holds = (b: Uint8Array, part: string) => Buffer.from(b).includes(part)
/** the layers are blended here, not on the canvas's stand-in */
const noCanvas = () => vi.stubGlobal('OffscreenCanvas', undefined)

describe('recoveryBytes', () => {
  it('recovers a masked adjustment with clipping, blend and opacity without changing PSD export', async () => {
    noCanvas()
    const psd = 'image/vnd.adobe.photoshop'
    const clipped = writePsdUint8Array(
      {
        width: 4,
        height: 4,
        children: [
          { imageData: solid(4, 4, [190, 70, 30, 128]) },
          {
            clipping: true,
            adjustment: { type: 'invert' },
            mask: { imageData: solid(4, 4, [133, 133, 133, 255]) },
          },
        ],
      },
      { noBackground: true },
    )
    const mask = decodePsd(clipped).layers[1]!.mask!
    expect(at(mask.pixels, 0, 0)).toEqual([133, 133, 133, 128])
    for (const id of ['temperatureTint', 'hslRanges', 'desaturate']) {
      const doc = new PictureDoc(4, 4, solid(4, 4, [190, 70, 30, 255]))
      const values = adjustmentDef(id)!.defaults({} as never)
      if (id === 'temperatureTint') Object.assign(values, { temperature: 53, tint: -27 })
      if (id === 'hslRanges') values.reds = { hue: 80, saturation: 15, lightness: -21 }
      const layer = addAdjustmentLayer(doc, id, values, id)
      layer.mask = makeLayer(mask.pixels, '')
      layer.opacity = 0.53
      layer.blend = 'multiply'
      const before = composite(doc.layers, 4, 4)
      const exported = await saveBytes(doc, psd, undefined, undefined)
      expect(ownParts(exported)).toBeUndefined()
      const { doc: back, decoded } = await restored(doc, psd)
      expect(decoded.flattened).toBeUndefined()
      expect(back.layers[1]).toMatchObject({
        kind: 'adjustment',
        adjustment: { id, values },
        opacity: 0.53,
        blend: 'multiply',
      })
      expect(back.layers[1]!.mask!.pixels).toEqual(mask.pixels)
      expect(composite(back.layers, 4, 4)).toEqual(before)
      expect(await saveBytes(back, psd, undefined, undefined)).toEqual(exported)
    }
  })

  it('a PSD recovery copy keeps the exact layer opacity', async () => {
    const doc = twoLayers()
    doc.layers[1]!.opacity = 0.5
    const { doc: back } = await restored(doc, 'image/vnd.adobe.photoshop')
    expect(back.layers[1]!.opacity).toBe(0.5)
  })

  it('a grouped Background keeps its pixels under Desaturate', async () => {
    noCanvas()
    const doc = new PictureDoc(4, 4, solid(4, 4, white))
    groupLayer(doc, 'Group')
    doc.active = 0
    doc.addLayer(solid(4, 4, black), 'Black')
    addAdjustmentLayer(doc, 'desaturate', {}, 'Desaturate')
    doc.addLayer(solid(4, 4, white), 'Top', 'newLayer', 4)
    const { doc: back } = await restored(doc, 'image/x-tga')
    expect(at(back.layers[0]!.pixels, 0, 0)).toEqual(white)
    expect(back.layers[2]!.adjustment!.id).toBe('desaturate')
    expect(back.layers.map((l) => l.parent === back.layers[3]!.id)).toEqual([
      true,
      true,
      true,
      false,
      false,
    ])
  })

  it('50% red over white stays white after Desaturate and Threshold at 166', async () => {
    noCanvas()
    const doc = twoLayers()
    doc.layers[1]!.opacity = 0.5
    addMask(doc, 1)
    addAdjustmentLayer(doc, 'desaturate', {}, 'Desaturate')
    addAdjustmentLayer(doc, 'threshold', { level: 166 }, 'Threshold')
    const { decoded } = await restored(doc, 'image/x-tga')
    expect(at(decoded.pixels, 0, 0)).toEqual(white)
  })

  it('keeps texts, masks, groups, blend modes, opacity, hidden and locked layers, and adjustments', async () => {
    noCanvas()
    const doc = new PictureDoc(40, 30, solid(40, 30, white))
    const none = () => solid(0, 0, [])
    const group: Layer = { ...makeLayer(none(), 'Group'), kind: 'group', folded: true }
    const style = { font: 'Inter', size: 12, bold: true, italic: false, underline: false }
    const text: NonNullable<Layer['text']> = {
      spec: { x: 5, y: 5, value: 'Pier', color: '#ff0000', ...style, box: { extra: {}, css: '' } },
      box: [0, 0, 40, 30],
    }
    const made = (name: string, more: Partial<Layer>): Layer => ({
      ...makeLayer(solid(40, 30, red), name),
      ...more,
    })
    doc.layers.push(
      made('Text', { text, parent: group.id }),
      group,
      made('Masked', {
        blend: 'multiply',
        opacity: 0.5,
        mask: makeLayer(solid(40, 30, black), ''),
      }),
      made('Hidden', { visible: false, locked: true }),
      {
        ...makeLayer(none(), 'Threshold'),
        kind: 'adjustment',
        adjustment: { id: 'threshold', values: { level: 90 } },
      },
    )
    doc.active = 3
    const back = (await restored(doc, 'image/bmp')).doc
    expect(back.layers.map((l) => l.name)).toEqual(doc.layers.map((l) => l.name))
    expect(back.active).toBe(3)
    const [, written, folder, masked, hidden, threshold] = back.layers
    expect(written!.text!.spec).toMatchObject({ value: 'Pier', bold: true, color: '#ff0000' })
    expect(written!.parent).toBe(folder!.id)
    expect(folder).toMatchObject({ kind: 'group', folded: true })
    expect(masked!.blend).toBe('multiply')
    expect(masked!.opacity).toBe(0.5)
    expect(at(masked!.mask!.pixels, 3, 3)).toEqual(black)
    expect(hidden).toMatchObject({ visible: false, locked: true })
    expect(at(hidden!.pixels, 3, 3)).toEqual(red)
    expect(threshold!.adjustment).toMatchObject({ id: 'threshold', values: { level: 90 } })
  })

  it("a restored photo's Save keeps its camera data", async () => {
    const photo = jpegFile({ exif: exifBlock(), xmp: XMP_PACKET, icc: icc('p3') })
    const { doc, decoded } = await restored(twoLayers(), 'image/jpeg', photo)
    const straight = await saveBytes(twoLayers(), 'image/jpeg', undefined, photo)
    expect(holds(straight, 'Kamera')).toBe(true)
    expect(await saveBytes(doc, 'image/jpeg', undefined, decoded.own)).toEqual(straight)
  })

  it("a restored TIFF's Save keeps its text tags and profile, and nothing is told as lost", async () => {
    const tiff = tiffBlock([
      page(4, 8, [
        [315, 2, ascii('Ada Lovelace\0')],
        [34675, 7, icc('p3')],
      ]),
    ])
    const { doc, decoded } = await restored(twoLayers(), 'image/tiff', tiff)
    expect(decoded.loses).toEqual([])
    const saved = await saveBytes(doc, 'image/tiff', undefined, decoded.own)
    expect(holds(saved, 'Ada Lovelace')).toBe(true)
    expect(holds(saved, 'rXYZ')).toBe(true)
  })

  it("a restored PNG keeps the picture's Info and paper", async () => {
    const own = twoLayers()
    own.info = { title: 'Harbour' }
    own.paper = 'xuan'
    const { doc, decoded } = await restored(own, 'image/png')
    expect([doc.info, doc.paper]).toEqual([{ title: 'Harbour' }, 'xuan'])
    expect(readPngInfo(await saveBytes(doc, 'image/png', undefined, decoded.own))).toEqual({
      title: 'Harbour',
    })
  })

  it('a restored lossless WebP is told as one', async () => {
    const { decoded } = await restored(twoLayers(), 'image/webp', undefined, { lossless: true })
    expect(decoded.chosen).toEqual([['image/webp', { lossless: true }]])
  })

  it("one plain layer stays in the file's format, unless that cannot hold it", async () => {
    const one = (rgba: number[], more: Partial<Layer> = {}) => {
      const doc = new PictureDoc(4, 4, solid(4, 4, rgba))
      Object.assign(doc.layers[0]!, more)
      return doc
    }
    const isPsd = async (doc: PictureDoc, type: SaveType) =>
      holds((await recoveryBytes(doc, type, undefined, undefined)).subarray(0, 4), '8BPS')
    expect(await isPsd(one(red), 'image/jpeg')).toBe(false)
    expect(await isPsd(one([255, 0, 0, 90]), 'image/png')).toBe(false)
    // a JPEG has no transparency
    expect(await isPsd(one([255, 0, 0, 90]), 'image/jpeg')).toBe(true)
    expect(await isPsd(one(red, { visible: false }), 'image/png')).toBe(true)
  })

  it("an animation's copy keeps its frames, their delays, the loop and the layers over them", async () => {
    noCanvas()
    const own = new PictureDoc(4, 4, solid(4, 4, white))
    const group: Layer = {
      ...makeLayer(solid(0, 0, []), 'Frames'),
      kind: 'group',
      anim: { loop: 3 },
    }
    const frame = (rgba: number[], delay?: number, visible = true): Layer => ({
      ...makeLayer(solid(4, 4, rgba), 'Frame'),
      parent: group.id,
      ...(delay ? { delay } : {}),
      visible,
    })
    const logo = makeLayer(solid(4, 4, [0, 0, 0, 0]), 'Logo')
    own.layers = [frame(white, 70), frame(red, 250), frame(black, undefined, false), group, logo]
    const { doc, decoded } = await restored(own, 'image/gif')
    const [first, second, skipped, frames, over] = doc.layers
    expect([first!.delay, second!.delay, skipped!.delay]).toEqual([70, 250, undefined])
    expect(skipped!.visible).toBe(false)
    expect(frames!.anim).toEqual({ loop: 3 })
    expect([over!.name, over!.parent]).toEqual(['Logo', undefined])
    const saved = await saveBytes(doc, 'image/gif', undefined, decoded.own)
    expect(saved).toEqual(await saveBytes(own, 'image/gif', undefined, undefined))
    expect(gifFrames(saved)!.layers.map((l) => l.delay)).toEqual([70, 250])
  })

  it('the save options chosen for the format are kept: layers saved as frames stay frames', async () => {
    noCanvas()
    const options = { colors: 64, dither: false, delay: 200 }
    const { decoded } = await restored(twoLayers(), 'image/gif', undefined, options)
    expect(decoded.chosen).toEqual([['image/gif', options]])
  })

  it('more than 64 megapixels of layers get a flat copy', async () => {
    noCanvas()
    const doc = twoLayers()
    const shared = solid(1000, 1000, red)
    doc.width = doc.height = 1000
    doc.layers = Array.from({ length: 65 }, () => makeLayer(shared, 'Layer'))
    const copy = await recoveryBytes(doc, 'image/x-tga', undefined, undefined)
    expect(at(decodeTga(copy), 1, 1)).toEqual(red)
  })

  it('a picture too large for a PSD gets a flat copy rather than none', async () => {
    psdFails = true
    noCanvas()
    const copy = await recoveryBytes(twoLayers(), 'image/x-tga', undefined, undefined)
    expect(at(decodeTga(copy), 1, 1)).toEqual(red)
  })

  it("a PSD of the user's, a cut one too, holds no such parts", async () => {
    const psd = await saveBytes(twoLayers(), 'image/vnd.adobe.photoshop', undefined, undefined)
    expect(ownParts(psd)).toBeUndefined()
    expect(ownParts(psd.subarray(0, 40))).toBeUndefined()
  })
})
