// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  createEditJournal,
  recordPageSetup,
  recordStructuralOp,
} from '../src/renderer/edit-journal'
import {
  computePageBoundaries,
  effectivePageBreaks,
  printablePagePt,
} from '../src/renderer/page-break-preview'
import { pageBreakPreview } from '../src/renderer/app/page-break-preview'
import { resolveEffectivePageSetup } from '../src/renderer/print-settings'
import type { LazyWorkbookState } from '../src/renderer/univer-state'

const setupOf = (journal: Parameters<typeof resolveEffectivePageSetup>[0]) =>
  resolveEffectivePageSetup(journal, null, null)

describe('printablePagePt', () => {
  afterEach(() => vi.unstubAllGlobals())

  it("defaults to the region's paper, portrait with normal margins", () => {
    vi.stubGlobal('localStorage', { getItem: () => 'DE' })
    const page = printablePagePt(setupOf({}))
    expect(page.width).toBeCloseTo((8.27 - 1.4) * 72, 5)
    expect(page.height).toBeCloseTo((11.69 - 1.5) * 72, 5)
    vi.stubGlobal('localStorage', { getItem: () => 'US' })
    expect(printablePagePt(setupOf({})).height).toBeCloseTo((11 - 1.5) * 72, 5)
  })

  it('swaps the axes in landscape and honors paper/margin choices', () => {
    const page = printablePagePt(
      setupOf({ paperSize: 1, orientation: 'landscape', margins: 'narrow' }),
    )
    expect(page.width).toBeCloseTo((11 - 0.5) * 72, 5)
    expect(page.height).toBeCloseTo((8.5 - 1.5) * 72, 5)
  })
})

describe('computePageBoundaries', () => {
  // 100px rows are 75pt scaled at 1; a 200pt page fits two rows.
  const rows100 = () => 100

  it('places automatic boundaries where the next row would overflow', () => {
    const boundaries = computePageBoundaries(rows100, 7, 200, 1, [])
    expect(boundaries).toEqual([
      { index: 2, manual: false },
      { index: 4, manual: false },
      { index: 6, manual: false },
    ])
  })

  it('manual breaks reset the accumulator and suppress the auto break there', () => {
    const boundaries = computePageBoundaries(rows100, 6, 200, 1, [1])
    expect(boundaries).toEqual([
      { index: 1, manual: true },
      { index: 3, manual: false },
      { index: 5, manual: false },
    ])
  })

  it('scale stretches page capacity and out-of-range manual ids are dropped', () => {
    expect(computePageBoundaries(rows100, 4, 200, 0.5, [0, 9])).toEqual([])
  })

  it('an oversized single row never yields a boundary at index 0', () => {
    expect(computePageBoundaries(() => 1000, 2, 200, 1, [])).toEqual([{ index: 1, manual: false }])
  })
})

/** Where the preview's pages start on a sheet of 40 rows of 40px and 16 columns of 100px. */
async function previewStarts(
  file: Record<string, unknown>,
  journal: Parameters<typeof recordPageSetup>[2] = {},
  printArea?: string,
) {
  const state = stateWith((current) => {
    current.sheetPageBreaks.set('s', { rowBreaks: [3], colBreaks: [] })
    Object.assign(current, {
      file: { sheets: [{ id: 's', name: 'S', rowCount: 40, columnCount: 16, printArea }] },
      sheetFilePageSetups: new Map([['s', file]]),
    })
    recordPageSetup(current.editJournal, 's', journal)
  })
  const starts = { rows: [] as number[], columns: [] as number[] }
  const worksheet = {
    getSheetId: () => 's',
    getLastRow: () => 39,
    getLastColumn: () => 15,
    getRowHeight: () => 40,
    getColumnWidth: () => 100,
    getSheet: () => ({ getRowVisible: () => true, getColVisible: () => true }),
    getRange: (row: number, column: number) => ({ row, column }),
    addFloatDomToRange: (
      at: { row: number; column: number },
      _: unknown,
      __: unknown,
      id: string,
    ) => {
      if (id.includes('-row-')) starts.rows.push(at.row)
      if (id.includes('-col-')) starts.columns.push(at.column)
    },
  }
  const univerAPI = {
    getActiveWorkbook: () => ({
      getSheetBySheetId: () => worksheet,
      getActiveSheet: () => worksheet,
    }),
    registerComponent: () => ({ dispose() {} }),
  }
  await pageBreakPreview({
    pageBreakLayersRef: { current: new Map() },
    univerRef: { current: { univerAPI } },
    lazyWorkbookRef: { current: state },
    pageBreakIdRef: { current: 0 },
    pageBreakPreviewSheets: new Set(),
    setMessage: () => {},
    setPageBreakPreviewSheets: () => {},
  } as never).togglePageBreakPreview()
  return starts
}

