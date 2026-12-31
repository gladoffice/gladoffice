// SPDX-License-Identifier: Apache-2.0
// What an EPUB takes from a document beside its words: names, language, the way it is read, the
// end of its cover page, and what a book has no place for (docs/spec/conversions.md, 9).
import type { JSONContent } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import type { Block } from '@gladoffice/docx-engine'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
import { COVER_END_MARK, COVER_START_MARK } from './editor/cover-pages'
import { exportContent } from './export-content'
import { resolveHf, type HfSectionState } from './editor/hf-sections'
import { sectionAt, type SectionInText } from './editor/sections-in-text'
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
  text: ProseMirrorNode
  sections: SectionInText[]
  /** the Info to write, without what Inspect Document removes */
  info: DocInfo
  strips: HfSectionState
  comments: unknown[]
  /** hidden text was left out */
  hidden: boolean
}

export function documentBook(source: BookSource): DocumentBook {
  const { info } = source
  const { down, across } = lettersByDirection(source.text, source.sections)
  const vertical = down > across
  const lost: [BookLoss, boolean][] = [
    ['headers', hasStrips(source.strips)],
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
  // ours ends with an empty paragraph on the next page: what is typed there is no cover
  if (end >= 0 && marked(COVER_START_MARK) >= 0) return content[end]!.content ? end - 1 : end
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

/** The words of a node, for what tells its language. */
export const wordsOf = ({ text, content = [] }: JSONContent): string =>
  text ?? `${content.map(wordsOf).join('')}\n`

const hasStrips = (state: HfSectionState): boolean =>
  // a lone section can be missing from the list, and still has the document's
  (state.sections.length ? state.sections : [null]).some((_, at) =>
    (['header', 'footer'] as const).some((kind) =>
      (['default', 'first', 'even'] as const).some(
        (view) => resolveHf(state, at, kind, view).value,
      ),
    ),
  )

/** as the book has them: a block the editor keeps whole has words of its own */
const lettersOf = (node: ProseMirrorNode): number =>
  wordsOf(exportContent({ type: 'doc', content: [node.toJSON()] }).document).replace(/\s/g, '')
    .length

function lettersByDirection(text: ProseMirrorNode, sections: SectionInText[]) {
  const count = { down: 0, across: 0 }
  text.children.forEach((node, place) => {
    const settings = sections[sectionAt(sections, place)]?.info.settings
    count[sectionVertical(settings) ? 'down' : 'across'] += lettersOf(node)
  })
  return count
}
