// SPDX-License-Identifier: Apache-2.0
import { trustedHtml } from '@gladoffice/platform/trusted-types'
/**
 * The book as the agent reads it (docs/spec/viewers.md, AI): metadata and the contents,
 * a chapter's text, and the reader's bookmarks and notes. The book's model (the one Save
 * As writes) is made on the first read. Loaded with the first agent call.
 */
import type { ViewerReader } from '@gladoffice/viewer-kit'
import type { Book, TocEntry } from './book'
import { loadBook } from './reader-state'

const PARTS = ['toc', 'chapter:<n>', 'notes']
const BLOCKS = /<\/(?:p|div|h[1-6]|li|tr|blockquote|pre|section|figcaption)>|<br\s*\/?>/gi

/** a chapter's XHTML as text: each block on its own line */
export function chapterText(xhtml: string): string {
  const doc = new DOMParser().parseFromString(
    trustedHtml(xhtml.replace(BLOCKS, '$&\n')),
    'text/html',
  )
  return (doc.body.textContent ?? '')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function ebookReader(load: () => Promise<Book>, stateKey: string): ViewerReader {
  let loading: Promise<Book> | undefined
  const book = () => (loading ??= load())
  const chapterOf = (chapters: Book['chapters'], href: string) =>
    chapters.findIndex((chapter) => chapter.href === href.split('#')[0]) + 1
  const contents = (chapters: Book['chapters'], entries: TocEntry[], level = 1): unknown[] =>
    entries.flatMap((entry) => {
      const chapter = chapterOf(chapters, entry.href)
      return [
        { title: entry.label, ...(chapter ? { chapter } : {}), level },
        ...contents(chapters, entry.children ?? [], level + 1),
      ]
    })
  return {
    async info() {
      const { metadata, chapters, fixedLayout } = await book()
      return {
        title: metadata.title,
        authors: metadata.authors,
        language: metadata.language,
        ...(metadata.publisher ? { publisher: metadata.publisher } : {}),
        ...(metadata.date ? { date: metadata.date } : {}),
        ...(metadata.description ? { description: metadata.description } : {}),
        chapters: chapters.length,
        ...(fixedLayout ? { pictures: true } : {}),
        parts: PARTS,
      }
    },
    async read({ part = 'toc' }) {
      if (part === 'notes') {
        const state = loadBook(stateKey)
        return {
          data: {
            ...(state.fraction !== undefined ? { read: state.fraction } : {}),
            bookmarks: state.bookmarks.map((bookmark) => bookmark.label),
            notes: state.notes.map(({ text, note }) => ({ text, ...(note ? { note } : {}) })),
          },
        }
      }
      const { chapters, toc } = await book()
      if (part === 'toc')
        return {
          data: toc.length
            ? contents(chapters, toc)
            : chapters.map((chapter, i) => ({ title: chapter.title, chapter: i + 1, level: 1 })),
        }
      const n = /^chapter:(\d+)$/.exec(part)?.[1]
      if (n === undefined)
        throw new Error(`Unknown part "${part}"; the parts are ${PARTS.join(', ')}.`)
      const chapter = chapters[Number(n) - 1]
      if (!chapter) throw new Error(`The chapters are 1 to ${chapters.length}.`)
      return { text: chapterText(chapter.xhtml) }
    },
  }
}
