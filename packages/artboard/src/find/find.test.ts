// SPDX-License-Identifier: Apache-2.0
// Find and Replace (docs/spec/editors.md, Find and Replace).
import { describe, expect, it, vi } from 'vitest'
import { createDocument, createPage, createText } from '../utils/factory'
import { createTable, editCellText } from '../utils/table'
import { setPlainText, styleRange } from '../text/runs'
import type { TableElement, TextElement } from '../types'
import { findMatches, nextAfterReplace, replaceAll, replaceMatch } from './find'

function doc() {
  const d = createDocument({ width: 1920, height: 1080 })
  d.pages.push(createPage())
  const a = createText({ id: 'a', text: 'Sales grew. sales\nWholesales' })
  styleRange(a, 0, 5, { fontWeight: 700 })
  d.pages[0]!.elements.push(a)
  const table = createTable({ rows: 1, cols: 2 }) as TableElement
  table.id = 't'
  editCellText(table, 0, 1, (el) => setPlainText(el, 'sales'))
  d.pages[1]!.elements.push(table)
  return d
}

describe('find and replace', () => {
  it('whole words keep Arabic vowel marks with their letters', () => {
    const d = doc()
    const el = createText({ id: 'x', text: 'من قِبل بل بلِ' })
    d.pages[0]!.elements = [el]
    replaceAll(d, 'بل', 'لكن', { wholeWords: true })
    expect(el.text).toBe('من قِبل لكن بلِ')
  })

  it('whole words find Chinese and Japanese, which write no spaces between words', () => {
    const d = doc()
    d.pages[0]!.elements = [createText({ id: 'x', text: '使用中文版。Word文档 Words' })]
    expect(findMatches(d, '中文', { wholeWords: true })).toHaveLength(1)
    expect(findMatches(d, 'Word', { wholeWords: true })).toHaveLength(1)
  })

  it('finds in text boxes and table cells, with match case and whole words', () => {
    const d = doc()
    expect(findMatches(d, 'sales').map((m) => [m.page, m.id, m.start])).toEqual([
      [0, 'a', 0],
      [0, 'a', 12],
      [0, 'a', 23],
      [1, 't:0:1', 0],
    ])
    expect(findMatches(d, 'sales', { matchCase: true })).toHaveLength(3)
    expect(findMatches(d, 'sales', { wholeWords: true })).toHaveLength(3)
    expect(findMatches(d, '')).toEqual([])
    expect(findMatches(d, 'grew.')).toHaveLength(1)
  })

  it('replaces one match keeping its run style, or all of them', () => {
    const d = doc()
    const [first] = findMatches(d, 'sales')
    expect(replaceMatch(d, first!, 'sales', 'Revenue')).toBe(true)
    const a = d.pages[0]!.elements[0] as TextElement
    expect(a.text).toBe('Revenue grew. sales\nWholesales')
    // the bold run is still bold
    expect(a.paragraphs![0]!.runs[0]).toMatchObject({ text: 'Revenue', fontWeight: 700 })
    expect(replaceAll(d, 'sales', 'deals', { wholeWords: true })).toBe(2)
    expect(a.text).toBe('Revenue grew. deals\nWholesales')
  })

  it('an accent stored as its own character is found, and exactly it is replaced', () => {
    const d = createDocument({ width: 800, height: 600 })
    const el = createText({ id: 'x', text: 'cafe\u0301, caf\u00e9, cafe\u0301ine, cafe' })
    d.pages[0]!.elements = [el]
    const matches = findMatches(d, 'caf\u00e9')
    expect(matches.map((m) => [m.start, m.end])).toEqual([
      [0, 5],
      [7, 11],
      [13, 18],
    ])
    expect(findMatches(d, 'cafe\u0301', { wholeWords: true })).toHaveLength(2)
    // the letter alone is not the accented letter
    expect(findMatches(d, 'cafe')).toHaveLength(1)
    expect(replaceMatch(d, matches[2]!, 'caf\u00e9', 'th\u00e9')).toBe(true)
    expect(el.text).toBe('cafe\u0301, caf\u00e9, th\u00e9ine, cafe')
    expect(replaceAll(d, 'caf\u00e9', 'tea')).toBe(2)
    expect(el.text).toBe('tea, tea, th\u00e9ine, cafe')
  })

  it('a match across runs keeps the style of every other run in the box', () => {
    const d = createDocument({ width: 800, height: 600 })
    const el = createText({ id: 'x', text: 'Hello world' })
    el.paragraphs = [
      {
        runs: [
          { text: 'Hel', fontWeight: 700 },
          { text: 'lo ' },
          { text: 'world', color: '#ff0000' },
        ],
      },
    ]
    d.pages[0]!.elements = [el]
    const [m] = findMatches(d, 'Hello')
    expect(replaceMatch(d, m!, 'Hello', 'Bye')).toBe(true)
    expect(el.text).toBe('Bye world')
    // the replacement takes the style of the run it starts in; "world" stays red
    expect(el.paragraphs?.[0]?.runs).toEqual([
      { text: 'Bye', fontWeight: 700 },
      { text: ' ' },
      { text: 'world', color: '#ff0000' },
    ])
  })

  it("a match that starts a run takes that run's style", () => {
    const d = createDocument({ width: 800, height: 600 })
    const el = createText({ id: 'x', text: 'Hello world' })
    el.paragraphs = [{ runs: [{ text: 'Hello ' }, { text: 'world', color: '#ff0000' }] }]
    d.pages[0]!.elements = [el]
    const [m] = findMatches(d, 'world')
    expect(replaceMatch(d, m!, 'world', 'earth')).toBe(true)
    expect(el.paragraphs?.[0]?.runs).toEqual([
      { text: 'Hello ' },
      { text: 'earth', color: '#ff0000' },
    ])
  })

  it('replace all across a run boundary keeps the styling', () => {
    const d = createDocument({ width: 800, height: 600 })
    const el = createText({ id: 'x', text: 'cats and cat' })
    el.paragraphs = [
      {
        runs: [{ text: 'cat', fontWeight: 700 }, { text: 's and ' }, { text: 'cat', italic: true }],
      },
    ]
    d.pages[0]!.elements = [el]
    expect(replaceAll(d, 'cat', 'dog', { wholeWords: true })).toBe(1)
    expect(el.text).toBe('cats and dog')
    expect(el.paragraphs?.[0]?.runs).toEqual([
      { text: 'cat', fontWeight: 700 },
      { text: 's and ' },
      { text: 'dog', italic: true },
    ])
  })

  it('after Replace the next match shown is after the replacement', () => {
    const d = createDocument({ width: 800, height: 600 })
    d.pages[0]!.elements = [
      createText({ id: 'x', text: 'cat cat' }),
      createText({ id: 'y', text: 'cat' }),
    ]
    // "cat" becomes "Cat", which still matches: the second "cat" comes next
    let before = findMatches(d, 'cat')
    replaceMatch(d, before[0]!, 'cat', 'Cat')
    let after = findMatches(d, 'cat')
    expect(after[nextAfterReplace(before, 0, after, 'Cat'.length)]).toMatchObject({
      id: 'x',
      start: 4,
    })
    // "cat" becomes "cats": the next match is the one in the next box
    before = findMatches(d, 'cat')
    replaceMatch(d, before[1]!, 'cat', 'cats')
    after = findMatches(d, 'cat')
    expect(after[nextAfterReplace(before, 1, after, 'cats'.length)]).toMatchObject({
      id: 'y',
      start: 0,
    })
    // after the last match it wraps to the first
    before = findMatches(d, 'cat')
    replaceMatch(d, before[2]!, 'cat', 'cat')
    after = findMatches(d, 'cat')
    expect(nextAfterReplace(before, 2, after, 3)).toBe(0)
    expect(nextAfterReplace(before, 0, [], 3)).toBe(-1)
  })
})

it('Replace All visits text boxes and table cells once', () => {
  const d = doc()
  const table = d.pages[1]!.elements[0] as TableElement
  const boxes = Array.from({ length: 24 }, (_, i) => createText({ id: 'label' + i, text: 'Sales' }))
  d.pages[0]!.elements = boxes
  let reads = 0
  for (const box of boxes) {
    const id = box.id
    Object.defineProperty(box, 'id', {
      get() {
        reads++
        return id
      },
    })
  }
  const walks = vi.spyOn(table.rows, 'forEach')
  expect(replaceAll(d, 'sales', 'Orders')).toBe(25)
  expect(boxes.every((box) => box.text === 'Orders')).toBe(true)
  expect(table.rows[0]!.cells[1]!.text).toBe('Orders')
  expect(reads).toBeLessThanOrEqual(boxes.length)
  expect(walks.mock.calls.length).toBeLessThanOrEqual(1)
})
