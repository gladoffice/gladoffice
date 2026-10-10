// SPDX-License-Identifier: Apache-2.0
import type { ICellData } from '@univerjs/core'
import { INumfmtService } from '@univerjs/sheets'
import { formatAddress, parseAddress, parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { CellFormatPatch } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { normalizeStyleColor, resolveStyleColor } from '@gladoffice/xlsx-gateway/domain/style-color'
import { toNeutralStyle } from '../edit-journal'
import type { ChangePlan } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import type { WorkbookStyleEdit } from '../../shared/desktop-api'
import type { OpExecutorContext } from '../op-executor'
import { attachVisualUndoToLastStep, topUndoElement } from '../univer-sync'

import {
  assertSheetsJournalWritable,
  type SheetsJournalPermit,
} from './shared-agent-mutation-authority'

// Border commands can affect adjacent cells; rich fills need their complete model.
// Number formats use the native style pool, verified through INumfmtService below.
const fields: Record<string, { grid: string[]; journal: string[] }> = {
  bold: { grid: ['bl'], journal: ['bold'] },
  italic: { grid: ['it'], journal: ['italic'] },
  underline: { grid: ['ul', 'st'], journal: ['underline', 'underlineStyle', 'strikethrough'] },
  strikethrough: { grid: ['st'], journal: ['strikethrough'] },
  fontFamily: { grid: ['ff'], journal: ['fontFamily'] },
  fontSize: { grid: ['fs'], journal: ['fontSize'] },
  fontColor: { grid: ['cl'], journal: ['fontColor'] },
  fillColor: { grid: ['bg'], journal: ['fillColor'] },
  fill: { grid: ['bg'], journal: ['fillColor'] },
  numberFormat: { grid: ['n'], journal: ['numberFormat'] },
  horizontalAlign: { grid: ['ht'], journal: ['horizontalAlignment'] },
  verticalAlign: { grid: ['vt'], journal: ['verticalAlignment'] },
  wrapText: { grid: ['tb'], journal: ['wrapText'] },
  textRotation: { grid: ['tr'], journal: ['textRotation'] },
  indent: { grid: ['pd'], journal: ['indent'] },
}
export interface FormatTarget {
  sheetId: string
  address: string
  keys: string[]
  journalKeys: string[]
}
export interface FormatSnapshot {
  grid: Record<string, unknown>
  journal: Record<string, unknown>
}
export interface FormatInverse extends FormatTarget {
  before: FormatSnapshot
  after: FormatSnapshot
}
/** A bounded capture plan, or null when this plan needs native-tail undo. */
export function selectiveFormatTargets(plan: ChangePlan): FormatTarget[] | null {
  const targets = new Map<string, FormatTarget>()
  for (const change of plan.formatChanges) {
    const fill = change.format.fill
    if (
      fill !== undefined &&
      fill !== null &&
      (!('pattern' in fill) || fill.pattern !== 'solid' || fill.bg !== undefined)
    )
      return null
    const selected = Object.keys(change.format).map((key) => fields[key])
    if (selected.some((field) => !field)) return null
    const bounds = parseRange(change.range)
    if ((bounds.endRow - bounds.startRow + 1) * (bounds.endColumn - bounds.startColumn + 1) > 2000)
      return null
    for (let row = bounds.startRow; row <= bounds.endRow; row++) {
      for (let column = bounds.startColumn; column <= bounds.endColumn; column++) {
        const address = formatAddress(row, column)
        const key = JSON.stringify([change.sheetId, address])
        const prior = targets.get(key)
        targets.set(key, {
          sheetId: change.sheetId,
          address,
          keys: [
            ...new Set([...(prior?.keys ?? []), ...selected.flatMap((field) => field!.grid)]),
          ].sort(),
          journalKeys: [
            ...new Set([
              ...(prior?.journalKeys ?? []),
              ...selected.flatMap((field) => field!.journal),
            ]),
          ].sort(),
        })
        if (targets.size > 2000) return null
      }
    }
  }
  return [...targets.values()]
}
export function readFormatSnapshot(ctx: OpExecutorContext, target: FormatTarget): FormatSnapshot {
  const raw = ctx.workbook
    .getSheetBySheetId(target.sheetId)!
    .getRange(target.address)
    .getCellDatas()[0]?.[0]
  const style = raw ? ctx.workbook.getWorkbook().getStyles().getStyleByCell(raw) : null
  const { row, column } = parseAddress(target.address)
  const journal = ctx.state.editJournal.cells.get(target.sheetId)?.get(`${row}:${column}`)?.style
  const numberFormat = target.keys.includes('n')
    ? ctx.runtime.univer
        .__getInjector()
        .get(INumfmtService)
        .getValue(ctx.workbook.getId(), target.sheetId, row, column)
    : null
  return structuredClone({
    grid: Object.fromEntries(
      target.keys.map((key) => [
        key,
        // Capture source patterns, never derived render/cache state. In native
        // 0.25.1 the service reads n from this same live workbook style pool.
        key === 'n'
          ? numberFormat
            ? { pattern: numberFormat.pattern }
            : null
          : ((style as Record<string, unknown> | null)?.[key] ?? null),
      ]),
    ),
    journal: Object.fromEntries(
      target.journalKeys
        .filter((key) => journal && Object.hasOwn(journal, key))
        .map((key) => [key, (journal as Record<string, unknown>)[key]]),
    ),
  })
}
export function sameFormatValue(a: unknown, b: unknown): boolean {
  const canonical = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(canonical)
      : value && typeof value === 'object'
        ? Object.fromEntries(
            Object.entries(value)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([key, entry]) => [key, canonical(entry)]),
          )
        : value
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))
}
export function sameFormat(a: FormatSnapshot, b: FormatSnapshot): boolean {
  return sameFormatValue(a, b)
}
export function restoreFormatJournal(
  ctx: OpExecutorContext,
  target: FormatTarget,
  snapshot: FormatSnapshot,
  permit?: SheetsJournalPermit,
): void {
  assertSheetsJournalWritable(
    ctx.state.editJournal,
    { kind: 'style-fields', sheetId: target.sheetId, payload: { target, snapshot } },
    permit,
  )
  const { row, column } = parseAddress(target.address)
  const entries = ctx.state.editJournal.cells.get(target.sheetId)
  const entry = entries?.get(`${row}:${column}`)
  if (!entry) return
  const style: Record<string, unknown> = { ...entry.style }
  for (const key of target.journalKeys) delete style[key]
  Object.assign(style, structuredClone(snapshot.journal))
  const { style: _previous, ...rest } = entry
  if (Object.keys(style).length)
    entries!.set(`${row}:${column}`, { ...rest, style: style as WorkbookStyleEdit })
  else if (rest.hasValue || rest.styleReset) entries!.set(`${row}:${column}`, rest)
  else entries!.delete(`${row}:${column}`)
  if (!entries!.size) ctx.state.editJournal.cells.delete(target.sheetId)
}
/** Only owned style keys are written; value, formula and other styles remain live. */
export function writeFormatInverse(
  ctx: OpExecutorContext,
  target: FormatTarget,
  desired: FormatSnapshot,
  reserved?: { execute(): void; restore(write: (permit: SheetsJournalPermit) => void): void },
  collectHistory?: (step: { undo(): void; redo(): void }) => void,
): void {
  const before = readFormatSnapshot(ctx, target)
  const priorTop = topUndoElement(ctx.runtime)
  if (reserved) reserved.execute()
  else
    ctx.workbook
      .getSheetBySheetId(target.sheetId)!
      .getRange(target.address)
      .setValues([[{ s: desired.grid } as ICellData]])
  const actual = readFormatSnapshot(ctx, target)
  const delta = (toNeutralStyle(desired.grid) ?? {}) as Record<string, unknown>
  const expectedJournal = { ...before.journal }
  for (const key of target.journalKeys)
    if (Object.hasOwn(delta, key)) expectedJournal[key] = delta[key]
  if (
    !sameFormatValue(actual.grid, desired.grid) ||
    !sameFormatValue(actual.journal, expectedJournal)
  )
    throw new Error('An inverse format target changed during its native commit')
  if (reserved) reserved.restore((permit) => restoreFormatJournal(ctx, target, desired, permit))
  else restoreFormatJournal(ctx, target, desired)
  const step = {
    undo: () => {
      if (ctx.lazyWorkbookRef.current === ctx.state) restoreFormatJournal(ctx, target, before)
    },
    redo: () => {
      if (ctx.lazyWorkbookRef.current === ctx.state) restoreFormatJournal(ctx, target, desired)
    },
  }
  if (collectHistory) collectHistory(step)
  else attachVisualUndoToLastStep(ctx.runtime, step, priorTop)
}

