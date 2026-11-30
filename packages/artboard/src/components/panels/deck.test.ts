// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Slides layout (8b step 1): a deck gets a vertical slide rail and speaker notes.
import { flushSync, tick } from 'svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { readGlad } from '../../export/glad-package'
import { mountEditor, type ArtboardEditorContext } from '../../mount'
import { editor } from '../../store/editorStore.svelte'
import { loadLazyParts } from '../lazy-parts'
import { clearToast, lastToast } from '../../../dev/src/toasts'

// the dialogs and panels load when first shown; the app's idle preload fetches them early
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

async function open(blank: ArtboardEditorContext['blank']) {
  const host = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(host, {
    platform: { settings: { get: async (_: string, d: unknown) => d, set: async () => {} } },
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    blank,
  } as unknown as ArtboardEditorContext)
  dispose = () => handle.dispose()
  flushSync()
  return { host, handle }
}

const deck = { width: 1920, height: 1080, kind: 'deck' as const, name: 'Talk' }

describe('slides layout', () => {
  it('a deck has a vertical slide rail and speaker notes; a design keeps the page strip', async () => {
    const slides = await open(deck)
    expect(slides.host.querySelector('[data-slide-rail]')).not.toBeNull()
    expect(slides.host.querySelector('[data-page-strip]')).toBeNull()
    expect(slides.host.querySelector('textarea[data-speaker-notes]')).not.toBeNull()
    // the asset panels make room for the slide
    expect(editor.activePanel).toBeNull()
    dispose?.()
    document.body.replaceChildren()
    const design = await open({ width: 1080, height: 1080 })
    expect(design.host.querySelector('[data-slide-rail]')).toBeNull()
    expect(design.host.querySelector('[data-speaker-notes]')).toBeNull()
  })

  // every deck opens with its slides shown (docs/spec/editors/presentation.md, owner decision 2026-11-21)
  const fold = (host: HTMLElement) => {
    host.querySelector<HTMLElement>('[data-command="panel.status.Pages"]')!.click()
    flushSync()
  }
  const reopen = async (blank: ArtboardEditorContext['blank']) => {
    dispose?.()
    document.body.replaceChildren()
    return (await open(blank)).host
  }

  it('a deck opened after the rail was folded shows the rail', async () => {
    const first = await open(deck)
    fold(first.host)
    expect(first.host.querySelector('[data-slide-rail]')).toBeNull()
    expect(localStorage.getItem('gladoffice.artboard.railCollapsed')).toBeNull()
    const next = await reopen(deck)
    expect(next.querySelector('[data-slide-rail]')).not.toBeNull()
  })

  it('Hide notes folds the speaker notes and Show notes brings them back, notes kept', async () => {
    const { host } = await open(deck)
    const notes = () => host.querySelector<HTMLTextAreaElement>('textarea[data-speaker-notes]')
    notes()!.value = 'Thank the hosts'
    notes()!.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    expect(editor.page.notes).toBe('Thank the hosts')
    const toggle = () => host.querySelector<HTMLButtonElement>('[data-command="notes.toggle"]')!
    expect(toggle().getAttribute('aria-label')).toBe('Hide notes')
    toggle().click()
    flushSync()
    expect(notes()).toBeNull()
    expect(toggle().getAttribute('aria-expanded')).toBe('false')
    expect(toggle().getAttribute('aria-label')).toBe('Show notes')
    toggle().click()
    flushSync()
    expect(notes()!.value).toBe('Thank the hosts')
    expect(editor.page.notes).toBe('Thank the hosts')
  })

  it('folding the rail holds within the open deck', async () => {
    const { host } = await open(deck)
    host.querySelector<HTMLElement>('[data-add-slide]')!.click()
    flushSync()
    fold(host)
    editor.pageIndex = 0
    flushSync()
    expect(host.querySelector('[data-slide-rail]')).toBeNull()
    fold(host)
    expect(host.querySelector('[data-slide-rail]')).not.toBeNull()
  })

  it('a design keeps its remembered page strip after a deck opens', async () => {
    const design = await open({ width: 1080, height: 1080 })
    fold(design.host)
    expect(design.host.querySelector('[data-page-strip]')).toBeNull()
    expect(localStorage.getItem('gladoffice.artboard.pagesCollapsed')).toBe('1')
    const slides = await reopen(deck)
    expect(slides.querySelector('[data-slide-rail]')).not.toBeNull()
    fold(slides)
    const again = await reopen({ width: 1080, height: 1080 })
    expect(again.querySelector('[data-page-strip]')).toBeNull()
    expect(localStorage.getItem('gladoffice.artboard.pagesCollapsed')).toBe('1')
    fold(again)
    expect(again.querySelector('[data-page-strip]')).not.toBeNull()
  })

  it('the rail handle resizes with the arrow keys and a double-click resets it', async () => {
    localStorage.removeItem('gladoffice.artboard.railWidth:deck')
    const { host } = await open(deck)
    const rail = host.querySelector<HTMLElement>('[data-slide-rail]')!
    const handle = host.querySelector<HTMLElement>('[data-rail-resize]')!
    expect(handle.getAttribute('role')).toBe('separator')
    expect(handle.getAttribute('aria-orientation')).toBe('vertical')
    expect(handle.tabIndex).toBe(0)
    expect(rail.style.width).toBe('196px')
    const key = (k: string) => {
      handle.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }))
      flushSync()
    }
    key('ArrowRight')
    expect(rail.style.width).toBe('212px')
    expect(handle.getAttribute('aria-valuenow')).toBe('212')
    // the thumbnails follow the width
    expect(rail.querySelector<HTMLElement>('[data-page-thumb] [style*="width"]')!.style.width).toBe(
      '164px',
    )
    expect(localStorage.getItem('gladoffice.artboard.railWidth:deck')).toBe('212')
    key('End')
    expect(rail.style.width).toBe('480px')
    key('ArrowRight')
    expect(rail.style.width).toBe('480px')
    handle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    flushSync()
    expect(rail.style.width).toBe('196px')
    expect(localStorage.getItem('gladoffice.artboard.railWidth:deck')).toBe('196')
    // a design has no rail and no handle
    dispose?.()
    document.body.replaceChildren()
    const design = await open({ width: 1080, height: 1080 })
    expect(design.host.querySelector('[data-rail-resize]')).toBeNull()
  })

  it('the notes handle resizes by drag, arrow keys, Home and End, and a double-click resets it', async () => {
    localStorage.removeItem('gladoffice.artboard.notesHeight:deck')
    const { host } = await open(deck)
    const pane = host.querySelector<HTMLElement>('[data-notes-pane]')!
    const handle = host.querySelector<HTMLElement>('[data-notes-resize]')!
    expect(handle.getAttribute('role')).toBe('separator')
    expect(handle.getAttribute('aria-orientation')).toBe('horizontal')
    expect(handle.getAttribute('aria-label')).toBe('Resize speaker notes')
    expect(handle.tabIndex).toBe(0)
    expect([handle.getAttribute('aria-valuemin'), handle.getAttribute('aria-valuemax')]).toEqual([
      '64',
      '400',
    ])
    // the grip line shows where to drag
    expect(handle.querySelector('span[aria-hidden="true"]')).not.toBeNull()
    expect(pane.style.height).toBe('112px')
    const key = (k: string) => {
      handle.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }))
      flushSync()
    }
    key('ArrowUp')
    expect(pane.style.height).toBe('128px')
    expect(handle.getAttribute('aria-valuenow')).toBe('128')
    key('ArrowDown')
    key('ArrowDown')
    expect(pane.style.height).toBe('96px')
    key('End')
    expect(pane.style.height).toBe('400px')
    key('Home')
    expect(pane.style.height).toBe('64px')
    expect(localStorage.getItem('gladoffice.artboard.notesHeight:deck')).toBe('64')
    handle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    flushSync()
    expect(pane.style.height).toBe('112px')
    // dragging up grows the notes; the height is kept when the drag ends
    const pointer = (type: string, clientY: number) => {
      handle.dispatchEvent(
        new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, clientY }),
      )
      flushSync()
    }
    pointer('pointerdown', 500)
    pointer('pointermove', 440)
    expect(pane.style.height).toBe('172px')
    pointer('pointerup', 440)
    expect(localStorage.getItem('gladoffice.artboard.notesHeight:deck')).toBe('172')
    // the next deck opens at the kept height
    dispose?.()
    document.body.replaceChildren()
    const again = await open(deck)
    expect(again.host.querySelector<HTMLElement>('[data-notes-pane]')!.style.height).toBe('172px')
  })

  it('the side panel resizes on its inner edge and keeps its width per kind', async () => {
    localStorage.removeItem('gladoffice.artboard.panelWidth:design')
    const { host } = await open({ width: 1080, height: 1080 })
    editor.activePanel = 'elements'
    flushSync()
    const panel = host.querySelector<HTMLElement>('[data-side-panel]')!
    const handle = host.querySelector<HTMLElement>('[data-panel-resize]')!
    expect(handle.getAttribute('aria-orientation')).toBe('vertical')
    expect(handle.getAttribute('aria-label')).toBe('Resize side panel')
    expect(panel.style.width).toBe('300px')
    handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    flushSync()
    expect(panel.style.width).toBe('316px')
    handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    flushSync()
    expect(panel.style.width).toBe('560px')
    expect(localStorage.getItem('gladoffice.artboard.panelWidth:design')).toBe('560')
    // a deck has its own width, and both a panel handle and a rail handle
    dispose?.()
    document.body.replaceChildren()
    const slides = await open(deck)
    editor.activePanel = 'text'
    flushSync()
    expect(slides.host.querySelector<HTMLElement>('[data-side-panel]')!.style.width).toBe('300px')
    expect(slides.host.querySelector('[data-rail-resize]')).not.toBeNull()
  })

  it('the rail adds slides and moves through them with the arrow keys', async () => {
    const { host } = await open(deck)
    const rail = host.querySelector<HTMLElement>('[data-slide-rail]')!
    rail.querySelector<HTMLButtonElement>('[data-add-slide]')!.click()
    flushSync()
    expect(editor.doc.pages).toHaveLength(2)
    expect(editor.pageIndex).toBe(1)
    rail.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
    flushSync()
    expect(editor.pageIndex).toBe(0)
    rail.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    flushSync()
    expect(editor.pageIndex).toBe(1)
  })

  it('cutting every slide copies them and offers no Undo for an unrelated edit', async () => {
    const { host } = await open(deck)
    const rail = host.querySelector<HTMLElement>('[data-slide-rail]')!
    rail.querySelector<HTMLButtonElement>('[data-add-slide]')!.click()
    flushSync()
    clearToast()
    editor.chooseAllPages()
    rail.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', ctrlKey: true, bubbles: true }))
    flushSync()
    // the last slide cannot go: nothing is deleted, so there is nothing to undo
    expect(editor.doc.pages).toHaveLength(2)
    expect(lastToast()).toBeNull()
  })

  it('the rail scrolls the current slide into view past a collapsed section', async () => {
    const { host } = await open(deck)
    const rail = host.querySelector<HTMLElement>('[data-slide-rail]')!
    for (let i = 0; i < 3; i++) rail.querySelector<HTMLButtonElement>('[data-add-slide]')!.click()
    // slides 2 and 3 in a section, folded away; slide 4 after it
    editor.setPageIndex(1)
    editor.addSection('Middle')
    editor.setPageIndex(3)
    editor.addSection('End')
    editor.collapseSections(true, editor.doc.sections![1]!.id)
    flushSync()
    const scrolled: (string | null)[] = []
    const spy = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (
      this: Element,
    ) {
      scrolled.push(this.getAttribute('data-page-index'))
    })
    editor.setPageIndex(0)
    flushSync()
    editor.setPageIndex(3)
    flushSync()
    spy.mockRestore()
    expect(scrolled.at(-1)).toBe('3')
  })

  it('speaker notes belong to their slide, undo, and survive save', async () => {
    const { host, handle } = await open(deck)
    const notes = () => host.querySelector<HTMLTextAreaElement>('textarea[data-speaker-notes]')!
    notes().value = 'Welcome everyone'
    notes().dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    expect(editor.page.notes).toBe('Welcome everyone')
    editor.addPage()
    flushSync()
    await tick()
    expect(notes().value).toBe('')
    editor.setPageIndex(0)
    flushSync()
    await tick()
    expect(notes().value).toBe('Welcome everyone')
    const saved = await readGlad((await handle.save()).bytes)
    expect(saved.pages[0]!.notes).toBe('Welcome everyone')
    editor.undo()
    editor.undo()
    flushSync()
    expect(editor.doc.pages[0]!.notes ?? '').toBe('')
  })
})

