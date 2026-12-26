// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { CellValueType } from '@univerjs/core'
import { afterEach, expect, it } from 'vitest'
import { FUniver } from '@univerjs/core/lib/facade'
import { UniverSheetsFilterPlugin } from '@univerjs/sheets-filter'
import '@univerjs/sheets-filter/facade'
import { UniverSheetsConditionalFormattingPlugin } from '@univerjs/preset-sheets-conditional-formatting'
import '@univerjs/sheets-conditional-formatting/facade'
import { UniverDataValidationPlugin } from '@univerjs/data-validation'
import { UniverSheetsDataValidationPlugin } from '@univerjs/sheets-data-validation'
import '@univerjs/sheets-data-validation/facade'
import { UniverSheetsNotePlugin } from '@univerjs/preset-sheets-note'
import type {
  AddConditionalFormatOperation,
  WorkbookOperation,
} from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { useRegionFormats } from '@gladoffice/sheets-core/region-formats'
import { iconSetSaveable } from '@gladoffice/xlsx-gateway/gateway/xlsx-cf'
import { toSaveEdits, toSaveHyperlinkEdits, hyperlinkEditAt } from '../src/renderer/edit-journal'
import {
  collectCfStates,
  collectDvStates,
  collectFilterStates,
  collectNoteStates,
} from '../src/renderer/univer-sync'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

type Fixture = ReturnType<typeof ribbonOpsFixture>
const fixtures: Fixture[] = []
afterEach(() => {
  fixtures.splice(0).forEach((f) => f.dispose())
  useRegionFormats(undefined)
})
function fixture() {
  const f = ribbonOpsFixture(true, (univer) => {
    univer.registerPlugin(UniverSheetsFilterPlugin)
    univer.registerPlugin(UniverSheetsConditionalFormattingPlugin)
    univer.registerPlugin(UniverDataValidationPlugin)
    univer.registerPlugin(UniverSheetsDataValidationPlugin)
    univer.registerPlugin(UniverSheetsNotePlugin)
  })
  const api = FUniver.newAPI(f.runtime.univer)
  f.runtime.univerAPI.newDataValidation = api.newDataValidation.bind(api)
  fixtures.push(f)
  return f
}
async function apply(f: Fixture, ...ops: WorkbookOperation[]) {
  const result = await f.runOps(ops)
  await settle()
  expect(result).toMatchObject({ ok: true })
}
async function undo(f: Fixture) {
  await f.runtime.univerAPI.undo()
  await settle()
}
const edits = (f: Fixture) => toSaveEdits(f.state.editJournal)
const area = { startRow: 0, endRow: 3, startColumn: 0, endColumn: 2 }
async function filterFixture() {
  const f = fixture()
  f.sheet()
    .getRange('A1:C4')
    .setValues([
      ['Name', 'Region', 'Sales'],
      ['a', 'West', 1],
      ['b', 'East', 2],
      ['c', 'West', 3],
    ])
  await apply(f, { op: 'set_filter', sheetId: 'data', range: 'A1:C4' })
  return f
}

it('clear_range clears values and formulas in the live grid and save and undo restores them', async () => {
  const f = fixture()
  f.sheet()
    .getRange('B2:C3')
    .setValues([
      [7, '=B2*2'],
      ['keep style', true],
    ])
  f.sheet().getRange('B2').setFontWeight('bold')
  await settle()
  const before = structuredClone(f.sheet().getRange('B2:C3').getCellDatas())
  await apply(f, { op: 'clear_range', sheetId: 'data', range: 'B2:C3' })
  expect(f.sheet().getRange('B2:C3').getValues()).toEqual([
    [null, null],
    [null, null],
  ])
  expect(f.sheet().getRange('C2').getFormula()).toBe('')
  expect(f.sheet().getRange('B2').getCellStyleData()?.bl).toBe(1)
  expect(edits(f)).toContainEqual(
    expect.objectContaining({ row: 1, column: 2, value: null, writeValue: true }),
  )
  await undo(f)
  expect(f.sheet().getRange('B2:C3').getCellDatas()).toEqual(before)
  expect(edits(f)).toContainEqual(expect.objectContaining({ row: 1, column: 2, formula: '=B2*2' }))
})

