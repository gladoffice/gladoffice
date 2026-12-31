// SPDX-License-Identifier: Apache-2.0
// docs/spec/translate-document.md, Workbooks.
import { expect, it } from 'vitest'
import { workbookTextEdits, workbookTextPlan, workbookTexts } from '../src/workbook-texts'

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const rels = (...list: [type: string, target: string][]) =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list
    .map(
      ([type, target], i) =>
        `<Relationship Id="rId${i + 1}" Type="${R}/${type}" Target="${target}"/>`,
    )
    .join('')}</Relationships>`

interface SheetXml {
  name?: string
  /** address → its text, `=formula`, a number, or the XML inside its <c> */
  cells?: Record<string, string | number>
  before?: string
  after?: string
  rels?: [string, string][]
}
const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;')
const cellXml = ([ref, value]: [string, string | number]) =>
  typeof value === 'number'
    ? `<c r="${ref}"><v>${value}</v></c>`
    : value.startsWith('<')
      ? `<c r="${ref}" t="inlineStr">${value}</c>`
      : value.startsWith('=')
        ? `<c r="${ref}" t="str"><f>${escape(value.slice(1))}</f><v>cached</v></c>`
        : `<c r="${ref}" t="inlineStr"><is><t>${escape(value)}</t></is></c>`

function book(sheets: SheetXml[], more: Record<string, string> = {}, names = '') {
  const files: Record<string, string> = {
    '_rels/.rels': rels(['officeDocument', 'xl/workbook.xml']),
    'xl/workbook.xml': `<workbook xmlns="${MAIN}" xmlns:r="${R}"><sheets>${sheets
      .map(
        (s, i) =>
          `<sheet name="${s.name ?? `Sheet${i + 1}`}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
      )
      .join('')}</sheets>${names && `<definedNames>${names}</definedNames>`}</workbook>`,
    'xl/_rels/workbook.xml.rels': rels(
      ...sheets.map((_, i): [string, string] => ['worksheet', `worksheets/sheet${i + 1}.xml`]),
      ...(more['xl/pivotCache/cache1.xml']
        ? [['pivotCacheDefinition', 'pivotCache/cache1.xml'] as [string, string]]
        : []),
    ),
    ...more,
  }
  sheets.forEach(({ cells = {}, before = '', after = '', rels: own }, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] =
      `<worksheet xmlns="${MAIN}">${before}<sheetData><row>${Object.entries(cells).map(cellXml).join('')}</row></sheetData>${after}</worksheet>`
    if (own) files[`xl/worksheets/_rels/sheet${i + 1}.xml.rels`] = rels(...own)
  })
  return {
    paths: async () => Object.keys(files),
    has: async (path: string) => path in files,
    readText: async (path: string) => files[path]!,
  }
}
const offered = async (source: ReturnType<typeof book>) =>
  (await workbookTexts(source)).texts.flatMap(({ place, text }) => (place === 'cell' ? [text] : []))
const stays = async (source: ReturnType<typeof book>) =>
  (await workbookTexts(source)).kept.map(({ text }) => text)

it('texts of cells are offered, not formulas, numbers and errors', async () => {
  const source = book([
    {
      cells: { A1: 'Region', B1: 'Total', A2: 'North', B2: 12, C2: '=A2&" sum"', D2: '2026-12-31' },
    },
  ])
  const { texts, kept } = await workbookTexts(source)
  expect(texts.map(({ id, place, at, text }) => [id, place, at, text])).toEqual([
    ['s1/name', 'sheetName', 'Sheet1', 'Sheet1'],
    ['s1/A1', 'cell', 'Sheet1!A1', 'Region'],
    ['s1/B1', 'cell', 'Sheet1!B1', 'Total'],
    ['s1/A2', 'cell', 'Sheet1!A2', 'North'],
  ])
  expect(kept).toEqual([])
})