describe('the page setup of the preview', () => {
  const margins = { left: 0.5, right: 0.5, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 }

  it("the preview of a landscape file has the file's orientation, margins and scale", async () => {
    // 75pt columns and 30pt rows; the manual break before row 4 stays
    expect(await previewStarts({ paperSize: 9 })).toEqual({ rows: [3, 27], columns: [6, 12] })
    const landscape = { paperSize: 9, orientation: 'landscape' }
    expect(await previewStarts(landscape)).toEqual({ rows: [3, 19, 35], columns: [9] })
    expect(await previewStarts({ ...landscape, margins })).toEqual({
      rows: [3, 20, 37],
      columns: [10],
    })
    expect(await previewStarts({ ...landscape, margins, scale: 50 })).toEqual({
      rows: [3, 37],
      columns: [],
    })
    // a choice of this session wins over the file's
    expect((await previewStarts(landscape, { orientation: 'portrait' })).columns).toEqual([6, 12])
  })

  it('a sheet fitted to one page shows no page break', async () => {
    const none = { rows: [], columns: [] }
    expect(await previewStarts({ paperSize: 9, fitToPage: true })).toEqual(none)
    expect(
      await previewStarts({ paperSize: 9 }, { fitToPage: true, fitToWidth: 1, fitToHeight: 1 }),
    ).toEqual(none)
    // two pages across, as many down as it takes; the manual break is ignored
    expect(
      await previewStarts({ paperSize: 9, fitToPage: true, fitToWidth: 2, fitToHeight: 0 }),
    ).toEqual({ rows: [29], columns: [8] })
  })

  it('a sheet fitted to pages shrinks to its print area alone', async () => {
    const fit = { paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 }
    // the 4 columns of the area fit A4 at 100 %; all 16 would take 41 %
    expect(await previewStarts(fit, {}, "'S'!$A$1:$D$40")).toMatchObject({ rows: [24] })
    expect((await previewStarts(fit, { printArea: 'A1:D40' })).rows).toEqual([24])
  })
})

function stateWith(setup: (state: LazyWorkbookState) => void): LazyWorkbookState {
  const state = {
    editJournal: createEditJournal(),
    sheetPageBreaks: new Map(),
  } as unknown as LazyWorkbookState
  setup(state)
  return state
}

describe('effectivePageBreaks', () => {
  it('is null before the sheet finishes indexing', () => {
    const state = stateWith(() => undefined)
    expect(effectivePageBreaks(state, 'sheet-1')).toBeNull()
  })

  it('prefers the journal set over the file set per axis', () => {
    const state = stateWith((current) => {
      current.sheetPageBreaks.set('sheet-1', { rowBreaks: [5], colBreaks: [2] })
      recordPageSetup(current.editJournal, 'sheet-1', { rowBreaks: [9] })
    })
    expect(effectivePageBreaks(state, 'sheet-1')).toEqual({ rowBreaks: [9], colBreaks: [2] })
  })

  it('shifts file breaks through structural ops and drops deleted ones', () => {
    const state = stateWith((current) => {
      current.sheetPageBreaks.set('sheet-1', { rowBreaks: [5, 10], colBreaks: [] })
      recordStructuralOp(
        current.editJournal,
        'sheet-1',
        { kind: 'remove-rows', index: 4, count: 3 },
        'Sheet1',
      )
    })
    // Row 5 fell inside the deleted band; row 10 shifts up by 3.
    expect(effectivePageBreaks(state, 'sheet-1')).toEqual({ rowBreaks: [7], colBreaks: [] })
  })
})
