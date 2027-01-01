// SPDX-License-Identifier: Apache-2.0
// The work on a text, on the page or in its worker alike (docs/spec/tools.md, Text).
import {
  changeCase,
  compareTexts,
  countText,
  removeDuplicateLines,
  removeEmptyLines,
  sortLines,
  trimLines,
} from '@gladoffice/tools-core/text'

/** what a button does to the whole text; `language` is that of the interface */
export const changes = {
  upper: (text: string, language: string) => changeCase(text, 'upper', language),
  lower: (text: string, language: string) => changeCase(text, 'lower', language),
  title: (text: string, language: string) => changeCase(text, 'title', language),
  sentence: (text: string, language: string) => changeCase(text, 'sentence', language),
  sortUp: (text: string, language: string) => sortLines(text, language),
  sortDown: (text: string, language: string) => sortLines(text, language, true),
  duplicates: removeDuplicateLines,
  empty: removeEmptyLines,
  trim: trimLines,
}
export type Change = keyof typeof changes

const jobs = {
  count: countText,
  compare: compareTexts,
  change: (change: Change, text: string, language: string) => changes[change](text, language),
}
type Jobs = typeof jobs
export type TextJob = { [K in keyof Jobs]: [K, ...Parameters<Jobs[K]>] }[keyof Jobs]
export type TextResult<K extends keyof Jobs> = ReturnType<Jobs[K]>

export const runTextJob = ([job, ...given]: TextJob) =>
  (jobs[job] as (...given: unknown[]) => TextResult<keyof Jobs>)(...given)
