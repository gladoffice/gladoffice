// SPDX-License-Identifier: Apache-2.0
import { chmodSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'
import { book, cells, part } from './xlsx-helpers'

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

it('sheet apply recalculates existing and cross-sheet dependent formula caches', async () => {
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
  const detail = await apply(file, [{ op: 'setCell', sheet: 'Sales', address: 'B2', value: 10 }])
  expect(detail).toMatchObject({ formulas: 0, cached_values: true })
  // Inspect stored <v> directly: a reader's on-demand recalc could conceal stale caches.
  expect((await cells(file, 'xl/worksheets/sheet1.xml')).get('B4')).toEqual({
    formula: 'SUM(B2:B3)',
    value: 15,
  })
  const summary = await cells(file, 'xl/worksheets/sheet2.xml')
  expect(summary.get('A1')).toEqual({ formula: 'Sales!B4*2', value: 30 })
  expect(summary.get('B1')).toEqual({ formula: 'A1+1', value: 31 })
})

it('sheet apply refreshes formula caches after row shifts and sheet renames', async () => {
  const file = await book(tempDir(), [
    ['input', 'twice'],
    [2, '=A2*2'],
  ])
  const detail = await apply(file, [
    { op: 'insertRows', sheet: 'table', row: 1, count: 1 },
    { op: 'renameSheet', sheet: 'table', name: 'Data' },
    { op: 'setCell', sheet: 'Data', address: 'A3', value: 10 },
  ])
  expect(detail.cached_values).toBe(true)
  const grid = await cells(file, 'xl/worksheets/sheet1.xml')
  expect(grid.get('B3')).toEqual({ formula: 'A3*2', value: 20 })
  expect(grid.get('B2')).toEqual({ value: 'twice' })
})

it('sheet apply keeps a literal replacement and recalculates its dependents', async () => {
  const file = await book(tempDir(), [[2, '=A1*2', '=B1+1']])
  await apply(file, [{ op: 'setCell', sheet: 'table', address: 'B1', value: 10 }])
  const grid = await cells(file, 'xl/worksheets/sheet1.xml')
  expect(grid.get('B1')).toEqual({ value: 10 })
  expect(grid.get('C1')).toEqual({ formula: 'B1+1', value: 11 })
})

it('sheet apply clears stale caches for unsupported dependent formulas', async () => {
  // a stored error is no result to keep (a stored number is: the tests below)
  const file = await book(tempDir(), [[2, '=GLADOFFICE_UNKNOWN(A1)']])
  const zip = await JSZip.loadAsync(readFileSync(file))
  const name = 'xl/worksheets/sheet1.xml'
  zip.file(
    name,
    (await zip.file(name)!.async('string')).replace(
      /<c r="B1"([^>]*)>([\s\S]*?)<\/c>/,
      (_all, attrs: string, body: string) =>
        `<c r="B1"${attrs.replace(/\s+t="[^"]*"/, '')} t="e">${body.replace(/<v>[\s\S]*?<\/v>/, '')}<v>#NAME?</v></c>`,
    ),
  )
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  expect((await cells(file, name)).get('B1')?.value).toBe('#NAME?')
  const detail = await apply(file, [{ op: 'setCell', sheet: 'table', address: 'A1', value: 3 }])
  expect(detail.cached_values).toBe(false)
  expect(detail.warnings[0].message).toContain('table!B1')
  expect((await cells(file, name)).get('B1')).toEqual({
    formula: 'GLADOFFICE_UNKNOWN(A1)',
    value: null,
  })
})

it('sheet apply refreshes the caches of shared formula followers', async () => {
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
  const detail = await apply(file, [{ op: 'setCell', sheet: 'table', address: 'A2', value: 10 }])
  expect(detail.cached_values).toBe(true)
  const grid = await cells(file, name)
  expect(grid.get('B1')?.value).toBe(2)
  expect(grid.get('B2')?.value).toBe(20)
  expect(grid.get('B3')?.value).toBe(6)
})

// docs/spec/editors/spreadsheet.md: a workbook with an array formula gets no recomputed result
const DYNAMIC_ARRAY =
  '<c r="B1" cm="1"><f t="array" ref="B1">SUM(IF(A1:A3&gt;1,1,0))</f><v>2</v></c>'
const LEGACY_ARRAY = `<c r="B1"><f t = 'array' ref="B1">SUM(IF(A1:A3&gt;1,1,0))</f><v>2</v></c>`

/** B1 as given (stored 2), C1 `=B1*10` saved without a result, D1 `=A1+1` storing 99. */
async function b1Book(b1: string): Promise<string> {
  const file = await book(tempDir(), [[1, 0, '=B1*10', '=A1+1'], [2], [3]])
  const zip = await JSZip.loadAsync(readFileSync(file))
  const name = 'xl/worksheets/sheet1.xml'
  const xml = (await zip.file(name)!.async('string'))
    .replace(/<c r="B1"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/, b1)
    .replace(/(<c r="C1"[^>]*>[\s\S]*?)<v>[\s\S]*?<\/v>/, '$1')
    .replace(/(<c r="D1"[^>]*>[\s\S]*?)<v>[\s\S]*?<\/v>/, '$1<v>99</v>')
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
  'sheet apply on a workbook with %s formula keeps every stored result, caches none and sets fullCalcOnLoad',
  async (_, b1) => {
    const file = await b1Book(b1)
    const detail = await apply(file, [
      { op: 'setCell', sheet: 'table', address: 'A3', value: 7 },
      { op: 'setFormula', sheet: 'table', address: 'E1', formula: '=A1*2' },
    ])
    expect(detail.cached_values).toBe(false)
    expect(arrayWarnings(detail.warnings)).toHaveLength(1)
    const grid = await cells(file, 'xl/worksheets/sheet1.xml')
    expect(grid.get('A3')?.value).toBe(7)
    expect(grid.get('B1')?.value).toBe(2)
    expect(grid.get('C1')?.value ?? null).toBeNull()
    expect(grid.get('D1')?.value).toBe(99)
    expect(grid.get('E1')).toEqual({ formula: 'A1*2', value: null })
    expect(await part(file, 'xl/workbook.xml')).toMatch(/<calcPr\b[^>]*\bfullCalcOnLoad="1"/)
  },
)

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
  expect(grid.get('D1')).toEqual({ formula: 'A1+1', value: 99 })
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

it('a metadata-only apply on an array workbook still sets fullCalcOnLoad', async () => {
  const file = await b1Book(DYNAMIC_ARRAY)
  const zip = await JSZip.loadAsync(readFileSync(file))
  const workbook = (await zip.file('xl/workbook.xml')!.async('string'))
    .replace(/<calcPr\b[^>]*\/>/, '')
    .replace('</sheets>', '</sheets><calcPr calcId="191029" fullCalcOnLoad="0"/>')
  zip.file('xl/workbook.xml', workbook)
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  const detail = await apply(file, [{ op: 'setDocumentInfo', title: 'Plan' }])
  expect(arrayWarnings(detail.warnings)).toHaveLength(1)
  expect(await part(file, 'xl/workbook.xml')).toMatch(/<calcPr\b[^>]*\bfullCalcOnLoad="1"/)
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
  [
    'x:-prefixed',
    (xml: string) =>
      prefixed(xml.replace('</sheets>', '</sheets><calcPr calcId="191029" fullCalcOnLoad="0"/>')),
  ],
  [
    'x:-prefixed (single-quoted r: binding)',
    (xml: string) =>
      prefixed(
        xml.replace('</sheets>', '</sheets><calcPr calcId="191029" fullCalcOnLoad="0"/>'),
      ).replace(/\sxmlns:r="([^"]*)"/, " xmlns:r='$1'"),
  ],
])(
  'a metadata-only apply on an array workbook writes one fullCalcOnLoad into a %s calcPr',
  async (_, calc) => {
    const file = await b1Book(DYNAMIC_ARRAY)
    await rewritePart(file, 'xl/workbook.xml', (xml) => calc(xml.replace(/<calcPr\b[^>]*\/>/, '')))
    const detail = await apply(file, [{ op: 'setDocumentInfo', title: 'Plan' }])
    expect(arrayWarnings(detail.warnings)).toHaveLength(1)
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
  },
)

