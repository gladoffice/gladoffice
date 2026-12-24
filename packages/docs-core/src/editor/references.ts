// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor, JSONContent } from '@tiptap/core'
import {
  bibliographyEntries,
  citationText,
  decodeEntities,
  generateCaptionXml,
  generateIndexFieldXml,
  generateTocFieldXml,
  type Block,
  type SourceInfo,
  type TocEntry,
} from '@gladoffice/docx-engine'
import { htmlLang } from '@gladoffice/i18n'
import type { Lang } from '@gladoffice/i18n'
import type { TFunc } from '../i18n/locale'
import { collectHeadings } from './headings'

// The References tab's commands (the ribbon, the in-app agent's reference tools and the CLI's
// docs apply ops share them). An insertion goes at the selection, or at `at` when given.

export const SOURCE_TYPES = [
  { key: 'Book', nameKey: 'ribbonSourceBook' },
  { key: 'JournalArticle', nameKey: 'ribbonSourceJournal' },
  { key: 'InternetSite', nameKey: 'ribbonSourceWebsite' },
  { key: 'Report', nameKey: 'ribbonSourceReport' },
  { key: 'Misc', nameKey: 'ribbonSourceMisc' },
] as const

function insertAt(editor: Editor, content: JSONContent | JSONContent[], at?: number) {
  const chain = editor.chain().focus()
  ;(at === undefined ? chain.insertContent(content) : chain.insertContentAt(at, content)).run()
}

