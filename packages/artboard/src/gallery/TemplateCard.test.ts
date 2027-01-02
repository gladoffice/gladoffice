// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// Modified by GladOffice.
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte'
import { tick } from 'svelte'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { TemplateLibrary } from '../components/config'
import type { Template, TemplateMeta } from '../types'
import { createText } from '../utils/factory'

/** while `held` is set, each wait for a painted frame ends when the test says so */
const paints = vi.hoisted(() => ({ held: undefined as (() => void)[] | undefined }))
vi.mock('@gladoffice/platform/yield-to-main', async (original) => {
  const real = await original<typeof import('@gladoffice/platform/yield-to-main')>()
  return {
    ...real,
    nextPaint: () =>
      paints.held ? new Promise<void>((done) => paints.held!.push(done)) : real.nextPaint(),
  }
})

const { loadTextFonts } = vi.hoisted(() => ({
  loadTextFonts: vi.fn(async (_pages: unknown[]) => undefined),
}))
vi.mock('../keep/measure', () => ({ loadTextFonts }))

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
    const card = screen.getByRole('link', { name: 'T, Poster, 7 pages, Opus 4.8 xhigh' })
    const caption = card.querySelector('[data-card-caption]')!
    expect([...caption.children].map((line) => line.textContent?.trim())).toEqual([
      'T',
      'Poster · 7 pages · Opus 4.8 xhigh',
    ])
    expect(card.querySelector('[data-card-frame]')!.textContent?.trim()).toBe('')
    expect(card.querySelectorAll('p')).toHaveLength(0)
    expect(card.getAttribute('title')).toBe('T — Poster')
    const meta = card.querySelector('[data-card-meta]')!
    expect(meta.getAttribute('title')).toBe(meta.textContent)
    expect(screen.getByTitle('Made with Opus 4.8 xhigh').closest('[data-card-caption]')).toBe(
      caption,
    )
    await fireEvent.click(caption)
    expect(onPreview).toHaveBeenCalledWith(expect.objectContaining({ pageCount: 7 }))
  })

  // docs/spec/accessibility.md, Names, roles and states › Label in name (WCAG 2.5.3)
  it("a card's accessible name contains its visible text in order, the title first", () => {
    renderCard({ author: 'Opus 4.8 xhigh', pageCount: 7 })
    let name = ''
    const card = screen.getByRole('link', { name: (computed) => ((name = computed), true) })
    const words = (text: string) =>
      text
        .toLocaleLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim()
    const lines = [...card.querySelector('[data-card-caption]')!.children]
    const shown = words(lines.map((line) => line.textContent).join(' '))
    expect(shown).toBe('t poster 7 pages opus 4 8 xhigh')
    expect(words(name)).toBe(shown)
    expect(name).toBe('T, Poster, 7 pages, Opus 4.8 xhigh')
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

  // docs/spec/quality.md, Startup scheduling. Before the tests with fake timers, as the next one
  it('the font files of what a card shows are asked for before its turn to draw', async () => {
    const far = globalThis.IntersectionObserver
    globalThis.IntersectionObserver = class {
      constructor(private report: (entries: { isIntersecting: boolean }[]) => void) {}
      observe() {
        queueMicrotask(() => this.report([{ isIntersecting: true }]))
      }
      disconnect() {}
    } as never
    const frames: (() => void)[] = (paints.held = [])
    const top = createText({ text: 'Top', fontFamily: 'Lora', y: 10 })
    const below = createText({ text: 'Below', fontFamily: 'Oswald', y: 5000 })
    const page = { id: 'faces', background: '#fff', elements: [top, below] }
    const site: Template = { ...template, id: 'faces', pages: [page] }
    const words = [createText({ text: '你好', fontFamily: 'Noto Sans SC', y: 10 })]
    const chinese = { ...site, id: 'zh', pages: [{ ...page, id: 'zh', elements: words }] }
    const library: TemplateLibrary = {
      index: [],
      loadCategory: async () => [],
      load: vi.fn(async (id: string) => (id === 'zh' ? chinese : site)),
    }
    try {
      render(TemplateCard, {
        meta: chinese as TemplateMeta,
        library,
        onPreview: vi.fn(),
        height: 100,
      })
      const { container } = render(TemplateCard, {
        meta: site as TemplateMeta,
        library,
        onPreview: vi.fn(),
        height: 100,
      })
      await waitFor(
        () => expect(loadTextFonts).toHaveBeenCalledWith([{ ...page, elements: [top] }]),
        {
          timeout: 10_000,
        },
      )
      expect(container.querySelector('.live')).toBeNull()
      await waitFor(() => expect(frames).not.toHaveLength(0), { timeout: 10_000 })
      await waitFor(() => {
        for (const painted of frames.splice(0)) painted()
        expect(container.querySelector('.live')).not.toBeNull()
      })
      // a Chinese font's files are too many to come together
      const asked = loadTextFonts.mock.calls.flatMap(([pages]) => pages as { id: string }[])
      expect(asked.map(({ id }) => id)).not.toContain('zh')
    } finally {
      paints.held = undefined
      globalThis.IntersectionObserver = far
    }
  })

  // docs/spec/quality.md, Startup scheduling. Before the tests with fake timers: a frame asked
  // for under those never comes, and the cards after it would wait for it.
  it('previews ready together are drawn one a frame, and a card out of view takes no frame', async () => {
    const reports = new Map<Element, (near: boolean) => void>()
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(private report: (entries: { isIntersecting: boolean }[]) => void) {}
        observe(node: Element) {
          reports.set(node, (near) => this.report([{ isIntersecting: near }]))
          // later, as a browser does: within the attachment it would run again on each change
          queueMicrotask(() => this.report([{ isIntersecting: true }]))
        }
        disconnect() {}
      },
    )
    const frames: (() => void)[] = (paints.held = [])
    try {
      // the renderer is in, as its first import alone may take longer than a wait
      await import('../components/canvas/PageThumbnail.svelte')
      for (const id of ['turn-1', 'turn-2', 'turn-3', 'turn-4'])
        renderCard({ id, name: id, height: 100 })
      const cards = screen.getAllByTestId('template-card')
      const drawn = () => cards.map((card) => !!card.querySelector('.live'))
      const paint = async () => {
        await waitFor(() => expect(frames).not.toHaveLength(0), { timeout: 10_000 })
        // whatever else is ready asks for its frame before this one comes
        await new Promise((done) => setTimeout(done, 20))
        for (const painted of frames.splice(0)) painted()
        await new Promise((done) => setTimeout(done, 20))
      }
      await paint()
      expect(drawn()).toEqual([true, false, false, false])
      await paint()
      expect(drawn()).toEqual([true, true, false, false])
      reports.get(cards[3]!)!(false)
      await paint()
      expect(drawn()).toEqual([true, true, true, false])
      expect(frames).toHaveLength(0)
      // back in view: it has what it needs
      reports.get(cards[3]!)!(true)
      await waitFor(() => expect(drawn()).toEqual([true, true, true, true]))
    } finally {
      paints.held = undefined
      vi.unstubAllGlobals()
    }
  })

  describe('mobile app screens', () => {
    const app: Template = {
      ...template,
      id: 'app',
      category: 'mobile-app',
      width: 390,
      height: 858,
      pages: ['a', 'b', 'c', 'd'].map((id) => ({ id, background: '#fff', elements: [] })),
    }
    const seen = globalThis.IntersectionObserver
    beforeAll(() => {
      globalThis.IntersectionObserver = class {
        constructor(private report: (entries: { isIntersecting: boolean }[]) => void) {}
        observe() {
          this.report([{ isIntersecting: true }])
        }
        disconnect() {}
      } as never
    })
    afterAll(() => {
      globalThis.IntersectionObserver = seen
    })
    afterEach(() => {
      vi.useRealTimers()
      vi.unstubAllGlobals()
    })

    let renders = 0
    async function renderApp(pages = app.pages) {
      // a new id each time: the template cache would skip the load
      const tpl = { ...app, id: `app-${++renders}`, pages }
      const library: TemplateLibrary = {
        index: [],
        loadCategory: async () => [],
        load: vi.fn(async () => tpl),
      }
      const { container } = render(TemplateCard, {
        meta: { ...(tpl as TemplateMeta), pageCount: pages.length },
        library,
        onPreview: vi.fn(),
        height: 160,
      })
      const frame = container.querySelector<HTMLElement>('[data-card-frame]')!
      await waitFor(() => expect(library.load).toHaveBeenCalled())
      await waitFor(() => expect(frame.dataset.cardPages).toBe('1'))
      return {
        frame,
        library,
        card: container.querySelector<HTMLElement>('[data-testid="template-card"]')!,
      }
    }

    it('mobile app cards cycle through their screens on hover and focus', async () => {
      const { frame, card } = await renderApp()
      vi.useFakeTimers()
      expect(frame.dataset.cardPage).toBe('1')
      await fireEvent.pointerEnter(card, { pointerType: 'mouse' })
      await vi.advanceTimersByTimeAsync(0)
      expect(frame.dataset.cardPages).toBe('4')
      expect(frame.dataset.cardPage).toBe('1')
      const shown: string[] = []
      for (let i = 0; i < 4; i++) {
        await vi.advanceTimersByTimeAsync(1200)
        shown.push(frame.dataset.cardPage!)
      }
      // page 2, 3, 4, then back to page 1
      expect(shown).toEqual(['2', '3', '4', '1'])
      await vi.advanceTimersByTimeAsync(1200)
      expect(frame.dataset.cardPage).toBe('2')
      // leaving shows page 1 again and stops
      await fireEvent.pointerLeave(card, { pointerType: 'mouse' })
      expect(frame.dataset.cardPage).toBe('1')
      await vi.advanceTimersByTimeAsync(3000)
      expect(frame.dataset.cardPage).toBe('1')
      // keyboard focus cycles too, blur stops it
      card.focus()
      await vi.advanceTimersByTimeAsync(1200)
      expect(frame.dataset.cardPage).toBe('2')
      card.blur()
      await vi.advanceTimersByTimeAsync(0)
      expect(frame.dataset.cardPage).toBe('1')
    })

    it('mobile app cards draw their other screens on first hover only', async () => {
      const { frame, card, library } = await renderApp()
      // only page 1 until the first hover
      expect(frame.dataset.cardPages).toBe('1')
      await fireEvent.pointerEnter(card, { pointerType: 'mouse' })
      await waitFor(() => expect(frame.dataset.cardPages).toBe('4'))
      // the template JSON already held every page: nothing more is loaded
      expect(library.load).toHaveBeenCalledTimes(1)
      // a one-page app never cycles
      const one = await renderApp(app.pages.slice(0, 1))
      await fireEvent.pointerEnter(one.card, { pointerType: 'mouse' })
      expect(one.frame.dataset.cardPages).toBe('1')
    })

    it('reduced motion keeps mobile app cards on page 1', async () => {
      vi.stubGlobal('matchMedia', (query: string) => ({
        matches: query.includes('reduce'),
        media: query,
        addEventListener() {},
        removeEventListener() {},
      }))
      const { frame, card } = await renderApp()
      vi.useFakeTimers()
      await fireEvent.pointerEnter(card, { pointerType: 'mouse' })
      card.focus()
      await vi.advanceTimersByTimeAsync(3000)
      expect(frame.dataset.cardPage).toBe('1')
      expect(frame.dataset.cardPages).toBe('1')
    })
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
    const card = screen.getByRole('link', { name: /^T, Poster/ })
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

describe('TemplateCard of an entry another editor opens', () => {
  it('shows its thumbnail and never loads a template (svg-editor.md, Samples)', () => {
    const { library } = renderCard({
      thumb: 'https://tmpl0.gladoffice.com/svg/thumbs/svg-ball.webp',
      artwork: 'https://tmpl0.gladoffice.com/svg/svg-ball.svg',
    })
    const img = screen
      .getByRole('link', { name: /^T, Poster/ })
      .querySelector('img[data-card-thumb]')
    expect(img?.getAttribute('src')).toBe('https://tmpl0.gladoffice.com/svg/thumbs/svg-ball.webp')
    expect(img?.getAttribute('loading')).toBe('lazy')
    expect(library.load).not.toHaveBeenCalled()
  })
})

// docs/spec/shell.md, Video cards
describe('TemplateCard of a video template', () => {
  const film: Template = {
    ...template,
    id: 'film',
    category: 'mobile-video',
    width: 1080,
    height: 1920,
  }
  const seen = globalThis.IntersectionObserver
  beforeAll(() => {
    globalThis.IntersectionObserver = class {
      constructor(private report: (entries: { isIntersecting: boolean }[]) => void) {}
      observe() {
        this.report([{ isIntersecting: true }])
      }
      disconnect() {}
    } as never
  })
  afterAll(() => {
    globalThis.IntersectionObserver = seen
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  let renders = 0
  function renderFilm(category = 'mobile-video') {
    // a new id each time: the template cache would skip the load
    const tpl = { ...film, id: `film-${++renders}`, category }
    const motion = vi.fn((m: Pick<TemplateMeta, 'id' | 'category'>) =>
      m.category === 'poster' ? undefined : { poster: `/m/${m.id}.webp`, clip: `/m/${m.id}.mp4` },
    )
    const library: TemplateLibrary = {
      index: [],
      loadCategory: async () => [],
      load: vi.fn(async () => tpl),
      motion,
    }
    const { container } = render(TemplateCard, {
      meta: tpl as TemplateMeta,
      library,
      onPreview: vi.fn(),
      height: 160,
    })
    const card = container.querySelector<HTMLElement>('[data-testid="template-card"]')!
    const poster = () => card.querySelector<HTMLImageElement>('img[data-card-poster]')
    const clip = () => card.querySelector<HTMLVideoElement>('video[data-card-clip]')
    return { tpl, card, library, poster, clip }
  }

  it('a video card shows its poster instead of a live render', () => {
    const { tpl, library, poster, clip } = renderFilm()
    expect(poster()?.getAttribute('src')).toBe(`/m/${tpl.id}.webp`)
    expect(poster()?.getAttribute('loading')).toBe('lazy')
    expect(poster()?.getAttribute('decoding')).toBe('async')
    expect(library.load).not.toHaveBeenCalled()
    expect(clip()).toBeNull()
  })

  it('a poster that fails to load falls back to the live render', async () => {
    const { library, poster } = renderFilm()
    await fireEvent.error(poster()!)
    expect(poster()).toBeNull()
    await waitFor(() => expect(library.load).toHaveBeenCalledTimes(1))
  })

  it('hover plays the clip over the poster, and nothing is requested before', async () => {
    const { tpl, card, poster, clip } = renderFilm()
    expect(clip()).toBeNull()
    await fireEvent.pointerEnter(card, { pointerType: 'mouse' })
    const video = clip()!
    expect(video.getAttribute('src')).toBe(`/m/${tpl.id}.mp4`)
    expect(video.muted).toBe(true)
    expect(video.loop).toBe(true)
    expect(video.autoplay).toBe(true)
    expect(video.hasAttribute('playsinline')).toBe(true)
    expect(video.getAttribute('preload')).toBe('auto')
    // over the poster, hidden until it actually plays
    expect(poster()).not.toBeNull()
    expect(video.classList.contains('shown')).toBe(false)
    await fireEvent(video, new Event('playing'))
    expect(video.classList.contains('shown')).toBe(true)
  })

  it('leaving stops the clip and shows the poster again', async () => {
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    const { card, poster, clip } = renderFilm()
    await fireEvent.pointerEnter(card, { pointerType: 'mouse' })
    const video = clip()!
    await fireEvent(video, new Event('playing'))
    vi.useFakeTimers()
    await fireEvent.pointerLeave(card, { pointerType: 'mouse' })
    expect(pause).toHaveBeenCalled()
    // it fades out, then the element (and its download) goes
    expect(video.classList.contains('shown')).toBe(false)
    await vi.advanceTimersByTimeAsync(300)
    expect(clip()).toBeNull()
    expect(poster()).not.toBeNull()
    pause.mockRestore()
  })

  it('keyboard focus plays the clip and a press does not', async () => {
    const { card, clip } = renderFilm()
    await fireEvent.pointerDown(card, { pointerType: 'touch' })
    card.focus()
    await tick()
    expect(clip()).toBeNull()
    await fireEvent.pointerUp(card, { pointerType: 'touch' })
    card.blur()
    card.focus()
    await tick()
    expect(clip()).not.toBeNull()
  })

  it('a clip that fails to load keeps the poster', async () => {
    const { card, poster, clip } = renderFilm()
    await fireEvent.pointerEnter(card, { pointerType: 'mouse' })
    await fireEvent.error(clip()!)
    expect(clip()).toBeNull()
    expect(poster()).not.toBeNull()
    // and is not asked for again
    await fireEvent.pointerLeave(card, { pointerType: 'mouse' })
    await fireEvent.pointerEnter(card, { pointerType: 'mouse' })
    expect(clip()).toBeNull()
  })

  it('reduced motion never plays a clip, from the system or the Motion setting', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('reduce'),
      media: query,
      addEventListener() {},
      removeEventListener() {},
    }))
    const system = renderFilm()
    await fireEvent.pointerEnter(system.card, { pointerType: 'mouse' })
    system.card.focus()
    await tick()
    expect(system.clip()).toBeNull()
    vi.unstubAllGlobals()
    for (const level of ['reduced', 'off']) {
      localStorage.setItem('gladoffice.ui.motion', level)
      const set = renderFilm()
      await fireEvent.pointerEnter(set.card, { pointerType: 'mouse' })
      set.card.focus()
      await tick()
      expect(set.clip(), level).toBeNull()
      expect(set.poster()).not.toBeNull()
    }
  })

  it('a touch never plays a clip', async () => {
    const { card, clip } = renderFilm()
    await fireEvent.pointerEnter(card, { pointerType: 'touch' })
    await fireEvent.pointerEnter(card, { pointerType: 'pen' })
    expect(clip()).toBeNull()
  })

  it('other cards ask for no motion preview', () => {
    const { library, poster } = renderFilm('poster')
    expect(library.motion).toHaveBeenCalled()
    expect(poster()).toBeNull()
  })
})
