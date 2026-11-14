// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A timeline drag (docs/spec/video.md, 3).
import { expect, it } from 'vitest'
import { drag } from './drag'
import { timeline } from './state.svelte'

const down = (target: HTMLElement) => {
  const e = new MouseEvent('pointerdown', { button: 0, bubbles: true, cancelable: true })
  Object.defineProperty(e, 'pointerId', { value: 1 })
  Object.defineProperty(e, 'currentTarget', { value: target })
  return e as PointerEvent
}

it('a pressed clip or caption takes the keyboard focus, from its block or its edge', () => {
  const block = document.createElement('div')
  block.tabIndex = 0
  const edge = document.createElement('div')
  block.append(edge)
  document.body.append(block)
  drag(down(block), { move: () => {} })
  expect(document.activeElement).toBe(block)
  block.blur()
  drag(down(edge), { move: () => {} })
  expect(document.activeElement).toBe(block)
  block.remove()
})

it('a drag shows the time it sets beside the pointer until it is released', () => {
  const raf = globalThis.requestAnimationFrame
  globalThis.requestAnimationFrame = (f: FrameRequestCallback) => (f(0), 1)
  try {
    const bar = document.createElement('div')
    document.body.append(bar)
    drag(down(bar), { edits: false, move: (dx) => 1000 + dx * 10 })
    const ev = (type: string, clientX: number) => {
      const e = new MouseEvent(type, { clientX, clientY: 40, bubbles: true })
      Object.defineProperty(e, 'pointerId', { value: 1 })
      return e
    }
    bar.dispatchEvent(ev('pointermove', 20))
    expect(timeline.dragTime).toEqual({ ms: 1200, x: 20, y: 40 })
    bar.dispatchEvent(ev('pointerup', 20))
    expect(timeline.dragTime).toBeNull()
    // a move that returns nothing shows no time
    drag(down(bar), { edits: false, move: () => {} })
    bar.dispatchEvent(ev('pointermove', 30))
    expect(timeline.dragTime).toBeNull()
    bar.dispatchEvent(ev('pointerup', 30))
    bar.remove()
  } finally {
    globalThis.requestAnimationFrame = raf
  }
})
