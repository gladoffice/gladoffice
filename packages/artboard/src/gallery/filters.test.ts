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
  it(
    'the Style filter lists the styles in scope with counts, and Any style clears it',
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
      // only the styles templates have, most templates first, with their counts
      const cards = [...picker.querySelectorAll<HTMLElement>('[data-style-card]')]
      expect(cards.map((c) => c.dataset.styleCard)).toEqual(['ink-wash', 'woodcut'])
      expect(
        cards.map((c) => c.querySelector('[data-template-count]')!.textContent!.trim()),
      ).toEqual(['2', '2'])
      const anyStyle = picker.querySelector<HTMLButtonElement>('[data-as-designed]')!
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
        const el = document.querySelector<HTMLElement>('[data-as-designed]')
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
    expect(button.querySelector('[data-looks-count]')!.textContent).toBe('2')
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
})
