// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The image library in the image editor (docs/spec/image-editor.md, Image library): the
// library browser over a stand-in for the templates package's library module, Insert from
// image library (Image menu) and New from image library (the shell's File menu offer).
import { fireEvent, render } from '@testing-library/svelte'
import type {} from '@gladoffice/ui/file-menu-host'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import ImageEditor from '../src/ImageEditor.svelte'
import { library } from '../src/packs/library'
import type { BrowseHit, BrowseOptions } from '../src/library/source'
import { ofPictureType } from '@gladoffice/templates/picture-records'
import { clickMenu, mountEditor, solid, stubBrowser } from './harness'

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

/** each stand-in picture's form and medium, for the real Type matcher: photo, watercolour, unknown, 3D */
const made = (name: string) =>
  [
    { form: 'photo' },
    { form: 'illustration', medium: 'watercolour' },
    { form: 'illustration' },
    { form: 'illustration', medium: '3d-render' },
  ][Number(name.slice(1, 4)) % 4]!

const browse = vi.fn(async (options: BrowseOptions) => {
  let list = hits.filter(
    (hit) =>
      (!options.type || ofPictureType(options.type, made(hit.name).form, made(hit.name).medium)) &&
      (!options.kinds || options.kinds.includes(hit.kind)) &&
      (!options.orientation || (options.orientation === 'portrait') === hit.aspect < 0.9) &&
      (!options.colour || hit.colours.includes(options.colour)) &&
      (!options.cutout || hit.cutout) &&
      (!options.query || options.query === 'Food and drink'
        ? true
        : hit.name.includes(options.query)),
  )
  // every group's count without the group, as browsePictures counts them
  const groups: Record<string, number> = {}
  for (const hit of list)
    groups[hit.subject!.split('/')[0]!] = (groups[hit.subject!.split('/')[0]!] ?? 0) + 1
  if (options.group) list = list.filter((hit) => hit.subject!.startsWith(`${options.group}/`))
  return {
    total: list.length,
    groups,
    pictures: list.slice(options.offset, options.offset + options.n),
  }
})

const NAMES: Record<string, Record<string, string>> = {
  en: {
    food: 'Food and drink',
    nature: 'Nature',
    'food/drinks': 'Drinks',
    'nature/flowers': 'Flowers',
    woodcut: 'Woodcut',
  },
  de: {
    food: 'Essen und Trinken',
    nature: 'Natur',
    'food/drinks': 'Getränke',
    'nature/flowers': 'Blumen',
    woodcut: 'Holzschnitt',
  },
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
  pictureLibrary: {
    url: (name: string, o?: { thumb?: boolean }) =>
      `https://pictures.test/${o?.thumb ? 'thumb/' : ''}${name}`,
  },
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

/** the grid's "load more" sentinels being watched (GalleryGrid, inView) */
let sentinels: { callback: IntersectionObserverCallback; node?: Element; live: boolean }[] = []
beforeEach(() => {
  stubBrowser()
  browse.mockClear()
  sentinels = []
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      watch: (typeof sentinels)[number]
      constructor(callback: IntersectionObserverCallback) {
        this.watch = { callback, live: true }
        sentinels.push(this.watch)
      }
      observe(node: Element) {
        this.watch.node = node
      }
      unobserve() {}
      disconnect() {
        this.watch.live = false
      }
    },
  )
})
/** the grid's end comes near the viewport: its live sentinel reports it */
function nearEnd() {
  for (const watch of sentinels.filter((w) => w.live && w.node?.isConnected))
    watch.callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as never)
}
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** Image menu › Insert from image library, until the browser shows its first page */
async function openBrowser($: (selector: string) => HTMLElement | null) {
  await clickMenu($, 'image')
  await fireEvent.click($('[data-pe-command-libraryInsert]')!)
  // the browser's chunk loads on first use: the first time can take a while
  await vi.waitFor(() => expect($('[data-pe-library-item]')).toBeTruthy(), { timeout: 10_000 })
}
const items = ($: (selector: string) => HTMLElement | null) => [
  ...$('[data-pe-library-grid]')!.querySelectorAll<HTMLElement>('[data-pe-library-item]'),
]
const lastOptions = () => browse.mock.calls.at(-1)![0]
/** the gallery frame's rail: All, then the subject groups */
const rail = ($: (selector: string) => HTMLElement | null) => [
  ...$('[data-pe-library]')!.querySelectorAll<HTMLElement>(
    '[data-gallery-frame] nav .category-link',
  ),
]
/** a rail entry's name and count */
const entryText = (entry: HTMLElement) => entry.textContent!.replace(/\s+/g, ' ').trim()
/** the name of the chosen rail entry */
const current = ($: (selector: string) => HTMLElement | null) =>
  $('[data-pe-library] [data-gallery-frame] nav [aria-current="page"] .category-name')?.textContent
