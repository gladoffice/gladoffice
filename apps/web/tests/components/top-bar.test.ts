// SPDX-License-Identifier: Apache-2.0
// The top bar's app links (docs/spec/quality.md, Links to addresses): the brand, the AI button
// and Download & storage are links to their routes; the app handles only a plain primary
// click on them (docs/spec/shell.md, Header).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { topBarLabels } from '../../src/topbar'

const { default: TopBar } = await import('../../src/components/TopBar.svelte')

let component: ReturnType<typeof mount> | undefined
const handlers = { onHome: vi.fn(), onAiSettings: vi.fn(), onInstall: vi.fn(), onSettings: vi.fn() }
beforeEach(() => {
  for (const handler of Object.values(handlers)) handler.mockReset()
  component = mount(TopBar, {
    target: document.body,
    props: {
      labels: topBarLabels((key) => key),
      version: '1.0.0',
      lang: 'en',
      languages: [{ code: 'en', href: '#/home' }],
      homeHref: './',
      aiHref: '#/ai-settings',
      installHref: '#/install',
      settingsHref: '#/settings',
      info: [{ id: 'about', label: 'About', href: 'about' }],
      ...handlers,
    },
  })
  flushSync()
})
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
})

const click = (element: Element, init: MouseEventInit = {}) => {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...init })
  element.dispatchEvent(event)
  return event
}

it('the Download button links the Install address and opens it in place on a plain click', () => {
  const download = document.querySelector('#download-button')!
  expect(download.getAttribute('aria-label')).toBe('downloadStorage')
  expect(download.getAttribute('title')).toBe('downloadStorage')
  expect(download.getAttribute('role')).toBe('button')
  // just before Settings, then the GitHub link
  expect(download.nextElementSibling?.id).toBe('settings-button')
  expect(download.querySelector('svg')).not.toBeNull()
})

it('the Settings button links its address after Download & storage and opens in place on a plain click', () => {
  const settings = document.querySelector<HTMLAnchorElement>('#settings-button')!
  expect(settings.getAttribute('href')).toBe('#/settings')
  expect(settings.getAttribute('aria-label')).toBe('settings')
  expect(settings.getAttribute('title')).toBe('settings')
  expect(settings.getAttribute('role')).toBe('button')
  expect(settings.previousElementSibling?.id).toBe('download-button')
  expect(settings.nextElementSibling?.id).toBe('github-link')
  expect(settings.querySelector('svg circle')).not.toBeNull()
  expect(click(settings, { ctrlKey: true }).defaultPrevented).toBe(false)
  expect(handlers.onSettings).not.toHaveBeenCalled()
  click(settings)
  expect(handlers.onSettings).toHaveBeenCalledTimes(1)
  // its row in the narrow bar's Menu, after Download & storage
  const rows = [...document.querySelectorAll('.bar-menu [data-bar-item]')]
  const row = rows.find((item) => item.getAttribute('href') === '#/settings')!
  expect(row.textContent).toBe('settings')
  expect(rows[rows.indexOf(row) - 1]!.getAttribute('href')).toBe('#/install')
})

it('one AI button, always shown in the app, toggles the agent dock and says whether it is open', async () => {
  const ai = document.querySelector<HTMLAnchorElement>('#ai-button')!
  expect(ai.getAttribute('aria-label')).toBe('agentDock')
  expect(ai.getAttribute('aria-pressed')).toBe('false')
  expect(ai.getAttribute('title')).toBe('agentDockOpen')
  expect(ai.hasAttribute('aria-controls')).toBe(false)
  // no other AI control in the bar
  expect(document.querySelector('#agent-dock-button')).toBeNull()
  click(ai)
  expect(handlers.onAiSettings).toHaveBeenCalledTimes(1)
  await unmount(component!)
  component = mount(TopBar, {
    target: document.body,
    props: {
      labels: topBarLabels((key) => key),
      version: '1.0.0',
      lang: 'en',
      languages: [{ code: 'en', href: '#/home' }],
      homeHref: './',
      aiHref: '#/ai-settings',
      aiOpen: true,
      ...handlers,
    },
  })
  flushSync()
  const pressed = document.querySelector('#ai-button')!
  expect(pressed.getAttribute('aria-pressed')).toBe('true')
  expect(pressed.getAttribute('title')).toBe('agentDockClose')
  expect(pressed.getAttribute('aria-controls')).toBe('agent-dock')
})

