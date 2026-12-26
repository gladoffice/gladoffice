// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { BehaviorSubject } from 'rxjs'
import {
  ICommandService,
  IUniverInstanceService,
  UniverInstanceType,
  CommandType,
  type Workbook,
} from '@univerjs/core'
import { FWorksheet, FRange } from '@univerjs/sheets/facade'
import { IRenderManagerService } from '@univerjs/engine-render'
import {
  SetZoomRatioCommand,
  SetZoomRatioOperation,
  SetColumnHeaderHeightCommand,
  SetRowHeaderWidthCommand,
  IEditorBridgeService,
  SheetSkeletonManagerService,
} from '@univerjs/sheets-ui'
import '@univerjs/sheets-ui/facade'
import '@univerjs/sheets-drawing-ui/facade'
import JSZip from 'jszip'
import {
  assembleWithJsZip,
  createBufferEntrySource,
  planCellEditsToXlsx,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import Chrome from '../src/chrome/Chrome.svelte'
import RibbonItem from '../src/chrome/RibbonItem.svelte'
import { runChromeCommand } from '../src/chrome/commands'
import { UniverSheetsFilterPlugin } from '@univerjs/sheets-filter'
import '@univerjs/sheets-filter/facade'
import { SheetsChrome } from '../src/chrome/store.svelte'
import { handleRibbonCommand } from '../src/renderer/ribbon-actions'
import { ribbonDispatch, type RibbonDispatchDeps } from '../src/renderer/app/ribbon-dispatch'
import { activePageLayoutEcho } from '../src/renderer/app/chrome-echo'
import { pageBreakPreview } from '../src/renderer/app/page-break-preview'
import { loadCrossHighlightPreference } from '../src/renderer/cross-highlight'
import {
  toSaveEdits,
  toSavePageSetupStates,
  toSaveVisualAdds,
  toSaveSparklineAdds,
} from '../src/renderer/edit-journal'
import { toSelectionFormat } from '../src/renderer/selection-format'
import { t } from '../src/renderer/i18n/locale'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'
import { parityWorkbook } from './parity-workbook'
import { click, mountChromePart, dialogCard, type Mounted } from './chrome-harness'
import { buildEditFixture } from './fixture-builder'

const fixtures: ReturnType<typeof ribbonOpsFixture>[] = []
const books: ReturnType<typeof parityWorkbook>[] = []
let mounted: Mounted | undefined
const cleanup: (() => void)[] = []
function fixture(full = true) {
  const f = ribbonOpsFixture(full)
  fixtures.push(f)
  f.select('A1')
  return f
}
afterEach(() => {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  mounted?.destroy()
  mounted = undefined
  cleanup
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose())
  vi.restoreAllMocks()
  fixtures.splice(0).forEach((f) => {
    if (f.ribbon.sparklineTimerRef.current) clearTimeout(f.ribbon.sparklineTimerRef.current)
    f.dispose()
  })
  books.splice(0).forEach((b) => b.dispose())
  localStorage.clear()
  document.body.innerHTML = ''
})

/** The browser's float-layer boundary, backed by DOM nodes here. Production trace/page
 * components are actually rendered, so assertions inspect their SVG and anchoring ranges. */
function floatLayers(f: ReturnType<typeof fixture>) {
  const components = new Map<string, ComponentType>()
  const layers = new Map<string, { node: HTMLElement; range: ReturnType<FRange['getRange']> }>()
  Object.assign(f.runtime.univerAPI, {
    registerComponent: (key: string, component: ComponentType) => {
      components.set(key, component)
      return {
        dispose: () => {
          components.delete(key)
        },
      }
    },
  })
  vi.spyOn(FWorksheet.prototype, 'addFloatDomToRange').mockImplementation(
    (range, options, _position, id) => {
      const key = id as string
      const node = document.createElement('div')
      node.innerHTML = renderToStaticMarkup(createElement(components.get(options.componentKey)!))
      document.body.append(node)
      layers.set(key, { node, range: range.getRange() })
      return {
        dispose: () => {
          node.remove()
          layers.delete(key)
        },
      } as ReturnType<FWorksheet['addFloatDomToRange']>
    },
  )
  return { components, layers }
}

