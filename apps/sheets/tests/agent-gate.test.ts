// SPDX-License-Identifier: Apache-2.0
import { expect, vi } from 'vitest'
import { CommandType, ICommandService } from '@univerjs/core'
import { UniverSheetsFilterPlugin } from '@univerjs/sheets-filter'
import '@univerjs/sheets-filter/facade'
import { UniverSheetsNotePlugin } from '@univerjs/preset-sheets-note'
import { UniverSheetsTablePlugin } from '@univerjs/sheets-table'
import '@univerjs/sheets-table/facade'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info'
import { agentGateContract } from '../../../packages/platform/tests/agent-gate-contract'
import { SET_ZOOM_OPERATION } from '../src/renderer/app-constants'
import { recordVisualAdd } from '../src/renderer/edit-journal'
import { handleApplyHeaderFooter } from '../src/renderer/header-footer-apply'
import { handlePageLayoutCommand } from '../src/renderer/page-layout-actions'
import {
  applyChartEdit,
  applyShapeEdit,
  queueChartDataSync,
} from '../src/renderer/visual-edit-sync'
import type { WorkbookVisualObject } from '../src/shared/desktop-api'
import { doublesLater, ribbonOpsFixture, settle } from './ribbon-ops-harness'

agentGateContract('Sheets', () => {
  // a workbook whose rows stream in: a formula over rows not loaded yet waits for them
  const readWorkbookRange = vi.fn(async ({ sheetId, range }: Record<string, unknown>) => {
    await new Promise((resolve) => setTimeout(resolve, 15))
    if (gone) throw new Error('the file is gone')
    const none = { cells: [], rows: [], columns: [], merges: [], hyperlinks: [] }
    const rules = { conditionalFormats: [], dataValidations: [] }
    return { sheetId, range, ...none, ...rules, indexingComplete: true, indexedThroughRow: 1000 }
  })
  let gone = false
  vi.stubGlobal('window', { desktopApi: { readWorkbookRange } })
  let info: DocInfo | null = null
  const choose = (next: DocInfo) => {
    info = next
    f.edits.changed(`Info: ${JSON.stringify(next)}`)
  }
  // the App's own listeners, dialogs and report to the shell
  const f = ribbonOpsFixture(
    false,
    (univer) => {
      univer.registerPlugin(UniverSheetsFilterPlugin)
      univer.registerPlugin(UniverSheetsNotePlugin)
      univer.registerPlugin(UniverSheetsTablePlugin)
    },
    { info: () => ({ chosen: () => info, read: async () => info ?? ({} as DocInfo), choose }) },
  )
  const { sheet } = f
  const commands = f.runtime.univer.__getInjector().get(ICommandService)
  // the grid's own, which the harness has not loaded
  commands.registerCommand({
    id: SET_ZOOM_OPERATION,
    type: CommandType.OPERATION,
    handler: () => true,
  })
  const all = f.state.loadedRanges.get('data')!
  const operation = (op: string, address: string, content: object) => ({
    op,
    sheetId: 'data',
    address,
    ...content,
  })
  const propose = (...operations: object[]) => ({
    name: 'propose_operations',
    input: { summary: 'Write', operations },
  })
  f.state.sheetProtectedRanges.set('data', [])
  // a chart of the file, over cells the person and the AI write
  const CHART = 'xl/charts/chart1.xml'
  const anchor = { fromRow: 1, fromColumn: 1, toRow: 3, toColumn: 3 }
  const numbers = [1, 2, 3]
  sheet()
    .getRange('J1:J3')
    .setValues(numbers.map((value) => [value]))
  ;(f.state.file.visuals as unknown[]).push({
    id: 'chart-1',
    sheetId: 'data',
    kind: 'chart',
    chartPath: CHART,
    drawingPath: 'xl/drawings/drawing1.xml',
    drawingIndex: 0,
    anchor,
    chart: {
      chartTypes: ['bar'],
      title: 'Sales',
      series: [{ name: 'Sales', values: numbers, valuesRef: 'Data!$J$1:$J$3', categories: [] }],
    },
  })
  const journal = f.state.editJournal
  /** what the chart's own copy of its cells holds */
  const copy = () => JSON.stringify(journal.chartEdits.get(CHART)?.series ?? [])
  /** which a workbook lets the AI do once it is all here */
  const whole = () => {
    Object.assign(f.state, { formulaMode: true })
    f.state.flags.preloadComplete = true
  }
  const step = (op: string, content: object) => () => {
    whole()
    return propose({ op, sheetId: 'data', ...content })
  }
  const table = step('add_table', { range: 'E12:F14', name: 'Sales' })
  const shape = step('add_shape', { shapeType: 'rect', text: 'Draft', anchorCell: 'E5' })
  const drawn = () => journal.visualAdds.at(-1)!.id
  let n = 0
  doublesLater(f)
  sheet()
    .getRange('E12:F14')
    .setValues([
      ['Name', 'Sales'],
      ['a', 1],
      ['b', 2],
    ])
  return {
    surface: f.surface,
    shell: f.shell,
    takeBack: () => f.runtime.univerAPI.undo(),
    person(n) {
      sheet().getRange('A5').setValue(`typed ${n}`)
      return `Data A5 typed ${n}`
    },
    kept: () => sheet().getRange('A5').getValue() === 'typed 1',
    others: {
      'a header typed in its dialog': () => {
        const header = { left: '', center: `typed ${++n}`, right: '' }
        handleApplyHeaderFooter(f.pageLayout, { header, footer: null })
        return `typed ${n}`
      },
      'another sheet': () => {
        sheet('total').getRange('C3').setValue(`far ${++n}`)
        return `Total C3 far ${n}`
      },
      'a colour': () => {
        sheet()
          .getRange('C7:D8')
          .setBackgroundColor(++n % 2 ? '#ff0000' : '#00ff00')
        return 'Data C7:D8'
      },
      'an empty row': () => {
        sheet().insertRowsBefore(20, 1)
        // the rows below stream in again
        f.state.loadedRanges.set('data', all)
        return 'insert-row Data A21:J21'
      },
      'cells dragged away': async () => {
        // which a workbook lets happen once it is all here
        Object.assign(f.state, { formulaMode: true })
        f.state.flags.preloadComplete = true
        const [from, to] = ++n % 2 ? [6, 8] : [8, 6]
        const at = (column: number) => ({
          startRow: 9,
          endRow: 9,
          startColumn: column,
          endColumn: column,
        })
        sheet().getRange(9, from).setValue('dragged')
        await commands.executeCommand('sheet.command.move-range', {
          fromRange: at(from),
          toRange: at(to),
        })
        return to === 8 ? 'I10' : 'G10'
      },
      'a shape drawn': () => {
        const shape = { id: `shape-${++n}`, sheetId: 'data', kind: 'shape', anchor }
        recordVisualAdd(f.state.editJournal, shape as unknown as WorkbookVisualObject)
        f.setPendingEdits(1, shape.id)
        return shape.id
      },
      'the orientation of the page': async () => {
        const way = ++n % 2 ? 'landscape' : 'portrait'
        handlePageLayoutCommand(f.pageLayout, `orientation:${way}`)
        await settle()
        return way
      },
      Info: () => {
        choose({ title: `Named ${++n}` } as DocInfo)
        return `Named ${n}`
      },
    },
    content: () => [
      ...['A5', 'B5'].map((address) => sheet().getRange(address).getValue()),
      journal.tableAdds.length,
    ],
    edit: (n) => propose(operation('setCell', 'B5', { value: `AI ${n}` })),
    slow: propose(
      operation('setFormula', 'B1', { formula: '=SUM(A20:A35)' }),
      operation('setCell', 'A5', { value: 'AI' }),
    ),
    waits: {
      'Goal Seek': () => {
        whole()
        return propose(
          { op: 'set_tab_color', sheetId: 'data', color: `#00000${++n % 10}` },
          { op: 'goal_seek', sheetId: 'data', setCell: 'I7', toValue: 40, byCell: 'I6' },
          operation('setCell', 'B5', { value: 'AI' }),
        )
      },
    },
    read: { name: 'read_range', input: { range: 'A1:A2' } },
    steps: {
      'a table': [table],
      'a table row': [table, step('add_table_row', { tableName: 'Sales', values: ['c', 3] })],
      'a table taken out': [step('delete_table', { tableName: 'Sales' })],
      'a shape': [shape],
      'a shape edited': [
        shape,
        () => step('edit_shape', { visualId: drawn(), text: `Approved ${++n}` })(),
      ],
      'a shape taken out': [() => step('delete_visual', { visualId: drawn() })()],
      'a chart': [step('add_chart', { chartType: 'bar', dataRange: 'E12:F14', title: 'T' })],
      "a chart's title": [() => step('edit_chart', { chartPath: CHART, title: `T${++n}` })()],
      sparklines: [step('add_sparkline', { type: 'line', dataRange: 'J1:J3', targetCell: 'I1' })],
      'a link': [step('set_hyperlink', { address: 'B9', target: 'https://a.example/' })],
      'a note': [step('set_note', { address: 'B9', text: 'Look here' })],
      'a header': [step('set_page_setup', { header: { center: 'AI' } })],
      'the colour of a tab': [step('set_tab_color', { color: '#FF0000' })],
      'cells that may not be locked': [
        step('format_range', { range: 'B9:B10', format: { locked: false } }),
      ],
      'grouped rows': [step('group_rows', { row: 25, count: 2 })],
      'ranges open for editing': [
        step('set_allow_edit_ranges', { ranges: [{ name: 'Mine', range: 'B9:B10' }] }),
      ],
      'the protection of a sheet': [step('protect_sheet', { protected: true })],
      'the protection of the workbook': [step('protect_workbook', { protected: true })],
    },
    fails() {
      whole()
      return propose(
        { op: 'add_table', sheetId: 'data', range: 'E12:F14', name: 'Sales' },
        { op: 'set_filter_criteria', sheetId: 'data', column: 'E', values: ['a'] },
      )
    },
    failsLate: true,
    failsWaiting() {
      gone = true
      f.state.loadedRanges.set('data', { ...all, endRow: 9 })
      return propose(
        { op: 'set_tab_color', sheetId: 'data', color: `#0000F${++n % 10}` },
        operation('setFormula', 'B1', { formula: '=SUM(A20:A35)' }),
      )
    },
    effects: {
      "a chart's copy of the cells it shows": {
        call: propose(operation('setCell', 'J2', { value: 50 })),
        followed: () => vi.waitFor(() => expect(copy()).toContain('50'), { timeout: 3000 }),
        meanwhile: {
          'the title of the chart': async (going) => {
            await going
            applyChartEdit(f.visuals, CHART, { title: 'Typed' })
            return CHART
          },
          'the place of the chart': async (going) => {
            await going
            applyShapeEdit(f.visuals, 'chart-1', { anchor: { ...anchor, toRow: 9 } } as never)
            return 'chart-1'
          },
          'another cell of its data': async (going) => {
            await going
            sheet().getRange('J3').setValue(77)
            return 'Data J3 77'
          },
        },
      },
    },
    late: {
      'chart data after its cells': async () => {
        whole()
        // the chart opened with another copy than its cells have
        const [chart] = f.state.file.visuals
        Object.assign(chart!.chart!.series[0]!, { values: [++n, n, n] })
        journal.chartEdits.clear()
        const before = f.shell()
        queueChartDataSync(f.visuals, 'data', {
          startRow: 0,
          endRow: 2,
          startColumn: 9,
          endColumn: 9,
        })
        await vi.waitFor(() => expect(f.shell()).toBeGreaterThan(before), { timeout: 3000 })
      },
      'sheet zoom': () =>
        commands.syncExecuteCommand(SET_ZOOM_OPERATION, {
          unitId: f.workbook.getId(),
          subUnitId: 'data',
          zoomRatio: 1.5,
        }),
    },
    idle: {
      selection: () => sheet().getRange('C3').activate(),
      recalculation: () => f.formula.executeCalculation(),
    },
    dispose: () => f.dispose(),
  }
})
