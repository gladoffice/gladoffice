// SPDX-License-Identifier: Apache-2.0
// Save As PDF and PNG (docs/spec/viewers.md, Fixed-page documents › Save As).
import { PDFDocument } from 'pdf-lib'
import { unzlibSync } from 'fflate'
import { tick } from 'svelte'
import { describe, expect, it, vi } from 'vitest'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { pagePng, twoColours } from '../src/convert'
import { mountEditor } from '../src/index'
import { fakeDocument } from './fixtures'

HTMLElement.prototype.showPopover ??= () => {}
HTMLElement.prototype.hidePopover ??= () => {}

const fake = fakeDocument(3)
vi.mock('../src/paged', async (original) => ({
  ...(await original<typeof import('../src/paged')>()),
  openPaged: async () => fake,
}))

const file: OfficeFile = {
  id: 'f',
  name: 'scan.djvu',
  bytes: new TextEncoder().encode('AT&TFORM'),
  mimeType: 'image/vnd.djvu',
  lastModified: 0,
} as OfficeFile

function context(): EditorContext {
  return {
    file,
    lang: 'en',
    onDirty() {},
    onTitle() {},
    onOpenFailed() {},
    exportFile: async () => {},
  } as unknown as EditorContext
}

let container: HTMLElement
async function open() {
  container = document.createElement('div')
  document.body.append(container)
  return mountEditor(container, context())
}

/** a PNG's size and its pixels' first row (filter byte, then RGBA) */
function readPng(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset)
  const width = view.getUint32(16)
  const height = view.getUint32(20)
  let at = 8
  const idat: Uint8Array[] = []
  while (at < bytes.length) {
    const length = view.getUint32(at)
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8))
    if (type === 'IDAT') idat.push(bytes.subarray(at + 8, at + 8 + length))
    at += 12 + length
  }
  const raw = unzlibSync(idat[0]!)
  return { width, height, first: Array.from(raw.subarray(1, 5)) }
}

describe('Save As', () => {
  it('Save As PDF writes one picture page per page and says the text is not selectable', async () => {
    const handle = await open()
    expect(handle.saveFormats!().map((f) => f.id)).toEqual(['pdf', 'png'])
    const saved = await handle.save({ format: 'pdf' })
    expect(saved.name).toBe('scan.pdf')
    expect(saved.notices).toEqual([
      'The PDF holds pictures of the pages; its text cannot be selected',
    ])
    const pdf = await PDFDocument.load(saved.bytes)
    expect(pdf.getPageCount()).toBe(3)
    // 20 × 25 px at 150 dpi
    const { width, height } = pdf.getPage(0).getSize()
    expect(width).toBeCloseTo(9.6)
    expect(height).toBeCloseTo(12)
    handle.dispose()
    // pdf-lib loads on the Save As: slow on a busy machine
  }, 60_000)

  it('Save As PNG writes the current page', async () => {
    const handle = await open()
    const saved = await handle.save({ format: 'png' })
    expect(saved.name).toBe('scan.png')
    expect(saved.mimeType).toBe('image/png')
    // the current page is the first: the fake colours page n with red n × 40
    expect(readPng(saved.bytes)).toEqual({ width: 20, height: 25, first: [0, 100, 200, 255] })
    expect(readPng(await pagePng(fake, 2)).first).toEqual([80, 100, 200, 255])
    // turned to the third page with the toolbar, Save As writes that page
    const next = container.querySelector<HTMLButtonElement>('[data-pv-next]')!
    next.click()
    await tick()
    next.click()
    await tick()
    expect(container.querySelector<HTMLInputElement>('[data-pv-page]')!.value).toBe('3')
    expect(readPng((await handle.save({ format: 'png' })).bytes).first).toEqual([80, 100, 200, 255])
    handle.dispose()
  })

  it('tells two-colour pages from photographs', () => {
    expect(
      twoColours(new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255])),
    ).toBe(true)
    expect(
      twoColours(new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255, 9, 9, 9, 255])),
    ).toBe(false)
  })
})
