// SPDX-License-Identifier: Apache-2.0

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

/** What `Number()` takes besides is no number here: hex, `Infinity`, an empty line. */
const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i

/**
 * The lines in the order of `language`, numbers inside them by their value (`item 2` before
 * `item 10`); lines that are only a number come before the others, by that number. Equal lines
 * stay as they stood, in both directions.
 */
function sorted(lines: string[], language: string, descending = false): string[] {
  const { compare } = new Intl.Collator(language, { numeric: true })
  const way = descending ? -1 : 1
  return lines
    .map((line) => ({ line, number: NUMBER.test(line.trim()) ? Number(line) : undefined }))
    .sort((a, b) => {
      if (a.number !== undefined && b.number !== undefined) return way * (a.number - b.number)
      if (a.number !== undefined) return -way
      if (b.number !== undefined) return way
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
