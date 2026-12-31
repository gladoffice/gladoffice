// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { analyzePage } from '../../src/analyze'
import type { ExtractedPage } from '../../src/extract'
import { mkText } from '../helpers/chars'

type Row = [y: number, ...pieces: [text: string, x: number][]]

const blocksOf = (rows: Row[]) =>
  analyzePage({
    index: 0,
    widthPt: 612,
    heightPt: 792,
    rotation: 0,
    chars: rows.flatMap(([y, ...pieces]) =>
      pieces.flatMap(([text, x]) => mkText(text, x, { y }).chars),
    ),
    images: [],
    paths: [],
    vectorRegions: [],
    degraded: false,
    scanned: false,
    hasStructTree: false,
    badUnicodeRatio: 0,
  } satisfies ExtractedPage).blocks.map((block) =>
    block.kind === 'text'
      ? {
          list: block.list && `${block.list.kind} ${block.list.level}`,
          text: block.lines.map((line) => line.spans.map((s) => s.text).join('')).join('\n'),
        }
      : block.kind,
  )

// 10 pt text every 14 pt, the text of an item 30 pt right of its label's left edge
const list = (labels: string[], x = 90): Row[] =>
  labels.map((label, i) => [700 - 14 * i, [label, x], [`item ${'word '.repeat(i + 1)}end`, x + 30]])

it('bullets with their texts are list items, not a table of two columns', () => {
  const blocks = blocksOf(list(['•', '•', '•', '•']))
  expect(blocks).toHaveLength(4)
  expect(blocks[0]).toEqual({ list: 'bullet 0', text: 'item word end' })
})

it('the letter o is a bullet in a list only', () => {
  expect(blocksOf(list(['o', 'o', 'o']))).toMatchObject(Array(3).fill({ list: 'bullet 0' }))
})

it('labels that are no Word list yet stay one paragraph each', () => {
  expect(blocksOf(list(['(i)', '(ii)', '(iii)', '(iv)']))).toMatchObject([
    { text: '(i) item word end' },
    { text: '(ii) item word word end' },
    { text: '(iii) item word word word end' },
    { text: '(iv) item word word word word end' },
  ])
})

const ordinals: Row[] = ['One.', 'Two.', 'Six.'].map((label, i) => [
  686 - 14 * i,
  [label, 90],
  ['Numbered example', 130],
])

it('a label of any kind makes a list when the next line has one with its text close by', () => {
  const texts = blocksOf([[700, ['Seventh. Numbered example', 90]], ...ordinals])
  expect(texts).toMatchObject([
    { text: 'Seventh. Numbered example' },
    { text: 'One. Numbered example' },
    { text: 'Two. Numbered example' },
    { text: 'Six. Numbered example' },
  ])
  expect(blocksOf(ordinals)).toEqual(['table'])
})

it('numbers, values and rows of more than two pieces stay a table', () => {
  const table = (rows: [string, ...string[]][]) =>
    blocksOf(
      rows.map((cells, i) => [
        700 - 14 * i,
        ...cells.map((c, n): [string, number] => [c, 90 + 80 * n]),
      ]),
    )
  expect(
    table([
      ['10', 'Ontario'],
      ['11', 'Quebec'],
      ['12', 'Yukon'],
    ]),
  ).toEqual(['table'])
  expect(
    table([
      ['1.5', 'Bolt'],
      ['2.5', 'Hinge'],
      ['3.5', 'Screw'],
    ]),
  ).toEqual(['table'])
  expect(
    table([
      ['1.', '20'],
      ['2.', '35'],
      ['3.', '18'],
    ]),
  ).toEqual(['table'])
  expect(
    table([
      ['1.', 'Ann', '4'],
      ['2.', 'Bob', '7'],
      ['3.', 'Eve', '2'],
    ]),
  ).toEqual(['table'])
})
