// SPDX-License-Identifier: Apache-2.0
// The colours, fills and alignment the elements of outside HTML name themselves, noted for
// `htmlToDocument` of @gladoffice/markdown-docx (docs/spec/docs-alt-chunks.md).
import { cssHexColor } from '@gladoffice/docs-core/editor/text-color'

const TEXT_BLOCK = 'p,h1,h2,h3,h4,h5,h6'
const CELL = 'td,th'
const INLINE = 'span,font,b,strong,i,em,u,s,a,mark,small,big,code'

/** The first thing `read` finds on `el` or around it, as far as `last`. */
function around<T>(el: HTMLElement, last: string, read: (at: HTMLElement) => T | null): T | null {
  for (let at: HTMLElement | null = el; at && at.localName !== 'body'; at = at.parentElement) {
    const found = read(at)
    if (found || at.matches(last)) return found
  }
  return null
}

const ownFill = ({ style, attributes }: HTMLElement) =>
  cssHexColor(style.backgroundColor || (attributes.getNamedItem('bgcolor')?.value ?? ''))

/** White is the page's own fill: none, but it ends a fill around it. */
const fillAround = (el: HTMLElement, last: string) => {
  const fill = around(el, last, ownFill)
  return fill === 'FFFFFF' ? null : fill
}

const ownAlign = (el: HTMLElement) =>
  (el.style.textAlign || el.getAttribute('align') || (el.localName === 'center' ? 'center' : ''))
    .trim()
    .toLowerCase()

export function noteLook(body: HTMLElement): void {
  // a box of text is a paragraph, which can have a fill and an alignment
  for (const box of body.querySelectorAll<HTMLElement>('div')) {
    if (box.querySelector(`div,ul,ol,table,pre,blockquote,hr,center,section,${TEXT_BLOCK}`))
      continue
    if (!box.textContent!.trim()) continue
    const paragraph = body.ownerDocument.createElement('p')
    for (const { name, value } of box.attributes) paragraph.setAttribute(name, value)
    paragraph.append(...box.childNodes)
    box.replaceWith(paragraph)
  }
  for (const el of body.querySelectorAll<HTMLElement>('*')) {
    const named = el.style.color || (el.localName === 'font' && el.getAttribute('color')) || ''
    const color = cssHexColor(named)
    // white text is lost where its fill is one that is not read
    if (color)
      el.dataset.textColor = color === 'FFFFFF' && !fillAround(el, 'body') ? '000000' : color
    const block = el.matches(TEXT_BLOCK)
    // a cell's own fill and alignment are the cell's, not its paragraphs'
    const inCell = ':is(td,th) > *'
    const fill = block
      ? fillAround(el, inCell)
      : el.matches(CELL)
        ? fillAround(el, 'table')
        : el.matches(INLINE)
          ? fillAround(el, '*')
          : null
    if (fill) el.dataset.fill = fill
    const align = block && around(el, inCell, ownAlign)
    if (align) el.dataset.align = align
  }
}
