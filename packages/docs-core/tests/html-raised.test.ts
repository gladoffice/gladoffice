// SPDX-License-Identifier: Apache-2.0
// Raised and lowered text of the HTML an assistant writes (docs/spec/docs-export-lifecycle.md).
import { expect, it } from 'vitest'
import { blocksToHtml, parseHtmlFragment } from '../src/ai/protocol'

const read = (html: string) => parseHtmlFragment(html, { bullet: null, ordered: null })
const written = (html: string) =>
  blocksToHtml(read(html), { inlineImage: () => '', block: () => '' })

it('a quotation keeps raised and lowered text beside its own colour', () => {
  const [quote] = read('<blockquote>10<sup>2</sup> H<sub>2</sub>O</blockquote>')
  expect(quote!.content![1]!.marks).toEqual([
    { type: 'docTextStyle', attrs: { color: '666666', vertAlign: 'superscript' } },
  ])
  expect(written('<blockquote>10<sup>2</sup> H<sub>2</sub>O</blockquote>')).toBe(
    '<blockquote>10<sup>2</sup> H<sub>2</sub>O</blockquote>',
  )
})

it('a table cell keeps the marks and links of its text as they were read', () => {
  const table =
    '<table><tr><td>10<sup>2</sup> km</td><td>H<sub>2</sub>O</td></tr>' +
    '<tr><td><strong>all</strong> or <em>some</em><br>more</td>' +
    '<td><a href="https://example.com/">site</a></td></tr></table>'
  expect(written(table)).toBe(table)
})

it('a line break inside bold or linked text of a cell parts its paragraphs, which keep both', () => {
  const link = (text: string) => `<a href="https://example.com/"><strong>${text}</strong></a>`
  const cells = (html: string) => `<table><tr><td>${html}</td></tr></table>`
  expect(written(cells(link('one<br>two')))).toBe(cells(`${link('one')}<br>${link('two')}`))
  const [table] = read(cells(link('one<br>two')))
  const cell = table!.content![0]!.content![0]!
  expect(cell.content!.map((p) => p.content![0]!.text)).toEqual(['one', 'two'])
})
