// SPDX-License-Identifier: Apache-2.0
// Vertical-text sections on the canvas and on the sheets (docs/spec/docs-vertical-text.md)
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { buildBlankDocx, parseDocx, readSections } from '@gladoffice/docx-engine'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { resolveHf } from '@gladoffice/docs-core/editor/hf-sections'
import { setColumnLayout } from '@gladoffice/docs-core/editor/column-layout'
import { editAndSave, saved } from './helpers/checked-save'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { PageGapNavExtension } from '@gladoffice/docs-core/editor/page-gap-nav'
import {
  GAP_BAND,
  setPageGaps,
  type PageGapSpec,
} from '@gladoffice/docs-core/editor/pagination-gaps'
import { BlockIndex } from '@gladoffice/docs-core/pagination-index'
import { NO_LAYOUT_FIELDS } from '../src/renderer/layout-fields-pass'
import { lastPageFootnoteAreas, verticalEndnoteAreas } from '../src/renderer/last-page-footnotes'
import { buildPrintPageGaps } from '../src/renderer/pagination-print-gaps'
import { FOOTNOTE_SEPARATOR_H } from '@gladoffice/docs-core/line-metrics'
import {
  columnSeparatorStyles,
  computeSectionedSlicesF2,
  createLineRectsCache,
  isResumePage,
  lineStartAnchor,
  measureBlocks,
  sectionGeoms,
  sliceWithLineSplit,
  vAlignShiftSpecs,
  verticalNotesBox,
  verticalTextSpecs,
  type BlockBox,
  type FloatBox,
  type PageSlice,
} from '@gladoffice/docs-core/pagination'
import { flowRects } from '@gladoffice/docs-core/upright-rects'
import type { SectionInfo } from '@gladoffice/docx-engine'
import { cloneBlockHtml, verticalPageCss } from '../src/renderer/pagination-preview-model'

const section = (
  over: Partial<SectionInfo['settings']> = {},
  startType: SectionInfo['startType'] = 'nextPage',
): SectionInfo =>
  ({
    firstBlockIndex: 0,
    lastBlockIndex: 0,
    startType,
    sectPrXml: '<w:sectPr/>',
    settings: {
      pageWidth: 11906,
      pageHeight: 16838,
      marginTop: 1440,
      marginRight: 1440,
      marginBottom: 1440,
      marginLeft: 1440,
      orientation: 'portrait',
      ...over,
    },
  }) as unknown as SectionInfo

const vertical = section({ textDirection: 'tbRl' })
const verticalCss = readFileSync(
  join(__dirname, '../src/renderer/styles-vertical-text.css'),
  'utf8',
)
const canvasCss = readFileSync(join(__dirname, '../src/renderer/styles-canvas.css'), 'utf8')
const [geom] = sectionGeoms([vertical])
const FILL = geom.contentHeight
const LINE = geom.contentWidth!

const paragraph = (idx: number, cls = '') => {
  const el = document.createElement('p')
  el.dataset.idx = String(idx)
  el.className = cls
  return el
}
const block = (idx: number, top: number, height: number, more: Partial<BlockBox> = {}): BlockBox =>
  ({ top, height, section: 0, el: paragraph(idx, 'doc-vert-block'), ...more }) as BlockBox
const ruleOf = (css: string, page: number, idx: number) =>
  css
    .split('\n')
    .filter((r) =>
      r.startsWith(`.pv-page[data-pv-page="${page}"] .pv-content > [data-idx="${idx}"]`),
    )
    .join('\n')

describe('pages with a vertical alignment', () => {
  it('the drawings that hang from a paragraph move with the text', () => {
    const picture = paragraph(1, 'doc-img-float')
    const image = picture.appendChild(document.createElement('div'))
    const secs = [section({ vAlign: 'center' })]
    const geoms = sectionGeoms(secs)
    const dy = (geoms[0].contentHeight - 100) / 2
    const beside = paragraph(2)
    const pinned = paragraph(3)
    const blocks = [
      block(0, 0, 100, { el: paragraph(0) }),
      block(2, 20, 40, { el: beside, floated: true }),
      block(3, 20, 40, { el: pinned, floated: true, pageRelVyPx: 10 }),
    ]
    const floats = [
      { el: image, top: 60, height: 60, anchorTop: 50, pinned: false, pageRelV: false },
    ]
    const slices: PageSlice[] = [{ start: 0, end: 100, section: 0 }]
    const specs = vAlignShiftSpecs(blocks, slices, secs, geoms, floats)
    expect(specs).toEqual([blocks[0].el, beside, picture].map((el) => ({ el, dx: 0, dy })))
  })
})

