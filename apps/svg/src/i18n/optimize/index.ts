// SPDX-License-Identifier: Apache-2.0
import { lazyStrings } from '@gladoffice/i18n/lazy-strings'
import { optimizeEnglish, type OptimizeKey } from './en'

export type OptimizeStrings = Record<OptimizeKey, string>

/** The set's strings in a language (English for English), fetched when first shown. */
export const loadOptimizeStrings = lazyStrings<OptimizeStrings>(
  optimizeEnglish,
  import.meta.glob<{ default: OptimizeStrings }>([
    './*.ts',
    '!./en.ts',
    '!./index.ts',
    '!./*.test.ts',
  ]),
).stringsFor

export { optimizeEnglish }
