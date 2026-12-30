// SPDX-License-Identifier: Apache-2.0
import { trustedHtml } from '@gladoffice/platform/trusted-types'
/**
 * Save As PDF (docs/spec/viewers.md, E-book): the chapters laid out by the browser on A5
 * pages in a hidden frame without scripts, each page written with the repository's PDF
 * path: a picture of the page under its words as real, selectable text
 * (`@gladoffice/pdf-text`, pdf-lib), in Carlito, the font the layout used, and for the
 * scripts Carlito lacks in the GladOffice script fallbacks (`fallbackRuns`: the Noto
 * faces, subset by `sfntBytes`; fetched on Save As PDF only). A character none of them
 * draws (an emoji) stays in the page picture on its own. Each chapter starts a page; a
 * block never splits unless it is taller than a page. A comic's pages are one picture
 * per page. Page colours are document content: black on white.
 */
import carlito from '@gladoffice/ui/fonts/Carlito-Regular.ttf?url'
import carlitoBold from '@gladoffice/ui/fonts/Carlito-Bold.ttf?url'
import carlitoItalic from '@gladoffice/ui/fonts/Carlito-Italic.ttf?url'
import carlitoBoldItalic from '@gladoffice/ui/fonts/Carlito-BoldItalic.ttf?url'
import type { FaceSource, OutlineHeading, PdfPlace } from '@gladoffice/pdf-text'
import type { PDFPage } from 'pdf-lib'
import type { Book, TocEntry } from '../book'

type Fonts = typeof import('@gladoffice/fonts')
type PdfText = typeof import('@gladoffice/pdf-text')

/**
 * Faces for the characters of `text` Carlito does not draw: each GladOffice script
 * fallback's subsets (Noto Sans SC, JP, KR, Arabic, Thai, …), served to the face loader
 * from `memory` under URLs of their own.
 */
export async function fallbackFaces(
  text: string,
  carlitoFace: { has(codePoint: number): boolean } | null,
  fonts: Fonts,
  memory: Map<string, Uint8Array>,
): Promise<FaceSource[]> {
  const missing = [...new Set(text)]
    .filter((char) => !/\s|\p{Cf}/u.test(char) && !carlitoFace?.has(char.codePointAt(0)!))
    .join('')
  if (!missing) return []
  // a joiner shapes the letters beside it (an eyelash ra), whichever face draws them
  const joiners = [...new Set(text.match(/[\u200c\u200d]/g))].join('')
  const results = await Promise.all(
    [...fonts.fallbackText(missing)].map(([family, chars]) =>
      fonts.sfntBytes(family, 400, [...chars].join('') + joiners),
    ),
  )
  const faces = []
  for (const result of results) {
    if (!result.ok) continue
    for (const face of result.faces) {
      const url = `gladoffice-ebook-font:${memory.size}`
      memory.set(url, face.bytes)
      faces.push({ url, bold: false, italic: false, fallback: true })
    }
  }
  return faces
}

/** Whether one of `faces` draws a code point. */
async function drawer(faces: { url: string }[], load: ReturnType<PdfText['faceLoader']>) {
  const loaded = await Promise.all(
    faces.map((face) => load({ ...face, bold: false, italic: false })),
  )
  return (codePoint: number) => loaded.some((face) => face?.has(codePoint))
}

/** A5 in CSS px and PDF points */
const PAGE_PX = { width: 559, height: 794 }
const PAGE_PT: [number, number] = [419.53, 595.28]
const MARGIN_PX = 48
const PX_TO_PT = PAGE_PT[0] / PAGE_PX.width

const bookHref = (chapter: string, href: string) => (href.startsWith('#') ? chapter + href : href)

export function pdfPlaces(
  pages: { out: PDFPage; chapter: string; ids: { id: string; top: number }[] }[],
) {
  const places = new Map<string, PdfPlace>()
  for (const { out, chapter, ids } of pages) {
    if (!places.has(chapter)) places.set(chapter, { page: out, top: 0 })
    for (const { id, top } of ids) {
      const href = `${chapter}#${id}`
      if (!places.has(href)) places.set(href, { page: out, top })
    }
  }
  return places
}

export function tocHeadings(book: Book, places: ReadonlyMap<string, PdfPlace>): OutlineHeading[] {
  const headings: OutlineHeading[] = []
  const visit = (entries: TocEntry[], level: number) => {
    for (const { label, href, children } of entries) {
      const place = places.get(href) ?? places.get(href.split('#')[0]!)
      if (place) headings.push({ title: label, level, ...place })
      if (children) visit(children, place ? level + 1 : level)
    }
  }
  if (book.toc.length) visit(book.toc, 1)
  else if (!book.fixedLayout && book.chapters.length > 1)
    visit(
      book.chapters.map(({ title, href }) => ({ label: title, href })),
      1,
    )
  return headings
}

interface Slice {
  /** the block's index */
  block: number
  /** how much of the block is above this page (a block taller than a page) */
  offset: number
}

