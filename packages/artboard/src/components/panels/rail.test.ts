// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The slide rail's own commands (docs/spec/editors.md, Slide rail and Sections): the
// thumbnail menu's Paste as image, Reset slide and backgrounds, the section menu, New slide
// with a layout, the thumbnail buttons and Ctrl+A.
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { mountEditor, type ArtboardEditorContext } from '../../mount'
import { editor } from '../../store/editorStore.svelte'
import type { TextElement } from '../../types'
import { createDocument, createPage, createShape, createText } from '../../utils/factory'
import { loadLazyParts } from '../lazy-parts'
import PagesBar from './PagesBar.svelte'
import { lastToast } from '../../../dev/src/toasts'

vi.mock('../../export/rasterize', async (load) => ({
  ...(await load<typeof import('../../export/rasterize')>()),
  rasterizePageToDataUrl: async () => 'data:image/png;base64,c2xpZGU=',
}))
vi.mock('../picture', async (load) => ({
  ...(await load<typeof import('../picture')>()),
  pickPicture: (done: (src: string) => void) => done('data:image/png;base64,YmFja2dyb3VuZA=='),
}))

beforeAll(() => loadLazyParts())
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
  document.execCommand = (command) => {
    clipboardEvent(command)
    return true
  }
  Element.prototype.scrollIntoView = () => {}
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
})

async function open() {
  const host = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(host, {
    platform: { settings: { get: async (_: string, d: unknown) => d, set: async () => {} } },
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    blank: { width: 1920, height: 1080, kind: 'deck' as const, name: 'Talk' },
  } as unknown as ArtboardEditorContext)
  dispose = () => handle.dispose()
  flushSync()
  const rail = host.querySelector<HTMLElement>('[data-slide-rail]')!
  return { host, rail }
}

const thumbs = (rail: HTMLElement) => [...rail.querySelectorAll<HTMLElement>('[data-page-thumb]')]
/** right-click `target` and pick `label` from the menu that opens */
function pick(target: HTMLElement, label: string) {
  target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  flushSync()
  const item = [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (el) => el.textContent?.trim() === label,
  )
  if (!item) throw new Error(`no menu item ${label}`)
  item.click()
  flushSync()
}
/** what the system clipboard holds */
let system: Record<string, string> = {}
/** the browser's own copy, cut or paste */
function clipboardEvent(type: string) {
  const data = type === 'paste' ? system : {}
  const clipboardData = {
    types: Object.keys(data),
    getData: (t: string) => data[t] ?? '',
    setData: (t: string, v: string) => (data[t] = v),
  }
  const event = new Event(type, { bubbles: true, cancelable: true })
  // a cancelled copy or cut writes what was set, any other leaves the clipboard as it is
  if (!document.body.dispatchEvent(Object.assign(event, { clipboardData }))) system = data
  flushSync()
}
/** a clipboard key, then the browser's own event when nothing took the key */
function clipboardKey(target: HTMLElement, key: 'c' | 'x' | 'v') {
  const init = { key, code: `Key${key.toUpperCase()}`, ctrlKey: true }
  const down = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true })
  if (target.dispatchEvent(down)) clipboardEvent({ c: 'copy', x: 'cut', v: 'paste' }[key])
  flushSync()
}
const sectionHead = (rail: HTMLElement, name: string) =>
  rail.querySelector<HTMLElement>(`[data-section="${name}"] .section-name`)!
const sections = () =>
  (editor.doc.sections ?? []).map((s) => [
    s.name,
    editor.doc.pages.findIndex((p) => p.id === s.start),
  ])

