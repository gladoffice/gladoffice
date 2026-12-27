// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
import './setup-popover'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { platformShortcuts } from '@gladoffice/i18n'
import FileMenu from '../src/FileMenu.svelte'
import QuickAccess from '../src/QuickAccess.svelte'
import MenuBar, { type MenuBarMenu } from '../src/svelte/MenuBar.svelte'
import MenuBarSubmenu from '../src/svelte/MenuBarSubmenu.svelte'
import { COMMAND_SEARCH_KEYS, isCommandSearchKey } from '../src/command-search/button'
import { menuBarCommands, revealInToolbar, revealMenuBarRow } from '../src/command-search/reveal'
import type { CommandSearchSource, SearchCommand } from '../src/command-search/types'

// docs/spec/command-search.md
const dispose: (() => void)[] = []
// the search's code loads on first use, which takes a moment in a test
const WAIT = { timeout: 5000 }
const until = (check: () => void, _options?: unknown) => vi.waitFor(check, WAIT)
beforeEach(() => localStorage.clear())
afterEach(() => {
  for (const cleanup of dispose.splice(0)) cleanup()
  document.body.replaceChildren()
  document.head.querySelectorAll('style').forEach((style) => style.remove())
})

function keyDown(target: EventTarget, init: KeyboardEventInit) {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  flushSync()
  return event
}

/** An editor's row: File, quick access with search, a menu bar and a toolbar. */
function editor(extra: SearchCommand[] = []) {
  const ran = { rotate: vi.fn(), flip: vi.fn(), bold: vi.fn(), save: vi.fn() }
  const menus: MenuBarMenu[] = [
    {
      id: 'image',
      label: 'Image',
      entries: () => [
        { label: 'Crop', command: 'image.crop', shortcut: '⌘K', run: () => {} },
        {
          label: 'Image rotation',
          command: 'image.rotation',
          view: MenuBarSubmenu,
          entries: [
            { label: 'Rotate 90°', command: 'image.rotate', run: ran.rotate },
            { label: 'Flip horizontal', command: 'image.flip', disabled: true, run: ran.flip },
          ],
        },
      ],
    },
  ]
  const row = document.body.appendChild(document.createElement('div'))
  row.className = 'gladoffice-file-row'
  const toolbar = document.createElement('div')
  const bold = toolbar.appendChild(document.createElement('button'))
  bold.dataset.command = 'text.bold'
  bold.textContent = 'B'
  bold.onclick = ran.bold
  const source: CommandSearchSource = {
    editor: 'test',
    // Rotate 90°, Flip (disabled now) and Bold act when clicked; Crop stands for a value chosen
    // in place, which Run cannot do
    commands: () => [
      ...menuBarCommands(menus).commands.map((command) =>
        command.id === 'image.crop' ? { ...command, direct: false } : command,
      ),
      { id: 'text.bold', name: 'Bold', path: ['Toolbar'], place: 'toolbar', direct: true },
      ...extra,
    ],
    reveal: (id) =>
      id === 'text.bold' ? revealInToolbar(toolbar, id) : revealMenuBarRow(bar(), menus, id),
  }
  const file = mount(FileMenu, {
    target: row,
    props: { lang: 'en', onOpen: () => {}, onSave: ran.save, onSaveAs: () => {} },
  })
  const quick = mount(QuickAccess, {
    target: row,
    props: {
      lang: 'en',
      canSave: true,
      onSave: ran.save,
      onUndo: () => {},
      onRedo: () => {},
      search: () => source,
    },
  })
  const menuBar = mount(MenuBar, { target: row, props: { label: 'Menu', menus } })
  row.append(toolbar)
  dispose.push(() => [file, quick, menuBar].forEach((part) => void unmount(part)))
  flushSync()
  const bar = () => row.querySelector('nav')
  const button = row.querySelector<HTMLButtonElement>('[data-command="quick.search"]')!
  const popover = () => row.querySelector<HTMLElement>('.gladoffice-command-search')
  const field = () => popover()?.querySelector<HTMLInputElement>('input') ?? null
  const rows = () => [
    ...(popover()?.querySelectorAll<HTMLElement>('.gladoffice-command-search-row') ?? []),
  ]
  async function open() {
    button.click()
    await until(() => expect(document.activeElement).toBe(field()), WAIT)
    // the field takes the focus at once; the rows follow when the index is read
    await until(() => expect(rows().length).toBeGreaterThan(0), WAIT)
  }
  function type(text: string) {
    const input = field()!
    input.value = text
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
  }
  return { row, toolbar, bold, button, popover, field, rows, open, type, ran }
}

