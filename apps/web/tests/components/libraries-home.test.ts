// SPDX-License-Identifier: Apache-2.0
// Home's library counts (docs/spec/libraries.md, 2): the Image, SVG Vector and Audio cards'
// counts are links to their libraries' addresses, handled in the page on a plain click only.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { svgLibraryCount } from '../../config/music-library'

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
vi.mock('@gladoffice/platform/features', () => ({
  FEATURE_3D: true,
  FEATURE_SVG: true,
  FEATURE_VIDEO: true,
}))
vi.mock('@gladoffice/model-library/scenes', () => ({ loadScenes: async () => ({ scenes: [] }) }))
vi.mock('../../src/lib/theme.svelte', () => ({ theme: { effective: 'light' } }))

import Home from '../../src/components/Home.svelte'
import { libraries } from '../../src/lib/libraries.svelte'
import { workspace } from './fake-shell.svelte'

const mounted: ReturnType<typeof mount>[] = []
let idle: IdleRequestCallback | undefined

beforeEach(() => {
  localStorage.clear()
  workspace.active = 'home'
  history.replaceState(null, '', '#/home')
  libraries.view = undefined
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{"pieces":[]}')),
  )
  vi.stubGlobal(
    'requestIdleCallback',
    vi.fn((callback: IdleRequestCallback) => {
      idle = callback
      return 1
    }),
  )
  vi.stubGlobal('cancelIdleCallback', vi.fn())
})
afterEach(async () => {
  for (const component of mounted.splice(0)) await unmount(component)
  libraries.view = undefined
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

function showHome() {
  const target = document.body.appendChild(document.createElement('div'))
  mounted.push(mount(Home, { target }))
  flushSync()
  return (card: string) =>
    target.querySelector<HTMLAnchorElement>(
      `.create-slot:has(.create-card.${card}) a.card-templates`,
    )!
}

it("Home's SVG Vector count matches the list in the SVG assets dialog", async ({
  onTestFinished,
}) => {
  const folder = mkdtempSync(join(tmpdir(), 'gladoffice-svg-home-'))
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }))
  const index = join(folder, 'index.json')
  writeFileSync(
    index,
    JSON.stringify({
      format: 'glad-svg-library',
      schema: 1,
      assets: [
        {
          id: 'svg-library-desk',
          name: 'Library desk',
          tags: ['desk'],
          category: 'objects',
          style: 'flat-cut',
          rig: 'none',
          width: 100,
          height: 50,
        },
      ],
    }),
  )
  vi.stubEnv('GLADOFFICE_SVG_LIBRARY_COUNT', String(svgLibraryCount(folder)))
  const fetcher = vi.fn(async (url: string) =>
    url.endsWith('/library/index.json')
      ? new Response(readFileSync(index, 'utf8'))
      : new Response('{"pieces":[]}'),
  )
  vi.stubGlobal('fetch', fetcher)
  const count = showHome()('svg')
  // The SVG asset count loads once Home is idle.
  idle?.({ didTimeout: false, timeRemaining: () => 50 })
  flushSync()
  const { SAMPLES } = await import('@gladoffice/svg/samples')
  const expected = `${(SAMPLES.length + 1).toLocaleString('en')} assets`
  await vi.waitFor(() => expect(count.textContent).toBe(expected))
  expect(fetcher.mock.calls.some(([url]) => url.endsWith('/library/index.json'))).toBe(false)

  count.click()
  const { default: LibraryDialog } = await import('../../src/components/LibraryDialog.svelte')
  // jsdom does not implement modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  const target = document.body.appendChild(document.createElement('div'))
  mounted.push(mount(LibraryDialog, { target }))
  flushSync()
  await vi.dynamicImportSettled()
  const dialog = target.querySelector('dialog')!
  expect(dialog.open).toBe(true)
  await vi.waitFor(() =>
    expect(dialog.querySelector('[data-svg-assets-status]')?.textContent).toBe(count.textContent),
  )
})

it("Home's Image, SVG Vector and Audio counts link to their libraries", () => {
  const link = showHome()
  for (const [card, library, address] of [
    ['image', 'pictures', '#/image-lib'],
    ['svg', 'svg-assets', '#/svg-lib'],
    ['audio', 'sounds', '#/sound-lib'],
  ] as const) {
    const count = link(card)
    expect(count.getAttribute('href'), card).toBe(address)
    // a modified click is the browser's (a new browser tab)
    const ctrl = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })
    count.dispatchEvent(ctrl)
    expect(ctrl.defaultPrevented, card).toBe(false)
    expect(libraries.view).toBeUndefined()
    // a plain one opens the library over Home at its address
    const plain = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
    count.dispatchEvent(plain)
    expect(plain.defaultPrevented, card).toBe(true)
    expect(libraries.view, card).toEqual({ library })
    expect(location.hash, card).toBe(address)
    libraries.view = undefined
    history.replaceState(null, '', '#/home')
  }
})

it("every library count on Home is a link to its library's address", () => {
  const target = document.body.appendChild(document.createElement('div'))
  mounted.push(mount(Home, { target }))
  flushSync()
  const counts = [...target.querySelectorAll<HTMLElement>('.card-templates')]
  // the template counts, the Image, SVG Vector and Audio counts and Music's piece count
  expect(counts.length).toBeGreaterThanOrEqual(8)
  for (const count of counts) {
    expect(count.tagName, count.className).toBe('A')
    expect(count.getAttribute('href'), count.className).toMatch(
      /^#\/(templates(\?category=[a-z-]+)?|image-lib|svg-lib|sound-lib|music-lib|[a-z0-9/-]+)$/,
    )
  }
  const music = target.querySelector<HTMLAnchorElement>('a.card-templates.music')!
  expect(music.getAttribute('href')).toBe('#/music-lib')
  // a modified click is the browser's; a plain one opens the music library in the page
  const ctrl = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })
  music.dispatchEvent(ctrl)
  expect(ctrl.defaultPrevented).toBe(false)
  const plain = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
  music.dispatchEvent(plain)
  expect(plain.defaultPrevented).toBe(true)
  expect(location.hash).toBe('#/music-lib')
})