it('a metadata-only apply on an array workbook keeps every part deflated', async () => {
  const file = await b1Book(DYNAMIC_ARRAY)
  await apply(file, [{ op: 'setDocumentInfo', title: 'Plan' }])
  // the title set again to the same value: the document-information part is not rewritten
  await rewritePart(file, 'xl/workbook.xml', (xml) =>
    xml
      .replace(/<calcPr\b[^>]*\/>/, '')
      .replace('</sheets>', '</sheets><calcPr fullCalcOnLoad="0"/>'),
  )
  expect(compressionOf(file, 'xl/worksheets/sheet1.xml')).toBe(8)
  await apply(file, [{ op: 'setDocumentInfo', title: 'Plan' }])
  expect(calcPr(await part(file, 'xl/workbook.xml')).flags).toEqual(['"1"'])
  expect(compressionOf(file, 'xl/worksheets/sheet1.xml')).toBe(8)
  expect(compressionOf(file, 'xl/workbook.xml')).toBe(8)
})

it('a metadata-only apply over a formula index too large to check still sets fullCalcOnLoad', async () => {
  const file = await b1Book('<c r="B1"><f>A2</f><v>2</v></c>')
  const rows = Array.from(
    { length: 100_001 },
    (_, i) => `<row r="${i + 10}"><c r="A${i + 10}"><f>1+1</f><v>2</v></c></row>`,
  ).join('')
  await rewritePart(file, 'xl/worksheets/sheet1.xml', (xml) =>
    xml.replace('</sheetData>', `${rows}</sheetData>`).replace(/<dimension [^>]*\/>/, ''),
  )
  await rewritePart(file, 'xl/workbook.xml', (xml) =>
    xml
      .replace(/<calcPr\b[^>]*\/>/, '')
      .replace('</sheets>', '</sheets><calcPr fullCalcOnLoad="0"/>'),
  )
  const detail = await apply(file, [{ op: 'setDocumentInfo', title: 'Plan' }])
  expect(detail.cached_values).toBe(false)
  expect(arrayWarnings(detail.warnings)).toHaveLength(1)
  expect(calcPr(await part(file, 'xl/workbook.xml')).flags).toEqual(['"1"'])
  expect((await cells(file, 'xl/worksheets/sheet1.xml')).get('B1')).toEqual({
    formula: 'A2',
    value: 2,
  })
}, 120_000)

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
  await rewritePart(file, 'xl/worksheets/sheet2.xml', (xml) =>
    xml.replace(
      /<c r="B1"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/,
      '<c r="B1" cm="1"><f t="array" ref="B1">A1*2</f><v>10</v></c>',
    ),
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

it('a workbook without array formulas still recomputes on read and apply', async () => {
  const file = await b1Book('<c r="B1"><f>A2</f><v>2</v></c>')
  const read = await run(['sheet', 'read', file, '--range', 'A1:D1', '--json'])
  expect(read.code, read.stdout).toBe(0)
  expect(read.json().detail.rows[0]).toEqual([1, 2, 20, 99])
  expect(arrayWarnings(read.json().warnings)).toHaveLength(0)
  const detail = await apply(file, [{ op: 'setCell', sheet: 'table', address: 'A3', value: 7 }])
  expect(detail.cached_values).toBe(true)
  expect(arrayWarnings(detail.warnings)).toHaveLength(0)
  const grid = await cells(file, 'xl/worksheets/sheet1.xml')
  expect(grid.get('C1')).toEqual({ formula: 'B1*10', value: 20 })
  expect(grid.get('D1')).toEqual({ formula: 'A1+1', value: 2 })
})

it('sheet apply keeps caches of unsupported formulas that do not depend on the edits', async () => {
  // B1 is independent; D1 depends on the edit through C1
  const file = await book(tempDir(), [
    [2, '=GLADOFFICE_UNKNOWN(5)', '=A1*2', '=GLADOFFICE_UNKNOWN(C1)'],
  ])
  const zip = await JSZip.loadAsync(readFileSync(file))
  const name = 'xl/worksheets/sheet1.xml'
  let xml = await zip.file(name)!.async('string')
  for (const cell of ['B1', 'D1']) {
    xml = xml.replace(
      new RegExp(`(<c r="${cell}"[^>]*>)([\\s\\S]*?)(</c>)`),
      (_all, start, body, end) => `${start}${body.replace(/<v>[\s\S]*?<\/v>/, '')}<v>999</v>${end}`,
    )
  }
  zip.file(name, xml)
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  const detail = await apply(file, [{ op: 'setCell', sheet: 'table', address: 'A1', value: 3 }])
  const grid = await cells(file, name)
  expect(grid.get('B1')).toEqual({ formula: 'GLADOFFICE_UNKNOWN(5)', value: 999 })
  expect(grid.get('C1')).toEqual({ formula: 'A1*2', value: 6 })
  // D1 depends on the edit: its stored result is kept and reported as possibly stale
  expect(grid.get('D1')).toEqual({ formula: 'GLADOFFICE_UNKNOWN(C1)', value: 999 })
  expect(detail.cached_values).toBe(true)
  expect(messages(detail.warnings, 'formulas_not_cached')).toBe('')
  expect(messages(detail.warnings, 'stored_value_kept')).toContain('table!B1')
  expect(messages(detail.warnings, 'stored_value_kept')).not.toContain('table!D1')
  expect(messages(detail.warnings, 'stale_kept_value')).toContain('table!D1')
})

it.skipIf(process.platform === 'win32')("sheet apply keeps the workbook's file mode", async () => {
  const file = await book(tempDir(), [[2, '=A1*2']])
  chmodSync(file, 0o600)
  await apply(file, [{ op: 'setCell', sheet: 'table', address: 'A1', value: 3 }])
  expect(statSync(file).mode & 0o777).toBe(0o600)
})

it('sheet apply reports cached values when only independent unsupported formulas remain', async () => {
  const file = await book(tempDir(), [[2, '=GLADOFFICE_UNKNOWN(5)', 7]])
  const detail = await apply(file, [{ op: 'setCell', sheet: 'table', address: 'C1', value: 8 }])
  expect(detail.cached_values).toBe(true)
  expect(detail.warnings ?? []).toEqual([])
})

for (const scenario of [
  {
    name: 'sheet apply reports coordinate-dependent kept results as stale after inserting rows',
    rows: [[1, '=SUMPRODUCT(ROW(A1:A3))'], [2], [3]],
    cell: 'B1',
    moved: 'B2',
    formula: 'SUMPRODUCT(ROW(A2:A4))',
    op: { op: 'insertRows', sheet: 'table', row: 1, count: 1 },
  },
  {
    name: 'sheet apply reports coordinate-dependent kept results as stale after inserting columns',
    rows: [[1, 2, 3], ['=SUMPRODUCT(COLUMN(A1:C1))']],
    cell: 'A2',
    moved: 'B2',
    formula: 'SUMPRODUCT(COLUMN(B1:D1))',
    op: { op: 'insertCols', sheet: 'table', column: 'A', count: 1 },
  },
]) {
  it(scenario.name, async () => {
    const file = await book(tempDir(), scenario.rows)
    const zip = await JSZip.loadAsync(readFileSync(file))
    const part = 'xl/worksheets/sheet1.xml'
    const xml = await zip.file(part)!.async('string')
    zip.file(
      part,
      xml.replace(
        new RegExp(`(<c r="${scenario.cell}"[^>]*>)([\\s\\S]*?)(</c>)`),
        (_all, start, body, end) => `${start}${body.replace(/<v>[\s\S]*?<\/v>/, '')}<v>6</v>${end}`,
      ),
    )
    writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
    expect((await cells(file, part)).get(scenario.cell)?.value).toBe(6)

    const detail = await apply(file, [scenario.op])
    expect((await cells(file, part)).get(scenario.moved)).toEqual({
      formula: scenario.formula,
      value: 6,
    })
    expect(messages(detail.warnings, 'stale_kept_value')).toContain(`table!${scenario.moved}`)
  })
}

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
              '=AGGREGATE(9,0,A4:A5)',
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
  await storeResults(file, SUMMARY, { A1: 10, B1: 60, C1: 60, D1: 20, E1: 2 })
  return file
}
const SUMMARY = 'xl/worksheets/sheet3.xml'
it("sheet apply keeps Excel's stored result where the engine cannot compute it", async () => {
  const file = await engineGapBook()
  await apply(file, [{ op: 'setCell', sheet: 'Summary', address: 'H9', value: 1 }])
  const grid = await cells(file, SUMMARY)
  expect(grid.get('A1')).toEqual({ formula: 'SUM(Jan:Feb!A2)', value: 10 })
  expect(grid.get('B1')).toEqual({ formula: 'SUM(OFFSET(A5,0,0,-2,1))', value: 60 })
  expect(grid.get('C1')).toEqual({ formula: '_xlfn.AGGREGATE(9,0,A4:A5)', value: 60 })
  expect(grid.get('D1')).toEqual({ formula: 'A1*2', value: 20 })
  // a formula the engine computes is still refreshed
  expect(grid.get('E1')).toEqual({ formula: 'E4+1', value: 2 })
})

