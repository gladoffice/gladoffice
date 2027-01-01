// SPDX-License-Identifier: Apache-2.0
/**
 * A tagged PDF (docs/spec/document-accessibility.md, Part B): the structure tree a screen reader
 * walks, over the words `drawWords` draws and the page picture under them. What no element
 * claims is an artifact.
 */
import { isStrictLanguageTag } from '@gladoffice/gladformat/metadata'
import { escapeMarkup } from '@gladoffice/platform/escape'
import {
  PDFDict,
  type PDFDocument,
  PDFHexString,
  PDFName,
  PDFNull,
  PDFNumber,
  type PDFObject,
  PDFOperator,
  PDFOperatorNames as Op,
  type PDFImage,
  type PDFPage,
  type PDFRef,
  PDFString,
  clip,
  concatTransformationMatrix,
  drawObject,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  utf8Encode,
} from 'pdf-lib'
import type { Rect } from './words'

/** An element of the structure tree. It takes its place under its parent with its first content. */
export interface PdfTag {
  role: string
  /** none: at the top of the document */
  parent?: PdfTag | undefined
  /** what a figure shows */
  alt?: string
  /** the text of an element that is in the page picture only */
  actualText?: string
  lang?: string
  /** a table cell's (header cells name their column) */
  header?: boolean
  colSpan?: number
  rowSpan?: number
}

/** Content of a page, in reading order: words that name it (`Word.run`), or a part of the picture. */
export interface PageRun {
  tag: PdfTag
  /** page px */
  picture?: Rect
  /** no content, but an element all the same: an empty cell keeps its column */
  empty?: true
}

/** A list that the next paragraph may go on with: its level, what tells it from another, its last item. */
export interface OpenList {
  level: number
  id: string
  list: PdfTag
  body: PdfTag
}

/**
 * A list paragraph's body, in the list it goes on with or in a new one. `open` holds the lists
 * still open, the outermost first; a deeper one stands in the item before it.
 */
export function listItem(
  open: OpenList[],
  level: number,
  id: string,
  parent: PdfTag | undefined,
): PdfTag {
  while (open.length && open.at(-1)!.level > level) open.pop()
  if (open.at(-1)?.level === level && open.at(-1)!.id !== id) open.pop()
  let own = open.at(-1)
  if (own?.level !== level) {
    const list: PdfTag = { role: 'L', parent: own ? own.body : parent }
    own = { level, id, list, body: list }
    open.push(own)
  }
  own.body = { role: 'LBody', parent: { role: 'LI', parent: own.list } }
  return own.body
}

const ARTIFACT = PDFOperator.of(Op.BeginMarkedContent, [PDFName.of('Artifact')])
const END = PDFOperator.of(Op.EndMarkedContent)

interface Element {
  ref: PDFRef
  kids: PDFObject[]
  /** the page of the contents given by their number alone */
  page?: PDFPage
}

export class PdfTags {
  private readonly root: PDFRef
  private readonly elements = new Map<PdfTag | null, Element>()
  /** ParentTree: what holds each page's marked contents, and each link */
  private readonly parents: PDFObject[] = []

  constructor(private readonly pdf: PDFDocument) {
    this.root = pdf.context.nextRef()
    this.elements.set(null, { ref: pdf.context.nextRef(), kids: [] })
  }

  private element(tag: PdfTag | null): Element {
    let found = this.elements.get(tag)
    if (!found) {
      found = { ref: this.pdf.context.nextRef(), kids: [] }
      this.elements.set(tag, found)
      this.element(tag!.parent ?? null).kids.push(found.ref)
    }
    return found
  }