it('formats and line breaks in a cell are marks and come back', async () => {
  const source = book([
    {
      name: '2026',
      cells: {
        A1: '<is><r><t xml:space="preserve">Pay </t></r><r><rPr><b/><color rgb="FFFF0000"/><sz val="12"/><rFont val="Arial"/></rPr><t>now</t></r></is>',
        A2: 'First line\nsecond line',
      },
    },
  ])
  const { texts } = await workbookTexts(source)
  expect(texts.map(({ text }) => text)).toEqual([
    '<1>Pay </1><2>now</2>',
    '<1>First line</1><2/><3>second line</3>',
  ])
  const { edits } = await workbookTextEdits(
    source,
    { 's1/A1': '<2>Jetzt</2><1> zahlen</1>', 's1/A2': '<1>Eins</1><2/><3>zwei</3>' },
    'de',
  )
  const plain = { bold: false, italic: false, underline: false, strikethrough: false }
  expect(edits.cells).toEqual([
    {
      sheet: '2026',
      row: 0,
      column: 0,
      value: 'Jetzt zahlen',
      rich: [
        { ...plain, bold: true, color: '#FF0000', size: 12, family: 'Arial', text: 'Jetzt' },
        { ...plain, text: ' zahlen' },
      ],
    },
    { sheet: '2026', row: 1, column: 0, value: 'Eins\nzwei' },
  ])
})

it('a text that a formula or a lookup compares with stays and is named', async () => {
  const source = book([
    {
      cells: {
        A1: 'Status',
        A2: 'Open',
        A3: 'Note',
        B2: '=IF(A2="Open",1,0)',
        C1: 'Free',
        D1: '=IF(C1="","",C1)',
        E1: 'Key',
        E2: 'Apple',
        F2: 'Apple',
        G2: '=VLOOKUP(F2,E2:E9,1,FALSE)',
      },
    },
    { cells: { A1: 'Elsewhere' } },
  ])
  expect(await offered(source)).toEqual(['Status', 'Note', 'Free', 'Key', 'Elsewhere'])
  expect(await stays(source)).toEqual(['Open', 'Apple'])
})

it('what a compared formula shows stays where it comes from, through names and tables too', async () => {
  const source = book(
    [
      {
        cells: { A1: 'Town', A2: 'Bonn', B1: '=A2', C1: '=COUNTIF(B1:B9,"B*")', E1: 'Kiel' },
        rels: [['table', '../tables/table1.xml']],
      },
      { cells: { A1: '=COUNTIF(Towns,"x")', B1: '=MATCH("x",Extra,0)*Rate' } },
    ],
    {
      'xl/tables/table1.xml': `<table xmlns="${MAIN}" id="1" name="T" displayName="T" ref="A1:A2"><tableColumns count="1"><tableColumn id="1" name="Town"/></tableColumns></table>`,
    },
    '<definedName name="Towns">T[Town]</definedName><definedName name="Extra">Sheet1!$E$1</definedName><definedName name="Rate">0.2</definedName>',
  )
  // the table's header is no value of its column
  expect(await offered(source)).toEqual(['Town'])
  expect(await stays(source)).toEqual(['Bonn', 'Kiel'])
})

it('a comparison with a joined text, in its own table, or by a name of one sheet keeps its text', async () => {
  const joined = book([
    { cells: { A1: '2025 Budget', B1: '=IF(A1=2025&" Budget",1,0)', A2: 'Ann', B2: '=A2&""=C1' } },
  ])
  expect(await offered(joined)).toEqual([])
  const own = book(
    [
      {
        cells: { A1: 'Status', B1: 'Is', A2: 'Open', B2: '=IF([@Status]="Open",1,0)', D1: 'Free' },
        rels: [['table', '../tables/table1.xml']],
      },
    ],
    {
      'xl/tables/table1.xml': `<table xmlns="${MAIN}" id="1" name="T" displayName="T" ref="A1:B2"><tableColumns count="2"><tableColumn id="1" name="Status"/><tableColumn id="2" name="Is"/></tableColumns></table>`,
    },
  )
  expect(await stays(own)).toEqual(['Open'])
  const each = (text: string) => ({ cells: { A1: text, B1: '=COUNTIF(States,"Open")' } })
  const local = (i: number) =>
    `<definedName name="States" localSheetId="${i}">Sheet${i + 1}!$A$1</definedName>`
  const twice = book([each('Open'), each('Shut')], {}, local(0) + local(1))
  expect(await stays(twice)).toEqual(['Open', 'Shut'])
})

it('a place in a text, in a name too, keeps the sheet names and the headers of tables', async () => {
  const source = book(
    [
      {
        name: 'Sales',
        cells: { A1: 'Amount', A2: 3, B1: 'Free', C1: '=SUM(Amt)' },
        rels: [['table', '../tables/table1.xml']],
      },
    ],
    {
      'xl/tables/table1.xml': `<table xmlns="${MAIN}" id="1" name="Orders" displayName="Orders" ref="A1:A2"><tableColumns count="1"><tableColumn id="1" name="Amount"/></tableColumns></table>`,
    },
    '<definedName name="Amt">INDIRECT("Orders[Amount]")</definedName>',
  )
  expect(await offered(source)).toEqual(['Free'])
  expect(await stays(source)).toEqual(['Sales', 'Amount'])
})

