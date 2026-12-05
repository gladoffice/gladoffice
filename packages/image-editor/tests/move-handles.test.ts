// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Move tool's transform handles and hover outline (docs/spec/image-editor.md, Tools › Move:
// Transform handles, Hover outline).
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { mover } from '../src/editor/canvas'
import { dragHandle, handleAt, hovered } from '../src/editor/move-handles'
import type { Quad } from '../src/transform'
import { at, found, mountEditor, press, solid, stubBrowser } from './harness'

beforeEach(() => {
  stubBrowser()
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 0))
})
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const RED = [255, 0, 0, 255]
const BLUE = [0, 0, 255, 255]
const CLEAR = [0, 0, 0, 0]
/** the steps after the picture was made */
const labels = (doc: PictureDoc) =>
  doc.history.steps.slice(2, doc.history.position).map((s) => s.label)

/** a white 40 × 30 picture, a blue block at 36–40 × 22–28, and a red block at 4–34 × 2–28 above it (active) */
function picture() {
  const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
  const blue = solid(40, 30, CLEAR)
  for (let y = 22; y < 28; y++) for (let x = 36; x < 40; x++) blue.data.set(BLUE, (y * 40 + x) * 4)
  doc.addLayer(blue, 'blue')
  const red = solid(40, 30, CLEAR)
  for (let y = 2; y < 28; y++) for (let x = 4; x < 34; x++) red.data.set(RED, (y * 40 + x) * 4)
  doc.addLayer(red, 'red')
  return doc
}
/** the 40 × 30 picture sits at (180, 135) at 100 % */
const pt = (x: number, y: number) => ({ clientX: 180 + x, clientY: 135 + y })
async function drag(
  canvas: HTMLElement,
  from: [number, number],
  to: [number, number],
  init: Record<string, unknown> = {},
) {
  await fireEvent.pointerDown(canvas, {
    ...pt(...from),
    button: 0,
    buttons: 1,
    pointerId: 1,
    ...init,
  })
  await fireEvent.pointerMove(canvas, { ...pt(...to), buttons: 1, pointerId: 1, ...init })
  await fireEvent.pointerUp(canvas, { ...pt(...to), button: 0, pointerId: 1, ...init })
}
async function moveTool() {
  await press('v')
  await waitFor(() => expect(mover.code).toBeDefined(), { timeout: 10_000 })
}

const SQUARE: Quad = [
  [0, 0],
  [10, 0],
  [10, 10],
  [0, 10],
]
const keys = { shiftKey: false, altKey: false, ctrlKey: false, metaKey: false }
const near = (q: Quad, expected: number[][]) =>
  q.forEach(([x, y], i) => {
    expect(x).toBeCloseTo(expected[i]![0]!)
    expect(y).toBeCloseTo(expected[i]![1]!)
  })

