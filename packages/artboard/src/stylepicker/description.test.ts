// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Style descriptions in the picker (docs/spec/editors.md, Style picker › Description).
import { cleanup, fireEvent, render, waitFor } from '@testing-library/svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { closeOverlays } from '../components/overlays.svelte'
import type { StylePickerService } from './types'
import { testPickerService } from './test-picker'
import StylePicker from './StylePicker.svelte'

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  Element.prototype.scrollTo = () => {}
})
afterEach(() => {
  cleanup()
  closeOverlays()
})

const TEXTS: Record<string, Record<string, string>> = {
  en: {
    woodcut: 'Bold carved marks printed from wood.',
    'ink-wash': 'Soft ink gradations on paper.',
  },
  fr: { woodcut: 'Traits taillés imprimés depuis le bois.' },
}

function picker(
  description: StylePickerService['description'],
  current?: { id: string; name: string },
) {
  const props = {
    service: testPickerService(description ? { description } : {}),
    locale: 'en',
    docKind: 'deck',
    counts: new Map([
      ['woodcut', 2],
      ['ink-wash', 1],
    ]),
    ...(current ? { current } : {}),
    onPick: vi.fn(),
    onClose: vi.fn(),
  }
  return { ...render(StylePicker, props), props }
}

const card = (id: string) =>
  waitFor(() => {
    const el = document.querySelector<HTMLElement>(`[data-style-card="${id}"]`)
    expect(el).toBeTruthy()
    return el!
  })
const bar = () => document.querySelector<HTMLElement>('[data-style-description]')

it('the description bar shows the hovered or focused style, else the chosen one, and nothing without a description', async () => {
  const description = vi.fn(async (style: string, locale: string) => TEXTS[locale]?.[style])
  const view = picker(description, { id: 'ink-wash', name: 'Ink wash' })
  // the chosen style at first
  await waitFor(() => expect(bar()?.textContent).toContain('Soft ink gradations on paper.'))
  expect(bar()?.dataset.styleDescription).toBe('ink-wash')
  // the card under the pointer
  await fireEvent.pointerEnter((await card('woodcut')).parentElement!)
  await waitFor(() => expect(bar()?.textContent).toContain('Bold carved marks printed from wood.'))
  expect(bar()?.textContent).toContain('Woodcut')
  // its choosing button is described by the bar, a polite live region
  const live = document.querySelector('[aria-live="polite"][data-style-description-region]')!
  const choose = (await card('woodcut')).querySelector('button')!
  expect(choose.getAttribute('aria-describedby')).toBe(live.id)
  // the live language
  await view.rerender({ ...view.props, locale: 'fr' })
  await waitFor(() =>
    expect(bar()?.textContent).toContain('Traits taillés imprimés depuis le bois.'),
  )
  // keyboard focus moves it too; a style without a description shows none
  ;(await card('ink-wash')).querySelector('button')!.focus()
  await fireEvent.focusIn((await card('ink-wash')).querySelector('button')!)
  await waitFor(() => expect(bar()).toBeNull())
  expect(description).toHaveBeenCalledWith('ink-wash', 'fr')
})

it('no description bar in a language without descriptions or without the service', async () => {
  const view = picker(async () => undefined)
  await fireEvent.pointerEnter((await card('woodcut')).parentElement!)
  await new Promise((r) => setTimeout(r, 20))
  expect(bar()).toBeNull()
  view.unmount()
  picker(undefined)
  await fireEvent.pointerEnter((await card('woodcut')).parentElement!)
  await new Promise((r) => setTimeout(r, 20))
  expect(bar()).toBeNull()
})

it("the lightbox shows the style's description", async () => {
  picker(async (style, locale) => TEXTS[locale]?.[style])
  await fireEvent.click((await card('woodcut')).querySelector('[data-zoom]')!)
  const box = document.querySelector<HTMLElement>('[data-style-lightbox]')!
  await waitFor(() =>
    expect(box.querySelector('[data-lightbox-description]')?.textContent).toBe(
      'Bold carved marks printed from wood.',
    ),
  )
  expect(box.getAttribute('aria-describedby')).toBe(
    box.querySelector('[data-lightbox-description]')!.id,
  )
})
