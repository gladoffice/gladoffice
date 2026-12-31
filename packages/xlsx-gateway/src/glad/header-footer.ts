// SPDX-License-Identifier: Apache-2.0
// The text of a printed header or footer (docs/spec/editors/spreadsheet.md, Print).
import type { HeaderFooterParts } from '../gateway/xlsx-page-setup'

const SECTIONS = { L: 'left', C: 'center', R: 'right' } as const
type Section = (typeof SECTIONS)[keyof typeof SECTIONS]
type Parts = { readonly [S in Section]?: string }

/** The tokens of a header or footer's text, for the parser here and the print layout: a font,
 *  a colour, a font size, any other code, or text; a last "&" alone is nothing. */
export const HEADER_FOOTER_TOKEN = /&"[^"]*"?|&K.{0,6}|&\d+|&[^]|[^&]+/gi

/** Excel's code string by section: as the file has it, and without its formatting codes. Text
 *  before the first section marker is centered. */
function sections(encoded: string): Record<Section, { raw: string; text: string }> {
  const parts = {
    left: { raw: '', text: '' },
    center: { raw: '', text: '' },
    right: { raw: '', text: '' },
  }
  let current: Section = 'center'
  for (const [token] of encoded.matchAll(HEADER_FOOTER_TOKEN)) {
    const code = token.startsWith('&') ? token[1]!.toUpperCase() : ''
    if (code === 'L' || code === 'C' || code === 'R') {
      current = SECTIONS[code]
      continue
    }
    parts[current].raw += token
    // bold, italic, underline, strikethrough, double underline, superscript, subscript
    if (/^["K\dBIUSEXY]$/.test(code)) continue
    // any other code Excel does not know is text, in the case it was typed
    parts[current].text += /^[PNDTFAGZ]$/.test(code) ? `&${code}` : token
  }
  return parts
}

function filled(entries: readonly (readonly [Section, string])[]): Parts | null {
  const parts = entries.filter(([, text]) => text !== '')
  return parts.length ? Object.fromEntries(parts) : null
}

/** The sections a person edits: text and field codes, no formatting. */
export function decodeHeaderFooter(encoded: string): Parts | null {
  const { left, center, right } = sections(encoded)
  return filled([
    ['left', left.text],
    ['center', center.text],
    ['right', right.text],
  ])
}

/** The sections as they print: `parts`, the file's (`file`) when undefined, each with the file's
 *  formatting codes while its text is still the file's (as `encodeHeaderFooter` saves it). */
export function printedHeaderFooter(
  parts: HeaderFooterParts | null | undefined,
  file: string | undefined,
): Parts | null {
  if (parts === null) return null
  const old = sections(file ?? '')
  return filled(
    Object.values(SECTIONS).map((name) => {
      const text = parts ? (parts[name] ?? '') : old[name].text
      return [name, text !== '' && text === old[name].text ? old[name].raw : text]
    }),
  )
}

/** The code string for `parts`: a section whose text the file has already keeps the file's
 *  formatting codes, while all of it fits Excel's 255 characters. */
export function encodeHeaderFooter(
  parts: HeaderFooterParts,
  file: string,
  plain: (parts: HeaderFooterParts) => string,
): string {
  const old = sections(file)
  const text = Object.entries(SECTIONS)
    .map(([marker, name]) =>
      parts[name] &&
      parts[name] === old[name].text &&
      // `&12&C2026` was a size and a year: without the marker between them it is a size alone
      sections(`&${marker}${old[name].raw}`)[name].text === old[name].text
        ? `&${marker}${old[name].raw}`
        : plain({ [name]: parts[name] }),
    )
    .join('')
  return text.length <= 255 ? text : plain(parts)
}