it(
  'the popover lists results with name, path, shortcut and a dimmed disabled reason',
  { timeout: 30_000 },
  async () => {
    const view = editor([
      {
        id: 'image.sharpen',
        name: 'Sharpen',
        path: ['Filter'],
        place: 'menu',
        disabled: true,
        reason: 'Select a layer first',
      },
    ])
    await view.open()
    expect(view.button.getAttribute('aria-expanded')).toBe('true')
    const field = view.field()!
    expect(field.placeholder).toBe('Search commands')
    expect(field.getAttribute('role')).toBe('combobox')
    expect(view.popover()!.querySelector('[role="listbox"]')?.id).toBe(
      field.getAttribute('aria-controls'),
    )
    view.type('rotate')
    const [first] = view.rows()
    expect(first!.querySelector('.gladoffice-command-search-name')?.textContent).toBe('Rotate 90°')
    expect(first!.querySelector('.gladoffice-command-search-path')?.textContent).toBe(
      'Image › Image rotation',
    )
    view.type('crop')
    expect(view.rows()[0]!.querySelector('kbd')?.textContent).toBe('⌘K')
    view.type('sharpen')
    const sharpen = view.rows()[0]!
    expect(sharpen.classList.contains('is-disabled')).toBe(true)
    expect(sharpen.getAttribute('aria-disabled')).toBe('true')
    expect(sharpen.querySelector('.gladoffice-command-search-reason')?.textContent).toBe(
      'Select a layer first',
    )
    view.type('zzzz')
    expect(view.rows()).toEqual([])
    expect(view.popover()!.textContent).toContain('No results')
    // the File menu's rows and quick access are in the index too
    view.type('save as')
    expect(view.rows()[0]!.querySelector('.gladoffice-command-search-path')?.textContent).toBe(
      'File',
    )
    view.type('undo')
    expect(view.rows()[0]!.querySelector('.gladoffice-command-search-path')?.textContent).toBe(
      'Quick access',
    )
  },
)

it(
  'arrow keys move through results; Enter or a click anywhere on a row reveals it',
  { timeout: 30_000 },
  async () => {
    const view = editor()
    await view.open()
    view.type('rot')
    const field = view.field()!
    expect(view.rows()[0]!.getAttribute('aria-selected')).toBe('true')
    keyDown(field, { key: 'ArrowDown' })
    expect(view.rows()[1]!.getAttribute('aria-selected')).toBe('true')
    expect(field.getAttribute('aria-activedescendant')).toBe(view.rows()[1]!.id)
    keyDown(field, { key: 'ArrowUp' })
    keyDown(field, { key: 'ArrowUp' })
    // wraps to the last
    expect(view.rows().at(-1)!.getAttribute('aria-selected')).toBe('true')

    // Enter on Rotate: the menu and its submenu open, the row takes the focus and pulses
    view.type('rotate 90')
    keyDown(field, { key: 'Enter' })
    expect(view.popover()).toBeNull()
    await until(() =>
      expect(document.activeElement?.getAttribute('data-command')).toBe('image.rotate'),
    )
    const target = document.activeElement!
    expect(target.hasAttribute('data-spotlight')).toBe(true)
    expect(
      view.row.querySelector('.gladoffice-menubar-button')?.getAttribute('aria-expanded'),
    ).toBe('true')
    expect(view.ran.rotate).not.toHaveBeenCalled()

    // a click on the path of a row acts on it too: a toolbar button
    await view.open()
    view.type('bold')
    view.rows()[0]!.querySelector<HTMLElement>('.gladoffice-command-search-path')!.click()
    await until(() => expect(document.activeElement).toBe(view.bold))
    expect(view.bold.hasAttribute('data-spotlight')).toBe(true)
    expect(view.ran.bold).not.toHaveBeenCalled()

    // a File menu row: the File menu opens on it
    await view.open()
    view.type('save as')
    keyDown(view.field()!, { key: 'Enter' })
    await until(() =>
      expect(document.activeElement?.getAttribute('data-command')).toBe('file-menu.saveAs'),
    )
    expect(
      view.row.querySelector('.gladoffice-file-menu-trigger')?.getAttribute('aria-expanded'),
    ).toBe('true')

    // recently used results come first for an empty query
    await view.open()
    expect(view.rows()[0]!.dataset.searchId).toBe('file-menu.saveAs')
  },
)

