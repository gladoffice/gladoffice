// SPDX-License-Identifier: Apache-2.0
// The workbook behind a chart: kept, edited in its cells, or replaced and reported.
import { readFileSync } from 'node:fs'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  addChart,
  createBlankPptx,
  duplicateSlide,
  editChartElement,
  markChartEditable,
  openPptx,
  replacedChartWorkbooks,
  resolveTarget,
  savePptx,
  type OpenedPptx,
} from '../../src/glad'

type Parts = Record<string, string>
const zip = (parts: Parts) =>
  zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, strToU8(v)])))
const unzip = (bytes: Uint8Array): Parts =>
  Object.fromEntries(Object.entries(unzipSync(bytes)).map(([k, v]) => [k, strFromU8(v)]))

const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const S = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
const rels = (...of: [string, string][]) =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${of
    .map(
      ([type, target], i) =>
        `<Relationship Id="rId${i + 1}" Type="${R}/${type}" Target="${target}"/>`,
    )
    .join('')}</Relationships>`
const text = (ref: string, i: number) => `<c r="${ref}" s="1" t="s"><v>${i}</v></c>`
const num = (ref: string, v: number) => `<c r="${ref}" s="1"><v>${v}</v></c>`

/** a table B2:D4 on "My data" (North 10 20, South 30 40), a total under it, and a second sheet */
const BOOK: Parts = {
  '[Content_Types].xml': `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TYPE}.sheet.main+xml"/><Override PartName="/xl/calcChain.xml" ContentType="${TYPE}.calcChain+xml"/></Types>`,
  '_rels/.rels': rels(['officeDocument', 'xl/workbook.xml']),
  'xl/workbook.xml': `<workbook xmlns="${S}" xmlns:r="${R}"><sheets><sheet name="Notes" sheetId="1" r:id="rId1"/><sheet name="My data" sheetId="2" r:id="rId2"/></sheets><calcPr calcId="191029"/></workbook>`,
  'xl/_rels/workbook.xml.rels': rels(
    ['worksheet', 'worksheets/sheet1.xml'],
    ['worksheet', 'worksheets/sheet2.xml'],
    ['sharedStrings', 'sharedStrings.xml'],
    ['calcChain', 'calcChain.xml'],
  ),
  'xl/calcChain.xml': `<calcChain xmlns="${S}"><c r="C6" i="2"/><c r="A1" i="1"/></calcChain>`,
  'xl/sharedStrings.xml': `<sst xmlns="${S}">${['Region', 'North', 'South', 'Q1', 'Q2', 'Kept note']
    .map((t) => `<si><t>${t}</t></si>`)
    .join('')}</sst>`,
  'xl/worksheets/sheet1.xml': `<worksheet xmlns="${S}"><sheetData><row r="1"><c r="A1"><f>'My data'!C6*2</f><v>60</v></c><c r="B1" t="s"><v>5</v></c></row></sheetData></worksheet>`,
  'xl/worksheets/sheet2.xml': `<worksheet xmlns="${S}" xmlns:r="${R}"><dimension ref="B2:D6"/><sheetData><row r="2" spans="2:4">${text('B2', 0)}${text('C2', 1)}${text('D2', 2)}</row><row r="3" spans="2:4">${text('B3', 3)}${num('C3', 10)}${num('D3', 30)}</row><row r="4" spans="2:4">${text('B4', 4)}${num('C4', 20)}${num('D4', 40)}</row><row r="6"><c r="C6"><f>SUM(C3:C4)</f><v>30</v></c></row></sheetData><tableParts count="1"><tablePart r:id="rId1"/></tableParts></worksheet>`,
  'xl/worksheets/_rels/sheet2.xml.rels': rels(['table', '../tables/table1.xml']),
  'xl/tables/table1.xml': `<table xmlns="${S}" id="1" name="T" displayName="T" ref="B2:D4"><autoFilter ref="B2:D4"/><tableColumns count="3"><tableColumn id="1" name="Region"/><tableColumn id="2" name="North"/><tableColumn id="3" name="South"/></tableColumns></table>`,
}
const DATA = 'xl/worksheets/sheet2.xml'
const TABLE = 'xl/tables/table1.xml'
/** the workbooks of a package, without the folder's own entry */
const books = (parts: object) => Object.keys(parts).filter((p) => /^ppt\/embeddings\/./.test(p))
const cell = (book: Parts, ref: string, part = DATA) =>
  new RegExp(`<c r="${ref}"[^>]*?(?:/>|>.*?</c>)`).exec(book[part]!)?.[0]

