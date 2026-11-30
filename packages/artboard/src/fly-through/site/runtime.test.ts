// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The exported deck's fly-through runtime (docs/spec/fly-through.md, 5), with the placeholder kind.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { kind as road } from '../road/index'
import * as props from '../road/landscape-props'
import { placeholderKind } from '../placeholder'
import { runDeck, runSite, spreadTops, type SlideEventDetail, type FlyThroughData } from './runtime'
import { siteBoards } from './boards'

// A site's runtime keeps its scroll loop for the page's life, and a frame that draws while the
// page moves asks for the next one. Frames run on timers here, and every timer still pending
// is stopped after each test: the environment's window, the runtime's `win`, loses
// requestAnimationFrame when this file's environment is torn down.
const jsdomFrame = window.requestAnimationFrame
const frameTimers = new Set<ReturnType<typeof setTimeout>>()
/** animation frames on 16 ms timers, stopped after the test */
function timerFrames() {
  window.requestAnimationFrame = ((step: FrameRequestCallback) => {
    const id = setTimeout(() => {
      frameTimers.delete(id)
      step(0)
    }, 16)
    frameTimers.add(id)
    return id
  }) as never
}
afterEach(() => {
  for (const id of frameTimers) clearTimeout(id)
  frameTimers.clear()
  window.requestAnimationFrame = jsdomFrame
})

describe('the fly-through runtime of an exported deck', () => {
  it('a slide change plays the move, lays the slides out by the planes and holds the builds until it arrives', async () => {
    document.body.innerHTML =
      '<div class="artboard-stage"><div class="artboard-slide is-current"></div><div class="artboard-slide"></div></div>'
    const data: FlyThroughData = {
      host: 'deck',
      flyThrough: {
        kind: 'strip',
        theme: 'meadow',
        stops: { a: { duration: 300 }, b: { duration: 300 } },
      },
      stops: [{ id: 'a' }, { id: 'b' }],
      width: 800,
      height: 450,
    }
    const draw = vi.fn()
    const kind = {
      ...placeholderKind,
      mount: () => ({ ready: Promise.resolve(), draw, resize() {}, update() {}, destroy() {} }),
    }
    runDeck(kind, data)
    const flyThrough = document.querySelector('.artboard-stage')!
    expect(flyThrough.classList.contains('gladoffice-fly-through-live')).toBe(true)
    expect(flyThrough.firstElementChild!.className).toBe('gladoffice-fly-through-layer')
    expect(draw).toHaveBeenCalledWith(0)

    const slides = [...document.querySelectorAll<HTMLElement>('.artboard-slide')]
    slides[0]!.classList.remove('is-current')
    slides[1]!.classList.add('is-current')
    const held: Promise<unknown>[] = []
    const detail: SlideEventDetail = { from: 0, to: 1, how: 'forward', hold: (p) => held.push(p) }
    document.dispatchEvent(new CustomEvent('gladoffice:slide', { detail }))
    expect(held).toHaveLength(1)
    // mid-move both slides show, cross-faded by the placeholder's planes
    await vi.waitFor(() => expect(Number(slides[0]!.style.opacity)).toBeLessThan(1))
    expect(slides[0]!.style.display).toBe('block')
    await held[0]
    expect(draw).toHaveBeenLastCalledWith(1, false)
    expect(slides[0]!.style.display).toBe('')
    expect(slides[1]!.style.opacity).toBe('')
  })

  it("an exported deck paints each slide's fill under the live fly-through", async () => {
    document.body.innerHTML =
      '<div class="artboard-stage"><div class="artboard-slide is-current"></div><div class="artboard-slide"></div></div>'
    const data: FlyThroughData = {
      host: 'deck',
      flyThrough: { kind: 'strip', theme: 'meadow', stops: { b: { duration: 300 } } },
      stops: [{ id: 'a' }, { id: 'b' }],
      width: 800,
      height: 450,
      fills: ['rgb(255, 0, 0)', 'rgb(0, 0, 255)'],
    }
    const kind = {
      ...placeholderKind,
      mount: () => ({
        ready: Promise.resolve(),
        draw() {},
        resize() {},
        update() {},
        destroy() {},
      }),
    }
    runDeck(kind, data)
    const flyThrough = document.querySelector('.artboard-stage')!
    // the fills first, then the fly-through's layer, then the slides
    const [fills, layer] = [...flyThrough.children] as HTMLElement[]
    expect(fills!.className).toBe('gladoffice-fly-through-fills')
    expect(layer!.className).toBe('gladoffice-fly-through-layer')
    const [under, over] = [...fills!.children] as HTMLElement[]
    expect(under!.style.background).toBe('rgb(255, 0, 0)')
    expect(over!.style.opacity).toBe('0')
    const held: Promise<unknown>[] = []
    const detail: SlideEventDetail = { from: 0, to: 1, how: 'forward', hold: (p) => held.push(p) }
    document.dispatchEvent(new CustomEvent('gladoffice:slide', { detail }))
    // in the move the arriving slide's fill comes in over the leaving one's
    await vi.waitFor(() => expect(Number(over!.style.opacity)).toBeGreaterThan(0))
    expect(over!.style.background).toBe('rgb(0, 0, 255)')
    await held[0]
    expect(under!.style.background).toBe('rgb(0, 0, 255)')
  })
})