  /** The page's runs in the tree; gives what opens the marked content of one of them. */
  page(page: PDFPage, runs: readonly PageRun[]): (run: number | undefined) => PDFOperator {
    const { context } = this.pdf
    const held = runs.map(({ tag, empty }, id) => {
      const element = this.element(tag)
      if (empty) return PDFNull
      element.page ??= page
      element.kids.push(
        element.page === page
          ? PDFNumber.of(id)
          : context.obj({ Type: 'MCR', Pg: page.ref, MCID: id }),
      )
      return element.ref
    })
    page.node.set(PDFName.of('StructParents'), context.obj(this.parents.length))
    page.node.set(PDFName.of('Tabs'), PDFName.of('S'))
    this.parents.push(context.register(context.obj(held)))
    return (run) =>
      run === undefined
        ? ARTIFACT
        : PDFOperator.of(Op.BeginMarkedContentSequence, [
            PDFName.of(runs[run]!.tag.role),
            `<</MCID ${run}>>`,
          ])
  }

  link(page: PDFPage, annotation: PDFRef, tag: PdfTag, contents: string): void {
    const { context } = this.pdf
    const { ref, kids } = this.element(tag)
    kids.push(context.obj({ Type: 'OBJR', Pg: page.ref, Obj: annotation }))
    const dict = context.lookup(annotation) as PDFDict
    dict.set(PDFName.of('StructParent'), context.obj(this.parents.length))
    dict.set(PDFName.of('Contents'), PDFHexString.fromText(contents))
    this.parents.push(ref)
  }

  /** Every link is in an element. */
  private linksTagged(): boolean {
    return this.pdf.getPages().every(({ node }) => {
      const links = node.Annots()
      return !links?.asArray().some((_, i) => !links.lookup(i, PDFDict).has(PARENT))
    })
  }

  /** Writes the tree; nothing is added after it. */
  finish({
    lang,
    title,
    complete = false,
  }: {
    lang?: string | undefined
    title?: string | undefined
    /** nothing else keeps the file from PDF/UA: it gets the mark when its structure meets it too */
    complete?: boolean
  }): void {
    const { context, catalog } = this.pdf
    const notes: PDFObject[] = []
    for (const [tag, { ref, kids, page }] of this.elements) {
      const dict = context.obj({
        S: tag?.role ?? 'Document',
        P: tag ? this.element(tag.parent ?? null).ref : this.root,
        ...(page && { Pg: page.ref }),
        ...(kids.length && { K: kids.length === 1 ? kids[0]! : kids }),
      })
      const text = (key: string, value: string | undefined) =>
        value && dict.set(PDFName.of(key), PDFHexString.fromText(value))
      text('Alt', tag?.alt)
      text('ActualText', tag?.actualText)
      text('Lang', tag?.lang)
      if (tag?.role === 'Note') {
        // in the order of the strings, as a name tree needs them
        const id = PDFString.of(`note-${String(notes.length / 2 + 1).padStart(6, '0')}`)
        dict.set(PDFName.of('ID'), id)
        notes.push(id, ref)
      }
      const { header, colSpan = 1, rowSpan = 1 } = tag ?? {}
      if (header || colSpan > 1 || rowSpan > 1)
        dict.set(
          PDFName.of('A'),
          context.obj({
            O: 'Table',
            ...(header && { Scope: 'Column' }),
            ...(colSpan > 1 && { ColSpan: colSpan }),
            ...(rowSpan > 1 && { RowSpan: rowSpan }),
          }),
        )
      context.assign(ref, dict)
    }
    const nums = this.parents.flatMap((parent, i) => [context.obj(i), parent])
    context.assign(
      this.root,
      context.obj({
        Type: 'StructTreeRoot',
        K: this.elements.get(null)!.ref,
        ParentTree: context.register(context.obj({ Nums: nums })),
        ParentTreeNextKey: this.parents.length,
        ...(notes.length && { IDTree: context.register(context.obj({ Names: notes })) }),
      }),
    )
    catalog.set(PDFName.of('StructTreeRoot'), this.root)
    catalog.set(PDFName.of('MarkInfo'), context.obj({ Marked: true }))
    if (lang) catalog.set(PDFName.of('Lang'), PDFHexString.fromText(lang))
    if (!title?.trim()) return
    this.pdf.setTitle(title, { showInWindowTitleBar: true })
    const marked =
      complete &&
      isStrictLanguageTag(lang ?? '') &&
      meetsUa(this.elements.keys()) &&
      this.linksTagged()
    const data = utf8Encode(xmp(title, marked), false)
    const stream = context.stream(data, { Type: 'Metadata', Subtype: 'XML' })
    catalog.set(PDFName.of('Metadata'), context.register(stream))
  }
}

