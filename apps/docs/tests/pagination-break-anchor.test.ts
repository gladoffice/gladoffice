// SPDX-License-Identifier: Apache-2.0
// The page gap after a page break inside a paragraph: the canvas anchors the text the break
// opens, at the ink top measureBlocks reported as the cut (docs-word-fidelity.md, 4).
import { describe, expect, it } from 'vitest'
import { breakLineAnchor, lineStartAnchor, nextLineAnchor } from '@gladoffice/docs-core/pagination'

const rect = (top: number, height: number) =>
  ({
    top,
    height,
    bottom: top + height,
    left: 0,
    right: 40,
    width: 40,
    x: 0,
    y: top,
    toJSON: () => ({}),
  }) as DOMRect

/** <p><br class="doc-page-br"><span>Report Date:</span><span>\t</span></p>: the text's ink
 *  top is 18.4, the 12 pt tab run on the same line starts at 14.4 (prison-population-*) */
function breakPara() {
  const el = document.createElement('p')
  const br = document.createElement('br')
  br.className = 'doc-page-br'
  const text = document.createElement('span')
  text.textContent = 'Report Date:'
  const tab = document.createElement('span')
  tab.textContent = '\t'
  el.append(br, text, tab)
  el.getBoundingClientRect = () => rect(0, 42)
  const tops = new Map<Node, DOMRect>([
    [text.firstChild!, rect(18.4, 12)],
    [tab.firstChild!, rect(14.4, 17)],
  ])
  return { el, text: text.firstChild as Text, tops }
}

/** Range rects: every mocked text node the range touches, in document order */
function withRects<T>(tops: Map<Node, DOMRect>, run: () => T): T {
  const orig = Range.prototype.getClientRects
  Range.prototype.getClientRects = function (this: Range) {
    return [...tops]
      .filter(([n]) => this.intersectsNode(n))
      .map(([, r]) => r) as unknown as DOMRectList
  }
  try {
    return run()
  } finally {
    Range.prototype.getClientRects = orig
  }
}

describe('lineStartAnchor', () => {
  it('a line starts at its first text, not at the space whose font box is taller', () => {
    const el = document.createElement('p')
    el.innerHTML = '<span>文章です。</span><span>上から</span><span> </span><span>下へ</span>'
    el.getBoundingClientRect = () => rect(0, 60)
    const [above, first, space, last] = Array.from(el.children, (span) => span.firstChild as Text)
    const tops = new Map<Node, DOMRect>([
      [above!, rect(4, 16)],
      [first!, rect(34, 16)],
      [space!, rect(31, 21)],
      [last!, rect(34, 16)],
    ])
    withRects(tops, () => {
      expect(lineStartAnchor(el, 31, 1)).toEqual({ node: first, charOffset: 0 })
      expect(nextLineAnchor(el, 20, 1)).toEqual({ node: first, charOffset: 0 })
    })
  })
})

describe('breakLineAnchor', () => {
  it('anchors the text after a page break whose ink top is the cut, below a taller run on the same line', () => {
    const { el, text, tops } = breakPara()
    withRects(tops, () => {
      // the line's top is the tab run's: no line starts at the cut
      expect(lineStartAnchor(el, 18.4, 1)).toBeNull()
      expect(nextLineAnchor(el, 18.4, 1)).toBeNull()
      expect(breakLineAnchor(el, 18.4, 1)).toEqual({ node: text, charOffset: 0 })
    })
  })

  it('finds no break anchor when no break’s text starts at the cut', () => {
    const { el, tops } = breakPara()
    withRects(tops, () => {
      expect(breakLineAnchor(el, 30, 1)).toBeNull()
      el.querySelector('br')!.className = ''
      expect(breakLineAnchor(el, 18.4, 1)).toBeNull()
    })
  })
})
