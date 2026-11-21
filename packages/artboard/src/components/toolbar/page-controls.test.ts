// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The page toolbar (nothing selected): Format Background, the design's Colors (a deck's theme
// follows them), Add scene and Bulk create (docs/spec/editors.md), clicked in the context toolbar.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { ArtboardDocument, ShapeElement } from '../../types'
import { PRESET_PALETTES, designPalette, isNeutral } from '../../utils/recolor'
import { createDocument, createShape, createText } from '../../utils/factory'
import { OFFICE_THEME } from '../../utils/theme'
import { SCENE_MAX, videoFull } from '../../video/model'
import { loadLazyParts } from '../lazy-parts'
import { ui } from '../uiState.svelte'
import ContextToolbar from './ContextToolbar.svelte'
import { lastToast } from '../../../dev/src/toasts'

beforeAll(() => loadLazyParts(), 120_000)

// jsdom decodes no pictures: a tiled picture's natural tile is this size
vi.mock('../picture', async (original) => ({
  ...(await original<object>()),
  naturalTile: async () => ({ width: 64, height: 32 }),
}))

// a host without libraries: Format Background has no Choose from image library
vi.mock('../config', () => ({ getEditorConfig: () => ({ saveExport: vi.fn() }) }))

let bar: ReturnType<typeof render> | undefined
afterEach(() => {
  ui.dialog = null
  bar?.unmount()
  bar = undefined
  document.body.replaceChildren()
})

function open(doc: ArtboardDocument) {
  editor.loadDoc(doc)
  editor.select([])
  bar = render(ContextToolbar)
  flushSync()
}
/** the controls with this coverage id (docs/testing/coverage.md), compared as text */
const commands = <T extends HTMLElement = HTMLButtonElement>(id: string, tag = 'button') =>
  [...document.querySelectorAll<T>(`${tag}[data-command]`)].filter(
    (e) => e.getAttribute('data-command') === `toolbar.${id}`,
  )
/** the one control with this id (`toolbar.` left out), or the one `match` picks */
const command = <T extends HTMLElement = HTMLButtonElement>(
  id: string,
  match: (e: T) => boolean = () => true,
  tag = 'button',
) => {
  const found = commands<T>(id, tag).filter(match)
  if (found.length !== 1) throw new Error(`${found.length} ${tag} toolbar.${id}`)
  return found[0]!
}
const press = async (b: HTMLElement) => {
  await fireEvent.click(b)
  flushSync()
}

describe('Format background', () => {
  const PICTURE = 'data:image/png;base64,iVBORw0KGgo='

  function withPicture(mode: 'fill' | 'stretch' | 'tile') {
    const doc = createDocument({ width: 800, height: 600 })
    doc.pages[0]!.backgroundImage = {
      src: PICTURE,
      mode,
      ...(mode === 'tile' ? { tile: { width: 64, height: 32 } } : {}),
    }
    open(doc)
  }
  const openPanel = () => press(command('page.Format background'))

  it('Remove image takes the picture off the page, and undo brings it back', async () => {
    withPicture('stretch')
    await openPanel()
    await press(command('background.Remove image'))
    expect(editor.page.backgroundImage).toBeUndefined()
    expect(commands('background.Remove image')).toHaveLength(0)
    editor.undo()
    expect(editor.page.backgroundImage?.src).toBe(PICTURE)
  })

  it('Stretch switches a tiled picture back to stretched and drops its tile size', async () => {
    withPicture('tile')
    await openPanel()
    await press(command('background.Stretch'))
    await vi.waitFor(() => expect(editor.page.backgroundImage?.mode).toBe('stretch'))
    expect(editor.page.backgroundImage?.tile).toBeUndefined()
    await press(command('background.Tile'))
    await vi.waitFor(() =>
      expect(editor.page.backgroundImage).toMatchObject({
        mode: 'tile',
        tile: { width: 64, height: 32 },
      }),
    )
  })

  it('Fill, Stretch and Tile in that order, Fill for a new picture', async () => {
    withPicture('stretch')
    await openPanel()
    const choices = [
      'background.Fill|picture covers the page',
      'background.Stretch',
      'background.Tile',
    ].map((id) => command(id))
    expect(choices.map((b) => b.textContent?.trim())).toEqual(['Fill', 'Stretch', 'Tile'])
    const order = [...document.querySelectorAll('[data-command^="toolbar.background."]')]
    expect(choices.map((b) => order.indexOf(b))).toEqual(
      [...choices.map((b) => order.indexOf(b))].sort((a, b) => a - b),
    )
    await press(command('background.Fill|picture covers the page'))
    await vi.waitFor(() => expect(editor.page.backgroundImage?.mode).toBe('fill'))
    expect(editor.page.backgroundImage?.tile).toBeUndefined()

    // a first picture on a page without one: Fill
    bar?.unmount()
    document.body.replaceChildren()
    open(createDocument({ width: 800, height: 600 }))
    await openPanel()
    const input = document.querySelector<HTMLInputElement>('[data-background-file]')!
    const file = new File([Uint8Array.from([137, 80, 78, 71])], 'sky.png', { type: 'image/png' })
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    await fireEvent.change(input)
    await vi.waitFor(() =>
      expect(editor.page.backgroundImage).toMatchObject({
        src: expect.stringMatching(/^data:image\/png/),
        mode: 'fill',
      }),
    )
  })

  it('Transparency writes the picture’s transparency as a fraction', async () => {
    withPicture('stretch')
    await openPanel()
    const slider = command<HTMLInputElement>('background.Transparency', () => true, 'input')
    slider.value = '35'
    await fireEvent.input(slider)
    await fireEvent.change(slider)
    flushSync()
    expect(editor.page.backgroundImage).toMatchObject({ src: PICTURE, transparency: 0.35 })
    editor.undo()
    expect(editor.page.backgroundImage?.transparency).toBeUndefined()
  })
})

