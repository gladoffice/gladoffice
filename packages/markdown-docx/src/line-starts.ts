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
