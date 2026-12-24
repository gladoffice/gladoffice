// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The exported deck's fly-through runtime (docs/spec/fly-through.md, 5), with the placeholder kind.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { kind as road } from '../road/index'
import * as props from '../road/landscape-props'
import { placeholderKind } from '../placeholder'
import { runDeck, runSite, spreadTops, type SlideEventDetail, type FlyThroughData } from './runtime'
import { siteBoards } from './boards'
import { themesData } from './export'
import { useThemes } from '../theme-registry'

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
    // the theme the export writes in the data, as startFlyThrough takes it
    useThemes(themesData(data.flyThrough).themes)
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
    const oldRaf = window.requestAnimationFrame
    const pending = new Set<ReturnType<typeof setTimeout>>()
    window.requestAnimationFrame = ((step: FrameRequestCallback) => {
      const timer = setTimeout(() => {
        pending.delete(timer)
        step(0)
      }, 16)
      pending.add(timer)
      return timer
    }) as never
    const page = (inFlow: boolean) => {
      document.body.innerHTML =
        '<div class="gladoffice-fly-through-backdrop"><img src="still-1.png"></div>' +
        '<section data-el-id="a" style="opacity:1"></section><section data-el-id="b"></section>'
      window.matchMedia = (() => ({ matches: false })) as never
      Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true })
      globalThis.CSS ??= { escape: (v: string) => v, supports: () => false } as never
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
    try {
      const [a, b] = page(false)
      await vi.waitFor(() => expect(a!.style.visibility).toBe('hidden'))
      // the section in the planes carries its plane, held in the viewport; the other is hidden
      expect(b!.style.transform).toContain('translateZ(-10px)')
      expect(b!.style.opacity).toBe('0.5')
      expect(b!.style.zIndex).toBe('1')
      expect(b!.style.visibility).toBe('')
      expect(a!.style.visibility).toBe('hidden')
      // a road that keeps its sections in flow lays nothing out (Brakefield, 2.5)
      const [a2, b2] = page(true)
      await new Promise((r) => setTimeout(r, 50))
      expect(b2!.style.transform).toBe('')
      expect(a2!.style.visibility).toBe('')
    } finally {
      for (const timer of pending) clearTimeout(timer)
      window.requestAnimationFrame = oldRaf
    }
  })
})

