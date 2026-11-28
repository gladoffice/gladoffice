// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The canvas's side panel and overview map (docs/spec/slides-stage.md, 10.8).
import { fireEvent, render } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { editor } from '../../../store/editorStore.svelte'
import type { CanvasStage } from '../../../types-stage'
import { createDocument, createShape } from '../../../utils/factory'
import Panel from './Panel.svelte'
import { canvasMap } from './state.svelte'

function deck() {
  const doc = createDocument({ width: 1920, height: 1080 })
  const first = doc.pages[0]!
  doc.kind = 'deck'
  doc.pages = ['a', 'b'].map((id) => ({ ...first, id, elements: [] }))
  doc.pages[1]!.elements = [
    { ...createShape(), id: 'sel', x: 860, y: 490, width: 200, height: 100 },
  ]
  doc.stage = { kind: 'canvas', boards: { b: { x: 4000, y: 540 } } }
  editor.loadDoc(doc)
  editor.setPageIndex(1)
  // the map covers the canvas's viewport
  const viewport = document.createElement('div')
  viewport.className = 'artboard-viewport'
  viewport.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600, x: 0, y: 0 }) as DOMRect
  document.body.append(viewport)
}

const canvas = () => editor.doc.stage as CanvasStage

beforeEach(deck)
afterEach(() => {
  document.body.replaceChildren()
  canvasMap.reset()
})

describe('the canvas panel', () => {
  it('Add camera stop here adds an empty slide framed as the map shows, one undo step', async () => {
    render(Panel, { props: { target: {}, stop: 'b' } })
    const past = editor.past.length
    await fireEvent.click(document.querySelector('[data-canvas-add="camera"]')!)
    expect(editor.past.length).toBe(past + 1)
    const pages = editor.doc.pages
    expect(pages).toHaveLength(3)
    const added = pages[2]!
    expect(added.elements).toEqual([])
    expect(editor.pageIndex).toBe(2)
    expect(canvas().stops![added.id]).toEqual({ camera: true })
    // the map fits the whole plane: the frame is its middle, as large as the view shows
    const frame = canvas().boards![added.id]!
    expect(frame.scale).toBeGreaterThan(1)
    // the map draws it as a frame, not a card
    expect(
      document.querySelector(`[data-canvas-node="b:${added.id}"]`)!.classList.contains('camera'),
    ).toBe(true)
    editor.undo()
    expect(editor.documentNow.pages).toHaveLength(2)
  })

  it('adding a decoration puts it on the plane in view', async () => {
    const { container } = render(Panel, { props: { target: {}, stop: 'b' } })
    await fireEvent.click(container.querySelector('[data-canvas-add="shape"]')!)
    const [d] = canvas().decorations!
    // centred on the current board
    expect(d!.element.x + d!.element.width / 2).toBe(4000)
    expect(d!.element.y + d!.element.height / 2).toBe(540)
    expect(canvasMap.pick).toEqual({ decoration: d!.element.id })
    // the map draws it, and the lift and Remove show for it
    expect(document.querySelector(`[data-canvas-node="d:${d!.element.id}"]`)).not.toBeNull()
    await fireEvent.change(container.querySelector('.artboard-range')!, {
      target: { value: '300' },
    })
    expect(canvas().decorations![0]!.lift).toBe(300)
    await fireEvent.click(container.querySelector('[data-canvas-remove]')!)
    expect(canvas().decorations).toBeUndefined()
  })

  it("the slide's selected elements move onto the plane, in one undo step", async () => {
    editor.selection = ['sel']
    const { container } = render(Panel, { props: { target: {}, stop: 'b' } })
    await fireEvent.click(container.querySelector('[data-canvas-add="selection"]')!)
    expect(editor.doc.pages[1]!.elements).toHaveLength(0)
    expect(canvas().decorations![0]!.element).toMatchObject({ id: 'sel', x: 3900, y: 490 })
    editor.undo()
    expect(editor.documentNow.pages[1]!.elements).toHaveLength(1)
    expect((editor.documentNow.stage as CanvasStage).decorations).toBeUndefined()
  })

  it('the map selects a board, makes its slide current and drags it in one undo step', async () => {
    editor.setPageIndex(0)
    render(Panel, { props: { target: {}, stop: 'a' } })
    const board = document.querySelector('[data-canvas-node="b:b"]')!
    const past = editor.past.length
    await fireEvent.pointerDown(board, { button: 0, clientX: 600, clientY: 300, pointerId: 1 })
    expect(editor.pageIndex).toBe(1)
    await fireEvent.pointerMove(board, { clientX: 610, clientY: 300, pointerId: 1 })
    await fireEvent.pointerMove(board, { clientX: 620, clientY: 310, pointerId: 1 })
    await fireEvent.pointerUp(board, { clientX: 620, clientY: 310, pointerId: 1 })
    const moved = canvas().boards!.b!
    expect(moved.x).toBeGreaterThan(4000)
    expect(moved.y).toBeGreaterThan(540)
    expect(editor.past.length).toBe(past + 1)
    // Slight depth is a checkbox
    const depth = document.querySelector<HTMLInputElement>(
      '[data-canvas-panel] input[type="checkbox"], [data-stage-panel="canvas"] input[type="checkbox"]',
    )!
    await fireEvent.click(depth)
    expect(canvas().depth).toEqual({})
  })
})
