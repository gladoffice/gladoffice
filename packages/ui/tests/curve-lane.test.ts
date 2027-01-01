// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import CurveLane from '../src/svelte/CurveLane.svelte'

// docs/spec/audio.md, Curves
const dispose: (() => void)[] = []
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  // 200 × 72 px: 60 px between the edges for 0 to 60
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(200)
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(72)
})
afterEach(() => {
  for (const cleanup of dispose.splice(0)) cleanup()
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function render(points: { at: number; value: number }[]) {
  const target = document.body.appendChild(document.createElement('div'))
  const onchange = vi.fn()
  const component = mount(CurveLane, {
    target,
    props: {
      points,
      min: 0,
      max: 60,
      step: 1,
      rest: 30,
      from: 100,
      scale: 0.5,
      label: 'Volume',
      text: (v: number) => `${v} dB`,
      place: (at: number) => `${at / 100} s`,
      move: 10,
      cursor: 150,
      last: 300,
      onchange,
    },
  })
  dispose.push(() => void unmount(component))
  flushSync()
  const svg = target.querySelector('svg')!
  const pointer = (type: string, x: number, y: number, on: Element = svg) => {
    on.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }))
    flushSync()
  }
  const key = (key: string, on: Element = svg) => {
    on.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    flushSync()
  }
  return { target, onchange, pointer, key, circles: () => [...target.querySelectorAll('circle')] }
}
const A = { at: 120, value: 60 }
const B = { at: 200, value: 0 }

it('a press adds a point where it lands, and a drag moves it before it is written', () => {
  const { onchange, pointer, target } = render([A, B])
  pointer('pointerdown', 20, 36)
  pointer('pointermove', 25, 26)
  expect(target.querySelector('output')!.textContent).toBe('40 dB')
  expect(onchange).not.toHaveBeenCalled()
  pointer('pointerup', 25, 26)
  expect(onchange.mock.calls).toEqual([[[A, { at: 150, value: 40 }, B]]])
})

it('a dragged point stays between its neighbours and in the range', () => {
  const { onchange, pointer, circles } = render([A, B])
  pointer('pointerdown', 10, 6, circles()[0])
  pointer('pointermove', 90, -50)
  pointer('pointerup', 90, -50)
  expect(onchange.mock.calls).toEqual([[[{ at: 199, value: 60 }, B]]])
})

it('a press on a point alone changes nothing; a double-click removes it', () => {
  const { onchange, pointer, circles } = render([A, B])
  pointer('pointerdown', 10, 6, circles()[0])
  pointer('pointerup', 10, 6)
  expect(onchange).not.toHaveBeenCalled()
  pointer('dblclick', 10, 6, circles()[0])
  expect(onchange.mock.calls).toEqual([[[B]]])
})

it('the keyboard adds, moves and removes points', () => {
  const { onchange, key, circles } = render([A, B])
  // the place too: Left and Right change only that
  expect(circles()[0]!.getAttribute('aria-valuetext')).toBe('1.2 s, 60 dB')
  key('Enter')
  expect(onchange).toHaveBeenLastCalledWith([A, { at: 150, value: 37.5 }, B])
  key('ArrowUp', circles()[1])
  expect(onchange).toHaveBeenLastCalledWith([A, { at: 200, value: 1 }])
  key('ArrowLeft', circles()[1])
  expect(onchange).toHaveBeenLastCalledWith([A, { at: 190, value: 0 }])
  key('Delete', circles()[1])
  expect(onchange).toHaveBeenLastCalledWith([A])
})

it('without points the line lies at the resting value', () => {
  const { target } = render([])
  expect(target.querySelector('polyline')!.getAttribute('points')).toBe('0,36 200,36')
})

it('an arrow key takes the last point no further than the last place', () => {
  const { onchange, key, circles } = render([A, { at: 295, value: 0 }])
  key('ArrowRight', circles()[1])
  expect(onchange).toHaveBeenLastCalledWith([A, { at: 300, value: 0 }])
})
