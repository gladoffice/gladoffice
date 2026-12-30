// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'
import { decodeText, encodeText, type OfficeFile } from '@gladoffice/platform'
import type { JSONContent } from '@tiptap/core'
import { createMarkdownSession } from '../src/web/markdown-session'
import { createTextFormatAdapter } from '../src/web/text-format-adapter'
function harness(format: 'txt' | 'html', conversion = false) {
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
    createTextFormatAdapter(format, conversion),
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

it('Docs HTML sessions keep what the page hides through an edit and its save', async () => {
  const view = harness('html')
  await view.session.open(
    source(
      '<html><head><style>.open{display:block!important}</style></head><body><p>Body</p>' +
        '<section hidden="until-found"><p>Found by a search</p></section>' +
        '<p class="open" style="display:none">Shown by the style sheet</p></body></html>',
      'html',
    ),
  )
  paragraphWith(view.document, 'Body').content![0].text = 'Edited body'
  const capture = await view.session.serialize()
  const saved = capture.ok ? decodeText(capture.file.bytes)!.text : ''
  for (const words of ['Edited body', 'Found by a search', 'Shown by the style sheet'])
    expect(saved).toContain(words)
})

it('a conversion of an HTML page leaves out what the page hides', async () => {
  const open = async (body: string) => {
    const view = harness('html', true)
    const opened = await view.session.open(source(`<html>${body}</html>`, 'html'))
    if (!opened.ok) throw new Error(JSON.stringify(opened.diagnostics))
    return JSON.stringify(view.document)
  }
  const text = await open(
    '<body><p>Seen <span style="display:none">SECRET</span>words</p><p hidden>SECRET</p>' +
      '<div style="color:red; display: none !important"><p>SECRET</p></div>' +
      '<table style="display:none"><tr><td colspan="2">SECRET</td></tr></table>' +
      '<template><p>SECRET</p></template><noscript><p>SECRET</p></noscript>' +
      // the page's own display wins over the attribute
      '<p hidden style="display:block">Shown</p><details><summary>More</summary>Folded</details>' +
      // a browser reveals it to a search or a link
      '<section hidden="until-found"><p>Findable</p></section></body>',
  )
  expect(text).not.toContain('SECRET')
  for (const words of ['Seen ', 'words', 'Shown', 'More', 'Folded', 'Findable'])
    expect(text).toContain(words)
  // a page hidden whole until its script runs still gives its words
  expect(await open('<body style="display:none"><p>Body</p></body>')).toContain('Body')
})

it('Docs HTML sessions keep the title, language, anchors and picture sizes of an edited page', async () => {
  const view = harness('html')
  const opened = await view.session.open(
    source(
      '<!doctype html><html lang="de" dir="ltr"><head><title>Preise &amp; "mehr"</title></head><body id="top">' +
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
  view.document.content = view.document.content!.filter(
    (block) => block !== paragraphWith(view.document, 'Former'),
  )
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
  expect(page.body.id).toBe('top')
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

/** The anchors of an edited page: the id with the words of the element it is on. */
async function anchors(html: string, edit: (blocks: JSONContent[]) => void) {
  const view = harness('html')
  expect(await view.session.open(source(html, 'html'))).toMatchObject({ ok: true })
  edit(view.document.content!)
  const capture = await view.session.serialize()
  if (!capture.ok) throw new Error(capture.reason)
  const page = new DOMParser().parseFromString(decodeText(capture.file.bytes)!.text, 'text/html')
  const lost = capture.diagnostics.filter((item) => item.code === 'html-anchor-removed')
  return {
    page,
    ids: [...page.querySelectorAll('[id]')].map((el) => `${el.id}: ${el.textContent}`),
    lost: lost.map((item) => item.path),
  }
}
const edited = (blocks: JSONContent[]) => {
  blocks.at(-1)!.content![0].text += ' more'
}

it('Docs HTML anchors stay with their block when blocks before them go or its words change', async () => {
  const html =
    '<h2>Example</h2><p>1</p><h2 id="two">Example</h2><p>2</p><h2 id="three">Example</h2><p>end</p>'
  const removed = await anchors(html, (blocks) => blocks.splice(0, 1))
  expect(removed.ids).toEqual(['two: Example', 'three: Example'])
  expect([...removed.page.body.children].map((el) => el.id)).toEqual(['', 'two', '', 'three', ''])
  const renamed = await anchors('<h2 id="intro">Introduction</h2><p>end</p>', (blocks) => {
    blocks[0]!.content![0].text = 'Introductions'
  })
  expect(renamed).toMatchObject({ ids: ['intro: Introductions'], lost: [] })
  const gone = await anchors(
    '<p>a</p><p id="b">b</p><p id="c">c</p><div id="end"></div>',
    (blocks) => blocks.splice(1, 1),
  )
  expect(gone).toMatchObject({ ids: ['c: c'], lost: ['b', 'end'] })
})

it('Docs HTML anchors of a list item, a wrapper and a picture stay on their own', async () => {
  const list = '<ul><li id="o">Outer<ul><li id="i">Inner</li></ul></li></ul><p>end</p>'
  expect((await anchors(list, edited)).ids).toEqual(['o: Outer', 'i: Inner'])
  // an anchor at the end of a paragraph is not the next one's
  const tail = '<p>first<a name="tail"></a></p><p>end</p>'
  expect((await anchors(tail, edited)).ids).toEqual(['tail: first'])
  const twice = await anchors('<h2><a id="x" name="x"></a>Head</h2><p>end</p>', edited)
  expect(twice.ids).toEqual(['x: Head'])
  const { page } = await anchors(
    '<p>t</p><div id="fig"><img id="pic" src="a.png" width="9"></div><p>end</p>',
    edited,
  )
  const pic = page.querySelector('img')!
  expect([pic.id, pic.getAttribute('width')]).toEqual(['fig', '9'])
  expect(page.getElementById('pic')!.nextElementSibling).toBe(pic)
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

it('HTML imports respect the declared charset without a BOM', async () => {
  const view = harness('html')
  const file = source('', 'html')
  file.bytes = Uint8Array.from('<meta charset="windows-1252"><p>\xe9</p>', (c) => c.charCodeAt(0))
  expect(await view.session.open(file)).toMatchObject({ ok: true })
  expect(JSON.stringify(view.document)).toContain('é')
})
