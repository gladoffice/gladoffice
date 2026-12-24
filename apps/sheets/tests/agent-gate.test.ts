// SPDX-License-Identifier: Apache-2.0
import { vi } from 'vitest'
import { ICommandService } from '@univerjs/core'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info'
import { documentEdits } from '@gladoffice/platform/document-edits'
import { agentGateContract } from '../../../packages/platform/tests/agent-gate-contract'
import { pendingEditsReporter } from '../src/renderer/app/save-status'
import { handleApplyHeaderFooter } from '../src/renderer/header-footer-apply'
import { handlePageLayoutCommand } from '../src/renderer/page-layout-actions'
import { pushVisualUndo } from '../src/renderer/univer-sync'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

agentGateContract('Sheets', () => {
  // a workbook whose rows stream in: a formula over rows not loaded yet waits for them
  const readWorkbookRange = vi.fn(async ({ sheetId, range }: Record<string, unknown>) => {
    await new Promise((resolve) => setTimeout(resolve, 15))
    const none = { cells: [], rows: [], columns: [], merges: [], hyperlinks: [] }
    const rules = { conditionalFormats: [], dataValidations: [] }
    return { sheetId, range, ...none, ...rules, indexingComplete: true, indexedThroughRow: 1000 }
  })
  let shell = 0
  const edits = documentEdits({ onEdit: (rev) => (shell = rev), onDirty() {} })
  const notifyPendingEdits = (count: number) => void (count && edits.changed(null))
  vi.stubGlobal('window', { desktopApi: { readWorkbookRange, notifyPendingEdits } })
  let info: DocInfo | null = null
  const choose = (next: DocInfo) => {
    info = next
    edits.changed('Info')
  }
  // the App's own listeners, dialogs and report to the shell
  const f = ribbonOpsFixture(
    false,
    undefined,
    { info: () => ({ chosen: () => info, read: async () => info ?? ({} as DocInfo), choose }) },
    pendingEditsReporter({ setNeedsSave() {}, setCount() {} }),
  )
  const { sheet } = f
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
    shell: () => shell,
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
        return 'insert-row Data A21:'
      },
      'cells dragged away': async () => {
        // which a workbook lets happen once it is all here
        f.state.formulaMode = true
        f.state.flags.preloadComplete = true
        const [from, to] = ++n % 2 ? [6, 8] : [8, 6]
        const at = (column: number) => ({
          startRow: 9,
          endRow: 9,
          startColumn: column,
          endColumn: column,
        })
        sheet().getRange(9, from).setValue('dragged')
        await f.runtime.univer
          .__getInjector()
          .get(ICommandService)
          .executeCommand('sheet.command.move-range', { fromRange: at(from), toRange: at(to) })
        return to === 8 ? 'I10' : 'G10'
      },
      'a chart moved': () => {
        pushVisualUndo(f.runtime, { undo() {}, redo() {} })
        return 'visual-edit-step Data'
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
    idle: {
      selection: () => sheet().getRange('C3').activate(),
      recalculation: () => f.formula.executeCalculation(),
    },
    dispose: () => f.dispose(),
  }
})