function appDispatch(f: ReturnType<typeof fixture>) {
  let cross = false
  let formula = true
  let previewSheets: ReadonlySet<string> = new Set()
  const layers = { current: new Map<string, { dispose(): void }[]>() }
  const pageBreakIdRef = { current: 0 }
  const setMessage = (message: string) => f.messages.push(message)
  const run = (command: string) => {
    const page = pageBreakPreview({
      pageBreakLayersRef: layers,
      pageBreakIdRef,
      univerRef: f.refs.univerRef,
      lazyWorkbookRef: f.refs.lazyWorkbookRef,
      pageBreakPreviewSheets: previewSheets,
      setMessage: setMessage as RibbonDispatchDeps['setMessage'],
      setPageBreakPreviewSheets: (update) => {
        previewSheets = typeof update === 'function' ? update(previewSheets) : update
      },
    })
    ribbonDispatch({
      ...f.ribbon,
      chrome: new SheetsChrome('en'),
      runUiOps: f.runOps,
      setMessage,
      crossHighlightVisible: cross,
      formulaBarVisible: formula,
      setCrossHighlightVisible: (next: boolean) => {
        cross = next
      },
      setFormulaBarVisible: (next: boolean) => {
        formula = next
      },
      togglePageBreakPreview: page.togglePageBreakPreview,
    } as unknown as RibbonDispatchDeps).handleRibbonCommand(command)
  }
  cleanup.push(() =>
    layers.current.forEach((entries) => entries.forEach((entry) => entry.dispose())),
  )
  return {
    run,
    cross: () => cross,
    formula: () => formula,
    previewSheets: () => previewSheets,
    layers,
  }
}

