// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { cellKey } from '../src/renderer/formula-closure'
import { staleFormulaCells, type ChangedCells } from '../src/web/stale-formulas'

const at = (sheet: string, row: number, column: number) => ({
  sheet,
  startRow: row,
  endRow: row,
  startColumn: column,
  endColumn: column,
})

const keys = (result: Map<string, Set<number>>, sheet: string) =>
  [...(result.get(sheet) ?? [])].sort((a, b) => a - b)

describe('staleFormulaCells', () => {
  const sheets = [
    {
      name: 'Data',
      formulas: [
        // A20 is a dynamic array over A1; B20 reads it; C20 reads B20; D20 reads nothing changed
        { row: 19, column: 0, formula: 'SEQUENCE(A1)', arrayRef: 'A20:A21' },
        { row: 19, column: 1, formula: 'IFERROR(A20,42)' },
        { row: 19, column: 2, formula: 'B20*2' },
        { row: 19, column: 3, formula: 'SUM(E1:E5)' },
        // reads a spill cell of the array
        { row: 19, column: 5, formula: 'A21+1' },
      ],
    },
    { name: 'Summary', formulas: [{ row: 0, column: 0, formula: "SUM('Data'!C20)" }] },
  ]

  it('follows every formula that reads a changed cell, across sheets and spill ranges', () => {
    const result = staleFormulaCells(sheets, [at('Data', 0, 0)])
    expect(keys(result, 'Data')).toEqual([
      cellKey(19, 0),
      cellKey(19, 1),
      cellKey(19, 2),
      cellKey(19, 5),
    ])
    expect(keys(result, 'Summary')).toEqual([cellKey(0, 0)])
  })

  it('leaves formulas that read nothing changed', () => {
    expect(staleFormulaCells(sheets, [at('Data', 29, 2)]).size).toBe(0)
  })

  it('counts an edited formula cell itself as changed', () => {
    const result = staleFormulaCells(sheets, [at('Data', 19, 3)])
    expect(keys(result, 'Data')).toEqual([cellKey(19, 3)])
  })

  it('counts every formula as changed for a change it cannot trace', () => {
    expect(keys(staleFormulaCells(sheets, 'all'), 'Data')).toHaveLength(5)
  })

  it('counts a formula it cannot trace as reading every change', () => {
    const dynamic = [
      {
        name: 'Data',
        formulas: [
          { row: 0, column: 1, formula: 'INDIRECT("Z9")' },
          { row: 1, column: 1, formula: 'OFFSET(A1,1,1)' },
          { row: 2, column: 1, formula: 'Rate*2' },
          { row: 3, column: 1, formula: 'Missing!A1' },
          { row: 4, column: 1, formula: 'SUM(Sheet1:Sheet3!A1)' },
          { row: 5, column: 1, formula: 'A1' },
        ],
      },
    ]
    const changed: ChangedCells = [at('Data', 99, 9)]
    expect(keys(staleFormulaCells(dynamic, changed), 'Data')).toEqual([
      cellKey(0, 1),
      cellKey(1, 1),
      cellKey(2, 1),
      cellKey(3, 1),
      cellKey(4, 1),
    ])
  })

  it('reads whole columns and rows', () => {
    const wide = [
      {
        name: 'Data',
        formulas: [
          { row: 0, column: 5, formula: 'SUM(A:A)' },
          { row: 1, column: 5, formula: 'SUM(3:3)' },
          { row: 2, column: 5, formula: 'SUM(B:B)' },
        ],
      },
    ]
    expect(keys(staleFormulaCells(wide, [at('Data', 2, 0)]), 'Data')).toEqual([
      cellKey(0, 5),
      cellKey(1, 5),
    ])
  })
})
