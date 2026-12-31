// SPDX-License-Identifier: Apache-2.0
// A gradient fill's points on the canvas (docs/spec/svg-editor.md, Gradient handles).
import { fireEvent } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountApp, stubCanvasLayout } from '../../hooks/test/app-testing'
import { loadLazyParts } from '../../lazy-parts'
import { createPath, createRect } from '../../model/factories'
import type { Paint, Transform } from '../../model/types'
import { forAll, SetNodePropsCommand } from '../../store/commands'

// the clipboard's module, which the shortcuts load by themselves, must not arrive after the end
beforeAll(() => Promise.all([loadLazyParts(), import('@gladoffice/ui/clipboard-target')]))
beforeEach(stubCanvasLayout)
afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

const stops = [
  { offset: 0, color: '#ff0000', opacity: 1 },
  { offset: 1, color: '#0000ff', opacity: 1 },
]
/** a point as dragged there, give or take floating-point dust */
const near = (x: number, y: number) => ({ x: expect.closeTo(x, 6), y: expect.closeTo(y, 6) })
const linear: Paint = {
  kind: 'linear-gradient',
  from: { x: 0, y: 20 },
  to: { x: 80, y: 20 },
  stops,
}

function app(fill: Paint, transform: Partial<Transform> = {}, d?: string) {
  const shared = { id: 'a', name: 'a', fill, transform: { x: 200, y: 200, ...transform } }
  const node = d ? createPath({ ...shared, d }) : createRect({ ...shared, width: 80, height: 40 })
  const mounted = mountApp([node])
  mounted.editor.selection.select(['a'])
  flushSync()
  const { container } = mounted.view
  const picker = () =>
    container.querySelector<HTMLButtonElement>('[data-command="svg.paint.fill"]')!
  const open = () => {
    fireEvent.click(picker())
    flushSync()
  }
  const handle = (name: string) =>
    container.querySelector(`.gradient-handle[data-gradient-handle="${name}"]`)
  /** a handle's centre on the artboard (= client point) */
  const centre = (name: string) =>
    ['cx', 'cy'].map((attribute) => Number(handle(name)!.getAttribute(attribute)))
  const drag = (name: string, dx: number, dy: number) => {
    const [x, y] = centre(name) as [number, number]
    const target = handle(name)!
    const at = (clientX: number, clientY: number) => ({
      button: 0,
      pointerId: 1,
      isPrimary: true,
      clientX,
      clientY,
    })
    // pressed beside the handle's centre: it moves by the pointer's move
    fireEvent.pointerDown(target, at(x + 3, y + 3))
    for (const part of [0.5, 1])
      fireEvent.pointerMove(target, at(x + 3 + dx * part, y + 3 + dy * part))
    fireEvent.pointerUp(target, at(x + 3 + dx, y + 3 + dy))
    flushSync()
  }
  const paint = () => mounted.project().nodes.a!.fill
  return { ...mounted, container, picker, open, handle, centre, drag, paint }
}

