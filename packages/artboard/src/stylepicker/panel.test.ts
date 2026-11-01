// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The style picker (docs/spec/editors.md, Style picker), rendered on its own with a
// stand-in for stylepick's picker data.
import { render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import StylePicker from './StylePicker.svelte'
import StylePictures from './StylePictures.svelte'
import { testCards, testPickerService } from './test-picker'
import type { StyleChoice } from './types'

beforeAll(() => {
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  // the picker's grid measures itself: every box is 1000 × 800 here
  globalThis.ResizeObserver = class {
    constructor(private callback: ResizeObserverCallback) {}
    observe(target: Element) {
      queueMicrotask(() =>
        this.callback(
          [{ target, contentRect: target.getBoundingClientRect() } as ResizeObserverEntry],
          this as never,
        ),
      )
    }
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
  Element.prototype.scrollIntoView = () => {}
  Element.prototype.scrollTo = () => {}
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never
})

afterEach(() => {
  document.body.replaceChildren()
  localStorage.clear()
})

const button = (name: string | RegExp, root: ParentNode = document.body) =>
  [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => {
    const label = b.getAttribute('aria-label') ?? b.title ?? ''
    const text = b.textContent?.trim() ?? ''
    return typeof name === 'string'
      ? label === name || text === name
      : name.test(label) || name.test(text)
  })

/** the picker, open, with what it picked */
async function openPicker() {
  const picked: (StyleChoice | undefined)[] = []
  render(StylePicker, {
    service: testPickerService(),
    locale: 'en',
    docKind: 'design',
    // every test style has as many templates: the catalogue's order
    counts: new Map(testCards().map((c) => [c.id, 1])),
    onPick: (choice: StyleChoice | undefined) => picked.push(choice),
    onClose: () => {},
  })
  await vi.waitFor(() => expect(document.querySelector('[data-style-card]')).toBeTruthy())
  return { picker: document.querySelector<HTMLElement>('[data-style-picker]')!, picked }
}

const settle = async () => {
  for (let i = 0; i < 5; i++) {
    await tick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  flushSync()
}

describe('style pictures', () => {
  it('person pictures are never square-cropped', () => {
    const { container } = render(StylePictures, {
      pictures: ['ink-wash--still', 'ink-wash--scene', 'ink-wash--person'],
      url: (name: string) => `/thumb/${name}.webp`,
    })
    const boxes = [...container.querySelectorAll<HTMLElement>('[data-picture]')]
    expect(boxes.map((b) => b.dataset.picture)).toEqual(['still', 'scene', 'person'])
    for (const box of boxes) {
      // every picture keeps its own 3:2 and is drawn whole
      expect(box.style.aspectRatio).toBe('3 / 2')
      expect(box.querySelector('img')!.style.objectFit).toBe('contain')
    }
  })
})

describe('style picker', () => {
  it('the picker searches, filters and lists styles like one', async () => {
    const { picker } = await openPicker()
    const names = () =>
      [...picker.querySelectorAll<HTMLElement>('[data-style-card]')].map((c) => c.dataset.styleCard)
    // More styles like this
    picker.querySelector<HTMLButtonElement>('[data-style-card="woodcut"] [data-similar]')!.click()
    await settle()
    expect(names()).not.toContain('woodcut')
    expect(names().length).toBeGreaterThan(0)
    button('Back', picker)!.click()
    await settle()
    // a category
    button('Printmaking', picker)!.click()
    await settle()
    expect(names()).toEqual(['woodcut', 'risograph'])
    // and one of its sub-categories
    button('Screen', picker)!.click()
    await settle()
    expect(names()).toEqual(['risograph'])
    button('Printmaking', picker)!.click()
    await settle()
    // search, on top of the category
    const input = picker.querySelector<HTMLInputElement>('input[type="search"]')!
    input.value = 'zine'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.waitFor(() => expect(names()).toEqual(['risograph']))
    // a favourite is listed under Favorites
    input.value = ''
    input.dispatchEvent(new Event('input', { bubbles: true }))
    button('All styles', picker)!.click()
    await settle()
    picker.querySelector<HTMLButtonElement>('[data-style-card="memphis"] [data-favourite]')!.click()
    await settle()
    button('Favorites', picker)!.click()
    await settle()
    expect(names()).toEqual(['memphis'])
    // Not sure?: three rounds, then results
    button('Not sure?', picker)!.click()
    await settle()
    for (let i = 0; i < 3; i++) {
      picker.querySelector<HTMLButtonElement>('[data-round-side="b"]')!.click()
      await settle()
    }
    expect(picker.querySelector('[data-style-round]')).toBeNull()
    expect(names().slice(0, 3)).toEqual(['oil-painting', 'risograph', 'memphis'])
  })
})

describe('style lightbox', () => {
  it('the magnifier opens the full-size pictures without choosing the style', async () => {
    const { picker, picked } = await openPicker()
    button('All styles', picker)!.click()
    await settle()
    const card = picker.querySelector<HTMLElement>('[data-style-card="ink-wash"]')!
    const zooms = [...card.querySelectorAll<HTMLButtonElement>('[data-zoom]')]
    expect(zooms).toHaveLength(3)
    zooms[1]!.click()
    await settle()
    const box = document.querySelector<HTMLElement>('[data-style-lightbox]')!
    expect(box.getAttribute('role')).toBe('dialog')
    expect(box.textContent).toContain('Ink wash')
    const img = () => box.querySelector('img')!
    // the full picture, drawn whole at 3:2
    expect(img().getAttribute('src')).toBe('/pictures/ink-wash--scene.webp')
    expect(img().style.objectFit).toBe('contain')
    expect(picked).toEqual([])
    // next and previous go round the style's pictures
    button('Next picture', box)!.click()
    flushSync()
    expect(img().getAttribute('src')).toBe('/pictures/ink-wash--person.webp')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    flushSync()
    expect(img().getAttribute('src')).toBe('/pictures/ink-wash--still.webp')
    button('Previous picture', box)!.click()
    flushSync()
    expect(img().getAttribute('src')).toBe('/pictures/ink-wash--person.webp')
    // Escape closes the lightbox, not the picker
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    flushSync()
    expect(document.querySelector('[data-style-lightbox]')).toBeNull()
    expect(document.querySelector('[data-style-picker]')).toBeTruthy()
    // Choose this style picks it
    card.querySelector<HTMLButtonElement>('[data-zoom]')!.click()
    await settle()
    button(
      'Choose this style',
      document.querySelector<HTMLElement>('[data-style-lightbox]')!,
    )!.click()
    await settle()
    expect(document.querySelector('[data-style-lightbox]')).toBeNull()
    expect(picked).toEqual([expect.objectContaining({ id: 'ink-wash' })])
  })
})
