// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Style panel, the picker and a document created in a style (docs/spec/editors.md,
// Style panel and picker), through the mounted editor with stand-ins for stylepick.
import { render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { mountEditor, type ArtboardEditorContext } from '../mount'
import { editor } from '../store/editorStore.svelte'
import { createImage, createText } from '../utils/factory'
import type { ImageElement, Template, TextElement } from '../types'
import type { PictureLibrary } from '../components/config'
import StylePictures from './StylePictures.svelte'
import { testPickerService, testStyleService } from './test-picker'
import { STYLE_ITEMS } from '../types'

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

let dispose: (() => void) | undefined
afterEach(() => {
  dispose?.()
  dispose = undefined
  document.body.replaceChildren()
  localStorage.clear()
})

/** fonts and measuring stay out of jsdom */
const quiet = { loadFonts: async () => {}, measurer: async () => undefined }

async function open(context: Partial<ArtboardEditorContext> = {}) {
  const host = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(host, {
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    exportFile: vi.fn(),
    ...context,
  } as unknown as ArtboardEditorContext)
  dispose = () => handle.dispose()
  if (editor.styleService) editor.setStyleService(editor.styleService, quiet)
  flushSync()
  const button = (name: string | RegExp, root: ParentNode = document.body) =>
    [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => {
      const label = b.getAttribute('aria-label') ?? b.title ?? ''
      const text = b.textContent?.trim() ?? ''
      return typeof name === 'string'
        ? label === name || text === name
        : name.test(label) || name.test(text)
    })
  /** the Style panel, open */
  const panel = () => {
    editor.activePanel = 'style'
    flushSync()
  }
  return { host, button, panel }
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

describe('Style panel', () => {
  it('the Style panel is hidden without a picker service', async () => {
    const { button } = await open({ styles: testStyleService() })
    expect(button('Templates')).toBeTruthy()
    expect(button('Style')).toBeUndefined()
    dispose!()
    const again = await open({ stylePicker: testPickerService() })
    // the picker alone is not enough either: the engine applies what it picks
    expect(again.button('Style')).toBeUndefined()
    dispose!()
    const both = await open({ styles: testStyleService(), stylePicker: testPickerService() })
    expect(both.button('Style')).toBeTruthy()
  })

  it('the Style panel shows the current style and its eleven items', async () => {
    const { host, panel } = await open({
      styles: testStyleService(),
      stylePicker: testPickerService(),
    })
    panel()
    // As designed: only Choose a style
    expect(host.querySelector('[data-current-style]')!.textContent).toContain('As designed')
    expect(host.querySelector('[data-style-items]')).toBeNull()
    await editor.applyStyle('woodcut')
    await settle()
    const current = host.querySelector<HTMLElement>('[data-current-style]')!
    expect(current.dataset.currentStyle).toBe('woodcut')
    expect(current.textContent).toContain('Woodcut')
    expect(
      [...current.querySelectorAll<HTMLElement>('[data-picture]')].map((p) => p.dataset.picture),
    ).toEqual(['still', 'scene'])
    const items = [...host.querySelectorAll<HTMLElement>('[data-style-item]')]
    expect(items.map((i) => i.dataset.styleItem)).toEqual([...STYLE_ITEMS])
    // each with its option's name; nothing tuned yet
    expect(items[1]!.querySelector('[data-option]')!.textContent).toBe('fonts A')
    expect(host.querySelector('[data-tuned]')).toBeNull()
    // the style can be kept among the favourites as it is
    expect(host.querySelector('[data-favourite-style]')!.textContent).toContain('Add to favorites')
  })

  it('fine-tune applies an option to the current style in one undo step', async () => {
    const { button, host, panel } = await open({
      styles: testStyleService(),
      stylePicker: testPickerService(),
    })
    editor.addElements([createText({ id: 'title', text: 'Hello' })])
    await editor.applyStyle('memphis')
    panel()
    await settle()
    const fonts = host.querySelector<HTMLElement>('[data-style-item="fonts"]')!
    fonts.querySelector('button')!.click()
    flushSync()
    const options = [...fonts.querySelectorAll<HTMLButtonElement>('[data-style-option]')]
    // best fit first, the current one marked
    expect(options.map((o) => o.dataset.styleOption)).toEqual(['fonts-a', 'fonts-b', 'fonts-c'])
    expect(options[0]!.getAttribute('aria-pressed')).toBe('true')
    const before = editor.doc
    const history = editor.past.length
    options[2]!.click()
    await settle()
    expect(editor.doc.style).toMatchObject({ id: 'memphis', items: { fonts: 'fonts-c' } })
    expect(editor.doc.pages[0]!.elements[0]).toMatchObject({ fontFamily: 'memphis fonts-c' })
    expect(editor.past.length).toBe(history + 1)
    // marked as tuned, and it can be kept among the favourites with its tuned items
    expect(fonts.querySelector('[data-tuned]')).toBeTruthy()
    const favourite = host.querySelector<HTMLButtonElement>('[data-favourite-style]')!
    favourite.click()
    flushSync()
    expect(JSON.parse(localStorage.getItem('gladoffice-style-favourites')!)).toEqual([
      { key: 'memphis|fonts=fonts-c', id: 'memphis', items: { fonts: 'fonts-c' } },
    ])
    expect(favourite.textContent).toContain('Remove from favorites')
    // the picker lists it under Favorites with its badge; the plain style is not starred
    button('Change style')!.click()
    await vi.waitFor(() => expect(document.querySelector('[data-style-card]')).toBeTruthy())
    const picker = document.querySelector<HTMLElement>('[data-style-picker]')!
    expect(button('My styles', picker)).toBeUndefined()
    button('Favorites', picker)!.click()
    await settle()
    const cards = [...picker.querySelectorAll<HTMLElement>('[data-style-card]')]
    expect(cards.map((c) => c.dataset.styleCard)).toEqual(['memphis'])
    expect(cards[0]!.querySelector('[data-tuned-badge]')!.getAttribute('title')).toBe('fonts C')
    expect(cards[0]!.querySelector('[data-favourite]')!.getAttribute('aria-pressed')).toBe('true')
    button('Close', picker)!.click()
    flushSync()
    editor.undo()
    expect(editor.doc).toBe(before)
  })

  it('choosing a style in the picker applies it to the whole document', async () => {
    const { button, host, panel } = await open({
      styles: testStyleService(),
      stylePicker: testPickerService(),
    })
    editor.addElements([createText({ id: 'one', text: 'One' })])
    editor.addPage()
    editor.addElements([createText({ id: 'two', text: 'Two' })])
    panel()
    button('Choose a style')!.click()
    await vi.waitFor(() => expect(document.querySelector('[data-style-card]')).toBeTruthy())
    const picker = document.querySelector<HTMLElement>('[data-style-picker]')!
    // recommendations first; a card's More like this lists its neighbours
    expect(picker.querySelectorAll('[data-style-card]').length).toBeGreaterThan(0)
    const history = editor.past.length
    button('Risograph', picker)!.click()
    await settle()
    expect(document.querySelector('[data-style-picker]')).toBeNull()
    expect(editor.doc.style?.id).toBe('risograph')
    const fonts = editor.doc.pages.flatMap((p) =>
      p.elements.flatMap((el) => (el.type === 'text' ? [el.fontFamily] : [])),
    )
    expect(fonts).toEqual(['risograph fonts-a', 'risograph fonts-a'])
    expect(editor.past.length).toBe(history + 1)
    expect(JSON.parse(localStorage.getItem('gladoffice-style-recent')!)).toEqual(['risograph'])
    expect(host.querySelector<HTMLElement>('[data-current-style]')!.dataset.currentStyle).toBe(
      'risograph',
    )
  })

  it('the picker searches, filters and lists styles like one', async () => {
    const { button, panel } = await open({
      styles: testStyleService(),
      stylePicker: testPickerService(),
    })
    panel()
    button('Choose a style')!.click()
    await vi.waitFor(() => expect(document.querySelector('[data-style-card]')).toBeTruthy())
    const picker = document.querySelector<HTMLElement>('[data-style-picker]')!
    const names = () =>
      [...picker.querySelectorAll<HTMLElement>('[data-style-card]')].map((c) => c.dataset.styleCard)
    // More like this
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

describe('As designed', () => {
  const poster = () =>
    ({
      id: 't1',
      name: 'Poster',
      category: 'poster',
      width: 800,
      height: 1000,
      tags: [],
      palette: [],
      pages: [
        {
          id: 'p',
          background: '#fdf6e3',
          elements: [
            createText({ id: 'x', role: 'title', text: 'Sample', fontFamily: 'Template Serif' }),
          ],
        },
      ],
    }) as unknown as Template

  /** the picker, open from the Style panel */
  async function picker() {
    document.querySelector<HTMLButtonElement>('[data-change-style]')!.click()
    await vi.waitFor(() => expect(document.querySelector('[data-style-card]')).toBeTruthy())
    return document.querySelector<HTMLElement>('[data-style-picker]')!
  }

  it('as designed re-applies the source template keeping content in one undo step', async () => {
    const load = vi.fn(async () => poster())
    const { host, panel } = await open({
      template: 't1',
      templates: { index: [], loadCategory: async () => [], load },
      styles: testStyleService(),
      stylePicker: testPickerService(),
    })
    expect(editor.doc.template).toBe('t1')
    // the user's own words, then a style
    const id = editor.doc.pages[0]!.elements[0]!.id
    editor.updateElements([id], { text: 'Jazz night' } as Partial<TextElement>)
    await editor.applyStyle('woodcut')
    panel()
    await settle()
    const styled = editor.doc
    const history = editor.past.length
    const view = await picker()
    const choice = view.querySelector<HTMLButtonElement>('[data-as-designed]')!
    expect(choice.getAttribute('aria-disabled')).toBeNull()
    expect(choice.getAttribute('aria-pressed')).toBe('false')
    choice.click()
    await vi.waitFor(() => expect(editor.doc.style).toBeUndefined())
    expect(document.querySelector('[data-style-picker]')).toBeNull()
    // the content stays; the look is the template's again
    const text = editor.doc.pages[0]!.elements.find((el) => el.type === 'text') as TextElement
    expect(text).toMatchObject({ text: 'Jazz night', fontFamily: 'Template Serif' })
    expect(editor.doc.pages[0]!.background).toBe('#fdf6e3')
    expect(editor.doc.template).toBe('t1')
    expect(load).toHaveBeenLastCalledWith('t1', 'en')
    expect(editor.past.length).toBe(history + 1)
    expect(host.querySelector<HTMLElement>('[data-current-style]')!.dataset.currentStyle).toBe('')
    editor.undo()
    expect(editor.doc).toBe(styled)
    // on a document without a style it is the current choice
    editor.redo()
    await settle()
    const again = await picker()
    expect(again.querySelector('[data-as-designed]')!.getAttribute('aria-pressed')).toBe('true')
  })

  it('as designed is disabled without a source template', async () => {
    const { button, panel } = await open({
      blank: { width: 500, height: 500 },
      styles: testStyleService(),
      stylePicker: testPickerService(),
    })
    editor.addElements([createText({ id: 'one', text: 'One' })])
    await editor.applyStyle('memphis')
    panel()
    await settle()
    const history = editor.past.length
    button('Change style')!.click()
    await vi.waitFor(() => expect(document.querySelector('[data-style-card]')).toBeTruthy())
    const view = document.querySelector<HTMLElement>('[data-style-picker]')!
    const choice = view.querySelector<HTMLButtonElement>('[data-as-designed]')!
    expect(choice.getAttribute('aria-disabled')).toBe('true')
    expect(choice.title).toMatch(/not made from a template/)
    choice.click()
    await settle()
    // nothing happens: the picker stays and so does the style
    expect(document.querySelector('[data-style-picker]')).toBeTruthy()
    expect(editor.doc.style?.id).toBe('memphis')
    expect(editor.past.length).toBe(history)
  })
})

describe('style lightbox', () => {
  it('the magnifier opens the full-size pictures without choosing the style', async () => {
    const { button, panel } = await open({
      styles: testStyleService(),
      stylePicker: testPickerService(),
    })
    panel()
    button('Choose a style')!.click()
    await vi.waitFor(() => expect(document.querySelector('[data-style-card]')).toBeTruthy())
    const picker = document.querySelector<HTMLElement>('[data-style-picker]')!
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
    expect(editor.doc.style).toBeUndefined()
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
    expect(document.querySelector('[data-style-picker]')).toBeNull()
    expect(editor.doc.style?.id).toBe('ink-wash')
    // the Style panel's pictures have it too, without a choice
    document.querySelector<HTMLButtonElement>('[data-current-style] [data-zoom]')!.click()
    await settle()
    const own = document.querySelector<HTMLElement>('[data-style-lightbox]')!
    expect(button('Choose this style', own)).toBeUndefined()
    button('Close', own)!.click()
    flushSync()
    expect(document.querySelector('[data-style-lightbox]')).toBeNull()
  })
})

describe('creating in a style', () => {
  it('a template opened with a style starts in that style', async () => {
    const template = {
      id: 't1',
      name: 'Poster',
      category: 'poster',
      width: 800,
      height: 1000,
      tags: [],
      palette: [],
      pages: [{ id: 'p', elements: [createText({ id: 'x', text: 'Hi' })] }],
    } as unknown as Template
    await open({
      template: 't1',
      templates: { index: [], loadCategory: async () => [], load: async () => template },
      styles: testStyleService(),
      style: { id: 'swiss-grid', items: { fonts: 'fonts-b' } },
    })
    expect(editor.doc.style).toMatchObject({ id: 'swiss-grid', items: { fonts: 'fonts-b' } })
    expect(editor.doc.pages[0]!.elements[0]).toMatchObject({ fontFamily: 'swiss-grid fonts-b' })
    // nothing to undo: the document starts so
    expect(editor.past).toHaveLength(0)
    dispose!()
    // a blank one too; an unknown style opens as designed
    await open({
      blank: { width: 500, height: 500 },
      styles: testStyleService(),
      style: { id: 'memphis' },
    })
    expect(editor.doc.style?.id).toBe('memphis')
    dispose!()
    await open({
      blank: { width: 500, height: 500 },
      styles: testStyleService(),
      style: { id: 'nope' },
    })
    expect(editor.doc.style).toBeUndefined()
  })

  it('a template opened with a style gets pictures ranked for that style', async () => {
    const dataUrl = (name: string) => `data:image/svg+xml,<svg data-name="${name}"/>`
    const template = {
      id: 't2',
      name: 'Menu',
      category: 'poster',
      width: 800,
      height: 1000,
      tags: [],
      palette: [],
      styles: ['art-deco'],
      pages: [
        {
          id: 'p',
          elements: [
            createImage({
              id: 'hero',
              role: 'picture',
              src: dataUrl('own.webp'),
              picture: 'own.webp',
              width: 800,
              height: 500,
            }),
            createImage({
              id: 'logo',
              role: 'logo',
              src: dataUrl('logo.webp'),
              picture: 'logo.webp',
            }),
          ],
        },
      ],
    } as unknown as Template
    const asked: unknown[] = []
    const pictures: PictureLibrary = {
      async choose(slots, style, options) {
        asked.push({ slots, style, seed: options.seed, similar: options.similar?.('swiss-grid') })
        return slots.map(() => ({
          name: 'woodcut--still.webp',
          aspect: 1.5,
          textSide: 'left',
          thumb: true,
        }))
      },
      candidates: async () => [],
      url: dataUrl,
    }
    await open({
      template: 't2',
      templates: { index: [], loadCategory: async () => [], load: async () => template, pictures },
      styles: testStyleService(),
      stylePicker: testPickerService(),
      style: { id: 'swiss-grid' },
    })
    expect(asked).toEqual([
      {
        slots: [{ width: 800, height: 500, picture: 'own.webp', styles: ['art-deco'] }],
        style: 'swiss-grid',
        seed: 't2',
        similar: expect.any(Array),
      },
    ])
    const [hero, logo] = editor.doc.pages[0]!.elements as ImageElement[]
    expect(hero).toMatchObject({
      src: dataUrl('woodcut--still.webp'),
      picture: 'woodcut--still.webp',
      naturalAspect: 1.5,
    })
    expect(logo!.picture).toBe('logo.webp')
    expect(editor.doc.style?.id).toBe('swiss-grid')
    expect(editor.past).toHaveLength(0)
    dispose!()
    // a library that cannot load leaves the pictures as designed
    await open({
      template: 't2',
      templates: {
        index: [],
        loadCategory: async () => [],
        load: async () => template,
        pictures: { ...pictures, choose: async () => Promise.reject(new Error('offline')) },
      },
      styles: testStyleService(),
      style: { id: 'swiss-grid' },
    })
    expect((editor.doc.pages[0]!.elements[0] as ImageElement).picture).toBe('own.webp')
    expect(editor.doc.style?.id).toBe('swiss-grid')
  })
})
