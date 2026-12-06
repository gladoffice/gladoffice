// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The image library (docs/spec/image-editor.md, Image library; libraries.md): the picture
// browser the shell's library shows, over a stand-in for the templates package's library
// module; Insert from image library (the Image tab asks the shell, which sends the chosen
// picture back) and New from image library (the shell's File menu offer).
import { fireEvent, render } from '@testing-library/svelte'
import type {} from '@gladoffice/ui/file-menu-host'
import type { EditorContext, EditorHandle, LibraryInsertItem } from '@gladoffice/platform'
import { deliverLibraryItem } from '@gladoffice/platform/library-insert'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PictureBrowser from '../src/library/PictureBrowser.svelte'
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

// the chosen picture, decoded: 80 × 60 red (fewer than 4 bytes: undecodable)
vi.mock('../src/codec', async (original) => ({
  ...(await original<typeof import('../src/codec')>()),
  decode: vi.fn(async (file: Blob) => {
    if (file.size < 4) throw new Error('undecodable')
    return { pixels: solid(80, 60, [255, 0, 0, 255]) }
  }),
}))

/** a library picture as the shell sends it */
const picture: LibraryInsertItem & { library: 'pictures' } = {
  library: 'pictures',
  file: {
    id: 'p001',
    name: 'p001.webp',
    bytes: new Uint8Array([82, 73, 70, 70]),
    mimeType: 'image/webp',
    lastModified: 1,
  },
  name: 'Drinks · Woodcut',
}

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

type Query = (selector: string) => HTMLElement | null

/** The picture browser as the shell shows it, until it shows its first page. */
async function openBrowser(lang = 'en') {
  const onpick = vi.fn()
  const view = render(PictureBrowser, { props: { lang, onpick } })
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
    view.container.querySelector<T>(selector)
  await vi.waitFor(() => expect($('[data-pe-library-item]')).toBeTruthy(), { timeout: 10_000 })
  return { $, onpick }
}
const items = ($: Query) => [
  ...$('[data-pe-library-grid]')!.querySelectorAll<HTMLElement>('[data-pe-library-item]'),
]
const lastOptions = () => browse.mock.calls.at(-1)![0]
/** the gallery frame's rail: All, then the subject groups */
const rail = ($: Query) => [
  ...$('[data-gallery-frame]')!.querySelectorAll<HTMLElement>('nav .category-link'),
]
/** a rail entry's name and count */
const entryText = (entry: HTMLElement) => entry.textContent!.replace(/\s+/g, ' ').trim()
/** the name of the chosen rail entry */
const current = ($: Query) =>
  $('[data-gallery-frame] nav [aria-current="page"] .category-name')?.textContent
/** the frame's status line */
const status = ($: Query) => $('[data-testid="pe-library-status"]')!.textContent!.trim()
/** a filter's trigger (`kind`, `orientation`, `type`: the shared Select), its `value` the choice */
const filter = ($: Query, name: string) =>
  $(`[data-pe-library-${name}] [role="combobox"]`) as HTMLButtonElement
/** a filter's options, opened: `value` and the row's label */
async function filterOptions($: Query, name: string) {
  if (filter($, name).getAttribute('aria-expanded') !== 'true')
    await fireEvent.click(filter($, name))
  return [...$(`[data-pe-library-${name}]`)!.querySelectorAll<HTMLElement>('[role="option"]')]
}
/** a filter's options as [value, label], closed again */
async function filterEntries($: Query, name: string) {
  const entries = (await filterOptions($, name)).map((o) => [
    o.dataset.value!,
    // ASCII whitespace only: a sub-type's indent is no-break spaces
    o.textContent!.replace(/^[ \t\n]+|[ \t\n]+$/g, ''),
  ])
  await fireEvent.click(filter($, name))
  return entries
}
/** picks a value in a filter, as the user does */
async function pickFilter($: Query, name: string, value: string) {
  await fireEvent.click((await filterOptions($, name)).find((o) => o.dataset.value === value)!)
}
/** the Color dropdown's trigger */
const colourTrigger = ($: Query) =>
  $('[data-pe-library-colour] [aria-haspopup="listbox"]') as HTMLButtonElement
/** the Color dropdown's options, opened */
async function colourOptions($: Query) {
  await fireEvent.click(colourTrigger($))
  return [...$('[data-pe-library-colour]')!.querySelectorAll<HTMLElement>('[role="option"]')]
}
/** choose a colour ('' is Any color) in the Color dropdown */
async function pickColour($: Query, id: string) {
  const option = (await colourOptions($)).find((o) => o.dataset.value === id)!
  await fireEvent.click(option)
}