it('the top bar brand, AI button and Download are links that handle only a plain click', () => {
  const links = [
    [document.querySelector('a.brand')!, './', handlers.onHome],
    [document.querySelector('#ai-button')!, '#/ai-settings', handlers.onAiSettings],
    [document.querySelector('#download-button')!, '#/install', handlers.onInstall],
  ] as const
  for (const [link, href, handler] of links) {
    expect(link.tagName).toBe('A')
    expect(link.getAttribute('href')).toBe(href)
    // the browser's: a new tab, a new window, a download
    for (const init of [
      { ctrlKey: true },
      { metaKey: true },
      { shiftKey: true },
      { altKey: true },
    ]) {
      const event = click(link, init)
      // the handler would cancel it; a click it never sees keeps the browser's default
      expect(event.defaultPrevented).toBe(false)
    }
    expect(handler).not.toHaveBeenCalled()
    click(link)
    expect(handler).toHaveBeenCalledTimes(1)
  }
})

it('the static top bar has the Download link and no Information menu', async () => {
  if (component) await unmount(component)
  document.body.replaceChildren()
  component = mount(TopBar, {
    target: document.body,
    props: {
      labels: topBarLabels((key) => key),
      version: '1.0.0',
      lang: 'en',
      languages: [{ code: 'en', href: 'about.html' }],
      staticPage: true,
      homeHref: './',
      installHref: './#/install',
      installFileHref: 'index.html#/install',
      siteLinks: [{ label: 'About', href: 'about', fileHref: 'about.html' }],
    },
  })
  flushSync()
  const download = document.querySelector('#download-button')!
  expect(download.getAttribute('href')).toBe('./#/install')
  expect(download.getAttribute('data-file-href')).toBe('index.html#/install')
  // a plain link into the app, not a button
  expect(download.hasAttribute('role')).toBe(false)
  expect(document.querySelector('#info-button, #about-button, [data-about]')).toBeNull()
  // the site links' menu holds the links only; the narrow bar's icons are in the Menu
  expect(document.querySelectorAll('.site-nav > :not(a)')).toHaveLength(0)
  expect(document.querySelector('.bar-menu [data-theme-item]')).not.toBeNull()
})

it("the app's bar is compact and the static pages keep the taller bar", async () => {
  // the app's bar carries the class that makes it compact (docs/spec/shell.md, Header › Height)
  expect(document.querySelector('header.shell-bar')!.classList.contains('is-app')).toBe(true)
  if (component) await unmount(component)
  document.body.replaceChildren()
  component = mount(TopBar, {
    target: document.body,
    props: {
      labels: topBarLabels((key) => key),
      version: '1.0.0',
      lang: 'en',
      languages: [{ code: 'en', href: 'about.html' }],
      staticPage: true,
      homeHref: './',
    },
  })
  flushSync()
  expect(document.querySelector('header.shell-bar')!.classList.contains('is-app')).toBe(false)
  // every bar: 64 px, 56 px at 650 px and narrower; the app's: 50 px, 44 px, 52 px on touch
  const css = readFileSync(resolve('src/topbar.css'), 'utf8').replace(/\s+/g, ' ')
  expect(css).toContain('.shell-bar { --shell-bar-height: 64px;')
  expect(css).toMatch(/max-width: 650px\) \{ \.shell-bar \{ --shell-bar-height: 56px;/)
  expect(css).toContain('.shell-bar.is-app { --shell-bar-height: 50px; }')
  expect(css).toMatch(/max-width: 650px\) \{ \.shell-bar\.is-app \{ --shell-bar-height: 44px; \}/)
  expect(css).toMatch(/pointer: coarse\) \{ \.shell-bar\.is-app \{ --shell-bar-height: 52px; \}/)
})