describe('Ribbon view toggles', () => {
  it('toggle-cross-highlight changes the view state, stored preference and status in both directions', () => {
    const f = fixture()
    const app = appDispatch(f)
    app.run('toggle-cross-highlight')
    expect(app.cross()).toBe(true)
    expect(loadCrossHighlightPreference()).toBe(true)
    expect(f.messages.at(-1)).toBe(t('appCrossHighlightOn'))
    app.run('toggle-cross-highlight')
    expect(app.cross()).toBe(false)
    expect(loadCrossHighlightPreference()).toBe(false)
    expect(f.messages.at(-1)).toBe(t('appCrossHighlightOff'))
    expect(toSaveEdits(f.state.editJournal)).toEqual([])
  })

  it('toggle-formula-bar hides and shows the actual grid container and updates view state', () => {
    const f = fixture()
    const container = document.body.appendChild(document.createElement('div'))
    container.id = 'univer-container'
    const app = appDispatch(f)
    app.run('toggle-formula-bar')
    expect(container.classList.contains('formula-bar-hidden')).toBe(true)
    expect(app.formula()).toBe(false)
    expect(f.messages.at(-1)).toBe(t('appFormulaBarHidden'))
    app.run('toggle-formula-bar')
    expect(container.classList.contains('formula-bar-hidden')).toBe(false)
    expect(app.formula()).toBe(true)
    expect(f.messages.at(-1)).toBe(t('appFormulaBarShown'))
  })

  it('toggle-headings updates both header flags and saves the sheetView flag in both directions', async () => {
    const b = parityWorkbook({ 0: { 0: { v: 'keep' } } })
    books.push(b)
    b.ribbon.lazyWorkbookRef.current = b.state
    const commands = b.univer.__getInjector().get(ICommandService)
    commands.registerCommand(SetRowHeaderWidthCommand)
    commands.registerCommand(SetColumnHeaderHeightCommand)
    for (const hidden of [true, false]) {
      handleRibbonCommand(b.ribbon, 'toggle-headings')
      await settle()
      const config = b.sheet.getSheet().getConfig()
      expect(config.rowHeader.hidden).toBe(hidden ? 1 : 0)
      expect(config.columnHeader.hidden).toBe(hidden ? 1 : 0)
      expect(toSavePageSetupStates(b.state.editJournal)).toEqual([
        { sheetId: 'sheet-1', showHeadings: !hidden },
      ])
      const saved = await b.save()
      const xml = new DOMParser().parseFromString(saved.sheetXml, 'application/xml')
      // OOXML defaults headings to visible when the attribute or sheetView is absent.
      expect(xml.querySelector('sheetView')?.getAttribute('showRowColHeaders') ?? '1').toBe(
        hidden ? '0' : '1',
      )
      expect(saved.cells.A1?.value).toBe('keep')
    }
  })

  it('toggle-page-break-preview draws manual boundaries and removes every overlay when switched off', async () => {
    const f = fixture()
    f.state.sheetPageBreaks.set('data', { rowBreaks: [5], colBreaks: [3] })
    const floats = floatLayers(f)
    const app = appDispatch(f)
    app.run('toggle-page-break-preview')
    await vi.waitFor(() => expect([...app.previewSheets()]).toEqual(['data']))
    expect(
      activePageLayoutEcho({ ...f.refs, pageBreakPreviewSheets: app.previewSheets() })
        .pageBreakPreview,
    ).toBe(true)
    expect(document.querySelector('.page-break-outline')).not.toBeNull()
    const row = [...floats.layers.values()].find(({ node }) =>
      node.querySelector('.page-break-row.manual'),
    )!
    const col = [...floats.layers.values()].find(({ node }) =>
      node.querySelector('.page-break-col.manual'),
    )!
    expect(row.range).toMatchObject({ startRow: 5, endRow: 5, startColumn: 0, endColumn: 9 })
    expect(col.range).toMatchObject({ startRow: 0, endRow: 39, startColumn: 3, endColumn: 3 })
    expect(f.messages.at(-1)).toBe(t('appPageBreakPreviewOn'))
    app.run('toggle-page-break-preview')
    expect([...app.previewSheets()]).toEqual([])
    expect(floats.layers.size).toBe(0)
    expect(floats.components.size).toBe(0)
    expect(
      activePageLayoutEcho({ ...f.refs, pageBreakPreviewSheets: app.previewSheets() })
        .pageBreakPreview,
    ).toBe(false)
    expect(document.querySelector('.page-break-line')).toBeNull()
    expect(app.layers.current.size).toBe(0)
    expect(f.messages.at(-1)).toBe(t('appPageBreakPreviewOff'))
  })

  it('a filter draws the pages of the preview again', async () => {
    const f = ribbonOpsFixture(true, (univer) => univer.registerPlugin(UniverSheetsFilterPlugin))
    fixtures.push(f)
    f.pageBreaks.layers.current.set('data', [])
    let shown: boolean[] = []
    f.pageBreaks.draw = () => {
      shown = [1, 2, 3].map((row) => f.sheet().getSheet().getRowVisible(row))
    }
    f.sheet()
      .getRange('A1:A4')
      .setValues([['x'], ['a'], ['b'], ['a']])
    const filter = f.sheet().getRange('A1:A4').createFilter()!
    filter.setColumnFilterCriteria(0, { colId: 0, filters: { filters: ['a'] } })
    await settle()
    expect(shown).toEqual([true, false, true])
    filter.remove()
    await settle()
    expect(shown).toEqual([true, true, true])
  })

  it.each(['file', 'index'] as const)(
    'toggle-page-break-preview explains the missing %s and leaves the preview off',
    async (missing) => {
      const f = fixture()
      if (missing === 'file') f.refs.lazyWorkbookRef.current = null
      const app = appDispatch(f)
      app.run('toggle-page-break-preview')
      const why = t(missing === 'file' ? 'appPageSetupNeedsFile' : 'appBreaksNeedIndexed')
      await vi.waitFor(() => expect(f.messages.at(-1)).toBe(why))
      expect([...app.previewSheets()]).toEqual([])
      expect(app.layers.current.size).toBe(0)
    },
  )
})

