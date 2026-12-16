// SPDX-License-Identifier: Apache-2.0
// docs/format/gladsheet.md is read by the real reader: its examples are put in packages and
// decoded, and its tables are compared with the code, so the page cannot drift from it.
import { readFileSync } from 'node:fs'
import { strToU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { GLADSHEET_ISSUE_CODES } from '../src/errors'
import { SHEET_KEYS } from '../src/gst'
import {
  GLADSHEET_MIMETYPE,
  checkGladsheet,
  gladsheetToXlsx,
  packGladsheet,
  unpackGladsheet,
  xlsxToGladsheet,
  type GladsheetFiles,
} from '../src/index'
import { WORKBOOK_FIELDS } from '../src/workbook'
import { facts } from './compare'

const page = readFileSync(new URL('../../../docs/format/gladsheet.md', import.meta.url), 'utf8')
/** the fenced block after the caption `` `entry`: `` */
function block(entry: string, from = 0): string {
  const at = page.indexOf('`' + entry + '`:\n', from)
  expect(at, entry).toBeGreaterThanOrEqual(0)
  const m = /```[a-z]*\n([\s\S]*?)```/.exec(page.slice(at))!
  return m[1]!
}
/** the rows (cells) of the first table after `marker` */
function table(marker: string): string[][] {
  const at = page.indexOf(marker)
  expect(at, marker).toBeGreaterThanOrEqual(0)
  const lines = page.slice(at).split('\n')
  const start = lines.findIndex((l) => l.trim().startsWith('|'))
  const rows: string[][] = []
  for (const l of lines.slice(start + 2)) {
    if (!l.trim().startsWith('|')) break
    rows.push(
      l
        .trim()
        .slice(1, -1)
        .split(' | ')
        .map((c) => c.trim()),
    )
  }
  return rows
}
const code = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]!)
const files = (entries: Record<string, string>): GladsheetFiles =>
  new Map(
    Object.entries({ mimetype: GLADSHEET_MIMETYPE, ...entries }).map(([k, v]) => [k, strToU8(v)]),
  )

const worked = page.indexOf('## A worked example')
const workedEntries = () =>
  files(
    Object.fromEntries(
      [
        'workbook.json',
        'sheets/3zja6m.gst',
        'sheets/6bme9k.gst',
        'styles/be1cb0.txt',
        'styles/c6f0af.txt',
        'styles/037e2e.txt',
        'names.txt',
        'marks/3zja6m/vfpknv.txt',
        'marks/3zja6m/hz7cbm.txt',
      ].map((e) => [e, block(e, worked)]),
    ),
  )

describe('docs/format/gladsheet.md', () => {
  it('the minimal example opens with the real reader', () => {
    const f = files({
      'workbook.json': block('workbook.json'),
      'sheets/k3f9qa.gst': block('sheets/k3f9qa.gst'),
    })
    expect(checkGladsheet(f)).toEqual([])
    const xlsx = gladsheetToXlsx(unpackGladsheet(packGladsheet(f)))
    const s = facts(xlsx).sheets.Sheet1!
    expect(s).toContain('A1 s:Hello |  | [] ')
    expect(s).toContain('B1 n:41.5 |  | [] ')
    expect(s.find((l) => l.startsWith('C1 '))).toMatch(/^C1 f:B1\*2 /)
  })

  it('the worked example opens with the real reader and keeps its parts', () => {
    const f = workedEntries()
    expect(checkGladsheet(f)).toEqual([])
    const fx = facts(gladsheetToXlsx(f))
    expect(Object.keys(fx.sheets)).toEqual(['Orders', 'Summary'])
    const orders = fx.sheets.Orders!
    expect(orders.find((l) => l.startsWith('D6 '))).toMatch(/^D6 f:SUM\(D3:D5\) /)
    expect(orders.find((l) => l.startsWith('D4 '))).toMatch(/^D4 f:B4\*C4 /)
    expect(orders).toContain('merge A1:D1')
    expect(fx.sheets.Summary!.find((l) => l.startsWith('B1 '))).toMatch(/^B1 f:Orders!D6 /)
    expect(fx.names).toEqual([
      '*|Rate|Summary!$B$2|[]',
      'Summary|Total|Summary!$B$1|[["hidden","1"]]',
    ])
    // encoding the decoded workbook against the example keeps its ids and its extensions
    const again = xlsxToGladsheet(gladsheetToXlsx(f), { previous: f })
    for (const e of ['sheets/3zja6m.gst', 'sheets/6bme9k.gst', 'names.txt'])
      expect(again.has(e), e).toBe(true)
    expect(new TextDecoder().decode(again.get('workbook.json'))).toContain('com.example.planner')
    // the metadata Excel holds went into core.xml, and the rest stays in info
    const core = new TextDecoder().decode(unzipSync(gladsheetToXlsx(f))['docProps/core.xml'])
    expect(core).toContain('<dc:creator>Lena Fischer; Ravi Shah</dc:creator>')
    expect(core).toContain('<dc:language>de-DE</dc:language>')
    expect(JSON.parse(new TextDecoder().decode(again.get('workbook.json'))).info).toEqual(
      JSON.parse(block('workbook.json', worked)).info,
    )
    expect(new TextDecoder().decode(again.get('sheets/3zja6m.gst'))).toContain(
      'row zdkhit\n  A "Item 1b"',
    )
  })

  it('a second move mark of the worked example is a review issue naming the rows', () => {
    const f = workedEntries()
    f.set('marks/3zja6m/q7w8e9.txt', strToU8('move after start\nrows dumjs9\n'))
    // and the formula the first save rewrote for its move, named by its cell, may be a row off
    expect(checkGladsheet(f)).toMatchObject([
      { code: 'rows-moved', severity: 'review', sheet: 'Orders', cells: ['Orders!3:4'] },
      { code: 'stale-refs', severity: 'review', sheet: 'Orders', cells: ['Summary!B1'] },
    ])
  })

  it('says what the writer publishes and how to keep the files LF in git', () => {
    expect(block('workbook.json', worked)).toContain('"minor": 0')
    expect(page).toContain('gladoffice.com/schema/gladsheet.json')
    expect(page).toContain('gladoffice.com/schema/gladsheet-1.0.json')
    expect([...page.matchAll(/```gitattributes\n([\s\S]*?)```/g)].map((m) => m[1])).toEqual([
      '**/*.gladsheet/** text=auto eol=lf\n**/*.gladsheet/media/** binary\n',
    ])
  })

  it('the tables match the code', () => {
    expect(page).toContain('`' + GLADSHEET_MIMETYPE + '`')
    expect(table('## workbook.json').map((r) => code(r[0]!)[0])).toEqual([...WORKBOOK_FIELDS])
    expect(table('The keys of `#sheet`').map((r) => code(r[0]!)[0])).toEqual([...SHEET_KEYS])
    expect(table('| Code | Severity').map((r) => code(r[0]!)[0])).toEqual([
      ...GLADSHEET_ISSUE_CODES,
    ])
  })
})
