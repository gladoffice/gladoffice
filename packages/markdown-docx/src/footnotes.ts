// SPDX-License-Identifier: Apache-2.0
// Markdown's footnotes on the way to Word (docs/spec/docs-export-lifecycle.md, Notes). The parser
// would take `[^1]: https://…` for a link's address, so the definitions leave the text first.
import type { JSONContent } from '@tiptap/core'
import type { NoteInfo } from '@gladoffice/docx-engine'

const DEFINITION = /^ {0,3}\[\^([^\]\s]+)\]:[ \t]*(.*)$/
const FENCE = /^[\s>]*(?:(?:[-*+]|\d+[.)])\s+)?(`{3,}(?!.*`)|~{3,})/
const INDENT = /^(?:\s*$| {4}|\t)/
/** a line that starts a block of its own, so it does not go on a note's paragraph */
const BLOCK_START = /^ {0,3}(?:[#>|~*+-]|```|\d+[.)])/

/** The text without its notes' definitions, and the Markdown of each note by its label. */
export function takeFootnotes(markdown: string): { body: string; notes: Map<string, string> } {
  const notes = new Map<string, string>()
  const body: string[] = []
  let fence = ''
  let label = ''
  for (const line of markdown.split(/\r\n?|\n/)) {
    const [, found, first] = (!fence && DEFINITION.exec(line)) || []
    const note = notes.get(label)
    if (found && !notes.has(found)) {
      notes.set((label = found), first!)
      // the paragraphs around it stay apart, by one line: a second would be an empty paragraph
      if (body.at(-1)?.trim()) body.push('')
    } else if (
      note !== undefined &&
      (INDENT.test(line) || !(found || note.endsWith('\n') || BLOCK_START.test(line)))
    ) {
      notes.set(label, `${note}\n${line.replace(INDENT, '')}`)
    } else {
      label = ''
      body.push(line)
      const marks = FENCE.exec(line)?.[1]
      if (!fence) fence = marks ?? ''
      else if (marks?.startsWith(fence) && line.trim().endsWith(marks)) fence = ''
    }
  }
  return { body: body.join('\n'), notes }
}

/**
 * The document with a `noteRef` for each mark of a note, and Word's notes in the marks' order: a
 * second mark has a note of its own, as Word's have. A note without a mark stays text, at the end.
 */
export function placeFootnotes(
  doc: JSONContent,
  notes: ReadonlyMap<string, string>,
  plain: (markdown: string) => string,
): { doc: JSONContent; footnotes?: NoteInfo[] } {
  const footnotes: NoteInfo[] = []
  const unmarked = new Map(notes)
  const walk = (node: JSONContent): JSONContent[] => {
    if (node.type === 'codeBlock' || node.marks?.some((mark) => mark.type === 'code')) return [node]
    if (!node.text) return [node.content ? { ...node, content: node.content.flatMap(walk) } : node]
    return node.text.split(/(\[\^[^\]\s]+\])/).flatMap((text): JSONContent[] => {
      const note = text.startsWith('[^') ? notes.get(text.slice(2, -1)) : undefined
      if (note === undefined) return text ? [{ ...node, text }] : []
      const id = String(footnotes.length + 1)
      footnotes.push({ id, text: plain(note), created: true })
      unmarked.delete(text.slice(2, -1))
      return [{ type: 'noteRef', attrs: { label: id } }]
    })
  }
  const content = (doc.content ?? []).flatMap(walk)
  for (const [label, note] of unmarked)
    content.push({ type: 'paragraph', content: [{ type: 'text', text: `[^${label}]: ${note}` }] })
  return { doc: { ...doc, content }, footnotes: footnotes.length ? footnotes : undefined }
}
