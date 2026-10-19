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

function renderCard() {
  const library: TemplateLibrary = {
    index: [meta],
    loadCategory: async () => [meta],
    load: vi.fn(async () => template),
  }
  const onPreview = vi.fn()
  render(TemplateCard, { meta, library, onPreview })
  return { onPreview, library }
}

describe('TemplateCard', () => {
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

  it('a card asks the host to preview the template when clicked', async () => {
    const { onPreview, library } = renderCard()
    const card = screen.getByRole('button', { name: 'T' })
    expect(card.getAttribute('aria-haspopup')).toBe('dialog')
    await fireEvent.click(card)
    expect(onPreview).toHaveBeenCalledWith(meta)
    // the preview loads the template itself; the card has no caption or button of its own
    expect(library.load).not.toHaveBeenCalled()
    expect(screen.queryByText('Click to edit')).toBeNull()
    expect(card.querySelector('button')).toBeNull()
  })

  it('previews from the keyboard', async () => {
    const { onPreview } = renderCard()
    const card = screen.getByTestId('template-card')
    await fireEvent.keyDown(card, { key: 'Enter' })
    await fireEvent.keyDown(card, { key: ' ' })
    expect(onPreview).toHaveBeenCalledTimes(2)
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