describe('Ribbon formula trace results', () => {
  it('trace-precedents renders reference boxes and arrows at the referenced cell centers', async () => {
    const f = fixture()
    f.sheet().getRange('B2').setValue(3)
    f.sheet().getRange('D4').setFormula('=A1+B2')
    f.select('D4')
    const floats = floatLayers(f)
    await f.run('trace-precedents')
    expect(document.querySelectorAll('.trace-precedent-box')).toHaveLength(2)
    expect(document.querySelectorAll('svg.trace-arrow-layer')).toHaveLength(2)
    const arrow = floats.layers.get('trace-0-arrow-0')!
    expect(arrow.range).toMatchObject({ startRow: 0, endRow: 3, startColumn: 0, endColumn: 3 })
    const width = f.sheet().getColumnWidth(0)
    const height = f.sheet().getRowHeight(0)
    expect(arrow.node.querySelector('svg')?.getAttribute('viewBox')).toBe(
      `0 0 ${4 * width} ${4 * height}`,
    )
    expect(arrow.node.querySelector('circle')?.getAttribute('cx')).toBe(String(width / 2))
    expect(arrow.node.querySelector('circle')?.getAttribute('cy')).toBe(String(height / 2))
    expect(arrow.node.querySelector('polygon')?.getAttribute('points')?.split(' ')[0]).toBe(
      `${3.5 * width},${3.5 * height}`,
    )
    expect(f.messages.at(-1)).toBe(t('appTracedPrecedents', { count: 2 }))
  })

  it.each([
    ['A1', 'appTraceNoFormula'],
    ['B2', 'appTraceNoRefs'],
  ] as const)(
    'trace-precedents at %s explains why no arrows can be drawn',
    async (address, message) => {
      const f = fixture()
      f.sheet().getRange('B2').setFormula('=1+2')
      f.select(address)
      const floats = floatLayers(f)
      await f.run('trace-precedents')
      expect(floats.layers.size).toBe(0)
      expect(f.ribbon.traceArrowsRef.current.disposables).toEqual([])
      expect(f.messages.at(-1)).toBe(t(message))
    },
  )

  it('trace-precedents reports off-sheet references while drawing the same-sheet arrow', async () => {
    const f = fixture()
    f.sheet().getRange('B2').setFormula('=A1+Total!A1')
    f.select('B2')
    floatLayers(f)
    await f.run('trace-precedents')
    expect(document.querySelectorAll('svg.trace-arrow-layer')).toHaveLength(1)
    expect(f.messages.at(-1)).toBe(
      t('appTracedPrecedents', { count: 1 }) + ' ' + t('appTraceOffSheetRefs', { count: 1 }),
    )
  })

  it('trace-dependents draws dependent arrows and reports off-sheet and loaded-region limits', async () => {
    const f = fixture(false)
    f.sheet().getRange('C3').setFormula('=A1*2')
    f.sheet().getRange('D4').setFormula('=SUM(A1:B2)')
    f.select('A1')
    const floats = floatLayers(f)
    await f.run('trace-dependents')
    expect(document.querySelectorAll('svg.trace-arrow-layer')).toHaveLength(2)
    expect(document.querySelectorAll('.trace-precedent-box')).toHaveLength(0)
    expect(floats.layers.get('trace-0-arrow-0')!.range).toMatchObject({
      startRow: 0,
      endRow: 2,
      startColumn: 0,
      endColumn: 2,
    })
    expect(floats.layers.get('trace-0-arrow-1')!.range).toMatchObject({
      startRow: 0,
      endRow: 3,
      startColumn: 0,
      endColumn: 3,
    })
    expect(f.messages.at(-1)).toBe(
      t('appTracedDependents', { count: 2, note: t('appLoadedRegionOnly') }) +
        ' ' +
        t('appTraceOffSheetDeps', { count: 1 }),
    )
  })

  it('trace-dependents with no dependents reports the empty result without drawing', async () => {
    const f = fixture()
    f.select('J30')
    const floats = floatLayers(f)
    await f.run('trace-dependents')
    expect(floats.layers.size).toBe(0)
    expect(f.messages.at(-1)).toBe(t('appTraceNoDependents', { note: '' }))
  })

  it('remove-arrows removes rendered trace nodes and registered components and reports an empty second removal', async () => {
    const f = fixture()
    f.sheet().getRange('C3').setFormula('=A1')
    f.select('C3')
    const floats = floatLayers(f)
    await f.run('trace-precedents')
    expect(floats.layers.size).toBe(2)
    expect(floats.components.size).toBe(2)
    await f.run('remove-arrows')
    expect(floats.layers.size).toBe(0)
    expect(floats.components.size).toBe(0)
    expect(document.querySelector('svg.trace-arrow-layer')).toBeNull()
    expect(f.ribbon.traceArrowsRef.current.disposables).toEqual([])
    expect(f.messages.at(-1)).toBe(t('appTraceArrowsRemoved'))
    await f.run('remove-arrows')
    expect(f.messages.at(-1)).toBe(t('appNoTraceArrows'))
  })
})

