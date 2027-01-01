// SPDX-License-Identifier: Apache-2.0
// Markdown for a visual editor, without losing what it cannot show: such a block stays its source
// (docs/spec/site-content.md, 4).
import type { JSONContent } from '@tiptap/core'
import { Marked, type Token } from 'marked'
import { serializeMarkdown, withSource, type SourceBlock } from '@gladoffice/markdown-docx'
import {
  assertMarkdownWithinLimits,
  parseMarkdownOffThread,
} from '@gladoffice/markdown-docx/off-thread'

/** the node of a block that is edited as its source, in `attrs.text` */
export const SOURCE = 'markdownSource'

export interface RichText {
  /** the shared Markdown schema's document, with `markdownSource` nodes */
  document: JSONContent
  /** what a save needs of the text as it was read */
  was: { text: string; blocks?: SourceBlock; sources: string[] }
}

// a paragraph that stands for a source while the Markdown is read and written; private signs, so
// that no text of a person reads as one
const standIn = (i: number) => `\ue000${i}\ue001`
const STAND_INS = /\ue000(\d+)\ue001/g
const PRIVATE = /[\ue000\ue001]/

/** what other readers of the site give a meaning to: footnotes, template tags, directives, alerts, links
 * of wikis, formulas inside a line */
const FOREIGN =
  /\[\[|\$\$.+\$\$|\[\^|\{\{|\{%|^\s*:::|^\s*(?:>\s*)*\[!\w+\]|^(?:import|export)\s.*from\s/m

/** `{a < b}` of MDX or `{#my_id}` of a heading: the writer would put a backslash or `&lt;` into it */
const hasExpression = (raw: string) =>
  (raw.replace(/(`+)[^]*?\1/g, '').match(/\{(?:[^{}]|\{[^{}]*\})*\}/g) ?? []).some((each) =>
    /[_*[\]<&\\~]/.test(each),
  )

const reader = new Marked()

function hasHtml(token: Token): boolean {
  if (token.type === 'html') return true
  const inner = [
    ...(('tokens' in token && token.tokens) || []),
    ...(token.type === 'list' ? (token.items as Token[]) : []),
    ...(token.type === 'table'
      ? [...token.header, ...token.rows.flat()].flatMap((cell) => cell.tokens as Token[])
      : []),
  ]
  return inner.some(hasHtml)
}

const isSource = (token: Token) =>
  token.type !== 'code' && token.type !== 'space' && token.type !== 'def'
    ? hasHtml(token) || FOREIGN.test(token.raw) || hasExpression(token.raw)
    : token.type === 'def' && token.raw.startsWith('[^')

const BLANK: JSONContent = { type: 'doc', content: [{ type: 'paragraph' }] }

/** Markdown as a document; it is parsed in a worker where there is one. */
export async function readRichText(text: string): Promise<RichText> {
  assertMarkdownWithinLimits(text)
  if (!text.trim()) return { document: BLANK, was: { text, sources: [] } }
  const markdown = text.replace(/\r\n?/g, '\n')
  const sources: string[] = []
  const keep = (source: string) => standIn(sources.push(source) - 1)
  const tokens = reader.lexer(markdown)
  let shown = ''
  let mixed = false
  // blocks without a blank line between them: a source would run together with its neighbours
  let group: Token[] = []
  for (const token of tokens) {
    group.push(token)
    const raw = group.map((each) => each.raw).join('')
    if (token !== tokens.at(-1) && !/\n[ \t]*\n[ \t]*$/.test(raw)) continue
    const source = group.some(isSource)
    // other blocks need the address a definition gives
    mixed ||= source && group.some((each) => each.type === 'def' && !isSource(each))
    // the line ends stay, for the block after it
    const body = raw.trimEnd()
    shown += source ? keep(body) + raw.slice(body.length) : raw
    group = []
  }
  // marked rebuilds some texts, and definitions alone are no block
  const exact =
    !mixed && tokens.map(({ raw }) => raw).join('') === markdown && !PRIVATE.test(markdown)
  if (exact && tokens.some(({ type }) => type !== 'space' && type !== 'def')) {
    const { source, ...parsed } = await parseMarkdownOffThread(shown)
    const document = framed(parsed)
    const made = withSources(document, sources)
    const kept = made.content?.filter(({ type }) => type === SOURCE).length
    if (source && kept === sources.length)
      return { document: made, was: { text, blocks: withSource(document, source), sources } }
  }
  return {
    document: { type: 'doc', content: [{ type: SOURCE, attrs: { text: markdown } }] },
    was: { text, sources: [] },
  }
}

/** a picture alone in its paragraph comes without it from the parser, and no editor takes it so */
function framed(node: JSONContent): JSONContent {
  if (node.type === 'image') return { type: 'paragraph', content: [node] }
  if (!node.content || /^(?:paragraph|heading)$/.test(node.type!)) return node
  return { ...node, content: node.content.map(framed) }
}

function withSources(document: JSONContent, sources: string[]): JSONContent {
  const content = document.content?.map((node) => {
    const only =
      node.type === 'paragraph' && node.content?.length === 1 ? node.content[0]?.text : undefined
    const [whole, i] = (only && new RegExp(STAND_INS.source).exec(only)) || []
    return whole && whole === only ? { type: SOURCE, attrs: { text: sources[Number(i)] } } : node
  })
  return { ...document, ...(content ? { content } : {}) }
}

/** The document as Markdown: blocks that did not change, and every source, as they were. */
export async function writeRichText(document: JSONContent, { was }: RichText): Promise<string> {
  const sources = [...was.sources]
  const free = new Set(sources.keys())
  const content = (document.content ?? []).map((node) => {
    if (node.type !== SOURCE) return node
    const text = String(node.attrs?.text ?? '')
    let i = [...free].find((each) => sources[each] === text)
    if (i === undefined) i = sources.push(text) - 1
    free.delete(i)
    return { type: 'paragraph', content: [{ type: 'text', text: standIn(i) }] }
  })
  // the writer would take the whole document for an empty one
  if (JSON.stringify(content).includes(`"type":"${SOURCE}"`))
    throw new Error('A source inside of another block has no Markdown.')
  const written = await serializeMarkdown({ ...document, content }, was.blocks)
  const whole = was.blocks ? written : `${written.trimEnd()}\n`
  const text = whole.replace(STAND_INS, (_, i: string) => sources[Number(i)] ?? '')
  const old = was.text.replace(/\r\n?/g, '\n')
  // a text that was made empty is none, also for a field that is required
  return text.trimEnd() === old.trimEnd() ? was.text : text.trim() && text
}
