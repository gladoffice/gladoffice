// SPDX-License-Identifier: Apache-2.0
// The narrow top bar's Menu (docs/spec/shell.md, Header › Narrow bar): every icon of the bar
// in one menu, with the Information and Language submenus.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'
import { LANGS } from '@gladoffice/i18n'
import { en } from '../../src/i18n/en'
import { topBarLabels } from '../../src/topbar'
import { infoLinks } from '../../src/site-footer'

const { default: TopBar } = await import('../../src/components/TopBar.svelte')

let component: ReturnType<typeof mount> | undefined
const handlers = {
  onLanguage: vi.fn(async () => {}),
  onTheme: vi.fn(),
  onInstall: vi.fn(),
  onAiSettings: vi.fn(),
}
function open(props: Record<string, unknown> = {}) {
  component = mount(TopBar, {
    target: document.body,
    props: {
      labels: topBarLabels((key) => en[key]),
      version: '1.0.0',
      lang: 'en',
      languages: LANGS.map((code) => ({ code, href: '#/home' })),
      homeHref: './',
      aiHref: '#/ai-settings',
      installHref: '#/install',
      settingsHref: '#/settings',
      info: infoLinks((key) => en[key], 'en'),
      ...handlers,
      ...props,
    },
  })
  flushSync()
}
beforeEach(() => {
  for (const handler of Object.values(handlers)) handler.mockClear()
})
afterEach(async () => {
  vi.useRealTimers()
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
  document.documentElement.removeAttribute('dir')
})

const button = () => document.querySelector<HTMLElement>('#bar-menu-button')!
const list = () => document.querySelector<HTMLElement>('#bar-menu-list')!
const rows = () => [...list().querySelectorAll<HTMLElement>('[data-bar-item]')]
const row = (name: string) => rows().find((item) => item.textContent?.trim() === name)!
const pointer = (type: string, element: Element, pointerType = 'mouse') => {
  const event = new Event(type, { bubbles: type === 'pointerdown' })
  Object.assign(event, { pointerType })
  element.dispatchEvent(event)
  flushSync()
}
const key = (element: Element, name: string) => {
  fireEvent.keyDown(element, { key: name })
  flushSync()
}

it('at 650 px and narrower every icon of the bar gives way to the one Menu', () => {
  const css = readFileSync(resolve('src/topbar.css'), 'utf8')
  const narrow =
    /@media \(max-width: 650px\) \{\s*\.bar-menu \{\s*display: block;\s*\}\s*\.shell-tools\s*> :is\(([^)]*)\) \{\s*display: none;/.exec(
      css,
    )
  expect(narrow, 'the narrow rule').not.toBeNull()
  const hidden = narrow![1]!.split(',').map((part) => part.trim())
  expect(hidden).toEqual([
    '.site-navigation',
    '.site-nav',
    '.language-menu',
    '#theme-button',
    '#ai-button',
    '.info-menu',
    '#download-button',
    '#settings-button',
    '#github-link',
  ])
  // wider, the Menu is not shown
  expect(css).toMatch(/\.bar-menu \{\s*display: none;/)
})

it("with a mouse the Menu's rows are the File menu's rows; on a touch screen 44 px and no more", () => {
  const css = readFileSync(resolve('src/topbar.css'), 'utf8')
  const fileMenu = readFileSync(resolve('../../packages/ui/src/file-menu.css'), 'utf8')
  const tokens = readFileSync(resolve('../../packages/ui/src/tokens.css'), 'utf8')
  // one source for the row: the tokens, which the File menu takes too
  expect(tokens).toMatch(/--menu-row-padding: 7px 10px;/)
  expect(tokens).toMatch(/--menu-row-font-size: 13px;/)
  expect(tokens).toMatch(/--menu-panel-padding: 4px;/)
  expect(fileMenu).toContain('padding: var(--menu-row-padding, 7px 10px);')
  expect(fileMenu).toContain('padding: var(--menu-panel-padding, 4px);')
  // touch: a 44 px target, no padding above or below it
  const row = /\.bar-menu-item \{([^}]*)\}/.exec(css)![1]!
  expect(row).toContain('min-height: 44px;')
  expect(row).toContain('padding: 0 10px;')
  expect(row).toContain('font-size: var(--menu-row-font-size);')
  // a mouse: the File menu's row, in the Menu and its submenus alike
  const fine =
    /@media \(pointer: fine\) \{\s*\.bar-menu-item \{([^}]*)\}\s*:is\(\.bar-menu-list, \.bar-submenu\) \{([^}]*)\}/.exec(
      css,
    )!
  expect(fine[1]).toContain('min-height: 0;')
  expect(fine[1]).toContain('padding: var(--menu-row-padding);')
  expect(css).toMatch(
    /:is\(\.bar-menu-list, \.bar-submenu\) \{[^}]*padding: var\(--menu-panel-padding\);/,
  )
})

