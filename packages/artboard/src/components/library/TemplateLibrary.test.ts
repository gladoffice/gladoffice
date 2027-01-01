// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The template library over the editor, through the mounted editor (docs/spec/editors/design.md,
// Template library in the editor; docs/spec/template-semantics.md, The choice, One template
// page; docs/spec/editors/presentation.md, Choose a template, New slide menu).
import { flushSync, tick } from 'svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { mountEditor, type ArtboardEditorContext } from '../../mount'
import { editor } from '../../store/editorStore.svelte'
import { copiedElements } from '../../store/shared-copy'
import type { ArtboardDocument, DocKind, Template } from '../../types'
import { createDocument, createPage, createText } from '../../utils/factory'
import { loadLazyParts } from '../lazy-parts'
import { ui } from '../uiState.svelte'
import { pick } from '../../../tests/select'

beforeAll(() => loadLazyParts())
beforeAll(() => {
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: Object.assign(new Set<FontFace>(), {
      ready: Promise.resolve(),
      load: async () => [],
      check: () => true,
    }),
  })
  delete (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  Element.prototype.scrollIntoView = () => {}
  Element.prototype.scrollTo = () => {}
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open')
  }
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never
})

let dispose: (() => void) | undefined
afterEach(() => {
  ui.templateLibrary = null
  dispose?.()
  dispose = undefined
  document.body.replaceChildren()
})

const template = (
  name: string,
  category: string,
  width: number,
  height: number,
  texts = [name],
): Template => ({
  id: name.toLowerCase().replace(/\s+/g, '-'),
  name,
  category,
  tags: [],
  width,
  height,
  palette: ['#ffffff'],
  lang: 'en',
  pages: texts.map((text, i) => ({
    ...createPage(i ? '#ffeedd' : '#0b3d2e'),
    id: `${name}-page-${i}`,
    elements: [createText({ role: 'title', text, x: 40, y: 40, width: 400 })],
  })),
})

async function open(
  doc: ArtboardDocument,
  catalog: Template[],
  load: (id: string, lang?: string) => Template | Promise<Template> = (id) =>
    catalog.find((m) => m.id === id)!,
  /** false: an editor mounted with no hosted catalogue (the templates capability left out) */
  hosted = true,
) {
  const host = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(host, {
    platform: {
      settings: { get: async (_: string, fallback: unknown) => fallback, set: async () => {} },
    },
    lang: 'en',
    blank: { width: doc.width, height: doc.height, kind: doc.kind },
    templates: hosted
      ? {
          index: catalog.map(({ id, category, tr }) => ({ id, category, ...(tr ? { tr } : {}) })),
          loadCategory: async (c: string) => catalog.filter((m) => m.category === c),
          load: async (id: string, lang?: string) => load(id, lang),
        }
      : undefined,
    openNew: vi.fn(),
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
  } as unknown as ArtboardEditorContext)
  dispose = () => handle.dispose()
  editor.loadDoc(doc)
  flushSync()
  await tick()
  const library = () => host.querySelector<HTMLElement>('[data-template-library]')
  /** the template names on the library's cards, in the order shown */
  const names = () =>
    [...(library()?.querySelectorAll('.card-name') ?? [])].map((n) => n.textContent?.trim() ?? '')
  return { host, library, names }
}

const deckWith = (text: string) => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as DocKind }
  doc.pages[0]!.elements = [createText({ text, placeholder: 'title' })]
  return doc
}

it('every design-based editor opens with no side panel', async () => {
  for (const kind of ['design', 'deck', 'site', 'video'] as DocKind[]) {
    const doc = { ...createDocument({ width: 1080, height: 1080 }), kind }
    const { host } = await open(doc, [])
    expect(editor.activePanel, kind).toBeNull()
    expect(host.querySelector('[data-side-panel] .body > *'), kind).toBeNull()
    dispose?.()
    dispose = undefined
    document.body.replaceChildren()
  }
})

it("the rail's Templates button opens the library over the editor, scoped to it", async () => {
  const catalog = [
    template('Deck one', 'presentation', 1920, 1080),
    template('Poster one', 'poster', 1080, 1350),
  ]
  const { host, library, names } = await open(deckWith(''), catalog)
  host.querySelector<HTMLButtonElement>('[data-command="panel.tab.templates"]')!.click()
  flushSync()
  await vi.waitFor(() => expect(library()).not.toBeNull())
  // no side panel: the library is a dialog over the editor
  expect(editor.activePanel).toBeNull()
  await vi.waitFor(() => expect(names()).toEqual(['Deck one']))
  library()!.querySelector<HTMLButtonElement>('[data-command="library.Close"]')!.click()
  flushSync()
  expect(ui.templateLibrary).toBeNull()
})

