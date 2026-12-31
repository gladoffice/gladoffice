// SPDX-License-Identifier: Apache-2.0
// Which runs a paragraph's bookmark encloses when it is written (docs/spec/docs-shared-agent.md).
import { expect, it } from 'vitest'
import { generateParagraphXml, type GenerateContext, type GeneratedBlock } from '../../src/index'

const CTX: GenerateContext = {
  headingStyleIds: new Map([[1, 'Heading1']]),
  allocateHyperlinkRel: () => 'rId999',
}

/** the text Word's REF returns: w:t between the bookmark's start and its end */
function enclosed(xml: string, name: string): string {
  const id = new RegExp(`<w:bookmarkStart w:id="(\\d+)" w:name="${name}"/>`).exec(xml)?.[1]
  const start = xml.indexOf(`w:name="${name}"`)
  const end = xml.indexOf(`<w:bookmarkEnd w:id="${id}"/>`)
  expect(start).toBeGreaterThan(-1)
  expect(end).toBeGreaterThan(start)
  return [...xml.slice(start, end).matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/g)]
    .map((m) => m[1])
    .join('')
}

const SEQ = { text: '1', instrField: 'SEQ Table \\* ARABIC' }
const caption = [{ text: 'Table ' }, SEQ, { text: '. Costs.' }]
it.each<[string, Pick<GeneratedBlock, 'bookmarks' | 'hiddenBookmarks' | 'runs'>, string]>([
  [
    'a bookmark',
    { bookmarks: ['Name'], runs: [{ text: 'Costs and ' }, { text: 'benefits', bold: true }] },
    'Costs and benefits',
  ],
  ['a bookmark on a caption', { bookmarks: ['Name'], runs: caption }, 'Table 1. Costs.'],
  ["Word's own on a caption", { hiddenBookmarks: ['Name'], runs: caption }, 'Table 1. Costs.'],
  [
    'a bookmark after a hidden SEQ',
    {
      bookmarks: ['Name'],
      runs: [{ text: '', instrField: 'SEQ Figure \\h \\r 0' }, { text: 'Results' }],
    },
    'Results',
  ],
])('%s on the paragraph encloses its runs', (_name, block, text) => {
  const xml = generateParagraphXml({ type: 'paragraph', ...block }, CTX)
  expect(enclosed(xml, 'Name')).toBe(text)
})

it('a caption under a comment keeps one comment range', () => {
  const runs = caption.map((run) => ({ ...run, commentIds: ['7'] }))
  const xml = generateParagraphXml({ type: 'paragraph', bookmarks: ['Name'], runs }, CTX)
  expect(enclosed(xml, 'Name')).toBe('Table 1. Costs.')
  expect(xml.match(/<w:commentRangeStart w:id="7"\/>/g)).toHaveLength(1)
  expect(xml.match(/<w:commentRangeEnd w:id="7"\/>/g)).toHaveLength(1)
})