it('Escape and a press outside close the popover', { timeout: 30_000 }, async () => {
  const view = editor()
  await view.open()
  keyDown(view.field()!, { key: 'Escape' })
  expect(view.popover()).toBeNull()
  expect(document.activeElement).toBe(view.button)
  expect(view.button.getAttribute('aria-expanded')).toBe('false')

  await view.open()
  document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
  flushSync()
  expect(view.popover()).toBeNull()

  // a second click on the button closes it too
  await view.open()
  view.button.click()
  await until(() => expect(view.popover()).toBeNull())
})

it(
  'an Enter, arrow or Esc that confirms or cancels an input method conversion acts on nothing',
  { timeout: 30_000 },
  async () => {
    // review of 2026-12-17: Japanese in Chrome and Safari on macOS confirms a conversion with Enter
    const view = editor()
    await view.open()
    view.type('rot')
    const field = view.field()!
    expect(keyDown(field, { key: 'ArrowDown', isComposing: true }).defaultPrevented).toBe(false)
    expect(view.rows()[0]!.getAttribute('aria-selected')).toBe('true')
    keyDown(field, { key: 'Enter', isComposing: true })
    keyDown(field, { key: 'Enter', keyCode: 229 })
    keyDown(field, { key: 'Escape', isComposing: true })
    await new Promise((done) => setTimeout(done, 50))
    expect(view.popover()).not.toBeNull()
    expect(document.activeElement).toBe(field)
    expect(view.ran.rotate).not.toHaveBeenCalled()
    expect(document.querySelector('[data-spotlight]')).toBeNull()
  },
)

it(
  'letters typed before the field takes the focus become its first text, never the document’s',
  { timeout: 30_000 },
  async () => {
    // review of 2026-12-17: on a first open the search's code and strings load before the
    // field can take the focus
    const held: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      held.push(callback)
      return held.length
    })
    const view = editor()
    try {
      const text = view.row.appendChild(document.createElement('textarea'))
      text.focus()
      keyDown(text, { altKey: true, code: 'KeyQ', key: 'q' })
      // held down until it repeats, the key itself types nothing
      keyDown(text, { altKey: true, code: 'KeyQ', key: 'q', repeat: true })
      keyDown(text, { altKey: true, code: 'KeyQ', key: 'q', repeat: true })
      const typed = [keyDown(text, { key: 'b' }), keyDown(text, { key: 'x' })]
      keyDown(text, { key: 'Backspace' })
      await until(() => expect(view.popover()).not.toBeNull())
      typed.push(keyDown(text, { key: 'o' }))
      expect(typed.every((event) => event.defaultPrevented)).toBe(true)
      // a shortcut is no letter: it passes
      expect(keyDown(text, { key: 'z', ctrlKey: true }).defaultPrevented).toBe(false)
      await until(() => {
        for (const callback of held.splice(0)) callback(0)
        expect(document.activeElement).toBe(view.field())
      })
    } finally {
      vi.restoreAllMocks()
    }
    expect(view.field()!.value).toBe('bo')
    await until(() => expect(view.rows()[0]?.dataset.searchId).toBe('text.bold'))
    // once the field has the focus, keys are the field's own again
    expect(keyDown(view.field()!, { key: 'l' }).defaultPrevented).toBe(false)
  },
)

it('the number of results, or No results, is announced', { timeout: 30_000 }, async () => {
  const view = editor()
  await view.open()
  const status = () => view.popover()!.querySelector('[role="status"]')?.textContent
  view.type('rot')
  expect(view.rows().length).toBeGreaterThan(1)
  expect(status()).toBe(`${view.rows().length} results`)
  view.type('rotate 90')
  expect(status()).toBe('1 result')
  view.type('zzzz')
  expect(status()).toBe('No results')
})