describe('hidden slides', () => {
  it('hidden slides are skipped when presenting', async () => {
    const { host } = await open(deck)
    editor.addPage()
    editor.addPage()
    flushSync()
    const rail = host.querySelector<HTMLElement>('[data-slide-rail]')!
    // hide the second slide from its rail button; undo shows it again
    rail.querySelectorAll<HTMLButtonElement>('[data-hide-slide]')[1]!.click()
    flushSync()
    expect(editor.doc.pages[1]!.hidden).toBe(true)
    expect(rail.querySelectorAll('[data-page-thumb]')[1]!.hasAttribute('data-hidden-slide')).toBe(
      true,
    )
    const popup = document.body.appendChild(document.createElement('iframe'))
    const windowOpen = vi.spyOn(window, 'open').mockReturnValue(popup.contentWindow)
    editor.setPageIndex(0)
    const { ui } = await import('../uiState.svelte')
    ui.presenter = true
    flushSync()
    await tick()
    const console_ = document.body.querySelector<HTMLElement>('[data-presenter]')!
    console_.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    flushSync()
    const audience = popup.contentDocument!
    expect(audience.querySelector('[data-audience-slide]')?.getAttribute('data-index')).toBe('2')
    console_.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    flushSync()
    windowOpen.mockRestore()
    editor.undo()
    flushSync()
    expect(editor.doc.pages[1]!.hidden).toBeUndefined()
  })
})

