// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest'
import { nearView } from '../src/in-view'

const made: { callback: IntersectionObserverCallback; options?: IntersectionObserverInit }[] = []
afterEach(() => {
  made.length = 0
  vi.unstubAllGlobals()
})
function fakeObserver() {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        made.push({ callback, options })
      }
      observe() {}
      disconnect() {}
    },
  )
}
const entry = (isIntersecting: boolean) => [{ isIntersecting } as IntersectionObserverEntry]

it('nearView reports entering and leaving', () => {
  fakeObserver()
  const changes: boolean[] = []
  nearView((near) => changes.push(near), { rootMargin: '400px' })(document.createElement('div'))
  made[0].callback(entry(true), {} as never)
  made[0].callback(entry(false), {} as never)
  expect(changes).toEqual([true, false])
  expect(made[0].options?.rootMargin).toBe('400px')
})

it('nearView measures the margin from a scrolling root when given one', () => {
  fakeObserver()
  const panel = document.createElement('div')
  nearView(() => {}, { root: panel, rootMargin: '300px 0px' })(document.createElement('div'))
  expect(made[0].options?.root === panel).toBe(true)
  expect(made[0].options?.rootMargin).toBe('300px 0px')
})
