// SPDX-License-Identifier: Apache-2.0
// Dragging pages to reorder (docs/spec/editors.md, Dragging pages to reorder).
import { describe, expect, it } from 'vitest'
import { movedOrder } from '../../utils/arrange'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createPage } from '../../utils/factory'
import { dropSlot } from './pageDrag.svelte'

describe('movedOrder', () => {
  it('movedOrder moves one page to a slot', () => {
    expect(movedOrder(5, [1], 4)).toEqual([0, 2, 3, 1, 4])
    expect(movedOrder(5, [3], 1)).toEqual([0, 3, 1, 2, 4])
  })

  it('movedOrder gathers chosen pages, contiguous or not, at the slot in their order', () => {
    // contiguous
    expect(movedOrder(6, [1, 2], 5)).toEqual([0, 3, 4, 1, 2, 5])
    // not contiguous, given out of order
    expect(movedOrder(6, [4, 1], 3)).toEqual([0, 2, 1, 4, 3, 5])
    // a slot inside the chosen pages gathers them there
    expect(movedOrder(5, [1, 3], 2)).toEqual([0, 1, 3, 2, 4])
  })

  it('movedOrder moves to the start and to the end', () => {
    expect(movedOrder(5, [2, 4], 0)).toEqual([2, 4, 0, 1, 3])
    expect(movedOrder(5, [0, 2], 5)).toEqual([1, 3, 4, 0, 2])
  })

  it('movedOrder is null for a drop that changes nothing', () => {
    expect(movedOrder(5, [2], 2)).toBeNull()
    expect(movedOrder(5, [2], 3)).toBeNull()
    expect(movedOrder(5, [1, 2], 1)).toBeNull()
    expect(movedOrder(5, [1, 2], 3)).toBeNull()
    expect(movedOrder(5, [3, 4], 5)).toBeNull()
    expect(movedOrder(5, [], 0)).toBeNull()
  })
})

describe('dropSlot', () => {
  const box = (left: number, top: number, w = 100, h = 60) => ({
    left,
    top,
    right: left + w,
    bottom: top + h,
  })
  // a vertical rail: thumbnails 0, 1, 3 (2 is folded away in a section)
  const rail = [
    { index: 0, rect: box(0, 0) },
    { index: 1, rect: box(0, 72) },
    { index: 3, rect: box(0, 144) },
  ]

  it("dropSlot takes the nearest thumbnail's half", () => {
    expect(dropSlot(rail, 50, 10, 'y')).toEqual({ index: 0, after: false })
    expect(dropSlot(rail, 50, 50, 'y')).toEqual({ index: 0, after: true })
    // in the gap, nearer the next one
    expect(dropSlot(rail, 50, 69, 'y')).toEqual({ index: 1, after: false })
    // past the last
    expect(dropSlot(rail, 50, 400, 'y')).toEqual({ index: 3, after: true })
    expect(dropSlot([], 0, 0, 'y')).toBeNull()
    // a horizontal strip, left to right and right to left
    const strip = [
      { index: 0, rect: box(0, 0) },
      { index: 1, rect: box(110, 0) },
    ]
    expect(dropSlot(strip, 170, 30, 'x')).toEqual({ index: 1, after: true })
    expect(dropSlot(strip, 170, 30, 'x', true)).toEqual({ index: 1, after: false })
    // a grid: the row under the pointer, then left or right
    const grid = [
      { index: 0, rect: box(0, 0) },
      { index: 1, rect: box(110, 0) },
      { index: 2, rect: box(0, 80) },
    ]
    expect(dropSlot(grid, 20, 120, 'x')).toEqual({ index: 2, after: false })
    expect(dropSlot(grid, 200, 120, 'x')).toEqual({ index: 2, after: true })
  })
})

describe('movePages', () => {
  it('movePages is one undo step and keeps the moved pages chosen', () => {
    const doc = createDocument({ width: 1920, height: 1080 })
    doc.pages = [createPage(), createPage(), createPage(), createPage(), createPage()]
    const ids = doc.pages.map((p) => p.id)
    editor.loadDoc(doc)
    editor.setPageIndex(1)
    editor.choosePage(3, 'toggle')
    expect(editor.chosenPages).toEqual([1, 3])
    expect(editor.movePages(editor.chosenPages, 5)).toBe(true)
    expect(editor.doc.pages.map((p) => p.id)).toEqual([ids[0], ids[2], ids[4], ids[1], ids[3]])
    expect(editor.chosenPages).toEqual([3, 4])
    // the slide on show is the same slide, at its new place
    expect(editor.doc.pages[editor.pageIndex]!.id).toBe(ids[3])
    // a drop that changes nothing makes no step
    expect(editor.movePages(editor.chosenPages, 5)).toBe(false)
    editor.undo()
    expect(editor.doc.pages.map((p) => p.id)).toEqual(ids)
  })
})
