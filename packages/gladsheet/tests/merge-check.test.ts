// SPDX-License-Identifier: Apache-2.0
// What a clean git merge leaves that the layout marks alone did not see (docs/spec/gladsheet.md,
// Merges and the check): a formula naming a sheet the other branch renamed, a chart series
// against rows the other branch moved, a relationship whose target the merge dropped.
import { readFileSync } from 'node:fs'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { checkGladsheet, xlsxToGladsheet, type GladsheetFiles } from '../src/index'
import { xlsxOf, type Value } from './book'
import { HAS_GIT, gitMerge } from './git'
import { SAMPLES } from './samples'

const issues = (f: GladsheetFiles, code: string) => checkGladsheet(f).filter((i) => i.code === code)

/** Data (values in A1:A12, a row inserted before `insertAt`) and Summary (`summary` added) */
function book(data: string, summary: Record<string, Value> = {}, insertAt?: number) {
  const cells: Record<string, Value> = {}
  for (let i = 1; i <= 12; i++) cells[`A${i + (insertAt && i >= insertAt ? 1 : 0)}`] = i * 10
  return xlsxOf({
    sheets: [
      { name: data, cells },
      { name: 'Summary', cells: { A1: 'Total', ...summary } },
    ],
  })
}

/** the xlsx with parts added and changed */
function withParts(
  xlsx: Uint8Array,
  add: Record<string, string | Uint8Array>,
  change: Record<string, (s: string) => string> = {},
): Uint8Array {
  const z = unzipSync(xlsx)
  for (const [p, v] of Object.entries(add))
    z[p] = typeof v === 'string' ? strToU8(v) : new Uint8Array(v)
  for (const [p, f] of Object.entries(change)) z[p] = strToU8(f(strFromU8(z[p]!)))
  return zipSync(z, { mtime: new Date(1980, 0, 1) })
}

const withChart = (xlsx: Uint8Array, series: string) =>
  withParts(xlsx, {
    'xl/charts/chart1.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart><c:plotArea><c:barChart><c:ser><c:val><c:numRef><c:f>${series}</c:f></c:numRef></c:val></c:ser></c:barChart></c:plotArea></c:chart></c:chartSpace>`,
  })

const rels = (list: [id: string, type: string, target: string][]) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list
    .map(
      ([id, type, target]) =>
        `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`,
    )
    .join('')}</Relationships>`

describe.skipIf(!HAS_GIT)('merges the marks alone do not see', () => {
  it('a formula added against a sheet the other branch renamed is a review issue naming it', () => {
    const base = xlsxToGladsheet(book('Orders'))
    const a = xlsxToGladsheet(book('Sales'), { previous: base })
    const b = xlsxToGladsheet(book('Orders', { B2: '=Orders!A9*2' }), { previous: base })
    expect(issues(a, 'missing-sheet')).toEqual([])
    expect(issues(b, 'missing-sheet')).toEqual([])
    const m = gitMerge(base, a, b)
    expect(m.clean).toBe(true)
    const found = issues(m.files, 'missing-sheet')
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ severity: 'review', cells: ['Summary!B2'] })
    expect(found[0]!.message).toContain('"Orders"')
  })

  it('a chart series added against rows the other branch moved is a review issue naming the chart', () => {
    const base = xlsxToGladsheet(book('Data'))
    const a = xlsxToGladsheet(withChart(book('Data'), 'Data!$A$2:$A$12'), { previous: base })
    const b = xlsxToGladsheet(book('Data', {}, 7), { previous: base })
    expect(issues(a, 'stale-refs')).toEqual([])
    const m = gitMerge(base, a, b)
    expect(m.clean).toBe(true)
    const stale = issues(m.files, 'stale-refs').flatMap((i) => i.cells ?? [])
    expect(stale.join('\n')).toContain('xl/charts/chart1.xml Data!$A$2:$A$12')
  })
})

describe('the check without marks', () => {
  it('an external reference, a #REF! name and a sheet that is there raise no missing-sheet issue', () => {
    const f = xlsxToGladsheet(
      xlsxOf({
        sheets: [
          {
            name: 'Data',
            cells: {
              A1: 1,
              B1: '=[1]Gone!A1+Data!A1',
              B2: "=SUM('[2]Old Book'!A1:A3)+'Data'!A1",
              B3: '=SUM(Data:Data!A1)',
              B4: '=IF(A1=0,#DIV/0!,1/A1)',
            },
          },
        ],
        names: [{ name: 'Broken', ref: '#REF!$A$1' }],
      }),
    )
    expect(issues(f, 'missing-sheet')).toEqual([])
    // a name and a chart series name a missing sheet too
    const g = xlsxToGladsheet(
      withChart(
        xlsxOf({
          sheets: [{ name: 'Data', cells: { A1: 1 } }],
          names: [{ name: 'Old', ref: "'Q 1'!$A$1" }],
        }),
        'Gone!$A$1:$A$3',
      ),
    )
    expect(issues(g, 'missing-sheet').flatMap((i) => i.cells)).toEqual([
      'Old',
      'xl/charts/chart1.xml',
    ])
  })

  it('a relationship whose target a merge dropped is a review issue', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
    const xlsx = withParts(
      book('Data'),
      {
        'xl/worksheets/_rels/sheet1.xml.rels': rels([
          ['rId1', 'drawing', '../drawings/drawing1.xml'],
        ]),
        'xl/drawings/drawing1.xml':
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"/>',
        // a shape's link to a cell of the workbook: Excel writes it without TargetMode
        'xl/drawings/_rels/drawing1.xml.rels': rels([
          ['rId1', 'image', '../media/image1.png'],
          ['rId2', 'hyperlink', '#Data!A1'],
        ]),
        'xl/media/image1.png': png,
      },
      {
        'xl/worksheets/sheet1.xml': (s) =>
          s.replace('</worksheet>', '<drawing r:id="rId1"/></worksheet>'),
      },
    )
    const f = xlsxToGladsheet(xlsx)
    expect(issues(f, 'dangling-ref')).toEqual([])
    // the merge kept the drawing and dropped the picture's line and bytes
    const m = new Map(f)
    const medium = strFromU8(m.get('media.txt')!).split('\t')[1]!.trim()
    m.delete('media.txt')
    m.delete(medium)
    expect(issues(m, 'dangling-ref')).toEqual([
      expect.objectContaining({
        severity: 'review',
        path: 'parts/xl/drawings/_rels/drawing1.xml.rels',
        sheet: 'Data',
        message: expect.stringContaining('xl/media/image1.png'),
      }),
    ])
    // and a sheet's own relationship to a part that is gone
    m.delete('parts/xl/drawings/drawing1.xml')
    expect(issues(m, 'dangling-ref')).toContainEqual(
      expect.objectContaining({
        path: expect.stringMatching(/^sheets\/.*\.gst$/),
        sheet: 'Data',
        message: expect.stringContaining('xl/drawings/drawing1.xml'),
      }),
    )
  })

  it('no repo sample has a missing-sheet or dangling-ref issue', () => {
    expect(SAMPLES.length).toBeGreaterThan(30)
    for (const p of SAMPLES) {
      const f = xlsxToGladsheet(new Uint8Array(readFileSync(p)))
      const found = checkGladsheet(f).filter(
        (i) => i.code === 'missing-sheet' || i.code === 'dangling-ref',
      )
      expect(found, p).toEqual([])
    }
  })
})
