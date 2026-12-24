// SPDX-License-Identifier: Apache-2.0
import type { LeftOutText } from '@gladoffice/docx-engine'

/**
 * Splits a kept block's texts (number, title, page), called in their order, at the pieces an
 * export leaves out, each looked for behind the text it followed in the file, if that is unedited.
 */
export function leftOutSplitter(pieces: unknown) {
  const rest = new Set(pieces as LeftOutText[] | null)
  return function split(text: string): (LeftOutText | { text: string; before?: undefined })[] {
    for (const piece of rest) {
      const near = text.indexOf(piece.before + piece.text)
      const at = near < 0 ? text.indexOf(piece.text) : near + piece.before.length
      if (at < 0) continue
      rest.delete(piece)
      return [{ text: text.slice(0, at) }, piece, ...split(text.slice(at + piece.text.length))]
    }
    return [{ text }]
  }
}
