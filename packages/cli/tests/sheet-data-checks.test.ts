// SPDX-License-Identifier: Apache-2.0
// docs/spec/ai.md, Checks for scripts and CI: `sheet check` reports columns that mix numbers and
// text (mixed_types) and numbers stored as text (text_numbers), and leaves deliberate text alone.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { run, tempDir } from './helpers'

type Value =
  string | number | { text: string; style: number } | { formula: string; text: string } | null

const colName = (i: number) => String.fromCharCode(65 + i)
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')

/**
 * A minimal workbook, one sheet, inline strings. Style 1 is the Text format (@), style 2 the
 * quote prefix.
 */
function workbook(rows: Value[][], parts: Record<string, string | Uint8Array> = {}): string {
  const cell = (v: Value, ref: string) => {
    if (v === null) return ''
    if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`
    if (typeof v === 'string') return `<c r="${ref}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`
    if ('formula' in v)
      return `<c r="${ref}" t="str"><f>${esc(v.formula)}</f><v>${esc(v.text)}</v></c>`
    return `<c r="${ref}" s="${v.style}" t="inlineStr"><is><t>${esc(v.text)}</t></is></c>`
  }
  const sheet =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
    rows
      .map(
        (row, r) =>
          `<row r="${r + 1}">${row.map((v, c) => cell(v, `${colName(c)}${r + 1}`)).join('')}</row>`,
      )
      .join('') +
    '</sheetData></worksheet>'
  const files = {
    '[Content_Types].xml':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    '_rels/.rels':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    'xl/styles.xml':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills>' +
      '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" quotePrefix="1"/></cellXfs></styleSheet>',
    'xl/worksheets/sheet1.xml': sheet,
    ...parts,
  }
  const path = join(tempDir(), 'data.xlsx')
  writeFileSync(
    path,
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? strToU8(v) : v]),
      ),
    ),
  )
  return path
}

interface Issue {
  code: string
  level: string
  path?: string
  sheet?: string
  cell?: string
  range?: string
  message: string
  context?: string
}

async function issues(path: string, code: string): Promise<Issue[]> {
  const r = await run(['sheet', 'check', path, '--json'])
  expect(r.code, r.stdout + r.stderr).toBe(0)
  return (r.json().detail.issues as Issue[]).filter((i) => i.code === code)
}

const column = (header: string, values: Value[]): Value[][] => [[header], ...values.map((v) => [v])]

