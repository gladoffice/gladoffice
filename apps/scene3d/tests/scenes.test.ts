// SPDX-License-Identifier: Apache-2.0
// New from template in the 3D editor (docs/spec/scene3d.md, New from template): the sample
// scene list over a new tab, a chosen scene opened untitled through the real SceneDoc, and
// the list kept out of the editor's first open. Only the WebGL view and fetch are stand-ins.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync, tick } from 'svelte'
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import type { SceneEntry, SceneList } from '@gladoffice/model-library/scenes'
import { SceneDoc } from '@gladoffice/scene3d-core/doc'
import { FakeView } from './fake-doc'

vi.mock('../src/core', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/core')>()
  return {
    ...real,
    createView: (_root: unknown, options: import('../src/core').ViewOptions) =>
      new FakeView(options),
  }
})
// counts the loads of the list's module (the editor's `import('./library/scenes')`)
const loads = vi.hoisted(() => ({ scenes: 0 }))
vi.mock('../src/library/scenes', async (importOriginal) => {
  loads.scenes++
  return importOriginal()
})
const sample = (id: string, name: string, category: SceneEntry['category']): SceneEntry => ({
  id,
  name,
  tags: ['sample'],
  category,
  author: 'Claude Opus 5.5 medium',
  licence: 'CC0-1.0',
  file: `scenes/${id}.glb`,
  bytes: 1,
  triangles: 12,
  animated: false,
  sources: [],
  thumb: `scene-thumbs/${id}.webp`,
})
const list = vi.hoisted(() => ({ value: null as SceneList | null }))
vi.mock('@gladoffice/model-library/scenes', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadScenes: async () => list.value,
}))

const { mountEditor } = await import('../src/index')

let glb: Uint8Array
/** a fetch that serves the scene files: the GLB for any scene, 200 for a probe */
const fetcher = vi.fn(async (_url: string | URL | Request, init?: RequestInit) =>
  init?.method === 'HEAD'
    ? new Response(null, { status: 200 })
    : new Response(glb.slice(), { status: 200 }),
)

const handles: EditorHandle[] = []
function context(template?: string): EditorContext {
  return {
    lang: 'en',
    ...(template ? { template } : {}),
    platform: {} as EditorContext['platform'],
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    onOpeningProgress: vi.fn(),
    exportFile: vi.fn(async () => true),
  }
}

async function settle() {
  for (let i = 0; i < 10; i++) {
    await tick()
    await new Promise((done) => setTimeout(done, 0))
  }
  flushSync()
}

