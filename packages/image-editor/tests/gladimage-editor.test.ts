// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/gladimage.md, In the editor: open, Save As (a file or a folder) and the folder save's format.
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { EditorContext, Platform } from '@gladoffice/platform'
import { GLADIMAGE_MIMETYPE } from '@gladoffice/platform/zip-head'
import { icc, page, tiffBlock } from './file-parts'
import { press, stubBrowser } from './harness'
import type { LayerData } from '../src/codec'
import type { FormatRequest } from '../src/formats/formats.worker'
import { dec, enc } from '@gladoffice/gladformat'
import { encodePng } from '@gladoffice/platform/png'
import { newerFormatOf } from '@gladoffice/platform/newer-format'
import * as layerKeys from '../src/layer-keys'

// the formats worker's answer, run here (jsdom has no worker)
vi.mock('../src/formats/run', () => ({
  runFormat: async (request: FormatRequest) =>
    (await import('../src/formats/formats.worker')).answer(request),
}))

const { decode, encodeLayers, layeredCopy, typeFor } = await import('../src/codec')
const { FORMATS } = await import('../src/save-formats')
const { gladImageEntries, gladimageFolderFormat, packGladImage, readGladImage, unpackGladImage } =
  await import('../src/formats/gladimage')

const solid = (rgba: number[]) => {
  const data = new Uint8ClampedArray(4 * 3 * 4)
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i)
  return { width: 4, height: 3, data }
}
const layers: LayerData[] = [
  { name: 'Paper', visible: true, opacity: 1, pixels: solid([255, 255, 255, 255]) },
  { name: 'Ink', visible: true, opacity: 0.5, pixels: solid([0, 0, 0, 255]), blend: 'multiply' },
]

afterEach(() => {
  // the stubbed globals stay for the file: an editor's last frame may still draw
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

/** a tab of the two layers: opened by the bytes, a .gladimage, whatever its name */
async function mounted(
  name: string,
  bytes = packGladImage(gladImageEntries({ width: 4, height: 3, layers })),
) {
  stubBrowser()
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return {
          putImageData() {},
          fillRect() {},
          drawImage() {},
          getImageData: (_x: number, _y: number, width: number, height: number) => ({
            data: new Uint8ClampedArray(width * height * 4),
          }),
        }
      }
      async convertToBlob() {
        return new Blob([encodePng(1, 1, new Uint8Array(4)).slice()], { type: 'image/png' })
      }
    },
  )
  const { mountEditor } = await import('../src/shell.svelte')
  const container = document.createElement('div')
  document.body.append(container)
  const context = {
    platform: {} as Platform,
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    onSaveAsFirst: vi.fn(),
    exportFile: async () => {},
    file: { id: 'f', name, bytes, mimeType: 'image/png', lastModified: 1 },
  } as unknown as EditorContext
  const handle = await mountEditor(container, context)
  onTestFinished(() => handle.dispose())
  return { handle, context, bytes }
}

/** a new layer, so the tab has an edit to save */
const edit = () => press('N', { ctrlKey: true, altKey: true, shiftKey: true })