/** Validate the actual acknowledged fields, never adopt a reentrant manual edit. */
export function formatCommitMatches(snapshot: FormatSnapshot, patch: CellFormatPatch): boolean {
  const actual = (toNeutralStyle(snapshot.grid) ?? {}) as Record<string, unknown>
  const color = (value: NonNullable<CellFormatPatch['fontColor']>) =>
    resolveStyleColor(normalizeStyleColor(value)).toUpperCase()
  const expected: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(patch)) {
    if (['bold', 'italic', 'underline', 'strikethrough', 'wrapText'].includes(key))
      expected[key] = !!value
    else if (key === 'fontColor' || key === 'fillColor')
      expected[key] =
        value === null ? null : color(value as NonNullable<CellFormatPatch['fontColor']>)
    else if (key === 'fill') {
      const fill = value as CellFormatPatch['fill']
      if (fill === null) expected.fillColor = null
      else if (fill && 'pattern' in fill && fill.pattern === 'solid' && fill.bg === undefined)
        expected.fillColor = color(fill.fg)
      else return false
    } else if (key === 'horizontalAlign') expected.horizontalAlignment = value
    else if (key === 'verticalAlign') expected.verticalAlignment = value
    else if (key === 'textRotation')
      expected.textRotation =
        value === 'vertical'
          ? 255
          : value === null
            ? 0
            : (value as number) < 0
              ? 90 - (value as number)
              : value
    else if (key === 'indent') expected.indent = value ?? 0
    else if (key === 'numberFormat') {
      expected.numberFormat = value ?? 'General'
      // SetNumfmt's native sequence contains observer errors and its facade
      // ignores the false acknowledgement. Both model and journal must agree.
      if (snapshot.journal.numberFormat !== expected.numberFormat) return false
    } else expected[key] = value
  }
  if (patch.underline !== undefined && patch.strikethrough === undefined)
    expected.strikethrough = false
  return Object.entries(expected).every(([key, value]) => {
    const fallback =
      typeof value === 'boolean' ? false : key === 'indent' || key === 'textRotation' ? 0 : null
    return (actual[key] ?? fallback) === value
  })
}
export function captureFormatCommit(
  current: FormatSnapshot,
  prior: FormatSnapshot,
  patch: CellFormatPatch,
): FormatSnapshot {
  const result = structuredClone(prior)
  for (const key of Object.keys(patch)) {
    const field = fields[key]
    if (!field) continue
    for (const gridKey of field.grid) result.grid[gridKey] = current.grid[gridKey]
    for (const journalKey of field.journal) {
      delete result.journal[journalKey]
      if (Object.hasOwn(current.journal, journalKey))
        result.journal[journalKey] = current.journal[journalKey]
    }
  }
  return result
}
