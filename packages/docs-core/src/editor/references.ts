// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor, JSONContent } from '@tiptap/core'
import {
  bibliographyLine,
  citationText,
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

function collectTocEntries(editor: Editor, headingPages?: () => number[] | null): TocEntry[] {
  const entries = collectHeadings(editor.state.doc, editor.storage.listNumbering?.styles).map(
    ({ level, text }) => ({ level, text }),
  )
  const pages = headingPages?.()
  return pages?.length === entries.length
    ? entries.map((entry, index) => ({ ...entry, pageNo: pages[index] }))
    : entries
}
function tocFieldNodes(entries: TocEntry[], t: TFunc): JSONContent[] {
  return generateTocFieldXml(entries).map((xml, i) => ({
    type: 'docProtected',
    attrs: {
      docxIndex: null,
      blockType: 'passthrough',
      label: t('ribbonTocFieldLabel'),
      genXml: xml,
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
  if (!entries.length) return 'ribbonTocNoHeadings' as const
  editor.chain().focus().insertContent(tocFieldNodes(entries, t)).run()
}
export function updateReferencesToc(
  editor: Editor,
  blocks: Block[],
  t: TFunc,
  headingPages?: () => number[] | null,
) {
  const entries = collectTocEntries(editor, headingPages)
  if (!entries.length) return 'ribbonTocNoHeadings' as const
  let from = -1
  let to = -1
  let keepPageBreak = false
  let depth = 0
  let found = false
  editor.state.doc.forEach((node, offset) => {
    if (found) return
    const xml = xmlOfNode(node, blocks)
    if (from === -1) {
      if (/<w:instrText[^>]*>\s*TOC[\s\\]/.test(xml)) {
        from = offset
        depth = 0
      } else return
    }
    depth += (xml.match(/w:fldCharType="begin"/g) ?? []).length
    depth -= (xml.match(/w:fldCharType="end"/g) ?? []).length
    if (depth <= 0) {
      to = offset + node.nodeSize
      keepPageBreak = /<w:br\s[^>]*w:type="page"/.test(xml)
      found = true
    }
  })
  if (from === -1 || !found) return 'ribbonTocNotFound' as const
  const nodes = tocFieldNodes(entries, t)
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
      ...sources.map((source) => ({
        type: 'docParagraph',
        attrs: { docxIndex: null, styleId: null, aiChanged: false },
        content: [{ type: 'text', text: bibliographyLine(source) }],
      })),
    ],
    at,
  )
}
export function nextCaptionNumber(editor: Editor, blocks: Block[], label: string): number {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(`SEQ\\s+${escaped}[\\s\\\\]`)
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