describe('vertical-text pages', () => {
  it('a paragraph that runs over a page end keeps its whole room, so what follows it stays in place', () => {
    const blocks = [block(0, 0, 500), block(1, 500, 200), block(2, 700, 50)]
    const slices: PageSlice[] = [
      { start: 0, end: 600, section: 0 },
      { start: 600, end: 750, section: 0 },
    ]
    const specs = verticalTextSpecs(blocks, slices, [vertical], [geom])
    const rooms = specs.map((s) => s.vertical!.marginBottomPx + LINE)
    expect(rooms.map(Math.round)).toEqual([500, 200, 50])
  })

  it('a paragraph over several pages gives back on the canvas what each page is filled further than it is high', () => {
    const [wide] = sectionGeoms([
      section({ textDirection: 'tbRl', pageWidth: 16838, pageHeight: 11906 }),
    ])
    const [fill, line] = [wide.contentHeight, wide.contentWidth!]
    const blocks = [block(0, 0, 2 * fill + 100)]
    const slices: PageSlice[] = [
      { start: 0, end: fill, section: 0 },
      { start: fill, end: 2 * fill, section: 0 },
      { start: 2 * fill, end: 2 * fill + 100, section: 0 },
    ]
    const [spec] = verticalTextSpecs(blocks, slices, [vertical], [wide])
    expect(spec.vertical!.trimPx).toBeCloseTo(2 * (fill - line))
  })

  it('each page shows only its own lines of a paragraph that runs over its end', () => {
    const blocks = [block(0, 0, 500), block(1, 500, 210, { spaceAfterPx: 10 })]
    const slices: PageSlice[] = [
      { start: 0, end: 600, section: 0 },
      { start: 600, end: 710, section: 0 },
    ]
    const css = verticalPageCss(blocks, slices, [vertical], [geom])
    expect(ruleOf(css, 0, 0)).not.toContain('clip-path')
    // the sheets keep the rooms they measured, whatever the canvas had
    expect(css).toContain(
      `.pv-content > [data-idx="1"]{--vert-mb:${(210 - LINE).toFixed(2)}px !important;}`,
    )
    // the box is 200 wide, and its last half belongs to the next page
    expect(ruleOf(css, 0, 1)).toContain(`--pv-vdx:${(FILL - 700).toFixed(2)}px`)
    expect(ruleOf(css, 0, 1)).toContain('clip-path:inset(-1in 0.00px -1in 100.00px)')
    expect(ruleOf(css, 1, 1)).toContain(`--pv-vdx:${(FILL - 100).toFixed(2)}px`)
    expect(ruleOf(css, 1, 1)).toContain('clip-path:inset(-1in 100.00px -1in 0.00px)')
  })

  it('a vertical paragraph is measured as it is drawn: its width is its room, its line edges are the cuts', () => {
    const page = document.createElement('div')
    // drawn: lines 600 long, 20 thick, from the right edge at 700; the next block is horizontal
    const [first, next] = [paragraph(0, 'doc-vert-block'), paragraph(1)]
    first.textContent = 'three lines'
    page.append(first, next)
    const rect = (left: number, top: number, width: number, height: number) =>
      new DOMRect(left, top, width, height)
    first.getBoundingClientRect = () => rect(640, 100, 60, 600)
    next.getBoundingClientRect = () => rect(100, 710, 600, 30)
    const lines = [682, 662, 642].map((left) => rect(left, 100, 16, 500))
    const { getClientRects } = Range.prototype
    Range.prototype.getClientRects = () => lines as unknown as DOMRectList
    try {
      const { blocks } = measureBlocks(page, 100, 1)
      expect(blocks.map((b) => [b.top, b.domHeight])).toEqual([
        [0, 60],
        [70, 30],
      ])
      const geoms = [{ contentHeight: 45, forceBreak: false }]
      const slices = sliceWithLineSplit([{ ...blocks[0], widowControl: false }], geoms, 60, 1)
      expect(slices.map((s) => [s.start, s.end])).toEqual([
        [0, 40],
        [40, 60],
      ])
      expect(lineStartAnchor(first, 42, 1)?.node).toBe(first.firstChild)
      // a balloon's place beside the horizontal text below it, without the 540 px it is taller
      const { top, left } = flowRects(page)(rect(100, 715, 50, 20))
      expect([left, top]).toEqual([100, 175])
      // a section's end, which has no height, stands where the vertical text after it begins
      const end = flowRects(page)(rect(100, 100, 600, 0))
      expect([end.top, end.height]).toEqual([100, 0])
    } finally {
      Range.prototype.getClientRects = getClientRects
    }
  })

  it('a paragraph with floating drawings is no vertical text and keeps its drawings on its page', () => {
    const carrier = paragraph(1, 'doc-protected-floating')
    const drawing = carrier.appendChild(document.createElement('div'))
    const picture = paragraph(2, 'doc-img-float')
    const image = picture.appendChild(document.createElement('div'))
    const float = (el: HTMLElement, anchorTop: number) =>
      ({ el, top: anchorTop, height: 60, anchorTop, pinned: false, pageRelV: false }) as FloatBox
    const blocks = [
      block(0, 0, 300),
      { ...block(1, 300, 20), el: carrier },
      block(3, 320, 100),
      block(4, 420, 100, { section: 1, el: paragraph(4) }),
    ]
    const slices: PageSlice[] = [
      { start: 0, end: 420, section: 0 },
      { start: 420, end: 520, section: 1 },
    ]
    const secs = [vertical, section()]
    const floats = [float(drawing, 300), float(image, 320)]
    const specs = verticalTextSpecs(blocks, slices, secs, sectionGeoms(secs), floats)
    expect(specs.filter((s) => !s.vertical)).toEqual([
      { el: carrier, dx: 0, dy: -300 },
      { el: picture, dx: 0, dy: -320 },
    ])
    expect(specs.find((s) => s.el === blocks[0].el)!.vertical!.marginBottomPx).toBeCloseTo(
      300 - LINE,
    )
    const css = verticalPageCss(blocks, slices, secs, sectionGeoms(secs), floats)
    expect(ruleOf(css, 0, 1)).toContain('{visibility:visible;top:-300.00px;}')
    expect(ruleOf(css, 0, 2)).toContain('{visibility:visible;top:-320.00px;}')
    // the horizontal page after it shows neither the vertical text nor its drawings
    expect(css.split('\n').at(-1)).toBe(
      '.pv-page[data-pv-page="1"] .pv-content > :is(.doc-vert-block,[data-idx="1"],[data-idx="2"]){visibility:hidden;}',
    )
  })

  it('a vertical paragraph keeps the space above it that it was measured with, whatever stands before it', () => {
    const secs = [section(), vertical]
    const picture = paragraph(2, 'doc-img-float')
    const image = picture.appendChild(document.createElement('div'))
    const blocks = [
      block(0, 0, 332, { el: paragraph(0), spaceAfterPx: 32 }),
      block(1, 332, 232, { section: 1, spaceAfterPx: 32 }),
      { ...block(2, 564, 42, { section: 1, spaceAfterPx: 32 }), el: picture },
      block(3, 606, 100, { section: 1 }),
      block(4, 706, 100, { section: 1 }),
    ]
    const slices: PageSlice[] = [
      { start: 0, end: 332, section: 0 },
      { start: 332, end: 806, section: 1 },
    ]
    const floats = [
      { el: image, top: 564, height: 60, anchorTop: 564, pinned: false, pageRelV: false },
    ]
    const specs = verticalTextSpecs(blocks, slices, secs, sectionGeoms(secs), floats)
    expect(specs.flatMap((s) => (s.vertical ? [!!s.vertical.lead] : []))).toEqual([
      true,
      true,
      false,
    ])
  })

  it('a paragraph with words of its own beside a box is vertical text, its box on its first page', () => {
    const el = paragraph(0, 'doc-protected-floating doc-vert-block')
    const words = el.appendChild(document.createElement('div'))
    words.className = 'doc-textbox-stray'
    const box = el.appendChild(document.createElement('div'))
    box.className = 'doc-textbox'
    const blocks = [block(0, 0, 200, { el })]
    const slices: PageSlice[] = [
      { start: 0, end: 100, section: 0 },
      { start: 100, end: 200, section: 0 },
    ]
    const floats = [{ el: box, top: 0, height: 60, anchorTop: 0, pinned: false, pageRelV: false }]
    expect(verticalTextSpecs(blocks, slices, [vertical], [geom], floats)[0].vertical).toBeDefined()
    const css = verticalPageCss(blocks, slices, [vertical], [geom], floats)
    expect(ruleOf(css, 0, 0)).toContain(
      '.doc-textbox-stray{clip-path:inset(-1in 0.00px -1in 100.00px);}',
    )
    expect(ruleOf(css, 0, 0)).not.toContain('hidden')
    expect(ruleOf(css, 1, 0)).toContain('> .doc-textbox{visibility:hidden;}')
  })

  it('a paragraph-relative band leaves its own place between vertical lines', () => {
    const el = paragraph(1, 'doc-protected-floating doc-vert-block')
    el.dataset.band = '200'
    const box = el.appendChild(document.createElement('div'))
    box.className = 'doc-textbox'
    const floats = [
      { el: box, top: 100, height: 200, anchorTop: 100, pinned: false, pageRelV: false },
    ]
    const blocks = [block(0, 0, 100), block(1, 100, 300, { el }), block(2, 400, 100)]
    const slices = computeSectionedSlicesF2(blocks, [geom], 500)
    const css = verticalPageCss(blocks, slices, [vertical], [geom], floats)
    expect(ruleOf(css, 0, 1)).toContain(`--pv-vdx:${(FILL - 400).toFixed(2)}px`)
  })

  it('a continuous section with another text direction starts on its own page', () => {
    const geoms = sectionGeoms([vertical, section({}, 'continuous')])
    expect(geoms[1].forceBreak).toBe(true)
  })

  function crossCut(text: string, order: number[], shiftKey: boolean) {
    const editor = new Editor({ extensions: editorExtensions, content: `<p>abcd${text}</p>` })
    const { view } = editor
    const { getBoundingClientRect } = Range.prototype
    try {
      const p = view.dom.querySelector('p')!
      p.classList.add('doc-vert-block')
      setPageGaps(view, [
        {
          after: p,
          raisePx: 20,
          joinPx: 0,
          tail: { pos: 5, dx: 100, dy: 300 },
          metrics: { marginTop: 40, marginBottom: 40, marginLeft: 40, marginRight: 40 },
        },
      ])
      let firstReads = 0
      Range.prototype.getBoundingClientRect = function () {
        const next = this.startContainer.parentElement!.closest('.page-gap-tail')
        const i = view.posAtDOM(this.startContainer, this.startOffset) - (next ? 5 : 1)
        if (next && i === 0) firstReads++
        return new DOMRect(next ? 100 : 20, next ? 300 + order[i] * 16 : i * 16, 16, 16)
      }
      editor.commands.setTextSelection(3)
      const event = new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey })
      view.someProp('handleKeyDown', (handle) => handle(view, event))
      const { head, anchor } = editor.state.selection
      return { head, anchor, firstReads }
    } finally {
      Range.prototype.getBoundingClientRect = getBoundingClientRect
      editor.destroy()
    }
  }

  it('ArrowLeft crosses a vertical page cut in one press at the same height', () => {
    expect(crossCut('efgh', [0, 1, 2, 3], false)).toEqual({ head: 7, anchor: 7, firstReads: 1 })
  })

  it('Shift+ArrowLeft lands at the same height inside a reversed run', () => {
    expect(crossCut('甲אבגד乙', [0, 4, 3, 2, 1, 5], true)).toEqual({
      head: 9,
      anchor: 3,
      firstReads: 1,
    })
  })

  it('ArrowLeft across a vertical page cut never lands inside an emoji', () => {
    expect(crossCut('甲😀乙', [0, 1, 1, 2], false).head).toBe(8)
  })

  it('on a Mac the arrows in vertical text go along the line and to the next line', () => {
    const extensions = editorExtensions.map((extension) =>
      extension.name === PageGapNavExtension.name
        ? PageGapNavExtension.configure({ mac: true })
        : extension,
    )
    const element = document.body.appendChild(document.createElement('div'))
    const editor = new Editor({ element, extensions, content: '<p>abcdef</p>' })
    const { view } = editor
    const moves: string[][] = []
    // jsdom has no layout and no `modify`: each move goes to the place before "f"
    const modify = vi.fn((...move: string[]) => {
      moves.push(move)
      const text = view.dom.querySelector('p')!.firstChild!
      if (move[0] === 'extend') getSelection()!.extend(text, 5)
      else getSelection()!.collapse(text, 5)
    })
    Object.assign(Selection.prototype, { modify })
    // the gap cursor before it measures the page
    const named = view.state.plugins as unknown as (Plugin & { key: string })[]
    let vertical = ''
    editor.registerPlugin(
      new Plugin({
        props: {
          handleScrollToSelection: () => true,
          decorations: ({ doc }) =>
            DecorationSet.create(doc, [Decoration.node(0, doc.content.size, { class: vertical })]),
        },
      }),
    )
    const arrows = named.find((p) => p.key.startsWith('pageGapArrowNav'))!
    const press = (key: string, shiftKey = false) => {
      editor.commands.setTextSelection(3)
      const event = new KeyboardEvent('keydown', { key, shiftKey })
      return arrows.props.handleKeyDown!.call(arrows, view, event)
    }
    try {
      // horizontal text is the browser's
      expect(press('ArrowRight')).toBe(false)
      vertical = 'doc-vert-block doc-vert-tbRl'
      for (const key of ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'])
        expect(press(key)).toBe(true)
      expect(editor.state.selection).toMatchObject({ anchor: 6, head: 6 })
      vertical = 'doc-vert-block doc-vert-btLr'
      press('ArrowUp')
      press('ArrowRight', true)
      expect(editor.state.selection).toMatchObject({ anchor: 3, head: 6 })
      expect(moves).toEqual([
        ['move', 'right', 'character'],
        ['move', 'left', 'character'],
        ['move', 'forward', 'line'],
        ['move', 'backward', 'line'],
        ['move', 'right', 'character'],
        ['extend', 'forward', 'line'],
      ])
    } finally {
      delete (Selection.prototype as { modify?: unknown }).modify
      editor.destroy()
      element.remove()
    }
  })

  it('consecutive page gaps after a vertical paragraph leave the same page breaks as print', () => {
    const style = document.head.appendChild(document.createElement('style'))
    style.textContent = canvasCss
    const page = document.body.appendChild(document.createElement('div'))
    page.className = 'doc-page measuring-columns measuring-natural'
    const gap = document.createElement('div')
    gap.className = 'page-gap'
    const paras = Array.from({ length: 54 }, (_, i) => paragraph(i, 'doc-vert-block'))
    page.append(...paras)
    paras[0].after(gap, gap.cloneNode())
    try {
      const breaks = () => {
        // 32px before and 10px after collapse unless the old gap separates them.
        const gaps = [...page.querySelectorAll('.page-gap')]
        const extra = gaps.some((g) => getComputedStyle(g).display !== 'none') ? 10 : 0
        paras.forEach((p, i) => {
          p.getBoundingClientRect = () =>
            new DOMRect(0, i * (LINE + 32) + (i ? extra : 0), 178, LINE)
        })
        const { blocks, totalHeight } = measureBlocks(page, 0, 1)
        return computeSectionedSlicesF2(blocks, [geom], totalHeight).map((s) => s.end)
      }
      const canvas = breaks()
      page.replaceChildren(...paras)
      const print = breaks()
      expect(print).toHaveLength(18)
      expect(canvas).toEqual(print)
    } finally {
      page.remove()
      style.remove()
    }
  })

  it.each([
    ['the line after a long vertical table starts on its last page on the canvas', false],
    ['a canvas gap inside a vertical table shows its page’s note once', true],
  ] as const)('%s', async (_, noted) => {
    const gapIds = new Set<string>()
    const parsed = await parseDocx(await buildBlankDocx())
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<table><tr><td>A</td></tr><tr><td>B</td></tr></table><p>After</p>',
    })
    try {
      const pm = editor.view.dom
      const table = pm.querySelector('table')!
      const blocks = [
        { el: table, top: 0, height: 200 },
        { el: pm.lastElementChild as HTMLElement, top: 200, height: 20 },
      ]
      const sec = section({ textDirection: 'tbRl', pageHeight: 432 * 15, pageWidth: 312 * 15 })
      const slices = [
        { start: 0, end: 120, section: 0 },
        { start: 120, end: 220, section: 0 },
      ]
      const [grid, line] = verticalTextSpecs(blocks, slices, [sec], sectionGeoms([sec]))
      const gaps: PageGapSpec[] = []
      buildPrintPageGaps({
        doc: { parsed, filePath: null, fileName: 'Table.docx', hash: '' },
        section: sec.settings,
        editor,
        editNote: () => {},
        evenOddHf: false,
        hfResolveAt: () => ({ value: null, owner: 0 }),
        mirrorMargins: false,
        pageFootnotesOf: () =>
          noted
            ? [
                [
                  {
                    id: '1',
                    no: 1,
                    text: 'Table note',
                    height: 20,
                    flow: { mode: 'tbRl', linePx: 240 },
                  },
                ],
              ]
            : [],
        textEnds: [],
        pendingWatermarkImage: null,
        singleHfPx: { headerPx: 0, footerPx: 0 },
        titlePg: false,
        watermarkDirty: false,
        pm,
        factor: 1,
        canvasTop: 96,
        pageLeftOf: () => 0,
        mixedPaper: false,
        slices,
        blocks,
        secList: null,
        hfHs: null,
        floatSplits: [],
        blockIndex: new BlockIndex(blocks),
        fields: NO_LAYOUT_FIELDS,
        gaps,
        carryGaps: new Map(),
        overlayCutAnchors: [],
        lineRectsOf: createLineRectsCache(),
        gapIds,
        strips: [],
      })
      setPageGaps(editor.view, gaps)
      const gap = pm.querySelector<HTMLElement>('table + .page-gap')!
      if (noted) {
        expect(gap.querySelector('.page-gap-notes.doc-vert-notes')?.textContent).toContain(
          'Table note',
        )
        expect(gapIds.has('1')).toBe(true)
      }
      const y = 240 + grid.vertical!.marginBottomPx + parseFloat(gap.style.height) + line.dy
      expect(y).toBe(432 + GAP_BAND)
      expect(line.dx + blocks[1].height).toBe(120 - (200 - slices[1].start))
      expect(gap.style.getPropertyValue('--gap-raise')).toBe('80px')
    } finally {
      editor.destroy()
    }
  })

  it('a vertical table keeps its Word column widths down the page', async () => {
    const bytes = await buildDocx({
      sectPrExtra: '<w:textDirection w:val="tbRl"/>',
      bodyXml:
        '<w:tbl><w:tblPr><w:tblLayout w:type="fixed"/></w:tblPr>' +
        '<w:tblGrid><w:gridCol w:w="1500"/><w:gridCol w:w="4500"/></w:tblGrid>' +
        '<w:tr><w:tc><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc>' +
        '<w:tc><w:p><w:r><w:t>B</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p/>',
    })
    const result = await editAndSave(bytes, (editor, parsed) => {
      const secs = readSections(parsed)
      const table = editor.view.dom.querySelector('table')!
      const cols = [...table.querySelectorAll('col')]
      const horizontal = cols.map((col) => col.style.cssText)
      const blocks = [block(0, 0, 30, { el: table, fixedWidthPx: 400 })]
      const slices = [{ start: 0, end: 30, section: 0 }]
      const specs = () => verticalTextSpecs(blocks, slices, secs, sectionGeoms(secs))
      setColumnLayout(editor.view, specs())
      expect(cols.map((col) => col.style.height)).toEqual(['25%', '75%'])
      expect(table.style.height).toBe('400px')
      expect(specs()[0].vertical!.marginBottomPx).toBe(30 - 400)
      setColumnLayout(editor.view, [])
      expect(cols.map((col) => col.style.cssText)).toEqual(horizontal)
    })
    expect(saved(result).bytes).toEqual(bytes)
  })

  it('vertical tables keep their alignment and indent on the canvas and sheets', async () => {
    const sheet = document.body.appendChild(document.createElement('div'))
    sheet.className = 'pv-page'
    sheet.dataset.pvPage = '0'
    try {
      for (const align of ['center', 'left', 'right', 'indent']) {
        const prop =
          align === 'indent' ? '<w:tblInd w:w="360" w:type="dxa"/>' : `<w:jc w:val="${align}"/>`
        const table =
          `<w:tbl><w:tblPr>${prop}<w:tblW w:type="dxa" w:w="9015"/></w:tblPr>` +
          '<w:tblGrid><w:gridCol w:w="9015"/></w:tblGrid><w:tr><w:tc><w:p/></w:tc></w:tr></w:tbl>'
        await editAndSave({ bodyXml: table + '<w:p/>' + table }, ({ view }) => {
          const canvas = document.body.appendChild(view.dom)
          canvas.classList.add('doc-page')
          const tables = [...canvas.querySelectorAll('table')]
          const margins = tables.map(({ style }) => [style.marginLeft, style.marginRight])
          const blocks = tables.map((el, i) => block(i, i * 60, 30, { el, fixedWidthPx: 601 }))
          const slices = [{ start: 0, end: 90, section: 0 }]
          setColumnLayout(view, verticalTextSpecs(blocks, slices, [vertical], [geom]))
          const css = verticalPageCss(blocks, slices, [vertical], [geom])
          sheet.innerHTML = `<style>${verticalCss}${css}</style><div class="doc-page pv-content">${tables.map(cloneBlockHtml).join('')}</div>`
          for (const page of [canvas, sheet]) {
            const drawn = [...page.querySelectorAll('table')]
            expect(drawn.map(({ style }) => [style.marginLeft, style.marginRight])).toEqual(margins)
            for (const el of drawn) {
              expect(getComputedStyle(el).getPropertyValue('--doc-content-w')).toBe('')
              expect(el.style.height).toContain('601px')
              expect(el.style.height).toContain('--col-w')
            }
          }
          canvas.remove()
        })
      }
    } finally {
      sheet.remove()
    }
  })

  it('a vertical table moves a row whole and divides an overlong row between lines', () => {
    const page = document.createElement('div')
    const table = page.appendChild(document.createElement('table'))
    table.className = 'doc-vert-block'
    table.dataset.idx = '0'
    table.getBoundingClientRect = () => new DOMRect(0, 0, 260, LINE)
    let right = 260
    for (const words of ['H', 'AB', 'CDE', 'FGHIJKL']) {
      const row = table.insertRow()
      row.insertCell().appendChild(paragraph(0)).textContent = words
      const width = words.length * 20
      right -= width
      const rect = new DOMRect(right, 0, width, LINE)
      row.getBoundingClientRect = () => rect
    }
    table.rows[0].dataset.repeatHeader = '1'
    table.rows[3].dataset.cantSplit = '1'
    const { getClientRects } = Range.prototype
    Range.prototype.getClientRects = function () {
      const row = this.startContainer.parentElement!.closest('tr')!
      const x = row.getBoundingClientRect().right
      return [...row.textContent!].map(
        (_, i) => new DOMRect(x - i * 20 - 18, 0, 16, 50),
      ) as unknown as DOMRectList
    }
    try {
      const { blocks, totalHeight } = measureBlocks(page, 0, 1)
      const geoms = [{ ...geom, contentHeight: 100 }]
      const slices = sliceWithLineSplit(blocks, geoms, totalHeight, 1)
      expect(slices.map((s) => s.end)).toEqual([60, 140, 220, 260])
      const css = verticalPageCss(blocks, slices, [vertical], geoms)
      expect(css).toContain('clip-path:inset(-1in 140.00px -1in 40.00px)')
    } finally {
      Range.prototype.getClientRects = getClientRects
    }
  })
})

