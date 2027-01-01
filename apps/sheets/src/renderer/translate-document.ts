// SPDX-License-Identifier: Apache-2.0
// Review › Translate › Translate document… (docs/spec/translate-document.md, Workbooks): the
// workbook as it is now, translated into a copy, or in place as one undo step.
import { CellValueType, type ICellData } from '@univerjs/core'
import { askProvider } from '@gladoffice/ai-web/ask-provider'
import {
  DocumentChangedError,
  type TranslateHost,
  type TranslateResult,
} from '@gladoffice/ai-web/translate-document'
import type { Lang } from '@gladoffice/i18n'
import {
  providerTranslator,
  translateTexts,
  type TranslatableText,
} from '@gladoffice/i18n/translate-texts'
import { aiGenerationNow, copiesPrompt } from '@gladoffice/platform/ai-mode'
import type { WorkbookTextEdits } from '@gladoffice/sheets-core/workbook-texts'
import type { CapturedTexts } from '../web/workbook-texts'
import { SET_RANGE_VALUES_COMMAND } from './app-constants'
import { journalSize, recordPageSetup } from './edit-journal'
import { linkHost } from './link-host'
import type { OpExecutorContext } from './op-executor'
import { setNote } from './set-note'
import { inOneStep } from './undo-batch'
import type { LazyWorkbookState } from './univer-state'
import { workbookStructureLocked } from './univer-sync'
import { fontTextStyleOf, toRichTextDocument } from './univer-sync/cell-text'

export interface TranslateContext extends OpExecutorContext {
  commitActiveEditor(): Promise<boolean>
  fullLoad(): Promise<void>
  /** hands the assistant a request */
  askAi(instruction: string): void
}
type Ask = (request: { system: string; text: string }, signal?: AbortSignal) => Promise<string>

/** Whether protection keeps the texts of the workbook from being replaced. */
export function textsLocked(state: LazyWorkbookState): boolean {
  const { sheetProtection, sheets } = state.editJournal
  return (
    workbookStructureLocked(state) ||
    [...new Set([...state.sheetProtections.keys(), ...sheetProtection.keys()])].some(
      (id) =>
        !sheets.removed.has(id) &&
        (sheetProtection.get(id) ?? state.sheetProtections.get(id)?.protected ?? false) !== false,
    )
  )
}

/** The texts at the top of the active sheet, for the language of the workbook. */
function firstWords({ workbook }: TranslateContext): string {
  const sheet = workbook.getActiveSheet()
  return sheet
    .getRange(0, 0, Math.min(60, sheet.getMaxRows()), Math.min(20, sheet.getMaxColumns()))
    .getValues()
    .flat()
    .filter((value) => typeof value === 'string')
    .join(' ')
    .slice(0, 5000)
}

/** What the dialog needs of the open workbook. */
export const translateHost = (
  ctx: TranslateContext,
  capture: () => Promise<CapturedTexts>,
  lang: () => Lang,
): TranslateHost => ({
  pages: 'page',
  replaceOff: textsLocked(ctx.state) ? 'locked' : undefined,
  handOver: copiesPrompt() ? ctx.askAi : undefined,
  sample: () => firstWords(ctx),
  run: (choice, progress) => translateOpenWorkbook(ctx, capture, lang(), choice, progress),
})