it('shared formulas and rules count for all their cells', async () => {
  const source = book([
    {
      cells: { A1: 'Head', A2: 'Two', A3: 'Three', B9: 'Rule', C9: 'Free' },
      after: `<conditionalFormatting sqref="D8:D10"><cfRule type="expression" dxfId="0" priority="1"><formula>$B8="Rule"</formula></cfRule></conditionalFormatting>`,
    },
  ])
  const text = await source.readText('xl/worksheets/sheet1.xml')
  const shared = {
    ...source,
    readText: async (path: string) =>
      path === 'xl/worksheets/sheet1.xml'
        ? text.replace(
            '</row>',
            '<c r="F2"><f t="shared" ref="F2:F3" si="0">EXACT(A2,"x")</f><v>0</v></c><c r="F3"><f t="shared" si="0"/><v>0</v></c></row>',
          )
        : source.readText(path),
  }
  expect(await offered(shared)).toEqual(['Head', 'Free'])
  expect(await stays(shared)).toEqual(['Two', 'Three', 'Rule'])
})

it('lists, filters and PivotTables keep their texts', async () => {
  const source = book(
    [
      {
        cells: { A1: 'Item', A2: 'Cat', B1: 'Pick', B2: 'Yes', D1: 'Yes', E1: 'Off', E2: 'Kept' },
        after:
          '<autoFilter ref="A1:B2"><filterColumn colId="0"><filters><filter val="Cat"/></filters></filterColumn></autoFilter>' +
          '<dataValidations count="1"><dataValidation type="list" sqref="B2"><formula1>$D$1:$D$3</formula1></dataValidation></dataValidations>',
      },
      { cells: { A1: 'Name', A2: 'Ann' } },
      {
        cells: { A1: 'Page', A3: 'Row Labels', C9: 'Beside' },
        rels: [['pivotTable', '../pivotTables/pivot1.xml']],
      },
    ],
    {
      'xl/pivotCache/cache1.xml': `<pivotCacheDefinition xmlns="${MAIN}"><cacheSource type="worksheet"><worksheetSource ref="A1:A2" sheet="Sheet2"/></cacheSource></pivotCacheDefinition>`,
      'xl/pivotTables/pivot1.xml': `<pivotTableDefinition xmlns="${MAIN}"><location ref="A3:A5" rowPageCount="1"/></pivotTableDefinition>`,
    },
  )
  expect(await offered(source)).toEqual(['Item', 'Pick', 'Off', 'Kept', 'Beside'])
  expect(await stays(source)).toEqual(['Cat', 'Yes', 'Name', 'Ann', 'Page', 'Row Labels'])
})

it('another workbook keeps nothing, and a place made of texts keeps these and the sheet names', async () => {
  const outside = book([{ cells: { A1: 'Free', B1: '=VLOOKUP(C1,[1]Data!A:B,2,0)', C1: 'Key' } }])
  expect(await stays(outside)).toEqual(['Key'])
  const made = book([{ cells: { A1: 'Free', B1: '=INDIRECT(C1&"!A1")', C1: 'Sheet1' } }])
  expect(await offered(made)).toEqual(['Free'])
  expect(await stays(made)).toEqual(['Sheet1', 'Sheet1'])
  const anywhere = book([{ cells: { A1: 'Free', B1: '=MATCH("x",INDIRECT(C1),0)' } }])
  expect(await offered(anywhere)).toEqual([])
})

it('sheet names are legal and unique, and the plan names the sheets anew', async () => {
  const source = book([{ name: 'Costs', cells: { A1: 'Rent' } }, { name: 'Income' }])
  const { edits } = await workbookTextEdits(
    source,
    { 's1/name': 'Zahlen: alle', 's2/name': 'zahlen_ alle', 's1/A1': '=Miete' },
    'de',
  )
  expect(edits.names).toEqual([
    { sheet: 'Costs', name: 'Zahlen_ alle' },
    { sheet: 'Income', name: 'zahlen_ alle (2)' },
  ])
  const plan = workbookTextPlan(edits)
  expect(plan.cells).toMatchObject([{ sheetName: 'Zahlen_ alle', cell: { value: '=Miete' } }])
  expect(plan.sheets?.renames[0]).toEqual({ sheetName: 'Costs', newName: 'Zahlen_ alle' })
})

