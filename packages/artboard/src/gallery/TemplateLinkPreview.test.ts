// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { TemplateLibrary } from '../components/config'
import type { Template, TemplateMeta } from '../types'

const template: Template = {
  id: 'poster-link',
  name: 'Linked poster',
  category: 'poster',
  tags: [],
  width: 100,
  height: 100,
  palette: ['#000', '#fff'],
  pages: [{ id: 'p', background: '#fff', elements: [] }],
}
const meta = template as TemplateMeta

beforeAll(() => {
  // jsdom has no ResizeObserver
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
})
afterEach(cleanup)

const { default: TemplateLinkPreview } = await import('./TemplateLinkPreview.svelte')

describe('TemplateLinkPreview', () => {
  it('the preview takes focus, keeps Enter usable and returns focus on close', async () => {
    const trigger = document.createElement('button')
    document.body.append(trigger)
    trigger.focus()
    const onOpen = vi.fn(async () => {})
    const { unmount } = render(TemplateLinkPreview, {
      meta,
      library: { index: [meta], loadCategory: async () => [meta], load: async () => template },
      onOpen,
      onClose: vi.fn(),
    })
    try {
      const dialog = screen.getByRole('dialog', { name: 'Linked poster' })
      expect(document.activeElement).toBe(dialog)
      await fireEvent.keyDown(dialog, { key: 'Enter' })
      expect(onOpen).toHaveBeenCalledWith(meta, 'und')
      unmount()
      expect(document.activeElement).toBe(trigger)
    } finally {
      trigger.remove()
    }
  })

  it('Use this template opens once on a double click, and again after the host is done', async () => {
    const library: TemplateLibrary = {
      index: [meta],
      loadCategory: async () => [meta],
      load: vi.fn(async () => template),
    }
    let release = () => {}
    const onOpen = vi.fn(() => new Promise<void>((r) => (release = r)))
    render(TemplateLinkPreview, { meta, library, onOpen, onClose: vi.fn() })
    expect(screen.getByRole('dialog', { name: 'Linked poster' })).toBeTruthy()
    const use = screen.getByRole('button', { name: 'Use this template' })
    // the template loads first
    await waitFor(() => expect(use.hasAttribute('disabled')).toBe(false))
    await fireEvent.click(use)
    await fireEvent.click(use)
    expect(onOpen).toHaveBeenCalledTimes(1)
    // a template of unknown language opens in its own text
    expect(onOpen).toHaveBeenCalledWith(meta, 'und')
    release()
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Use this template' }).hasAttribute('disabled'),
      ).toBe(false),
    )
    await fireEvent.click(screen.getByRole('button', { name: 'Use this template' }))
    expect(onOpen).toHaveBeenCalledTimes(2)
  })

  // docs/spec/template-semantics.md, Creation time: ordering only, never shown
  it('the template page never shows the creation time', async () => {
    const created = '2026-10-08T14:03:22Z'
    const dated = { ...template, created, author: 'Opus 4.8 xhigh' }
    const library: TemplateLibrary = {
      index: [dated],
      loadCategory: async () => [dated],
      load: vi.fn(async () => dated),
    }
    render(TemplateLinkPreview, { meta: dated, library, onOpen: vi.fn(), onClose: vi.fn() })
    const use = screen.getByRole('button', { name: 'Use this template' })
    await waitFor(() => expect(use.hasAttribute('disabled')).toBe(false))
    const html = document.body.innerHTML
    expect(html).not.toContain(created)
    expect(html).not.toMatch(/2026|14:03|Oct/)
  })

  it('a template that fails to load can still be opened, to say it could not open', async () => {
    const missing = { ...meta, id: 'poster-missing' }
    const library: TemplateLibrary = {
      index: [missing],
      loadCategory: async () => [missing],
      load: vi.fn(async () => {
        throw new Error('HTTP 404')
      }),
    }
    const onOpen = vi.fn(async () => {})
    const { container } = render(TemplateLinkPreview, {
      meta: missing,
      library,
      onOpen,
      onClose: vi.fn(),
    })
    const use = screen.getByRole('button', { name: 'Use this template' })
    await waitFor(() => expect(use.hasAttribute('disabled')).toBe(false))
    // nothing is loading any more
    expect(container.querySelector('.animate-spin')).toBeNull()
    await fireEvent.click(use)
    expect(onOpen).toHaveBeenCalledWith(missing, 'und')
  })

  // docs/spec/shell.md, Home › Templates › Preview language
  const kites: TemplateMeta = {
    ...meta,
    id: 'poster-kites',
    name: 'Kite Festival Poster',
    lang: 'fr',
    tr: ['en', 'zh', 'zh-TW'],
    i18n: { fr: { name: 'Affiche des cerfs-volants' }, zh: { name: '风筝节海报' } },
  }
  const translatedNames: Record<string, string> = {
    en: 'Kite Festival Poster',
    zh: '风筝节海报',
    'zh-TW': '風箏節海報',
  }
  const kitesLibrary = (): TemplateLibrary => ({
    index: [kites],
    loadCategory: async () => [kites],
    load: vi.fn(async (_id: string, lang?: string) => ({
      ...template,
      ...kites,
      ...(lang ? { lang, name: translatedNames[lang]! } : {}),
    })),
  })

  it('choosing a language draws the template and its name in that language', async () => {
    const library = kitesLibrary()
    render(TemplateLinkPreview, { meta: kites, library, onOpen: vi.fn(), onClose: vi.fn() })
    const list = screen.getByRole('combobox', { name: 'Language' }) as HTMLSelectElement
    // the interface language, which the template has
    expect(list.value).toBe('en')
    expect([...list.options].map((o) => [o.value, o.text])).toEqual([
      ['fr', 'French (original)'],
      ['en', 'English'],
      ['zh', 'Simplified Chinese'],
      ['zh-TW', 'Traditional Chinese'],
    ])
    await waitFor(() => expect(library.load).toHaveBeenCalledWith('poster-kites', 'en'))
    await fireEvent.change(list, { target: { value: 'zh-TW' } })
    await waitFor(() => expect(library.load).toHaveBeenCalledWith('poster-kites', 'zh-TW'))
    await waitFor(() => expect(screen.getByRole('dialog', { name: '風箏節海報' })).toBeTruthy())
    // the original: the template's own text, named from the catalogue
    await fireEvent.change(list, { target: { value: 'fr' } })
    await waitFor(() =>
      expect(screen.getByRole('dialog', { name: 'Affiche des cerfs-volants' })).toBeTruthy(),
    )
    expect(library.load).toHaveBeenLastCalledWith('poster-kites')
    // the interface stays in its language
    expect(screen.getByRole('button', { name: 'Use this template' })).toBeTruthy()
  })

  it('Use this template opens in the chosen language', async () => {
    const onOpen = vi.fn(async () => {})
    render(TemplateLinkPreview, {
      meta: kites,
      library: kitesLibrary(),
      onOpen,
      onClose: vi.fn(),
    })
    const list = screen.getByRole('combobox', { name: 'Language' })
    await fireEvent.change(list, { target: { value: 'zh' } })
    const use = screen.getByRole('button', { name: 'Use this template' })
    await waitFor(() => expect(use.hasAttribute('disabled')).toBe(false))
    await fireEvent.click(use)
    expect(onOpen).toHaveBeenCalledWith(kites, 'zh')
  })

  it('keys on the language list are its own, and Escape still closes', async () => {
    const onOpen = vi.fn(async () => {})
    const onClose = vi.fn()
    render(TemplateLinkPreview, { meta: kites, library: kitesLibrary(), onOpen, onClose })
    const list = screen.getByRole('combobox', { name: 'Language' })
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Use this template' }).hasAttribute('disabled'),
      ).toBe(false),
    )
    await fireEvent.keyDown(list, { key: 'Enter' })
    await fireEvent.keyDown(list, { key: 'ArrowRight' })
    expect(onOpen).not.toHaveBeenCalled()
    await fireEvent.keyDown(list, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledOnce()
  })
})
