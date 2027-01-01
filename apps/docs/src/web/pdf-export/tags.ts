// SPDX-License-Identifier: Apache-2.0
/**
 * What a sheet's content is, for a tagged PDF (docs/spec/document-accessibility.md, Part B):
 * headings, paragraphs, lists, tables, figures, links and notes in reading order. A block that
 * goes on over several sheets is one element. Headers, footers, repeated header rows and
 * decorative pictures get none.
 */
import {
  isWebLink,
  lineShows,
  listItem,
  shownBox,
  shownPart,
  type OpenList,
  type PageRun,
  type PdfTag,
} from '@gladoffice/pdf-text'

/** the parts of a sheet that hold the document's own content */
const BODY = '.pv-content, .pv-footnotes, .pv-endnotes, .pv-markup'
const NOTE = '.pv-footnote, .pv-comment-bubble'
const REPEATED = '.pv-repeated-rows'
/** what a piece of text is a paragraph of; a note's paragraphs are spans (note-dom.ts) */
const BLOCK = 'p, h1, h2, h3, h4, h5, h6, td, th, div, .pv-footnote span[dir]'
const HEADING = 'h1, h2, h3, h4, h5, h6, [aria-level]'
/** a figure drawn from parts, whose pictures and labels are the figure's own */
const DRAWING = '.doc-chart-frame, .doc-diagram'
const FIGURE = `img, ${DRAWING}`
const DECORATIVE = '[data-decorative]'
const HOLDS_BLOCKS = new Set(['TD', 'TH', 'Note'])

/** a table's cell in a text box, a header or a footer, drawn without a table to tag */
const DRAWN_CELL = '.page-hf-cell'

/** A cell of one paragraph is that paragraph: one element, not two, for most cells of a table. */
const inPlainCell = (block: Element) =>
  !!block.closest('td, th')?.matches(':has(> :only-child)') &&
  block.parentElement!.matches('td, th')

const isFigure = (element: Element) =>
  element.matches(FIGURE) &&
  !element.closest(DECORATIVE) &&
  !element.parentElement!.closest(DRAWING)

const isEmptyCell = (element: Element) =>
  element.matches('td, th') &&
  !element.textContent!.trim() &&
  !element.querySelector(`${FIGURE}, math`)

/** A shape that is in the page picture only: nothing in the file says that it is there. */
const isWordlessShape = (element: Element) =>
  element.matches('.doc-textbox') &&
  !element.closest(DECORATIVE) &&
  !element.textContent!.trim() &&
  !element.querySelector(`${FIGURE}, math`)

/** A formula in one line, as it is said: (a+b)/2, x^2, √(x). */
function formula(element: Element): string {
  const kids = Array.from(element.children, formula)
  const [a = '', b = '', c = ''] = kids.map((kid) => (kid.trim().length > 1 ? `(${kid})` : kid))
  switch (element.localName) {
    case 'mfrac':
      return `${a}/${b}`
    case 'msup':
    case 'mover':
      return `${a}^${b}`
    case 'msub':
    case 'munder':
      return `${a}_${b}`
    case 'msubsup':
    case 'munderover':
      return `${a}_${b}^${c}`
    case 'msqrt':
      return `√(${kids.join('')})`
    case 'mroot':
      return `${b}√${a}`
    case 'mtr':
      return kids.join(', ')
    case 'mtable':
      return `[${kids.join('; ')}]`
    case 'annotation':
      return ''
    default:
      return kids.length ? kids.join('') : element.textContent!
  }
}

export class SheetTags {
  /** by the element's place in the document: the same block on another sheet finds its tag */
  private readonly tags = new Map<string, PdfTag | undefined>()
  private readonly markers = new Set<PdfTag>()
  /** the lists still open at the end of each container */
  private readonly lists = new Map<PdfTag | undefined, OpenList[]>()
  private keys = new Map<Element, string>()
  private places = new Map<Element, number>()
  private shown: ReadonlySet<Text> = new Set()
  private sheet = 0
  /** false once a sheet shows a part of its content that no element stands for */
  complete = true

  constructor(private readonly lang: string | undefined) {}