/** the frame's status line */
const status = ($: (selector: string) => HTMLElement | null) =>
  $('[data-pe-library] [data-testid="pe-library-status"]')!.textContent!.trim()

describe('the library browser', () => {
  it('the library browser filters by kind, orientation, colour and transparent background', async () => {
    const { $ } = mountEditor({ packs: [library] })
    await openBrowser($)
    expect(lastOptions()).toEqual({ offset: 0, n: 60 })
    const kind = $<HTMLSelectElement>('[data-pe-library-kind] select')!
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
    await fireEvent.change($('[data-pe-library-orientation] select')!, {
      target: { value: 'portrait' },
    })
    await vi.waitFor(() =>
      expect(lastOptions()).toMatchObject({ kinds: ['texture'], orientation: 'portrait' }),
    )
    expect($('[data-pe-library]')!.querySelectorAll('[data-pe-library-colour]')).toHaveLength(12)
    await fireEvent.click($('[data-pe-library-colour="red"]')!)
    expect($('[data-pe-library-colour="red"]')!.getAttribute('aria-pressed')).toBe('true')
    await vi.waitFor(() => expect(lastOptions()).toMatchObject({ colour: 'red' }))
    await fireEvent.click($('[data-pe-library-cutout] input')!)
    await vi.waitFor(() =>
      expect(lastOptions()).toEqual({
        kinds: ['texture'],
        orientation: 'portrait',
        colour: 'red',
        cutout: true,
        offset: 0,
        n: 60,
      }),
    )
    await vi.waitFor(() =>
      expect(items($).map((item) => item.dataset.peLibraryItem)).toEqual(['p105.webp']),
    )
    // nothing left: the empty state
    await fireEvent.input($('[data-pe-library-search]')!, { target: { value: 'nothing' } })
    await vi.waitFor(() =>
      expect($('[data-pe-library-empty]')?.textContent).toBe('No images match'),
    )
    // a second click on a swatch takes its colour off
    await fireEvent.click($('[data-pe-library-colour="red"]')!)
    await vi.waitFor(() => expect(lastOptions().colour).toBeUndefined())
    // Close leaves
    await fireEvent.click($('[data-pe-library-close]')!)
    await vi.waitFor(() => expect($('[data-pe-library]')).toBeNull())
  })

  it("the library browser is a modal dialog of the gallery's size", async () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal')
    const { $ } = mountEditor({ packs: [library] })
    await openBrowser($)
    const dialog = $('[data-pe-library]')!
    expect(dialog).toBeInstanceOf(HTMLDialogElement)
    expect(showModal).toHaveBeenCalledOnce()
    expect((dialog as HTMLDialogElement).open).toBe(true)
    expect(dialog.classList.contains('gallery-dialog')).toBe(true)
    // no panel of the editor around it
    expect(dialog.closest('[data-pe-dialog]')).toBeNull()
    expect(dialog.querySelector('[data-gallery-frame]')).toBeTruthy()
    expect(dialog.querySelector('h1')!.textContent).toBe('Insert from image library')
    // the subject chips are gone: the rail replaces them
    expect(dialog.querySelector('[data-pe-library-subject]')).toBeNull()
    // Escape leaves
    await fireEvent.keyDown(dialog, { key: 'Escape' })
    await vi.waitFor(() => expect($('[data-pe-library]')).toBeNull())
    // a click on the backdrop (outside the dialog's box) leaves
    await openBrowser($)
    await fireEvent.click($('[data-pe-library]')!, { clientX: -10, clientY: -10 })
    await vi.waitFor(() => expect($('[data-pe-library]')).toBeNull())
    // Close leaves
    await openBrowser($)
    await fireEvent.click($('[data-pe-library-close]')!)
    await vi.waitFor(() => expect($('[data-pe-library]')).toBeNull())
  })

  it('the library rail lists the subject groups with their counts', async () => {
    const { $ } = mountEditor({ packs: [library] })
    await openBrowser($)
    await vi.waitFor(() =>
      expect(rail($).map(entryText)).toEqual(['All 150', 'Nature 75', 'Food and drink 75']),
    )
    expect(current($)).toBe('All')
    expect($('[data-gallery-frame]')!.textContent).toContain('Categories')
    expect(status($)).toBe('150 images')
  })

  it('choosing a group keeps its pictures', async () => {
    const { $ } = mountEditor({ packs: [library] })
    await openBrowser($)
    await vi.waitFor(() => expect(rail($)).toHaveLength(3))
    await fireEvent.click(rail($)[2]!)
    await vi.waitFor(() => expect(lastOptions()).toEqual({ group: 'food', offset: 0, n: 60 }))
    await vi.waitFor(() => expect(items($)).toHaveLength(60))
    expect(
      items($).every((item) => Number(item.dataset.peLibraryItem!.slice(1, 4)) % 2 === 1),
    ).toBe(true)
    expect(current($)).toBe('Food and drink')
    expect($('[data-pe-library] h1')!.textContent).toBe('Food and drink')
    // the counts stay those of every group; All shows them all
    expect(rail($).map(entryText)).toEqual(['All 150', 'Nature 75', 'Food and drink 75'])
    expect(status($)).toBe('75 images')
    // the next page keeps the group
    nearEnd()
    await vi.waitFor(() => expect(items($)).toHaveLength(75))
    expect(lastOptions()).toMatchObject({ group: 'food', offset: 60 })
    // All again
    await fireEvent.click(rail($)[0]!)
    await vi.waitFor(() => expect(lastOptions()).toEqual({ offset: 0, n: 60 }))
    expect(current($)).toBe('All')
  })

  it('the kind, orientation, colour and transparent filters narrow the grid and the counts', async () => {
    const { $ } = mountEditor({ packs: [library] })
    await openBrowser($)
    await vi.waitFor(() => expect(rail($)).toHaveLength(3))
    await fireEvent.click(rail($)[1]!)
    await fireEvent.change($('[data-pe-library-kind] select')!, { target: { value: 'texture' } })
    await vi.waitFor(() =>
      expect(lastOptions()).toMatchObject({ group: 'nature', kinds: ['texture'] }),
    )
    // p100–p149: 25 of nature, 25 of food
    await vi.waitFor(() =>
      expect(rail($).map(entryText)).toEqual(['All 50', 'Nature 25', 'Food and drink 25']),
    )
    await vi.waitFor(() => expect(items($)).toHaveLength(25))
    await fireEvent.change($('[data-pe-library-orientation] select')!, {
      target: { value: 'portrait' },
    })
    await fireEvent.click($('[data-pe-library-colour="red"]')!)
    await fireEvent.click($('[data-pe-library-cutout] input')!)
    await vi.waitFor(() =>
      expect(lastOptions()).toEqual({
        kinds: ['texture'],
        orientation: 'portrait',
        colour: 'red',
        cutout: true,
        group: 'nature',
        offset: 0,
        n: 60,
      }),
    )
    // only p105 is left, and it is of food: nature shows none
    await vi.waitFor(() =>
      expect(rail($).map(entryText)).toEqual(['All 1', 'Nature 0', 'Food and drink 1']),
    )
    await vi.waitFor(() => expect(items($)).toHaveLength(0))
    expect(status($)).toBe('0 images')
    await fireEvent.click(rail($)[2]!)
    await vi.waitFor(() =>
      expect(items($).map((item) => item.dataset.peLibraryItem)).toEqual(['p105.webp']),
    )
    expect(status($)).toBe('1 image')
  })

  it('Enter on a picture chooses it', async () => {
    const { $, doc } = mountEditor({ packs: [library] })
    await openBrowser($)
    const picture = items($)[1]!
    picture.focus()
    await fireEvent.keyDown(picture, { key: 'Enter' })
    await vi.waitFor(() => expect(doc.layers).toHaveLength(2))
    expect(doc.layers[1]!.name).toBe('Drinks · Woodcut')
    await vi.waitFor(() => expect($('[data-pe-library]')).toBeNull())
  })

  it('the text box searches after a pause in typing', async () => {
    const { $ } = mountEditor({ packs: [library] })
    await openBrowser($)
    const box = $<HTMLInputElement>('[data-pe-library-search]')!
    await fireEvent.input(box, { target: { value: 'p14' } })
    await vi.waitFor(() => expect(lastOptions()).toMatchObject({ query: 'p14', lang: 'en' }))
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
    expect(first!.querySelector('img')!.getAttribute('src')).toBe(
      'https://pictures.test/thumb/p000.webp',
    )
    expect(second!.querySelector('img')!.getAttribute('src')).toBe(
      'https://pictures.test/p001.webp',
    )
    // the tooltip: the English subject sentence, read when it is first needed
    await fireEvent.pointerEnter(first!)
    await vi.waitFor(() => expect(first!.title).toBe('a glass of lemonade on a table'))
  })

  it('the library browser shows 60 pictures and more as it scrolls', async () => {
    const { $ } = mountEditor({ packs: [library] })
    await openBrowser($)
    expect(items($)).toHaveLength(60)
    nearEnd()
    await vi.waitFor(() => expect(items($)).toHaveLength(120))
    expect(lastOptions()).toMatchObject({ offset: 60, n: 60 })
    await vi.waitFor(() => expect(sentinels.some((w) => w.live && w.node?.isConnected)).toBe(true))
    nearEnd()
    await vi.waitFor(() => expect(items($)).toHaveLength(150))
    // all shown: no sentinel left
    const calls = browse.mock.calls.length
    nearEnd()
    expect(browse.mock.calls.length).toBe(calls)
    expect(sentinels.some((w) => w.live && w.node?.isConnected)).toBe(false)
    // a fixed order: page after page
    expect(items($).map((item) => item.dataset.peLibraryItem)).toEqual(hits.map((hit) => hit.name))
  })
})

