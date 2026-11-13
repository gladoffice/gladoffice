// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A timeline drag (docs/spec/video.md, 3).
import { expect, it } from 'vitest'
import { drag } from './drag'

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
