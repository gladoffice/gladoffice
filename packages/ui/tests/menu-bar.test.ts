// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import MenuBar, { type MenuBarMenu } from '../src/svelte/MenuBar.svelte'
import MenuBarSubmenu from '../src/svelte/MenuBarSubmenu.svelte'

// docs/spec/shell.md, Editor families
const dispose: (() => void)[] = []
afterEach(() => {
  for (const cleanup of dispose.splice(0)) cleanup()
  document.body.replaceChildren()
})

function render(menus: MenuBarMenu[]) {
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(MenuBar, { target, props: { label: 'Application menu', menus } })
  dispose.push(() => void unmount(component))
  flushSync()
  const buttons = [...target.querySelectorAll<HTMLButtonElement>('.gladoffice-menubar-button')]
  const panel = () => target.querySelector<HTMLElement>('.gladoffice-menu')
  return { target, buttons, panel }
}

function key(target: EventTarget, name: string) {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }))
  flushSync()
}

it('the menu bar opens, switches and closes its menus like SVG', () => {
  const cut = vi.fn()
  const { target, buttons, panel } = render([
    { id: 'edit', label: 'Edit', entries: () => [{ label: 'Cut', run: cut }] },
    { id: 'view', label: 'View', entries: () => [{ label: 'Snap', run: () => {} }] },
  ])
  expect(target.querySelector('nav')?.getAttribute('aria-label')).toBe('Application menu')
  expect(buttons.map((b) => b.textContent?.trim())).toEqual(['Edit', 'View'])
  expect(buttons[0]!.getAttribute('aria-haspopup')).toBe('menu')
  expect(panel()).toBeNull()

  buttons[0]!.click()
  flushSync()
  expect(buttons[0]!.getAttribute('aria-expanded')).toBe('true')
  expect(panel()?.getAttribute('role')).toBe('menu')
  expect(panel()?.textContent).toContain('Cut')

  // pointing at another while one is open opens that one
  buttons[1]!.dispatchEvent(new PointerEvent('pointerenter'))
  flushSync()
  expect(buttons[1]!.getAttribute('aria-expanded')).toBe('true')
  expect(panel()?.textContent).toContain('Snap')

  // Escape closes it and gives its button the focus back; nothing else hears the key
  const outer = vi.fn()
  window.addEventListener('keydown', outer)
  key(document.body, 'Escape')
  window.removeEventListener('keydown', outer)
  expect(panel()).toBeNull()
  expect(outer).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(buttons[1])

  // a press outside closes it; choosing a row runs it and closes the menu
  buttons[0]!.click()
  flushSync()
  document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  flushSync()
  expect(panel()).toBeNull()
  buttons[0]!.click()
  flushSync()
  panel()!.querySelector('button')!.click()
  flushSync()
  expect(cut).toHaveBeenCalledOnce()
  expect(panel()).toBeNull()
})

it('a row chosen with the keyboard hands the focus to the menu button before it runs; Tab closes', () => {
  const focused: (Element | null)[] = []
  const { buttons, panel } = render([
    {
      id: 'edit',
      label: 'Edit',
      entries: () => [{ label: 'Find…', run: () => focused.push(document.activeElement) }],
    },
  ])
  const open = () => {
    buttons[0]!.click()
    flushSync()
    const row = panel()!.querySelector('button')!
    row.focus()
    return row
  }
  // Enter on a row is a click with no press
  open().click()
  flushSync()
  expect(focused).toEqual([buttons[0]])
  expect(panel()).toBeNull()
  // after a mouse press Space must not open the menu again
  open().dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
  flushSync()
  expect(focused[1]).not.toBe(buttons[0])
  expect(panel()).toBeNull()
  key(open(), 'Tab')
  expect(panel()).toBeNull()
})

