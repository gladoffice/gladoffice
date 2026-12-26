// SPDX-License-Identifier: Apache-2.0
/**
 * The PDF's bookmarks (its outline) from the document's headings (docs/spec/docs-pdf-export.md,
 * Bookmarks): each heading 1–6 a bookmark to where it starts, nested by level; and the web
 * links a sheet shows. Loaded with the PDF export only.
 */
import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNull,
  PDFNumber,
  type PDFDocument,
  type PDFPage,
  type PDFRef,
} from 'pdf-lib'
import { lineShows } from '@gladoffice/pdf-text'
import { shownHeadingLevel } from '@gladoffice/docs-core/editor/headings'

/** a heading where it starts: its page and its top, PDF points from the page's top */
export interface OutlineHeading {
  title: string
  /** 1–6 */
  level: number
  page: PDFPage
  top: number
}

interface OutlineNode {
  heading: OutlineHeading
  children: OutlineNode[]
}

/** the headings nested by level: a heading holds the deeper ones after it (a skipped level nests one deep) */
export function outlineTree(headings: readonly OutlineHeading[]): OutlineNode[] {
  const roots: OutlineNode[] = []
  const open: OutlineNode[] = []
  for (const heading of headings) {
    const title = heading.title.replace(/\s+/g, ' ').trim()
    if (!title) continue
    const node: OutlineNode = { heading: { ...heading, title }, children: [] }
    while (open.length && open.at(-1)!.heading.level >= heading.level) open.pop()
    ;(open.at(-1)?.children ?? roots).push(node)
    open.push(node)
  }
  return roots
}

const count = (nodes: readonly OutlineNode[]): number =>
  nodes.reduce((n, node) => n + 1 + count(node.children), 0)

/** writes the outline into `pdf` (nothing when there are no headings); every level starts open */
export function addOutline(pdf: PDFDocument, headings: readonly OutlineHeading[]): void {
  const roots = outlineTree(headings)
  if (!roots.length) return
  const context = pdf.context
  const outlines = context.nextRef()
  const write = (nodes: readonly OutlineNode[], parent: PDFRef): PDFRef[] => {
    const refs = nodes.map(() => context.nextRef())
    nodes.forEach((node, i) => {
      const { page, top, title } = node.heading
      const kids = write(node.children, refs[i]!)
      const y = Math.max(0, page.getHeight() - top)
      const dict = context.obj({}) as PDFDict
      dict.set(PDFName.of('Title'), PDFHexString.fromText(title))
      dict.set(PDFName.of('Parent'), parent)
      if (i > 0) dict.set(PDFName.of('Prev'), refs[i - 1]!)
      if (i < refs.length - 1) dict.set(PDFName.of('Next'), refs[i + 1]!)
      if (kids.length) {
        dict.set(PDFName.of('First'), kids[0]!)
        dict.set(PDFName.of('Last'), kids.at(-1)!)
        dict.set(PDFName.of('Count'), PDFNumber.of(count(node.children)))
      }
      const dest = PDFArray.withContext(context)
      dest.push(page.ref)
      dest.push(PDFName.of('XYZ'))
      dest.push(PDFNull)
      dest.push(PDFNumber.of(Math.round(y * 100) / 100))
      dest.push(PDFNull)
      dict.set(PDFName.of('Dest'), dest)
      context.assign(refs[i]!, dict)
    })
    return refs
  }
  const top = write(roots, outlines)
  const root = context.obj({}) as PDFDict
  root.set(PDFName.of('Type'), PDFName.of('Outlines'))
  root.set(PDFName.of('First'), top[0]!)
  root.set(PDFName.of('Last'), top.at(-1)!)
  root.set(PDFName.of('Count'), PDFNumber.of(count(roots)))
  context.assign(outlines, root)
  pdf.catalog.set(PDFName.of('Outlines'), outlines)
  pdf.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'))
}

/**
 * The text of `heading` the page shows: No Markup hides deleted text with `display: none`,
 * which `textContent` still reads into the bookmark (docs-pdf-export.md, Markup). `start` is
 * the first node with words.
 */
function shownText(heading: HTMLElement): { text: string; start?: Text } {
  const view = heading.ownerDocument.defaultView!
  const walker = heading.ownerDocument.createTreeWalker(
    heading,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
  )
  let text = ''
  let start: Text | undefined
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const isText = node.nodeType === Node.TEXT_NODE
    // a line break (Shift+Enter) separates words, as the page shows them
    if (!isText && node.nodeName !== 'BR') continue
    let shown = true
    const first = isText ? node.parentElement : (node as Element)
    for (let el = first; shown && el && el !== heading; el = el.parentElement)
      shown = view.getComputedStyle(el).display !== 'none'
    if (!shown) continue
    text += isText ? (node as Text).data : ' '
    if (isText && (node as Text).data.trim()) start ??= node as Text
  }
  return { text, start }
}

/**
 * The headings a sheet shows (its page): every heading block whose first line of words the
 * sheet shows, with that line's top in CSS px from the sheet's top. The block's own box does
 * not tell: it can start above the page's window, or on the page before with a page break.
 */
export function sheetHeadings(sheet: HTMLElement): { title: string; level: number; top: number }[] {
  const origin = sheet.getBoundingClientRect()
  const range = sheet.ownerDocument.createRange()
  const out: { title: string; level: number; top: number }[] = []
  for (const heading of sheet.querySelectorAll<HTMLElement>(
    '.pv-content > :is(h1, h2, h3, h4, h5, h6, [aria-level])',
  )) {
    const { text, start } = shownText(heading)
    if (!start) continue
    range.selectNodeContents(start)
    const line = range.getClientRects()[0] ?? heading.getBoundingClientRect()
    if (!lineShows(heading, line, sheet)) continue
    // with its number, as Word names its bookmarks
    const title = `${heading.dataset.marker ?? ''} ${text}`.trim()
    out.push({ title, level: shownHeadingLevel(heading), top: line.top - origin.top })
  }
  return out
}

/** A link of the page, in page px. */
export interface SheetLink {
  url: string
  left: number
  top: number
  right: number
  bottom: number
}

/** The web and mail links a laid-out sheet shows, one rectangle per line box. */
export function sheetLinks(sheet: HTMLElement): SheetLink[] {
  const origin = sheet.getBoundingClientRect()
  const links: SheetLink[] = []
  for (const anchor of sheet.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    const url = anchor.getAttribute('href')?.trim() ?? ''
    if (!/^(https?:|mailto:)/i.test(url)) continue
    for (const rect of anchor.getClientRects()) {
      if (!lineShows(anchor, rect, sheet)) continue
      links.push({
        url,
        left: rect.left - origin.left,
        top: rect.top - origin.top,
        right: rect.right - origin.left,
        bottom: rect.bottom - origin.top,
      })
    }
  }
  return links
}
