// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// The conditional formats nobody touched are the file's in the saved workbook too
// (docs/spec/editors/spreadsheet.md, Rules of the file).
import { strFromU8, unzipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'
import {
  applyStructuralOps,
  type StructuralOp,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import { setToastEmitter } from '@gladoffice/ui/toast-bus'
import { applyAiConditionalFormat } from '../src/renderer/univer-sync/ai-apply'
import { applyFilterCriteria } from '../src/renderer/univer-sync/filters'
import {
  changeLines,
  controllers,
  fileRules,
  formatBook,
  gridRules,
  painted,
  paintFormat,
  paste,
  select,
} from './helpers/format-grid'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

afterEach(closeWorkbooks)

type Live = Awaited<ReturnType<typeof liveWorkbook>>
const SHEET = 'Sheet1'
const FIRST = 'xl/worksheets/sheet1.xml'

const block = (ranges: string, rule: string) =>
  `<conditionalFormatting sqref="${ranges}">${rule}</conditionalFormatting>`
// what the grid cannot show: a date rule, "contains" without its text, the borders of the style
const FORMATS =
  block(
    'A2:A9 C2:C9',
    '<cfRule type="expression" dxfId="0" priority="1" stopIfTrue="1"><formula>$B2&gt;$F$1</formula></cfRule>' +
      '<cfRule type="timePeriod" dxfId="1" priority="2" timePeriod="today"><formula>FLOOR(A2,1)=TODAY()</formula></cfRule>',
  ) +
  block(
    'E2:E9',
    '<cfRule type="containsText" dxfId="1" priority="3" operator="containsText">' +
      '<formula>NOT(ISERROR(SEARCH(E$1,E2)))</formula></cfRule>',
  ) +
  block(
    'B2:B9',
    '<cfRule type="dataBar" priority="5"><dataBar><cfvo type="min"/><cfvo type="max"/>' +
      '<color rgb="FF638EC6"/></dataBar><extLst><ext uri="{B025F937-C7B1-47D3-B67F-A62EFF666E3E}"' +
      ' xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main">' +
      '<x14:id>{1F2E3D4C-0001-4A5B-8C7D-000000000001}</x14:id></ext></extLst></cfRule>',
  ) +
  '<extLst><ext uri="{78C0D931-6437-407d-A8EE-F0AAD7539E65}"' +
  ' xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main">' +
  '<x14:conditionalFormattings><x14:conditionalFormatting' +
  ' xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main">' +
  '<x14:cfRule type="dataBar" id="{1F2E3D4C-0001-4A5B-8C7D-000000000001}">' +
  '<x14:dataBar minLength="0" maxLength="100" gradient="0"><x14:cfvo type="autoMin"/>' +
  '<x14:cfvo type="autoMax"/></x14:dataBar></x14:cfRule><xm:sqref>B2:B9</xm:sqref>' +
  '</x14:conditionalFormatting></x14:conditionalFormattings></ext></extLst>'
const STYLES =
  '<dxfs count="2"><dxf><font><b/></font><border><left style="hair"><color theme="4"/></left></border></dxf>' +
  '<dxf><font><i/></font></dxf></dxfs>'

const open = async () =>
  liveWorkbook(
    await formatBook(
      { F1: 10, E1: 'x', B2: 1, B3: 20, B4: 1, B5: 20, B6: 1, B7: 20, B8: 1, B9: 20, E3: 'xy' },
      FORMATS,
      STYLES,
    ),
  )
const xmlOf = (bytes: Uint8Array, path = FIRST) => strFromU8(unzipSync(bytes)[path]!)

const fill = '<filterColumn colId="0"><colorFilter dxfId="0"/></filterColumn>'
const icon = '<filterColumn colId="1"><iconFilter iconSet="3Arrows" iconId="2"/></filterColumn>'
const redFill =
  '<dxfs count="1"><dxf><fill><patternFill><bgColor rgb="FFFF0000"/></patternFill></fill></dxf></dxfs>'

async function openFilter(...args: Parameters<typeof formatBook>) {
  const live = await liveWorkbook(await formatBook(...args))
  live.runtime.univer.__getInjector().createInstance(controllers.get('SheetsCfRenderController')!)
  return { live, sheet: live.sheet(SHEET) }
}

it('a filter change distinguishes equal values by their fill and icon', async () => {
  const { live, sheet } = await openFilter(
    { A1: 'A', B1: 'B', C1: 'C', A2: 5, B2: 5, C2: 1, A3: 5, B3: 5, C3: 1, A4: 5, B4: 5, C4: 1 },
    `<autoFilter ref="A1:C4">${fill}${icon}</autoFilter>` +
      block(
        'A2:A3',
        '<cfRule type="cellIs" dxfId="0" priority="1" operator="equal"><formula>5</formula></cfRule>',
      ) +
      block(
        'B2 B4',
        '<cfRule type="iconSet" priority="2"><iconSet iconSet="3Arrows"><cfvo type="num" val="0"/><cfvo type="num" val="2"/><cfvo type="num" val="4"/></iconSet></cfRule>',
      ),
    redFill,
  )
  const shown = () => [2, 3, 4].filter((row) => sheet.getSheet().getRowVisible(row - 1))
  applyFilterCriteria(sheet, 'C', { values: ['1'] })
  expect(shown()).toEqual([2])
  const xml = xmlOf(await live.save())
  expect(xml).toContain(fill + icon)
  expect([...xml.matchAll(/<row r="(\d+)"[^>]*hidden="1"/g)].map((m) => m[1])).toEqual(['3', '4'])
  applyFilterCriteria(sheet, 'B', null)
  expect(shown()).toEqual([2, 3])
})

it('a filter change keeps rows visible while colours and icons are pending', async () => {
  const { live, sheet } = await openFilter(
    { A1: 'Date', B1: 'Due', C1: 'Keep', A2: 60000, B2: 60000, C2: 1, A3: 60001, B3: 60001, C3: 2 },
    `<autoFilter ref="A1:C3">${fill}${icon}</autoFilter>` +
      block(
        'A2:A3',
        '<cfRule type="colorScale" priority="1"><colorScale><cfvo type="num" val="0"/><cfvo type="formula" val="TODAY()"/><color rgb="FFFFFFFF"/><color rgb="FFFF0000"/></colorScale></cfRule>',
      ) +
      block(
        'B2:B3',
        '<cfRule type="iconSet" priority="2"><iconSet iconSet="3Arrows"><cfvo type="num" val="0"/><cfvo type="num" val="1"/><cfvo type="formula" val="TODAY()"/></iconSet></cfRule>',
      ),
    redFill,
  )
  applyFilterCriteria(sheet, 'C', { values: ['1'] })
  expect(sheet.getSheet().getRowVisible(1)).toBe(true)
  expect(xmlOf(await live.save()).match(/<row [^>]*hidden="1"/g)).toEqual(['<row r="3" hidden="1"'])
})

it('a black font filter includes automatic and theme black', async () => {
  const { sheet } = await openFilter(
    { A1: 'Name', B1: 'Keep', A2: 'a', B2: 1, A3: 'b', B3: 1, A4: 'c', B4: 1 },
    '<autoFilter ref="A1:B4"><filterColumn colId="0"><colorFilter cellColor="0" dxfId="0"/></filterColumn></autoFilter>' +
      over('A2', '1') +
      over('A4', '1', 1, 2),
    '<dxfs count="2"><dxf><font><color theme="1"/></font></dxf><dxf><font><color rgb="FFFF0000"/></font></dxf></dxfs>',
  )
  applyFilterCriteria(sheet, 'B', { values: ['1'] })
  expect([2, 3, 4].filter((row) => sheet.getSheet().getRowVisible(row - 1))).toEqual([2, 3])
})

const original = async () =>
  xmlOf(await formatBook({ F1: 10, E1: 'x', B2: 1 }, FORMATS, STYLES)).replace(
    /<sheetData>.*<\/sheetData>/,
    '<sheetData></sheetData>',
  )
const moved = async (ops: StructuralOp[]) =>
  fileRules(applyStructuralOps(await original(), ops, SHEET))

const make = (live: Live, sheet = SHEET, range = 'H2:H4') =>
  applyAiConditionalFormat(live.sheet(sheet), {
    range,
    rule: { kind: 'number', operator: 'greaterThan', value: 5, format: { bold: true } },
  } as Parameters<typeof applyAiConditionalFormat>[1])
const madeRule = 'H2:H4 <cfRule type="cellIs" dxfId="2" operator="greaterThan"><formula>5</formula>'

const ruleOn = (live: Live, startColumn: number) =>
  gridRules(live, SHEET).find(({ ranges }) => ranges[0]!.startColumn === startColumn)!
const insertRow = (live: Live, index: number, sheet = SHEET) =>
  changeLines(live, sheet, { kind: 'insert-rows', index, count: 1 })
/** The bar's cells in the rule and in its part of the extension list. */
const barCells = (xml: string) => [
  /sqref="([^"]*)"><cfRule type="dataBar"/.exec(xml)?.[1],
  /<xm:sqref>([^<]*)/.exec(xml)?.[1],
]
const over = (ranges: string, formula: string, dxf = 0, priority = 1) =>
  block(
    ranges,
    `<cfRule type="expression" dxfId="${dxf}" priority="${priority}"><formula>${formula}</formula></cfRule>`,
  )