const lineBlock = (top: number, [height]: number[]): BlockBox => ({ top, height })

describe('footnotes of vertical text', () => {
  const PAGE = 600
  const LINE_PX = 30
  const geoms = [
    { contentHeight: PAGE, forceBreak: false, vertical: 'tbRl' as const, contentWidth: 900 },
    { contentHeight: PAGE, forceBreak: true },
  ]
  /** a note of lines of 20 px, marked \`offset\` px down its block */
  const note = (offset: number, height: number) => ({
    offset,
    height,
    lineEndsPx: Array.from({ length: height / 20 - 1 }, (_, i) => (i + 1) * 20),
  })
  /** paragraphs of \`lines\` lines, each with the thickness of the note at its end */
  const flow = (...paras: Array<[lines: number, notePx: number, section?: number]>) => {
    let top = 0
    return paras.map(([lines, notePx, section = 0]) => {
      const textPx = lines * LINE_PX
      const b: BlockBox = {
        top,
        height: textPx + notePx,
        section,
        lineBoxes: Array.from({ length: lines }, (_, i) => ({
          offsetInBlock: i * LINE_PX,
          height: LINE_PX,
        })),
        ...(notePx ? { footnoteExtraPx: notePx, noteBands: [note(textPx - 1, notePx)] } : {}),
      }
      top += textPx
      return b
    })
  }
  const slicesOf = (blocks: BlockBox[]) => {
    const last = blocks.at(-1)!
    return computeSectionedSlicesF2(
      blocks,
      geoms,
      last.top + last.height - (last.footnoteExtraPx ?? 0),
    )
  }
  /** where the parts of the one note begin and end on each page, which has room for them */
  const shown = (slices: PageSlice[]) =>
    slices.map(({ start, end, repeatHeader, notes = [] }) => {
      const notesPx = notes.reduce((sum, n) => sum + n.toPx - n.fromPx, 0)
      const used = end - start + (repeatHeader?.height ?? 0)
      if (notesPx) expect(used + notesPx + FOOTNOTE_SEPARATOR_H).toBeLessThan(PAGE + 1)
      return notes.map((n) => [n.fromPx, n.toPx])
    })
  /** the parts of the note follow one another and make the whole */
  const whole = (slices: PageSlice[]) => {
    let end = 0
    for (const [from, to] of shown(slices).flat()) {
      expect(from).toBe(end)
      end = to
    }
    return end
  }

  it('a note longer than its page goes on on the next pages, and its end takes room from the text', () => {
    const slices = slicesOf(flow([1, 1500], [30, 0]))
    expect(whole(slices)).toBe(1500)
    // 554 px of the note beside its line, 584 less a line on a page of its own, 402 at most left
    expect(slices.map((s) => s.end - s.start)).toEqual([30, 0, 180, 600, 120])
  })

  it('the end of a note that leaves no room for the repeated header gets its own page', () => {
    const slices = slicesOf([
      {
        top: 0,
        height: 1200,
        footnoteExtraPx: 1020,
        noteBands: [note(70, 1020)],
        tableRows: [{ height: 60, isHeader: true }, { height: 60 }, { height: 60 }],
      },
    ])
    expect(whole(slices)).toBe(1020)
    expect(slices.at(-1)!.repeatHeader).toEqual({ top: 0, height: 60 })
  })

  it('the end of a note stays in its section and takes pages of its own at the end of the text', () => {
    for (const blocks of [flow([1, 700]), flow([1, 700], [3, 0, 1])]) {
      const slices = slicesOf(blocks)
      expect(slices[1]).toMatchObject({ start: 30, end: 30, section: 0 })
      expect(whole(slices)).toBe(700)
    }
  })

  it('a footnote starts beside its mark when only part of it fits', () => {
    const slices = slicesOf(flow([15, 0], [1, 400], [1, 0]))
    expect(slices.map((s) => s.end)).toEqual([480, 510])
    expect(shown(slices)).toEqual([[[0, 100]], [[100, 400]]])
  })

  it('a line with two marks moves until both notes can begin beside it', () => {
    const blocks = flow([17, 0], [1, 200])
    blocks[1].noteBands = [note(0, 100), note(0, 100)]
    expect(slicesOf(blocks).map((s) => s.end)).toEqual([510, 540])
  })

  it('orphan control reads only the first two lines before placing an overlong paragraph', () => {
    const blocks = flow([1, 0], [30, 0])
    const lines = blocks[1].lineBoxes!
    const height = vi.fn(() => LINE_PX)
    for (const line of lines) Object.defineProperty(line, 'height', { get: height })
    expect(slicesOf(blocks)[0].end).toBe(PAGE)
    expect(height.mock.calls.length).toBeLessThanOrEqual(lines.length + 2)
  })

  it('the space below a paragraph whose note goes on does not open the next page', () => {
    const [noted, after] = flow([1, 700], [3, 0])
    const blocks = [
      { ...noted, height: noted.height + 10, spaceAfterPx: 10 },
      { ...after, top: after.top + 10 },
    ]
    const slices = slicesOf(blocks)
    expect(slices.map((s) => s.start)).toEqual([0, 40])
  })

  it('no pass resumes on the page that shows the rest of a note', () => {
    const slices: PageSlice[] = [
      { start: 0, end: 30, section: 0 },
      {
        start: 30,
        end: 400,
        section: 0,
        notes: [{ block: 0, mark: 0, fromPx: 50, toPx: 100, onward: true }],
      },
      { start: 400, end: 900, section: 0 },
    ]
    expect([1, 2].map((page) => isResumePage(slices, page))).toEqual([false, true])
  })

  it('the notes stand at the end of the text area, as high as the lines are long', () => {
    const page = { left: 96, top: 90, fill: PAGE }
    const at = (mode: 'tbRl' | 'btLr') =>
      verticalNotesBox({ mode, linePx: 900 }, page, PAGE - 100, 100)
    expect(at('tbRl')).toEqual({ left: 96, top: 90, width: 100, height: 900 })
    expect(at('btLr')).toEqual({ left: 596, top: 90, width: 100, height: 900 })
  })

  it('the last paragraph keeps its room without the room of its notes', () => {
    const blocks = [block(0, 0, 500, { footnoteExtraPx: 300 })]
    const slices: PageSlice[] = [{ start: 0, end: 200, section: 0 }]
    const [spec] = verticalTextSpecs(blocks, slices, [vertical], [geom])
    expect(spec.vertical!.marginBottomPx + LINE).toBeCloseTo(200)
  })

  it('one paragraph crosses two bands per page with only one canvas page gap', async () => {
    const sec = section({
      textDirection: 'tbRl',
      columns: 2,
      colSpace: 300,
      pageWidth: 3780,
      pageHeight: 6180,
    })
    const parsed = await parseDocx(await buildBlankDocx())
    const editor = new Editor({ extensions: editorExtensions, content: '<p>abcdefgh</p>' })
    const { getClientRects } = Range.prototype
    try {
      const pm = editor.view.dom
      const el = pm.querySelector('p')!
      el.classList.add('doc-vert-block')
      el.getBoundingClientRect = () => new DOMRect(0, 0, 240, 100)
      Range.prototype.getClientRects = function () {
        return Array.from(
          { length: this.endOffset - this.startOffset },
          (_, i) => new DOMRect(210 - (i + this.startOffset) * 30, 0, 30, 100),
        ) as unknown as DOMRectList
      }
      const blocks = [{ ...flow([8, 0])[0], el }]
      const slices = computeSectionedSlicesF2(blocks, sectionGeoms([sec]), 240)
      const gaps: PageGapSpec[] = []
      buildPrintPageGaps({
        doc: { parsed, filePath: null, fileName: 'Bands.docx', hash: '' },
        section: sec.settings,
        editor,
        editNote: () => {},
        evenOddHf: false,
        hfResolveAt: (i, kind, variant) =>
          resolveHf(
            { sections: readSections(parsed), edits: {}, links: {}, parsed },
            i,
            kind,
            variant,
          ),
        mirrorMargins: false,
        pageFootnotesOf: () => [],
        textEnds: [],
        pendingWatermarkImage: null,
        singleHfPx: { headerPx: 0, footerPx: 0 },
        titlePg: false,
        watermarkDirty: false,
        pm,
        factor: 1,
        canvasTop: 96,
        pageLeftOf: () => 0,
        mixedPaper: false,
        slices,
        blocks,
        secList: [sec],
        hfHs: null,
        floatSplits: [],
        blockIndex: new BlockIndex(blocks),
        fields: NO_LAYOUT_FIELDS,
        gaps,
        carryGaps: new Map(),
        overlayCutAnchors: [],
        lineRectsOf: createLineRectsCache(),
        gapIds: new Set(),
        strips: [],
      })
      setPageGaps(editor.view, gaps)
      expect(pm.querySelectorAll('.page-gap')).toHaveLength(1)
      expect(
        Array.from(pm.querySelectorAll<HTMLElement>('.page-gap-tail'), (span) => [
          span.textContent,
          parseFloat(span.style.getPropertyValue('--tail-dx')),
          parseFloat(span.style.getPropertyValue('--tail-dy')),
        ]),
      ).toEqual([
        ['cd', 60, 120],
        ['ef', 120, 412 + GAP_BAND],
        ['gh', 180, 532 + GAP_BAND],
      ])
    } finally {
      Range.prototype.getClientRects = getClientRects
      editor.destroy()
    }
  })

  it('vertical lines fill the upper band, the lower band and the next page', () => {
    const sec = section({
      textDirection: 'tbRl',
      columns: 2,
      colSpace: 300,
      pageWidth: 11880,
      pageHeight: 16680,
    })
    sec.sectPrXml = '<w:sectPr><w:cols w:num="2" w:sep="1"/></w:sectPr>'
    const gs = sectionGeoms([sec])
    const blocks: BlockBox[] = flow([20, 0], [10, 0], [11, 0]).map((b, i) => ({
      ...b,
      el: paragraph(i, 'doc-vert-block'),
    }))
    const pages = computeSectionedSlicesF2(blocks, gs, 1230)
    expect(pages.map((p) => p.start)).toEqual([0, 1170])
    expect(pages[0].regions?.[0].columns.map((c) => c.start)).toEqual([0, 600])
    expect(
      verticalTextSpecs(blocks, pages, [sec], gs).map(({ dx, dy, widthPx }) => [dx, dy, widthPx]),
    ).toEqual([
      [0, 0, 450],
      [300, -130, 450],
      [-30, -430, 450],
    ])
    expect(columnSeparatorStyles(pages[0], [sec], 96)[0]).toContain(
      'top:556px;width:600px;border-top',
    )
    const css = verticalPageCss(blocks, pages, [sec], gs)
    expect(css).toContain(
      '.pv-col:nth-child(2) .pv-content > [data-idx="1"]{visibility:visible;--pv-vdx:300.00px;--pv-vdy:0.00px;',
    )
    blocks[1]!.colBreakBefore = true
    blocks[0].height = 300
    blocks[0].lineBoxes!.length = 10
    blocks[1].top = 300
    blocks[2].top = 600
    expect(computeSectionedSlicesF2(blocks, gs, 930)[0].regions?.[0].columns[1].start).toBe(300)
  })

  it('the notes of each band stand at its own end, on the last canvas page too', () => {
    const sec = section({ textDirection: 'tbRl', columns: 2, colSpace: 300 })
    const { contentHeight: fill, contentWidth } = sectionGeoms([sec])[0]
    const linePx = (contentWidth! - 20) / 2
    const note = (id: string, band?: number, extra: object = {}) => ({
      no: Number(id),
      id,
      text: id,
      height: 20,
      flow: { mode: 'tbRl' as const, linePx, gapPx: 20 },
      ...(band ? { band } : {}),
      ...extra,
    })
    const column = (start: number, end: number) => ({ start, end })
    const slice = {
      start: 0,
      end: 500,
      section: 0,
      regions: [{ top: 0, height: fill, section: 0, columns: [column(0, 300), column(300, 500)] }],
    }
    const input = {
      pageNotes: [[note('1'), note('2', 1), note('3', 1)]],
      textEnds: [],
      slices: [slice],
      secList: [sec],
      section: sec.settings,
      hfHs: null,
      singleHfPx: { headerPx: 0, footerPx: 0 },
      mirrorMargins: false,
      paperTop: 0,
      paperLeft: 0,
    }
    const areas = lastPageFootnoteAreas(input)!
    expect(areas.map(({ items }) => items.map(({ id }) => id))).toEqual([['1'], ['2', '3']])
    expect(areas.map(({ width }) => width)).toEqual([36, 56])
    expect(new Set(areas.map(({ left }) => left)).size).toBe(1)
    expect(areas[1].top - areas[0].top).toBe(linePx + 20)
    expect(areas.map(({ height }) => height)).toEqual([linePx, linePx])
    // the endnotes begin in the first band and go on in the second
    const ends = [note('1', 0, { height: 224, lineEndsPx: [84, 154] })]
    const [first, second] = verticalEndnoteAreas({ ...input, pageNotes: [[]] }, ends, 200)
    expect([first.width, second.width]).toEqual([100, 140])
    expect(second.top - first.top).toBe(linePx + 20)
    expect(second.left + second.width).toBe(first.left + first.width + 200)
  })

  it('a band that goes on inside a table repeats its header beside the rows', () => {
    const sec = section({ textDirection: 'tbRl', columns: 2, colSpace: 300 })
    const table: BlockBox = {
      top: 0,
      height: 40 * 30,
      section: 0,
      el: paragraph(0, 'doc-vert-block'),
      tableRows: Array.from({ length: 40 }, (_, i) => ({ height: 30, isHeader: i === 0 })),
    }
    const gs = sectionGeoms([sec])
    const pages = computeSectionedSlicesF2([table], gs, table.height)
    expect(pages[0].regions![0].columns[1].repeatHeader).toEqual({ top: 0, height: 30 })
    expect(verticalPageCss([table], pages, [sec], gs)).toMatch(
      /\.pv-page\[data-pv-page="0"\] \.pv-col:nth-child\(2\) \.pv-content\.pv-repeat > \[data-idx="0"\]\{visibility:visible/,
    )
  })
})

describe('vertical-text sections (sectPr w:textDirection)', () => {
  // landscape A4, 1800 twips top/bottom, 1440 left/right
  const vert = (over: Partial<SectionInfo['settings']> = {}) =>
    section({
      pageWidth: 16838,
      pageHeight: 11906,
      orientation: 'landscape',
      marginTop: 1800,
      marginBottom: 1800,
      textDirection: 'tbRl',
      ...over,
    })
  const px = (twips: number) => (twips / 1440) * 96

  it('sectionGeoms swaps the axes: capacity is the side-margin width, line length the body height', () => {
    const [g] = sectionGeoms([vert()])
    expect(g.vertical).toBe('tbRl')
    expect(g.contentHeight).toBeCloseTo(px(16838 - 2880), 3)
    expect(g.contentWidth).toBeCloseTo(px(11906 - 3600), 3)
    expect(g.firstContentHeight).toBeUndefined()
    const [h] = sectionGeoms([vert({ textDirection: 'lrTb' })])
    expect(h.vertical).toBeUndefined()
    expect(h.contentHeight).toBeCloseTo(px(11906 - 3600), 3)
  })

  it('verticalTextSpecs places blocks from the right edge and trims their flow footprint', () => {
    const els = Array.from({ length: 3 }, () => document.createElement('p'))
    const blocks: BlockBox[] = [
      { ...lineBlock(0, [40]), section: 0, el: els[0] },
      { ...lineBlock(50, [100]), section: 0, el: els[1] },
      { ...lineBlock(150, [30]), section: 0, el: els[2] },
    ]
    const slices: PageSlice[] = [{ start: 0, end: 180, section: 0 }]
    const secs = [vert()]
    const geoms = sectionGeoms(secs)
    const specs = verticalTextSpecs(blocks, slices, secs, geoms)
    const W = geoms[0].contentHeight
    const L = geoms[0].contentWidth!
    expect(specs).toHaveLength(3)
    expect(specs[0]).toMatchObject({ el: els[0], dy: 0, widthPx: L })
    expect(specs[0].dx).toBeCloseTo(W - 40, 3)
    expect(specs[0].vertical).toMatchObject({ mode: 'tbRl' })
    // next block starts 50 below: the box is L tall, so margin-bottom pulls 50 - L
    expect(specs[0].vertical!.marginBottomPx).toBeCloseTo(50 - L, 3)
    expect(specs[1].dx).toBeCloseTo(W - 50 - 100, 3)
    expect(specs[1].dy).toBe(-50)
    expect(specs[1].vertical!.marginBottomPx).toBeCloseTo(100 - L, 3)
    expect(specs[2].vertical!.marginBottomPx).toBeCloseTo(30 - L, 3)
  })

  it('measured inline extras win over the live margins when trimming the line length', () => {
    const el = document.createElement('p')
    el.style.marginLeft = '30px'
    const secs = [vert()]
    const geoms = sectionGeoms(secs)
    const L = geoms[0].contentWidth!
    const slices: PageSlice[] = [{ start: 0, end: 40, section: 0 }]
    const live = verticalTextSpecs([{ ...lineBlock(0, [40]), section: 0, el }], slices, secs, geoms)
    expect(live[0].widthPx).toBeCloseTo(L - 30, 3)
    const captured = verticalTextSpecs(
      [{ ...lineBlock(0, [40]), section: 0, el, inlineExtraPx: 12 }],
      slices,
      secs,
      geoms,
    )
    expect(captured[0].widthPx).toBeCloseTo(L - 12, 3)
  })

  it('a page filled past the body height gives the rest back on the canvas only; btLr fills from the left', () => {
    const els = Array.from({ length: 2 }, () => document.createElement('p'))
    const secs = [vert({ textDirection: 'btLr' })]
    const geoms = sectionGeoms(secs)
    const L = geoms[0].contentWidth!
    const blocks: BlockBox[] = [
      { ...lineBlock(0, [700]), section: 0, el: els[0] },
      { ...lineBlock(700, [100]), section: 0, el: els[1] },
    ]
    const specs = verticalTextSpecs(blocks, [{ start: 0, end: 800, section: 0 }], secs, geoms)
    expect(specs[0].dx).toBe(0)
    expect(specs[1].dx).toBe(700)
    expect(specs[1].vertical!.marginBottomPx).toBeCloseTo(100 - L, 3)
    expect(specs[1].vertical!.trimPx).toBeCloseTo(800 - L, 3)
    expect(specs[0].vertical!.mode).toBe('btLr')
  })

  it('vAlign shifts skip vertical-text pages (their contentHeight is the sideways fill)', () => {
    const el = document.createElement('p')
    const secs = [vert({ vAlign: 'center' })]
    const blocks: BlockBox[] = [{ ...lineBlock(0, [40]), section: 0, el }]
    expect(
      vAlignShiftSpecs(blocks, [{ start: 0, end: 40, section: 0 }], secs, sectionGeoms(secs)),
    ).toEqual([])
  })

  it('horizontal sections and region pages get no vertical specs', () => {
    const el = document.createElement('p')
    const blocks: BlockBox[] = [{ ...lineBlock(0, [40]), section: 0, el }]
    expect(
      verticalTextSpecs(
        blocks,
        [{ start: 0, end: 40, section: 0 }],
        [section({})],
        sectionGeoms([section({})]),
      ),
    ).toEqual([])
  })

  it('a paragraph is not shown on the page after its last line, though its note needs room', () => {
    const secs = [section(), section({ textDirection: 'btLr' })]
    const blocks = [
      block(0, 0, 100, { el: paragraph(0), footnoteExtraPx: 60 }),
      block(1, 40, 30, { section: 1 }),
    ]
    const slices: PageSlice[] = [
      { start: 0, end: 40, section: 0 },
      { start: 40, end: 70, section: 1 },
    ]
    const css = verticalPageCss(blocks, slices, secs, sectionGeoms(secs))
    expect(ruleOf(css, 1, 0)).toBe('')
    expect(ruleOf(css, 1, 1)).toContain('visibility:visible')
  })

  it('verticalPageCss hides gap chrome siblings and reveals only the blocks on each page', () => {
    const mk = (idx: number, vert: boolean) => {
      const el = document.createElement('p')
      el.dataset.idx = String(idx)
      if (vert) el.classList.add('doc-vert-block')
      return el
    }
    const blocks: BlockBox[] = [
      { ...lineBlock(0, [40]), section: 0, el: mk(0, true) },
      { ...lineBlock(40, [60]), section: 0, el: mk(1, false) },
      { ...lineBlock(100, [30]), section: 0, el: mk(2, true) },
    ]
    const slices: PageSlice[] = [
      { start: 0, end: 100, section: 0 },
      { start: 100, end: 130, section: 0 },
    ]
    const secs = [vert()]
    const rules = verticalPageCss(blocks, slices, secs, sectionGeoms(secs))
      .split('\n')
      .filter((rule) => rule.startsWith('.pv-page'))
    const hide = (i: number) =>
      `.pv-page[data-pv-page="${i}"] .pv-content > [data-idx],` +
      `.pv-page[data-pv-page="${i}"] .pv-content > :is([class*="page-gap"],.page-float-host){visibility:hidden;}`
    expect(rules[0]).toBe(hide(0))
    expect(rules[1]).toMatch(
      /^\.pv-page\[data-pv-page="0"\] \.pv-content > \[data-idx="0"\]\{visibility:visible;--pv-vdx:/,
    )
    expect(rules[2]).toBe(
      '.pv-page[data-pv-page="0"] .pv-content > [data-idx="1"]{visibility:visible;}',
    )
    expect(rules[3]).toBe(hide(1))
    expect(rules[4]).toMatch(
      /^\.pv-page\[data-pv-page="1"\] \.pv-content > \[data-idx="2"\]\{visibility:visible;--pv-vdx:/,
    )
    expect(rules).toHaveLength(5)
  })
})
