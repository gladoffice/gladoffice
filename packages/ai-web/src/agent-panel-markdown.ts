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
type AgentBlock =
  | { kind: 'heading'; level: 1 | 2 | 3; children: AgentInline[] }
  | { kind: 'paragraph'; children: AgentInline[] }
  | { kind: 'list'; ordered: boolean; start: number; items: AgentInline[][] }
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
    const bullet = BULLET.exec(line)
    const numbered = bullet ? null : NUMBERED.exec(line)
    if (bullet || numbered) {
      endParagraph()
      const ordered = !!numbered
      const items: AgentInline[][] = []
      const start = numbered ? Number(numbered[1]) : 1
      for (; i < lines.length; i++) {
        const item = ordered ? NUMBERED.exec(lines[i]!) : BULLET.exec(lines[i]!)
        if (item) items.push(agentInlines(item[ordered ? 2 : 1]!))
        // an indented line continues the item before it, a nested bullet as a bullet line
        else if (/^\s{2,}\S/.test(lines[i]!) && items.length) {
          const nested = BULLET.exec(lines[i]!)
          items[items.length - 1]!.push(
            { kind: 'text', text: nested ? '\n• ' : '\n' },
            ...agentInlines(nested ? nested[1]! : lines[i]!.trim()),
          )
        }
        else break
      }
      i--
      blocks.push({ kind: 'list', ordered, start, items })
      continue
    }
    paragraph.push(line)
  }
  endParagraph()
  return blocks
}
