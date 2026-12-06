// SPDX-License-Identifier: Apache-2.0
// Icon hover motion (docs/spec/shell.md, Icon hover motion): which icons carry a motion, and the
// page's motion level that lets the motions play.
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount, type Component } from 'svelte'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  followMotionLevel,
  markMotionLevel,
  MOTION_KEY,
  motionLevel,
} from '@gladoffice/platform/motion-level'
import { topBarLabels } from '../../src/topbar'

vi.mock('../../src/lib/new-link.svelte', () => ({ createNew: vi.fn() }))
// the system's reduced-motion preference, which a test turns on and announces
const system = vi.hoisted(() => ({ reduce: false, listeners: [] as (() => void)[] }))
window.matchMedia = ((query: string) =>
  ({
    matches: query.includes('reduced-motion') && system.reduce,
    media: query,
    addEventListener: (_type: string, listener: () => void) => system.listeners.push(listener),
    removeEventListener() {},
  }) as unknown as MediaQueryList) as typeof window.matchMedia

const { writeMotion } = await import('../../src/settings/store')
const { default: TopBar } = await import('../../src/components/TopBar.svelte')
const { default: NewTabMenu } = await import('../../src/components/NewTabMenu.svelte')
const { default: WindowControls } = await import('../../src/components/WindowControls.svelte')

let component: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
  localStorage.clear()
  vi.unstubAllGlobals()
  markMotionLevel(null)
  delete document.documentElement.dataset.motion
  delete (globalThis as Record<string, unknown>).__TAURI_INTERNALS__
})

function show<Props extends Record<string, unknown>>(
  Component: Component<Props>,
  props: Props = {} as Props,
) {
  component = mount(Component, { target: document.body, props })
  flushSync()
}
const motion = (selector: string) =>
  [...document.querySelectorAll(`${selector} svg`)].map((svg) =>
    svg.getAttribute('data-icon-motion'),
  )

it('every listed top bar icon carries its motion and the excluded ones none', () => {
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
      siteLinks: [{ label: 'About', href: 'about', fileHref: 'about.html' }],
    },
  })
  flushSync()
  expect(motion('#language-button')).toEqual(['language'])
  expect(motion('#theme-button')).toEqual(['sun', 'moon'])
  expect(motion('#ai-button')).toEqual(['ai'])
  expect(motion('#info-button')).toEqual(['info'])
  expect(motion('#download-button')).toEqual(['install'])
  expect(motion('#settings-button')).toEqual(['settings'])
  expect(motion('#github-link')).toEqual(['github'])
  // the GitHub mark keeps its one filled path at rest; its moving copies are hidden
  const github = document.querySelector('#github-link svg')!
  expect(github.querySelector('[data-icon-part="body"]')).not.toBeNull()
  for (const part of github.querySelectorAll('g[data-icon-part]'))
    expect(part.getAttribute('visibility')).toBe('hidden')
  // the brand, the phone hamburger and the narrow bar's menu move nothing
  for (const selector of ['.brand', '.site-navigation', '.bar-menu']) {
    expect(motion(selector).length, selector).toBeGreaterThan(0)
    expect(motion(selector).filter(Boolean), selector).toEqual([])
  }
  // the narrow bar's menu holds the same icons, still
  expect(document.querySelectorAll('.bar-menu [data-icon="language"]')).toHaveLength(1)
})

it('the top bar\'s "+" and the window\'s Close carry their motion, the other window buttons none', () => {
  show(NewTabMenu)
  expect(motion('#bar-open-button')).toEqual(['plus'])
  void unmount(component!)
  document.body.replaceChildren()
  // a desktop window that answers every command
  ;(globalThis as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: async () => false,
    transformCallback: () => 0,
  }
  show(WindowControls)
  expect(motion('.window-close')).toEqual(['close'])
  expect(motion('.window-control:not(.window-close)').filter(Boolean)).toEqual([])
})

it('the drawn strokes are the icons as at rest, in writing order', () => {
  show(NewTabMenu)
  const plus = [...document.querySelectorAll('#bar-open-button path')]
  expect(plus.map((path) => path.getAttribute('d'))).toEqual(['M5 12h14', 'M12 5v14'])
  for (const path of plus) expect(path.getAttribute('pathLength')).toBe('1')
})

it('the motion level follows the setting and the system', () => {
  const root = document.documentElement
  followMotionLevel()
  expect(root.dataset.motion).toBe('full')
  system.reduce = true
  for (const listener of system.listeners) listener()
  expect(root.dataset.motion).toBe('reduced')
  writeMotion('full')
  expect(localStorage.getItem(MOTION_KEY)).toBe('full')
  expect(root.dataset.motion).toBe('full')
  writeMotion('off')
  expect(root.dataset.motion).toBe('off')
  writeMotion('system')
  expect(root.dataset.motion).toBe('reduced')
  system.reduce = false
})

it('a motion choice lasts for the visit when storage refuses it', () => {
  const refuse = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('blocked', 'SecurityError')
  })
  writeMotion('off')
  expect(document.documentElement.dataset.motion).toBe('off')
  // the players (video previews, Present) read the same choice
  expect(motionLevel()).toBe('off')
  writeMotion('reduced')
  expect(document.documentElement.dataset.motion).toBe('reduced')
  refuse.mockRestore()
  // Follow the system holds where storage keeps an old choice it refuses to remove
  localStorage.setItem(MOTION_KEY, 'off')
  const keep = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
    throw new DOMException('blocked', 'SecurityError')
  })
  writeMotion('system')
  expect(document.documentElement.dataset.motion).toBe('full')
  expect(motionLevel()).toBe('full')
  keep.mockRestore()
})

it("an editor frame plays at the shell's motion level, which holds a choice made there", () => {
  // the shell above this frame chose No motion, which storage may have refused
  const shell = document.implementation.createHTMLDocument('shell')
  shell.documentElement.dataset.motion = 'off'
  vi.stubGlobal('top', { document: shell })
  expect(motionLevel()).toBe('off')
  // a choice made in the frame itself comes first
  markMotionLevel('reduced')
  expect(motionLevel()).toBe('reduced')
})

it("another tab's or an imported motion choice applies at once", async () => {
  const root = document.documentElement
  followMotionLevel()
  expect(root.dataset.motion).toBe('full')
  // the Motion setting changed in another tab of this origin
  localStorage.setItem(MOTION_KEY, 'off')
  window.dispatchEvent(new StorageEvent('storage', { key: MOTION_KEY }))
  expect(root.dataset.motion).toBe('off')
  // a settings backup imported here writes storage directly
  localStorage.setItem(MOTION_KEY, 'reduced')
  const { applyOnScreen } = await import('../../src/settings/transfer-app')
  await applyOnScreen(['settings'])
  expect(root.dataset.motion).toBe('reduced')
})

it('the motions play only at full motion and use no colour of their own', () => {
  const css = readFileSync(
    resolve(__dirname, '../../../../packages/ui/src/icon-motion.css'),
    'utf8',
  )
  const rules = css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '')
    .split('}')
  // what moves or shows a part plays only at full motion; the rules at rest only place the
  // parts, clip the hidden copies and ease the transition
  const moving = rules.filter((rule) =>
    /animation|visibility|scale\s*:|path\(|transition/.test(rule),
  )
  expect(moving.length).toBeGreaterThan(10)
  for (const rule of moving) expect(rule, rule).toContain(":root[data-motion='full']")
  expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(|hsl\(|oklch\(/i)
})