it('clear_range executes a bulk clear and undo restores the last row and saved formula', async () => {
  const f = fixture()
  f.sheet().insertRowsAfter(39, 200)
  f.sheet().getRange('B2').setValue('first')
  f.sheet().getRange('J220').setValue('=A1*3')
  await settle()
  await apply(f, { op: 'clear_range', sheetId: 'data', range: 'A1:J220' })
  expect(f.sheet().getRange('B2').getValue()).toBeNull()
  expect(f.sheet().getRange('J220').getFormula()).toBe('')
  expect(edits(f)).toContainEqual(
    expect.objectContaining({ row: 219, column: 9, value: null, writeValue: true }),
  )
  await undo(f)
  expect(f.sheet().getRange('B2').getValue()).toBe('first')
  expect(f.sheet().getRange('J220').getFormula()).toBe('=A1*3')
  expect(edits(f)).toContainEqual(
    expect.objectContaining({ row: 219, column: 9, formula: '=A1*3' }),
  )
})

it('fill_range tiles values and styles and shifts relative formulas in the grid and save with undo', async () => {
  const f = fixture()
  f.sheet()
    .getRange('B2:C2')
    .setValues([[5, '=B2+$A$1']])
  f.sheet().getRange('B2').setFontWeight('bold')
  f.sheet()
    .getRange('B4:C5')
    .setValues([
      ['old', 8],
      [9, 10],
    ])
  await apply(f, { op: 'fill_range', sheetId: 'data', source: 'B2:C2', target: 'B4:C5' })
  expect(f.sheet().getRange('B4:B5').getValues()).toEqual([[5], [5]])
  expect(f.sheet().getRange('C4:C5').getFormulas()).toEqual([['=B4+$A$1'], ['=B5+$A$1']])
  expect(f.sheet().getRange('B5').getCellStyleData()?.bl).toBe(1)
  expect(edits(f)).toContainEqual(
    expect.objectContaining({ row: 4, column: 2, formula: '=B5+$A$1' }),
  )
  expect(edits(f)).toContainEqual(
    expect.objectContaining({
      row: 4,
      column: 1,
      value: 5,
      style: expect.objectContaining({ bold: true }),
    }),
  )
  await undo(f)
  expect(f.sheet().getRange('B4:C5').getValues()).toEqual([
    ['old', 8],
    [9, 10],
  ])
  expect(edits(f)).toContainEqual(expect.objectContaining({ row: 4, column: 2, value: 10 }))
})

it.each([4, 701])(
  'sort_range orders rows with a header in a %i-row range and undo restores grid and save',
  async (height) => {
    const f = fixture()
    if (height > 40) f.sheet().insertRowsAfter(39, height - 40)
    const rows = [
      ['Name', 'Score', 'Tag'],
      ...Array.from({ length: height - 1 }, (_, i) => [`row-${i}`, height - i, `tag-${i}`]),
    ]
    f.sheet().getRange(`A1:C${height}`).setValues(rows)
    await apply(f, {
      op: 'sort_range',
      sheetId: 'data',
      range: `A1:C${height}`,
      byColumn: 'B',
      order: 'asc',
      hasHeader: true,
    })
    expect(f.sheet().getRange('A1:C2').getValues()).toEqual([rows[0], rows.at(-1)])
    expect(f.sheet().getRange(`A${height}:C${height}`).getValues()).toEqual([rows[1]])
    expect(edits(f)).toContainEqual(
      expect.objectContaining({ row: 1, column: 0, value: `row-${height - 2}` }),
    )
    await undo(f)
    expect(f.sheet().getRange(`A1:C${height}`).getValues()).toEqual(rows)
    expect(edits(f)).toContainEqual(expect.objectContaining({ row: 1, column: 0, value: 'row-0' }))
  },
)

