// SPDX-License-Identifier: Apache-2.0
/**
 * What a page's content is, for a tagged PDF (docs/spec/document-accessibility.md, Part F): a
 * section of headings, paragraphs, lists, tables, figures and links, in the order of the
 * elements, which is the order the accessibility check reads them in. What gets no run is an
 * artifact: decoration, a slide master's elements, page numbers, backgrounds. What the page does
 * not show is in no run and in no description.
 */
import type { PageRun, PdfTag } from '@gladoffice/pdf-text'
import { textParagraphs } from '../text/runs'
import { cased } from '../text/warp'
import type { CanvasElement, Page, TableElement, TextElement } from '../types'
import { parseColor } from '../utils/color'
import { isGradient } from '../utils/fills'
import { forEachElement } from '../utils/pages'
import { maySeeThrough } from '../utils/picture-header-size'
import { cellBoxes, cellText } from '../utils/table'
import { chartLabel } from './html/described'

const LINK = '[data-link-url],[data-link-page]'

const isTitle = (el: CanvasElement) =>
  el.type === 'text' && (el.role === 'title' || el.placeholder === 'title')

const isFurniture = (el: CanvasElement) =>
  !!(el.hidden || el.master || el.deco || el.opacity === 0 || el.role === 'page-number') ||
  (el.type === 'text' && !!(el.footer || el.field))

/** '' marks a decoration; undefined: nobody has said what it shows */
const altOf = (el: CanvasElement): string | undefined =>
  el.type === 'chart'
    ? chartLabel(el)
    : ((el as { alt?: string }).alt ?? (el.type === 'image' ? el.equation : undefined))

const textNodes = (root: Element): Text[] => {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const out: Text[] = []
  while (walker.nextNode()) out.push(walker.currentNode as Text)
  return out
}

/** A plain text is one node: each of its lines gets its own, so that it can be a paragraph. */
export function splitLines(page: Element): void {
  const boxes = page.querySelectorAll('[data-el-type="text"], [data-cell]')
  for (const node of [...boxes].flatMap(textNodes)) {
    let rest = node
    for (let at = rest.data.indexOf('\n'); at >= 0 && rest.length > 1;) {
      rest = rest.splitText(at || 1)
      at = rest.data.indexOf('\n')
    }
  }
}

const isOpaque = (color: string) => parseColor(color)?.a === 1

/**
 * How far inside its box an element surely hides all that lies under it; undefined where it may
 * let something through.
 */
function opaqueFrom(el: CanvasElement): number | undefined {
  if (el.type === 'text') return el.backgroundColor && isOpaque(el.backgroundColor) ? 0 : undefined
  if ((el.type !== 'shape' && el.type !== 'image') || el.softEdge) return undefined
  // a round corner of radius r leaves the box that starts 0.293 r inside it
  if (el.type === 'image')
    return /^data:image\/(png|jpeg|webp|gif);/.test(el.src) &&
      !maySeeThrough(el.src) &&
      !(el.mask || el.stretch || el.filters.blur || el.recolor) &&
      el.radius !== 'circle'
      ? el.radius * 0.3
      : undefined
  if (el.path || el.fillImage || el.fillPattern || el.fillSketch) return undefined
  const colors = isGradient(el.fill) ? el.fill.stops.map((stop) => stop.color) : [el.fill]
  if (!colors.every((color) => typeof color === 'string' && isOpaque(color))) return undefined
  if (el.shapeId === 'rect') return 0
  const round = el.shapeId === 'rounded-rect' || el.shapeId === 'pill'
  return round ? Math.min(el.width, el.height) * 0.15 : undefined
}

interface PageTags {
  runs: PageRun[]
  /** the run of each text node that `readWords` read */
  runOf: (number | undefined)[]
  /** the element of each link and its words, by the node that names its target */
  links: Map<Element, { tag: PdfTag; said: string }>
}