it("the library over the editor keeps the editor's shortcuts from the selection behind it", async () => {
  const doc = deckWith('Quarterly results')
  const { host, library } = await open(doc, [template('Deck one', 'presentation', 1920, 1080)])
  const title = editor.doc.pages[0]!.elements[0]!.id
  editor.select([title])
  ui.templateLibrary = {}
  flushSync()
  await vi.waitFor(() => expect(library()).not.toBeNull())
  expect(library()!.getAttribute('aria-modal')).toBe('true')
  const inside = library()!.querySelector<HTMLButtonElement>('[data-command="library.Close"]')!
  inside.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
  inside.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }))
  flushSync()
  expect(editor.doc.pages[0]!.elements.map((e) => e.id)).toContain(title)
  expect(host.isConnected).toBe(true)

  // Ctrl+V (a paste event) in the library pastes nothing on the slide behind it
  editor.copySelection()
  const count = editor.doc.pages[0]!.elements.length
  const paste = (target: EventTarget) => {
    const e = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(e, 'clipboardData', {
      value: { types: [], items: [], getData: () => copiedElements.get()!.text },
    })
    target.dispatchEvent(e)
  }
  paste(inside)
  await tick()
  expect(editor.doc.pages[0]!.elements).toHaveLength(count)
  // the library closed, the same paste reaches the slide
  ui.templateLibrary = null
  flushSync()
  paste(document.body)
  await vi.waitFor(() => expect(editor.doc.pages[0]!.elements).toHaveLength(count + 1))
})

it("the empty page's Choose a template opens the library", async () => {
  const { host } = await open(
    { ...createDocument({ width: 1080, height: 1350 }), kind: 'design' },
    [],
  )
  const choose = await vi.waitFor(() => {
    const found = host.querySelector<HTMLButtonElement>(
      '.artboard-empty-hint [data-command="canvas.Choose a template"]',
    )
    expect(found).not.toBeNull()
    return found!
  })
  choose.click()
  expect(ui.templateLibrary).toEqual({})
})

it("an empty website's page links to a website that exists already, and no other kind's does", async () => {
  const find = (host: HTMLElement) =>
    host.querySelector<HTMLAnchorElement>('.artboard-empty-hint a[target="_top"]')
  const size = { width: 1440, height: 1024 }
  for (const kind of ['design', 'app'] as const) {
    const { host } = await open({ ...createDocument(size), kind }, [])
    await vi.waitFor(() => expect(host.querySelector('.artboard-empty-hint')).not.toBeNull())
    expect(find(host), kind).toBeNull()
  }
  const { host } = await open({ ...createDocument(size), kind: 'site' }, [])
  await vi.waitFor(() => expect(find(host)).not.toBeNull())
  expect(find(host)!.textContent).toBe('Connect an existing website…')
  expect(find(host)!.hash).toBe('#/content')
  editor.addElements([createText({ text: 'Bakery' })])
  flushSync()
  expect(find(host)).toBeNull()
})

it("the empty deck's Or Choose a template shows only while the deck is empty", async () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as DocKind }
  doc.pages[0]!.elements = [createText({ text: '', placeholder: 'title', y: 100, height: 200 })]
  const { host } = await open(doc, [template('Deck one', 'presentation', 1920, 1080)])
  editor.viewportSize = { width: 1200, height: 800 }
  editor.zoom = 0.5
  editor.pan = { x: 120, y: 60 }
  flushSync()
  const pill = () => host.querySelector<HTMLElement>('[data-choose-template]')
  await vi.waitFor(() => expect(pill()).not.toBeNull())
  // "Or", then the button; never in the slide itself; no zoom change
  expect(pill()!.textContent?.replace(/\s+/g, ' ').trim()).toBe('Or Choose a template')
  expect(pill()!.closest('[data-page-id]')).toBeNull()
  expect(editor.zoom).toBe(0.5)
  pill()!.querySelector<HTMLButtonElement>('button')!.click()
  expect(ui.templateLibrary).toEqual({})
  ui.templateLibrary = null
  // text in a placeholder, a second slide: gone; empty again: back
  editor.mapDocument((d) => {
    const title = d.pages[0]!.elements[0]!
    if (title.type === 'text') title.text = 'Hello'
  })
  flushSync()
  expect(pill()).toBeNull()
  editor.undo()
  flushSync()
  expect(pill()).not.toBeNull()
  editor.addPage(0)
  flushSync()
  expect(pill()).toBeNull()
})

