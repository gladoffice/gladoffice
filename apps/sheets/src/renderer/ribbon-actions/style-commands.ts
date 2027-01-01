// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** The ribbon dispatcher, last part: style commands on the active range, and the command parser (ribbon-actions.ts). */
import {
  type IStyleData,
  BorderStyleTypes,
  BooleanNumber,
  WrapStrategy,
  ICommandService,
} from '@univerjs/core'
import { columnLabel, formatAddress } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { WorkbookOperation } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { beginUndoBatch } from '../undo-batch'
import { offerFullLoad } from '../after-full-load'
import {
  inferFlashFillTemplate,
  applyFlashFillTemplate,
} from '@gladoffice/xlsx-gateway/domain/flash-fill'
import type { WorkbookStyleEdit } from '../../shared/desktop-api'
import { tableAt } from '../table-references'
import { listAround, startsWithHeader } from '../table-actions'
import { removeDuplicateRows } from '../remove-duplicates'
import { heldNotice } from '../univer-sync/recalc'
import {
  isSheetRemoved,
  recordStructuralOp,
  journalSize,
  removeStructuralOp,
  NO_FILL_STYLE,
  recordSparklineAdd,
  removeSparklineAdd,
} from '../edit-journal'
import { t } from '../i18n/locale'
import { INDENT_STEP_PX, normalizeHexColor } from '../selection-format'
import { VT_DISTRIBUTED, HT_DISTRIBUTED_LAST, HT_DISTRIBUTED } from '../distributed-align'
import { stepFontSize } from '../font-size-ladder'
import {
  attachVisualUndoToLastStep,
  topUndoElement,
  normalizeLinkTarget,
  absRangeRef,
  queueSparklineInstall,
  pushVisualUndo,
  setRangeStyleKey,
} from '../univer-sync'
import {
  type ActiveWorkbook,
  isWholeInGrid,
  type UniverRuntime,
  BORDER_COMMAND_TYPES,
  BORDER_LINE_STYLE_TYPES,
} from '../univer-state'
import { autosumRange } from '../autosum-range'
import type { RibbonCommandContext } from '../ribbon-actions'
import { mergeRange } from '../workbook-ops'
import { holdsCellPictures } from '../visuals-loader'

/// Resolves interned style references and merges row/col/sheet styles —
/// raw getCellData().s can be a style-id string with no fields on it.
function selectionStyle(
  range: NonNullable<ReturnType<ActiveWorkbook['getActiveRange']>>,
): IStyleData {
  return range.getCellStyleData() ?? {}
}

/// Commands whose wire format is `name:argument:extra` (three segments).
/// Every other command treats the whole remainder after the first colon as
/// the argument, because arguments like number-format patterns
/// ("h:mm:ss AM/PM") legitimately contain colons.
const EXTRA_SEGMENT_COMMANDS = new Set(['cellprot', 'sort-custom', 'border'])

/** Splits a `name:argument[:extra]` ribbon style command (see above). */
export function parseStyleCommand(command: string): {
  name: string
  argument: string
  extra: string
} {
  const nameEnd = command.indexOf(':')
  if (nameEnd === -1) return { name: command, argument: '', extra: '' }
  const name = command.slice(0, nameEnd)
  const rest = command.slice(nameEnd + 1)
  if (!EXTRA_SEGMENT_COMMANDS.has(name)) return { name, argument: rest, extra: '' }
  const argumentEnd = rest.indexOf(':')
  if (argumentEnd === -1) return { name, argument: rest, extra: '' }
  return { name, argument: rest.slice(0, argumentEnd), extra: rest.slice(argumentEnd + 1) }
}

