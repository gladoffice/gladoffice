// SPDX-License-Identifier: Apache-2.0
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import { findBrowser } from '../src/formats/diagrams'
import { imageSize } from '../src/formats/image-size'
import { officePictureBytes, pictureConverter } from '../src/formats/picture-convert'
import { run, tempDir } from './helpers'

// 1×1 pictures: lossy, lossless, and lossy with alpha
const LOSSY = 'UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA'
const LOSSLESS = 'UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA=='
const ALPHA =
  'UklGRkoAAABXRUJQVlA4WAoAAAAQAAAAAAAAAAAAQUxQSAwAAAARBxAR/Q9ERP8DAABWUDggGAAAABQBAJ0BKgEAAQAAAP4AAA3AAP7mtQAAAA=='
const bytes = (b64: string) => new Uint8Array(Buffer.from(b64, 'base64'))
const isJpeg = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8
const isPng = (b: Uint8Array) => Buffer.from(b.subarray(1, 4)).toString('latin1') === 'PNG'

describe('WebP pictures in the Office files the CLI writes', () => {
  it('PNG, JPEG and GIF pass through without starting a browser', async () => {
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0])
    const converter = pictureConverter(() => {
      throw new Error('unexpected')
    })
    expect(await officePictureBytes(png, converter)).toBe(png)
  })

  it('without a browser a WebP picture stays and the reason is kept', async () => {
    const converter = pictureConverter(() => null)
    expect(await officePictureBytes(bytes(LOSSY), converter)).toBeNull()
    expect(converter.missed()).toEqual({
      count: 1,
      reason: 'needs Chrome, Chromium or Edge, and none was found',
    })
  })

  it.skipIf(!findBrowser())(
    'an opaque lossy WebP becomes a JPEG and a lossless or transparent one a PNG',
    async () => {
      const converter = pictureConverter()
      try {
        expect(isJpeg((await officePictureBytes(bytes(LOSSY), converter))!)).toBe(true)
        expect(isPng((await officePictureBytes(bytes(LOSSLESS), converter))!)).toBe(true)
        expect(isPng((await officePictureBytes(bytes(ALPHA), converter))!)).toBe(true)
        expect(converter.missed()).toBeNull()
      } finally {
        await converter.close()
      }
    },
    60_000,
  )

  it.skipIf(!findBrowser())(
    'a pptx with a WebP library picture saves it as PNG or JPEG',
    async () => {
      const dir = tempDir()
      writeFileSync(join(dir, 'photo.webp'), bytes(LOSSY))
      const ops = join(dir, 'ops.json')
      writeFileSync(
        ops,
        JSON.stringify([
          {
            op: 'addPicture',
            target: { slide: 0 },
            bytes: 'photo.webp',
            offset: { x: 0, y: 0, cx: 914400, cy: 914400 },
          },
        ]),
      )
      const out = join(dir, 'deck.pptx')
      const r = await run(['create', '--type', 'pptx', '--ops', ops, '--out', out], { cwd: dir })
      expect(r.code).toBe(0)
      const zip = await JSZip.loadAsync(readFileSync(out))
      const media = Object.keys(zip.files).filter((n) => n.startsWith('ppt/media/'))
      expect(media.length).toBeGreaterThan(0)
      expect(media.filter((n) => /\.(webp|avif)$/.test(n))).toEqual([])
      expect(media.some((n) => n.endsWith('.jpg'))).toBe(true)
      const types = await zip.file('[Content_Types].xml')!.async('string')
      expect(types).toContain('Extension="jpg"')
      const rels = await Promise.all(
        Object.keys(zip.files)
          .filter((n) => n.endsWith('.rels'))
          .map((n) => zip.file(n)!.async('string')),
      )
      expect(rels.join('')).not.toContain('.webp')
    },
    120_000,
  )

  it.skipIf(!findBrowser())(
    'a WebP picture goes into a Word file and a workbook as PNG or JPEG',
    async () => {
      const dir = tempDir()
      writeFileSync(join(dir, 'photo.webp'), bytes(LOSSY))
      writeFileSync(join(dir, 'clear.webp'), bytes(ALPHA))
      writeFileSync(join(dir, 'doc.md'), '# Hi\n\n![photo](photo.webp)\n')
      const doc = join(dir, 'doc.docx')
      expect((await run(['convert', join(dir, 'doc.md'), '--to', 'docx', '--out', doc])).code).toBe(
        0,
      )
      const ops = join(dir, 'docx-ops.json')
      writeFileSync(
        ops,
        JSON.stringify([{ op: 'insert_image', url: 'clear.webp', afterBlockIndex: 0 }]),
      )
      expect((await run(['docs', 'apply', doc, '--ops', ops], { cwd: dir })).code).toBe(0)
      const word = Object.keys((await JSZip.loadAsync(readFileSync(doc))).files)
      expect(
        word
          .filter((n) => /^word\/media\/.+\./.test(n))
          .map((n) => n.split('.').pop())
          .sort(),
      ).toEqual(['jpg', 'png'])

      writeFileSync(join(dir, 'rows.json'), JSON.stringify([['a'], [1]]))
      const book = join(dir, 'book.xlsx')
      expect(
        (await run(['create', '--type', 'xlsx', '--from', join(dir, 'rows.json'), '--out', book]))
          .code,
      ).toBe(0)
      const xlsxOps = join(dir, 'xlsx-ops.json')
      writeFileSync(
        xlsxOps,
        JSON.stringify([{ op: 'addImage', path: 'photo.webp', anchorCell: 'C2' }]),
      )
      expect((await run(['sheet', 'apply', book, '--ops', xlsxOps], { cwd: dir })).code).toBe(0)
      const excel = Object.keys((await JSZip.loadAsync(readFileSync(book))).files)
      expect(
        excel.filter((n) => /^xl\/media\/.+\./.test(n)).map((n) => n.split('.').pop()),
      ).toEqual(['jpeg'])
    },
    120_000,
  )

  /** a width x height PNG, opaque or with one transparent pixel */
  const pngOf = (width: number, height: number, transparent: boolean) => {
    const png = new PNG({ width, height })
    for (let i = 0; i < png.data.length; i += 4) {
      png.data[i] = (i / 4) % 256
      png.data[i + 1] = 90
      png.data[i + 2] = 160
      png.data[i + 3] = 255
    }
    if (transparent) png.data[3] = 0
    return PNG.sync.write(png)
  }

  /** the one picture of a new Word file after an insertPicture of `picture` at 1in (96 px) */
  async function insertedPicture(picture: Uint8Array): Promise<Uint8Array> {
    const dir = tempDir()
    const file = 'picture.png'
    writeFileSync(join(dir, file), picture)
    writeFileSync(join(dir, 'doc.md'), '# Hi\n')
    const doc = join(dir, 'doc.docx')
    expect((await run(['convert', join(dir, 'doc.md'), '--to', 'docx', '--out', doc])).code).toBe(0)
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([{ op: 'insertPicture', url: file, width: '1in', afterBlockIndex: 0 }]),
    )
    const r = await run(['docs', 'apply', doc, '--ops', ops], { cwd: dir })
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const zip = await JSZip.loadAsync(readFileSync(doc))
    const media = Object.keys(zip.files).filter((n) => /^word\/media\/.+\./.test(n))
    expect(media).toHaveLength(1)
    return zip.file(media[0]!)!.async('uint8array')
  }

  it.skipIf(!findBrowser())(
    'docs insertPicture draws a large picture at twice its displayed size, a JPEG when opaque and a PNG when transparent',
    async () => {
      const opaque = await insertedPicture(pngOf(800, 400, false))
      expect(isJpeg(opaque)).toBe(true)
      expect(imageSize(opaque)).toMatchObject({ width: 192, height: 96 })
      const clear = await insertedPicture(pngOf(800, 400, true))
      expect(isPng(clear)).toBe(true)
      expect(imageSize(clear)).toMatchObject({ width: 192, height: 96 })
    },
    120_000,
  )

  it('docs insertPicture keeps a picture no larger than twice its displayed size', async () => {
    const small = pngOf(150, 75, false)
    expect(Buffer.from(await insertedPicture(small)).equals(small)).toBe(true)
  }, 60_000)
})