describe('space sections in the production website entry points', () => {
  async function withSpaceSite(
    options: {
      show?: 'all' | 'fade'
      slides?: 'flat' | 'canvas'
      webgl?: boolean
      reduced?: boolean
      width?: number
      heights?: number[]
    },
    check: (site: {
      sections: HTMLElement[]
      mount: { mock: { calls: unknown[][] } }
      draw: ReturnType<typeof vi.fn>
      frame(scroll: number): void
      shots(t: number): { index: number; transform: string; opacity: number; z: number }[]
    }) => void,
  ) {
    vi.resetModules()
    const { kind } = await import('../space/index')
    const ids = ['a', 'b', 'c']
    const width = options.width ?? 1440
    const height = 800
    const heights = options.heights ?? [800, 800, 800]
    const tops = [0, heights[0]!, heights[0]! + heights[1]!]
    const data: FlyThroughData = {
      host: 'site',
      flyThrough: {
        kind: 'space',
        show: options.show ?? 'fade',
        ...(options.slides ? { slides: options.slides } : {}),
        ...(options.webgl
          ? { environment: { fog: { near: 1000, far: 18000, color: '#22364e' } } }
          : {}),
        ...(options.slides === 'canvas'
          ? { boards: { a: { x: 0, y: 0 }, b: { x: 3000, y: 0 }, c: { x: 6000, y: 0 } } }
          : {}),
        stops: { b: { ease: 'linear' }, c: { ease: 'linear' } },
      },
      stops: ids.map((id) => ({ id })),
      width: 1440,
      height: 900,
      stills: ['still-a.png', 'still-b.png', 'still-c.png'],
    }
    document.body.innerHTML =
      '<div class="gladoffice-fly-through-backdrop"><img src="still-a.png"></div>' +
      '<div class="artboard-frame" data-responsive>' +
      ids.map((id) => `<section data-el-id="${id}"></section>`).join('') +
      '</div><script type="application/json" id="gladoffice-fly-through"></script>'
    document.getElementById('gladoffice-fly-through')!.textContent = JSON.stringify(data)
    const sections = [...document.querySelectorAll<HTMLElement>('section')]
    sections[0]!.style.opacity = '0.8'
    globalThis.CSS ??= { escape: (v: string) => v, supports: () => false } as never
    const oldViewport = Object.getOwnPropertyDescriptors(window)
    const oldMedia = window.matchMedia
    window.matchMedia = ((query: string) => ({
      matches: query.includes('prefers-reduced-motion')
        ? !!options.reduced
        : query.includes('max-width') && width < 640,
    })) as never
    for (const [key, value] of Object.entries({
      innerWidth: width,
      innerHeight: height,
      scrollY: 0,
    }))
      Object.defineProperty(window, key, { value, writable: true, configurable: true })
    const rects = sections.map((el, i) =>
      vi
        .spyOn(el, 'getBoundingClientRect')
        .mockImplementation(() => new DOMRect(0, tops[i]! - window.scrollY, width, heights[i]!)),
    )
    const scrollHeight = vi
      .spyOn(document.documentElement, 'scrollHeight', 'get')
      .mockReturnValue(heights.reduce((sum, h) => sum + h, 0))
    const frames: FrameRequestCallback[] = []
    const raf = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((step) => frames.push(step))
    const listeners = vi.spyOn(window, 'addEventListener')
    const draw = vi.fn()
    const mount = vi.spyOn(kind, 'mount').mockReturnValue({
      ready: Promise.resolve(),
      draw,
      resize() {},
      update() {},
      destroy() {},
    })
    const canvasKey = '__gladofficeFlyThroughCanvas'
    const oldCanvas = Object.getOwnPropertyDescriptor(globalThis, canvasKey)
    try {
      if (options.slides === 'canvas') await import('./canvas')
      // Load the actual export entry. Only the background drawing layer is replaced in JSDOM;
      // the entry wiring, scroll driver, placement choice, planes and section DOM are real.
      if (options.webgl) await import('./space-3d')
      else await import('./space')
      check({
        sections,
        mount,
        draw,
        frame(scroll) {
          Object.defineProperty(window, 'scrollY', { value: scroll })
          // The production entry queues its own frame after the import. Discard older
          // queued callbacks so each assertion drives only the current page.
          const step = frames.pop()
          frames.length = 0
          expect(step).toBeTypeOf('function')
          step!(0)
        },
        shots(t) {
          const track = mount.mock.calls[0]?.[2]
          expect(track).toBeDefined()
          return kind.planes(track!, t)
        },
      })
    } finally {
      for (const [event, listener, options] of listeners.mock.calls)
        window.removeEventListener(event, listener, options)
      listeners.mockRestore()
      mount.mockRestore()
      raf.mockRestore()
      scrollHeight.mockRestore()
      for (const rect of rects) rect.mockRestore()
      for (const key of ['innerWidth', 'innerHeight', 'scrollY'])
        Object.defineProperty(window, key, oldViewport[key]!)
      window.matchMedia = oldMedia
      if (oldCanvas) Object.defineProperty(globalThis, canvasKey, oldCanvas)
      else Reflect.deleteProperty(globalThis, canvasKey)
    }
  }

  it('a space website lays its sections out by the planes, held in the viewport, and hides the others', async () => {
    await withSpaceSite({ show: 'fade' }, ({ sections: [a, b, c], frame, shots }) => {
      frame(0)
      const [first] = shots(0)
      expect(first!.index).toBe(0)
      expect(a!.style.transform).toContain(first!.transform)
      expect(a!.style.transformOrigin).toBe('0 0')
      expect(a!.style.opacity).toBe('0.8')
      expect(b!.style.visibility).toBe('hidden')
      expect(c!.style.visibility).toBe('hidden')
      frame(800)
      expect(a!.style.visibility).toBe('hidden')
      expect(b!.style.visibility).toBe('')
      expect(b!.style.transform).toContain(shots(1)[0]!.transform)
    })
  })

  it("a space with show 'all' holds every visible section at its own plane", async () => {
    await withSpaceSite({ show: 'all', webgl: true }, ({ sections, frame, shots }) => {
      frame(0)
      const planes = shots(0)
      expect(planes.map((p) => p.index)).toEqual([2, 1, 0])
      expect(new Set(planes.map((p) => p.transform)).size).toBe(3)
      for (const plane of planes) {
        const section = sections[plane.index]!
        expect(section.style.transform).toContain(plane.transform)
        expect(section.style.visibility).toBe('')
        expect(section.style.zIndex).toBe(String(plane.z))
      }
    })
  })

  it('a tall section on a phone rests before its space camera and board move together', async () => {
    await withSpaceSite(
      { width: 390, heights: [1600, 800, 800], show: 'all', webgl: true },
      ({ sections, mount, draw, frame, shots }) => {
        expect(mount.mock.calls[0]?.[3]).toMatchObject({
          width: 390,
          height: 800,
          light: true,
          design: { responsive: true },
        })
        frame(600)
        expect(draw).toHaveBeenLastCalledWith(0, true)
        expect(sections[0]!.style.transform).toContain(
          shots(0).find((s) => s.index === 0)!.transform,
        )
        const atRest = sections[1]!.style.transform
        frame(1200)
        expect(draw.mock.lastCall![0]).toBeCloseTo(0.5)
        expect(sections[1]!.style.transform).not.toBe(atRest)
        expect(sections[1]!.style.transform).toContain(
          shots(0.5).find((s) => s.index === 1)!.transform,
        )
      },
    )
  })

  it('a flat space website keeps its sections in flow', async () => {
    await withSpaceSite(
      { slides: 'flat', show: 'all', webgl: true },
      ({ sections, draw, frame }) => {
        frame(400)
        expect(draw.mock.lastCall![0]).toBeCloseTo(0.5)
        expect(sections.map((s) => s.style.transform)).toEqual(['', '', ''])
        expect(sections.map((s) => s.style.visibility)).toEqual(['', '', ''])
      },
    )
  })

  it("a space website on a 2D canvas keeps its sections on the canvas's boards", async () => {
    await withSpaceSite({ slides: 'canvas' }, ({ sections, draw, frame }) => {
      frame(0)
      const card = document.querySelector<HTMLElement>('.gladoffice-canvas [data-board="0"]')!
      expect(card).not.toBeNull()
      expect(sections[0]!.style.transform).toContain(card.style.transform)
      const rest = card.style.transform
      frame(400)
      expect(draw.mock.lastCall![0]).toBeCloseTo(0.5)
      expect(card.style.transform).not.toBe(rest)
      expect(sections[0]!.style.transform).toContain(card.style.transform)
    })
  })

  it('a reduced-motion space website leaves all sections in flow and uses stills', async () => {
    await withSpaceSite(
      { width: 390, reduced: true, webgl: true },
      ({ sections, mount, frame }) => {
        frame(700)
        expect(mount.mock.calls).toHaveLength(0)
        expect(sections.map((s) => s.style.transform)).toEqual(['', '', ''])
        expect(sections.map((s) => s.style.visibility)).toEqual(['', '', ''])
        const still = document.querySelector('.gladoffice-fly-through-backdrop img')
        expect(still?.getAttribute('src')).toBe('still-b.png')
      },
    )
  })
})
