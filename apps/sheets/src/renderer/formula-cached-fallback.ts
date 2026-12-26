// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Display fallback to the file's cached formula results.
 *
 * When the engine's recalculation of a file formula errors — a function it
 * lacks or a name it can't resolve — Excel's cached result from the file is
 * the better display. Display-only: the model keeps the engine's result and
 * the chain continues, so number formats still apply. A cell the user
 * overwrote this session shows the live engine truth instead.
 */
import { CellValueType, type ICellData } from '@univerjs/core'
import { ERROR_TYPE_SET, ErrorType } from '@univerjs/engine-formula'
import { INTERCEPTOR_POINT, SheetInterceptorService } from '@univerjs/sheets'
import { moveOf } from '@gladoffice/xlsx-gateway/glad/sheet-positions'

import type { LazyWorkbookState, UniverRuntime } from './univer-state'

/**
 * #VALUE! from a formula built only of literals, references and operators is
 * the engine's own arithmetic verdict (text the coercion rules reject, like
 * Excel recalculating "76,92"+…), not a capability gap — the file cache must
 * not mask it. Functions, defined names and structured/external refs keep
 * the fallback: those are where the engine errors where Excel would not.
 */
export function isPlainArithmeticFormula(formula: string): boolean {
  let body = formula.startsWith('=') ? formula.slice(1) : formula
  body = body.replace(/"(?:[^"]|"")*"/g, '""').replace(/\$/g, '')
  // Structured/external refs, array literals, spill refs and ranges are not "plain": with a range
  // the result can be held to the file's value (Own row), which has to be in the cell then.
  if (/[[{#:]/.test(body)) return false
  body = body.replace(/'(?:[^']|'')*'!/g, '').replace(/[A-Za-z_][\w.]*!/g, '')
  // Scientific literals (1E-3) would otherwise shed a bare E token.
  body = body.replace(/(?<![\w.])\d+(?:\.\d+)?E[+-]?\d+/gi, '0')
  for (const match of body.matchAll(/[A-Za-z_][\w.]*/g)) {
    const token = match[0]
    // A ref-shaped name followed by "(" is a function call (LOG10, ...).
    if (/^\s*\(/.test(body.slice((match.index ?? 0) + token.length))) return false
    if (!/^[A-Za-z]{1,3}\d+$/.test(token) && !/^(?:TRUE|FALSE)$/i.test(token)) return false
  }
  return true
}

function inputsUnchanged(state: LazyWorkbookState, sheetId: string) {
  const { arrivals, cells, definedNames, sheets, structuralOps } = state.editJournal
  // Once content has changed, on this sheet or another, a computed error
  // (#DIV/0!, #REF!, ...) may be the true result of the new inputs. The
  // size of a row changes nothing.
  const moved = [...structuralOps].some(([id, ops]) => ops.some((op) => moveOf(op, id)))
  if (moved || arrivals.has(sheetId) || sheets.removed.size > 0 || definedNames.dirty) return false
  // Style-only journal entries (hasValue false) don't change any input.
  for (const edits of cells.values())
    for (const entry of edits.values()) if (entry.hasValue) return false
  return true
}

export function cachedFallback(state: LazyWorkbookState, sheetId: string) {
  let valid: boolean | undefined
  return (row: number, col: number, value: unknown, formula: ICellData['f']) => {
    if (typeof value !== 'string' || !ERROR_TYPE_SET.has(value as ErrorType)) return
    if (value === ErrorType.VALUE && formula && isPlainArithmeticFormula(formula)) return
    valid ??= inputsUnchanged(state, sheetId)
    if (!valid) return
    const cached = state.cachedFormulaValues.get(sheetId)?.get(`${row}:${col}`)
    return cached === value ? undefined : cached
  }
}

export function installCachedValueFallbackInterceptor(
  runtime: UniverRuntime,
  lazyWorkbookRef: { readonly current: LazyWorkbookState | null },
): { dispose(): void } {
  const interceptorService = runtime.univer.__getInjector().get(SheetInterceptorService)
  return interceptorService.intercept(INTERCEPTOR_POINT.CELL_CONTENT, {
    // Below the formula-view interceptors (formula view must keep showing
    // the formula text), above NUMFMT (10).
    priority: 9997,
    handler: (cell, location, next) => {
      const state = lazyWorkbookRef.current
      if (!state) return next(cell)
      const cached = cachedFallback(state, location.subUnitId)(
        location.row,
        location.col,
        cell?.v,
        location.rawData?.f,
      )
      if (cached === undefined) return next(cell)
      return next({
        ...cell,
        v: cached,
        t:
          typeof cached === 'number'
            ? CellValueType.NUMBER
            : typeof cached === 'boolean'
              ? CellValueType.BOOLEAN
              : CellValueType.STRING,
      })
    },
  })
}