it.each([5, 701])(
  'a large sortRange orders rows by every key, as the per-cell path does',
  async (height) => {
    const f = fixture()
    if (height > 40) f.sheet().insertRowsAfter(39, height - 40)
    // Group cycles West/East; Score repeats every two rows, so ties need the third key
    const rows = [
      ['Group', 'Score', 'Name'],
      ...Array.from({ length: height - 1 }, (_, i) => [
        i % 2 ? 'East' : 'West',
        Math.floor(i / 4),
        `n-${String(i).padStart(4, '0')}`,
      ]),
    ]
    f.sheet().getRange(`A1:C${height}`).setValues(rows)
    await apply(f, {
      op: 'sort_range',
      sheetId: 'data',
      range: `A1:C${height}`,
      byColumn: 'A',
      order: 'asc',
      hasHeader: true,
      thenBy: [
        { column: 'B', order: 'desc' },
        { column: 'C', order: 'asc' },
      ],
    })
    const expected = rows
      .slice(1)
      .sort(
        (a, b) =>
          String(a[0]).localeCompare(String(b[0])) ||
          Number(b[1]) - Number(a[1]) ||
          String(a[2]).localeCompare(String(b[2])),
      )
    expect(f.sheet().getRange(`A2:C${height}`).getValues()).toEqual(expected)
    await undo(f)
    expect(f.sheet().getRange(`A1:C${height}`).getValues()).toEqual(rows)
  },
)

it.each([4, 220])(
  'find_replace replaces repeated text in a %i-row range while preserving formulas and numbers with undo',
  async (height) => {
    const f = fixture()
    if (height > 40) f.sheet().insertRowsAfter(39, height - 40)
    f.sheet()
      .getRange('B2:D2')
      .setValues([['Pear PEAR pear', 20, '="pear"']])
    f.sheet().getRange(`J${height}`).setValue('pear pie')
    await apply(f, {
      op: 'find_replace',
      sheetId: 'data',
      range: `A1:J${height}`,
      find: 'pear',
      replace: 'plum',
    })
    expect(f.sheet().getRange('B2').getValue()).toBe('plum plum plum')
    expect(f.sheet().getRange('C2').getValue()).toBe(20)
    expect(f.sheet().getRange('D2').getFormula()).toBe('="pear"')
    expect(f.sheet().getRange(`J${height}`).getValue()).toBe('plum pie')
    expect(edits(f)).toContainEqual(
      expect.objectContaining({ row: height - 1, column: 9, value: 'plum pie' }),
    )
    await undo(f)
    expect(f.sheet().getRange('B2').getValue()).toBe('Pear PEAR pear')
    expect(f.sheet().getRange(`J${height}`).getValue()).toBe('pear pie')
    expect(edits(f)).toContainEqual(
      expect.objectContaining({ row: height - 1, column: 9, value: 'pear pie' }),
    )
  },
)

it.each([4, 220])(
  'a replace whose text is cut at 32,767 characters says so in its answer (%i rows)',
  async (height) => {
    const f = fixture()
    if (height > 40) f.sheet().insertRowsAfter(39, height - 40)
    f.sheet().getRange('B2').setValue('pear'.repeat(8_000))
    const range = `A1:J${height}`
    const replace = (find: string, by: string) =>
      f.runOps([{ op: 'find_replace', sheetId: 'data', range, find, replace: by }])
    expect(await replace('pear', 'apple')).toMatchObject({
      ok: true,
      notices: [expect.stringContaining('32,767')],
    })
    await settle()
    expect(String(f.sheet().getRange('B2').getValue())).toHaveLength(32_767)
    expect(await replace('apple', 'fig')).toEqual({ ok: true })
  },
)