/** The dispatcher's last part: style commands on the active range (handleRibbonCommand). */
export function handleStyleCommand(
  ctx: RibbonCommandContext,
  command: string,
  runtime: UniverRuntime,
  worksheet: ReturnType<ActiveWorkbook['getActiveSheet']> | undefined,
): void {
  const range = runtime.univerAPI.getActiveWorkbook()?.getActiveRange()
  if (!range) {
    ctx.setMessage(t('appSelectRangeFirst'))
    return
  }
  const { name, argument, extra } = parseStyleCommand(command)
  // Excel persists select-all / full-column formatting as the columns'
  // DEFAULT format: new cells inherit it at any row, forever. Univer only
  // materializes styles onto cells within the current grid bounds, so
  // without this a reopened workbook types in the theme font again (r124),
  // and a column whose <col style=> carried a fill shows it again below the
  // grid after No Fill.
  const recordFullHeightColumnStyle = (delta: WorkbookStyleEdit, undoTopBefore: unknown): void => {
    const state = ctx.lazyWorkbookRef.current
    const sheet = runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()
    const sheetId = sheet?.getSheetId()
    if (!state || !sheet || !sheetId || isSheetRemoved(state.editJournal, sheetId)) return
    if (range.getRow() !== 0 || range.getHeight() < sheet.getMaxRows()) return
    const op = {
      kind: 'set-col-style' as const,
      start: range.getColumn(),
      end: range.getColumn() + range.getWidth() - 1,
      style: delta,
    }
    recordStructuralOp(state.editJournal, sheetId, op)
    ctx.setPendingEdits(journalSize(state.editJournal), `${sheetId} format of whole columns`)
    // ⌘Z must also retract the column default, or a save after undo would
    // still write <col style> and new cells would inherit the undone format.
    // Attached to the font command's own undo entry: one press reverts the
    // whole action
    attachVisualUndoToLastStep(
      runtime,
      {
        undo: () => removeStructuralOp(state.editJournal, sheetId, op),
        redo: () => recordStructuralOp(state.editJournal, sheetId, op),
      },
      undoTopBefore,
    )
  }
  try {
    const style = selectionStyle(range)
    switch (name) {
      case 'bold':
        // An explicit :on/:off argument sets absolutely (Format Cells
        // dialog); no argument keeps ribbon toggle behavior.
        range.setFontWeight(
          argument
            ? argument === 'on'
              ? 'bold'
              : null
            : style.bl === BooleanNumber.TRUE
              ? null
              : 'bold',
        )
        break
      case 'italic':
        range.setFontStyle(
          argument
            ? argument === 'on'
              ? 'italic'
              : null
            : style.it === BooleanNumber.TRUE
              ? null
              : 'italic',
        )
        break
      case 'underline': {
        if (argument === 'double') {
          // Toggle: Excel's double-underline button removes an existing
          // double underline. setValue merges the style patch range-wide.
          const current = style.ul as { s?: number; t?: number } | undefined
          const isDouble = current?.s === BooleanNumber.TRUE && current.t === 10
          setRangeStyleKey(range, 'ul', isDouble ? null : { s: BooleanNumber.TRUE, t: 10 })
          break
        }
        // one key, one undo step: the facade's setFontLine(null) clears strikethrough too
        setRangeStyleKey(
          range,
          'ul',
          (argument ? argument === 'on' : style.ul?.s !== BooleanNumber.TRUE)
            ? { s: BooleanNumber.TRUE }
            : null,
        )
        break
      }
      case 'strike':
        // one key, one undo step: the facade's setFontLine(null) clears the underline too
        setRangeStyleKey(
          range,
          'st',
          (argument ? argument === 'on' : style.st?.s !== BooleanNumber.TRUE)
            ? { s: BooleanNumber.TRUE }
            : null,
        )
        break
      case 'align':
        // justify/distributed set the raw style key (same mutation shape,
        // journals identically). The facade helper only accepts
        // 'left' | 'center' | 'normal' — and 'normal' (confusingly) maps to
        // RIGHT — so translate 'right' before calling it; anything else
        // would hit its throwing default branch.
        if (argument === 'justify' || argument === 'distributed') {
          setRangeStyleKey(range, 'ht', argument === 'justify' ? 4 : 6)
        } else {
          range.setHorizontalAlignment(
            argument === 'right' ? 'normal' : (argument as 'left' | 'center'),
          )
        }
        break
      case 'valign':
        // the facade knows only top/middle/bottom; distributed is GladOffice's vt
        if (argument === 'distributed') {
          setRangeStyleKey(range, 'vt', VT_DISTRIBUTED)
        } else range.setVerticalAlignment(argument as 'top' | 'middle' | 'bottom')
        break
      case 'justify-distributed':
        // Excel's "Justify distributed" is justifyLastLine on distributed text
        setRangeStyleKey(range, 'ht', argument === 'on' ? HT_DISTRIBUTED_LAST : HT_DISTRIBUTED)
        break
      case 'wrap':
        // An explicit :on/:off sets absolutely (Format Cells dialog).
        range.setWrap(argument ? argument === 'on' : style.tb !== WrapStrategy.WRAP)
        break
      case 'indent': {
        // Renders as left padding (pd) and journals through the normal
        // set-range-values channel, so it is visible and undoable.
        const steps = Number(argument)
        if (!Number.isInteger(steps) || steps < 0 || steps > 250) return
        setRangeStyleKey(range, 'pd', steps === 0 ? null : { l: steps * INDENT_STEP_PX })
        break
      }
      case 'cellprot': {
        // No Univer model for cell protection: the op journals it, with an undo step.
        const state = ctx.lazyWorkbookRef.current
        if (!state) {
          ctx.setMessage(t('appSettingNeedsFile'))
          return
        }
        const sheetId = worksheet?.getSheetId()
        if (!sheetId || isSheetRemoved(state.editJournal, sheetId)) return
        if (range.getHeight() * range.getWidth() > 10_000) {
          ctx.setMessage(t('appTooManyCellsForSetting'))
          return
        }
        const format = {
          ...(argument && { locked: argument === 'locked-on' }),
          ...(extra && { hidden: extra === 'hidden-on' }),
        }
        if (Object.keys(format).length === 0) return
        void ctx.runOps(
          [{ op: 'format_range', sheetId, range: range.getA1Notation(), format }],
          t('appProtectionFlagsRecorded'),
        )
        return
      }
      case 'merge': {
        const sheet = runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()
        // Merge Across stays on Univer's command: there is no merge_across op
        // yet, and one merge_cells per row would fan a whole-column selection
        // out into a million ops.
        if (ctx.lazyWorkbookRef.current && sheet && argument !== 'across') {
          const sheetId = sheet.getSheetId()
          const top = range.getRow()
          const left = range.getColumn()
          const bottom = top + range.getHeight() - 1
          const right = left + range.getWidth() - 1
          const a1 = `${columnLabel(left)}${top + 1}:${columnLabel(right)}${bottom + 1}`
          const ops: WorkbookOperation[] =
            argument === 'unmerge'
              ? [{ op: 'unmerge_cells', sheetId, range: a1 }]
              : [{ op: 'merge_cells', sheetId, range: a1 }]
          if (argument === 'center') {
            // The merged cell renders its anchor's format; formatting only the
            // anchor also keeps whole-column merges under the range-op cap.
            ops.push({
              op: 'format_range',
              sheetId,
              range: `${columnLabel(left)}${top + 1}`,
              format: { horizontalAlign: 'center' },
            })
          }
          // return, not break: the post-switch notice must not land before
          // the async apply (or over a gate refusal)
          void ctx.runOps(ops, t('appAppliedToSelection'))
          return
        }
        const undoBatch = beginUndoBatch(runtime, { userAction: true })
        try {
          if (argument === 'unmerge') {
            range.breakApart()
          } else {
            mergeRange(range, argument === 'across')
            if (argument === 'center') range.setHorizontalAlignment('center')
          }
        } finally {
          undoBatch.settle()
        }
        break
      }
      case 'format':
        range.setNumberFormat(argument)
        break
      case 'font-family': {
        const undoTopBefore = topUndoElement(runtime)
        range.setFontFamily(argument)
        if (argument.length > 0 && argument.length <= 128) {
          recordFullHeightColumnStyle({ fontFamily: argument }, undoTopBefore)
        }
        break
      }
      case 'font-size':
      case 'font-size-step': {
        const sizePt =
          name === 'font-size-step'
            ? stepFontSize(range.getFontSize() ?? 11, argument === '-1' ? -1 : 1)
            : Number(argument)
        const undoTopBefore = topUndoElement(runtime)
        const undoBatch = beginUndoBatch(runtime, { userAction: true })
        try {
          range.setFontSize(sizePt)
          if (Number.isFinite(sizePt) && sizePt > 0 && sizePt <= 409) {
            recordFullHeightColumnStyle({ fontSize: sizePt }, undoTopBefore)
          }
        } finally {
          undoBatch.settle()
        }
        break
      }
      case 'fill': {
        const undoTopBefore = topUndoElement(runtime)
        if (argument === 'none') {
          // setBackground(null) reaches the mutation as bg: { rgb: null },
          // which removeNull strips to a MISSING bg — and a <col style=> fill
          // composes straight back through the cell the user just cleared.
          // Pin the clear with the empty-rgb sentinel instead. SetStyleCommand
          // (not range.setValue) so filtered-out rows stay untouched, exactly
          // like the facade helper.
          const workbook = runtime.univerAPI.getActiveWorkbook()
          if (!workbook || !worksheet) return
          runtime.univerAPI.syncExecuteCommand('sheet.command.set-style', {
            unitId: workbook.getId(),
            subUnitId: worksheet.getSheetId(),
            range: range.getRange(),
            style: { type: 'bg', value: { ...NO_FILL_STYLE } },
          })
          recordFullHeightColumnStyle({ fillColor: null }, undoTopBefore)
        } else {
          range.setBackground(argument)
          const fillColor = normalizeHexColor(argument)
          if (fillColor) recordFullHeightColumnStyle({ fillColor }, undoTopBefore)
        }
        break
      }
      case 'font-color': {
        // 'auto' clears the explicit color back to the default (Excel's
        // Automatic); null is the documented reset, same as setBackground
        const undoBatch = beginUndoBatch(runtime, { userAction: true })
        try {
          range.setFontColor((argument === 'auto' ? null : argument) as unknown as string)
        } finally {
          undoBatch.settle()
        }
        break
      }
      case 'sort': {
        if (!worksheet) return
        const state = ctx.lazyWorkbookRef.current
        const sheetId = worksheet.getSheetId()
        const oneCell = range.getHeight() === 1 && range.getWidth() === 1
        const table = state && tableAt(state, sheetId, range.getRow(), range.getColumn())
        const rows = oneCell ? listAround(worksheet, table, range) : range.getRange()
        if (!rows || rows.endRow <= rows.startRow) {
          ctx.setMessage(t('appSortSelectRows'))
          return
        }
        // Set the outcome message first: if the streaming gate cancels the
        // sort command, its explanation lands afterwards and wins.
        ctx.setMessage(argument === 'asc' ? t('appSortedAsc') : t('appSortedDesc'))
        void runtime.univerAPI.executeCommand('sheet.command.sort-range', {
          unitId: runtime.univerAPI.getActiveWorkbook()?.getId(),
          subUnitId: sheetId,
          range: rows,
          orderRules: [{ type: argument === 'asc' ? 'asc' : 'desc', colIndex: range.getColumn() }],
          hasTitle: table?.area
            ? rows.startRow < table.area.startRow + table.headers
            : startsWithHeader(worksheet, rows),
        })
        return
      }
      case 'autofn': {
        if (!worksheet) return
        // one cell (Alt+=): the numbers above it, or else to its left, as in Excel
        if (range.getHeight() === 1 && range.getWidth() === 1) {
          const row = range.getRow()
          const column = range.getColumn()
          const source = autosumRange(
            row,
            column,
            (r, c) => typeof worksheet.getRange(r, c).getRawValue() === 'number',
          )
          if (!source) {
            ctx.setMessage(t('appAutofnSelectCells', { fn: argument }))
            return
          }
          const from = formatAddress(source.startRow, source.startColumn)
          const to = formatAddress(source.endRow, source.endColumn)
          range.setFormula(`=${argument}(${from}:${to})`)
          ctx.setMessage(t('appAutofnInserted', { fn: argument }))
          return
        }
        if (range.getHeight() < 2) {
          ctx.setMessage(t('appAutofnSelectCells', { fn: argument }))
          return
        }
        const startRow = range.getRow()
        const startColumn = range.getColumn()
        const lastRow = startRow + range.getHeight() - 1
        // Same protection as manual edits: never write into a row whose
        // original content has not streamed in yet (see BeforeSheetEditStart).
        const state = ctx.lazyWorkbookRef.current
        if (state && !state.flags.preloadComplete) {
          const sheetId = worksheet.getSheetId()
          const sheet = state.file.sheets.find((candidate) => candidate.id === sheetId)
          const loaded = state.loadedRanges.get(sheetId)
          const targetInData = sheet !== undefined && lastRow + 1 < sheet.rowCount
          const targetLoaded =
            loaded !== undefined && lastRow + 1 >= loaded.startRow && lastRow + 1 <= loaded.endRow
          if (targetInData && !targetLoaded) {
            ctx.setMessage(t('appRowBelowStreaming'))
            return
          }
        }
        for (let column = startColumn; column < startColumn + range.getWidth(); column += 1) {
          const letter = columnLabel(column)
          worksheet
            .getRange(lastRow + 1, column)
            .setFormula(`=${argument}(${letter}${startRow + 1}:${letter}${lastRow + 1})`)
        }
        ctx.setMessage(t('appAutofnInserted', { fn: argument }))
        return
      }
      case 'merge-workbooks': {
        const runtime = ctx.univerRef.current
        if (!runtime) return
        const { lazyWorkbookRef, setMessage } = ctx
        import('../merge-workbooks').then(
          (merge) => merge.mergeWorkbooksIntoCurrent({ runtime, lazyWorkbookRef, setMessage }),
          () => setMessage(t('appMergeWorkbooksFailed')),
        )
        return
      }
      case 'insert-now': {
        // Excel's Ctrl+; / Ctrl+Shift+;: static current date / time into the
        // ACTIVE cell (not the selection origin) as a real serial with a
        // date/time format (silent, like Excel — typing-equivalent write, so
        // the streaming guards apply).
        if (!worksheet) return
        const now = new Date()
        const localAsUtc = Date.UTC(
          now.getFullYear(),
          now.getMonth(),
          now.getDate(),
          now.getHours(),
          now.getMinutes(),
          now.getSeconds(),
        )
        const serial = (localAsUtc - Date.UTC(1899, 11, 30)) / 86400000
        const primary = ctx.univerRef.current?.univerAPI
          .getActiveWorkbook()
          ?.getActiveSheet()
          ?.getSelection()
          ?.getCurrentCell()
        const cell = worksheet.getRange(
          primary?.actualRow ?? range.getRow(),
          primary?.actualColumn ?? range.getColumn(),
        )
        // the value and its format are one undo step, as one keystroke in Excel
        const undoBatch = beginUndoBatch(runtime, { userAction: true })
        try {
          if (argument === 'time') {
            cell.setValue(serial - Math.floor(serial))
            cell.setNumberFormat('h:mm')
          } else {
            // 1904-system workbooks store serials 1462 days lower
            const dayShift = ctx.lazyWorkbookRef.current?.file.date1904 === true ? 1462 : 0
            cell.setValue(Math.floor(serial) - dayShift)
            cell.setNumberFormat('yyyy/m/d')
          }
        } finally {
          undoBatch.settle()
        }
        return
      }
      case 'sort-custom': {
        // `argument` = header flag, `extra` = "12a,3d" (colIndex + order).
        if (!worksheet) return
        if (range.getHeight() < 2) {
          ctx.setMessage(t('appSortSelectRows'))
          return
        }
        const orderRules = extra.split(',').flatMap((token) => {
          const parsed = /^([0-9]+)([ad])$/.exec(token)
          if (!parsed?.[1]) return []
          return [{ type: parsed[2] === 'd' ? 'desc' : 'asc', colIndex: Number(parsed[1]) }]
        })
        if (orderRules.length === 0) return
        ctx.setMessage(t('appSortedCustom'))
        void runtime.univerAPI.executeCommand('sheet.command.sort-range', {
          unitId: runtime.univerAPI.getActiveWorkbook()?.getId(),
          subUnitId: worksheet.getSheetId(),
          range: {
            startRow: range.getRow(),
            endRow: range.getRow() + range.getHeight() - 1,
            startColumn: range.getColumn(),
            endColumn: range.getColumn() + range.getWidth() - 1,
          },
          orderRules,
          hasTitle: argument === '1',
        })
        return
      }
      case 'remove-duplicates-open':
      case 'remove-duplicates': {
        if (!worksheet) return
        const state = ctx.lazyWorkbookRef.current
        const sheetId = worksheet.getSheetId()
        // Same data-dependency gate as sorting: partially streamed rows
        // would dedupe against data the user never saw.
        if (state && !isWholeInGrid(state, sheetId)) {
          offerFullLoad(state, ctx.openDialog, ctx.setMessage)
          return
        }
        if (name === 'remove-duplicates-open') {
          let hasHeader = true
          if (range.getHeight() === 1 && range.getWidth() === 1) {
            const table = state && tableAt(state, sheetId, range.getRow(), range.getColumn())
            const list = listAround(worksheet, table, range)
            if (!list || list.endRow <= list.startRow) {
              ctx.setMessage(t('appDedupeSelectRows'))
              return
            }
            const { startRow, startColumn, endRow, endColumn } = list
            worksheet.setActiveRange(
              worksheet.getRange(
                startRow,
                startColumn,
                endRow - startRow + 1,
                endColumn - startColumn + 1,
              ),
            )
            hasHeader = !table
          }
          ctx.openDialog({ kind: 'remove-duplicates', hasHeader })
          return
        }
        if (range.getHeight() < 2) {
          ctx.setMessage(t('appDedupeSelectRows'))
          return
        }
        const bounds = {
          startRow: range.getRow(),
          endRow: range.getRow() + range.getHeight() - 1,
          startColumn: range.getColumn(),
          endColumn: range.getColumn() + range.getWidth() - 1,
        }
        if (state && holdsCellPictures(state, sheetId, bounds)) {
          ctx.setMessage(t('appCellPicturesNoMove'))
          return
        }
        const held = state && heldNotice(runtime, state, { sheetId, range: bounds })
        // One undo step for the rows it rewrites.
        const undoBatch = beginUndoBatch(runtime, { userAction: true })
        let removed: number
        try {
          removed = removeDuplicateRows(worksheet, bounds, argument === '1')
        } finally {
          undoBatch.settle()
        }
        const done =
          removed === 0 ? t('appNoDuplicates') : t('appDuplicatesRemoved', { count: removed })
        ctx.setMessage([done, held].filter(Boolean).join(' '))
        return
      }
      case 'link-set':
      case 'link-remove': {
        const state = ctx.lazyWorkbookRef.current
        if (!state || !worksheet) {
          ctx.setMessage(t('appLinksNeedFile'))
          return
        }
        const sheetId = worksheet.getSheetId()
        const address = formatAddress(range.getRow(), range.getColumn())
        let target: string | null = null
        if (name === 'link-set') {
          target = normalizeLinkTarget(decodeURIComponent(argument))
          if (target === null) {
            ctx.setMessage(t('appLinkInvalid'))
            return
          }
        }
        void ctx
          .runOps(
            [{ op: 'set_hyperlink', sheetId, address, target }],
            target === null ? t('appLinkRemoved') : t('appLinkSaved'),
          )
          .then(() => ctx.refreshSelectionFormatRef.current())
        return
      }
      case 'rotate': {
        // Wire values map to Univer's set-text-rotation: a number of
        // degrees (counterclockwise positive) or 'v' for stacked text.
        const value = argument === 'vertical' ? 'v' : Number(argument)
        if (value !== 'v' && !Number.isFinite(value)) return
        void runtime.univerAPI.executeCommand('sheet.command.set-text-rotation', { value })
        break
      }
      case 'flash-fill': {
        if (!worksheet) return
        const targetColumn = range.getColumn()
        if (targetColumn === 0) {
          ctx.setMessage(t('appFlashFillNeedsLeft'))
          return
        }
        const startRow = range.getRow()
        let endRow = startRow + range.getHeight() - 1
        if (range.getHeight() === 1) {
          // Single-cell selection: follow the column to the left downward.
          const probeRows = Math.min(1000, worksheet.getMaxRows() - startRow)
          const probe = worksheet
            .getRange(startRow, targetColumn - 1, probeRows, 1)
            .getValues() as (string | number | boolean | null | undefined)[][]
          let last = startRow
          for (const [offset, rowValues] of probe.entries()) {
            const value = rowValues[0]
            if (value === null || value === undefined || String(value) === '') break
            last = startRow + offset
          }
          endRow = last
        }
        const rowCount = endRow - startRow + 1
        if (rowCount < 2) {
          ctx.setMessage(t('appFlashFillNeedsRows'))
          return
        }
        const firstSource = Math.max(0, targetColumn - 6)
        const grid = worksheet
          .getRange(startRow, firstSource, rowCount, targetColumn - firstSource + 1)
          .getValues() as (string | number | boolean | null | undefined)[][]
        const sourceOf = (
          row: readonly (string | number | boolean | null | undefined)[],
        ): string[] => row.slice(0, -1).map((value) => String(value ?? ''))
        const examples: { source: string[]; output: string }[] = []
        for (const row of grid) {
          const target = row[row.length - 1]
          if (target !== null && target !== undefined && String(target) !== '') {
            examples.push({ source: sourceOf(row), output: String(target) })
            if (examples.length >= 3) break
          }
        }
        if (examples.length === 0) {
          ctx.setMessage(t('appFlashFillNeedsExamples'))
          return
        }
        const template = inferFlashFillTemplate(examples)
        if (!template) {
          ctx.setMessage(t('appFlashFillNoPattern'))
          return
        }
        let filled = 0
        const matrix: (string | number | boolean)[][] = grid.map((row) => {
          const current = row[row.length - 1]
          if (current !== null && current !== undefined && String(current) !== '') {
            return [current]
          }
          const source = sourceOf(row)
          if (source.every((value) => value.trim() === '')) return ['']
          filled += 1
          return [applyFlashFillTemplate(template, source)]
        })
        if (filled === 0) {
          ctx.setMessage(t('appFlashFillNothingToFill'))
          return
        }
        worksheet.getRange(startRow, targetColumn, rowCount, 1).setValues(matrix)
        ctx.setMessage(t('appFlashFillDone', { count: filled }))
        return
      }
      case 'sparkline': {
        if (!worksheet) return
        const state = ctx.lazyWorkbookRef.current
        if (!state) {
          ctx.setMessage(t('appSparklineNeedsFile'))
          return
        }
        const type =
          argument === 'column'
            ? ('column' as const)
            : argument === 'stacked'
              ? ('stacked' as const)
              : ('line' as const)
        if (range.getWidth() < 2) {
          ctx.setMessage(t('appSparklineNeedsCols'))
          return
        }
        const sheetId = worksheet.getSheetId()
        const sheetName = worksheet.getSheetName()
        const startRow = range.getRow()
        const startColumn = range.getColumn()
        const endColumn = startColumn + range.getWidth() - 1
        const targetColumn = endColumn + 1
        if (targetColumn >= worksheet.getMaxColumns()) {
          ctx.setMessage(t('appSparklineNoSpace'))
          return
        }
        const rows = Math.min(range.getHeight(), 200)
        const cells = Array.from({ length: rows }, (_, offset) => ({
          cell: `${columnLabel(targetColumn)}${startRow + offset + 1}`,
          sourceRef: absRangeRef(
            sheetName,
            `${columnLabel(startColumn)}${startRow + offset + 1}` +
              `:${columnLabel(endColumn)}${startRow + offset + 1}`,
          ),
        }))
        const entry = {
          id: `sparkline-${Date.now().toString(36)}-${state.editJournal.sparklineAdds.length + 1}`,
          sheetId,
          type,
          cells,
        }
        recordSparklineAdd(state.editJournal, entry)
        const refreshSparklinesHere = (): void => {
          ctx.setPendingEdits(journalSize(state.editJournal), `${sheetId} sparklines`)
          queueSparklineInstall(
            runtime,
            ctx.lazyWorkbookRef,
            ctx.sparklineDisposablesRef,
            ctx.sparklineTimerRef,
          )
        }
        pushVisualUndo(runtime, {
          undo: () => {
            removeSparklineAdd(state.editJournal, entry.id)
            refreshSparklinesHere()
          },
          redo: () => {
            recordSparklineAdd(state.editJournal, entry)
            refreshSparklinesHere()
          },
        })
        refreshSparklinesHere()
        ctx.setMessage(t('appSparklinesInserted', { count: cells.length }))
        return
      }
      case 'text-to-columns': {
        if (!worksheet) return
        if (range.getWidth() > 1) {
          ctx.setMessage(t('appTextToColsSelectOne'))
          return
        }
        const delimiter = Number(argument)
        if (!Number.isInteger(delimiter) || delimiter <= 0) return
        ctx.setMessage(t('appSplitIntoColumns'))
        // our corrected copy of Univer's command (text-to-columns.ts)
        const params = {
          unitId: range.getUnitId(),
          subUnitId: range.getSheetId(),
          range: range.getRange(),
          delimiter,
          date1904: ctx.lazyWorkbookRef.current?.file.date1904 === true,
        }
        import('../text-to-columns').then(
          ({ ensureTextToColumns, SPLIT_TEXT_TO_COLUMNS_ID }) => {
            ensureTextToColumns(runtime.univer.__getInjector().get(ICommandService))
            void runtime.univerAPI.executeCommand(SPLIT_TEXT_TO_COLUMNS_ID, params)
          },
          (error) => ctx.setMessage(error instanceof Error ? error.message : String(error)),
        )
        return
      }
      case 'border': {
        const type = BORDER_COMMAND_TYPES[argument]
        if (!type) return
        // `extra` is "<#color>[:<line-style>]" — the ribbon sends only the
        // color, the Format Cells dialog appends an ST_BorderStyle name
        const [colorPart = '', stylePart = ''] = extra.split(':')
        const borderStyle =
          BORDER_LINE_STYLE_TYPES[stylePart] ??
          (argument === 'thick-outer' ? BorderStyleTypes.MEDIUM : BorderStyleTypes.THIN)
        const undoBatch = beginUndoBatch(runtime, { userAction: true })
        try {
          range.setBorder(
            type,
            borderStyle,
            /^#[0-9a-fA-F]{6}$/.test(colorPart) ? colorPart : '#000000',
          )
        } finally {
          undoBatch.settle()
        }
        break
      }
      default:
        return
    }
    ctx.setMessage(t('appAppliedToSelection'))
  } catch (error: unknown) {
    ctx.setMessage(error instanceof Error ? error.message : t('appCommandFailed'))
  }
}
