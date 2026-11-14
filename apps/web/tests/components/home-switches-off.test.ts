// SPDX-License-Identifier: Apache-2.0
// Home with SVG and Video off (docs/spec/architecture.md, Feature switches): no SVG or Video
// card, no SVG samples loaded.
import { afterEach, expect, it, vi } from 'vitest'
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
    openFile: vi.fn(),
    openFiles: vi.fn(),
  }
})
vi.mock('../../src/components/TemplateShelf.svelte', () => ({ default: () => {} }))
vi.mock('../../src/components/HomeMusic.svelte', () => ({ default: () => {} }))
vi.mock('@gladoffice/templates', () => ({ templateLibrary: { index: [] } }))
const scenes = vi.hoisted(() => ({ load: vi.fn(async () => ({ scenes: [{ id: 'a' }] })) }))
vi.mock('@gladoffice/model-library/scenes', () => ({ loadScenes: scenes.load }))
vi.mock('@gladoffice/platform/features', () => ({
  FEATURE_3D: false,
  FEATURE_SVG: false,
  FEATURE_VIDEO: false,
}))
const samples = vi.hoisted(() => ({ loaded: vi.fn() }))
vi.mock('../../src/svg-samples', () => {
  samples.loaded()
  return { withSamples: (library: unknown) => library }
})

import Home from '../../src/components/Home.svelte'
import { workspace } from './fake-shell.svelte'

let component: ReturnType<typeof mount> | undefined

afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

it('Home has no SVG or Video card and never loads the SVG samples when both are off', async () => {
  let idle: IdleRequestCallback | undefined
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.stubGlobal('requestIdleCallback', (callback: IdleRequestCallback) => {
    idle = callback
    return 1
  })
  vi.stubGlobal('cancelIdleCallback', () => undefined)
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{"pieces":[]}')),
  )
  workspace.active = 'home'
  const target = document.body.appendChild(document.createElement('div'))
  component = mount(Home, { target })
  flushSync()
  expect(target.querySelector('.create-card.docs')).not.toBeNull()
  for (const id of ['svg', 'movie']) expect(target.querySelector(`.create-card.${id}`)).toBeNull()
  expect(target.querySelector('a[href^="#/new/svg"], a[href^="#/new/video"]')).toBeNull()
  expect(target.querySelector('.preview-label')).toBeNull()
  idle?.({ didTimeout: false, timeRemaining: () => 50 })
  flushSync()
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(samples.loaded).not.toHaveBeenCalled()
})
