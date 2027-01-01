// SPDX-License-Identifier: Apache-2.0
// Up and Down across a paragraph cut between two columns (docs/spec/docs-columns.md, Canvas)
import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setPageGaps } from '@gladoffice/docs-core/editor/pagination-gaps'

const CHAR = 10
const LINE = 16
const PER_LINE = 10
const CUT = 20
const { getBoundingClientRect, getClientRects } = Range.prototype

afterEach(() => {
  Object.assign(Range.prototype, { getBoundingClientRect, getClientRects })
})

/** 36 characters, ten in a line; the lines from the third on stand in the second column */
function press(
  key: string,
  from: number,
  { shiftKey = false, rtl = false, space = -1, hidden = [0, 0] } = {},
) {
  const letters = (rtl ? 'א' : 'a').repeat(36)
  const text = space < 0 ? letters : `${letters.slice(0, space)} ${letters.slice(space + 1)}`
  const editor = new Editor({ extensions: editorExtensions, content: `<p>${text}</p>` })
  const { view } = editor
  try {
    setPageGaps(view, [
      {
        after: view.dom.querySelector('p')!,
        bandOnly: true,
        raisePx: 0,
        joinPx: 0,
        tail: { pos: 1 + CUT, dx: 200, dy: -2 * LINE },
        metrics: { marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0 },
      },
    ])
    Range.prototype.getBoundingClientRect = function () {
      const at = view.posAtDOM(this.startContainer, this.startOffset) - 1
      if (at >= hidden[0]! && at < hidden[1]!) return new DOMRect()
      const i = at < hidden[1]! ? at : at - (hidden[1]! - hidden[0]!)
      const column = i % PER_LINE
      const x = (rtl ? PER_LINE - 1 - column : column) * CHAR + (i >= CUT ? 200 : 0)
      return new DOMRect(x, Math.floor(i / PER_LINE) * LINE - (i >= CUT ? 32 : 0), CHAR, LINE)
    }
    Range.prototype.getClientRects = function () {
      return [this.getBoundingClientRect()] as unknown as DOMRectList
    }
    editor.commands.setTextSelection(1 + from)
    const event = new KeyboardEvent('keydown', { key, shiftKey })
    const handled = view.someProp('handleKeyDown', (handle) => handle(view, event)) ?? false
    const { head, anchor } = editor.state.selection
    return { handled, head: head - 1, anchor: anchor - 1 }
  } finally {
    editor.destroy()
  }
}

describe('Up and Down across a column cut', () => {
  it.each([false, true])('keep the place in the line (right to left: %s)', (rtl) => {
    expect(press('ArrowDown', 13, { rtl })).toEqual({ handled: true, head: 23, anchor: 23 })
    expect(press('ArrowUp', 23, { rtl })).toEqual({ handled: true, head: 13, anchor: 13 })
  })

  it('extend the selection with Shift', () => {
    const shiftKey = true
    expect(press('ArrowDown', 13, { shiftKey })).toMatchObject({ head: 23, anchor: 13 })
    expect(press('ArrowUp', 23, { shiftKey })).toMatchObject({ head: 13, anchor: 23 })
  })

  it('pass over hidden text', () => {
    expect(press('ArrowDown', 17, { hidden: [22, 26] }).head).toBe(31)
    expect(press('ArrowDown', 13, { hidden: [20, 22] }).head).toBe(25)
  })

  it('count a space among right-to-left letters with them', () => {
    expect(press('ArrowDown', 17, { rtl: true, space: 17 }).head).toBe(27)
    expect(press('ArrowDown', 17, { rtl: true, space: 27 }).head).toBe(27)
  })

  it('leave the lines away from the cut to the browser', () => {
    expect(press('ArrowDown', 3).head).toBe(3)
    expect(press('ArrowUp', 13).head).toBe(13)
    expect(press('ArrowDown', 23).head).toBe(23)
    expect(press('ArrowUp', 33).head).toBe(33)
    expect(press('ArrowUp', 36).head).toBe(36)
  })
})
