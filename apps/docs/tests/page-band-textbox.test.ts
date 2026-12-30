// SPDX-License-Identifier: Apache-2.0
/**
 * Page-relative wrapTopAndBottom textboxes over the body: the anchor paragraph
 * holds a column-wide float that the slice engine shifts to the box's page Y
 * (the --tblp-dy channel of page-anchored floating tables), so body text flows
 * down to the box and resumes below it wherever the anchor sits.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Editor } from '@tiptap/core'
import { DOMSerializer } from '@tiptap/pm/model'
import { describe, expect, it } from 'vitest'
import type { TextboxDisplay } from '@gladoffice/docx-engine'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import {
  computeSectionedSlicesF2,
  measureBlocks,
  type BlockBox,
  type SectionGeom,
  type SliceOutputs,
} from '@gladoffice/docs-core/pagination'

const editor = new Editor({ element: document.createElement('div'), extensions: editorExtensions })

function render(box: TextboxDisplay): HTMLElement {
  const node = editor.schema.nodes.docProtected.create({
    blockType: 'passthrough',
    label: 'Textbox',
    textboxes: [box],
  })
  const spec = editor.schema.nodes.docProtected.spec.toDOM!(node)
  return DOMSerializer.renderSpec(document, spec).dom as HTMLElement
}

/** The band's style attribute as the node's DOM spec writes it */
function bandStyle(box: TextboxDisplay): string {
  const node = editor.schema.nodes.docProtected.create({
    blockType: 'passthrough',
    label: 'Textbox',
    textboxes: [box],
  })
  const find = (spec: unknown): string | undefined => {
    if (!Array.isArray(spec)) return undefined
    const attrs = spec[1] as { class?: string; style?: string } | undefined
    if (attrs && typeof attrs === 'object' && attrs.class === 'doc-textbox-band') return attrs.style
    for (const child of spec) {
      const found = find(child)
      if (found !== undefined) return found
    }
    return undefined
  }
  const spec = editor.schema.nodes.docProtected.spec.toDOM!(node) as unknown
  return find(Array.isArray(spec) ? spec : (spec as { dom?: unknown }).dom) ?? ''
}

const card: TextboxDisplay = {
  paras: [],
  widthPx: 300,
  heightPx: 200,
  offsetXEmu: 95250,
  pageRelV: true,
  pageRelVFrom: 'page',
  pageBandYPx: 600,
}

describe('page-band textbox rendering', () => {
  it('a top-and-bottom box in vertical text keeps its horizontal words and its own width', () => {
    const style = document.head.appendChild(document.createElement('style'))
    const css = join(__dirname, '../src/renderer/styles-vertical-text.css')
    style.textContent = readFileSync(css, 'utf8')
    const page = document.body.appendChild(document.createElement('div'))
    page.className = 'doc-page'
    const el = page.appendChild(render({ ...card, paras: [{ runs: [{ text: 'Whole words' }] }] }))
    el.classList.add('doc-vert-block')
    const box = el.querySelector('.doc-textbox')!
    const words = getComputedStyle(box)
    const band = getComputedStyle(box.parentElement!)
    el.getBoundingClientRect = () => new DOMRect(0, 0, 300, 900)
    const { blocks } = measureBlocks(page, 0, 1)
    page.remove()
    style.remove()
    expect(blocks[0].pageBand).toBeUndefined()
    expect(words.writingMode).toBe('horizontal-tb')
    expect([words.width, words.height]).toEqual(['300px', '200px'])
    expect(band.display).toBe('contents')
  })

  it('renders an in-flow anchor paragraph around a column-wide float', () => {
    const el = render(card)
    expect(el.classList.contains('doc-protected-pageband')).toBe(true)
    expect(el.dataset.tblpVy).toBe('600')
    expect(el.dataset.tblpVanchor).toBe('page')
    const band = el.querySelector(':scope > .doc-textbox-band') as HTMLElement
    expect(band.style.float).toBe('left')
    expect(band.style.width).toBe('100%')
    // a downward shift is padding (WebKit places shape-outside without the top margin);
    // only a negative shift, hanging above the anchor line, is a margin
    // jsdom drops max()/min() of var(), so read the band's style from the DOM spec
    const css = bandStyle(card)
    expect(css).toContain('padding-top:max(0px,var(--tblp-dy,0px))')
    expect(css).toContain('margin-top:min(0px,var(--tblp-dy,0px))')
    // the box keeps its X inside the band
    expect(band.style.getPropertyValue('--band-x')).toBe('10.0px')
    // the anchor paragraph's own line follows the float in source
    const kids = [...el.children].map((c) => c.className)
    expect(kids.indexOf('doc-textbox-band')).toBeLessThan(
      kids.findIndex((c) => c.includes('doc-anchor-strut')),
    )
  })

  it('a margin anchor keeps its reference edge', () => {
    expect(render({ ...card, pageRelVFrom: 'margin' }).dataset.tblpVanchor).toBe('margin')
  })
})

