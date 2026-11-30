// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The canvas's side panel and overview map (docs/spec/fly-through.md, 10.8).
import { fireEvent, render } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { editor } from '../../../store/editorStore.svelte'
import type { CanvasFlyThrough } from '../../../types-fly-through'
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
  doc.flyThrough = { kind: 'canvas', boards: { b: { x: 4000, y: 540 } } }
  editor.loadDoc(doc)
  editor.setPageIndex(1)
  // the map covers the canvas's viewport
  const viewport = document.createElement('div')
  viewport.className = 'artboard-viewport'
  viewport.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600, x: 0, y: 0 }) as DOMRect
  document.body.append(viewport)
}

const canvas = () => editor.doc.flyThrough as CanvasFlyThrough

beforeEach(deck)
afterEach(() => {
  document.body.replaceChildren()
  canvasMap.reset()
})

describe('the canvas panel', () => {
  it('with two boards selected the panel offers align, distribute and arrange in a circle', async () => {
    const { getByRole, queryByRole } = render(Panel, { props: { target: {}, stop: 'b' } })
    const clickMap = async (node: Element, shiftKey = false) => {
      await fireEvent.pointerDown(node, { button: 0, pointerId: 1, shiftKey })
      await fireEvent.pointerUp(node, { pointerId: 1 })
    }
    const a = document.querySelector('[data-canvas-node="b:a"]')!
    const b = document.querySelector('[data-canvas-node="b:b"]')!
    await clickMap(a)
    await clickMap(b, true)
    expect(canvasMap.boards).toEqual(['a', 'b'])
    expect(canvasMap.pick).toEqual({ board: 'b' })
    expect(editor.pageIndex).toBe(1)
    expect((getByRole('button', { name: 'Align left' }) as HTMLButtonElement).disabled).toBe(false)
    expect(queryByRole('button', { name: 'Distribute H' })).toBeNull()

    const past = editor.past.length
    await fireEvent.click(getByRole('button', { name: 'Arrange in a circle' }))
    expect(canvas().boards?.a).toMatchObject({ x: 2480, y: expect.any(Number) })
    expect(canvas().boards?.a?.y).toBeLessThan(540)
    expect(canvas().boards?.b?.y).toBeGreaterThan(540)
    expect(editor.past.length).toBe(past + 1)
    editor.undo()
    expect(canvas().boards).toEqual({ b: { x: 4000, y: 540 } })

    await clickMap(b, true)
    expect(canvasMap.boards).toEqual(['a'])
    expect(canvasMap.pick).toEqual({ board: 'b' })
    await clickMap(b)
    expect(canvasMap.boards).toEqual(['b'])
    await clickMap(document.querySelector('[data-canvas-map]')!)
    expect(canvasMap.boards).toEqual([])
  })

  it('distribute spaces three selected boards in one undo step', async () => {
    const doc = editor.documentNow
    editor.loadDoc({
      ...doc,
      pages: [...doc.pages, { ...doc.pages[0]!, id: 'c' }],
      flyThrough: { kind: 'canvas', boards: { b: { x: 4000, y: 540 }, c: { x: 9000, y: 540 } } },
    })
    const { getByRole } = render(Panel, { props: { target: {}, stop: 'a' } })
    for (const id of ['a', 'b', 'c']) {
      const board = document.querySelector(`[data-canvas-node="b:${id}"]`)!
      await fireEvent.pointerDown(board, { button: 0, pointerId: 1, shiftKey: id !== 'a' })
      await fireEvent.pointerUp(board, { pointerId: 1 })
    }

    const past = editor.past.length
    await fireEvent.click(getByRole('button', { name: 'Distribute H' }))
    expect(canvas().boards?.b).toMatchObject({ x: 4980, y: 540 })
    expect(editor.past.length).toBe(past + 1)
    editor.undo()
    expect(canvas().boards?.b).toEqual({ x: 4000, y: 540 })
  })

  it('the Shape choice writes the picked board at its default place and Rounded clears its shape', async () => {
    const { getByRole } = render(Panel, { props: { target: {}, stop: 'b' } })
    const select = getByRole('combobox', { name: 'Shape' }) as HTMLSelectElement
    const before = editor.past.length
    await fireEvent.change(select, { target: { value: 'rect' } })
    expect(canvas().boards?.b).toEqual({ x: 4000, y: 540, shape: 'rect' })
    expect(editor.past.length).toBe(before + 1)

    const board = document.querySelector('[data-canvas-node="b:a"]')!
    await fireEvent.pointerDown(board, { button: 0, pointerId: 1 })
    await fireEvent.pointerUp(board, { pointerId: 1 })
    expect(select.value).toBe('rounded')
    await fireEvent.change(select, { target: { value: 'circle' } })
    expect(canvas().boards?.a).toMatchObject({ x: 960, y: 540, shape: 'circle' })
    expect(editor.past.length).toBe(before + 2)

    await fireEvent.change(select, { target: { value: 'rounded' } })
    expect(canvas().boards?.a).not.toHaveProperty('shape')
    expect(editor.past.length).toBe(before + 3)
    editor.undo()
    expect(canvas().boards?.a?.shape).toBe('circle')
  })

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

  it('Add text, its Text field, Add picture and Slight depth edit the plane, one undo step each', async () => {
    const { container } = render(Panel, { props: { target: {}, stop: 'b' } })
    const before = editor.past.length
    await fireEvent.click(container.querySelector('[data-canvas-add="text"]')!)
    const text = () => canvas().decorations![0]!.element as { type: string; text: string }
    expect(text().type).toBe('text')
    expect(text().text).toBe('Text')
    const field = container.querySelector<HTMLTextAreaElement>('textarea.text')!
    await fireEvent.change(field, { target: { value: 'Welcome' } })
    expect(text().text).toBe('Welcome')

    // a picture file: read, sized to 640 px on its long side
    class LoadedImage {
      naturalWidth = 320
      naturalHeight = 160
      onload: (() => void) | null = null
      set src(_: string) {
        queueMicrotask(() => this.onload?.())
      }
    }
    const realImage = globalThis.Image
    globalThis.Image = LoadedImage as unknown as typeof Image
    try {
      const input = container.querySelector<HTMLInputElement>('input[type="file"]')!
      Object.defineProperty(input, 'files', {
        configurable: true,
        value: [new File(['png'], 'sun.png', { type: 'image/png' })],
      })
      await fireEvent.change(input)
      await vi.waitFor(() => expect(canvas().decorations).toHaveLength(2))
    } finally {
      globalThis.Image = realImage
    }
    const picture = canvas().decorations![1]!.element as {
      type: string
      src: string
      width: number
      height: number
    }
    expect(picture.type).toBe('image')
    expect(picture.src).toMatch(/^data:image\/png;base64,/)
    expect([picture.width, picture.height]).toEqual([640, 320])

    const depth = [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].at(
      -1,
    )!
    await fireEvent.click(depth)
    expect(canvas().depth).toEqual({})
    expect(editor.past.length).toBe(before + 4)
    await fireEvent.click(depth)
    expect(canvas().depth).toBeUndefined()
    editor.undo()
    expect(editor.documentNow.flyThrough).toMatchObject({ depth: {} })
  })

  it("the slide's selected elements move onto the plane, in one undo step", async () => {
    editor.selection = ['sel']
    const { container } = render(Panel, { props: { target: {}, stop: 'b' } })
    await fireEvent.click(container.querySelector('[data-canvas-add="selection"]')!)
    expect(editor.doc.pages[1]!.elements).toHaveLength(0)
    expect(canvas().decorations![0]!.element).toMatchObject({ id: 'sel', x: 3900, y: 490 })
    editor.undo()
    expect(editor.documentNow.pages[1]!.elements).toHaveLength(1)
    expect((editor.documentNow.flyThrough as CanvasFlyThrough).decorations).toBeUndefined()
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
      '[data-canvas-panel] input[type="checkbox"], [data-fly-through-panel="canvas"] input[type="checkbox"]',
    )!
    await fireEvent.click(depth)
    expect(canvas().depth).toEqual({})
  })

  it('on the map the arrow keys move the picked board and Delete removes a picked decoration', async () => {
    const { container } = render(Panel, { props: { target: {}, stop: 'b' } })
    const map = document.querySelector<HTMLElement>('[data-canvas-map]')!
    canvasMap.pick = { board: 'b' }
    const past = editor.past.length
    await fireEvent.keyDown(map, { key: 'ArrowRight' })
    await fireEvent.keyDown(map, { key: 'ArrowDown', shiftKey: true })
    expect(canvas().boards!.b).toMatchObject({ x: 4010, y: 640 })
    expect(editor.past.length).toBe(past + 2)
    // a decoration: Delete takes it off the plane
    await fireEvent.click(container.querySelector('[data-canvas-add="shape"]')!)
    expect(canvas().decorations).toHaveLength(1)
    await fireEvent.keyDown(map, { key: 'Delete' })
    expect(canvas().decorations).toBeUndefined()
    expect(canvasMap.pick).toBeNull()
  })
})

