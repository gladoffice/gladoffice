// SPDX-License-Identifier: Apache-2.0
// A held formula is computed from the moment the workbook has the name, table or function it lacked,
// and is held again when that goes, as with an Undo (docs/spec/editors/spreadsheet.md, Held values).
import { ICommandService, type ICellData, type IUnitRange } from '@univerjs/core'
import { IDefinedNamesService } from '@univerjs/engine-formula'
import { SetRangeValuesMutation } from '@univerjs/sheets'
import { START_MUTATION } from './calc-options'
import { fileFormulaAt, fileValueAt } from './file-cells'
import { areaAt, valuesBefore } from './fixed-arrays'
import { takeNewFunctions } from './formula-parser'
import { indexedFormulaText } from './formula-view'
import { hold, isHeld, withoutHold } from './held-cells'
import { nameNow } from './moved-file-state'
import { constantCell } from './univer-sync/cell-text'
import { holdFormulas } from './univer-sync/lazy-window'
import { journalSuppression, type LazyWorkbookState, type UniverRuntime } from './univer-state'

/** On a cell that was held until a name came. */
const wasHeld = (cell: ICellData) => cell.custom?.held === false

/** Asks whether a formula names one of these, itself or through a defined name. */
function namesOneOf(names: Iterable<string>, defined: readonly { name: string; text: string }[]) {
  const wanted = new Set([...names].map((name) => name.toLowerCase()))
  const says = (text: string) =>
    (text.toLowerCase().match(/[\p{L}_\\][\p{L}\p{N}_.\\?]*/gu) ?? []).some((word) =>
      wanted.has(word.replace(/^_xlfn\.(?:_xlws\.)?/, '')),
    )
  // a Set gives what is added on the way
  for (const _ of wanted)
    for (const { name, text } of defined) if (says(text)) wanted.add(name.toLowerCase())
  return says
}

/** Holds and releases what names one of these; the cells that changed. */
function ask(runtime: UniverRuntime, state: LazyWorkbookState, names: string[]): IUnitRange[] {
  const changed: IUnitRange[] = []
  const book = runtime.univerAPI.getActiveWorkbook()!
  const injector = runtime.univer.__getInjector()
  const defined = injector.get(IDefinedNamesService).getDefinedNameMap(book.getId()) ?? {}
  const isNamed = namesOneOf(
    names,
    Object.values(defined).map(({ name, formulaOrRefString: text }) => ({ name, text })),
  )
  for (const sheet of book.getSheets()) {
    const subUnitId = sheet.getSheetId()
    const cellValue: Record<number, Record<number, ICellData>> = {}
    sheet
      .getSheet()
      .getCellMatrix()
      .forValue((row, column, cell) => {
        // one with a formula was held as it threw, and the engine tries it again by itself
        if (!cell || !(isHeld(cell) ? !cell.f : wasHeld(cell))) return
        const at = [state, subUnitId, row, column] as const
        const formula = indexedFormulaText(...at)
        if (!formula || !isNamed(formula)) return
        const arrayRef = fileFormulaAt(...at, state.arrayFormulas)
        const value = fileValueAt(...at)
        const file = {
          ...{ row, column, formula, value: value ?? null },
          ...(arrayRef && { arrayRef }),
          ...(fileFormulaAt(...at, state.fixedArrays) && { arrayFixed: true as const }),
        }
        const [asked] = holdFormulas(state, nameNow(state, subUnitId), [file])
        if (!!asked!.held === isHeld(cell)) return
        changed.push({
          unitId: book.getId(),
          sheetId: subUnitId,
          range: { startRow: row, endRow: row, startColumn: column, endColumn: column },
        })
        const area = asked!.held && areaAt(...at)
        if (area)
          for (const [r, c, old] of valuesBefore(sheet.getSheet(), area)) {
            ;(cellValue[r] ??= {})[c] = old
            changed.push({
              unitId: book.getId(),
              sheetId: subUnitId,
              range: { startRow: r, endRow: r, startColumn: c, endColumn: c },
            })
          }
        ;(cellValue[row] ??= {})[column] = asked!.held
          ? {
              ...constantCell(file.value, false),
              f: null,
              custom: hold({ custom: withoutHold(cell) }).custom!,
            }
          : { f: formula, custom: { ...cell.custom, held: false } }
      })
    if (Object.keys(cellValue).length === 0) continue
    const params = { unitId: book.getId(), subUnitId, cellValue }
    injector.get(ICommandService).syncExecuteCommand(SetRangeValuesMutation.id, params)
  }
  return changed
}

/** To be installed after the table references, which tell the calculation of the tables. */
export function installHeldRelease(
  runtime: UniverRuntime,
  stateRef: { readonly current: LazyWorkbookState | null },
): void {
  const commands = runtime.univer.__getInjector().get(ICommandService)
  commands.beforeCommandExecuted(({ id, params }) => {
    const state = stateRef.current
    const unitId = runtime.univerAPI.getActiveWorkbook()?.getId()
    // a large workbook holds every formula, whatever it names
    if (id !== START_MUTATION || !unitId || !state?.formulaMode) return
    const start = params as {
      dirtyRanges?: IUnitRange[]
      dirtyDefinedNameMap?: Record<string, Record<string, unknown>>
    }
    const names = [...Object.keys(start.dirtyDefinedNameMap?.[unitId] ?? {}), ...takeNewFunctions()]
    if (names.length === 0) return
    const { active } = journalSuppression
    journalSuppression.active = true
    try {
      // Univer drops the writes that come while a calculation starts
      ;(start.dirtyRanges ??= []).push(...ask(runtime, state, names))
    } finally {
      journalSuppression.active = active
    }
  })
}