describe('page-band shifts in the slice engine', () => {
  // content 600px tall, 60px top margin, page 720px
  const geoms: SectionGeom[] = [
    { contentHeight: 600, forceBreak: false, topPx: 60, pageHeightPx: 720, contentWidth: 400 },
  ]
  const line = (top: number): BlockBox => ({ top, height: 20 })
  const band = (top: number, vy: number, extra?: Partial<BlockBox>): BlockBox => ({
    top,
    height: 20,
    pageBand: true,
    pageRelVyPx: vy,
    pageRelVAnchor: 'page',
    pageBandHeightPx: 100,
    ...extra,
  })
  const slice = (blocks: BlockBox[]) => {
    const out: SliceOutputs = { floatVShifts: [] }
    const total = blocks[blocks.length - 1].top + blocks[blocks.length - 1].height
    const slices = computeSectionedSlicesF2(blocks, geoms, total, out)
    return { slices, shifts: out.floatVShifts! }
  }

  it('shifts the float from its anchor line down to the page Y', () => {
    // anchor at content y 40; page Y 300 = content y 240
    const { shifts } = slice([line(0), line(20), band(40, 300), line(60)])
    expect(shifts).toEqual([{ blockTop: 40, dyPx: 200 }])
  })

  it('keeps a box above its anchor at the anchor line', () => {
    const { shifts } = slice([line(0), line(20), line(40), band(60, 70)])
    expect(shifts).toEqual([{ blockTop: 60, dyPx: 0 }])
  })

  it('hangs a box into the top margin from a page-opening anchor', () => {
    const { shifts } = slice([band(0, 0), line(20)])
    expect(shifts).toEqual([{ blockTop: 0, dyPx: -60 }])
  })

  it('hangs a box up past blank lines and floating-picture carriers only', () => {
    // a background picture's zero-height carrier, then an empty line: nothing to cover
    const { shifts } = slice([
      { top: 0, height: 1 },
      { top: 1, height: 20, emptyPara: true },
      band(21, 0),
      line(41),
    ])
    expect(shifts).toEqual([{ blockTop: 21, dyPx: -81 }])
  })

  it('counts a second band from below the first (CSS stacks the floats)', () => {
    // card 1 at page Y 100 (content 40) from an anchor at 0: it ends at 140;
    // card 2 at page Y 260 (content 200) sits unshifted at 140, not its anchor line
    const { shifts } = slice([band(0, 100), band(20, 260), line(40)])
    expect(shifts).toEqual([
      { blockTop: 0, dyPx: 40 },
      { blockTop: 20, dyPx: 60 },
    ])
  })

  it("a band aligned to the margin's bottom or centre aligns by the band's height", () => {
    // margin-aligned: content 600 tall, the band 100 tall, its paragraph 20
    const placed = (spec: 'bottom' | 'center') =>
      band(40, 0, { pageRelVAnchor: 'margin', pageRelVSpec: spec })
    expect(slice([line(0), line(20), placed('bottom'), line(60)]).shifts).toEqual([
      { blockTop: 40, dyPx: 500 - 40 },
    ])
    expect(slice([line(0), line(20), placed('center'), line(60)]).shifts).toEqual([
      { blockTop: 40, dyPx: 250 - 40 },
    ])
  })

  it('moves an anchor whose kept box does not fit to the next page', () => {
    // the anchor sits at content y 540 with a 100px box held at its line
    const blocks = [...Array.from({ length: 27 }, (_, i) => line(i * 20)), band(540, 80)]
    const { slices, shifts } = slice(blocks)
    expect(slices).toHaveLength(2)
    expect(slices[1].start).toBe(540)
    // on its new page the anchor opens the page: the box goes to its page Y
    expect(shifts).toEqual([{ blockTop: 540, dyPx: 20 }])
  })
})
