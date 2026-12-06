// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { TemplateLibrary } from '../components/config'
import type { StylePickerService } from '../stylepicker/types'
import type { Template, TemplateMeta, UseNames } from '../types'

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

/**
 * a style picker whose small names file is `load`; its browse data, the whole picker
 * dataset, is never what names a preview's styles
 */
const pickerNaming = (load: (lang: string) => Promise<Record<string, string>>) =>
  ({
    styleNames: load,
    browse: () => {
      throw new Error('a preview never loads the browse data')
    },
  }) as unknown as StylePickerService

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

  it('the size, author and tags link to the gallery filtered by them', async () => {
    const card: Template = {
      ...template,
      width: 525,
      height: 300,
      author: 'GPT 6 Astra xhigh',
      tags: ['business-card', 'true crime'],
    }
    const onOpen = vi.fn()
    render(TemplateLinkPreview, {
      meta: card,
      library: { index: [card], loadCategory: async () => [card], load: async () => card },
      onOpen,
      onClose: vi.fn(),
    })
    const href = (name: string) => screen.getByRole('link', { name }).getAttribute('href')
    expect(href('525 × 300 px')).toBe('#/templates?size=525x300')
    expect(href('GPT 6 Astra xhigh')).toBe('#/templates?model=GPT+6+Astra+xhigh')
    expect(href('business-card')).toBe('#/templates?tag=business-card')
    expect(href('true crime')).toBe('#/templates?tag=true+crime')
    for (const name of ['525 × 300 px', 'GPT 6 Astra xhigh', 'true crime'])
      expect(screen.getByRole('link', { name }).className).toMatch(
        /\b(fact-link|author-link|tag)\b/,
      )
    // Enter on a link follows it: it is not Use this template
    const tag = screen.getByRole('link', { name: 'true crime' })
    tag.focus()
    await fireEvent.keyDown(tag, { key: 'Enter' })
    expect(onOpen).not.toHaveBeenCalled()
  })

  it("the preview names the template's styles as gallery links, with the author in the facts' second column", async () => {
    const styled: Template = { ...template, author: 'Opus 5.5 xhigh', styles: ['woodcut'] }
    render(TemplateLinkPreview, {
      meta: styled,
      library: {
        index: [styled],
        loadCategory: async () => [styled],
        load: async () => styled,
      },
      stylePicker: pickerNaming(async () => ({ woodcut: 'Woodcut' })),
      onOpen: vi.fn(),
      onClose: vi.fn(),
    })
    const style = await screen.findByRole('link', { name: 'Woodcut' })
    expect(style.getAttribute('href')).toBe('#/templates?style=woodcut')
    expect(style.className).toMatch(/\bfact-link\b/)
    // the facts' own grid: Made with right after Language (one row), then Style
    // (owner, 2026-11-02), aligned at the start like every other fact
    const dl = document.querySelector('dl')!
    const author = screen.getByRole('link', { name: 'Opus 5.5 xhigh' })
    const made = author.closest('[data-made-with]')!
    expect(made.parentElement).toBe(dl)
    expect(made.className).not.toMatch(/text-end|ms-auto/)
    const styles = style.closest('[data-styles]')!
    expect(styles.parentElement).toBe(dl)
    expect(styles.previousElementSibling).toBe(made)
  })

  it('the Style row keeps its place and shows names, never ids, while the style names load', async () => {
    const styled: Template = {
      ...template,
      author: 'Opus 5.5 xhigh',
      styles: ['woodcut', 'ukiyo-e'],
    }
    let resolve: (names: Record<string, string>) => void = () => {}
    const namesFor = vi.fn(
      (_lang: string) => new Promise<Record<string, string>>((r) => (resolve = r)),
    )
    render(TemplateLinkPreview, {
      meta: styled,
      // the template never loads: the facts do not wait for it
      library: {
        index: [styled],
        loadCategory: async () => [styled],
        load: () => new Promise<Template>(() => {}),
      },
      stylePicker: pickerNaming(namesFor),
      onOpen: vi.fn(),
      onClose: vi.fn(),
    })
    expect(namesFor).toHaveBeenCalledWith('en')
    // before the names: the row and its label are there, with no id and no link
    const styles = document.querySelector('[data-styles]')!
    expect(styles).not.toBeNull()
    expect(styles.textContent).toContain('Style')
    expect(styles.textContent).not.toMatch(/woodcut|ukiyo-e/)
    expect(styles.querySelectorAll('a')).toHaveLength(0)
    expect(screen.getByRole('link', { name: 'Opus 5.5 xhigh' })).toBeTruthy()
    resolve({ woodcut: 'Woodcut', 'ukiyo-e': 'Ukiyo-e print' })
    const woodcut = await screen.findByRole('link', { name: 'Woodcut' })
    expect(woodcut.getAttribute('href')).toBe('#/templates?style=woodcut')
    expect(screen.getByRole('link', { name: 'Ukiyo-e print' }).getAttribute('href')).toBe(
      '#/templates?style=ukiyo-e',
    )
  })

  it('a style without a name, or names that fail to load, never show an id', async () => {
    const styled: Template = { ...template, styles: ['woodcut', 'no-such-style'] }
    render(TemplateLinkPreview, {
      meta: styled,
      library: {
        index: [styled],
        loadCategory: async () => [styled],
        load: async () => styled,
      },
      stylePicker: pickerNaming(async () => ({ woodcut: 'Woodcut' })),
      onOpen: vi.fn(),
      onClose: vi.fn(),
    })
    await screen.findByRole('link', { name: 'Woodcut' })
    expect(document.body.textContent).not.toContain('no-such-style')
    cleanup()
    render(TemplateLinkPreview, {
      meta: styled,
      library: {
        index: [styled],
        loadCategory: async () => [styled],
        load: async () => styled,
      },
      stylePicker: pickerNaming(async () => {
        throw new Error('HTTP 503')
      }),
      onOpen: vi.fn(),
      onClose: vi.fn(),
    })
    await waitFor(() => expect(document.querySelector('[data-styles]')).toBeNull())
    expect(document.body.textContent).not.toMatch(/woodcut|no-such-style/)
  })

  it('a preview from a Home card, whose card has no styles, takes them from the template', async () => {
    // an id of its own: loaded templates are cached by id
    const full: Template = { ...template, id: 'poster-home-card', styles: ['woodcut'] }
    const card = { ...full, styles: undefined } as TemplateMeta
    render(TemplateLinkPreview, {
      meta: card,
      library: {
        index: [card],
        loadCategory: async () => [card],
        load: async () => full,
      },
      stylePicker: pickerNaming(async () => ({ woodcut: 'Woodcut' })),
      onOpen: vi.fn(),
      onClose: vi.fn(),
    })
    expect((await screen.findByRole('link', { name: 'Woodcut' })).getAttribute('href')).toBe(
      '#/templates?style=woodcut',
    )
  })

  it('a template without a style shows no style, and Made with stays among the facts', () => {
    const plain: Template = { ...template, author: 'Opus 5.5 xhigh' }
    render(TemplateLinkPreview, {
      meta: plain,
      library: { index: [plain], loadCategory: async () => [plain], load: async () => plain },
      onOpen: vi.fn(),
      onClose: vi.fn(),
    })
    expect(document.querySelector('[data-styles]')).toBeNull()
    const made = screen.getByRole('link', { name: 'Opus 5.5 xhigh' }).closest('[data-made-with]')!
    expect(made.parentElement).toBe(document.querySelector('dl'))
  })

  // docs/spec/shell.md, Home › Templates › Preview facts
  const useNames: UseNames = {
    groups: { business: 'Business' },
    uses: {
      'ai-product': ['AI product', 'business'],
      'product-launch': ['Product launch', 'business'],
      'pitch-deck': ['Pitch deck', 'business'],
      'annual-report': ['Annual report', 'business'],
      'team-intro': ['Team introduction', 'business'],
    },
  }
  const withUses = (uses: string[] | undefined, loadUseNames?: TemplateLibrary['loadUseNames']) => {
    const used: Template = { ...template, id: `poster-uses-${uses?.join('-')}`, uses }
    render(TemplateLinkPreview, {
      meta: used,
      library: {
        index: [used],
        loadCategory: async () => [used],
        load: async () => used,
        loadUseNames,
      },
      onOpen: vi.fn(),
      onClose: vi.fn(),
    })
  }

  it("the preview lists the template's uses as gallery links, at most four, in its order", async () => {
    const load = vi.fn(async () => useNames)
    withUses(
      ['product-launch', 'no-such-use', 'ai-product', 'team-intro', 'pitch-deck', 'annual-report'],
      load,
    )
    expect(load).toHaveBeenCalledWith('en')
    await screen.findByRole('link', { name: 'Product launch' })
    const row = document.querySelector('[data-uses]')!
    expect(row.querySelector('dt')!.textContent).toBe('Use')
    expect(row.className).not.toMatch(/\bcol-span-2\b/)
    const links = [...row.querySelectorAll('a')]
    // the unnamed id is left out; four at most, in the template's order
    expect(links.map((a) => a.textContent)).toEqual([
      'Product launch',
      'AI product',
      'Team introduction',
      'Pitch deck',
    ])
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '#/templates?use=product-launch',
      '#/templates?use=ai-product',
      '#/templates?use=team-intro',
      '#/templates?use=pitch-deck',
    ])
    for (const a of links) expect(a.className).toMatch(/\bfact-link\b/)
    expect(row.textContent).not.toContain('no-such-use')
  })

  it('the Uses row keeps its place and shows names, never ids, while the use names load', async () => {
    let resolve: (names: UseNames) => void = () => {}
    withUses(['ai-product'], () => new Promise<UseNames>((r) => (resolve = r)))
    const row = document.querySelector('[data-uses]')!
    expect(row).not.toBeNull()
    expect(row.textContent).toContain('Use')
    expect(row.textContent).not.toContain('ai-product')
    expect(row.querySelectorAll('a')).toHaveLength(0)
    resolve(useNames)
    expect((await screen.findByRole('link', { name: 'AI product' })).getAttribute('href')).toBe(
      '#/templates?use=ai-product',
    )
  })

  it('a template without uses, or use names that fail to load, shows no Uses row', async () => {
    withUses(undefined, async () => useNames)
    expect(document.querySelector('[data-uses]')).toBeNull()
    cleanup()
    withUses(['ai-product'], async () => {
      throw new Error('HTTP 503')
    })
    await waitFor(() => expect(document.querySelector('[data-uses]')).toBeNull())
    expect(document.body.textContent).not.toContain('ai-product')
    cleanup()
    // a library that cannot name uses shows none
    withUses(['ai-product'])
    expect(document.querySelector('[data-uses]')).toBeNull()
  })

  it('the preview has no Photos to add fact', () => {
    withUses(undefined)
    const text = document.body.textContent ?? ''
    expect(text).not.toContain('Photos to add')
    expect(text).not.toContain('ready to edit')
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
    expect(container.querySelector('[data-preview-loading]')).toBeNull()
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

describe('TemplateLinkPreview of an entry another editor opens', () => {
  it('loads no template, shows no page count and can be used at once (svg-editor.md, Samples)', async () => {
    const sample = {
      ...meta,
      id: 'svg-ball',
      name: 'Bouncing ball',
      category: 'svg',
      thumb: 'https://x/svg/thumbs/svg-ball.webp',
      artwork: 'https://x/svg/svg-ball.svg',
    } as TemplateMeta
    const load = vi.fn(async () => template)
    const onOpen = vi.fn(async () => {})
    render(TemplateLinkPreview, {
      meta: sample,
      library: { index: [sample], loadCategory: async () => [sample], load },
      onOpen,
      onClose: vi.fn(),
    })
    const dialog = screen.getByRole('dialog', { name: 'Bouncing ball' })
    expect(dialog.textContent).not.toMatch(/Pages/)
    const use = screen.getByRole('button', { name: 'Use this template' })
    expect((use as HTMLButtonElement).disabled).toBe(false)
    await fireEvent.click(use)
    expect(onOpen).toHaveBeenCalledWith(sample, 'und')
    expect(load).not.toHaveBeenCalled()
  })

  it('a translation that did not load is never taken for that language, and Retry loads it', async () => {
    const translated: Template = { ...template, id: 'poster-tr', lang: 'en', tr: ['fr'] }
    const french = { ...translated, name: 'Affiche', lang: 'fr' }
    // the loader leaves a template in its own language when the translation fails
    const load = vi
      .fn<(id: string, lang?: string) => Promise<Template>>()
      .mockResolvedValueOnce(translated)
      .mockResolvedValue(french)
    const onTemplate = vi.fn()
    render(TemplateLinkPreview, {
      meta: translated as TemplateMeta,
      library: { index: [translated], loadCategory: async () => [translated], load },
      onOpen: vi.fn(),
      onClose: vi.fn(),
      onTemplate,
      initialLang: 'fr',
      actions: undefined,
    })
    const retry = await screen.findByRole('button', { name: 'Retry' })
    expect(screen.getByRole('alert').textContent).toContain('Could not load template')
    expect(onTemplate).not.toHaveBeenCalledWith(expect.objectContaining({ lang: 'en' }), 'fr')
    await fireEvent.click(retry)
    await waitFor(() =>
      expect(onTemplate).toHaveBeenLastCalledWith(expect.objectContaining({ lang: 'fr' }), 'fr'),
    )
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('a language switch that fails shows Retry, even over the page drawn before', async () => {
    // jsdom lays nothing out: the stage has a size, so the page is drawn
    const sized = (name: 'clientWidth' | 'clientHeight') =>
      Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => 400 })
    sized('clientWidth')
    sized('clientHeight')
    try {
      const own: Template = { ...template, id: 'poster-switch', lang: 'en', tr: ['fr'] }
      const load = vi.fn(async (_id: string, lang?: string) => {
        if (lang === 'fr') throw new Error('offline')
        return own
      })
      const onTemplate = vi.fn()
      const { container } = render(TemplateLinkPreview, {
        meta: own as TemplateMeta,
        library: { index: [own], loadCategory: async () => [own], load },
        onOpen: vi.fn(),
        onClose: vi.fn(),
        onTemplate,
      })
      await waitFor(() => expect(container.querySelector('.page-frame')).not.toBeNull())
      const select = container.querySelector('select')!
      select.value = 'fr'
      select.dispatchEvent(new Event('change', { bubbles: true }))
      await screen.findByRole('button', { name: 'Retry' })
      expect(container.querySelector('.page-frame')).toBeNull()
      expect(onTemplate).toHaveBeenLastCalledWith(null, 'fr')
    } finally {
      delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth
      delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight
    }
  })
})