/** Supply canvas geometry at the renderer boundary while retaining Univer's real zoom
 * command, operation and controller. The controller is constructed from the token passed
 * to render.with by SetZoomRatioOperation (it is not a public package export). */
function zoomFixture() {
  const f = fixture()
  const injector = f.runtime.univer.__getInjector()
  const commands = injector.get(ICommandService)
  const editor = { isVisible: () => ({ visible: false }) }
  injector.add([IEditorBridgeService, { useValue: editor }])
  commands.registerCommand(SetZoomRatioCommand)
  commands.registerCommand(SetZoomRatioOperation)
  const skeleton = {
    rowHeightAccumulation: Array.from({ length: 40 }, (_, i) => (i + 1) * 20),
    columnWidthAccumulation: Array.from({ length: 10 }, (_, i) => (i + 1) * 80),
    rowHeaderWidthAndMarginLeft: 46,
    columnHeaderHeightAndMarginTop: 24,
  }
  const currentSkeleton$ = new BehaviorSubject(null)
  const skeletonService = { currentSkeleton$, getCurrentSkeleton: () => skeleton }
  let scale = [1, 1]
  let controller: { updateZoom(id: string, ratio: number): boolean; dispose(): void } | undefined
  const unit = injector
    .get(IUniverInstanceService)
    .getCurrentUnitOfType<Workbook>(UniverInstanceType.UNIVER_SHEET)!
  const render = {
    isMainScene: true,
    type: UniverInstanceType.UNIVER_SHEET,
    unit,
    unitId: f.workbook.getId(),
    engine: { width: 846, height: 424 },
    components: new Map(),
    mainComponent: { makeForceDirty: () => {} },
    scene: {
      onMouseWheel$: { subscribeEvent: () => ({ dispose: () => {} }) },
      scale: (x: number, y: number) => {
        scale = [x, y]
      },
    },
    with: (Token: unknown) => {
      if (Token === SheetSkeletonManagerService) return skeletonService
      const ZoomController = Token as new (...args: unknown[]) => NonNullable<typeof controller>
      controller ??= new ZoomController(
        render,
        skeletonService,
        commands,
        { getContextValue: () => false },
        editor,
      )
      return controller
    },
  }
  vi.spyOn(injector.get(IRenderManagerService), 'getRenderById').mockReturnValue(render as never)
  // Scrolling needs a canvas viewport; the result under test here is the real zoom
  // model and scene scale. Existing zoom-to-selection.test.ts covers dispatch order.
  commands.registerCommand({
    id: 'sheet.command.scroll-to-cell',
    type: CommandType.OPERATION,
    handler: () => true,
  })
  cleanup.push(() => {
    controller?.dispose()
    currentSkeleton$.complete()
  })
  return { f, render, scale: () => scale }
}

