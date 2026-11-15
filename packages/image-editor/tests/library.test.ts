// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The picture library in the picture editor (docs/spec/image-editor.md, Picture library): the
// library browser over a stand-in for the templates package's library module, Insert from
// picture library (Image menu) and Open from picture library (the Picture tab's File menu).
import { fireEvent, render } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import ImageEditor from '../src/ImageEditor.svelte'
import { library } from '../src/packs/library'
import type { BrowseHit, BrowseOptions } from '../src/library/source'
import { mountEditor, solid, stubBrowser } from './harness'

const hits: BrowseHit[] = Array.from({ length: 150 }, (_, i) => ({
  name: `p${String(i).padStart(3, '0')}.webp`,
  aspect: i % 3 === 0 ? 0.75 : 1.5,
  textSide: 'none',
  thumb: i % 2 === 0,
  kind: i < 100 ? 'picture' : 'texture',
  subject: i % 2 ? 'food/drinks' : 'nature/flowers',
  styles: ['woodcut'],
  colours: i % 5 ? ['blue'] : ['red', 'white'],
  cutout: i % 7 === 0,
}))

const browse = vi.fn(async (options: BrowseOptions) => {
  const list = hits.filter(
    (hit) =>
      (!options.kinds || options.kinds.includes(hit.kind)) &&
      (!options.orientation || (options.orientation === 'portrait') === hit.aspect < 0.9) &&
      (!options.colour || hit.colours.includes(options.colour)) &&
      (!options.cutout || hit.cutout) &&
      (!options.query || options.query === 'Food and drink' ? true : hit.name.includes(options.query)),
  )
  return { total: list.length, pictures: list.slice(options.offset, options.offset + options.n) }
})

const NAMES: Record<string, Record<string, string>> = {
  en: { food: 'Food and drink', nature: 'Nature', 'food/drinks': 'Drinks', 'nature/flowers': 'Flowers', woodcut: 'Woodcut' },
  de: { food: 'Essen und Trinken', nature: 'Natur', 'food/drinks': 'Getränke', 'nature/flowers': 'Blumen', woodcut: 'Holzschnitt' },
}
const fake = {
  browsePictures: browse,
  pictureNames: vi.fn(async (lang: string) => {
    const names = NAMES[lang] ?? NAMES.en!
    return {
      groups: [
        { id: 'nature', name: names.nature! },
        { id: 'food', name: names.food! },
      ],
      subject: (id: string) => names[id],
      style: (id: string) => names[id],
    }
  }),
  pictureSentence: vi.fn(async () => 'a glass of lemonade on a table'),
  pictureLibrary: { url: (name: string, o?: { thumb?: boolean }) => `https://pictures.test/${o?.thumb ? 'thumb/' : ''}${name}` },
}

vi.mock('../src/library/source', async (original) => ({
  ...(await original<typeof import('../src/library/source')>()),
  loadLibrary: async () => fake,
}))

// the chosen picture, decoded: 80 × 60 red
vi.mock('../src/codec', async (original) => ({
  ...(await original<typeof import('../src/codec')>()),
  decode: vi.fn(async () => ({ pixels: solid(80, 60, [255, 0, 0, 255]) })),
}))

