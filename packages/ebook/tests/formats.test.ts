// SPDX-License-Identifier: Apache-2.0
// CBZ pages by any extension case, and FBZ (an FB2 in a zip) (docs/spec/viewers.md, E-book).
import type { EditorContext, Platform } from '@gladoffice/platform'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { toModel } from '../src/convert/model'
import { refusal } from '../src/drm'
import { EXTENSIONS } from '../src/index'
import { innerBook } from '../src/fbz'
import { makeBook } from '../src/foliate'
import { openEbook } from '../src/open.svelte'
import { bookKey } from '../src/reader-state'
import { FB2, PNG, PNG2 } from './fixtures'

const officeFile = (name: string, bytes: Uint8Array) => ({
  id: 'b',
  name,
  bytes,
  mimeType: '',
  lastModified: 0,
})

const context = (name: string, bytes: Uint8Array) =>
  ({
    file: officeFile(name, bytes),
    platform: {} as Platform,
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    onOpenFailed: vi.fn(),
  }) as unknown as EditorContext

describe('comic pages', () => {
  it('comic pages with upper-case extensions are read in natural order', async () => {
    const bytes = zipSync({
      'PAGE10.PNG': PNG2,
      'page2.Jpeg': PNG,
      'PAGE01.JPG': PNG,
      'NOTES.TXT': strToU8('not a page'),
    })
    const book = await makeBook(new File([bytes.slice()], 'COMIC.CBZ'))
    expect(book.sections!.map((s) => s.id)).toEqual(['PAGE01.JPG', 'page2.Jpeg', 'PAGE10.PNG'])
    const model = await toModel(book, 'COMIC.CBZ', bytes)
    expect(model.fixedLayout).toBe(true)
    expect(model.chapters).toHaveLength(3)
  })
})

describe('FBZ', () => {
  const fb2 = strToU8(FB2)
  const fbz = zipSync({ 'Tale.FB2': fb2 })

  it('an FBZ opens as the FB2 inside it', async () => {
    expect(EXTENSIONS).toContain('fbz')
    const inner = innerBook(officeFile('tale.fbz', fbz))
    expect(inner.name).toBe('tale.fb2')
    expect([...inner.bytes]).toEqual([...fb2])
    // not a protected book; remembered as the same book as its FB2
    expect(refusal(fbz)).toBeNull()
    expect(refusal(inner.bytes)).toBeNull()
    expect(await bookKey(undefined, inner.bytes)).toBe(await bookKey(undefined, fb2))
    const model = await toModel(
      await makeBook(new File([inner.bytes.slice()], inner.name)),
      inner.name,
    )
    expect(model.metadata.title).toBe('A Short Tale')
    // a file that is not an FB2 is never handed on
    expect(innerBook(officeFile('tale.FB2', fb2))).toMatchObject({ name: 'tale.FB2' })
    expect(() => innerBook(officeFile('empty.fbz', zipSync({ 'a.txt': strToU8('x') })))).toThrow()
  })

  it('an FBZ saves as EPUB with its chapters', async () => {
    const viewer = await openEbook(officeFile('Tale.FBZ', fbz), context('Tale.FBZ', fbz))
    expect(viewer.converters.map((c) => c.id)).toEqual(['epub', 'azw3', 'pdf', 'docx'])
    const result = await viewer.converters[0]!.convert({})
    const files = unzipSync(result instanceof Uint8Array ? result : result.bytes)
    const chapters = Object.keys(files).filter((n) => /chapter-\d+\.xhtml$/.test(n))
    expect(chapters.length).toBeGreaterThanOrEqual(2)
    expect(new TextDecoder().decode(files['OEBPS/content.opf']!)).toContain('A Short Tale')
  })
})
