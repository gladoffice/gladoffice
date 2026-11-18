// SPDX-License-Identifier: Apache-2.0
// Home's library counts (docs/spec/libraries.md, 2): the Image, SVG Vector and Audio cards'
// counts are links to their libraries' addresses, handled in the page on a plain click only.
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
vi.mock('@gladoffice/platform/features', () => ({
  FEATURE_3D: true,
  FEATURE_SVG: true,
  FEATURE_VIDEO: true,
}))
vi.mock('@gladoffice/model-library/scenes', () => ({ loadScenes: async () => ({ scenes: [] }) }))
vi.mock('@gladoffice/svg/samples', () => ({ SVG_ASSET_COUNT: 1284 }))

import Home from '../../src/components/Home.svelte'
import { libraries } from '../../src/lib/libraries.svelte'
import { workspace } from './fake-shell.svelte'

let component: ReturnType<typeof mount> | undefined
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
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{"pieces":[]}')))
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
  if (component) await unmount(component)
  component = undefined
  libraries.view = undefined
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

it("Home's Image, SVG Vector and Audio counts link to their libraries", async () => {
  const target = document.body.appendChild(document.createElement('div'))
  component = mount(Home, { target })
  flushSync()
  // the SVG asset and sound counts load once Home is idle
  idle?.({ didTimeout: false, timeRemaining: () => 50 })
  flushSync()
  const link = (card: string) =>
    target.querySelector<HTMLAnchorElement>(`.create-slot:has(.create-card.${card}) a.card-templates`)
  await vi.waitFor(() => expect(link('svg') && link('audio')).toBeTruthy())
  for (const [card, library] of [
    ['image', 'pictures'],
    ['svg', 'svg-assets'],
    ['audio', 'sounds'],
  ] as const) {
    const count = link(card)!
    expect(count.getAttribute('href'), card).toBe(`#/${library}`)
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
    expect(location.hash, card).toBe(`#/${library}`)
    libraries.view = undefined
    history.replaceState(null, '', '#/home')
  }
})
