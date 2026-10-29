// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The gallery's Style and Looks filters (docs/spec/shell.md, Home › Templates › Gallery
// filters), with the test picker standing in for stylepick's.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte'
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
    const buttons = [...sidebar.querySelectorAll('button')]
    expect(buttons.map((button) => button.textContent?.trim())).toEqual([
      'Template library',
      'poster',
      'resume',
      'flyer',
    ])
    const mobile = container.querySelector('main .lg\\:hidden')!
    expect([...mobile.querySelectorAll('button')].map((b) => b.textContent?.trim())).toEqual([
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
    expect([...sidebar.querySelectorAll('button')]).toEqual(buttons)
    await fireEvent.click(mobile.querySelectorAll('button')[1]!)
    await waitFor(() => expect(count()).toBe('3 templates'))
    expect(
      screen.getAllByTestId('card').every((card) => card.getAttribute('data-cat') === 'poster'),
    ).toBe(true)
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
    // most templates first, then by name
    expect(rows()).toEqual(['Still life 2', 'Full bleed 1', 'Typographic 1'])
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
    await fireEvent.click(panel.querySelector<HTMLButtonElement>('[data-looks-clear]')!)
    await waitFor(() => expect(count()).toBe('4 templates'))
    expect(document.querySelector('[data-filter-chip]')).toBeNull()
    // Escape closes the popover
    await fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Looks' })).toBeNull())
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
        ).toEqual(['still-life', 'full-bleed']),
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
})
