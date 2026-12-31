// SPDX-License-Identifier: Apache-2.0
// A style page's table of contents (docs/spec/styles-site.md, Style page, Contents): its
// `h2`–`h4` headings, read from the page's rendered HTML so the list never drifts from them.

interface TocEntry {
  /** the heading's id, the link's target */
  id: string
  /** its text, as the reader sees it */
  label: string
  /** 2, 3 or 4 */
  level: number
  /** a count beside the heading (a part whose class ends in `-count`), shown quieter */
  count?: string
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
}

/** HTML's text with its entities as characters, each once */
export const decode = (text: string) =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) =>
    name[0] === '#'
      ? String.fromCodePoint(
          name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1)),
        )
      : (ENTITIES[name.toLowerCase()] ?? whole),
  )

/** a fragment's text: tags dropped, entities decoded, spaces folded */
const text = (html: string) =>
  decode(html.replace(/<[^>]+>/g, ''))
    .replace(/\s+/g, ' ')
    .trim()

const attribute = (attributes: string, name: string) =>
  new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i')
    .exec(attributes)
    ?.slice(1)
    .find((value) => value !== undefined)

/**
 * The page's `h2`, `h3` and `h4` headings with an id, in document order. A heading for screen
 * readers only (class `sr`) or marked `data-toc="skip"` is left out; inside a heading, an
 * `aria-hidden` part (an icon) and a comment are not part of its label, and a part whose class
 * ends in `-count` is its count.
 */
export function tocFromHtml(html: string): TocEntry[] {
  const entries: TocEntry[] = []
  for (const match of html.matchAll(/<h([2-4])(\s[^>]*)?>([\s\S]*?)<\/h\1\s*>/gi)) {
    const attributes = match[2] ?? ''
    const id = attribute(attributes, 'id')
    if (!id) continue
    const classes = (attribute(attributes, 'class') ?? '').split(/\s+/)
    if (classes.includes('sr') || attribute(attributes, 'data-toc') === 'skip') continue
    let inner = match[3]!
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<(svg|span|i)\b[^>]*\baria-hidden=["']?true["']?[^>]*>[\s\S]*?<\/\1>/gi, '')
    let count: string | undefined
    inner = inner.replace(
      /<span\b[^>]*\bclass=["'][^"']*-count\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/i,
      (_, text: string) => ((count = text), ''),
    )
    const label = text(inner)
    if (!label) continue
    const entry: TocEntry = { id, label, level: Number(match[1]) }
    if (count !== undefined && text(count)) entry.count = text(count)
    entries.push(entry)
  }
  return entries
}