  /**
   * The runs of `copy` in reading order. `read` are the text nodes drawn as words, whose runs
   * `runOf` gives by their index, `pictured` those that show in the picture only.
   */
  runs(copy: HTMLElement, read: readonly Text[], pictured: ReadonlySet<Text>) {
    this.sheet++
    this.keys = new Map()
    this.places = new Map()
    const indexes = new Map(read.map((node, i) => [node, i]))
    this.shown = new Set([...read, ...pictured])
    const runs: PageRun[] = []
    const runOf: (number | undefined)[] = []
    const range = copy.ownerDocument.createRange()
    /** the part of the picture under `element` (or a text in it), when the sheet shows it */
    const inPicture = (tag: PdfTag, element: Element, rects: Iterable<DOMRect>) => {
      const boxes = [...rects]
      const shown = boxes.filter((rect) => lineShows(element, rect, copy))
      const picture = shown.length ? shownBox(element, shown, copy) : undefined
      if (picture) runs.push({ tag, picture })
      else if (tag.role === 'Figure' || tag.role === 'Formula')
        this.complete &&= !shownBox(element, boxes, copy)
    }
    const text = (node: Text) => {
      const element = node.parentElement!
      const index = indexes.get(node)
      if (index === undefined && !pictured.has(node)) return
      const tag = this.textTag(element)
      if (!tag) {
        this.complete &&= !!element.closest(DECORATIVE)
        return
      }
      const rects = () => {
        range.selectNodeContents(node)
        return range.getClientRects()
      }
      this.marker(element, rects, inPicture)
      if (index === undefined) {
        // the alternative text stands for a drawing's labels
        if (tag.alt) return
        const actualText = shownPart(node, copy)
        return inPicture({ role: 'Span', parent: tag, actualText }, element, rects())
      }
      const last = runs.at(-1)
      if (last?.tag !== tag || last.picture) runs.push({ tag })
      runOf[index] = runs.length - 1
    }
    this.complete &&= !copy.querySelector(DRAWN_CELL)
    for (const body of copy.querySelectorAll(BODY)) {
      if (body.closest(REPEATED) || body.parentElement!.closest(BODY)) continue
      const walker = copy.ownerDocument.createTreeWalker(
        body,
        NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
        (node) => {
          if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT
          const element = node as Element
          if (element.localName !== 'math') return NodeFilter.FILTER_ACCEPT
          const alt = formula(element).replace(/\s+/g, ' ').trim()
          const parent = this.textTag(element)
          inPicture({ role: 'Formula', parent, alt }, element, [element.getBoundingClientRect()])
          return NodeFilter.FILTER_REJECT
        },
      )
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.nodeType === Node.TEXT_NODE) text(node as Text)
        else if (isFigure(node as Element)) {
          const tag = this.tagOf(node as Element)!
          inPicture(tag, node as Element, [(node as Element).getBoundingClientRect()])
        } else if (isEmptyCell(node as Element)) {
          const cell = node as Element
          if (lineShows(cell, cell.getBoundingClientRect(), copy))
            runs.push({ tag: this.tagOf(cell)!, empty: true })
        } else if (isWordlessShape(node as Element)) {
          const shape = node as Element
          this.complete &&= !shownBox(shape, [shape.getBoundingClientRect()], copy)
        }
      }
    }
    return { runs, runOf }
  }

  /** The element a link's annotation belongs to; none for one outside the content. */
  link(anchor: Element): PdfTag | undefined {
    const body = anchor.closest(BODY)
    return body && !body.closest(REPEATED) ? this.textTag(anchor) : undefined
  }

  private textTag(element: Element): PdfTag | undefined {
    const drawing = element.closest(DRAWING)
    if (drawing) return isFigure(drawing) ? this.tagOf(drawing) : undefined
    const block = element.closest(BLOCK)
    if (!block || block.matches(BODY)) return undefined
    let tag = this.tagOf(block)
    if (!tag || (HOLDS_BLOCKS.has(tag.role) && !inPlainCell(block)))
      tag = this.keep(`${this.keyOf(block)}/p`, { role: 'P', parent: tag })!
    const spoken = element.closest('[lang]')
    const lang = spoken?.parentElement?.closest(BODY) && spoken.getAttribute('lang')
    if (spoken && lang && lang !== this.lang)
      tag = this.keep(`${this.keyOf(spoken)}/${lang}`, {
        role: 'Span',
        parent: tag,
        lang,
      })!
    const anchor = element.closest<HTMLAnchorElement>('a[href]')
    return anchor && isWebLink(anchor.getAttribute('href')!.trim())
      ? this.keep(`${this.keyOf(anchor)}/a`, { role: 'Link', parent: tag })
      : tag
  }

  private tagOf(element: Element | null): PdfTag | undefined {
    if (!element || element.matches(BODY)) return undefined
    const key = this.keyOf(element)
    if (!this.tags.has(key))
      this.tags.set(key, this.make(element) ?? this.tagOf(element.parentElement))
    return this.tags.get(key)
  }

  private keep(key: string, tag: PdfTag): PdfTag {
    const known = this.tags.get(key)
    if (known) return known
    this.tags.set(key, tag)
    return tag
  }

  private make(element: Element): PdfTag | undefined {
    const parent = () => this.tagOf(element.parentElement)
    if (element.matches(HEADING)) {
      const level = Number(element.getAttribute('aria-level') ?? element.localName[1])
      return { role: `H${Math.min(6, level || 6)}`, parent: parent() }
    }
    if (element.matches('.doc-li')) return this.item(element as HTMLElement, parent())
    if (element.matches(NOTE)) return { role: 'Note' }
    if (isFigure(element)) {
      const holder = element.closest<HTMLElement>('[data-doc-protected]')
      const alt = element.getAttribute('alt') || holder?.dataset.alt || this.labels(element)
      return { role: 'Figure', parent: parent(), ...(alt && { alt }) }
    }
    const cell = element as HTMLTableCellElement
    switch (element.localName) {
      case 'p':
        return inPlainCell(element) ? undefined : { role: 'P', parent: parent() }
      case 'table':
        return { role: 'Table', parent: parent() }
      case 'tr':
        return { role: 'TR', parent: parent() }
      case 'td':
      case 'th': {
        const header =
          element.localName === 'th' ||
          element.parentElement!.getAttribute('data-repeat-header') === '1'
        const { colSpan, rowSpan } = cell
        return { role: header ? 'TH' : 'TD', parent: parent(), header, colSpan, rowSpan }
      }
    }
    return undefined
  }

  /** The words a sheet shows in a chart or diagram: PDF/UA wants a text on the figure itself. */
  private labels(drawing: Element): string {
    const walker = drawing.ownerDocument.createTreeWalker(drawing, NodeFilter.SHOW_TEXT)
    const words: string[] = []
    while (walker.nextNode())
      if (this.shown.has(walker.currentNode as Text))
        words.push(walker.currentNode.nodeValue!.replace(/\s+/g, ' ').trim())
    return words.filter(Boolean).join(', ')
  }

  /** A list paragraph's body, in the list it goes on with or in a new one. */
  private item(element: HTMLElement, parent: PdfTag | undefined): PdfTag {
    const level = Number(/(?:^|\s)ilvl-(\d)/.exec(element.className)?.[1] ?? 0)
    const id = element.dataset.num ?? String(element.matches('.doc-li-ordered'))
    const before = element.previousElementSibling
    const goesOn = before?.matches('.doc-li, .pv-prune-spacer')
    const open = (goesOn && this.lists.get(parent)) || []
    this.lists.set(parent, open)
    return listItem(open, level, id, parent)
  }

  /** The number or bullet before a block, which CSS draws: read once, where the block starts. */
  private marker(
    element: Element,
    rects: () => DOMRectList,
    inPicture: (tag: PdfTag, element: Element, rects: DOMRect[]) => void,
  ): void {
    const block = element.closest<HTMLElement>('[data-marker], .doc-li')
    const tag = block && this.tagOf(block)
    if (!tag || this.markers.has(tag)) return
    this.markers.add(tag)
    const label = block.dataset.marker?.trim() || (block.matches('.doc-li-bullet') ? '•' : '')
    if (!label) return
    // a bullet of a symbol font is a private character
    const actualText = label.replace(/[\ue000-\uf8ff]/g, '•')
    const first = rects()[0]
    if (!first) return
    const style = block.ownerDocument.defaultView!.getComputedStyle(block, '::before')
    const width = Number.parseFloat(style.width) || first.height
    const rtl = style.direction === 'rtl'
    const box = new DOMRect(rtl ? first.right : first.left - width, first.top, width, first.height)
    const inList = tag.role === 'LBody'
    inPicture(
      { role: inList ? 'Lbl' : 'Span', parent: inList ? tag.parent : tag, actualText },
      block,
      [box],
    )
  }

  /** Where an element is in the document: its block and the way down to it. */
  private keyOf(element: Element): string {
    const known = this.keys.get(element)
    if (known) return known
    const parent = element.parentElement!
    if (!this.places.has(element))
      Array.from(parent.children, (child, i) => this.places.set(child, i))
    const at = this.places.get(element)
    const key = parent.matches('.pv-content')
      ? (element.getAttribute('data-pv-block') ?? `${this.sheet}.${at}`)
      : parent.matches(BODY)
        ? // a note goes on over the next sheet as a block does
          (element.getAttribute('data-note') ?? `${parent.className}.${this.sheet}.${at}`)
        : `${this.keyOf(parent)}/${at}`
    this.keys.set(element, key)
    return key
  }
}