it('the Menu lists every icon of the bar as a row with its icon and label', () => {
  open()
  expect(button().getAttribute('aria-label')).toBe('Menu')
  expect(button().getAttribute('aria-haspopup')).toBe('menu')
  expect(rows().map((item) => item.textContent?.trim())).toEqual([
    'Information',
    'Language',
    'Switch to dark themeSwitch to light theme',
    'AI assistant',
    'Download & storage',
    'Settings',
    'GladOffice on GitHub',
  ])
  for (const item of rows()) expect(item.querySelector('svg'), item.textContent!).not.toBeNull()
  // the AI button's row toggles the agent dock, as the button does
  expect(row('AI assistant').getAttribute('role')).toBe('menuitemcheckbox')
  expect(row('AI assistant').getAttribute('aria-checked')).toBe('false')
  fireEvent.click(row('AI assistant'))
  expect(handlers.onAiSettings).toHaveBeenCalledTimes(1)
  // the submenus' rows say so
  expect(row('Information').getAttribute('aria-haspopup')).toBe('menu')
  expect(row('Language').getAttribute('aria-haspopup')).toBe('menu')
  // plain rows act directly
  fireEvent.click(row('Download & storage'))
  expect(handlers.onInstall).toHaveBeenCalledTimes(1)
  fireEvent.click(rows()[2]!)
  expect(handlers.onTheme).toHaveBeenCalledTimes(1)
})

it("the Menu's AI row shows the check of a usable configuration", async () => {
  open()
  expect(row('AI assistant').querySelector('.ai-ready-check')).toBeNull()
  await unmount(component!)
  open({ aiReady: true })
  const check = row('AI assistant').querySelector('.ai-ready > .ai-ready-check')
  expect(check?.getAttribute('aria-hidden')).toBe('true')
})

it('the Menu opens on hover and its submenu on hovering its row', () => {
  vi.useFakeTimers()
  open()
  const root = document.querySelector<HTMLElement>('.bar-menu')!
  pointer('pointerenter', root)
  expect(button().getAttribute('aria-expanded')).toBe('true')
  expect(list().hidden).toBe(false)
  const info = row('Information').parentElement!
  pointer('pointerenter', info)
  expect(row('Information').getAttribute('aria-expanded')).toBe('true')
  const submenu = document.getElementById('bar-menu-info')!
  expect(submenu.hidden).toBe(false)
  expect([...submenu.querySelectorAll('a')].map((link) => link.textContent)).toEqual([
    'Styles',
    'Help',
    'Licenses',
    'Privacy',
    'About',
  ])
  // one submenu at a time
  pointer('pointerenter', row('Language').parentElement!)
  expect(row('Language').getAttribute('aria-expanded')).toBe('true')
  expect(row('Information').getAttribute('aria-expanded')).toBe('false')
  pointer('pointerleave', root)
  vi.advanceTimersByTime(300)
  expect(button().getAttribute('aria-expanded')).toBe('false')
  expect(list().hidden).toBe(true)
})

