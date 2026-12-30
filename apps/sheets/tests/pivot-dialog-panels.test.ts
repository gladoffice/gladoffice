// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Edit PivotTable, slicers and timelines on an opened file's pivot (pivot-actions.ts,
// the handlers app/chrome-actions.ts wires to the dialog and the panels): each test
// checks the pivot's cells in the workbook and the save bookkeeping.
import { UniverSheetsNumfmtPlugin } from '@univerjs/sheets-numfmt'
import '@univerjs/sheets-numfmt/facade'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parsePivotDefinition } from '@gladoffice/xlsx-gateway/gateway/xlsx-pivot'
import { builtinNumberFormat, stylesNumberFormats } from '@gladoffice/sheets-core/number-format-ids'
import {
  handleCreateSlicer,
  handleOpenSlicerPicker,
  handleRemoveSlicer,
  handleSlicerSelectAll,
  handleSlicerToggle,
  handleTimelineRange,
  pivotEditInitial,
  type PivotActionContext,
} from '../src/renderer/pivot-actions'
import { handleEditPivotApply } from '../src/renderer/pivot-dialog-actions'
import type { SlicerUiState, TimelineUiState } from '../src/renderer/panel-models'
import { readPivotDefinitions, whenPivotsAreRead } from '../src/renderer/sheet-pivots'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

const PIVOT = 'xl/pivotTables/pivotTable1.xml'
const CACHE = 'xl/pivotCache/pivotCacheDefinition1.xml'

/** The file's pivot parts: sum of Sales by Region (East, West) with a grand total. */
const PIVOT_XML =
  '<pivotTableDefinition name="PivotTable1" cacheId="1">' +
  '<location ref="D1:E4" firstHeaderRow="1" firstDataRow="1" firstDataCol="1"/>' +
  '<pivotFields count="3">' +
  '<pivotField axis="axisRow" showAll="0"><items count="3">' +
  '<item x="0"/><item x="1"/><item t="default"/></items></pivotField>' +
  '<pivotField showAll="0"/>' +
  '<pivotField dataField="1" showAll="0"/>' +
  '</pivotFields>' +
  '<rowFields count="1"><field x="0"/></rowFields>' +
  '<rowItems count="3"><i><x/></i><i><x v="1"/></i><i t="grand"><x/></i></rowItems>' +
  '<colItems count="1"><i/></colItems>' +
  '<dataFields count="1"><dataField name="Sum of Sales" fld="2" subtotal="sum"/></dataFields>' +
  '</pivotTableDefinition>'
const CACHE_XML =
  '<pivotCacheDefinition>' +
  '<cacheSource type="worksheet"><worksheetSource ref="A1:C5" sheet="Data"/></cacheSource>' +
  '<cacheFields count="3">' +
  '<cacheField name="Region"><sharedItems count="2"><s v="East"/><s v="West"/></sharedItems></cacheField>' +
  '<cacheField name="Rep"><sharedItems/></cacheField>' +
  '<cacheField name="Sales"><sharedItems containsString="0" containsNumber="1"/></cacheField>' +
  '</cacheFields>' +
  '</pivotCacheDefinition>'

const fixtures: ReturnType<typeof ribbonOpsFixture>[] = []
afterEach(() => {
  fixtures.splice(0).forEach((entry) => entry.dispose())
  vi.unstubAllGlobals()
})

