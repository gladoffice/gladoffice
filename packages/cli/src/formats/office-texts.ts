// SPDX-License-Identifier: Apache-2.0
// An Office file's texts for a translation by an outside agent
// (docs/spec/translate-document.md, Outside agents): `read --texts` and the op writeTexts.
import { listedTexts } from '@gladoffice/i18n/translate-texts'
import { officeTexts, writeOfficeTexts } from '@gladoffice/docs-core/office-texts'
import {
  workbookTextEdits,
  workbookTextPlan,
  workbookTexts,
} from '@gladoffice/sheets-core/workbook-texts'
import { CliError, EXIT } from '../result'
import { classifyOpError } from '../op-errors'
import { sheetNotFoundHints } from '../suggest'
import type { DslOutcome } from './xlsx-dsl'
import { EMPTY_PAYLOADS } from './xlsx-gateway-payloads'
import type { WorkbookPackage } from './xlsx-package'
import { signatureFromSchema, type JsonSchema, type OpEntry } from '../op-catalog'
import { DOC_INFO_OP } from './doc-info'

export const TEXTS_OP = 'writeTexts'
export const TEXTS_FIELDS = ['texts', 'lang']

const schema: JsonSchema = {
  type: 'object',
  properties: {
    op: { const: TEXTS_OP },
    texts: {
      type: 'object',
      additionalProperties: { type: 'string' },
      description: 'id to text, as `read --texts` (MCP: texts) gives them',
    },
    lang: { type: 'string', description: 'their language, such as fr: sets the direction' },
  },
  required: ['op', ...TEXTS_FIELDS],
}

export const writeTextsEntry = (group: string): OpEntry => ({
  op: TEXTS_OP,
  group,
  signature: signatureFromSchema(schema),
  note: `Write a translation of the texts that a read with texts gives: every <n>…</n> and <n/> mark exactly once, moved with its words. Alone in its batch (${DOC_INFO_OP} may join it), never tracked; the ids are those of the file as it is now`,
  schema,
  target: 'none',
})

/** What `read --texts` gives instead of the structure; `page`: only that slide, from 0. */
export async function readTexts(
  bytes: Uint8Array,
  kind: 'docx' | 'pptx',
  page?: number,
): Promise<Record<string, unknown> & { texts: unknown[] }> {
  const { texts, controls, labels } = await officeTexts(bytes, kind)
  const notCovered = [
    ...(labels
      ? ['categories and series names of charts with several types or levels, or of a newer type']
      : []),
    ...(controls
      ? ['content controls that are locked, show data, hold a choice or several formats']
      : []),
  ]
  return {
    texts: listedTexts(page === undefined ? texts : texts.filter((text) => text.page === page + 1)),
    notCovered,
  }
}

/** The same of a workbook, of one sheet with `sheet`; `kept` are the texts writeTexts does not take. */
export async function readWorkbookTexts({ source }: WorkbookPackage, sheet?: string) {
  const { texts, kept, sheets } = await workbookTexts(source)
  if (sheet !== undefined && !sheets.includes(sheet))
    throw new CliError(
      EXIT.usage,
      `sheet not found: ${sheet}`,
      { sheets },
      sheetNotFoundHints(sheet, sheets),
    )
  const on = ({ at = '' }: { at?: string }) =>
    sheet === undefined ||
    at === sheet ||
    // a sheet's name may end in a '!' itself
    (!sheets.includes(at) && at.slice(0, at.lastIndexOf('!')) === sheet)
  return {
    texts: listedTexts(texts.filter(on)),
    kept: kept.filter(on),
    keptWhy:
      'compared: formulas, filters, lists, PivotTables or macros compare with it, so a translation would change results; thread: a signed comment',
    notCovered: [
      'text in shapes, SmartArt and pictures',
      "a chart's secondary axes and typed series names",
      'headers and footers of first and even pages',
    ],
  }
}

/** What a batch with writeTexts writes into a workbook; null for one without it. */
export async function workbookTextsOutcome(
  { source }: WorkbookPackage,
  ops: readonly unknown[],
): Promise<DslOutcome | null> {
  const index = ops.findIndex((op) => (op as { op?: unknown } | null)?.op === TEXTS_OP)
  if (index < 0) return null
  const op = ops[index] as Record<string, unknown>
  const refused = (message: string) => {
    const failure = classifyOpError(index, TEXTS_OP, message)
    return new CliError(
      EXIT.usage,
      `ops[${index}]: ${message}`,
      { failures: [failure] },
      { reason: failure.code },
    )
  }
  const error = opError(op, ops as { op?: unknown }[])
  if (error) throw refused(error)
  const done = await workbookTextEdits(
    source,
    op.texts as Record<string, string>,
    op.lang as string,
  ).catch((caught: unknown) => {
    if (caught instanceof Error && caught.message.startsWith(`${TEXTS_OP}:`))
      throw refused(caught.message)
    throw caught
  })
  if (done.tooLong.length)
    throw refused(
      `Excel has no room for ${done.tooLong.map(({ id }) => id).join(', ')} (32,767 characters in a cell, 255 in a chart title, a header or a footer). Nothing was written.`,
    )
  const { cells, sheets, chartEdits, noteStates, pageSetupStates } = workbookTextPlan(done.edits)
  return {
    edits: cells,
    structuralOps: [],
    ...(sheets && { sheetPlan: sheets }),
    gateway: { ...EMPTY_PAYLOADS, chartEdits, noteStates, pageSetupStates },
    plan: [`write ${Object.keys(op.texts as object).length} texts in ${String(op.lang)}`],
    warnings: [],
    noops: [],
  }
}

/** Why a writeTexts is refused before a file is read. */
function opError(op: Record<string, unknown>, ops: readonly { op?: unknown }[]): string | null {
  const { texts, lang } = op
  if (
    !texts ||
    typeof texts !== 'object' ||
    Array.isArray(texts) ||
    Object.values(texts).some((text) => typeof text !== 'string')
  )
    return 'texts must be an object of id to text'
  if (typeof lang !== 'string' || !/^[a-z]{2,3}(-[\w-]+)?$/i.test(lang))
    return 'lang must be a language code such as fr or zh-TW'
  if (ops.some((other) => other !== op && other.op !== DOC_INFO_OP))
    return `${TEXTS_OP} goes alone in its batch (only ${DOC_INFO_OP} may join it)`
  return null
}

/** The file with the texts of `op`, one of the batch `ops`, or why it is refused. */
export async function writtenTexts(
  bytes: Uint8Array,
  kind: 'docx' | 'pptx',
  op: Record<string, unknown>,
  ops: readonly { op?: unknown }[],
): Promise<{ bytes: Uint8Array } | { error: string }> {
  const error = opError(op, ops)
  if (error) return { error }
  const { texts, lang } = op as { texts: Record<string, string>; lang: string }
  try {
    return { bytes: await writeOfficeTexts(bytes, kind, texts, lang) }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}
