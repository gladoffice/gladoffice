// SPDX-License-Identifier: Apache-2.0
import { dec, enc } from '@gladoffice/gladformat'
import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { encodeFormula, fromRelative, shiftFormula } from '../src/formula'
import {
  GLADSHEET_MINOR,
  GladsheetError,
  checkGladsheet,
  gladsheetToXlsx,
  unpackGladsheet,
  xlsxToGladsheet,
  type GladsheetFiles,
} from '../src/index'
import { orders, xlsxOf } from './book'

const book = () => xlsxToGladsheet(xlsxOf(orders({ rows: 6 })))
const ordersPath = (f: GladsheetFiles) =>
  [...f].find(([k, v]) => k.startsWith('sheets/') && dec(v).includes('Order book'))![0]
const edit = (f: GladsheetFiles, path: string, change: (s: string) => string) => {
  const g = new Map(f)
  g.set(path, enc(change(dec(f.get(path)!))))
  return g
}
function refusal(f: GladsheetFiles): GladsheetError {
  try {
    gladsheetToXlsx(f)
  } catch (e) {
    expect(e).toBeInstanceOf(GladsheetError)
    return e as GladsheetError
  }
  throw new Error('not refused')
}

describe('the strict reader', () => {
  it('an unknown field in workbook.json is refused with its path', () => {
    const f = edit(book(), 'workbook.json', (s) =>
      s.replace('"schema": 1,', '"schema": 1,\n  "colour": "red",'),
    )
    const e = refusal(f)
    expect(e).toMatchObject({ code: 'field', path: 'workbook.json' })
    expect(e.message).toBe('workbook.json: unknown field "colour"')
    expect(checkGladsheet(f)).toMatchObject([
      { code: 'field', severity: 'error', path: 'workbook.json' },
    ])
  })

  it('a newer schema is refused', () => {
    // the one newer-file error of every format, which the shell words (docs/format/README.md)
    const newer = edit(book(), 'workbook.json', (s) => s.replace('"schema": 1', '"schema": 2'))
    const error = { code: 'newer_format', format: 'gladsheet', fileSchema: 2, appSchema: 1 }
    expect(() => gladsheetToXlsx(newer)).toThrow(expect.objectContaining(error))
    expect(() => checkGladsheet(newer)).toThrow(
      'This workbook was made with a newer GladOffice (file schema 2; this version reads 1). Update GladOffice to open it.',
    )
  })

  it('an entry that is not part of the workbook is warned about: a folder save keeps it, a ZIP save leaves it out', () => {
    const noted = new Map(book()).set('notes.txt', enc('to do'))
    noted.set('sheets/draft.gst', enc('#sheet name=Draft\n'))
    expect(checkGladsheet(noted)).toEqual([
      expect.objectContaining({ code: 'unknown-entry', path: 'notes.txt', severity: 'warning' }),
      expect.objectContaining({ code: 'unknown-entry', path: 'sheets/draft.gst' }),
    ])
    const saved = xlsxToGladsheet(gladsheetToXlsx(noted), { previous: noted })
    expect(saved.has('notes.txt') || saved.has('sheets/draft.gst')).toBe(false)
  })

  it("a minor newer than the reader's opens with unknown fields ignored, with a warning", () => {
    expect(GLADSHEET_MINOR).toBe(0)
    expect(JSON.parse(dec(book().get('workbook.json')!)).minor).toBe(0)
    expect(checkGladsheet(book())).toEqual([])
    const newer = edit(book(), 'workbook.json', (s) =>
      s.replace('"minor": 0,', '"minor": 1,\n  "colour": "red",'),
    )
    expect(checkGladsheet(newer)).toEqual([
      expect.objectContaining({
        code: 'newer-minor',
        severity: 'warning',
        path: 'workbook.json',
        message: expect.stringContaining('made by a newer GladOffice'),
      }),
    ])
    // it decodes to the workbook the fields it knows say; a copy is written at minor 0
    expect(gladsheetToXlsx(newer)).toEqual(gladsheetToXlsx(book()))
    const copy = xlsxToGladsheet(gladsheetToXlsx(newer), { previous: newer })
    expect(JSON.parse(dec(copy.get('workbook.json')!))).toMatchObject({ schema: 1, minor: 0 })
    expect(dec(copy.get('workbook.json')!)).not.toContain('colour')
    expect(checkGladsheet(copy)).toEqual([])
  })

  it("an unknown field at the reader's own minor stays an error; a bad minor is a field error", () => {
    const noMinor = edit(book(), 'workbook.json', (s) => s.replace('  "minor": 0,\n', ''))
    expect(checkGladsheet(noMinor)).toEqual([])
    const bad = edit(noMinor, 'workbook.json', (s) =>
      s.replace('"schema": 1,', '"schema": 1,\n  "colour": "red",'),
    )
    expect(refusal(bad).message).toBe('workbook.json: unknown field "colour"')
    const odd = edit(book(), 'workbook.json', (s) => s.replace('"minor": 0', '"minor": "one"'))
    expect(refusal(odd)).toMatchObject({ code: 'field', path: 'workbook.json' })
    expect(refusal(odd).message).toContain('minor')
  })

  it('a file whose text entries have CRLF line ends reads as the same workbook', () => {
    const f = book()
    const crlf = new Map(
      [...f].map(([k, v]) => [
        k,
        /\.(gst|json|xml|txt|rels)$|^mimetype$/.test(k) || k.startsWith('parts/')
          ? enc(dec(v).replace(/\n/g, '\r\n'))
          : v,
      ]),
    )
    expect(checkGladsheet(crlf)).toEqual([])
    expect(gladsheetToXlsx(crlf)).toEqual(gladsheetToXlsx(f))
    // a save over them carries the ids and writes LF again
    const again = xlsxToGladsheet(gladsheetToXlsx(crlf), { previous: crlf })
    const texts = (g: GladsheetFiles) => Object.fromEntries([...g].map(([k, v]) => [k, dec(v)]))
    expect(texts(again)).toEqual(texts(f))
    // a conflict marker is found whatever the line ends
    const p = ordersPath(f)
    const marked = new Map(crlf)
    marked.set(p, enc(dec(crlf.get(p)!).replace('\r\n', '\r\n=======\r\n')))
    expect(checkGladsheet(marked).map((i) => i.code)).toContain('conflict')
  })

  it('a file with conflict markers is refused with the file and line', () => {
    const f0 = book()
    const p = ordersPath(f0)
    const f = edit(f0, p, (s) => {
      const l = s.split('\n')
      l.splice(9, 1, '<<<<<<< HEAD', l[9]!, '=======', l[9]!.replace(/\d+$/, '7'), '>>>>>>> theirs')
      return l.join('\n')
    })
    expect(refusal(f)).toMatchObject({ code: 'conflict', path: p, line: 10 })
    expect(checkGladsheet(f).map((i) => [i.code, i.path, i.line])).toEqual([
      ['conflict', p, 10],
      ['conflict', p, 12],
      ['conflict', p, 14],
    ])
  })

  it('a style name without a file is an error', () => {
    const f = book()
    const p = ordersPath(f)
    const text = dec(f.get(p)!)
    const style = /~([0-9a-f]{6})/.exec(text)![1]!
    f.delete(`styles/${style}.txt`)
    const line = text.split('\n').findIndex((l) => l.includes('~' + style)) + 1
    expect(refusal(f)).toMatchObject({ code: 'missing', path: p, line })
    expect(checkGladsheet(f)).toMatchObject([{ code: 'missing', severity: 'error', path: p, line }])
  })

  it('a duplicate row id is repaired on read with a warning', () => {
    const f0 = book()
    const p = ordersPath(f0)
    const ids = dec(f0.get(p)!).match(/^row [a-km-z2-9]{6}/gm)!
    const f = edit(f0, p, (s) => s.replace(ids[3]!, ids[2]!))
    expect(checkGladsheet(f)).toMatchObject([
      { code: 'duplicate-id', severity: 'warning', path: p },
    ])
    expect(() => gladsheetToXlsx(f)).not.toThrow()
  })

  it('a ZIP that is not a .gladsheet is refused', () => {
    expect(() => unpackGladsheet(zipSync({ 'workbook.json': strToU8('{}') }))).toThrowError(
      GladsheetError,
    )
    expect(() => xlsxToGladsheet(strToU8('not a zip'))).toThrowError(/ZIP/)
  })
})

