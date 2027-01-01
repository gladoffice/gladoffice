// SPDX-License-Identifier: Apache-2.0
// A long score's systems (docs/spec/music.md, Zoom and system spacing).
import { afterEach, expect, it, vi } from 'vitest'
import { ALL_KEPT, drawNear } from '../src/near-systems'

const observers: { report: (near: boolean) => void; stopped: boolean }[] = []
vi.stubGlobal(
  'IntersectionObserver',
  class {
    #own: (typeof observers)[number]
    constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
      this.#own = { report: (near) => callback([{ isIntersecting: near }]), stopped: false }
      observers.push(this.#own)
    }
    observe() {}
    disconnect() {
      this.#own.stopped = true
    }
  },
)
afterEach(() => void (observers.length = 0))

const setup = () => {
  const target = document.createElement('div')
  const draw = vi.fn(() => {
    target.replaceChildren(document.createElement('svg'))
    return ['bar']
  })
  return { target, draw }
}

it('a long score keeps the drawing of the systems near the view only', () => {
  const { target, draw } = setup()
  expect(drawNear(target, ALL_KEPT + 1, 'spec', draw)).toEqual(['bar'])
  observers[0]!.report(false)
  expect(target.childElementCount).toBe(0)
  observers[0]!.report(true)
  expect(target.childElementCount).toBe(1)
  observers[0]!.report(true)
  expect(draw).toHaveBeenCalledTimes(2)

  // drawn again after an edit: only the new drawing comes back
  drawNear(target, ALL_KEPT + 1, 'spec', draw)
  expect(observers.map((o) => o.stopped)).toEqual([true, false])
})

it('a shorter score keeps every system drawn', () => {
  const { target, draw } = setup()
  drawNear(target, ALL_KEPT, 'spec', draw)
  expect(observers).toHaveLength(0)
})
