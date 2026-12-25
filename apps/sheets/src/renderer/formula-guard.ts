// SPDX-License-Identifier: Apache-2.0
// A formula the engine cannot get through stops no other: Univer ends the calculation of the whole
// workbook at the first that throws (docs/spec/editors/spreadsheet.md, Held values).
import { IUniverInstanceService, type CellValue, type Workbook } from '@univerjs/core'
import {
  AstTreeBuilder,
  BaseValueObject,
  ErrorType,
  ErrorValueObject,
  generateAstNode,
  IFormulaCurrentConfigService,
  IFormulaRuntimeService,
  Interpreter,
  Lexer,
  type BaseAstNode,
} from '@univerjs/engine-formula'
import { fileValueAt, keptFormulaAt } from './file-cells'
import { hold, isHeld, withoutHold } from './held-cells'
import { endsInLoneRow, namesTable } from './table-references'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'
import { hasUsableCachedValue } from './univer-sync'
import { constantCell } from './univer-sync/cell-text'
import { tellAgain } from './univer-sync/recalc'

/** Univer also goes down the tree where no guard is around one formula, to find what it depends on.
 *  Measured in a new page: Chromium is right to 3,000 levels and fails from 3,500, Firefox and
 *  WebKit are right to 5,000 (docs/spec/editors/spreadsheet.md, Held values). */
const MAX_DEPTH = 2_500

function isTooDeep(tree: BaseAstNode): boolean {
  let level = [tree]
  for (let depth = 0; level.length > 0; depth += 1) {
    if (depth > MAX_DEPTH) return true
    level = level.flatMap((node) => node.getChildren())
  }
  return false
}

/** The result that leaves a cell as it is. */
const UNCHANGED = new BaseValueObject(0)

/** Each formula is read and run by itself. One that throws is held to its value when the file has
 *  it, and is an error when it was typed here or has no value. */
export function installFormulaGuard(
  runtime: UniverRuntime,
  stateRef: { readonly current: LazyWorkbookState | null },
): void {
  const injector = runtime.univer.__getInjector()
  const lexer = injector.get(Lexer)
  const { treeBuilder } = lexer
  lexer.treeBuilder = function (...asked) {
    try {
      return treeBuilder.apply(this, asked)
    } catch {
      return ErrorType.VALUE
    }
  }

  const parser = injector.get(AstTreeBuilder)
  const { parse } = parser
  const unreadable = () =>
    generateAstNode(
      '',
      '',
      { treeBuilder: () => ErrorType.VALUE } as unknown as Lexer,
      parser,
      injector.get(IFormulaCurrentConfigService),
    )
  parser.parse = function (node) {
    try {
      const tree = parse.call(this, node)
      return tree && isTooDeep(tree) ? unreadable() : tree
    } catch {
      return unreadable()
    }
  }

  const service = injector.get(IFormulaRuntimeService)
  const { setRuntimeData } = service
  const cellNow = () =>
    injector
      .get(IUniverInstanceService)
      .getUnit<Workbook>(service.currentUnitId)
      ?.getSheetBySheetId(service.currentSubUnitId)
      ?.getCellRaw(service.currentRow, service.currentColumn)
  const inFile = <T>(ask: (state: LazyWorkbookState, ...at: [string, number, number]) => T) =>
    stateRef.current
      ? ask(stateRef.current, service.currentSubUnitId, service.currentRow, service.currentColumn)
      : undefined
  const fileFormula = () => inFile(keptFormulaAt)
  const failed = () => {
    const cell = cellNow()
    const value = isHeld(cell) ? (cell!.v as CellValue | undefined) : inFile(fileValueAt)
    if (!cell || !fileFormula() || !hasUsableCachedValue(value))
      return ErrorValueObject.create(ErrorType.VALUE)
    if (!isHeld(cell)) {
      // what it was computed to before is not what the save leaves in the file
      Object.assign(cell, { t: undefined }, constantCell(value, false))
      tellAgain(stateRef.current!)
    }
    cell.custom = hold(cell).custom!
    return UNCHANGED
  }
  service.setRuntimeData = function (result) {
    if (result === UNCHANGED) return
    try {
      const { added } = stateRef.current?.editJournal.sheets ?? {}
      // the save names the tables of a copied sheet: until then these are the source's
      const formula = added?.has(service.currentSubUnitId) && fileFormula()
      if (formula && (formula.includes('[') || namesTable(formula)))
        throw new Error('no such table')
      if (endsInLoneRow(fileFormula)) throw new Error('no such range')
      setRuntimeData.call(this, result)
      const cell = cellNow()
      if (cell && isHeld(cell)) cell.custom = withoutHold(cell)
    } catch {
      const kept = failed()
      if (kept !== UNCHANGED) setRuntimeData.call(this, kept)
    }
  }

  const interpreter = injector.get(Interpreter)
  const { execute, executeAsync } = interpreter
  interpreter.execute = function (data) {
    try {
      return execute.call(this, data)
    } catch {
      // a node with a parent is only asked for the cells it reads
      return data.node?.getParent() ? ErrorValueObject.create(ErrorType.VALUE) : failed()
    }
  }
  // whole formulas only
  interpreter.executeAsync = (data) => executeAsync.call(interpreter, data).catch(failed)
}
