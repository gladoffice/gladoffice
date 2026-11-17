// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { ErrorHints } from './result'
// The typo suggestion is shared with the in-app agent (packages/platform/src/op-catalog.ts).
import { didYouMean } from '@gladoffice/platform/op-catalog'

export { didYouMean }

export function sheetNotFoundHints(name: string, sheets: readonly string[]): ErrorHints {
  const guess = didYouMean(name, sheets)
  return {
    reason: 'sheet_not_found',
    suggestion: guess
      ? `did you mean "${guess}"? (detail.sheets lists them all)`
      : 'use one of the names in detail.sheets',
  }
}