describe('Colors', () => {
  function colourful() {
    const doc = createDocument({ width: 800, height: 600 })
    doc.pages[0]!.background = '#ffffff'
    doc.pages[0]!.elements = [
      createShape({ id: 'a', fill: '#e63946' }),
      createShape({ id: 'b', fill: '#2a9d8f' }),
      createShape({ id: 'c', fill: '#f4a261' }),
      createText({ id: 't', text: 'Title', color: '#1d3557' }),
    ]
    open(doc)
  }
  const fill = (id: string) => (editor.page.elements.find((e) => e.id === id) as ShapeElement).fill
  const accents = () => designPalette(editor.doc).filter((c) => !isNeutral(c))

  it('a swatch’s colour picker replaces that colour on every element', async () => {
    colourful()
    await press(command('page.Colors', (b) => !b.dataset.palette && !b.style.background))
    // the swatch of the red the first shape uses
    await press(command('page.Colors', (b) => b.style.background.includes('230, 57, 70')))
    const hex = await vi.waitFor(
      () =>
        [...document.querySelectorAll<HTMLInputElement>('input[data-command]')].find(
          (e) => e.getAttribute('data-command') === 'picker.hex-alpha.Color',
        ) ?? Promise.reject(new Error('no colour picker yet')),
    )
    hex.value = '#123abc'
    await fireEvent.input(hex)
    flushSync()
    expect(fill('a')).toBe('#123abc')
    expect(fill('b')).toBe('#2a9d8f')
  })

  it('Shuffle rotates the accent colours among the elements', async () => {
    colourful()
    const colour = (id: string) => {
      const el = editor.page.elements.find((e) => e.id === id)!
      return String(el.type === 'text' ? el.color : (el as ShapeElement).fill).toLowerCase()
    }
    const ids = ['a', 'b', 'c', 't']
    const before = ids.map(colour)
    const ring = accents().map((c) => c.toLowerCase())
    expect(ring).toHaveLength(4)
    await press(command('page.Colors', (b) => !b.dataset.palette && !b.style.background))
    await press(command('recolor.Shuffle'))
    // each accent becomes the next one in the design's palette
    expect(ids.map(colour)).toEqual(before.map((c) => ring[(ring.indexOf(c) + 1) % ring.length]))
    expect(editor.page.background).toBe('#ffffff')
  })

  it('Accents only maps the accents onto the palette and keeps the neutrals', async () => {
    colourful()
    await press(command('page.Colors', (b) => !b.dataset.palette && !b.style.background))
    await press(command('recolor.Accents only'))
    const palette = PRESET_PALETTES[0]!
    await press(command('page.Colors', (b) => b.dataset.palette === palette.name))
    const now = ['a', 'b', 'c'].map((id) => String(fill(id)).toLowerCase())
    for (const c of now) expect(palette.colors.map((p) => p.toLowerCase())).toContain(c)
    expect(editor.page.background).toBe('#ffffff')
  })

  it('Whole design maps the background too and keeps the text readable', async () => {
    colourful()
    await press(command('page.Colors', (b) => !b.dataset.palette && !b.style.background))
    const before = accents()
    const palette = PRESET_PALETTES.at(-1)!
    await press(command('recolor.Whole design'))
    await press(command('page.Colors', (b) => b.dataset.palette === palette.name))
    expect(accents()).not.toEqual(before)
    const changed = ['a', 'b', 'c'].some((id) =>
      palette.colors.map((p) => p.toLowerCase()).includes(String(fill(id)).toLowerCase()),
    )
    expect(changed).toBe(true)
  })
})

