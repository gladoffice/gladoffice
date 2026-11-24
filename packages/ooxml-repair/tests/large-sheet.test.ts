// SPDX-License-Identifier: Apache-2.0
// A large worksheet's repair (docs/spec/architecture.md, Office compatibility on save):
// rows no rule can change are set aside before the token pass, so a CSV at Excel's row
// limit does not parse 190 MiB of rows on every save.
import { describe, expect, it, vi } from 'vitest'
import { inflateSync, strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

const parsed = vi.hoisted(() => ({ chars: 0 }))
vi.mock('../src/xml', async (importOriginal) => {
  const xml = await importOriginal<typeof import('../src/xml')>()
  return {
    ...xml,
    parse: (source: string) => {
      parsed.chars += source.length
      return xml.parse(source)
    },
  }
})
const { repairPackage, repairXlsx } = await import('../src/index')

const X = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
const plainRow = (r: number) =>
  `<row r="${r}" spans="1:3"><c r="A${r}"><v>${r * 256}</v></c><c r="B${r}" t="s"><v>${r % 3}</v></c><c r="C${r}" s="1"/></row>`
const sheet = (rows: string) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet ${X}><dimension ref="A1:C9"/><sheetData>${rows}</sheetData></worksheet>`

describe('repairXlsx on a large worksheet', () => {
  it('rows of plain values never reach the XML parser', () => {
    const rows = Array.from({ length: 100_000 }, (_, i) => plainRow(i + 1)).join('')
    const source = sheet(rows)
    parsed.chars = 0
    expect(repairXlsx({ 'xl/worksheets/sheet1.xml': strToU8(source) })).toEqual({})
    // only the sheet around its rows is parsed
    expect(parsed.chars).toBeLessThan(1_000)
    expect(source.length).toBeGreaterThan(8_000_000)
  })

  it('rows a rule changes are fixed among plain rows, which keep their bytes and order', () => {
    const before = Array.from({ length: 50 }, (_, i) => plainRow(i + 1)).join('')
    const after = Array.from({ length: 50 }, (_, i) => plainRow(i + 52)).join('')
    const fixed =
      '<row r="51"><c r="A51"><f>ROWS(F2#)</f><v>1</v></c>' +
      '<c r="B51" t="inlineStr"><is><t> padded </t></is></c></row>'
    const out = strFromU8(
      repairXlsx({ 'xl/worksheets/sheet1.xml': strToU8(sheet(before + fixed + after)) })[
        'xl/worksheets/sheet1.xml'
      ]!,
    )
    expect(out).toBe(
      sheet(
        before +
          '<row r="51"><c r="A51"><f>ROWS(_xlfn.ANCHORARRAY(F2))</f><v>1</v></c>' +
          '<c r="B51" t="inlineStr"><is><t xml:space="preserve"> padded </t></is></c></row>' +
          after,
      ),
    )
  })

  it('a cell whose children are out of order is not taken for a plain row', () => {
    const out = repairXlsx({
      'xl/worksheets/sheet1.xml': strToU8(
        sheet(plainRow(1) + '<row r="2"><c r="A2"><v>3</v><f>1+2</f></c></row>' + plainRow(3)),
      ),
    })
    expect(strFromU8(out['xl/worksheets/sheet1.xml']!)).toBe(
      sheet(plainRow(1) + '<row r="2"><c r="A2"><f>1+2</f><v>3</v></c></row>' + plainRow(3)),
    )
  })
})

describe('repairPackage on a large worksheet', () => {
  const rows = Array.from({ length: 20_000 }, (_, i) => plainRow(i + 1)).join('')
  const small = sheet(plainRow(1))
  const fixable = sheet('<row r="1"><c r="A1"><v>3</v><f>1+2</f></c></row>' + rows)
  // one fixed time: two packs taken across a 2-second boundary would differ in their headers
  const pack = (large: string) =>
    zipSync(
      {
        'xl/worksheets/sheet1.xml': [strToU8(large), { level: 1 }],
        'xl/worksheets/sheet2.xml': strToU8(small),
      },
      { mtime: new Date(2026, 0, 1) },
    )

  it('a large XML part is inflated by the browser inflater, small parts by fflate', async () => {
    const inflated: number[] = []
    const inflate = async (raw: Uint8Array, size: number) => {
      inflated.push(size)
      return inflateSync(raw, { out: new Uint8Array(size) })
    }
    const bytes = pack(sheet(rows))
    expect(await repairPackage(bytes, 'xlsx', { inflate })).toBe(bytes)
    expect(inflated).toEqual([sheet(rows).length])
    const fixed = await repairPackage(pack(fixable), 'xlsx', { inflate })
    expect(fixed).toEqual(await repairPackage(pack(fixable), 'xlsx', { inflate: null }))
    expect(strFromU8(unzipSync(fixed)['xl/worksheets/sheet1.xml']!)).toContain(
      '<c r="A1"><f>1+2</f><v>3</v></c>',
    )
  })

  it('a part the browser inflater cannot read is read by fflate', async () => {
    const fixed = await repairPackage(pack(fixable), 'xlsx', {
      inflate: () => Promise.reject(new TypeError('')),
    })
    expect(fixed).toEqual(await repairPackage(pack(fixable), 'xlsx', { inflate: null }))
  })
})
