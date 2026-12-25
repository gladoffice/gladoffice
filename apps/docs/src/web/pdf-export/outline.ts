// SPDX-License-Identifier: Apache-2.0
/**
 * The PDF's bookmarks (its outline) from the document's headings (docs/spec/docs-pdf-export.md,
 * Bookmarks): each heading 1–6 a bookmark to where it starts, nested by level. Loaded with the
 * PDF export only.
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
 * which `textContent` still reads into the bookmark (docs-pdf-export.md, Markup).
 */
function shownText(heading: HTMLElement): string {
  const view = heading.ownerDocument.defaultView!
  const walker = heading.ownerDocument.createTreeWalker(
    heading,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
  )
  let text = ''
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const isText = node.nodeType === Node.TEXT_NODE
    // a line break (Shift+Enter) separates words, as the page shows them
    if (!isText && node.nodeName !== 'BR') continue
    let shown = true
    const first = isText ? node.parentElement : (node as Element)
    for (let el = first; shown && el && el !== heading; el = el.parentElement)
      shown = view.getComputedStyle(el).display !== 'none'
    if (shown) text += isText ? (node as Text).data : ' '
  }
  return text
}

/**
 * The headings a sheet shows (its page): every heading block whose top lies inside the
 * page's text window, with its top in CSS px from the sheet's top. A heading the preview
 * clips to another page belongs to the page where it starts.
 */
export function sheetHeadings(sheet: HTMLElement): { title: string; level: number; top: number }[] {
  const origin = sheet.getBoundingClientRect()
  const out: { title: string; level: number; top: number }[] = []
  for (const heading of sheet.querySelectorAll<HTMLElement>(
    '.pv-content > :is(h1, h2, h3, h4, h5, h6, [aria-level])',
  )) {
    const window = heading.closest('.pv-clip')?.getBoundingClientRect() ?? origin
    const box = heading.getBoundingClientRect()
    if (box.height <= 0 || box.top < window.top - 1 || box.top >= window.bottom) continue
    const text = shownText(heading)
    if (!text.trim()) continue
    // with its number, as Word names its bookmarks
    const title = `${heading.dataset.marker ?? ''} ${text}`.trim()
    out.push({ title, level: shownHeadingLevel(heading), top: box.top - origin.top })
  }
  return out
}
