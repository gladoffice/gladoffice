// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-word-fidelity.md, 9: a page gap inside a merged cell spreads its height over
// the rows the cell spans; the rows are measured with it folded away (Rec2013_035)
import { expect, it } from 'vitest'
import { domTableRows } from '@gladoffice/docs-core/pagination-lines/rows'

const rect = (top: number, height: number) =>
  ({ top, bottom: top + height, height, left: 0, right: 100, width: 100, x: 0, y: top }) as DOMRect

it("the page gaps are folded away while a table's rows are measured", () => {
  const el = document.createElement('div')
  el.innerHTML =
    '<table><tbody>' +
    '<tr><td rowspan="2"><p>merged</p><div class="page-gap page-gap-inline page-gap-cell"></div></td><td><p>a</p></td></tr>' +
    '<tr><td><p>b</p></td></tr>' +
    '<tr><td><p>c</p></td><td><p>d</p></td></tr>' +
    '</tbody></table>'
  document.body.appendChild(el)
  // jsdom has no line geometry: no text rects (no in-row cuts), only the stubbed boxes
  const clientRects = Range.prototype.getClientRects
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  const gap = el.querySelector<HTMLElement>('.page-gap-cell')!
  const folded = () => gap.style.display === 'none'
  const trs = Array.from(el.querySelectorAll('tr'))
  // with the 280 px gap shown, the browser grows both spanned rows by 140 px each
  const tops = () => (folded() ? [0, 20, 40] : [0, 160, 320])
  trs.forEach((tr, i) => (tr.getBoundingClientRect = () => rect(tops()[i], 20)))
  gap.getBoundingClientRect = () => (folded() ? rect(0, 0) : rect(10, 280))
  el.getBoundingClientRect = () => rect(0, folded() ? 60 : 340)
  try {
    const rows = domTableRows(el, 60, 1)
    expect(rows.map((r) => r.height)).toEqual([20, 20, 20])
    // the gap is shown again after the measure
    expect(gap.style.display).toBe('')
  } finally {
    Range.prototype.getClientRects = clientRects
    el.remove()
  }
})
