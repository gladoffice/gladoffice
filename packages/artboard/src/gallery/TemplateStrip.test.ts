// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { TemplateLibrary } from '../components/config'
import type { TemplateMeta } from '../types'

beforeAll(() => {
  globalThis.IntersectionObserver = class {
    observe() {}
    disconnect() {}
  } as never
  // a resize observer reports the box it observes once, as browsers do
  globalThis.ResizeObserver = class {
    constructor(private callback: () => void) {}
    observe() {
      this.callback()
    }
    unobserve() {}
    disconnect() {}
  } as never
})
afterEach(cleanup)

const { default: TemplateStrip } = await import('./TemplateStrip.svelte')

const meta = (id: string, category: string): TemplateMeta => ({
  id,
  name: id,
  category,
  tags: [],
  width: 1080,
  height: 1080,
  palette: ['#ffffff'],
})
const items = [meta('a', 'poster'), meta('b', 'flyer'), meta('c', 'resume')]
const library: TemplateLibrary = {
  index: items,
  loadCategory: async (category) => items.filter((m) => m.category === category),
  load: vi.fn(),
  categoryLabel: (id) => ({ poster: 'Poster', flyer: 'Flyer', resume: 'Resume' })[id] ?? id,
}

describe('TemplateStrip', () => {
  it('See all opens the gallery with a decorative SVG arrow', async () => {
    const onSeeAll = vi.fn()
    render(TemplateStrip, {
      title: 'Templates',
      items,
      library,
      onPreview: vi.fn(),
      total: 9131,
      onSeeAll,
    })
    const button = screen.getByRole('button', { name: 'See all 9131', exact: true })
    expect(button.textContent).not.toContain('→')
    expect(button.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    await fireEvent.click(button)
    expect(onSeeAll).toHaveBeenCalledOnce()
  })

  it('shows one row of equal-height cards', () => {
    const { container } = render(TemplateStrip, {
      title: 'Templates',
      items,
      library,
      onPreview: vi.fn(),
    })
    const row = container.querySelector('[data-strip-row]')!
    expect(row).not.toBeNull()
    const frames = [...row.querySelectorAll<HTMLElement>('[data-card-frame]')]
    expect(frames).toHaveLength(3)
    expect(new Set(frames.map((frame) => frame.style.height)).size).toBe(1)
  })

  it('category chips open that category', async () => {
    const onCategory = vi.fn()
    render(TemplateStrip, {
      title: 'Templates',
      items,
      library,
      onPreview: vi.fn(),
      chips: ['flyer', 'resume'],
      onCategory,
    })
    await fireEvent.click(screen.getByRole('button', { name: 'Resume' }))
    expect(onCategory).toHaveBeenCalledWith('resume')
  })

  it('the scroll arrows follow the cards, not only the row’s size', async () => {
    // the row is 300 px wide; each card takes 200 px
    const row = (el: Element) => el.hasAttribute('data-strip-row')
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return row(this) ? 300 : 0
    })
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return row(this) ? this.children.length * 200 : 0
    })
    const props = { title: 'Templates', items: items.slice(0, 1), library, onPreview: vi.fn() }
    const { rerender } = render(TemplateStrip, props)
    flushSync()
    expect(screen.queryByRole('button', { name: 'Scroll forward' })).toBeNull()
    // more cards arrive in a row of the same size
    await rerender({ ...props, items })
    flushSync()
    expect(screen.queryByRole('button', { name: 'Scroll forward' })).not.toBeNull()
    vi.restoreAllMocks()
  })
})
