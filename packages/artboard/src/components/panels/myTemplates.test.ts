// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// My templates (docs/spec/editors.md, My templates (Slides)).
import type { Platform } from '@gladoffice/platform'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountEditor, type ArtboardEditorContext } from '../../mount'
import { editor } from '../../store/editorStore.svelte'
import type { ArtboardDocument, CanvasElement, ImageElement, MediaElement } from '../../types'
import { createDocument, createImage, createPage, createText } from '../../utils/factory'
import { docFromTemplate } from '../../utils/factory'
import { readGlad, writeGlad } from '../../export/glad-package'
import { finishDialog } from '../overlays.svelte'
import { TILE_PICTURE_WIDTH } from './TemplateTile.svelte'
import {
  deleteMyTemplate,
  loadMyTemplates,
  MAX_MY_TEMPLATES,
  myTemplates,
  saveMyTemplate,
  templateFromDeck,
} from './myTemplates.svelte'
import { loadLazyParts } from '../lazy-parts'
import { fromBase64 } from '@gladoffice/platform/base64'

// the dialogs, panels and mode bars load when first shown; the app's idle preload fetches them early
beforeAll(() => loadLazyParts())

const stored = new Map<string, unknown>()
const storage = {
  get: async <T>(key: string, fallback: T) => (stored.has(key) ? (stored.get(key) as T) : fallback),
  set: async <T>(key: string, value: T) => void stored.set(key, value),
}
/** the stored `.glad` files of My templates (docs/spec/editors/design-slides-more.md, Storage) */
const storedFiles = () => {
  const value = stored.get('artboard.my-templates') as { v: number; files: string[] }
  expect(value.v).toBe(1)
  return value.files
}

const media = (id: string): MediaElement =>
  ({
    id,
    type: 'media',
    kind: 'video',
    src: 'data:video/mp4;base64,AAAA',
    mimeType: 'video/mp4',
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    rotation: 0,
    opacity: 1,
  }) as MediaElement

function sampleDeck(): ArtboardDocument {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.name = 'Quarterly review'
  const first = doc.pages[0]!
  first.notes = 'Say hello'
  first.layout = 'title'
  first.transition = { effect: 'fade', duration: 600 }
  first.custom = ['transition']
  first.comments = [{ id: 'c', author: 'A', text: 'Fix', createdAt: 1 } as never]
  first.elements = [
    createText({ id: 'title', text: 'Q3 review', color: '#123456', custom: ['color'] }),
    createImage({ id: 'photo', src: 'data:image/png;base64,iVBORw0KGgo=' }),
    { ...createImage({ id: 'logo', src: 'data:image/png;base64,iVBORw0KGgo=' }), master: true },
    media('clip'),
    {
      id: 'group',
      type: 'group',
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      rotation: 0,
      opacity: 1,
      children: [
        media('inner-clip'),
        createText({ id: 'inner', text: 'Inner', custom: ['fontSize'] }),
      ],
    } as never,
  ]
  const hidden = createPage()
  hidden.hidden = true
  hidden.elements = [createText({ text: 'Secret' })]
  const last = createPage('#000000')
  last.elements = [createText({ text: 'Thanks' })]
  doc.pages.push(hidden, last)
  return doc
}

const all = (els: CanvasElement[]): CanvasElement[] =>
  els.flatMap((el) => (el.type === 'group' ? [el, ...all(el.children)] : [el]))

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
  Element.prototype.scrollIntoView = () => {}
  Element.prototype.scrollTo = () => {}
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never
})

beforeEach(() => {
  stored.clear()
  myTemplates.list = []
  myTemplates.loaded = false
})

let dispose: (() => void) | undefined
afterEach(() => {
  dispose?.()
  dispose = undefined
  document.body.replaceChildren()
})

