// SPDX-License-Identifier: Apache-2.0
// Apart from markdown-escape.ts, whose table of character references an export's notes do not need.

export const reference = (char: string) => `&#${char.charCodeAt(0)};`

/**
 * A paragraph's Markdown with the start of each line kept from reading as a block: a heading,
 * list item, rule or heading underline, table row or its delimiter row, and indented code. (`>`,
 * `*`, `~` and backquotes are written escaped wherever they stand.)
 */
export const escapeLineStarts = (markdown: string): string =>
  markdown
    .replace(/^[ \t](?=.*\S)/, (char) => reference(char))
    .replace(/^([ \t]*\d+)(?=[.)](?:\s|$))/gm, '$1\\')
    .replace(/^([ \t]*)(?=(?:[-+]|#{1,6})(?:\s|$)|\||[-=:][-=:| \t]*$)/gm, '$1\\')

// an & stays as it is where nothing after it makes it a reference
export const escapeAmp = (text: string) => text.replace(/&(?=#?\w+;)/g, '&amp;')

/** An address between the parentheses of a link or picture. */
export function writtenAddress(address: string): string {
  const escaped = escapeAmp(address)
    .replace(/\\/g, '\\\\')
    .replace(/[\s<>]/g, (char) => reference(char))
  // one level of paired parentheses is part of an address as it stands
  return /^[^()]*(?:\([^()]*\)[^()]*)*$/.test(escaped) ? escaped : escaped.replace(/[()]/g, '\\$&')
}