it.each([4, 220])(
  "the assistant's replace reads 1,5 as the Region does (%i rows)",
  async (height) => {
    useRegionFormats('DE')
    const f = fixture()
    if (height > 40) f.sheet().insertRowsAfter(39, height - 40)
    const text = { s: { n: { pattern: '@' } } }
    const texts = ['x1,5', 'x1234.5', 'x1,5', 'x9.3.2016', 'x', 'xyz']
    f.sheet()
      .getRange('A2:F2')
      .setValues([texts.map((v, i) => ({ v, t: CellValueType.STRING, ...(i === 2 && text) }))])
    await apply(f, {
      op: 'find_replace',
      sheetId: 'data',
      range: `A1:J${height}`,
      find: 'x',
      replace: '',
    })
    const cells = f.sheet().getRange('A2:F2').getCellDatas()[0]!
    expect(cells.map((cell) => [cell?.v, cell?.t])).toEqual([
      [1.5, CellValueType.NUMBER],
      ['1234.5', CellValueType.FORCE_STRING],
      ['1,5', CellValueType.STRING],
      [42438, CellValueType.NUMBER],
      ['', CellValueType.STRING],
      ['yz', CellValueType.STRING],
    ])
    expect(edits(f)).toContainEqual(expect.objectContaining({ row: 1, column: 0, value: 1.5 }))
    await undo(f)
    expect(f.sheet().getRange('A2:F2').getValues()).toEqual([texts])
  },
)

it('set_filter creates and replaces the live and saved filter and undo restores the previous range', async () => {
  const f = await filterFixture()
  expect(f.sheet().getFilter()?.getRange().getA1Notation()).toBe('A1:C4')
  expect(collectFilterStates(f.runtime, f.state)[0]?.filter).toEqual({ range: area, columns: [] })
  await apply(f, { op: 'set_filter', sheetId: 'data', range: 'A1:B4' })
  expect(f.sheet().getFilter()?.getRange().getA1Notation()).toBe('A1:B4')
  expect(collectFilterStates(f.runtime, f.state)[0]?.filter?.range.endColumn).toBe(1)
  await undo(f)
  expect(f.sheet().getFilter()?.getRange().getA1Notation()).toBe('A1:C4')
  expect(collectFilterStates(f.runtime, f.state)[0]?.filter?.range).toEqual(area)
})

it('clear_filter removes a loaded filter from grid and save and undo restores its criteria', async () => {
  const f = await filterFixture()
  await apply(f, { op: 'set_filter_criteria', sheetId: 'data', column: 'B', values: ['West'] })
  // The metadata captured when opening a workbook lets the save remove the file filter.
  f.state.filterOrigins.set('data', { origin: 'worksheet', range: area })
  await apply(f, { op: 'clear_filter', sheetId: 'data' })
  expect(f.sheet().getFilter()).toBeNull()
  expect(collectFilterStates(f.runtime, f.state)).toEqual([
    { sheetId: 'data', filter: null, hiddenRows: [], visibilityRange: area },
  ])
  await undo(f)
  expect(f.sheet().getFilter()?.getColumnFilterCriteria(1)?.filters?.filters).toEqual(['West'])
  expect(collectFilterStates(f.runtime, f.state)[0]?.hiddenRows).toEqual([2])
})

it('set_filter_criteria hides excluded rows and null clears criteria in grid and save with undo', async () => {
  const f = await filterFixture()
  await apply(f, { op: 'set_filter_criteria', sheetId: 'data', column: 'B', values: ['West'] })
  expect(f.sheet().getFilter()?.getColumnFilterCriteria(1)?.filters?.filters).toEqual(['West'])
  expect(f.sheet().getFilter()?.getFilteredOutRows()).toEqual([2])
  expect(collectFilterStates(f.runtime, f.state)[0]).toMatchObject({
    filter: { columns: [{ colId: 1, values: ['West'] }] },
    hiddenRows: [2],
  })
  await apply(f, { op: 'set_filter_criteria', sheetId: 'data', column: 'B', values: null })
  expect(f.sheet().getFilter()?.getColumnFilterCriteria(1) ?? null).toBeNull()
  expect(f.sheet().getFilter()?.getFilteredOutRows()).toEqual([])
  expect(collectFilterStates(f.runtime, f.state)[0]).toMatchObject({
    filter: { columns: [] },
    hiddenRows: [],
  })
  await undo(f)
  expect(f.sheet().getFilter()?.getFilteredOutRows()).toEqual([2])
  expect(collectFilterStates(f.runtime, f.state)[0]?.filter?.columns).toEqual([
    { colId: 1, values: ['West'] },
  ])
})

