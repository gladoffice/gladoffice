import type { ErrorHints } from './result'
import { didYouMean } from '../../platform/src/op-catalog'

// The typo suggestion is shared with the in-app agent (packages/platform/src/op-catalog.ts).
export {
  didYouMean,
  MAX_SUGGEST_CANDIDATE_CHARS,
  MAX_SUGGEST_CANDIDATES,
  MAX_SUGGEST_INPUT_CHARS,
} from '../../platform/src/op-catalog'

export function sheetNotFoundHints(name: string, sheets: readonly string[]): ErrorHints {
  const guess = didYouMean(name, sheets)
  return {
    reason: 'sheet_not_found',
    suggestion: guess
      ? `did you mean "${guess}"? (detail.sheets lists them all)`
      : 'use one of the names in detail.sheets',
  }
}
