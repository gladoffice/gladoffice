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

vi.mock('./TemplatePreview.svelte', async () => await import('./test/PreviewStub.svelte'))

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
  let release = () => {}
  const onOpen = vi.fn(() => new Promise<void>((r) => (release = r)))
  render(TemplateCard, { meta, library, onOpen })
  return { onOpen, library, release: () => release() }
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
        onOpen: vi.fn(),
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

  it('asks the host to open the template when the card is clicked', async () => {
    const { onOpen } = renderCard()
    await fireEvent.click(screen.getByTestId('template-card'))
    expect(onOpen).toHaveBeenCalledWith(meta)
  })

  it('opens from the keyboard', async () => {
    const { onOpen } = renderCard()
    await fireEvent.keyDown(screen.getByTestId('template-card'), { key: 'Enter' })
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('previews without opening', async () => {
    const { onOpen, library } = renderCard()
    await fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    expect(screen.getByText('PREVIEW-DIALOG')).toBeTruthy()
    expect(onOpen).not.toHaveBeenCalled()
    await waitFor(() => expect(library.load).toHaveBeenCalledWith('poster-t'))
  })

  it('opens once on a double click, and again after the host is done', async () => {
    const { onOpen, release } = renderCard()
    const card = screen.getByTestId('template-card')
    await fireEvent.click(card)
    await fireEvent.click(card)
    expect(onOpen).toHaveBeenCalledTimes(1)
    release()
    await waitFor(() => expect(screen.getByText('Click to edit')).toBeTruthy())
    await fireEvent.click(card)
    expect(onOpen).toHaveBeenCalledTimes(2)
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
    try {
      render(TemplateCard, { meta: translated, library, onOpen: vi.fn() })
      await fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }))
      await waitFor(() => expect(load).toHaveBeenCalledWith('poster-tr', 'fr'))
      await setLang('zh')
      await waitFor(() => expect(load).toHaveBeenCalledWith('poster-tr', 'zh'))
      // a language without a translation shows the template in its own language
      await setLang('de')
      await waitFor(() => expect(load).toHaveBeenLastCalledWith('poster-tr'))
    } finally {
      await setLang('en')
    }
  })

  it('wraps itself in the stylesheet root class', () => {
    renderCard()
    expect(screen.getByTestId('template-card').closest('.gladoffice-artboard')).not.toBeNull()
  })
})