beforeEach(async () => {
  loads.scenes = 0
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.stubGlobal('fetch', fetcher)
  // a sample as the editor saves it: a named box
  const doc = SceneDoc.create()
  await doc.apply([
    { op: 'add', id: 'lamp', node: { kind: 'primitive', shape: 'box', name: 'Lamp' } },
  ])
  glb = await doc.save()
  doc.dispose()
  list.value = {
    version: 1,
    categories: [
      'product',
      'interior',
      'outdoor',
      'characters',
      'vehicles',
      'education',
      'abstract',
    ],
    scenes: [
      sample('scene-desk-lamp', 'Desk lamp', 'product'),
      sample('scene-reading-corner', 'Reading corner', 'interior'),
    ],
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
  for (const handle of handles.splice(0)) handle.dispose()
  document.body.replaceChildren()
})

describe('New from template', () => {
  it('a chosen sample opens as an untitled scene', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    const ctx = context('scenes')
    const mounting = mountEditor(host, ctx).then((handle) => (handles.push(handle), handle))
    // the list covers the tab, over the shell's loading screen lifted for it
    // the first open of the list's module (compiled on the fly here) can take a while
    await vi.waitFor(() => expect(host.querySelectorAll('[data-scene-item]')).toHaveLength(2), {
      timeout: 10_000,
    })
    expect(ctx.onOpeningProgress).toHaveBeenLastCalledWith(true)
    expect(host.querySelector('#s3l-title')?.textContent).toBe('New from template')
    expect(host.querySelector('.s3-editor')).toBeNull()
    // search and the category filter narrow it
    const search = host.querySelector<HTMLInputElement>('[data-scenes-search]')!
    search.value = 'read'
    search.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    expect(
      [...host.querySelectorAll<HTMLElement>('[data-scene-item]')].map((b) => b.dataset.sceneItem),
    ).toEqual(['scene-reading-corner'])
    search.value = ''
    search.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()

    host.querySelector<HTMLButtonElement>('[data-scene-item="scene-desk-lamp"]')!.click()
    const handle = await mounting
    flushSync()
    // the GLB came from the library's files, our own host
    expect(String(fetcher.mock.calls.at(-1)![0])).toMatch(/\/scenes\/scene-desk-lamp\.glb$/)
    expect(ctx.onOpeningProgress).toHaveBeenLastCalledWith(false)
    // the list is gone; the editor shows the scene, named after the sample and unsaved nowhere
    expect(host.querySelector('[data-scenes]')).toBeNull()
    expect(host.querySelector('.s3-editor')).not.toBeNull()
    expect(ctx.onTitle).toHaveBeenLastCalledWith('Desk lamp.glb')
    expect(vi.mocked(ctx.onDirty).mock.calls.map(([dirty]) => dirty)).not.toContain(true)
    expect(
      [...host.querySelectorAll('[role="treeitem"]')].some((row) =>
        row.textContent?.includes('Lamp'),
      ),
    ).toBe(true)
    // untitled: the first save makes a new file of the scene (a new id, no original)
    const saved = await handle.save()
    expect(saved.name).toBe('Desk lamp.glb')
    expect(saved.id).not.toBe('scene-desk-lamp')
    expect(new TextDecoder().decode(saved.bytes.subarray(0, 4))).toBe('glTF')
  })

  it('Down moves one row and Enter opens the focused scene', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    const ctx = context('scenes')
    list.value!.scenes.push(sample('scene-third', 'Third scene', 'product'))
    const mounting = mountEditor(host, ctx).then((handle) => handles.push(handle))
    await vi.waitFor(() => expect(host.querySelectorAll('[data-scene-item]')).toHaveLength(3), {
      timeout: 10_000,
    })
    const tiles = [...host.querySelectorAll<HTMLButtonElement>('[data-scene-item]')]
    tiles.forEach((tile, index) => {
      vi.spyOn(tile, 'getBoundingClientRect').mockReturnValue(
        new DOMRect(0, index < 2 ? 0 : 100, 80, 80),
      )
    })
    tiles[0]!.focus()
    tiles[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await tick()
    expect(document.activeElement).toBe(tiles[2])
    tiles[2]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await mounting
    expect(ctx.onTitle).toHaveBeenLastCalledWith('Third scene.glb')
  })

  it('a closed list leaves an empty scene', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    const ctx = context('scenes')
    const mounting = mountEditor(host, ctx).then((handle) => (handles.push(handle), handle))
    await vi.waitFor(() => expect(host.querySelector('[data-scenes-close]')).not.toBeNull(), {
      timeout: 10_000,
    })
    host.querySelector<HTMLButtonElement>('[data-scenes-close]')!.click()
    await mounting
    flushSync()
    expect(host.querySelector('[data-scenes]')).toBeNull()
    expect(ctx.onTitle).toHaveBeenLastCalledWith('Untitled.glb')
  })

  it('Escape during a download cancels it from the keyboard and opens no scene', async () => {
    // a download that never answers until the test says so, and ignores its abort signal,
    // so a late answer is tried too
    let answer!: () => void
    let signal: AbortSignal | undefined
    fetcher.mockImplementation(async (_url, init) => {
      if (init?.method === 'HEAD') return new Response(null, { status: 200 })
      signal = init?.signal ?? undefined
      await new Promise<void>((done) => (answer = done))
      return new Response(glb.slice(), { status: 200 })
    })
    try {
      const host = document.body.appendChild(document.createElement('div'))
      const ctx = context('scenes')
      const mounting = mountEditor(host, ctx).then((handle) => (handles.push(handle), handle))
      await vi.waitFor(() => expect(host.querySelectorAll('[data-scene-item]')).toHaveLength(2), {
        timeout: 10_000,
      })
      const dialog = host.querySelector<HTMLElement>('[data-scenes]')!
      const tile = host.querySelector<HTMLButtonElement>('[data-scene-item="scene-desk-lamp"]')!
      tile.focus()
      tile.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await settle()
      expect(host.querySelector('[data-scenes-status]')!.textContent).toContain('Opening Desk lamp')
      // focus stays in the dialog on an element a browser keeps focused (a disabled button
      // loses focus to the body), so Escape still reaches it
      expect(dialog.contains(document.activeElement)).toBe(true)
      expect(document.activeElement).toBe(tile)
      expect(tile.disabled).toBe(false)
      expect(tile.getAttribute('aria-busy')).toBe('true')
      // the other tiles wait; a second press of the same tile starts nothing new
      expect(
        host.querySelector<HTMLButtonElement>('[data-scene-item="scene-reading-corner"]')!.disabled,
      ).toBe(true)
      const downloads = () =>
        fetcher.mock.calls.filter(([, init]) => init?.method !== 'HEAD').length
      const before = downloads()
      tile.click()
      await settle()
      expect(downloads()).toBe(before)
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      )
      expect(signal?.aborted).toBe(true)
      // the late answer opens nothing: the tab is an empty scene
      answer()
      await mounting
      await settle()
      expect(host.querySelector('[data-scenes]')).toBeNull()
      expect(ctx.onTitle).toHaveBeenLastCalledWith('Untitled.glb')
      expect(ctx.onTitle).not.toHaveBeenCalledWith('Desk lamp.glb')
    } finally {
      fetcher.mockImplementation(async (_url, init) =>
        init?.method === 'HEAD'
          ? new Response(null, { status: 200 })
          : new Response(glb.slice(), { status: 200 }),
      )
    }
  })

  it('without the files the list says it is not available', async () => {
    fetcher.mockImplementation(async () => new Response(null, { status: 404 }))
    try {
      const host = document.body.appendChild(document.createElement('div'))
      void mountEditor(host, context('scenes')).then((handle) => handles.push(handle))
      await vi.waitFor(
        () =>
          expect(host.querySelector('[data-scenes-state]')?.getAttribute('data-scenes-state')).toBe(
            'unavailable',
          ),
        { timeout: 10_000 },
      )
      expect(host.querySelector('[data-scenes-state]')!.textContent).toContain('not available')
      host.querySelector<HTMLButtonElement>('[data-scenes-close]')!.click()
    } finally {
      fetcher.mockImplementation(async (_url, init) =>
        init?.method === 'HEAD'
          ? new Response(null, { status: 200 })
          : new Response(glb.slice(), { status: 200 }),
      )
    }
  })

  it("the scene list stays out of the editor's first open", async () => {
    const host = document.body.appendChild(document.createElement('div'))
    const ctx = context()
    handles.push(await mountEditor(host, ctx))
    flushSync()
    expect(loads.scenes).toBe(0)
    expect(host.querySelector('[data-scenes]')).toBeNull()
    expect(ctx.onOpeningProgress).not.toHaveBeenCalled()
  })
})
