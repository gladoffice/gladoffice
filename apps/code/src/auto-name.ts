// SPDX-License-Identifier: Apache-2.0
// The name of a new, never saved document: its first heading (docs/spec/editors.md,
// Code & Text › Naming a new document).

const MAX_LENGTH = 60

/** `<heading>.md` when the text starts with an ATX heading, else null. */
export function autoName(text: string): string | null {
  const lines = text.split(/\r\n?|\n/)
  let start = 0
  // front matter: `---` on the first line up to the next `---` or `...`
  if (lines[0]?.trim() === '---') {
    const end = lines.findIndex((line, index) => index > 0 && /^(?:---|\.\.\.)\s*$/.test(line))
    if (end > 0) start = end + 1
  }
  const first = lines.slice(start).find((line) => line.trim())
  const heading = first && /^ {0,3}#{1,6}[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/.exec(first)
  if (!heading) return null
  const title = heading[1]!
    // a picture or link keeps its text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    // emphasis, strike-through and code marks
    .replace(/[*`~]+/g, '')
    // what file systems refuse
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
  const cut = Array.from(title.replace(/^[\s.]+|[\s.]+$/g, ''))
    .slice(0, MAX_LENGTH)
    .join('')
    .replace(/[\s.]+$/, '')
  return cut ? `${cut}.md` : null
}