describe('Ribbon zoom results', () => {
  it.each([
    [150, 1.5],
    [5, 0.1],
    [500, 4],
  ])('zoom:%s updates the sheet zoom ratio and scene scale', async (percent, ratio) => {
    const { f, scale } = zoomFixture()
    await f.run(`zoom:${percent}`)
    expect(f.sheet().getZoom()).toBe(ratio)
    expect(scale()).toEqual([ratio, ratio])
    expect(f.messages.at(-1)).toBe(t('appZoom', { percent: ratio! * 100 }))
  })

  it('returning to the original zoom leaves no unsaved change', async () => {
    const { f } = zoomFixture()
    f.sheet().zoom(1.5)
    await vi.waitFor(() => expect(f.pending.count).toBe(1))
    f.sheet().zoom(1)
    await vi.waitFor(() => expect(f.pending.count).toBe(0))
  })

  it('zoom-to-selection fits a selection away from A1 using its width and height', async () => {
    const { f, scale } = zoomFixture()
    f.select('B3:F12')
    await f.run('zoom-to-selection')
    // The available 800 x 400 viewport fits a 400 x 200 selection at 200%.
    expect(f.sheet().getZoom()).toBe(2)
    expect(scale()).toEqual([2, 2])
    expect(f.messages.at(-1)).toBe(t('appZoom', { percent: 200 }))
  })

  it('zoom-to-selection asks for a selected cell without changing zoom when selection is absent', async () => {
    const { f } = zoomFixture()
    vi.spyOn(f.workbook, 'getActiveRange').mockReturnValue(null as never)
    await f.run('zoom-to-selection')
    expect(f.sheet().getZoom()).toBe(1)
    expect(f.messages.at(-1)).toBe(t('appSelectCellFirst'))
  })
})

describe('Ribbon chrome dialogs and Replace guard', () => {
  it.each([null, 'https://example.com/report', '#Data!B2'])(
    'link-open opens the Link dialog seeded with %s',
    async (link) => {
      mounted = mountChromePart(
        Chrome,
        {},
        {
          snapshot: { selectionFormat: { ...toSelectionFormat({}, ''), link } },
        },
      )
      runChromeCommand('link-open', mounted.chrome)
      expect(mounted.chrome.dialog).toEqual({ kind: 'link' })
      const card = await dialogCard(mounted.target)
      expect(card.querySelector('input')?.value).toBe(link ?? '')
      expect(card.getAttribute('aria-label')).toBe(
        t(link ? 'appEditLinkTitle' : 'appInsertLinkTitle'),
      )
    },
  )

  it('row-height-open opens the row axis-size dialog with its points field', async () => {
    mounted = mountChromePart(Chrome, {})
    runChromeCommand('row-height-open', mounted.chrome)
    expect(mounted.chrome.dialog).toEqual({ kind: 'axis-size', axis: 'row' })
    const card = await dialogCard(mounted.target)
    expect(card.getAttribute('aria-label')).toBe(t('appRowHeight'))
    expect(card.textContent).toContain(t('appRowHeightLabel'))
    expect(card.querySelector('input')?.value).toBe('')
  })

  it('replace refuses a streamed workbook with actionable full-load guidance and unchanged data', async () => {
    const f = fixture(false)
    f.sheet()
      .getRange('A2:B2')
      .setValues([['replace me', 'keep']])
    f.select('A2')
    const before = toSaveEdits(f.state.editJournal)
    await f.run('replace')
    expect(f.messages.at(-1)).toBe(t('appReplaceNeedsFullLoad'))
    expect(f.sheet().getRange('A2:B2').getValues()).toEqual([['replace me', 'keep']])
    expect(toSaveEdits(f.state.editJournal)).toEqual(before)
    expect(f.dialogs).toEqual([])
  })
})

