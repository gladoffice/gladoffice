// SPDX-License-Identifier: Apache-2.0
/**
 * The PDF's bookmarks (its outline) from the document's headings (docs/spec/docs-pdf-export.md,
 * Bookmarks): each heading 1–6 a bookmark to where it starts, nested by level; and the web
 * links a sheet shows. Loaded with the PDF export only.
 */
import { isWebLink, lineShows, pageLinks, type PageLink } from '@gladoffice/pdf-text'
import { shownHeadingLevel } from '@gladoffice/docs-core/editor/headings'

/**
 * The text of `heading` the page shows: No Markup hides deleted text with `display: none`,
 * which `textContent` still reads into the bookmark (docs-pdf-export.md, Markup). `start` is
 * the first node with words.
 */
export function shownText(heading: HTMLElement): { text: string; start?: Text } {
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

export function sheetLinks(
  sheet: HTMLElement,
  found?: (link: PageLink, anchor: HTMLAnchorElement) => void,
) {
  return pageLinks(sheet, found).filter((link) => isWebLink(link.url))
}
