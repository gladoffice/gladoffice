// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, Format Cells parity: clearConditionalFormats with a range
// deletes the rules touching it, each with all its ranges, and keeps the others.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'
import { book, part } from './xlsx-helpers'

async function apply(file: string, ops: unknown[]) {
  const path = join(tempDir(), 'ops.json')
  writeFileSync(path, JSON.stringify(ops))
  return run(['sheet', 'apply', file, '--ops', path, '--json'])
}

const rule = (range: string, value: number) => ({
  op: 'addConditionalFormat',
  sheet: 'table',
  range,
  rule: { kind: 'number', operator: 'greaterThan', value, format: { fillColor: '#FFC7CE' } },
})

const sections = async (file: string) =>
  [
    ...(await part(file, 'xl/worksheets/sheet1.xml')).matchAll(
      /<conditionalFormatting sqref="([^"]+)">([\s\S]*?)<\/conditionalFormatting>/g,
    ),
  ].map((m) => `${m[1]} ${/<formula>([^<]*)<\/formula>/.exec(m[2]!)?.[1] ?? ''}`)

it('sheet apply clears only the conditional formats touching a range', async () => {
  const file = await book(tempDir(), [
    ['a', 'b', 'c'],
    [1, 2, 3],
    [4, 5, 6],
  ])
  expect((await apply(file, [rule('A2:A3', 1), rule('C2:C3', 2)])).code).toBe(0)
  expect((await sections(file)).sort()).toEqual(['A2:A3 1', 'C2:C3 2'])
  // the last one made is the first to be asked, as on the screen
  const xml = await part(file, 'xl/worksheets/sheet1.xml')
  expect(/sqref="C2:C3"><cfRule[^>]* priority="(\d)"/.exec(xml)?.[1]).toBe('1')

  const cleared = await apply(file, [
    { op: 'clearConditionalFormats', sheet: 'table', range: 'A3' },
  ])
  expect(cleared.code).toBe(0)
  expect(await sections(file)).toEqual(['C2:C3 2'])

  const edited = await apply(file, [
    { op: 'clearConditionalFormats', sheet: 'table', range: 'C2:C3' },
    rule('C2:C3', 5),
  ])
  expect(edited.code).toBe(0)
  expect(await sections(file)).toEqual(['C2:C3 5'])
})

async function withSheetXml(file: string, edit: (xml: string) => string) {
  const files = unzipSync(readFileSync(file))
  files['xl/worksheets/sheet1.xml'] = strToU8(edit(strFromU8(files['xl/worksheets/sheet1.xml']!)))
  writeFileSync(file, zipSync(files))
}

it('a ranged clear touching one range of a rule removes the rule with all its ranges', async () => {
  const file = await book(tempDir(), [
    ['a', 'b', 'c'],
    [1, 2, 3],
    [4, 5, 6],
  ])
  expect((await apply(file, [rule('A2:A3', 1), rule('B2:B3', 2)])).code).toBe(0)
  await withSheetXml(file, (xml) => xml.replace('sqref="A2:A3"', 'sqref="A2:A3 C2:C3"'))
  expect(await sections(file)).toEqual(['B2:B3 2', 'A2:A3 C2:C3 1'])

  const cleared = await apply(file, [
    { op: 'clearConditionalFormats', sheet: 'table', range: 'C3' },
  ])
  expect(cleared.code, cleared.stdout).toBe(0)
  expect(await sections(file)).toEqual(['B2:B3 2'])
})