const PARENT = PDFName.of('StructParent')

/** What the file says of itself (ISO 14289-1, 5 and 7.1). */
const xmp = (title: string, marked: boolean) =>
  '<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/">' +
  '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
  '<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title><rdf:Alt>' +
  `<rdf:li xml:lang="x-default">${escapeMarkup(title)}</rdf:li></rdf:Alt></dc:title></rdf:Description>` +
  (marked
    ? '<rdf:Description rdf:about="" xmlns:pdfuaid="http://www.aiim.org/pdfua/ns/id/">' +
      '<pdfuaid:part>1</pdfuaid:part></rdf:Description>'
    : '') +
  '</rdf:RDF></x:xmpmeta><?xpacket end="w"?>'

/** Whether the structure keeps the rules of PDF/UA-1 that turn on the document's content. */
function meetsUa(tags: Iterable<PdfTag | null>): boolean {
  const kids = new Map<PdfTag | null, PdfTag[]>()
  for (const tag of tags) {
    if (!tag) continue
    const parent = tag.parent ?? null
    const own = kids.get(parent)
    if (own) own.push(tag)
    else kids.set(parent, [tag])
  }
  const under = (tag: PdfTag | null) => kids.get(tag) ?? []
  let level = 0
  const meets = (tag: PdfTag): boolean => {
    const heading = Number(/^H(\d)$/.exec(tag.role)?.[1] ?? 0)
    if (heading > level + 1) return false
    level = heading || level
    if (/^(?:Figure|Formula)$/.test(tag.role) && !tag.alt?.trim() && !tag.actualText) return false
    if (tag.role === 'Table') {
      const rows = under(tag).map(under)
      if (!rows[0]?.every((cell) => cell.header) || !fillsGrid(rows)) return false
    }
    return (!tag.lang || isStrictLanguageTag(tag.lang)) && under(tag).every(meets)
  }
  return under(null).every(meets)
}

/** Whether a table's rows are all as wide, without a hole or an overlap. */
function fillsGrid(rows: readonly PdfTag[][]): boolean {
  /** by column, the rows that a cell above still takes */
  let taken: number[] = []
  let width: number | undefined
  for (const cells of rows) {
    const row = [...taken]
    let at = 0
    for (const { colSpan = 1, rowSpan = 1 } of cells) {
      while (row[at]) at++
      for (const end = at + colSpan; at < end; at++) {
        if (row[at]) return false
        row[at] = rowSpan
      }
    }
    if (row.includes(0) || row.length !== (width ??= row.length)) return false
    taken = row.map((left) => left - 1)
  }
  return !taken.some(Boolean)
}

/** `draw` as what a screen reader passes over. */
export function asArtifact(page: PDFPage, draw: () => void): void {
  page.pushOperators(ARTIFACT)
  draw()
  page.pushOperators(END)
}

/**
 * The parts of the page picture that are content (figures, text only the picture has): each is
 * drawn once more over itself, which changes no pixel and gives its element a place on the page.
 */
export function drawPictureRuns(
  page: PDFPage,
  image: PDFImage,
  runs: readonly PageRun[],
  pxToPt: number,
  open: (run: number) => PDFOperator,
): void {
  const { width, height } = page.getSize()
  let name: PDFName | undefined
  runs.forEach(({ picture }, run) => {
    if (!picture) return
    name ??= page.node.newXObject('Image', image.ref)
    page.pushOperators(
      open(run),
      pushGraphicsState(),
      rectangle(
        picture.left * pxToPt,
        height - picture.bottom * pxToPt,
        (picture.right - picture.left) * pxToPt,
        (picture.bottom - picture.top) * pxToPt,
      ),
      clip(),
      endPath(),
      concatTransformationMatrix(width, 0, 0, height, 0, 0),
      drawObject(name),
      popGraphicsState(),
      END,
    )
  })
}
