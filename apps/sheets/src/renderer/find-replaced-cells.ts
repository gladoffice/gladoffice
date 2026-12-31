// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// What Replace leaves in a cell, loaded in Univer or still in the file (lazy-find.ts).
import {
  CellValueType,
  DocumentDataModel,
  JSONX,
  TextX,
  type ICellData,
  type IDocumentBody,
  type Worksheet,
} from '@univerjs/core'
import type { FindModel, IFindQuery } from '@univerjs/find-replace'
import { occurrences, replaceOccurrences } from '@gladoffice/xlsx-gateway/glad/occurrences'
import type { LazyCellMatch } from './lazy-find'
import { typedText } from './text-to-columns'

/// Restores the replaced text to the cell's pre-replacement scalar type so
/// out-of-window Replace All matches the in-window model: numeric cells stay
/// numeric (SUM keeps counting them), booleans stay boolean, and anything
/// that no longer parses as the original type falls back to text — the same
/// outcome as typing the replacement by hand.
export function coerceReplaceValue(
  raw: string | number | boolean | null | undefined,
  replaced: string,
): string | number | boolean {
  if (typeof raw === 'number') {
    if (replaced.trim() === '') return replaced
    const n = Number(replaced)
    return Number.isFinite(n) ? n : replaced
  }
  if (typeof raw === 'boolean') {
    const t = replaced.trim().toLowerCase()
    if (t === '1' || t === 'true') return true
    if (t === '0' || t === 'false') return false
    return replaced
  }
  return replaced
}

/** The cell Replace leaves: a number stays one, a text is read as if typed, by the Region. */
export function replacedCell(
  raw: string | number | boolean | null | undefined,
  replaced: string,
  pattern: string | undefined,
  date1904: boolean,
): ICellData {
  const v = coerceReplaceValue(raw, replaced)
  return typeof v === 'string' ? typedText(v, pattern, date1904) : { v }
}

/** Replace of the loaded cells. Univer's own writes a bare text that would be read as en-US, does
 *  not know accents stored apart, and never ends in a rich text whose new text holds the old. */
export function ownReplacements(model: FindModel, query: IFindQuery, date1904: boolean): void {
  const target = model as unknown as {
    _getReplacedCellData?(
      match: LazyCellMatch,
      sheet: Worksheet,
      inFormula: boolean,
      findString: string,
      replaceString: string,
    ): ICellData | null
  }
  if (!target._getReplacedCellData) return
  target._getReplacedCellData = (match, sheet, inFormula, _findString, replaceString) => {
    const { startRow, startColumn } = match.range.range
    const old = sheet.getCellRaw(startRow, startColumn)
    if (match.isFormula)
      return inFormula
        ? { f: replaceAllOccurrences(old?.f ?? '', query, replaceString), v: null }
        : null
    if (old?.p?.body) {
      const body = replacedBody(old.p.body, query, replaceString)
      const v = body.dataStream.replace(/\r\n$/, '').replace(/\r/g, '\n')
      // the value a file's text with line breaks has beside its document (multiline-text.ts)
      return { p: { ...old.p, body }, ...(typeof old.v === 'string' && old.v ? { v } : {}) }
    }
    const value = old?.v as string | number | boolean | null | undefined
    const raw = old?.t === CellValueType.NUMBER ? Number(value) : value
    const replaced = replaceAllOccurrences(String(value ?? ''), query, replaceString)
    const pattern = sheet.getComposedCellStyle(startRow, startColumn)?.n?.pattern
    return replacedCell(raw, replaced, pattern, date1904)
  }
}

/** A rich text with its matches replaced; the new text has the style and link the old began with. */
function replacedBody(body: IDocumentBody, query: IFindQuery, text: string): IDocumentBody {
  const doc = new DocumentDataModel({
    id: 'replace',
    body: structuredClone(body),
    documentStyle: {},
  })
  const edit = new TextX()
  let at = 0
  const find = (query.findString ?? '').trim()
  for (const { start, end } of occurrences(body.dataStream, find, query.caseSensitive === true)) {
    if (start > at) edit.retain(start - at)
    if (text) {
      const old = doc.sliceBody(start, end)
      const run = old?.textRuns?.[0]
      const link = old?.customRanges?.[0]
      edit.insert(text.length, {
        dataStream: text,
        ...(run && { textRuns: [{ ...run, st: 0, ed: text.length }] }),
        ...(link && { customRanges: [{ ...link, startIndex: 0, endIndex: text.length - 1 }] }),
      })
    }
    edit.delete(end - start)
    at = end
  }
  if (at > 0) doc.apply(JSONX.getInstance().editOp(edit.serialize()))
  const replaced = doc.getBody() ?? body
  doc.dispose()
  return replaced
}

/// Every occurrence replaced, like Excel's Replace All, by the query's case sensitivity.
export function replaceAllOccurrences(
  text: string,
  query: IFindQuery,
  replaceString: string,
): string {
  const matchCase = query.caseSensitive === true
  return replaceOccurrences(text, (query.findString ?? '').trim(), replaceString, matchCase)
}