describe('the thumbnail menu', () => {
  it('Paste as image puts the copied slide on the current slide as a picture', async () => {
    const { rail } = await open()
    editor.addPage()
    flushSync()
    pick(thumbs(rail)[0]!, 'Copy')
    pick(thumbs(rail)[1]!, 'Paste as image')
    await vi.waitFor(() => expect(editor.page.elements.some((e) => e.type === 'image')).toBe(true))
    const image = editor.page.elements.find((e) => e.type === 'image')!
    expect(image).toMatchObject({ src: 'data:image/png;base64,c2xpZGU=', width: 960, height: 540 })
    // no new slide: the picture goes on the slide shown
    expect(editor.doc.pages).toHaveLength(2)
  })

  it('Reset slide puts the placeholders back where the layout has them', async () => {
    const { rail } = await open()
    const title = editor.page.elements.find(
      (e): e is TextElement => e.type === 'text' && !!e.placeholder,
    )!
    const home = { x: title.x, y: title.y }
    editor.updateElements([title.id], { x: home.x + 300, y: home.y + 200 })
    editor.addPage()
    flushSync()
    pick(thumbs(rail)[0]!, 'Reset slide')
    const back = editor.doc.pages[0]!.elements.find((e) => e.id === title.id)!
    expect({ x: back.x, y: back.y }).toEqual(home)
  })

  it('Hide slide marks the thumbnail hidden, Show slide brings it back, and each is one undo step', async () => {
    const { rail } = await open()
    editor.addPage()
    flushSync()
    pick(thumbs(rail)[1]!, 'Hide slide')
    expect(editor.doc.pages.map((p) => !!p.hidden)).toEqual([false, true])
    // the thumbnail shows it: struck number, faded picture
    expect(thumbs(rail)[1]!.closest('[data-hidden-slide]')).not.toBeNull()
    expect(rail.querySelectorAll('[data-hidden-slide]')).toHaveLength(1)
    editor.undo()
    flushSync()
    expect(editor.doc.pages.map((p) => !!p.hidden)).toEqual([false, false])
    expect(rail.querySelectorAll('[data-hidden-slide]')).toHaveLength(0)
    editor.redo()
    flushSync()
    pick(thumbs(rail)[1]!, 'Show slide')
    expect(editor.doc.pages.map((p) => !!p.hidden)).toEqual([false, false])
    expect(rail.querySelectorAll('[data-hidden-slide]')).toHaveLength(0)
  })

  it("a hidden page's number is struck in the page strip", () => {
    editor.loadDoc({
      ...createDocument({ width: 1440, height: 900 }),
      kind: 'site',
      pages: [createPage(), { ...createPage(), hidden: true }],
    })
    const strip = mount(PagesBar, { target: document.body })
    dispose = () => void unmount(strip)
    flushSync()
    const labels = [...document.querySelectorAll('.page-label')]
    expect(labels.map((l) => l.classList.contains('struck'))).toEqual([false, true])
  })

  it("a website's page menu speaks of pages: Hide page, Show page", async () => {
    const { host } = await open()
    editor.loadDoc({
      ...createDocument({ width: 1440, height: 900 }),
      kind: 'site',
      pages: [createPage(), createPage()],
    })
    flushSync()
    pick(thumbs(host)[1]!, 'Hide page')
    expect(editor.doc.pages.map((p) => !!p.hidden)).toEqual([false, true])
    expect(thumbs(host)[1]!.title).toBe('Page 2 · Hidden page')
    pick(thumbs(host)[1]!, 'Show page')
    expect(editor.doc.pages.map((p) => !!p.hidden)).toEqual([false, false])
  })

  it('Paste: keep source formatting pastes the copied slide after the clicked one, as one undo step', async () => {
    const { rail } = await open()
    editor.mapDocument((d) => void (d.pages[0]!.background = '#123456'))
    editor.addPage()
    flushSync()
    const ids = editor.doc.pages.map((p) => p.id)
    pick(thumbs(rail)[0]!, 'Copy')
    pick(thumbs(rail)[1]!, 'Paste: keep source formatting')
    expect(editor.doc.pages).toHaveLength(3)
    expect(editor.doc.pages.slice(0, 2).map((p) => p.id)).toEqual(ids)
    expect(editor.doc.pages[2]!.background).toBe('#123456')
    expect(thumbs(rail)).toHaveLength(3)
    editor.undo()
    flushSync()
    expect(editor.doc.pages.map((p) => p.id)).toEqual(ids)
    expect(thumbs(rail)).toHaveLength(2)
  })

  it('Format background… shows the clicked slide with the background panel open', async () => {
    const { host, rail } = await open()
    editor.addPage()
    flushSync()
    pick(thumbs(rail)[0]!, 'Format background…')
    expect(editor.pageIndex).toBe(0)
    await vi.waitFor(() => {
      flushSync()
      expect(host.ownerDocument.querySelector('[data-background-panel]')).not.toBeNull()
    })
  })

  it('Change background image… fills the clicked slide with the picked picture', async () => {
    const { rail } = await open()
    editor.addPage()
    flushSync()
    pick(thumbs(rail)[0]!, 'Change background image…')
    expect(editor.doc.pages[0]!.backgroundImage).toMatchObject({
      src: 'data:image/png;base64,YmFja2dyb3VuZA==',
      mode: 'fill',
    })
    expect(editor.doc.pages[1]!.backgroundImage).toBeUndefined()
  })
})