/** Data!A1:C5 (Region, Rep, Sales) with a file pivot of sum Sales by Region at Total!D1:E4. */
function pivotFixture(configure?: Parameters<typeof ribbonOpsFixture>[1]) {
  const f = ribbonOpsFixture(true, configure)
  fixtures.push(f)
  f.workbook
    .getSheetBySheetId('data')!
    .getRange('A1:C5')
    .setValues([
      [{ v: 'Region' }, { v: 'Rep' }, { v: 'Sales' }],
      [{ v: 'East' }, { v: 'Ann' }, { v: 1 }],
      [{ v: 'East' }, { v: 'Bob' }, { v: 2 }],
      [{ v: 'West' }, { v: 'Ann' }, { v: 4 }],
      [{ v: 'West' }, { v: 'Cy' }, { v: 8 }],
    ])
  const total = f.workbook.getSheetBySheetId('total')!
  total.getRange('D1:E4').setValues([
    [{ v: 'Region' }, { v: 'Sum of Sales' }],
    [{ v: 'East' }, { v: 3 }],
    [{ v: 'West' }, { v: 12 }],
    [{ v: 'Grand Total' }, { v: 15 }],
  ])
  const meta = f.state.file.sheets.find((sheet) => sheet.id === 'total')!
  const pivotTables = meta.pivotTables as { path: string; cachePath: string; outputRef: string }[]
  pivotTables.push({ path: PIVOT, cachePath: CACHE, outputRef: 'D1:E4' })
  ;(meta.pivotRanges as unknown[]).push({ startRow: 0, endRow: 3, startColumn: 3, endColumn: 4 })
  f.state.pivotDefinitions.set(PIVOT, parsePivotDefinition(PIVOT_XML, CACHE_XML))
  // slicers and timelines filter only a fully loaded workbook
  Object.assign(f.state, { formulaMode: true })
  f.state.flags.preloadComplete = true
  let slicers: readonly SlicerUiState[] = []
  let timelines: readonly TimelineUiState[] = []
  const messages: string[] = []
  const ctx: PivotActionContext = {
    univerRef: f.refs.univerRef,
    lazyWorkbookRef: f.refs.lazyWorkbookRef,
    pivotEditContextRef: { current: null },
    get slicers() {
      return slicers
    },
    setSlicers: (update) => void (slicers = update(slicers)),
    get timelines() {
      return timelines
    },
    setTimelines: (update) => void (timelines = update(timelines)),
    openFieldPicker: () => {},
    setMessage: (message) => void messages.push(message),
    setPendingEdits: () => {},
  }
  const cells = (a1: string) => total.getRange(a1).getValues()
  return { f, ctx, total, meta: pivotTables[0]!, cells, messages, slicers: () => slicers }
}

it('Slicer pressed before the PivotTable is read opens its fields once it is', async () => {
  const { f, ctx, messages } = pivotFixture()
  f.select('E2', 'total')
  const definition = f.state.pivotDefinitions.get(PIVOT)!
  f.state.pivotDefinitions.clear()
  let answer = (_: typeof definition) => {}
  const readPivotDefinition = () => new Promise<typeof definition>((done) => (answer = done))
  vi.stubGlobal('desktopApi', { readPivotDefinition })
  readPivotDefinitions(f.state)

  const openFieldPicker = vi.fn()
  const pressed = whenPivotsAreRead(ctx.lazyWorkbookRef, () =>
    handleOpenSlicerPicker({ ...ctx, slicers: [], timelines: [], openFieldPicker }),
  )
  await settle()
  expect(openFieldPicker).not.toHaveBeenCalled()
  answer(definition)
  await pressed
  expect(openFieldPicker).toHaveBeenCalledWith(
    'slicer',
    expect.objectContaining({ fields: [{ field: 0, name: 'Region' }] }),
  )
  expect(messages).toEqual([])
})

