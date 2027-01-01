// SPDX-License-Identifier: Apache-2.0
// What the accessibility checks of Docs, Slides and Sheets judge alike
// (docs/spec/document-accessibility.md).

const FILE_NAME = /^[^\n]{1,120}\.(?:jpe?g|png|gif|webp|avif|bmp|tiff?|svg|emf|wmf|ico|hei[cf])$/i

/** Alternative text that tells a listener nothing: older PowerPoint versions and Google Slides
 *  write the picture's file name there by themselves. */
export const isFileName = (alt: string | undefined): boolean => FILE_NAME.test(alt?.trim() ?? '')

export const FILE_NAME_ALT =
  'the alternative text is only a file name, which does not say what the picture shows'

interface HeaderCell {
  text: string
  /** bold as a whole, or on a fill */
  strong: boolean
}

const NUMBER = /^[^\p{L}]*\p{Nd}[^\p{L}]*$/u

/**
 * Whether a table's first row reads as its header: a short text over every column but the first,
 * which may be empty. Two columns are as often a form of labels and values (Client, Address,
 * Date), whose first row must not become a header: there the row has to stand out from the next,
 * or to name a column of numbers.
 */
export function namesColumns(rows: readonly (readonly HeaderCell[])[]): boolean {
  const [first, ...rest] = rows
  if (!first || !rest.length || first.length < 2) return false
  if (!first.every(({ text }, i) => text.length <= 60 && (text || !i))) return false
  if (first.length > 2) return true
  const strong = (row: readonly HeaderCell[]) => row.every((cell) => cell.strong || !cell.text)
  return (
    (strong(first) && !strong(rest[0]!)) ||
    (!NUMBER.test(first[1]!.text) && rest.every((row) => NUMBER.test(row[1]?.text ?? '')))
  )
}