it.each([
  ['on a 2D canvas the canvas panel moves a board on the same fly-through', 'deck'],
  ["on a 2D canvas the canvas panel moves a board on a video's fly-through", 'video'],
] as const)('%s', async (_name, kind) => {
  editor.loadDoc({
    ...editor.documentNow,
    kind,
    flyThrough: {
      kind: 'road',
      theme: 'night',
      slides: 'canvas',
      boards: { b: { x: 4000, y: 540 } },
    },
  })
  render(Panel, { props: { target: {}, stop: 'b' } })
  const board = document.querySelector('[data-canvas-node="b:b"]')!
  const past = editor.past.length
  await fireEvent.pointerDown(board, { button: 0, clientX: 600, clientY: 300, pointerId: 1 })
  await fireEvent.pointerMove(board, { clientX: 630, clientY: 310, pointerId: 1 })
  await fireEvent.pointerUp(board, { clientX: 630, clientY: 310, pointerId: 1 })
  expect(editor.doc.flyThrough).toMatchObject({ kind: 'road', theme: 'night', slides: 'canvas' })
  expect(editor.doc.flyThrough?.boards?.b?.x).toBeGreaterThan(4000)
  expect(editor.past.length).toBe(past + 1)
  editor.undo()
  expect(editor.doc.flyThrough?.boards?.b?.x).toBe(4000)
})