interface Deck {
  opened: OpenedPptx
  chart: string
  /** the chart part of slide `i` and what its workbook relationship leads to */
  book(i?: number): { xml: string; path: string; bytes?: Uint8Array; parts: Parts; refs: string[] }
  edit(patch: Parameters<typeof editChartElement>[3]): boolean
}
const chartOf = (opened: OpenedPptx, i = 0) =>
  opened.deck.slides[i]!.elements.find((e) => e.type === 'chart')!

function deckOf(opened: OpenedPptx): Deck {
  const { archive } = opened
  return {
    opened,
    chart: chartOf(opened).id,
    book(i = 0) {
      const slide = opened.deck.slides[i]!.path
      const rid = /<c\w*:chart\b[^>]*\br:id="([^"]+)"/.exec(
        chartOf(opened, i).anchor.originalXml,
      )![1]!
      const chart = resolveTarget(slide, archive.readRels(slide).get(rid)!.target)
      const xml = archive.readText(chart)!
      const rel = archive.readRels(chart).get(/externalData\b[^>]*r:id="([^"]+)"/.exec(xml)![1]!)!
      const path = rel.targetMode === 'External' ? rel.target : resolveTarget(chart, rel.target)
      const bytes = archive.entries.get(path)
      return {
        xml,
        path,
        bytes,
        parts: bytes?.[0] === 0x50 ? unzip(bytes) : {},
        refs: [...xml.matchAll(/<cx?:f\b[^>]*>([^<]*)/g)].map((m) => m[1]!),
      }
    },
    edit: (patch) => editChartElement(opened, 0, chartOf(opened).id, patch),
  }
}

/** a deck whose chart was made elsewhere: `book` as `chart.<ext>`, the references on "My data" */
async function deck(book: Uint8Array | null, ext = 'xlsx', type = `${TYPE}.sheet`): Promise<Deck> {
  const made = await openPptx(await createBlankPptx())
  addChart(made, 0, {
    kind: 'bar',
    categories: ['Q1', 'Q2'],
    series: [
      { name: 'North', values: [10, 20] },
      { name: 'South', values: [30, 40] },
    ],
    offset: { x: 0, y: 0, cx: 9144000, cy: 4572000 },
  })
  const parts = unzipSync(await savePptx(made))
  const at = books(parts)[0]!
  delete parts[at]
  if (book) parts[`ppt/embeddings/chart.${ext}`] = new Uint8Array(book)
  const change = (path: string, to: (xml: string) => string) =>
    (parts[path] = strToU8(to(strFromU8(parts[path]!))))
  change('ppt/charts/chart1.xml', (xml) =>
    xml.replace(
      /Sheet1!\$([A-C])\$(\d)(?::\$[A-C]\$(\d))?/g,
      (_all, col: string, a: string, b?: string) => {
        const c = String.fromCharCode(col.charCodeAt(0) + 1)
        return `'My data'!$${c}$${+a + 1}${b ? `:$${c}$${+b + 1}` : ''}`
      },
    ),
  )
  change('ppt/charts/_rels/chart1.xml.rels', (xml) =>
    xml.replace(/Target="[^"]*embeddings[^"]*"/, () =>
      book
        ? `Target="../embeddings/chart.${ext}"`
        : 'Target="file:///C:/plan&amp;co.xlsx" TargetMode="External"',
    ),
  )
  change('[Content_Types].xml', (xml) =>
    xml
      .replace(/<Default Extension="xlsx"[^>]*>/, '')
      .replace('</Types>', () =>
        book
          ? `<Override PartName="/ppt/embeddings/chart.${ext}" ContentType="${type}"/></Types>`
          : '</Types>',
      ),
  )
  return deckOf(await openPptx(zipSync(parts)))
}

