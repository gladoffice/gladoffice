// SPDX-License-Identifier: Apache-2.0
// The name a still-untitled document is saved and exported under: its first page's title, made
// fit for a file name (docs/spec/shell.md, First save suggests the first page's title; Exports
// are named as Save As names the document).

/** the longest name a first save suggests (docs/spec/shell.md, First save suggests…) */
const SUGGESTED_LENGTH = 60

/**
 * The name a still-untitled document's first save suggests from its first page's title:
 * on one line, without characters a file name cannot hold, at most 60 characters (cut at
 * a word where it can be), never ending in a dot or a space. '' when nothing is left.
 */
export function firstSaveStem(text: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = text.replace(/[/\\?%*:|"<>\u0000-\u001f\u007f]/g, ' ')
  const line = clean.replace(/\s+/g, ' ').trim()
  const chars = Array.from(line)
  if (chars.length <= SUGGESTED_LENGTH) return line.replace(/[. ]+$/, '')
  const cut = chars.slice(0, SUGGESTED_LENGTH).join('')
  const space = cut.lastIndexOf(' ')
  return (space > 0 ? cut.slice(0, space) : cut).replace(/[. ]+$/, '')
}
