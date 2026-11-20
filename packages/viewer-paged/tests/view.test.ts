// SPDX-License-Identifier: Apache-2.0
// The page view (docs/spec/viewers.md, Fixed-page documents › Page view), on a fake document.
import { describe, expect, it } from 'vitest'
import { GAP, PAD, PageView, type ViewState } from '../src/view'
import { fakeDocument } from './fixtures'

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

function setup(count: number, width = 832, height = 600) {
  const doc = fakeDocument(count)
  const root = document.createElement('div')
  document.body.append(root)
  const states: ViewState[] = []
  const view = new PageView(root, doc, {
    label: () => 'Document pages',
    pageLabel: (page) => `Page ${page}`,
    failed: () => 'failed',
    onChange: (state) => states.push(state),
  })
  const size = { width, height }
  Object.defineProperty(view.scroller, 'clientWidth', { get: () => size.width })
  Object.defineProperty(view.scroller, 'clientHeight', { get: () => size.height })
  view.resize()
  const boxes = Array.from(root.querySelectorAll<HTMLElement>('.pv-page'))
  return { doc, view, boxes, size, states }
}

describe('page view', () => {
  it('pages far from the viewport hold no pixels', async () => {
    const { doc, view, boxes } = setup(50)
    await settle()
    expect(boxes).toHaveLength(50)
    // every page keeps its size, drawn or not
    expect(boxes[49]!.style.height).toBe(boxes[0]!.style.height)
    expect(doc.drawn.has(0)).toBe(true)
    expect(doc.drawn.has(40)).toBe(false)
    expect(boxes[40]!.childElementCount).toBe(0)
    view.goTo(40)
    await settle()
    expect(doc.drawn.has(39)).toBe(true)
    expect(doc.drawn.has(0)).toBe(false)
    expect(boxes[0]!.childElementCount).toBe(0)
    expect(doc.drawn.size).toBeLessThan(10)
  })

  it('the page field goes to that page', async () => {
    const { view, boxes, states } = setup(20)
    view.goTo(7)
    expect(view.scroller.scrollTop).toBe(parseFloat(boxes[6]!.style.top) - PAD)
    expect(view.current.page).toBe(7)
    expect(states.at(-1)!.page).toBe(7)
    // out of range is clamped
    view.goTo(99)
    expect(view.current.page).toBe(20)
    view.goTo(0)
    expect(view.current.page).toBe(1)
    // the keys turn pages
    view.scroller.dispatchEvent(new KeyboardEvent('keydown', { key: 'End' }))
    expect(view.current.page).toBe(20)
    expect(view.scroller.scrollTop).toBe(parseFloat(boxes[19]!.style.top) - PAD)
    view.scroller.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home' }))
    // Home shows the first page at the top and tells the toolbar
    expect(view.current.page).toBe(1)
    expect(states.at(-1)!.page).toBe(1)
    expect(view.scroller.scrollTop).toBe(0)
    view.scroller.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown' }))
    expect(view.current.page).toBe(2)
  })

  it("Fit width follows the tab's width", () => {
    const { view, boxes, size } = setup(3, 832)
    // the 800 px page fills the width less the padding on both sides
    expect(view.current.fit).toBe(true)
    expect(view.current.scale).toBe((832 - 2 * PAD) / 800)
    expect(boxes[0]!.style.width).toBe('800px')
    expect(parseFloat(boxes[1]!.style.top)).toBe(PAD + 1000 + GAP)
    size.width = 432
    view.resize()
    expect(view.current.scale).toBe(0.5)
    expect(boxes[0]!.style.width).toBe('400px')
    // a zoom leaves Fit width; the tab's width no longer changes the scale
    view.scroller.dispatchEvent(new KeyboardEvent('keydown', { key: '+', ctrlKey: true }))
    expect(view.current.fit).toBe(false)
    const zoomed = view.current.scale
    expect(zoomed).toBeGreaterThan(0.5)
    size.width = 1000
    view.resize()
    expect(view.current.scale).toBe(zoomed)
    view.fitWidth()
    expect(view.current).toMatchObject({ fit: true, scale: (1000 - 2 * PAD) / 800 })
  })
})