type PdfText = Pick<
  typeof import('@gladoffice/pdf-text'),
  'lineShows' | 'listItem' | 'shownBox' | 'shownPart' | 'uprightOpacity'
>

export class DesignTags {
  /** a heading of level 1 is there */
  private titled = false

  constructor(
    private readonly text: PdfText,
    /** whether a node that names a target is a link in the file */
    private readonly leads: (node: HTMLElement) => boolean,
  ) {}

  /** Whether an element drawn later hides `box`, which `element` draws. */
  private covers(page: Page, root: HTMLElement, nodes: ReadonlyMap<string, HTMLElement>) {
    const { shownBox, uprightOpacity } = this.text
    const covers: { node: HTMLElement; box: NonNullable<PageRun['picture']> }[] = []
    forEachElement(page, (el) => {
      const node = nodes.get(el.id)
      const inset = node && opaqueFrom(el)
      if (inset === undefined || uprightOpacity(node!, root, root.ownerDocument.defaultView!) !== 1)
        return
      for (let e = node!; e !== root; e = e.parentElement!)
        if (e.style.clipPath || e.style.mixBlendMode) return
      // a text's colour is as high as its lines
      const drawn = (el.type === 'text' && node!.firstElementChild) || node!
      const { x, y, width, height } = drawn.getBoundingClientRect()
      const inner = new DOMRect(x + inset, y + inset, width - 2 * inset, height - 2 * inset)
      const box = shownBox(drawn, [inner], root)
      if (box) covers.push({ node: node!, box })
    })
    return (element: Element, rect: DOMRect): boolean => {
      // a text lifted over a hover fill lies over later elements too
      if (!covers.length || element.closest<HTMLElement>('[data-el-id]')?.style.zIndex) return false
      const box = shownBox(element, [rect], root)
      return (
        !!box &&
        covers.some(
          ({ node, box: over }) =>
            node.compareDocumentPosition(element) === Node.DOCUMENT_POSITION_PRECEDING &&
            over.left <= box.left + 0.5 &&
            over.top <= box.top + 0.5 &&
            over.right >= box.right - 0.5 &&
            over.bottom >= box.bottom - 0.5,
        )
      )
    }
  }

