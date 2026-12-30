// SPDX-License-Identifier: Apache-2.0
// A Save's bytes (docs/spec/image-editor.md, Formats › Info): `codec.saveBytes`, which the
// tab's capture loads with the codec rather than carrying it in its first open (Budgets).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { concat, encodePng, pngChunk } from '@gladoffice/platform/png'
import { saveBytes } from '../src/codec'
import { resize } from '../src/doc-steps'
import { PictureDoc } from '../src/doc'
import { readPngInfo, readPngPaper } from '../src/formats/png-info'
import { imageSize } from '../src/size/resize'
import { exifBlock, jpegFile } from './file-parts'
import { solid } from './harness'

// the format worker's answers, without a worker, or its failure
let broken = false
vi.mock('../src/formats/run', async () => {
  const { answer } = await import('../src/formats/formats.worker')
  return {
    runFormat: async (request: Parameters<typeof answer>[0]) => {
      if (broken) throw new Error('the picture format failed')
      return answer(request)
    },
  }
})

const encoded = encodePng(2, 2, new Uint8Array(16).fill(0))

beforeEach(() => {
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(
        public data: Uint8ClampedArray,
        public width: number,
        public height: number,
      ) {}
    },
  )
  // the canvas writes a real PNG, or a JPEG's three bytes
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return { putImageData() {}, fillRect() {}, drawImage() {} }
      }
      async convertToBlob(options?: { type?: string }) {
        const type = options?.type ?? 'image/png'
        return new Blob([type === 'image/png' ? encoded.slice() : new Uint8Array([1, 2, 3])], {
          type,
        })
      }
    },
  )
})
afterEach(() => {
  broken = false
  vi.unstubAllGlobals()
})

const picture = () => new PictureDoc(2, 2, solid(2, 2, [0, 0, 0, 255]))

describe('saveBytes', () => {
  it("a PNG takes the picture's Info, the opened file's text chunks and its paper", async () => {
    const doc = picture()
    doc.info = { title: 'Harbour' }
    doc.paper = 'xuan'
    const software = pngChunk('tEXt', new TextEncoder().encode('Software\0Recorder'))
    const opened = concat([encoded.subarray(0, 33), software, encoded.subarray(33)])
    const bytes = await saveBytes(doc, 'image/png', undefined, opened)
    expect(readPngInfo(bytes)).toEqual({ title: 'Harbour' })
    expect(readPngPaper(bytes)).toBe('xuan')
    expect(Buffer.from(bytes).includes(Buffer.from(software))).toBe(true)
  })

  it('a damaged text chunk of the opened file refuses the save in the words given', async () => {
    const title = pngChunk('tEXt', new TextEncoder().encode('Title\0Harbour'))
    const opened = concat([encoded.subarray(0, 33), title, encoded.subarray(33)])
    opened[33 + title.length - 1]! ^= 1
    const error = await saveBytes(
      picture(),
      'image/png',
      undefined,
      opened,
      (chunk) => `bad ${chunk}`,
    ).then(
      () => null,
      (e: Error) => e,
    )
    expect(error?.message).toBe('bad Title')
    // without words, the reader's own error
    await expect(saveBytes(picture(), 'image/png', undefined, opened)).rejects.toThrow(
      /tEXt chunk "Title" is damaged/,
    )
  })

  it("a save fails where the opened file's EXIF and profile cannot be carried", async () => {
    broken = true
    const photo = jpegFile({ exif: exifBlock() })
    await expect(saveBytes(picture(), 'image/jpeg', undefined, photo)).rejects.toThrow(/failed/)
  })

  it("a PNG takes the opened JPEG's EXIF, and a BMP has no room for it", async () => {
    const photo = jpegFile({ exif: exifBlock() })
    const bytes = await saveBytes(picture(), 'image/png', undefined, photo)
    expect(Buffer.from(bytes).includes('Kamera')).toBe(true)
    const bmp = await saveBytes(picture(), 'image/bmp', undefined, photo)
    expect(Buffer.from(bmp).includes('Kamera')).toBe(false)
  })

  it('the people marked in a photo go once it is cut or turned, and stay when it is scaled', async () => {
    const xmp =
      '<x:xmpmeta><rdf:Description dc:title="Harbour">' +
      '<mwg-rs:Regions rdf:parseType="Resource"><mwg-rs:RegionList><rdf:Bag><rdf:li ' +
      'mwg-rs:Name="Ada"/></rdf:Bag></mwg-rs:RegionList></mwg-rs:Regions>' +
      '<MP:RegionInfo><rdf:Description><MPRI:Regions><rdf:li MPReg:PersonDisplayName="Ada"/>' +
      '</MPRI:Regions></rdf:Description></MP:RegionInfo></rdf:Description></x:xmpmeta>'
    const photo = jpegFile({ xmp })
    const doc = picture()
    // scaled without the canvas
    doc.pixelArt = true
    const names = async () => {
      const saved = Buffer.from(await saveBytes(doc, 'image/png', undefined, photo))
      expect(saved.includes('Harbour')).toBe(true)
      return saved.toString('latin1').split('Ada').length - 1
    }
    expect(await names()).toBe(2)
    imageSize(doc, 4, 4)
    expect(await names()).toBe(2)
    resize(doc, 2, 4, () => solid(2, 4, [0, 0, 0, 255]), 'crop')
    expect(await names()).toBe(0)
    imageSize(doc, 4, 8)
    expect(await names()).toBe(0)
    doc.undo()
    doc.undo()
    expect(await names()).toBe(2)
    doc.redo()
    expect(await names()).toBe(0)
  })

  it('a plain PNG and a JPEG are the bytes the encoder wrote', async () => {
    expect(await saveBytes(picture(), 'image/png', undefined, undefined)).toEqual(encoded)
    expect(await saveBytes(picture(), 'image/jpeg', undefined, encoded)).toEqual(
      new Uint8Array([1, 2, 3]),
    )
  })
})
