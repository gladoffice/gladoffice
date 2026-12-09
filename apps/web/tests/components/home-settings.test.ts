// SPDX-License-Identifier: Apache-2.0
// Settings › Home on Home itself (docs/spec/shell.md, Settings): the heading and the card
// descriptions follow their choices at once, and a restored layout reaches Home.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'

vi.mock('../../src/lib/workspace.svelte', async () => {
  const { workspace } = await import('./fake-shell.svelte')
  return {
    workspace,
    recent: { files: [], loaded: false, sort: 'date', starred: [] },
    clearRecent: vi.fn(),
    forgetRecent: vi.fn(),
    setRecentSort: vi.fn(),
    toggleStar: vi.fn(),
    createTab: vi.fn(),
    activate: vi.fn(),
    findTab: vi.fn(),
    openFile: vi.fn(),
    openFiles: vi.fn(),
  }
})
vi.mock('../../src/components/TemplateShelf.svelte', () => ({ default: () => {} }))
vi.mock('../../src/components/HomeMusic.svelte', () => ({ default: () => {} }))
vi.mock('@gladoffice/templates', () => ({ templateLibrary: { index: [] } }))

const { default: Home } = await import('../../src/components/Home.svelte')
const { workspace } = await import('./fake-shell.svelte')
const { putHomeLayout, setSetting } = await import('../../src/settings/store')
const { readHomeLayout } = await import('../../src/home-layout')

let component: ReturnType<typeof mount> | undefined
beforeEach(() => {
  localStorage.clear()
  workspace.active = 'home'
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.stubGlobal('requestIdleCallback', () => 1)
  vi.stubGlobal('cancelIdleCallback', () => {})
  component = mount(Home, { target: document.body })
  flushSync()
})
afterEach(async () => {
  setSetting('homeHeading', true)
  setSetting('homeDescriptions', true)
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

it('hiding the Home heading and the card descriptions applies at once', () => {
  expect(document.querySelector('.home-heading')).not.toBeNull()
  setSetting('homeHeading', false)
  flushSync()
  expect(document.querySelector('.home-heading')).toBeNull()
  expect(document.querySelector('.home-open')).toBeNull()
  setSetting('homeHeading', true)
  flushSync()
  expect(document.querySelector('.home-heading .home-open')).not.toBeNull()

  const panel = document.getElementById('home-panel')!
  expect(panel.classList.contains('no-card-descriptions')).toBe(false)
  setSetting('homeDescriptions', false)
  flushSync()
  expect(panel.classList.contains('no-card-descriptions')).toBe(true)
})

it('hiding card descriptions hides them on every card', async () => {
  const { readFileSync } = await import('node:fs')
  const css = readFileSync('src/home.css', 'utf8')
  // after every height's own rule, and more specific than each
  // the description and the room its card keeps for it
  const rule =
    '.home-panel.no-card-descriptions .card-description,\n.home-panel.no-card-descriptions .card-description-room {\n  display: none;'
  expect(css).toContain(rule)
  for (const other of css.matchAll(
    /^\s*(\.create-surface > \.card-description|\.card-description-room) \{[^}]*\}/gm,
  ))
    expect(other[0]).not.toContain('display: none')
})

it('a restored layout reaches Home at once', () => {
  const layout = { ...readHomeLayout(), hidden: ['docs'] }
  putHomeLayout(JSON.stringify(layout))
  flushSync()
  expect(document.querySelector('.create-card.docs')).toBeNull()
  putHomeLayout(null)
  flushSync()
  expect(document.querySelector('.create-card.docs')).not.toBeNull()
})