describe('Ribbon sparklines on opened workbooks', () => {
  it.each(['line', 'column', 'stacked'] as const)(
    'sparkline:%s journals row sources to the right of the selection and restores Undo and Redo',
    async (type) => {
      const f = fixture()
      f.sheet()
        .getRange('B2:D3')
        .setValues([
          [2, 4, 6],
          [8, 3, -1],
        ])
      f.select('B2:D3')
      const before = toSaveEdits(f.state.editJournal)
      await f.run(`sparkline:${type}`)
      expect(f.state.editJournal.sparklineAdds).toHaveLength(1)
      const addition = f.state.editJournal.sparklineAdds[0]!
      expect(addition).toMatchObject({
        sheetId: 'data',
        type,
        cells: [
          { cell: 'E2', sourceRef: "'Data'!$B$2:$D$2" },
          { cell: 'E3', sourceRef: "'Data'!$B$3:$D$3" },
        ],
      })
      expect(toSaveSparklineAdds(f.state.editJournal)).toEqual([
        { sheetId: 'data', type, cells: addition.cells },
      ])
      expect(f.messages.at(-1)).toBe(t('appSparklinesInserted', { count: 2 }))
      expect(toSaveEdits(f.state.editJournal)).toEqual(before)
      await f.runtime.univerAPI.undo()
      await settle()
      expect(f.state.editJournal.sparklineAdds).toEqual([])
      expect(toSaveSparklineAdds(f.state.editJournal)).toEqual([])
      await f.runtime.univerAPI.redo()
      await settle()
      expect(f.state.editJournal.sparklineAdds).toEqual([addition])
      expect(f.sheet().getRange('B2:D3').getValues()).toEqual([
        [2, 4, 6],
        [8, 3, -1],
      ])
    },
  )

  for (const type of ['line', 'column', 'stacked']) {
    it.each([
      ['file', 'B2:C3', 'appSparklineNeedsFile'],
      ['columns', 'B2:B3', 'appSparklineNeedsCols'],
      ['space', 'I2:J3', 'appSparklineNoSpace'],
    ] as const)(
      `sparkline:${type} refuses missing %s without journaling an insertion`,
      async (missing, range, message) => {
        const f = fixture()
        f.select(range)
        if (missing === 'file') f.refs.lazyWorkbookRef.current = null
        await f.run(`sparkline:${type}`)
        expect(f.state.editJournal.sparklineAdds).toEqual([])
        expect(f.messages.at(-1)).toBe(t(message))
        expect(toSaveEdits(f.state.editJournal)).toEqual([])
      },
    )
  }
})

/** Fixed browser geometry, as used by the shape anchor tests; gesture handling,
 * preset selection, journal writes and visual Undo remain production code. */
function shapeGrid(f: ReturnType<typeof fixture>) {
  const host = document.body.appendChild(document.createElement('div'))
  host.id = 'univer-container'
  const canvas = host.appendChild(document.createElement('canvas'))
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600))
  vi.spyOn(FWorksheet.prototype, 'getVisibleRange').mockReturnValue({
    startRow: 0,
    startColumn: 0,
    endRow: 20,
    endColumn: 9,
  } as never)
  vi.spyOn(FRange.prototype, 'getCellRect').mockReturnValue(new DOMRect(0, 0, 80, 20) as never)
  f.sheet().getSheet().getConfig().defaultColumnWidth = 80
  f.sheet().getSheet().getConfig().defaultRowHeight = 20
  return host
}

