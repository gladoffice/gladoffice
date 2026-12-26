// SPDX-License-Identifier: Apache-2.0
// A renamed category or series leaves the workbook behind the chart too.
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { buildChartPartXml, editedChart, parseDocx, patchChartWorkbookXlsxBase64 } from '../../src'
import { buildChartDocx } from '../helpers/build-docx'

const text = (ref: string, i: number) => `<c r="${ref}" t="s"><v>${i}</v></c>`
const SHEET = `<worksheet><sheetData><row r="1">${text('A1', 0)}${text('B1', 1)}${text('C1', 2)}</row><row r="2">${text('A2', 3)}<c r="B2"><v>1</v></c><c r="C2"><v>2</v></c></row><row r="3">${text('A3', 4)}<c r="B3"><v>3</v></c><c r="C3"><v>4</v></c></row></sheetData></worksheet>`
const RICH =
  '<si><r><rPr><b/></rPr><t>Old</t></r><r><t> rich</t></r><rPh sb="0" eb="1"><t>oldphonetic</t></rPh></si>'
const STRINGS = `<sst count="8" uniqueCount="7"><si><t>Corner</t></si><si><t>Old one</t></si><si><t>Kept series</t></si>${RICH}<si><t>Shared elsewhere</t></si><si><t>Note</t></si><si><t>Left by an older version</t></si></sst>`
const TABLE =
  '<table id="1" displayName="Sales" ref="A1:C3"><tableColumns count="3"><tableColumn id="1" name="Corner"/><tableColumn id="2" name="Old one"/><tableColumn id="3" name="Kept series"/></tableColumns></table>'

/** the parts of the workbook after a rename of its categories and series */
async function renamed(names: [string, string], more: Record<string, string> = {}) {
  const parts = {
    'xl/worksheets/sheet1.xml': SHEET,
    'xl/worksheets/_rels/sheet1.xml.rels':
      '<Relationships><Relationship Id="rId1" Type="office/table" Target="../tables/table1.xml"/></Relationships>',
    'xl/worksheets/sheet2.xml': `<worksheet><sheetData><row r="1">${text('A1', 4)}${text('B1', 5)}</row></sheetData></worksheet>`,
    'xl/tables/table1.xml': TABLE,
    'xl/sharedStrings.xml': STRINGS,
    ...more,
  }
  const book = await workbook(parts)
  const series = names.map((name, i) => ({ name, values: [i + 1, i + 3] }))
  const patched = await patchChartWorkbookXlsxBase64(book, ['North', 'South'], series)
  const out = await JSZip.loadAsync(patched!, { base64: true })
  return (path: string) => out.file(path)!.async('string')
}

function workbook(parts: Record<string, string>) {
  const zip = new JSZip()
  for (const [path, xml] of Object.entries(parts)) zip.file(path, xml)
  return zip.generateAsync({ type: 'base64' })
}

const other =
  '<worksheet><sheetData><row r="1"><c r="A1"><v>42</v></c></row></sheetData></worksheet>'

async function offset() {
  const book = await workbook({
    'xl/workbook.xml':
      '<workbook><sheets><sheet name="Notes" r:id="r1"/><sheet name="My data" r:id="r2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Target="worksheets/sheet7.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': other,
    'xl/worksheets/sheet7.xml': other.replace(
      '</sheetData>',
      `<row r="4">${text('C4', 0)}${text('D4', 1)}${text('E4', 2)}</row><row r="5">${text('C5', 3)}</row></sheetData>`,
    ),
    'xl/sharedStrings.xml': STRINGS,
    'xl/worksheets/_rels/sheet7.xml.rels':
      '<Relationships><Relationship Id="rId1" Type="office/table" Target="../tables/table7.xml"/></Relationships>',
    'xl/tables/table7.xml': TABLE.replace('A1:C3', 'C4:E6').replace(
      '<tableColumns',
      '<autoFilter ref="C4:E6"><filterColumn colId="0"><filters><filter val="Old rich"/></filters></filterColumn></autoFilter><tableColumns',
    ),
  })
  const chart = buildChartPartXml({
    kind: 'bar',
    categories: ['Old rich'],
    series: [{ name: 'Old one', values: [1] }],
  })
    .replaceAll('Sheet1!', "'My data'!")
    .replaceAll('$B$1', '$D$4')
    .replaceAll('$A$2', '$C$5')
    .replaceAll('$B$2', '$D$5')
  const doc = await JSZip.loadAsync(await buildChartDocx())
  const partPath = 'word/charts/chart1.xml'
  doc.file(partPath, chart)
  doc.file(
    'word/charts/_rels/chart1.xml.rels',
    '<Relationships><Relationship Id="rId1" Type="office/package" Target="data.xlsx"/></Relationships>',
  )
  doc.file('word/charts/data.xlsx', book, { base64: true })
  const parsed = await parseDocx(await doc.generateAsync({ type: 'uint8array' }))
  const patch = { categories: ['North'], series: [{ name: 'New one', values: [99] }] }
  const edited = await editedChart(parsed, { partPath, patch })
  const out = await JSZip.loadAsync(edited!.workbook!.base64, { base64: true })
  return (path: string) => out.file(path)!.async('string')
}

it('a chart edit follows its sheet and leaves other cells alone', async () => {
  const read = await offset()
  expect(await read('xl/worksheets/sheet1.xml')).toBe(other)
  const sheet = await read('xl/worksheets/sheet7.xml')
  expect(sheet).toContain('<c r="A1"><v>42</v></c>')
  expect(sheet).toContain('>New one</t>')
  expect(sheet).toContain('>North</t>')
  expect(sheet).toContain('<c r="D5"><v>99</v></c>')
  expect(await read('xl/sharedStrings.xml')).not.toContain('Old')
})

it('an offset table and its filter follow the chart edit', async () => {
  const read = await offset()
  const table = await read('xl/tables/table7.xml')
  expect(table).toContain('name="New one"')
  expect(table).toContain('<filter val="North"')
})

it('a formula on another sheet follows a renamed chart column', async () => {
  const sheet = other.replace('<v>42</v>', '<f>SUM(Sales[Old one])+N("Sales[Old one]")</f>')
  const read = await renamed(['New one', 'Kept series'], { 'xl/worksheets/sheet2.xml': sheet })
  expect(await read('xl/worksheets/sheet2.xml')).toBe(sheet.replace('Old one', 'New one'))
})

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