describe('the library browser', () => {
  it('the library browser filters by kind, orientation, colour and transparent background', async () => {
    const { $ } = await openBrowser()
    expect(lastOptions()).toEqual({ offset: 0, n: 60 })
    expect((await filterEntries($, 'kind')).map(([, label]) => label)).toEqual([
      'All assets',
      'Images',
      'Textures',
      'Patterns',
      'Graphics',
      'Decorations',
      'Logos and icons',
    ])
    await pickFilter($, 'kind', 'texture')
    await vi.waitFor(() => expect(lastOptions()).toMatchObject({ kinds: ['texture'] }))
    await vi.waitFor(() => expect(items($)).toHaveLength(50))
    await pickFilter($, 'orientation', 'portrait')
    await vi.waitFor(() =>
      expect(lastOptions()).toMatchObject({ kinds: ['texture'], orientation: 'portrait' }),
    )
    // the colour is a dropdown: Any color, then the twelve colours, each a swatch and a name
    const colours = await colourOptions($)
    expect(colours).toHaveLength(13)
    expect(colours[0]!.textContent!.trim()).toBe('Any color')
    expect(colours.slice(1).every((o) => o.querySelector('svg circle'))).toBe(true)
    await fireEvent.click(colours[1]!)
    expect(colourTrigger($).textContent!.trim()).toBe('Red')
    expect(colourTrigger($).querySelector('circle')).not.toBeNull()
    expect($('.pe-library-swatch')).toBeNull()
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
    // Any color takes the colour off
    await pickColour($, '')
    await vi.waitFor(() => expect(lastOptions().colour).toBeUndefined())
    expect(colourTrigger($).textContent!.trim()).toBe('Any color')
  })

  it('the filters name what they filter in their default option', async () => {
    const { $ } = await openBrowser()
    // closed, each shows its default option
    expect(filter($, 'kind').textContent!.trim()).toBe('All assets')
    expect((await filterEntries($, 'kind'))[0]).toEqual(['', 'All assets'])
    expect(filter($, 'kind').getAttribute('aria-label')).toBe('Asset')
    expect((await filterEntries($, 'orientation'))[0]).toEqual(['', 'Any orientation'])
    expect(filter($, 'orientation').getAttribute('aria-label')).toBe('Orientation')
    expect((await filterEntries($, 'type'))[0]).toEqual(['', 'All types'])
    expect(filter($, 'type').getAttribute('aria-label')).toBe('Type')
    expect(colourTrigger($).textContent!.trim()).toBe('Any color')
    expect(colourTrigger($).getAttribute('aria-label')).toBe('Color: Any color')
  })

  it("the host's colour is the first search's and a chosen one is reported", async () => {
    const onView = vi.fn()
    const view = render(PictureBrowser, {
      props: { lang: 'en', color: 'blue', onView, onpick: vi.fn() },
    })
    const $ = (selector: string) => view.container.querySelector<HTMLElement>(selector)
    await vi.waitFor(() => expect(lastOptions()).toMatchObject({ colour: 'blue' }))
    expect(colourTrigger($).textContent!.trim()).toBe('Blue')
    await pickColour($, 'red')
    await vi.waitFor(() => expect(lastOptions()).toMatchObject({ colour: 'red' }))
    expect(onView).toHaveBeenLastCalledWith({ query: '', color: 'red' })
    await pickColour($, '')
    expect(onView).toHaveBeenLastCalledWith({ query: '' })
    // the host's later colour is followed; an unknown one is Any color
    await view.rerender({ color: 'teal' })
    await vi.waitFor(() => expect(lastOptions()).toMatchObject({ colour: 'teal' }))
    await view.rerender({ color: 'chartreuse' })
    await vi.waitFor(() => expect(lastOptions()).not.toHaveProperty('colour'))
  })

  it('the library rail lists the subject groups with their counts', async () => {
    const { $ } = await openBrowser()
    expect($('h1')!.textContent!.trim()).toBe('Image library')
    // the subject chips are gone: the rail replaces them
    expect($('[data-pe-library-subject]')).toBeNull()
    await vi.waitFor(() =>
      expect(rail($).map(entryText)).toEqual(['All 150', 'Nature 75', 'Food and drink 75']),
    )
    expect(current($)).toBe('All')
    expect($('[data-gallery-frame]')!.textContent).toContain('Categories')
    expect(status($)).toBe('150 images')
  })

  it('choosing a group keeps its pictures', async () => {
    const { $ } = await openBrowser()
    await vi.waitFor(() => expect(rail($)).toHaveLength(3))
    await fireEvent.click(rail($)[2]!)
    await vi.waitFor(() => expect(lastOptions()).toEqual({ group: 'food', offset: 0, n: 60 }))
    await vi.waitFor(() => expect(items($)).toHaveLength(60))
    expect(
      items($).every((item) => Number(item.dataset.peLibraryItem!.slice(1, 4)) % 2 === 1),
    ).toBe(true)
    expect(current($)).toBe('Food and drink')
    expect($('h1')!.textContent!.trim()).toBe('Food and drink')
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
    const { $ } = await openBrowser()
    await vi.waitFor(() => expect(rail($)).toHaveLength(3))
    await fireEvent.click(rail($)[1]!)
    await pickFilter($, 'kind', 'texture')
    await vi.waitFor(() =>
      expect(lastOptions()).toMatchObject({ group: 'nature', kinds: ['texture'] }),
    )
    // p100–p149: 25 of nature, 25 of food
    await vi.waitFor(() =>
      expect(rail($).map(entryText)).toEqual(['All 50', 'Nature 25', 'Food and drink 25']),
    )
    await vi.waitFor(() => expect(items($)).toHaveLength(25))
    await pickFilter($, 'orientation', 'portrait')
    await pickColour($, 'red')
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
    const { $, onpick } = await openBrowser()
    const picture = items($)[1]!
    picture.focus()
    await fireEvent.keyDown(picture, { key: 'Enter' })
    expect(onpick).toHaveBeenCalledWith({
      name: 'p001.webp',
      url: 'https://pictures.test/p001.webp',
      title: 'Drinks · Woodcut',
    })
  })

  it('the text box searches after a pause in typing', async () => {
    const { $ } = await openBrowser()
    const box = $<HTMLInputElement>('[data-pe-library-search]')!
    await fireEvent.input(box, { target: { value: 'p14' } })
    await vi.waitFor(() => expect(lastOptions()).toMatchObject({ query: 'p14', lang: 'en' }))
  })

  it("a picture's title is its subject and style in the interface language", async () => {
    const { $ } = await openBrowser('de')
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
    const { $ } = await openBrowser()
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
  it('the Edit image modal has no Insert from image library', async () => {
    // the editor's default packs (the modal's): no row, nothing to open a library with
    const { $ } = mountEditor({ packs: (await import('../src/packs')).PACKS })
    await clickMenu($, 'image')
    expect($('[data-pe-command-fit-canvas], [data-pe-fit-canvas]')).toBeTruthy()
    expect($('[data-pe-command-libraryInsert]')).toBeNull()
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
    // it asks the shell, which opens the image library (`#/image-lib`)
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

  /** an Image tab as the shell mounts it, with the shell's library opener */
  async function imageTab(openLibrary?: EditorContext['openLibrary']) {
    for (const name of ['showPopover', 'hidePopover'] as const)
      Object.defineProperty(HTMLElement.prototype, name, { configurable: true, value() {} })
    const { mountEditor: mountTab } = await import('../src/shell.svelte')
    const container = document.createElement('div')
    document.body.append(container)
    const openNew = vi.fn()
    const handle: EditorHandle = await mountTab(container, {
      lang: 'en',
      platform: {} as never,
      onDirty() {},
      onTitle() {},
      request() {},
      openNew,
      exportFile: async () => false,
      ...(openLibrary ? { openLibrary } : {}),
      libraryHref: (library: string, options?: { insert?: boolean }) =>
        `#/lib-${library}?${options?.insert ? 'insert' : 'new'}=tab-1`,
    })
    const $ = (selector: string) => container.querySelector<HTMLElement>(selector)
    const done = () => {
      handle.dispose()
      container.remove()
    }
    return { handle, $, container, openNew, done }
  }

  it("Insert from image library opens the shell's image library to insert here", async () => {
    const openLibrary = vi.fn()
    const { $, done } = await imageTab(openLibrary)
    // the button right after Quick access (docs/spec/shell.md, Editor families › Library button)
    const button = await vi.waitFor(() => {
      const found = $('[data-pe-library-button]')
      expect(found).toBeTruthy()
      return found!
    })
    expect(button.getAttribute('title')).toBe('Insert from image library')
    // a link to the library's insert address (shell.md, Links to routes); a modified click is
    // the browser's
    expect(button.tagName).toBe('A')
    expect(button.getAttribute('href')).toBe('#/lib-pictures?insert=tab-1')
    await fireEvent.click(button, { ctrlKey: true })
    expect(openLibrary).not.toHaveBeenCalled()
    await fireEvent.click(button)
    expect(openLibrary).toHaveBeenLastCalledWith('pictures', { insert: true })
    // the Image menu's row asks the same; no browser of the editor's own
    await clickMenu($, 'image')
    await fireEvent.click($('[data-pe-command-libraryInsert]')!)
    expect(openLibrary).toHaveBeenCalledTimes(2)
    expect(openLibrary).toHaveBeenLastCalledWith('pictures', { insert: true })
    expect($('dialog.gallery-dialog')).toBeNull()
    done()
    // a host without the shell's libraries: neither the button nor the row
    const bare = await imageTab()
    await vi.waitFor(() => expect(bare.$('[data-pe-layer]')).toBeTruthy())
    expect(bare.$('[data-pe-library-button]')).toBeNull()
    await clickMenu(bare.$, 'image')
    expect(bare.$('[data-pe-command-libraryInsert]')).toBeNull()
    bare.done()
  })

  it('a library picture sent to the Image tab is a fitted layer, one undo step, Move chosen', async () => {
    const { handle, $, container, openNew, done } = await imageTab(vi.fn())
    const layers = () => container.querySelectorAll('[data-pe-layer]')
    await vi.waitFor(() => expect(layers()).toHaveLength(1))
    const taken = await deliverLibraryItem(handle, picture, () => true)
    expect(taken).toBe(true)
    // a new layer of this image named after the picture, not a new tab
    await vi.waitFor(() => expect(layers()).toHaveLength(2))
    expect(container.querySelector('[data-pe-layer].pe-active')!.textContent).toContain(
      'Drinks · Woodcut',
    )
    expect(openNew).not.toHaveBeenCalled()
    await vi.waitFor(() =>
      expect($('[data-pe-tool][aria-pressed="true"]')!.getAttribute('data-pe-tool')).toBe('move'),
    )
    // one undo step takes it out again
    await fireEvent.click($('[data-command="quick.undo"]')!)
    await vi.waitFor(() => expect(layers()).toHaveLength(1))
    done()
  })

  it('a file taken by another window while the item was prepared gets nothing', async () => {
    const { handle, container, done } = await imageTab(vi.fn())
    const layers = () => container.querySelectorAll('[data-pe-layer]')
    await vi.waitFor(() => expect(layers()).toHaveLength(1))
    let writable = true
    const taken = deliverLibraryItem(handle, picture, () => writable)
    // the lock moves while the picture decodes
    writable = false
    expect(await taken).toBe(false)
    await new Promise((settle) => setTimeout(settle, 20))
    expect(layers()).toHaveLength(1)
    // an undecodable picture is no step at all
    const broken = { ...picture, file: { ...picture.file, bytes: new Uint8Array([1, 2]) } }
    expect(await deliverLibraryItem(handle, broken, () => true)).toBe(false)
    expect(layers()).toHaveLength(1)
    done()
  })
})

describe('the picture browser', () => {
  it('the picture browser takes its category and search from its host and reports changes', async () => {
    const onView = vi.fn()
    const onpick = vi.fn()
    const view = render(PictureBrowser, {
      props: {
        lang: 'en',
        category: 'food',
        query: 'p1',
        href: (category?: string) => `#/image-lib${category ? `?category=${category}` : ''}`,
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
      '#/image-lib',
      '#/image-lib?category=nature',
      '#/image-lib?category=food',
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
    const select = filter($, 'type')
    expect(select.value).toBe('painted')
    expect(select.getAttribute('aria-label')).toBe('Type')
    // All types, then the types, Illustration (all)'s sub-types indented under it
    const entries = await filterEntries($, 'type')
    expect(entries.map(([value]) => value)).toEqual([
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
    expect(entries.map(([, label]) => label)).toEqual([
      'All types',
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
    await pickFilter($, 'type', 'illustration')
    await vi.waitFor(() => expect(lastOptions()).toMatchObject({ type: 'illustration' }))
    expect(onView).toHaveBeenLastCalledWith({ query: '', type: 'illustration' })
    await vi.waitFor(() =>
      expect(new Set(shown().map((name) => made(name).medium ?? 'unknown'))).toEqual(
        new Set(['watercolour', 'unknown']),
      ),
    )
    // 3D render: only the renders
    await pickFilter($, 'type', '3d')
    await vi.waitFor(() =>
      expect(shown().every((name) => made(name).medium === '3d-render')).toBe(true),
    )
    // Any searches without a type, and every picture is back
    await pickFilter($, 'type', '')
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