describe('insert and open', () => {
  it('insert from the image library adds a fitted layer as one undo step and chooses Move', async () => {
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

  it("New from image library… is the shell's File menu offer, under New, not a row of its own", async () => {
    for (const name of ['showPopover', 'hidePopover'] as const)
      Object.defineProperty(HTMLElement.prototype, name, { configurable: true, value() {} })
    // the shell offers it for an Image tab (docs/spec/shell.md, Shared editor File menu)
    globalThis.gladofficeFileMenu = {
      app: false,
      fromTemplate: false,
      newFrom: 'imageLibrary',
      openWith: [],
    }
    const { mountEditor: mountTab } = await import('../src/shell.svelte')
    const container = document.createElement('div')
    document.body.append(container)
    const handle = await mountTab(container, {
      lang: 'en',
      platform: {} as never,
      onDirty() {},
      onTitle() {},
      request() {},
      openNew: vi.fn(),
      exportFile: async () => false,
    })
    const rows = await vi.waitFor(() => {
      const found = [
        ...container.querySelectorAll<HTMLElement>('.gladoffice-file-menu-panel > button'),
      ].map((b) => b.textContent!.replace(/\s*(Ctrl\+|⌘).*$/, '').trim())
      expect(found).toContain('Batch convert…')
      return found
    })
    expect(rows.slice(0, 2)).toEqual(['New', 'New from image library…'])
    expect(rows).not.toContain('Open from image library')
    // it asks the shell, which opens the image library (`#/pictures`)
    const asked = vi.fn()
    window.addEventListener('gladoffice-new-template-request', asked)
    await fireEvent.click(
      [...container.querySelectorAll<HTMLElement>('.gladoffice-file-menu-panel > button')][1]!,
    )
    expect(asked).toHaveBeenCalledOnce()
    window.removeEventListener('gladoffice-new-template-request', asked)
    globalThis.gladofficeFileMenu = undefined
    handle.dispose()
    container.remove()
  })

  it('the library button inserts the chosen picture as a new layer in one undo step', async () => {
    const bytes = new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4])
    vi.stubGlobal('fetch', async () => ({
      ok: true,
      blob: async () => new Blob([bytes], { type: 'image/webp' }),
    }))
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
    const $ = (selector: string) => container.querySelector<HTMLElement>(selector)
    const layers = () => container.querySelectorAll('[data-pe-layer]').length
    // the button right after Quick access (docs/spec/shell.md, Editor families › Library button)
    const button = await vi.waitFor(() => {
      const found = $('[data-pe-library-button]')
      expect(found).toBeTruthy()
      return found!
    })
    expect(button.getAttribute('title')).toBe('Insert from image library')
    await vi.waitFor(() => expect(layers()).toBe(1))
    await fireEvent.click(button)
    // the browser opens in its Insert mode
    await vi.waitFor(() => expect($('[data-pe-library-item]')).toBeTruthy(), { timeout: 10_000 })
    expect($('[data-pe-library] h1')!.textContent).toBe('Insert from image library')
    await fireEvent.click($('[data-pe-library-item="p001.webp"]')!)
    await vi.waitFor(() => expect($('[data-pe-library]')).toBeNull())
    // a new layer of this image, not a new tab; one undo step takes it out again
    await vi.waitFor(() => expect(layers()).toBe(2))
    expect(openNew).not.toHaveBeenCalled()
    await fireEvent.click($('[data-command="quick.undo"]')!)
    await vi.waitFor(() => expect(layers()).toBe(1))
    handle.dispose()
    container.remove()
  })
})

