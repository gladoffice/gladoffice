// SPDX-License-Identifier: Apache-2.0
import { parseExact } from '../calc/exact'

export const LINE_BREAK = /\r\n|\r|\n/

/** `change` on the lines of `text`, which keeps its kind of line break and the one at its end. */
function withLines(text: string, change: (lines: string[]) => string[]): string {
  const eol = LINE_BREAK.exec(text)?.[0] ?? '\n'
  const lines = text.split(LINE_BREAK)
  const closed = lines.length > 1 && lines.at(-1) === ''
  if (closed) lines.pop()
  const changed = change(lines)
  return changed.join(eol) + (closed && changed.length ? eol : '')
}

/**
 * The lines in the order of `language`, numbers inside them by their value (`item 2` before
 * `item 10`); lines that are only a number come before the others, by that number. Equal lines
 * stay as they stood, in both directions. Blank lines are first in both: a text that ends without
 * a line break cannot have one last.
 */
function sorted(lines: string[], language: string, descending = false): string[] {
  const { compare } = new Intl.Collator(language, { numeric: true })
  const way = descending ? -1 : 1
  return lines
    .map((line) => ({ line, blank: line.trim() === '', number: parseExact(line.trim()) }))
    .sort((a, b) => {
      if (a.blank || b.blank) return Number(b.blank) - Number(a.blank)
      if (a.number && b.number) {
        const [left, right] = [a.number.n * b.number.d, b.number.n * a.number.d]
        return left === right ? 0 : left < right ? -way : way
      }
      if (a.number) return -way
      if (b.number) return way
      return way * compare(a.line, b.line)
    })
    .map(({ line }) => line)
}

/** Each line once, where it first stood. Empty lines stay: they part paragraphs. */
function withoutDuplicates(lines: string[]): string[] {
  const seen = new Set<string>()
  return lines.filter((line) => line.trim() === '' || (!seen.has(line) && seen.add(line)))
}

const withoutEmpty = (lines: string[]) => lines.filter((line) => line.trim() !== '')

/** Without the spaces at the start and the end of each line. */
const trimmed = (lines: string[]) => lines.map((line) => line.trim())

/** The same changes for who holds the text as lines already. */
export const changeLines = { sorted, withoutDuplicates, withoutEmpty, trimmed }

export const sortLines = (text: string, language: string, descending = false): string =>
  withLines(text, (lines) => sorted(lines, language, descending))

export const removeDuplicateLines = (text: string): string => withLines(text, withoutDuplicates)

export const removeEmptyLines = (text: string): string => withLines(text, withoutEmpty)

export const trimLines = (text: string): string => withLines(text, trimmed)
