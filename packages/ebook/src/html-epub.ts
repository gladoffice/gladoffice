// SPDX-License-Identifier: Apache-2.0
// decoded here, not fetched: the app's CSP leaves `data:` out of `connect-src` (every picture
// of a Docs EPUB was lost)
import { dataUrlBytes } from '@gladoffice/platform/base64'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
/**
 * Docs' and Code & Text's EPUB export (docs/spec/viewers.md, E-book › Docs and Markdown
 * export to EPUB): an HTML body as an EPUB. The cover is the first picture if it stands
 * before any text, chapters split at Heading 1, and the contents list Heading 1 and 2.
 * Pictures come only from `data:` and `blob:` URLs; any other is left out. Needs a DOM;
 * the hosts load it (and the EPUB writer) on use as `@gladoffice/ebook/html-epub`.
 */
import {
  extensionFor,
  sniffMediaType,
  xhtmlDocument,
  type Book,
  type BookFile,
  type TocEntry,
} from './book'
import { writeEpub } from './epub-write'

export interface HtmlEpubOptions {
  title: string
  /** BCP 47 */
  language: string
  authors?: string[]
  identifier?: string
}

/**
 * The first heading's text, '' when there is none: a book converted without a dialog takes it
 * as its title, else the file name (docs/spec/conversions.md, 10.7). Needs a DOM.
 */
export function firstHeading(html: string): string {
  const doc = new DOMParser().parseFromString(trustedHtml(html), 'text/html')
  return doc.querySelector('h1, h2, h3, h4, h5, h6')?.textContent?.trim() ?? ''
}

const XHTML = 'http://www.w3.org/1999/xhtml'
const DROP =
  'script,noscript,iframe,frame,object,embed,form,input,button,select,textarea,video,audio,style,link,meta,base'

async function picture(src: string): Promise<{ bytes: Uint8Array; mediaType: string } | null> {
  if (!/^(data|blob):/i.test(src)) return null
  try {
    // blob: URLs are read with fetch, which connect-src allows
    const bytes = /^data:/i.test(src)
      ? dataUrlBytes(src)
      : new Uint8Array(await (await fetch(src)).arrayBuffer())
    let mediaType = sniffMediaType(bytes)
    if (mediaType === 'application/octet-stream' && /^data:image\/svg\+xml/i.test(src))
      mediaType = 'image/svg+xml'
    return mediaType.startsWith('image/') ? { bytes, mediaType } : null
  } catch {
    return null
  }
}

interface BookOptions extends HtmlEpubOptions {
  /** the first heading's text is the title, `title` only without one (conversions.md 10.7) */
  headingTitle?: boolean
  /** false: the navigation lists only the chapters, not the headings */
  toc?: boolean
}

