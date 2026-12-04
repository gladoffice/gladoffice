// SPDX-License-Identifier: Apache-2.0
// The Basic shapes tool on the canvas: the flyout, drawing, resizing and the yellow handles
// (docs/spec/svg-editor.md, Basic shapes).
import { fireEvent } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SceneNode, ShapeNode } from '../model/types'
import { shapeKit } from '../shapes/lazy.svelte'
import { mountApp, stubCanvasLayout } from './test/app-testing'

beforeEach(stubCanvasLayout)
afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

function added(app: ReturnType<typeof mountApp>): SceneNode {
  const ids = app.editor.selection.selectedIds
  expect(ids).toHaveLength(1)
  return app.project().nodes[ids[0]!]!
}

/** Opens the flyout and picks `shapeId` once the gallery has arrived. */
async function pick(app: ReturnType<typeof mountApp>, shapeId: string) {
  app.view.getByRole('button', { name: 'Basic shapes' }).click()
  flushSync()
  // the first import of the gallery is cold
  await vi.waitFor(
    () => {
      flushSync()
      expect(document.querySelector(`.shapes-flyout [data-shape="${shapeId}"]`)).not.toBeNull()
    },
    { timeout: 20_000 },
  )
  document.querySelector<HTMLButtonElement>(`.shapes-flyout [data-shape="${shapeId}"]`)!.click()
  flushSync()
}

describe('basic shapes tool', { timeout: 30_000 }, () => {
  it('the flyout lists the gallery groups and shapes, and picking a shape chooses the shape tool', async () => {
    const app = mountApp()
    await pick(app, 'star-5')
    expect(app.editor.tool.active).toBe('shape')
    expect(app.editor.tool.shapeId).toBe('star-5')
    // the flyout closed; reopened, it shows the groups and marks the picked shape
    expect(document.querySelector('.shapes-flyout')).toBeNull()
    app.view.getByRole('button', { name: 'Basic shapes' }).click()
    flushSync()
    const labels = [...document.querySelectorAll('.shapes-flyout-group')].map((g) => g.textContent)
    expect(labels).toEqual(expect.arrayContaining(['Rectangles', 'Stars and banners', 'Flowchart']))
    expect(
      document.querySelector('.shapes-flyout [data-shape="star-5"]')!.getAttribute('aria-pressed'),
    ).toBe('true')
    // Escape closes it
    fireEvent.keyDown(document.querySelector('.shapes-flyout')!, { key: 'Escape' })
    flushSync()
    expect(document.querySelector('.shapes-flyout')).toBeNull()
  })

  it('a drag draws the shape at the dragged size and shift keeps a dragged shape square', async () => {
    const app = mountApp()
    await pick(app, 'heart')
    app.drag([
      [200, 200],
      [260, 230],
      [300, 260],
    ])
    const heart = added(app) as ShapeNode
    expect(heart).toMatchObject({
      type: 'shape',
      shapeId: 'heart',
      width: 100,
      height: 60,
      transform: { x: 200, y: 200 },
    })
    expect(app.editor.tool.active).toBe('select')
    // drawn on the canvas as its path
    const drawn = app.viewport.querySelector(`[data-node-id="${heart.id}"] path`)!
    expect(drawn.getAttribute('d')).toBe(heart.d)

    await pick(app, 'heart')
    app.drag(
      [
        [200, 300],
        [300, 340],
      ],
      { shiftKey: true },
    )
    const square = added(app) as ShapeNode
    expect(square.width).toBe(square.height)
  })

  it('a click inserts the shape at the default size', async () => {
    const app = mountApp()
    await pick(app, 'star-5')
    app.click(400, 300)
    expect(added(app)).toMatchObject({
      type: 'shape',
      width: 100,
      height: 100,
      transform: { x: 350, y: 250 },
    })
  })

  it('resizing draws the outline again at the new size', async () => {
    const app = mountApp()
    await pick(app, 'rounded-rect')
    app.drag([
      [100, 100],
      [200, 200],
    ])
    const before = added(app) as ShapeNode
    // the east handle doubles the width
    const east = app.viewport.querySelector('[data-transform-handle="e"]')!
    app.drag(
      [
        [200, 150],
        [250, 150],
        [300, 150],
      ],
      {},
      east,
    )
    const after = app.project().nodes[before.id] as ShapeNode
    expect(after.width).toBeCloseTo(200)
    expect(after.height).toBeCloseTo(100)
    expect(after.transform.scaleX).toBe(1)
    expect(after.d).toBe(shapeKit.current!.shapeOutline('rounded-rect', after.width, 100).d)
    // one undo step back to the drawn shape
    app.key({ key: 'z', ctrlKey: true })
    expect(app.project().nodes[before.id]).toEqual(before)
  })

  it("a yellow handle sets the shape's adjustment", async () => {
    const app = mountApp()
    await pick(app, 'arrow-right')
    app.drag([
      [100, 100],
      [300, 200],
    ])
    const arrow = added(app) as ShapeNode
    const handle = await vi.waitFor(() => {
      flushSync()
      const found = app.viewport.querySelector('.shape-adjust-handle')
      expect(found).not.toBeNull()
      return found!
    })
    const x = Number(handle.getAttribute('x')) + Number(handle.getAttribute('width')) / 2
    const y = Number(handle.getAttribute('y')) + Number(handle.getAttribute('height')) / 2
    fireEvent.pointerDown(handle, { pointerId: 1, button: 0, clientX: x, clientY: y })
    fireEvent.pointerMove(handle, { pointerId: 1, button: 0, clientX: x - 40, clientY: y })
    fireEvent.pointerUp(handle, { pointerId: 1, button: 0, clientX: x - 40, clientY: y })
    flushSync()
    const moved = app.project().nodes[arrow.id] as ShapeNode
    expect(moved.adjust).toBeDefined()
    expect(moved.d).not.toBe(arrow.d)
    // the press did not start a move or a marquee
    expect(moved.transform).toEqual(arrow.transform)
    app.key({ key: 'z', ctrlKey: true })
    expect(app.project().nodes[arrow.id]).toEqual(arrow)
  })

  it('convert to path keeps the outline and drops the parameters', async () => {
    const app = mountApp()
    await pick(app, 'star-5')
    app.click(400, 300)
    const star = added(app) as ShapeNode
    app.menu('Edit', 'Convert to Path')
    const path = app.project().nodes[star.id]!
    expect(path.type).toBe('path')
    expect(path.type === 'path' && path.d).toBe(star.d)
    expect(path).not.toHaveProperty('shapeId')
    expect(path.transform).toEqual(star.transform)
  })
})