it('menu rows show shortcuts, checks and separators', () => {
  const { buttons, panel } = render([
    {
      id: 'view',
      label: 'View',
      entries: () => [
        { label: 'Design', checked: true, attrs: { 'data-mode': 'design' }, run: () => {} },
        { label: 'Animate', checked: false, shortcut: '⇧A', run: () => {} },
        'separator',
        { label: 'Snap', checkbox: true, checked: true, run: () => {} },
        { label: 'Delete', danger: true, disabled: true, command: 'view.delete', run: () => {} },
      ],
    },
  ])
  buttons[0]!.click()
  flushSync()
  const rows = [...panel()!.querySelectorAll<HTMLButtonElement>('button')]
  expect(rows.map((r) => r.getAttribute('role'))).toEqual([
    'menuitemradio',
    'menuitemradio',
    'menuitemcheckbox',
    'menuitem',
  ])
  expect(rows.map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false', 'true', null])
  expect(rows[0]!.querySelector('.gladoffice-menu-check')?.textContent).toBe('✓')
  expect(rows[1]!.querySelector('kbd')?.textContent).toBe('⇧A')
  expect(rows[3]!.disabled).toBe(true)
  expect(rows[3]!.classList.contains('is-danger')).toBe(true)
  // a row carries its command for tests that look for it wherever it is
  expect(rows[3]!.dataset.command).toBe('view.delete')
  expect(rows[0]!.hasAttribute('data-command')).toBe(false)
  expect(rows[0]!.dataset.mode).toBe('design')
  expect(panel()!.querySelectorAll('[role="separator"]')).toHaveLength(1)

  // the arrow keys move through the enabled rows
  rows[0]!.focus()
  key(rows[0]!, 'ArrowDown')
  expect(document.activeElement).toBe(rows[1])
  key(rows[1]!, 'ArrowDown')
  expect(document.activeElement).toBe(rows[2])
  key(rows[2]!, 'ArrowDown')
  expect(document.activeElement).toBe(rows[0])
  key(rows[0]!, 'ArrowUp')
  expect(document.activeElement).toBe(rows[2])
})

it('a menu stays in a phone-wide window', () => {
  const width = window.innerWidth
  const box = HTMLElement.prototype.getBoundingClientRect
  window.innerWidth = 390
  // the button sits at x 182 under a 40 px row; its menu is 214 px wide
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    if (this.classList.contains('gladoffice-menu')) return new DOMRect(0, 0, 214, 300)
    if (this.classList.contains('gladoffice-menubar-button')) return new DOMRect(182, 0, 40, 40)
    return new DOMRect(0, 0, 0, 0)
  }
  try {
    const { buttons, panel } = render([
      { id: 'edit', label: 'Edit', entries: () => [{ label: 'Cut', run: () => {} }] },
    ])
    buttons[0]!.click()
    flushSync()
    // below its button, moved in so its end edge keeps the 8 px margin
    expect(panel()!.style.position).toBe('fixed')
    expect(panel()!.style.left).toBe(`${390 - 8 - 214}px`)
    expect(parseFloat(panel()!.style.top)).toBeGreaterThanOrEqual(40)
  } finally {
    window.innerWidth = width
    HTMLElement.prototype.getBoundingClientRect = box
  }
})

it("the menu bar's stylesheet goes into the document once, first, when a piece is drawn", () => {
  document.head.replaceChildren()
  const other = document.head.appendChild(document.createElement('style'))
  expect(document.querySelector('style[data-gladoffice-menu-bar]')).toBeNull()
  render([{ id: 'edit', label: 'Edit', entries: () => [] }])
  render([{ id: 'view', label: 'View', entries: () => [] }])
  const sheets = document.head.querySelectorAll('style[data-gladoffice-menu-bar]')
  expect(sheets).toHaveLength(1)
  // first, so an editor's own rule of the same weight still wins, as with a stylesheet file
  expect(document.head.firstElementChild).toBe(sheets[0])
  expect(other.previousElementSibling).toBe(sheets[0])
  expect(sheets[0]!.textContent).toContain('.gladoffice-menubar-button')
})

