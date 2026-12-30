// SPDX-License-Identifier: Apache-2.0
// A renamed category or series leaves the workbook behind the chart too.
import { readFileSync } from 'node:fs'
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import type { ChartPatch } from '../../src'
import {
  buildChartPartXml,
  editedChart,
  parseChartPartXml,
  parseDocx,
  patchChartWorkbookXlsxBase64,
} from '../../src'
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

async function offset(name = 'New one') {
  const book = await workbook({
    'xl/workbook.xml':
      '<workbook><sheets><sheet name="Notes" r:id="r1"/><sheet name="My data" r:id="r2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Target="worksheets/sheet7.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': other,
    'xl/worksheets/sheet7.xml': other.replace(
      '</sheetData>',
      `<row r="4">${text('C4', 0)}${text('D4', 1)}${text('E4', 2)}</row><row r="5">${text('C5', 3)}<c r="F5"><f>Sales[Old one]-Sales[Kept series]</f></c></row></sheetData>`,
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
  return edit(book, chart, { categories: ['North'], series: [{ name, values: [99] }] })
}

async function edit(book: string, chart: string, patch: ChartPatch) {
  const doc = await JSZip.loadAsync(await buildChartDocx())
  const partPath = 'word/charts/chart1.xml'
  doc.file(partPath, chart)
  doc.file(
    'word/charts/_rels/chart1.xml.rels',
    '<Relationships><Relationship Id="rId1" Type="office/package" Target="data.xlsx"/></Relationships>',
  )
  doc.file('word/charts/data.xlsx', book, { base64: true })
  const parsed = await parseDocx(await doc.generateAsync({ type: 'uint8array' }))
  const edited = await editedChart(parsed, { partPath, patch })
  const out = await JSZip.loadAsync(edited!.workbook!.base64, { base64: true })
  return Object.assign((path: string) => out.file(path)!.async('string'), { chart: edited!.xml })
}

it('an edited chart date stays numeric in the cache and workbook', async () => {
  const sheet = 'xl/worksheets/sheet1.xml'
  const book = await workbook({
    'xl/workbook.xml': '<workbook><sheets><sheet name="Sheet1" r:id="r1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>',
    [sheet]: SHEET.replace(text('A2', 3), '<c r="A2" s="1"><v>45292</v></c>'),
  })
  const chart = buildChartPartXml({
    kind: 'bar',
    categories: ['45292'],
    series: [{ name: 'Sales', values: [1] }],
  }).replace(/<c:cat>.*?<\/c:cat>/, (cat) =>
    cat
      .replaceAll('c:str', 'c:num')
      .replace('<c:numCache>', '$&<c:formatCode>m/d/yyyy</c:formatCode>'),
  )
  const read = await edit(book, chart, { categories: ['1/2/2024'] })
  expect(await read(sheet)).toContain('<c r="A2" s="1"><v>45293</v></c>')
  expect(read.chart).toContain('<c:v>45293</c:v>')
})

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

it('a chart rename numbers the next matching heading and keeps the columns distinct in formulas', async () => {
  const read = await offset('Kept series')
  const sheet = await read('xl/worksheets/sheet7.xml')
  expect(await read('xl/tables/table7.xml')).toContain('id="3" name="Kept series2"')
  expect(sheet).toContain('>Kept series2</t>')
  expect(sheet).toContain('<f>Sales[Kept series]-Sales[Kept series2]</f>')
})

it('calculated column and totals row formulas follow a renamed chart column', async () => {
  const table = TABLE.replace(
    'name="Kept series"/>',
    'name="Kept series" totalsRowFunction="custom"><calculatedColumnFormula>[[#This Row],Old one]*2</calculatedColumnFormula><totalsRowFormula>SUM(Sales[Old one])</totalsRowFormula></tableColumn>',
  )
  const read = await renamed(['Revenue', 'Kept series'], { 'xl/tables/table1.xml': table })
  const saved = await read('xl/tables/table1.xml')
  expect(saved).toContain(
    '<calculatedColumnFormula>Sales[[#This Row],[Revenue]]*2</calculatedColumnFormula>',
  )
  expect(saved).toContain('<totalsRowFormula>SUM(Sales[Revenue])</totalsRowFormula>')
})

it('a chart edit saves ordinary and shared formula values together', async () => {
  const book = readFileSync(
    new URL('../../../../fixtures/sheets/08-formulas-basic-shared.xlsx', import.meta.url),
  )
  const chart = buildChartPartXml({
    kind: 'bar',
    categories: ['First'],
    series: [
      { name: 'Qty', values: [12] },
      { name: 'Total', values: [2988] },
    ],
  })
    .replaceAll('Sheet1!', 'Budget!')
    .replaceAll('$B$2', '$B$4')
    .replaceAll('$C$2', '$D$4')
  const read = await edit(book.toString('base64'), chart, {
    series: [{ values: [10] }, { values: [2490] }],
  })
  const sheet = await read('xl/worksheets/sheet1.xml')
  expect(sheet).toContain('<c r="B4"><v>10</v></c>')
  expect(sheet).toContain('<c r="D4" s="3"><v>2490</v></c>')
  expect(sheet).toContain('<c r="D5" s="3"><f>B5*C5</f>')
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
  const escaped = await renamed(['A & "B"', 'Kept series'])
  expect(await escaped('xl/tables/table1.xml')).toBe(
    TABLE.replace('Old one', 'A &amp; &quot;B&quot;'),
  )
  const read = await renamed(['Same', 'same'])
  expect(await read('xl/tables/table1.xml')).toBe(
    TABLE.replace('Old one', 'Same').replace('Kept series', 'same2'),
  )
  expect(await read('xl/worksheets/sheet1.xml')).toContain('>same2</t>')
})

it('a table without a header row gives the chart data no names', async () => {
  const table = TABLE.replace('<table ', '<table headerRowCount="0" ')
  const read = await renamed(['New one', 'Kept series'], { 'xl/tables/table1.xml': table })
  expect(await read('xl/tables/table1.xml')).toBe(table)
})

it('a workbook with a comment among its cells keeps its strings', async () => {
  const sheet2 = '<worksheet><sheetData><!-- <c/> --></sheetData></worksheet>'
  const read = await renamed(['New one', 'x'], { 'xl/worksheets/sheet2.xml': sheet2 })
  expect(await read('xl/sharedStrings.xml')).toBe(STRINGS)
})

it('adding a chart title leaves the axis title alone', async () => {
  const parsed = await parseDocx(await buildChartDocx())
  const partPath = 'word/charts/chart1.xml'
  const original = parsed.extras.chartParts[partPath]!
  const axis =
    '<c:valAx><c:axId val="222"/><c:title><c:tx><c:rich><a:bodyPr/><a:p><a:r><a:t>Units</a:t></a:r></a:p></c:rich></c:tx></c:title></c:valAx>'
  for (const title of ['<c:autoTitleDeleted val="1"/>', '<c:title/>']) {
    parsed.extras.chartParts[partPath] = original
      .replace(/<c:title>.*?<\/c:title>/, title)
      .replace('</c:plotArea>', axis + '</c:plotArea>')
    const result = await editedChart(parsed, { partPath, patch: { title: 'Costs & sales' } })
    expect(parseChartPartXml(result!.xml, partPath)?.title).toBe('Costs & sales')
    expect(result!.xml).toContain(axis)
    expect(result!.xml).not.toContain('<c:autoTitleDeleted val="1"/>')
  }
})
