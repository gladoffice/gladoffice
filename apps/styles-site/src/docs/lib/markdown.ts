// SPDX-License-Identifier: Apache-2.0
// The repository's Markdown as docs pages (docs/spec/docs-site.md, Rendering): a source is cut
// into blocks, each prose block (a heading, a paragraph, a list, a table, a quote) is one
// translation unit, and code blocks stay as they are. Links between the sources become docs
// addresses; any other repository file links to its source on GitHub; other sites open in a
// new tab. Raw HTML in a source is never rendered. Pure.
import { escapeMarkup } from '@gladoffice/platform/escape'
import { Marked, marked, type Token, type Tokens } from 'marked'

/** the block kinds a translator translates; everything else (code, rules, space) is kept */
const PROSE = new Set(['heading', 'paragraph', 'list', 'table', 'blockquote'])

/** the GladOffice repository, where a source file that is no docs page is linked */
export const REPOSITORY = 'https://github.com/gladoffice/gladoffice/blob/main/'

/** A source's blocks: its tokens, the SPDX comment and other raw HTML dropped. */
const blocksOf = (markdown: string): Token[] =>
  marked.lexer(markdown).filter((t) => t.type !== 'html')

/** The prose units of a Markdown source, in order: each block's text as written. */
export function markdownUnits(markdown: string): string[] {
  return blocksOf(markdown)
    .filter((t) => PROSE.has(t.type))
    .map((t) => t.raw.trim())
}

/**
 * A source's code blocks in order, each with the file name of the paragraph just before it
 * when that paragraph is only a name in code (`` `document.json`: ``), else ''.
 */
export function codeBlocks(markdown: string): { label: string; text: string }[] {
  const out: { label: string; text: string }[] = []
  let label = ''
  for (const token of blocksOf(markdown)) {
    if (token.type === 'space') continue
    if (token.type === 'code') {
      out.push({ label, text: (token as Tokens.Code).text })
      label = ''
    } else label = /^`([^`\s]+)`:$/.exec(token.raw.trim())?.[1] ?? ''
  }
  return out
}

/** a heading's anchor: lower case, letters, digits and dashes */
export const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/<[^>]*>|`/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')

interface Rendered {
  html: string
  /** the first level-1 heading's text, which the page shows as its title */
  title: string
  /** the level-2 headings, for the page's contents */
  toc: { id: string; text: string }[]
}

/**
 * A Markdown source as HTML. `translate` gives a unit's text in the page's language (the unit
 * itself in English); `link` maps a link target to its address (or undefined to keep it).
 * The first level-1 heading becomes `title` and is left out of the body; headings take ids.
 */
export function renderMarkdown(
  markdown: string,
  translate: (unit: string) => string,
  link: (href: string) => { href: string; external: boolean },
  options: { shift?: number } = {},
): Rendered {
  let title = ''
  const toc: Rendered['toc'] = []
  const used = new Set<string>()
  const source = blocksOf(markdown)
    .map((t) => (PROSE.has(t.type) ? `${translate(t.raw.trim())}\n\n` : t.raw))
    .join('')
  const renderer = new Marked({
    renderer: {
      heading(token: Tokens.Heading) {
        const inner = this.parser.parseInline(token.tokens)
        const text = inner.replace(/<[^>]*>/g, '')
        if (token.depth === 1 && !title) {
          title = text
          return ''
        }
        let id = slug(text) || 'section'
        for (let n = 2; used.has(id); n++) id = `${slug(text)}-${n}`
        used.add(id)
        const depth = Math.min(6, token.depth + (options.shift ?? 0))
        if (token.depth === 2) toc.push({ id, text })
        return `<h${depth} id="${id}">${inner}</h${depth}>\n`
      },
      link(token: Tokens.Link) {
        const inner = this.parser.parseInline(token.tokens)
        const target = link(token.href)
        return target.external
          ? `<a href="${escapeMarkup(target.href)}" target="_blank" rel="noopener noreferrer" aria-describedby="site-external-link-hint">${inner}</a>`
          : `<a href="${escapeMarkup(target.href)}">${inner}</a>`
      },
      image(token: Tokens.Image) {
        return escapeMarkup(token.text)
      },
      html(token: Tokens.HTML | Tokens.Tag) {
        return token.text.startsWith('<!--') ? '' : escapeMarkup(token.text)
      },
      code(token: Tokens.Code) {
        const lang = /^[\w-]+$/.test(token.lang ?? '') ? ` data-lang="${token.lang}"` : ''
        return `<pre${lang}><code>${escapeMarkup(token.text)}</code></pre>\n`
      },
      table(token: Tokens.Table) {
        const cells = (row: Tokens.TableCell[], tag: 'th' | 'td') =>
          row.map((cell) => `<${tag}>${this.parser.parseInline(cell.tokens)}</${tag}>`).join('')
        const head = token.header.some((cell) => cell.text.trim())
          ? `<thead><tr>${cells(token.header, 'th')}</tr></thead>`
          : ''
        const body = token.rows.map((row) => `<tr>${cells(row, 'td')}</tr>`).join('')
        return `<div class="tbl-wrap"><table>${head}<tbody>${body}</tbody></table></div>\n`
      },
    },
  })
  const html = renderer.parse(source, { async: false }) as string
  return { html, title, toc }
}

/** A source's lines, each with its heading depth (0: not a heading; code blocks have none). */
function headings(markdown: string): { line: string; depth: number; text: string }[] {
  let fenced = false
  return markdown.split('\n').map((line) => {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced
    const m = fenced ? null : /^(#{1,6}) (.+)$/.exec(line)
    return { line, depth: m ? m[1]!.length : 0, text: m ? m[2]!.trim() : '' }
  })
}

/** A source cut into its level-2 sections: the text before the first, then each section. */
export function sections(markdown: string): { heading: string; text: string }[] {
  const out: { heading: string; text: string }[] = [{ heading: '', text: '' }]
  for (const h of headings(markdown)) {
    if (h.depth === 2) out.push({ heading: h.text, text: '' })
    out.at(-1)!.text += `${h.line}\n`
  }
  return out
}

/** One level-2 or level-3 section of a source, its heading line included, or ''. */
export function section(markdown: string, heading: string): string {
  const lines = headings(markdown)
  const start = lines.findIndex((h) => (h.depth === 2 || h.depth === 3) && h.text === heading)
  if (start < 0) return ''
  const depth = lines[start]!.depth
  let end = lines.findIndex((h, i) => i > start && h.depth > 0 && h.depth <= depth)
  if (end < 0) end = lines.length
  return lines
    .slice(start, end)
    .map((h) => h.line)
    .join('\n')
}
