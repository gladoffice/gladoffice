// SPDX-License-Identifier: Apache-2.0
// What the equation dialogs say about LaTeX they cannot read, in the UI language
// (docs/spec/equations.md, Error messages): one lazy dictionary for Docs, Slides and Sheets.
import { en } from './locales/en'

export type LatexErrorStrings = Record<keyof typeof en, string>

export { en as latexErrorsEn }

export const latexErrorLoaders = import.meta.glob<{ default: LatexErrorStrings }>([
  './locales/*.ts',
  '!./locales/en.ts',
])

/** LatexError codes (@gladoffice/math-latex) → the key that says it */
const KEYS: Record<string, { key: keyof typeof en; name?: string }> = {
  'unknown-command': { key: 'unknownCommand' },
  'unknown-environment': { key: 'unknownEnvironment' },
  'missing-close-brace': { key: 'missingClose', name: '{' },
  'missing-close-bracket': { key: 'missingClose', name: '[' },
  'missing-right': { key: 'missingClose', name: '\\left' },
  'unexpected-close-brace': { key: 'unmatchedClose', name: '}' },
  'unexpected-right': { key: 'unmatchedClose' },
  'mismatched-end': { key: 'unmatchedClose' },
  'missing-end': { key: 'missingEnd' },
  'missing-argument': { key: 'missingArgument' },
  'bad-delimiter': { key: 'badDelimiter' },
  'unexpected-character': { key: 'unexpected' },
}

interface LatexErrorLike {
  code: string
  pos: number
  detail: string
}

function isLatexError(error: unknown): error is LatexErrorLike {
  const e = error as Partial<LatexErrorLike> | null
  return !!e && typeof e.code === 'string' && e.code in KEYS && typeof e.pos === 'number'
}

/**
 * The dictionary key and its values for an error from `latexToOmml` on `latex`; the
 * position counts characters as the user sees them (from 1)
 */
export function latexErrorMessage(
  error: unknown,
  latex: string,
): { key: keyof typeof en; params: { name: string; n: number } } {
  if (!isLatexError(error)) return { key: 'unreadable', params: { name: '', n: 0 } }
  const { key, name } = KEYS[error.code]!
  const detail = error.code === 'mismatched-end' ? `\\end{${error.detail}}` : error.detail
  const n = [...latex.slice(0, error.pos)].length + 1
  return { key, params: { name: name ?? detail, n } }
}