describe('Edit PivotTable dialog', () => {
  it('OK lays the pivot out with the new fields and records the save update', () => {
    const { f, ctx, cells, meta } = pivotFixture()
    f.select('E2', 'total')
    const seed = pivotEditInitial(ctx)
    expect(seed?.initial).toMatchObject({ rowFieldIndices: [0], targetCell: 'D1' })
    expect(
      handleEditPivotApply(ctx, {
        sourceRange: seed!.sourceRange,
        rowFieldIndices: [1],
        colFieldIndices: [],
        groupings: [],
        labelFilters: [],
        valueFilters: [],
        values: [{ fieldIndex: 2, agg: 'max' }],
        targetCell: 'D1',
      } as never),
    ).toBeNull()
    expect(cells('D2:E5')).toEqual([
      ['Ann', 4],
      ['Bob', 2],
      ['Cy', 8],
      ['Grand Total', 8],
    ])
    expect(meta.outputRef).toBe('D1:E5')
    expect(f.state.editJournal.pivotCacheRefresh.has(CACHE)).toBe(true)
    expect(f.state.editJournal.pivotRefreshUpdates.get(PIVOT)).toMatchObject({
      sheetId: 'total',
      newOutputRef: 'D1:E5',
    })
  })

  it("Edit PivotTable keeps a value field's number format", () => {
    // docs/spec/sheets-agent.md, Pivot number format: the dialog dropped it and the edit
    // saved the field as General
    const { f, ctx, total } = pivotFixture((univer) =>
      univer.registerPlugin(UniverSheetsNumfmtPlugin),
    )
    const styles = stylesNumberFormats(
      '<numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.0"/></numFmts>',
    )
    const custom = PIVOT_XML.replace('subtotal="sum"/>', 'subtotal="sum" numFmtId="164"/>')
    f.state.pivotDefinitions.set(
      PIVOT,
      parsePivotDefinition(custom, CACHE_XML, (id) => styles.get(id) ?? builtinNumberFormat(id)),
    )
    f.select('E2', 'total')
    const seed = pivotEditInitial(ctx)
    expect(seed?.initial.values).toEqual([{ fieldIndex: 2, agg: 'sum', numFmt: '"$"#,##0.0' }])
    expect(
      handleEditPivotApply(ctx, {
        sourceRange: seed!.sourceRange,
        rowFieldIndices: [1],
        colFieldIndices: [],
        groupings: [],
        labelFilters: [],
        valueFilters: [],
        values: seed!.initial.values,
        targetCell: 'D1',
      }),
    ).toBeNull()
    const update = f.state.editJournal.pivotRefreshUpdates.get(PIVOT)
    expect(update?.relayout?.values.map((value) => value.numFmt)).toEqual(['"$"#,##0.0'])
    // Ann: 1 + 4, drawn in the kept format
    expect(total.getRange('E2').getDisplayValue()).toBe('$5.0')
    // a built-in id reads as its own pattern
    const builtin = PIVOT_XML.replace('subtotal="sum"/>', 'subtotal="sum" numFmtId="4"/>')
    expect(
      parsePivotDefinition(builtin, CACHE_XML, builtinNumberFormat).dataFields[0]?.numFmt,
    ).toBe('#,##0.00')
  })

  it('outside a pivot the dialog gets no seed and Apply changes nothing', () => {
    const { f, ctx, cells } = pivotFixture()
    f.select('H9', 'total')
    expect(pivotEditInitial(ctx)).toBeNull()
    expect(handleEditPivotApply(ctx, { targetCell: 'D1' } as never)).not.toBeNull()
    expect(cells('D2:E2')).toEqual([['East', 3]])
  })
})

describe('slicer panel', () => {
  it('a member toggle filters the pivot cells and Select all shows every member again', () => {
    const { f, ctx, cells, slicers } = pivotFixture()
    expect(
      handleCreateSlicer(ctx, { sheetId: 'total', pivotPath: PIVOT, fields: [] } as never, 0),
    ).toBeNull()
    const slicer = slicers()[0]!
    expect(slicer.selected).toEqual([0, 1])
    // turn East off
    handleSlicerToggle(ctx, slicer.id, 0)
    expect(slicers()[0]!.selected).toEqual([1])
    expect(cells('D2:E3')).toEqual([
      ['West', 12],
      ['Grand Total', 12],
    ])
    expect(f.state.editJournal.pivotCacheRefresh.has(CACHE)).toBe(true)
    // the last selected member cannot be turned off
    handleSlicerToggle(ctx, slicer.id, 1)
    expect(slicers()[0]!.selected).toEqual([1])
    handleSlicerSelectAll(ctx, slicer.id)
    expect(slicers()[0]!.selected).toEqual([0, 1])
    expect(cells('D2:E4')).toEqual([
      ['East', 3],
      ['West', 12],
      ['Grand Total', 15],
    ])
  })
})

