// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { addColumnAfter } from '@tiptap/pm/tables'
import type { TableModel } from '@gladoffice/docx-engine'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { tableModelToPmNode } from '@gladoffice/docs-core/editor/convert'

const editors = new Set<Editor>()
afterEach(() => {
  for (const editor of editors) editor.destroy()
  editors.clear()
})

function open(model: TableModel): Editor {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: { type: 'doc', content: [tableModelToPmNode(model)] },
  })
  editors.add(editor)
  return editor
}

function colWidths(model: TableModel): number[] {
  return [
    ...open(model)
      .getHTML()
      .matchAll(/<col style="width: ?([\d.]+)%;?">/g),
  ].map((m) => Number(m[1]))
}

const cell = (text: string) => ({ paras: [text] })

it('an inserted column has a width of its own on the page', () => {
  const editor = open({ rows: [[cell('a'), cell('b')]], colWidthsPct: [50, 50] })
  const drawn = () =>
    [...editor.view.dom.querySelectorAll<HTMLElement>('col')].map((col) =>
      parseFloat(col.style.width),
    )
  expect(drawn()).toEqual([50, 50])
  editor.commands.setTextSelection(4)
  for (let n = 0; n < 2; n++) addColumnAfter(editor.state, editor.view.dispatch)
  expect(drawn()).toEqual([25, 25, 25, 25])
  editor.commands.undo()
  expect(drawn()).toHaveLength(editor.state.doc.firstChild!.firstChild!.childCount)
})

describe('DocTable colgroup with w:tblCellSpacing', () => {
  it('sizes each column to its gridCol less its share of the gaps', () => {
    // Word: a 2-column table with spacing 15 spans its grid (6281 twips) and the three
    // 30-twip gaps come 45 out of each column; percentages resolve against the table
    // less its border-spacing, so a proportional split shorted the wide column by 2px
    const grid = { colWidthsTwips: [1639, 4642], colWidthsPct: [26.09, 73.91] }
    const widths = colWidths({ rows: [[cell('a'), cell('b')]], ...grid, cellSpacingTwips: 15 })
    const boxes = [1639 - 45, 4642 - 45]
    const total = boxes[0] + boxes[1]
    expect(widths).toHaveLength(2)
    widths.forEach((w, i) => expect(w).toBeCloseTo((boxes[i] / total) * 100, 1))
    // without spacing the grid percentages are used as saved
    expect(colWidths({ rows: [[cell('a'), cell('b')]], ...grid })).toEqual([26.09, 73.91])
  })

  it('charges the outer columns 3s and the inner ones 2s', () => {
    // Word-saved autofit grid of a 4-column table: every cell box is its content
    // plus margins, and the grid holds 45/30/30/45 twips of gap on top of it, so an
    // equal 37.5 share shorts the widest inner column by 7 twips and wraps its line
    const twips = [369, 1947, 3333, 1129]
    const sum = twips.reduce((a, b) => a + b, 0)
    const row = [cell('a'), cell('b'), cell('c'), cell('d')]
    const widths = colWidths({
      rows: [row],
      colWidthsTwips: twips,
      colWidthsPct: twips.map((w) => (w / sum) * 100),
      cellSpacingTwips: 15,
    })
    const boxes = [369 - 45, 1947 - 30, 3333 - 30, 1129 - 45]
    const total = boxes.reduce((a, b) => a + b, 0)
    expect(widths).toHaveLength(4)
    widths.forEach((w, i) => expect(w).toBeCloseTo((boxes[i] / total) * 100, 1))
  })
})
