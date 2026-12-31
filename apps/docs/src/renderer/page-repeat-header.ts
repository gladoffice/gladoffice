// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The header rows of a table drawn again at the top of a page on the canvas.
import type { PageGapSpec } from '@gladoffice/docs-core/editor/pagination-gaps'

/** tiny stable string hash for decoration keys */
export function hashStr(str: string): number {
  let h = 0
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0
  return h
}

export function cloneRepeatedHeaderRows(table: HTMLTableElement) {
  const rows: HTMLTableRowElement[] = []
  const repeatHeaderEls: HTMLTableRowElement[] = []
  for (const row of table.rows) {
    if (row.matches('.page-gap, .page-repeat-header')) continue
    if (row.dataset.repeatHeader !== '1') break
    const clone = row.cloneNode(true) as HTMLTableRowElement
    clone.classList.add('page-repeat-header')
    clone.setAttribute('contenteditable', 'false')
    for (const widget of clone.querySelectorAll('.page-gap, .page-gap-cut, .page-float-host'))
      widget.remove()
    rows.push(row)
    repeatHeaderEls.push(clone)
  }
  return { rows, repeatHeaderEls }
}

/** The gap itself bleeds to the paper edge. Place a copy of the table grid within it. */
export function cellRepeatHeader(
  table: HTMLTableElement,
  height: number,
  paperLeft: number,
  factor: number,
): Pick<PageGapSpec, 'repeatHeaderStrip' | 'repeatHeaderKey'> {
  const { rows, repeatHeaderEls } = cloneRepeatedHeaderRows(table)
  if (rows.length === 0) return {}
  const rect = table.getBoundingClientRect()
  const copy = table.cloneNode(false) as HTMLTableElement
  copy.removeAttribute('data-idx')
  const cs = getComputedStyle(table)
  Object.assign(copy.style, {
    width: `${rect.width / factor}px`,
    maxWidth: 'none',
    margin: '0',
    float: 'none',
    fontFamily: cs.fontFamily,
    fontSize: cs.fontSize,
    lineHeight: cs.lineHeight,
    textAlign: cs.textAlign,
  })
  const colgroup = table.querySelector(':scope > colgroup')
  if (colgroup) copy.appendChild(colgroup.cloneNode(true))
  repeatHeaderEls.forEach((row, i) => {
    row.style.height = `${rows[i].getBoundingClientRect().height / factor}px`
    if (!colgroup?.childElementCount) {
      Array.from(row.cells).forEach((cell, j) => {
        cell.style.width = `${rows[i].cells[j].getBoundingClientRect().width / factor}px`
      })
    }
  })
  copy.createTBody().append(...repeatHeaderEls)
  const el = document.createElement('div')
  el.className = 'page-repeat-header-strip'
  el.setAttribute('inert', '')
  el.style.left = `${(rect.left - paperLeft) / factor}px`
  el.style.width = copy.style.width
  el.style.height = `${height}px`
  el.appendChild(copy)
  return {
    repeatHeaderStrip: { el, height },
    repeatHeaderKey: String(hashStr(el.outerHTML)),
  }
}