describe('the section menu', () => {
  async function withSections() {
    const opened = await open()
    for (let i = 0; i < 3; i++) editor.addPage()
    editor.setPageIndex(1)
    editor.addSection('B')
    editor.setPageIndex(3)
    editor.addSection('C')
    flushSync()
    await tick()
    return opened
  }

  it('Move section up swaps a section with the one before, its slides going with it', async () => {
    const { rail } = await withSections()
    const ids = editor.doc.pages.map((p) => p.id)
    pick(sectionHead(rail, 'C'), 'Move section up')
    expect(editor.doc.pages.map((p) => p.id)).toEqual([ids[0], ids[3], ids[1], ids[2]])
    expect(sections()).toEqual([
      ['Default Section', 0],
      ['C', 1],
      ['B', 2],
    ])
  })

  it('Move section down swaps a section with the one after, its slides going with it, as one undo step', async () => {
    const { rail } = await withSections()
    const ids = editor.doc.pages.map((p) => p.id)
    pick(sectionHead(rail, 'B'), 'Move section down')
    expect(editor.doc.pages.map((p) => p.id)).toEqual([ids[0], ids[3], ids[1], ids[2]])
    expect(sections()).toEqual([
      ['Default Section', 0],
      ['C', 1],
      ['B', 2],
    ])
    // the rail shows the new order
    await tick()
    flushSync()
    const heads = [...rail.querySelectorAll<HTMLElement>('[data-section]')].map(
      (el) => el.dataset.section,
    )
    expect(heads).toEqual(['Default Section', 'C', 'B'])
    editor.undo()
    expect(editor.doc.pages.map((p) => p.id)).toEqual(ids)
    expect(sections()).toEqual([
      ['Default Section', 0],
      ['B', 1],
      ['C', 3],
    ])
  })

  it('Collapse all folds every section away and Expand all opens them', async () => {
    const { rail } = await withSections()
    pick(sectionHead(rail, 'B'), 'Collapse all')
    expect(editor.doc.sections!.every((s) => s.collapsed)).toBe(true)
    // only the slide shown stays in the rail
    expect(thumbs(rail)).toHaveLength(1)
    pick(sectionHead(rail, 'B'), 'Expand all')
    expect(editor.doc.sections!.every((s) => !s.collapsed)).toBe(true)
    expect(thumbs(rail)).toHaveLength(4)
  })

  it('Remove all sections keeps every slide and leaves no section', async () => {
    const { rail } = await withSections()
    pick(sectionHead(rail, 'C'), 'Remove all sections')
    expect(editor.doc.sections ?? []).toEqual([])
    expect(editor.doc.pages).toHaveLength(4)
    expect(rail.querySelector('[data-section]')).toBeNull()
    editor.undo()
    expect(sections()).toHaveLength(3)
  })
})