describe('formulas', () => {
  it('near-relative formulas decode to the original text', () => {
    const cases: [string, number, string][] = [
      ['E5*F5', 5, 'E@*F@'],
      ['SUM(G4:G603)', 615, 'SUM(G4:G603)'],
      ['SUM(G4:G603)', 600, 'SUM(G4:G@+3)'],
      ['E4+E$4+$E3', 5, 'E@-1+E$4+$E@-2'],
      ['Orders!E5+E5', 5, 'Orders!E5+E@'],
      ["'My sheet'!A1:B3+A1", 2, "'My sheet'!A1:B3+A@-1"],
      ['SUM(4:6)', 5, 'SUM(@-1:@+1)'],
      ['SUM(A:A)+"E5"', 5, 'SUM(A:A)+"E5"'],
      ['Table1[@Amount]*2+LOG10(A5)', 5, 'Table1[@Amount]*2+LOG10(A@)'],
      ['B13', 5, 'B@+8'],
      ['B14', 5, 'B14'],
    ]
    for (const [a1, row, stored] of cases) {
      expect(encodeFormula(a1, row), a1).toEqual({ text: stored, abs: false })
      expect(fromRelative(stored, row), a1).toBe(a1)
    }
    // a shared formula expands as a copy: relative references move, $ ones stay
    expect(shiftFormula('B3*$C$1+Sheet2!A3+SUM(A:A)', 2, 1)).toBe('C5*$C$1+Sheet2!B5+SUM(B:B)')
  })

  it('a shared formula keeps a 3-D range of sheets and a name that ends like a cell', () => {
    expect(shiftFormula('SUM(Q1:Q4!B2)', 1, 0)).toBe('SUM(Q1:Q4!B3)')
    expect(shiftFormula('B2*税率A1', 1, 0)).toBe('B3*税率A1')
    // a range whose second cell names its sheet again is no 3-D range
    expect(shiftFormula('SUM(Sheet1!A1:Sheet1!B5)', 1, 0)).toBe('SUM(Sheet1!A2:Sheet1!B6)')
    expect(encodeFormula('SUM(Q1:Q4!B5)+B5*税率A1', 5)).toEqual({
      text: 'SUM(Q1:Q4!B5)+B@*税率A1',
      abs: false,
    })
  })
})
