// SPDX-License-Identifier: Apache-2.0
// What an EPUB takes from a document beside its words: names, language, the way it is read, the
// end of its cover page, and what a book has no place for (docs/spec/conversions.md, 9).
import type { JSONContent } from '@tiptap/core'
import type { Block, SectionInfo } from '@gladoffice/docx-engine'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
import { COVER_END_MARK, COVER_START_MARK } from './editor/cover-pages'
import { sectionVertical } from './pagination-sections'

/** Written after the cover page's last block, for `htmlToBook` of `@gladoffice/ebook`. */
export const COVER_END_HTML = '<hr data-cover-end="">'

export type BookLoss = 'headers' | 'comments' | 'hidden' | 'vertical'

export interface DocumentBook {
  title?: string
  authors: string[]
  language?: string
  /** lines run down the page and stack from the right */
  vertical: boolean
  losses: BookLoss[]
}

export interface BookSource {
  document: JSONContent
  sections: SectionInfo[]
  info: DocInfo
  /** the headers and footers, null for none */
  strips: unknown[]
  comments: unknown[]
  /** hidden text was left out */
  hidden: boolean
}

export function documentBook(source: BookSource): DocumentBook {
  const { info } = source
  const { down, across } = lettersByDirection(source.document.content ?? [], source.sections)
  const vertical = down > across
  const lost: [BookLoss, boolean][] = [
    ['headers', source.strips.some(Boolean)],
    ['comments', source.comments.length > 0],
    ['hidden', source.hidden],
    // a book is read one way: the smaller part of a mixed document is turned
    ['vertical', !vertical && down > 0],
  ]
  return {
    title: info.title?.trim() || undefined,
    authors: (info.authors ?? []).map(({ name }) => name),
    language: info.language?.[0],
    vertical,
    losses: lost.flatMap(([loss, found]) => (found ? [loss] : [])),
  }
}

/** The index of the last block of the cover page (ours or one of Word's gallery), -1 for none. */
export function coverPageEnd(content: JSONContent[] = [], blocks: Block[] = []): number {
  const marked = (mark: string) =>
    content.findIndex(({ attrs }) => attrs?.hiddenBookmarks?.includes(mark))
  const end = marked(COVER_END_MARK)
  if (end >= 0 && marked(COVER_START_MARK) >= 0) return end
  // the control's closing block is on its first block too (docx-engine, SdtShell)
  const last = blocks
    .flatMap((block) => block.sdtShells ?? [])
    .find(({ openXml }) => openXml.includes('w:val="Cover Pages"'))?.closeBlock
  if (last === undefined) return -1
  return content.reduce(
    (at, { attrs }, i) => (Number(attrs?.docxIndex ?? NaN) <= last ? i : at),
    -1,
  )
}

const lettersOf = ({ text, content }: JSONContent): number =>
  (text?.length ?? 0) + (content ?? []).reduce((sum, node) => sum + lettersOf(node), 0)

function lettersByDirection(content: JSONContent[], sections: SectionInfo[]) {
  const count = { down: 0, across: 0 }
  let section = sections[0]
  for (const node of content) {
    const at = node.attrs?.docxIndex
    // a block typed since the file was opened has no index: it stands in the section before it
    if (typeof at === 'number') section = sections.find((s) => at <= s.lastBlockIndex) ?? section
    count[sectionVertical(section?.settings) ? 'down' : 'across'] += lettersOf(node)
  }
  return count
}