describe('.gladimage in the editor', () => {
  it('a .gladimage opens with its layers', async () => {
    const zip = packGladImage(gladImageEntries({ width: 4, height: 3, layers }))
    const opened = await decode(new Blob([zip.slice()]))
    expect(opened.type).toBe(GLADIMAGE_MIMETYPE)
    expect(opened.layers?.map((l) => [l.name, l.blend, l.opacity])).toEqual([
      ['Paper', undefined, 1],
      ['Ink', 'multiply', 0.5],
    ])
  })

  it('Save As .gladimage keeps every layer and the active one', async () => {
    expect(typeFor('Poster.gladimage')).toBe(GLADIMAGE_MIMETYPE)
    const blob = await encodeLayers(layers, 4, 3, GLADIMAGE_MIMETYPE, undefined, 1)
    const back = readGladImage(unpackGladImage(new Uint8Array(await blob.arrayBuffer())))
    expect(back.layers.map((l) => [l.name, l.active])).toEqual([
      ['Paper', undefined],
      ['Ink', true],
    ])
  })

  it('Save As offers .gladimage as a file and as a folder', () => {
    const own = FORMATS.filter((f) => f.extensions.includes('gladimage'))
    expect(own.map((f) => [f.id, f.mimeType, !!f.folder])).toEqual([
      ['gladimage', GLADIMAGE_MIMETYPE, false],
      ['gladimage_folder', GLADIMAGE_MIMETYPE, true],
    ])
  })

  it("a layered picture's recovery copy is a .gladimage, a Save its own format", async () => {
    const { handle } = await mounted('Poster.png')
    await edit()
    const recovery = await handle.save({ background: true })
    expect([recovery.name, recovery.mimeType]).toEqual(['Poster.gladimage', GLADIMAGE_MIMETYPE])
    expect(readGladImage(unpackGladImage(recovery.bytes)).layers).toHaveLength(3)
    const own = await handle.save()
    expect([own.name, own.mimeType]).toEqual(['Poster.png', 'image/png'])
  })

  it('one layer gets a layered recovery copy when a flat file would lose what it holds', async () => {
    const one: LayerData = {
      name: 'Photo',
      visible: true,
      opacity: 1,
      pixels: solid([9, 9, 9, 255]),
    }
    const outside = { x: -1, y: 0, pixels: { ...solid([1, 2, 3, 255]), width: 1, height: 12 } }
    const copyOf = async (more: Partial<LayerData>) => {
      const doc = { layers: [{ id: 1, ...one, ...more }], width: 4, height: 3, active: 0 }
      return (await layeredCopy(doc as never, 'image/jpeg', 'Beach.jpg', new Map()))?.fileName
    }
    // a plain photo stays the file's own type, which keeps its EXIF and saves in place
    expect(await copyOf({})).toBeUndefined()
    for (const more of [
      { outside },
      { mask: { visible: true, pixels: solid([255, 255, 255, 255]) } },
      { text: { spec: { box: {} }, box: [0, 0, 1, 1] } as never },
      { shape: { geometry: {} } as never },
      { opacity: 0.5 },
      { visible: false },
    ])
      expect(await copyOf(more), Object.keys(more)[0]).toBe('Beach.gladimage')
  })

  it('a recovery copy keeps the colour profile of the file it was opened from', async () => {
    const doc = {
      layers: layers.map((l, id) => ({ id, ...l })),
      width: 4,
      height: 3,
      active: 0,
      paper: 'smooth',
    }
    const wide = tiffBlock([page(4, 8, [[34675, 7, icc('p3')]])])
    const copy = await layeredCopy(doc as never, 'image/tiff', 'Scan.tif', new Map(), wide)
    const files = unpackGladImage(copy!.bytes)
    expect(files.get(JSON.parse(dec(files.get('image.json')!)).color)).toEqual(icc('p3'))
  })

  it('a plain Save of a tab restored from its .gladimage copy writes the own format, no card', async () => {
    const { handle } = await mounted('Poster.gladimage')
    const own = await handle.save({ format: 'png', ownFormat: true })
    expect([own.name, own.mimeType]).toEqual(['Poster.png', 'image/png'])
    expect(document.querySelector('[data-pe-dialog]')).toBeNull()
  })

  it('a plain Save of an unchanged file keeps its bytes though the shell names its format', async () => {
    const { handle, bytes } = await mounted('Poster.png')
    expect((await handle.save({ format: 'png', ownFormat: true })).bytes).toBe(bytes)
  })

  it('a recovery copy that no .gladimage can hold is the file’s own type', async () => {
    const { handle } = await mounted('Poster.png')
    await edit()
    const pack = vi.spyOn(layerKeys, 'keyLayers').mockImplementationOnce(() => {
      throw new Error('too large')
    })
    const copy = await handle.save({ background: true })
    expect(pack).toHaveBeenCalledOnce()
    expect([copy.name, copy.mimeType]).toEqual(['Poster.png', 'image/png'])
  })

  it('a .gladimage of a newer minor version asks where its first Save goes; a newer major is named', async () => {
    const files = gladImageEntries({ width: 4, height: 3, layers })
    const write = (version: object) =>
      packGladImage(
        new Map(files).set(
          'image.json',
          enc(JSON.stringify({ ...JSON.parse(dec(files.get('image.json')!)), ...version })),
        ),
      )
    const { context } = await mounted('Poster.gladimage', write({ minor: 1 }))
    expect(context.onSaveAsFirst).toHaveBeenCalled()
    const error = await mounted('Poster.gladimage', write({ schema: 2 })).catch((e: unknown) => e)
    expect(newerFormatOf(error)).toMatchObject({ format: 'gladimage', fileSchema: 2 })
  })

  it('a folder save owns the layer files image.json names and refuses a missing one', () => {
    const files = gladImageEntries({ width: 4, height: 3, layers })
    const media = [...files.keys()].filter((k) => k.startsWith('media/'))
    expect(media.every((m) => /^media\/[0-9a-f]{16}\.png$/.test(m))).toBe(true)
    const listing = {
      names: [...files.keys(), 'notes.txt', 'media/0123456789abcdef.png'],
      read: async (path: string) => files.get(path) ?? new Uint8Array(),
      size: async (path: string) => files.get(path)?.length ?? 0,
    }
    return (async () => {
      const owned = await gladimageFolderFormat.listedEntries(listing)
      // a stale layer file and a note beside it are not the picture's
      expect([...owned!].sort()).toEqual(['image.json', ...media, 'mimetype'].sort())
      expect(await gladimageFolderFormat.refuses(listing)).toBeUndefined()
      const gone = { ...listing, names: listing.names.filter((n) => n !== media[0]) }
      expect(await gladimageFolderFormat.refuses(gone)).toMatch(/the layer file is missing/)
    })()
  })
})
