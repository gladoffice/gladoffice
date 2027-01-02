// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-word-fidelity.md, section 4: a page of the canvas is as tall as its paper
import { afterEach, describe, expect, it } from 'vitest'
import { Editor, type JSONContent } from '@tiptap/core'
import { buildBlankDocx, DEFAULT_SECTION, parseDocx } from '@gladoffice/docx-engine'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import {
  GAP_BAND,
  setPageGaps,
  type PageGapSpec,
} from '@gladoffice/docs-core/editor/pagination-gaps'
import type { BlockBox } from '@gladoffice/docs-core/pagination'
import { BlockIndex } from '@gladoffice/docs-core/pagination-index'
import { NO_LAYOUT_FIELDS } from '../src/renderer/layout-fields-pass'
import { buildPrintPageGaps } from '../src/renderer/pagination-print-gaps'

const MARGIN = 96
const CONTENT = 120
const para = (text: string, bold = false) => ({
  type: 'docParagraph',
  content: [{ type: 'text', text, ...(bold ? { marks: [{ type: 'bold' }] } : {}) }],
})
const cell = (...content: JSONContent[]) => ({ type: 'docTableCell', content })

let editor: Editor | undefined
afterEach(() => {
  editor?.destroy()
  document.body.replaceChildren()
})
const open = (content: JSONContent[]) => {
  editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: { type: 'doc', content },
  })
  editor.view.dom.getBoundingClientRect = () => new DOMRect(0, 0, 816, 400)
  return editor
}

/** The gaps of two pages, the first of which ends at `cut` of its 120 px. */
const turn = async (
  el: HTMLElement,
  cut: number,
  lines: Map<Element, { offset: number; node: Element }>,
  blocks: BlockBox[] = [{ el, top: 0, height: 200 }],
) => {
  const gaps: PageGapSpec[] = []
  buildPrintPageGaps({
    doc: {
      parsed: await parseDocx(await buildBlankDocx()),
      filePath: null,
      fileName: '',
      hash: '',
    },
    section: { ...DEFAULT_SECTION, pageHeight: (CONTENT + 2 * MARGIN) * 15 },
    editor: editor!,
    editNote: () => {},
    evenOddHf: false,
    hfResolveAt: () => ({ value: null, owner: 0 }),
    mirrorMargins: false,
    pageFootnotesOf: () => [],
    textEnds: [],
    pendingWatermarkImage: null,
    singleHfPx: { headerPx: 0, footerPx: 0 },
    titlePg: false,
    watermarkDirty: false,
    pm: editor!.view.dom,
    factor: 1,
    canvasTop: MARGIN,
    pageLeftOf: () => 0,
    mixedPaper: false,
    slices: [
      { start: 0, end: cut, section: 0 },
      { start: cut, end: 200, section: 0 },
    ],
    blocks,
    secList: null,
    hfHs: null,
    floatSplits: [],
    blockIndex: new BlockIndex(blocks),
    fields: NO_LAYOUT_FIELDS,
    gaps,
    carryGaps: new Map(),
    overlayCutAnchors: [],
    lineRectsOf: (of) => {
      const line = lines.get(of)
      return line
        ? [{ ...line, bottom: line.offset + 16, left: 96, top: MARGIN + line.offset }]
        : []
    },
    gapIds: new Set(),
    strips: [],
  })
  setPageGaps(editor!.view, gaps)
}
const full = (used: number) => `${CONTENT - used + 2 * MARGIN + GAP_BAND}px`

describe('a page of the canvas is as tall as its paper', () => {
  it('when a page break inside a paragraph ends it early', async () => {
    const pm = open([
      {
        type: 'docParagraph',
        content: [...para('Before').content, ...para('After', true).content],
      },
    ]).view.dom
    const after = pm.querySelector('strong')!
    await turn(
      after.parentElement!,
      40,
      new Map([[after.parentElement!, { offset: 40, node: after }]]),
    )
    const gap = pm.querySelector<HTMLElement>('.page-gap-inline')!
    expect(gap.nextElementSibling).toBe(after)
    expect(gap.style.height).toBe(full(40))
  })

  // 12 px after the one and 32 before the other are 32 px between them
  it.each([
    ['with the room below its last paragraph on it', 60],
    ['with that room running into the bottom margin', 100],
  ])('when it ends between two spaced paragraphs, %s', async (_, text) => {
    const pm = open([para('Above'), para('Below')]).view.dom
    const [above, below] = Array.from(pm.querySelectorAll('p'))
    // not inline: the editor draws a paragraph anew when its attributes change
    document.body.appendChild(document.createElement('style')).textContent =
      'p:first-child { margin-bottom: 12px } p:last-child { margin-top: 32px }'
    const cut = text + 32
    await turn(above, cut, new Map(), [
      { el: above, top: 0, height: cut, spaceAfterPx: 32 },
      { el: below, top: cut, height: 200 - cut },
    ])
    const gap = pm.querySelector<HTMLElement>('.page-gap')!
    expect(gap.nextElementSibling).toBe(below)
    expect(gap.style.height).toBe(full(cut))
    // it takes up the space after, and the space before stays behind the turn
    expect(gap.style.marginTop).toBe('32px')
    expect(below.classList).toContain('page-break-lead')
  })

  it('when the turn falls in a row whose cells all go on', async () => {
    const pm = open([
      {
        type: 'docTable',
        attrs: { colWidthsPct: [50, 50] },
        content: [
          {
            type: 'docTableRow',
            content: [
              cell(para('A'), para('A continued', true)),
              cell(para('B'), para('B continued', true)),
            ],
          },
        ],
      },
    ]).view.dom
    const table = pm.querySelector('table')!
    const row = table.rows[0]
    const [left, right] = Array.from(row.cells)
    const [a, b] = Array.from(pm.querySelectorAll('strong'))
    table.getBoundingClientRect = () => new DOMRect(96, MARGIN, 600, 200)
    row.getBoundingClientRect = () => new DOMRect(96, MARGIN, 600, 200)
    left.getBoundingClientRect = () => new DOMRect(96, MARGIN, 300, 200)
    right.getBoundingClientRect = () => new DOMRect(396, MARGIN, 300, 200)
    for (const [el, x] of [
      [a, 96],
      [b, 396],
    ] as const)
      el.parentElement!.getBoundingClientRect = () => new DOMRect(x, MARGIN + 100, 300, 20)
    await turn(
      table,
      100,
      new Map<Element, { offset: number; node: Element }>([
        [table, { offset: 100, node: a }],
        [right, { offset: 104, node: b }],
      ]),
    )
    const gap = pm.querySelector<HTMLElement>('.page-gap-cell')!
    expect(gap.nextElementSibling).toBe(a)
    expect(gap.style.height).toBe(full(100))
    const peer = right.querySelector<HTMLElement>('.page-gap-cell-spacer')!
    expect(peer.nextElementSibling).toBe(b)
    expect(peer.style.height).toBe(gap.style.height)
    expect(pm.querySelector('.page-gap-cut')).toBeNull()
  })
})