const range = (startRow: number, endRow: number, startColumn: number) => ({
  startRow,
  endRow,
  startColumn,
  endColumn: startColumn,
})
/** What the save said about formats it could not write. */
async function saveSaying(live: Live) {
  const said: string[] = []
  setToastEmitter(({ text }) => said.push(text))
  try {
    return { xml: xmlOf(await live.save()), said }
  } finally {
    setToastEmitter(null)
  }
}

const ONE_CELL: Record<string, readonly [(live: Live) => unknown, cells: string]> = {
  'a cell pasted into it': [(live) => paste(live, SHEET, 'K20', 'B4'), 'B2:B3 B5:B9'],
  'the format painter on it': [
    (live) => {
      select(live, SHEET, 'K20')
      paintFormat(live, SHEET, range(3, 3, 1))
    },
    'B2:B3 B5:B9',
  ],
  'one of its cells cleared': [
    (live) => {
      select(live, SHEET, 'B4')
      return live.run('sheet.command.clear-selection-all', {
        ...live.at(SHEET),
        ranges: [range(3, 3, 1)],
      })
    },
    'B2:B3 B5:B9',
  ],
  'one of its cells pasted elsewhere': [(live) => paste(live, SHEET, 'B4', 'B12'), 'B2:B9 B12'],
  'cells inserted in it': [
    (live) =>
      live.run('sheet.command.insert-range-move-down', {
        ...live.at(SHEET),
        range: range(3, 3, 1),
      }),
    'B2:B10',
  ],
  'one of its cells deleted': [
    (live) =>
      live.run('sheet.command.delete-range-move-up', {
        ...live.at(SHEET),
        range: range(3, 3, 1),
      }),
    'B2:B8',
  ],
}

