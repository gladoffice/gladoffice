// SPDX-License-Identifier: Apache-2.0
// The rectangle's and the ellipse's own handles on the canvas, with the Select and Node
// tools (docs/spec/svg-editor.md, Shape handles), and the scale handles' resize of one.
import { fireEvent } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { bone, makeProject, rect } from '../bones/testing'
import { loadLazyParts } from '../lazy-parts'
import type { BoneNode } from '../bones/types'
import { createEllipse, createRect } from '../model/factories'
import type { EllipseNode, RectNode } from '../model/types'
import { mountApp, stubCanvasLayout } from './test/app-testing'

// the shape handles load on first use (lazy-parts.ts): here at once
beforeAll(loadLazyParts)
beforeEach(stubCanvasLayout)
afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

const oval = () =>
  createEllipse({ id: 'o', name: 'o', rx: 50, ry: 30, transform: { x: 300, y: 300 } })

function app(...extra: BoneNode[]) {
  const mounted = mountApp(extra.length ? extra : undefined)
  const handle = (name: string) =>
    mounted.viewport.querySelector(`.shape-handle[data-shape-handle="${name}"]`)
  /** a handle's centre on the artboard (= client point) */
  const centre = (name: string): [number, number] => {
    const element = handle(name)!
    const value = (attribute: string) => Number(element.getAttribute(attribute))
    return element.tagName === 'circle'
      ? [value('cx'), value('cy')]
      : [value('x') + value('width') / 2, value('y') + value('height') / 2]
  }
  const node = <T>(id: string) => mounted.project().nodes[id] as T
  return { ...mounted, handle, centre, node }
}

