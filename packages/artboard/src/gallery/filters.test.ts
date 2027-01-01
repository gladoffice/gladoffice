// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The gallery's Style, Looks and Use filters (docs/spec/shell.md, Home › Templates › Gallery
// filters), with the test picker standing in for stylepick's.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { TemplateLibrary } from '../components/config'
import type { TemplateMeta } from '../types'
import { testPickerService } from '../stylepicker/test-picker'

vi.mock('./TemplateCard.svelte', async () => await import('./test/CardStub.svelte'))

beforeAll(() => {
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => 1000,
  })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => 800,
  })
  Element.prototype.scrollTo = () => {}
})
afterEach(cleanup)

const { default: TemplateGallery } = await import('./TemplateGallery.svelte')
const { default: GalleryHost } = await import('./test/GalleryHost.svelte')
const { GALLERY_DEFAULTS, decodeGalleryFilters } = await import('./galleryUrl')

const meta = (id: string, styles: string[], looks: string[]): TemplateMeta => ({
  id,
  name: id,
  category: 'poster',
  tags: [],
  width: 1000,
  height: 1000,
  palette: ['#ffffff'],
  styles,
  looks,
})
const index = [
  meta('a', ['woodcut'], ['full-bleed', 'still-life']),
  meta('b', ['woodcut', 'ink-wash'], ['still-life']),
  meta('c', ['ink-wash'], ['typographic']),
  meta('d', [], []),
]
const library: TemplateLibrary = {
  index,
  loadCategory: async () => index,
  load: vi.fn(),
  loadLookNames: async () => ({
    'full-bleed': 'Full bleed',
    'still-life': 'Still life',
    typographic: 'Typographic',
  }),
}

async function renderGallery() {
  render(TemplateGallery, { library, onPreview: vi.fn(), stylePicker: testPickerService() })
  await waitFor(() => expect(count()).toBe('4 templates'))
}
const count = () => screen.getByTestId('template-count').textContent!.trim()

