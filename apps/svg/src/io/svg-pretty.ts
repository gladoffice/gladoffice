// SPDX-License-Identifier: Apache-2.0
/**
 * The saved artwork laid out for git (docs/spec/svg-editor.md, Git-friendly layout): one
 * element per line, two spaces of indent per level, LF, no trailing spaces, a final newline.
 * Attributes stay in their order; a line break inside a value becomes a space (what XML
 * reads it as). The content of a text-bearing element (text, style, script, title, desc,
 * foreignObject, metadata, `xml:space`, or any element holding text) is written exactly as
 * it is, so no whitespace that matters changes. Whitespace between the elements of a
 * container renders nothing and is dropped, so the layout is the same however the input was
 * indented. Markup it cannot read is returned as it is.
 */

const VERBATIM = new Set([
  'text',
  'tspan',
  'textPath',
  'style',
  'script',
  'title',
  'desc',
  'foreignObject',
  'metadata',
])

interface Element {
  kind: 'element'
  name: string
  /** the start tag, attribute whitespace normalised */
  start: string
  selfClosing: boolean
  children: Item[]
  /** the source between the start tag and the end tag */
  inner: string
  end: string
}
type Item = Element | { kind: 'other'; text: string }

/** the start tag with single spaces between attributes and no line break inside a value */
function normaliseStart(tag: string): string {
  let out = ''
  let quote = ''
  let space = false
  // XML reads a CRLF or CR as LF, and a line break or tab inside a value as a space
  for (const c of tag.replace(/\r\n?/g, '\n')) {
    if (quote) {
      out += c === '\n' || c === '\r' || c === '\t' ? ' ' : c
      if (c === quote) quote = ''
    } else if (/\s/.test(c)) space = true
    else {
      // no space around `=` or before the end of the tag
      if (space && c !== '=' && c !== '/' && c !== '>' && !out.endsWith('=')) out += ' '
      space = false
      if (c === '"' || c === "'") quote = c
      out += c
    }
  }
  return out
}

/** the end of the tag starting at `from` (quotes respected), or -1 */
function tagEnd(source: string, from: number): number {
  let quote = ''
  for (let i = from + 1; i < source.length; i += 1) {
    const c = source[i]!
    if (quote) {
      if (c === quote) quote = ''
    } else if (c === '"' || c === "'") quote = c
    else if (c === '>') return i
  }
  return -1
}

function parse(source: string): Item[] | null {
  const root: Item[] = []
  const stack: { element: Element; innerStart: number }[] = []
  const siblings = () => (stack.length ? stack[stack.length - 1]!.element.children : root)
  let i = 0
  while (i < source.length) {
    if (source[i] !== '<') {
      const next = source.indexOf('<', i)
      const end = next < 0 ? source.length : next
      siblings().push({ kind: 'other', text: source.slice(i, end) })
      i = end
      continue
    }
    const special = (open: string, close: string) => {
      if (!source.startsWith(open, i)) return false
      const end = source.indexOf(close, i + open.length)
      if (end < 0) return false
      siblings().push({ kind: 'other', text: source.slice(i, end + close.length) })
      i = end + close.length
      return true
    }
    if (special('<!--', '-->') || special('<![CDATA[', ']]>') || special('<?', '?>')) continue
    if (source.startsWith('<!', i)) {
      const end = tagEnd(source, i)
      if (end < 0) return null
      siblings().push({ kind: 'other', text: source.slice(i, end + 1) })
      i = end + 1
      continue
    }
    const end = tagEnd(source, i)
    if (end < 0) return null
    const tag = source.slice(i, end + 1)
    if (tag.startsWith('</')) {
      const open = stack.pop()
      const name = tag.slice(2, -1).trim()
      if (!open || open.element.name !== name) return null
      open.element.inner = source.slice(open.innerStart, i)
      open.element.end = `</${name}>`
      i = end + 1
      continue
    }
    const start = normaliseStart(tag)
    const name = start.slice(1).split(/[\s/>]/, 1)[0]!
    const element: Element = {
      kind: 'element',
      name,
      start,
      selfClosing: start.endsWith('/>'),
      children: [],
      inner: '',
      end: '',
    }
    siblings().push(element)
    if (!element.selfClosing) stack.push({ element, innerStart: end + 1 })
    i = end + 1
  }
  return stack.length ? null : root
}

/** true when the element's content is written as it is */
function verbatim(element: Element): boolean {
  const local = element.name.slice(element.name.indexOf(':') + 1)
  return (
    VERBATIM.has(local) ||
    /\sxml:space=/.test(element.start) ||
    element.children.some((child) => child.kind === 'other' && child.text.trim() !== '' && !child.text.startsWith('<!--'))
  )
}

function print(items: Item[], indent: string, lines: string[]): void {
  for (const item of items) {
    if (item.kind === 'other') {
      const text = item.text.trim()
      if (text) lines.push(indent + text)
      continue
    }
    if (item.selfClosing) lines.push(indent + item.start)
    else if (verbatim(item) || item.children.every((child) => child.kind === 'other' && !child.text.trim()))
      lines.push(indent + item.start + (verbatim(item) ? item.inner : '') + item.end)
    else {
      lines.push(indent + item.start)
      print(item.children, `${indent}  `, lines)
      lines.push(indent + item.end)
    }
  }
}

/** The markup laid out one element per line, ending in a newline. */
export function prettySvg(markup: string): string {
  const items = parse(markup)
  if (!items) return markup.endsWith('\n') ? markup : `${markup}\n`
  const lines: string[] = []
  print(items, '', lines)
  return `${lines.join('\n')}\n`
}