describe('shape handles on the canvas', { timeout: 30_000 }, () => {
  it('the shape handles show for one rectangle or ellipse with the Select and Node tools', () => {
    const view = app(rect('a', { x: 10, y: 10 }), rect('b', { x: 100, y: 100 }), oval())
    expect(view.handle('rect-size')).toBeNull()
    view.editor.selection.select(['a'])
    flushSync()
    expect(view.handle('rect-size')).not.toBeNull()
    expect(view.handle('rect-rx')).not.toBeNull()
    // on hit targets like the other handles
    expect(view.viewport.querySelector('.canvas-hit[data-shape-handle="rect-size"]')).not.toBeNull()
    view.editor.selection.select(['a', 'b'])
    flushSync()
    expect(view.handle('rect-size')).toBeNull()
    view.editor.selection.select(['o'])
    flushSync()
    expect(view.handle('ellipse-rx')).not.toBeNull()
    expect(view.handle('arc-start')).not.toBeNull()
    // the Node tool: only these handles, no scale box
    view.key({ key: 'n' })
    expect(view.handle('ellipse-ry')).not.toBeNull()
    expect(view.viewport.querySelector('.selection-outline')).toBeNull()
  })

  it('the Node tool and a double-click no longer convert a rectangle or ellipse', () => {
    const view = app(rect('a', { x: 10, y: 10 }), oval())
    view.editor.selection.select(['a'])
    view.key({ key: 'n' })
    expect(view.node<RectNode>('a').type).toBe('rect')
    view.key({ key: 'v' })
    const shape = view.viewport.querySelector('[data-node-id="o"]')!
    document.elementFromPoint = () => shape
    fireEvent.dblClick(view.viewport, { clientX: 300, clientY: 300 })
    flushSync()
    expect(view.editor.tool.active).toBe('node')
    expect(view.node<EllipseNode>('o').type).toBe('ellipse')
    expect(view.handle('ellipse-rx')).not.toBeNull()
  })

  it('dragging the bottom-right handle resizes the rectangle, as one undo step', () => {
    const view = app(rect('a', { x: 10, y: 10 }))
    view.editor.selection.select(['a'])
    flushSync()
    expect(view.centre('rect-size')).toEqual([50, 30])
    view.drag(
      [
        [50, 30],
        [60, 35],
        [70, 40],
      ],
      {},
      view.handle('rect-size')!,
    )
    expect(view.node<RectNode>('a')).toMatchObject({ width: 60, height: 30 })
    expect(view.node<RectNode>('a').transform).toMatchObject({ x: 10, y: 10, scaleX: 1 })
    view.key({ key: 'z', ctrlKey: true })
    expect(view.node<RectNode>('a')).toMatchObject({ width: 40, height: 20 })
  })

  it("the rectangle's corner handles resize it in its own axes, also rotated", () => {
    // turned a quarter clockwise about its centre: its bottom-right corner is at 110, 130
    const view = app(rect('a', { x: 100, y: 100, rotation: 90, anchorX: 20, anchorY: 10 }))
    view.editor.selection.select(['a'])
    flushSync()
    const [x, y] = view.centre('rect-size')
    expect(x).toBeCloseTo(110)
    expect(y).toBeCloseTo(130)
    // down the artboard is along the rectangle's own width
    view.drag(
      [
        [x, y],
        [x, y + 10],
      ],
      {},
      view.handle('rect-size')!,
    )
    expect(view.node<RectNode>('a').width).toBeCloseTo(50)
    expect(view.node<RectNode>('a').height).toBeCloseTo(20)
  })

  it('a second finger during a drag starts nothing of its own', () => {
    const view = app(rect('a', { x: 10, y: 10 }), rect('b', { x: 100, y: 100 }))
    view.editor.selection.select(['a'])
    flushSync()
    const finger = (pointerId: number, x: number, y: number) => ({
      pointerId,
      button: 0,
      clientX: x,
      clientY: y,
    })
    const other = view.viewport.querySelector('[data-node-id="b"]')!
    fireEvent.pointerDown(view.handle('rect-size')!, finger(1, 50, 30))
    fireEvent.pointerDown(other, finger(2, 110, 110))
    fireEvent.pointerMove(view.viewport, finger(2, 210, 210))
    fireEvent.pointerMove(view.viewport, finger(1, 60, 35))
    fireEvent.pointerMove(view.viewport, finger(1, 70, 40))
    fireEvent.pointerUp(view.viewport, finger(2, 210, 210))
    fireEvent.pointerUp(view.viewport, finger(1, 70, 40))
    flushSync()
    expect(view.editor.selection.selectedIds).toEqual(['a'])
    expect(view.node<RectNode>('b').transform).toMatchObject({ x: 100, y: 100 })
    expect(view.node<RectNode>('a')).toMatchObject({ width: 60, height: 30 })
    // after it, any finger presses again
    fireEvent.pointerDown(other, finger(3, 110, 110))
    fireEvent.pointerUp(view.viewport, finger(3, 110, 110))
    expect(view.editor.selection.selectedIds).toEqual(['b'])
  })

  it('artwork carrying a shape-handle attribute is artwork, not a handle', () => {
    const fake = {
      ...rect('fake', { x: 200, y: 200 }),
      attrs: { 'data-shape-handle': 'rect-size' },
    } as RectNode
    const view = app(rect('a', { x: 10, y: 10 }), fake)
    view.editor.selection.select(['a'])
    flushSync()
    const decoy = view.viewport.querySelector(
      '[data-node-id="fake"] [data-shape-handle], [data-node-id="fake"][data-shape-handle]',
    )
    expect(decoy).not.toBeNull()
    view.drag(
      [
        [210, 210],
        [230, 230],
      ],
      {},
      decoy!,
    )
    expect(view.node<RectNode>('a')).toMatchObject({ width: 40, height: 20 })
  })

  it('artwork carrying a transform-handle attribute is artwork, not a handle', () => {
    const fake = {
      ...rect('fake', { x: 200, y: 200 }),
      attrs: { 'data-transform-handle': 'e' },
    } as RectNode
    const view = app(rect('a', { x: 10, y: 10 }), fake)
    view.editor.selection.select(['a'])
    flushSync()
    const decoy = view.viewport.querySelector(
      '[data-node-id="fake"] [data-transform-handle], [data-node-id="fake"][data-transform-handle]',
    )
    expect(decoy).not.toBeNull()
    view.drag(
      [
        [210, 210],
        [260, 210],
      ],
      {},
      decoy!,
    )
    expect(view.node<RectNode>('a')).toMatchObject({ width: 40, height: 20 })
    expect(view.node<RectNode>('a').transform.scaleX).toBe(1)
  })

  it('artwork carrying a bone attribute is artwork, not a bone', () => {
    const fake = {
      ...rect('fake', { x: 200, y: 200 }),
      attrs: { 'data-bone-id': 'arm', 'data-bone-part': 'body' },
    } as RectNode
    const view = app(fake)
    view.editor.document.replaceProject(
      makeProject({ bones: [bone('arm', null, 10, 10, 0, 40)], nodes: [fake] }),
      true,
    )
    view.editor.view.showBones = true
    flushSync()
    const decoy = view.viewport.querySelector(
      '[data-node-id="fake"] [data-bone-id], [data-node-id="fake"][data-bone-id]',
    )
    expect(decoy).not.toBeNull()
    view.drag(
      [
        [210, 210],
        [260, 240],
      ],
      {},
      decoy!,
    )
    expect(view.project().bones!.arm).toMatchObject({ x: 10, y: 10, rotation: 0, length: 40 })
  })

  it('Ctrl+click on a rounding handle squares the corners', () => {
    const view = app({ ...rect('a', { x: 10, y: 10 }), rx: 6 } as RectNode)
    view.editor.selection.select(['a'])
    flushSync()
    view.click(...view.centre('rect-rx'), { ctrlKey: true }, view.handle('rect-rx')!)
    expect(view.node<RectNode>('a').rx).toBe(0)
  })

  it('the top-left handle is hidden while auto-key records', () => {
    const view = app(rect('a', { x: 10, y: 10 }))
    view.editor.selection.select(['a'])
    flushSync()
    expect(view.handle('rect-origin')).not.toBeNull()
    view.editor.timeline.setAutoKey(true)
    flushSync()
    expect(view.handle('rect-origin')).toBeNull()
    expect(view.handle('rect-size')).not.toBeNull()
  })

  it('a release past the drag threshold counts after a tiny move', () => {
    const view = app(oval())
    view.editor.selection.select(['o'])
    flushSync()
    const pointer = { pointerId: 1, button: 0 }
    fireEvent.pointerDown(view.handle('arc-start')!, { ...pointer, clientX: 350, clientY: 300 })
    fireEvent.pointerMove(view.viewport, { ...pointer, clientX: 350, clientY: 301 })
    fireEvent.pointerUp(view.viewport, { ...pointer, clientX: 350, clientY: 312 })
    flushSync()
    expect(view.node<EllipseNode>('o').arcType).toBeDefined()
  })

  it('an arc handle counts the release point, not the last move', () => {
    const view = app(oval())
    view.editor.selection.select(['o'])
    flushSync()
    const pointer = { pointerId: 1, button: 0 }
    fireEvent.pointerDown(view.handle('arc-start')!, { ...pointer, clientX: 350, clientY: 300 })
    for (const [x, y] of [
      [350, 305],
      [300, 320],
    ] as const)
      fireEvent.pointerMove(view.viewport, { ...pointer, clientX: x, clientY: y })
    // the last move is inside; the release, below the ellipse, is outside
    fireEvent.pointerUp(view.viewport, { ...pointer, clientX: 300, clientY: 340 })
    flushSync()
    expect(view.node<EllipseNode>('o')).toMatchObject({ startAngle: 90, arcType: 'arc' })
    // one undo step
    view.editor.document.undo()
    expect(view.node<EllipseNode>('o').arcType).toBeUndefined()
  })

  it('an arc handle dragged from a whole ellipse and dropped inside makes a slice', () => {
    const view = app(oval())
    view.editor.selection.select(['o'])
    flushSync()
    // the radius and both arc handles sit on the right; moving down picks the start
    expect(view.centre('arc-start')).toEqual([350, 300])
    view.drag(
      [
        [350, 300],
        [350, 305],
        [300, 320],
      ],
      {},
      view.handle('arc-start')!,
    )
    expect(view.node<EllipseNode>('o')).toMatchObject({
      rx: 50,
      ry: 30,
      startAngle: 90,
      endAngle: 0,
      arcType: 'slice',
    })
    // drawn as a path on the canvas
    expect(view.viewport.querySelector('[data-node-id="o"] path')).not.toBeNull()
  })
})

