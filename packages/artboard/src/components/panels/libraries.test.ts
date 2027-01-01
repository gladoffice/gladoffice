// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The design editors' ways into the shell's libraries and what an insert-mode library hands
// back (docs/spec/libraries.md, 5): the controls ask the host through `openLibrary`, are
// hidden without it, and each insert is one undo step.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { LibraryInsertItem, OfficeFile } from '@gladoffice/platform'
import type { EditorConfig } from '../config'
import { editor } from '../../store/editorStore.svelte'
import type { MediaElement, Template, TemplateMeta } from '../../types'
import { createDocument, createPage, createText } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import { createMedia } from '../../media/media'
import { insertLibraryItem as prepare } from '../../library-insert'
import { deliverLibraryItem } from '@gladoffice/platform/library-insert'

/** an item prepared, then its step, as the shell's write gate runs it (`writable` the lock) */
const insertLibraryItem = (
  item: LibraryInsertItem,
  config?: Parameters<typeof prepare>[1],
  writable = () => true,
) => deliverLibraryItem({ insertLibraryItem: (i) => prepare(i, config) }, item, writable)
import { timeline } from '../video/state.svelte'
import AddClipMenu from '../video/audio/AddClipMenu.svelte'
import BackgroundPanel from '../toolbar/BackgroundPanel.svelte'
import SoundPicker from './SoundPicker.svelte'
import { pick } from '../../../tests/select'
import ElementsPanel from './ElementsPanel.svelte'
import UploadsPanel from './UploadsPanel.svelte'

const host = vi.hoisted(() => ({ config: {} as Partial<EditorConfig> }))
vi.mock('../config', () => ({ getEditorConfig: () => host.config }))
vi.mock('../../sound/player', () => ({ previewSound: vi.fn() }))
// jsdom reads no audio: the sound's element comes from the file as named
const media = vi.hoisted(() => ({ files: [] as File[] }))
vi.mock('../../media/import', async (load) => ({
  ...(await load<typeof import('../../media/import')>()),
  mediaFromFile: async (file: File) => {
    media.files.push(file)
    return createMedia({
      kind: 'audio',
      src: 'data:audio/wav;base64,UklGRg==',
      mimeType: file.type,
      name: file.name.replace(/\.[^.]+$/, ''),
      width: 128,
      height: 128,
    })
  },
}))

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  delete (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver
})
let openLibrary: ReturnType<typeof vi.fn<NonNullable<EditorConfig['openLibrary']>>>
beforeEach(() => {
  openLibrary = vi.fn<NonNullable<EditorConfig['openLibrary']>>()
  host.config = { saveExport: vi.fn(), openLibrary }
  media.files = []
  editor.loadDoc(createDocument({ width: 1080, height: 1080 }))
})
afterEach(() => document.body.replaceChildren())

const command = (root: ParentNode, id: string) =>
  root.querySelector<HTMLElement>(`[data-command="${id}"]`)

it('the Elements panel lists the image and SVG vector asset libraries', async () => {
  const panel = render(ElementsPanel)
  flushSync()
  const first = panel.container.querySelector('.section-label')!
  expect(first.textContent?.trim()).toBe('Libraries')
  const image = command(panel.container, 'panel.elements.Image library')!
  const svg = command(panel.container, 'panel.elements.SVG vector asset library')!
  expect(image.textContent?.trim()).toBe('Image library')
  expect(svg.textContent?.trim()).toBe('SVG asset library')
  await fireEvent.click(image)
  expect(openLibrary).toHaveBeenLastCalledWith('pictures', { insert: true })
  await fireEvent.click(svg)
  expect(openLibrary).toHaveBeenLastCalledWith('svg-assets', { insert: true })
  panel.unmount()

  host.config = { saveExport: vi.fn() }
  const bare = render(ElementsPanel)
  flushSync()
  expect(command(bare.container, 'panel.elements.Image library')).toBeNull()
  expect(bare.container.querySelector('.section-label')!.textContent?.trim()).not.toBe('Libraries')
  bare.unmount()
})

