// SPDX-License-Identifier: Apache-2.0
// Pasted content never adds a third-party request or foreign CSS to the page
// (docs/spec/docs-native-clipboard.md): an inline picture keeps only a data: (or
// open-document) image, and colours from clipboard payloads and from an opened
// document reach inline styles only as hex values.
import { afterEach, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '../src/editor/extensions'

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