it('the preview page shows the choices instead of Use this template', async () => {
  const catalog = [template('Deck one', 'presentation', 1920, 1080)]
  const { library } = await open(deckWith('Quarterly results'), catalog)
  ui.templateLibrary = { id: 'deck-one', lang: 'en' }
  flushSync()
  const choices = await vi.waitFor(() => {
    const found = [...(library()?.querySelectorAll('[data-template-choice]') ?? [])]
    expect(found.length).toBeGreaterThan(0)
    return found
  })
  expect(choices.map((b) => b.getAttribute('data-template-choice'))).toEqual([
    'keep',
    'keep-page',
    'add',
    'design',
    'new',
  ])
  // the Template | My content switch is on the preview page, in the editor alone
  expect(library()!.querySelector('[data-template-preview]')).not.toBeNull()
  // Apply to every slide: one undo step, the library closes
  const before = editor.doc
  ;(choices[0] as HTMLButtonElement).click()
  await vi.waitFor(() => expect(ui.templateLibrary).toBeNull())
  expect(editor.doc.pages[0]!.background).toBe('#0b3d2e')
  editor.undo()
  expect(editor.doc).toBe(before)
})

it('applies the template in the language the preview shows', async () => {
  const english = { ...template('Poster one', 'poster', 1080, 1350), tr: ['fr'] }
  // a translation says its language, as the loader's does
  const french = { ...template('Poster one', 'poster', 1080, 1350, ['Affiche']), lang: 'fr' }
  const loads: string[] = []
  const { library } = await open(
    { ...createDocument({ width: 1080, height: 1350 }), kind: 'design' },
    [english],
    (_id, lang) => {
      loads.push(lang ?? '')
      return lang === 'fr' ? french : english
    },
  )
  // the shell's preview chose French
  ui.templateLibrary = { id: english.id, lang: 'fr' }
  flushSync()
  const use = await vi.waitFor(() => {
    const found = library()?.querySelector<HTMLButtonElement>('[data-template-choice="use"]')
    expect(found).toBeTruthy()
    return found!
  })
  await vi.waitFor(() => expect(loads).toContain('fr'))
  use.click()
  await vi.waitFor(() => expect(ui.templateLibrary).toBeNull())
  expect(editor.doc.pages[0]!.elements.map((e) => (e.type === 'text' ? e.text : ''))).toEqual([
    'Affiche',
  ])
})

it('after a language switch the page buttons wait for that language, never the one before', async () => {
  const english = {
    ...template('Deck four', 'presentation', 1920, 1080, ['Hello', 'More']),
    tr: ['fr'],
  }
  const french = {
    ...template('Deck four', 'presentation', 1920, 1080, ['Bonjour', 'Plus']),
    lang: 'fr',
  }
  // French takes a while to come
  let arrive = () => {}
  const slow = new Promise<void>((resolve) => (arrive = resolve))
  const { library } = await open(deckWith('Quarterly results'), [english], (_id, lang) =>
    lang === 'fr' ? slow.then(() => french) : english,
  )
  ui.templateLibrary = { id: english.id, lang: 'en' }
  flushSync()
  const lang = await vi.waitFor(() => {
    const found = library()?.querySelector<HTMLButtonElement>('.template-preview-lang')
    expect(found).toBeTruthy()
    expect(library()!.querySelector<HTMLButtonElement>('[data-template-page-add]')?.disabled).toBe(
      false,
    )
    return found!
  })
  pick(lang, 'fr')
  // the English text is no longer offered
  expect(library()!.querySelector<HTMLButtonElement>('[data-template-page-add]')?.disabled).toBe(
    true,
  )
  arrive()
  await vi.waitFor(() =>
    expect(library()!.querySelector<HTMLButtonElement>('[data-template-page-add]')?.disabled).toBe(
      false,
    ),
  )
  library()!.querySelectorAll<HTMLButtonElement>('[data-template-page-add]')[0]!.click()
  await vi.waitFor(() => expect(editor.doc.pages).toHaveLength(2))
  expect(editor.doc.pages[1]!.elements.map((e) => (e.type === 'text' ? e.text : ''))).toEqual([
    'Bonjour',
  ])
})