it('sheet apply warns which stored values were kept', async () => {
  const file = await engineGapBook()
  const detail = await apply(file, [{ op: 'setCell', sheet: 'Summary', address: 'H9', value: 1 }])
  const kept = messages(detail.warnings, 'stored_value_kept')
  expect(kept).toContain('Summary!A1 (3D reference)')
  expect(kept).toContain('Summary!C1 (a function the engine lacks)')
  expect(kept).toContain('Summary!D1 (#ERROR!)')
  // OFFSET reaches cells its text does not name: any written value may have changed it
  expect(messages(detail.warnings, 'stale_kept_value')).toContain('Summary!B1 (#VALUE!)')
  expect(kept).not.toContain('Summary!E1')
  expect(messages(detail.warnings, 'formulas_not_cached')).toBe('')
  expect(detail.cached_values).toBe(true)
})

it('a kept value whose inputs changed is reported as possibly stale', async () => {
  const file = await engineGapBook()
  const detail = await apply(file, [{ op: 'setCell', sheet: 'Jan', address: 'A2', value: 5 }])
  const stale = messages(detail.warnings, 'stale_kept_value')
  expect(stale).toContain('Summary!A1')
  expect(stale).toContain('Summary!D1')
  expect(messages(detail.warnings, 'stored_value_kept')).not.toContain('Summary!A1')
  const grid = await cells(file, SUMMARY)
  expect(grid.get('A1')?.value).toBe(10)
  expect(grid.get('D1')?.value).toBe(20)
})