/** The blocks on pages: chapters start a page; a block taller than a page is cut into pages. */
export function packPages(
  blocks: { height: number; chapterStart: boolean }[],
  pageHeight: number,
): Slice[][] {
  const pages: Slice[][] = []
  let page: Slice[] = []
  let used = 0
  const flush = () => {
    if (page.length) pages.push(page)
    page = []
    used = 0
  }
  blocks.forEach(({ height, chapterStart }, block) => {
    if (page.length && (chapterStart || used + height > pageHeight)) flush()
    if (height > pageHeight) {
      for (let offset = 0; offset < height; offset += pageHeight) pages.push([{ block, offset }])
      return
    }
    page.push({ block, offset: 0 })
    used += height
  })
  flush()
  return pages
}

const face = (url: string, weight: number, style: string) =>
  `@font-face{font-family:"Carlito";src:url("${new URL(url, document.baseURI).href}");font-weight:${weight};font-style:${style}}`

const PAGE_CSS = `
${face(carlito, 400, 'normal')}${face(carlitoBold, 700, 'normal')}
${face(carlitoItalic, 400, 'italic')}${face(carlitoBoldItalic, 700, 'italic')}
html,body{margin:0;padding:0;background:#fff;color:#000}
body{font:15px/1.5 "Carlito",sans-serif}
.flow,.page-body{width:${PAGE_PX.width - 2 * MARGIN_PX}px}
.flow>*,.page-body>*{margin-top:0}
.page{position:relative;width:${PAGE_PX.width}px;height:${PAGE_PX.height}px;overflow:hidden;background:#fff}
.page-body{position:absolute;left:${MARGIN_PX}px;top:${MARGIN_PX}px;height:${PAGE_PX.height - 2 * MARGIN_PX}px;overflow:hidden}
.page.picture .page-body{left:0;top:0;width:${PAGE_PX.width}px;height:${PAGE_PX.height}px;display:flex;align-items:center;justify-content:center}
img{max-width:100%;max-height:${PAGE_PX.height - 2 * MARGIN_PX}px;height:auto}
.page.picture img{max-height:${PAGE_PX.height}px;max-width:${PAGE_PX.width}px}
h1{font-size:1.6em;line-height:1.2}h2{font-size:1.3em}h3{font-size:1.1em}
a{color:inherit}pre{white-space:pre-wrap}table{border-collapse:collapse}td,th{border:1px solid #888;padding:2px 4px}
`