describe('gradient handles on the canvas', { timeout: 30_000 }, () => {
  it("a linear gradient's start and end are dragged on the canvas as one undo step", () => {
    const view = app(linear)
    view.open()
    expect(view.centre('from')).toEqual([200, 220])
    expect(view.centre('to')).toEqual([280, 220])
    view.drag('to', -30, 40)
    expect(view.paint()).toEqual({ ...linear, to: near(50, 60) })
    // the shape did not move, stays selected, and its picker stays open for the next drag
    expect(view.project().nodes.a!.transform).toMatchObject({ x: 200, y: 200 })
    expect(view.picker().getAttribute('aria-expanded')).toBe('true')
    view.drag('from', 10, -5)
    expect(view.paint()).toMatchObject({ from: near(10, 15), to: near(50, 60) })
    view.editor.document.undo()
    expect(view.paint()).toEqual({ ...linear, to: near(50, 60) })
    view.editor.document.undo()
    expect(view.paint()).toEqual(linear)
  })

  it("a radial gradient's centre and radius are dragged on the canvas", () => {
    const radial: Paint = {
      kind: 'radial-gradient',
      center: { x: 40, y: 20 },
      radius: 40,
      focal: { x: 45, y: 25 },
      stops,
    }
    const view = app(radial)
    view.open()
    expect(view.centre('radius')).toEqual([280, 220])
    // straight down from the centre: the handle stays where it is let go
    view.drag('radius', -40, 30)
    expect(view.paint()).toEqual({ ...radial, radius: expect.closeTo(30, 6) })
    const [x, y] = view.centre('radius')
    expect(x).toBeCloseTo(240)
    expect(y).toBeCloseTo(250)
    view.drag('center', 10, 5)
    expect(view.paint()).toMatchObject({
      center: near(50, 25),
      focal: near(55, 30),
      radius: expect.closeTo(30, 6),
    })
  })

  it('Gradient on a turned and scaled shape starts at one side of it and ends at the other', () => {
    const view = app({ kind: 'solid', color: '#ff0000' }, { rotation: 90, scaleX: 5, scaleY: 2 })
    view.open()
    const gradient = [...view.container.querySelectorAll('.color-popover button')].find(
      (button) => button.textContent === 'Gradient',
    )!
    fireEvent.click(gradient)
    flushSync()
    // the shape's own coordinates, 80 px wide, whatever its transform makes of them
    expect(view.paint()).toMatchObject({ from: { x: 0, y: 20 }, to: { x: 80, y: 20 } })
    const [start, end] = [view.centre('from'), view.centre('to')]
    expect(end[0]).toBeCloseTo(start[0]!)
    expect(end[1]).toBeCloseTo(start[1]! + 400)
  })

  it('the gradient handles follow a turned and scaled shape', () => {
    const view = app(linear, { rotation: 90, scaleX: 2, scaleY: 2 })
    view.open()
    const [x, y] = view.centre('from') as [number, number]
    const end = view.centre('to')
    // the line runs down the artboard, twice as long
    expect(end[0]).toBeCloseTo(x)
    expect(end[1]).toBeCloseTo(y + 160)
    view.drag('to', 0, 20)
    const fill = view.paint()
    expect(fill.kind === 'linear-gradient' && fill.to.x).toBeCloseTo(90)
    expect(fill.kind === 'linear-gradient' && fill.to.y).toBeCloseTo(20)
  })

  it("Escape after a gradient handle's drag closes the picker and keeps the selection", () => {
    const view = app(linear)
    view.open()
    view.drag('to', 10, 0)
    // the press left the focus on the canvas
    fireEvent.keyDown(view.viewport, { key: 'Escape' })
    flushSync()
    expect(view.handle('to')).toBeNull()
    expect(view.editor.selection.selectedIds).toEqual(['a'])
    fireEvent.keyDown(view.viewport, { key: 'Escape' })
    flushSync()
    expect(view.editor.selection.selectedIds).toEqual([])
  })

  it('a colour undone while a gradient handle is held stays undone', () => {
    const view = app(linear)
    view.open()
    const changed = { ...linear, stops: [stops[0]!, { ...stops[1]!, color: '#00ff00' }] }
    view.editor.document.execute(SetNodePropsCommand(['a'], forAll({ fill: changed })))
    flushSync()
    const target = view.handle('to')!
    const at = (clientX: number) => ({
      button: 0,
      pointerId: 1,
      isPrimary: true,
      clientX,
      clientY: 220,
    })
    fireEvent.pointerDown(target, at(280))
    view.editor.document.undo()
    flushSync()
    fireEvent.pointerMove(target, at(270))
    fireEvent.pointerUp(target, at(270))
    expect(view.paint()).toEqual({ ...linear, to: near(70, 20) })
  })

  it('the gradient handles lie above the points of the Node tool', async () => {
    const view = app(linear, {}, 'M0 20L80 20L80 40Z')
    view.open()
    view.editor.tool.setTool('node')
    flushSync()
    const nodes = await vi.waitFor(() => {
      flushSync()
      const found = view.container.querySelector('.node-edit-overlay')
      expect(found).not.toBeNull()
      return found!
    })
    const order = nodes.compareDocumentPosition(view.handle('to')!)
    expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('the gradient handles show only while the Fill picker is open', () => {
    const view = app(linear)
    expect(view.handle('to')).toBeNull()
    view.open()
    expect(view.handle('to')).not.toBeNull()
    view.open()
    expect(view.handle('to')).toBeNull()
    // the picker goes with the selection
    view.open()
    view.editor.selection.clear()
    flushSync()
    expect(view.handle('to')).toBeNull()
    expect(view.editor.view.fillPickerOpen).toBe(false)

    const solid = app({ kind: 'solid', color: '#ff0000' })
    solid.open()
    expect(solid.view.container.querySelector('.gradient-handle')).toBeNull()
  })
})