it('sheet apply keeps the stored results of formulas over another workbook', async () => {
  const file = join(tempDir(), 'external.xlsx')
  writeFileSync(file, readFileSync(join(__dirname, 'fixtures', 'external-link.xlsx')))
  const part = 'xl/worksheets/sheet1.xml'
  const before = await cells(file, part)
  const detail = await apply(file, [{ op: 'setCell', sheet: 'Sheet1', address: 'H1', value: 1 }])
  const after = await cells(file, part)
  for (const ref of ['A1', 'B1', 'C1', 'D1', 'E1', 'F1'])
    expect(after.get(ref)).toEqual(before.get(ref))
  const kept = messages(detail.warnings, 'stored_value_kept')
  expect(kept).toContain('Sheet1!E1 (reference to another workbook)')
  expect(kept).toContain('Sheet1!B1 (#REF!)')
})

// docs/spec/editors/spreadsheet.md, Formula functions the headless engine adds
it('sheet apply caches the values of the functions the headless engine adds', async () => {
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
  expect(detail.cached_values).toBe(true)
  const grid = await cells(file, 'xl/worksheets/sheet1.xml')
  const values = Object.fromEntries(Object.keys(formulas).map((ref) => [ref, grid.get(ref)?.value]))
  expect(values).toEqual({
    E1: 5,
    E2: 'Example',
    E3: 7,
    E4: 8,
    E5: 1,
    E6: 32,
    E7: 10,
    E8: 0.1,
  })
  // the file stores LET's names as _xlpm. parameters and REGEXTEST behind _xlfn.
  expect(grid.get('E1')?.formula).toBe('_xlfn.LET(_xlpm.x,2,_xlpm.rate,B2,_xlpm.x*_xlpm.rate+3)')
  expect(grid.get('E5')?.formula).toBe('_xlfn.REGEXTEST("abc","^a")')
})
