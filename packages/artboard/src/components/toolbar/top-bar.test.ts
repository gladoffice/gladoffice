// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The top bar's show and File menu commands (docs/spec/editors.md): the Present split button
// and its menu (design-slide-tools.md), Resize video, and File › Save as template.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { ArtboardDocument, TextElement } from '../../types'
import { createDocument, createShape, createText } from '../../utils/factory'
import { myTemplates } from '../panels/myTemplates.svelte'
import { ui } from '../uiState.svelte'
import TopBar from './TopBar.svelte'
import { lastToast } from '../../../dev/src/toasts'

const stored = vi.hoisted(() => new Map<string, unknown>())
const saveExport = vi.hoisted(() => vi.fn(async (_blob: Blob, _name: string) => true))
// the host: file commands, its export path and a settings store for My templates
vi.mock('../config', async (original) => ({
  ...(await original<object>()),
  getEditorConfig: () => ({
    request: () => {},
    saveExport,
    storage: {
      get: async <T>(key: string, fallback: T) =>
        stored.has(key) ? (stored.get(key) as T) : fallback,
      set: async <T>(key: string, value: T) => void stored.set(key, value),
    },
  }),
}))

let bar: ReturnType<typeof render> | undefined
afterEach(() => {
  ui.presenting = false
  ui.presenter = false
  ui.customShow = null
  ui.dialog = null
  bar?.unmount()
  bar = undefined
  document.body.replaceChildren()
})

function open(kind: ArtboardDocument['kind'], pages = 1, shows: string[] = []) {
  const doc = { ...createDocument({ width: 1280, height: 720 }), kind }
  // each custom show plays the first slide
  doc.customShows = shows.map((name, i) => ({ id: `show${i}`, name, pages: [doc.pages[0]!.id] }))
  editor.loadDoc(doc)
  for (let i = 1; i < pages; i++) editor.addPage()
  bar = render(TopBar)
  flushSync()
}
/** the one control with this coverage id (docs/testing/coverage.md) */
const command = (id: string) => {
  const found = [...document.querySelectorAll<HTMLButtonElement>('[data-command]')].filter(
    (e) => e.getAttribute('data-command') === `toolbar.top.${id}`,
  )
  if (found.length !== 1) throw new Error(`${found.length} controls toolbar.top.${id}`)
  return found[0]!
}
/** a File menu item: the menu is the shared one in @gladoffice/ui, with no coverage ids */
const fileItem = (text: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
    (b) => b.textContent?.trim() === text,
  )!
const press = async (b: HTMLElement) => {
  await fireEvent.click(b)
  flushSync()
}
/** the arrow opens the present menu, which loads on first use (ShowMenu.svelte) */
const showMenu = async () => {
  await press(command('Slide show options'))
  await vi.waitFor(() => expect(document.querySelector('[data-start-show]')).not.toBeNull())
  flushSync()
}

