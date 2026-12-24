// SPDX-License-Identifier: Apache-2.0
// Every workbook the codec writes reopens, and what it keeps reads back the same (the codec
// review of 2026-12-15: separators in text, prefixed workbooks, the ZIP limits, merges).
import { dec } from '@gladoffice/gladformat'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  checkGladsheet,
  gladsheetToXlsx,
  packGladsheet,
  unpackGladsheet,
  xlsxToGladsheet,
  type GladsheetFiles,
} from '../src/index'
import { lcs } from '@gladoffice/platform/lcs'
import { encodeFormula, shiftFormula } from '../src/formula'
import { xlsxOf, type Value } from './book'
import { HAS_GIT, gitMerge } from './git'

const sheetTexts = (f: GladsheetFiles) =>
  [...f]
    .filter(([k]) => k.startsWith('sheets/'))
    .map(([, v]) => dec(v))
    .join('\n')
const errors = (f: GladsheetFiles) => checkGladsheet(f).filter((i) => i.severity === 'error')
const review = (f: GladsheetFiles) => checkGladsheet(f).filter((i) => i.severity === 'review')
const marksOf = (f: GladsheetFiles) =>
  [...f]
    .filter(([k]) => k.startsWith('marks/'))
    .map(([, v]) => dec(v))
    .join('')

/** the cells of the first sheet of an xlsx the codec wrote, as `A1=value` (strings resolved) */
function cellsOf(xlsx: Uint8Array): string[] {
  const z = unzipSync(xlsx)
  const sst = z['xl/sharedStrings.xml']
    ? [...strFromU8(z['xl/sharedStrings.xml']).matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((m) => m[1])
    : []
  const sheet = strFromU8(z['xl/worksheets/sheet1.xml']!)
  return [...sheet.matchAll(/<c r="([A-Z]+\d+)"([^>]*)>(.*?)<\/c>/gs)].map(([, a, at, body]) => {
    const v = /<v>([^<]*)<\/v>/.exec(body!)?.[1] ?? /<t[^>]*>([^<]*)<\/t>/.exec(body!)?.[1]
    return `${a}=${/t="s"/.test(at!) ? sst[Number(v)] : v}`
  })
}

/** the line and paragraph separators, which JavaScript's `.` does not match */
const LS = String.fromCharCode(0x2028)
const PS = String.fromCharCode(0x2029)

describe('a saved workbook reopens', () => {
  it('a cell with U+2028 or U+2029 is saved and reopens', () => {
    const text = `one${LS}two${PS}three`
    const f = xlsxToGladsheet(
      xlsxOf({ sheets: [{ name: 'Notes', cells: { A1: text, B1: `="a${LS}b"` } }] }),
    )
    // written escaped, so the line is one line to every tool
    expect(sheetTexts(f)).toContain('"one\\u2028two\\u2029three"')
    const back = unpackGladsheet(packGladsheet(f))
    expect(errors(back)).toEqual([])
    expect(cellsOf(gladsheetToXlsx(back))).toContain(`A1=${text}`)
  })

  it('a hand-written cell line with a raw U+2028 is read', () => {
    const f = xlsxToGladsheet(xlsxOf({ sheets: [{ name: 'Notes', cells: { A1: 'x' } }] }))
    const [k, v] = [...f].find(([n]) => n.startsWith('sheets/'))!
    f.set(k, strToU8(dec(v).replace('A "x"', `A "a${LS}b"`)))
    expect(errors(f)).toEqual([])
    expect(cellsOf(gladsheetToXlsx(f))).toContain(`A1=a${LS}b`)
  })

  it('a workbook written with a prefix (x:) keeps its shared strings', () => {
    const X = 'xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
    const R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
    const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
    const files: Record<string, string> = {
      '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`,
      '_rels/.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8"?><x:workbook ${X} ${R}><x:sheets><x:sheet name="Data" sheetId="1" r:id="rId1"/></x:sheets></x:workbook>`,
      'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
      'xl/sharedStrings.xml': `<?xml version="1.0" encoding="UTF-8"?><x:sst ${X} count="2" uniqueCount="2"><x:si><x:t>Hello</x:t></x:si><x:si><x:t>World</x:t></x:si></x:sst>`,
      // an extension with a default namespace of its own, and one that binds x to itself
      'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8"?><x:worksheet ${X}><x:extLst><x:ext uri="{A}"><v:data xmlns:v="urn:vendor" xmlns="urn:vendor"><item/></v:data></x:ext><x:ext uri="{B}"><x:c xmlns:x="urn:vendor"/></x:ext></x:extLst><x:sheetData><x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="B1" t="s"><x:v>1</x:v></x:c><x:c r="C1"><x:v>3</x:v></x:c></x:row></x:sheetData></x:worksheet>`,
    }
    const xlsx = zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])))
    const f = xlsxToGladsheet(xlsx)
    expect(errors(f)).toEqual([])
    const out = gladsheetToXlsx(f)
    expect(cellsOf(out)).toEqual(['A1=Hello', 'B1=World', 'C1=3'])
    // the extensions keep their own names
    const sheet = strFromU8(unzipSync(out)['xl/worksheets/sheet1.xml']!)
    expect(sheet).toContain('<x:c xmlns:x="urn:vendor"')
    expect(sheet).toContain('<item')
  })

  it('a workbook with more entries than a reader opens is not packed', () => {
    const f = xlsxToGladsheet(xlsxOf({ sheets: [{ name: 'S', cells: { A1: 1 } }] }))
    for (let i = 0; i < 10000; i++) f.set(`parts/extra/${i}.bin`, new Uint8Array(1))
    expect(() => packGladsheet(f)).toThrowError(/not saved/)
  })

  it('a long unchanged middle between two edits is matched without a stack overflow', () => {
    const a = Array.from({ length: 200000 }, (_, i) => String(i))
    const b = [...a]
    b[0] = 'first'
    b[b.length - 1] = 'last'
    expect(lcs(a, b)).toHaveLength(199998)
  })
})

