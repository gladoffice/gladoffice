// SPDX-License-Identifier: Apache-2.0
import { SaveRefusedError } from '@gladoffice/platform/browser-limit'
import { formatAddress } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { t } from '../renderer/i18n/locale'
import { workbookSaveRequestSchema, type WorkbookSaveRequest } from '../shared/desktop-api'

// The canonical reader's refusal (xlsx-gateway's NonCanonicalPart) reaches the page as its
// text only: the engine worker sends a failure's message, never its class
// (tests/save-refused.test.ts holds this to the class's own text)
const REFUSED = "This workbook uses XML features GladOffice can't safely rewrite ("

/** The save's failure for the shell: a refused one offers Save As (spreadsheet.md). */
export const saveFailure = (reason: string): Error =>
  reason.startsWith(REFUSED) ? new SaveRefusedError(reason) : new Error(reason)

/** A capture's failure as the shell should see it: a refusal marked, any other as it was. */
export const markRefused = (error: unknown): unknown =>
  error instanceof Error && error.message.startsWith(REFUSED)
    ? new SaveRefusedError(error.message)
    : error

type Entry = { sheetId?: string; row?: number; column?: number; name?: string; newName?: string }

/**
 * The renderer's save request. One the schema refuses says at which cell; a recovery copy
 * (`partial`) is written without it, as most of the work is worth more than none.
 */
export function readSaveRequest(
  raw: WorkbookSaveRequest,
  sheetNames: ReadonlyMap<string, string>,
  partial: boolean,
): WorkbookSaveRequest {
  const read = workbookSaveRequestSchema.safeParse(raw)
  if (read.success) return read.data
  const fields = raw as unknown as Record<string, Entry[] | undefined>
  const paths = read.error.issues.map(({ path }) => path.map(String))
  const faults = new Set(paths.map(([field, index]) => fields[field!]?.[Number(index)]))
  // without one of its row, column or sheet operations everything after would be elsewhere
  if (partial && !paths.some(([field]) => field === 'structuralOps' || field === 'sheetOps')) {
    const rest = Object.entries(fields).map(([field, list]) => [
      field,
      Array.isArray(list) ? list.filter((entry) => !faults.has(entry)) : list,
    ])
    const again = workbookSaveRequestSchema.safeParse(Object.fromEntries(rest))
    if (again.success) return again.data
  }
  const { sheetId = '', row, column } = [...faults][0] ?? {}
  const sheet = (raw.sheetOps as Entry[]).reduce(
    (name, op) => (op.sheetId === sheetId ? (op.newName ?? op.name ?? name) : name),
    sheetNames.get(sheetId),
  )
  if (sheet === undefined) throw new Error(t('appSaveFailed'))
  const cell = row === undefined || column === undefined ? '' : `!${formatAddress(row, column)}`
  throw new Error(t('appSaveErrAt', { place: sheet + cell }))
}
