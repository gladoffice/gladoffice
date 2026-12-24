// SPDX-License-Identifier: Apache-2.0
import { composedText } from '@gladoffice/platform/composed-text'

/** Where `find` stands in `text`, however the accents of either are stored
 *  (docs/spec/editors/spreadsheet-screen.md, Find and accents). */
export function occurrences(
  text: string,
  find: string,
  matchCase: boolean,
): { start: number; end: number }[] {
  // an empty needle would match every gap
  if (!find) return []
  const composed = composedText(text)
  const escaped = find.normalize('NFC').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return [...composed.text.matchAll(new RegExp(escaped, matchCase ? 'g' : 'gi'))].flatMap(
    ({ 0: found, index }) => composed.range(index, index + found.length) ?? [],
  )
}

export function replaceOccurrences(
  text: string,
  find: string,
  replace: string,
  matchCase: boolean,
): string {
  let out = ''
  let from = 0
  for (const { start, end } of occurrences(text, find, matchCase)) {
    out += text.slice(from, start) + replace
    from = end
  }
  return out + text.slice(from)
}