beforeEach(() => {
  stubBrowser()
  browse.mockClear()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** Image menu › Insert from picture library, until the browser shows its first page */
async function openBrowser($: (selector: string) => HTMLElement | null) {
  await fireEvent.click($('[data-pe-image-menu]')!)
  await fireEvent.click($('[data-pe-command-libraryInsert]')!)
  await vi.waitFor(() => expect($('[data-pe-library-item]')).toBeTruthy())
}
const items = ($: (selector: string) => HTMLElement | null) =>
  [...$('[data-pe-library-grid]')!.querySelectorAll<HTMLElement>('[data-pe-library-item]')]
const lastOptions = () => browse.mock.calls.at(-1)![0]

describe('the library browser', () => {
  it('the library browser filters by kind, orientation, colour and transparent background', async () => {
    const { $ } = mountEditor({ packs: [library] })
    await openBrowser($)
    expect(lastOptions()).toEqual({ offset: 0, n: 60 })
    const kind = $<HTMLSelectElement>('[data-pe-library-kind]')!
    expect([...kind.options].map((o) => o.text)).toEqual([
      'All',
      'Images',
      'Textures',
      'Patterns',
      'Graphics',
      'Decorations',
      'Logos and icons',
    ])
    await fireEvent.change(kind, { target: { value: 'texture' } })
    await vi.waitFor(() => expect(lastOptions()).toMatchObject({ kinds: ['texture'] }))
    await vi.waitFor(() => expect(items($)).toHaveLength(50))
    await fireEvent.change($('[data-pe-library-orientation]')!, { target: { value: 'portrait' } })
    await vi.waitFor(() => expect(lastOptions()).toMatchObject({ kinds: ['texture'], orientation: 'portrait' }))
    expect($('[data-pe-library]')!.querySelectorAll('[data-pe-library-colour]')).toHaveLength(12)
    await fireEvent.click($('[data-pe-library-colour="red"]')!)
    expect($('[data-pe-library-colour="red"]')!.getAttribute('aria-pressed')).toBe('true')
    await vi.waitFor(() => expect(lastOptions()).toMatchObject({ colour: 'red' }))
    await fireEvent.click($('[data-pe-library-cutout]')!)
    await vi.waitFor(() =>
      expect(lastOptions()).toEqual({ kinds: ['texture'], orientation: 'portrait', colour: 'red', cutout: true, offset: 0, n: 60 }),
    )
    await vi.waitFor(() => expect(items($).map((item) => item.dataset.peLibraryItem)).toEqual(['p105.webp']))
    // nothing left: the empty state
    await fireEvent.input($('[data-pe-library-search]')!, { target: { value: 'nothing' } })
    await vi.waitFor(() => expect($('[data-pe-library-empty]')?.textContent).toBe('No images match'))
    // a second click on a swatch takes its colour off
    await fireEvent.click($('[data-pe-library-colour="red"]')!)
    await vi.waitFor(() => expect(lastOptions().colour).toBeUndefined())
    // Close leaves
    await fireEvent.click($('[data-pe-library-close]')!)
    expect($('[data-pe-library]')).toBeNull()
  })

  it('a subject chip searches that subject', async () => {
    const { $ } = mountEditor({ packs: [library] })
    await openBrowser($)
    const chips = [...$('[data-pe-library]')!.querySelectorAll<HTMLElement>('[data-pe-library-subject]')]
    expect(chips.map((chip) => chip.textContent)).toEqual(['Nature', 'Food and drink'])
    await fireEvent.click($('[data-pe-library-subject="food"]')!)
    expect($<HTMLInputElement>('[data-pe-library-search]')!.value).toBe('Food and drink')
    await vi.waitFor(() => expect(lastOptions()).toMatchObject({ query: 'Food and drink', lang: 'en' }))
    // the text box searches after a pause in typing
    const box = $<HTMLInputElement>('[data-pe-library-search]')!
    await fireEvent.input(box, { target: { value: 'p14' } })
    await vi.waitFor(() => expect(lastOptions()).toMatchObject({ query: 'p14' }))
  })

  it("a picture's title is its subject and style in the interface language", async () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    const result = render(ImageEditor, { props: { doc, lang: () => 'de', packs: [library] } })
    const root = result.container.querySelector<HTMLElement>('[data-image-editor]')!
    const $ = (selector: string) => root.querySelector<HTMLElement>(selector)
    await openBrowser($)
    expect(fake.pictureNames).toHaveBeenLastCalledWith('de')
    const [first, second] = items($)
    expect(first!.getAttribute('aria-label')).toBe('Blumen · Holzschnitt')
    expect(second!.getAttribute('aria-label')).toBe('Getränke · Holzschnitt')
    expect(first!.querySelector('img')!.getAttribute('src')).toBe('https://pictures.test/thumb/p000.webp')
    expect(second!.querySelector('img')!.getAttribute('src')).toBe('https://pictures.test/p001.webp')
    // the tooltip: the English subject sentence, read when it is first needed
    await fireEvent.pointerEnter(first!)
    await vi.waitFor(() => expect(first!.title).toBe('a glass of lemonade on a table'))
  })

  it('the library browser shows 60 pictures and more as it scrolls', async () => {
    const { $ } = mountEditor({ packs: [library] })
    await openBrowser($)
    expect(items($)).toHaveLength(60)
    const grid = $('[data-pe-library-grid]')!
    await fireEvent.scroll(grid)
    await vi.waitFor(() => expect(items($)).toHaveLength(120))
    expect(lastOptions()).toMatchObject({ offset: 60, n: 60 })
    await fireEvent.scroll(grid)
    await vi.waitFor(() => expect(items($)).toHaveLength(150))
    const calls = browse.mock.calls.length
    await fireEvent.scroll(grid)
    expect(browse.mock.calls.length).toBe(calls)
    // a fixed order: page after page
    expect(items($).map((item) => item.dataset.peLibraryItem)).toEqual(hits.map((hit) => hit.name))
  })
})

describe('insert and open', () => {
  it('insert from the picture library adds a fitted layer as one undo step and chooses Move', async () => {
    const { $, doc } = mountEditor({ packs: [library] })
    await openBrowser($)
    const steps = doc.history.steps.length
    await fireEvent.click(items($)[1]!)
    await vi.waitFor(() => expect(doc.layers).toHaveLength(2))
    expect($('[data-pe-library]')).toBeNull()
    const layer = doc.layers[1]!
    expect(layer.name).toBe('Drinks · Woodcut')
    expect(doc.active).toBe(1)
    // 80 × 60 scaled down into the 40 × 30 picture
    expect([layer.pixels.width, layer.pixels.height]).toEqual([40, 30])
    expect([...layer.pixels.data.subarray(0, 4)]).toEqual([255, 0, 0, 255])
    expect(doc.history.steps).toHaveLength(steps + 1)
    expect(doc.history.steps.at(-1)!.label).toBe('libraryInsert')
    await vi.waitFor(() =>
      expect($('[data-pe-tool][aria-pressed="true"]')!.getAttribute('data-pe-tool')).toBe('move'),
    )
    doc.undo()
    expect(doc.layers).toHaveLength(1)
  })

  it('open from the picture library opens the picture as a new document', async () => {
    const bytes = new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4])
    const fetched: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      fetched.push(url)
      return { ok: true, blob: async () => new Blob([bytes], { type: 'image/webp' }) }
    })
    for (const name of ['showPopover', 'hidePopover'] as const)
      Object.defineProperty(HTMLElement.prototype, name, { configurable: true, value() {} })
    const openNew = vi.fn()
    const { mountEditor: mountTab } = await import('../src/shell.svelte')
    const container = document.createElement('div')
    document.body.append(container)
    const handle = await mountTab(container, {
      lang: 'en',
      platform: {} as never,
      onDirty() {},
      onTitle() {},
      request() {},
      openNew,
      exportFile: async () => false,
    })
    // File › Open from picture library (beside the shared rows)
    const row = await vi.waitFor(() => {
      const found = [...container.querySelectorAll<HTMLElement>('.gladoffice-file-menu-panel button')].find(
        (button) => button.textContent?.trim() === 'Open from image library',
      )
      expect(found).toBeTruthy()
      return found!
    })
    await fireEvent.click(row)
    const $ = (selector: string) => container.querySelector<HTMLElement>(selector)
    await vi.waitFor(() => expect($('[data-pe-library-item]')).toBeTruthy())
    expect($('[data-pe-library] h3')!.textContent).toBe('Open from image library')
    await fireEvent.click($('[data-pe-library-item="p002.webp"]')!)
    await vi.waitFor(() => expect(openNew).toHaveBeenCalledOnce())
    expect(fetched).toEqual(['https://pictures.test/p002.webp'])
    const [file] = openNew.mock.calls[0]!
    expect(file).toMatchObject({ name: 'p002.webp', mimeType: 'image/webp' })
    expect([...file.bytes]).toEqual([...bytes])
    await vi.waitFor(() => expect($('[data-pe-library]')).toBeNull())
    handle.dispose()
    container.remove()
  })

  it('a new image with the library template opens the browser and the choice becomes its image', async () => {
    const bytes = new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4])
    vi.stubGlobal('fetch', async () => ({ ok: true, blob: async () => new Blob([bytes], { type: 'image/webp' }) }))
    for (const name of ['showPopover', 'hidePopover'] as const)
      Object.defineProperty(HTMLElement.prototype, name, { configurable: true, value() {} })
    const openNew = vi.fn()
    const titles: string[] = []
    const dirty: boolean[] = []
    const { mountEditor: mountTab, LIBRARY_TEMPLATE } = await import('../src/shell.svelte')
    expect(LIBRARY_TEMPLATE).toBe('library')
    const container = document.createElement('div')
    document.body.append(container)
    const handle = await mountTab(container, {
      lang: 'en',
      platform: {} as never,
      template: LIBRARY_TEMPLATE,
      onDirty: (value) => dirty.push(value),
      onTitle: (title) => titles.push(title),
      request() {},
      openNew,
      exportFile: async () => false,
    })
    const $ = (selector: string) => container.querySelector<HTMLElement>(selector)
    // the browser opens by itself, in its Open mode
    await vi.waitFor(() => expect($('[data-pe-library-item]')).toBeTruthy())
    expect($('[data-pe-library] h3')!.textContent).toBe('Open from image library')
    await fireEvent.click($('[data-pe-library-item="p002.webp"]')!)
    await vi.waitFor(() => expect($('[data-pe-library]')).toBeNull())
    // this tab's image now: at its own size, named after it, unsaved; no new tab, no start card
    expect(openNew).not.toHaveBeenCalled()
    // a WebP only where the browser writes it, else beside it as PNG (jsdom writes none)
    expect(titles.at(-1)).toBe('p002.png')
    expect(dirty.at(-1)).toBe(true)
    await vi.waitFor(() => expect($('[data-pe-start]')).toBeNull())
    handle.dispose()
    container.remove()
  })
})