it("a sound chosen in the library becomes the effect's", async () => {
  const onChange = vi.fn()
  const picker = render(SoundPicker, { value: undefined, onChange })
  flushSync()
  pick(picker.container.querySelector<HTMLButtonElement>('[data-sound]')!, 'library')
  expect(openLibrary).toHaveBeenLastCalledWith('sounds', { insert: true, into: 'effect' })
  expect(onChange).not.toHaveBeenCalled()
  const item = { library: 'sounds', sound: 'gong', name: 'Gong', into: 'effect' } as const
  expect(await insertLibraryItem(item)).toBe(true)
  expect(onChange).toHaveBeenCalledExactlyOnceWith('gong')
  // the row is gone: refused, so the shell opens the sound apart
  picker.unmount()
  expect(await insertLibraryItem(item)).toBe(false)
  expect(onChange).toHaveBeenCalledOnce()
})

it('the sound effects library is where audio is added', async () => {
  // Design, Slides, Website & App: in the Elements panel's Video and audio section
  const panel = render(ElementsPanel)
  flushSync()
  const sounds = command(panel.container, 'panel.elements.Sound effects library')!
  expect(sounds.closest('.pairs')!.querySelector('[data-insert-media="audio"]')).not.toBeNull()
  expect(sounds.textContent?.trim()).toBe('Sound library')
  await fireEvent.click(sounds)
  expect(openLibrary).toHaveBeenLastCalledWith('sounds', { insert: true })
  panel.unmount()

  // a video adds sound on its lanes only: none in the Elements panel, one after the sounds
  // of the Sound effects lane's Add a sound effect menu
  editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind: 'video' })
  const elements = render(ElementsPanel)
  flushSync()
  expect(command(elements.container, 'panel.elements.Sound effects library')).toBeNull()
  elements.unmount()
  const onclose = vi.fn()
  const onlibrary = vi.fn()
  const menu = render(AddClipMenu, { lane: 'sfx', at: 0, add: vi.fn(), onclose, onlibrary })
  flushSync()
  const button = command(menu.container, 'video.audio.Sound effects library')!
  expect(button.textContent?.trim()).toBe('Sound library')
  const sounds2 = menu.container.querySelector('[aria-label="Sounds"]')!
  expect(sounds2.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  await fireEvent.click(button)
  expect(onlibrary).toHaveBeenCalledOnce()
  expect(onclose).toHaveBeenCalled()
  menu.unmount()
  const bare = render(AddClipMenu, { lane: 'sfx', at: 0, add: vi.fn(), onclose: vi.fn() })
  flushSync()
  expect(command(bare.container, 'video.audio.Sound effects library')).toBeNull()
  bare.unmount()
})

it('the Uploads panel no longer lists the SVG assets', () => {
  const panel = render(UploadsPanel)
  flushSync()
  expect(panel.container.querySelector('[data-svg-assets-toggle]')).toBeNull()
  expect(panel.container.textContent).not.toContain('SVG assets')
  panel.unmount()
})