it(
  'acting on a shortcut-only or context-menu command shows a note and runs nothing',
  { timeout: 30_000 },
  async () => {
    const view = editor([
      { id: 'zoom.fit', name: 'Fit to window', path: [], shortcut: 'Ctrl+0', place: 'shortcut' },
      { id: 'layer.copy', name: 'Copy layer style', path: [], place: 'context' },
    ])
    await view.open()
    view.type('fit to')
    expect(view.rows()[0]!.querySelector('.gladoffice-command-search-path')?.textContent).toBe(
      'Shortcut: Ctrl+0',
    )
    // the shortcut is the row's place, not repeated at its end
    expect(view.rows()[0]!.querySelector('kbd')).toBeNull()
    keyDown(view.field()!, { key: 'Enter' })
    const note = () => view.row.querySelector('.gladoffice-command-search-note')
    await until(() => expect(note()?.textContent).toBe('Shortcut: Ctrl+0'))
    expect(note()?.getAttribute('role')).toBe('status')
    expect(document.activeElement).toBe(view.button)

    await view.open()
    view.type('copy layer')
    expect(view.rows()[0]!.querySelector('.gladoffice-command-search-path')?.textContent).toBe(
      'In the right-click menu',
    )
    keyDown(view.field()!, { key: 'Enter' })
    await until(() => expect(note()?.textContent).toBe('In the right-click menu'))
  },
)

it('menuBarCommands lists every row and submenu row with its path and names rows without a command', () => {
  const menus: MenuBarMenu[] = [
    {
      id: 'edit',
      label: 'Edit',
      entries: () => [
        { label: 'Cut', command: 'edit.cut', shortcut: '⌘X', run: () => {} },
        'separator',
        { label: 'Nameless', run: () => {} },
        {
          label: 'More',
          command: 'edit.more',
          view: MenuBarSubmenu,
          entries: [{ label: 'Deep', command: 'edit.deep', disabled: true, run: () => {} }],
        },
      ],
    },
  ]
  const english: MenuBarMenu[] = [
    {
      id: 'edit',
      label: 'Edit',
      entries: () => [
        { label: 'Cut out', command: 'edit.cut', run: () => {} },
        { label: 'Deep down', command: 'edit.deep', run: () => {} },
      ],
    },
  ]
  const { commands, missing } = menuBarCommands(menus, english)
  expect(commands).toEqual([
    {
      id: 'edit.cut',
      name: 'Cut',
      nameEn: 'Cut out',
      path: ['Edit'],
      shortcut: '⌘X',
      place: 'menu',
      direct: true,
    },
    { id: 'edit.more', name: 'More', path: ['Edit'], place: 'menu' },
    {
      id: 'edit.deep',
      name: 'Deep',
      nameEn: 'Deep down',
      path: ['Edit', 'More'],
      disabled: true,
      place: 'menu',
      direct: true,
    },
  ])
  expect(missing).toEqual(['Edit › Nameless'])
})

it('Search commands is the last quick-access button with its name and key', () => {
  const view = editor()
  const buttons = [...view.row.querySelectorAll('.gladoffice-quick-access-button')]
  expect(buttons.at(-1)).toBe(view.button)
  expect(view.button.getAttribute('aria-label')).toBe('Search commands')
  expect(view.button.title).toBe(`Search commands (${platformShortcuts(COMMAND_SEARCH_KEYS)})`)
  expect(view.button.getAttribute('aria-haspopup')).toBe('dialog')
  expect(view.button.querySelector('svg')).not.toBeNull()
  // Windows and Linux in jsdom
  expect(view.button.title).toBe('Search commands (Alt+Q)')
})

