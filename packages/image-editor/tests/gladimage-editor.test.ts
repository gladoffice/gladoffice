// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/gladimage.md, In the editor: open, Save As (a file or a folder) and the folder save's format.
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { EditorContext, Platform } from '@gladoffice/platform'
import { GLADIMAGE_MIMETYPE } from '@gladoffice/platform/zip-head'
import { press, stubBrowser } from './harness'
import type { LayerData } from '../src/codec'
import type { FormatRequest } from '../src/formats/formats.worker'
import { dec, enc } from '@gladoffice/gladformat'
import { encodePng } from '@gladoffice/platform/png'
import { newerFormatOf } from '@gladoffice/platform/newer-format'

// the formats worker's answer, run here (jsdom has no worker)
vi.mock('../src/formats/run', () => ({
  runFormat: async (request: FormatRequest) =>
    (await import('../src/formats/formats.worker')).answer(request),
}))

const { decode, encodeLayers, recoveryBytes, typeFor } = await import('../src/codec')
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

  it("a .gladimage's recovery copy is a .gladimage", async () => {
    const { handle } = await mounted('Poster.gladimage')
    await edit()
    const recovery = await handle.save({ background: true })
    expect([recovery.name, recovery.mimeType]).toEqual(['Poster.gladimage', GLADIMAGE_MIMETYPE])
    expect(readGladImage(unpackGladImage(recovery.bytes)).layers).toHaveLength(3)
  })

  it('a recovery copy keeps the pixels outside the canvas', async () => {
    const outside = { x: -1, y: 0, pixels: { ...solid([1, 2, 3, 255]), width: 1, height: 12 } }
    const layer = { id: 1, ...layers[0]!, outside }
    const doc = { layers: [layer], width: 4, height: 3, active: 0, paper: 'smooth' }
    const bytes = await recoveryBytes(doc as never, 'image/jpeg', undefined, undefined)
    const back = await decode(new Blob([bytes.slice()]), { bytes })
    expect(back.layers![0]!.outside).toMatchObject({ x: -1, y: 0 })
  })

  it('a plain Save of an unchanged file keeps its bytes though the shell names its format', async () => {
    const { handle, bytes } = await mounted('Poster.png')
    expect((await handle.save({ format: 'png', ownFormat: true })).bytes).toBe(bytes)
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
