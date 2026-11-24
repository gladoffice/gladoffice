// SPDX-License-Identifier: Apache-2.0
// A book page loads no frame (docs/spec/viewers.md, E-book; docs/spec/architecture.md,
// Outside content): a chapter's remote iframe would otherwise load when the page opens.
import { describe, expect, it } from 'vitest'
import { makeBook, withoutFrames } from '../src/foliate'
import { writeEpub } from '../src/epub-write'
import { sampleBook } from './fixtures'

const CHAPTER =
  '<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>1</title></head>' +
  '<body><p>Text</p><iframe credentialless="" src="https://tracker.example/"></iframe>' +
  '<object data="https://tracker.example/o"/><embed src="https://tracker.example/e"/></body></html>'

describe('a book page loads no frame', () => {
  it('renames frames, objects and embeds and adds a policy refusing them', () => {
    const page = withoutFrames(CHAPTER, 'application/xhtml+xml')
    expect(page).not.toMatch(/<\/?(iframe|object|embed)\b/i)
    expect(page).toContain('<gladoffice-blocked-iframe')
    expect(page).toContain('</gladoffice-blocked-iframe>')
    expect(page).toContain(
      `<head><meta http-equiv="Content-Security-Policy" content="frame-src 'none'; child-src 'none'; object-src 'none'"/><title>`,
    )
    // still well formed
    const doc = new DOMParser().parseFromString(page, 'application/xhtml+xml')
    expect(doc.querySelector('parsererror')).toBeNull()
    expect(doc.querySelector('p')?.textContent).toBe('Text')
    // a page without a head gets one; an SVG page only the renaming
    expect(
      withoutFrames('<html><body><IFRAME src="https://x/"></IFRAME></body></html>', 'text/html'),
    ).toMatch(
      /^<html><head><meta http-equiv="Content-Security-Policy"[^>]*\/><\/head><body><gladoffice-blocked-IFRAME/,
    )
    expect(withoutFrames('<svg><iframe/></svg>', 'image/svg+xml')).toBe(
      '<svg><gladoffice-blocked-iframe/></svg>',
    )
  })

  it('every page of an opened book goes through it', async () => {
    const bytes = writeEpub(sampleBook())
    const book = await makeBook(
      new File([bytes.slice()], 'book.epub', { type: 'application/epub+zip' }),
    )
    expect(book.transformTarget).toBeDefined()
    const detail = { data: CHAPTER as unknown, type: 'application/xhtml+xml' }
    book.transformTarget!.dispatchEvent(new CustomEvent('data', { detail }))
    const page = (await detail.data) as string
    expect(page).not.toContain('<iframe')
    expect(page).toContain("frame-src 'none'")
    // other resources pass unchanged
    const css = { data: 'p{color:red}' as unknown, type: 'text/css' }
    book.transformTarget!.dispatchEvent(new CustomEvent('data', { detail: css }))
    expect(await css.data).toBe('p{color:red}')
  })
})
