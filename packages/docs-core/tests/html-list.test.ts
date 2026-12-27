// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { parseHtmlFragment } from '../src/ai/protocol'

it('HTML list items keep text, paragraphs, nested lists and tables in source order', () => {
  const nodes = parseHtmlFragment(
    '<ol><li>Open.<ul><li>Wait.</li></ul>Close.<p>Check.</p><table><tr><td>Pressure</td></tr></table>Stop.</li><li><p>Next.</p></li></ol>',
    { bullet: null, ordered: null },
  )
  expect(nodes.map((n) => [n.type, n.content?.[0]?.text])).toEqual([
    ['docListItem', 'Open.'],
    ['docListItem', 'Wait.'],
    ['docParagraph', 'Close.'],
    ['docParagraph', 'Check.'],
    ['docTable', undefined],
    ['docParagraph', 'Stop.'],
    ['docListItem', 'Next.'],
  ])
  expect(JSON.stringify(nodes[4])).toContain('Pressure')
})

it('an empty item stays, and an item that opens with a list keeps its own number', () => {
  const nodes = parseHtmlFragment(
    '<ol><li>One</li><li></li><li><ul><li>Inner</li></ul>Own text</li></ol>',
    { bullet: null, ordered: null },
  )
  expect(nodes.map((n) => [n.type, n.attrs?.kind, n.content?.[0]?.text])).toEqual([
    ['docListItem', 'ordered', 'One'],
    ['docListItem', 'ordered', undefined],
    ['docListItem', 'bullet', 'Inner'],
    ['docListItem', 'ordered', 'Own text'],
  ])
})
