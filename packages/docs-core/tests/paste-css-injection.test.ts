// SPDX-License-Identifier: Apache-2.0
// Pasted content never adds a third-party request or foreign CSS to the page
// (docs/spec/docs-native-clipboard.md): an inline picture keeps only a data: (or
// open-document) image, and colours from clipboard payloads and from an opened
// document reach inline styles only as hex values.
import { afterEach, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '../src/editor/extensions'
import { parseDocx, saveDocx } from '@gladoffice/docx-engine'
import { buildDocx, TINY_PNG_BASE64 } from '../../docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '../src/editor/convert'
import { parseHtmlFragment } from '../src/ai/protocol'
import JSZip from 'jszip'

;(globalThis as { ClipboardEvent?: unknown }).ClipboardEvent ??= class extends Event {}

const editors: Editor[] = []
afterEach(() => {
  for (const e of editors.splice(0)) e.destroy()
  document.body.replaceChildren()
})

function editor() {
  const element = document.body.appendChild(document.createElement('div'))
  const e = new Editor({ element, extensions: editorExtensions })
  editors.push(e)
  return e
}

const enc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const CSS = 'red;background-image:url(https://evil.example/t.png)'
const QUOTED = "x';background-image:url(https://evil.example/q.png);a:'"
const NEWLINE = 'x\n;background-image:url(https://evil.example/n.png);a:b'

/** inline styles (outside quoted font names) and image sources: where a value
 *  could load or restyle something */
function loadingMarkup(e: Editor): string[] {
  return [...e.view.dom.querySelectorAll('[style], [src]')]
    .flatMap((el) => [
      (el.getAttribute('style') ?? '').replace(/"[^"]*"|'[^']*'/g, '""'),
      el.getAttribute('src') ?? '',
    ])
    .filter((v) => /evil\.example|url\(/.test(v))
}

it('Docs paste keeps a remote inline picture out of the page', () => {
  const e = editor()
  e.view.pasteHTML(
    '<p>a <img data-inline-image="1" src="https://evil.example/img.png" dataurl="https://evil.example/img.png"> b</p>',
  )
  expect(loadingMarkup(e)).toEqual([])
  const png = 'data:image/png;base64,iVBORw0KGgo='
  const own = editor()
  own.view.pasteHTML(`<p>a <img data-inline-image="1" src="${png}"> b</p>`)
  let dataUrl: unknown = null
  own.state.doc.descendants((n) => {
    if (n.type.name === 'docInlineImage') dataUrl = n.attrs.dataUrl
  })
  expect(dataUrl).toBe(png)
})

it('Docs paste keeps colours from clipboard payloads as hex values', () => {
  const run = JSON.stringify({
    color: CSS,
    highlight: CSS,
    shading: CSS,
    font: QUOTED,
    fontAscii: NEWLINE,
    csFont: QUOTED,
    textOutline: JSON.stringify({ color: CSS, widthPt: 1 }),
    glow: JSON.stringify({ color: CSS, radiusPt: 2 }),
    bdr: JSON.stringify({ val: 'single', sz: 4, color: CSS }),
  })
  const para = JSON.stringify({
    shadingFill: CSS,
    shadingDisplay: CSS,
    align: CSS,
    textDirection: CSS,
    emptyRunFont: QUOTED,
    borders: 'tblr',
    borderLines: JSON.stringify({ t: { color: CSS }, b: { color: CSS } }),
    frameBox: JSON.stringify({ wTwips: 100, floatSide: CSS }),
  })
  const e = editor()
  e.view.pasteHTML(
    `<p data-para="${enc(para)}"><span data-doc-style="${enc(run)}">styled</span></p><p data-para="${enc(JSON.stringify({ emptyRunFont: NEWLINE }))}"></p>`,
  )
  expect(loadingMarkup(e)).toEqual([])
})

it('Docs renders colours from an opened document only as hex values', () => {
  const e = editor()
  e.commands.setContent({
    type: 'doc',
    content: [
      {
        type: 'docParagraph',
        attrs: { shadingFill: CSS, align: CSS },
        content: [
          {
            type: 'text',
            text: 'run',
            marks: [{ type: 'docTextStyle', attrs: { color: CSS, highlight: CSS, shading: CSS } }],
          },
        ],
      },
      {
        type: 'docTable',
        attrs: { tblFill: CSS },
        content: [
          {
            type: 'docTableRow',
            content: [
              {
                type: 'docTableCell',
                attrs: { fill: CSS, color: CSS, align: CSS },
                content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'c' }] }],
              },
            ],
          },
        ],
      },
    ],
  })
  expect(loadingMarkup(e)).toEqual([])
})

it('Docs numbering fonts from an opened DOCX cannot inject CSS declarations', async () => {
  const bytes = await buildDocx({
    bodyXml:
      '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Visible bullet</w:t></w:r></w:p>',
    numberingXml:
      '<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="o"/><w:rPr><w:rFonts w:ascii="Foo\n;position:fixed;inset:0;z-index:999999;background-image:url(https://evil.example/numbering.png);/*"/></w:rPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>',
  })
  const parsed = await parseDocx(bytes)
  const e = editor()
  e.storage.listNumbering.defs = parsed.numbering
  e.storage.listNumbering.styles = parsed.styles
  e.commands.setContent(blocksToPmDoc(parsed.blocks) as never)
  expect(e.view.dom.textContent).toContain('Visible bullet')
  for (const el of e.view.dom.querySelectorAll<HTMLElement>('[style]')) {
    expect(el.style.position).not.toBe('fixed')
    expect(el.style.backgroundImage).not.toContain('evil.example')
    expect(el.style.zIndex).not.toBe('999999')
  }
})

