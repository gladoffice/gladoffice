// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor, JSONContent } from '@tiptap/core'
import type { Transaction } from '@tiptap/pm/state'
import {
  bibliographyEntries,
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
import { regionLocale } from '@gladoffice/platform/region'
import { textOrder } from '@gladoffice/platform/text-order'
import type { TFunc } from '../i18n/locale'
import { renumberCaptions } from './caption-numbers'
import { FIELD_UPDATE } from './control-locks'
import { cellOf, insertBlock, insertInline } from './place'
import { collectTocEntries, tocTables, xmlOfNode } from './toc-field'

// The References tab's commands (the ribbon, the in-app agent's reference tools and the CLI's
// docs apply ops share them). An insertion goes at the selection, or at `at` when given.

export const SOURCE_TYPES = [
  { key: 'Book', nameKey: 'ribbonSourceBook' },
  { key: 'JournalArticle', nameKey: 'ribbonSourceJournal' },
  { key: 'InternetSite', nameKey: 'ribbonSourceWebsite' },
  { key: 'Report', nameKey: 'ribbonSourceReport' },
  { key: 'Misc', nameKey: 'ribbonSourceMisc' },
] as const

/** `at` is an assistant's place: the person's caret stays theirs (docs-insert-ui.md, Place) */
function insertAt(
  editor: Editor,
  content: JSONContent | JSONContent[],
  at: number | undefined,
  atSelection: (editor: Editor, content: JSONContent | JSONContent[]) => unknown = insertBlock,
) {
  if (at === undefined) atSelection(editor, content)
  else editor.commands.insertContentAt(at, content, { updateSelection: false })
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
export function insertReferencesToc(
  editor: Editor,
  t: TFunc,
  headingPages?: () => number[] | null,
) {
  const entries = collectTocEntries(editor, headingPages)
  if (!entries?.length) return 'ribbonTocNoHeadings' as const
  insertBlock(editor, tocFieldNodes(entries, t))
}
export function updateReferencesToc(
  editor: Editor,
  blocks: Block[],
  t: TFunc,
  headingPages?: () => number[] | null,
) {
  const [table] = tocTables(editor.state.doc, blocks)
  if (!table) return 'ribbonTocNotFound' as const
  const { instruction, from, to } = table
  const entries = collectTocEntries(editor, headingPages, instruction, blocks)
  if (!entries) return 'ribbonTocFieldUnread' as const
  if (!entries.length) return 'ribbonTocNoHeadings' as const
  const keepPageBreak = /<w:br\s[^>]*w:type="page"/.test(table.region.at(-1)!)
  const region = table.region.join('')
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
  const update = editor.chain().focus().setMeta(FIELD_UPDATE, true)
  update.deleteRange({ from, to }).insertContentAt(from, nodes).run()
}
export function insertReferenceCitation(editor: Editor, source: SourceInfo, at?: number) {
  insertAt(editor, { type: 'text', text: citationText(source) }, at, insertInline)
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
      ...bibliographyEntries(sources, 'apa', [], textOrder(regionLocale())).map((segments) => ({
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
  editor.state.doc.descendants((node) => {
    const field = node.marks.find((mark) => mark.type.name === 'instrField')
    const code =
      node.type.name === 'docProtected' ? xmlOfNode(node, blocks) : `${field?.attrs.instr ?? ''} `
    if (pattern.test(code)) count++
  })
  return count + 1
}
/** the look generateCaptionXml writes */
const CAPTION_LOOK = { color: '44546A', sizeHalfPoints: 18 }
/** a table cell holds a caption as a paragraph with its field */
function captionParagraph(label: string, number: number, description: string): JSONContent {
  const look = { type: 'docTextStyle', attrs: CAPTION_LOOK }
  const instr = ` SEQ ${/\s/.test(label) ? `"${label}"` : label} \\* ARABIC `
  return {
    type: 'docParagraph',
    attrs: { align: 'center' },
    content: [
      { type: 'text', text: `${label} `, marks: [look] },
      {
        type: 'text',
        text: String(number),
        marks: [look, { type: 'instrField', attrs: { instr, dirty: true } }],
      },
      ...(description ? [{ type: 'text', text: ` ${description}`, marks: [look] }] : []),
    ],
  }
}
/** Inserts a caption and numbers those after it again, as Word does, in one Undo step. */
export function insertReferenceCaption(
  editor: Editor,
  blocks: Block[],
  label: string,
  text: string,
  t: TFunc,
) {
  let inserted: Transaction | undefined
  const note = ({ transaction }: { transaction: Transaction }) => {
    if (transaction.docChanged) inserted ??= transaction
  }
  editor.on('transaction', note)
  insertCaption(editor, blocks, label, text, t)
  editor.off('transaction', note)
  const { tr } = editor.state
  if (inserted && renumberCaptions(tr, blocks))
    editor.view.dispatch(tr.setMeta(FIELD_UPDATE, true).setMeta('appendedTransaction', inserted))
}
function insertCaption(editor: Editor, blocks: Block[], label: string, text: string, t: TFunc) {
  const number = nextCaptionNumber(editor, blocks, label)
  const description = text.trim()
  if (cellOf(editor.state)) {
    insertInline(editor, captionParagraph(label, number, description))
    return
  }
  const texts = [`${label} `, String(number), ...(description ? [` ${description}`] : [])]
  insertBlock(editor, {
    type: 'docProtected',
    attrs: {
      docxIndex: null,
      blockType: 'passthrough',
      label: t('ribbonCaption'),
      genXml: generateCaptionXml(label, number, description),
      fieldDisplay: {
        kind: 'text',
        left: texts.join(''),
        runs: texts.map((text) => ({ text, ...CAPTION_LOOK })),
        align: 'center',
        szHalfPoints: CAPTION_LOOK.sizeHalfPoints,
        spaceBeforeTwips: 80,
        spaceAfterTwips: 200,
      },
    },
  })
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
