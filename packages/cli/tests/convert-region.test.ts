// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Region formats (owner decision, 2026-12-07)
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { expect, it, vi } from 'vitest'
import { XlsxEngineClient } from '../src/formats/xlsx-engine'
import { run, tempDir } from './helpers'
import { book } from './xlsx-helpers'

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

/** One row: a short date (builtin 14), 1234.5 under builtin 4, a [$-F800] long date. */
async function workbook(path: string): Promise<void> {
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
  )
  zip.file(
    '_rels/.rels',
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  )
  zip.file(
    'xl/workbook.xml',
    `<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
  )
  zip.file(
    'xl/styles.xml',
    `<styleSheet xmlns="${NS}"><numFmts count="1"><numFmt numFmtId="164" formatCode="[$-F800]dddd, mmmm dd, yyyy"/></numFmts><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf/><xf numFmtId="14" applyNumberFormat="1"/><xf numFmtId="4" applyNumberFormat="1"/><xf numFmtId="164" applyNumberFormat="1"/></cellXfs></styleSheet>`,
  )
  zip.file(
    'xl/worksheets/sheet1.xml',
    `<worksheet xmlns="${NS}"><sheetData><row r="1"><c r="A1" s="1"><v>42438</v></c><c r="B1" s="2"><v>1234.5</v></c><c r="C1" s="3"><v>42438</v></c></row></sheetData></worksheet>`,
  )
  writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer' }))
}

it('convert --region shows dates and numbers as that region does', async () => {
  const dir = tempDir()
  const book = join(dir, 'book.xlsx')
  await workbook(book)
  const csv = async (...flags: string[]) => {
    const out = join(dir, 'out.csv')
    const r = await run([
      'convert',
      book,
      '--to',
      'csv',
      '--formatted',
      '--out',
      out,
      '--force',
      ...flags,
    ])
    expect(r.code, r.stderr).toBe(0)
    return readFileSync(out, 'utf8').slice(1).trim()
  }
  expect(await csv()).toBe('3/9/2016,"1,234.50","Wednesday, March 9, 2016"')
  // a decimal-comma region writes semicolons, as Excel does there (owner, 2026-12-09)
  expect(await csv('--region', 'DE')).toBe('9.3.2016;1.234,50;"Mittwoch, 9. März 2016"')
  // the next run without the flag is en-US again (one MCP server runs many)
  expect(await csv()).toBe('3/9/2016,"1,234.50","Wednesday, March 9, 2016"')
  const bad = await run(['convert', book, '--to', 'csv', '--force', '--region', 'Germany'])
  expect(bad.code).not.toBe(0)
})

it('convert --region writes an uncached formula by its format', async () => {
  const dir = tempDir()
  // `create` stores the formula without its value
  const source = await book(dir, [[1234.5, '=A1/4']])
  const out = join(dir, 'out.csv')
  const r = await run(['convert', source, '--to', 'csv', '--out', out, '--force', '--region', 'DE'])
  expect(r.code, r.stderr).toBe(0)
  expect(readFileSync(out, 'utf8').slice(1).trim()).toBe('1234,5;308,625')
})

it('concurrent conversions keep their own regions', async () => {
  const dir = tempDir()
  const source = join(dir, 'book.xlsx')
  await workbook(source)
  const csv = async (name: string, ...flags: string[]) => {
    const out = join(dir, name)
    const r = await run([
      'convert',
      source,
      '--to',
      'csv',
      '--formatted',
      '--out',
      out,
      '--force',
      ...flags,
    ])
    expect(r.code, r.stderr).toBe(0)
    return readFileSync(out, 'utf8').slice(1).trim()
  }
  const [de, us, fr] = await Promise.all([
    csv('de.csv', '--region', 'DE'),
    csv('us.csv'),
    csv('fr.csv', '--region', 'FR'),
  ])
  expect(de).toBe('9.3.2016;1.234,50;"Mittwoch, 9. März 2016"')
  expect(us).toBe('3/9/2016,"1,234.50","Wednesday, March 9, 2016"')
  expect(fr).toMatch(/^09\/03\/2016;1\s234,50;mercredi 9 mars 2016$/)
})

it('a German CSV and a US HTML converted at once keep their own regions', async () => {
  const dir = tempDir()
  const source = join(dir, 'book.xlsx')
  await workbook(source)
  const convert = async (to: string, ...flags: string[]) => {
    const out = join(dir, `out-${to}-${flags.length}.${to}`)
    const r = await run(['convert', source, '--to', to, '--out', out, '--force', ...flags])
    expect(r.code, r.stderr).toBe(0)
    return readFileSync(out, 'utf8')
  }
  for (let round = 0; round < 3; round++) {
    const [de, html] = await Promise.all([
      convert('csv', '--formatted', '--region', 'DE'),
      convert('html'),
    ])
    expect(de.slice(1).trim()).toBe('9.3.2016;1.234,50;"Mittwoch, 9. März 2016"')
    expect(html).toContain('1,234.50')
  }
})

it('convert --region reads a CSV as that region writes it', async () => {
  const dir = tempDir()
  const source = join(dir, 'de.csv')
  writeFileSync(
    source,
    'Datum;Preis;Menge;IP;ID;Code;Betrag\r\n09.03.2016;1.234,50;1,5;192.168.1.1;123456789012345678;007;1.234,50 €\r\n',
  )
  const back = async (...flags: string[]) => {
    const book = join(dir, 'de.xlsx')
    const out = join(dir, 'back.csv')
    const made = await run(['convert', source, '--to', 'xlsx', '--out', book, '--force', ...flags])
    expect(made.code, made.stderr).toBe(0)
    const r = await run([
      'convert',
      book,
      '--to',
      'csv',
      '--formatted',
      '--out',
      out,
      '--force',
      ...flags,
    ])
    expect(r.code, r.stderr).toBe(0)
    return readFileSync(out, 'utf8').slice(1).trim().split('\r\n')[1]
  }
  // the date keeps its short date; the IP address and the long ID stay text
  expect(await back('--region', 'DE')).toBe(
    '9.3.2016;1.234,50;1,5;192.168.1.1;123456789012345678;007;1.234,50 €',
  )
  // en-US writes none of them so
  expect(await back()).toBe(
    '09.03.2016,"1.234,50","1,5",192.168.1.1,123456789012345678,007,"1.234,50 €"',
  )
})

it('--region US reads a CSV as the United States write it, no region leaves its dates text', async () => {
  const dir = tempDir()
  const source = join(dir, 'us.csv')
  writeFileSync(source, 'Date,Price,Code\r\n12/31/2026,"1,234.56",007\r\n')
  const back = async (...flags: string[]) => {
    const book = join(dir, 'us.xlsx')
    const made = await run(['convert', source, '--to', 'xlsx', '--out', book, '--force', ...flags])
    expect(made.code, made.stderr).toBe(0)
    const read = await run(['sheet', 'read', book, '--json'])
    return read.json().detail.rows[1]
  }
  expect(await back('--region', 'US')).toEqual([46387, 1234.56, '007'])
  // the next run without the flag keeps the dates (one MCP server runs many)
  expect(await back()).toEqual(['12/31/2026', 1234.56, '007'])
})

it('a CSV read without a region has the numbers en-US writes', async () => {
  const dir = tempDir()
  const source = join(dir, 'us.csv')
  const book = join(dir, 'us.xlsx')
  writeFileSync(
    source,
    '"1,234",$5.50,"(1,234)",-$5.50,($5.50),12%\r\n"1,23",007,3/9/2016,(555) 123-4567,a,b\r\n',
  )
  const rows = [
    [1234, 5.5, -1234, -5.5, -5.5, 0.12],
    ['1,23', '007', '3/9/2016', '(555) 123-4567', 'a', 'b'],
  ]
  const read = async (file: string) =>
    (await run(['sheet', 'read', file, '--json'])).json().detail.rows
  expect(await read(source)).toEqual(rows)
  const made = await run(['convert', source, '--to', 'xlsx', '--out', book])
  expect(made.code, made.stderr).toBe(0)
  expect(await read(book)).toEqual(rows)
})

// spreadsheet.md, CSV delimiter (owner decision, 2026-12-08)
it('convert --delimiter pins the CSV delimiter', async () => {
  const dir = tempDir()
  const source = join(dir, 'pairs.csv')
  writeFileSync(source, '1,5\r\n2,25\r\n')
  const back = async (...flags: string[]) => {
    const book = join(dir, 'pairs.xlsx')
    const out = join(dir, 'back.csv')
    const made = await run(['convert', source, '--to', 'xlsx', '--out', book, '--force', ...flags])
    expect(made.code, made.stderr).toBe(0)
    const r = await run(['convert', book, '--to', 'csv', '--out', out, '--force', ...flags])
    expect(r.code, r.stderr).toBe(0)
    return readFileSync(out, 'utf8').slice(1).trim()
  }
  // ambiguous: Germany reads one column of decimals, en-US two columns
  // (written back with Germany's semicolon: one column of decimals, two columns of integers)
  expect(await back('--region', 'DE')).toBe('1,5\r\n2,25')
  expect(await back()).toBe('1,5\r\n2,25')
  expect(await back('--region', 'DE', '--delimiter', 'comma')).toBe('1;5\r\n2;25')
  expect(await back('--delimiter', 'semicolon')).toBe('"1,5"\r\n"2,25"')
  // Germany splits integers at the comma
  writeFileSync(source, '1,2,3\r\n')
  expect(await back('--region', 'DE')).toBe('1;2;3')
  const bad = await run(['convert', source, '--to', 'xlsx', '--force', '--delimiter', 'pipe'])
  expect(bad.code).not.toBe(0)
  // sheet read takes the same choice
  writeFileSync(source, '1,5\r\n2,25\r\n')
  const read = async (...flags: string[]) =>
    (await run(['sheet', 'read', source, '--json', ...flags])).json().detail.rows
  expect(await read()).toEqual([
    [1, 5],
    [2, 25],
  ])
  expect(await read('--delimiter', 'semicolon')).toEqual([['1,5'], ['2,25']])
})

// spreadsheet.md, CSV decimal separator (owner decision, 2026-12-08)
it('convert --decimal reads the chosen decimal', async () => {
  const dir = tempDir()
  const source = join(dir, 'prices.csv')
  writeFileSync(source, '1,5;1.234,5\r\n')
  const read = async (...flags: string[]) =>
    (await run(['sheet', 'read', source, '--json', ...flags])).json().detail.rows
  expect(await read()).toEqual([['1,5', '1.234,5']])
  expect(await read('--decimal', 'comma')).toEqual([[1.5, 1234.5]])
  expect(await read('--decimal', 'point')).toEqual([['1,5', '1.234,5']])
  const book = join(dir, 'prices.xlsx')
  const made = await run([
    'convert',
    source,
    '--to',
    'xlsx',
    '--out',
    book,
    '--force',
    '--decimal',
    'comma',
  ])
  expect(made.code, made.stderr).toBe(0)
  expect((await run(['sheet', 'read', book, '--json'])).json().detail.rows).toEqual([[1.5, 1234.5]])
  const bad = await run(['convert', source, '--to', 'xlsx', '--force', '--decimal', 'dot'])
  expect(bad.code).not.toBe(0)
})

it('sheet read keeps en-US during a German conversion', async () => {
  const dir = tempDir()
  const csv = join(dir, 'prices.csv')
  const xlsx = join(dir, 'prices.xlsx')
  writeFileSync(csv, 'Price;Date\n1,5;09.03.2016\n')
  let opened!: () => void
  const started = new Promise<void>((resolve) => {
    opened = resolve
  })
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const { openCsv } = XlsxEngineClient.prototype
  const opening = vi
    .spyOn(XlsxEngineClient.prototype, 'openCsv')
    .mockImplementationOnce(async function (this: XlsxEngineClient, ...args) {
      opened()
      await held
      return openCsv.apply(this, args)
    })
  const conversion = run(['convert', csv, '--to', 'xlsx', '--out', xlsx, '--region', 'DE'])
  try {
    await started
    const read = await run(['sheet', 'read', csv, '--json'])
    expect(read.json().detail.rows[1]).toEqual(['1,5', '09.03.2016'])
  } finally {
    release()
    opening.mockRestore()
    expect((await conversion).code).toBe(0)
  }
  expect((await run(['sheet', 'read', xlsx, '--json'])).json().detail.rows[1]).toEqual([1.5, 42438])
})
