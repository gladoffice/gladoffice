// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Living Photo with its switch on (docs/spec/living-photo.md, 2 and 3.2): the clock step
// carries the plan, reduced motion and still policies drop it, the pieces mount the runtime
// in the picture's crop box, the runtime loads on first use, and stills are drawn once.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { LivingPlan, LivingRuntime } from '@gladoffice/living-photo'
import { createImage, createPage, createShape } from '../utils/factory'
import type { CanvasElement, ElementAnimation, ImageElement, Page } from '../types'

vi.mock('@gladoffice/platform/features', () => ({
  FEATURE_3D: false,
  FEATURE_SVG: true,
  FEATURE_VIDEO: true,
  FEATURE_LIVING: true,
}))

/** the runtime as tests see it: what it mounted and what stills it drew */
const fake = vi.hoisted(() => {
  const mounts: { box: HTMLElement; plan: LivingPlan; local: number; paused: boolean }[] = []
  const stills: { plan: LivingPlan; w: number; h: number }[] = []
  let release: () => void = () => {}
  const gate = new Promise<void>((r) => (release = r))
  return { mounts, stills, gate, release: () => release() }
})
vi.mock('@gladoffice/living-photo/runtime', async () => {
  // the chunk arrives late, as a lazily loaded one does
  await fake.gate
  return {
    livingRuntime: (): LivingRuntime => ({
      prepare: async () => true,
      mount(box, plan, local, paused) {
        fake.mounts.push({ box, plan, local, paused })
        return { a: [], u: () => {} }
      },
      frame: async () => null,
      still: async (plan, w, h) => {
        fake.stills.push({ plan, w, h })
        return 'data:image/jpeg;base64,c3RpbGw='
      },
      dispose: () => {},
    }),
  }
})

const { effectsFor } = await import('./catalogue')
const { buildTimeline } = await import('./timeline')
const { policyTimeline, reduceTimeline } = await import('./reduce')
const { boundLoops } = await import('./bounded')
const { artboardPieces, piecesNeeded } = await import('./pieces')
const { segmentText } = await import('./segment')
const { livingRuntimeNow, liveLivingRuntime, loadLivingRuntime } = await import('./living-runtime')
const { livingStill, livingStillNow, livingStills } = await import('./living-still')
const { elementLivingPlan } = await import('./living')
const ImageBody = (await import('../components/canvas/ImageBody.svelte')).default
const { withRenderedPage } = await import('../export/rasterize')

const clock = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'living-photo',
  trigger: 'loop',
  duration: 10000,
  delay: 0,
  order: 0,
  params: { still: 2500 },
  ...over,
})
const photo = (over: Partial<ImageElement> = {}): ImageElement => ({
  ...createImage({ src: 'data:image/png;base64,iVBORw0KGgo=', width: 400, height: 300 }),
  id: 'sea',
  naturalAspect: 4 / 3,
  living: { v: 1, seed: 9, layers: [{ kind: 'clouds', amount: 0.6, speed: 1, drift: 0 }] },
  animation: clock(),
  ...over,
})
const page = (...elements: Page['elements']): Page => ({ ...createPage(), elements })
const CTX = { width: 800, height: 600, seed: 'lp' }
const loopOf = (p: Page) => buildTimeline(p, CTX).loops![0]!

beforeAll(() => {
  Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve() } })
})
afterEach(() => {
  delete (HTMLElement.prototype as { animate?: unknown }).animate
  document.body.replaceChildren()
})