it("My content shows the page at the document's size, not the template's", async () => {
  // jsdom lays nothing out: the stage has a size
  const sized = (name: 'clientWidth' | 'clientHeight', px: number) =>
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => px })
  sized('clientWidth', 800)
  sized('clientHeight', 600)
  try {
    const design = { ...createDocument({ width: 1920, height: 1080 }), kind: 'design' as DocKind }
    design.pages[0]!.elements = [createText({ text: 'Wide words', role: 'title', x: 1500 })]
    const tall = template('Tall one', 'poster', 1080, 1920)
    const { library } = await open(design, [tall])
    ui.templateLibrary = { id: tall.id }
    flushSync()
    const mine = await vi.waitFor(() => {
      const found = [
        ...(library()?.querySelectorAll<HTMLButtonElement>('[data-template-preview] button') ?? []),
      ].find((b) => b.textContent?.trim() === 'My content')
      expect(found).toBeTruthy()
      return found!
    })
    mine.click()
    await vi.waitFor(() =>
      expect(
        library()!.querySelector('.page-frame [style*="width: 1920px"][style*="height: 1080px"]'),
      ).not.toBeNull(),
    )
  } finally {
    delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth
    delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight
  }
})

it('Add this page puts that template page after the current one, in one undo step', async () => {
  // a name of its own: loaded templates are cached by id
  const catalog = [template('Deck two', 'presentation', 1920, 1080, ['First', 'Second'])]
  const { library } = await open(deckWith('Quarterly results'), catalog)
  ui.templateLibrary = { id: 'deck-two' }
  flushSync()
  const add = await vi.waitFor(() => {
    const found = library()?.querySelectorAll<HTMLButtonElement>('[data-template-page-add]')
    expect(found?.length).toBe(2)
    return found!
  })
  expect(library()!.querySelectorAll('[data-template-page-layout]')).toHaveLength(2)
  const before = editor.doc
  add[1]!.click()
  await vi.waitFor(() => expect(editor.doc.pages).toHaveLength(2))
  expect(editor.doc.pages[1]!.elements.map((e) => (e.type === 'text' ? e.text : ''))).toEqual([
    'Second',
  ])
  editor.undo()
  expect(editor.doc).toBe(before)
})

it("This size keeps the open design's shape, and every size when there is none", async () => {
  const catalog = [
    template('Tall poster', 'poster', 1080, 1350),
    template('Wide poster', 'poster', 1920, 1080),
  ]
  const { names } = await open(
    { ...createDocument({ width: 1080, height: 1350 }), kind: 'design' },
    catalog,
  )
  ui.templateLibrary = {}
  flushSync()
  await vi.waitFor(() => expect(names()).toEqual(['Tall poster']))
  // a shape no template has: every size
  ui.templateLibrary = null
  flushSync()
  editor.loadDoc({ ...createDocument({ width: 500, height: 500 }), kind: 'design' })
  ui.templateLibrary = {}
  flushSync()
  await vi.waitFor(() => expect(names().sort()).toEqual(['Tall poster', 'Wide poster']))
})

it("the Design library's All view filters by size before it takes the categories in turn", async () => {
  // the library's ranked order: a wide poster first, then two portrait posters and a flyer
  const catalog = [
    template('Wide poster', 'poster', 1920, 1080),
    template('Poster A', 'poster', 1080, 1350),
    template('Poster B', 'poster', 1080, 1350),
    template('Flyer', 'flyer', 1080, 1350),
  ]
  const { names } = await open(
    { ...createDocument({ width: 1080, height: 1350 }), kind: 'design' },
    catalog,
  )
  ui.templateLibrary = {}
  flushSync()
  await vi.waitFor(() => expect(names()).toEqual(['Poster A', 'Flyer', 'Poster B']))
})

it("the New slide menu's From this template adds a page of the deck's template", async () => {
  const deck = template('Deck three', 'presentation', 1920, 1080, ['First', 'Second'])
  const doc = { ...deckWith('Hello'), template: deck.id }
  const { host } = await open(doc, [deck])
  host.querySelector<HTMLButtonElement>('[data-add-slide-layout]')!.click()
  flushSync()
  const pages = await vi.waitFor(() => {
    const found = host.querySelectorAll<HTMLButtonElement>('[data-template-pages] button')
    expect(found).toHaveLength(2)
    return found
  })
  // the deck's layouts follow
  expect(host.querySelector('[data-template-pages] ~ [data-layout-grid]')).not.toBeNull()
  pages[1]!.click()
  await vi.waitFor(() => expect(editor.doc.pages).toHaveLength(2))
  expect(editor.pageIndex).toBe(1)
  // a deck from no template: no group
  editor.loadDoc(deckWith('Hello'))
  flushSync()
  host.querySelector<HTMLButtonElement>('[data-add-slide-layout]')!.click()
  flushSync()
  await tick()
  expect(host.querySelector('[data-template-pages]')).toBeNull()
})