describe('my templates', () => {
  it('a deck becomes a template of its visible slides without media, notes or comments', () => {
    const template = templateFromDeck(sampleDeck(), '  My style  ')
    expect(template).toMatchObject({
      name: 'My style',
      category: 'presentation',
      width: 1920,
      height: 1080,
    })
    expect(template.id).toMatch(/^my-/)
    expect(template.palette).toContain('#123456')
    // the hidden slide is left out
    expect(template.pages).toHaveLength(2)
    expect(template.pages[1]!.background).toBe('#000000')
    const [page] = template.pages
    expect(page!.notes).toBeUndefined()
    expect(page!.comments).toBeUndefined()
    expect(page!.layout).toBeUndefined()
    expect(page!.hidden).toBeUndefined()
    expect(page!.custom).toBeUndefined()
    const els = all(page!.elements)
    expect(els.some((el) => el.type === 'media')).toBe(false)
    expect(els.find((el) => el.type === 'text' && el.text === 'Inner')).toBeDefined()
    // a template never carries the user's own properties
    expect(els.filter((el) => el.custom)).toEqual([])
    const images = els.filter((el): el is ImageElement => el.type === 'image')
    // a picture on the slide becomes an empty frame; the master's logo stays
    expect(images.map((el) => el.src)).toEqual(['', 'data:image/png;base64,iVBORw0KGgo='])
    // without a name the deck's
    expect(templateFromDeck(sampleDeck(), ' ').name).toBe('Quarterly review')
  })

  it('my templates are stored newest first and deleted by id', async () => {
    const a = await saveMyTemplate(storage, templateFromDeck(sampleDeck(), 'A'))
    const b = await saveMyTemplate(storage, templateFromDeck(sampleDeck(), 'B'))
    expect(myTemplates.list.map((tpl) => tpl.name)).toEqual(['B', 'A'])
    // a fresh editor reads them back
    myTemplates.list = []
    myTemplates.loaded = false
    await loadMyTemplates(storage)
    expect(myTemplates.list.map((tpl) => tpl.id)).toEqual([b.id, a.id])
    await deleteMyTemplate(storage, b.id)
    expect(myTemplates.list.map((tpl) => tpl.id)).toEqual([a.id])
    // at most MAX_MY_TEMPLATES, the oldest go
    for (let i = 0; i < MAX_MY_TEMPLATES + 2; i++)
      await saveMyTemplate(storage, templateFromDeck(sampleDeck(), `T${i}`))
    expect(myTemplates.list).toHaveLength(MAX_MY_TEMPLATES)
    expect(myTemplates.list[0]!.name).toBe(`T${MAX_MY_TEMPLATES + 1}`)
  })

  it('my templates are stored as .glad files; a stored list of template objects is converted once', async () => {
    const old = templateFromDeck(sampleDeck(), 'Old')
    stored.set('artboard.my-templates', [old])
    await loadMyTemplates(storage)
    expect(myTemplates.list.map((tpl) => [tpl.id, tpl.name])).toEqual([[old.id, 'Old']])
    const [file] = storedFiles()
    const doc = await readGlad(fromBase64(file!))
    expect(doc).toMatchObject({ kind: 'deck', name: 'Old', template: old.id })
    // read back from the file
    myTemplates.loaded = false
    await loadMyTemplates(storage)
    expect(myTemplates.list.map((tpl) => [tpl.id, tpl.name, tpl.pageCount])).toEqual([
      [old.id, 'Old', old.pageCount],
    ])
    // a newer version's store is neither shown nor written over
    const newer = { v: 2, files: ['x'] }
    stored.set('artboard.my-templates', newer)
    myTemplates.loaded = false
    await loadMyTemplates(storage)
    expect(myTemplates.list).toEqual([])
    await saveMyTemplate(storage, templateFromDeck(sampleDeck(), 'New'))
    expect(stored.get('artboard.my-templates')).toEqual(newer)
  })

  /** the editor on a deck with the Templates panel open; `exported` hears its exports */
  async function panel(app?: 'desktop') {
    const host = document.body.appendChild(document.createElement('div'))
    const exported: { name: string; bytes: Uint8Array }[] = []
    const handle = await mountEditor(host, {
      platform: { settings: storage, ...(app ? { app } : {}) },
      lang: 'en',
      onDirty: vi.fn(),
      onTitle: vi.fn(),
      request: vi.fn(),
      exportFile: async (file: { name: string; bytes: Uint8Array }) => {
        exported.push(file)
        return true
      },
    } as unknown as ArtboardEditorContext & { platform: Platform })
    dispose = () => handle.dispose()
    editor.loadDoc(sampleDeck())
    editor.activePanel = 'templates'
    flushSync()
    await vi.waitFor(() => expect(host.querySelector('[data-my-templates]')).not.toBeNull())
    const button = (label: string) =>
      [...host.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.getAttribute('aria-label') === label || b.textContent?.trim() === label,
      )
    return { host, button, exported }
  }

  /** a deck's template as the file Save as template writes */
  const templateFile = async (name: string, kind: 'deck' | 'design' = 'deck') => {
    const doc = docFromTemplate(templateFromDeck(sampleDeck(), name))
    return new File([(await writeGlad({ ...doc, kind })) as BlobPart], `${name} template.glad`)
  }

  it('save as template writes a template file and keeps a cached copy', async () => {
    const { button, exported } = await panel()
    button('Save as template')!.click()
    await vi.waitFor(() => expect(exported).toHaveLength(1))
    expect(storedFiles()).toHaveLength(1)
    const [cached] = myTemplates.list
    expect(cached!.name).toBe('Quarterly review')
    expect(exported[0]!.name).toBe('Quarterly review template.glad')
    const doc = await readGlad(exported[0]!.bytes)
    expect(doc).toMatchObject({ kind: 'deck', name: 'Quarterly review', template: cached!.id })
    // the visible slides, a picture as an empty frame, no media or notes
    expect(doc.pages).toHaveLength(2)
    const els = all(doc.pages[0]!.elements)
    expect(els.some((el) => el.type === 'media')).toBe(false)
    expect(doc.pages[0]!.notes).toBeUndefined()
    expect(els.filter((el): el is ImageElement => el.type === 'image').map((el) => el.src)).toEqual(
      ['', 'data:image/png;base64,iVBORw0KGgo='],
    )
  })

  it('open template file applies it like a library template and adds it to My templates', async () => {
    const { applyTemplateFile } = await import('./myTemplates.svelte')
    await panel()
    const file = await templateFile('Brand')
    const pages = editor.doc.pages.length
    const applying = applyTemplateFile(storage, file)
    await vi.waitFor(() => expect(document.body.textContent).toContain('Add as new pages'))
    finishDialog('add')
    await applying
    expect(editor.doc.pages.length).toBe(pages + 2)
    expect(myTemplates.list.map((tpl) => tpl.name)).toEqual(['Brand'])
    expect(storedFiles()).toHaveLength(1)
    // the same file again replaces its browser copy
    const again = applyTemplateFile(storage, file)
    await vi.waitFor(() => expect(document.body.textContent).toContain('Add as new pages'))
    finishDialog(null)
    await again
    expect(myTemplates.list).toHaveLength(1)
  })

  it('a file that is not a deck is refused', async () => {
    const { applyTemplateFile } = await import('./myTemplates.svelte')
    await panel()
    const pages = editor.doc.pages.length
    await applyTemplateFile(storage, await templateFile('Poster', 'design'))
    await applyTemplateFile(storage, new File(['not a zip'], 'broken.glad'))
    await vi.waitFor(() => expect(document.body.textContent).toContain('Could not load template'))
    expect(editor.doc.pages.length).toBe(pages)
    expect(myTemplates.list).toEqual([])
  })

  it('the browser note is hidden in the desktop app', async () => {
    const web = await panel()
    expect(web.host.querySelector('[data-my-templates-note]')).not.toBeNull()
    expect(web.button('Open template file…')).toBeDefined()
    dispose?.()
    document.body.replaceChildren()
    const desktop = await panel('desktop')
    expect(desktop.button('Open template file…')).toBeDefined()
    expect(desktop.host.querySelector('[data-my-templates-note]')).toBeNull()
  })

  it('my templates head the Slides Templates panel and apply like library templates', async () => {
    const { host, button } = await panel()
    button('Save as template')!.click()
    await vi.waitFor(() => expect(storedFiles()).toHaveLength(1))
    flushSync()
    await tick()
    const tile = host.querySelector<HTMLButtonElement>('[data-my-template] > button')!
    expect(tile.textContent).toContain('Quarterly review')
    // it applies through the library's choices: add its pages
    const pages = editor.doc.pages.length
    tile.click()
    await vi.waitFor(() => expect(document.body.textContent).toContain('Add as new pages'))
    finishDialog('add')
    await vi.waitFor(() => expect(editor.doc.pages.length).toBe(pages + 2))
    button('Delete template')!.click()
    await vi.waitFor(() => expect(storedFiles()).toEqual([]))
  })

  it('the delete button sits at the corner of the preview picture', async () => {
    const { host, button } = await panel()
    button('Save as template')!.click()
    await vi.waitFor(() => expect(storedFiles()).toHaveLength(1))
    flushSync()
    await tick()
    const remove = button('Delete template')!
    // its box is the picture's: as wide as the tile's thumbnail, centred in a box shaped
    // like the tile's frame (jsdom lays nothing out, so the boxes' styles are compared)
    const style = (element: HTMLElement, property: string) =>
      element.style.getPropertyValue(property) || undefined
    const picture = remove.parentElement!
    expect(picture.hasAttribute('data-tile-picture')).toBe(true)
    // its width is min(this, 100%) in the stylesheet
    expect(style(picture, '--picture-width')).toBe(`${TILE_PICTURE_WIDTH}px`)
    const frame = host.querySelector<HTMLElement>('[data-my-template] .frame')!
    const ratio = style(frame, 'aspect-ratio')
    expect(ratio).toMatch(/^\d+ \/ \d+$/)
    const box = picture.parentElement!
    expect(style(box, 'aspect-ratio')).toBe(ratio)
    expect(style(box, 'max-height')).toBe(style(frame, 'max-height'))
    expect(style(picture, 'aspect-ratio')).toBe(ratio)
    // and not inside the tile's own button (a button in a button is not allowed)
    expect(remove.closest('[data-my-template] > button')).toBeNull()
  })
})
