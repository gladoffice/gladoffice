// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-word-fidelity.md, A raised mark stays with its line
import { afterEach, describe, expect, it } from 'vitest'
import { domLineRects, lineBreakBoundaries } from '../src/pagination-lines/anchors'

const orig = Range.prototype.getClientRects

afterEach(() => {
  Range.prototype.getClientRects = orig
})

describe('line rects', () => {
  it('a footnote mark raised into the line above still opens its own line', () => {
    const el = document.createElement('p')
    el.innerHTML =
      '<span data-r="0,20">first line</span><span data-r="17,37">second line</span>' +
      '<sup class="doc-note-ref" data-r="12,26">2</sup>'
    document.body.append(el)
    el.getBoundingClientRect = () => ({ top: 0 }) as DOMRect
    Range.prototype.getClientRects = function () {
      const [top, bottom] = this.startContainer.parentElement!.dataset.r!.split(',').map(Number)
      return [{ top, bottom, height: bottom! - top!, width: 10, left: 0 }] as never
    }
    const lines = domLineRects(el, 1)
    expect(lines.map((l) => [l.offset, l.bottom])).toEqual([
      [0, 20],
      [12, 37],
    ])
    // the page turn falls above the mark's ink, not through it
    expect(lineBreakBoundaries(lines)).toEqual([12])
    el.remove()
  })
})