describe('the Present split button (design-slide-tools.md, Present button and its menu)', () => {
  /** the rows of the open present menu as text, a divider as — */
  const rows = () =>
    [...document.querySelectorAll<HTMLElement>('[data-start-show] > *')].map((row) =>
      row.getAttribute('role') === 'separator' ? '—' : row.textContent!.trim(),
    )

  // first, while the menu's chunk has not loaded yet in this file
  it('a key pressed while the present menu loads stays out of the editor', async () => {
    open('deck', 2)
    const reached: string[] = []
    const editorKeys = (e: KeyboardEvent) => reached.push(e.key)
    window.addEventListener('keydown', editorKeys)
    onTestFinished(() => window.removeEventListener('keydown', editorKeys))
    const arrow = command('Slide show options')
    arrow.focus()
    arrow.click()
    flushSync()
    expect(document.querySelector('[data-start-show]')).toBeNull()
    arrow.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    expect(reached).toEqual([])
    await vi.waitFor(() => expect(document.querySelector('[data-start-show]')).not.toBeNull())
  })

  it('the Present split button starts the show from the current slide', async () => {
    open('deck', 3)
    editor.setPageIndex(1)
    const present = command('Present')
    const arrow = command('Slide show options')
    // one box: Present on the left, the arrow on the right
    const split = present.closest<HTMLElement>('[data-present-split]')
    expect(split).not.toBeNull()
    expect(split!.contains(arrow)).toBe(true)
    expect(present.compareDocumentPosition(arrow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(arrow.getAttribute('aria-haspopup')).toBe('true')
    expect(arrow.getAttribute('aria-expanded')).toBe('false')
    expect(document.querySelector('.presenter')).toBeNull()
    await press(present)
    expect(ui.presenting).toBe(true)
    expect(ui.presenter).toBe(false)
    expect(editor.pageIndex).toBe(1)
  })

  it('the present menu loads on use, out of the first open (Slides first-open CSS)', async () => {
    const { readFileSync } = await import('node:fs')
    const { fileURLToPath } = await import('node:url')
    const read = (path: string) =>
      readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
    expect(read('./TopBar.svelte')).not.toMatch(/import ShowMenu|from '\.\/ShowMenu\.svelte'/)
    expect(read('../lazy-parts.ts')).toContain(
      "showMenu: lazyPart(() => import('./toolbar/ShowMenu.svelte'))",
    )
  })

  it("both halves of the Present split button are the File row's 28 px buttons", async () => {
    // docs/spec/shell.md, The File row: every button in the row is 28 px tall. A border on
    // the split's box left each half 26 px inside it (build-25 E2E), so each half draws
    // its part of the box instead.
    const { default: css } = (await import('./TopBar.svelte?raw')) as { default: string }
    const rule = (selector: string) =>
      css.match(new RegExp(`\\n  ${selector.replace(/\./g, '\\.')} \\{([^}]*)\\}`))?.[1] ?? ''
    expect(rule('.present-split')).not.toMatch(/border|height/)
    expect(rule('.present.split-main')).not.toMatch(/height/)
    expect(rule('.split-arrow')).toContain('height: 1.75rem')
    expect(rule('.split-arrow')).toMatch(/border: 1px solid/)
  })

  it('the present menu lists Normal, Presenter view and Record, then custom shows', async () => {
    open('deck', 3, ['Short', 'Long'])
    await showMenu()
    expect(command('Slide show options').getAttribute('aria-expanded')).toBe('true')
    expect(rows()).toEqual([
      'Normal',
      'Presenter view',
      'Record…',
      '—',
      'Short',
      'Long',
      'Custom slide show…',
      '—',
      'Loop until Esc',
    ])
    // a custom show plays as before
    await press(document.querySelector<HTMLElement>('[data-play-show="Long"]')!)
    expect(ui.customShow).toBe('show1')
    expect(ui.presenting).toBe(true)
  })

  it('without custom shows the present menu ends with Custom slide show…', async () => {
    open('deck', 2)
    await showMenu()
    expect(rows()).toEqual([
      'Normal',
      'Presenter view',
      'Record…',
      '—',
      'Custom slide show…',
      '—',
      'Loop until Esc',
    ])
    await press(command('Custom slide show…'))
    expect(ui.dialog).toBe('custom-shows')
  })

  it("Loop until Esc is a checkable row that toggles the deck's loop and undoes", async () => {
    open('deck', 2)
    const loop = async () => {
      await showMenu()
      return command('Loop until Esc')
    }
    let row = await loop()
    expect(row.getAttribute('role')).toBe('menuitemcheckbox')
    expect(row.getAttribute('aria-checked')).toBe('false')
    await press(row)
    expect(editor.doc.show).toEqual({ loop: true })
    row = await loop()
    expect(row.getAttribute('aria-checked')).toBe('true')
    await press(row)
    expect(editor.doc.show).toBeUndefined()
    // each toggle is an edit of its own
    editor.undo()
    flushSync()
    expect(editor.doc.show).toEqual({ loop: true })
    editor.undo()
    flushSync()
    expect(editor.doc.show).toBeUndefined()
  })

  it('Loop until Esc toggled in Slide Master view is kept when the view closes', async () => {
    open('deck', 2)
    editor.enterMasterView()
    flushSync()
    await showMenu()
    await press(command('Loop until Esc'))
    editor.closeMasterView()
    flushSync()
    expect(editor.doc.show).toEqual({ loop: true })
  })

  it('the present menu is a menu the keys move through, and the editor gets none of them', async () => {
    open('deck', 2)
    // the editor's shortcuts listen on the window (shortcuts.ts): nudging a selected shape
    // with an arrow, Enter editing its text
    const reached: string[] = []
    const editorKeys = (e: KeyboardEvent) => reached.push(e.key)
    window.addEventListener('keydown', editorKeys)
    onTestFinished(() => window.removeEventListener('keydown', editorKeys))
    const arrow = command('Slide show options')
    arrow.focus()
    await showMenu()
    const menu = document.querySelector<HTMLElement>('[data-start-show]')!
    expect(menu.getAttribute('role')).toBe('menu')
    const items = [...menu.querySelectorAll<HTMLElement>('[role^="menuitem"]')]
    expect(items.map((i) => i.textContent!.trim())).toEqual([
      'Normal',
      'Presenter view',
      'Record…',
      'Custom slide show…',
      'Loop until Esc',
    ])
    // the first row takes the focus; the arrows, Home and End move it round
    expect(document.activeElement).toBe(items[0])
    const down = (key: string) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      document.activeElement!.dispatchEvent(event)
      flushSync()
      return event
    }
    const pressed = down('ArrowDown')
    expect(document.activeElement).toBe(items[1])
    expect(pressed.defaultPrevented).toBe(true)
    down('End')
    expect(document.activeElement).toBe(items[4])
    down('ArrowDown')
    expect(document.activeElement).toBe(items[0])
    down('ArrowUp')
    expect(document.activeElement).toBe(items[4])
    down('Home')
    expect(document.activeElement).toBe(items[0])
    // the keys stayed in the menu
    expect(reached).toEqual([])
    // from the menu box itself, Up goes to the last row
    menu.focus()
    down('ArrowUp')
    expect(document.activeElement).toBe(items[4])
    // Escape closes it and gives the focus back to the arrow
    down('Escape')
    expect(document.querySelector('[data-start-show]')).toBeNull()
    expect(document.activeElement).toBe(arrow)
    // as do Tab and Loop until Esc, which leave the editor in front
    await showMenu()
    down('Tab')
    expect(document.querySelector('[data-start-show]')).toBeNull()
    expect(document.activeElement).toBe(arrow)
    await showMenu()
    await press(command('Loop until Esc'))
    expect(document.activeElement).toBe(arrow)
  })

  it('Normal presents from the current slide and Presenter view opens the presenter view', async () => {
    open('deck', 3)
    editor.setPageIndex(2)
    await showMenu()
    await press(command('Normal'))
    expect(ui.presenting).toBe(true)
    expect(ui.presenter).toBe(false)
    expect(editor.pageIndex).toBe(2)
    ui.presenting = false
    await showMenu()
    await press(command('Presenter view'))
    expect(ui.presenter).toBe(true)
    expect(ui.presenting).toBe(false)
    expect(editor.pageIndex).toBe(2)
  })

  it('a design has no present menu', () => {
    open('design')
    expect(command('Present')).toBeDefined()
    expect(document.querySelector('[data-show-menu-button]')).toBeNull()
    expect(document.querySelector('[data-present-split]')).toBeNull()
  })
})

it('Undo is on for the first words typed after opening, while their box is open', () => {
  open('deck')
  const undo = () => {
    flushSync()
    return document.querySelector<HTMLButtonElement>('[data-command="quick.undo"]')!
  }
  const box = createText({ id: 'box', text: 'Hello' })
  editor.loadDoc({ ...editor.doc, pages: [{ ...editor.page, elements: [box] }] })
  const text = () => (editor.page.elements[0] as TextElement).text
  expect(undo().disabled).toBe(true)
  editor.startTextEdit('box')
  expect(undo().disabled).toBe(true)
  editor.setEditedText('box', [{ runs: [{ text: 'Hello you' }] }])
  expect(undo().disabled).toBe(false)
  undo().click()
  expect([text(), undo().disabled]).toEqual(['Hello', true])
})

describe('File menu', () => {
  const fileMenu = () =>
    press(document.querySelector<HTMLElement>('.gladoffice-file-menu-trigger')!)

  it('Resize video opens the resize dialog from the bar and from File', async () => {
    open('video')
    const resize = command('Resize video')
    await press(resize)
    expect(ui.dialog).toBe('resize')
    ui.dialog = null
    await fileMenu()
    await press(fileItem('Resize video'))
    expect(ui.dialog).toBe('resize')
  })

  it('Save as template keeps the deck in My templates, writes its file and says so', async () => {
    open('deck')
    editor.addElements([createShape({ fill: '#123456' })])
    await fileMenu()
    await press(fileItem('Save as template'))
    // the .glad writer loads on first use: cold, under load, it can take over a second
    await vi.waitFor(() => expect(lastToast()?.text).toMatch(/^Saved as a template: /), {
      timeout: 10_000,
    })
    const saved = myTemplates.list[0]!
    expect(lastToast()?.text).toBe(`Saved as a template: ${saved.name}`)
    expect(JSON.stringify(saved)).toContain('#123456')
    expect(stored.size).toBe(1)
    // and the template file (design-slides-more.md, My templates)
    await vi.waitFor(() => expect(saveExport).toHaveBeenCalledTimes(1))
    expect(saveExport.mock.calls[0]![1]).toBe(`${saved.name} template.glad`)
  })
})

it("File › Connect a website… and its button are a website's alone and open the content manager", async () => {
  const link = (id: string) => document.querySelector<HTMLAnchorElement>(`[data-command="${id}"]`)
  const row = () => link('file.connectSite')
  const button = () => link('toolbar.top.Connect a website…')
  for (const kind of ['app', 'design', 'deck', 'video'] as const) {
    open(kind)
    expect([row(), button()], kind).toEqual([null, null])
    bar!.unmount()
  }
  open('site')
  expect(row()!.textContent!.trim()).toBe('Connect a website…')
  expect(button()!.getAttribute('aria-label')).toBe('Connect a website…')
  expect(button()!.title).toBe('Connect a website…')
  expect(button()!.target).toBe('_top')
  // directly after Search commands
  expect(button()!.previousElementSibling!.lastElementChild).toBe(
    document.querySelector('[data-command="quick.search"]'),
  )
  for (const way of [row()!, button()!]) expect(way.href).toBe(`${location.origin}/#/content`)
  onTestFinished(() => void (location.hash = ''))
  await press(row()!)
  expect(location.hash).toBe('#/content')
})