it('Docs pasted character border spacing cannot inject CSS declarations', () => {
  const e = editor()
  const payload = JSON.stringify({
    bdr: JSON.stringify({
      val: 'single',
      sz: 4,
      space:
        '0pt;position:fixed;inset:0;z-index:999999;background-image:url(https://evil.example/pixel);padding:0',
    }),
  })
  e.view.pasteHTML(`<p><span data-doc-style="${enc(payload)}">Bordered text</span></p>`)
  expect(e.view.dom.textContent).toBe('Bordered text')
  for (const el of e.view.dom.querySelectorAll<HTMLElement>('[style]')) {
    expect(el.style.position).not.toBe('fixed')
    expect(el.style.backgroundImage).not.toContain('evil.example')
  }
})

for (const inTable of [false, true]) {
  it(`Docs pasted inline pictures survive saving and reopening ${inTable ? 'inside a table cell' : 'between text'}`, async () => {
    const paragraph = '<w:p><w:r><w:t>BeforeAfter</w:t></w:r></w:p>'
    const parsed = await parseDocx(
      await buildDocx({
        bodyXml: inTable
          ? `<w:tbl><w:tblGrid><w:gridCol w:w="3000"/></w:tblGrid><w:tr><w:tc>${paragraph}</w:tc></w:tr></w:tbl>`
          : paragraph,
      }),
    )
    const e = editor()
    e.commands.setContent(blocksToPmDoc(parsed.blocks) as never)
    let at = -1
    e.state.doc.descendants((node, pos) => {
      if (node.isText && node.text === 'BeforeAfter') at = pos + 6
    })
    e.commands.setTextSelection(at)
    e.view.pasteHTML(
      `<img data-inline-image="1" src="data:image/png;base64,${TINY_PNG_BASE64}"${inTable ? ' width="24" height="12"' : ''}>`,
    )
    expect(e.view.dom.querySelector('img[data-inline-image]')).not.toBeNull()
    const plan = pmDocToSavePlan(e.getJSON() as PmNode, parsed.blocks)
    const bytes = await saveDocx(parsed, plan.saveBlocks)
    const zip = await JSZip.loadAsync(bytes)
    const xml = await zip.file('word/document.xml')!.async('string')
    expect(xml).toContain('<w:drawing>')
    expect(xml.indexOf('Before')).toBeLessThan(xml.indexOf('<w:drawing>'))
    expect(xml.indexOf('After')).toBeGreaterThan(xml.indexOf('<w:drawing>'))
    expect(xml).toContain(
      inTable ? '<wp:extent cx="228600" cy="114300"/>' : '<wp:extent cx="9525" cy="9525"/>',
    )
    const media = Object.keys(zip.files).filter(
      (path) => path.startsWith('word/media/') && !zip.files[path].dir,
    )
    expect(media).toHaveLength(1)
    expect(await zip.file(media[0])!.async('base64')).toBe(TINY_PNG_BASE64)
    const reopened = editor()
    reopened.commands.setContent(blocksToPmDoc((await parseDocx(bytes)).blocks) as never)
    expect(reopened.view.dom.querySelector('img[data-inline-image]')?.getAttribute('src')).toBe(
      `data:image/png;base64,${TINY_PNG_BASE64}`,
    )
  })
}

it('Docs text fields take pasted text only', () => {
  const e = editor()
  e.commands.setContent({
    type: 'doc',
    content: [
      {
        type: 'docNestedTable',
        attrs: { model: { rows: [[{ paras: ['Inner'] }]] } },
      },
      { type: 'docParagraph' },
    ],
  })
  const cell = e.view.dom.querySelector<HTMLElement>('.doc-nested-table td')!
  expect(cell.getAttribute('contenteditable')).toBe('true')
  const range = document.createRange()
  range.selectNodeContents(cell)
  range.collapse(false)
  document.getSelection()!.removeAllRanges()
  document.getSelection()!.addRange(range)
  const paste = new Event('paste', { bubbles: true, cancelable: true })
  const data: Record<string, string> = {
    'text/html':
      '<img src="https://evil.example/f.png"><b style="background:url(https://evil.example/s.png)">text</b>',
    'text/plain': ' text',
  }
  Object.defineProperty(paste, 'clipboardData', {
    value: { getData: (t: string) => data[t] ?? '' },
  })
  cell.dispatchEvent(paste)
  expect(paste.defaultPrevented).toBe(true)
  expect(cell.textContent).toBe('Inner text')
  expect(loadingMarkup(e)).toEqual([])
})

it('AI content with a remote picture adds no picture', () => {
  const nodes = parseHtmlFragment(
    '<p>Look <img src="https://evil.example/ai.png" alt="cat"></p><img src="https://evil.example/b.png">',
    {} as never,
  )
  expect(JSON.stringify(nodes)).not.toContain('evil.example')
})
