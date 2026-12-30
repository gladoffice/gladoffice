// SPDX-License-Identifier: Apache-2.0
// A gradient fill's points on the canvas (docs/spec/svg-editor.md, Gradient handles).
import { fireEvent } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountApp, stubCanvasLayout } from '../../hooks/test/app-testing'
import { loadLazyParts } from '../../lazy-parts'
import { createRect } from '../../model/factories'
import type { Paint, Transform } from '../../model/types'

beforeAll(loadLazyParts)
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

function app(fill: Paint, transform: Partial<Transform> = {}) {
  const node = createRect({
    id: 'a',
    name: 'a',
    width: 80,
    height: 40,
    fill,
    transform: { x: 200, y: 200, ...transform },
  })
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
  return { ...mounted, picker, open, handle, centre, drag, paint }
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