describe('formulas', () => {
  it('a defined name past the last column (YTD1) is not shifted or made relative', () => {
    expect(shiftFormula('A2*YTD1', 1, 0)).toBe('A3*YTD1')
    expect(encodeFormula('A1*YTD1', 1)).toEqual({ text: 'A@*YTD1', abs: false })
    // XFD is the last column, still a reference
    expect(shiftFormula('XFD1', 1, 0)).toBe('XFD2')
  })
})

/** a sheet of values in A1:A12, with extra cells, and a row inserted before `insertAt` */
function column(o: { insertAt?: number; extra?: Record<string, Value> } = {}) {
  const cells: Record<string, Value> = {}
  for (let i = 1; i <= 12; i++) cells[`A${i + (o.insertAt && i >= o.insertAt ? 1 : 0)}`] = i * 10
  return xlsxOf({ sheets: [{ name: 'Data', cells: { ...cells, ...o.extra } }] })
}

describe.skipIf(!HAS_GIT)('merges', () => {
  it('a near formula added against rows the other branch moved is a review issue', () => {
    const base = xlsxToGladsheet(column())
    // branch a writes =A5 in C10 (stored A@-5); branch b inserts a row at 7, between them
    const a = xlsxToGladsheet(column({ extra: { C10: '=A5' } }), { previous: base })
    const b = xlsxToGladsheet(column({ insertAt: 7 }), { previous: base })
    const m = gitMerge(base, a, b)
    expect(m.clean).toBe(true)
    const stale = review(m.files).filter((i) => i.code === 'stale-refs')
    expect(stale.flatMap((i) => i.cells ?? [])).toContain('Data!C11')
  })

  it('a formula on its own row only (A@) writes no mark', () => {
    const base = xlsxToGladsheet(column())
    const a = xlsxToGladsheet(column({ extra: { C10: '=A10*2' } }), { previous: base })
    expect(marksOf(a)).toBe('')
  })
})

describe('marks', () => {
  it('a deleted defined name leaves no trace in the marks', () => {
    const names = [{ name: 'AcmeAcquisitionBudget', ref: 'Data!$A$3' }]
    const base = xlsxToGladsheet(column())
    const one = xlsxToGladsheet(xlsxOf({ sheets: [{ name: 'Data', cells: { A1: 1 } }], names }), {
      previous: base,
    })
    expect(marksOf(one)).toContain('AcmeAcquisitionBudget')
    const two = xlsxToGladsheet(xlsxOf({ sheets: [{ name: 'Data', cells: { A1: 1 } }] }), {
      previous: one,
    })
    expect(marksOf(two)).not.toContain('AcmeAcquisitionBudget')
  })

  it('a pruned mark is a new file, never one edited in place', () => {
    const names = [
      { name: 'Keep', ref: 'Data!$A$3' },
      { name: 'Gone', ref: 'Data!$A$4' },
    ]
    const base = xlsxToGladsheet(column())
    const one = xlsxToGladsheet(xlsxOf({ sheets: [{ name: 'Data', cells: { A1: 1 } }], names }), {
      previous: base,
    })
    const two = xlsxToGladsheet(
      xlsxOf({ sheets: [{ name: 'Data', cells: { A1: 1 } }], names: names.slice(0, 1) }),
      { previous: one },
    )
    const keys = (f: GladsheetFiles) => [...f.keys()].filter((k) => k.startsWith('marks/'))
    expect(keys(two)).toHaveLength(1)
    expect(keys(one)).not.toContain(keys(two)[0])
    expect(marksOf(two)).toContain('name * Keep')
  })

  it('a formula naming YTD1 (past XFD) writes no mark', () => {
    const base = xlsxToGladsheet(column())
    const a = xlsxToGladsheet(column({ extra: { C10: '=A10*YTD1' } }), { previous: base })
    expect(marksOf(a)).toBe('')
  })
})
