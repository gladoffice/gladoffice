// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'
import { decodeText, encodeText, type OfficeFile } from '@gladoffice/platform'
import type { JSONContent } from '@tiptap/core'
import { createMarkdownSession } from '../src/web/markdown-session'
import { createTextFormatAdapter } from '../src/web/text-format-adapter'
function harness(format: 'txt' | 'html') {
  let document: JSONContent | null = null
  const session = createMarkdownSession(
    {
      initializeDocx: async (input) => {
        if (!input.isCurrent()) return false
        document = input.document
        return true
      },
      readDocument: () => document,
    },
    createTextFormatAdapter(format),
  )
  return {
    session,
    get document() {
      return document!
    },
  }
}
function source(text: string, format: 'txt' | 'html'): OfficeFile {
  return {
    id: 'source',
    name: `source.${format}`,
    bytes: encodeText(text, 'utf-16le', true),
    mimeType: format === 'txt' ? 'text/plain' : 'text/html',
    lastModified: 1,
  }
}
it('Docs text sessions preserve literal text, encoding, empty lines and edited reopen', async () => {
  const original = source('# not a heading\r\n\r\n**literal** <html>\r\n', 'txt')
  const view = harness('txt')
  expect(await view.session.open(original)).toMatchObject({ ok: true })
  const clean = await view.session.serialize()
  expect(clean.ok && clean.file.bytes).toEqual(original.bytes)
  expect(view.document.content).toHaveLength(4)
  view.document.content![0].content![0].text = 'Edited # literal'
  const capture = await view.session.serialize()
  expect(capture.ok).toBe(true)
  if (!capture.ok) return
  expect(decodeText(capture.file.bytes)).toEqual({
    text: 'Edited # literal\r\n\r\n**literal** <html>\r\n',
    encoding: 'utf-16le',
    bom: true,
  })
  const reopened = harness('txt')
  expect(await reopened.session.open(capture.file)).toMatchObject({ ok: true })
  expect(reopened.document.content![0].content![0].text).toBe('Edited # literal')
  expect(view.session.dirty).toBe(true)
  expect(view.session.adoptSaved({ ...capture.file, name: 'renamed.txt' }, capture.receipt)).toBe(
    true,
  )
  expect(view.session.dirty).toBe(false)
})
it('Docs text sessions refuse unrepresentable edits without replacement bytes', async () => {
  const view = harness('txt')
  await view.session.open(source('Original', 'txt'))
  view.document.content![0].content![0].marks = [{ type: 'bold' }]
  expect(await view.session.serialize()).toMatchObject({
    ok: false,
    reason: 'diagnostics',
    diagnostics: [expect.objectContaining({ code: 'plain-text-formatting', severity: 'error' })],
  })
  expect(view.session.dirty).toBe(true)
})
it('Docs HTML sessions preserve clean bytes and report semantic conversion limits', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected network'))
  try {
    const original = source(
      '<html><body><style>p{color:red}</style><h1>Title</h1><p><strong>Body</strong></p><script>throw 1</script></body></html>',
      'html',
    )
    const view = harness('html')
    const opened = await view.session.open(original)
    expect(opened).toMatchObject({
      ok: true,
      diagnostics: expect.arrayContaining([
        expect.objectContaining({ code: 'html-styling-normalized' }),
        expect.objectContaining({ code: 'html-active-content-removed' }),
      ]),
    })
    const clean = await view.session.serialize()
    expect(clean.ok && clean.file.bytes).toEqual(original.bytes)
    view.document.content![0].content![0].text = 'Edited title'
    const capture = await view.session.serialize()
    expect(capture.ok).toBe(true)
    if (!capture.ok) return
    const html = decodeText(capture.file.bytes)!.text
    expect(html).toContain('Edited title')
    expect(html).toContain('<strong>Body</strong>')
    expect(html).not.toContain('<script')
    expect(html).toContain('charset="utf-16le"')
    const reopened = harness('html')
    expect(await reopened.session.open(capture.file)).toMatchObject({ ok: true })
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    fetch.mockRestore()
  }
})