/** The book as a PDF; `onProgress` after each page. */
export async function toPdf(
  book: Book,
  onProgress?: (done: number, total: number) => void,
): Promise<Uint8Array> {
  const [{ domToForeignObjectSvg }, { PDFDocument }, text, fonts] = await Promise.all([
    import('modern-screenshot'),
    import('pdf-lib'),
    import('@gladoffice/pdf-text'),
    import('@gladoffice/fonts'),
  ])
  const frame = document.createElement('iframe')
  // same origin to lay it out and read it; no scripts
  frame.setAttribute('sandbox', 'allow-same-origin')
  frame.setAttribute('aria-hidden', 'true')
  frame.tabIndex = -1
  frame.style.cssText = `position:fixed;left:-100000px;top:0;width:${PAGE_PX.width}px;height:${PAGE_PX.height}px;border:0;pointer-events:none`
  const urls: string[] = []
  try {
    await new Promise<void>((resolve) => {
      frame.addEventListener('load', () => resolve(), { once: true })
      frame.srcdoc = trustedHtml(
        `<!doctype html><html><head><meta charset="utf-8"><style>${PAGE_CSS}</style></head><body></body></html>`,
      )
      document.body.append(frame)
    })
    const doc = frame.contentDocument!
    const files = new Map(book.files.map((f) => [f.href, f]))
    if (book.cover && !files.has(book.cover.href)) files.set(book.cover.href, book.cover)
    // every chapter's blocks, in one flow to measure them
    const flow = doc.createElement('div')
    flow.className = 'flow'
    doc.body.append(flow)
    const targets = new Set<string>()
    const entries = [...book.toc]
    for (const { href, children } of entries) {
      targets.add(href)
      if (children) entries.push(...children)
    }
    const blocks: { el: Element; chapterStart: boolean; chapter: string }[] = []
    for (const chapter of book.chapters) {
      const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(chapter.xhtml)?.[1] ?? ''
      const parsed = new DOMParser().parseFromString(
        trustedHtml(`<body>${body}</body>`),
        'text/html',
      ).body
      for (const el of parsed.querySelectorAll('script,style,link,iframe,object,embed')) el.remove()
      for (const anchor of parsed.querySelectorAll('a[href*="#"]')) {
        const href = anchor.getAttribute('href')!.trim()
        targets.add(bookHref(chapter.href, href))
      }
      for (const img of parsed.querySelectorAll('img')) {
        const file = files.get(img.getAttribute('src') ?? '')
        if (!file) {
          img.remove()
          continue
        }
        const url = URL.createObjectURL(new Blob([file.bytes.slice()], { type: file.mediaType }))
        urls.push(url)
        img.setAttribute('src', url)
      }
      let first = true
      for (const node of [...parsed.childNodes]) {
        let el: Element
        if (node.nodeType === Node.ELEMENT_NODE) el = node as Element
        else if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) {
          el = doc.createElement('p')
          el.textContent = node.textContent
        } else continue
        const adopted = doc.importNode(el, true)
        flow.append(adopted)
        blocks.push({ el: adopted, chapterStart: first, chapter: chapter.href })
        first = false
      }
    }
    await Promise.all([...doc.images].map((img) => img.decode().catch(() => undefined)))
    await doc.fonts?.ready
    // the faces of the PDF text: Carlito, then the script fallbacks for what it lacks
    const memory = new Map<string, Uint8Array>()
    const load = text.faceLoader(async (url) => memory.get(url) ?? (await text.fetchFace(url)))
    const carlitoFace = await load({ url: carlito, bold: false, italic: false })
    const fallbacks = await fallbackFaces(flow.textContent ?? '', carlitoFace, fonts, memory)
    const drawn = await drawer([{ url: carlito }, ...fallbacks], load)
    text.keepUndrawnInPicture(flow, drawn)
    // a block's height reaches to the next block's top (its margins included)
    const tops = blocks.map((b) => (b.el as HTMLElement).offsetTop)
    const end = flow.offsetTop + flow.scrollHeight
    const sized = blocks.map((b, i) => ({
      chapterStart: b.chapterStart,
      height: Math.max(1, (tops[i + 1] ?? end) - tops[i]!),
    }))
    const bodyHeight = PAGE_PX.height - 2 * MARGIN_PX
    const pages = book.fixedLayout
      ? blocks.map((_, block) => [{ block, offset: 0 }])
      : packPages(sized, bodyHeight)
    flow.remove()

    const pdf = await PDFDocument.create({ updateMetadata: false })
    pdf.registerFontkit(await text.loadFontkit())
    pdf.setTitle(book.metadata.title)
    if (book.metadata.authors.length) pdf.setAuthor(book.metadata.authors.join(', '))
    pdf.setLanguage(book.metadata.language)
    const choose = (style: CSSStyleDeclaration) => {
      const bold = Number(style.fontWeight) >= 600 || style.fontWeight === 'bold'
      const italic = style.fontStyle === 'italic' || style.fontStyle === 'oblique'
      const url = [carlito, carlitoBold, carlitoItalic, carlitoBoldItalic][
        (bold ? 1 : 0) + (italic ? 2 : 0)
      ]!
      return [{ url, bold, italic }, ...fallbacks]
    }
    const written = []
    for (const slices of pages) {
      const page = doc.createElement('div')
      page.className = book.fixedLayout ? 'page picture' : 'page'
      const body = doc.createElement('div')
      body.className = 'page-body'
      page.append(body)
      for (const { block, offset } of slices) {
        const clone = blocks[block]!.el.cloneNode(true) as HTMLElement
        if (offset) {
          const shift = doc.createElement('div')
          shift.style.marginTop = `${-offset}px`
          shift.append(clone)
          body.append(shift)
        } else body.append(clone)
      }
      doc.body.append(page)
      const chapter = blocks[slices[0]!.block]!.chapter
      const links = text.pageLinks(page)
      const ids = []
      const bounds = body.getBoundingClientRect()
      const origin = page.getBoundingClientRect()
      for (const el of body.querySelectorAll('[id]')) {
        if (!targets.has(`${chapter}#${el.id}`)) continue
        // A tall block is cloned on every page it spans. Only its top belongs to the destination.
        const box = el.getClientRects()[0]
        if (!box || box.top < bounds.top - 1 || box.top >= bounds.bottom) continue
        if (doc.defaultView!.getComputedStyle(el).visibility !== 'visible') continue
        ids.push({ id: el.id, top: (box.top - origin.top) * PX_TO_PT })
      }
      const words = await text.readWords(page, choose, load)
      const svg = await domToForeignObjectSvg(page)
      const jpeg = await pdf.embedJpg(await text.pagePicture(page, svg))
      const out = pdf.addPage(PAGE_PT)
      out.drawImage(jpeg, { x: 0, y: 0, width: PAGE_PT[0], height: PAGE_PT[1] })
      written.push({ out, words, chapter, ids, links })
      page.remove()
      onProgress?.(written.length, pages.length)
    }
    const all = written.flatMap((d) => d.words)
    const faces = await text.embedFaces(pdf, all, load, text.subsetter(text.fetchSubsetWasm))
    const places = pdfPlaces(written)
    for (const { out, words, chapter, links } of written) {
      await text.drawWords(out, words, PX_TO_PT, faces)
      text.addLinks(out, links, PX_TO_PT, (href) =>
        text.isWebLink(href) ? href : places.get(bookHref(chapter, href)),
      )
    }
    text.addOutline(pdf, tocHeadings(book, places))
    return await pdf.save()
  } finally {
    frame.remove()
    for (const url of urls) URL.revokeObjectURL(url)
  }
}
