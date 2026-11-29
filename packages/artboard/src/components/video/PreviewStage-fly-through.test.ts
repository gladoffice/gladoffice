// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The fly-through in a video's preview and Play full screen (docs/spec/fly-through.md,
// 2.7): the live layer at the playhead's driver, a move's scenes laid out by the kind's planes.
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flyThroughDrive } from '../../export/video/fly-through-frames'
import { planVideo, videoAt } from '../../export/video/plan'
import { revealAt } from '../../fly-through/reveal'
import type { Track } from '../../fly-through/track'
import { editor } from '../../store/editorStore.svelte'
import type { ArtboardDocument } from '../../types'
import {
  createDocument,
  createGroup,
  createPage,
  createShape,
  createText,
} from '../../utils/factory'
import PreviewStage from './PreviewStage.svelte'
import SceneStrip from './SceneStrip.svelte'
import StageHost from './StageHost.svelte'
import { timeline } from './state.svelte'

// a test kind: a layer that records what it draws, planes that slide the scenes
const drawn = vi.hoisted(() => [] as { t: number; moving: boolean }[])
vi.mock('../../fly-through/load', async () => {
  const { placeholderKind } = await import('../../fly-through/placeholder')
  return {
    loadFlyThroughKind: async () => ({
      ...placeholderKind,
      mount: (host: HTMLElement, ...rest: unknown[]) => {
        host.dataset.testWorld = (rest[0] as { kind: string }).kind
        const layer = (placeholderKind.mount as (...a: unknown[]) => object)(host, ...rest)
        return { ...layer, draw: (t: number, moving = false) => drawn.push({ t, moving }) }
      },
      planes: (track: Track, t: number) =>
        track.stops.map(({ index }) => ({
          index,
          transform: `translateX(${(index - t) * 100}px)`,
          opacity: 1,
          z: index + 1,
        })),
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

it("the preview fades a moving scene's revealing elements by the camera, as the export does", async ({
  onTestFinished,
}) => {
  // jsdom has no Web Animations. Record what the real player animates.
  const animate = vi.fn<HTMLElement['animate']>(() => ({ pause() {}, cancel() {} }) as Animation)
  const originalAnimate = HTMLElement.prototype.animate
  HTMLElement.prototype.animate = animate
  onTestFinished(() => {
    if (originalAnimate) HTMLElement.prototype.animate = originalAnimate
    else Reflect.deleteProperty(HTMLElement.prototype, 'animate')
  })
  const doc = load()
  const [first, second, third] = doc.pages
  const title = createText({ text: 'Scene title', role: 'title', x: 0, y: 0 })
  const body = createText({
    text: 'Scene body',
    role: 'body',
    x: 0,
    y: 60,
    opacity: 0.8,
    animation: { effect: 'fade', duration: 400, delay: 0, trigger: 'auto', order: 0 },
  })
  second!.elements = [
    createGroup({
      children: [title, body],
      width: 320,
      animation: { effect: 'parts-reveal', duration: 1200, delay: 0, trigger: 'auto', order: 0 },
    }),
  ]
  doc.flyThrough!.stops![second!.id]!.reveal = true
  editor.loadDoc(structuredClone(doc))

  const plan = planVideo(doc, { pages: [0, 1, 2], perPage: 5000 })
  const stops = plan.pages.map((page) => page.stop)
  const share = (ms: number) => {
    const { t } = flyThroughDrive(plan.flyThrough!, stops, videoAt(plan, ms))
    return revealAt(plan.flyThrough!.track, t, stops[1]!)
  }

  timeline.seek(1500)
  const view = render(StageHost)
  await mounted()
  const seek = (ms: number) => flushSync(() => timeline.seek(ms))
  const element = (id: string) => view.container.querySelector<HTMLElement>(`[data-el-id="${id}"]`)!
  const opacity = (id: string) => {
    let alpha = 1
    for (
      let node = element(id);
      !node.hasAttribute('data-preview-stage');
      node = node.parentElement!
    )
      alpha *= Number(node.style.opacity || 1)
    return alpha
  }

  seek(3500)
  await vi.waitFor(() => {
    flushSync()
    expect(planes(view.container).every(({ transform }) => transform.startsWith('matrix('))).toBe(
      true,
    )
  })
  expect(opacity(body.id)).toBe(0)
  expect(opacity(title.id)).toBe(1)
  expect(opacity(first!.elements[0]!.id)).toBe(1)
  seek(3700)
  expect(share(3700)).toBeGreaterThan(0)
  expect(share(3700)).toBeLessThan(1)
  expect(opacity(body.id)).toBeCloseTo(0.8 * share(3700))
  expect(opacity(title.id)).toBe(1)
  const movingBody = element(body.id)
  expect(movingBody.style.opacity).toBe('0.8')
  expect(
    animate.mock.calls.some(
      ([, timing], i) =>
        animate.mock.contexts[i] === movingBody &&
        typeof timing === 'object' &&
        timing.duration === 300,
    ),
  ).toBe(true)

  seek(5000)
  expect(opacity(body.id)).toBe(0.8)
  expect(opacity(title.id)).toBe(1)
  expect(element(body.id)).toBe(movingBody)

  seek(6300)
  expect(opacity(body.id)).toBeCloseTo(0.8 * share(6300))
  expect(opacity(title.id)).toBe(1)
  expect(opacity(third!.elements[0]!.id)).toBe(1)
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
  const blocks = (slides?: 'flat') => {
    editor.loadDoc({ ...structuredClone(doc), flyThrough: { ...doc.flyThrough!, slides } })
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
  expect(blocks()).toBe(0)
  expect(blocks('flat')).toBe(1)
})

it('the preview draws a video on a 2D canvas as the export does, and a flat one with its scene transition', async () => {
  const doc = load()
  doc.flyThrough!.slides = 'canvas'
  doc.pages[1]!.transition = { effect: 'push', duration: 500 }
  editor.loadDoc(structuredClone(doc))
  timeline.seek(3500)
  const view = render(PreviewStage, { full: true })
  await mounted()
  await vi.waitFor(
    () => {
      flushSync()
      const layers = [...view.container.querySelectorAll<HTMLElement>('[data-test-world]')]
      expect(layers.map((el) => el.dataset.testWorld)).toEqual(['strip', 'canvas'])
      expect(planes(view.container)).toEqual([
        { scene: doc.pages[0]!.id, transform: 'matrix(1, 0, 0, 1, -50, 0)' },
        { scene: doc.pages[1]!.id, transform: 'matrix(1, 0, 0, 1, 50, 0)' },
      ])
    },
    { timeout: 10_000 },
  )
  expect(drawn.slice(-2)).toEqual([
    { t: 0.5, moving: true },
    { t: 0.5, moving: true },
  ])
  view.unmount()

  doc.flyThrough!.slides = 'flat'
  editor.loadDoc(structuredClone(doc))
  timeline.seek(3250)
  const flat = render(PreviewStage, { full: true })
  await vi.waitFor(
    () => {
      flushSync()
      const scenes = [...flat.container.querySelectorAll<HTMLElement>('[data-stage-scene]')]
      expect(scenes.map((el) => el.style.transform)).toEqual(['', ''])
      expect(scenes[1]!.style.animation).toMatch(/500ms .*?-250ms/)
      expect(drawn.at(-1)).toEqual({ t: 0.5, moving: true })
      expect(flat.container.querySelectorAll('[data-test-world]')).toHaveLength(1)
    },
    { timeout: 10_000 },
  )
  flat.unmount()
})