  /** `read` are the text nodes drawn as words, `pictured` those in the page picture only. */
  page(
    page: Page,
    root: HTMLElement,
    read: readonly Text[],
    pictured: ReadonlySet<Text>,
  ): PageTags {
    const { lineShows, listItem, shownBox, shownPart } = this.text
    const nodes = new Map<string, HTMLElement>()
    for (const node of root.querySelectorAll<HTMLElement>('[data-el-id]'))
      nodes.set(node.dataset.elId!, node)
    const indexes = new Map(read.map((node, i) => [node, i]))
    const runs: PageRun[] = []
    const runOf: PageTags['runOf'] = []
    const links: PageTags['links'] = new Map()
    const range = root.ownerDocument.createRange()
    const covered = this.covers(page, root, nodes)
    const shownTexts = new Map<Text, string>()
    /** what the page shows of a text, '' for nothing and for an animation's copy of it */
    const shown = (text: Text): string => {
      let said = shownTexts.get(text)
      if (said === undefined) {
        const element = text.parentElement!
        if (indexes.has(text)) said = text.data
        else if (!pictured.has(text) || element.closest('[aria-hidden="true"]')) said = ''
        else said = shownPart(text, root, (rect) => covered(element, rect))
        shownTexts.set(text, said)
      }
      return said
    }
    const shows = (text: Text) => !!shown(text).trim()
    const isSeen = (node: Element) => {
      const box = node.getBoundingClientRect()
      return !!shownBox(node, [box], root) && !covered(node, box)
    }
    const leading = (node: HTMLElement) =>
      node.matches(LINK) &&
      this.leads(node) &&
      !!shownBox(root, [node.getBoundingClientRect()], root)
    const addLink = (node: Element, parent: PdfTag): PdfTag => {
      const said = textNodes(node).map(shown).join('').replace(/\s+/g, ' ').trim()
      const link = links.get(node) ?? { tag: { role: 'Link', parent }, said }
      links.set(node, link)
      return link.tag
    }

    const inPicture = (tag: PdfTag, element: Element, rects: readonly DOMRect[]) => {
      const picture = rects.length ? shownBox(element, rects, root) : undefined
      if (picture) runs.push({ tag, picture })
    }
    /** `gaps`: the letters on a curve that a space comes before, which is not drawn */
    const words = (
      texts: readonly Text[],
      tag: PdfTag,
      element?: Element,
      gaps?: ReadonlySet<Text>,
    ) => {
      // words of one line that are in the picture only are said as one, with their spaces
      let span: { parent: PdfTag; said: string; at: Element; rects: DOMRect[] } | undefined
      let first = true
      let space = ''
      const close = () => {
        if (span) {
          const actualText = span.said.replace(/\s+/g, ' ')
          inPicture({ role: 'Span', parent: span.parent, actualText }, span.at, span.rects)
        }
        span = undefined
      }
      for (const node of texts) {
        if (!node.data.trim()) space += node.data
        if (!shows(node)) continue
        const at = node.parentElement!
        const link = at.closest<HTMLElement>(LINK)
        const isLink = link && link !== element && element?.contains(link) && leading(link)
        const own = isLink ? addLink(link, tag) : tag
        const index = indexes.get(node)
        if (index === undefined) {
          if (span?.parent !== own) close()
          span ??= { parent: own, said: '', at, rects: [] }
          const said = (gaps?.has(node) ? ' ' : space) + shown(node)
          span.said += first ? said.trimStart() : said
          range.selectNodeContents(node)
          span.rects.push(
            ...[...range.getClientRects()].filter(
              (rect) => lineShows(at, rect, root) && !covered(at, rect),
            ),
          )
        } else {
          close()
          const last = runs.at(-1)
          if (last?.tag !== own || last.picture || last.empty) runs.push({ tag: own })
          runOf[index] = runs.length - 1
        }
        first = false
        space = ''
      }
      close()
    }

    /** `own`: what the text is as a whole (a heading), or the cell it is alone in */
    const paragraphs = (
      el: TextElement,
      node: HTMLElement,
      parent: PdfTag,
      own?: PdfTag,
      cell = false,
    ) => {
      const levels = textParagraphs(el)
      const letters = [...node.querySelectorAll('svg text')].flatMap(textNodes)
      if (letters.length) {
        const said = levels.map(({ runs }) =>
          runs.map((run, i) => cased(el, run, run.text, runs.slice(0, i))).join(''),
        )
        const spaced = [...said.join(' ').matchAll(/\s*\S/gu)].map(([text]) => !text[0]!.trim())
        // one text for each letter, or whole runs, which have their spaces
        const gaps = letters.length === spaced.length ? letters.filter((_, i) => spaced[i]) : []
        return words(letters, own ?? { role: 'P', parent }, node, new Set(gaps))
      }
      if (own && !cell) return words(textNodes(node), own, node)
      const lines: { texts: Text[]; row?: Element | null }[] = []
      const rows = new Map<Element, { texts: Text[]; row: Element }>()
      let line: (typeof lines)[number] | undefined
      for (const text of textNodes(node)) {
        const row = text.parentElement!.closest('[data-para-index]')
        if (row && rows.has(row)) line = rows.get(row)
        else if (row) {
          rows.set(row, (line = { texts: [], row }) as { texts: Text[]; row: Element })
          lines.push(line)
        } else if (!line || text.data === '\n') lines.push((line = { texts: [] }))
        line!.texts.push(text)
      }
      const full = lines.filter(({ texts }) => texts.some(shows))
      const open: Parameters<typeof listItem>[0] = []
      for (const { texts, row } of full) {
        const paragraph = row && levels[Number((row as HTMLElement).dataset.paraIndex)]
        // the line after a soft break goes on with its item
        if (paragraph?.marker?.soft && open.length) {
          words(texts, open.at(-1)!.body, node)
          continue
        }
        const marker = row?.querySelector('[data-list-marker]')
        const label = marker ? texts.filter((t) => marker.contains(t) && t.data.trim()) : []
        if (!label.length && !marker?.querySelector('img')) {
          open.length = 0
          words(
            texts,
            (own && full.length === 1 && own) || { role: 'P', parent: own ?? parent },
            node,
          )
          continue
        }
        const body = listItem(open, paragraph?.level ?? 0, '', own ?? parent)
        words(label, { role: 'Lbl', parent: body.parent })
        words(
          texts.filter((t) => !marker!.contains(t)),
          body,
          node,
        )
      }
    }

    const table = (el: TableElement, node: HTMLElement, parent: PdfTag) => {
      const whole: PdfTag = { role: 'Table', parent }
      const rows = el.rows.map((): PdfTag => ({ role: 'TR', parent: whole }))
      for (const tag of rows) runs.push({ tag, empty: true })
      for (const box of cellBoxes(el)) {
        const at = node.querySelector<HTMLElement>(`[data-cell="${box.row}:${box.col}"]`)
        if (!at) continue
        const header = !box.row && !!(el.firstRow || el.look?.header)
        const { colSpan, rowSpan } = box.cell
        const tag: PdfTag = {
          ...{ role: header ? 'TH' : 'TD', parent: rows[box.row]!, header },
          ...(colSpan && { colSpan }),
          ...(rowSpan && { rowSpan }),
        }
        // an empty cell keeps its column
        runs.push({ tag, empty: true })
        paragraphs(cellText(el, box), at, tag, tag, true)
      }
    }

    const isSaid = (el: CanvasElement) => {
      const node = nodes.get(el.id)
      return !!node && textNodes(node).some(shows)
    }
    const hasTitle = page.elements.some(function has(el): boolean {
      if (isFurniture(el)) return false
      return el.type === 'group' ? el.children.some(has) : isTitle(el) && isSaid(el)
    })
    const top = this.titled ? 2 : 1
    const heading = (el: TextElement): string | undefined => {
      const title = isTitle(el)
      if ((!title && el.role !== 'heading') || !isSaid(el)) return undefined
      if (!title && hasTitle) return `H${top + 1}`
      const level = this.titled ? 2 : 1
      this.titled = true
      return `H${level}`
    }

    const visit = (els: readonly CanvasElement[], parent: PdfTag): void => {
      for (const el of els) {
        const node = nodes.get(el.id)
        if (!node) continue
        let within = parent
        const linked = leading(node)
        if (linked) {
          within = addLink(node, parent)
          runs.push({ tag: within, empty: true })
        }
        const alt = altOf(el)
        // a link has to be reached: in decoration, and in a group whose description speaks for it
        const inner = [...node.querySelectorAll<HTMLElement>(LINK)].some((link) => this.leads(link))
        if ((alt === '' || (isFurniture(el) && !linked)) && !inner) continue
        if (el.type === 'group' && (!alt || inner)) visit(el.children, within)
        else if (el.type === 'table') {
          if (isSeen(node)) table(el, node, within)
        } else if (el.type === 'text') {
          const role = heading(el)
          paragraphs(el, node, within, role ? { role, parent: within } : undefined)
        } else if (alt === undefined && textNodes(node).some(shows)) {
          for (const text of textNodes(node)) words([text], { role: 'P', parent: within })
        } else if ((alt || !['shape', 'line'].includes(el.type)) && isSeen(node)) {
          const role = el.type === 'image' && el.equation ? 'Formula' : 'Figure'
          const figure: PdfTag = { role, parent: within, ...(alt && { alt }) }
          inPicture(figure, node, [node.getBoundingClientRect()])
          words(
            textNodes(node).filter((text) => indexes.has(text)),
            figure,
          )
        }
      }
    }
    visit(page.elements, { role: 'Sect' })
    return { runs, runOf, links }
  }
}