describe('the picture browser', () => {
  it('the picture browser takes its category and search from its host and reports changes', async () => {
    const { default: PictureBrowser } = await import('../src/library/PictureBrowser.svelte')
    const onView = vi.fn()
    const onpick = vi.fn()
    const view = render(PictureBrowser, {
      props: {
        lang: 'en',
        category: 'food',
        query: 'p1',
        href: (category?: string) => `#/pictures${category ? `?category=${category}` : ''}`,
        onView,
        onpick,
      },
    })
    const $ = (selector: string) => view.container.querySelector<HTMLElement>(selector)
    const links = () => [
      ...view.container.querySelectorAll<HTMLAnchorElement>('[data-gallery-frame] nav a'),
    ]
    // the host's view: its group and its words
    await vi.waitFor(() =>
      expect(lastOptions()).toEqual({ query: 'p1', lang: 'en', group: 'food', offset: 0, n: 60 }),
    )
    expect(($('[data-pe-library-search]') as HTMLInputElement).value).toBe('p1')
    expect(view.container.querySelector('h1')!.textContent).toBe('Food and drink')
    // the rail's entries are the host's links
    await vi.waitFor(() => expect(links()).toHaveLength(3))
    expect(links().map((a) => a.getAttribute('href'))).toEqual([
      '#/pictures',
      '#/pictures?category=nature',
      '#/pictures?category=food',
    ])
    // the user's changes are reported
    await fireEvent.click(links()[1]!)
    expect(onView).toHaveBeenLastCalledWith({ category: 'nature', query: 'p1' })
    await vi.waitFor(() => expect(lastOptions()).toMatchObject({ group: 'nature' }))
    await fireEvent.input($('[data-pe-library-search]')!, { target: { value: 'p12' } })
    expect(onView).toHaveBeenLastCalledWith({ category: 'nature', query: 'p12' })
    // the host's later changes are followed (its address: a link, Back)
    await view.rerender({ category: undefined, query: 'p14' })
    await vi.waitFor(() =>
      expect(lastOptions()).toEqual({ query: 'p14', lang: 'en', offset: 0, n: 60 }),
    )
    expect(($('[data-pe-library-search]') as HTMLInputElement).value).toBe('p14')
    expect(view.container.querySelector('h1')!.textContent).toBe('Image library')
    // a click chooses; while one is being placed, its card is busy and the others wait
    await vi.waitFor(() => expect(items($).length).toBeGreaterThan(1))
    await fireEvent.click(items($)[0]!)
    expect(onpick).toHaveBeenCalledWith({
      name: 'p140.webp',
      url: 'https://pictures.test/p140.webp',
      title: 'Flowers · Woodcut',
    })
    await view.rerender({ busy: 'p140.webp' })
    expect(items($)[0]!.getAttribute('aria-busy')).toBe('true')
    expect(items($)[1]!.getAttribute('aria-disabled')).toBe('true')
    await fireEvent.click(items($)[1]!)
    expect(onpick).toHaveBeenCalledOnce()
  })

  it('a pixel-art picture draws its thumbnail crisp and its pick says pixelated', async () => {
    const { default: PictureBrowser } = await import('../src/library/PictureBrowser.svelte')
    const onpick = vi.fn()
    hits[141]!.pixelated = true
    try {
      const view = render(PictureBrowser, { props: { lang: 'en', query: 'p14', onpick } })
      const $ = (selector: string) => view.container.querySelector<HTMLElement>(selector)
      await vi.waitFor(() => expect($('[data-pe-library-item="p141.webp"]')).not.toBeNull())
      const thumb = (name: string) => $(`[data-pe-library-item="${name}"] img`)!
      expect(thumb('p141.webp').classList.contains('pe-library-pixelated')).toBe(true)
      expect(thumb('p140.webp').classList.contains('pe-library-pixelated')).toBe(false)
      await fireEvent.click($('[data-pe-library-item="p141.webp"]')!)
      expect(onpick).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'p141.webp', pixelated: true }),
      )
      await fireEvent.click($('[data-pe-library-item="p140.webp"]')!)
      expect(onpick.mock.calls.at(-1)![0]).not.toHaveProperty('pixelated')
    } finally {
      delete hits[141]!.pixelated
    }
  })

  it("the picture browser's Type select filters the grid and reports the type", async () => {
    const { default: PictureBrowser } = await import('../src/library/PictureBrowser.svelte')
    const onView = vi.fn()
    const view = render(PictureBrowser, {
      props: { lang: 'en', type: 'painted', onView, onpick: vi.fn() },
    })
    const $ = (selector: string) => view.container.querySelector<HTMLElement>(selector)
    const shown = () => items($).map((item) => item.dataset.peLibraryItem!)
    // the host's type is the first search's: only the watercolours
    await vi.waitFor(() => expect(lastOptions()).toMatchObject({ type: 'painted' }))
    await vi.waitFor(() => expect(shown().length).toBeGreaterThan(0))
    expect(shown().every((name) => made(name).medium === 'watercolour')).toBe(true)
    const select = $('[data-pe-library-type] select') as HTMLSelectElement
    expect(select.value).toBe('painted')
    expect(select.getAttribute('aria-label')).toBe('Type')
    // Any, then the types, Illustration (all)'s sub-types indented under it
    expect([...select.options].map((o) => o.value)).toEqual([
      '',
      'photo',
      '3d',
      'illustration',
      'painted',
      'drawn',
      'print',
      'vector',
      'collage',
      'texture',
    ])
    expect([...select.options].map((o) => o.text)).toEqual([
      'Any',
      'Photo',
      '3D render',
      'Illustration (all)',
      '   Painted',
      '   Drawn',
      '   Print',
      '   Vector',
      '   Collage',
      'Texture & pattern',
    ])
    // Illustration (all): the illustrations of a known and an unknown medium, never a 3D render
    await fireEvent.change(select, { target: { value: 'illustration' } })
    await vi.waitFor(() => expect(lastOptions()).toMatchObject({ type: 'illustration' }))
    expect(onView).toHaveBeenLastCalledWith({ query: '', type: 'illustration' })
    await vi.waitFor(() =>
      expect(new Set(shown().map((name) => made(name).medium ?? 'unknown'))).toEqual(
        new Set(['watercolour', 'unknown']),
      ),
    )
    // 3D render: only the renders
    await fireEvent.change(select, { target: { value: '3d' } })
    await vi.waitFor(() =>
      expect(shown().every((name) => made(name).medium === '3d-render')).toBe(true),
    )
    // Any searches without a type, and every picture is back
    await fireEvent.change(select, { target: { value: '' } })
    await vi.waitFor(() => expect(lastOptions()).not.toHaveProperty('type'))
    expect(onView).toHaveBeenLastCalledWith({ query: '' })
    await vi.waitFor(() =>
      expect(new Set(shown().map((name) => made(name).form))).toEqual(
        new Set(['photo', 'illustration']),
      ),
    )
    // the host's later type is followed; an unknown one (a fine medium) is Any
    await view.rerender({ type: 'photo' })
    await vi.waitFor(() => expect(lastOptions()).toMatchObject({ type: 'photo' }))
    await view.rerender({ type: 'watercolour' })
    await vi.waitFor(() => expect(lastOptions()).not.toHaveProperty('type'))
  })

  it('a library picture becomes a file named after it', async () => {
    const bytes = new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4])
    const fetched = vi.fn(async () => ({
      ok: true,
      blob: async () => new Blob([bytes], { type: 'image/webp' }),
    }))
    vi.stubGlobal('fetch', fetched)
    const { pictureFile } = await import('../src/library/file')
    const file = await pictureFile({
      name: 'p002.webp',
      url: 'https://pictures.test/p002.webp',
      title: 'x',
    })
    expect(fetched).toHaveBeenCalledWith('https://pictures.test/p002.webp')
    expect(file).toMatchObject({ name: 'p002.webp', mimeType: 'image/webp' })
    expect([...file.bytes]).toEqual([...bytes])
  })
})