it('a leave towards no element while the pointer is still on the Menu keeps it open', () => {
  vi.useFakeTimers()
  open()
  const root = document.querySelector<HTMLElement>('.bar-menu')!
  pointer('pointerenter', root)
  const under = { element: button() as Element | null }
  // jsdom has no layout: the element at the point is what the test says
  document.elementFromPoint = () => under.element
  const leave = (relatedTarget: Element | null) => {
    const event = new MouseEvent('pointerleave', { clientX: 10, clientY: 10, relatedTarget })
    Object.assign(event, { pointerType: 'mouse' })
    root.dispatchEvent(event)
  }
  leave(null)
  vi.advanceTimersByTime(300)
  expect(button().getAttribute('aria-expanded')).toBe('true')
  // the next pointerover says where the pointer went: outside the Menu, it closes
  under.element = document.body
  pointer('pointerover', document.body)
  vi.advanceTimersByTime(300)
  expect(button().getAttribute('aria-expanded')).toBe('false')
  // the pointer really left the window: nothing of the Menu is at its last point
  pointer('pointerenter', root)
  leave(null)
  vi.advanceTimersByTime(300)
  expect(button().getAttribute('aria-expanded')).toBe('false')
  // a leave towards another element closes it whatever the point says
  pointer('pointerenter', root)
  under.element = button()
  leave(document.body)
  vi.advanceTimersByTime(300)
  expect(button().getAttribute('aria-expanded')).toBe('false')
  Reflect.deleteProperty(document, 'elementFromPoint')
})

it('arrow keys move into and out of a submenu, and Escape closes one level', async () => {
  open()
  fireEvent.keyDown(window, { key: 'Tab' })
  button().focus()
  flushSync()
  expect(button().getAttribute('aria-expanded')).toBe('true')
  key(button(), 'ArrowDown')
  await Promise.resolve()
  expect(document.activeElement).toBe(row('Information'))
  key(row('Information'), 'ArrowDown')
  expect(document.activeElement).toBe(row('Language'))
  // into the language submenu: its first language
  key(row('Language'), 'ArrowRight')
  await Promise.resolve()
  const languages = document.getElementById('bar-menu-language')!
  expect(languages.hidden).toBe(false)
  expect(languages.contains(document.activeElement)).toBe(true)
  const first = document.activeElement!
  key(first, 'ArrowDown')
  expect(document.activeElement).not.toBe(first)
  expect(languages.contains(document.activeElement)).toBe(true)
  // a language is chosen there
  fireEvent.click(document.activeElement!)
  expect(handlers.onLanguage).toHaveBeenCalledTimes(1)
  // the Menu closes once the click is handled
  await new Promise((resolve) => setTimeout(resolve))
  expect(button().getAttribute('aria-expanded')).toBe('false')
  // out again: ArrowLeft returns to the row, the Menu stays open
  fireEvent.click(button(), { detail: 0 })
  flushSync()
  await Promise.resolve()
  row('Information').focus()
  key(row('Information'), 'ArrowRight')
  await Promise.resolve()
  const info = document.getElementById('bar-menu-info')!
  expect(info.contains(document.activeElement)).toBe(true)
  key(document.activeElement!, 'ArrowLeft')
  expect(info.hidden).toBe(true)
  expect(document.activeElement).toBe(row('Information'))
  expect(button().getAttribute('aria-expanded')).toBe('true')
  // Escape in a submenu closes it alone; again, the Menu, and the focus returns
  key(row('Information'), 'ArrowRight')
  await Promise.resolve()
  key(document.activeElement!, 'Escape')
  expect(info.hidden).toBe(true)
  expect(document.activeElement).toBe(row('Information'))
  expect(button().getAttribute('aria-expanded')).toBe('true')
  key(row('Information'), 'Escape')
  expect(button().getAttribute('aria-expanded')).toBe('false')
  expect(document.activeElement).toBe(button())
})