describe('Colors in a deck: the theme follows', () => {
  // the deck theme's accents are the slides' colours, as in a template-made deck
  function deck() {
    const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
    doc.theme = {
      ...structuredClone(OFFICE_THEME),
      colors: {
        ...OFFICE_THEME.colors,
        accent1: '#e63946',
        accent2: '#2a9d8f',
        accent3: '#f4a261',
      },
    }
    doc.pages[0]!.background = '#ffffff'
    doc.pages[0]!.elements = [
      createShape({ id: 'a', fill: '#e63946' }),
      createShape({ id: 'b', fill: '#2a9d8f' }),
      createShape({ id: 'c', fill: '#f4a261' }),
    ]
    open(doc)
  }
  const fill = (id: string) =>
    String((editor.page.elements.find((e) => e.id === id) as ShapeElement).fill).toLowerCase()
  const slots = () => {
    const c = editor.doc.theme!.colors
    return [c.accent1, c.accent2, c.accent3]
  }
  const openColors = () =>
    press(command('page.Colors', (b) => !b.dataset.palette && !b.style.background))

  it("a deck's page toolbar has Colors and no Themes button", () => {
    deck()
    expect(commands('page.Colors').length).toBeGreaterThan(0)
    expect(document.querySelector('[data-themes]')).toBeNull()
  })

  it('a palette from Colors moves the deck theme accents with the slides, and undo restores both', async () => {
    deck()
    await openColors()
    await press(command('recolor.Accents only'))
    await press(command('page.Colors', (b) => b.dataset.palette === PRESET_PALETTES[0]!.name))
    expect(fill('a')).not.toBe('#e63946')
    expect(slots()).toEqual(['a', 'b', 'c'].map(fill))
    // the rest of the theme stays
    expect(editor.doc.theme!.colors.accent4).toBe(OFFICE_THEME.colors.accent4)
    expect(editor.doc.theme!.fonts).toEqual(OFFICE_THEME.fonts)
    editor.undo()
    expect(['a', 'b', 'c'].map(fill)).toEqual(['#e63946', '#2a9d8f', '#f4a261'])
    expect(slots()).toEqual(['#e63946', '#2a9d8f', '#f4a261'])
  })

  it('Shuffle moves the deck theme accents with the slides', async () => {
    deck()
    await openColors()
    await press(command('recolor.Shuffle'))
    expect(fill('a')).not.toBe('#e63946')
    expect(slots()).toEqual(['a', 'b', 'c'].map(fill))
  })

  it('a swatch change of a theme colour moves that theme slot', async () => {
    deck()
    await openColors()
    await press(command('page.Colors', (b) => b.style.background.includes('230, 57, 70')))
    const hex = await vi.waitFor(
      () =>
        [...document.querySelectorAll<HTMLInputElement>('input[data-command]')].find(
          (e) => e.getAttribute('data-command') === 'picker.hex-alpha.Color',
        ) ?? Promise.reject(new Error('no colour picker yet')),
    )
    hex.value = '#123abc'
    await fireEvent.input(hex)
    flushSync()
    expect(fill('a')).toBe('#123abc')
    expect(slots()).toEqual(['#123abc', '#2a9d8f', '#f4a261'])
  })
})

describe('pages', () => {
  it('Add scene adds a scene to a video, and says so instead when the video is 30 minutes long', async () => {
    const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
    open(doc)
    await press(command('page.Add scene'))
    expect(editor.doc.pages).toHaveLength(2)
    expect(editor.pageIndex).toBe(1)
    // fill the video to its 30 minutes
    editor.mapDocument((d) => {
      while (!videoFull(d))
        d.pages.push({
          ...JSON.parse(JSON.stringify(d.pages[0]!)),
          id: `p${d.pages.length}`,
          advanceAfter: SCENE_MAX,
        })
    })
    const full = editor.doc.pages.length
    flushSync()
    expect(videoFull(editor.doc)).toBe(true)
    await press(command('page.Add scene'))
    expect(editor.doc.pages).toHaveLength(full)
    expect(lastToast()?.text).toBe('A video is at most 30 minutes long.')
  })

  it('Bulk create opens the bulk dialog on a page with {{fields}}', async () => {
    const doc = createDocument({ width: 800, height: 600 })
    doc.pages[0]!.elements = [createText({ text: 'Hello {{Name}}' })]
    open(doc)
    await press(command('page.Bulk create'))
    expect(ui.dialog).toBe('bulk')
  })
})
