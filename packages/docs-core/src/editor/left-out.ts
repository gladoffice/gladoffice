// SPDX-License-Identifier: Apache-2.0
import type { LeftOutText, NoteInfo } from '@gladoffice/docx-engine'

/** A note's text as it is drawn: without its hidden words. */
export const shownNoteText = ({ leftOut, text }: Pick<NoteInfo, 'leftOut' | 'text'>): string =>
  leftOutSplitter(leftOut?.filter((piece) => piece.hidden))(text)
    .map((piece) => (piece.before === undefined ? piece.text : ''))
    .join('')

/**
 * Splits a kept block's texts (number, title, page), called in their order, at the pieces an
 * export leaves out and the note marks between them, each looked for behind the text it
 * followed in the file, if that is unedited. A mark whose words were edited stays with the text,
 * which a contents line's number (`text` false) is not.
 */
export function leftOutSplitter(pieces: unknown) {
  const rest = new Set(pieces as LeftOutText[] | null)
  return function split(
    line: string,
    text = true,
  ): (LeftOutText | { text: string; before?: undefined })[] {
    for (const piece of rest) {
      const near = line.indexOf(piece.before + piece.text)
      // the text before it was edited: a word standing there twice could be the visible one
      const once = !piece.note && line.split(piece.text).length === 2
      const at = near >= 0 ? near + piece.before.length : once ? line.indexOf(piece.text) : -1
      if (at < 0) continue
      rest.delete(piece)
      const after = line.slice(at + piece.text.length)
      return [{ text: line.slice(0, at) }, piece, ...split(after, text)]
    }
    const marks = [...rest].filter((piece) => text && piece.note)
    for (const mark of marks) rest.delete(mark)
    return [{ text: line }, ...marks]
  }
}
