// SPDX-License-Identifier: Apache-2.0
import { SaveRefusedError } from '@gladoffice/platform/browser-limit'
import { showToast } from '@gladoffice/ui/toast-bus'
import { formatAddress } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { t } from '../renderer/i18n/locale'
import type { WorkbookSaveRequest } from '../shared/desktop-api'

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

/** What the recovery copies of a session last said they lack: they follow every few edits. */
const said = new WeakMap<object, string>()

/**
 * The renderer's save request. One the schema refuses says at which cell; a recovery copy
 * (`partial`) says so too and is written without it, as most of the work is worth more than none.
 */
export async function readSaveRequest(
  raw: WorkbookSaveRequest,
  sheetNames: ReadonlyMap<string, string>,
  partial: boolean,
): Promise<WorkbookSaveRequest> {
  const { workbookSaveRequestSchema } = await import('../shared/desktop-api/save-schema')
  const read = workbookSaveRequestSchema.safeParse(raw)
  if (read.success) return read.data
  const fields = raw as unknown as Record<string, Entry[] | undefined>
  const paths = read.error.issues.map(({ path }) => path.map(String))
  const faults = new Set(paths.map(([field, index]) => fields[field!]?.[Number(index)]))
  const message = refusal(raw, paths[0]!, sheetNames)
  // without one of its row, column or sheet operations everything after would be elsewhere
  if (partial && !paths.some(([field]) => field === 'structuralOps' || field === 'sheetOps')) {
    const rest = Object.entries(fields).map(([field, list]) => [
      field,
      Array.isArray(list) ? list.filter((entry) => !faults.has(entry)) : list,
    ])
    const again = workbookSaveRequestSchema.safeParse(Object.fromEntries(rest))
    if (again.success) {
      if (said.get(sheetNames) !== message) showToast(message, 'error')
      said.set(sheetNames, message)
      return again.data
    }
  }
  throw new Error(message)
}

/** The sentence for the part at `path`: its sheet and cell, a note's or a link's too. */
function refusal(
  raw: WorkbookSaveRequest,
  path: readonly string[],
  sheetNames: ReadonlyMap<string, string>,
): string {
  let at: unknown = raw
  const along = path.map((key) => {
    at = (at as Record<string, unknown> | undefined)?.[key]
    return at as Entry | undefined
  })
  const { sheetId } = along.find((part) => part?.sheetId !== undefined) ?? {}
  const { row, column } = along.find((part) => part?.row !== undefined) ?? {}
  const sheet = (raw.sheetOps as Entry[]).reduce(
    (name, op) => (op.sheetId === sheetId ? (op.newName ?? op.name ?? name) : name),
    sheetNames.get(sheetId ?? ''),
  )
  if (sheet === undefined) return t('appSaveFailed')
  const cell = row === undefined || column === undefined ? '' : `!${formatAddress(row, column)}`
  return t('appSaveErrAt', { place: sheet + cell })
}