it('in right-to-left text ArrowLeft enters a submenu and ArrowRight leaves it', async () => {
  document.documentElement.setAttribute('dir', 'rtl')
  open({ lang: 'he' })
  for (const wrapper of document.querySelectorAll<HTMLElement>('.bar-sub'))
    wrapper.style.direction = 'rtl'
  fireEvent.click(button(), { detail: 0 })
  flushSync()
  await Promise.resolve()
  key(row('Information'), 'ArrowRight')
  expect(document.getElementById('bar-menu-info')!.hidden).toBe(true)
  key(row('Information'), 'ArrowLeft')
  await Promise.resolve()
  const info = document.getElementById('bar-menu-info')!
  expect(info.contains(document.activeElement)).toBe(true)
  key(document.activeElement!, 'ArrowRight')
  expect(info.hidden).toBe(true)
  expect(document.activeElement).toBe(row('Information'))
})

it('a tap opens the Menu and a submenu, and a press outside closes them', () => {
  open()
  const root = document.querySelector<HTMLElement>('.bar-menu')!
  pointer('pointerenter', root, 'touch')
  expect(button().getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(button(), { detail: 1 })
  flushSync()
  expect(button().getAttribute('aria-expanded')).toBe('true')
  pointer('pointerenter', row('Information').parentElement!, 'touch')
  fireEvent.click(row('Information'), { detail: 1 })
  expect(row('Information').getAttribute('aria-expanded')).toBe('true')
  pointer('pointerdown', document.body, 'touch')
  expect(button().getAttribute('aria-expanded')).toBe('false')
  expect(row('Information').getAttribute('aria-expanded')).toBe('false')
})

it("a static page's Menu lists the site's pages first and no app rows", () => {
  open({
    staticPage: true,
    info: undefined,
    aiHref: undefined,
    settingsHref: undefined,
    installHref: './#/install',
    siteLinks: [
      { label: 'Styles', href: 'styles/', fileHref: 'styles/index.html' },
      { label: 'About', href: 'about', fileHref: 'about.html', current: true },
    ],
  })
  const names = rows().map((item) => item.textContent?.trim())
  expect(names.slice(0, 2)).toEqual(['Styles', 'About'])
  expect(names).not.toContain('Information')
  expect(names).not.toContain('AI assistant')
  expect(names).not.toContain('Settings')
  expect(row('About').getAttribute('aria-current')).toBe('page')
  // the page's script copies the languages in (site/bar-menu.js)
  expect(document.getElementById('bar-menu-language')!.hasAttribute('data-bar-languages')).toBe(
    true,
  )
  expect(document.querySelectorAll('#bar-menu-language a')).toHaveLength(0)
})

it('a long submenu scrolls inside the window, whatever row it hangs from', () => {
  open()
  vi.stubGlobal('innerHeight', 640)
  const submenu = document.getElementById('bar-menu-language')!
  // a submenu 600 px tall that the CSS hangs 150 px down, from the Language row
  // (opening, it is scaled down: its box is shorter than its height)
  vi.spyOn(submenu, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x: 20, y: 150, width: 160, height: 480 }),
  )
  vi.spyOn(submenu, 'offsetHeight', 'get').mockReturnValue(600)
  pointer('pointerenter', document.querySelector('.bar-menu')!)
  pointer('pointerenter', row('Language').parentElement!)
  expect(submenu.hidden).toBe(false)
  expect(submenu.style.maxHeight).toBe(`${640 - 8 - 150}px`)
  vi.unstubAllGlobals()
})

it('the keyboard enters the Language submenu on the checked language, not the first', async () => {
  open({ lang: 'fr' })
  fireEvent.keyDown(window, { key: 'Tab' })
  button().focus()
  flushSync()
  row('Language').focus()
  key(row('Language'), 'ArrowRight')
  await Promise.resolve()
  expect(document.activeElement?.textContent).toBe('Français')
  expect(document.activeElement?.getAttribute('aria-checked')).toBe('true')
})

it("a row's own click handler still finds the Menu open, then the Menu closes", async () => {
  let seen: string | null = null
  handlers.onTheme.mockImplementationOnce(() => {
    seen = button().getAttribute('aria-expanded')
  })
  open()
  fireEvent.click(button(), { detail: 0 })
  flushSync()
  fireEvent.click(list().querySelector('[data-theme-item]')!)
  expect(seen).toBe('true')
  await new Promise((resolve) => setTimeout(resolve))
  expect(button().getAttribute('aria-expanded')).toBe('false')
})
