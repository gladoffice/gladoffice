// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The shared canvas scrollbars (docs/spec/editors.md, Canvas scrollbars).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, it } from 'vitest'
import CanvasScrollbars from '../src/svelte/CanvasScrollbars.svelte'

let host: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (host) await unmount(host)
  host = undefined
  document.body.replaceChildren()
})

type Box = { x: number; y: number; width: number; height: number }

/** a 1000 × 600 canvas showing the page at `content`; pans move it, as an editor would */
function setup(content: Box) {
  const pans: [number, number][] = []
  const state = $state({ content })
  const canvas = document.createElement('div')
  const reached: string[] = []
  for (const type of ['pointerdown', 'pointerup', 'click', 'dblclick', 'contextmenu'])
    canvas.addEventListener(type, () => reached.push(type))
  document.body.append(canvas)
  host = mount(CanvasScrollbars, {
    target: canvas,
    props: {
      view: { width: 1000, height: 600 },
      get content() {
        return state.content
      },
      margin: 0,
      onPan: (dx: number, dy: number) => {
        pans.push([dx, dy])
        const c = state.content
        state.content = { ...c, x: c.x + dx, y: c.y + dy }
      },
    },
  })
  flushSync()
  const bar = (axis: 'x' | 'y') =>
    document.querySelector<HTMLElement>(`[data-canvas-scrollbar="${axis}"]`)
  // jsdom lays nothing out: each bar's box is where the component placed it
  for (const axis of ['x', 'y'] as const) {
    const el = bar(axis)
    if (!el) continue
    el.getBoundingClientRect = () =>
      axis === 'x'
        ? ({ left: 0, top: 590, width: 1000, height: 10 } as DOMRect)
        : ({ left: 990, top: 0, width: 10, height: 600 } as DOMRect)
  }
  return { pans, bar, reached, state }
}

const pointer = (type: string, target: Element, at: { clientX?: number; clientY?: number }) =>
  target.dispatchEvent(
    new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 1, ...at }),
  )

it('canvas scrollbars: a bar shows only on an axis that overflows', () => {
  const { bar, state } = setup({ x: 100, y: 100, width: 400, height: 300 })
  expect(bar('x')).toBeNull()
  expect(bar('y')).toBeNull()
  state.content = { x: -500, y: 100, width: 2000, height: 300 }
  flushSync()
  expect(bar('x')).not.toBeNull()
  expect(bar('y')).toBeNull()
  // alone, the horizontal bar runs the whole width
  expect(bar('x')!.style.insetInlineEnd).toBe('0px')
  state.content = { x: -500, y: -100, width: 2000, height: 1200 }
  flushSync()
  expect(bar('y')).not.toBeNull()
  // both: the horizontal one stops short of the vertical one
  expect(bar('x')!.style.insetInlineEnd).toBe('10px')
  expect(document.querySelector('[data-canvas-scrollbars]')!.getAttribute('aria-hidden')).toBe(
    'true',
  )
})

it('canvas scrollbars: dragging a thumb pans the canvas', () => {
  // area 0..2000 wide (the view at its start), alone so its track is the full 1000: thumb 500 at 0
  const { pans, bar } = setup({ x: 0, y: 100, width: 2000, height: 300 })
  const track = bar('x')!
  const thumbEl = track.querySelector<HTMLElement>('[data-canvas-scroll-thumb]')!
  expect(thumbEl.style.width).toBe('500px')
  expect(thumbEl.style.left).toBe('0px')
  pointer('pointerdown', thumbEl, { clientX: 100, clientY: 595 })
  pointer('pointermove', track, { clientX: 200, clientY: 595 })
  pointer('pointermove', track, { clientX: 300, clientY: 595 })
  pointer('pointerup', track, { clientX: 300, clientY: 595 })
  flushSync()
  // 200 px of a 500 px free track move the view 200 / 500 × 1000 = 400 px, the page the other way
  const total = pans.reduce((sum, [dx]) => sum + dx, 0)
  expect(total).toBeCloseTo(-400)
  expect(pans.every(([, dy]) => dy === 0)).toBe(true)
  expect(thumbEl.style.left).toBe('200px')
  // the thumb stops at the area's end however far the pointer goes
  pointer('pointerdown', thumbEl, { clientX: 300, clientY: 595 })
  pointer('pointermove', track, { clientX: 3000, clientY: 595 })
  pointer('pointerup', track, { clientX: 3000, clientY: 595 })
  flushSync()
  expect(pans.reduce((sum, [dx]) => sum + dx, 0)).toBeCloseTo(-1000)
})

it('canvas scrollbars: a click on the track pages', () => {
  const { pans, bar } = setup({ x: 100, y: 0, width: 400, height: 3000 })
  const track = bar('y')!
  // alone, its track is the full 600: thumb 120 at the top; a press below it pages down
  pointer('pointerdown', track, { clientX: 995, clientY: 400 })
  pointer('pointerup', track, { clientX: 995, clientY: 400 })
  expect(pans).toEqual([[0, -540]])
})

it('canvas scrollbars: a press on a bar never reaches the canvas', () => {
  const { bar, reached } = setup({ x: -500, y: 100, width: 2000, height: 300 })
  const track = bar('x')!
  pointer('pointerdown', track, { clientX: 900, clientY: 595 })
  pointer('pointerup', track, { clientX: 900, clientY: 595 })
  track.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  track.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  track.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  expect(reached).toEqual([])
})
