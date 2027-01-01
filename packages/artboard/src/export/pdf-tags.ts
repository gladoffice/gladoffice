// SPDX-License-Identifier: Apache-2.0
/**
 * What a page's content is, for a tagged PDF (docs/spec/document-accessibility.md, Part F): a
 * section of headings, paragraphs, lists, tables, figures and links, in the order of the
 * elements, which is the order the accessibility check reads them in. What gets no run is an
 * artifact: decoration, a slide master's elements, page numbers, backgrounds.
 */
import type { PageRun, PdfTag } from '@gladoffice/pdf-text'
import { paragraphsText, textParagraphs } from '../text/runs'
import type { CanvasElement, Page, TableElement, TextElement } from '../types'
import { cellBoxes, cellText } from '../utils/table'
import { chartLabel } from './html/described'

const LINK = '[data-link-url],[data-link-page]'

const isTitle = (el: CanvasElement) =>
  el.type === 'text' && (el.role === 'title' || el.placeholder === 'title') && !!el.text.trim()

const isFurniture = (el: CanvasElement) =>
  !!(el.hidden || el.master || el.deco || el.opacity === 0 || el.role === 'page-number') ||
  (el.type === 'text' && !!el.footer)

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

interface PageTags {
  runs: PageRun[]
  /** the run of each text node that `readWords` read */
  runOf: (number | undefined)[]
  /** the element of each link, by the node that names its target */
  links: Map<Element, PdfTag>
}

export class DesignTags {
  /** a heading of level 1 is there */
  private titled = false

  constructor(
    private readonly text: Pick<typeof import('@gladoffice/pdf-text'), 'listItem' | 'pictureBox'>,
    /** whether a node that names a target is a link in the file */
    private readonly leads: (node: HTMLElement) => boolean,
  ) {}

  /** `read` are the text nodes drawn as words, `pictured` those in the page picture only. */
  page(
    page: Page,
    root: HTMLElement,
    read: readonly Text[],
    pictured: ReadonlySet<Text>,
  ): PageTags {
    const { listItem, pictureBox } = this.text
    const origin = root.getBoundingClientRect()
    const nodes = new Map<string, HTMLElement>()
    for (const node of root.querySelectorAll<HTMLElement>('[data-el-id]'))
      nodes.set(node.dataset.elId!, node)
    const indexes = new Map(read.map((node, i) => [node, i]))
    const runs: PageRun[] = []
    const runOf: PageTags['runOf'] = []
    const links: PageTags['links'] = new Map()
    const range = root.ownerDocument.createRange()
    const shows = (text: Text) => indexes.has(text) || pictured.has(text)
    const leading = (node: HTMLElement) => node.matches(LINK) && this.leads(node)

    const inPicture = (tag: PdfTag, rects: readonly DOMRect[]) => {
      const picture = rects.length ? pictureBox(rects, origin) : undefined
      if (picture) runs.push({ tag, picture })
    }
    const words = (texts: readonly Text[], tag: PdfTag, element?: Element) => {
      for (const node of texts) {
        if (!shows(node)) continue
        const link = node.parentElement!.closest<HTMLElement>(LINK)
        let own = tag
        if (link && link !== element && element?.contains(link) && leading(link)) {
          own = links.get(link) ?? { role: 'Link', parent: tag }
          links.set(link, own)
        }
        const index = indexes.get(node)
        if (index === undefined) {
          range.selectNodeContents(node)
          const actualText = node.data.trim()
          inPicture({ role: 'Span', parent: own, actualText }, [...range.getClientRects()])
          continue
        }
        const last = runs.at(-1)
        if (last?.tag !== own || last.picture || last.empty) runs.push({ tag: own })
        runOf[index] = runs.length - 1
      }
    }

    /** `own`: what the text is as a whole (a heading), or the cell it is alone in */
    const paragraphs = (
      el: TextElement,
      node: HTMLElement,
      parent: PdfTag,
      own?: PdfTag,
      cell = false,
    ) => {
      // text on a curve is drawn letter by letter
      if (node.querySelector('svg text')) {
        const actualText = paragraphsText(textParagraphs(el)).replace(/\s+/g, ' ').trim()
        return inPicture({ role: 'P', parent, ...own, actualText }, [node.getBoundingClientRect()])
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
      const full = lines.filter(({ texts }) => texts.some((t) => t.data.trim() && shows(t)))
      const levels = textParagraphs(el)
      const open: Parameters<typeof listItem>[0] = []
      for (const { texts, row } of full) {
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
        const level = levels[Number((row as HTMLElement).dataset.paraIndex)]?.level ?? 0
        const body = listItem(open, level, '', own ?? parent)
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

    const hasTitle = page.elements.some(function has(el): boolean {
      return !isFurniture(el) && (isTitle(el) || (el.type === 'group' && el.children.some(has)))
    })
    const top = this.titled ? 2 : 1
    const heading = (el: TextElement): string | undefined => {
      const title = isTitle(el)
      if (!title && (el.role !== 'heading' || !el.text.trim())) return undefined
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
          within = { role: 'Link', parent }
          links.set(node, within)
          runs.push({ tag: within, empty: true })
        }
        const alt = altOf(el)
        // a link has to be reached: in decoration, and in a group whose description speaks for it
        const inner = [...node.querySelectorAll<HTMLElement>(LINK)].some((link) => this.leads(link))
        if ((alt === '' || (isFurniture(el) && !linked)) && !inner) continue
        if (el.type === 'group' && (!alt || inner)) visit(el.children, within)
        else if (el.type === 'table') table(el, node, within)
        else if (el.type === 'text') {
          const role = heading(el)
          paragraphs(el, node, within, role ? { role, parent: within } : undefined)
        } else if (alt === undefined && textNodes(node).some(shows)) {
          for (const text of textNodes(node)) words([text], { role: 'P', parent: within })
        } else if (alt || !['shape', 'line'].includes(el.type)) {
          const role = el.type === 'image' && el.equation ? 'Formula' : 'Figure'
          const figure: PdfTag = { role, parent: within, ...(alt && { alt }) }
          inPicture(figure, [node.getBoundingClientRect()])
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