it("the Layout menu suggests the pages of the deck's template that hold the slide's content", async () => {
  const deck = template('Deck four', 'presentation', 1920, 1080, ['First', 'Second'])
  // a page with no place for text loses the title: never suggested
  deck.pages.push({ ...createPage('#ffffff'), id: 'picture-only', elements: [] })
  const { host } = await open({ ...deckWith('Hello'), template: deck.id }, [deck])
  editor.select([])
  flushSync()
  const layoutMenu = () => {
    host.querySelector<HTMLButtonElement>('[data-change-layout]')!.click()
    flushSync()
  }
  layoutMenu()
  const pages = await vi.waitFor(() => {
    const found = document.querySelectorAll<HTMLButtonElement>('[data-suggested-layout]')
    expect(found.length).toBeGreaterThan(0)
    return [...found]
  })
  expect(pages.map((b) => b.dataset.suggestedLayout)).not.toContain('3')
  const second = pages.find((b) => b.dataset.suggestedLayout === '2')!
  second.click()
  await vi.waitFor(() => expect(editor.page.background).toBe('#ffeedd'))
  expect(editor.doc.pages).toHaveLength(1)
  expect(JSON.stringify(editor.page.elements)).toContain('Hello')
  editor.undo()
  expect(editor.page.background).not.toBe('#ffeedd')
  // a deck from no template: the layouts alone
  editor.loadDoc(deckWith('Hello'))
  flushSync()
  layoutMenu()
  await tick()
  expect(document.querySelector('[data-layout-grid]')).not.toBeNull()
  expect(document.querySelector('[data-suggested-layouts]')).toBeNull()
})

it('deleting the last of My templates leaves its category for all templates', async () => {
  const { myTemplates } = await import('../panels/myTemplates.svelte')
  const own = { ...template('Mine', 'presentation', 1920, 1080), id: 'my-own' }
  myTemplates.list = [own]
  myTemplates.loaded = true
  try {
    const catalog = [template('Deck one', 'presentation', 1920, 1080)]
    const { library, names } = await open(deckWith('Hello'), catalog)
    ui.templateLibrary = {}
    flushSync()
    const chip = await vi.waitFor(() => {
      const found = [...(library()?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
        (b) => b.textContent?.trim().startsWith('My templates'),
      )
      expect(found).toBeTruthy()
      return found!
    })
    chip.click()
    await vi.waitFor(() => expect(names()).toEqual(['Mine']))
    myTemplates.list = []
    flushSync()
    await vi.waitFor(() => expect(names()).toEqual(['Deck one']))
    expect(library()!.textContent).not.toContain('Could not load')
  } finally {
    myTemplates.list = []
    myTemplates.loaded = false
  }
})

it('a template file opened without a hosted catalogue previews in My templates', async () => {
  const { myTemplates } = await import('../panels/myTemplates.svelte')
  const own = { ...template('Mine', 'presentation', 1920, 1080), id: 'my-offline' }
  myTemplates.list = [own]
  myTemplates.loaded = true
  try {
    const { library } = await open(deckWith('Hello'), [], undefined, false)
    ui.templateLibrary = { id: own.id }
    flushSync()
    await vi.waitFor(() =>
      expect(library()?.querySelector('[data-template-choice]')).not.toBeNull(),
    )
    expect(library()!.textContent).toContain('Mine')
  } finally {
    myTemplates.list = []
    myTemplates.loaded = false
  }
})

it('the New slide menu offers the pages of a deck made from My templates', async () => {
  const { myTemplates } = await import('../panels/myTemplates.svelte')
  const own = { ...template('Mine', 'presentation', 1920, 1080, ['One', 'Two']), id: 'my-own' }
  myTemplates.list = [own]
  myTemplates.loaded = true
  try {
    const { host } = await open({ ...deckWith('Hello'), template: own.id }, [])
    host.querySelector<HTMLButtonElement>('[data-add-slide-layout]')!.click()
    flushSync()
    await vi.waitFor(() =>
      expect(host.querySelectorAll('[data-template-pages] button')).toHaveLength(2),
    )
  } finally {
    myTemplates.list = []
    myTemplates.loaded = false
  }
})
