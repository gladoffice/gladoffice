// SPDX-License-Identifier: Apache-2.0
import { chmodSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { computeFormulaCells } from '../src/formats/xlsx-formulas'
import { run, tempDir } from './helpers'
import { startFakeApp } from './live-helpers'
import { book, cells, part, withoutStoredResults } from './xlsx-helpers'

async function apply(file: string, ops: unknown[]) {
  const path = join(tempDir(), 'ops.json')
  writeFileSync(path, JSON.stringify(ops))
  const result = await run(['sheet', 'apply', file, '--ops', path, '--json'])
  expect(result.code, result.stdout).toBe(0)
  return { ...result.json().detail, warnings: result.json().warnings }
}

const messages = (warnings: { code: string; message: string }[] | undefined, code: string) =>
  (warnings ?? [])
    .filter((w) => w.code === code)
    .map((w) => w.message)
    .join('\n')

const FULL_CALC = /<calcPr\b[^>]*\bfullCalcOnLoad="1"/

/** Every formula cell of a worksheet part, as written. */
const formulaCellsOf = (xml: string) =>
  (xml.match(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) ?? []).filter((c) => /<f[\s/>]/.test(c))

it('aggregates count comparisons and skip logical cells', async () => {
  const file = await book(tempDir(), [
    [
      true,
      '=SUM(B2>5,5,A1)',
      '=AVERAGE(B2>5,5,A1)',
      '=MAX(B2>5,0)',
      '=MIN(B2>5,5,A2)',
      '=COUNT(B2>5,A1)',
      '=PRODUCT(B2<5,5,A1)',
    ],
    [false, 6],
  ])
  const read = await run(['sheet', 'read', file, '--range', 'B1:G1', '--json'])
  expect(read.json().detail.rows).toEqual([[6, 3, 1, 1, 1, 0]])
})

it('sheet read sums a range that names the same sheet at both ends', async () => {
  const file = await book(tempDir(), [[1, '=SUM(table!A1:table!A3)'], [2], [3]])
  const read = await run(['sheet', 'read', file, '--range', 'B1:B1', '--json'])
  expect(read.json().detail.rows).toEqual([[6]])
})

it('sheet read computes formulas without a styles part', async () => {
  const file = await book(tempDir(), [[4, '=A1*3']])
  const zip = await JSZip.loadAsync(readFileSync(file))
  zip.remove('xl/styles.xml')
  for (const part of ['[Content_Types].xml', 'xl/_rels/workbook.xml.rels']) {
    const xml = await zip.file(part)!.async('string')
    zip.file(part, xml.replace(/<(?:Override|Relationship) [^>]*styles\.xml"[^>]*\/>/, ''))
  }
  const bytes = await zip.generateAsync({ type: 'nodebuffer' })
  writeFileSync(file, bytes)
  const read = await run(['sheet', 'read', file, '--range', 'A1:B1', '--json'])
  expect(read.json().detail.rows, read.stdout).toEqual([[4, 12]])
  expect(readFileSync(file)).toEqual(bytes)
})

// docs/spec/editors/spreadsheet.md, Formula results in the saved file: a batch that changes
// values leaves every formula without one; only a new workbook has the engine's
it('sheet apply leaves every formula without a value and sets fullCalcOnLoad', async () => {
  const dir = tempDir()
  const input = join(dir, 'input.json')
  const file = join(dir, 'book.xlsx')
  writeFileSync(
    input,
    JSON.stringify({
      sheets: [
        {
          name: 'Sales',
          rows: [
            ['item', 'qty'],
            ['Apple', 3],
            ['Pear', 5],
            ['Total', '=SUM(B2:B3)'],
          ],
        },
        { name: 'Summary', rows: [['=Sales!B4*2', '=A1+1']] },
      ],
    }),
  )
  expect((await run(['create', '--type', 'xlsx', '--from', input, '--out', file])).code).toBe(0)
  expect((await cells(file, 'xl/worksheets/sheet2.xml')).get('B1')).toEqual({
    formula: 'A1+1',
    value: 17,
  })
  const detail = await apply(file, [{ op: 'setCell', sheet: 'Sales', address: 'B2', value: 10 }])
  expect(detail).toMatchObject({ formulas: 0, cached_values: false })
  expect(detail.engine_values).toBeUndefined()
  expect((await cells(file, 'xl/worksheets/sheet1.xml')).get('B4')).toEqual({
    formula: 'SUM(B2:B3)',
    value: null,
  })
  const summary = await cells(file, 'xl/worksheets/sheet2.xml')
  expect(summary.get('A1')).toEqual({ formula: 'Sales!B4*2', value: null })
  expect(summary.get('B1')).toEqual({ formula: 'A1+1', value: null })
  for (const name of ['xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml'])
    for (const c of formulaCellsOf(await part(file, name))) expect(c).not.toMatch(/<v[\s/>]|\st=/)
  expect(await part(file, 'xl/workbook.xml')).toMatch(FULL_CALC)
})

it('sheet apply moves formulas with rows and sheet renames, without values', async () => {
  const file = await book(tempDir(), [
    ['input', 'twice'],
    [2, '=A2*2'],
  ])
  await apply(file, [
    { op: 'insertRows', sheet: 'table', row: 1, count: 1 },
    { op: 'renameSheet', sheet: 'table', name: 'Data' },
    { op: 'setCell', sheet: 'Data', address: 'A3', value: 10 },
  ])
  const grid = await cells(file, 'xl/worksheets/sheet1.xml')
  expect(grid.get('B3')).toEqual({ formula: 'A3*2', value: null })
  expect(grid.get('B2')).toEqual({ value: 'twice' })
})

it('sheet apply keeps a literal replacement and leaves its dependents without values', async () => {
  const file = await book(tempDir(), [[2, '=A1*2', '=B1+1']])
  await apply(file, [{ op: 'setCell', sheet: 'table', address: 'B1', value: 10 }])
  const grid = await cells(file, 'xl/worksheets/sheet1.xml')
  expect(grid.get('B1')).toEqual({ value: 10 })
  expect(grid.get('C1')).toEqual({ formula: 'B1+1', value: null })
})

it('sheet apply leaves shared formula followers without values', async () => {
  const file = await book(tempDir(), [
    [1, '=A1*2'],
    [2, '=A2*2'],
    [3, '=A3*2'],
  ])
  const zip = await JSZip.loadAsync(readFileSync(file))
  const name = 'xl/worksheets/sheet1.xml'
  const bodies: Record<string, string> = {
    B1: '<f t="shared" ref="B1:B3" si="0">A1*2</f><v>2</v>',
    B2: '<f t="shared" si="0"/><v>4</v>',
    B3: '<f t="shared" si="0"/><v>6</v>',
  }
  let xml = await zip.file(name)!.async('string')
  for (const [cell, body] of Object.entries(bodies)) {
    xml = xml.replace(
      new RegExp(`(<c r="${cell}"[^>]*>)[\\s\\S]*?(</c>)`),
      (_all, start, end) => `${start}${body}${end}`,
    )
  }
  zip.file(name, xml)
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  await apply(file, [{ op: 'setCell', sheet: 'table', address: 'A2', value: 10 }])
  const written = formulaCellsOf(await part(file, name))
  expect(written).toHaveLength(3)
  for (const c of written) expect(c).not.toMatch(/<v[\s/>]/)
})

// docs/spec/editors/spreadsheet.md: a workbook with an array formula gets no recomputed result
const DYNAMIC_ARRAY =
  '<c r="B1" cm="1"><f t="array" ref="B1">SUM(IF(A1:A3&gt;1,1,0))</f><v>2</v></c>'
const LEGACY_ARRAY = `<c r="B1"><f t = 'array' ref="B1">SUM(IF(A1:A3&gt;1,1,0))</f><v>2</v></c>`

/** B1 as given (stored 2), C1 `=B1*10` without a stored result, D1 `=A1+1` storing 99. */
async function b1Book(b1: string): Promise<string> {
  const file = await book(tempDir(), [[1, 0, '=B1*10', '=A1+1'], [2], [3]])
  const zip = await JSZip.loadAsync(readFileSync(file))
  const name = 'xl/worksheets/sheet1.xml'
  const xml = (await zip.file(name)!.async('string'))
    .replace(/<c r="B1"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/, b1)
    .replace(/(<c r="D1"[^>]*>[\s\S]*?<\/f>)/, '$1<v>99</v>')
  zip.file(name, xml)
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  return file
}

const arrayWarnings = (warnings: { code: string; message: string }[] | undefined) =>
  (warnings ?? []).filter((w) => w.code === 'array_formulas_not_recomputed')

it.each([
  ['a dynamic-array', DYNAMIC_ARRAY],
  ['a legacy array', LEGACY_ARRAY],
])(
  'sheet read and CSV convert of a workbook with %s formula show its stored values, with one warning',
  async (_, b1) => {
    const file = await b1Book(b1)
    const read = await run(['sheet', 'read', file, '--range', 'A1:D1', '--json'])
    expect(read.code, read.stdout).toBe(0)
    expect(read.json().detail.rows[0]).toEqual([1, 2, null, 99])
    const warned = arrayWarnings(read.json().warnings)
    expect(warned).toHaveLength(1)
    expect(warned[0]!.message).toContain('table!B1')
    const csv = join(tempDir(), 'book.csv')
    const converted = await run(['convert', file, '--to', 'csv', '--out', csv, '--json'])
    expect(converted.code, converted.stdout).toBe(0)
    expect(readFileSync(csv, 'utf8').split('\r\n')[0]).toBe('﻿1,2,,99')
    expect(arrayWarnings(converted.json().warnings)).toHaveLength(1)
  },
)

it.each([
  ['a dynamic-array', DYNAMIC_ARRAY],
  ['a legacy array', LEGACY_ARRAY],
])(
  'sheet apply on a workbook with %s formula leaves every formula without a value and sets fullCalcOnLoad',
  async (_, b1) => {
    const file = await b1Book(b1)
    const detail = await apply(file, [
      { op: 'setCell', sheet: 'table', address: 'A3', value: 7 },
      { op: 'setFormula', sheet: 'table', address: 'E1', formula: '=A1*2' },
    ])
    expect(detail.cached_values).toBe(false)
    expect(arrayWarnings(detail.warnings)).toHaveLength(0)
    const grid = await cells(file, 'xl/worksheets/sheet1.xml')
    expect(grid.get('A3')?.value).toBe(7)
    expect(grid.get('B1')?.value ?? null).toBeNull()
    expect(grid.get('C1')?.value ?? null).toBeNull()
    expect(grid.get('D1')).toEqual({ formula: 'A1+1', value: null })
    expect(grid.get('E1')).toEqual({ formula: 'A1*2', value: null })
    expect(await part(file, 'xl/workbook.xml')).toMatch(FULL_CALC)
  },
)

it('a style-only apply keeps every stored value', async () => {
  const file = await b1Book(DYNAMIC_ARRAY)
  const name = 'xl/worksheets/sheet1.xml'
  const before = formulaCellsOf(await part(file, name))
  const detail = await apply(file, [
    { op: 'formatRange', sheet: 'table', range: 'F1:F2', format: { bold: true } },
    { op: 'setDocumentInfo', title: 'Plan' },
  ])
  expect(detail.cached_values).toBe(true)
  expect(formulaCellsOf(await part(file, name))).toEqual(before)
  expect((await cells(file, name)).get('D1')).toEqual({ formula: 'A1+1', value: 99 })
})

const set = (address: string, value: string) => ({
  op: 'setCell',
  sheet: 'table',
  address,
  value,
})

it('a written formula that fills more cells is saved as a dynamic array', async () => {
  const file = await book(tempDir(), [[2], [3]])
  await apply(file, [
    set('C1', '=A1:A2*2'),
    set('D1', '=SUM(A1:A2)*2'),
    set('E1', '=LAMBDA(a,SUM(a))(A1:A3)'),
  ])
  const xml = await part(file, 'xl/worksheets/sheet1.xml')
  expect(xml).toContain('<c r="C1" cm="1"><f t="array" ref="C1">A1:A2*2</f>')
  expect(xml).toContain('<f>SUM(A1:A2)*2</f>')
  expect(xml).not.toContain('r="E1" cm=')
})

it('sheet apply names the arrays that another write of the batch blocks, and no others', async () => {
  const file = await book(tempDir(), [
    [1, 2],
    [2, 3],
    [3, 4],
    [4, 5],
  ])
  const { warnings } = await apply(file, [
    ...['D1', 'D2', 'D3', 'D4'].map((address) => set(address, '=B1:B4*2')),
    set('F1', '=A1:A3+1'),
    set('F4', 'below it'),
    set('G1', '=IF(A1:A3>0,A1:A3,0)'),
    set('G2', 'perhaps in its way'),
    set('H1', '=A1:A3+1'),
    set('H2', 'gone again'),
    { op: 'clearRange', sheet: 'table', range: 'H2:H2' },
  ])
  const warning = messages(warnings, 'formula_error')
  expect(warning).toContain('#SPILL! in 3 formula(s) (table!D1, table!D2, table!D3)')
  expect(warning).not.toMatch(/table![FGH]/)
})

it('a manual-calculation workbook gets the manual_calculation note', async () => {
  const file = await book(tempDir(), [[2, '=A1*2']])
  await rewritePart(file, 'xl/workbook.xml', (xml) =>
    xml
      .replace(/<calcPr\b[^>]*\/>/, '')
      .replace('</sheets>', '</sheets><calcPr calcId="191029" calcMode="manual"/>'),
  )
  const detail = await apply(file, [{ op: 'setCell', sheet: 'table', address: 'A1', value: 3 }])
  expect(messages(detail.warnings, 'manual_calculation')).toContain('F9')
  const { tag } = calcPr(await part(file, 'xl/workbook.xml'))
  expect(tag).toMatch(/\bcalcMode="manual"/)
  expect(tag).toMatch(/\bfullCalcOnLoad="1"/)
  expect((await cells(file, 'xl/worksheets/sheet1.xml')).get('B1')).toEqual({
    formula: 'A1*2',
    value: null,
  })
})

it('convertToValues refuses a workbook with an array formula rather than store engine results', async () => {
  const file = await b1Book(DYNAMIC_ARRAY)
  const path = join(tempDir(), 'ops.json')
  writeFileSync(path, JSON.stringify([{ op: 'convertToValues', sheet: 'table', range: 'C1:D1' }]))
  const result = await run(['sheet', 'apply', file, '--ops', path, '--json'])
  expect(result.code).not.toBe(0)
  expect(result.stdout).toContain('array formulas (table!B1)')
  const grid = await cells(file, 'xl/worksheets/sheet1.xml')
  expect(grid.get('D1')).toEqual({ formula: 'A1+1', value: 99 })
})

it('a refused convertToValues in an array workbook leaves best-effort mode to apply the other ops', async () => {
  const file = await b1Book(DYNAMIC_ARRAY)
  const path = join(tempDir(), 'ops.json')
  writeFileSync(
    path,
    JSON.stringify([
      { op: 'convertToValues', sheet: 'table', range: 'C1:D1' },
      { op: 'setCell', sheet: 'table', address: 'A3', value: 7 },
    ]),
  )
  const result = await run([
    'sheet',
    'apply',
    file,
    '--ops',
    path,
    '--mode',
    'best-effort',
    '--json',
  ])
  expect(result.code, result.stdout).toBe(0)
  expect(result.json().detail.failures[0]).toMatchObject({ index: 0 })
  const grid = await cells(file, 'xl/worksheets/sheet1.xml')
  expect(grid.get('A3')?.value).toBe(7)
  // the value the other op wrote leaves every formula without its stored result
  expect(grid.get('D1')).toEqual({ formula: 'A1+1', value: null })
})

it('reads and exports of an array workbook warn even when every formula in reach is cached', async () => {
  const file = await b1Book(DYNAMIC_ARRAY)
  const read = await run(['sheet', 'read', file, '--range', 'A1:B1', '--json'])
  expect(read.code, read.stdout).toBe(0)
  expect(read.json().detail.rows[0]).toEqual([1, 2])
  expect(arrayWarnings(read.json().warnings)).toHaveLength(1)
  // C1 given its stored result: every formula of the sheet is cached
  const zip = await JSZip.loadAsync(readFileSync(file))
  const name = 'xl/worksheets/sheet1.xml'
  const xml = (await zip.file(name)!.async('string')).replace(
    /(<c r="C1"[^>]*>[\s\S]*?<\/f>)/,
    '$1<v>20</v>',
  )
  zip.file(name, xml)
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  const csv = join(tempDir(), 'book.csv')
  const converted = await run(['convert', file, '--to', 'csv', '--out', csv, '--json'])
  expect(converted.code, converted.stdout).toBe(0)
  expect(readFileSync(csv, 'utf8').split('\r\n')[0]).toBe('﻿1,2,20,99')
  expect(arrayWarnings(converted.json().warnings)).toHaveLength(1)
})

it('an empty stored logical of an array formula is no result in read and CSV', async () => {
  const file = await b1Book('<c r="B1" t="b"><f t="array" ref="B1">TRUE()</f><v/></c>')
  const read = await run(['sheet', 'read', file, '--range', 'A1:D1', '--json'])
  expect(read.code, read.stdout).toBe(0)
  expect(read.json().detail.rows[0]).toEqual([1, null, null, 99])
  const csv = join(tempDir(), 'book.csv')
  expect((await run(['convert', file, '--to', 'csv', '--out', csv])).code).toBe(0)
  expect(readFileSync(csv, 'utf8').split('\r\n')[0]).toBe('﻿1,,,99')
})

it('a formula index too large to check counts as holding array formulas, never as a failure', async () => {
  const file = await b1Book('<c r="B1"><f>A2</f><v>2</v></c>')
  // 100,001 more formulas below: more than the engine's formula index holds
  const zip = await JSZip.loadAsync(readFileSync(file))
  const name = 'xl/worksheets/sheet1.xml'
  const rows = Array.from(
    { length: 100_001 },
    (_, i) => `<row r="${i + 10}"><c r="A${i + 10}"><f>1+1</f><v>2</v></c></row>`,
  ).join('')
  const xml = (await zip.file(name)!.async('string'))
    .replace('</sheetData>', `${rows}</sheetData>`)
    .replace(/<dimension [^>]*\/>/, '')
  zip.file(name, xml)
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  const read = await run(['sheet', 'read', file, '--range', 'A1:D1', '--json'])
  expect(read.code, read.stdout).toBe(0)
  expect(read.json().detail.rows[0]).toEqual([1, 2, null, 99])
  expect(arrayWarnings(read.json().warnings)).toHaveLength(1)
}, 120_000)

/** The workbook part rewritten by `edit`, saved with DEFLATE as Excel saves it. */
async function rewritePart(file: string, name: string, edit: (xml: string) => string) {
  const zip = await JSZip.loadAsync(readFileSync(file))
  zip.file(name, edit(await zip.file(name)!.async('string')))
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
}

/** The compression method (0 STORE, 8 DEFLATE) the ZIP's central directory gives `name`. */
function compressionOf(file: string, name: string): number | undefined {
  const bytes = readFileSync(file)
  for (let at = bytes.indexOf('PK\x01\x02'); at >= 0; at = bytes.indexOf('PK\x01\x02', at + 4)) {
    const length = bytes.readUInt16LE(at + 28)
    if (bytes.toString('utf8', at + 46, at + 46 + length) === name)
      return bytes.readUInt16LE(at + 10)
  }
  return undefined
}

/** The calcPr start tag of a workbook part, whatever its prefix, and its fullCalcOnLoad attributes. */
function calcPr(workbook: string): { tag: string; flags: string[] } {
  const tag = /<(?:\w+:)?calcPr\b(?:[^>"']|"[^"]*"|'[^']*')*>/.exec(workbook)?.[0] ?? ''
  return {
    tag,
    flags: [...tag.matchAll(/\bfullCalcOnLoad\s*=\s*("[^"]*"|'[^']*')/g)].map((m) => m[1]!),
  }
}

/** `xl/workbook.xml` with every unprefixed element in the `x:` prefix, as some writers save it. */
const prefixed = (xml: string) =>
  xml
    .replace(/\sxmlns="/, ' xmlns:x="')
    .replace(/<(\/?)([A-Za-z][\w.-]*)(?=[\s/>])/g, (tag, slash: string, name: string) =>
      name.includes(':') ? tag : `<${slash}x:${name}`,
    )

it.each([
  [
    'single-quoted',
    (xml: string) =>
      xml.replace('</sheets>', `</sheets><calcPr calcId="191029" fullCalcOnLoad='0'/>`),
  ],
])('a value-changing apply writes one fullCalcOnLoad into a %s calcPr', async (_, calc) => {
  const file = await b1Book(DYNAMIC_ARRAY)
  await rewritePart(file, 'xl/workbook.xml', (xml) => calc(xml.replace(/<calcPr\b[^>]*\/>/, '')))
  await apply(file, [{ op: 'setCell', sheet: 'table', address: 'A3', value: 7 }])
  const workbook = await part(file, 'xl/workbook.xml')
  const { tag, flags } = calcPr(workbook)
  expect(tag).not.toBe('')
  expect(flags).toEqual(['"1"'])
  // one binding of each prefix on the root, whatever quotes the input used
  const root = /<(?:\w+:)?workbook\b[^>]*>/.exec(workbook)?.[0] ?? ''
  expect(root.match(/\sxmlns:r\s*=/g)?.length ?? 0).toBeLessThanOrEqual(1)
  // the file still opens
  const read = await run(['sheet', 'read', file, '--range', 'A1:D1', '--json'])
  expect(read.code, read.stdout).toBe(0)
})

// docs/spec/editors/spreadsheet.md, The workbook and its relationships as the writers take
// them (build-26 coordinator decision): a prefixed workbook part is marked as written
it('a value-changing apply marks a workbook written with SpreadsheetML on a prefix', async () => {
  const file = await b1Book(DYNAMIC_ARRAY)
  await rewritePart(file, 'xl/workbook.xml', prefixed)
  await apply(file, [{ op: 'setCell', sheet: 'table', address: 'A3', value: 7 }])
  const workbook = await part(file, 'xl/workbook.xml')
  expect(workbook).toMatch(/^(?:<\?xml[^>]*>\s*)?<x:workbook\b/)
  expect(calcPr(workbook).flags).toEqual(['"1"'])
})

// docs/spec/editors/spreadsheet.md, Canonical parts, or no save (round 12): the values pass
// reads a worksheet exactly
it('an apply to a worksheet with SpreadsheetML on a prefix refuses, naming the part', async () => {
  const file = await b1Book(DYNAMIC_ARRAY)
  await rewritePart(file, 'xl/worksheets/sheet1.xml', prefixed)
  const before = readFileSync(file)
  const ops = join(tempDir(), 'ops.json')
  writeFileSync(ops, JSON.stringify([{ op: 'setCell', sheet: 'table', address: 'A3', value: 7 }]))
  const result = await run(['sheet', 'apply', file, '--ops', ops, '--json'])
  expect(result.code).not.toBe(0)
  expect(result.json()).toMatchObject({ code: 'invalid_file' })
  expect(result.json().message).toMatch(/can't safely rewrite.*xl\/worksheets\/sheet1\.xml/)
  expect(readFileSync(file).equals(before)).toBe(true)
})

it('a value-changing apply keeps every part deflated', async () => {
  const file = await b1Book(DYNAMIC_ARRAY)
  await rewritePart(file, 'xl/workbook.xml', (xml) =>
    xml
      .replace(/<calcPr\b[^>]*\/>/, '')
      .replace('</sheets>', '</sheets><calcPr fullCalcOnLoad="0"/>'),
  )
  expect(compressionOf(file, 'xl/worksheets/sheet1.xml')).toBe(8)
  await apply(file, [{ op: 'setCell', sheet: 'table', address: 'A3', value: 7 }])
  expect(calcPr(await part(file, 'xl/workbook.xml')).flags).toEqual(['"1"'])
  expect(compressionOf(file, 'xl/worksheets/sheet1.xml')).toBe(8)
  expect(compressionOf(file, 'xl/workbook.xml')).toBe(8)
})

it('a read of one sheet warns when any sheet holds an array formula, its cached values included', async () => {
  const dir = tempDir()
  const input = join(dir, 'input.json')
  const file = join(dir, 'book.xlsx')
  writeFileSync(
    input,
    JSON.stringify({
      sheets: [
        { name: 'Summary', rows: [[1, '=Archive!B1+1']] },
        { name: 'Archive', rows: [[5, '=A1*2']] },
      ],
    }),
  )
  expect((await run(['create', '--type', 'xlsx', '--from', input, '--out', file])).code).toBe(0)
  await withoutStoredResults(file)
  await rewritePart(file, 'xl/worksheets/sheet2.xml', (xml) =>
    xml.replace(
      /<c r="B1"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/,
      '<c r="B1" cm="1"><f t="array" ref="B1">A1*2</f><v>10</v></c>',
    ),
  )
  // Summary!B1 with Excel's stored result (the CLI writes none)
  await rewritePart(file, 'xl/worksheets/sheet1.xml', (xml) =>
    xml.replace(/(<c r="B1"[^>]*>[\s\S]*?<\/f>)/, '$1<v>11</v>'),
  )
  // every formula of Summary is stored, but Summary!B1 reads Archive's array, whose stored
  // value may be stale after an apply: the read and the export warn
  const summary = await run([
    'sheet',
    'read',
    file,
    '--sheet',
    'Summary',
    '--range',
    'A1:B1',
    '--json',
  ])
  expect(summary.code, summary.stdout).toBe(0)
  expect(summary.json().detail.rows[0]).toEqual([1, 11])
  expect(arrayWarnings(summary.json().warnings)).toHaveLength(1)
  const csv = join(dir, 'summary.csv')
  const converted = await run([
    'convert',
    file,
    '--to',
    'csv',
    '--sheet',
    'Summary',
    '--out',
    csv,
    '--json',
  ])
  expect(converted.code, converted.stdout).toBe(0)
  expect(arrayWarnings(converted.json().warnings)).toHaveLength(1)
  const archive = await run([
    'sheet',
    'read',
    file,
    '--sheet',
    'Archive',
    '--range',
    'A1:B1',
    '--json',
  ])
  expect(arrayWarnings(archive.json().warnings)).toHaveLength(1)
  // a formula of Summary without a stored result: nothing is recomputed in a workbook with an
  // array anywhere, and the warning names it
  await rewritePart(file, 'xl/worksheets/sheet1.xml', (xml) =>
    xml.replace(/(<c r="B1"[^>]*>[\s\S]*?)<v>[\s\S]*?<\/v>/, '$1'),
  )
  const pending = await run([
    'sheet',
    'read',
    file,
    '--sheet',
    'Summary',
    '--range',
    'A1:B1',
    '--json',
  ])
  expect(pending.json().detail.rows[0]).toEqual([1, null])
  expect(arrayWarnings(pending.json().warnings)[0]?.message).toContain('Archive!B1')
})

it('a workbook without array formulas recomputes on read; an apply leaves its formulas without values', async () => {
  const file = await b1Book('<c r="B1"><f>A2</f><v>2</v></c>')
  const read = await run(['sheet', 'read', file, '--range', 'A1:D1', '--json'])
  expect(read.code, read.stdout).toBe(0)
  expect(read.json().detail.rows[0]).toEqual([1, 2, 20, 99])
  expect(arrayWarnings(read.json().warnings)).toHaveLength(0)
  const detail = await apply(file, [{ op: 'setCell', sheet: 'table', address: 'A3', value: 7 }])
  expect(detail.cached_values).toBe(false)
  expect(arrayWarnings(detail.warnings)).toHaveLength(0)
  const grid = await cells(file, 'xl/worksheets/sheet1.xml')
  expect(grid.get('C1')).toEqual({ formula: 'B1*10', value: null })
  expect(grid.get('D1')).toEqual({ formula: 'A1+1', value: null })
})

it.skipIf(process.platform === 'win32')("sheet apply keeps the workbook's file mode", async () => {
  const file = await book(tempDir(), [[2, '=A1*2']])
  chmodSync(file, 0o600)
  await apply(file, [{ op: 'setCell', sheet: 'table', address: 'A1', value: 3 }])
  expect(statSync(file).mode & 0o777).toBe(0o600)
})

/** Stores Excel's results in a worksheet part, as Excel saved them. */
async function storeResults(file: string, part: string, results: Record<string, number>) {
  const zip = await JSZip.loadAsync(readFileSync(file))
  let xml = await zip.file(part)!.async('string')
  for (const [cell, value] of Object.entries(results)) {
    xml = xml.replace(
      new RegExp(`<c r="${cell}"([^>]*?)(?:/>|>([\\s\\S]*?)</c>)`),
      (_all, attrs: string, body = '') =>
        `<c r="${cell}"${attrs.replace(/\s+t="[^"]*"/, '')}>${body.replace(/<v>[\s\S]*?<\/v>/, '')}<v>${value}</v></c>`,
    )
  }
  zip.file(part, xml)
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
}

/** Jan and Feb feed a Summary of formulas the engine cannot compute, with Excel's results. */
async function engineGapBook(): Promise<string> {
  const dir = tempDir()
  const input = join(dir, 'input.json')
  const file = join(dir, 'gaps.xlsx')
  writeFileSync(
    input,
    JSON.stringify({
      sheets: [
        { name: 'Jan', rows: [['month'], [4]] },
        { name: 'Feb', rows: [['month'], [6]] },
        {
          name: 'Summary',
          rows: [
            [
              '=SUM(Jan:Feb!A2)',
              '=SUM(OFFSET(A5,0,0,-2,1))',
              '=AGGREGATE(9,0,A4:A5*1)',
              '=A1*2',
              '=E4+1',
            ],
            [],
            [],
            [20, null, null, null, 1],
            [40],
          ],
        },
      ],
    }),
  )
  expect((await run(['create', '--type', 'xlsx', '--from', input, '--out', file])).code).toBe(0)
  await withoutStoredResults(file)
  await storeResults(file, SUMMARY, { A1: 10, B1: 60, C1: 40, D1: 20, E1: 2 })
  return file
}
const SUMMARY = 'xl/worksheets/sheet3.xml'
it("an unrelated apply never turns Excel's stored result into an engine value", async () => {
  const file = await engineGapBook()
  const detail = await apply(file, [{ op: 'setCell', sheet: 'Summary', address: 'H9', value: 1 }])
  const grid = await cells(file, SUMMARY)
  expect(grid.get('A1')).toEqual({ formula: 'SUM(Jan:Feb!A2)', value: null })
  expect(grid.get('B1')).toEqual({ formula: 'SUM(OFFSET(A5,0,0,-2,1))', value: null })
  expect(grid.get('C1')).toEqual({ formula: '_xlfn.AGGREGATE(9,0,A4:A5*1)', value: null })
  expect(grid.get('D1')).toEqual({ formula: 'A1*2', value: null })
  expect(grid.get('E1')).toEqual({ formula: 'E4+1', value: null })
  expect(detail.warnings ?? []).toEqual([])
})

it('a style-only apply keeps the stored results the engine cannot compute', async () => {
  const file = await engineGapBook()
  const before = formulaCellsOf(await part(file, SUMMARY))
  const detail = await apply(file, [
    { op: 'formatRange', sheet: 'Summary', range: 'H9', format: { bold: true } },
  ])
  expect(detail.cached_values).toBe(true)
  expect(formulaCellsOf(await part(file, SUMMARY))).toEqual(before)
})

// docs/spec/editors/spreadsheet.md, Formula functions the headless engine adds
it('sheet apply writes the functions the headless engine adds, and a read computes them', async () => {
  const file = await book(tempDir(), [
    ['k', 'n', 'm'],
    ['a', 1, 4],
    ['b', 2, 5],
    ['c', 3, 6],
  ])
  const formulas: Record<string, string> = {
    E1: '=LET(x,2,rate,B2,x*rate+3)',
    E2: '=HYPERLINK("https://example.com","Example")',
    E3: '=FORECAST.LINEAR(4,C2:C4,B2:B4)',
    E4: '=FORECAST(5,C2:C4,B2:B4)',
    E5: '=REGEXTEST("abc","^a")',
    E6: '=SUMPRODUCT(B2:B4,C2:C4)',
    E7: '=SUMPRODUCT((A2:A4<>"b")*C2:C4)',
    E8: '=ROUND(XIRR({-100,110},{45658,46023}),6)',
  }
  const detail = await apply(
    file,
    Object.entries(formulas).map(([address, formula]) => ({
      op: 'setFormula',
      sheet: 'table',
      address,
      formula,
    })),
  )
  // every function is known to the engine: no warning, no formula error
  expect(detail.warnings ?? []).toEqual([])
  const read = await run(['sheet', 'read', file, '--range', 'E1:E8', '--json'])
  expect(read.code, read.stdout).toBe(0)
  expect(read.json().detail.rows.map((row: unknown[]) => row[0])).toEqual([
    5,
    'Example',
    7,
    8,
    true,
    32,
    10,
    0.1,
  ])
  const grid = await cells(file, 'xl/worksheets/sheet1.xml')
  for (const ref of Object.keys(formulas)) expect(grid.get(ref)?.value ?? null).toBeNull()
  // the file stores LET's names as _xlpm. parameters and REGEXTEST behind _xlfn.
  expect(grid.get('E1')?.formula).toBe('_xlfn.LET(_xlpm.x,2,_xlpm.rate,B2,_xlpm.x*_xlpm.rate+3)')
  expect(grid.get('E5')?.formula).toBe('_xlfn.REGEXTEST("abc","^a")')
})

// docs/spec/ai.md, sheet check: an error only the local engine computes is a warning
it('sheet check warns, not errs, on an error only the local engine computes', async () => {
  const file = await engineGapBook()
  // an unrelated edit leaves SUM(Jan:Feb!A2) without Excel's result; behind IFERROR the
  // engine's #VALUE! becomes a division by zero Excel never computes
  await apply(file, [
    { op: 'setCell', sheet: 'Summary', address: 'H9', value: 1 },
    { op: 'setCell', sheet: 'Summary', address: 'H10', value: '=1/IFERROR(SUM(Jan:Feb!A2),0)' },
    { op: 'setCell', sheet: 'Summary', address: 'H11', value: '=1/0' },
  ])
  const r = await run(['sheet', 'check', file, '--json'])
  const issues = r.json().detail.issues as { code: string; level: string; path: string }[]
  const levels = Object.fromEntries(
    issues.filter((i) => i.code === 'formula_error').map((i) => [i.path, i.level]),
  )
  expect(levels['Summary!H10']).not.toBe('error')
  expect(levels['Summary!H11']).toBe('error')
  for (const [path, level] of Object.entries(levels))
    if (path !== 'Summary!H11') expect(level, path).toBe('warning')
})

it('sheet check does not take a result that hides what the engine cannot compute', async () => {
  const file = await book(tempDir(), [[1], [2]])
  const formulas = {
    C1: '=IFERROR(AGGREGATE(9,0,A1:A2*1),0)',
    C2: '=1/IFERROR(AGGREGATE(9,0,A1:A2*1),0)',
    C3: '=1/COUNT(FOOBARFN(A1))',
    C4: '=1/IFERROR(SUM(table:table!A9),0)',
    C5: '=IFERROR(1/A9,0)',
    C6: '=1/A9',
    C7: '=IF(A1=1,"AGGREGATE(9)","Jan:Mar!A1")',
  }
  await apply(
    file,
    Object.entries(formulas).map(([address, formula]) => ({
      op: 'setFormula',
      sheet: 'table',
      address,
      formula,
    })),
  )
  const { issues } = (await run(['sheet', 'check', file, '--json'])).json().detail as {
    issues: { code: string; path: string; context?: string }[]
  }
  const of = (code: string) => issues.filter((i) => i.code === code)
  expect(of('formula_not_evaluated').map((i) => i.context)).toEqual(['C1, C2, C3, C4'])
  expect(of('formula_error').map((i) => i.path)).toEqual(['table!C6'])
})

it('sheet check does not take the result of a formula that reads one the engine cannot compute', async () => {
  const file = await book(tempDir(), [
    [
      1,
      '=IFERROR(AGGREGATE(9,0,A1:A2*1),0)',
      '=1/B1',
      '=IF(B1=5,1,2)',
      '=1/A9',
      '=IF(TRUE,1,B1)',
      '=SUM(A:A)',
    ],
  ])
  const { issues } = (await run(['sheet', 'check', file, '--json'])).json().detail as {
    issues: { code: string; path: string; context?: string }[]
  }
  const of = (code: string) => issues.filter((i) => i.code === code)
  expect(of('formula_not_evaluated').map((i) => i.context)).toEqual(['B1, C1, D1, F1'])
  expect(of('formula_error').map((i) => i.path)).toEqual(['table!E1'])
})

it('sheet check reads runs of adjacent cells, never the rectangle around them', async () => {
  const { rowRuns } = await import('../src/formats/xlsx-formulas')
  expect(
    rowRuns([
      { row: 0, column: 0 },
      { row: 1_048_575, column: 16_383 },
      { row: 0, column: 1 },
      { row: 0, column: 3 },
    ]),
  ).toEqual([
    { startRow: 0, endRow: 0, startColumn: 0, endColumn: 1 },
    { startRow: 0, endRow: 0, startColumn: 3, endColumn: 3 },
    { startRow: 1_048_575, endRow: 1_048_575, startColumn: 16_383, endColumn: 16_383 },
  ])
})

// Codex review 10: one classifier, every part or no write, conversions without their values
it('a column width or a row height keeps every stored value', async () => {
  const file = await engineGapBook()
  const before = formulaCellsOf(await part(file, SUMMARY))
  const detail = await apply(file, [
    { op: 'setColWidth', sheet: 'Jan', column: 'A', widthPx: 120 },
    { op: 'setRowHeight', sheet: 'Summary', row: 2, heightPoints: 30 },
  ])
  expect(detail.cached_values).toBe(true)
  expect(formulaCellsOf(await part(file, SUMMARY))).toEqual(before)
})

// a hidden row changes what SUBTOTAL and AGGREGATE return (Codex review 11)
it('hiding a row leaves every formula without a stored value', async () => {
  const file = await engineGapBook()
  const detail = await apply(file, [
    { op: 'setRowsHidden', sheet: 'Summary', row: 3, hidden: true },
  ])
  expect(detail.cached_values).toBe(false)
  const after = formulaCellsOf(await part(file, SUMMARY))
  expect(after.length).toBeGreaterThan(0)
  for (const c of after) expect(c).not.toMatch(/<v[\s/>]/)
})

it('a mis-cased worksheet entry never keeps a stale value on apply', async () => {
  // Q1 Summary (sheet4.xml) stored as Sheet4.xml, its relationship unchanged; E8 is
  // SUM(January:March!B8), 251307 in Excel
  const file = join(tempDir(), 'q1.xlsx')
  const zip = await JSZip.loadAsync(
    readFileSync(join(__dirname, '../../../fixtures/sheets/07-multi-sheets-hidden-tabs.xlsx')),
  )
  const summary = await zip.file('xl/worksheets/sheet4.xml')!.async('uint8array')
  zip.remove('xl/worksheets/sheet4.xml')
  zip.file('xl/worksheets/Sheet4.xml', summary)
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
  const ops = join(tempDir(), 'ops.json')
  writeFileSync(ops, JSON.stringify([{ op: 'setCell', sheet: 'January', address: 'B8', value: 6 }]))
  const result = await run(['sheet', 'apply', file, '--ops', ops, '--json'])
  expect(result.code).toBe(0)
  // parts are found in any letter case: the file has the one part, under its relationship's name
  const saved = await JSZip.loadAsync(readFileSync(file))
  expect(Object.keys(saved.files).filter((name) => /sheet4/i.test(name))).toEqual([
    'xl/worksheets/sheet4.xml',
  ])
  expect((await cells(file, 'xl/worksheets/sheet4.xml')).get('E8')).toEqual({
    formula: 'SUM(January:March!B8)',
    value: null,
  })
})

/** A one-sheet ODS: A1 = 5 and B1 = of:=[.A1]*2 storing an old 2. */
async function staleOds(file: string) {
  const zip = new JSZip()
  zip.file('mimetype', 'application/vnd.oasis.opendocument.spreadsheet', { compression: 'STORE' })
  zip.file(
    'content.xml',
    '<?xml version="1.0" encoding="UTF-8"?>' +
      '<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"' +
      ' xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"' +
      ' xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"' +
      ' xmlns:of="urn:oasis:names:tc:opendocument:xmlns:of:1.2" office:version="1.2">' +
      '<office:body><office:spreadsheet><table:table table:name="Sheet1"><table:table-row>' +
      '<table:table-cell office:value-type="float" office:value="5"><text:p>5</text:p></table:table-cell>' +
      '<table:table-cell table:formula="of:=[.A1]*2" office:value-type="float" office:value="2"><text:p>2</text:p></table:table-cell>' +
      '</table:table-row></table:table></office:spreadsheet></office:body></office:document-content>',
  )
  zip.file(
    'META-INF/manifest.xml',
    '<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">' +
      '<manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/>' +
      '<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>',
  )
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
}

it("an ODS converted to xlsx has the engine's value, not its own", async () => {
  const dir = tempDir()
  const ods = join(dir, 'old.ods')
  const out = join(dir, 'old.xlsx')
  await staleOds(ods)
  const result = await run(['convert', ods, out, '--json'])
  expect(result.code, result.stdout).toBe(0)
  expect(result.json().detail).toMatchObject({ engine_values: 1, formulas_without_value: 0 })
  const grid = await cells(out, 'xl/worksheets/sheet1.xml')
  expect(grid.get('A1')).toEqual({ value: 5 })
  expect(grid.get('B1')).toEqual({ formula: 'A1*2', value: 10 })
  expect(await part(out, 'xl/workbook.xml')).toMatch(FULL_CALC)
})

it('a formula that hides an engine gap, or reads one that does, gets no value', async () => {
  const dir = tempDir()
  const rows = [
    [
      1,
      '=IFERROR(AGGREGATE(9,0,A1:A1*1),"none")',
      '=B1&"!"',
      '=IF(COUNTA(B:C)>0,1,2)',
      '=IFERROR(LEN("_x0041_"),0)',
      '=E1+1',
    ],
    [
      2,
      '=SUM(A1:A2)',
      '=IFERROR(1/0,B2)',
      '=SUM(INDIRECT("B1"),1)',
      '=IFERROR(CELL("filename"),"x")',
      '=1/0',
    ],
  ]
  const spec = join(dir, 'rows.json')
  writeFileSync(spec, JSON.stringify(rows))
  const file = join(dir, 'gaps.xlsx')
  const made = await run(['create', '--type', 'xlsx', '--from', spec, '--out', file, '--json'])
  expect(made.code, made.stdout).toBe(0)
  const grid = await cells(file, 'xl/worksheets/sheet1.xml')
  for (const ref of ['B1', 'C1', 'D1', 'E1', 'F1', 'D2', 'E2'])
    expect(grid.get(ref), ref).toMatchObject({ value: null })
  expect(grid.get('B2')).toMatchObject({ value: 3 })
  expect(grid.get('C2')).toMatchObject({ value: 3 })
})

// Codex review 12: the legacy converter writes through the open-file guard
it('an ODS converted over a workbook open in the app is refused and writes nothing', async () => {
  const app = await startFakeApp()
  try {
    const dir = app.env.GLADOFFICE_HOME!
    const ods = join(dir, 'old.ods')
    const out = join(dir, 'open.xlsx')
    await staleOds(ods)
    writeFileSync(out, 'open')
    app.openTabs = (asked) =>
      asked === realpathSync(out)
        ? [{ pageId: 'p1', tabId: 't1', title: 'open.xlsx', dirty: true }]
        : []
    const result = await run(['convert', ods, out, '--force', '--json'], { env: app.env })
    expect(result.json()).toMatchObject({ status: 'error', code: 'file_open_in_app' })
    expect(readFileSync(out, 'utf8')).toBe('open')
  } finally {
    await app.close()
  }
})

it("a gladsheet with a stale cache sidecar converts with the engine's values", async () => {
  const dir = tempDir()
  const file = await book(dir, [[5, '=A1*2']])
  await storeResults(file, 'xl/worksheets/sheet1.xml', { B1: 99 })
  const { xlsxToGladsheet, packGladsheet } = await import('@gladoffice/gladsheet')
  const files = xlsxToGladsheet(new Uint8Array(readFileSync(file)), { cache: true })
  expect([...files.keys()].some((name) => name.startsWith('cache/'))).toBe(true)
  const glad = join(dir, 'book.gladsheet')
  writeFileSync(glad, packGladsheet(files))
  const out = join(dir, 'back.xlsx')
  const result = await run(['convert', glad, '--to', 'xlsx', '--out', out, '--json'])
  expect(result.code, result.stdout).toBe(0)
  expect(result.json().detail).toMatchObject({ cached_values: false, engine_values: 1 })
  expect((await cells(out, 'xl/worksheets/sheet1.xml')).get('B1')).toEqual({
    formula: 'A1*2',
    value: 10,
  })
  // a style-only apply to an xlsx: the source is converted, whatever the ops (Codex review 11)
  const ops = join(dir, 'ops.json')
  writeFileSync(
    ops,
    JSON.stringify([{ op: 'formatRange', sheet: 'table', range: 'A1', format: { bold: true } }]),
  )
  const styled = join(dir, 'styled.xlsx')
  const applied = await run(['sheet', 'apply', glad, '--ops', ops, '--out', styled, '--json'])
  expect(applied.code, applied.stdout).toBe(0)
  expect(applied.json().detail).toMatchObject({ cached_values: false, engine_values: 1 })
  expect((await cells(styled, 'xl/worksheets/sheet1.xml')).get('B1')).toEqual({
    formula: 'A1*2',
    value: 10,
  })
})

it('CSV keeps 1904 dates through an extension and an edit', async () => {
  const dir = tempDir()
  const file = await book(dir, [[42735]])
  const zip = await JSZip.loadAsync(readFileSync(file))
  const xml = await part(file, 'xl/workbook.xml')
  zip.file(
    'xl/workbook.xml',
    xml
      .replace(/<workbookPr\b[^>]*\/>/, '')
      .replace('<sheets>', '<workbookPr date1904="true"/><sheets>')
      .replace(
        '</workbook>',
        '<extLst><ext uri="test" xmlns:x15="http://schemas.microsoft.com/office/spreadsheetml/2010/11/main"><x15:workbookPr chartTrackingRefBase="1"/></ext></extLst></workbook>',
      ),
  )
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  await apply(file, [
    { op: 'formatRange', range: 'A1:A2', format: { numberFormat: 'yyyy-mm-dd' } },
    { op: 'setCell', address: 'A2', value: 42736 },
  ])
  const out = join(dir, 'dates.csv')
  expect((await run(['convert', file, '--to', 'csv', '--out', out])).code).toBe(0)
  expect(readFileSync(out, 'utf8').trim().split(/\r?\n/)).toEqual(['2021-01-01', '2021-01-02'])
})

it('an edit computes named table totals and leaves no old result of other names', async () => {
  const file = await book(tempDir(), [['Amount', '=Revenue*2', '=OtherTotal'], [10], [15]])
  await apply(file, [
    { op: 'addTable', range: 'A1:A3', name: 'Sales' },
    { op: 'addDefinedName', name: 'Revenue', ref: 'SUM(Sales[Amount])' },
    { op: 'addDefinedName', name: 'OtherTotal', ref: 'AGGREGATE(9,0,Sales[Amount])' },
  ])
  const zip = await JSZip.loadAsync(readFileSync(file))
  const workbook = 'xl/workbook.xml'
  zip.file(
    workbook,
    (await part(file, workbook)).replace(
      '<definedName name="Revenue"',
      '<definedName name="Revenue">table!$A$2</definedName><definedName localSheetId="0" name="Revenue"',
    ),
  )
  const path = 'xl/worksheets/sheet1.xml'
  zip.file(
    path,
    (await part(file, path))
      .replace('<f>Revenue*2</f>', '$&<v>50</v>')
      .replace('<f>OtherTotal</f>', '$&<v>25</v>'),
  )
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  await apply(file, [{ op: 'setCell', address: 'A2', value: 20 }])
  const saved = await cells(file, path)
  expect.soft(saved.get('B1')).toEqual({ formula: 'Revenue*2', value: null })
  expect.soft(saved.get('C1')).toEqual({ formula: 'OtherTotal', value: null })
  const read = await run(['sheet', 'read', file, '--range', 'B1:C1', '--json'])
  expect(read.json().detail.rows).toEqual([[70, '#NAME?']])
})

it('an edit computes names that calculate with constants, fixed cells and totals', async () => {
  const file = await book(tempDir(), [
    [
      'Amount',
      '=A2*VatRate',
      '=Gross+1',
      '=ROUND(Share,2)',
      '=VatText&"!"',
      '=IFERROR(Doubled,0)',
      '=IFERROR(LET(x,2,x*VatRate),0)',
    ],
    [10],
    [30],
  ])
  await apply(file, [
    { op: 'addDefinedName', name: 'VatRate', ref: '0.2' },
    { op: 'addDefinedName', name: 'Gross', ref: 'SUM(table!$A$2:$A$3)*1.2' },
    { op: 'addDefinedName', name: 'Share', ref: 'table!$A$2/SUM(table!$A:$A)' },
    { op: 'addDefinedName', name: 'VatText', ref: '"VAT"' },
    { op: 'addDefinedName', name: 'Doubled', ref: 'table!$A$2:$A$3*2' },
  ])
  await apply(file, [{ op: 'setCell', address: 'A2', value: 20 }])
  const saved = await cells(file, 'xl/worksheets/sheet1.xml')
  expect(saved.get('B1')?.formula).toBe('A2*VatRate')
  const read = await run(['sheet', 'read', file, '--range', 'B1:G1', '--json'])
  expect(read.json().detail.rows).toEqual([[4, 61, 0.4, 'VAT!', '#NAME?', 0.4]])
  // F1's name holds a range outside a total: no result, not the 0 of its IFERROR
  const asked = new Map([['table', [1, 2, 3, 4, 5, 6].map((column) => ({ row: 0, column }))]])
  const found = (await computeFormulaCells(file, asked)).get('table')!
  const counts = [1, 2, 3, 4, 5, 6].map((column) => !!found.get(`0|${column}`))
  expect(counts).toEqual([true, true, true, true, false, true])
})

it('the cells two references share and the areas of a union are computed', async () => {
  const file = await book(tempDir(), [
    [1, 2, '=SUM(A1:B3 A2:B2)', '=SUM(First Second)', '=IFERROR(A1 B2,"none")'],
    [3, 4, '=AREAS((A1:B2,B3))', '=SUM(A1:A3 (A2,A3))'],
    [5, 6],
  ])
  await apply(file, [
    { op: 'addDefinedName', name: 'First', ref: 'table!$A$1:$A$3' },
    { op: 'addDefinedName', name: 'Second', ref: 'table!$2:$2' },
  ])
  const path = 'xl/worksheets/sheet1.xml'
  await apply(file, [
    { op: 'setCell', address: 'A2', value: 30 },
    { op: 'setCell', address: 'C3', value: '=A1:B3 B:B 3:3' },
  ])
  const saved = await cells(file, path)
  expect(saved.get('C1')?.formula).toBe('SUM(A1:B3 A2:B2)')
  expect(saved.get('C3')?.formula).toBe('A1:B3 B:B 3:3')
  // a union crossed by a reference is left to Excel
  expect(saved.get('D2')).toEqual({ formula: 'SUM(A1:A3 (A2,A3))', value: null })
  const read = await run(['sheet', 'read', file, '--range', 'C1:E3', '--json'])
  expect(read.json().detail.rows).toMatchObject([
    [34, 30, 'none'],
    [2, null, null],
    [6, null, null],
  ])
  await apply(file, [{ op: 'convertToValues', range: 'C2' }])
  expect((await cells(file, path)).get('C2')).toMatchObject({ value: 2 })
})

it('convertToValues takes the results of functions that need arguments', async () => {
  const typed: [formula: string, value: string][] = [
    ['=AREAS(A1:B2)', '1'],
    ['=IF(A1=1,XMATCH(2,A1:A2),0)', '2'],
    ['=REPLACE("abcd",2,1,"x")', 'axcd'],
    ['=PROPER("ab c")', 'Ab C'],
    ['=PERMUT(4,2)', '12'],
    ['=NUMBERVALUE("1,5",",",".")', '1.5'],
    ['=SERIESSUM(2,0,1,A1:A2)', '5'],
  ]
  const file = await book(
    tempDir(),
    typed.map(([formula], row) => [row + 1, null, formula]),
  )
  await apply(file, [{ op: 'convertToValues', range: 'C1:C7' }])
  const read = await run(['sheet', 'read', file, '--range', 'C1:C7', '--json'])
  expect(read.json().detail.rows.map(([value]: unknown[]) => String(value))).toEqual(
    typed.map(([, value]) => value),
  )
  const saved = await cells(file, 'xl/worksheets/sheet1.xml')
  expect(typed.filter((_, at) => saved.get(`C${at + 1}`)?.formula)).toEqual([])
})

it('sheet read names held 3D cells and keeps stored results', async () => {
  const file = await book(tempDir(), [
    [1, '=COUNT(table:Last!A1)', '=SUM(table:Last!A1)', '=STDEV(A1:A2)'],
    [2],
  ])
  await apply(file, [
    { op: 'addSheet', name: 'Middle' },
    { op: 'addSheet', name: 'Last' },
    { op: 'setCell', sheet: 'Middle', address: 'A1', value: 25 },
    { op: 'setCell', sheet: 'Last', address: 'A1', value: 5 },
  ])
  const zip = await JSZip.loadAsync(readFileSync(file))
  const path = 'xl/worksheets/sheet1.xml'
  const xml = await zip.file(path)!.async('string')
  zip.file(path, xml.replace('COUNT(table:Last!A1)</f>', 'COUNT(table:Last!A1)</f><v>3</v>'))
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  const read = await run(['sheet', 'read', file, '--range', 'B1:C1', '--json'])
  expect(read.json().detail.rows).toEqual([[3, null]])
  expect(messages(read.json().warnings, 'formula_not_evaluated')).toMatch(/B1.*C1/)
  await apply(file, [{ op: 'setCell', address: 'A2', value: 3 }])
  expect((await cells(file, path)).get('D1')?.formula).toBe('STDEV(A1:A2)')
})

it('sheet read leaves a formula the engine cannot read blank and names it', async () => {
  const file = await book(tempDir(), [[1, 2, '=SUM((A1,B1))', '=A1+B1']])
  const read = await run(['sheet', 'read', file, '--range', 'C1:D1', '--json'])
  expect(read.json().detail.rows).toEqual([[null, 3]])
  expect(messages(read.json().warnings, 'formula_not_evaluated')).toMatch(/^C1:/)
})

it('sheet check accepts a relative name in a calculated workbook', async () => {
  const file = await book(tempDir(), [[7.5], [8, '=HOURS_PER_DAY*7.5']])
  await apply(file, [{ op: 'addDefinedName', name: 'HOURS_PER_DAY', ref: 'table!$A1' }])
  const result = await run(['sheet', 'check', file, '--json'])
  expect(result.json().detail.issues.map((issue: { code: string }) => issue.code)).not.toContain(
    'formula_not_evaluated',
  )
})

it('convertToValues freezes YEAR in a 1904 workbook', async () => {
  const file = join(tempDir(), 'timesheet.xlsx')
  writeFileSync(
    file,
    readFileSync(new URL('../../../fixtures/sheets/30-date-system-1904.xlsx', import.meta.url)),
  )
  await apply(file, [
    { op: 'setFormula', sheet: 'Timesheet', address: 'H1', formula: '=YEAR(43100)' },
  ])
  await apply(file, [{ op: 'convertToValues', sheet: 'Timesheet', range: 'H1' }])
  expect((await cells(file, 'xl/worksheets/sheet1.xml')).get('H1')).toEqual({ value: 2022 })
})

it('a new workbook leaves what the engine cannot compute without a value', async () => {
  const dir = tempDir()
  const input = join(dir, 'input.json')
  const file = join(dir, 'gap.xlsx')
  const rows = [
    [3, '=IFERROR(AGGREGATE(9,0,A1:A2*1),0)'],
    [5, '=B1+1'],
    [null, '=SUM(A1:A2)'],
    // the literal text _x0041_, which the file writes as _x005F_x0041_
    [null, '="_x0041_"'],
  ]
  writeFileSync(input, JSON.stringify({ sheets: [{ name: 'Data', rows }] }))
  const made = await run(['create', '--type', 'xlsx', '--from', input, '--out', file, '--json'])
  expect(made.json().detail).toMatchObject({ engine_values: 1, formulas_without_value: 3 })
  const sheet = await part(file, 'xl/worksheets/sheet1.xml')
  expect(sheet).toContain('<f>SUM(A1:A2)</f><v>8</v>')
  expect(sheet).toContain('<f>B1+1</f></c>')
  expect(sheet).toMatch(/"_x005F_x0041_"<\/f><\/c>|&quot;_x005F_x0041_&quot;<\/f><\/c>/)
  const read = await run(['sheet', 'read', file, '--range', 'B4', '--json'])
  expect(read.json().detail.formulas).toEqual({ B4: '="_x0041_"' })
})

it('a new workbook has 0 for a circle, and no value beside a text with an escape', async () => {
  const dir = tempDir()
  const make = async (name: string, rows: unknown[][]) => {
    const input = join(dir, `${name}.json`)
    const file = join(dir, `${name}.xlsx`)
    writeFileSync(input, JSON.stringify({ sheets: [{ name: 'Data', rows }] }))
    const made = await run(['create', '--type', 'xlsx', '--from', input, '--out', file, '--json'])
    return made.json().detail
  }
  const circle = await make('circle', [['=A1+1', '=IFERROR(A1,99)', '=1+1']])
  expect(circle).toMatchObject({ engine_values: 3, formulas_without_value: 0 })
  const text = await make('text', [['_x0041_', '=LEN(A1)']])
  expect(text).toMatchObject({ engine_values: 0, formulas_without_value: 1 })
})
