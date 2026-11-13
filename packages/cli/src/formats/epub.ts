// SPDX-License-Identifier: Apache-2.0
/**
 * E-books in Node (docs/spec/viewers.md, AI › CLI and MCP): our own minimal EPUB reader on
 * JSZip (container, package document, spine, contents from the EPUB 3 nav or the EPUB 2
 * NCX) and an FB2 reader, both on a small XML tree of our own, without a DOM. The EPUB
 * also becomes the e-book writers' `Book` for Save As AZW3.
 */
import { posix } from 'node:path'
import JSZip from 'jszip'
import { assertZipInflatesWithinLimits } from '@gladoffice/zip-gate'
import type { Book, BookFile, TocEntry } from '@gladoffice/ebook/epub-write'

// ── a small XML tree ──

interface XmlNode {
  /** the local name, lower case */
  name: string
  /** attributes by their full name and by their local name, lower case */
  attrs: Record<string, string>
  children: (XmlNode | string)[]
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, ref: string) => {
    if (ref[0] !== '#') return ENTITIES[ref.toLowerCase()] ?? whole
    const code =
      ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : Number(ref.slice(1))
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
  })
}

const localName = (name: string) => name.slice(name.indexOf(':') + 1).toLowerCase()

function attributes(source: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of source.matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
    const value = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '')
    out[m[1]!.toLowerCase()] = value
    out[localName(m[1]!)] ??= value
  }
  return out
}