it('chart titles, comments, headers and footers are offered; a signed comment is named', async () => {
  const title = (text: string) =>
    `<c:title><c:tx><c:rich><a:p><a:r><a:t>${text}</a:t></a:r></a:p></c:rich></c:tx></c:title>`
  const source = book(
    [
      {
        name: '1',
        after:
          '<headerFooter><oddHeader>&amp;C&amp;BPlan for R&amp;&amp;D, page &amp;P</oddHeader></headerFooter>',
        rels: [
          ['drawing', '../drawings/drawing1.xml'],
          ['comments', '../comments1.xml'],
          ['threadedComment', '../threadedComments/t1.xml'],
        ],
      },
    ],
    {
      'xl/drawings/drawing1.xml': '<x/>',
      'xl/drawings/_rels/drawing1.xml.rels': rels(['chart', '../charts/chart1.xml']),
      'xl/charts/chart1.xml': `<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><c:chart>${title('Sales')}<c:plotArea><c:catAx>${title('Month')}</c:catAx><c:valAx>${title('Euro')}</c:valAx></c:plotArea></c:chart></c:chartSpace>`,
      'xl/comments1.xml': `<comments xmlns="${MAIN}"><authors><author>Ann</author></authors><commentList><comment ref="A1" authorId="0"><text><r><rPr><b/></rPr><t>Ann:</t></r><r><t>\nCheck this</t></r></text></comment><comment ref="B2" authorId="0"><text><t>mirror</t></text></comment></commentList></comments>`,
      'xl/threadedComments/t1.xml':
        '<ThreadedComments xmlns="http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments"><threadedComment ref="B2" id="1"><text>Signed</text></threadedComment></ThreadedComments>',
    },
  )
  const { texts, kept } = await workbookTexts(source)
  expect(texts.map(({ id, text }) => [id, text])).toEqual([
    ['s1/chart1/title', 'Sales'],
    ['s1/chart1/category', 'Month'],
    ['s1/chart1/value', 'Euro'],
    ['s1/note/A1', '<1>Ann:</1><2/><3>Check this</3>'],
    ['s1/header/center', 'Plan for R&D, page'],
  ])
  expect(kept).toEqual([{ place: 'comment', at: '1!B2', text: 'Signed', why: 'thread' }])
  const { edits } = await workbookTextEdits(
    source,
    {
      's1/chart1/title': 'Verkauf',
      's1/chart1/value': 'x'.repeat(256),
      's1/note/A1': '<1>Ann:</1><2/><3>Prüfen</3>',
      's1/header/center': 'F&E-Plan, Seite',
    },
    'de',
  ).then((done) => {
    expect(done.tooLong.map(({ id }) => id)).toEqual(['s1/chart1/value'])
    return done
  })
  expect(edits.charts).toMatchObject([
    { chartPath: 'xl/charts/chart1.xml', title: 'Verkauf', texts: [{ id: 's1/chart1/title' }] },
  ])
  expect(edits.notes[0]!.notes.map(({ text }) => text)).toEqual(['Ann:\nPrüfen', 'mirror'])
  expect(edits.pages).toEqual([{ sheet: '1', header: { center: 'F&&E-Plan, Seite &P' } }])
})

it('Arabic turns the sheets right-to-left, and English turns them back', async () => {
  const source = book([{ cells: { A1: 'One' } }])
  const arabic = await workbookTextEdits(source, { 's1/A1': 'واحد' }, 'ar')
  expect(arabic.edits.pages).toEqual([{ sheet: 'Sheet1', rightToLeft: true }])
  const back = book([
    {
      before: '<sheetViews><sheetView rightToLeft="1" workbookViewId="0"/></sheetViews>',
      cells: { A1: 'واحد' },
    },
  ])
  expect((await workbookTextEdits(back, {}, 'en')).edits.pages).toEqual([
    { sheet: 'Sheet1', rightToLeft: false },
  ])
})

it('wrong marks and unknown ids are refused', async () => {
  const source = book([{ cells: { A1: 'a\nb' } }])
  await expect(workbookTextEdits(source, { 's1/A1': 'x', 's9/A1': 'y' }, 'de')).rejects.toThrow(
    /no text has the id s9\/A1.*marks.*s1\/A1/s,
  )
})