describe('presenter view', () => {
  it('shows the notes and the next slide here, and the slide in the audience window', async () => {
    // an iframe stands in for the audience pop-up
    const popup = document.body.appendChild(document.createElement('iframe'))
    const windowOpen = vi.spyOn(window, 'open').mockReturnValue(popup.contentWindow)
    await open(deck)
    editor.setPageNotes('Say hello')
    editor.addPage()
    editor.setPageNotes('Show the numbers')
    editor.setPageIndex(0)
    const { ui } = await import('../uiState.svelte')
    ui.presenter = true
    flushSync()
    await tick()
    const console_ = document.body.querySelector<HTMLElement>('[data-presenter]')!
    expect(console_.textContent).toContain('Say hello')
    expect(console_.querySelector('[data-next-slide]')).not.toBeNull()
    const audience = popup.contentDocument!
    expect(audience.querySelector('[data-audience-slide]')?.getAttribute('data-index')).toBe('0')
    console_.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    flushSync()
    expect(console_.textContent).toContain('Show the numbers')
    expect(audience.querySelector('[data-audience-slide]')?.getAttribute('data-index')).toBe('1')
    console_.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    flushSync()
    expect(ui.presenter).toBe(false)
    // the editor follows to where the talk ended
    expect(editor.pageIndex).toBe(1)
    windowOpen.mockRestore()
  })
})