describe('Living Photo, switch on', () => {
  it('the Animate panel lists Living Photo for pictures only', () => {
    const ids = (types: ('image' | 'shape')[]) =>
      effectsFor({ category: 'presentation', trigger: 'loop', types }).map((r) => r.id)
    expect(ids(['image'])).toContain('living-photo')
    expect(ids(['shape'])).not.toContain('living-photo')
  })

  it("the clock step carries the picture's plan: period, still, crop and seed", () => {
    const lp = loopOf(page(photo({ cropScale: 2, cropX: 0, cropY: 0 }))).lp!
    expect(lp).toMatchObject({ src: photo().src, d: 10000, st: 2500, sd: 9, hz: 0.5 })
    expect(lp.cr.map((n) => +n.toFixed(3))).toEqual([0, 0, 0.5, 0.5])
    expect(Object.keys(lp.l)).toEqual(['clouds'])
    expect(elementLivingPlan(photo({ cropScale: 2, cropX: 0, cropY: 0 }))).toEqual(lp)
    // a clock on a plain picture plays the sea preset, seeded by the picture's id
    const plain = loopOf(page(photo({ living: undefined }))).lp!
    expect(plain.l.water).toBeDefined()
    expect(Number.isInteger(plain.sd)).toBe(true)
    // on a shape it plays nothing
    const shape = { ...createShape({}), id: 's', animation: clock() }
    expect(loopOf(page(shape)).lp).toBeUndefined()
  })

  it('reduced motion and a still policy drop the live picture; bounded loops bound it', () => {
    const t = buildTimeline(page(photo()), CTX)
    expect(t.loops![0]!.lp).toBeDefined()
    for (const level of ['reduced', 'off'] as const)
      expect(reduceTimeline({ ...t, auto: t.loops! }, level).auto[0]!.lp).toBeUndefined()
    expect(policyTimeline({ ...t, auto: t.loops! }, 'never').auto[0]!.lp).toBeUndefined()
    expect(boundLoops(t).loops![0]!.lp!.r).toBe(boundLoops(t).loops![0]!.reps)
  })

  it("the pieces mount the runtime in the picture's crop box", () => {
    const step = loopOf(page(photo()))
    expect(piecesNeeded([step])).toMatchObject({ lp: true })
    const el = document.createElement('div')
    el.innerHTML =
      '<div data-image-clip><div data-motion-part="picture"><div data-living></div></div></div>'
    const got: HTMLElement[] = []
    const rt = { mount: (box: HTMLElement) => (got.push(box), { a: [], u: () => {} }) }
    const host = { css: () => ({}) as Keyframe, paused: () => false }
    artboardPieces(host, null, segmentText, null, null, rt as unknown as LivingRuntime).mount(
      el,
      step,
      0,
    )
    expect(got).toEqual([el.querySelector('[data-living]')])
  })

  it('before the runtime loads, a stand-in clock plays and the runtime mounts when it arrives', async () => {
    const clocks: { currentTime: number; playState: string; cancel: () => void }[] = []
    Object.assign(HTMLElement.prototype, {
      animate() {
        const c = { currentTime: 1200, playState: 'running', cancel: vi.fn() }
        clocks.push(c)
        return c
      },
    })
    vi.stubGlobal('requestAnimationFrame', () => 1)
    expect(livingRuntimeNow()).toBeNull()
    const box = document.createElement('div')
    const plan = loopOf(page(photo())).lp!
    const m = liveLivingRuntime()!.mount(box, plan, 0, false)
    expect(m.a).toEqual(clocks)
    expect(fake.mounts).toEqual([])
    fake.release()
    await loadLivingRuntime()
    await Promise.resolve()
    expect(fake.mounts).toEqual([{ box, plan, local: 1200, paused: false }])
    // once loaded, the players get the runtime itself
    expect(liveLivingRuntime()).toBe(livingRuntimeNow())
    m.u()
    expect(clocks[0]!.cancel).toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('a still is drawn once per photo, Living Photo and size, at twice the box', async () => {
    const el = photo({ id: 'still-1' })
    fake.stills.length = 0
    const [a, b] = await Promise.all([livingStill(el), livingStill({ ...el })])
    expect(a).toBe('data:image/jpeg;base64,c3RpbGw=')
    expect(b).toBe(a)
    expect(fake.stills).toHaveLength(1)
    expect(fake.stills[0]).toMatchObject({ w: 800, h: 600 })
    expect(fake.stills[0]!.plan.st).toBe(2500)
    expect(livingStillNow(el)).toBe(a)
    // another look draws again
    await livingStill({ ...el, living: { ...el.living!, seed: 3 } })
    expect(fake.stills).toHaveLength(2)
    // a page's stills, groups included
    const inGroup = photo({ id: 'g1', width: 200, height: 150 })
    const group = { ...createShape({}), id: 'g', type: 'group', children: [inGroup] }
    await livingStills(page(group as unknown as CanvasElement))
    expect(livingStillNow(inGroup)).toBe(a)
  })

  it('the canvas shows the still over the photo in the crop box once it is drawn', async () => {
    const el = photo({ id: 'drawn', flipH: true })
    const target = document.body.appendChild(document.createElement('div'))
    const app = mount(ImageBody, { target, props: { el } })
    flushSync()
    const box = target.querySelector('[data-motion-part="picture"] [data-living]') as HTMLElement
    expect(box).not.toBeNull()
    expect(box.getAttribute('style')).toContain('scale(-1, 1)')
    await vi.waitFor(() => {
      flushSync()
      expect(box.querySelector('img')?.getAttribute('src')).toBe('data:image/jpeg;base64,c3RpbGw=')
    })
    void unmount(app)
    // a plain picture has no box
    const plain = document.body.appendChild(document.createElement('div'))
    const other = mount(ImageBody, {
      target: plain,
      props: { el: photo({ living: undefined, animation: undefined }) },
    })
    flushSync()
    expect(plain.querySelector('[data-living]')).toBeNull()
    void unmount(other)
  })

  it('a DOM capture (PNG, PDF, thumbnails) waits for the still and shows it', async () => {
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true)
    const el = photo({ id: 'captured', width: 320, height: 240 })
    const src = await withRenderedPage(page(el), 800, 600, async (node) =>
      node.querySelector('[data-living] img')?.getAttribute('src'),
    )
    expect(src).toBe('data:image/jpeg;base64,c3RpbGw=')
    vi.restoreAllMocks()
  })
})
