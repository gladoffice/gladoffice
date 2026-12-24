// SPDX-License-Identifier: Apache-2.0
import { dec } from '@gladoffice/gladformat'
import { describe, expect, it } from 'vitest'
import { lcs } from '@gladoffice/platform/lcs'
import { xlsxToGladsheet, type GladsheetFiles } from '../src/index'
import { orders, xlsxOf } from './book'

const ORDERS = 'sheets/' // the Orders sheet is the one with "Order book"
const sheetOf = (f: GladsheetFiles) =>
  [...f].find(([k, v]) => k.startsWith(ORDERS) && dec(v).includes('Order book'))!
const rowIds = (text: string) =>
  text
    .split('\n')
    .filter((l) => l.startsWith('row '))
    .map((l) => l.slice(4, 10))

/** the lines removed from and added to `a` to make `b` */
function lineDiff(a: string, b: string): { removed: string[]; added: string[] } {
  const x = a.split('\n')
  const y = b.split('\n')
  const m = lcs(x, y)
  const keptX = new Set(m.map(([i]) => i))
  const keptY = new Set(m.map(([, j]) => j))
  return { removed: x.filter((_, i) => !keptX.has(i)), added: y.filter((_, j) => !keptY.has(j)) }
}

/** every entry that differs between two file sets */
const changed = (a: GladsheetFiles, b: GladsheetFiles) =>
  [...new Set([...a.keys(), ...b.keys()])].filter(
    (k) => !a.has(k) || !b.has(k) || dec(a.get(k)!) !== dec(b.get(k)!),
  )

describe('edits', () => {
  it('a one-cell edit changes one line and no ids', () => {
    const base = xlsxToGladsheet(xlsxOf(orders()))
    const next = xlsxToGladsheet(xlsxOf(orders({ quantities: { 12: 99 } })), { previous: base })
    const [path, before] = sheetOf(base)
    expect(changed(base, next)).toEqual([path])
    const after = dec(next.get(path)!)
    const d = lineDiff(dec(before), after)
    expect(d.removed).toEqual(['  B 12'])
    expect(d.added).toEqual(['  B 99'])
    expect(rowIds(after)).toEqual(rowIds(dec(before)))
  })

  it('an inserted row is one added row block and changes no formula line', () => {
    const base = xlsxToGladsheet(xlsxOf(orders()))
    // a row inserted inside the summed range: Excel moves every row below and rewrites the
    // references to them (the total's range, the summary's reference)
    const next = xlsxToGladsheet(xlsxOf(orders({ insertAt: [10] })), { previous: base })
    const [path, before] = sheetOf(base)
    const d = lineDiff(dec(before), dec(next.get(path)!))
    expect(d.removed).toEqual([])
    expect(d.added).toHaveLength(1)
    expect(d.added[0]).toMatch(/^row [a-km-z2-9]{6}$/)
    expect(dec(next.get(path)!)).toContain('  D ~')
    // the Summary formula points at the total by row number: it changes, and nothing else does
    expect(changed(base, next).filter((k) => k.startsWith('sheets/') && k !== path)).toHaveLength(1)
  })

  it('row ids survive a save against the previous files', () => {
    const base = xlsxToGladsheet(xlsxOf(orders()))
    const next = xlsxToGladsheet(
      xlsxOf(orders({ insertAt: [5, 20], quantities: { 7: 70, 25: 250 } })),
      {
        previous: base,
      },
    )
    const [path, before] = sheetOf(base)
    const old = rowIds(dec(before))
    const now = rowIds(dec(next.get(path)!))
    expect(now.length).toBe(old.length + 2)
    // every old row is still there, in order, and the two new ones are new
    expect(now.filter((id) => old.includes(id))).toEqual(old)
    expect(now.filter((id) => !old.includes(id))).toHaveLength(2)
    // the sheets keep their ids
    expect([...next.keys()].filter((k) => k.startsWith('sheets/')).sort()).toEqual(
      [...base.keys()].filter((k) => k.startsWith('sheets/')).sort(),
    )
  })
})
