// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { restedPreviews } from '../src/web-svelte/rested-previews.svelte'

const observers: { node: Element; callback: IntersectionObserverCallback }[] = []
class FakeObserver {
  constructor(private callback: IntersectionObserverCallback) {}
  observe(node: Element) {
    observers.push({ node, callback: this.callback })
  }
  unobserve() {}
  disconnect() {
    for (const o of observers.filter((o) => o.callback === this.callback))
      observers.splice(observers.indexOf(o), 1)
  }
}
function report(node: Element, isIntersecting: boolean) {
  for (const o of observers.filter((o) => o.node === node))
    o.callback([{ isIntersecting, target: node } as IntersectionObserverEntry], {} as never)
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  vi.stubGlobal('IntersectionObserver', FakeObserver)
})
afterEach(() => {
  observers.length = 0
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function rows(...keys: string[]) {
  const previews = restedPreviews()
  const list = document.createElement('div')
  const closeList = previews.list(list)
  const nodes = new Map<string, Element>()
  const detach = new Map<string, () => void>()
  for (const key of keys) {
    const node = list.appendChild(document.createElement('button'))
    nodes.set(key, node)
    const stop = previews.row(key)(node)
    if (stop) detach.set(key, stop)
  }
  return { previews, nodes, detach, closeList: () => closeList?.() }
}

it('shows the rows on screen only once the list has rested 150 ms', () => {
  const { previews, nodes } = rows('a', 'b', 'c')
  report(nodes.get('a')!, true)
  vi.advanceTimersByTime(100)
  report(nodes.get('b')!, true)
  vi.advanceTimersByTime(100)
  // still moving: the timer restarted when b arrived
  expect(previews.shows('a')).toBe(false)
  vi.advanceTimersByTime(50)
  expect(previews.shows('a')).toBe(true)
  expect(previews.shows('b')).toBe(true)
  expect(previews.shows('c')).toBe(false)
})

it('drops a row that left the screen at the next rest', () => {
  const { previews, nodes } = rows('a', 'b')
  report(nodes.get('a')!, true)
  vi.advanceTimersByTime(150)
  report(nodes.get('a')!, false)
  report(nodes.get('b')!, true)
  expect(previews.shows('a')).toBe(true)
  vi.advanceTimersByTime(150)
  expect(previews.shows('a')).toBe(false)
  expect(previews.shows('b')).toBe(true)
})

it('forgets removed rows and everything when the list closes', () => {
  const { previews, nodes, detach, closeList } = rows('a', 'b')
  report(nodes.get('a')!, true)
  report(nodes.get('b')!, true)
  vi.advanceTimersByTime(150)
  detach.get('a')!()
  report(nodes.get('b')!, true)
  vi.advanceTimersByTime(150)
  expect(previews.shows('a')).toBe(false)
  expect(previews.shows('b')).toBe(true)
  report(nodes.get('b')!, true)
  closeList()
  vi.advanceTimersByTime(150)
  expect(previews.shows('b')).toBe(false)
})

it('shows every row after a rest where IntersectionObserver is missing', () => {
  vi.unstubAllGlobals()
  vi.stubGlobal('IntersectionObserver', undefined)
  const { previews } = rows('a', 'b')
  expect(previews.shows('a')).toBe(false)
  vi.advanceTimersByTime(150)
  expect(previews.shows('a')).toBe(true)
  expect(previews.shows('b')).toBe(true)
})