describe("a chart's workbook", () => {
  it('stays byte for byte, with its references, when the title, colours, type or axes change', async () => {
    const book = zip(BOOK)
    const d = await deck(book)
    const { refs } = d.book()
    const patches: Parameters<typeof editChartElement>[3][] = [
      { title: 'Sales' },
      { colorScheme: ['#112233', '#445566'] },
      { kind: 'line', gridlines: true, catAxisTitle: 'Quarter' },
      { kind: 'scatter' },
      { kind: 'barStacked' },
    ]
    for (const patch of patches) {
      expect(d.edit(patch)).toBe(true)
      expect(d.book()).toMatchObject({ path: 'ppt/embeddings/chart.xlsx', refs })
      expect(d.book().bytes).toEqual(book)
    }
    expect(replacedChartWorkbooks(d.opened)).toBe(0)
    const saved = unzipSync(await savePptx(d.opened))
    expect(books(saved)).toHaveLength(1)
  })

  it('gets the changed values in its cells; its other sheets, formulas and formats stay', async () => {
    const d = await deck(zip(BOOK))
    const { refs, xml: was } = d.book()
    const series = [
      { name: 'North', values: [10, 25] },
      { name: 'South', values: [30, 40] },
    ]
    expect(d.edit({ series })).toBe(true)
    const { parts, refs: after, path, xml } = d.book()
    // the look the model has not (label formats, gaps, ticks) is in what stays of the part
    expect(xml).toBe(was.replace('<c:v>20</c:v>', '<c:v>25</c:v>'))
    expect(d.opened.deck.slides[0]!.elements).toMatchObject([{ chart: { series } }])
    expect(replacedChartWorkbooks(d.opened)).toBe(0)
    expect([path, after]).toEqual(['ppt/embeddings/chart.xlsx', refs])
    expect(xml).toContain('<c:v>25</c:v>')
    expect(cell(parts, 'C4')).toBe('<c r="C4" s="1"><v>25</v></c>')
    for (const ref of ['B2', 'C2', 'C3', 'D3', 'D4']) expect(cell(parts, ref)).toBe(cell(BOOK, ref))
    // the results of the old figures go; Excel works them out when the workbook opens
    expect(cell(parts, 'C6')).toBe('<c r="C6"><f>SUM(C3:C4)</f></c>')
    expect(cell(parts, 'A1', 'xl/worksheets/sheet1.xml')).toBe(
      `<c r="A1"><f>'My data'!C6*2</f></c>`,
    )
    expect(parts['xl/workbook.xml']).toMatch(/<calcPr [^>]*fullCalcOnLoad="1"/)
    expect(parts['xl/calcChain.xml']).toBeUndefined()
    expect(JSON.stringify(parts)).not.toContain('calcChain')
    for (const part of [TABLE, 'xl/sharedStrings.xml']) expect(parts[part]).toBe(BOOK[part])
  })

  it('has empty cells for cleared names and categories, as the chart has, and takes new ones', async () => {
    const { 'xl/worksheets/_rels/sheet2.xml.rels': _rels, [TABLE]: _table, ...plain } = BOOK
    plain[DATA] = plain[DATA]!.replace(/<tableParts.*<\/tableParts>/, '')
    const d = await deck(zip(plain))
    const { xml: was } = d.book()
    const values = [
      [10, 20],
      [30, 40],
    ]
    const named = (...names: string[]) => names.map((name, i) => ({ name, values: values[i]! }))
    expect(d.edit({ categories: ['', ''], series: named('', 'South') })).toBe(true)
    const { parts, xml } = d.book()
    expect(xml).toBe(was.replace(/<c:pt idx="\d"><c:v>(?:North|Q1|Q2)<\/c:v><\/c:pt>/g, ''))
    for (const ref of ['B3', 'B4', 'C2']) expect(cell(parts, ref)).not.toContain('<v>')
    const chart = { categories: ['', ''], series: named('', 'South') }
    expect(d.opened.deck.slides[0]!.elements).toMatchObject([{ chart }])
    expect(d.edit({ categories: ['a', 'b'], series: named('c', 'South') })).toBe(true)
    expect(d.book().xml).toBe(
      was.replaceAll('>Q1<', '>a<').replaceAll('>Q2<', '>b<').replace('>North<', '>c<'),
    )
    expect(replacedChartWorkbooks(d.opened)).toBe(0)
  })

  it('is replaced for a cleared name, as a column of a table has one, and shows nothing old', async () => {
    const d = await deck(zip(BOOK))
    const series = [10, 30].map((v) => ({ name: '', values: [v, v] }))
    expect(d.edit({ categories: ['', ''], series })).toBe(true)
    expect(replacedChartWorkbooks(d.opened)).toBe(1)
    const { xml, refs } = d.book()
    for (const gone of ['North', 'Q1', 'My data']) expect(xml).not.toContain(gone)
    expect(refs.slice(0, 3)).toEqual(['Sheet1!$B$1', 'Sheet1!$A$2:$A$3', 'Sheet1!$B$2:$B$3'])
  })

  it('takes new names, a new category and a new series, its table with them', async () => {
    const d = await deck(zip(BOOK))
    const series = [
      { name: 'East & West', values: [10, 20, 21] },
      { name: 'South', values: [30, 40, 41] },
      { name: 'New', values: [1, 2, 3] },
    ]
    expect(d.edit({ categories: ['Q1', 'Q2', 'Q3'], series })).toBe(true)
    const { parts, refs } = d.book()
    expect(replacedChartWorkbooks(d.opened)).toBe(0)
    expect([...new Set(refs)]).toEqual(
      ['$C$2', '$B$3:$B$5', '$C$3:$C$5', '$D$2', '$D$3:$D$5', '$E$2', '$E$3:$E$5'].map(
        (r) => `'My data'!${r}`,
      ),
    )
    expect(cell(parts, 'C2')).toContain('East &amp; West')
    expect(cell(parts, 'B5')).toContain('Q3')
    expect(cell(parts, 'E5')).toContain('<v>3</v>')
    expect(parts[DATA]!.indexOf('r="5"')).toBeLessThan(parts[DATA]!.indexOf('r="6"'))
    expect(parts[TABLE]).toContain('ref="B2:E5"><autoFilter ref="B2:E5"/><tableColumns count="4">')
    expect(
      [...parts[TABLE]!.matchAll(/<tableColumn id="(\d)" name="([^"]*)"/g)].map((m) => m.slice(1)),
    ).toEqual([
      ['1', 'Region'],
      ['2', 'East &amp; West'],
      ['3', 'South'],
      ['4', 'New'],
    ])
    // the name nothing shows any more is gone from the workbook
    expect(JSON.stringify(parts)).not.toContain('North')
    expect(JSON.stringify(parts)).toContain('Kept note')
  })

  it('loses the cells of a category and a series that went', async () => {
    const d = await deck(zip(BOOK))
    expect(d.edit({ categories: ['Q1'], series: [{ name: 'South', values: [30] }] })).toBe(true)
    const { parts, refs } = d.book()
    expect(replacedChartWorkbooks(d.opened)).toBe(0)
    expect(refs).toEqual(["'My data'!$C$2", "'My data'!$B$3:$B$3", "'My data'!$C$3:$C$3"])
    expect(parts[TABLE]).toContain('ref="B2:C3"><autoFilter ref="B2:C3"/><tableColumns count="2">')
    expect(JSON.stringify(parts)).not.toMatch(/North|Q2|<v>(10|20|40)<\/v>/)
  })

  it.each([
    ['cells that hold something else', BOOK, { categories: ['a', 'b', 'c', 'd'], n: 4 }],
    [
      'a formula shared with other cells',
      {
        ...BOOK,
        [DATA]: BOOK[DATA]!.replace(
          '<v>10</v>',
          '<f t="shared" ref="C3:C4" si="0">A1</f><v>10</v>',
        ),
      },
      { categories: ['Q1', 'Q2'], n: 2 },
    ],
    [
      'a sheet that is not there',
      { ...BOOK, 'xl/workbook.xml': BOOK['xl/workbook.xml']!.replace('My data', 'Data') },
      { categories: ['Q1', 'Q2'], n: 2 },
    ],
  ])('is replaced, and that is said, when new data would need %s', async (_why, book, to) => {
    const d = await deck(zip(book as Parts))
    const values = Array.from({ length: to.n }, (_, i) => 70 + i)
    const series = ['North', 'South'].map((name) => ({ name, values }))
    expect(d.edit({ categories: to.categories, series })).toBe(true)
    expect(replacedChartWorkbooks(d.opened)).toBe(1)
    const { parts, refs } = d.book()
    expect(refs[0]).toBe('Sheet1!$B$1')
    expect(parts['xl/worksheets/sheet1.xml']).toContain('<v>70</v>')
    expect(books(unzipSync(await savePptx(d.opened)))).toHaveLength(1)
  })

  it('is edited in place in an .xlsm too, macros kept', async () => {
    const type = 'application/vnd.ms-excel.sheet.macroEnabled.12'
    const d = await deck(zip({ ...BOOK, 'xl/vbaProject.bin': 'MACROS' }), 'xlsm', type)
    expect(d.edit({ categories: ['Q1', 'Second'] })).toBe(true)
    expect(replacedChartWorkbooks(d.opened)).toBe(0)
    const { path, parts } = d.book()
    expect(path).toBe('ppt/embeddings/chart.xlsm')
    expect(cell(parts, 'B4')).toContain('Second')
    expect(parts['xl/vbaProject.bin']).toBe('MACROS')
    const types = strFromU8(unzipSync(await savePptx(d.opened))['[Content_Types].xml']!)
    expect(types).toContain(`Extension="xlsm" ContentType="${type}"`)
  })

  it.each([
    ['xlsb', 'application/vnd.ms-excel.sheet.binary.macroEnabled.12'],
    ['xls', 'application/vnd.ms-excel'],
  ])(
    'stays for a title, and an .xlsx replaces it for data, when it is an .%s',
    async (ext, type) => {
      const d = await deck(strToU8('OLD WORKBOOK'), ext, type)
      expect(d.edit({ title: 'Sales' })).toBe(true)
      expect(d.book().path).toBe(`ppt/embeddings/chart.${ext}`)
      expect(strFromU8(d.book().bytes!)).toBe('OLD WORKBOOK')
      expect(replacedChartWorkbooks(d.opened)).toBe(0)
      expect(d.edit({ categories: ['Q1', 'Second'] })).toBe(true)
      expect(replacedChartWorkbooks(d.opened)).toBe(1)
      const { path, parts } = d.book()
      expect(path).toMatch(/\.xlsx$/)
      expect(parts['xl/sharedStrings.xml']).toContain('Second')
      const saved = unzipSync(await savePptx(d.opened))
      expect(books(saved)).toEqual([path])
      expect(strFromU8(saved['[Content_Types].xml']!)).toMatch(
        /Extension="xlsx" ContentType="[^"]*spreadsheetml\.sheet"/,
      )
    },
  )

  it('stays linked for a title when it is a file elsewhere, and new data say that the link goes', async () => {
    const d = await deck(null)
    expect(d.edit({ title: 'Sales' })).toBe(true)
    expect(d.book().path).toBe('file:///C:/plan&co.xlsx')
    expect(replacedChartWorkbooks(d.opened)).toBe(0)
    expect(d.edit({ categories: ['Q1', 'Second'] })).toBe(true)
    expect(d.book().path).toMatch(/\.xlsx$/)
    expect(replacedChartWorkbooks(d.opened)).toBe(1)
  })

  it("of a copied slide's chart is edited apart from the original's", async () => {
    const book = zip(BOOK)
    const d = await deck(book)
    duplicateSlide(d.opened, 0)
    expect(d.edit({ categories: ['Q1', 'Second'] })).toBe(true)
    expect(cell(d.book(0).parts, 'B4')).toContain('Second')
    expect(d.book(1).bytes).toEqual(book)
    expect(d.book(1).path).not.toBe(d.book(0).path)
  })

  it('of a chart of the 2014 extension follows the same rule', async () => {
    const opened = await openPptx(await createBlankPptx())
    const { elementId } = addChart(opened, 0, {
      kind: 'waterfall',
      categories: ['Start', 'Up'],
      series: [{ name: 'Cash', values: [5, 3] }],
      offset: { x: 0, y: 0, cx: 9144000, cy: 4572000 },
    })!
    const d = deckOf(opened)
    const { path, bytes } = d.book()
    const own = unzip(bytes!)
    const book = zip({ ...own, 'xl/extra.xml': '<x/>' })
    opened.archive.entries.set(path, book)
    expect(editChartElement(opened, 0, elementId, { title: 'Cash flow' })).toBe(true)
    expect(d.book().bytes).toEqual(book)
    expect(
      editChartElement(opened, 0, elementId, { series: [{ name: 'Cash', values: [5, 4] }] }),
    ).toBe(true)
    expect(d.book().parts['xl/extra.xml']).toBe('<x/>')
    expect(cell(d.book().parts, 'B3', 'xl/worksheets/sheet1.xml')).toBe('<c r="B3"><v>4</v></c>')
  })

  it("Office's own keeps a second series' range of its own through a title and new data", async () => {
    const opened = await openPptx(
      readFileSync(new URL('../../../../fixtures/slides/05-charts.pptx', import.meta.url)),
    )
    const slide = opened.deck.slides.findIndex((s) =>
      s.elements.some((e) => e.type === 'chart' && e.chart.kind === 'scatter'),
    )
    const el = opened.deck.slides[slide]!.elements.find(
      (e) => e.type === 'chart' && e.chart.kind === 'scatter',
    )!
    markChartEditable(opened.deck.slides[slide]!, el.id)
    const workbooks = () =>
      new Map([...opened.archive.entries].filter(([p]) => p.startsWith('ppt/embeddings/')))
    const before = workbooks()
    expect(editChartElement(opened, slide, el.id, { title: 'Points' })).toBe(true)
    expect(workbooks()).toEqual(before)
    const chart = opened.archive.readText('ppt/charts/chart7.xml')!
    expect(chart).toContain('Sheet1!$A$12:$A$18')
    expect(replacedChartWorkbooks(opened)).toBe(0)
  })
})
