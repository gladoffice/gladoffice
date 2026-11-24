// SPDX-License-Identifier: Apache-2.0
import { dec } from '@gladoffice/gladformat'
import { describe, expect, it } from 'vitest'
import { checkGladsheet, gladsheetToXlsx, xlsxToGladsheet, type GladsheetFiles } from '../src/index'
import { facts } from './compare'
import { orders, xlsxOf, type OrdersOptions } from './book'
import { HAS_GIT, gitMerge } from './git'

const save = (o: OrdersOptions, previous?: GladsheetFiles, reviewed = false) =>
  xlsxToGladsheet(xlsxOf(orders(o)), { ...(previous ? { previous } : {}), reviewed })
const review = (f: GladsheetFiles) => checkGladsheet(f).filter((i) => i.severity === 'review')
const errors = (f: GladsheetFiles) => checkGladsheet(f).filter((i) => i.severity === 'error')
const marks = (f: GladsheetFiles) => [...f.keys()].filter((k) => k.startsWith('marks/'))

describe.skipIf(!HAS_GIT)('layout marks and the check (plain git)', () => {
  it('both branches moving rows of one sheet is a review issue', () => {
    const base = save({})
    const a = save({ insertAt: [5] }, base)
    const b = save({ insertAt: [20] }, base)
    expect(marks(a)).toHaveLength(1)
    expect(dec(a.get(marks(a)[0]!)!)).toMatch(/^move after start\nrows [a-km-z2-9]{6}\n$/)
    const m = gitMerge(base, a, b)
    expect(m.clean).toBe(true)
    expect(errors(m.files)).toEqual([])
    const r = review(m.files)
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({
      code: 'rows-moved',
      sheet: 'Orders',
      cells: ['Orders!7:7', 'Orders!23:23'],
    })
    expect(() => gladsheetToXlsx(m.files)).not.toThrow()
  })

  it('a formula written against an older row layout is a review issue', () => {
    const base = save({})
    const a = save({ insertAt: [10] }, base)
    const b = save({ summary: { B5: '=SUM(Orders!D3:D32)' } }, base)
    expect(marks(b)).toHaveLength(1)
    expect(dec(b.get(marks(b)[0]!)!)).toMatch(
      /^refs after start\ncell [a-km-z2-9]{6} [a-km-z2-9]{6} B\n$/,
    )
    const m = gitMerge(base, a, b)
    expect(m.clean).toBe(true)
    const r = review(m.files)
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ code: 'stale-refs', sheet: 'Orders', cells: ['Summary!B5'] })
  })

  it('a merge of value edits and a row insert raises no review issue', () => {
    const base = save({})
    const a = save({ insertAt: [5] }, base)
    const b = save({ quantities: { 3: 33, 20: 200 } }, base)
    expect(marks(b)).toEqual([])
    const m = gitMerge(base, a, b)
    expect(m.clean).toBe(true)
    expect(checkGladsheet(m.files)).toEqual([])
    // and the merge is the workbook both edits give
    expect(facts(gladsheetToXlsx(m.files)).sheets).toEqual(
      facts(xlsxOf(orders({ insertAt: [5], quantities: { 3: 33, 20: 200 } }))).sheets,
    )
  })

  it('reviewed collapses the marks', () => {
    const base = save({})
    const m = gitMerge(base, save({ insertAt: [5] }, base), save({ insertAt: [20] }, base))
    expect(review(m.files)).toHaveLength(1)
    // a save that is not told reviewed keeps the finding
    const kept = xlsxToGladsheet(gladsheetToXlsx(m.files), { previous: m.files })
    expect(review(kept)).toHaveLength(1)
    const done = xlsxToGladsheet(gladsheetToXlsx(m.files), { previous: m.files, reviewed: true })
    expect(review(done)).toEqual([])
    expect(marks(done)).toHaveLength(1)
    expect(dec(done.get(marks(done)[0]!)!)).toBe('move after start\n')
  })
})