describe('timeline panel', () => {
  it('a month range keeps only the members inside it in the pivot cells', () => {
    const { ctx, cells } = pivotFixture()
    // A timeline over the Region field, its two members standing for two months: the
    // range-to-members step (timelineSelection) is tested in pivot-timeline.test.ts;
    // here the handler's effect on the pivot is what counts.
    const timeline: TimelineUiState = {
      id: 'timeline-1',
      sheetId: 'total',
      pivotPath: PIVOT,
      field: 0,
      fieldName: 'Region',
      members: [
        { member: 0, monthKey: 2026 * 12 },
        { member: 1, monthKey: 2026 * 12 + 1 },
      ],
      minMonth: 2026 * 12,
      maxMonth: 2026 * 12 + 1,
      range: null,
    }
    ctx.setTimelines(() => [timeline])
    handleTimelineRange(ctx, 'timeline-1', { start: 2026 * 12 + 1, end: 2026 * 12 + 1 })
    expect(ctx.timelines[0]!.range).toEqual({ start: 2026 * 12 + 1, end: 2026 * 12 + 1 })
    expect(cells('D2:E3')).toEqual([
      ['West', 12],
      ['Grand Total', 12],
    ])
    handleTimelineRange(ctx, 'timeline-1', null)
    expect(cells('D2:E4')).toEqual([
      ['East', 3],
      ['West', 12],
      ['Grand Total', 15],
    ])
  })
})

// docs/spec/editors/spreadsheet.md, One undo step
describe('Undo of a pivot changed in a dialog or a panel', () => {
  const REGION = { sheetId: 'total', pivotPath: PIVOT, fields: [] } as never
  const months = { start: 2026 * 12 + 1, end: 2026 * 12 + 1 }
  const EDITS: Record<string, (ctx: PivotActionContext, f: { select: Select }) => unknown> = {
    'a slicer member turned off': (ctx) => handleSlicerToggle(ctx, ctx.slicers[0]!.id, 0),
    'a slicer taken away': (ctx) => handleRemoveSlicer(ctx, ctx.slicers[0]!.id),
    'a range of the timeline': (ctx) => handleTimelineRange(ctx, 'timeline-1', months),
    'the layout in Edit PivotTable': (ctx, f) => {
      f.select('E2', 'total')
      const { sourceRange } = pivotEditInitial(ctx)!
      return handleEditPivotApply(ctx, {
        sourceRange,
        rowFieldIndices: [1],
        colFieldIndices: [],
        groupings: [],
        labelFilters: [],
        valueFilters: [],
        values: [{ fieldIndex: 2, agg: 'max' }],
        targetCell: 'D1',
      } as never)
    },
  }
  type Select = ReturnType<typeof ribbonOpsFixture>['select']
  it.each(Object.entries(EDITS))(
    '%s: cells, pivot, panel and save together',
    async (name, edit) => {
      const { f, ctx, meta, cells } = pivotFixture()
      handleCreateSlicer(ctx, REGION, 0)
      if (name.includes('timeline'))
        ctx.setTimelines(() => [
          {
            ...{
              id: 'timeline-1',
              sheetId: 'total',
              pivotPath: PIVOT,
              field: 0,
              fieldName: 'Region',
            },
            members: [0, 1].map((member) => ({ member, monthKey: 2026 * 12 + member })),
            ...{ minMonth: 2026 * 12, maxMonth: 2026 * 12 + 1, range: null },
          },
        ])
      // taken away while it hides a member
      if (name.includes('taken')) handleSlicerToggle(ctx, ctx.slicers[0]!.id, 0)
      f.sheet().getRange('A9').setValue('before')
      await settle()
      const look = () => {
        const { pivotRefreshUpdates, pivotCacheRefresh } = f.state.editJournal
        return structuredClone({
          cells: cells('D1:E6'),
          panels: [ctx.slicers, ctx.timelines],
          pivot: f.state.pivotDefinitions.get(PIVOT),
          output: [
            meta.outputRef,
            f.state.file.sheets.find(({ id }) => id === 'total')!.pivotRanges,
          ],
          save: [[...pivotRefreshUpdates], [...pivotCacheRefresh]],
        })
      }
      const before = look()
      await edit(ctx, f)
      await settle()
      const after = look()
      expect(after).not.toEqual(before)
      await f.runtime.univerAPI.undo()
      await settle()
      expect(look()).toEqual(before)
      expect(f.sheet().getRange('A9').getValue()).toBe('before')
      await f.runtime.univerAPI.redo()
      await settle()
      expect(look()).toEqual(after)
      await f.runtime.univerAPI.undo()
      await settle()
      expect(look()).toEqual(before)
    },
  )
})
