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

it('the AI button shows a check once a usable configuration exists', async () => {
  expect(document.querySelector('#ai-button .ai-ready-check')).toBeNull()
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
      aiReady: true,
      ...handlers,
    },
  })
  flushSync()
  const ai = document.querySelector('#ai-button')!
  const check = ai.querySelector('.ai-ready-check')!
  expect(check.getAttribute('aria-hidden')).toBe('true')
  expect(ai.classList.contains('ai-ready')).toBe(true)
  // the name and the title stay the button's own
  expect(ai.getAttribute('aria-label')).toBe('agentDock')
  expect(ai.getAttribute('title')).toBe('agentDockOpen')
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

const css = (file: string) => readFileSync(resolve(file), 'utf8').replace(/\s+/g, ' ')

it("a narrow bar clips the logo to its mark, not to the wordmark's end, right to left too", () => {
  const clipped = css('src/topbar.css').match(
    /\.brand:not\(\.brand-section\) \{[^}]*width: 18px;[^}]*\}/g,
  )!
  expect(clipped).toHaveLength(2)
  for (const rule of clipped) expect(rule).toContain('direction: ltr;')
})

it('every bar has one compact height, read from the root', () => {
  // docs/spec/shell.md, Header › Height: 45 px, 39 px at 650 px and narrower, 46 px on touch
  const bar = css('src/topbar.css')
  expect(bar).toContain(':root { --shell-bar-height: 45px; }')
  expect(bar).toMatch(/max-width: 650px\) \{ :root \{ --shell-bar-height: 39px; \} \}/)
  expect(bar).toMatch(/pointer: coarse\) \{ :root \{ --shell-bar-height: 46px; \} \}/)
  // set once: no bar sets a height of its own
  expect(bar.match(/--shell-bar-height:/g)).toHaveLength(3)
  // the tabs start 2 px below the top and reach over the bar's bottom line
  expect(bar).toMatch(/\.tab-strip \{[^}]*margin-block-end: -1px;[^}]*padding: 2px 8px 0;/)
  // what sits under the bar reads the variable
  expect(css('../../packages/ui/src/svelte/ToastHost.svelte')).toContain(
    'inset: var(--shell-bar-height, 0px) auto auto 50%;',
  )
  expect(css('../styles-site/src/styles/site.css')).toContain(
    '--bar-height: var(--shell-bar-height);',
  )
  expect(css('../styles-site/src/styles/site.css')).not.toMatch(/--bar-height: \d/)
  // the bar's own colour, a faint shade only while a file's tab is active, eased unless the
  // reader asks for less motion
  expect(document.querySelector('header.shell-bar')!.className).toBe('shell-bar')
  // (its tab renamed is still the active one); a hover over the other tabs takes a deeper
  // shade, the active tab keeps the toolbars' colour
  const active = ".shell-bar:has(.tab:is([aria-selected='true'], .tab-rename))"
  // the rename field is the active tab's colour, the toolbars'
  expect(css('src/panels.css')).toMatch(/\.tab\.tab-rename \{[^}]*background: var\(--chrome-bg\);/)
  expect(bar).toContain(`${active} { background: var(--tab-strip-bg); }`)
  expect(bar).toContain(
    `${active} .tab:not([aria-selected='true']):hover { --tab-fill: var(--tab-strip-hover); }`,
  )
  expect(bar).toMatch(/\.shell-bar \{[^}]*transition: background-color 0\.2s ease;/)
  expect(bar).toMatch(/prefers-reduced-motion: reduce\) \{ \.shell-bar \{ transition: none; \} \}/)
  const tokens = css('../../packages/ui/src/tokens.css')
  for (const token of ['--tab-strip-bg', '--tab-strip-hover'])
    expect(tokens.match(new RegExp(`${token}: #`, 'g')), token).toHaveLength(3)
})

it("a tab's outline, fill, curves and separators come from tokens and mirror in right-to-left text", () => {
  // docs/spec/shell.md, Header › Tabs › Look
  const tabs = css('src/styles.css')
  // the file tabs and the AI dock's tabs share one set of rules (shell.md, Agent dock)
  expect(tabs).toMatch(
    /:is\(\.tab, \.tab-shape\) \{ --tab-fill: transparent; --tab-line: transparent; --tab-curve: 8px;/,
  )
  expect(tabs).toContain(
    'background: var(--tab-fill); border: 1px solid var(--tab-line); border-bottom: 0;',
  )
  expect(tabs).toContain('border-radius: var(--tab-curve) var(--tab-curve) 0 0;')
  // the foot curves: one on each side, an arc in the outline colour, filled outside it
  for (const [side, at] of [
    ['before', 'left: calc\\(-1 \\* var\\(--tab-curve\\)\\);[^}]*circle at 0 0'],
    ['after', 'right: calc\\(-1 \\* var\\(--tab-curve\\)\\);[^}]*circle at 100% 0'],
  ])
    expect(tabs).toMatch(
      new RegExp(
        `:is\\(\\.tab, \\.tab-shape\\)::${side} \\{ ${at}[^}]*var\\(--tab-line\\)[^}]*var\\(--tab-fill\\)`,
      ),
    )
  // hover: the hover tone, the bar's line kept; active: the bar's colour (a dock's tabs: the
  // dock's), outlined, opening down
  expect(tabs).toMatch(
    /:is\(\.tab, \.tab-shape\):hover \{ --tab-fill: var\(--hover\);[^}]*inset 0 -1px var\(--border\)/,
  )
  expect(tabs).toMatch(
    /:is\(\.tab, \.tab-shape\):is\(\[aria-selected='true'\], \.is-dragged\) \{[^}]*--tab-fill: var\(--tab-selected-fill, var\(--chrome-bg\)\); --tab-line: var\(--border\); --tab-foot: 0px;/,
  )
  expect(tabs).toContain(
    "[dir='rtl'] :is(.tab, .tab-shape) + :is(.tab, .tab-shape) { background-position: right center; }",
  )
  expect(tabs).not.toMatch(/border-bottom-color: var\(--accent\)/)
})