const TOKEN =
  /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<![^>]*>|<\?[\s\S]*?\?>|<\/\s*([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=/>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)/g

/** XML (or tidy XHTML) as a tree; forgiving: an unmatched end tag closes what it can */
function parseXml(xml: string): XmlNode {
  const root: XmlNode = { name: '#root', attrs: {}, children: [] }
  const stack = [root]
  for (const m of xml.matchAll(TOKEN)) {
    const top = stack[stack.length - 1]!
    if (m[1] !== undefined) top.children.push(m[1])
    else if (m[2]) {
      const name = localName(m[2])
      for (let i = stack.length - 1; i > 0; i--)
        if (stack[i]!.name === name) {
          stack.length = i
          break
        }
    } else if (m[3]) {
      const node: XmlNode = { name: localName(m[3]), attrs: attributes(m[4] ?? ''), children: [] }
      top.children.push(node)
      if (!m[5]) stack.push(node)
    } else if (m[6]) top.children.push(decodeEntities(m[6]))
  }
  return root
}

const elements = (node: XmlNode) => node.children.filter((c): c is XmlNode => typeof c !== 'string')

function child(node: XmlNode | undefined, name: string): XmlNode | undefined {
  return node && elements(node).find((c) => c.name === name)
}

function children(node: XmlNode | undefined, name: string): XmlNode[] {
  return node ? elements(node).filter((c) => c.name === name) : []
}

/** the first descendant with this name (depth first, in document order) */
function find(
  node: XmlNode | undefined,
  test: string | ((n: XmlNode) => boolean),
): XmlNode | undefined {
  if (!node) return undefined
  const match = typeof test === 'string' ? (n: XmlNode) => n.name === test : test
  for (const c of elements(node)) {
    if (match(c)) return c
    const deeper: XmlNode | undefined = find(c, match)
    if (deeper) return deeper
  }
  return undefined
}

function textOf(node: XmlNode | undefined): string {
  if (!node) return ''
  return node.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('')
}

const clean = (text: string) => text.replace(/\s+/g, ' ').trim()

// ── the book every reader gives ──

export interface EbookMetadata {
  title: string
  authors: string[]
  language: string
  identifier?: string
  publisher?: string
  description?: string
  date?: string
}

export interface EbookContents {
  label: string
  /** 1-based chapter number */
  chapter: number
  children?: EbookContents[]
}

export interface Ebook {
  format: 'epub' | 'fb2'
  metadata: EbookMetadata
  /** the chapters' titles, in reading order */
  chapters: string[]
  toc: EbookContents[]
  /** a chapter's text (Markdown for EPUB), by its 0-based index */
  chapterText(index: number, htmlToText: (html: string) => Promise<string>): Promise<string>
}

/** declared uncompressed size above which an entry is not inflated (a zip-bomb guard) */
const ENTRY_LIMIT = 256 * 1024 * 1024

export class EbookError extends Error {}

// ── EPUB ──

interface ManifestItem {
  id: string
  /** the path inside the zip */
  path: string
  mediaType: string
  properties: string[]
}

interface Epub extends Ebook {
  format: 'epub'
  items: ManifestItem[]
  spine: ManifestItem[]
  /** the folder of the package document inside the zip, '' at the root */
  root: string
  cover?: ManifestItem
  /** contents with zip paths (and fragments), for the Book */
  contents: { label: string; href: string; children: Epub['contents'] }[]
  read(path: string): Promise<Uint8Array>
}

const HTML_TYPES = /^(application\/xhtml\+xml|text\/html)$/

/** a path an href names, resolved against the zip path of the file it is in */
function resolveHref(from: string, href: string): { path: string; hash: string } {
  const hashAt = href.indexOf('#')
  let path = hashAt >= 0 ? href.slice(0, hashAt) : href
  try {
    path = decodeURIComponent(path)
  } catch {
    // kept as written
  }
  const hash = hashAt >= 0 ? href.slice(hashAt) : ''
  if (!path) return { path: from, hash }
  return { path: posix.normalize(posix.join(posix.dirname(from), path)).replace(/^\.\//, ''), hash }
}

/** XML read as text (container, package document, chapters): its tree takes many times its
 * size, and 65 MB of XML took over 2 GB (security review 2026-11-13) */
const XML_LIMIT = 16 * 1024 * 1024

export async function openEpub(bytes: Uint8Array): Promise<Epub> {
  let zip: JSZip
  try {
    // the zip-bomb gate first: JSZip inflates an entry whole, however much it says it holds
    await assertZipInflatesWithinLimits(bytes)
    zip = await JSZip.loadAsync(bytes)
  } catch (error) {
    throw new EbookError(
      `not an EPUB: ${error instanceof Error && /^zip rejected/.test(error.message) ? error.message : 'the file is not a zip'}`,
    )
  }
  const read = async (path: string, limit = ENTRY_LIMIT): Promise<Uint8Array> => {
    const entry = zip.file(path)
    if (!entry) throw new EbookError(`the book has no ${path}`)
    const size = (entry as unknown as { _data?: { uncompressedSize?: number } })._data
      ?.uncompressedSize
    if ((size ?? 0) > limit) throw new EbookError(`${path} is too large to read`)
    return entry.async('uint8array')
  }
  const text = async (path: string) => new TextDecoder().decode(await read(path, XML_LIMIT))
  if (!zip.file('META-INF/container.xml'))
    throw new EbookError('not an EPUB: it has no META-INF/container.xml')
  const container = parseXml(await text('META-INF/container.xml'))
  const opfPath = find(container, 'rootfile')?.attrs['full-path']
  if (!opfPath) throw new EbookError('not an EPUB: the container names no package document')
  const opf = parseXml(await text(opfPath))
  const pkg = find(opf, 'package')
  const meta = find(pkg, 'metadata')
  const dc = (name: string) => children(meta, name).map((n) => clean(textOf(n)))
  const uidId = pkg?.attrs['unique-identifier']
  const ids = children(meta, 'identifier')
  const identifier = clean(textOf(ids.find((n) => n.attrs.id === uidId) ?? ids[0]))

  const items: ManifestItem[] = children(find(pkg, 'manifest'), 'item').map((n) => ({
    id: n.attrs.id ?? '',
    path: resolveHref(opfPath, n.attrs.href ?? '').path,
    mediaType: (n.attrs['media-type'] ?? '').toLowerCase(),
    properties: (n.attrs.properties ?? '').split(/\s+/).filter(Boolean),
  }))
  const byId = new Map(items.map((i) => [i.id, i]))
  const spineNode = find(pkg, 'spine')
  const spine = children(spineNode, 'itemref')
    .map((n) => byId.get(n.attrs.idref ?? ''))
    .filter((i): i is ManifestItem => !!i && HTML_TYPES.test(i.mediaType))
  const coverId = children(meta, 'meta').find((n) => n.attrs.name === 'cover')?.attrs.content
  const cover =
    items.find((i) => i.properties.includes('cover-image')) ??
    (coverId ? byId.get(coverId) : undefined)

  // the contents: the EPUB 3 nav, else the EPUB 2 NCX
  let contents: Epub['contents'] = []
  const navItem = items.find((i) => i.properties.includes('nav'))
  const ncxItem = byId.get(spineNode?.attrs.toc ?? '') ?? items.find((i) => /ncx/.test(i.mediaType))
  try {
    if (navItem) contents = navContents(parseXml(await text(navItem.path)), navItem.path)
    if (!contents.length && ncxItem)
      contents = ncxContents(find(parseXml(await text(ncxItem.path)), 'navmap'), ncxItem.path)
  } catch {
    // a book without readable contents lists its chapters only
  }
  const spineIndex = new Map(spine.map((item, i) => [item.path, i]))
  const titles: string[] = spine.map(() => '')
  const toc = (list: Epub['contents']): EbookContents[] =>
    list.flatMap((entry) => {
      const index = spineIndex.get(entry.href.replace(/#.*/, ''))
      const nested = toc(entry.children)
      if (index === undefined) return nested
      titles[index] ||= entry.label
      return [
        { label: entry.label, chapter: index + 1, ...(nested.length ? { children: nested } : {}) },
      ]
    })
  const tocList = toc(contents)
  const chapterHtml = async (index: number) => text(spine[index]!.path)

  return {
    format: 'epub',
    metadata: {
      title: dc('title')[0] ?? '',
      authors: dc('creator').filter(Boolean),
      language: dc('language')[0] || 'en',
      ...(identifier ? { identifier } : {}),
      ...(dc('publisher')[0] ? { publisher: dc('publisher')[0] } : {}),
      ...(dc('description')[0] ? { description: dc('description')[0] } : {}),
      ...(dc('date')[0] ? { date: dc('date')[0] } : {}),
    },
    chapters: titles,
    toc: tocList,
    async chapterText(index, htmlToText) {
      return htmlToText(bodyOf(await chapterHtml(index)))
    },
    items,
    spine,
    root: posix.dirname(opfPath) === '.' ? '' : posix.dirname(opfPath),
    ...(cover ? { cover } : {}),
    contents,
    read,
  }
}

function navContents(doc: XmlNode, from: string): Epub['contents'] {
  const navs: XmlNode[] = []
  const collect = (node: XmlNode) => {
    for (const c of elements(node)) {
      if (c.name === 'nav') navs.push(c)
      else collect(c)
    }
  }
  collect(doc)
  const nav = navs.find((n) => (n.attrs['epub:type'] ?? n.attrs.type) === 'toc') ?? navs[0]
  const list = (ol: XmlNode | undefined): Epub['contents'] =>
    children(ol, 'li').map((li) => {
      const link = child(li, 'a') ?? child(li, 'span')
      return {
        label: clean(textOf(link)),
        href: link?.attrs.href ? joinHref(resolveHref(from, link.attrs.href)) : '',
        children: list(child(li, 'ol')),
      }
    })
  return list(find(nav, 'ol'))
}

function ncxContents(map: XmlNode | undefined, from: string): Epub['contents'] {
  return children(map, 'navpoint').map((point) => ({
    label: clean(textOf(find(child(point, 'navlabel'), 'text'))),
    href: joinHref(resolveHref(from, child(point, 'content')?.attrs.src ?? '')),
    children: ncxContents(point, from),
  }))
}

const joinHref = (r: { path: string; hash: string }) => r.path + r.hash

/** a document's body markup, without scripts and styles */
function bodyOf(html: string): string {
  const body = /<body\b[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html
  return body.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, '')
}

const KINDLE_PICTURES = /^image\/(jpeg|png|gif|svg\+xml)$/

/**
 * The EPUB as the writers' `Book`: chapters are the spine's documents (scripts and event
 * handlers taken out), files the pictures and stylesheets inside the book's folder. With
 * `kindle`, pictures a Kindle cannot show (WebP, AVIF) are left out and counted.
 */
export async function epubToBook(
  epub: Epub,
  options: { kindle?: boolean } = {},
): Promise<{ book: Book; dropped: number }> {
  const inside = (path: string) => {
    const rel = epub.root ? posix.relative(epub.root, path) : path
    return rel.startsWith('..') ? null : rel
  }
  let dropped = 0
  const files: BookFile[] = []
  const fileOf = async (item: ManifestItem): Promise<BookFile | null> => {
    const href = inside(item.path)
    if (!href) return null
    if (
      options.kindle &&
      item.mediaType.startsWith('image/') &&
      !KINDLE_PICTURES.test(item.mediaType)
    ) {
      dropped++
      return null
    }
    return { href, mediaType: item.mediaType, bytes: await epub.read(item.path) }
  }
  for (const item of epub.items) {
    if (!item.mediaType.startsWith('image/') && item.mediaType !== 'text/css') continue
    const file = await fileOf(item).catch(() => null)
    if (file) files.push(file)
  }
  const cover = epub.cover ? files.find((f) => f.href === inside(epub.cover!.path)) : undefined
  const chapters: Book['chapters'] = []
  for (const [i, item] of epub.spine.entries()) {
    const href = inside(item.path)
    if (!href) continue
    const xhtml = new TextDecoder()
      .decode(await epub.read(item.path))
      .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
      .replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    chapters.push({ href, title: epub.chapters[i] || `${i + 1}`, xhtml })
  }
  const toc = (list: Epub['contents']): TocEntry[] =>
    list.flatMap((entry) => {
      const href = inside(entry.href)
      const nested = toc(entry.children)
      return href && entry.label
        ? [{ label: entry.label, href, ...(nested.length ? { children: nested } : {}) }]
        : nested
    })
  const m = epub.metadata
  return {
    book: {
      metadata: {
        title: m.title || 'Untitled',
        authors: m.authors,
        language: m.language,
        identifier: m.identifier || `urn:uuid:${crypto.randomUUID()}`,
        ...(m.publisher ? { publisher: m.publisher } : {}),
        ...(m.description ? { description: m.description } : {}),
        ...(m.date ? { date: m.date } : {}),
      },
      ...(cover ? { cover } : {}),
      chapters,
      files,
      toc: toc(epub.contents),
    },
    dropped,
  }
}

// ── FB2 ──

/** FictionBook 2: the main body's top-level sections are the chapters */
export function openFb2(xml: string): Ebook {
  const doc = parseXml(xml)
  const info = find(doc, 'title-info')
  const authors = children(info, 'author')
    .map((a) =>
      clean(
        ['first-name', 'middle-name', 'last-name'].map((n) => textOf(child(a, n))).join(' ') ||
          textOf(child(a, 'nickname')),
      ),
    )
    .filter(Boolean)
  const book = find(doc, 'fictionbook')
  const bodies = children(book, 'body')
  const body = bodies.find((b) => !b.attrs.name) ?? bodies[0]
  if (!body) throw new EbookError('not an FB2 book: it has no body')
  const sections = children(body, 'section')
  const parts = sections.length ? sections : [body]
  const titleOf = (node: XmlNode, i: number) => clean(textOf(child(node, 'title'))) || `${i + 1}`
  const chapters = parts.map(titleOf)
  const publisher = clean(textOf(find(find(doc, 'publish-info'), 'publisher')))
  const description = clean(textOf(child(info, 'annotation')))
  const date = clean(textOf(child(info, 'date')))
  return {
    format: 'fb2',
    metadata: {
      title: clean(textOf(child(info, 'book-title'))),
      authors,
      language: clean(textOf(child(info, 'lang'))) || 'en',
      ...(publisher ? { publisher } : {}),
      ...(description ? { description } : {}),
      ...(date ? { date } : {}),
    },
    chapters,
    toc: chapters.map((label, i) => ({ label, chapter: i + 1 })),
    async chapterText(index) {
      return fb2Text(parts[index]!)
        .replace(/\n{3,}/g, '\n\n')
        .trim()
    },
  }
}

/** a section's text: titles as Markdown headings, one paragraph or verse line per line */
function fb2Text(node: XmlNode, depth = 1): string {
  let out = ''
  for (const c of elements(node)) {
    if (c.name === 'title') out += `${'#'.repeat(Math.min(depth + 1, 6))} ${clean(textOf(c))}\n\n`
    else if (c.name === 'section') out += fb2Text(c, depth + 1)
    else if (c.name === 'binary' || c.name === 'image') continue
    else if (['p', 'v', 'subtitle', 'text-author'].includes(c.name))
      out += `${clean(textOf(c))}\n\n`
    else if (c.name === 'empty-line') out += '\n'
    else out += fb2Text(c, depth)
  }
  return out
}
