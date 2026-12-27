// SPDX-License-Identifier: Apache-2.0
/**
 * Our EPUB writer (docs/spec/viewers.md, E-book › Save As › EPUB): EPUB 3 with an EPUB 2
 * `toc.ncx`, `mimetype` first and stored, the cover declared for both, a file per
 * chapter. DOM-free, on fflate; Docs and Code & Text load it on use
 * (`@gladoffice/ebook/epub-write`).
 */
import { strToU8, zipSync, type Zippable } from 'fflate'
import { escapeMarkup as x } from '@gladoffice/platform/escape'
import type { Book, TocEntry } from './book'

export type { Book, BookChapter, BookFile, BookMetadata, TocEntry } from './book'
export { xhtmlDocument } from './book'

const DIR = 'OEBPS/'

const CONTAINER =
  '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">' +
  '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>' +
  '</container>\n'

/** the contents to write: the book's own, else one entry per chapter */
const tocOf = (book: Book): TocEntry[] =>
  book.toc.length ? book.toc : book.chapters.map((c) => ({ label: c.title, href: c.href }))

function navList(entries: TocEntry[]): string {
  return `<ol>${entries
    .map(
      (e) =>
        `<li><a href="${x(e.href)}">${x(e.label)}</a>${e.children?.length ? navList(e.children) : ''}</li>`,
    )
    .join('')}</ol>`
}

function nav(book: Book): string {
  const lang = x(book.metadata.language)
  return (
    `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n` +
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${lang}" lang="${lang}">` +
    `<head><meta charset="utf-8"/><title>${x(book.metadata.title)}</title></head><body>` +
    `<nav epub:type="toc" id="toc"><h1>${x(book.metadata.title)}</h1>${navList(tocOf(book))}</nav>` +
    `</body></html>\n`
  )
}

function ncx(book: Book): string {
  let order = 0
  let depth = 0
  const points = (entries: TocEntry[], level: number): string =>
    entries
      .map((e) => {
        depth = Math.max(depth, level)
        const n = ++order
        return (
          `<navPoint id="np-${n}" playOrder="${n}"><navLabel><text>${x(e.label)}</text></navLabel>` +
          `<content src="${x(e.href)}"/>${e.children?.length ? points(e.children, level + 1) : ''}</navPoint>`
        )
      })
      .join('')
  const map = points(tocOf(book), 1)
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="${x(book.metadata.language)}">` +
    `<head><meta name="dtb:uid" content="${x(book.metadata.identifier)}"/>` +
    `<meta name="dtb:depth" content="${depth}"/><meta name="dtb:totalPageCount" content="0"/>` +
    `<meta name="dtb:maxPageNumber" content="0"/></head>` +
    `<docTitle><text>${x(book.metadata.title)}</text></docTitle><navMap>${map}</navMap></ncx>\n`
  )
}

/** seconds dropped, as EPUB 3 asks for `dcterms:modified` */
const modified = (now: Date) => now.toISOString().replace(/\.\d+Z$/, 'Z')

function opf(book: Book, now: Date): string {
  const m = book.metadata
  const files = [...book.files]
  if (book.cover && !files.some((f) => f.href === book.cover!.href)) files.push(book.cover)
  const items = [
    `<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`,
    `<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>`,
    ...book.chapters.map((c, i) => {
      const used = [
        /<math[\s>]/i.test(c.xhtml) && 'mathml',
        /<svg[\s>]/i.test(c.xhtml) && 'svg',
      ].filter(Boolean)
      const props = used.length ? ` properties="${used.join(' ')}"` : ''
      return `<item id="c${i + 1}" href="${x(c.href)}" media-type="application/xhtml+xml"${props}/>`
    }),
    ...files.map((f, i) => {
      const props = f.href === book.cover?.href ? ' properties="cover-image"' : ''
      return `<item id="${f.href === book.cover?.href ? 'cover-image' : `f${i + 1}`}" href="${x(f.href)}" media-type="${x(f.mediaType)}"${props}/>`
    }),
  ]
  const progression = book.pageProgression
    ? ` page-progression-direction="${book.pageProgression}"`
    : ''
  const fixed = book.fixedLayout
    ? `<meta property="rendition:layout">pre-paginated</meta><meta property="rendition:spread">none</meta>`
    : ''
  const optional = [
    m.publisher && `<dc:publisher>${x(m.publisher)}</dc:publisher>`,
    m.description && `<dc:description>${x(m.description)}</dc:description>`,
    m.date && `<dc:date>${x(m.date)}</dc:date>`,
  ]
    .filter(Boolean)
    .join('')
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="${x(m.language)}"` +
    `${book.fixedLayout ? ' prefix="rendition: http://www.idpf.org/vocab/rendition/#"' : ''}>` +
    `<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">` +
    `<dc:identifier id="uid">${x(m.identifier)}</dc:identifier>` +
    `<dc:title>${x(m.title)}</dc:title>` +
    `<dc:language>${x(m.language)}</dc:language>` +
    m.authors.map((a) => `<dc:creator>${x(a)}</dc:creator>`).join('') +
    optional +
    `<meta property="dcterms:modified">${modified(now)}</meta>` +
    (book.cover ? `<meta name="cover" content="cover-image"/>` : '') +
    fixed +
    `</metadata><manifest>${items.join('')}</manifest>` +
    `<spine toc="ncx"${progression}>${book.chapters.map((_, i) => `<itemref idref="c${i + 1}"/>`).join('')}</spine>` +
    `</package>\n`
  )
}

export function writeEpub(book: Book, now = new Date()): Uint8Array {
  // insertion order is the zip's order: `mimetype` first, stored, no extra field
  const zip: Zippable = {
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8(CONTAINER),
  }
  zip[`${DIR}content.opf`] = strToU8(opf(book, now))
  zip[`${DIR}nav.xhtml`] = strToU8(nav(book))
  zip[`${DIR}toc.ncx`] = strToU8(ncx(book))
  for (const chapter of book.chapters) zip[DIR + chapter.href] = strToU8(chapter.xhtml)
  // pictures are compressed already
  const level = (type: string) => (type.startsWith('image/') && type !== 'image/svg+xml' ? 0 : 9)
  for (const file of book.files)
    zip[DIR + file.href] = [file.bytes, { level: level(file.mediaType) }]
  if (book.cover && !(DIR + book.cover.href in zip))
    zip[DIR + book.cover.href] = [book.cover.bytes, { level: 0 }]
  return zipSync(zip, { level: 9, mtime: now })
}
