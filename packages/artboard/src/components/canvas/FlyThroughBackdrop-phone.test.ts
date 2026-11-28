// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Stills on phones (docs/spec/fly-through.md, 2.6): a kind marked stillsOnPhone mounts no
// live layer on a phone; the backdrop draws its still at the nearest stop, in every host.
import { render } from '@testing-library/svelte'
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDocument, createPage } from '../../utils/factory'
import type { ArtboardDocument } from '../../types'
import { pageShot } from '../../fly-through/shot'
import { editor } from '../../store/editorStore.svelte'
import PageRenderer from './PageRenderer.svelte'
import PreviewStage from '../video/PreviewStage.svelte'
import { timeline } from '../video/state.svelte'

// a model-like kind: stills on phones, a spy on mount, a still that names its t
const mounted = vi.hoisted(() => ({ count: 0 }))
vi.mock('../../fly-through/load', async () => {
  const { placeholderKind } = await import('../../fly-through/placeholder')
  return {
    loadFlyThroughKind: async () => ({
      ...placeholderKind,
      stillsOnPhone: true,
      mount: (...args: Parameters<typeof placeholderKind.mount>) => {
        mounted.count++
        return placeholderKind.mount(...args)
      },
      still: async (_s: unknown, _t: unknown, t: number) => `data:image/png;base64,t${t}`,
    }),
  }
})
vi.mock('../../sound/player', () => ({
  createSoundPlayer: () => ({ prepare() {}, play() {}, close() {}, muted: false }),
  previewSound: vi.fn(),
}))
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

const MODEL = 'data:model/gltf-binary;base64,Z2xURg=='
let phone = true
beforeEach(() => {
  mounted.count = 0
  phone = true
  window.matchMedia = ((query: string) => ({
    matches: query.includes('max-width') ? phone : false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia
})
afterEach(() => {
  timeline.stopPreview()
  document.body.replaceChildren()
})

const flyThrough = (doc: ArtboardDocument) => ({
  kind: 'model' as const,
  src: MODEL,
  bounds: { center: [0, 0, 0] as [number, number, number], radius: 1 },
  stops: Object.fromEntries(doc.pages.map((p) => [p.id, { duration: 1000, ease: 'linear' }])),
})

/** the backdrop's still once its kind has loaded */
const stillOf = (root: Element) =>
  vi.waitFor(
    () => {
      flushSync()
      const img = root.querySelector<HTMLImageElement>('.fly-through-backdrop .fly-through-still')
      if (!img) throw new Error('no still yet')
      return img
    },
    { timeout: 20_000 },
  )

const settle = async () => {
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setTimeout(r, 0))
    await tick()
  }
}

describe('stills on phones', () => {
  it('a model fly-through on a phone draws the still and mounts no layer in a deck', async () => {
    const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
    doc.pages = [createPage(), createPage()]
    doc.flyThrough = flyThrough(doc)
    const target = document.body.appendChild(document.createElement('div'))
    // the canvas's shot (edit) of the second slide, as Present's show shot draws it too
    const app = mount(PageRenderer, {
      target,
      props: {
        page: doc.pages[1]!,
        width: 1920,
        height: 1080,
        flyThrough: pageShot(doc, doc.pages[1]!, 'edit'),
      },
    })
    expect((await stillOf(target)).getAttribute('src')).toBe('data:image/png;base64,t1')
    expect(mounted.count).toBe(0)
    void unmount(app)

    // a wide window mounts the live layer and draws no still
    phone = false
    const wide = mount(PageRenderer, {
      target,
      props: {
        page: doc.pages[1]!,
        width: 1920,
        height: 1080,
        flyThrough: pageShot(doc, doc.pages[1]!, 'show'),
      },
    })
    await vi.waitFor(() => expect(mounted.count).toBe(1), { timeout: 20_000 })
    await settle()
    expect(target.querySelector('.fly-through-still')).toBeNull()
    void unmount(wide)
  }, 60_000)

  it('a model fly-through on a phone draws the still and mounts no layer in the video preview', async () => {
    const doc = { ...createDocument({ width: 1000, height: 500 }), kind: 'video' as const }
    doc.pages = [0, 1].map(() => ({ ...createPage(), advanceAfter: 3000 }))
    doc.flyThrough = flyThrough(doc)
    editor.loadDoc(doc)
    timeline.length = 6000
    // in the move into the second scene: a cut to the nearest stop, no live layer
    timeline.seek(3600)
    for (const k of ['clientWidth', 'clientHeight'] as const)
      Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get: () => 1000 })
    try {
      const view = render(PreviewStage, { full: true })
      const img = await stillOf(view.container)
      expect(img.getAttribute('src')).toBe('data:image/png;base64,t1')
      expect(mounted.count).toBe(0)
      view.unmount()
    } finally {
      for (const k of ['clientWidth', 'clientHeight'] as const)
        delete (HTMLElement.prototype as unknown as Record<string, unknown>)[k]
    }
  }, 60_000)
})
