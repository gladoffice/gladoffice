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

it('a line break inside bold text of a cell still parts its paragraphs', () => {
  const [table] = read('<table><tr><td><strong>one<br>two</strong></td></tr></table>')
  const cell = table!.content![0]!.content![0]!
  expect(cell.content!.map((p) => p.content![0]!.text)).toEqual(['one', 'two'])
})
