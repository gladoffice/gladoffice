// SPDX-License-Identifier: Apache-2.0
// A renamed category or series leaves the workbook behind the chart too.
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { patchChartWorkbookXlsxBase64 } from '../../src'

const text = (ref: string, i: number) => `<c r="${ref}" t="s"><v>${i}</v></c>`
const SHEET = `<worksheet><sheetData><row r="1">${text('A1', 0)}${text('B1', 1)}${text('C1', 2)}</row><row r="2">${text('A2', 3)}<c r="B2"><v>1</v></c><c r="C2"><v>2</v></c></row><row r="3">${text('A3', 4)}<c r="B3"><v>3</v></c><c r="C3"><v>4</v></c></row></sheetData></worksheet>`
const RICH =
  '<si><r><rPr><b/></rPr><t>Old</t></r><r><t> rich</t></r><rPh sb="0" eb="1"><t>oldphonetic</t></rPh></si>'
const STRINGS = `<sst count="8" uniqueCount="7"><si><t>Corner</t></si><si><t>Old one</t></si><si><t>Kept series</t></si>${RICH}<si><t>Shared elsewhere</t></si><si><t>Note</t></si><si><t>Left by an older version</t></si></sst>`
const TABLE =
  '<table id="1" ref="A1:C3"><tableColumns count="3"><tableColumn id="1" name="Corner"/><tableColumn id="2" name="Old one"/><tableColumn id="3" name="Kept series"/></tableColumns></table>'

/** the parts of the workbook after a rename of its categories and series */
async function renamed(names: [string, string], more: Record<string, string> = {}) {
  const zip = new JSZip()
  const parts = {
    'xl/worksheets/sheet1.xml': SHEET,
    'xl/worksheets/_rels/sheet1.xml.rels':
      '<Relationships><Relationship Id="rId1" Target="../tables/table1.xml"/></Relationships>',
    'xl/worksheets/sheet2.xml': `<worksheet><sheetData><row r="1">${text('A1', 4)}${text('B1', 5)}</row></sheetData></worksheet>`,
    'xl/tables/table1.xml': TABLE,
    'xl/sharedStrings.xml': STRINGS,
    ...more,
  }
  for (const [path, xml] of Object.entries(parts)) zip.file(path, xml)
  const book = await zip.generateAsync({ type: 'base64' })
  const series = names.map((name, i) => ({ name, values: [i + 1, i + 3] }))
  const patched = await patchChartWorkbookXlsxBase64(book, ['North', 'South'], series)
  const out = await JSZip.loadAsync(patched!, { base64: true })
  return (path: string) => out.file(path)!.async('string')
}

it('old names leave the shared strings; what another sheet shows keeps its index', async () => {
  const read = await renamed(['New one', 'Kept series'])
  expect(await read('xl/sharedStrings.xml')).toBe(
    `<sst count="2" uniqueCount="7">${'<si><t/></si>'.repeat(4)}<si><t>Shared elsewhere</t></si><si><t>Note</t></si><si><t/></si></sst>`,
  )
})

it('the table over the data takes the new names, each once', async () => {
  const names = async (of: [string, string]) =>
    [...(await (await renamed(of))('xl/tables/table1.xml')).matchAll(/ name="([^"]*)"/g)].map(
      ([, name]) => name,
    )
  expect(await names(['A & "B"', 'Kept series'])).toEqual([
    'Corner',
    'A &amp; &quot;B&quot;',
    'Kept series',
  ])
  expect(await names(['Same', 'same'])).toEqual(['Corner', 'Same', 'Column3'])
})

it('a workbook with a comment among its cells keeps its strings', async () => {
  const sheet2 = '<worksheet><sheetData><!-- <c/> --></sheetData></worksheet>'
  const read = await renamed(['New one', 'x'], { 'xl/worksheets/sheet2.xml': sheet2 })
  expect(await read('xl/sharedStrings.xml')).toBe(STRINGS)
})
