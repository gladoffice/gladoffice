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
const { setLang } = await import('../i18n')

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
      styles: 1106,
      onSeeAll,
    })
    const button = screen.getByRole('link', { name: 'See all 9,131 templates (1,106 styles)' })
    expect(button.textContent).not.toContain('→')
    expect(button.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    // it pokes out on hover (the shell's icon-motion.css; shell.md, Icon hover motion)
    expect(button.querySelector('svg')?.getAttribute('data-icon-motion')).toBe('arrow-right')
    await fireEvent.click(button)
    expect(onSeeAll).toHaveBeenCalledOnce()
  })

  it("See all names the template and style counts in the language's number and plural forms", async () => {
    const seeAll = (total: number, styles: number) => {
      const { unmount } = render(TemplateStrip, {
        title: 'Templates',
        items,
        library,
        onPreview: vi.fn(),
        total,
        styles,
        onSeeAll: vi.fn(),
      })
      const text = document.querySelector('[data-see-all]')!.textContent!.trim()
      unmount()
      return text
    }
    expect(seeAll(1, 1)).toBe('See all 1 template (1 style)')
    expect(seeAll(10102, 1106)).toBe('See all 10,102 templates (1,106 styles)')
    expect(seeAll(9131, undefined as never)).toBe('See all')
    await setLang('ru')
    try {
      const russian = seeAll(10102, 1106)
      expect(russian).toContain(new Intl.NumberFormat('ru').format(10102))
      expect(russian).toContain(new Intl.NumberFormat('ru').format(1106))
      expect(russian).not.toContain('See all')
      // 22 and 25 take Russian's "few" and "many" forms
      const words = (n: number) => seeAll(n, n).replace(/\d(?:[\d\s]*\d)?/g, '')
      expect(words(22)).not.toBe(words(25))
      expect(words(22)).toBe(words(10102))
    } finally {
      await setLang('en')
    }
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
    await fireEvent.click(screen.getByRole('link', { name: 'Resume' }))
    expect(onCategory).toHaveBeenCalledWith('resume')
  })

  // docs/spec/shell.md, Home strip: Home's Video chip
  it('a chip of a category group is named like the group', () => {
    render(TemplateStrip, {
      title: 'Templates',
      items,
      library: {
        ...library,
        categoryGroups: [
          { id: 'videos', categories: ['video', 'mobile-video'], name: () => 'Video' },
          { id: 'flyer', categories: ['flyer'] },
        ],
      },
      onPreview: vi.fn(),
      chips: ['flyer', 'videos'],
      onCategory: vi.fn(),
    })
    expect(screen.getByRole('link', { name: 'Video' }).getAttribute('href')).toBe(
      '#/templates?category=videos',
    )
    expect(screen.getByRole('link', { name: 'Flyer' })).toBeTruthy()
  })

  it("See all and the category chips are links to the gallery's addresses", () => {
    const onSeeAll = vi.fn()
    const onCategory = vi.fn()
    render(TemplateStrip, {
      title: 'Templates',
      items,
      library,
      onPreview: vi.fn(),
      onSeeAll,
      chips: ['flyer', 'resume'],
      onCategory,
    })
    const seeAll = screen.getByRole('link', { name: 'See all' })
    expect(seeAll.getAttribute('href')).toBe('#/templates')
    const chips = ['Flyer', 'Resume'].map((name) => screen.getByRole('link', { name }))
    expect(chips.map((chip) => chip.getAttribute('href'))).toEqual([
      '#/templates?category=flyer',
      '#/templates?category=resume',
    ])
    expect(screen.getAllByTestId('template-card').map((card) => card.getAttribute('href'))).toEqual(
      items.map((meta) => `#/templates/${meta.id}`),
    )
    // a modified click is the browser's (a new tab); a plain one stays in the page
    for (const link of [seeAll, chips[1]!]) {
      const ctrl = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })
      link.dispatchEvent(ctrl)
      expect(ctrl.defaultPrevented).toBe(false)
      const plain = new MouseEvent('click', { bubbles: true, cancelable: true })
      link.dispatchEvent(plain)
      expect(plain.defaultPrevented).toBe(true)
    }
    expect(onSeeAll).toHaveBeenCalledOnce()
    expect(onCategory).toHaveBeenCalledExactlyOnceWith('resume')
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
    const frames: FrameRequestCallback[] = []
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((frame) => frames.push(frame))
    const nextFrame = () => {
      for (const frame of frames.splice(0)) frame(0)
      flushSync()
    }
    const props = { title: 'Templates', items: items.slice(0, 1), library, onPreview: vi.fn() }
    const { rerender } = render(TemplateStrip, props)
    flushSync()
    nextFrame()
    expect(screen.queryByRole('button', { name: 'Scroll forward' })).toBeNull()
    // more cards arrive in a row of the same size
    await rerender({ ...props, items })
    flushSync()
    // no layout read in the observer's callback (docs/spec/shell.md, Heading first)
    expect(screen.queryByRole('button', { name: 'Scroll forward' })).toBeNull()
    nextFrame()
    const forward = screen.getByRole('button', { name: 'Scroll forward' })
    expect(forward.querySelector('svg')?.getAttribute('data-icon-motion')).toBe('arrow-right')
    vi.restoreAllMocks()
  })
})