it('set_filter_criteria with conditions filters by a comparison in grid and save with undo', async () => {
  const f = await filterFixture()
  await apply(f, {
    op: 'set_filter_criteria',
    sheetId: 'data',
    column: 'C',
    conditions: { filters: [{ operator: 'greaterThan', value: '1' }] },
  })
  expect(f.sheet().getFilter()?.getFilteredOutRows()).toEqual([1])
  expect(collectFilterStates(f.runtime, f.state)[0]).toMatchObject({
    filter: {
      columns: [{ colId: 2, customs: { filters: [{ operator: 'greaterThan', val: '1' }] } }],
    },
    hiddenRows: [1],
  })
  await undo(f)
  expect(f.sheet().getFilter()?.getFilteredOutRows()).toEqual([])
})

const cfCases: AddConditionalFormatOperation['rule'][] = [
  {
    kind: 'number',
    operator: 'greaterThan',
    value: 10,
    format: { fillColor: '#C6EFCE', bold: true },
  },
  { kind: 'text', operator: 'contains', text: 'West', format: { fontColor: '#9C0006' } },
  { kind: 'colorScale', minColor: '#F8696B', midColor: '#FFEB84', maxColor: '#63BE7B' },
  { kind: 'dataBar', color: '#638EC6' },
  // docs/spec/sheets-agent.md, Icon sets and thresholds
  {
    kind: 'iconSet',
    icons: '3Arrows',
    thresholds: [
      { type: 'num', value: 2 },
      { type: 'percent', value: 80, gte: false },
    ],
  },
  {
    kind: 'dataBar',
    color: '#63BE7B',
    min: { type: 'num', value: 0 },
    max: { type: 'percentile', value: 90 },
  },
]
it.each(cfCases)(
  'add_conditional_format installs a $kind rule for grid and save and undo removes it',
  async (rule) => {
    const f = fixture()
    await apply(f, { op: 'add_conditional_format', sheetId: 'data', range: 'A1:C4', rule })
    const live = f.sheet().getConditionalFormattingRules()
    expect(live).toHaveLength(1)
    expect(live[0]?.ranges).toEqual([area])
    const detail = live[0]!.rule
    if (rule.kind === 'number')
      expect(detail).toMatchObject({
        type: 'highlightCell',
        subType: 'number',
        operator: 'greaterThan',
        value: 10,
        style: { bg: { rgb: 'rgb(198,239,206)' }, bl: 1 },
      })
    if (rule.kind === 'text')
      expect(detail).toMatchObject({
        type: 'highlightCell',
        subType: 'text',
        value: 'West',
        style: { cl: { rgb: 'rgb(156,0,6)' } },
      })
    if (rule.kind === 'colorScale')
      expect(detail).toMatchObject({
        type: 'colorScale',
        config: [
          expect.objectContaining({ color: '#F8696B' }),
          expect.objectContaining({ color: '#FFEB84' }),
          expect.objectContaining({ color: '#63BE7B' }),
        ],
      })
    if (rule.kind === 'dataBar' && !('min' in rule))
      expect(detail).toMatchObject({ type: 'dataBar', config: { positiveColor: '#638EC6' } })
    if (rule.kind === 'dataBar' && 'min' in rule)
      expect(detail).toMatchObject({
        type: 'dataBar',
        config: { min: { type: 'num', value: 0 }, max: { type: 'percentile', value: 90 } },
      })
    if (rule.kind === 'iconSet') {
      expect(detail).toMatchObject({
        type: 'iconSet',
        isShowValue: true,
        config: [
          {
            iconType: '3Arrows',
            iconId: '0',
            operator: 'greaterThan',
            value: { type: 'percent', value: 80 },
          },
          {
            iconType: '3Arrows',
            iconId: '1',
            operator: 'greaterThanOrEqual',
            value: { type: 'num', value: 2 },
          },
          { iconType: '3Arrows', iconId: '2', value: { type: 'min' } },
        ],
      })
      expect(iconSetSaveable((detail as { config: unknown }).config)).toBe(true)
    }
    expect(collectCfStates(f.runtime, f.state)).toEqual([
      { sheetId: 'data', rules: [{ ranges: [area], stopIfTrue: false, rule: detail }], shown: [] },
    ])
    await undo(f)
    expect(f.sheet().getConditionalFormattingRules()).toEqual([])
    expect(collectCfStates(f.runtime, f.state)).toEqual([{ sheetId: 'data', rules: [], shown: [] }])
  },
)

