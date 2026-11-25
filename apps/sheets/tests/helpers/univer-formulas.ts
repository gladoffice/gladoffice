// SPDX-License-Identifier: Apache-2.0
// A headless Univer workbook for formula tests: the editor's formula plugins, the patches a
// test installs, one forced recalculation, the results read back by A1 address.
import {
  ICommandService,
  IUniverInstanceService,
  LocaleType,
  LogLevel,
  Univer,
  UniverInstanceType,
} from '@univerjs/core'
import { IFunctionService, UniverFormulaEnginePlugin } from '@univerjs/engine-formula'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import { UniverSheetsFormulaPlugin } from '@univerjs/sheets-formula'

import type { UniverRuntime } from '../../src/renderer/univer-state'

const TRIGGER_START = 'formula.mutation.set-trigger-formula-calculation-start'
const NOTIFICATION = 'formula.mutation.set-formula-calculation-notification'

export interface TestSheet {
  /** A1 address to a value, or to a formula written with its `=`. */
  readonly cells: Record<string, unknown>
  /** zero-based rows hidden in the sheet */
  readonly hiddenRows?: readonly number[]
}

function address(a1: string): { row: number; column: number } {
  const match = /^([A-Z]+)(\d+)$/.exec(a1)
  if (!match) throw new Error(`not an A1 address: ${a1}`)
  let column = 0
  for (const letter of match[1]!) column = column * 26 + letter.charCodeAt(0) - 64
  return { row: Number(match[2]) - 1, column: column - 1 }
}

/**
 * Computes the workbook and returns a reader of cell values (`v`) plus a disposer. `install`
 * gets the runtime before any unit exists, as the editor installs its patches.
 */
export async function computeWorkbook(
  sheets: Record<string, TestSheet>,
  install: (runtime: UniverRuntime) => readonly { dispose(): void }[] = () => [],
): Promise<{ value(sheet: string, a1: string): unknown; dispose(): void }> {
  const univer = new Univer({ logLevel: LogLevel.ERROR, locale: LocaleType.EN_US, locales: {} })
  univer.registerPlugin(UniverFormulaEnginePlugin)
  univer.registerPlugin(UniverSheetsPlugin)
  univer.registerPlugin(UniverSheetsFormulaPlugin)
  const runtime = { univer, univerAPI: null } as unknown as UniverRuntime
  const patches = install(runtime)
  const injector = univer.__getInjector()
  const names = Object.keys(sheets)
  univer.createUnit(UniverInstanceType.UNIVER_SHEET, {
    id: 'wb',
    name: 'wb',
    sheetOrder: names,
    styles: {},
    sheets: Object.fromEntries(
      names.map((name) => {
        const cellData: Record<number, Record<number, unknown>> = {}
        let rows = 100
        let columns = 26
        for (const [a1, value] of Object.entries(sheets[name]!.cells)) {
          const { row, column } = address(a1)
          rows = Math.max(rows, row + 2)
          columns = Math.max(columns, column + 2)
          ;(cellData[row] ??= {})[column] =
            typeof value === 'string' && value.startsWith('=')
              ? { f: value }
              : typeof value === 'boolean'
                ? { v: value ? 1 : 0, t: 3 }
                : typeof value === 'string'
                  ? { v: value, t: 1 }
                  : { v: value }
        }
        const rowData = Object.fromEntries(
          (sheets[name]!.hiddenRows ?? []).map((row) => [row, { hd: 1 }]),
        )
        return [name, { id: name, name, rowCount: rows, columnCount: columns, cellData, rowData }]
      }),
    ),
  })
  const functions = injector.get(IFunctionService)
  for (let waited = 0; !functions.hasExecutor('SUM'); waited += 20) {
    if (waited > 5000) throw new Error("Univer's function registry did not fill")
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  // the patches re-register on the next tick, after the builtins
  await new Promise((resolve) => setTimeout(resolve, 0))
  const commands = injector.get(ICommandService)
  const finished = new Promise<void>((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const subscription = commands.onCommandExecuted((command) => {
      if (command.id !== NOTIFICATION) return
      const state = (command.params as { functionsExecutedState?: number }).functionsExecutedState
      clearTimeout(timer)
      if (state !== undefined)
        timer = setTimeout(() => {
          subscription.dispose()
          resolve()
        }, 100)
    })
  })
  await commands.executeCommand(
    TRIGGER_START,
    { commands: [], forceCalculation: true },
    { onlyLocal: true },
  )
  await finished
  const workbook = injector.get(IUniverInstanceService).getUnit('wb') as unknown as {
    getSheetBySheetId(id: string): {
      getCellRaw(row: number, column: number): { v?: unknown; t?: number }
    }
  }
  return {
    value(sheet, a1) {
      const { row, column } = address(a1)
      const cell = workbook.getSheetBySheetId(sheet).getCellRaw(row, column)
      // Univer keeps a logical result as 1 or 0 with the boolean type
      return cell?.t === 3 ? cell.v === true || cell.v === 1 : cell?.v
    },
    dispose() {
      for (const patch of patches) patch.dispose()
      univer.dispose()
    },
  }
}
