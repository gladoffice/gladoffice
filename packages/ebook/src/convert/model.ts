// SPDX-License-Identifier: Apache-2.0
import { trustedHtml } from '@gladoffice/platform/trusted-types'
/**
 * An open book (foliate-js) as the writers' `Book`: each section's document, cleaned
 * (no scripts, no handlers, nothing a file names elsewhere), with its pictures and
 * stylesheets as files, links between sections kept, and the contents mapped to the
 * chapters. Pictures and stylesheets come from the reader's own `blob:` and `data:` URLs;
 * nothing else is fetched.
 */
import {
  extensionFor,
  sniffMediaType,
  xhtmlDocument,
  type Book,
  type BookFile,
  type TocEntry,
} from '../book'
import type { FoliateBook, FoliateTocItem } from '../foliate'

const XHTML = 'http://www.w3.org/1999/xhtml'
const DROP =
  'script,noscript,iframe,frame,frameset,object,embed,applet,form,input,button,select,textarea,video,audio,source,track,base,meta,link,style,title'
const LOCAL = /^(blob|data):/i

/** a string from foliate's metadata: a plain string, a language map or a contributor */
export function text(value: unknown): string {
  if (!value) return ''
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map(text).filter(Boolean).join(', ')
  if (typeof value === 'object') {
    const o = value as Record<string, unknown>
    if ('name' in o) return text(o.name)
    const first = Object.values(o)[0]
    return text(first)
  }
  return String(value)
}

const list = (value: unknown): string[] =>
  (Array.isArray(value) ? value : value ? [value] : []).map(text).filter(Boolean)

async function bytesOf(url: string): Promise<Uint8Array | null> {
  if (!LOCAL.test(url)) return null
  try {
    return new Uint8Array(await (await fetch(url)).arrayBuffer())
  } catch {
    return null
  }
}

function parse(markup: string): Document {
  const parser = new DOMParser()
  const doc = parser.parseFromString(trustedHtml(markup), 'application/xhtml+xml')
  if (!doc.querySelector('parsererror') && doc.documentElement?.namespaceURI === XHTML) return doc
  return parser.parseFromString(trustedHtml(markup), 'text/html')
}

