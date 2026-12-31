// SPDX-License-Identifier: Apache-2.0
import { romanRank } from '../analyze/toc'

const romanValue = (text: string) => (/^[ivxlcdm]+$/.test(text) ? romanRank(text) : null)

/** How Word counts the pages, from the number of the first one. */
export interface PageNumbering {
  start: number
  fmt?: 'lowerRoman' | 'upperRoman'
}

/** A later section goes on from the one before, in the same format, so it names no start. */
export const pageNumberingXml = ({ start, fmt }: Partial<PageNumbering>): string =>
  start === undefined && !fmt
    ? ''
    : `<w:pgNumType${fmt ? ` w:fmt="${fmt}"` : ''}${start === undefined ? '' : ` w:start="${start}"`}/>`

/**
 * The numbering of lines that are alike but for one number, which counts with the pages, and
 * their text with `mark` for that number; null for any other lines.
 */
export function ownNumbering(
  lines: readonly { page: number; text: string }[],
  mark: string,
): { text: string; numbering: PageNumbering } | null {
  const [first] = lines
  if (!first || new Set(lines.map((line) => line.page)).size < lines.length) return null
  const counted = (line: { page: number; text: string }) =>
    [...line.text.matchAll(/[0-9０-９]+|[a-z]+/gi)].flatMap((m) => {
      const roman = /[a-z]/i.test(m[0])
      const value = roman ? romanValue(m[0].toLowerCase()) : parseInt(m[0].normalize('NFKC'), 10)
      if (value === null) return []
      const fmt = !roman ? '' : m[0] === m[0].toLowerCase() ? 'lowerRoman' : 'upperRoman'
      const text = line.text.slice(0, m.index) + mark + line.text.slice(m.index + m[0].length)
      return [{ start: value - line.page, fmt, text } as const]
    })
  const all = lines.map(counted)
  const same = counted(first).find(({ start, fmt, text }) =>
    all.every((of) => of.some((n) => n.start === start && n.fmt === fmt && n.text === text)),
  )
  if (!same || same.start < 0) return null
  const { start, fmt, text } = same
  return { text, numbering: fmt ? { start, fmt } : { start } }
}

/** The lines whose number counts with the pages: another page has the same offset */
export function countingLines<L extends { page: number }>(
  lines: readonly L[],
  textOf: (line: L) => string,
  numbersIn: (text: string) => { value: number }[],
): L[] {
  const offsets = (line: L): number[] => {
    const text = textOf(line).toLowerCase()
    const roman = romanValue(text.replace(/[^a-z]/g, ''))
    const values = roman === null ? numbersIn(text).map((n) => n.value) : [roman]
    return values.map((value) => value - line.page)
  }
  const pagesAt = new Map<number, Set<number>>()
  for (const line of lines)
    for (const o of offsets(line)) pagesAt.set(o, (pagesAt.get(o) ?? new Set()).add(line.page))
  return lines.filter((line) => offsets(line).some((o) => pagesAt.get(o)!.size > 1))
}
