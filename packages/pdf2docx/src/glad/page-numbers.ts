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

/** A part of the document that counts its pages anew, from its first page on. */
export interface NumberingPart extends PageNumbering {
  page: number
}

/** a number on one page alone does not show how it counts */
const PART_MIN_PAGES = 2

/**
 * The numbering of lines, in page order, that are alike but for one number that counts with the
 * pages, and their text with `mark` for that number; null for any other lines. The number may start
 * anew, as in i, ii, iii, 1, 2, 3: those are the later parts.
 */
export function ownNumbering(
  lines: readonly { page: number; text: string }[],
  mark: string,
): { text: string; numbering: PageNumbering; laterParts: NumberingPart[] } | null {
  if (new Set(lines.map((line) => line.page)).size < lines.length) return null
  const counted = lines.map((line) =>
    [...line.text.matchAll(/[0-9０-９]+|[a-z]+/gi)].flatMap((m) => {
      const roman = /[a-z]/i.test(m[0])
      const value = roman ? romanValue(m[0].toLowerCase()) : parseInt(m[0].normalize('NFKC'), 10)
      if (value === null) return []
      const fmt = !roman ? undefined : m[0] === m[0].toLowerCase() ? 'lowerRoman' : 'upperRoman'
      const text = line.text.slice(0, m.index) + mark + line.text.slice(m.index + m[0].length)
      return [{ offset: value - line.page, fmt, text } as const]
    }),
  )
  const parts: (NumberingPart & { text: string })[] = []
  for (let at = 0; at < lines.length;) {
    const runs = counted[at]!.map((n) => {
      const other = counted.findIndex(
        (of, i) =>
          i > at && !of.some((o) => o.offset === n.offset && o.fmt === n.fmt && o.text === n.text),
      )
      return { ...n, end: other < 0 ? lines.length : other }
    })
    const run = runs.sort((x, y) => y.end - x.end)[0]
    if (!run || run.end - at < PART_MIN_PAGES) return null
    // a part's first pages may show no number
    let page = at === 0 ? 0 : lines[at]!.page
    if (at > 0) while (page + run.offset > 1 && page - 1 > lines[at - 1]!.page) page--
    parts.push({ page, start: page + run.offset, text: run.text, ...(run.fmt && { fmt: run.fmt }) })
    at = run.end
  }
  const [first, ...later] = parts
  if (!first || first.start < 0 || later.some((part) => part.text !== first.text)) return null
  const { text, page: _, ...numbering } = first
  return { text, numbering, laterParts: later.map(({ text: _text, ...part }) => part) }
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
