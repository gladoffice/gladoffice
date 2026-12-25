// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'

import { collectArrayFollowers, formulaCellKeepsCache } from '../src/renderer/univer-sync'
import { holdFormulas } from '../src/renderer/univer-sync/lazy-window'

type Cells = Parameters<typeof collectArrayFollowers>[1]

/** As the app gives them on: through the gate. */
const gated = (cells: Cells) =>
  holdFormulas({ file: { sheets: [] } } as never, 'Sheet1', [...cells])

describe('collectArrayFollowers', () => {
  it('marks every covered cell except the master', () => {
    const followers = new Map<string, boolean>()
    const cells: Cells = [
      { row: 0, column: 0, value: null, formula: '=TRANSPOSE(B1:C1)', arrayRef: 'A1:A2' },
      { row: 1, column: 0, value: 8 },
    ]
    collectArrayFollowers(followers, cells, [])
    expect([...followers]).toEqual([['1:0', false]])
  })

  it('also spills a master the last writer could not evaluate, and keeps an error of Excel', () => {
    for (const [value, isHeld] of [
      ['#NAME?', false],
      ['#N/A', true],
    ] as const) {
      const followers = new Map<string, boolean>()
      const master = { row: 0, column: 0, value, formula: '=TRANSPOSE(B1:C1)', arrayRef: 'A1:A2' }
      collectArrayFollowers(followers, gated([master]), [])
      expect([...followers]).toEqual([['1:0', isHeld]])
    }
  })

  it('keeps the followers of a master that keeps its cached spill', () => {
    const followers = new Map<string, boolean>()
    collectArrayFollowers(
      followers,
      gated([
        {
          row: 1,
          column: 6,
          value: 'AQUASERA IKE',
          formula: '=SORT(UNIQUE(B6:B315))',
          arrayRef: 'G2:G22',
        },
        { row: 2, column: 6, value: 'ECO' },
      ]),
      [],
    )
    expect(followers.size).toBe(20)
    expect([...followers.values()].every((isHeld) => isHeld)).toBe(true)
  })

  it('keeps the followers of a master the engine will not evaluate', () => {
    const followers = new Map<string, boolean>()
    collectArrayFollowers(
      followers,
      gated([
        {
          row: 1,
          column: 0,
          value: 46237,
          formula: '=IFERROR(__xludf.DUMMYFUNCTION("VSTACK(A6:K113)"),46237)',
          arrayRef: 'A2:L433',
        },
        { row: 2, column: 0, value: 'kept' },
      ]),
      [],
    )
    expect(followers.get('2:0')).toBe(true)
  })

  it('leaves single-cell array formulas alone', () => {
    const followers = new Map<string, boolean>()
    collectArrayFollowers(
      followers,
      [{ row: 0, column: 2, value: 7, formula: '=B1&""', arrayRef: 'C1' }],
      [],
    )
    expect(followers.size).toBe(0)
  })

  it('ignores unparsable and oversized refs', () => {
    const followers = new Map<string, boolean>()
    collectArrayFollowers(
      followers,
      [
        { row: 0, column: 0, value: null, formula: '=X', arrayRef: 'A:A' },
        { row: 0, column: 1, value: null, formula: '=X', arrayRef: 'B1:B1000000' },
      ],
      [],
    )
    expect(followers.size).toBe(0)
  })

  it('maps follower coordinates through structural ops', () => {
    const followers = new Map<string, boolean>()
    collectArrayFollowers(
      followers,
      [{ row: 3, column: 0, value: null, formula: '=TRANSPOSE(B1:C1)', arrayRef: 'A2:A3' }],
      [{ kind: 'insert-rows', index: 0, count: 2 }],
    )
    expect([...followers]).toEqual([['4:0', false]])
  })

  it('adds no followers when the array extent was fully deleted', () => {
    const followers = new Map<string, boolean>()
    // op stack: file rows 6-7 are both removed, but
    // box-envelope tracking reported screen row 8 (unrelated content) as a
    // survivor and blanked it.
    collectArrayFollowers(
      followers,
      [{ row: 5, column: 0, value: null, formula: '=X', arrayRef: 'A7:A8' }],
      [
        { kind: 'move-rows', index: 11, count: 1, before: 7 },
        { kind: 'remove-rows', index: 8, count: 1 },
        { kind: 'move-rows', index: 10, count: 2, before: 2 },
        { kind: 'remove-rows', index: 8, count: 1 },
      ],
    )
    expect(followers.size).toBe(0)
  })

  it('keeps unrelated rows a move shuffled between the survivors out', () => {
    const followers = new Map<string, boolean>()
    // The move splits the extent: file rows 0-1 land on screen rows 0 and 4,
    // with unrelated file rows 2-4 sitting on screen 1-3 in between. The
    // envelope would blank all of 1-4; only screen row 4 is a real follower.
    collectArrayFollowers(
      followers,
      [{ row: 0, column: 0, value: null, formula: '=TRANSPOSE(B1:C1)', arrayRef: 'A1:A2' }],
      [{ kind: 'move-rows', index: 2, count: 3, before: 1 }],
    )
    expect([...followers]).toEqual([['4:0', false]])
  })
})

describe('formulaCellKeepsCache', () => {
  const aggregate =
    "=IFERROR(INDEX('WK1'!$A:$R,AGGREGATE(15,6,ROW('WK1'!$B$2:$B$40)/('WK1'!$B$2:$B$40=$A$3),ROWS(B$5:B5)),MATCH(B$4,'WK1'!$1:$1,0)),\"\")"

  it('keeps the cache of array masters, multi-cell or single-cell', () => {
    expect(
      formulaCellKeepsCache({ formula: '=SORT(UNIQUE(B6:B315))', arrayRef: 'G2:G22', value: 'A' }),
    ).toBe(true)
    expect(formulaCellKeepsCache({ formula: aggregate, arrayRef: 'B5', value: 700 })).toBe(true)
    // An empty-string cache is Excel's result too (the IFERROR fallback).
    expect(formulaCellKeepsCache({ formula: aggregate, arrayRef: 'B7', value: '' })).toBe(true)
  })

  it('lets the engine evaluate an array master without a usable cache', () => {
    expect(formulaCellKeepsCache({ formula: aggregate, arrayRef: 'B5', value: null })).toBe(false)
    expect(formulaCellKeepsCache({ formula: aggregate, arrayRef: 'B5', value: '#NAME?' })).toBe(
      false,
    )
  })

  it('leaves ordinary formulas to the function-level verdict', () => {
    expect(formulaCellKeepsCache({ formula: '=SUM(A1:A5)', value: 7 })).toBe(false)
    expect(
      formulaCellKeepsCache({ formula: '=IFERROR(__xludf.DUMMYFUNCTION("X"),1)', value: 1 }),
    ).toBe(true)
    expect(formulaCellKeepsCache({ value: 7 })).toBe(false)
  })
})