describe('the fly-through runtime of an exported website', () => {
  /** a page with two sections and the backdrop's still; `width` the viewport's */
  function site(width: number) {
    document.body.innerHTML =
      '<div class="gladoffice-fly-through-backdrop"><img src="still-1.png"></div>' +
      '<section data-el-id="a"></section><section data-el-id="b"></section>'
    window.matchMedia = ((query: string) => ({
      matches: /max-width: 639/.test(query) && width < 640,
    })) as never
    Object.defineProperty(window, 'innerWidth', { value: width, configurable: true })
    // jsdom has no CSS namespace
    globalThis.CSS ??= { escape: (v: string) => v, supports: () => false } as never
    const data: FlyThroughData = {
      host: 'site',
      flyThrough: { kind: 'model', src: 'x', bounds: { center: [0, 0, 0], radius: 1 }, stops: {} },
      stops: [{ id: 'a' }, { id: 'b' }],
      width: 1440,
      height: 900,
      stills: ['still-1.png', 'still-2.png'],
    }
    const mount = vi.fn(() => ({
      ready: Promise.resolve(),
      draw() {},
      resize() {},
      update() {},
      destroy() {},
    }))
    runSite({ ...placeholderKind, stillsOnPhone: true, mount }, data)
    return {
      mount,
      still: document.querySelector<HTMLImageElement>('.gladoffice-fly-through-backdrop img')!,
    }
  }

  it("a flat website's road runtime lays out no slides and draws no boards", async () => {
    document.body.innerHTML =
      '<div class="gladoffice-fly-through-backdrop"><img src="still-1.png"></div>' +
      '<section data-el-id="a"></section><section data-el-id="b"></section>'
    globalThis.CSS ??= { escape: (v: string) => v, supports: () => false } as never
    window.matchMedia = (() => ({ matches: false })) as never
    const frames: FrameRequestCallback[] = []
    const raf = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((step) => frames.push(step))
    const ctx = new Proxy(
      {},
      {
        get: (_target, key) =>
          key === 'canvas'
            ? { width: 800, height: 450 }
            : key === 'createLinearGradient' || key === 'createRadialGradient'
              ? () => ({ addColorStop() {} })
              : () => {},
      },
    ) as CanvasRenderingContext2D
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx)
    const posts = vi.spyOn(props, 'drawPosts')
    const planes = vi.spyOn(road, 'planes')
    const data: FlyThroughData = {
      host: 'site',
      flyThrough: { kind: 'road', theme: 'circuit', slides: 'flat' },
      stops: [{ id: 'a' }, { id: 'b' }],
      width: 800,
      height: 450,
    }
    const layer = runSite(road, data)!
    try {
      await layer.ready
      window.dispatchEvent(new Event('scroll'))
      const draw = frames.at(-1)!
      draw(0)
      expect(document.querySelector('.gladoffice-fly-through-backdrop canvas')).toBeTruthy()
      expect(context).toHaveBeenCalled()
      expect(posts).not.toHaveBeenCalled()
      expect(planes).not.toHaveBeenCalled()
      expect(
        [...document.querySelectorAll<HTMLElement>('section')].map((el) => el.style.transform),
      ).toEqual(['', ''])
    } finally {
      layer.destroy()
      raf.mockRestore()
      context.mockRestore()
      posts.mockRestore()
      planes.mockRestore()
    }
  })

  it('a website scrolls the world and foreground canvas together and places sections on the cards', async () => {
    document.body.innerHTML =
      '<div class="gladoffice-fly-through-backdrop"><img src="still-1.png"></div>' +
      '<section data-el-id="a"></section><section data-el-id="b"></section>'
    globalThis.CSS ??= { escape: (v: string) => v, supports: () => false } as never
    window.matchMedia = (() => ({ matches: false })) as never
    const [first, second] = [...document.querySelectorAll<HTMLElement>('section')]
    const top = vi
      .spyOn(second!, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, 400, 800, 400))
    const scroll = Object.getOwnPropertyDescriptor(window, 'scrollY')!
    Object.defineProperty(window, 'scrollY', { value: 0, writable: true, configurable: true })
    const height = vi
      .spyOn(document.documentElement, 'scrollHeight', 'get')
      .mockReturnValue(window.innerHeight + 800)
    const frames: FrameRequestCallback[] = []
    const raf = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((step) => frames.push(step))
    const draw = vi.fn()
    const world = {
      ...placeholderKind,
      mount: (...args: Parameters<typeof placeholderKind.mount>) => ({
        ...placeholderKind.mount(...args),
        draw,
      }),
    }
    const data: FlyThroughData = {
      host: 'site',
      flyThrough: {
        kind: 'strip',
        theme: 'meadow',
        slides: 'canvas',
        stops: { b: { ease: 'linear' } },
        boards: { a: { x: 0, y: 0 }, b: { x: 1000, y: 0 } },
      },
      stops: [{ id: 'a' }, { id: 'b' }],
      width: 800,
      height: 450,
    }
    const json = document.createElement('script')
    json.type = 'application/json'
    json.id = 'gladoffice-fly-through'
    json.textContent = JSON.stringify(data)
    document.body.append(json)
    await import('./canvas')
    const layer = runSite(world, data)!
    try {
      await layer.ready
      const card = document.querySelector<HTMLElement>('.gladoffice-canvas [data-board="0"]')!
      const rest = card.style.transform
      Object.defineProperty(window, 'scrollY', { value: 200 })
      frames.at(-1)!(0)
      expect(draw).toHaveBeenLastCalledWith(0.5, true, undefined)
      expect(card.style.transform).not.toBe(rest)
      expect(first!.style.transform).toContain(card.style.transform)
    } finally {
      layer.destroy()
      top.mockRestore()
      Object.defineProperty(window, 'scrollY', scroll)
      height.mockRestore()
      raf.mockRestore()
    }
  })

  it("a phone shows the sections' stills and makes no live layer; wider, the live layer in the design's space", () => {
    // fly-through.md, 2.5, Phones (owner decision, 2026-11-27)
    const phone = site(390)
    expect(phone.mount).not.toHaveBeenCalled()
    expect(document.querySelector('.gladoffice-fly-through-layer')).toBeNull()
    expect(phone.still.style.visibility).toBe('')
    // jsdom lays nothing out: every section's top is 0, so the cut is at the last still
    expect(phone.still.getAttribute('src')).toBe('still-2.png')
    const tablet = site(820)
    expect(tablet.mount).toHaveBeenCalledTimes(1)
    expect((tablet.mount.mock.calls[0] as unknown[])[3]).toMatchObject({
      width: 820,
      design: { width: 1440, height: 900, responsive: false },
    })
    expect(tablet.still.style.visibility).toBe('hidden')
  })
  it("the last sections' stops, below the end of the scroll, are reached over the page's last screen", () => {
    // owner report, 2026-11-27: at the very end the chair shrank at once (two stops at one place)
    expect(spreadTops([0, 98, 900, 1600, 2380, 2990], 2316)).toEqual([0, 98, 900, 1600, 1958, 2316])
    expect(spreadTops([0, 500, 900], 2000)).toEqual([0, 500, 900])
    expect(spreadTops([0, 3000], 1000)).toEqual([0, 1000])
  })

  it("an exported website reveals a stop's content with the scroll", async () => {
    document.body.innerHTML =
      '<div class="gladoffice-fly-through-backdrop"><img src="still-1.png"></div>' +
      '<section data-el-id="a"><h2 data-el-id="a0"></h2><p data-el-id="a1" style="opacity:0.8"></p></section>' +
      '<section data-el-id="b"><p data-el-id="b1"></p></section>'
    window.matchMedia = (() => ({ matches: false })) as never
    Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true })
    globalThis.CSS ??= { escape: (v: string) => v, supports: () => false } as never
    const data: FlyThroughData = {
      host: 'site',
      flyThrough: { kind: 'strip', theme: 'meadow', stops: { a: { reveal: true } } },
      stops: [{ id: 'a' }, { id: 'b' }],
      width: 1440,
      height: 900,
      reveal: { 0: ['a1'] },
    }
    const mount = () => ({
      ready: Promise.resolve(),
      draw() {},
      resize() {},
      update() {},
      destroy() {},
    })
    timerFrames()
    runSite({ ...placeholderKind, mount }, data)
    const body = document.querySelector<HTMLElement>('[data-el-id="a1"]')!
    // jsdom lays nothing out, so the page's scroll is past every top: the camera is at b, a
    // whole move from a, whose text is hidden; its heading and b's text are as they were
    await vi.waitFor(() => expect(body.style.opacity).toBe('0'))
    expect(document.querySelector<HTMLElement>('[data-el-id="a0"]')!.style.opacity).toBe('')
    expect(document.querySelector<HTMLElement>('[data-el-id="b1"]')!.style.opacity).toBe('')
  })

  it('a road website lays its sections out by the planes, held in the viewport, and hides the others', async () => {
    const page = (inFlow: boolean) => {
      document.body.innerHTML =
        '<div class="gladoffice-fly-through-backdrop"><img src="still-1.png"></div>' +
        '<section data-el-id="a" style="opacity:1"></section><section data-el-id="b"></section>'
      window.matchMedia = (() => ({ matches: false })) as never
      Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true })
      globalThis.CSS ??= { escape: (v: string) => v, supports: () => false } as never
      timerFrames()
      const data: FlyThroughData = {
        host: 'site',
        flyThrough: {
          kind: 'road',
          theme: 'neon',
          stops: {},
          ...(inFlow ? { slides: 'flat' } : {}),
        },
        stops: [{ id: 'a' }, { id: 'b' }],
        width: 1440,
        height: 900,
      }
      const mount = () => ({
        ready: Promise.resolve(),
        draw() {},
        resize() {},
        update() {},
        destroy() {},
      })
      const planes = () => [{ index: 1, transform: 'translateZ(-10px)', opacity: 0.5, z: 1 }]
      runSite(
        { ...placeholderKind, mount, planes },
        data,
        document,
        undefined,
        document,
        siteBoards,
      )
      return [...document.querySelectorAll<HTMLElement>('section')]
    }
    const [a, b] = page(false)
    await vi.waitFor(() => expect(a!.style.visibility).toBe('hidden'))
    // the section in the planes carries its plane, held in the viewport; the other is hidden
    expect(b!.style.transform).toContain('translateZ(-10px)')
    expect(b!.style.opacity).toBe('0.5')
    expect(b!.style.zIndex).toBe('1')
    expect(b!.style.visibility).toBe('')
    expect(a!.style.visibility).toBe('hidden')
    // temporary: a road that keeps its sections in flow lays nothing out (Brakefield, 2.5)
    const [a2, b2] = page(true)
    await new Promise((r) => setTimeout(r, 50))
    expect(b2!.style.transform).toBe('')
    expect(a2!.style.visibility).toBe('')
  })
})
