// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A number the file has in a cell with the format Text is a number, a text there is a text
// (docs/spec/editors/spreadsheet.md, Numbers in Text cells).
import { CellValueType } from '@univerjs/core'
import '@univerjs/sheets-sort/lib/facade'
import { PREDEFINED_HOOK_NAME_PASTE } from '@univerjs/sheets-ui'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, expect, it } from 'vitest'
import { calculateNow } from '../src/renderer/calc-options'
import { buildEditFixture } from './fixture-builder'
import { paste } from './helpers/format-grid'
import { trickyBook } from './helpers/formula-book'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { perform } from './helpers/perform-edit'

afterEach(closeWorkbooks)

it('restyling quoted text keeps its apostrophe', async () => {
  const parts = unzipSync(await buildEditFixture())
  const styles = 'xl/styles.xml'
  parts[styles] = strToU8(strFromU8(parts[styles]!).replace('applyFont="1"', 'quotePrefix="1" $&'))
  const b = await liveWorkbook(zipSync(parts))
  b.sheet('Data').getRange('A1').activate()
  await b.clipboard._pasteHTML!(
    '<table><tr><td style="font-style:italic">x</td></tr></table>',
    PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_FORMAT,
  )
  const saved = await b.save()
  const again = await liveWorkbook(saved, 'again.xlsx')
  expect(again.cell('Data', 'A1')).toBe('Hello')
  expect(again.sheet('Data').getRange('A1').getCellStyleData()?.it).toBe(1)
  const index = Number(/ s="(\d+)"/.exec(cellXml(saved, 'A1')!)![1])
  const xml = new DOMParser().parseFromString(strFromU8(unzipSync(saved)[styles]!), 'text/xml')
  expect(xml.querySelector('cellXfs')!.children[index]!.getAttribute('quotePrefix')).toBe('1')
})

const TEXT_CELLS = ['L2', 'L3', 'L4', 'L5']
const FORMULAS: Record<string, [formula: string, value: number | string]> = {
  O2: ['IF(L2=1,"IV","NO")', 'IV'],
  O3: ['SUM(L2:L5)', 6],
  O4: ['SUMIF(L2:L5,"&gt;1")', 5],
  O5: ['MATCH(3,L2:L5,0)', 2],
  O6: ['VLOOKUP(2,L2:M5,2,FALSE)', 40],
  O7: ['L2+L3', 4],
  O8: ['COUNT(L2:L5)', 3],
  O9: ['IF(ISTEXT(L5),"text","number")', 'text'],
  O10: ['L3', 3],
  O11: ['IF(ISNUMBER(B3),"yes","no")', 'yes'],
}

/** The first sheet with three numbers and the text 7 in cells with the format Text. */
function book(): Uint8Array {
  const parts = unzipSync(
    trickyBook({
      L1: 'Code',
      L2: 1,
      L3: 3,
      L4: 2,
      L5: '7',
      ...{ M2: 20, M3: 30, M4: 40, M5: 50 },
      ...Object.fromEntries(Object.entries(FORMULAS).map(([a1, [f, v]]) => [a1, { f, v }])),
    }),
  )
  const change = (path: string, edit: (xml: string) => string) => {
    parts[path] = strToU8(edit(strFromU8(parts[path]!)))
  }
  change('xl/worksheets/sheet1.xml', (xml) => xml.replace(/<c r="L[2-5]"/g, '$& s="1"'))
  change('[Content_Types].xml', (xml) =>
    xml.replace(
      '</Types>',
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>$&',
    ),
  )
  change('xl/_rels/workbook.xml.rels', (xml) =>
    xml.replace(
      '</Relationships>',
      '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>$&',
    ),
  )
  parts['xl/styles.xml'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>' +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>',
  )
  return zipSync(parts)
}

const cellXml = (bytes: Uint8Array, a1: string) =>
  new RegExp(`<c r="${a1}"[^>]*?(?:/>|>[^]*?</c>)`).exec(
    strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml']!),
  )?.[0]

type Live = Awaited<ReturnType<typeof liveWorkbook>>
const ledger = (b: Live) => b.sheet('Ledger')
const valueOf = (b: Live, a1: string) => ledger(b).getRange(a1).getValue()
const results = (b: Live) => Object.keys(FORMULAS).map((a1) => valueOf(b, a1))
const expected = Object.values(FORMULAS).map(([, value]) => value)
const type = (b: Live, a1: string, text: string) =>
  perform(b, {
    kind: 'type',
    sheet: 'Ledger',
    row: Number(a1.slice(1)) - 1,
    column: a1.charCodeAt(0) - 65,
    text,
  })

it('a number of the file in a Text cell counts as a number, on opening and after an edit', async () => {
  const bytes = book()
  const b = await liveWorkbook(bytes)
  expect(results(b)).toEqual(expected)
  calculateNow(b.runtime)
  await b.settle()
  expect(results(b)).toEqual(expected)
  // shown as before: as text, at the left
  const shown = TEXT_CELLS.map((a1) => ledger(b).getRange(a1).getDisplayValue())
  expect(shown).toEqual(['1', '3', '2', '7'])
  const drawn = [1, 2, 3, 4].map((row) => ledger(b).getSheet().getCell(row, 11)?.t)
  expect(drawn).toEqual(Array(4).fill(CellValueType.STRING))

  await type(b, 'X1', '5')
  const saved = await b.save()
  const xml = (file: Uint8Array) => TEXT_CELLS.map((a1) => cellXml(file, a1))
  expect(xml(saved)).toEqual(xml(bytes))
  expect(results(await liveWorkbook(saved, 'again.xlsx'))).toEqual(expected)
}, 60_000)

it('a value typed into a Text cell is a text, a number that gets the format stays a number', async () => {
  const b = await liveWorkbook(book())
  await type(b, 'L2', '1')
  ledger(b).getRange('L4').setValue(2)
  ledger(b).getRange('B3').setNumberFormat('@')
  await b.settle()
  calculateNow(b.runtime)
  await b.settle()
  expect(['O2', 'O3', 'O8', 'O11'].map((a1) => valueOf(b, a1))).toEqual(['NO', 3, 1, 'yes'])
  await type(b, 'B3', '100')
  await b.settle()
  expect(valueOf(b, 'O11')).toBe('no')
  const saved = await b.save()
  expect(cellXml(saved, 'L2')).toMatch(/ t="(?:s|inlineStr|str)"/)
  expect(cellXml(saved, 'L3')).toBe(cellXml(book(), 'L3'))
}, 60_000)

it('a number in a Text cell is sorted, filtered and copied as one', async () => {
  const b = await liveWorkbook(book())
  expect(await paste(b, 'Ledger', 'L3', 'W3')).toBe(true)
  const filter = ledger(b).getRange('L1:L5').createFilter()!
  filter.setColumnFilterCriteria(11, { colId: 11, filters: { filters: ['3'] } })
  expect(filter.getFilteredOutRows()).toEqual([1, 3, 4])
  filter.remove()
  ledger(b).getRange('L2:L4').sort({ column: 0, ascending: true })
  await b.settle()
  expect(['L2', 'L3', 'L4', 'W3'].map((a1) => valueOf(b, a1))).toEqual([1, 2, 3, 3])
  const saved = await b.save()
  for (const [a1, value] of [
    ['L3', 2],
    ['L4', 3],
    ['W3', 3],
  ] as const)
    expect(cellXml(saved, a1)).toMatch(new RegExp(`^<c r="${a1}" s="\\d+"><v>${value}</v></c>$`))
}, 60_000)