/** The book an HTML body makes. */
export async function htmlToBook(html: string, options: BookOptions): Promise<Book> {
  const title = (options.headingTitle ? firstHeading(html) : '') || options.title
  const { stripPicturesIn } = await import('@gladoffice/ooxml-repair/picture')
  if (html.includes('data-latex')) {
    const { renderMathInHtml } = await import('@gladoffice/markdown-docx')
    html = await renderMathInHtml(html)
  }
  const doc = new DOMParser().parseFromString(
    trustedHtml(`<!doctype html><body>${stripPicturesIn(html)}</body>`),
    'text/html',
  )
  const body = doc.body
  for (const el of body.querySelectorAll(DROP)) el.remove()
  for (const el of body.querySelectorAll('*'))
    for (const attr of [...el.attributes])
      if (/^on/i.test(attr.name) || attr.name === 'contenteditable') el.removeAttribute(attr.name)
  for (const a of body.querySelectorAll('a[href]'))
    if (!/^(https?:|mailto:|#)/i.test(a.getAttribute('href')!)) a.removeAttribute('href')

  for (const task of body.querySelectorAll('li[data-checked]')) {
    task.querySelector(':scope > label')?.remove()
    const text = task.querySelector(':scope > div > p, :scope > p') ?? task
    text.prepend(task.getAttribute('data-checked') === 'true' ? '☑ ' : '☐ ')
  }

  // the cover: a picture before any text
  let cover: BookFile | undefined
  const walker = doc.createTreeWalker(body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.textContent?.trim()) break
      continue
    }
    if ((node as Element).localName !== 'img') continue
    if ((node as Element).closest('a[href]')) break
    const found = await picture((node as Element).getAttribute('src') ?? '')
    if (found) {
      cover = { href: `images/cover.${extensionFor(found.mediaType)}`, ...found }
      ;(node as Element).remove()
    }
    break
  }

  const files: BookFile[] = cover ? [cover] : []
  for (const img of body.querySelectorAll('img')) {
    const found = await picture(img.getAttribute('src') ?? '')
    if (!found) {
      img.replaceWith(doc.createTextNode(img.getAttribute('alt') ?? ''))
      continue
    }
    const href = `images/${files.length + 1}.${extensionFor(found.mediaType)}`
    files.push({ href, ...found })
    img.setAttribute('src', href)
    img.removeAttribute('srcset')
    if (!img.hasAttribute('alt')) img.setAttribute('alt', '')
  }

  // chapters at each Heading 1 (top-level, so a split never cuts an element)
  const groups: { title: string; nodes: Node[] }[] = []
  for (const node of [...body.childNodes]) {
    const isH1 = node.nodeType === Node.ELEMENT_NODE && (node as Element).localName === 'h1'
    if (isH1 || !groups.length)
      groups.push({ title: isH1 ? (node.textContent ?? '').trim() : '', nodes: [] })
    groups.at(-1)!.nodes.push(node)
  }
  const chapters = groups
    .filter((g) =>
      g.nodes.some((n) => n.textContent?.trim() || (n as Element).querySelector?.('img')),
    )
    .map((g, i) => ({ ...g, href: `chapter-${i + 1}.xhtml`, title: g.title || title }))

  // a link's target may stand in another chapter; one with no target is plain text
  const chapterOf = new Map<string, string>()
  const inside = (nodes: Node[], selector: string) =>
    nodes.flatMap((node) =>
      node.nodeType === Node.ELEMENT_NODE
        ? [node as Element, ...(node as Element).querySelectorAll('*')].filter((el) =>
            el.matches(selector),
          )
        : [],
    )
  for (const { nodes, href } of chapters)
    for (const el of inside(nodes, '[id]')) if (!chapterOf.has(el.id)) chapterOf.set(el.id, href)
  let ids = 0
  const toc: TocEntry[] = []
  const fragments = new Set(
    [...body.querySelectorAll('a[href^="#"]')].map((a) => a.getAttribute('href')!.slice(1)),
  )
  for (const { nodes, href } of chapters) {
    for (const h of inside(nodes, 'h1,h2,h3,h4,h5,h6')) {
      const label = h.textContent?.trim()
      if (!label) continue
      if (!h.id) {
        const slug = label
          .toLowerCase()
          .replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, '')
          .replace(/\s+/g, '-')
        if (slug && fragments.has(slug) && !chapterOf.has(slug)) h.id = slug
        else if (h.matches('h1,h2')) {
          do h.id = `h-${++ids}`
          while (chapterOf.has(h.id))
        }
        if (h.id) chapterOf.set(h.id, href)
      }
      if (!h.matches('h1,h2')) continue
      const entry = { label, href: `${href}#${h.id}` }
      if (h.localName === 'h1' || !toc.length) toc.push(entry)
      else (toc.at(-1)!.children ??= []).push(entry)
    }
  }
  for (const { nodes, href } of chapters)
    for (const a of inside(nodes, 'a[href^="#"]')) {
      const id = a.getAttribute('href')!.slice(1)
      const target = chapterOf.get(id)
      if (!target) a.removeAttribute('href')
      else if (target !== href) a.setAttribute('href', `${target}#${id}`)
    }

  const serializer = new XMLSerializer()
  const book: Book = {
    metadata: {
      title,
      authors: options.authors ?? [],
      language: options.language || 'en',
      identifier: options.identifier ?? `urn:uuid:${crypto.randomUUID()}`,
    },
    ...(cover ? { cover } : {}),
    files,
    toc,
    chapters: chapters.map((chapter) => {
      const markup = chapter.nodes
        .map((n) => serializer.serializeToString(n))
        .join('')
        .replaceAll(` xmlns="${XHTML}"`, '')
      return {
        href: chapter.href,
        title: chapter.title,
        xhtml: xhtmlDocument(chapter.title, markup, { lang: options.language }),
      }
    }),
  }
  if (!book.chapters.length)
    book.chapters.push({
      href: 'chapter-1.xhtml',
      title,
      xhtml: xhtmlDocument(title, '', { lang: options.language }),
    })
  // without the headings' contents the book's navigation lists its chapters
  if (options.toc === false) book.toc = []
  return book
}

/** An HTML body as EPUB bytes. */
export async function htmlToEpub(html: string, options: BookOptions): Promise<Uint8Array> {
  return writeEpub(await htmlToBook(html, options))
}

interface MarkdownEpubOptions extends BookOptions {
  /** the page body before the book reads it (the CLI makes pictures beside the file `data:` URLs) */
  images?: (html: string) => Promise<string>
}

/**
 * Markdown as an EPUB, the one path Code & Text and the CLI share (docs/spec/conversions.md,
 * 10.7): its HTML through the Markdown pipeline, then the book. Needs a DOM.
 */
export async function markdownToEpub(
  markdown: string,
  options: MarkdownEpubOptions,
): Promise<{ book: Book; bytes: Uint8Array }> {
  const { markdownToHtml } = await import('@gladoffice/markdown-docx')
  const page = await markdownToHtml(markdown, options.title)
  const body = /<body>([\s\S]*)<\/body>/.exec(page)?.[1] ?? page
  const book = await htmlToBook(options.images ? await options.images(body) : body, options)
  return { book, bytes: writeEpub(book) }
}