it('Format Background offers the image library', async () => {
  const panel = render(BackgroundPanel)
  flushSync()
  const insert = [...panel.container.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === 'Insert image',
  )!
  const choose = command(panel.container, 'format.background.Choose from image library')!
  expect(choose.textContent?.trim()).toBe('Choose from image library')
  expect(insert.compareDocumentPosition(choose) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  await fireEvent.click(choose)
  expect(openLibrary).toHaveBeenCalledWith('pictures', { insert: true, into: 'background' })
  panel.unmount()

  host.config = { saveExport: vi.fn() }
  const bare = render(BackgroundPanel)
  flushSync()
  expect(command(bare.container, 'format.background.Choose from image library')).toBeNull()
  bare.unmount()
})

const file = (name: string, text: string, mimeType: string): OfficeFile => ({
  id: name,
  name,
  bytes: new TextEncoder().encode(text),
  mimeType,
  lastModified: 0,
})
const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"></svg>'

it('a library insert is one undo step: picture, background, SVG asset, sound', async () => {
  const steps = () => editor.past.length
  const elements = () => editor.doc.pages[0]!.elements

  // a picture: a new picture element, selected
  let before = steps()
  await insertLibraryItem({
    library: 'pictures',
    file: file('Lake.svg', PICTURE, 'image/svg+xml'),
  })
  expect(steps()).toBe(before + 1)
  expect(elements()).toHaveLength(1)
  expect(elements()[0]).toMatchObject({ type: 'image', naturalAspect: 2 })
  expect(editor.selection).toEqual([elements()[0]!.id])

  // the page's background picture: its mode and transparency kept
  editor.setPageBackgroundImage({
    src: 'data:image/png;base64,AA==',
    mode: 'stretch',
    transparency: 0.3,
  })
  before = steps()
  await insertLibraryItem({
    library: 'pictures',
    file: file('Sky.svg', PICTURE, 'image/svg+xml'),
    into: 'background',
  })
  expect(steps()).toBe(before + 1)
  expect(editor.page.backgroundImage).toMatchObject({
    src: expect.stringMatching(/^data:image\/svg\+xml/),
    mode: 'stretch',
    transparency: 0.3,
  })
  expect(elements()).toHaveLength(1)

  // an SVG asset: native elements, one group named after it
  const crate = readFileSync(
    resolve(process.cwd(), 'src/media/fixtures/objects-crate-shaded-game.svg'),
    'utf8',
  )
  before = steps()
  await insertLibraryItem({
    library: 'svg-assets',
    file: file('crate.svg', crate, 'image/svg+xml'),
  })
  expect(steps()).toBe(before + 1)
  expect(elements()).toHaveLength(2)
  expect(elements()[1]).toMatchObject({ type: 'group', name: 'Crate' })
  expect(editor.selection).toEqual([elements()[1]!.id])

  // a sound: an audio element from a WAV file named after the sound
  before = steps()
  const sound: LibraryInsertItem = { library: 'sounds', sound: 'click', name: 'Click' }
  await insertLibraryItem(sound)
  expect(steps()).toBe(before + 1)
  expect(media.files.map((f) => [f.name, f.type])).toEqual([['Click.wav', 'audio/wav']])
  expect(elements()[2]).toMatchObject({ type: 'media', kind: 'audio', name: 'Click' })
  const wav = new Uint8Array(await media.files[0]!.arrayBuffer())
  expect(new TextDecoder().decode(wav.slice(0, 4))).toBe('RIFF')

  // on the page it was chosen for, also when another is shown before it is read
  const pending = insertLibraryItem(sound)
  editor.addPage()
  await pending
  expect(elements()).toHaveLength(4)
  expect(editor.page.elements).toEqual([])

  // in a video: a clip on the sound effects lane at the playhead
  editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind: 'video' })
  timeline.playhead = 1500
  before = steps()
  await insertLibraryItem(sound)
  expect(steps()).toBe(before + 1)
  expect(editor.doc.audio).toEqual([
    expect.objectContaining({ track: 'sfx', src: 'click', start: 1500 }),
  ])
  expect(editor.doc.pages[0]!.elements.some((e) => (e as MediaElement).kind === 'audio')).toBe(
    false,
  )
})

/** a library of one template; `loads` records the language of each load */
function oneTemplate(category: string, width: number, height: number, tr?: string[]) {
  const meta: TemplateMeta = {
    id: `library-${category}`,
    name: 'Garden voices',
    category,
    tags: [],
    width,
    height,
    palette: [],
    lang: 'en',
    ...(tr ? { tr } : {}),
  }
  const template: Template = {
    ...meta,
    pages: [{ ...createPage('#0b3d2e'), elements: [createText({ text: 'Sample' })] }],
  }
  const loads: string[] = []
  const templates = {
    index: [{ id: meta.id, category, ...(tr ? { tr } : {}) }],
    loadCategory: async () => [meta],
    load: async (_id: string, lang?: string) => {
      loads.push(lang ?? '')
      return template
    },
  }
  return { meta, templates, loads }
}