it('Alt+Q opens the search on Windows and Linux; AltGr+Q and Alt+Shift+Q do not', async () => {
  const key = (init: KeyboardEventInit) =>
    isCommandSearchKey(new KeyboardEvent('keydown', init), false)
  expect(key({ altKey: true, code: 'KeyQ', key: 'q' })).toBe(true)
  // the physical key, whatever the layout types (AZERTY's A key is code KeyQ)
  expect(key({ altKey: true, code: 'KeyQ', key: 'a' })).toBe(true)
  expect(key({ altKey: true, code: 'KeyA', key: 'q' })).toBe(false)
  // AltGr on Windows: Ctrl+Alt (AltGr+Q is @ on German keyboards)
  expect(key({ altKey: true, ctrlKey: true, code: 'KeyQ', key: '@' })).toBe(false)
  // AltGr on Linux: the AltGraph modifier
  expect(key({ altKey: true, code: 'KeyQ', key: '@', modifierAltGraph: true } as never)).toBe(false)
  expect(key({ altKey: true, shiftKey: true, code: 'KeyQ' })).toBe(false)
  expect(key({ altKey: true, metaKey: true, code: 'KeyQ' })).toBe(false)
  expect(key({ code: 'KeyQ', key: 'q' })).toBe(false)

  // anywhere in the document, a text field included, before the editor's own handlers, but
  // not from inside a modal dialog
  const view = editor()
  const modal = document.body.appendChild(document.createElement('div'))
  modal.setAttribute('aria-modal', 'true')
  const inModal = modal.appendChild(document.createElement('input'))
  expect(keyDown(inModal, { altKey: true, code: 'KeyQ', key: 'q' }).defaultPrevented).toBe(false)
  const input = document.body.appendChild(document.createElement('input'))
  const editorHandler = vi.fn()
  input.addEventListener('keydown', editorHandler)
  input.focus()
  const event = keyDown(input, { altKey: true, code: 'KeyQ', key: 'q' })
  expect(event.defaultPrevented).toBe(true)
  expect(editorHandler).not.toHaveBeenCalled()
  await until(() => expect(document.activeElement).toBe(view.field()), WAIT)
  // pressed again while open: the field keeps the focus, the popover stays
  view.type('crop')
  keyDown(view.field()!, { altKey: true, code: 'KeyQ', key: 'q' })
  await until(() => expect(view.popover()).not.toBeNull())
  expect(view.field()!.value).toBe('crop')
})

it('a hidden editor in another tab never answers the search shortcut', async () => {
  // jsdom lays nothing out: a browser's checkVisibility is false inside a hidden panel
  const had = Object.getOwnPropertyDescriptor(Element.prototype, 'checkVisibility')
  Object.defineProperty(Element.prototype, 'checkVisibility', {
    configurable: true,
    value(this: Element) {
      return !this.closest('[hidden]')
    },
  })
  try {
    const background = editor()
    const shown = editor()
    // two page editors in the shell's one document; the other tab's panel is hidden
    background.row.hidden = true
    const input = shown.row.appendChild(document.createElement('input'))
    input.focus()
    expect(keyDown(input, { altKey: true, code: 'KeyQ', key: 'q' }).defaultPrevented).toBe(true)
    await until(() => expect(document.activeElement).toBe(shown.field()))
    expect(background.popover()).toBeNull()
    // only hidden ones stay quiet: with no editor shown, nothing takes the key
    shown.row.hidden = true
    keyDown(document.body, { altKey: true, code: 'KeyQ', key: 'q' })
    expect(background.popover()).toBeNull()
  } finally {
    if (had) Object.defineProperty(Element.prototype, 'checkVisibility', had)
    else delete (Element.prototype as { checkVisibility?: unknown }).checkVisibility
  }
})

it('Control-Command-U opens the search on macOS; Option-Q does not', () => {
  const key = (init: KeyboardEventInit) =>
    isCommandSearchKey(new KeyboardEvent('keydown', init), true)
  expect(key({ ctrlKey: true, metaKey: true, code: 'KeyU', key: 'u' })).toBe(true)
  // ⌥Q types œ; ⌘Q quits; ⌃Q is Docs' Clear paragraph formatting; ⌃⌥Q is VoiceOver's
  expect(key({ altKey: true, code: 'KeyQ', key: 'œ' })).toBe(false)
  expect(key({ metaKey: true, code: 'KeyQ' })).toBe(false)
  expect(key({ ctrlKey: true, code: 'KeyQ' })).toBe(false)
  expect(key({ ctrlKey: true, altKey: true, code: 'KeyQ' })).toBe(false)
  expect(key({ metaKey: true, code: 'KeyU' })).toBe(false)
  expect(key({ ctrlKey: true, metaKey: true, shiftKey: true, code: 'KeyU' })).toBe(false)
  expect(platformShortcuts('⌃⌘U', 'en', true)).toBe('⌃⌘U')
})

it(
  'every shown command is spotlit: a scrim with a cut-out and a ring, over a File menu row too',
  { timeout: 30_000 },
  async () => {
    const view = editor()
    await view.open()
    view.type('bold')
    keyDown(view.field()!, { key: 'Enter' })
    await until(() => expect(view.bold.hasAttribute('data-spotlight')).toBe(true))
    const ring = document.querySelector<HTMLElement>('.gladoffice-spotlight')!
    expect(ring.getAttribute('popover')).toBe('manual')
    expect(document.activeElement).toBe(view.bold)
    // it ends after about 2 s and a fade
    await vi.waitFor(
      () => {
        expect(view.bold.hasAttribute('data-spotlight')).toBe(false)
        expect(document.querySelector('.gladoffice-spotlight')).toBeNull()
      },
      { timeout: 20_000 },
    )
  },
)

