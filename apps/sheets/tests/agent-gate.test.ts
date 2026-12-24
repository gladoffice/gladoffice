// SPDX-License-Identifier: Apache-2.0
import { vi } from 'vitest'
import { ICommandService } from '@univerjs/core'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info'
import { agentGateContract } from '../../../packages/platform/tests/agent-gate-contract'
import { pushVisualUndo } from '../src/renderer/univer-sync'
import { workbookFixture } from './shared-agent-fixture'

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
  const f = workbookFixture(false, false, undefined, undefined, undefined, {
    info: () => ({
      chosen: () => info,
      read: async () => info ?? ({} as DocInfo),
      choose: (next) => void (info = next),
    }),
  })
  const sheet = (id = 'data') => f.workbook.getSheetBySheetId(id)!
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
    person(n) {
      sheet().getRange('A5').setValue(`typed ${n}`)
      return `Data A5 typed ${n}`
    },
    kept: () => sheet().getRange('A5').getValue() === 'typed 1',
    others: {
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
        return 'insert-row Data A21:'
      },
      'cells dragged away': async () => {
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
      Info: () => {
        info = { title: `Named ${++n}` } as DocInfo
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
