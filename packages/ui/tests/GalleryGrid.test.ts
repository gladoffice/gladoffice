// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The gallery frame's card grid (docs/spec/gallery-frame.md, The frame).
import { createRawSnippet, flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import GalleryGrid from '../src/svelte/GalleryGrid.svelte'

let host: ReturnType<typeof mount> | undefined
let observers: { callback: IntersectionObserverCallback; options?: IntersectionObserverInit }[]
beforeEach(() => {
  observers = []
  globalThis.IntersectionObserver = class {
    constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
      observers.push({ callback, options })
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
})
afterEach(async () => {
  if (host) await unmount(host)
  host = undefined
  document.body.replaceChildren()
})

const cards = createRawSnippet(() => ({ render: () => '<p class="card">one</p>' }))

it('the grid asks for the next page as its end nears the viewport', () => {
  const more = vi.fn()
  host = mount(GalleryGrid, {
    target: document.body,
    props: { children: cards, hasMore: true, more },
  })
  flushSync()
  const grid = document.querySelector('[data-gallery-grid]')!
  expect(grid.querySelector('.card')).not.toBeNull()
  const sentinel = grid.nextElementSibling!
  expect(sentinel.getAttribute('aria-hidden')).toBe('true')
  expect(observers).toHaveLength(1)
  expect(observers[0]!.options?.rootMargin).toBe('800px')
  observers[0]!.callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as never)
  expect(more).toHaveBeenCalledOnce()
})

it('the grid has no sentinel when there is nothing more', () => {
  host = mount(GalleryGrid, {
    target: document.body,
    props: { children: cards, hasMore: false, more: vi.fn() },
  })
  flushSync()
  expect(document.querySelector('[data-gallery-grid]')!.nextElementSibling).toBeNull()
  expect(observers).toHaveLength(0)
})

it('a dense grid takes columns of at least its minimum card width', () => {
  host = mount(GalleryGrid, { target: document.body, props: { children: cards, minCard: 160 } })
  flushSync()
  const grid = document.querySelector<HTMLElement>('[data-gallery-grid]')!
  expect(grid.classList.contains('dense')).toBe(true)
  expect(grid.style.getPropertyValue('--gallery-min-card')).toBe('160px')
})