it(
  'Run activates the shown control of a direct command, and Shift+Enter does too',
  { timeout: 30_000 },
  async () => {
    const view = editor()
    // the person was typing in the document
    const text = view.row.appendChild(document.createElement('textarea'))
    text.focus()
    const focusAtRun: (Element | null)[] = []
    view.bold.addEventListener('click', () => focusAtRun.push(document.activeElement))
    await view.open()
    view.type('bold')
    const run = view.rows()[0]!.querySelector<HTMLButtonElement>('.gladoffice-command-search-run')!
    expect(run.getAttribute('aria-label')).toBe('Run command (Shift+Enter)')
    expect(run.title).toBe('Run command (Shift+Enter)')
    // not part of the option's name: Shift+Enter reaches it from the field
    expect(run.getAttribute('aria-hidden')).toBe('true')
    run.click()
    expect(view.popover()).toBeNull()
    await until(() => expect(view.ran.bold).toHaveBeenCalledOnce(), WAIT)
    // the control ran with the focus back where the person was working
    expect(focusAtRun).toEqual([text])
    expect(view.bold.hasAttribute('data-spotlight')).toBe(false)

    // Shift+Enter on a menu row: the menu and its submenu open and the row's own click runs
    text.focus()
    await view.open()
    view.type('rotate 90')
    keyDown(view.field()!, { key: 'Enter', shiftKey: true })
    await until(() => expect(view.ran.rotate).toHaveBeenCalledOnce(), WAIT)
    // the row ran and closed its menu, as a click on it does
    expect(view.row.querySelector('.gladoffice-menu')).toBeNull()
  },
)

it('Shift+Enter on a row listed before the field has taken the focus runs it', async () => {
  // the rows can arrive before the frame the field waits for (a slow machine, a held frame)
  const held: FrameRequestCallback[] = []
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    held.push(callback)
    return held.length
  })
  const view = editor()
  view.button.click()
  await until(() => expect(view.rows().length).toBeGreaterThan(0))
  view.type('bold')
  keyDown(view.field()!, { key: 'Enter', shiftKey: true })
  for (const callback of held.splice(0)) callback(0)
  vi.restoreAllMocks()
  await until(() => expect(view.ran.bold).toHaveBeenCalledOnce())
})

it(
  'Run is offered only where a click on the control acts and it is enabled; Shift+Enter shows the others',
  { timeout: 30_000 },
  async () => {
    const view = editor()
    await view.open()
    const runOf = (query: string) => {
      view.type(query)
      return view.rows()[0]!.querySelector('.gladoffice-command-search-run')
    }
    // not direct, a submenu parent, disabled now
    expect(runOf('crop')).toBeNull()
    expect(runOf('image rotation')).toBeNull()
    expect(runOf('flip')).toBeNull()
    expect(runOf('rotate 90')).not.toBeNull()
    // the shared ones: Save and the File menu's rows act when clicked; Undo has nothing to undo
    expect(runOf('save as')).not.toBeNull()
    expect(runOf('save')).not.toBeNull()
    expect(runOf('undo')).toBeNull()
    // Shift+Enter on Crop shows it and runs nothing
    view.type('crop')
    keyDown(view.field()!, { key: 'Enter', shiftKey: true })
    await until(
      () => expect(document.activeElement?.getAttribute('data-command')).toBe('image.crop'),
      WAIT,
    )
    expect(document.activeElement!.hasAttribute('data-spotlight')).toBe(true)
  },
)

/** What the shell offers the File menu for Save as <type> (shell.md, Save as type). */
function offerSaveTypes(types: { id: string; label: string; labelEn?: string }[]) {
  globalThis.gladofficeFileMenu = {
    app: false,
    fromTemplate: false,
    openWith: [],
    saveTypes: types,
  }
  dispose.push(() => {
    globalThis.gladofficeFileMenu = undefined
  })
}
const SAVE_TYPES = [
  { id: 'docx', label: 'Word Document (.docx)' },
  { id: 'md', label: 'Markdown (.md)' },
  { id: 'gladdoc', label: 'GladOffice Document (.gladdoc)' },
  { id: 'gladdoc_folder', label: 'GladOffice Document Folder (.gladdoc)' },
]

