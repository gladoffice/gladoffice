// SPDX-License-Identifier: Apache-2.0
// The seam to the DjVu decoder (docs/spec/viewers.md, Fixed-page documents › DjVu): with a
// fake decoder of solid pages, and with `@gladoffice/djvu` on its own fixtures.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { directChannel, openDjvuDocument } from '../src/djvu'
import { loadDecoder, type OpenDjvu } from '../src/djvu-decoder'
import { formatOf, PagedError } from '../src/paged'

const renders: number[] = []
const fakeDecoder: OpenDjvu = () => ({
  pageCount: 2,
  page: (i) => ({ width: 600, height: 900, dpi: i === 0 ? 300 : 600 }),
  render(i, scale = 1) {
    renders.push(scale)
    const width = Math.round(600 * scale)
    const height = Math.round(900 * scale)
    return { width, height, rgba: new Uint8ClampedArray(width * height * 4).fill(i ? 0 : 255) }
  },
  text: (i) => (i === 0 ? 'hidden text' : ''),
})

describe('DjVu seam', () => {
  it('a DjVu file is told by its first bytes', () => {
    expect(formatOf(new TextEncoder().encode('AT&TFORM\0\0\0\0DJVU'), 'scan.xps')).toBe('djvu')
    expect(formatOf(new Uint8Array(8), 'scan.djv')).toBe('djvu')
    expect(formatOf(new Uint8Array(8), 'scan.txt')).toBeNull()
  })

  it("the decoder's pages become a paged document", async () => {
    const doc = await openDjvuDocument(
      new Uint8Array(4),
      directChannel(async () => fakeDecoder),
    )
    expect(doc.pageCount).toBe(2)
    // CSS px at 96 dpi
    expect(doc.pageSize(0)).toEqual({ width: 192, height: 288 })
    expect(doc.pageSize(1)).toEqual({ width: 96, height: 144 })
    const box = document.createElement('div')
    const cleanup = await doc.draw(0, box, 1)
    const canvas = box.querySelector('canvas')!
    // 1 CSS px per page px on a 1× screen: 96 / 300 of the page's own resolution
    expect(renders.at(-1)).toBeCloseTo(0.32)
    expect(canvas.width).toBe(192)
    cleanup()
    expect(box.childElementCount).toBe(0)
    // Save As: the page's own resolution, at most 300 dpi
    const first = await doc.raster(0)
    expect(first).toMatchObject({ width: 600, height: 900, dpi: 300 })
    const second = await doc.raster(1)
    expect(second).toMatchObject({ width: 300, height: 450, dpi: 300 })
    expect(await doc.text(0)).toBe('hidden text')
  })

  it('a page without a readable INFO opens with the others', async () => {
    const damaged =
      (bad: number): OpenDjvu =>
      () => ({
        pageCount: 3,
        text: () => '',
        page: (i) => {
          if (i === bad) throw Object.assign(new Error('no INFO'), { code: 'page' })
          return { width: 600, height: 900, dpi: 300 }
        },
        render(i) {
          if (i === bad) throw Object.assign(new Error('no INFO'), { code: 'page' })
          return { width: 1, height: 1, rgba: new Uint8ClampedArray(4) }
        },
      })
    const doc = await openDjvuDocument(
      new Uint8Array(4),
      directChannel(async () => damaged(1)),
    )
    expect(doc.pageCount).toBe(3)
    // the previous page's size
    expect(doc.pageSize(1)).toEqual(doc.pageSize(0))
    const box = document.createElement('div')
    await expect(doc.draw(1, box, 1)).rejects.toThrow()
    // the first page: US Letter at 300 dpi
    const first = await openDjvuDocument(
      new Uint8Array(4),
      directChannel(async () => damaged(0)),
    )
    expect(first.pageSize(0)).toEqual({ width: 816, height: 1056 })
  })

  it('an indirect document says its pages are in other files', async () => {
    const indirect: OpenDjvu = () => {
      throw Object.assign(new Error('pages are in other files'), { code: 'indirect' })
    }
    const failed = await openDjvuDocument(
      new Uint8Array(4),
      directChannel(async () => indirect),
    ).catch((e: unknown) => e)
    expect(failed).toBeInstanceOf(PagedError)
    expect((failed as PagedError).reason).toBe('djvuIndirect')
    const broken = await openDjvuDocument(
      new Uint8Array(4),
      directChannel(async () => () => {
        throw new Error('bad chunk')
      }),
    ).catch((e: unknown) => e)
    expect((broken as PagedError).reason).toBe('notPaged')
  })
})

const fixture = (name: string) =>
  new Uint8Array(readFileSync(join(import.meta.dirname, '../../djvu/tests/fixtures', name)))

describe('the DjVu decoder through the seam', () => {
  it('a bundled DjVu file opens with its pages, sizes, pictures and text', async () => {
    const doc = await openDjvuDocument(fixture('bundle.djvu'), directChannel(loadDecoder))
    expect(doc.pageCount).toBe(2)
    // 157 × 93 px at 300 dpi; page 2 is turned a quarter, so it shows 93 × 157
    expect(doc.pageSize(0).width).toBeCloseTo((157 * 96) / 300)
    expect(doc.pageSize(1).height).toBeCloseTo((157 * 96) / 300)
    // drawn at 96 / 300 of its resolution: the decoder's reduction by 3
    const box = document.createElement('div')
    const cleanup = await doc.draw(0, box, 1)
    expect(box.querySelector('canvas')).toMatchObject({ width: 53, height: 31 })
    cleanup()
    expect(await doc.raster(0)).toMatchObject({ width: 157, height: 93, dpi: 300 })
    expect(await doc.raster(1)).toMatchObject({ width: 93, height: 157 })
    expect(await doc.text(0)).toBe('HELLO WORLD.\nAGAIN')
    expect(await doc.text(1)).toBe('')
  })

  it("the decoder's indirect error crosses the channel as its reason", async () => {
    const indirect = await openDjvuDocument(
      fixture('indirect.djvu'),
      directChannel(loadDecoder),
    ).catch((e: unknown) => e)
    expect((indirect as PagedError).reason).toBe('djvuIndirect')
    const other = await openDjvuDocument(
      new TextEncoder().encode('AT&TFORM but not really'),
      directChannel(loadDecoder),
    ).catch((e: unknown) => e)
    expect((other as PagedError).reason).toBe('notPaged')
  })
})
