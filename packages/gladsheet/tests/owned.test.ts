// SPDX-License-Identifier: Apache-2.0
// docs/spec/gladdoc.md, Ownership: the entries a .gladsheet's manifest makes its own, with the
// production codec.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { gladsheetListedEntries, xlsxToGladsheet, type GladsheetFiles } from '../src/index'
import { orders, xlsxOf } from './book'
import { SAMPLES } from './samples'

const bytes = (s: string) => new TextEncoder().encode(s)
const unowned = (files: GladsheetFiles) => {
  const own = gladsheetListedEntries(files)!
  return [...files.keys()].filter((name) => !own.has(name))
}

describe('gladsheetListedEntries', () => {
  it('owns every entry the encoder writes, its layout marks included', () => {
    expect(SAMPLES.length).toBeGreaterThan(20)
    const missed: string[] = []
    for (const f of SAMPLES) {
      let files: GladsheetFiles
      try {
        files = xlsxToGladsheet(new Uint8Array(readFileSync(f)))
      } catch {
        continue // a sample the codec refuses (encrypted, damaged) writes nothing
      }
      missed.push(...unowned(files).map((n) => `${f}: ${n}`))
    }
    // a save that moved rows writes marks/
    const base = xlsxToGladsheet(xlsxOf(orders({})))
    const moved = xlsxToGladsheet(xlsxOf(orders({ insertAt: [1] })), { previous: base })
    expect([...moved.keys()].some((n) => n.startsWith('marks/'))).toBe(true)
    missed.push(...unowned(moved))
    expect(missed).toEqual([])
  })

  it('owns no cache of a sheet that is not there and no other manifest', () => {
    const files = new Map(xlsxToGladsheet(xlsxOf(orders({}))))
    files.set('cache/aaaaaa.tsv', bytes('A1\tn\t1\n'))
    files.set('document.json', bytes('{}\n'))
    const own = gladsheetListedEntries(files)!
    expect(own.has('workbook.json')).toBe(true)
    expect(own.has('cache/aaaaaa.tsv')).toBe(false)
    expect(own.has('document.json')).toBe(false)
    expect(own.has('notes.txt')).toBe(false)
  })

  it('a workbook.json its reader refuses owns nothing', () => {
    const files = new Map(xlsxToGladsheet(xlsxOf(orders({}))))
    expect(gladsheetListedEntries(new Map(files).set('workbook.json', bytes('{}')))).toBe(null)
    expect(
      gladsheetListedEntries(
        new Map([
          ['mimetype', bytes('application/vnd.gladoffice.spreadsheet+zip')],
          ['workbook.json', bytes('{}')],
          ['media/original.png', bytes('x')],
        ]),
      ),
    ).toBe(null)
  })
})