describe('the gallery filters', () => {
  // docs/spec/gallery-frame.md, The frame
  it('the template gallery renders in the shared gallery frame', async () => {
    await renderGallery()
    const frame = document.querySelector('[data-gallery-frame]')!
    expect(frame).not.toBeNull()
    // the rail, the heading, the search box, the phone chips, the status line and the grid
    expect(frame.querySelector('aside nav a[aria-current="page"]')!.textContent!.trim()).toBe('All')
    expect(frame.querySelector('main h1')!.textContent!.trim()).toBe('Template library')
    expect(frame.querySelector('main input')!.getAttribute('placeholder')).toBe(
      'Search by name, tag or style',
    )
    expect(frame.querySelector('main [data-category-chips]')).not.toBeNull()
    expect(frame.querySelector('[data-testid="template-count"]')).not.toBeNull()
    const grid = frame.querySelector('[data-gallery-grid]')!
    expect(grid.querySelectorAll('[data-testid="card"]')).toHaveLength(4)
    // the search box and the category links still drive the gallery's filters
    await fireEvent.input(frame.querySelector('main input')!, { target: { value: 'zzz' } })
    await waitFor(() => expect(count()).toBe('0 templates'))
    await fireEvent.click(screen.getByTitle('Clear'))
    await waitFor(() => expect(count()).toBe('4 templates'))
  })

  it('the gallery category lists follow catalogue counts and still filter templates', async () => {
    const index = ['resume', 'flyer', 'poster', 'poster', 'flyer', 'poster', 'resume'].map(
      (category, i) => ({ ...meta(String(i), [], []), category }),
    )
    const { container } = render(TemplateGallery, {
      library: {
        index,
        categories: ['resume', 'poster', 'flyer'],
        loadCategory: async (category: string) => index.filter((m) => m.category === category),
        load: vi.fn(),
      },
      onPreview: vi.fn(),
    })
    const sidebar = container.querySelector('aside nav')!
    const buttons = [...sidebar.querySelectorAll('a')]
    expect(buttons.map((button) => button.textContent?.trim())).toEqual([
      'All',
      'poster',
      'resume',
      'flyer',
    ])
    const mobile = container.querySelector('main [data-category-chips]')!
    expect([...mobile.querySelectorAll('a')].map((b) => b.textContent?.trim())).toEqual([
      'All',
      'poster',
      'resume',
      'flyer',
    ])
    await fireEvent.click(buttons[2]!)
    await waitFor(() => expect(count()).toBe('2 templates'))
    expect(screen.getAllByTestId('card').map((card) => card.getAttribute('data-cat'))).toEqual([
      'resume',
      'resume',
    ])
    expect([...sidebar.querySelectorAll('a')]).toEqual(buttons)
    await fireEvent.click(mobile.querySelectorAll('a')[1]!)
    await waitFor(() => expect(count()).toBe('3 templates'))
    expect(
      screen.getAllByTestId('card').every((card) => card.getAttribute('data-cat') === 'poster'),
    ).toBe(true)
  })

  // docs/spec/shell.md, Category groups
  it('the gallery lists parents with their children, filters by a parent and folds it', async () => {
    const index = ['website', 'mobile-app', 'mobile-app', 'presentation', 'poster', 'logo'].map(
      (category, i) => ({ ...meta(String(i), [], []), category }),
    )
    const { container } = render(TemplateGallery, {
      library: {
        index,
        loadCategory: async (category: string) => index.filter((m) => m.category === category),
        load: vi.fn(),
        categoryGroups: [
          {
            id: 'presentation',
            categories: ['presentation'],
            icon: '<svg data-icon="slides"></svg>',
          },
          {
            id: 'website-app',
            name: () => 'Website & App',
            icon: '<svg data-icon="web"></svg>',
            categories: ['website', 'mobile-app'],
          },
        ],
      },
      onPreview: vi.fn(),
    })
    const sidebar = container.querySelector('aside nav')!
    const links = () => [...sidebar.querySelectorAll('a')].map((link) => link.textContent?.trim())
    expect(links()).toEqual([
      'All',
      'presentation',
      'Website & App',
      'website',
      'mobile-app',
      'poster',
      'logo',
    ])
    // the children are a nested list under their parent
    const parent = within(sidebar as HTMLElement).getByRole('link', { name: 'Website & App' })
    const item = parent.closest('li')!
    expect(
      [...item.querySelectorAll(':scope > ul a')].map((link) => link.textContent?.trim()),
    ).toEqual(['website', 'mobile-app'])
    // the editor icons are decorative
    expect(parent.querySelector('[aria-hidden="true"] svg[data-icon="web"]')).not.toBeNull()
    expect(
      sidebar.querySelector('svg[data-icon="slides"]')?.closest('[aria-hidden="true"]'),
    ).not.toBeNull()
    // a parent keeps every template of its children
    await fireEvent.click(parent)
    await waitFor(() => expect(count()).toBe('3 templates'))
    expect(parent.getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('heading', { level: 1 }).textContent?.trim()).toBe('Website & App')
    // the fold button only folds and unfolds
    const fold = within(item).getByRole('button', { name: 'Hide Website & App categories' })
    expect(fold.getAttribute('aria-expanded')).toBe('true')
    await fireEvent.click(fold)
    expect(fold.getAttribute('aria-expanded')).toBe('false')
    expect(fold.getAttribute('aria-label')).toBe('Show Website & App categories')
    expect(links()).toEqual(['All', 'presentation', 'Website & App', 'poster', 'logo'])
    expect(count()).toBe('3 templates')
    await fireEvent.click(fold)
    expect(links()).toHaveLength(7)
    // phones: parents and children as chips, a parent chip filters all its children
    const mobile = container.querySelector('main [data-category-chips]')!
    expect([...mobile.querySelectorAll('a')].map((b) => b.textContent?.trim())).toEqual(links())
    await fireEvent.click(mobile.querySelectorAll('a')[4]!)
    await waitFor(() => expect(count()).toBe('2 templates'))
    await fireEvent.click(mobile.querySelectorAll('a')[2]!)
    await waitFor(() => expect(count()).toBe('3 templates'))
  })

  it(
    'the Style filter lists every style, those in scope first with counts, and Any style clears it',
    { timeout: 30_000 },
    async () => {
      await renderGallery()
      // no style by default, and no restyling in the gallery
      expect(document.querySelector('[data-filter-chips]')).toBeNull()
      expect(document.querySelector('[data-style-bar]')).toBeNull()
      expect(screen.queryByText('Blank with this style')).toBeNull()
      await fireEvent.click(screen.getByRole('button', { name: 'Style' }))
      // the picker's chunk loads on the first open
      const picker = await waitFor(
        () => {
          const el = document.querySelector<HTMLElement>('[data-style-picker]')
          expect(el?.querySelector('[data-style-card]')).toBeTruthy()
          return el!
        },
        { timeout: 15_000 },
      )
      // every style: the ones templates have first, most templates first, then the rest at 0
      const cards = [...picker.querySelectorAll<HTMLElement>('[data-style-card]')]
      const ids = cards.map((c) => c.dataset.styleCard)
      expect(ids.slice(0, 2)).toEqual(['ink-wash', 'woodcut'])
      expect(ids).toContain('vaporwave')
      expect(
        cards.map((c) => c.querySelector('[data-template-count]')!.textContent!.trim()),
      ).toEqual(['2', '2', ...ids.slice(2).map(() => '0')])
      const anyStyle = picker.querySelector<HTMLButtonElement>('[data-any-style]')!
      expect(anyStyle.textContent).toContain('Any style')
      expect(anyStyle.getAttribute('aria-pressed')).toBe('true')
      await fireEvent.click(cards[0]!.querySelector('button')!)
      // the style's templates, as designed, and a chip that clears it
      await waitFor(() => expect(count()).toBe('2 templates'))
      expect(document.querySelector('[data-style-picker]')).toBeNull()
      const chip = document.querySelector<HTMLElement>('[data-filter-chip="style"]')!
      expect(chip.textContent).toContain('Ink wash')
      // Any style in the picker brings every template back
      await fireEvent.click(screen.getByRole('button', { name: 'Style' }))
      const again = await waitFor(() => {
        const el = document.querySelector<HTMLElement>('[data-any-style]')
        expect(el?.getAttribute('aria-pressed')).toBe('false')
        return el!
      })
      await fireEvent.click(again)
      await waitFor(() => expect(count()).toBe('4 templates'))
      expect(document.querySelector('[data-filter-chip]')).toBeNull()
      // and so does the chip's ✕
      await fireEvent.click(screen.getByRole('button', { name: 'Style' }))
      const woodcut = await waitFor(
        () => {
          const el = document.querySelector<HTMLElement>('[data-style-card="woodcut"] button')
          expect(el).toBeTruthy()
          return el!
        },
        { timeout: 15_000 },
      )
      await fireEvent.click(woodcut)
      await waitFor(() => expect(count()).toBe('2 templates'))
      await fireEvent.click(screen.getByRole('button', { name: 'Remove Woodcut' }))
      await waitFor(() => expect(count()).toBe('4 templates'))
    },
  )

  // docs/spec/shell.md, Home › Templates: newest first is the catalogue's order
  it('the gallery keeps the catalogue order with the interface language first', async () => {
    const order = [
      ['zeta', 'fr'],
      ['alpha', 'en'],
      ['mid', 'und'],
      ['beta', 'fr'],
      ['omega', 'en'],
    ].map(([id, lang]) => ({ ...meta(id!, [], []), lang }))
    const ids = () => screen.getAllByTestId('card').map((card) => card.textContent!.trim())
    render(TemplateGallery, {
      library: { index: order, loadCategory: async () => [...order].reverse(), load: vi.fn() },
      onPreview: vi.fn(),
    })
    // My language first: English, then no language, then the others, each in catalogue order
    await waitFor(() => expect(ids()).toEqual(['alpha', 'omega', 'mid', 'zeta', 'beta']))
  })

  it('the Looks filter keeps templates with any chosen look, with counts that follow the other filters', async () => {
    await renderGallery()
    const button = screen.getByRole('button', { name: 'Looks' })
    expect(button.getAttribute('aria-expanded')).toBe('false')
    await fireEvent.click(button)
    const panel = await screen.findByRole('dialog', { name: 'Looks' })
    await waitFor(() => expect(panel.querySelectorAll('[data-look]')).toHaveLength(3))
    const rows = () =>
      [...panel.querySelectorAll<HTMLElement>('[data-look]')].map((l) =>
        l.textContent!.replace(/\s+/g, ' ').trim(),
      )
    // by group (Layout, Type, Pictures), not by count
    expect(rows()).toEqual(['Full bleed 1', 'Typographic 1', 'Still life 2'])
    const box = (id: string) =>
      panel.querySelector<HTMLInputElement>(`[data-look="${id}"] input[type="checkbox"]`)!
    await fireEvent.click(box('full-bleed'))
    await waitFor(() => expect(count()).toBe('1 template'))
    // OR within looks
    await fireEvent.click(box('typographic'))
    await waitFor(() => expect(count()).toBe('2 templates'))
    expect(button.querySelector('[data-filter-badge]')!.textContent).toBe('2')
    expect([...document.querySelectorAll('[data-filter-chip="look"]')]).toHaveLength(2)
    // the search box narrows the list, not the gallery
    await fireEvent.input(panel.querySelector('input[type="search"]')!, {
      target: { value: 'typo' },
    })
    expect(rows()).toEqual(['Typographic 1'])
    await fireEvent.input(panel.querySelector('input[type="search"]')!, { target: { value: '' } })
    // Clear empties the selection
    await fireEvent.click(panel.querySelector<HTMLButtonElement>('[data-choices-clear]')!)
    await waitFor(() => expect(count()).toBe('4 templates'))
    expect(document.querySelector('[data-filter-chip]')).toBeNull()
    // Escape closes the popover, unless it cancels an input method's conversion
    await fireEvent.keyDown(window, { key: 'Escape', isComposing: true })
    expect(screen.queryByRole('dialog', { name: 'Looks' })).not.toBeNull()
    await fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Looks' })).toBeNull())
  })

  // docs/spec/shell.md, Gallery filters › Motion
  it('the Motion filter shows only where templates with motions are listed, and keeps those with any chosen one', async () => {
    await renderGallery()
    expect(screen.queryByRole('button', { name: 'Motion' })).toBeNull()
    cleanup()

    const films: TemplateMeta[] = [
      { ...meta('e', ['woodcut'], ['still-life']), motions: ['line-draw', 'match-cut'] },
      { ...meta('f', ['ink-wash'], []), motions: ['line-draw'] },
      { ...meta('g', [], []), motions: ['cutaway'] },
    ]
    const all = [...index, ...films]
    render(GalleryHost, {
      library: {
        ...library,
        index: all,
        loadCategory: async () => all,
        loadLookNames: async () => ({
          'still-life': 'Still life',
          'line-draw': 'Self-drawing lines',
          'match-cut': 'Match cut',
          cutaway: 'Cutaway',
        }),
      },
      stylePicker: testPickerService(),
      onPreview: vi.fn(),
      filters: { ...GALLERY_DEFAULTS, motions: ['line-draw'] },
    })
    // an address's motion filters at once and its chip has the name
    await waitFor(() => expect(count()).toBe('2 templates'))
    await waitFor(() =>
      expect(document.querySelector('[data-filter-chip="motion"]')!.textContent).toContain(
        'Self-drawing lines',
      ),
    )
    await fireEvent.click(screen.getByRole('button', { name: /^Motion/ }))
    const panel = await screen.findByRole('dialog', { name: 'Motion' })
    const rows = () =>
      [...panel.querySelectorAll<HTMLElement>('[data-motion]')].map((l) =>
        l.textContent!.replace(/\s+/g, ' ').trim(),
      )
    // its own choice does not change its counts; looks are not among its choices
    expect(rows()).toEqual(['Self-drawing lines 2', 'Cutaway 1', 'Match cut 1'])
    await fireEvent.click(panel.querySelector('[data-motion="cutaway"] input')!)
    await waitFor(() => expect(count()).toBe('3 templates'))
    // the other filters' counts follow it
    await fireEvent.click(screen.getByRole('button', { name: 'Looks' }))
    const looks = await screen.findByRole('dialog', { name: 'Looks' })
    await waitFor(() =>
      expect(looks.querySelector('[data-look="still-life"]')!.textContent).toMatch(/1\s*$/),
    )
  })

  // docs/spec/shell.md, Gallery filters › Looks: the groups
  it('a look group heading chooses its looks together, and shows when all of them are chosen', async () => {
    const grouped = [
      meta('x', [], ['full-bleed', 'asymmetric']),
      meta('y', [], ['asymmetric']),
      meta('z', [], ['typographic']),
    ]
    render(TemplateGallery, {
      library: {
        ...library,
        index: grouped,
        loadCategory: async () => grouped,
        loadLookNames: async () => ({
          'full-bleed': 'Full bleed',
          asymmetric: 'Asymmetric',
          typographic: 'Typographic',
        }),
      },
      onPreview: vi.fn(),
    })
    await waitFor(() => expect(count()).toBe('3 templates'))
    await fireEvent.click(screen.getByRole('button', { name: 'Looks' }))
    const panel = await screen.findByRole('dialog', { name: 'Looks' })
    await waitFor(() => expect(panel.querySelectorAll('[data-look]')).toHaveLength(3))
    const headings = () => [...panel.querySelectorAll<HTMLElement>('[data-look-group]')]
    const heading = (id: string) =>
      panel.querySelector<HTMLButtonElement>(`[data-look-group="group-${id}"]`)!
    const box = (id: string) =>
      panel.querySelector<HTMLInputElement>(`[data-look="${id}"] input[type="checkbox"]`)!
    const pressed = (id: string) => heading(id).getAttribute('aria-pressed')
    // the groups in their fixed order, each with its looks most used first
    expect(headings().map((h) => h.textContent!.trim())).toEqual(['Layout & composition', 'Type'])
    expect(
      [...panel.querySelectorAll<HTMLElement>('[data-look]')].map((l) => l.dataset.look),
    ).toEqual(['asymmetric', 'full-bleed', 'typographic'])
    // some of the group's looks chosen by hand: not pressed; all of them: pressed
    expect(pressed('layout')).toBe('false')
    await fireEvent.click(box('full-bleed'))
    await waitFor(() => expect(count()).toBe('1 template'))
    expect(pressed('layout')).toBe('false')
    await fireEvent.click(box('asymmetric'))
    await waitFor(() => expect(count()).toBe('2 templates'))
    expect(pressed('layout')).toBe('true')
    expect(pressed('type')).toBe('false')
    // pressed again: every look of the group is unchosen
    await fireEvent.click(heading('layout'))
    await waitFor(() => expect(count()).toBe('3 templates'))
    expect(pressed('layout')).toBe('false')
    expect(box('full-bleed').checked || box('asymmetric').checked).toBe(false)
    // pressed: every look of the group is chosen, also when only some were
    await fireEvent.click(box('full-bleed'))
    await fireEvent.click(heading('layout'))
    await waitFor(() => expect(count()).toBe('2 templates'))
    expect(box('full-bleed').checked && box('asymmetric').checked).toBe(true)
    expect(pressed('layout')).toBe('true')
    expect(document.querySelectorAll('[data-filter-chip="look"]')).toHaveLength(2)
    // a look unchosen by hand lets the heading go
    await fireEvent.click(box('asymmetric'))
    expect(pressed('layout')).toBe('false')
    // a search lists the matching looks flat, without headings
    await fireEvent.input(panel.querySelector('input[type="search"]')!, {
      target: { value: 'typo' },
    })
    expect(headings()).toHaveLength(0)
    expect(
      [...panel.querySelectorAll<HTMLElement>('[data-look]')].map((l) => l.dataset.look),
    ).toEqual(['typographic'])
    expect(panel.querySelector('[data-look="typographic"]')!.classList.contains('nested')).toBe(
      false,
    )
    await fireEvent.input(panel.querySelector('input[type="search"]')!, { target: { value: '' } })
    expect(headings()).toHaveLength(2)
  })

  it(
    'a style and looks combine, and each filter counts with the other',
    { timeout: 30_000 },
    async () => {
      await renderGallery()
      await fireEvent.click(screen.getByRole('button', { name: 'Style' }))
      const woodcut = await waitFor(
        () => {
          const el = document.querySelector<HTMLElement>('[data-style-card="woodcut"] button')
          expect(el).toBeTruthy()
          return el!
        },
        { timeout: 15_000 },
      )
      await fireEvent.click(woodcut)
      await waitFor(() => expect(count()).toBe('2 templates'))
      await fireEvent.click(screen.getByRole('button', { name: 'Looks' }))
      const panel = await screen.findByRole('dialog', { name: 'Looks' })
      // only the woodcut templates' looks are counted; typographic has none of them
      await waitFor(() =>
        expect(
          [...panel.querySelectorAll<HTMLElement>('[data-look]')].map((l) => l.dataset.look),
        ).toEqual(['full-bleed', 'still-life']),
      )
      await fireEvent.click(
        panel.querySelector<HTMLInputElement>('[data-look="full-bleed"] input[type="checkbox"]')!,
      )
      await waitFor(() => expect(count()).toBe('1 template'))
    },
  )

  it('the size filter offers All sizes, the orientations and the formats with templates, and combines with looks', async () => {
    const sized = [
      { ...meta('slide', [], ['full-bleed']), width: 1920, height: 1080 },
      { ...meta('a4', [], ['full-bleed']), width: 794, height: 1123 },
      { ...meta('a4b', [], []), width: 816, height: 1123 },
      { ...meta('odd', [], []), width: 1100, height: 1400 },
    ]
    render(TemplateGallery, {
      library: { ...library, index: sized, loadCategory: async () => sized },
      onPreview: vi.fn(),
    })
    await waitFor(() => expect(count()).toBe('4 templates'))
    await fireEvent.click(screen.getByRole('button', { name: 'All sizes' }))
    const panel = await screen.findByRole('dialog', { name: 'All sizes' })
    const rows = () =>
      [...panel.querySelectorAll<HTMLElement>('[data-size]')].map(
        (l) => `${l.dataset.size} ${l.textContent!.trim().split(/\s+/).pop()}`,
      )
    // no template is square: no Square; empty formats are hidden
    expect(rows()).toEqual([
      'all 4',
      'o:portrait 3',
      'o:landscape 1',
      'f:slide-16-9 1',
      'f:a4-portrait 2',
      'f:other 1',
    ])
    await fireEvent.click(
      panel.querySelector<HTMLInputElement>('[data-size="f:a4-portrait"] input')!,
    )
    await waitFor(() => expect(count()).toBe('2 templates'))
    // the button names the choice, and the popover closed
    expect(screen.queryByRole('dialog', { name: 'All sizes' })).toBeNull()
    const button = screen.getByRole('button', { name: 'A4 / A5 portrait' })
    // AND with looks: one A4 template has full-bleed
    await fireEvent.click(screen.getByRole('button', { name: 'Looks' }))
    const looksPanel = await screen.findByRole('dialog', { name: 'Looks' })
    await waitFor(() => expect(looksPanel.querySelector('[data-look="full-bleed"]')).toBeTruthy())
    expect(looksPanel.querySelector('[data-look="full-bleed"]')!.textContent).toMatch(/1$/)
    await fireEvent.click(
      looksPanel.querySelector<HTMLInputElement>('[data-look="full-bleed"] input')!,
    )
    await waitFor(() => expect(count()).toBe('1 template'))
    // All sizes again
    await fireEvent.click(button)
    const again = await screen.findByRole('dialog', { name: 'A4 / A5 portrait' })
    await fireEvent.click(again.querySelector<HTMLInputElement>('[data-size="all"] input')!)
    await waitFor(() => expect(count()).toBe('2 templates'))
  })

  it('the Use filter lists groups and use cases in scope with counts, keeps templates with any chosen one and combines with the other filters', async () => {
    const used = [
      { ...meta('a', ['woodcut'], ['still-life']), uses: ['cafe', 'bakery'] },
      { ...meta('b', ['woodcut'], []), uses: ['bakery'] },
      { ...meta('c', ['ink-wash'], ['still-life']), uses: ['annual-report'] },
      { ...meta('d', [], []), uses: [] },
    ]
    render(GalleryHost, {
      library: {
        ...library,
        index: used,
        loadCategory: async () => used,
        loadUseNames: async () => ({
          groups: { 'food-drink': 'Food and drink', business: 'Business', children: 'Children' },
          uses: {
            cafe: ['Café', 'food-drink'],
            bakery: ['Bakery', 'food-drink'],
            'annual-report': ['Annual report', 'business'],
            'toy-shop': ['Toy shop', 'children'],
          },
        }),
      },
      onPreview: vi.fn(),
      filters: { ...GALLERY_DEFAULTS, uses: ['nothing-known'] },
    })
    // an id the vocabulary does not know is ignored
    await waitFor(() => expect(count()).toBe('4 templates'))
    const button = screen.getByRole('button', { name: 'Use' })
    await fireEvent.click(button)
    const panel = await screen.findByRole('dialog', { name: 'Use' })
    const rows = () =>
      [...panel.querySelectorAll<HTMLElement>('[data-use]')].map(
        (l) => `${'group' in l.dataset ? '# ' : ''}${l.textContent!.replace(/\s+/g, ' ').trim()}`,
      )
    // groups most first, each followed by its use cases; Children has no template in scope
    await waitFor(() =>
      expect(rows()).toEqual([
        '# Food and drink 2',
        'Bakery 2',
        'Café 1',
        '# Business 1',
        'Annual report 1',
      ]),
    )
    const box = (id: string) =>
      panel.querySelector<HTMLInputElement>(`[data-use="${id}"] input[type="checkbox"]`)!
    // a group keeps the templates with any of its use cases
    await fireEvent.click(box('food-drink'))
    await waitFor(() => expect(count()).toBe('2 templates'))
    // OR with a use case of another group
    await fireEvent.click(box('annual-report'))
    await waitFor(() => expect(count()).toBe('3 templates'))
    expect(screen.getByTestId('address').textContent).toBe('use=annual-report&use=food-drink')
    expect(
      [...document.querySelectorAll('[data-filter-chip="use"]')].map((c) => c.textContent?.trim()),
    ).toEqual(['Food and drink ✕', 'Annual report ✕'])
    // the search shows a matching use case under its group
    await fireEvent.input(panel.querySelector('input[type="search"]')!, {
      target: { value: 'cafe' },
    })
    expect(rows()).toEqual(['# Food and drink 2', 'Café 1'])
    await fireEvent.input(panel.querySelector('input[type="search"]')!, { target: { value: '' } })
    // combined with Looks: the counts follow it (ties by name)
    await fireEvent.keyDown(window, { key: 'Escape' })
    await fireEvent.click(screen.getByRole('button', { name: 'Looks' }))
    const looks = await screen.findByRole('dialog', { name: 'Looks' })
    await waitFor(() => expect(looks.querySelector('[data-look="still-life"]')).toBeTruthy())
    await fireEvent.click(
      looks.querySelector<HTMLInputElement>('[data-look="still-life"] input[type="checkbox"]')!,
    )
    await waitFor(() => expect(count()).toBe('2 templates'))
    await fireEvent.keyDown(window, { key: 'Escape' })
    await fireEvent.click(button)
    const again = await screen.findByRole('dialog', { name: 'Use' })
    await waitFor(() =>
      expect(
        [...again.querySelectorAll<HTMLElement>('[data-use]')].map((l) => l.dataset.use),
      ).toEqual(['business', 'annual-report', 'food-drink', 'bakery', 'cafe']),
    )
  })

  it('the gallery restores its filters from the address and reports changes', async () => {
    const sized = [
      { ...meta('a', ['woodcut'], ['still-life']), width: 525, height: 300, author: 'Model A' },
      { ...meta('b', ['woodcut'], ['still-life']), width: 525, height: 300, author: 'Model B' },
      { ...meta('c', ['woodcut'], ['still-life']), width: 600, height: 300, author: 'Model A' },
      { ...meta('d', [], []), width: 525, height: 300, author: 'Model C' },
    ]
    const address = 'size=525x300&model=Model+A&style=woodcut&look=still-life'
    render(GalleryHost, {
      library: { ...library, index: sized, loadCategory: async () => sized },
      onPreview: vi.fn(),
      stylePicker: testPickerService(),
      filters: decodeGalleryFilters(address),
    })
    await waitFor(() => expect(count()).toBe('1 template'))
    expect(screen.getAllByTestId('card').map((card) => card.textContent?.trim())).toEqual(['a'])
    // the size button names the exact size, and the Style and Looks chips show
    expect(screen.getByRole('button', { name: '525 × 300 px' })).toBeTruthy()
    expect(document.querySelector('[data-filter-chip="style"]')).toBeTruthy()
    expect(document.querySelector('[data-filter-chip="look"]')).toBeTruthy()
    const shown = () => screen.getByTestId('address').textContent
    expect(shown()).toBe(address)
    // a change goes back to the host
    await fireEvent.click(screen.getByRole('button', { name: 'Remove still-life' }))
    await waitFor(() => expect(shown()).toBe('size=525x300&model=Model+A&style=woodcut'))
    await fireEvent.click(screen.getByRole('button', { name: 'Remove Model A' }))
    await waitFor(() => expect(shown()).toBe('size=525x300&style=woodcut'))
    await waitFor(() => expect(count()).toBe('2 templates'))
    await fireEvent.input(screen.getByPlaceholderText('Search by name, tag or style'), {
      target: { value: 'b' },
    })
    await waitFor(() => expect(shown()).toBe('q=b&size=525x300&style=woodcut'))
  })

  it('a model the catalogue does not know is ignored', async () => {
    const authored = ['Model A', 'Model B', 'Model A'].map((author, i) => ({
      ...meta(String(i), [], []),
      author,
    }))
    render(GalleryHost, {
      library: { ...library, index: authored, loadCategory: async () => authored },
      onPreview: vi.fn(),
      filters: { ...GALLERY_DEFAULTS, authors: ['Nobody'] },
    })
    await waitFor(() => expect(count()).toBe('3 templates'))
  })

  it('the tag filter shows as a removable chip', async () => {
    const tagged = [
      { ...meta('own', [], []), tags: ['noir'] },
      { ...meta('translated', [], []), tags: ['schwarz'] },
      { ...meta('other', [], []), tags: ['red'] },
    ]
    const loadSearchResources = vi.fn(async () => ({
      extras: { translated: { t: ['Noir'] } },
    }))
    render(GalleryHost, {
      library: { ...library, index: tagged, loadCategory: async () => tagged, loadSearchResources },
      onPreview: vi.fn(),
      filters: { ...GALLERY_DEFAULTS, tag: 'noir' },
    })
    await waitFor(() => expect(count()).toBe('2 templates'))
    expect(loadSearchResources).toHaveBeenCalledWith('poster')
    const chip = document.querySelector('[data-filter-chip="tag"]')!
    expect(chip.textContent).toContain('noir')
    await fireEvent.click(screen.getByRole('button', { name: 'Remove noir' }))
    await waitFor(() => expect(count()).toBe('3 templates'))
    expect(screen.getByTestId('address').textContent).toBe('')
    expect(document.querySelector('[data-filter-chip="tag"]')).toBeNull()
  })

  it('the gallery category lists are links to their filtered addresses', async () => {
    const index = ['flyer', 'poster', 'poster'].map((category, i) => ({
      ...meta(String(i), [], []),
      category,
    }))
    const { container } = render(GalleryHost, {
      library: {
        index,
        categories: ['poster', 'flyer'],
        loadCategory: async (category: string) => index.filter((m) => m.category === category),
        load: vi.fn(),
      },
      onPreview: vi.fn(),
      filters: { ...GALLERY_DEFAULTS, category: 'flyer', size: 'o:portrait' },
    })
    for (const list of [
      container.querySelector('aside nav')!,
      container.querySelector('main [data-category-chips]')!,
    ]) {
      const links = [...list.querySelectorAll('a')]
      expect(links.map((a) => a.getAttribute('href'))).toEqual([
        '#/templates?size=portrait',
        '#/templates?category=poster&size=portrait',
        '#/templates?category=flyer&size=portrait',
      ])
      expect(links.map((a) => a.getAttribute('aria-current'))).toEqual([null, null, 'page'])
      expect(links.every((a) => !a.hasAttribute('aria-pressed'))).toBe(true)
    }
    const poster = container.querySelector<HTMLAnchorElement>('aside nav a[href*="poster"]')!
    // a modified click is the browser's: the gallery stays on Flyer
    const ctrl = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })
    poster.dispatchEvent(ctrl)
    expect(ctrl.defaultPrevented).toBe(false)
    expect(screen.getByTestId('address').textContent).toBe('category=flyer&size=portrait')
    // a plain click chooses the category in place
    const plain = new MouseEvent('click', { bubbles: true, cancelable: true })
    poster.dispatchEvent(plain)
    expect(plain.defaultPrevented).toBe(true)
    await waitFor(() =>
      expect(screen.getByTestId('address').textContent).toBe('category=poster&size=portrait'),
    )
  })

  it('the model filter chooses authors and searches them', async () => {
    const authored = [
      'Claude Opus 4.8 max',
      'Claude Fable 5 high',
      'GPT 6 Astra xhigh',
      'Claude Opus 5.5 xhigh',
    ].map((author, i) => ({ ...meta(String(i), [], []), author }))
    render(GalleryHost, {
      library: { ...library, index: authored, loadCategory: async () => authored },
      onPreview: vi.fn(),
      filters: GALLERY_DEFAULTS,
    })
    await waitFor(() => expect(count()).toBe('4 templates'))
    expect(screen.queryByRole('combobox', { name: 'Made with' })).toBeNull()
    await fireEvent.click(screen.getByRole('button', { name: 'Made with' }))
    const panel = await screen.findByRole('dialog', { name: 'Made with' })
    // newest model names first, each model once with its count
    expect(
      [...panel.querySelectorAll<HTMLElement>('[data-model]')].map((row) => row.dataset.model),
    ).toEqual(['GPT 6 Astra', 'Claude Opus 5.5', 'Claude Opus 4.8', 'Claude Fable 5'])
    const address = () => screen.getByTestId('address').textContent
    await fireEvent.click(
      panel.querySelector<HTMLInputElement>('[data-model="Claude Opus 4.8"] input')!,
    )
    await waitFor(() => expect(count()).toBe('1 template'))
    expect(address()).toBe('model=Claude+Opus+4.8')
    await fireEvent.click(
      panel.querySelector<HTMLInputElement>('[data-model="Claude Fable 5"] input')!,
    )
    await waitFor(() => expect(count()).toBe('2 templates'))
    // the search box narrows the list
    await fireEvent.input(within(panel).getByRole('searchbox'), { target: { value: 'gpt' } })
    expect([...panel.querySelectorAll('[data-model]')].length).toBe(1)
    // Clear: every model
    await fireEvent.click(within(panel).getByRole('button', { name: 'Clear' }))
    await waitFor(() => expect(count()).toBe('4 templates'))
    expect(address()).toBe('')
    await fireEvent.click(within(panel).getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Made with' })).toBeNull())
  })

  it('the model filter lists each model once and splits by effort on request', async () => {
    const authored = [
      'Claude Fable 5.2 medium',
      'Claude Fable 5.2 high',
      'Claude Fable 5.2 medium',
      'GPT 6 Astra xhigh',
    ].map((author, i) => ({ ...meta(String(i), [], []), author }))
    render(GalleryHost, {
      library: { ...library, index: authored, loadCategory: async () => authored },
      onPreview: vi.fn(),
      filters: GALLERY_DEFAULTS,
    })
    await waitFor(() => expect(count()).toBe('4 templates'))
    await fireEvent.click(screen.getByRole('button', { name: 'Made with' }))
    const panel = await screen.findByRole('dialog', { name: 'Made with' })
    const rows = () =>
      [...panel.querySelectorAll<HTMLElement>('[data-model]')].map((row) => [
        row.dataset.model,
        row.querySelector('.choice-count')!.textContent,
      ])
    expect(rows()).toEqual([
      ['GPT 6 Astra', '1'],
      ['Claude Fable 5.2', '3'],
    ])
    await fireEvent.click(
      panel.querySelector<HTMLInputElement>('[data-model="Claude Fable 5.2"] input')!,
    )
    await waitFor(() => expect(count()).toBe('3 templates'))
    const split = within(panel).getByRole('button', { name: 'Split by effort' })
    expect(split.getAttribute('aria-pressed')).toBe('false')
    await fireEvent.click(split)
    expect(split.getAttribute('aria-pressed')).toBe('true')
    expect(rows()).toEqual([
      ['GPT 6 Astra xhigh', '1'],
      ['Claude Fable 5.2 medium', '2'],
      ['Claude Fable 5.2 high', '1'],
    ])
    // the chosen model became its efforts: the same templates
    await waitFor(() => expect(count()).toBe('3 templates'))
    const address = () => screen.getByTestId('address').textContent
    expect(address()).toBe('model=Claude+Fable+5.2+high&model=Claude+Fable+5.2+medium')
    await fireEvent.click(
      panel.querySelector<HTMLInputElement>('[data-model="Claude Fable 5.2 high"] input')!,
    )
    await waitFor(() => expect(count()).toBe('2 templates'))
    // back to one row per model: the chosen effort became its model again
    await fireEvent.click(split)
    expect(split.getAttribute('aria-pressed')).toBe('false')
    await waitFor(() => expect(count()).toBe('3 templates'))
    expect(address()).toBe('model=Claude+Fable+5.2')
  })
})
