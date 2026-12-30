// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'
import {
  cloneChildren,
  prunedCloneHtml,
  shouldPruneClones,
  extendVerticalClones,
  type CloneChild,
} from '../src/renderer/pagination-preview-model'

const kid = (partial: Partial<CloneChild> & Pick<CloneChild, 'html' | 'vTop' | 'vBottom'>) => ({
  mt: 0,
  mb: 0,
  zero: false,
  ...partial,
})

/** spacer heights in document order, parsed from the pruned HTML */
const spacerHeights = (html: string): number[] =>
  [...html.matchAll(/pv-prune-spacer" style="[^"]*height:([\d.]+)px/g)].map((m) => Number(m[1]))

// window pad is 2000px (CLONE_PRUNE_PAD): from=10000/to=11000 keeps [8000, 13000]
const FROM = 10000
const TO = 11000

describe('prunedCloneHtml', () => {
  it('keeps in-window blocks verbatim without spacers', () => {
    const kids = [
      kid({ html: '<p id="a"></p>', vTop: 8100, vBottom: 8200 }),
      kid({ html: '<p id="b"></p>', vTop: 8300, vBottom: 8400 }),
    ]
    const out = prunedCloneHtml(kids, FROM, TO)
    expect(out).toBe('<p id="a"></p><p id="b"></p>')
  })

  it('replaces a leading pruned run with a spacer that restores the next block top', () => {
    const kids = [
      kid({ html: '<p id="p"></p>', vTop: 0, vBottom: 500, mb: 5 }),
      kid({ html: '<p id="a"></p>', vTop: 9000, vBottom: 9200, mt: 10 }),
    ]
    const out = prunedCloneHtml(kids, FROM, TO)
    expect(out).not.toContain('id="p"')
    // spacer height re-derives A's border top from flow start: vTop - mt - 0
    expect(spacerHeights(out)).toEqual([8990])
  })

  it('spacer after a mid-run kept block excludes the space before it', () => {
    const kids = [
      kid({ html: '<p id="a"></p>', vTop: 8100, vBottom: 8200, mb: 10 }),
      kid({ html: '<p id="p1"></p>', vTop: 13500, vBottom: 14000 }),
      kid({ html: '<p id="b"></p>', vTop: 8500, vBottom: 8600, mt: 20 }),
    ]
    // contrived order aside: any kept block after a pruned run gets a spacer
    // based on the previous kept block's margin edge (8200 + 10)
    const out = prunedCloneHtml(kids, FROM, TO)
    expect(spacerHeights(out)).toEqual([8500 - 20 - (8200 + 10)])
  })

  it('vertical text reaches as far as its room, not its margins', () => {
    const vertical = true
    const kids = [
      kid({ html: '<p id="a"></p>', vTop: 8032, vBottom: 8132, mt: 32, mb: 11, vertical }),
      kid({ html: '<i></i>', vTop: 8143, vBottom: 8143, zero: true }),
      kid({ html: '<p id="p"></p>', vTop: 8164, vBottom: 8264, mb: 11, vertical }),
      kid({ html: '<p id="b"></p>', vTop: 8296, vBottom: 8396, mb: 11, vertical }),
      kid({ html: '<p id="c"></p>', vTop: 8428, vBottom: 8450, mt: 20, mb: 5 }),
    ]
    extendVerticalClones(kids)
    expect(kids.map((k) => k.vBottom + k.mb)).toEqual([8164, 8164, 8296, 8408, 8455])
    expect(kids[1].vTop).toBe(8164)
  })

  it('advances the flow base across zero-height markers (regression: stale spacer base)', () => {
    const kids = [
      kid({ html: '<p id="p1"></p>', vTop: 1000, vBottom: 2000 }),
      kid({ html: '<span id="z"></span>', vTop: 3000, vBottom: 3000, zero: true }),
      kid({ html: '<p id="p2"></p>', vTop: 4000, vBottom: 5000 }),
      kid({ html: '<p id="b"></p>', vTop: 9000, vBottom: 9500, mt: 20 }),
    ]
    const out = prunedCloneHtml(kids, FROM, TO)
    // marker is always kept even though it sits outside the window
    expect(out).toContain('id="z"')
    expect(out).not.toContain('id="p1"')
    expect(out).not.toContain('id="p2"')
    // spacer1 places the marker at 3000; spacer2 must start from the marker's
    // flow position (3000), not from the pre-marker base — the buggy stale
    // base would re-add the 3000px already consumed and shift B a page down
    expect(spacerHeights(out)).toEqual([3000, 9000 - 20 - 3000])
  })
})

describe('shouldPruneClones', () => {
  // docs/spec/docs-pdf-export.md, Speed (owner decision 2026-11-10): full clones of a
  // 38-page report (141,000 elements over its sheets) took 1.5 s of a 5.3 s PDF export
  it('the preview trims its clones once they would hold 100,000 elements', () => {
    expect(shouldPruneClones(10, 5_000)).toBe(false)
    expect(shouldPruneClones(20, 5_000)).toBe(true)
    expect(shouldPruneClones(38, 3_734)).toBe(true)
    expect(shouldPruneClones(1, 99_999)).toBe(false)
  })

  it('prunes a page-heavy document whose few blocks carry a huge DOM', () => {
    // a 112-page report of 869 blocks and 87,039 elements: 9.7 M nodes in full clones
    expect(shouldPruneClones(112, 87_039)).toBe(true)
  })
})

describe('cloneChildren', () => {
  /** the canvas's blocks by the flow they take: [html, top, height] */
  const canvas = (blocks: [string, number, number][]) => {
    const pm = document.createElement('div')
    pm.innerHTML = blocks.map(([html]) => html).join('')
    blocks.forEach(([, top, height], i) => {
      pm.children[i].getBoundingClientRect = () => new DOMRect(0, top, 600, height)
    })
    return cloneChildren(pm, 0, 1)
  }
  /** where the blocks of a pruned clone stand: a floating table takes no room */
  const tops = (html: string) => {
    const box = document.createElement('div')
    box.innerHTML = html
    let y = 0
    return new Map(
      Array.from(box.children as HTMLCollectionOf<HTMLElement>, (el) => {
        const top = y
        const own = el.id ? 20 : Number.parseFloat(el.style.height || '0')
        if (!el.className.includes('float-left')) y += own
        return [el.id, top] as const
      }),
    )
  }

  it('the text behind a split floating table stands where the canvas has it, on every page', () => {
    const kids = canvas([
      ['<div class="doc-table-float-left"></div>', 0, 600],
      ['<div class="page-float-carry" style="height:480px"></div>', 0, 480],
      ...Array.from({ length: 1250 }, (_, i): [string, number, number] => [
        `<p id="p${i}"></p>`,
        480 + i * 20,
        20,
      ]),
    ])
    for (const from of [0, 480, 980, 2700, 3200, 12_000])
      for (const [id, top] of tops(prunedCloneHtml(kids, from, from + 500)))
        if (id) expect([from, id, top]).toEqual([from, id, 480 + Number(id.slice(1)) * 20])
  })
})
