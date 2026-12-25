// SPDX-License-Identifier: Apache-2.0
// protectSheet as the app and the CLI both carry it out (docs/spec/sheets-agent.md, protectSheet).
import type { SheetProtectionWrite } from '../gateway/xlsx-protection'

type Allow = NonNullable<SheetProtectionWrite['allow']>
/** what the save writes: no protection, protection with the permissions the sheet has, or with these */
export type SheetProtectionWish = boolean | Allow

interface ProtectSheet {
  readonly protected: boolean
  readonly allow?: Allow | undefined
}

export const PASSWORD_REFUSAL =
  'This sheet is protected with a password; its protection can only be changed in a program that takes the password, such as Excel.'

/** why the op cannot run, or null; `hasPassword`: the file protects the sheet with one */
export function protectSheetRefusal(op: ProtectSheet, hasPassword: boolean): string | null {
  if (hasPassword && (!op.protected || op.allow)) return PASSWORD_REFUSAL
  return op.allow && !op.protected ? 'allow needs protected: true' : null
}

/** `before`: the wish an earlier op left */
export function sheetProtectionWish(
  op: ProtectSheet,
  before: SheetProtectionWish | undefined,
): SheetProtectionWish {
  return op.allow ?? (op.protected && typeof before === 'object' ? before : op.protected)
}

export const sheetProtectionWrite = (wish: SheetProtectionWish): SheetProtectionWrite =>
  typeof wish === 'object' ? { protected: true, allow: wish } : { protected: wish }
