// SPDX-License-Identifier: Apache-2.0
/**
 * The markdown subset the dock renders in an answer (docs/spec/ai.md, Agent panel):
 * headings, paragraphs, bulleted and numbered lists, tables, code, bold, italic and
 * inline code, and links only for the trusted citation schemes. Everything else stays
 * text: the result is data for the panel's template, never HTML.
 */
export type AgentInline =
  | { kind: 'text'; text: string }
  | { kind: 'strong' | 'em'; children: AgentInline[] }
  | { kind: 'code'; text: string }
  | { kind: 'link'; label: string; href: string }
/** A list item: its text and, for a nested list under it, that list. */
export interface AgentListItem {
  content: AgentInline[]
  list?: AgentList
}
export type AgentList = { kind: 'list'; ordered: boolean; start: number; items: AgentListItem[] }
type AgentBlock =
  | { kind: 'heading'; level: 1 | 2 | 3; children: AgentInline[] }
  | { kind: 'paragraph'; children: AgentInline[] }
  | AgentList
  | { kind: 'code'; text: string }
  | { kind: 'table'; header: AgentInline[][]; rows: AgentInline[][][] }

/** Embedding and override controls that could reorder what the user reads (Trojan Source). */
const BIDI_CONTROLS = /[‪-‮⁦-⁩]/g
export const stripBidiControls = (text: string): string => text.replace(BIDI_CONTROLS, '')

const CITATION =
  /\[([^\]\n]{1,200})\]\(((?:docnav:\/\/block\/\d{1,6})|(?:pagenav:\/\/[1-9]\d{0,5})|(?:sheetnav:\/\/[^)\s]{1,200}))\)/y

