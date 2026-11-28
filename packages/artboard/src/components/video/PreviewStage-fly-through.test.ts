// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The fly-through in a video's preview and Play full screen (docs/spec/fly-through.md,
// 2.7): the live layer at the playhead's driver, a move's scenes laid out by the kind's planes.
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { ArtboardDocument } from '../../types'
import { createDocument, createPage, createShape } from '../../utils/factory'
import PreviewStage from './PreviewStage.svelte'
import SceneStrip from './SceneStrip.svelte'
import { timeline } from './state.svelte'

// a test kind: a layer that records what it draws, planes that slide the scenes
const drawn = vi.hoisted(() => [] as { t: number; moving: boolean }[])
vi.mock('../../fly-through/load', async () => {
  const { placeholderKind } = await import('../../fly-through/placeholder')
  return {
    loadFlyThroughKind: async () => ({
      ...placeholderKind,
      mount: (host: HTMLElement, ...rest: unknown[]) => {
        const layer = (placeholderKind.mount as (...a: unknown[]) => object)(host, ...rest)
        return { ...layer, draw: (t: number, moving = false) => drawn.push({ t, moving }) }
      },
      planes: (_track: unknown, t: number) => [
        { index: 0, transform: `translateX(${-t * 100}px)`, opacity: 1, z: 1 },
        { index: 1, transform: `translateX(${(1 - t) * 100}px)`, opacity: 1, z: 2 },
      ],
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

const sizes = ['clientWidth', 'clientHeight'] as const
let reduced = false
beforeEach(() => {
  drawn.length = 0
  reduced = false
  // a fly-through as wide as the video (jsdom lays nothing out): scale 1, no margin in full mode
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => 1000,
  })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => 500,
  })
  window.matchMedia = ((query: string) => ({
    matches: query.includes('reduce') ? reduced : false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia
})
afterEach(() => {
  for (const k of sizes) delete (HTMLElement.prototype as unknown as Record<string, unknown>)[k]
  timeline.stopPreview()
  document.body.replaceChildren()
})

/** a 1000 × 500 video of three 3 s scenes with a strip fly-through, moves of 1 s, linear */
function load(): ArtboardDocument {
  const doc = { ...createDocument({ width: 1000, height: 500 }), kind: 'video' as const }
  doc.pages = [0, 1, 2].map(() => ({
    ...createPage(),
    advanceAfter: 3000,
    elements: [createShape({ x: 10, y: 10 })],
  }))
  doc.flyThrough = {
    kind: 'strip',
    theme: 'meadow',
    stops: Object.fromEntries(doc.pages.map((p) => [p.id, { duration: 1000, ease: 'linear' }])),
  }
  editor.loadDoc(doc)
  timeline.length = 9000
  return doc
}

const settle = async () => {
  for (let i = 0; i < 6; i++) {
    flushSync()
    await new Promise((r) => setTimeout(r, 0))
  }
  flushSync()
}

/** the fly-through's layer is loaded with import() and mounted: wait for its first draw */
const mounted = () =>
  vi.waitFor(
    () => {
      flushSync()
      if (!drawn.length) throw new Error('the fly-through has not drawn yet')
    },
    { timeout: 20_000 },
  )

const planes = (root: Element) =>
  [...root.querySelectorAll<HTMLElement>('[data-stage-scene]')].map((el) => ({
    scene: el.dataset.stageScene,
    transform: el.style.transform,
  }))

it("the preview draws the fly-through at the playhead's driver and lays a move's scenes out by planes", async () => {
  const doc = load()
  timeline.seek(1500)
  const view = render(PreviewStage, { full: true })
  await mounted()
  await settle()
  const flyThrough = view.container.querySelector('[data-preview-stage]')!
  // at rest: the live layer at the first stop, the scene alone over it
  expect(flyThrough.querySelector('[data-fly-through="strip"]')).toBeTruthy()
  expect(drawn.at(-1)).toEqual({ t: 0, moving: false })
  expect(planes(flyThrough)).toEqual([{ scene: doc.pages[0]!.id, transform: '' }])
  // halfway along the move into the second scene: the layer at t 0.5, drawn moving, both
  // scenes laid out by the kind's planes (the export's matrices)
  timeline.seek(3500)
  await settle()
  expect(drawn.at(-1)).toEqual({ t: 0.5, moving: true })
  // the kind's planes load with import()
  await vi.waitFor(
    () => {
      flushSync()
      expect(planes(flyThrough)).toEqual([
        { scene: doc.pages[0]!.id, transform: 'matrix(1, 0, 0, 1, -50, 0)' },
        { scene: doc.pages[1]!.id, transform: 'matrix(1, 0, 0, 1, 50, 0)' },
      ])
    },
    { timeout: 10_000 },
  )
  // after the move the camera rests at the second scene's stop
  timeline.seek(5000)
  await settle()
  expect(drawn.at(-1)).toEqual({ t: 1, moving: false })
  expect(planes(flyThrough)).toEqual([{ scene: doc.pages[1]!.id, transform: '' }])
  view.unmount()
})

it("reduced motion cuts a video's fly-through to the arriving stop", async () => {
  reduced = true
  const doc = load()
  timeline.seek(3500)
  const view = render(PreviewStage, { full: true })
  await mounted()
  await settle()
  const flyThrough = view.container.querySelector('[data-preview-stage]')!
  expect(drawn.at(-1)).toEqual({ t: 1, moving: false })
  expect(planes(flyThrough)).toEqual([{ scene: doc.pages[1]!.id, transform: '' }])
  view.unmount()
})

it('a video with a fly-through shows no transition wedge on its scenes', () => {
  const doc = load()
  doc.pages[1]!.transition = { effect: 'fade', duration: 500 }
  editor.loadDoc(structuredClone(doc))
  const blocks = (hasFlyThrough: boolean) => {
    if (!hasFlyThrough) editor.loadDoc({ ...structuredClone(doc), flyThrough: undefined })
    const pages = editor.doc.pages
    const view = render(SceneStrip, {
      blocks: pages.map((page, index) => ({ page, index, start: index * 3000, length: 3000 })),
      px: (ms: number) => ms / 10,
    })
    flushSync()
    const n = view.container.querySelectorAll('[data-scene-transition]').length
    view.unmount()
    return n
  }
  expect(blocks(true)).toBe(0)
  expect(blocks(false)).toBe(1)
})
