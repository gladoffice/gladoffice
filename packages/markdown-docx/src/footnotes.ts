// SPDX-License-Identifier: Apache-2.0
// Markdown's footnotes on the way to Word (docs/spec/docs-export-lifecycle.md, Notes).
import type { JSONContent } from '@tiptap/core'
import type { NoteInfo } from '@gladoffice/docx-engine'
import type { TokenizerExtension } from 'marked'

const LABEL = '\\[\\^([^\\]\\s]+)\\]'
export const NOTE_MARK = new RegExp(`^${LABEL}`)
/** the text may begin after an empty line, indented as every further block of a note */
const DEFINITION = new RegExp(`^ {0,3}${LABEL}:[ \\t]*(?:\\n(?:[ \\t]*\\n)+(?: {4}|\\t)(?=\\S))?`)
const NEXT_DEFINITION = new RegExp(`\\n(?= {0,3}${LABEL}:)`)
/** the lines of a paragraph before a definition; never past the paragraph: it is asked at each */
const PARAGRAPH_PART = new RegExp(`^.*\\n(?:.+\\n)*?(?= {0,3}${LABEL}:)`)

/** `[^1]: …` holds blocks as a list item does, so what belongs to it is what marked reads into one. */
export const footnoteReader: TokenizerExtension = {
  name: 'footnote',
  level: 'block',
  start: (src) => PARAGRAPH_PART.exec(src)?.[0].length,
  tokenizer(src) {
    const [opening, label] = DEFINITION.exec(src) ?? []
    const rest = opening && src.slice(opening.length).split(NEXT_DEFINITION, 1)[0]
    // four wide, as a definition's further blocks are indented; `- ---` would be a rule
    const bullet = '1.  '
    const item = opening && this.lexer.options.tokenizer!.list(bullet + rest)?.items[0]
    if (!item) return
    const length = opening.length + Math.max(item.raw.length - bullet.length, 0)
    const box = item.task ? `[${item.checked ? 'x' : ' '}] ` : ''
    const tokens = this.lexer.blockTokens(box + item.text, [])
    return { type: 'footnote', raw: src.slice(0, length), label, tokens }
  },
}

/**
 * The document with a `noteRef` for each mark of a note, and Word's notes in the marks' order: a
 * second mark has a note of its own, as Word's have. A note without a mark stays text, at the end.
 */
export function placeFootnotes(
  doc: JSONContent,
  plain: (note: JSONContent) => string,
): { doc: JSONContent; footnotes?: NoteInfo[] } {
  const footnotes: NoteInfo[] = []
  const notes: JSONContent[] = []
  const marked = new Set<JSONContent>()
  const inside = (node: JSONContent, change: (child: JSONContent) => JSONContent[]) =>
    node.content ? { ...node, content: node.content.flatMap(change) } : node
  const take = (node: JSONContent): JSONContent[] => {
    if (node.type !== 'footnote') return [inside(node, take)]
    notes.push(node)
    return []
  }
  const name = (node: JSONContent) => String(node.attrs?.label).toLowerCase()
  const place = (node: JSONContent): JSONContent[] => {
    if (node.type !== 'noteRef') return [inside(node, place)]
    const note = notes.find((each) => name(each) === name(node))
    if (!note) return [{ type: 'text', text: `[^${node.attrs?.label}]`, marks: node.marks }]
    marked.add(note)
    const id = String(footnotes.length + 1)
    footnotes.push({ id, text: plain(note), created: true })
    return [{ type: 'noteRef', attrs: { label: id } }]
  }
  const body = inside(inside(doc, take), place)
  for (const note of notes.filter((each) => !marked.has(each))) {
    const text = { type: 'text', text: `[^${note.attrs?.label}]: ` }
    const blocks = inside(note, place).content ?? []
    const words = blocks[0]?.type === 'paragraph' ? blocks.shift()!.content : undefined
    body.content!.push({ type: 'paragraph', content: [text, ...(words ?? [])] }, ...blocks)
  }
  return { doc: body, footnotes: footnotes.length ? footnotes : undefined }
}
