// SPDX-License-Identifier: Apache-2.0
import { lazyStrings } from '@gladoffice/i18n/lazy-strings'
import { traceEnglish, type TraceKey } from './en'

export type TraceStrings = Record<TraceKey, string>

/** The set's strings in a language (English for English), fetched when first shown. */
export const loadTraceStrings = lazyStrings<TraceStrings>(
  traceEnglish,
  import.meta.glob<{ default: TraceStrings }>([
    './*.ts',
    '!./en.ts',
    '!./index.ts',
    '!./*.test.ts',
  ]),
).stringsFor

export { traceEnglish }