it(
  'a Save as type entry is made for each type the shell offers, with its names, path and aliases',
  { timeout: 30_000 },
  async () => {
    offerSaveTypes([
      ...SAVE_TYPES,
      // the interface language's name and the English one are both matched
      { id: 'odt', label: 'OpenDocument-Text (.odt)', labelEn: 'OpenDocument Text (.odt)' },
    ])
    const view = editor()
    await view.open()
    const first = (query: string) => {
      view.type(query)
      return view.rows()[0]!
    }
    const name = (row: HTMLElement) =>
      row.querySelector('.gladoffice-command-search-name')?.textContent
    const path = (row: HTMLElement) =>
      row.querySelector('.gladoffice-command-search-path')?.textContent
    const word = first('save as word')
    expect(name(word)).toBe('Save as Word Document (.docx)')
    expect(path(word)).toBe('File › Save As…')
    // the real File › Save As… row stays first for its own name
    expect(name(first('save as'))).toBe('Save As…')
    expect(path(view.rows()[0]!)).toBe('File')
    // aliases: the words people type for a format (aliases/formats/en.ts)
    expect(name(first('word'))).toBe('Save as Word Document (.docx)')
    expect(name(first('markdown'))).toBe('Save as Markdown (.md)')
    expect(name(first('folder'))).toBe('Save as GladOffice Document Folder (.gladdoc)')
    expect(name(first('gladdoc'))).toMatch(/^Save as GladOffice Document/)
    // the English name matches when the interface language's differs
    expect(name(first('opendocument text'))).toBe('Save as OpenDocument-Text (.odt)')
    // Run is offered: Save As… acts when clicked
    expect(first('markdown').querySelector('.gladoffice-command-search-run')).not.toBeNull()
  },
)

it(
  'a type is listed only when the shell offers it: none for an editor with one type',
  { timeout: 30_000 },
  async () => {
    const view = editor()
    await view.open()
    view.type('save as')
    expect(view.rows().map((row) => row.textContent)).toEqual([expect.stringContaining('Save As…')])
  },
)

it(
  'showing a Save as type entry opens File › Save As and Run asks the shell for that type',
  { timeout: 30_000 },
  async () => {
    offerSaveTypes(SAVE_TYPES)
    const view = editor()
    const asked: unknown[] = []
    const listen = (event: Event) => asked.push((event as CustomEvent).detail)
    window.addEventListener('gladoffice-save-as-request', listen)
    dispose.push(() => window.removeEventListener('gladoffice-save-as-request', listen))
    await view.open()
    // Enter shows: the File menu opens, the real Save As… row takes the focus and pulses
    view.type('markdown')
    keyDown(view.field()!, { key: 'Enter' })
    await until(() =>
      expect(document.activeElement?.getAttribute('data-command')).toBe('file-menu.saveAs'),
    )
    expect(document.activeElement!.hasAttribute('data-spotlight')).toBe(true)
    expect(
      view.row.querySelector('.gladoffice-file-menu-trigger')?.getAttribute('aria-expanded'),
    ).toBe('true')
    expect(asked).toEqual([])
    // Run (Shift+Enter) asks for the same Save As with the type
    await view.open()
    view.type('markdown')
    keyDown(view.field()!, { key: 'Enter', shiftKey: true })
    await until(() => expect(asked).toEqual([{ format: 'md' }]))
    // the folder type keeps its id
    await view.open()
    view.type('folder')
    keyDown(view.field()!, { key: 'Enter', shiftKey: true })
    await until(() => expect(asked).toEqual([{ format: 'md' }, { format: 'gladdoc_folder' }]))
  },
)

it('Composition keeps command search closed', () => {
  const view = editor()
  const input = document.body.appendChild(document.createElement('input'))
  const e = keyDown(input, { key: 'Process', code: 'KeyQ', altKey: true, isComposing: true })
  expect(e.defaultPrevented).toBe(false)
  expect(view.popover()).toBeNull()
  expect(
    isCommandSearchKey(
      new KeyboardEvent('keydown', { code: 'KeyU', ctrlKey: true, metaKey: true, keyCode: 229 }),
      true,
    ),
  ).toBe(false)
})