describe('the rail buttons and keys', () => {
  it('New slide with layout adds a slide with the picked layout after the current one', async () => {
    const { rail } = await open()
    rail.querySelector<HTMLButtonElement>('[data-add-slide-layout]')!.click()
    flushSync()
    const blank = document.body.querySelector<HTMLButtonElement>(
      '[data-layout-grid] [data-layout="blank"]',
    )
    const choice =
      blank ??
      document.body.querySelectorAll<HTMLButtonElement>('[data-layout-grid] [data-layout]')[1]!
    const layout = choice.getAttribute('data-layout')
    choice.click()
    flushSync()
    expect(editor.doc.pages).toHaveLength(2)
    expect(editor.pageIndex).toBe(1)
    expect(editor.page.layout).toBe(layout)
  })

  it("a thumbnail's Duplicate slide button copies it after itself", async () => {
    const { rail } = await open()
    editor.updateElements([editor.page.elements[0]!.id], { x: 123 })
    flushSync()
    thumbs(rail)[0]!
      .parentElement!.querySelector<HTMLButtonElement>('[aria-label="Duplicate slide"]')!
      .click()
    flushSync()
    expect(editor.doc.pages).toHaveLength(2)
    expect(editor.doc.pages[1]!.elements[0]!.x).toBe(123)
    expect(editor.doc.pages[1]!.id).not.toBe(editor.doc.pages[0]!.id)
  })

  it("a thumbnail's Delete slide button deletes it with Undo on the toast", async () => {
    const { rail } = await open()
    editor.addPage()
    flushSync()
    const ids = editor.doc.pages.map((p) => p.id)
    thumbs(rail)[0]!
      .parentElement!.querySelector<HTMLButtonElement>('[aria-label="Delete slide"]')!
      .click()
    flushSync()
    expect(editor.doc.pages.map((p) => p.id)).toEqual([ids[1]])
    const toast = lastToast()!
    expect(toast.action?.label).toBe('Undo')
    toast.action!.onClick()
    expect(editor.doc.pages.map((p) => p.id)).toEqual(ids)
  })

  it('Delete on a thumbnail hands the focus to the next slide, and keeps it in the rail', async () => {
    const { rail } = await open()
    editor.addPage()
    editor.addPage()
    flushSync()
    const press = async (at: number) => {
      const thumb = thumbs(rail)[at]!
      editor.setPageIndex(at)
      thumb.focus()
      thumb.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
      flushSync()
      await new Promise((resolve) => setTimeout(resolve))
      return document.activeElement
    }
    expect(await press(1)).toBe(thumbs(rail)[1])
    expect(rail.contains(await press(1))).toBe(true)
  })

  it('Ctrl+V in the rail pastes what was copied last: elements onto the slide chosen, else slides', async () => {
    const { rail } = await open()
    editor.addElements([createShape({ id: 'a' })])
    editor.addPage()
    editor.setPageIndex(0)
    flushSync()
    const shapes = () => editor.page.elements.filter((e) => e.type === 'shape').length
    clipboardKey(thumbs(rail)[1]!, 'c')
    editor.select(['a'])
    clipboardKey(document.body, 'c')
    editor.setPageIndex(1)
    clipboardKey(thumbs(rail)[1]!, 'v')
    expect([editor.doc.pages.length, editor.pageIndex, shapes()]).toEqual([2, 1, 1])
    clipboardKey(thumbs(rail)[0]!, 'c')
    clipboardKey(thumbs(rail)[1]!, 'v')
    expect([editor.doc.pages.length, editor.pageIndex]).toEqual([3, 2])
    clipboardKey(thumbs(rail)[2]!, 'x')
    expect(editor.doc.pages).toHaveLength(2)
    clipboardKey(thumbs(rail)[1]!, 'v')
    expect(editor.doc.pages).toHaveLength(3)
  })

  it('Ctrl+V in the rail pastes text copied in another program after a slide, never the slide', async () => {
    const { rail } = await open()
    editor.addElements([createText({ text: 'One\nTwo' })])
    flushSync()
    clipboardKey(thumbs(rail)[0]!, 'c')
    expect(system['text/plain']).toContain('One\nTwo')
    const [words, count] = [system['text/plain']!, editor.page.elements.length]
    system = { 'text/plain': 'Newer words' }
    clipboardKey(thumbs(rail)[0]!, 'v')
    await vi.waitFor(() => expect(editor.page.elements).toHaveLength(count + 1))
    expect(editor.page.elements.at(-1)).toMatchObject({ text: 'Newer words' })
    expect(editor.doc.pages).toHaveLength(1)
    // where the browser kept only its text, with the line ends of Windows
    system = { 'text/plain': words.replaceAll('\n', '\r\n') }
    clipboardKey(thumbs(rail)[0]!, 'v')
    await vi.waitFor(() => expect(editor.doc.pages).toHaveLength(2))
  })

  it("the thumbnail menu's Paste reads the clipboard: the slide copied, or newer text", async () => {
    const { rail } = await open()
    editor.addElements([createText({ text: 'Title' })])
    editor.addPage()
    editor.setPageIndex(0)
    flushSync()
    pick(thumbs(rail)[0]!, 'Copy')
    const read = async () => [
      {
        types: ['text/plain'],
        getType: async () => ({ text: async () => system['text/plain'] }),
      },
    ]
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { read } })
    pick(thumbs(rail)[1]!, 'Paste')
    await vi.waitFor(() => expect(editor.doc.pages).toHaveLength(3))
    expect(editor.pageIndex).toBe(2)
    system = { 'text/plain': 'Newer words' }
    const count = editor.doc.pages[1]!.elements.length
    pick(thumbs(rail)[1]!, 'Paste')
    await vi.waitFor(() => expect(editor.doc.pages[1]!.elements).toHaveLength(count + 1))
    expect(editor.doc.pages).toHaveLength(3)
    // where the browser refuses the clipboard, the slide copied last still pastes
    pick(thumbs(rail)[0]!, 'Copy')
    const refuse = () => Promise.reject(new DOMException('no', 'NotAllowedError'))
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { read: refuse } })
    pick(thumbs(rail)[1]!, 'Paste')
    await vi.waitFor(() => expect(editor.doc.pages).toHaveLength(4))
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined })
  })

  it("the thumbnail menu's Paste puts copied elements on the slide clicked", async () => {
    const { rail } = await open()
    editor.addElements([createShape({ id: 'a' })])
    editor.addPage()
    editor.setPageIndex(0)
    editor.select(['a'])
    editor.copySelection()
    flushSync()
    // a shape has no words, and a menu's read never sees the copy's mark
    const read = async () => []
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { read } })
    pick(thumbs(rail)[1]!, 'Paste')
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined })
    expect(editor.pageIndex).toBe(1)
    await vi.waitFor(() =>
      expect(editor.page.elements.filter((e) => e.type === 'shape')).toHaveLength(1),
    )
    expect(editor.doc.pages).toHaveLength(2)
  })

  it('Ctrl+A in the rail chooses every slide', async () => {
    const { rail } = await open()
    editor.addPage()
    editor.addPage()
    flushSync()
    thumbs(rail)[0]!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true, cancelable: true }),
    )
    flushSync()
    expect(editor.chosenPages).toEqual([0, 1, 2])
  })
})
