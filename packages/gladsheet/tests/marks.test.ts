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
/** the text of a sheet's marks of one kind (`move` or `refs`) */
const markTexts = (f: GladsheetFiles, kind: 'move' | 'refs') =>
  marks(f)
    .map((k) => dec(f.get(k)!))
    .filter((t) => t.startsWith(kind))

describe.skipIf(!HAS_GIT)('layout marks and the check (plain git)', () => {
  it('both branches moving rows of one sheet is a review issue', () => {
    const base = save({})
    const a = save({ insertAt: [5] }, base)
    const b = save({ insertAt: [20] }, base)
    expect(markTexts(a, 'move')).toHaveLength(1)
    expect(markTexts(a, 'move')[0]).toMatch(/^move after start\nrows [a-km-z2-9]{6}\n$/)
    const m = gitMerge(base, a, b)
    expect(m.clean).toBe(true)
    expect(errors(m.files)).toEqual([])
    const r = review(m.files).filter((i) => i.code === 'rows-moved')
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
    expect(markTexts(b, 'refs')[0]).toMatch(
      /^refs after start\ncell [a-km-z2-9]{6} [a-km-z2-9]{6} B\n$/,
    )
    const m = gitMerge(base, a, b)
    expect(m.clean).toBe(true)
    const r = review(m.files)
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ code: 'stale-refs', sheet: 'Orders', cells: ['Summary!B5'] })
  })

  it('a save that moves rows and writes a reference into the sheet marks the cell too', () => {
    // the review's scenario: one branch inserts a row in Orders, the other inserts a row
    // lower down and writes =Orders!D9 on the Summary in the same save
    const base = save({})
    const c = save({ insertAt: [1] }, base)
    const d = save({ insertAt: [6], summary: { C2: '=Orders!D9' } }, base)
    expect(marks(d)).toHaveLength(2)
    const moveId = marks(d)
      .find((k) => dec(d.get(k)!).startsWith('move'))!
      .slice(-10, -4)
    const [refs] = markTexts(d, 'refs')
    // against the move mark the same save wrote, so one branch alone raises nothing
    expect(refs).toMatch(new RegExp(`^refs after ${moveId}\\n`))
    expect(refs).toMatch(/\ncell [a-km-z2-9]{6} [a-km-z2-9]{6} C\n/)
    expect(checkGladsheet(d)).toEqual([])
    const m = gitMerge(base, c, d)
    expect(m.clean).toBe(true)
    const stale = review(m.files).filter((i) => i.code === 'stale-refs')
    expect(stale.length).toBeGreaterThan(0)
    // the cell that may be off by a row is named, not only its sheet
    expect(stale.flatMap((i) => i.cells ?? [])).toContain('Summary!C2')
    expect(review(m.files).some((i) => i.code === 'rows-moved')).toBe(true)
  })

  it('a save that moves rows and rewrites a formula of the sheet itself marks that cell', () => {
    // the total at the bottom of Orders starts at a far row (D3): an insert above it rewrites it
    const base = save({})
    const a = save({ insertAt: [1] }, base)
    const [refs] = markTexts(a, 'refs')
    expect(refs).toMatch(/\ncell [a-km-z2-9]{6} [a-km-z2-9]{6} D\n/)
    expect(checkGladsheet(a)).toEqual([])
  })

  it('a defined name written against an older row layout is a review issue naming it', () => {
    const base = save({})
    const a = save({ insertAt: [10] }, base)
    const b = save({ names: [{ name: 'Items', ref: 'Orders!$D$3:$D$32' }] }, base)
    expect(markTexts(b, 'refs')).toHaveLength(1)
    expect(markTexts(b, 'refs')[0]).toMatch(/^refs after start\nname \S+ Items\n$/)
    expect(checkGladsheet(b)).toEqual([])
    const m = gitMerge(base, a, b)
    expect(m.clean).toBe(true)
    const stale = review(m.files).filter((i) => i.code === 'stale-refs')
    expect(stale).toHaveLength(1)
    expect(stale[0]).toMatchObject({ sheet: 'Orders' })
    expect(stale[0]!.cells).toContain('Items')
  })

  it('a merged range written against an older row layout is a review issue naming it', () => {
    const base = save({})
    const a = save({ insertAt: [10] }, base)
    const merged = orders({})
    merged.merges!.Orders!.push('A36:D36')
    const b = xlsxToGladsheet(xlsxOf(merged), { previous: base, reviewed: false })
    expect(markTexts(b, 'refs')).toHaveLength(1)
    expect(markTexts(b, 'refs')[0]).toMatch(/^refs after start\nline \S+ .*A36:D36/)
    const m = gitMerge(base, a, b)
    expect(m.clean).toBe(true)
    const stale = review(m.files).filter((i) => i.code === 'stale-refs')
    expect(stale).toHaveLength(1)
    expect(stale[0]).toMatchObject({ sheet: 'Orders' })
    expect(stale[0]!.cells!.join(' ')).toContain('A36:D36')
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
    const found = review(m.files)
    expect(found.some((i) => i.code === 'rows-moved')).toBe(true)
    // a save that is not told reviewed keeps the finding
    const kept = xlsxToGladsheet(gladsheetToXlsx(m.files), { previous: m.files })
    expect(review(kept)).toEqual(found)
    const done = xlsxToGladsheet(gladsheetToXlsx(m.files), { previous: m.files, reviewed: true })
    expect(review(done)).toEqual([])
    expect(marks(done)).toHaveLength(1)
    expect(dec(done.get(marks(done)[0]!)!)).toBe('move after start\n')
  })
})
