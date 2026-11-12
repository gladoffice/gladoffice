// SPDX-License-Identifier: Apache-2.0
/**
 * The document as the agent reads it (docs/spec/viewers.md, Fixed-page documents › AI):
 * `info` (format, pages, page sizes, whether it has text) and `page:<n>` (the page's text).
 * Loaded with the first agent call; DOM-free, so the CLI's `paged_read` uses it too
 * (`@gladoffice/viewer-paged/reader`) on the DOM-free readers.
 */
import type { ViewerReader } from '@gladoffice/viewer-kit'

/** what the reader needs of a document */
export interface PagedText {
  format: 'djvu' | 'xps'
  pageCount: number
  /** CSS px (1/96 inch) */
  pageSize(index: number): { width: number; height: number }
  text(index: number): Promise<string>
}

const round = (n: number) => Math.round(n * 100) / 100

/** runs of pages of one size: `{ pages: '1-3', width, height }`, in inches */
function sizes(doc: PagedText) {
  const out: { pages: string; width: number; height: number }[] = []
  let start = 0
  for (let i = 1; i <= doc.pageCount; i++) {
    const a = doc.pageSize(start)
    const b = i < doc.pageCount ? doc.pageSize(i) : null
    if (b && round(a.width) === round(b.width) && round(a.height) === round(b.height)) continue
    out.push({
      pages: i - 1 === start ? String(start + 1) : `${start + 1}-${i}`,
      width: round(a.width / 96),
      height: round(a.height / 96),
    })
    start = i
  }
  return out
}

export function pagedReader(doc: PagedText): ViewerReader {
  const parts = `info, page:<n> (1 to ${doc.pageCount})`
  return {
    async info() {
      let hasText = false
      for (let i = 0; i < doc.pageCount && !hasText; i++)
        hasText = (await doc.text(i)).trim() !== ''
      return {
        format: doc.format === 'djvu' ? 'DjVu' : 'XPS',
        pages: doc.pageCount,
        pageSizes: sizes(doc),
        sizeUnit: 'in',
        hasText,
        parts: ['info', 'page:<n>'],
      }
    },
    async read({ part = 'page:1' }) {
      if (part === 'info') return { data: await this.info() }
      const n = /^page:(\d+)$/.exec(part)?.[1]
      if (!n) throw new Error(`Unknown part "${part}"; the parts are ${parts}.`)
      const page = Number(n)
      if (page < 1 || page > doc.pageCount)
        throw new Error(`There is no page ${page}; the document has ${doc.pageCount}.`)
      return { text: await doc.text(page - 1) }
    },
  }
}
