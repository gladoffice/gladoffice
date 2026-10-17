// SPDX-License-Identifier: Apache-2.0
/**
 * Review › Protect Workbook and Allow Edit Ranges, shared by the ribbon, the dialog and
 * the AI ops. Both are save payloads recorded in the edit journal (passwords are never
 * written: a password-bearing element is refused, as the gateway refuses to touch it).
 */
import { recordProtectedRangesChange, recordWorkbookProtection } from './edit-journal'
import type { StringKey } from './i18n/locale'
import type { LazyWorkbookState } from './univer-state'

/** Locks or unlocks the workbook structure (sheet add, delete, move, rename, hide). */
export function setWorkbookStructureLock(
  state: LazyWorkbookState,
  locked: boolean,
): 'password' | 'unchanged' | 'changed' {
  const file = state.file.workbookProtection
  // Locking would be as irreversible as unlocking is impossible: the
  // gateway refuses to touch a password-bearing element either way.
  if (file?.hasPassword) return 'password'
  const original = file?.lockStructure ?? false
  const current = state.editJournal.workbookProtection.desired ?? original
  if (current === locked) return 'unchanged'
  recordWorkbookProtection(state.editJournal, locked, original)
  return 'changed'
}

/** One sheet's allow-edit ranges, in screen coordinates. */
export function allowEditRanges(
  state: LazyWorkbookState,
  sheetId: string,
): {
  ranges: readonly { name: string; sqref: string; hasPassword: boolean }[]
  error: StringKey | null
} {
  const file = state.sheetProtectedRanges.get(sheetId)
  if (!file && !state.editJournal.sheets.added.has(sheetId)) {
    return { ranges: [], error: 'appProtectionNeedsIndexed' }
  }
  return { ranges: file ?? [], error: null }
}

/** Replaces one sheet's allow-edit ranges; the refusal's message key, or null. */
export function setAllowEditRanges(
  state: LazyWorkbookState,
  sheetId: string,
  ranges: readonly { name: string; sqref: string }[],
): StringKey | null {
  const current = allowEditRanges(state, sheetId)
  if (current.error !== null) return current.error
  // A rewrite cannot preserve per-range password hashes; fail closed.
  if (current.ranges.some((range) => range.hasPassword)) return 'appRangesPasswordBlocked'
  state.sheetProtectedRanges.set(
    sheetId,
    ranges.map((range) => ({ name: range.name, sqref: range.sqref, hasPassword: false })),
  )
  recordProtectedRangesChange(state.editJournal, sheetId)
  return null
}
