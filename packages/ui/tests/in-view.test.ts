// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest'
import { besideFocus, focusedItem, nearView, visibleWindow } from '../src/in-view'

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

it('nearView reports a node that came and went while the page was busy as gone', () => {
  fakeObserver()
  const changes: boolean[] = []
  nearView((near) => changes.push(near))(document.createElement('div'))
  made[0].callback([...entry(true), ...entry(false)], {} as never)
  expect(changes).toEqual([false])
})

it('only the rows in view are drawn', () => {
  // 1000 rows of 28 px, a 280 px view scrolled to row 100, 5 rows around
  expect(visibleWindow(2800, 280, 28, 1000, 5)).toEqual({ start: 95, end: 115 })
  expect(visibleWindow(0, 280, 28, 1000, 5)).toEqual({ start: 0, end: 15 })
  expect(visibleWindow(27_720, 280, 28, 1000, 5)).toEqual({ start: 985, end: 1000 })
  expect(visibleWindow(0, 0, 28, 0, 5)).toEqual({ start: 0, end: 0 })
})

it('the item with the focus and those beside it stay, until the focus is elsewhere', () => {
  document.body.innerHTML = `<button id="out"></button><div id="list"><button id="head"></button>
    <p data-list-item="0"><button id="a"></button></p><p data-list-item="1"><button id="b"></button></p></div>`
  const focus = (id: string) => document.getElementById(id)!.focus()
  const list = document.getElementById('list')!
  let item: string | null = null
  const stop = focusedItem((now) => (item = now))(list) as () => void
  focus('a')
  expect(item).toBe('0')
  focus('b')
  expect(item).toBe('1')
  // another window in front: the document keeps its focus
  document.getElementById('b')!.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
  expect(item).toBe('1')
  focus('head')
  expect(item).toBeNull()
  focus('b')
  focus('out')
  expect(item).toBeNull()
  stop()
  focus('a')
  expect(item).toBeNull()

  expect([besideFocus(0, 5), besideFocus(2, 5), besideFocus(4, 5)]).toEqual([
    [0, 1],
    [1, 2, 3],
    [3, 4],
  ])
  expect(besideFocus(-1, 5)).toEqual([])
})

it('nearView measures the margin from a scrolling root when given one', () => {
  fakeObserver()
  const panel = document.createElement('div')
  nearView(() => {}, { root: panel, rootMargin: '300px 0px' })(document.createElement('div'))
  expect(made[0].options?.root === panel).toBe(true)
  expect(made[0].options?.rootMargin).toBe('300px 0px')
})
