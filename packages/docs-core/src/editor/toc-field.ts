// SPDX-License-Identifier: Apache-2.0
// What the document's contents fields list, for Update Table (references.ts) and for the page
// numbers of a new layout (docs/spec/docs-references-ui.md).
// the type of editor.storage.listNumbering, also for a package that reads this file without the extensions
import type {} from './extensions/block-nodes'
import { bookmarkRanges, bookmarkNames } from './bookmarks'
import type { Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import {
  decodeEntities,
  parseFieldInstruction,
  type Block,
  type FieldDisplay,
  type TocEntry,
} from '@gladoffice/docx-engine'
import { collectHeadings, visibleText } from './headings'

/** a field's switches with their arguments ('' without one); Word needs no space before those */
const switchesOf = (instruction: string) =>
  new Map(
    parseFieldInstruction(instruction.replace(/\\[a-z](?=\S)/gi, '$& ')).switches.map((s) => [
      s.name.toLowerCase(),
      s.arg ?? '',
    ]),
  )
/** what a contents field lists: its heading levels (\o, \u) and named styles (\t), without a
 *  page number on the levels of \n; null when those levels cannot be read */
function tocSources(switches: Map<string, string>) {
  const levels = (name: string) => {
    const range = /^\s*(\d)\s*-\s*(\d)\s*$/.exec(switches.get(name) ?? '')
    return range && ((level: number) => level >= Number(range[1]) && level <= Number(range[2]))
  }
  const named = (switches.get('t') ?? '').split(/[,;]/)
  const levelOf = new Map<string, number>()
  for (let i = 0; i + 1 < named.length; i += 2)
    levelOf.set(named[i]!.trim().toLowerCase(), Number(named[i + 1]) || 1)
  const has = (...names: string[]) => names.some((name) => switches.has(name))
  const headings = has('o', 'u') || !has('t', 'f', 'l')
  const listed = levels('o')
  const noPage = switches.get('n') ? levels('n') : () => has('n')
  return (
    noPage && { levelOf, noPage, takes: (level: number) => headings && (listed?.(level) ?? true) }
  )
}
/** Paragraph anchors and passthrough blocks still take their ends from the file. */
function bookmarkedBlocks(doc: PmNode, blocks: Block[], bookmark: string) {
  const same = (name: string) => name.toLowerCase() === bookmark.trim().toLowerCase()
  const value = (tag: string, name: string) =>
    decodeEntities(new RegExp(`\\sw:${name}=["']([^"']*)`).exec(tag)?.[1] ?? '')
  const hasText = (xml: string) => /<w:t[\s>]/.test(xml)
  const inside = new Map<number, boolean>()
  const range = [...bookmarkRanges(doc)].find(([name]) => same(name))?.[1]
  if (range?.inline) {
    doc.forEach((node, pos) => {
      const end = pos + node.nodeSize - 1
      if (pos < range.to && end > range.from)
        inside.set(pos, pos + 1 >= range.from && end <= range.to)
    })
    return inside
  }
  let id: string | undefined
  let ended = false
  doc.forEach((node, pos) => {
    if (ended) return
    const own = bookmarkNames(node).some(same)
    const open = id !== undefined
    // in a content control a mark may stand beside the paragraph, where the editor has none
    if (!open && node.isTextblock && !own && !node.attrs.sdtShell) return
    const xml = xmlOfNode(node, blocks)
    const tags = [...xml.matchAll(/<w:bookmark(Start|End)\s[^>]*>/g)]
    const start = open ? null : tags.find((m) => m[1] === 'Start' && same(value(m[0], 'name')))
    if (start) id = value(start[0], 'id')
    const end = tags.find((m) => m[1] === 'End' && value(m[0], 'id') === id)
    ended = id === undefined ? own : !!end
    const [from, to] = [start?.index ?? 0, end?.index ?? xml.length]
    if (id === undefined ? own : (open && !end) || hasText(xml.slice(from, to)))
      inside.set(pos, !hasText(xml.slice(0, from)) && !hasText(xml.slice(to)))
  })
  return ended ? inside : null
}
/** the entries with the position of the paragraph each lists; null when the instruction names
 *  blocks or levels that cannot be told */
export function collectTocEntries(
  editor: Editor,
  headingPages?: () => number[] | null,
  instruction = '',
  blocks: Block[] = [],
): (TocEntry & { pos: number })[] | null {
  const { doc } = editor.state
  const switches = switchesOf(instruction)
  const sources = tocSources(switches)
  const bookmark = switches.get('b')
  const inside = bookmark === undefined ? undefined : bookmarkedBlocks(doc, blocks, bookmark)
  if (!sources || inside === null) return null
  const { levelOf, takes, noPage } = sources
  const styles = editor.storage.listNumbering?.styles
  const headings = collectHeadings(doc, styles)
  const pages = headingPages?.()
  const paged = pages?.length === headings.length
  const indexOf = new Map(headings.map((heading, index) => [heading.pos, index]))
  // a localised Word names its own styles ("Überschrift 1"): the headings of that level then
  const names = new Set([...(styles?.values() ?? [])].map((style) => style.name.toLowerCase()))
  const unnamed = new Set([...levelOf].flatMap(([name, level]) => (names.has(name) ? [] : [level])))
  const entries: (TocEntry & { pos: number })[] = []
  let cut = false
  doc.forEach((node, pos) => {
    if (inside && !inside.has(pos)) return
    const index = indexOf.get(pos) ?? -1
    const own = headings[index]?.level
    const style = styles?.get(String(node.attrs.styleId))?.name.toLowerCase() ?? ''
    const level = levelOf.get(style) ?? (own && (takes(own) || unnamed.has(own)) ? own : undefined)
    // the list keeps its words when a tracked deletion in the heading is accepted
    const text = visibleText(node, false)
    if (level === undefined || !text.trim()) return
    cut ||= inside?.get(pos) === false
    entries.push({
      level,
      text,
      pos,
      ...(noPage(level) ? { noPage: true } : paged && own ? { pageNo: pages![index] } : {}),
    })
  })
  return cut ? null : entries
}
/** the instruction of the contents field that begins in `xml`; a list of captions (\c, \a) is none */
function tocInstruction(xml: string): string | null {
  const at = xml.search(/<w:instrText[^>]*>\s*TOC[\s\\]/)
  if (at < 0) return null
  const code = xml.slice(at).split(/w:fldCharType=["'](?:separate|end)/)[0]!
  const parts = [...code.matchAll(/<w:instrText[^>]*>([^<]*)</g)].map((m) => decodeEntities(m[1]!))
  const instruction = parts.join('')
  return /\\[ac]/i.test(instruction.replace(/"[^"]*"/g, '')) ? null : instruction
}
export function xmlOfNode(node: { attrs: Record<string, unknown> }, blocks: Block[]): string {
  if (node.attrs.genXml) return String(node.attrs.genXml)
  const index = node.attrs.docxIndex as number | null | undefined
  if (index === null || index === undefined) return ''
  // a layout asks for every block of a long file: nearly all stand at their index
  const block = blocks[index]
  const own = block?.docxIndex === index ? block : blocks.find((b) => b.docxIndex === index)
  return own?.originalXml ?? ''
}
/** what a contents line shows before its page number: the chapter's number and a separator (\s, \d) */
export function chapterOf(line: PmNode, blocks: Block[]): string {
  const [before, page] = xmlOfNode(line, blocks).split(/<w:instrText[^>]*>\s*PAGEREF\s/)
  const afterTabs = before!.split(/<w:tab\s*\/>/)
  if (page === undefined || afterTabs.length < 2) return ''
  const texts = [...afterTabs.at(-1)!.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)</g)]
  const chapter = decodeEntities(texts.map((m) => m[1]!).join('')).trimStart()
  return line.attrs.fieldDisplay.right?.startsWith(chapter) ? chapter : ''
}
/** the document's tables of contents, with the XML of the blocks each takes */
export function tocTables(doc: PmNode, blocks: Block[]) {
  const tables: { instruction: string; from: number; to: number; region: string[] }[] = []
  let open: (typeof tables)[number] | undefined
  let depth = 0
  doc.forEach((node, from) => {
    if (!open && node.type.name !== 'docProtected') return
    const xml = xmlOfNode(node, blocks)
    if (!open) {
      const instruction = tocInstruction(xml)
      if (instruction === null) return
      open = { instruction, from, to: from, region: [] }
      depth = 0
    }
    open.region.push(xml)
    depth += (xml.match(/w:fldCharType="begin"/g) ?? []).length
    depth -= (xml.match(/w:fldCharType="end"/g) ?? []).length
    if (depth > 0) return
    tables.push({ ...open, to: from + node.nodeSize })
    open = undefined
  })
  return tables
}
/**
 * The position of the block each contents line names, by the line's own: the one with the
 * bookmark of its link, else, in a table without links, the paragraph its field lists under that
 * title and level, in order. A line that shows no page number has none; insertToc's, which have
 * no link, wait for their first one unless their field's \n says that they show none.
 */
export function tocTargets(editor: Editor, blocks: Block[]): Map<number, number> {
  const { doc } = editor.state
  const lines: { pos: number; field: FieldDisplay }[] = []
  doc.forEach((node, pos) => {
    const field = node.attrs.fieldDisplay as FieldDisplay | null
    if (field?.kind === 'tocLine') lines.push({ pos, field })
  })
  const targets = new Map<number, number>()
  if (!lines.length) return targets
  const anchors = new Map<string, number>()
  let names: string[] = []
  if (lines.some(({ field }) => field.anchor))
    doc.forEach((node, pos) => {
      const xml = node.isTextblock ? '' : xmlOfNode(node, blocks)
      const starts = xml.matchAll(/<w:bookmarkStart\b[^>]*\bw:name="([^"]+)"/g)
      names.push(
        ...bookmarkNames(node),
        ...node.children.flatMap(bookmarkNames),
        ...[...starts].map((m) => m[1]!),
      )
      // a bookmark that starts between paragraphs is of the next one
      if (node.attrs.invisibleMarker) return
      for (const name of names.map(decodeEntities)) if (!anchors.has(name)) anchors.set(name, pos)
      names = []
    })
  for (const { pos, field } of lines) {
    const target = anchors.get(decodeEntities(field.anchor ?? ''))
    if (target !== undefined && field.right) targets.set(pos, target)
  }
  if (lines.every(({ field }) => field.anchor)) return targets
  for (const { instruction, from, to } of tocTables(doc, blocks)) {
    const own = lines.filter(({ pos }) => pos >= from && pos < to)
    if (own.some(({ field }) => field.anchor)) continue
    const left = collectTocEntries(editor, undefined, instruction, blocks) ?? []
    for (const { pos, field } of own) {
      const at = left.findIndex(
        ({ text, level }) =>
          text.trim() === field.left?.trim() && (!field.level || level === field.level),
      )
      const [entry] = at < 0 ? [] : left.splice(at, 1)
      if (entry && !entry.noPage) targets.set(pos, entry.pos)
    }
  }
  return targets
}
