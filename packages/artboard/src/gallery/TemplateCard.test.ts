// SPDX-License-Identifier: Apache-2.0
// From artboard (MIT, same author as GladOffice); see NOTICE.
// Modified by GladOffice.
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { TemplateLibrary } from '../components/config'
import type { Template, TemplateMeta } from '../types'

const template: Template = {
  id: 'poster-t',
  name: 'T',
  category: 'poster',
  tags: ['a'],
  width: 100,
  height: 100,
  palette: ['#000', '#fff'],
  pages: [{ id: 'p', background: '#fff', elements: [] }],
}
const meta = template as TemplateMeta

beforeAll(() => {
  // jsdom has no IntersectionObserver / ResizeObserver
  globalThis.IntersectionObserver = class {
    observe() {}
    disconnect() {}
  } as never
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
})
afterEach(cleanup)

const { default: TemplateCard } = await import('./TemplateCard.svelte')
const { setLang } = await import('../i18n')

function renderCard(overrides: Partial<TemplateMeta> = {}, badges?: string[]) {
  const cardMeta = { ...meta, ...overrides }
  const library: TemplateLibrary = {
    index: [cardMeta],
    loadCategory: async () => [cardMeta],
    categoryLabel: () => 'Poster',
    load: vi.fn(async () => template),
  }
  const onPreview = vi.fn()
  const result = render(TemplateCard, { meta: cardMeta, library, onPreview, badges })
  return { onPreview, library, ...result }
}