it("a template from the shell's library opens on the editor's preview page", async () => {
  // docs/spec/template-semantics.md, Entry points: the user's choice there is the edit
  const deck = oneTemplate('presentation', 1920, 1080, ['fr'])
  const slides = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  slides.pages[0]!.elements = [createText({ text: 'Quarterly results', placeholder: 'title' })]
  editor.loadDoc(slides)
  const before = editor.doc
  ui.templateLibrary = null
  // in the language the shell's preview chose
  const config = { templates: deck.templates }
  expect(
    await insertLibraryItem({ library: 'templates', id: deck.meta.id, lang: 'fr' }, config),
  ).toBe(true)
  expect(ui.templateLibrary).toMatchObject({ id: deck.meta.id, lang: 'fr' })
  // the preview's entry is in hand before the shell is told it opened
  expect((ui.templateLibrary as { meta?: { id: string } } | null)?.meta?.id).toBe(deck.meta.id)
  expect(editor.doc).toBe(before)
  // a catalogue that cannot load: refused, so the shell opens the template apart
  ui.templateLibrary = null
  const failing = {
    templates: {
      ...deck.templates,
      loadCategory: async () => {
        throw new Error('offline')
      },
    },
  }
  expect(
    await insertLibraryItem({ library: 'templates', id: deck.meta.id, lang: 'en' }, failing),
  ).toBe(false)
  expect(ui.templateLibrary).toBeNull()
  // a template the library does not hold is refused for the shell to open apart
  ui.templateLibrary = null
  expect(await insertLibraryItem({ library: 'templates', id: 'missing', lang: 'en' }, config)).toBe(
    false,
  )
  // in Slide Master view nothing opens
  editor.enterMasterView()
  expect(
    await insertLibraryItem({ library: 'templates', id: deck.meta.id, lang: 'en' }, config),
  ).toBe(false)
  editor.closeMasterView()
  expect(ui.templateLibrary).toBeNull()
})

it('a file taken by another window while the item was prepared gets nothing', async () => {
  // review r4 P1: picture, background, SVG asset, sound and template, none goes in
  editor.loadDoc(createDocument({ width: 800, height: 600 }))
  const steps = editor.past.length
  const crate = readFileSync(
    resolve(process.cwd(), 'src/media/fixtures/objects-crate-shaded-game.svg'),
    'utf8',
  )
  const { templates } = oneTemplate('social', 800, 600)
  const items: LibraryInsertItem[] = [
    { library: 'pictures', file: file('Lake.svg', PICTURE, 'image/svg+xml') },
    { library: 'pictures', file: file('Sky.svg', PICTURE, 'image/svg+xml'), into: 'background' },
    { library: 'svg-assets', file: file('crate.svg', crate, 'image/svg+xml') },
    { library: 'sounds', sound: 'click', name: 'Click' },
    { library: 'templates', id: 'library-social', lang: 'en' },
  ]
  for (const item of items) {
    let writable = true
    const taken = insertLibraryItem(item, { templates }, () => writable)
    writable = false
    expect(await taken).toBe(false)
  }
  expect(editor.past.length).toBe(steps)
  expect(editor.doc.pages[0]!.elements).toEqual([])
  expect(ui.templateLibrary).toBeNull()
})

it('an item that cannot be read is refused for the shell to open apart, never a toast alone', async () => {
  // review r4 P2: a truncated picture used to toast and count as inserted
  const broken: LibraryInsertItem = {
    library: 'pictures',
    file: file('Broken.webp', 'RIFF', 'image/webp'),
  }
  expect(await insertLibraryItem(broken)).toBe(false)
  // review r5 P2: as the page's background too, the background left as it was
  const before = editor.page.backgroundImage
  expect(await insertLibraryItem({ ...broken, into: 'background' })).toBe(false)
  expect(editor.page.backgroundImage).toBe(before)
})

it('a library background picture is decoded to check it, never scaled and encoded again', async () => {
  // Codex r6 P3: the check used to scale and encode a large picture only to throw it away
  const close = vi.fn()
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => ({ width: 8000, height: 4000, close })),
  )
  const encode = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL')
  try {
    const item: LibraryInsertItem = {
      library: 'pictures',
      file: file('Wide.webp', 'RIFF....WEBP', 'image/webp'),
      into: 'background',
    }
    expect(await insertLibraryItem(item)).not.toBe(false)
    expect(close).toHaveBeenCalled()
    expect(encode).not.toHaveBeenCalled()
    expect(editor.page.backgroundImage?.src).toMatch(/^data:image\/webp/)
  } finally {
    encode.mockRestore()
    vi.unstubAllGlobals()
  }
})
