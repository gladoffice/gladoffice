// SPDX-License-Identifier: Apache-2.0
import type { LeftOutText } from '@gladoffice/docx-engine'

/**
 * Splits a kept block's texts (number, title, page), called in their order, at the pieces an
 * export leaves out and the note marks between them, each looked for behind the text it
 * followed in the file, if that is unedited.
 */
export function leftOutSplitter(pieces: unknown) {
  const rest = new Set(pieces as LeftOutText[] | null)
  return function split(text: string): (LeftOutText | { text: string; before?: undefined })[] {
    for (const piece of rest) {
      const near = text.indexOf(piece.before + piece.text)
      // the text before it was edited: a word standing there twice could be the visible one
      const once = !piece.note && text.split(piece.text).length === 2
      const at = near >= 0 ? near + piece.before.length : once ? text.indexOf(piece.text) : -1
      if (at < 0) continue
      rest.delete(piece)
      return [{ text: text.slice(0, at) }, piece, ...split(text.slice(at + piece.text.length))]
    }
    // a mark whose words were edited stays with the text
    const marks = [...rest].filter((piece) => piece.note)
    for (const mark of marks) rest.delete(mark)
    return [{ text }, ...marks]
  }
}