describe('Ribbon shape gallery', () => {
  it.each(['click', 'drag'] as const)(
    'shapes gallery inserts the picked rectangle on %s, saves its drawing and undoes',
    async (gesture) => {
      const f = fixture()
      const host = shapeGrid(f)
      mounted = mountChromePart(
        RibbonItem,
        { item: { kind: 'widget', widget: 'shapes' } },
        {
          actions: { command: (command) => handleRibbonCommand(f.ribbon, command) },
        },
      )
      click(mounted.target.querySelector('button[aria-label="Shapes"]')!)
      // the gallery's shapes and the draw mode load on first use
      const rectangle = await vi.waitFor(() => {
        const cell = mounted!.target.querySelector('.rb-shape-cell[aria-label="Rectangle"]')
        if (!cell) throw new Error('the gallery has not loaded')
        return cell
      })
      click(rectangle)
      await vi.waitFor(() => expect(host.classList.contains('sheet-shape-drawing')).toBe(true))
      host.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, clientX: 80, clientY: 40, button: 0 }),
      )
      window.dispatchEvent(
        new MouseEvent('mouseup', {
          clientX: gesture === 'click' ? 80 : 240,
          clientY: gesture === 'click' ? 40 : 100,
        }),
      )
      await settle()
      expect(host.classList.contains('sheet-shape-drawing')).toBe(false)
      expect(f.state.editJournal.visualAdds).toHaveLength(1)
      const visual = f.state.editJournal.visualAdds[0]!
      const anchor = {
        fromRow: 2,
        fromColumn: 1,
        fromRowOffset: 0,
        fromColumnOffset: 0,
        toRow: gesture === 'click' ? 6 : 5,
        toColumn: gesture === 'click' ? 2 : 3,
        toRowOffset: gesture === 'click' ? 16 * 9525 : 0,
        toColumnOffset: gesture === 'click' ? 16 * 9525 : 0,
      }
      expect(visual).toMatchObject({ kind: 'shape', sheetId: 'data', shapeType: 'rect', anchor })
      const additions = toSaveVisualAdds(f.state.editJournal).map(
        ({ sheetId: _id, ...addition }) => ({ sheetName: 'Data', ...addition }),
      )
      const original = await buildEditFixture()
      const plan = await planCellEditsToXlsx(
        await createBufferEntrySource(original),
        [],
        [],
        [],
        undefined,
        [],
        [],
        [],
        [],
        [],
        null,
        additions,
      )
      const saved = await assembleWithJsZip(original, plan)
      const zip = await JSZip.loadAsync(saved.buffer)
      const drawing = new DOMParser().parseFromString(
        await zip.file('xl/drawings/drawing1.xml')!.async('string'),
        'application/xml',
      )
      expect(drawing.getElementsByTagNameNS('*', 'prstGeom')[0]?.getAttribute('prst')).toBe('rect')
      const from = drawing.getElementsByTagNameNS('*', 'from')[0]!
      const to = drawing.getElementsByTagNameNS('*', 'to')[0]!
      expect(from.getElementsByTagNameNS('*', 'col')[0]?.textContent).toBe('1')
      expect(from.getElementsByTagNameNS('*', 'row')[0]?.textContent).toBe('2')
      expect(to.getElementsByTagNameNS('*', 'col')[0]?.textContent).toBe(String(anchor.toColumn))
      expect(to.getElementsByTagNameNS('*', 'row')[0]?.textContent).toBe(String(anchor.toRow))
      expect(to.getElementsByTagNameNS('*', 'colOff')[0]?.textContent).toBe(
        String(anchor.toColumnOffset),
      )
      expect(to.getElementsByTagNameNS('*', 'rowOff')[0]?.textContent).toBe(
        String(anchor.toRowOffset),
      )
      await f.runtime.univerAPI.undo()
      await settle()
      expect(f.state.editJournal.visualAdds).toEqual([])
      expect(toSaveVisualAdds(f.state.editJournal)).toEqual([])
    },
  )
})