/** The book, read through foliate, as a `Book` the writers take. */
export async function toModel(
  book: FoliateBook,
  fileName: string,
  bytes?: Uint8Array,
): Promise<Book> {
  const files: BookFile[] = []
  const byUrl = new Map<string, string>()
  /** a picture or stylesheet as a file of the book: its path, or null */
  const fileFor = async (url: string, css = false): Promise<string | null> => {
    const known = byUrl.get(url)
    if (known) return known
    let data = await bytesOf(url)
    if (!data) return null
    let mediaType = css ? 'text/css' : sniffMediaType(data)
    if (!css && /^data:image\/svg\+xml/i.test(url)) mediaType = 'image/svg+xml'
    if (!css && mediaType === 'application/octet-stream') {
      const head = new TextDecoder().decode(data.subarray(0, 256))
      if (/<svg[\s>]/i.test(head)) mediaType = 'image/svg+xml'
      else if (/^(wOF2|wOFF|OTTO)/.test(head) || head.startsWith('\u0000\u0001\u0000\u0000'))
        mediaType = fontType(head)
      else return null
    }
    if (css)
      data = new TextEncoder().encode(await cleanCss(new TextDecoder().decode(data), fileFor))
    const href = `${css ? 'styles' : 'files'}/${files.length + 1}.${extensionFor(mediaType)}`
    files.push({ href, mediaType, bytes: data })
    byUrl.set(url, href)
    return href
  }

  // every section's document first: links and the contents point across them
  const sections = book.sections ?? []
  const docs: (Document | null)[] = []
  for (const section of sections) {
    if (!section.load) {
      docs.push(null)
      continue
    }
    try {
      const url = await section.load()
      docs.push(parse(await (await fetch(url)).text()))
    } catch {
      docs.push(null)
    }
  }
  const chapterOf = new Map<number, string>()
  docs.forEach((doc, i) => doc && chapterOf.set(i, `chapter-${chapterOf.size + 1}.xhtml`))

  let ids = 0
  /** an element's id, made when it has none */
  const idOf = (el: Element | null | undefined) => {
    if (!el || !(el instanceof Element)) return ''
    if (!el.id) el.id = `go-${++ids}`
    return el.id
  }
  /** where an href of the book goes: `chapter-N.xhtml#id`, or null */
  const target = async (href: string, from?: (typeof sections)[number]): Promise<string | null> => {
    try {
      const resolved = from?.resolveHref ? from.resolveHref(href) : href
      const result = await book.resolveHref?.(resolved)
      if (!result || result.index < 0) return null
      const chapter = chapterOf.get(result.index)
      const doc = docs[result.index]
      if (!chapter || !doc) return null
      const anchor = result.anchor?.(doc)
      const id = typeof anchor === 'object' ? idOf(anchor as Element) : ''
      return id ? `${chapter}#${id}` : chapter
    } catch {
      return null
    }
  }

  // the contents, before the documents are written: entries may add ids
  const titles = new Map<string, string>()
  const toc = async (items: FoliateTocItem[] | undefined): Promise<TocEntry[]> => {
    const out: TocEntry[] = []
    for (const item of items ?? []) {
      const href = item.href ? await target(item.href) : null
      const label = text(item.label).trim()
      if (href && label) {
        const chapter = href.replace(/#.*/, '')
        if (!titles.has(chapter)) titles.set(chapter, label)
      }
      const children = await toc(item.subitems)
      if (href && label) {
        out.push({ label, href, ...(children.length ? { children } : {}) })
      } else out.push(...children)
    }
    return out
  }
  const contents = await toc(book.toc)

  const language = list(book.metadata?.language)[0] || 'en'
  const chapters: Book['chapters'] = []
  for (const [i, doc] of docs.entries()) {
    if (!doc) continue
    const href = chapterOf.get(i)!
    const body = doc.body ?? doc.querySelector('body')
    if (!body) continue
    // stylesheets: linked and inline
    const stylesheets: string[] = []
    for (const link of doc.querySelectorAll('link[href]')) {
      if (!/stylesheet/i.test(link.getAttribute('rel') ?? '')) continue
      const path = await fileFor(link.getAttribute('href')!, true)
      if (path && !stylesheets.includes(path)) stylesheets.push(path)
    }
    for (const style of doc.querySelectorAll('style')) {
      const css = await cleanCss(style.textContent ?? '', fileFor)
      const url = `data:text/css;charset=utf-8,${encodeURIComponent(css)}`
      const path = await fileFor(url, true)
      if (path && !stylesheets.includes(path)) stylesheets.push(path)
    }
    for (const el of body.querySelectorAll(DROP)) el.remove()
    for (const el of [body, ...body.querySelectorAll('*')]) {
      for (const attr of [...el.attributes]) {
        const name = attr.name.toLowerCase()
        // a legacy `background="https://…"` would be fetched when Save As PDF draws the page
        if (name.startsWith('on') || name === 'background') el.removeAttribute(attr.name)
        else if (name === 'style') el.setAttribute(attr.name, await cleanCss(attr.value, fileFor))
      }
    }
    // pictures: our own copies, or left out
    for (const img of body.querySelectorAll('img, image')) {
      const attr =
        img.localName === 'image' ? (img.hasAttribute('href') ? 'href' : 'xlink:href') : 'src'
      const src = img.getAttribute(attr) ?? ''
      const path = src ? await fileFor(src) : null
      if (path) {
        img.setAttribute(attr, path)
        img.removeAttribute('srcset')
      } else img.remove()
    }
    // links: to a chapter, kept outside the book, dropped otherwise
    for (const a of body.querySelectorAll('a[href]')) {
      const value = a.getAttribute('href')!
      if (/^(https?|mailto):/i.test(value)) continue
      const to = await target(value, sections[i])
      if (to) a.setAttribute('href', to.startsWith(`${href}#`) ? to.slice(href.length) : to)
      else a.removeAttribute('href')
    }
    const markup = new XMLSerializer()
      .serializeToString(body)
      .replace(/^<body[^>]*>/, '')
      .replace(/<\/body>$/, '')
      .replace(/^<body[^>]*\/>$/, '')
      .replaceAll(` xmlns="${XHTML}"`, '')
    const title: string =
      titles.get(href) ||
      body.querySelector('h1,h2,h3')?.textContent?.trim() ||
      `${chapters.length + 1}`
    chapters.push({
      href,
      title,
      xhtml: xhtmlDocument(title, markup, {
        lang: language,
        dir: body.getAttribute('dir') ?? doc.documentElement.dir,
        stylesheets,
      }),
    })
  }

  let cover: BookFile | undefined
  try {
    const blob = await book.getCover?.()
    if (blob) {
      const data = new Uint8Array(await blob.arrayBuffer())
      const mediaType = sniffMediaType(data)
      if (mediaType.startsWith('image/'))
        cover = { href: `cover.${extensionFor(mediaType)}`, mediaType, bytes: data }
    }
  } catch {
    // a book without a readable cover
  }

  const m = book.metadata ?? {}
  // a comic book's reader names it after its file, extension and all
  const named = text(m.title).trim()
  const title = (named !== fileName && named) || fileName.replace(/\.[^.]+$/, '')
  const identifier =
    text(m.identifier).trim() || (bytes ? await hashId(bytes) : `urn:uuid:${crypto.randomUUID()}`)
  return {
    metadata: {
      title,
      authors: list(m.author),
      language,
      identifier,
      ...(text(m.publisher) ? { publisher: text(m.publisher) } : {}),
      ...(m.description ? { description: plain(text(m.description)) } : {}),
      ...(text(m.published) ? { date: text(m.published) } : {}),
    },
    ...(cover ? { cover } : {}),
    chapters,
    files,
    toc: contents,
    ...(book.dir === 'rtl' || book.dir === 'ltr' ? { pageProgression: book.dir } : {}),
    ...(book.rendition?.layout === 'pre-paginated' ? { fixedLayout: true } : {}),
  }
}

function fontType(head: string): string {
  if (head.startsWith('wOF2')) return 'font/woff2'
  if (head.startsWith('wOFF')) return 'font/woff'
  if (head.startsWith('OTTO')) return 'font/otf'
  return 'font/ttf'
}

/** a description's text without its markup */
const plain = (html: string) =>
  new DOMParser().parseFromString(trustedHtml(html), 'text/html').body.textContent?.trim() ?? ''

/** a stable identifier from the bytes, for books without one */
async function hashId(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes.slice()))
  const hex = Array.from(digest.subarray(0, 16), (b) => b.toString(16).padStart(2, '0')).join('')
  return `urn:uuid:${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** CSS with its own files' `url()`s kept as the book's files and every other one dropped */
async function cleanCss(
  css: string,
  fileFor: (url: string) => Promise<string | null>,
): Promise<string> {
  const urls = [...css.matchAll(/url\(\s*(["']?)([^"')]*)\1\s*\)/gi)]
  let out = css.replace(/@import[^;]*;/gi, '')
  for (const [whole, , url] of urls) {
    const path = url ? await fileFor(url) : null
    // stylesheets live in styles/, the files in files/
    out = out.replace(whole, path ? `url("../${path}")` : 'none')
  }
  return out
}