it('a ranged clear takes a data bar with its part in the extension list', async () => {
  const file = await book(tempDir(), [
    ['a', 'b'],
    [1, 2],
    [4, 5],
  ])
  await withSheetXml(file, (xml) =>
    xml
      .replace(
        '</sheetData>',
        '</sheetData><conditionalFormatting sqref="B2:B3"><cfRule type="dataBar" priority="1"><dataBar><cfvo type="min"/><cfvo type="max"/><color rgb="FF638EC6"/></dataBar><extLst><ext uri="{B025F937-C7B1-47D3-B67F-A62EFF666E3E}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:id>{00000000-0000-0000-0000-000000000001}</x14:id></ext></extLst></cfRule></conditionalFormatting>',
      )
      .replace(
        '</worksheet>',
        '<extLst><ext uri="{78C0D931-6437-407d-A8EE-F0AAD7539E65}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:conditionalFormattings><x14:conditionalFormatting xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"><x14:cfRule type="dataBar" id="{00000000-0000-0000-0000-000000000001}"><x14:dataBar><x14:cfvo type="autoMin"/><x14:cfvo type="autoMax"/></x14:dataBar></x14:cfRule><xm:sqref>B2:B3</xm:sqref></x14:conditionalFormatting></x14:conditionalFormattings></ext></extLst></worksheet>',
      ),
  )
  const cleared = await apply(file, [
    { op: 'clearConditionalFormats', sheet: 'table', range: 'B3' },
  ])
  expect(cleared.code, cleared.stdout).toBe(0)
  const xml = await part(file, 'xl/worksheets/sheet1.xml')
  expect(xml).not.toContain('cfRule')
  expect(xml).not.toContain('<extLst')
})

it('sheet apply drops a rule of the same batch that a later ranged clear touches', async () => {
  const file = await book(tempDir(), [
    ['a', 'b'],
    [1, 2],
  ])
  const result = await apply(file, [
    rule('A2', 1),
    rule('B2', 2),
    { op: 'clearConditionalFormats', sheet: 'table', range: 'B1:B9' },
  ])
  expect(result.code).toBe(0)
  expect(await sections(file)).toEqual(['A2 1'])
})

it('sheet apply refuses a ranged clear before duplicateSheet of the same sheet', async () => {
  const file = await book(tempDir(), [
    ['a', 'b'],
    [1, 2],
  ])
  expect((await apply(file, [rule('B2', 1)])).code).toBe(0)
  const mixed = await apply(file, [
    { op: 'clearConditionalFormats', sheet: 'table', range: 'B2' },
    { op: 'duplicateSheet', sheet: 'table' },
  ])
  expect(mixed.code).toBe(1)
  expect(mixed.json().message).toContain('cannot share a batch with content ops')
})

const XM = 'http://schemas.microsoft.com/office/excel/2006/main'

it.each<[string | undefined, string, string[], string?]>([
  ['B3', '<xm:sqref>', ['D1:D9']],
  [undefined, '<xm:sqref>', []],
  // as another writer has it, and over a whole column
  ['B3', `<xm:sqref xmlns:xm="${XM}">`, ['D1:D9'], 'B:B'],
])(
  'a clear of %s takes the rules that are only in the extension list, %s',
  async (range, head, left, own = 'B2:B3') => {
    const file = await book(tempDir(), [
      ['a', 'b'],
      [1, 2],
      [4, 5],
    ])
    const stars = (sqref: string) =>
      `<x14:conditionalFormatting xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"><x14:cfRule type="iconSet" priority="1" id="{0000000${sqref.charCodeAt(0) % 10}-0000-0000-0000-000000000001}"><x14:iconSet iconSet="3Stars"><x14:cfvo type="percent"><xm:f>0</xm:f></x14:cfvo></x14:iconSet></x14:cfRule>${head}${sqref}</xm:sqref></x14:conditionalFormatting>`
    const other = '<ext uri="{05C60535-1F16-4fd2-B633-F4F36F0B64E0}"><kept/></ext>'
    await withSheetXml(file, (xml) =>
      xml.replace(
        '</worksheet>',
        `<extLst><ext uri="{78C0D931-6437-407d-A8EE-F0AAD7539E65}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:conditionalFormattings>${stars(own)}${stars('D1:D9')}</x14:conditionalFormattings></ext>${other}</extLst></worksheet>`,
      ),
    )
    const cleared = await apply(file, [
      { op: 'clearConditionalFormats', sheet: 'table', ...(range ? { range } : {}) },
    ])
    expect(cleared.code, cleared.stdout).toBe(0)
    const xml = await part(file, 'xl/worksheets/sheet1.xml')
    expect([...xml.matchAll(/<xm:sqref[^>]*>([^<]*)/g)].map((m) => m[1])).toEqual(left)
    expect(xml).toContain(other)
    expect(xml.includes('{78C0D931')).toBe(left.length > 0)
  },
)