it('clear_conditional_formats removes every rule from grid and save and undo restores them', async () => {
  const f = fixture()
  await apply(
    f,
    ...cfCases.map((rule) => ({
      op: 'add_conditional_format' as const,
      sheetId: 'data',
      range: 'A1:C4',
      rule,
    })),
  )
  const before = collectCfStates(f.runtime, f.state)
  await apply(f, { op: 'clear_conditional_formats', sheetId: 'data' })
  expect(f.sheet().getConditionalFormattingRules()).toEqual([])
  expect(collectCfStates(f.runtime, f.state)).toEqual([{ sheetId: 'data', rules: [], shown: [] }])
  await undo(f)
  expect(f.sheet().getConditionalFormattingRules()).toHaveLength(cfCases.length)
  expect(collectCfStates(f.runtime, f.state)).toEqual(before)
})

it('clear_conditional_formats with a range removes only the rules touching it', async () => {
  const f = fixture()
  const rule = cfCases[0]!
  await apply(
    f,
    { op: 'add_conditional_format', sheetId: 'data', range: 'A1:A4', rule },
    { op: 'add_conditional_format', sheetId: 'data', range: 'C1:C4', rule },
  )
  await apply(f, { op: 'clear_conditional_formats', sheetId: 'data', range: 'A2' })
  const left = f.sheet().getConditionalFormattingRules()
  expect(left.map((entry) => entry.ranges[0]?.startColumn)).toEqual([2])
  await undo(f)
  expect(f.sheet().getConditionalFormattingRules()).toHaveLength(2)
})

it.each([
  {
    validation: { kind: 'list' as const, values: ['West', 'East'] },
    expected: { type: 'list', formula1: 'West,East', errorStyle: 1 },
  },
  {
    validation: { kind: 'numberBetween' as const, min: 0, max: 100 },
    expected: { type: 'decimal', operator: 'between', formula1: '0', formula2: '100' },
  },
  {
    validation: {
      kind: 'textLength' as const,
      operator: 'lessThanOrEqual' as const,
      value: 8,
      ignoreBlank: false,
      inputMessage: 'At most 8 letters',
      errorStyle: 'warning' as const,
      errorMessage: 'Shorten it',
    },
    expected: {
      type: 'textLength',
      operator: 'lessThanOrEqual',
      formula1: '8',
      allowBlank: false,
      showInputMessage: true,
      prompt: 'At most 8 letters',
      errorStyle: 2,
      error: 'Shorten it',
    },
  },
])(
  'set_data_validation installs $validation.kind and null removes it from grid and save with undo',
  async ({ validation, expected }) => {
    const f = fixture()
    await apply(f, { op: 'set_data_validation', sheetId: 'data', range: 'A1:C4', validation })
    expect(f.sheet().getDataValidations()).toHaveLength(1)
    expect(f.sheet().getDataValidations()[0]?.rule).toMatchObject(expected)
    expect(collectDvStates(f.runtime, f.state)).toEqual([
      { sheetId: 'data', rules: [{ ranges: [area], rule: expect.objectContaining(expected) }] },
    ])
    const before = collectDvStates(f.runtime, f.state)
    await apply(f, { op: 'set_data_validation', sheetId: 'data', range: 'A1:C4', validation: null })
    expect(f.sheet().getDataValidations()).toEqual([])
    expect(collectDvStates(f.runtime, f.state)).toEqual([{ sheetId: 'data', rules: [] }])
    await undo(f)
    expect(f.sheet().getDataValidations()).toHaveLength(1)
    expect(collectDvStates(f.runtime, f.state)).toEqual(before)
    await undo(f)
    expect(f.sheet().getDataValidations()).toEqual([])
  },
)

