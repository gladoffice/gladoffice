// SPDX-License-Identifier: Apache-2.0
import {
  PDFHexString,
  PDFName,
  PDFNumber,
  type PDFDocument,
  type PDFPage,
  type PDFRef,
} from 'pdf-lib'

export interface PdfPlace {
  page: PDFPage
  /** PDF points from the top of the page */
  top: number
}
/** a place, or without `top` the whole page */
export type PdfTarget = Pick<PdfPlace, 'page'> & Partial<PdfPlace>

export function pdfDestination({ page, top }: PdfTarget) {
  if (top === undefined) return page.doc.context.obj([page.ref, 'Fit'])
  const y = Math.max(0, page.getHeight() - top)
  return page.doc.context.obj([page.ref, 'XYZ', null, Math.round(y * 100) / 100, null])
}

export interface OutlineHeading extends PdfPlace {
  title: string
  level: number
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
      const kids = write(node.children, refs[i]!)
      const dict = context.obj({
        Title: PDFHexString.fromText(node.heading.title),
        Parent: parent,
        Dest: pdfDestination(node.heading),
      })
      if (i > 0) dict.set(PDFName.of('Prev'), refs[i - 1]!)
      if (i < refs.length - 1) dict.set(PDFName.of('Next'), refs[i + 1]!)
      if (kids.length) {
        dict.set(PDFName.of('First'), kids[0]!)
        dict.set(PDFName.of('Last'), kids.at(-1)!)
        dict.set(PDFName.of('Count'), PDFNumber.of(count(node.children)))
      }
      context.assign(refs[i]!, dict)
    })
    return refs
  }
  const top = write(roots, outlines)
  const root = context.obj({})
  root.set(PDFName.of('Type'), PDFName.of('Outlines'))
  root.set(PDFName.of('First'), top[0]!)
  root.set(PDFName.of('Last'), top.at(-1)!)
  root.set(PDFName.of('Count'), PDFNumber.of(count(roots)))
  context.assign(outlines, root)
  pdf.catalog.set(PDFName.of('Outlines'), outlines)
  pdf.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'))
}