/** Inline markup of one block's text; a marker without its closing partner stays text. */
export function agentInlines(text: string): AgentInline[] {
  const out: AgentInline[] = []
  let plain = ''
  // a delimiter with no closer later in the text never gets one: stop looking (linear)
  const exhausted = new Set<string>()
  const flush = () => {
    if (plain) out.push({ kind: 'text', text: plain })
    plain = ''
  }
  let i = 0
  while (i < text.length) {
    const char = text[i]!
    // an escaped marker is the character itself (`\[x\](docnav://…)` is no citation)
    if (char === '\\' && /[[\]*`_\\]/.test(text[i + 1] ?? '')) {
      plain += text[i + 1]
      i += 2
      continue
    }
    if (char === '[') {
      CITATION.lastIndex = i
      const match = CITATION.exec(text)
      if (match) {
        flush()
        out.push({ kind: 'link', label: match[1]!, href: match[2]! })
        i += match[0].length
        continue
      }
    } else if (char === '`' && !exhausted.has('`')) {
      const end = text.indexOf('`', i + 1)
      if (end < 0) exhausted.add('`')
      else if (end > i + 1) {
        flush()
        out.push({ kind: 'code', text: text.slice(i + 1, end) })
        i = end + 1
        continue
      }
    } else if (char === '*' && text[i + 1] === '*' && !exhausted.has('**')) {
      const end = text.indexOf('**', i + 2)
      if (end < 0) exhausted.add('**')
      else if (end > i + 2 && text[i + 2] !== ' ') {
        flush()
        out.push({ kind: 'strong', children: agentInlines(text.slice(i + 2, end)) })
        i = end + 2
        continue
      }
    } else if (char === '*' && text[i + 1] !== ' ' && text[i + 1] !== '*') {
      const end = exhausted.has('*') ? -1 : text.indexOf('*', i + 1)
      if (end < 0) exhausted.add('*')
      else if (end > i + 1 && text[end - 1] !== ' ' && text[end + 1] !== '*') {
        flush()
        out.push({ kind: 'em', children: agentInlines(text.slice(i + 1, end)) })
        i = end + 1
        continue
      }
    }
    plain += char
    i++
  }
  flush()
  return out
}

const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/
const BULLET = /^\s*[-*+•]\s+(.*)$/
const NUMBERED = /^\s*(\d{1,6})[.)]\s+(.*)$/
const FENCE = /^\s{0,3}(```|~~~)/
const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/
const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => agentInlines(cell.trim()))

/** The indent of a line in columns, a tab as four. */
const indentOf = (line: string) => {
  let width = 0
  for (const char of line) {
    if (char === ' ') width++
    else if (char === '\t') width += 4
    else break
  }
  return width
}
/**
 * The list that starts at `lines[from]` and the index after it. A marker line indented
 * two or more columns past the list's own starts a list nested in the item before it; an
 * indented line without a marker continues that item; anything else ends the list.
 */
function parseList(lines: readonly string[], from: number): [AgentList, number] {
  const first = lines[from]!
  const indent = indentOf(first)
  const ordered = !BULLET.test(first)
  const list: AgentList = {
    kind: 'list',
    ordered,
    start: ordered ? Number(NUMBERED.exec(first)![1]) : 1,
    items: [],
  }
  let i = from
  while (i < lines.length) {
    const line = lines[i]!
    if (!line.trim()) break
    const lineIndent = indentOf(line)
    const bullet = BULLET.exec(line)
    const numbered = bullet ? null : NUMBERED.exec(line)
    const last = list.items[list.items.length - 1]
    if ((bullet || numbered) && lineIndent < indent + 2) {
      if (lineIndent < indent || !!numbered !== ordered) break
      list.items.push({ content: agentInlines((bullet ?? numbered)![bullet ? 1 : 2]!) })
      i++
    } else if ((bullet || numbered) && last) {
      const [nested, next] = parseList(lines, i)
      if (last.list && last.list.ordered === nested.ordered) last.list.items.push(...nested.items)
      else last.list = nested
      i = next
    } else if (last && lineIndent >= 2 && lineIndent > indent) {
      // continuation text of the item; after a nested list it continues the nested item
      const target = last.list?.items[last.list.items.length - 1] ?? last
      target.content.push({ kind: 'text', text: '\n' }, ...agentInlines(line.trim()))
      i++
    } else break
  }
  return [list, i]
}

/** The blocks of an answer. Bidi controls are removed before anything else. */
export function agentMarkdown(source: string): AgentBlock[] {
  const lines = stripBidiControls(source).replace(/\r\n?/g, '\n').split('\n')
  const blocks: AgentBlock[] = []
  let paragraph: string[] = []
  const endParagraph = () => {
    if (paragraph.length)
      blocks.push({ kind: 'paragraph', children: agentInlines(paragraph.join('\n')) })
    paragraph = []
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const fence = FENCE.exec(line)
    if (fence) {
      endParagraph()
      const code: string[] = []
      while (++i < lines.length && !lines[i]!.trimStart().startsWith(fence[1]!))
        code.push(lines[i]!)
      blocks.push({ kind: 'code', text: code.join('\n') })
      continue
    }
    if (!line.trim()) {
      endParagraph()
      continue
    }
    const heading = HEADING.exec(line)
    if (heading) {
      endParagraph()
      const level = Math.min(3, heading[1]!.length) as 1 | 2 | 3
      blocks.push({ kind: 'heading', level, children: agentInlines(heading[2]!) })
      continue
    }
    if (line.includes('|') && TABLE_RULE.test(lines[i + 1] ?? '') && lines[i + 1]!.includes('-')) {
      endParagraph()
      const header = cells(line)
      const rows: AgentInline[][][] = []
      i += 2
      while (i < lines.length && lines[i]!.includes('|') && lines[i]!.trim())
        rows.push(cells(lines[i++]!))
      i--
      blocks.push({ kind: 'table', header, rows })
      continue
    }
    if (BULLET.test(line) || NUMBERED.test(line)) {
      endParagraph()
      const [list, next] = parseList(lines, i)
      blocks.push(list)
      i = next - 1
      continue
    }
    paragraph.push(line)
  }
  endParagraph()
  return blocks
}