const paragraphWith = (document: JSONContent, text: string): JSONContent =>
  document.content!.find((block) => JSON.stringify(block).includes(text))!

it('Docs HTML sessions keep the title, language, anchors and picture sizes of an edited page', async () => {
  const view = harness('html')
  const opened = await view.session.open(
    source(
      '<!doctype html><html lang="de" dir="ltr"><head><title>Preise &amp; "mehr"</title></head><body>' +
        '<p><a href="#preise">Preise</a> <a href="#two">Zwei</a></p>' +
        '<section id="preise"><h2>Example</h2></section><p>Body</p>' +
        '<h2 id="two"><a name="old"></a>Example</h2><ul><li id="item">Item</li></ul>' +
        '<a name="between"></a><p>Water H<sub>2</sub>O</p><dl><dt>Term</dt><dd>Meaning</dd></dl>' +
        '<h3 id="gone">Former</h3><p><img src="logo.png" alt="Logo" width="120" height="40"></p>' +
        '</body></html>',
      'html',
    ),
  )
  // what goes is named as the page opens
  expect(opened.ok && opened.diagnostics).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: 'html-subscript-superscript-flattened', path: 'H2' }),
      expect.objectContaining({ code: 'html-term-flattened', path: 'Term' }),
    ]),
  )
  paragraphWith(view.document, 'Body').content![0].text = 'Edited body'
  paragraphWith(view.document, 'Former').content![0].text = 'Another heading'
  const capture = await view.session.serialize()
  expect(capture.ok).toBe(true)
  if (!capture.ok) return
  const html = decodeText(capture.file.bytes)!.text
  const page = new DOMParser().parseFromString(html, 'text/html')
  expect(html).toContain('Edited body')
  expect([page.title, page.documentElement.lang, page.documentElement.dir]).toEqual([
    'Preise & "mehr"',
    'de',
    'ltr',
  ])
  const headings = [...page.querySelectorAll('h2')]
  expect(headings.map((each) => each.id)).toEqual(['preise', 'two'])
  expect(headings[1]!.querySelector('a')!.id).toBe('old')
  expect(page.getElementById('item')!.textContent).toBe('Item')
  expect(page.getElementById('between')!.textContent).toBe('Water H2O')
  const picture = page.querySelector('img')!
  expect([picture.getAttribute('width'), picture.getAttribute('height')]).toEqual(['120', '40'])
  // an anchor whose paragraph is no longer there is named, never put on another one
  expect(page.getElementById('gone')).toBeNull()
  expect(capture.diagnostics).toContainEqual(
    expect.objectContaining({ code: 'html-anchor-removed', path: 'gone' }),
  )
  // the saved page opens and saves again with the same anchors
  const again = harness('html')
  expect(await again.session.open(capture.file)).toMatchObject({ ok: true })
  paragraphWith(again.document, 'Edited').content![0].text = 'Body'
  const second = await again.session.serialize()
  const ids = (text: string) => [...text.matchAll(/ id="(\w+)"/g)].map((match) => match[1])
  expect(second.ok && ids(decodeText(second.file.bytes)!.text)).toEqual(ids(html))
})

it('Docs text sessions reject paragraph formatting and page-break loss', async () => {
  for (const change of ['alignment', 'page-break']) {
    const view = harness('txt')
    await view.session.open(source('Original', 'txt'))
    const paragraph = view.document.content![0]
    if (change === 'alignment') paragraph.attrs = { ...paragraph.attrs, align: 'center' }
    else paragraph.content!.push({ type: 'hardBreak', attrs: { pageBreak: true } })
    const capture = await view.session.serialize()
    expect(capture).toMatchObject({ ok: false, reason: 'diagnostics' })
    expect(capture).not.toHaveProperty('file')
  }
})
it('Docs HTML sessions reject merged-table semantics instead of dropping them', async () => {
  const view = harness('html')
  expect(
    await view.session.open(source('<table><tr><td colspan="2">Merged</td></tr></table>', 'html')),
  ).toMatchObject({
    ok: false,
    diagnostics: [expect.objectContaining({ code: 'html-merged-table', severity: 'error' })],
  })
})