describe('an Excel data bar keeps its part in the extension list with', () => {
  it.each(Object.keys(ONE_CELL))(
    '%s',
    async (name) => {
      const [edit, cells] = ONE_CELL[name]!
      const live = await open()
      await edit(live)
      await live.settle()
      const { xml, said } = await saveSaying(live)
      const [own, listed] = barCells(xml).map((list) => list?.split(' ').sort().join(' '))
      expect(own).toBe(cells.split(' ').sort().join(' '))
      expect(listed).toBe(own)
      expect(xml).toContain('gradient="0"')
      expect(said).toEqual([])
    },
    60_000,
  )
})

describe('the rules of the file', () => {
  it("a data bar with another colour is named, stays the file's and stops no save", async () => {
    const live = await open()
    const { cfId, ranges, rule, stopIfTrue } = ruleOn(live, 1)
    const changed = structuredClone(rule) as unknown as { config: { positiveColor: string } }
    changed.config.positiveColor = '#00FF00'
    live.sheet(SHEET).setConditionalFormattingRule(cfId, {
      cfId,
      ranges,
      stopIfTrue,
      rule: changed as unknown as typeof rule,
    })
    make(live)
    const { xml, said } = await saveSaying(live)
    expect(said).toEqual([expect.stringContaining(`${SHEET}!B2:B9: `)])
    const saved = fileRules(xml)
    expect(saved.filter((entry) => !entry.startsWith(madeRule))).toEqual(await moved([]))
    expect(saved).toHaveLength((await moved([])).length + 1)
  }, 60_000)

  it('a new one on the cells of a deleted data bar is a new one', async () => {
    const live = await open()
    live.sheet(SHEET).deleteConditionalFormattingRule(ruleOn(live, 1).cfId)
    make(live, SHEET, 'B2:B9')
    const { xml, said } = await saveSaying(live)
    expect(said).toEqual([])
    expect(xml).not.toContain('<extLst')
    expect(fileRules(xml)).toContainEqual(expect.stringMatching(/^B2:B9 <cfRule type="cellIs"/))
  }, 60_000)

  it('read a renamed sheet by its new name after rows were inserted there', async () => {
    const live = await liveWorkbook(await formatBook({ A2: 1 }, over('A2:A9', 'A2&gt;Data!$A$1')))
    const book = live.runtime.univerAPI.getActiveWorkbook()!
    expect(await live.run('sheet.command.insert-sheet', { sheet: { name: 'Data' } })).toBe(true)
    const again = await liveWorkbook(await live.save(), 'two.xlsx')
    expect(book).toBeTruthy()
    again.runtime.univerAPI.getActiveWorkbook()!.getSheetByName('Data')!.setName('Zahlen')
    await insertRow(again, 0, 'Zahlen')
    make(again)
    expect(fileRules(xmlOf(await again.save()))[0]).toContain('<formula>A2&gt;Zahlen!$A$2<')
  }, 90_000)

  it('stay beside a new one, however many ranges or rules there are', async () => {
    const odd = Array.from({ length: 150 }, (_, at) => `B${2 * at + 1}`)
    const many = Array.from({ length: 520 }, (_, at) =>
      over(`C${at + 1}`, `C${at + 1}=3`, 0, at + 2),
    )
    const live = await liveWorkbook(
      await formatBook({ B1: 3 }, over(odd.join(' '), 'B1=3') + many.join('')),
    )
    make(live)
    expect(fileRules(xmlOf(await live.save()))).toHaveLength(522)
  }, 120_000)

  it('of one priority change places', async () => {
    const live = await liveWorkbook(
      await formatBook(
        { A2: 5 },
        over('A2:A9', 'A2&gt;1', 0) + over('A2:A9', 'A2&gt;2', 1),
        STYLES,
      ),
    )
    const [first, second] = gridRules(live, SHEET)
    live.sheet(SHEET).moveConditionalFormattingRule(second!.cfId, first!.cfId, 'before')
    const xml = xmlOf(await live.save())
    expect(
      [...xml.matchAll(/priority="(\d)"><formula>([^<]*)/g)].map(([, p, f]) => `${p} ${f}`),
    ).toEqual(['2 A2&gt;1', '1 A2&gt;2'])
  }, 60_000)

  it('are told apart beside one on a whole column, which the grid does not have', async () => {
    const live = await liveWorkbook(
      await formatBook({ B2: 5 }, over('A:A', 'A1&gt;1') + over('B2:B9', 'B2&gt;2', 0, 2)),
    )
    live.sheet(SHEET).deleteConditionalFormattingRule(ruleOn(live, 1).cfId)
    expect(fileRules(xmlOf(await live.save()))).toEqual([
      expect.stringContaining('<formula>A1&gt;1</formula>'),
    ])
  }, 60_000)

  it('stay as they are when one is made, which comes first', async () => {
    const live = await open()
    make(live)
    const xml = xmlOf(await live.save())
    const kept = fileRules(xml).filter((rule) => !rule.startsWith(madeRule))
    expect(kept).toEqual(await moved([]))
    const order = [...xml.matchAll(/<cfRule type="(\w+)"[^>]* priority="(\d+)"/g)]
      .sort(([, , a], [, , b]) => Number(a) - Number(b))
      .map(([, type]) => type)
    expect(order).toEqual(['cellIs', 'expression', 'timePeriod', 'containsText', 'dataBar'])
  }, 60_000)

  it('move with inserted and deleted lines, also those the grid does not show', async () => {
    const live = await open()
    await insertRow(live, 4)
    await changeLines(live, SHEET, { kind: 'remove-cols', index: 3, count: 1 })
    const shown = await painted(live, SHEET)
    const bytes = await live.save()
    expect(fileRules(xmlOf(bytes))).toEqual(
      await moved([
        { kind: 'insert-rows', index: 4, count: 1 },
        { kind: 'remove-cols', index: 3, count: 1 },
      ]),
    )
    expect(await painted(await liveWorkbook(bytes), SHEET)).toEqual(shown)
  }, 60_000)

  it('go only when they are deleted, a data bar with its part in the extension list', async () => {
    const live = await open()
    live.sheet(SHEET).deleteConditionalFormattingRule(ruleOn(live, 1).cfId)
    const xml = xmlOf(await live.save())
    expect(fileRules(xml)).toEqual((await moved([])).filter((rule) => !rule.includes('dataBar')))
    expect(xml).not.toContain('<extLst')
  }, 60_000)

  it('keep the style of the file when their cells are changed, as in the dialog', async () => {
    const live = await open()
    const { cfId, rule, stopIfTrue } = ruleOn(live, 0)
    const { origin: _, ...content } = rule as typeof rule & { origin?: unknown }
    const ranges = [{ startRow: 3, endRow: 6, startColumn: 0, endColumn: 0 }]
    live.sheet(SHEET).setConditionalFormattingRule(cfId, {
      cfId,
      ranges,
      stopIfTrue,
      rule: content as typeof rule,
    })
    const saved = fileRules(xmlOf(await live.save()))
    const before = await moved([])
    expect(saved.filter((entry) => !before.includes(entry))).toEqual([
      'A4:A7 <cfRule type="expression" dxfId="0" stopIfTrue="1"><formula>$B4&gt;$F$1</formula></cfRule>',
    ])
    expect(before.filter((entry) => !saved.includes(entry))).toHaveLength(1)
  }, 60_000)

  it('keep their order in a copy of the sheet', async () => {
    const live = await open()
    await live.run('sheet.command.copy-sheet', live.at(SHEET))
    const names = live.runtime.univerAPI.getActiveWorkbook()!.getSheets()
    const [ids, copied] = names.map((sheet) =>
      gridRules(live, sheet.getSheetName()).map(({ cfId }) => cfId),
    )
    expect(copied).toEqual(ids)
    const saved = await live.save()
    const order = (path: string) => xmlOf(saved, path).match(/<cfRule type="\w+"|priority="\d+"/g)
    expect(order('xl/worksheets/sheet2.xml')).toEqual(order(FIRST))
  }, 60_000)

  it('are the same in a second save, and after Undo in a third', async () => {
    const live = await open()
    await insertRow(live, 4)
    make(live)
    for (let time = 0; time < 2; time++)
      expect(fileRules(xmlOf(await live.save())).filter((r) => !r.startsWith(madeRule))).toEqual(
        await moved([{ kind: 'insert-rows', index: 4, count: 1 }]),
      )
    await live.run('univer.command.undo')
    await live.run('univer.command.undo')
    expect(fileRules(xmlOf(await live.save()))).toEqual(await moved([]))
  }, 60_000)

  it('stay in a copy of the sheet, a renamed one, and beside a deleted one', async () => {
    const live = await open()
    await insertRow(live, 4)
    await live.run('sheet.command.copy-sheet', live.at(SHEET))
    const book = live.runtime.univerAPI.getActiveWorkbook()!
    const copy = book.getSheets().find((sheet) => sheet.getSheetName() !== SHEET)!
    await insertRow(live, 6, copy.getSheetName())
    make(live, copy.getSheetName())
    book.getSheetByName(SHEET)!.setName('Renamed')
    const once: StructuralOp = { kind: 'insert-rows', index: 4, count: 1 }
    const twice: StructuralOp = { kind: 'insert-rows', index: 6, count: 1 }
    const sheets = (bytes: Uint8Array) =>
      Object.keys(unzipSync(bytes))
        .filter((path) => /^xl\/worksheets\/sheet\d+\.xml$/.test(path))
        .sort()
        .map((path) => fileRules(xmlOf(bytes, path)).filter((rule) => !rule.startsWith(madeRule)))
    expect(sheets(await live.save())).toEqual([await moved([once]), await moved([once, twice])])
    await live.run('sheet.command.remove-sheet', live.at('Renamed'))
    expect(sheets(await live.save())).toEqual([await moved([once, twice])])
  }, 90_000)
})
