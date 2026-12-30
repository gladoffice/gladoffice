// SPDX-License-Identifier: Apache-2.0
// decoded here, not fetched: the app's CSP leaves `data:` out of `connect-src` (every picture
// of a Docs EPUB was lost)
import { dataUrlBytes } from '@gladoffice/platform/base64'
import { strToU8 } from 'fflate'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
/**
 * Docs' and Code & Text's EPUB export (docs/spec/viewers.md, E-book › Docs and Markdown
 * export to EPUB): an HTML body as an EPUB. The cover is the first picture if it stands
 * before any text, or the first of a cover page, whose blocks end with `<hr data-cover-end>`.
 * Chapters split at Heading 1, and the contents list Heading 1 and 2. Pictures come only
 * from `data:` and `blob:` URLs; any other is left out. Needs a DOM; the hosts load it (and
 * the EPUB writer) on use as `@gladoffice/ebook/html-epub`.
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
  /** lines run down the page and stack from the right */
  vertical?: boolean
  /** the pages turn from right to left, as in a right-to-left language */
  rtl?: boolean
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
  /** called for a picture that could not be read, whose alt text stands in its place */
  onLostPicture?: () => void
}

const hasContent = (node: Node) =>
  !!node.textContent?.trim() ||
  (node as Element).localName === 'img' ||
  !!(node as Element).querySelector?.('img, svg, math')

/** The style attributes as classes of one stylesheet, which a reader's own settings can override. */
function takeStyles(body: Element): string {
  const names = new Map<string, string>()
  for (const el of body.querySelectorAll('[style]')) {
    const style = el.getAttribute('style')!
    if (el.closest('svg, math') || /[{}]/.test(style)) continue
    el.removeAttribute('style')
    if (!names.has(style)) names.set(style, `s${names.size + 1}`)
    el.classList.add(names.get(style)!)
  }
  return [...names].map(([style, name]) => `.${name}{${style}}\n`).join('')
}

const RTL_LANGUAGE = /^(?:ar|ckb|dv|fa|he|iw|ps|sd|syr|ug|ur|yi)(?:-|$)/i

const VERTICAL =
  'html{-epub-writing-mode:vertical-rl;-webkit-writing-mode:vertical-rl;writing-mode:vertical-rl}\n'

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

  const notes = new Set<string>()
  for (const note of body.querySelectorAll('li[id^="note-"]')) {
    notes.add(`#${note.id}`)
    note.setAttribute('epub:type', 'footnote')
  }
  for (const mark of body.querySelectorAll('a[href^="#note-"]'))
    if (notes.has(mark.getAttribute('href')!)) mark.setAttribute('epub:type', 'noteref')

  const coverEnd = body.querySelector(':scope > hr[data-cover-end]')
  const coverPage: ChildNode[] = []
  for (let node = body.firstChild; coverEnd && node !== coverEnd; node = node!.nextSibling)
    coverPage.push(node!)
  // the break after a cover page would make an empty page of its own
  while (coverPage.length && !hasContent(coverPage.at(-1)!)) coverPage.pop()!.remove()
  // a cover page that is one picture is the cover alone
  const coverStays =
    coverPage.some((node) => node.textContent?.trim()) ||
    [...body.querySelectorAll('img')].filter((img) => coverPage.some((node) => node.contains(img)))
      .length > 1

  let cover: BookFile | undefined
  let coverPicture: Element | undefined
  const walker = doc.createTreeWalker(body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node === coverEnd) break
    if (node.nodeType === Node.TEXT_NODE) {
      if (!coverEnd && node.textContent?.trim()) break
      continue
    }
    if ((node as Element).localName !== 'img') continue
    if ((node as Element).closest('a[href]')) break
    const found = await picture((node as Element).getAttribute('src') ?? '')
    if (found) {
      cover = { href: `images/cover.${extensionFor(found.mediaType)}`, ...found }
      if (coverStays) coverPicture = node as Element
      else (node as Element).remove()
    }
    break
  }

  const files: BookFile[] = cover ? [cover] : []
  for (const img of body.querySelectorAll('img')) {
    if (img === coverPicture) {
      img.setAttribute('src', cover!.href)
      continue
    }
    const found = await picture(img.getAttribute('src') ?? '')
    if (!found) {
      options.onLostPicture?.()
      img.replaceWith(doc.createTextNode(img.getAttribute('alt') ?? ''))
      continue
    }
    const href = `images/${files.length + 1}.${extensionFor(found.mediaType)}`
    files.push({ href, ...found })
    img.setAttribute('src', href)
    img.removeAttribute('srcset')
    if (!img.hasAttribute('alt')) img.setAttribute('alt', '')
  }

  const css = (options.vertical ? VERTICAL : '') + takeStyles(body)
  if (css) files.push({ href: 'style.css', mediaType: 'text/css', bytes: strToU8(css) })
  const page = { lang: options.language, stylesheets: css ? ['style.css'] : [] }

  // chapters at each Heading 1 (top-level, so a split never cuts an element)
  const groups: { title: string; nodes: Node[] }[] = []
  for (const node of [...body.childNodes]) {
    if (node === coverEnd) {
      groups.push({ title: '', nodes: [] })
      continue
    }
    const isH1 = (node as Element).localName === 'h1' && !coverPage.includes(node)
    if (isH1 || !groups.length)
      groups.push({ title: isH1 ? (node.textContent ?? '').trim() : '', nodes: [] })
    groups.at(-1)!.nodes.push(node)
  }
  const chapters = groups
    .filter((g) => g.nodes.some(hasContent))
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
    ...(options.vertical || options.rtl || RTL_LANGUAGE.test(options.language)
      ? { pageProgression: 'rtl' as const }
      : {}),
    chapters: chapters.map((chapter) => {
      const markup = chapter.nodes
        .map((n) => serializer.serializeToString(n))
        .join('')
        .replaceAll(` xmlns="${XHTML}"`, '')
      const isCover = coverPage.includes(chapter.nodes[0] as ChildNode)
      return {
        href: chapter.href,
        title: chapter.title,
        xhtml: xhtmlDocument(
          chapter.title,
          isCover ? `<section epub:type="titlepage">${markup}</section>` : markup,
          page,
        ),
      }
    }),
  }
  if (!book.chapters.length)
    book.chapters.push({
      href: 'chapter-1.xhtml',
      title,
      xhtml: xhtmlDocument(title, '', page),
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
