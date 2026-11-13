// SPDX-License-Identifier: Apache-2.0
// Home with 3D off (docs/spec/scene3d.md, Feature switch): no 3D card and no sample scene count.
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

import Home from '../../src/components/Home.svelte'
import { workspace } from './fake-shell.svelte'

let component: ReturnType<typeof mount> | undefined

afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

it('Home has no 3D card and never loads the sample scenes when 3D is off', async () => {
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
  expect(target.querySelector('.create-card.scene3d')).toBeNull()
  expect(target.querySelector('a[href^="#/new/3d"]')).toBeNull()
  idle?.({ didTimeout: false, timeRemaining: () => 50 })
  flushSync()
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(scenes.load).not.toHaveBeenCalled()
})