describe('Move: transform handles', () => {
  it("a drag of a handle of the layer's bounds starts the free transform, applied in one undo step", async () => {
    const doc = picture()
    const { edit, $ } = mountEditor({ doc })
    await moveTool()
    // the bottom-right corner (34, 28) to (19, 15): half the size, about the top-left corner
    await drag($('[data-pe-canvas]')!, [34, 28], [19, 15])
    expect(await found($, '[data-pe-transform-apply]', 3000)).not.toBeNull()
    expect(labels(doc)).toEqual([])
    await fireEvent.click($('[data-pe-transform-apply]')!)
    await waitFor(() => expect(labels(doc)).toEqual(['freeTransform']))
    expect(at(doc.layer.pixels, 10, 10)).toEqual(RED)
    expect(at(doc.layer.pixels, 25, 20)[3]).toBe(0)
    await edit(() => doc.undo())
    expect(at(doc.layer.pixels, 25, 20)).toEqual(RED)
  })

  it('a click on a handle without a drag leaves nothing pending', async () => {
    const doc = picture()
    const { $ } = mountEditor({ doc })
    await moveTool()
    await drag($('[data-pe-canvas]')!, [34, 28], [34, 28])
    expect($('[data-pe-transform-apply]')).toBeNull()
    expect(labels(doc)).toEqual([])
  })

  it('a side scales one way, Shift keeps the proportions, Alt scales about the centre', () => {
    const grab = (corner: number, edge: number, from: [number, number]) => ({
      corner,
      edge,
      rotate: false,
      from,
      quad: SQUARE,
    })
    // the right side out by 10: twice as wide
    near(dragHandle(grab(-1, 1, [10, 5]), 20, 5, keys), [
      [0, 0],
      [20, 0],
      [20, 10],
      [0, 10],
    ])
    // a corner without Shift: each way on its own
    near(dragHandle(grab(2, -1, [10, 10]), 20, 15, keys), [
      [0, 0],
      [20, 0],
      [20, 15],
      [0, 15],
    ])
    // with Shift: evenly
    const even = dragHandle(grab(2, -1, [10, 10]), 20, 15, { ...keys, shiftKey: true })
    expect(even[2][0] - even[0][0]).toBeCloseTo(even[2][1] - even[0][1])
    // with Alt: about the centre (5, 5)
    near(dragHandle(grab(2, -1, [10, 10]), 15, 15, { ...keys, altKey: true }), [
      [-5, -5],
      [15, -5],
      [15, 15],
      [-5, 15],
    ])
    // Ctrl/⌘ drags the corner alone (distort)
    near(dragHandle(grab(2, -1, [10, 10]), 14, 12, { ...keys, ctrlKey: true }), [
      [0, 0],
      [10, 0],
      [14, 12],
      [0, 10],
    ])
  })

  it('just outside a corner a drag turns the frame about its centre, Shift in 15° steps', () => {
    // 12 px handles reach (no coarse pointer); a little beyond a corner, outside the frame, turns
    expect(handleAt(SQUARE, 4, 10.5, 10.5)).toMatchObject({ corner: 2, rotate: false })
    expect(handleAt(SQUARE, 4, 14, 14)).toMatchObject({ corner: 2, rotate: true })
    expect(handleAt(SQUARE, 4, 20, 20)).toBeNull()
    expect(handleAt(SQUARE, 4, 5, 5)).toBeNull()
    // from right of the centre to below it: a quarter turn clockwise
    const turn = {
      corner: 1,
      edge: -1,
      rotate: true,
      from: [15, 5] as [number, number],
      quad: SQUARE,
    }
    near(dragHandle(turn, 5, 15, keys), [
      [10, 0],
      [10, 10],
      [0, 10],
      [0, 0],
    ])
    near(
      dragHandle(turn, 5 + 10 * Math.cos(1.5), 5 + 10 * Math.sin(1.5), { ...keys, shiftKey: true }),
      [
        [10, 0],
        [10, 10],
        [0, 10],
        [0, 0],
      ],
    )
  })

  it('a press inside the bounds away from the handles still moves the layer', async () => {
    const doc = picture()
    const { $ } = mountEditor({ doc })
    await moveTool()
    await drag($('[data-pe-canvas]')!, [20, 15], [21, 15])
    expect(labels(doc)).toEqual(['move'])
    expect($('[data-pe-transform-apply]')).toBeNull()
  })
})

describe('Move: hover outline', () => {
  it('hovering outlines the layer a click would pick; none over empty canvas, while pressed or on touch', async () => {
    const doc = picture()
    const { $ } = mountEditor({ doc })
    await moveTool()
    const canvas = $('[data-pe-canvas]')!
    const hover = (x: number, y: number, init: Record<string, unknown> = {}) =>
      fireEvent.pointerMove(canvas, {
        ...pt(x, y),
        buttons: 0,
        pointerId: 1,
        pointerType: 'mouse',
        ...init,
      })
    // the blue square under the pointer (not the active layer)
    await hover(37, 25)
    expect(hovered()?.name).toBe('blue')
    // the active red block
    await hover(10, 10)
    expect(hovered()?.name).toBe('red')
    // the white background is a layer too; outside the picture nothing
    await hover(-5, -5)
    expect(hovered()).toBeNull()
    // never on touch, never while pressed
    await hover(37, 25, { pointerType: 'touch' })
    expect(hovered()).toBeNull()
    await hover(37, 25, { buttons: 1 })
    expect(hovered()).toBeNull()
  })
})