describe('the thumbnail menu', () => {
  it("follows PowerPoint's: paste options, new slide, background, hide, new comment", async () => {
    const { host } = await open(deck)
    const thumb = () => host.querySelector<HTMLElement>('[data-slide-rail] [data-page-thumb]')!
    const menu = () => {
      thumb().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
      flushSync()
      return [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')]
    }
    const labels = menu().map((el) => el.textContent?.trim() ?? '')
    const at = (name: string) => labels.indexOf(name)
    expect(labels.slice(0, 5)).toEqual([
      'Cut',
      'Copy',
      'Paste',
      'Paste: keep source formatting',
      'Paste as image',
    ])
    expect(at('New slide')).toBeLessThan(at('Duplicate slide'))
    expect(at('Delete slide')).toBeLessThan(at('Add section'))
    expect(at('Format background…')).toBeLessThan(at('Hide slide'))
    expect(at('New comment')).toBe(labels.length - 1)
    menu()
      .find((el) => el.textContent?.trim() === 'New slide')!
      .click()
    flushSync()
    expect(editor.doc.pages).toHaveLength(2)
    menu()
      .find((el) => el.textContent?.trim() === 'New comment')!
      .click()
    flushSync()
    expect(editor.activePanel).toBe('comments')
    expect(editor.pageIndex).toBe(0)
  })
})

describe('the slide background menu', () => {
  it("the slide background menu follows PowerPoint's, and shows guides", async () => {
    const { openCanvasMenu } = await import('../canvas/contextMenu')
    const { ui } = await import('../uiState.svelte')
    await open(deck)
    const items = () => {
      openCanvasMenu(10, 10, null)
      flushSync()
      return [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')]
    }
    const labels = items().map((el) => el.textContent?.trim().replace(/\s+/g, ' ') ?? '')
    const at = (name: string) => labels.findIndex((l) => l.startsWith(name))
    expect(at('Paste')).toBe(0)
    expect(at('Show ruler')).toBeLessThan(at('Show guides'))
    expect(at('Show guides')).toBeLessThan(at('New slide'))
    expect(at('New slide')).toBeLessThan(at('Layout…'))
    expect(at('Layout…')).toBeLessThan(at('Format background…'))
    expect(at('Format background…')).toBeLessThan(at('New comment'))
    items()
      .find((el) => el.textContent?.trim() === 'Show guides')!
      .click()
    flushSync()
    expect(ui.guides).toBe(true)
    expect(editor.doc.guides).toEqual([
      { orient: 'v', pos: 960 },
      { orient: 'h', pos: 540 },
    ])
    expect(document.body.querySelectorAll('[data-guide]')).toHaveLength(2)
    items()
      .find((el) => el.textContent?.trim() === 'Add vertical guide')!
      .click()
    flushSync()
    expect(document.body.querySelectorAll('[data-guide="v"]')).toHaveLength(2)
    ui.guides = false
  })
})

describe('custom slide shows', () => {
  it('the Custom Shows dialog defines a show from picked slides', async () => {
    const { ui } = await import('../uiState.svelte')
    await open(deck)
    editor.addPage()
    editor.addPage()
    flushSync()
    ui.dialog = 'custom-shows'
    flushSync()
    const q = <T extends Element = HTMLElement>(sel: string) => document.body.querySelector<T>(sel)!
    q<HTMLButtonElement>('[data-show-new]').click()
    flushSync()
    const boxes = document.body.querySelectorAll<HTMLInputElement>('[data-show-source] input')
    boxes[2]!.click()
    boxes[0]!.click()
    flushSync()
    // picked slides go in the deck's order
    q<HTMLButtonElement>('[data-show-add]').click()
    flushSync()
    q<HTMLButtonElement>('[data-show-ok]').click()
    flushSync()
    const ids = editor.doc.pages.map((p) => p.id)
    expect(editor.doc.customShows).toEqual([
      { id: expect.any(String), name: 'Custom Show 1', pages: [ids[0], ids[2]] },
    ])
    // a deleted slide drops out of the show
    editor.deletePage(2)
    expect(editor.doc.customShows![0]!.pages).toEqual([ids[0]])
    ui.dialog = null
  })
})