describe('sheet check data types', () => {
  it('mixed_types names a numeric column with text in it', async () => {
    const values: Value[] = [10, 12, 9, 'n/a', 14, 11, 15, 13, 8, 16, 'unknown', 12]
    const rows: Value[][] = [['Region', 'Units'], ...values.map((v, i) => [`R${i}`, v])]
    const found = await issues(workbook(rows), 'mixed_types')
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ level: 'warning', sheet: 'Data', range: 'B2:B13' })
    expect(found[0]!.message).toContain('10 number(s) and 2 text cell(s)')
    expect(found[0]!.context).toContain('B5 "n/a"')
    expect(found[0]!.context).toContain('B12 "unknown"')
  })

  it('mixed_types leaves headers, blanks, layout columns and short columns alone', async () => {
    // a text header over numbers, blanks between them
    const clean = column('Units', [1, null, 2, 3, null, 4, 5, 6])
    expect(await issues(workbook(clean), 'mixed_types')).toEqual([])
    // a label column of a report: text and numbers half and half
    const layout = column('Summary', ['Revenue', 120, 'Costs', 80, 'Margin', 40, 'Staff', 12])
    expect(await issues(workbook(layout), 'mixed_types')).toEqual([])
    // too few data cells to call it a column type
    const short = column('Units', [1, 2, 'x'])
    expect(await issues(workbook(short), 'mixed_types')).toEqual([])
    // a column without a text header is not a data column
    const headless = [[5], [1], [2], [3], ['x'], [4], [6], [7]] as Value[][]
    expect(await issues(workbook(headless), 'mixed_types')).toEqual([])
    // the minority under 5 %: one note in a long column
    const long = column('Units', [...Array.from({ length: 30 }, (_, i) => i + 1), 'see note'])
    expect(await issues(workbook(long), 'mixed_types')).toEqual([])
  })

  it('broken_xml names a table, drawing or chart part that is not well-formed', async () => {
    const good = '<table><tableColumns><tableColumn name="A"/></tableColumns></table>'
    const path = workbook([['A']], {
      'xl/tables/table1.xml': good,
      'xl/tables/table2.xml': good.replace('"A"/>', '"A</table>'),
      'xl/drawings/drawing1.xml': '<a><b></a>',
    })
    const found = await issues(path, 'broken_xml')
    expect(found.map((i) => [i.level, i.path])).toEqual([
      ['error', 'xl/tables/table2.xml'],
      ['error', 'xl/drawings/drawing1.xml'],
    ])
  })

  it('broken_package says that no value can be changed in a workbook without its relationships', async () => {
    const path = workbook([['A'], [1]])
    expect(await issues(path, 'broken_package')).toEqual([])
    const { '_rels/.rels': _, ...rootless } = unzipSync(readFileSync(path))
    writeFileSync(path, zipSync(rootless))
    const [found] = await issues(path, 'broken_package')
    expect(found).toMatchObject({
      level: 'warning',
      message: expect.stringContaining('_rels/.rels'),
    })
  })

  it('broken_xml names an empty part, a raw &, a second root and text after the root, and reads UTF-16', async () => {
    const utf16 = (xml: string) => Buffer.from(`\ufeff${xml}`, 'utf16le')
    const parts: Record<string, string | Uint8Array> = {
      good: '\ufeff<?xml version="1.0"?>\n<!-- a & b --><t a="1 &amp; 2">&lt;&#38;&#x26;<![CDATA[R&D <x>]]></t>\n',
      goodLittleEndian: new Uint8Array(utf16('<t>é &amp; 1</t>')),
      goodBigEndian: new Uint8Array(utf16('<t>é &amp; 1</t>').swap16()),
      badEmpty: '',
      badDeclarationOnly: '<?xml version="1.0"?>',
      badAmpersand: '<t>R&D</t>',
      badTwoRoots: '<t/><t/>',
      badTextAfter: '<t/>x',
      badTextBefore: 'x<t/>',
      badLittleEndian: new Uint8Array(utf16('<t>R&D</t>')),
      badBigEndian: new Uint8Array(utf16('<t><u></t>').swap16()),
    }
    const path = workbook(
      [['A']],
      Object.fromEntries(
        Object.entries(parts).map(([name, xml]) => [`xl/tables/${name}.xml`, xml]),
      ),
    )
    expect((await issues(path, 'broken_xml')).map((i) => i.path)).toEqual(
      Object.keys(parts)
        .filter((name) => name.startsWith('bad'))
        .map((name) => `xl/tables/${name}.xml`),
    )
  })

  it('sheet read and sheet check refuse --out, which they would not write', async () => {
    const path = workbook([['A']])
    const out = join(tempDir(), 'out.json')
    for (const verb of ['read', 'check'])
      for (const flag of ['--out', '-o']) {
        const r = await run(['sheet', verb, path, flag, out, '--json'])
        expect(r.code, `${verb} ${flag}`).toBe(1)
        expect(r.json()).toMatchObject({ status: 'error', code: 'invalid_argument' })
        expect(r.json().message).toContain(`sheet ${verb}`)
        expect(existsSync(out)).toBe(false)
      }
  })

  it('text_numbers lists numbers stored as text but not codes, Text-formatted or quote-prefixed cells', async () => {
    const rows: Value[][] = [
      ['Code', 'Amount', 'Note', '2024'],
      ['007', '12.5', 'ok', 1],
      ['00123', '1e3', '+86 10 1234', 2],
      ['1234567890123456', { text: '42', style: 1 }, { text: '43', style: 2 }, 3],
      ['A-1', '-7', { formula: 'TEXT(5,"0")', text: '5' }, 4],
    ]
    const found = await issues(workbook(rows), 'text_numbers')
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ level: 'warning', sheet: 'Data', cell: 'B2' })
    expect(found[0]!.message).toContain('3 cell(s)')
    expect(found[0]!.context).toBe('B2 "12.5", B3 "1e3", B5 "-7"')
  })
})

it('sheet check reads a column of 150,000 numbers', async () => {
  const rows = column(
    'Units',
    Array.from({ length: 150_000 }, (_, i) => i),
  )
  expect(await issues(workbook(rows), 'mixed_types')).toEqual([])
}, 30000)