export async function translateOpenWorkbook(
  ctx: TranslateContext,
  capture: () => Promise<CapturedTexts>,
  lang: Lang,
  choice: Parameters<TranslateHost['run']>[0],
  { signal, onProgress }: Parameters<TranslateHost['run']>[1],
  at = aiGenerationNow(),
  ask: Ask = (request, signal) => askProvider(request, { lang, at, signal }),
): Promise<TranslateResult> {
  if (!(await ctx.commitActiveEditor())) throw new DocumentChangedError()
  // an Undo puts back what the grid held, so it must hold every cell
  if (choice.replace) {
    await ctx.fullLoad()
    if (!ctx.state.flags.preloadComplete) throw new Error('The workbook is not loaded in full.')
  }
  // a sheet's protection is known once it has loaded
  if (choice.replace && textsLocked(ctx.state)) throw new Error('The workbook is protected.')
  const captured = await capture()
  const { texts, kept } = captured
  const done = await translateTexts(texts, {
    lang: choice.lang,
    terms: choice.terms,
    signal,
    onProgress,
    translate: choice.translate ?? providerTranslator(ask),
  })
  const result = (left: readonly TranslatableText[] = []): TranslateResult => ({
    count: Object.keys(done.texts).length - left.length,
    failed: [...done.failed, ...left],
    kept,
  })
  if (!Object.keys(done.texts).length) return result()
  if (!choice.replace) {
    const { bytes, tooLong } = await captured.copy(done.texts, choice.lang)
    signal.throwIfAborted()
    const { name, mimeType } = captured
    return {
      ...result(tooLong),
      open: () =>
        linkHost.openNew?.({
          id: crypto.randomUUID(),
          name: name.replace(/(\.[^.]+)$/, `-${choice.lang}$1`),
          bytes,
          mimeType,
          lastModified: Date.now(),
        }),
    }
  }
  const { edits, tooLong } = await captured.edits(done.texts, choice.lang)
  signal.throwIfAborted()
  if (!captured.unchanged() || ctx.lazyWorkbookRef.current !== ctx.state)
    throw new DocumentChangedError()
  return result([...tooLong, ...writeTextEdits(ctx, edits)])
}

/**
 * Writes a translation into the open workbook as one undo step, and returns the texts that stay:
 * a chart made since the file was opened has no part of its own to name it by.
 */
export function writeTextEdits(
  ctx: OpExecutorContext,
  edits: WorkbookTextEdits,
): TranslatableText[] {
  const { runtime, workbook, state } = ctx
  const sheets = new Map(workbook.getSheets().map((sheet) => [sheet.getSheetName(), sheet]))
  const inFile = new Set(state.file.visuals.map(({ chartPath }) => chartPath))
  inOneStep(runtime, state, () => {
    for (const [name, sheet] of sheets) {
      const cells = edits.cells.filter((cell) => cell.sheet === name)
      if (!cells.length) continue
      const value: Record<number, Record<number, ICellData>> = {}
      const range = { startRow: Infinity, endRow: 0, startColumn: Infinity, endColumn: 0 }
      for (const { row, column, value: text, rich } of cells) {
        const style = rich && sheet.getRange(row, column).getCellStyleData()
        ;(value[row] ??= {})[column] = {
          v: text,
          // a text that reads as a number stays a text
          t: Number.isNaN(Number(text)) ? CellValueType.STRING : CellValueType.FORCE_STRING,
          p: rich ? toRichTextDocument(text, rich, fontTextStyleOf(style)) : null,
        }
        range.startRow = Math.min(range.startRow, row)
        range.endRow = Math.max(range.endRow, row)
        range.startColumn = Math.min(range.startColumn, column)
        range.endColumn = Math.max(range.endColumn, column)
      }
      runtime.univerAPI.syncExecuteCommand(SET_RANGE_VALUES_COMMAND, {
        unitId: workbook.getId(),
        subUnitId: sheet.getSheetId(),
        range,
        value,
      })
    }
    for (const { chartPath, title, axisTitles } of edits.charts)
      if (inFile.has(chartPath))
        ctx.chartEditRef.current(chartPath, {
          ...(title && { title }),
          ...(axisTitles && { axisTitles }),
        })
    for (const { sheet, changed } of edits.notes)
      for (const { row, column, text } of changed)
        setNote(runtime, sheets.get(sheet)!, row, column, text)
    // the direction of a sheet stays: the grid has no command for it
    for (const { sheet, header, footer } of edits.pages) {
      const id = sheets.get(sheet)!.getSheetId()
      if (header) recordPageSetup(state.editJournal, id, { header })
      if (footer) recordPageSetup(state.editJournal, id, { footer })
    }
    // last: until here the edits name the sheets as they were
    for (const { sheet, name } of edits.names) sheets.get(sheet)!.setName(name)
  })
  ctx.setPendingEdits(journalSize(state.editJournal), 'translation')
  return edits.charts.flatMap(({ chartPath, texts }) => (inFile.has(chartPath) ? [] : texts))
}