it("the family's buttons never fade in from the browser's own colours", () => {
  render([{ id: 'edit', label: 'Edit', entries: () => [] }])
  // an editor's blanket button rule, as SVG Vector's
  const blanket = document.head.appendChild(document.createElement('style'))
  blanket.textContent = '.editor button { transition: color 150ms }'
  const editor = document.body.appendChild(document.createElement('div'))
  editor.className = 'editor'
  for (const name of ['menubar-button', 'tool-button', 'library-button']) {
    const button = editor.appendChild(document.createElement('button'))
    expect(getComputedStyle(button).transition).toBe('color 150ms')
    button.className = `gladoffice-${name}`
    expect(getComputedStyle(button).transition, name).toBe('none')
  }
  blanket.remove()
})

it('a submenu row opens its menu beside it on hover, click or the arrow key, and Escape closes only the submenu', async () => {
  const levels = vi.fn()
  const invert = vi.fn()
  const { target, buttons, panel } = render([
    {
      id: 'image',
      label: 'Image',
      entries: () => [
        {
          label: 'Adjustments',
          command: 'image.image.adjustments',
          view: MenuBarSubmenu,
          entries: [
            { label: 'Levels…', shortcut: 'Ctrl+L', run: levels, command: 'image.image.levels' },
            'separator',
            { label: 'Brightness', disabled: true, run: () => {} },
            { label: 'Invert', run: invert },
          ],
        },
        { label: 'Image size…', run: () => {} },
      ],
    },
  ])
  buttons[0]!.click()
  flushSync()
  const submenuRow = () =>
    vi.waitFor(() => {
      const found = panel()?.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')
      if (!found) throw new Error('the submenu row is not drawn yet')
      return found
    })
  const row = await submenuRow()
  expect(row.getAttribute('role')).toBe('menuitem')
  expect(row.getAttribute('aria-expanded')).toBe('false')
  expect(row.dataset.command).toBe('image.image.adjustments')
  const submenu = () => target.querySelector<HTMLElement>('[data-menubar-submenu]')
  expect(submenu()).toBeNull()

  // hover opens it, with the rows' shortcuts and separators
  row.dispatchEvent(new PointerEvent('pointerenter'))
  flushSync()
  expect(row.getAttribute('aria-expanded')).toBe('true')
  expect(submenu()!.getAttribute('role')).toBe('menu')
  expect(submenu()!.getAttribute('aria-label')).toBe('Adjustments')
  expect(submenu()!.querySelector('kbd')!.textContent).toBe('Ctrl+L')
  expect(submenu()!.querySelectorAll('[role="separator"]')).toHaveLength(1)
  // pointing at another row of the menu closes it
  const other = [...panel()!.querySelectorAll<HTMLButtonElement>(':scope > button')].find(
    (b) => b.textContent?.trim() === 'Image size…',
  )!
  other.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))
  flushSync()
  expect(submenu()).toBeNull()

  // a click opens it; a row runs and closes the whole menu
  row.click()
  flushSync()
  submenu()!.querySelector<HTMLButtonElement>('[data-command="image.image.levels"]')!.click()
  flushSync()
  expect(levels).toHaveBeenCalledOnce()
  expect(panel()).toBeNull()

  // the keyboard: → opens it on its first row, ↓ skips a disabled row, ← closes it
  buttons[0]!.click()
  flushSync()
  const again = await submenuRow()
  again.focus()
  key(again, 'ArrowRight')
  await vi.waitFor(() => expect(document.activeElement?.textContent).toContain('Levels…'))
  key(document.activeElement!, 'ArrowDown')
  expect(document.activeElement?.textContent?.trim()).toBe('Invert')
  key(document.activeElement!, 'ArrowLeft')
  expect(submenu()).toBeNull()
  expect(document.activeElement).toBe(again)

  // Escape in the submenu closes it only; the next Escape closes the menu
  key(again, 'ArrowRight')
  await vi.waitFor(() => expect(document.activeElement?.textContent).toContain('Levels…'))
  key(document.activeElement!, 'Escape')
  expect(submenu()).toBeNull()
  expect(panel()).not.toBeNull()
  expect(document.activeElement).toBe(again)
  key(again, 'Escape')
  expect(panel()).toBeNull()
  expect(invert).not.toHaveBeenCalled()
})