it('set_note adds updates and removes the cell note in the grid and save', async () => {
  const f = fixture()
  for (const text of ['Check total', 'Checked total']) {
    await apply(f, { op: 'set_note', sheetId: 'data', address: 'B2', text })
    expect(f.sheet().getNotes()).toEqual([expect.objectContaining({ row: 1, col: 1, note: text })])
    expect(collectNoteStates(f.runtime, f.state)).toEqual([
      { sheetId: 'data', notes: [{ row: 1, column: 1, author: '', text, picture: null }] },
    ])
  }
  await apply(f, { op: 'set_note', sheetId: 'data', address: 'B2', text: null })
  expect(f.sheet().getNotes()).toEqual([])
  expect(collectNoteStates(f.runtime, f.state)).toEqual([{ sheetId: 'data', notes: [] }])
})

it('set_note undo restores the previous note in the grid and save', async () => {
  const f = fixture()
  await apply(f, { op: 'set_note', sheetId: 'data', address: 'B2', text: 'Keep this note' })
  await apply(f, { op: 'set_note', sheetId: 'data', address: 'B2', text: null })
  expect(f.sheet().getNotes()).toEqual([])
  await undo(f)
  expect(f.sheet().getNotes()).toEqual([
    expect.objectContaining({ row: 1, col: 1, note: 'Keep this note' }),
  ])
  expect(collectNoteStates(f.runtime, f.state)[0]?.notes).toEqual([
    { row: 1, column: 1, author: '', text: 'Keep this note', picture: null },
  ])
})

it('set_hyperlink writes URL and sheet links and null removes the live link and saved target', async () => {
  const f = fixture()
  f.sheet().getRange('B2').setValue('Open report')
  for (const [target, normalized] of [
    ['example.com/report', 'https://example.com/report'],
    ['Total!A1', '#Total!A1'],
  ] as const) {
    await apply(f, { op: 'set_hyperlink', sheetId: 'data', address: 'B2', target })
    // The click handler reads this journal target before the file's hyperlinkTargets map.
    expect(hyperlinkEditAt(f.state.editJournal, 'data', 1, 1)).toBe(normalized)
    expect(f.sheet().getRange('B2').getCellStyleData()).toMatchObject({
      ul: { s: 1 },
      cl: { rgb: '#0563C1' },
    })
    expect(f.sheet().getRange('B2').getValue()).toBe('Open report')
    expect(toSaveHyperlinkEdits(f.state.editJournal)).toEqual([
      { sheetId: 'data', row: 1, column: 1, target: normalized },
    ])
  }
  await apply(f, { op: 'set_hyperlink', sheetId: 'data', address: 'B2', target: null })
  expect(hyperlinkEditAt(f.state.editJournal, 'data', 1, 1)).toBeNull()
  expect(f.sheet().getRange('B2').getCellStyleData()?.ul ?? null).toBeNull()
  expect(toSaveHyperlinkEdits(f.state.editJournal)).toEqual([
    { sheetId: 'data', row: 1, column: 1, target: null },
  ])
})

it('set_hyperlink undo restores the old target and link styling for the live cell and save', async () => {
  const f = fixture()
  await apply(f, {
    op: 'set_hyperlink',
    sheetId: 'data',
    address: 'B2',
    target: 'https://example.com/old',
  })
  await apply(f, { op: 'set_hyperlink', sheetId: 'data', address: 'B2', target: null })
  await undo(f)
  expect(f.sheet().getRange('B2').getCellStyleData()).toMatchObject({
    ul: { s: 1 },
    cl: { rgb: '#0563C1' },
  })
  expect(hyperlinkEditAt(f.state.editJournal, 'data', 1, 1)).toBe('https://example.com/old')
  expect(toSaveHyperlinkEdits(f.state.editJournal)).toEqual([
    { sheetId: 'data', row: 1, column: 1, target: 'https://example.com/old' },
  ])
})
