// SPDX-License-Identifier: Apache-2.0
// A cell that gets an GladOffice font from a mutation (paste, AI edits, the format painter,
// undo and redo) loads it (docs/spec/fonts.md, Sheets).
import type { ICellData, IStyleData, Nullable } from '@univerjs/core'
import { describe, expect, it } from 'vitest'
import { mutationFontUses } from '../src/renderer/mutation-fonts'

const styles: Record<string, IStyleData> = { pacificoBold: { ff: 'Pacifico', bl: 1 } }
const styleOf = (s: ICellData['s']): Nullable<IStyleData> => (typeof s === 'string' ? styles[s] : s)
const asIs = () => undefined

describe('fonts a mutation brings in', () => {
  it('reads the family and weight of an inline style', () => {
    const uses = mutationFontUses(
      {
        0: { 0: { v: 'Pasted', s: { ff: 'Lobster Two' } }, 1: { v: 2, s: { ff: 'Inter', bl: 1 } } },
      },
      asIs,
      styleOf,
    )
    expect(uses).toEqual([
      { family: 'Lobster Two', bold: false, text: 'Pasted' },
      { family: 'Inter', bold: true, text: '2' },
    ])
  })

  it('names the first family of a CSS list, without its quotes', () => {
    const uses = mutationFontUses(
      { 3: { 4: { v: 'Pasted', s: { ff: '"Lobster Two", cursive' } } } },
      asIs,
      styleOf,
    )
    expect(uses).toEqual([{ family: 'Lobster Two', bold: false, text: 'Pasted' }])
  })

  it('resolves a style id through the workbook styles', () => {
    expect(
      mutationFontUses({ 0: { 0: { v: 'Undone', s: 'pacificoBold' } } }, asIs, styleOf),
    ).toEqual([{ family: 'Pacifico', bold: true, text: 'Undone' }])
  })

  it('reads each rich text run, falling back to the cell style', () => {
    const cell: ICellData = {
      s: { ff: 'Inter' },
      p: {
        id: 'd',
        documentStyle: {},
        body: {
          dataStream: 'abcdef\r\n',
          textRuns: [
            { st: 0, ed: 3, ts: { ff: 'Lobster Two', bl: 1 } },
            { st: 3, ed: 6, ts: {} },
          ],
        },
      },
    }
    expect(mutationFontUses({ 0: { 0: cell } }, asIs, styleOf)).toEqual([
      { family: 'Lobster Two', bold: true, text: 'abc' },
      { family: 'Inter', bold: false, text: 'def' },
    ])
  })

  it('reads a style-only change with the text and weight the cell now has', () => {
    const now: ICellData = { v: '你好', s: { ff: 'Noto Sans SC', bl: 1 } }
    expect(
      mutationFontUses(
        { 5: { 1: { s: { ff: 'Noto Sans SC' } } } },
        (row, col) =>
          row === 5 && col === 1 ? { cell: now, style: now.s as IStyleData } : undefined,
        styleOf,
      ),
    ).toEqual([{ family: 'Noto Sans SC', bold: true, text: '你好' }])
  })

  it('a cell made bold in an GladOffice font loads its bold face', () => {
    // the family comes from the cell's resolved style, here the workbook default font
    const now = { cell: { v: 'Bold', s: 'boldOnly' }, style: { ff: 'Lobster Two', bl: 1 } }
    const rich: ICellData = {
      p: {
        id: 'd',
        documentStyle: {},
        body: { dataStream: 'ab\r\n', textRuns: [{ st: 0, ed: 2, ts: { bl: 1 } }] },
      },
    }
    expect(
      mutationFontUses(
        { 2: { 0: { s: { bl: 1 } }, 1: rich } },
        (_row, col) => (col === 0 ? now : { cell: rich, style: { ff: 'Inter' } }),
        styleOf,
      ),
    ).toEqual([
      { family: 'Lobster Two', bold: true, text: 'Bold' },
      { family: 'Inter', bold: true, text: 'ab' },
    ])
  })

  it('reads nothing from cells whose family and weight stay as they were', () => {
    const now = { cell: { v: 'typed' }, style: { ff: 'Lobster Two' } }
    expect(
      mutationFontUses(
        { 0: { 0: { v: 'typed' }, 1: null, 2: { v: 1, s: { cl: { rgb: '#f00' } } } } },
        () => now,
        styleOf,
      ),
    ).toEqual([])
  })

  it('reads nothing when no family applies', () => {
    expect(mutationFontUses({ 0: { 0: { v: 'x', s: { bl: 1 } } } }, asIs, styleOf)).toEqual([])
  })
})
