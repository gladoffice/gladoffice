// SPDX-License-Identifier: Apache-2.0
import { vi } from 'vitest'
import { CommandType, ICommandService } from '@univerjs/core'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info'
import { agentGateContract } from '../../../packages/platform/tests/agent-gate-contract'
import { SET_ZOOM_OPERATION } from '../src/renderer/app-constants'
import { recordVisualAdd } from '../src/renderer/edit-journal'
import { handleApplyHeaderFooter } from '../src/renderer/header-footer-apply'
import { handlePageLayoutCommand } from '../src/renderer/page-layout-actions'
import type { WorkbookVisualObject } from '../src/shared/desktop-api'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

agentGateContract('Sheets', () => {
  // a workbook whose rows stream in: a formula over rows not loaded yet waits for them
  const readWorkbookRange = vi.fn(async ({ sheetId, range }: Record<string, unknown>) => {
    await new Promise((resolve) => setTimeout(resolve, 15))
    const none = { cells: [], rows: [], columns: [], merges: [], hyperlinks: [] }
    const rules = { conditionalFormats: [], dataValidations: [] }
    return { sheetId, range, ...none, ...rules, indexingComplete: true, indexedThroughRow: 1000 }
  })
  vi.stubGlobal('window', { desktopApi: { readWorkbookRange } })
  let info: DocInfo | null = null
  const choose = (next: DocInfo) => {
    info = next
    f.edits.changed(`Info: ${JSON.stringify(next)}`)
  }
  // the App's own listeners, dialogs and report to the shell
  const f = ribbonOpsFixture(false, undefined, {
    info: () => ({ chosen: () => info, read: async () => info ?? ({} as DocInfo), choose }),
  })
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
  let n = 0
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
        return 'Data insert-rows 21:21'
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
        const anchor = { fromRow: 1, fromColumn: 1, toRow: 3, toColumn: 3 }
        const shape = { id: `shape-${++n}`, sheetId: 'data', kind: 'shape', anchor }
        recordVisualAdd(f.state.editJournal, shape as unknown as WorkbookVisualObject)
        f.setPendingEdits(1)
        return `Data shape shape-${n}`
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
    content: () => ['A5', 'B5'].map((address) => sheet().getRange(address).getValue()),
    edit: (n) => propose(operation('setCell', 'B5', { value: `AI ${n}` })),
    slow: propose(
      operation('setFormula', 'B1', { formula: '=SUM(A20:A35)' }),
      operation('setCell', 'A5', { value: 'AI' }),
    ),
    read: { name: 'read_range', input: { range: 'A1:A2' } },
    late: {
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