/** a field's switches with their arguments, quoted or bare ('' without one) */
const switchesOf = (instruction: string) =>
  new Map(
    [...instruction.matchAll(/\\([a-z])\s*(?:"([^"]*)"|([^\s\\"]+))?/gi)].map((m) => [
      m[1]!.toLowerCase(),
      m[2] ?? m[3] ?? '',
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
/** the top-level blocks with text inside a bookmark, by position, and whether all their text is;
 *  null when its start or end is not found. The editor knows where a bookmark starts only, so
 *  the opened file's XML says where it ends; one made since then holds its paragraph. */
function bookmarkedBlocks(editor: Editor, blocks: Block[], bookmark: string) {
  const same = (name: string) => name.toLowerCase() === bookmark.trim().toLowerCase()
  const value = (tag: string, name: string) =>
    decodeEntities(new RegExp(`\\sw:${name}=["']([^"']*)`).exec(tag)?.[1] ?? '')
  const hasText = (xml: string) => /<w:t[\s>]/.test(xml)
  const inside = new Map<number, boolean>()
  let id: string | undefined
  let ended = false
  editor.state.doc.forEach((node, pos) => {
    if (ended) return
    const { bookmarks, hiddenBookmarks } = node.attrs
    const own = [...(bookmarks ?? []), ...(hiddenBookmarks ?? [])].some(same)
    const open = id !== undefined
    if (!open && node.isTextblock && !own) return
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
/** null when the instruction names blocks or levels that cannot be told */
function collectTocEntries(
  editor: Editor,
  headingPages?: () => number[] | null,
  instruction = '',
  blocks: Block[] = [],
): TocEntry[] | null {
  const switches = switchesOf(instruction)
  const sources = tocSources(switches)
  const bookmark = switches.get('b')
  const inside = bookmark === undefined ? undefined : bookmarkedBlocks(editor, blocks, bookmark)
  if (!sources || inside === null) return null
  const { levelOf, takes, noPage } = sources
  const { doc } = editor.state
  const styles = editor.storage.listNumbering?.styles
  const headings = collectHeadings(doc, styles)
  const pages = headingPages?.()
  const paged = pages?.length === headings.length
  const indexOf = new Map(headings.map((heading, index) => [heading.pos, index]))
  // a localised Word names its own styles ("Überschrift 1"): the headings of that level then
  const names = new Set([...(styles?.values() ?? [])].map((style) => style.name.toLowerCase()))
  const unnamed = new Set([...levelOf].flatMap(([name, level]) => (names.has(name) ? [] : [level])))
  const entries: TocEntry[] = []
  let cut = false
  doc.forEach((node, pos) => {
    if (inside && !inside.has(pos)) return
    const index = indexOf.get(pos) ?? -1
    const own = headings[index]?.level
    const style = styles?.get(String(node.attrs.styleId))?.name.toLowerCase() ?? ''
    const level = levelOf.get(style) ?? (own && (takes(own) || unnamed.has(own)) ? own : undefined)
    if (level === undefined || !node.textContent.trim()) return
    cut ||= inside?.get(pos) === false
    entries.push({
      level,
      text: node.textContent,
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
function tocFieldNodes(
  entries: TocEntry[],
  t: TFunc,
  /** `tab`: the lines' own right tab stop, '' when their style has it */
  field?: { instruction: string; tab?: string },
): JSONContent[] {
  const { instruction: instr, tab } = field ?? {}
  const tabs = tab ? `<w:tabs>${tab}</w:tabs>` : ''
  return generateTocFieldXml(entries, { instr }).map((xml, i) => ({
    type: 'docProtected',
    attrs: {
      docxIndex: null,
      blockType: 'passthrough',
      label: t('ribbonTocFieldLabel'),
      genXml: tab === undefined ? xml : xml.replace(/<w:tabs>.*?<\/w:tabs>/, () => tabs),
      fieldDisplay: {
        kind: 'tocLine',
        left: entries[i]!.text,
        right: entries[i]!.pageNo !== undefined ? String(entries[i]!.pageNo) : '',
        level: entries[i]!.level,
      },
    },
  }))
}
function xmlOfNode(node: { attrs: Record<string, unknown> }, blocks: Block[]): string {
  if (node.attrs.genXml) return String(node.attrs.genXml)
  const index = node.attrs.docxIndex
  return index === null || index === undefined
    ? ''
    : (blocks.find((block) => block.docxIndex === index)?.originalXml ?? '')
}
export function insertReferencesToc(
  editor: Editor,
  t: TFunc,
  headingPages?: () => number[] | null,
) {
  const entries = collectTocEntries(editor, headingPages)
  if (!entries?.length) return 'ribbonTocNoHeadings' as const
  editor.chain().focus().insertContent(tocFieldNodes(entries, t)).run()
}
export function updateReferencesToc(
  editor: Editor,
  blocks: Block[],
  t: TFunc,
  headingPages?: () => number[] | null,
) {
  let instruction: string | null = null
  let region = ''
  let from = -1
  let to = -1
  let keepPageBreak = false
  let depth = 0
  let found = false
  editor.state.doc.forEach((node, offset) => {
    if (found) return
    const xml = xmlOfNode(node, blocks)
    if (from === -1) {
      instruction = tocInstruction(xml)
      if (instruction === null) return
      from = offset
      depth = 0
    }
    region += xml
    depth += (xml.match(/w:fldCharType="begin"/g) ?? []).length
    depth -= (xml.match(/w:fldCharType="end"/g) ?? []).length
    if (depth <= 0) {
      to = offset + node.nodeSize
      keepPageBreak = /<w:br\s[^>]*w:type="page"/.test(xml)
      found = true
    }
  })
  if (instruction === null || !found) return 'ribbonTocNotFound' as const
  const entries = collectTocEntries(editor, headingPages, instruction, blocks)
  if (!entries) return 'ribbonTocFieldUnread' as const
  if (!entries.length) return 'ribbonTocNoHeadings' as const
  // the lines' own right tab stop; none on contents lines: their style has it
  const tab = region.match(/<w:tab\s[^>]*w:val=["']right["'][^>]*\/>/g)?.at(-1)
  const styled = /<w:pStyle\s[^>]*w:val=["']TOC/i.test(region)
  const nodes = tocFieldNodes(entries, t, {
    instruction,
    tab: tab ?? (styled ? '' : undefined),
  })
  if (keepPageBreak)
    nodes.push({
      type: 'docProtected',
      attrs: {
        docxIndex: null,
        blockType: 'passthrough',
        label: t('ribbonPageBreak'),
        genXml: '<w:p><w:r><w:br w:type="page"/></w:r></w:p>',
        fieldDisplay: { kind: 'pageBreak' },
      },
    })
  editor.chain().focus().deleteRange({ from, to }).insertContentAt(from, nodes).run()
}
export function insertReferenceCitation(editor: Editor, source: SourceInfo, at?: number) {
  insertAt(editor, { type: 'text', text: citationText(source) }, at)
}
export function insertReferencesBibliography(
  editor: Editor,
  sources: SourceInfo[],
  t: TFunc,
  at?: number,
) {
  if (!sources.length) return 'ribbonNoSources' as const
  insertAt(
    editor,
    [
      {
        type: 'docHeading',
        attrs: { docxIndex: null, styleId: null, aiChanged: false, level: 1 },
        content: [{ type: 'text', text: t('ribbonBibliographyHeading') }],
      },
      ...bibliographyEntries(sources, 'apa').map((segments) => ({
        type: 'docParagraph',
        attrs: { docxIndex: null, styleId: null, aiChanged: false },
        content: segments.map(({ text, italic }) => ({
          type: 'text',
          text,
          ...(italic ? { marks: [{ type: 'italic' }] } : {}),
        })),
      })),
    ],
    at,
  )
}
export function nextCaptionNumber(editor: Editor, blocks: Block[], label: string): number {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // a label with a space stands in quotes
  const pattern = new RegExp(`SEQ\\s+(?:"${escaped}"|${escaped}[\\s\\\\])`)
  let count = 0
  editor.state.doc.forEach((node) => {
    if (node.type.name === 'docProtected' && pattern.test(xmlOfNode(node, blocks))) count++
  })
  return count + 1
}
export function insertReferenceCaption(
  editor: Editor,
  blocks: Block[],
  label: string,
  text: string,
  t: TFunc,
) {
  const number = nextCaptionNumber(editor, blocks, label)
  const description = text.trim()
  editor
    .chain()
    .focus()
    .insertContent({
      type: 'docProtected',
      attrs: {
        docxIndex: null,
        blockType: 'passthrough',
        label: t('ribbonCaption'),
        genXml: generateCaptionXml(label, number, description),
        fieldDisplay: {
          kind: 'text',
          left: `${label} ${number}${description ? ` ${description}` : ''}`,
        },
      },
    })
    .run()
}
export function insertReferenceIndexMark(editor: Editor, term: string, at: number) {
  if (!term.trim()) return
  editor
    .chain()
    .focus()
    .insertContentAt(Math.min(at, editor.state.doc.content.size), {
      type: 'docXeMark',
      attrs: { term: term.trim() },
    })
    .run()
}
export function insertReferencesIndex(editor: Editor, t: TFunc, lang: Lang, at?: number) {
  const terms: string[] = []
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'docXeMark') terms.push(String(node.attrs.term))
  })
  const unique = [...new Set(terms.map((term) => term.trim()).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, htmlLang(lang)),
  )
  if (!unique.length) return 'ribbonNoIndexEntries' as const
  insertAt(
    editor,
    generateIndexFieldXml(unique).map((xml, i) => ({
      type: 'docProtected',
      attrs: {
        docxIndex: null,
        blockType: 'passthrough',
        label: t('ribbonIndexFieldLabel'),
        genXml: xml,
        fieldDisplay: { kind: 'tocLine', left: unique[i], right: '', level: 1 },
      },
    })),
    at,
  )
}
export function addReferenceSource(
  store: {
    sources: SourceInfo[]
    setSources(next: SourceInfo[]): void
    setSourcesDirty(value: boolean): void
  },
  source: SourceInfo,
) {
  store.setSources([...store.sources, source])
  store.setSourcesDirty(true)
}
export function createReferenceSource(
  sources: SourceInfo[],
  values: Omit<SourceInfo, 'tag'>,
): SourceInfo | null {
  const title = values.title.trim()
  if (!title) return null
  const author = values.author.trim()
  const year = values.year.trim()
  const base = [...(author || title).replace(/[\s,，、]+/g, '')].slice(0, 8).join('') || 'Src'
  let tag = `${base}${year}`
  let n = 1
  while (sources.some((source) => source.tag === tag)) tag = `${base}${year}_${++n}`
  return {
    tag,
    type: values.type,
    author,
    title,
    year,
    ...(values.publisher?.trim() ? { publisher: values.publisher.trim() } : {}),
    ...(values.url?.trim() ? { url: values.url.trim() } : {}),
  }
}
