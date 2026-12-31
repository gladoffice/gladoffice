// SPDX-License-Identifier: Apache-2.0
// A book page loads no frame (docs/spec/viewers.md, E-book; docs/spec/architecture.md,
// Outside content): a chapter's remote iframe would otherwise load when the page opens.
import { describe, expect, it, vi } from 'vitest'
import { makeBook, withoutFrames, withoutHints } from '../src/foliate'
import { writeEpub } from '../src/epub-write'
import { writeKf8 } from '../src/kf8-write'
import { sampleBook } from './fixtures'

const CHAPTER =
  '<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>1</title></head>' +
  '<body><p>Text</p><iframe credentialless="" src="https://tracker.example/"></iframe>' +
  '<object data="https://tracker.example/o"/><embed src="https://tracker.example/e"/></body></html>'

const CHAPTER_HTML =
  '<html><head><title>1</title></head><body><p>Text</p><iframe src="https://tracker.example/"></iframe></body></html>'

/** an old-format MOBI (version 6, uncompressed, UTF-8) of one text record */
function mobi6(html: string): Uint8Array<ArrayBuffer> {
  const text = new TextEncoder().encode(html)
  const title = new TextEncoder().encode('Book')
  const record0 = new Uint8Array(248 + title.length)
  const r0 = new DataView(record0.buffer)
  r0.setUint16(0, 1) // no compression
  r0.setUint16(8, 1) // one text record
  r0.setUint16(10, 4096)
  record0.set(new TextEncoder().encode('MOBI'), 16)
  r0.setUint32(20, 232)
  r0.setUint32(24, 2)
  r0.setUint32(28, 65001)
  r0.setUint32(36, 6)
  r0.setUint32(84, 248)
  r0.setUint32(88, title.length)
  r0.setUint32(108, 2)
  r0.setUint32(244, 0xffffffff)
  record0.set(title, 248)
  const start = 78 + 2 * 8 + 2
  const out = new Uint8Array(start + record0.length + text.length)
  const view = new DataView(out.buffer)
  out.set(new TextEncoder().encode('old'), 0)
  out.set(new TextEncoder().encode('BOOKMOBI'), 60)
  view.setUint16(76, 2)
  view.setUint32(78, start)
  view.setUint32(86, start + record0.length)
  out.set(record0, start)
  out.set(text, start + record0.length)
  return out
}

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

  it('a namespace-prefixed XHTML page gets the renaming and the policy too', () => {
    const XHTML = 'http://www.w3.org/1999/xhtml'
    const body =
      '<h:body><h:p>Text</h:p><h:iframe src="https://tracker.example/"/><h:object data="https://tracker.example/o"></h:object></h:body>'
    for (const source of [
      `<h:html xmlns:h="${XHTML}"><h:head><h:title>1</h:title></h:head>${body}</h:html>`,
      `<h:html xmlns:h="${XHTML}">${body}</h:html>`,
    ]) {
      const page = withoutFrames(source, 'application/xhtml+xml')
      expect(page).not.toMatch(/<\/?h:(iframe|object)\b/)
      const doc = new DOMParser().parseFromString(page, 'application/xhtml+xml')
      expect(doc.querySelector('parsererror')).toBeNull()
      expect(doc.getElementsByTagNameNS(XHTML, 'iframe')).toHaveLength(0)
      // the policy is an XHTML meta in the page's head, where the browser reads it
      const meta = doc.getElementsByTagNameNS(XHTML, 'head')[0]?.firstElementChild
      expect(meta?.namespaceURI).toBe(XHTML)
      expect(meta?.localName).toBe('meta')
      expect(meta?.getAttribute('content')).toContain("frame-src 'none'")
    }
  })

  it('an old MOBI book page goes through it too', async () => {
    const book = await makeBook(new File([mobi6(CHAPTER_HTML)], 'old.mobi'))
    expect(book.sections).toHaveLength(1)
    const url = await book.sections![0]!.load!()
    const page = await (await fetch(url)).text()
    expect(page).toContain('Text')
    expect(page).not.toMatch(/<iframe\b/i)
    expect(page).toContain("frame-src 'none'")
  })

  it('an AZW3 book page goes through it too', async () => {
    const sample = sampleBook()
    const chapter = sample.chapters[0]!
    chapter.xhtml = chapter.xhtml
      .replace('</head>', '<link rel="preconnect" href="https://tracker.example/"/></head>')
      .replace('</body>', '<iframe src="https://tracker.example/"></iframe></body>')
    const book = await makeBook(new File([writeKf8(sample).slice()], 'book.azw3'))
    const page = await (await fetch(await book.sections![0]!.load!())).text()
    expect(page).toContain('It begins')
    expect(page).not.toMatch(/<iframe\b/i)
    expect(page).toContain("frame-src 'none'")
    expect(page).not.toMatch(/\srel="preconnect"/)
  })

  it('a page keeps its stylesheet links and loses every other one', () => {
    const kept =
      '<link rel="stylesheet" href="blob:a"/><link href="blob:b" rel="Alternate StyleSheet" title="Night"/>'
    expect(withoutHints(kept)).toBe(kept)
    for (const link of [
      '<link rel="dns-prefetch" href="https://tracker.example/"/>',
      '<LINK HREF=https://tracker.example/ REL=preconnect>',
      '<link rel="stylesheet preconnect" href="https://tracker.example/"/>',
      `<link title=" rel='stylesheet'" rel="dns-prefetch" href="https://tracker.example/"/>`,
      '<é:link rel="dns-prefetch" href="https://tracker.example/"></é:link>',
      '<link title="a > b" rel="dns-prefetch" href="https://tracker.example/"/>',
      '<link " rel=dns-prefetch href=https://tracker.example/>',
    ])
      expect(withoutHints(link)).not.toMatch(/(?<!data-)\brel\s*=/i)
  })

  it('an EPUB page loses its scripts and the addresses of objects before any is set anew', async () => {
    const sample = sampleBook()
    const chapter = sample.chapters[0]!
    chapter.xhtml = chapter.xhtml
      .replace(
        '</head>',
        '<script src="https://tracker.example/a.js"></script><script>let a = 1</script></head>',
      )
      .replace(
        '</body>',
        '<object data="https://tracker.example/o"><p>Instead</p></object><embed src="https://tracker.example/e"/></body>',
      )
    // Trusted Types refuse a remote address for a script, as in the app
    const setAttribute = vi.spyOn(Element.prototype, 'setAttribute').mockImplementation(function (
      this: Element,
      name,
      value,
    ) {
      if (/^(script|object|embed)$/.test(this.localName)) throw new TypeError('Refused script URL')
      this.setAttributeNS(null, name, value)
    })
    const book = await makeBook(new File([writeEpub(sample).slice()], 'book.epub'))
    const page = await (await fetch(await book.sections![0]!.load!())).text()
    setAttribute.mockRestore()
    expect(page).toContain('It begins')
    expect(page).toContain('Instead')
    expect(page).not.toMatch(/<script|tracker/)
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
