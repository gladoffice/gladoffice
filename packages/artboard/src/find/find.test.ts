// SPDX-License-Identifier: Apache-2.0
// Find and Replace (docs/spec/editors.md, Find and Replace).
import { describe, expect, it } from 'vitest'
import { createDocument, createPage, createText } from '../utils/factory'
import { createTable, editCellText } from '../utils/table'
import { setPlainText, styleRange } from '../text/runs'
import type { TableElement, TextElement } from '../types'
import { findMatches, replaceAll, replaceMatch } from './find'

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
})
