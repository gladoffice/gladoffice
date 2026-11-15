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
import { finishDialog } from '../overlays.svelte'
import {
  deleteMyTemplate,
  loadMyTemplates,
  MAX_MY_TEMPLATES,
  myTemplates,
  saveMyTemplate,
  templateFromDeck,
} from './myTemplates.svelte'
import { loadLazyParts } from '../lazy-parts'

// the dialogs, panels and mode bars load when first shown; the app's idle preload fetches them early
beforeAll(() => loadLazyParts())

const stored = new Map<string, unknown>()
const storage = {
  get: async <T>(key: string, fallback: T) => (stored.has(key) ? (stored.get(key) as T) : fallback),
  set: async <T>(key: string, value: T) => void stored.set(key, value),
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
    expect((stored.get('artboard.my-templates') as { id: string }[]).map((tpl) => tpl.id)).toEqual([
      a.id,
    ])
    // at most MAX_MY_TEMPLATES, the oldest go
    for (let i = 0; i < MAX_MY_TEMPLATES + 2; i++)
      await saveMyTemplate(storage, templateFromDeck(sampleDeck(), `T${i}`))
    expect(myTemplates.list).toHaveLength(MAX_MY_TEMPLATES)
    expect(myTemplates.list[0]!.name).toBe(`T${MAX_MY_TEMPLATES + 1}`)
  })

  it('my templates head the Slides Templates panel and apply like library templates', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, {
      platform: { settings: storage },
      lang: 'en',
      onDirty: vi.fn(),
      onTitle: vi.fn(),
      request: vi.fn(),
    } as unknown as ArtboardEditorContext & { platform: Platform })
    dispose = () => handle.dispose()
    editor.loadDoc(sampleDeck())
    editor.activePanel = 'templates'
    flushSync()
    const button = (label: string) =>
      [...host.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.getAttribute('aria-label') === label || b.textContent?.trim() === label,
      )
    button('Save as template')!.click()
    await vi.waitFor(() => expect(stored.get('artboard.my-templates')).toHaveLength(1))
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
    await vi.waitFor(() => expect(stored.get('artboard.my-templates')).toEqual([]))
  })
})