describe('TemplateCard', () => {
  it('shows category, pages and author in a tight caption below a clean preview', async () => {
    const { onPreview } = renderCard({ author: 'Opus 4.8 xhigh', pageCount: 7 })
    const card = screen.getByRole('link', { name: 'T' })
    const caption = card.querySelector('[data-card-caption]')!
    expect([...caption.children].map((line) => line.textContent?.trim())).toEqual([
      'T',
      'Poster · 7 pages · Opus 4.8 xhigh',
    ])
    expect(card.querySelector('[data-card-frame]')!.textContent?.trim()).toBe('')
    expect(card.querySelectorAll('p')).toHaveLength(0)
    expect(card.getAttribute('title')).toBe('T — Poster')
    expect(screen.getByTitle('Made with Opus 4.8 xhigh').closest('[data-card-caption]')).toBe(
      caption,
    )
    await fireEvent.click(caption)
    expect(onPreview).toHaveBeenCalledWith(expect.objectContaining({ pageCount: 7 }))
  })

  // docs/spec/template-semantics.md, Creation time: ordering only, never shown
  it('the card never shows the creation time', async () => {
    const created = '2026-10-08T14:03:22Z'
    const dated = { ...meta, created, author: 'Opus 4.8 xhigh', pageCount: 3 } as TemplateMeta
    const library: TemplateLibrary = {
      index: [dated],
      loadCategory: async () => [dated],
      categoryLabel: () => 'Poster',
      load: vi.fn(async () => ({ ...template, created })),
    }
    const { container } = render(TemplateCard, { meta: dated, library, onPreview: vi.fn() })
    await waitFor(() => expect(container.querySelector('[data-card-caption]')).toBeTruthy())
    const html = container.innerHTML
    expect(html).not.toContain(created)
    expect(html).not.toMatch(/2026|14:03|Oct/)
  })

  it('caption facets follow the host selection and omit single-page information', async () => {
    const { rerender } = renderCard({ author: 'Opus 4.8 xhigh', pageCount: 1 })
    const line = () => screen.getByTestId('template-card').querySelector('[data-card-meta]')!
    expect(line().textContent?.trim()).toBe('Poster · Opus 4.8 xhigh')
    await rerender({
      meta: { ...meta, author: 'Opus 4.8 xhigh', scroll: true, pageCount: 7 },
      badges: ['pages'],
    })
    expect(line().textContent?.trim()).toBe('Poster · Long page')
    expect(screen.queryByTitle('Made with Opus 4.8 xhigh')).toBeNull()
    await rerender({ badges: [] })
    expect(line().textContent?.trim()).toBe('Poster')
  })

  it('at a fixed height takes its width from the template, within limits', () => {
    const library: TemplateLibrary = {
      index: [],
      loadCategory: async () => [],
      load: vi.fn(async () => template),
    }
    const box = (width: number, height: number) => {
      const { container, unmount } = render(TemplateCard, {
        meta: { ...meta, id: `${width}x${height}`, width, height },
        library,
        onPreview: vi.fn(),
        height: 160,
      })
      const frame = container.querySelector<HTMLElement>('[data-card-frame]')!
      const style = [frame.style.height, frame.dataset.ratio]
      unmount()
      return style
    }
    expect(box(1920, 1080)).toEqual(['160px', `${1920 / 1080}`])
    // a very tall page shows its top, a very wide one stays short
    expect(box(1080, 6000)).toEqual(['160px', '0.6'])
    expect(box(1500, 300)).toEqual(['160px', '2.2'])
  })

  // docs/spec/shell.md, Home › Templates › Card shapes
  it('mobile app cards are 9:16 on Home and in the gallery', () => {
    const library: TemplateLibrary = { index: [], loadCategory: async () => [], load: vi.fn() }
    const phone = { ...meta, id: 'app', category: 'mobile-app', width: 390, height: 844 }
    const strip = render(TemplateCard, { meta: phone, library, onPreview: vi.fn(), height: 160 })
    const stripFrame = strip.container.querySelector<HTMLElement>('[data-card-frame]')!
    expect([stripFrame.style.height, stripFrame.dataset.ratio]).toEqual(['160px', `${9 / 16}`])
    strip.unmount()
    const grid = render(TemplateCard, { meta: phone, library, onPreview: vi.fn() })
    const gridFrame = grid.container.querySelector<HTMLElement>('[data-card-frame]')!
    expect(gridFrame.style.aspectRatio).toBe('9 / 16')
    expect(gridFrame.dataset.ratio).toBe(`${9 / 16}`)
    // at most 340px tall: the card narrows and keeps its shape
    const card = grid.container.querySelector<HTMLElement>('[data-testid="template-card"]')!
    expect(card.style.maxWidth).toBe(`${(340 * 9) / 16}px`)
  })

  it('website cards stay 16:10 and scroll through the page on hover', async () => {
    const site: Template = {
      ...template,
      id: 'site',
      category: 'website',
      width: 1440,
      height: 900,
      pages: [{ id: 'p', background: '#fff', elements: [], height: 2700 }],
    }
    const library: TemplateLibrary = {
      index: [],
      loadCategory: async () => [],
      load: vi.fn(async () => site),
    }
    const tall = { ...(site as TemplateMeta), id: 'site-tall', height: 4000 }
    for (const props of [{ height: 160 }, {}]) {
      const { container, unmount } = render(TemplateCard, {
        meta: tall,
        library,
        onPreview: vi.fn(),
        ...props,
      })
      const frame = container.querySelector<HTMLElement>('[data-card-frame]')!
      expect(frame.dataset.ratio).toBe('1.6')
      if (!props.height) expect(frame.style.aspectRatio).toBe('16 / 10')
      unmount()
    }
    const far = globalThis.IntersectionObserver
    globalThis.IntersectionObserver = class {
      constructor(private report: (entries: { isIntersecting: boolean }[]) => void) {}
      observe() {
        this.report([{ isIntersecting: true }])
      }
      disconnect() {}
    } as never
    try {
      const { container } = render(TemplateCard, {
        meta: site as TemplateMeta,
        library,
        onPreview: vi.fn(),
        height: 160,
      })
      const frame = container.querySelector<HTMLElement>('[data-card-frame]')!
      // the whole first page, less the first screen the card shows, at 600px a second
      await waitFor(() => expect(frame.style.getPropertyValue('--card-scroll')).toBe('-66.667%'))
      expect(frame.style.getPropertyValue('--card-scroll-time')).toBe('3s')
      // the full-height render waits for the first hover
      expect(frame.hasAttribute('data-card-full')).toBe(false)
      await fireEvent.pointerEnter(screen.getByTestId('template-card'), { pointerType: 'mouse' })
      expect(frame.hasAttribute('data-card-full')).toBe(true)
    } finally {
      globalThis.IntersectionObserver = far
    }
  })

  it('other cards neither scroll nor change shape', async () => {
    const { container } = render(TemplateCard, {
      meta: { ...meta, width: 1080, height: 1350 },
      library: { index: [], loadCategory: async () => [], load: vi.fn(async () => template) },
      onPreview: vi.fn(),
    })
    const frame = container.querySelector<HTMLElement>('[data-card-frame]')!
    expect(frame.style.aspectRatio).toBe('1080 / 1350')
    expect(frame.style.getPropertyValue('--card-scroll')).toBe('')
    await fireEvent.pointerEnter(screen.getByTestId('template-card'), { pointerType: 'mouse' })
    expect(frame.hasAttribute('data-card-full')).toBe(false)
  })

  it('a card asks the host to preview the template when clicked', async () => {
    const { onPreview, library } = renderCard()
    const card = screen.getByRole('link', { name: 'T' })
    expect(card.getAttribute('aria-haspopup')).toBe('dialog')
    await fireEvent.click(card)
    expect(onPreview).toHaveBeenCalledWith(meta)
    // The preview loads the template itself; the card has no separate edit button.
    expect(library.load).not.toHaveBeenCalled()
    expect(screen.queryByText('Click to edit')).toBeNull()
    expect(card.querySelector('button')).toBeNull()
  })

  it("a card is a link to the template's address", () => {
    renderCard({ id: 'poster a/b' })
    const card = screen.getByTestId('template-card')
    expect(card.tagName).toBe('A')
    expect(card.getAttribute('href')).toBe('#/templates/poster%20a%2Fb')
    expect(card.hasAttribute('role')).toBe(false)
    expect(card.hasAttribute('tabindex')).toBe(false)
  })

  it('a plain click previews; a modified click is left to the browser', () => {
    const { onPreview } = renderCard()
    const card = screen.getByTestId('template-card')
    for (const init of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { button: 1 }]) {
      const click = new MouseEvent('click', { bubbles: true, cancelable: true, ...init })
      card.dispatchEvent(click)
      expect(click.defaultPrevented).toBe(false)
    }
    // Ctrl+Enter is the browser's too
    const ctrlEnter = new KeyboardEvent('keydown', {
      key: 'Enter',
      ctrlKey: true,
      cancelable: true,
    })
    card.dispatchEvent(ctrlEnter)
    expect(ctrlEnter.defaultPrevented).toBe(false)
    expect(onPreview).not.toHaveBeenCalled()
    const plain = new MouseEvent('click', { bubbles: true, cancelable: true })
    card.dispatchEvent(plain)
    expect(plain.defaultPrevented).toBe(true)
    expect(onPreview).toHaveBeenCalledTimes(1)
  })

  it('previews from the keyboard', async () => {
    const { onPreview } = renderCard()
    const parentKeydown = vi.fn()
    window.addEventListener('keydown', parentKeydown)
    try {
      const card = screen.getByTestId('template-card')
      await fireEvent.keyDown(card, { key: 'Enter' })
      await fireEvent.keyDown(card, { key: ' ' })
      expect(onPreview).toHaveBeenCalledTimes(2)
      expect(parentKeydown).not.toHaveBeenCalled()
    } finally {
      window.removeEventListener('keydown', parentKeydown)
    }
  })

  it('translated thumbnails: loads the template in the UI language, and again after a switch', async () => {
    const translated = { ...meta, id: 'poster-tr', tr: ['fr', 'zh'] }
    const load = vi.fn(async (id: string, lang?: string) => ({ ...template, id, lang }))
    const library: TemplateLibrary = {
      index: [translated],
      loadCategory: async () => [translated],
      load,
    }
    await setLang('fr')
    // the card is near the screen: it draws page 1
    const far = globalThis.IntersectionObserver
    globalThis.IntersectionObserver = class {
      constructor(private report: (entries: { isIntersecting: boolean }[]) => void) {}
      observe() {
        this.report([{ isIntersecting: true }])
      }
      disconnect() {}
    } as never
    try {
      render(TemplateCard, { meta: translated, library, onPreview: vi.fn() })
      await waitFor(() => expect(load).toHaveBeenCalledWith('poster-tr', 'fr'))
      await setLang('zh')
      await waitFor(() => expect(load).toHaveBeenCalledWith('poster-tr', 'zh'))
      // a language without a translation shows the template in its own language
      await setLang('de')
      await waitFor(() => expect(load).toHaveBeenLastCalledWith('poster-tr'))
    } finally {
      globalThis.IntersectionObserver = far
      await setLang('en')
    }
  })

  it('wraps itself in the stylesheet root class', () => {
    renderCard()
    expect(screen.getByTestId('template-card').closest('.gladoffice-artboard')).not.toBeNull()
  })
})