describe('the scale handles on one rectangle or ellipse', { timeout: 30_000 }, () => {
  /**
   * Drags the e scale handle of a 200 × 100 rectangle at 10, 10 from its spot (210, 60) to
   * 410, 60: an exposed handle, no shape handle sits there.
   */
  const scaleE = (mode?: 'animate') => {
    const view = mountApp(
      [createRect({ id: 'a', name: 'a', width: 200, height: 100, transform: { x: 10, y: 10 } })],
      mode,
    )
    view.editor.selection.select(['a'])
    flushSync()
    const handles = [...view.viewport.querySelectorAll('[data-transform-handle="e"]')]
    // the topmost element there: the scale handle, not a shape handle
    const shapeThere = [...view.viewport.querySelectorAll('.shape-handle')].some((element) => {
      const at = (name: string) => Number(element.getAttribute(name))
      const [x, y] =
        element.tagName === 'circle' ? [at('cx'), at('cy')] : [at('x') + 4.5, at('y') + 4.5]
      return Math.hypot(x - 210, y - 60) < 24
    })
    expect(shapeThere).toBe(false)
    view.drag(
      [
        [210, 60],
        [410, 60],
      ],
      {},
      handles.at(-1)!,
    )
    const node = () => view.project().nodes.a as RectNode
    const scaleKeys = () => view.project().tracks.filter((track) => track.property === 'scaleX')
    return { view, node, scaleKeys }
  }

  it('a scale handle resizes a single rectangle or ellipse without stretching it', () => {
    const { view, node, scaleKeys } = scaleE()
    expect(node().width).toBeCloseTo(400)
    expect(node().transform.scaleX).toBe(1)
    expect(node().transform.x).toBeCloseTo(10)
    expect(scaleKeys()).toEqual([])
    view.key({ key: 'z', ctrlKey: true })
    expect(node().width).toBe(200)
  })

  it('a skewed, keyed or recorded shape still scales', () => {
    // Animate mode records: the resize keys the scale and leaves the geometry, as before
    const { view, node, scaleKeys } = scaleE('animate')
    expect(node().width).toBe(200)
    expect(scaleKeys()).toHaveLength(1)
    view.key({ key: 'z', ctrlKey: true })
    expect(node().width).toBe(200)
    expect(scaleKeys()).toEqual([])
  })
})
