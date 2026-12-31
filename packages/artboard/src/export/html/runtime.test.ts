// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The exported runtimes run (motion code review, 2026-10-22): a deck and a website page
// played in jsdom with a stand-in for Web Animations.
import { createRequire } from 'node:module'
import { describe, expect, it, vi } from 'vitest'
import type { Step, Timeline } from '../../animation/timeline'
import { deckHtml, pageHtml } from './shells'
import type { RevealItem } from '../../animation/reveal'
import { singleHtmlFile } from './present'
import { exportHtmlFiles, folderHtmlFiles } from './bundle'
import type { MotionPolicy } from '../../types'
import { buildTimeline, pageContext } from '../../animation/timeline'
import { createMedia } from '../../media/media'
import { createDocument, createPage, createShape } from '../../utils/factory'

/** a page's window in jsdom (the package has no types of its own here) */
type PageWindow = Window &
  typeof globalThis & {
    HTMLHtmlElement: typeof HTMLHtmlElement
    KeyboardEvent: typeof KeyboardEvent
  }
const { JSDOM } = createRequire(import.meta.url)('jsdom') as {
  JSDOM: new (
    html: string,
    options: {
      url?: string
      runScripts?: string
      pretendToBeVisual?: boolean
      beforeParse?: (window: PageWindow) => void
    },
  ) => { window: PageWindow }
}

const HEAD = { title: 'T', lang: 'en', dir: 'ltr' as const, fonts: false, css: '' }
const fade = (id: string, over: Partial<Step> = {}): Step => ({
  id,
  effect: 'fade',
  duration: 400,
  delay: 0,
  kind: 'entrance',
  kf: [
    { o: 0, opacity: 0 },
    { o: 1, opacity: 1 },
  ],
  ease: 'linear',
  ...over,
})

/** a page in jsdom; every animation it starts is recorded with whether it was cancelled */
function run(
  html: string,
  size?: { width: number; height: number; scroll: number },
  setup?: (window: PageWindow) => void,
  url = 'http://localhost/',
) {
  const started: {
    target: Element
    cancelled: boolean
    composite?: string
    infinite?: boolean
    paused?: boolean
    duration?: number
  }[] = []
  const dom = new JSDOM(html, {
    url,
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(window) {
      window.Element.prototype.animate = function (
        this: Element,
        _kf: unknown,
        o?: KeyframeAnimationOptions,
      ) {
        const rec = {
          target: this,
          cancelled: false,
          composite: o?.composite,
          infinite: o?.iterations === Infinity,
          paused: false,
          duration: typeof o?.duration === 'number' ? o.duration : undefined,
        }
        started.push(rec)
        return {
          cancel: () => (rec.cancelled = true),
          pause: () => (rec.paused = true),
          play: () => (rec.paused = false),
          effect: { getTiming: () => ({ iterations: o?.iterations }) },
          finish() {},
        } as unknown as Animation
      }
      // the animations on the page, as the pause toggle reads them
      window.document.getAnimations = () =>
        started
          .filter((r) => !r.cancelled)
          .map(
            (r) =>
              ({
                effect: { getTiming: () => ({ iterations: r.infinite ? Infinity : 1 }) },
                pause: () => (r.paused = true),
                play: () => (r.paused = false),
              }) as unknown as Animation,
          )
      if (size) {
        const root = window.HTMLHtmlElement.prototype
        Object.defineProperty(root, 'clientWidth', { get: () => size.width })
        Object.defineProperty(root, 'scrollHeight', { get: () => size.height })
        Object.defineProperty(window, 'innerHeight', { get: () => 800 })
        Object.defineProperty(window, 'scrollY', { get: () => size.scroll })
      }
      setup?.(window)
    },
  })
  return { window: dom.window, started }
}
const key = (w: PageWindow, k: string) =>
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true }))

it('each page in a single HTML export plays its own motion and follows in-page links', () => {
  const files = new Map<string, string | Uint8Array>()
  for (const [i, name] of ['index.html', 'second.html'].entries())
    files.set(
      name,
      pageHtml({
        ...HEAD,
        width: 800,
        height: 600,
        mode: 'design',
        markup: `<div id="s-title" data-el-id="title">Page ${i + 1}</div><a href="${i ? 'index.html' : 'second.html'}#s-title">Other page</a>`,
        timeline: { auto: [fade('title')], clicks: [] },
        policy: 'always',
      }),
    )
  const scrolled: Element[] = []
  const { window, started } = run(singleHtmlFile(files, [...files.keys()]), undefined, (window) => {
    window.Element.prototype.scrollIntoView = function () {
      scrolled.push(this)
    }
    window.matchMedia = (() => ({ matches: false })) as never
  })
  const pages = [...window.document.querySelectorAll('[data-html-page]')]
  expect(pages).toHaveLength(2)
  for (const page of pages)
    expect(started.some((animation) => page.contains(animation.target))).toBe(true)
  const link = pages[0]!.querySelector('a')!
  // Both cross-page and local fragments reach the destination page's runtime.
  expect(link.getAttribute('href')).toBe(`#${pages[1]!.querySelector('[data-el-id="title"]')!.id}`)
  link.click()
  expect(scrolled.at(-1)).toBe(pages[1]!.querySelector('[data-el-id="title"]'))
  link.setAttribute('href', `#${pages[0]!.querySelector('[data-el-id="title"]')!.id}`)
  link.click()
  expect(scrolled.at(-1)).toBe(pages[0]!.querySelector('[data-el-id="title"]'))
  window.close()
})

describe('light fields and the motion level, in every form of the website export', () => {
  /** a website of two pages with a light field each */
  async function site(policy?: MotionPolicy) {
    const doc = createDocument({ width: 800, height: 450 })
    doc.kind = 'site'
    if (policy) doc.motion = { ...doc.motion, policy }
    doc.pages = [0, 1].map((i) => ({
      ...createPage(),
      name: `Page ${i + 1}`,
      elements: [
        {
          id: `lf${i}`,
          type: 'lightfield' as const,
          x: 0,
          y: 0,
          width: 800,
          height: 450,
          rotation: 0,
          opacity: 1,
          field: { still: 900, layers: [{ kind: 'glow' as const }] },
        },
      ],
    }))
    const files = await exportHtmlFiles(doc, 'site')
    const names = [...files.keys()].filter((name) => name.endsWith('.html'))
    const folder = folderHtmlFiles(files)
    const script = String(folder.get('js/site.js'))
    return {
      page: String(files.get(names[0]!)),
      single: singleHtmlFile(files, names),
      // js/site.js as the page's script elements run it, each with its own data-script
      folder: String(folder.get(names[0]!)).replace(
        /src="[^"]*js\/site\.js"([^>]*)><\/script>/g,
        (_, attrs: string) => `${attrs}>${script}</script>`,
      ),
    }
  }

  /** what a light field did as the page's own scripts ran: canvases, and fields that play */
  function play(html: string, reduced: boolean) {
    const playing: Element[] = []
    const { window } = run(html, undefined, (window) => {
      window.matchMedia = ((query: string) => ({
        matches: reduced && query.includes('reduce'),
        addEventListener() {},
      })) as never
      window.HTMLCanvasElement.prototype.getContext = (() => null) as never
      window.IntersectionObserver = class {
        observe(el: Element) {
          if (el.hasAttribute('data-lightfield')) playing.push(el)
        }
        unobserve() {}
        disconnect() {}
      } as never
    })
    const fields = [...window.document.querySelectorAll('[data-lightfield]')]
    const canvases = fields.map((el) => el.querySelectorAll(':scope > canvas').length)
    window.close()
    return { canvases, playing: playing.length }
  }

  it.each(['page', 'single', 'folder'] as const)(
    'a light field keeps to the motion level: %s',
    async (form) => {
      const each = form === 'single' ? [1, 1] : [1]
      const system = (await site())[form]
      // it plays, once, and draws only its still moment for a visitor who asks for less motion
      expect(play(system, false)).toEqual({ canvases: each, playing: each.length })
      expect(play(system, true)).toEqual({ canvases: each, playing: 0 })
      expect(play((await site('never'))[form], false)).toEqual({ canvases: each, playing: 0 })
      expect(play((await site('always'))[form], true)).toEqual({
        canvases: each,
        playing: each.length,
      })
    },
  )
})

it("single HTML app links play their destination screen's arrival", () => {
  const files = new Map<string, string | Uint8Array>()
  for (const file of ['index.html', 'second.html'])
    files.set(
      file,
      pageHtml({
        ...HEAD,
        width: 390,
        height: 844,
        mode: 'app',
        policy: 'always',
        markup:
          '<div data-artboard-page id="s-title">Screen</div><a href="second.html?tr=shared-axis-y&ms=420">Next screen</a>',
        timeline: { auto: [], clicks: [] },
        arrivals: ['shared-axis-y'],
      }),
    )
  const { window } = run(singleHtmlFile(files, [...files.keys()]), undefined, (window) => {
    window.Element.prototype.scrollIntoView = () => {}
  })
  window.document.querySelector<HTMLAnchorElement>('[data-html-page] a')!.click()
  const page = window.document.querySelectorAll<HTMLElement>('[data-artboard-page]')[1]!
  expect(page.classList.contains('artboard-arrive-shared-axis-y')).toBe(true)
  expect(page.style.getPropertyValue('--arrive-ms')).toBe('420ms')
  window.close()
})

it('a single file of several pages wraps only JavaScript and changes no script element in place', () => {
  const data = { flyThrough: { kind: 'road' }, stills: ['data:image/webp;base64,AA=='] }
  const files = new Map<string, string | Uint8Array>()
  for (const [i, name] of ['index.html', 'second.html'].entries())
    files.set(
      name,
      pageHtml({
        ...HEAD,
        width: 800,
        height: 600,
        mode: 'design',
        markup:
          '<button data-scheme-toggle>Theme</button>' +
          (i
            ? '<script src="https://example.com/widget.js" async></script>'
            : // a fly-through's data script and a classic stand-in for its runtime (jsdom runs no modules)
              `<script type="application/json" data-gladoffice-fly-through>${JSON.stringify(data)}</script>` +
              `<script>var kind; document.querySelectorAll('[data-gladoffice-fly-through]').forEach(function (s) { kind = JSON.parse(s.textContent).flyThrough.kind; s.parentElement.setAttribute('data-ran', kind) })</script>`),
        timeline: { auto: [], clicks: [] },
        policy: 'always',
      }),
    )
  // a script's children set after parsing are a TrustedScript sink (architecture.md, Trusted Types)
  const parseFromString = DOMParser.prototype.parseFromString
  const observers: MutationObserver[] = []
  const parse = vi.spyOn(DOMParser.prototype, 'parseFromString').mockImplementation(function (
    this: DOMParser,
    ...args
  ) {
    const doc = parseFromString.apply(this, args)
    const observer = new MutationObserver(() => {})
    observer.observe(doc, { subtree: true, childList: true, characterData: true })
    observers.push(observer)
    return doc
  })
  const appended: Node[] = []
  const append = Element.prototype.append
  const spied = vi.spyOn(Element.prototype, 'append').mockImplementation(function (
    this: Element,
    ...nodes
  ) {
    if (this.nodeName === 'SCRIPT') appended.push(this)
    return append.apply(this, nodes)
  })
  const html = singleHtmlFile(files, [...files.keys()])
  parse.mockRestore()
  spied.mockRestore()
  const changed = observers
    .flatMap((observer) => observer.takeRecords())
    .filter(
      (record) =>
        record.target.nodeName === 'SCRIPT' || record.target.parentNode?.nodeName === 'SCRIPT',
    )
  expect(changed).toEqual([])
  expect(appended).toEqual([])
  const { window } = run(html)
  const json = window.document.querySelector('script[type="application/json"]')!
  expect(JSON.parse(json.textContent!)).toEqual(data)
  expect(json.parentElement!.getAttribute('data-ran')).toBe('road')
  // each page's own script still runs in a function of its own
  expect((window as unknown as { kind?: string }).kind).toBeUndefined()
  // an outside script keeps its src
  expect(
    window.document.querySelector('script[src="https://example.com/widget.js"]')?.textContent,
  ).toBe('')
  expect(html).toContain("attributeFilter:['data-theme']")
  window.close()
})

describe('the exported deck', () => {
  const deck = (timelines: Timeline[]) =>
    deckHtml({
      ...HEAD,
      width: 800,
      slides: timelines.map((_, i) => ({
        markup: `<div data-el-id="e${i}" style="position:absolute;left:0;top:0">x</div>`,
        height: 600,
        transition: 'artboard-tr-fade 500ms linear both',
      })),
      timelines,
    })

  it('a portrait slide is shown whole on a landscape screen', () => {
    const html = deckHtml({
      ...HEAD,
      width: 1080,
      slides: [{ markup: '<div data-el-id="e0">x</div>', height: 1920 }],
      timelines: [{ auto: [], clicks: [] }],
    })
    const { window } = run(html, { width: 1440, height: 800, scroll: 0 })
    const stage = window.document.querySelector<HTMLElement>('.artboard-stage')!
    expect(stage.style.transform).toBe(`scale(${800 / 1920})`)
    expect(stage.style.left).toBe('495px')
    expect(stage.style.top).toBe('0px')
  })

  it('leaving a slide stops its player: nothing of it keeps playing', () => {
    const loop = fade('e0', { kind: 'loop', duration: 1000 })
    const { window, started } = run(
      deck([
        { auto: [fade('e0')], clicks: [], loops: [loop] },
        { auto: [fade('e1')], clicks: [] },
      ]),
    )
    const first = started.filter((a) => a.target.getAttribute('data-el-id') === 'e0')
    expect(first.length).toBeGreaterThan(0)
    key(window, 'ArrowRight')
    expect(first.every((a) => a.cancelled)).toBe(true)
  })

  it('a media clip plays from its offset at its rate', () => {
    const html = deckHtml({
      ...HEAD,
      width: 800,
      slides: [
        {
          markup:
            '<div data-el-id="e0"><video src="a.webm" data-media-start="1.5" data-playback-rate="2" muted></video></div>',
          height: 600,
        },
      ],
      timelines: [{ auto: [], clicks: [] }],
    })
    const { window } = run(html)
    const video = window.document.querySelector('video')!
    expect(video.playbackRate).toBe(2)
    expect(video.defaultPlaybackRate).toBe(2)
    // the pitch follows the speed, as in the video export
    expect(video.preservesPitch).toBe(false)
    // the parser mutes a player with the attribute (jsdom only reflects it)
    expect(video.defaultMuted).toBe(true)
    // started from rest (the player puts a clip back at 0), it goes on from the offset
    video.currentTime = 0
    video.dispatchEvent(new window.Event('play'))
    expect(video.currentTime).toBe(1.5)
    // past the offset it goes on from where it is
    video.currentTime = 4
    video.dispatchEvent(new window.Event('play'))
    expect(video.currentTime).toBe(4)
    window.close()
  })

  it("a media clip's volume ramps over its fades", () => {
    const html = deckHtml({
      ...HEAD,
      width: 800,
      slides: [
        {
          markup:
            '<div data-el-id="e0"><audio src="a.mp3" data-volume="0.8" data-media-start="1" data-playback-rate="2" data-fade-in="0.5" data-fade-out="1" data-media-end="9"></audio></div>',
          height: 600,
        },
      ],
      timelines: [{ auto: [], clicks: [] }],
    })
    const frames: FrameRequestCallback[] = []
    const { window } = run(html, undefined, (w) => {
      w.requestAnimationFrame = (f) => frames.push(f)
    })
    const audio = window.document.querySelector('audio')!
    Object.defineProperty(audio, 'paused', { get: () => false })
    const at = (t: number) => {
      audio.currentTime = t
      frames.splice(0).forEach((f) => f(0))
      return Math.round(audio.volume * 1000) / 1000
    }
    audio.currentTime = 1
    audio.dispatchEvent(new window.Event('play'))
    // the fade in is 0.5 s of the clip, 1 s of the source at twice the speed
    expect(at(1.5)).toBe(0.4)
    expect(at(4)).toBe(0.8)
    // the fade out ends at the clip's end, 2 s of the source before it
    expect(at(8)).toBe(0.4)
    expect(at(9.5)).toBe(0)
    window.close()
  })

  it('a video element is hidden outside its time over every other effect (docs/spec/video.md, 1)', () => {
    // a timed element with only a motion path and an exit: no entrance hides it
    const el = createShape({
      id: 'e0',
      time: { start: 2000 },
      animations: [
        { effect: 'path', path: 'M0 0 L100 0', duration: 800, delay: 0, trigger: 'auto', order: 0 },
        { effect: 'fade-out', duration: 400, delay: 0, trigger: 'auto', order: 1 },
      ],
    })
    const page = { ...createPage(), elements: [el], advanceAfter: 5000 }
    const doc = {
      ...createDocument({ width: 800, height: 600 }),
      kind: 'video' as const,
      pages: [page],
    }
    const timeline = buildTimeline(page, pageContext(doc, page))
    const html = deckHtml({
      ...HEAD,
      width: 800,
      slides: [{ markup: '<div data-el-id="e0">x</div>', height: 600 }],
      timelines: [timeline],
    })
    const made: { kf: Keyframe[]; o: KeyframeAnimationOptions }[] = []
    const { window } = run(html, undefined, (w) => {
      w.Element.prototype.animate = function (kf: Keyframe[], o?: KeyframeAnimationOptions) {
        made.push({ kf, o: o ?? {} })
        return {
          cancel() {},
          pause() {},
          play() {},
          finish() {},
          effect: { getTiming: () => ({}) },
        } as unknown as Animation
      }
    })
    // its opacity taken away before its start, made after its own effects so it covers the
    // exit's first frame (a replace with 0: WebKit clamps an added -1 to 0)
    const cover = made.findIndex((m) => m.kf.every((k) => k.opacity === '0'))
    expect(cover).toBeGreaterThan(0)
    expect(made[cover]!.o).toMatchObject({ duration: 2000, composite: 'replace' })
    window.close()
  })

  it('going back does not replay the forward transition', () => {
    const { window } = run(
      deck([
        { auto: [], clicks: [] },
        { auto: [], clicks: [] },
      ]),
    )
    const slides = window.document.querySelectorAll<HTMLElement>('.artboard-slide')
    expect(slides[0]!.style.animation).toContain('artboard-tr-fade')
    key(window, 'ArrowRight')
    key(window, 'ArrowLeft')
    expect(slides[0]!.style.animation).not.toContain('artboard-tr-fade')
  })
})

describe('the exported deck at the pause points of a slide', () => {
  /** three shapes, one for each segment, then a slide without a timeline */
  const files = (commands: [effect: 'play' | 'pause', at: number][] = []) => {
    const doc = createDocument({ name: 'Clock', width: 800, height: 600 })
    doc.kind = 'deck'
    doc.motion = { policy: 'always' }
    const shape = (id: string, at: number) =>
      createShape({
        id,
        animation: { effect: 'fade', trigger: 'auto', order: 0, delay: 0, duration: 300, at },
      })
    const film = createMedia({
      kind: 'audio',
      src: 'data:audio/mp4;base64,AAAA',
      mimeType: 'audio/mp4',
    })
    doc.pages = [
      {
        ...createPage(),
        timeline: { length: 3000, segments: [{ start: 0 }, { start: 1000 }, { start: 2000 }] },
        elements: [
          shape('one', 0),
          shape('two', 1000),
          shape('three', 2000),
          {
            ...film,
            id: 'film',
            animations: commands.map(([effect, at], order) => ({
              effect,
              at,
              order,
              trigger: 'auto' as const,
              delay: 0,
              duration: 0,
            })),
          },
        ],
      },
      { ...createPage(), elements: [createShape({ id: 'last' })] },
    ]
    return exportHtmlFiles(doc)
  }
  const open = async (commands?: [effect: 'play' | 'pause', at: number][]) => {
    let now = 0
    const html = new TextDecoder().decode(
      new TextEncoder().encode((await files(commands)).get('index.html') as string),
    )
    const plays: string[] = []
    const { window } = run(html, undefined, (w) => {
      w.performance.now = () => now
      const media = w.HTMLMediaElement.prototype
      const playing = new WeakSet<HTMLMediaElement>()
      Object.defineProperty(media, 'paused', {
        get(this: HTMLMediaElement) {
          return !playing.has(this)
        },
      })
      media.play = function () {
        playing.add(this)
        plays.push('play')
        return Promise.resolve()
      }
      media.pause = function () {
        playing.delete(this)
      }
    })
    const doc = window.document
    const seen = () =>
      ['one', 'two', 'three'].filter(
        (id) =>
          !doc.querySelector(`[data-el-id="${id}"]`)!.classList.contains('artboard-anim-hidden'),
      )
    const slide = () => doc.querySelector('.artboard-slide.is-current')!.getAttribute('data-index')
    return { window, seen, slide, plays, wait: (ms: number) => (now += ms) }
  }

  it('a pause point waits for a key, and Back goes to the one before', async () => {
    const { window, seen, slide, wait } = await open()
    wait(5000)
    expect(seen()).toEqual(['one'])
    key(window, 'ArrowRight')
    wait(5000)
    expect(seen()).toEqual(['one', 'two'])
    key(window, 'ArrowRight')
    wait(5000)
    expect(seen()).toEqual(['one', 'two', 'three'])
    key(window, 'ArrowLeft')
    expect(seen()).toEqual(['one', 'two'])
    key(window, 'ArrowLeft')
    expect([seen(), slide()]).toEqual([['one'], '0'])
    for (let k = 0; k < 3; k++) {
      key(window, 'ArrowRight')
      wait(5000)
    }
    expect(slide()).toBe('1')
    // back onto the slide: its end, then its last pause point
    key(window, 'ArrowLeft')
    expect([seen(), slide()]).toEqual([['one', 'two', 'three'], '0'])
    key(window, 'ArrowLeft')
    expect(seen()).toEqual(['one', 'two'])
    window.close()
  })

  it('a key while it plays goes to the pause point and waits there', async () => {
    const { window, seen, slide, wait } = await open()
    wait(100)
    key(window, 'ArrowRight')
    expect(seen()).toEqual(['one'])
    key(window, 'ArrowRight')
    expect(seen()).toEqual(['one', 'two'])
    expect(slide()).toBe('0')
    window.close()
  })

  it('a clip that was playing by the pause point plays on after Back', async () => {
    const { window, plays, wait } = await open()
    await vi.waitFor(() => expect(plays).toHaveLength(1))
    wait(5000)
    key(window, 'ArrowRight')
    wait(5000)
    key(window, 'ArrowLeft')
    expect(window.document.querySelector('audio')!.paused).toBe(false)
    window.close()
  })

  it('Back keeps the place of a clip that a later segment ends', async () => {
    const { window, plays, wait } = await open([
      ['play', 0],
      ['pause', 2000],
    ])
    await vi.waitFor(() => expect(plays).toHaveLength(1))
    const audio = window.document.querySelector('audio')!
    audio.currentTime = 1.5
    wait(5000)
    key(window, 'ArrowRight')
    wait(5000)
    key(window, 'ArrowLeft')
    expect([audio.paused, audio.currentTime]).toEqual([false, 1.5])
    window.close()
  })

  it('a key while it plays still carries out the commands of a clip in that segment', async () => {
    const stopped = await open([
      ['play', 0],
      ['pause', 200],
    ])
    await vi.waitFor(() => expect(stopped.plays).toHaveLength(1))
    stopped.wait(50)
    key(stopped.window, 'ArrowRight')
    expect(stopped.window.document.querySelector('audio')!.paused).toBe(true)
    stopped.window.close()
    const started = await open([['play', 200]])
    started.wait(50)
    key(started.window, 'ArrowRight')
    expect(started.window.document.querySelector('audio')!.paused).toBe(false)
    started.window.close()
  })
})

describe('the exported deck with sounds (docs/spec/sound-effects.md)', () => {
  it("plays a slide's and an effect's sound only after a gesture", async () => {
    const html = deckHtml({
      ...HEAD,
      width: 800,
      slides: [0, 1].map((i) => ({
        markup: `<div data-el-id="e${i}">x</div>`,
        height: 600,
        sound: 'coin',
      })),
      timelines: [
        { auto: [fade('e0', { sound: 'pop' })], clicks: [] },
        { auto: [fade('e1', { sound: 'pop' })], clicks: [] },
      ],
      sounds: { coin: 'sounds/coin.wav', pop: 'sounds/pop.wav' },
    })
    const played: string[] = []
    const { window } = run(html, undefined, (w) => {
      ;(w as unknown as { Audio: unknown }).Audio = function (this: object, src: string) {
        return { play: () => (played.push(src), Promise.resolve()) }
      }
    })
    const later = () => new Promise((r) => setTimeout(r, 30))
    // the first slide at load: no gesture yet, silent
    await later()
    expect(played).toEqual([])
    key(window, 'ArrowRight')
    await later()
    expect(played).toEqual(['sounds/coin.wav', 'sounds/pop.wav'])
    key(window, 'ArrowLeft')
    await later()
    expect(played).toEqual(['sounds/coin.wav', 'sounds/pop.wav'])
  })
})

describe('the exported website', () => {
  it('scrolled to the end, elements low on the page reveal too', async () => {
    const timeline: Timeline = { auto: [fade('low')], clicks: [] }
    const reveal: RevealItem[] = [
      { steps: [fade('low')], top: 1950, bottom: 1990, section: 0, at: 0 },
    ]
    const html = pageHtml({
      ...HEAD,
      mode: 'site',
      width: 1000,
      height: 2000,
      markup: '<div data-el-id="low" style="position:absolute;top:1950px">x</div>',
      timeline,
      reveal,
    })
    // the page is 2000 px tall in an 800 px window, scrolled to its end (1200)
    const { started } = run(html, { width: 1000, height: 2000, scroll: 1200 })
    await vi.waitFor(() =>
      expect(started.some((a) => a.target.getAttribute('data-el-id') === 'low')).toBe(true),
    )
  })

  it('everything in the first viewport plays on load, also below the reveal line', async () => {
    const steps = [fade('fold'), fade('under')]
    const html = pageHtml({
      ...HEAD,
      mode: 'site',
      width: 1000,
      height: 3000,
      markup:
        '<div data-el-id="fold" style="position:absolute;top:720px">x</div>' +
        '<div data-el-id="under" style="position:absolute;top:900px">y</div>',
      timeline: { auto: steps, clicks: [] },
      reveal: [
        { steps: [steps[0]!], top: 720, bottom: 780, section: 0, at: 0 },
        { steps: [steps[1]!], top: 900, bottom: 960, section: 1, at: 0 },
      ],
    })
    // an 800 px window at the top of the page: 720 is past its 85 % line (680)
    const { started } = run(html, { width: 1000, height: 3000, scroll: 0 })
    const played = (id: string) => started.some((a) => a.target.getAttribute('data-el-id') === id)
    await vi.waitFor(() => expect(played('fold')).toBe(true))
    // below the viewport it waits for the scroll
    expect(played('under')).toBe(false)
  })

  it('an in-page link to a section below a pin goes where the pin places it', async () => {
    const html = pageHtml({
      ...HEAD,
      mode: 'site',
      width: 1000,
      height: 3000,
      markup:
        '<div data-artboard-page style="height:3000px">' +
        '<a data-el-id="nav" href="#s-after" style="position:absolute;top:0px">Go</a>' +
        '<div data-el-id="stage" style="position:absolute;top:900px">s</div>' +
        '<div data-el-id="after" id="s-after" style="position:absolute;top:2000px">a</div></div>',
      timeline: {
        auto: [],
        clicks: [],
        pins: [{ id: 'stage', top: 900, height: 900, d: 0, dv: 2, below: ['after'] }],
      },
      reveal: [],
    })
    const went: number[] = []
    const { window } = run(html, { width: 1000, height: 4600, scroll: 0 }, (w) => {
      w.scrollTo = ((o: ScrollToOptions) => went.push(o.top!)) as typeof w.scrollTo
      // jsdom lays nothing out: a box's top is its own `top` (the page starts at 0)
      w.Element.prototype.getBoundingClientRect = function (this: HTMLElement) {
        return { top: parseFloat(this.style?.top) || 0 } as DOMRect
      }
    })
    await new Promise((done) => window.setTimeout(done, 20))
    window.document.querySelector<HTMLElement>('a[data-el-id="nav"]')!.click()
    // 2000 as designed, below a pin of two 800 px viewports
    expect(went).toEqual([3600])
  })
})

describe('the page scale of a website or app export (docs/spec/editors.md, Export)', () => {
  const page = (mode: 'site' | 'app' | 'design', timeline: Timeline = { auto: [], clicks: [] }) =>
    pageHtml({ ...HEAD, mode, width: 1440, height: 5000, markup: '<p>x</p>', timeline })

  it('a page export scales in CSS before first paint and no script sizes or scales it', () => {
    const html = page('site')
    const head = html.slice(0, html.indexOf('</head>'))
    expect(head).toContain('body{container-type:inline-size}')
    expect(head).toContain('--artboard-k:tan(atan2(100cqw,1440px))')
    expect(head).toContain('width:calc(1440px * var(--artboard-k))')
    expect(head).toContain('height:calc(5000px * var(--artboard-k))')
    expect(head).toContain('transform:scale(var(--artboard-k))')
    // the frame carries no size of its own; no script writes a size or a scale
    expect(html).not.toMatch(/class="artboard-frame"[^>]*style=/)
    const script = html.slice(html.indexOf('<script>'))
    expect(script).not.toMatch(/(frame|inner)\.style/)
    expect(script).not.toContain('clientWidth')
    expect(script).not.toContain("'scale('")
    // apps and designs never upscale; an app fills a narrow window
    expect(page('app')).toContain('--artboard-k:min(1,tan(atan2(100cqw,1440px)))')
    expect(page('app')).toMatch(/@media \(max-width:500px\)\{\.artboard-frame\{--artboard-k:tan/)
    expect(page('design')).toContain('--artboard-k:clamp(0,tan(atan2(100cqw - 64px,1440px)),1)')
  })

  it("a page export adds its pins' scroll length in CSS", () => {
    const html = page('site', {
      auto: [],
      clicks: [],
      pins: [
        { id: 'a', top: 900, height: 900, d: 300, dv: 2, below: [] },
        { id: 'b', top: 2000, height: 900, d: 0, dv: 1, below: [] },
      ],
    })
    expect(html).toContain('height:calc(5300px * var(--artboard-k) + 3 * 100vh)')
    // reduced motion drops the pins (reduceTimeline), and their length with them
    expect(html).toContain(
      '@media (prefers-reduced-motion:reduce){.artboard-frame{height:calc(5000px * var(--artboard-k))}}',
    )
  })

  it('the runtime reads the scale back from the laid-out frame', async () => {
    const reveal: RevealItem[] = [
      { steps: [fade('low')], top: 1500, bottom: 1550, section: 0, at: 0 },
    ]
    const html = pageHtml({
      ...HEAD,
      mode: 'site',
      width: 2000,
      height: 4000,
      markup: '<div data-el-id="low" style="position:absolute;top:1500px">x</div>',
      timeline: { auto: [fade('low')], clicks: [] },
      reveal,
    })
    // the CSS made the frame 1000 px wide: 1500 page px are 750 on screen, in the first viewport
    const { started } = run(html, { width: 1000, height: 2000, scroll: 0 }, (w) => {
      w.Element.prototype.getBoundingClientRect = function (this: HTMLElement) {
        return { top: 0, width: this.classList.contains('artboard-frame') ? 1000 : 0 } as DOMRect
      }
    })
    await vi.waitFor(() =>
      expect(started.some((a) => a.target.getAttribute('data-el-id') === 'low')).toBe(true),
    )
  })
})

describe('the exported website, second review pass', () => {
  it("a picture's parallax is re-stacked over its entrance, adding to it", async () => {
    const parallax: Step = {
      id: 'pic',
      effect: 'scroll-parallax',
      duration: 1000,
      delay: 0,
      kind: 'scroll',
      add: true,
      range: { top: 0, height: 1000 },
      kf: [
        { o: 0, y: 30 },
        { o: 1, y: -30 },
      ],
    }
    const rise = fade('pic', {
      kf: [
        { o: 0, opacity: 0, y: 24 },
        { o: 1, opacity: 1, y: 0 },
      ],
    })
    const html = pageHtml({
      ...HEAD,
      mode: 'site',
      width: 1000,
      height: 2000,
      markup: '<div data-el-id="pic" style="position:absolute;top:100px">x</div>',
      timeline: { auto: [rise], clicks: [], scroll: [parallax] },
      reveal: [{ steps: [rise], top: 100, bottom: 600, section: 0, at: 0 }],
    })
    const { window, started } = run(html, { width: 1000, height: 2000, scroll: 0 })
    await new Promise((done) => window.setTimeout(done, 50))
    const live = started.filter(
      (a) => a.target.getAttribute('data-el-id') === 'pic' && !a.cancelled,
    )
    // the last live animation on the picture is the parallax, added on top
    expect(live.length).toBeGreaterThan(1)
    expect(live.at(-1)!.composite).toBe('add')
  })
})

describe('the pause toggle', () => {
  const loop = (id: string) => fade(id, { kind: 'loop', duration: 1000 })

  it('an exported deck with loops has one', () => {
    const html = deckHtml({
      ...HEAD,
      width: 800,
      slides: [{ markup: '<div data-el-id="e0">x</div>', height: 600 }],
      timelines: [{ auto: [], clicks: [], loops: [loop('e0')] }],
      pause: 'Pause',
    })
    const { window } = run(html)
    expect(window.document.querySelector('.artboard-pause')).not.toBeNull()
  })

  it('a loop that starts while paused waits too', () => {
    // paused on the first slide; the second slide's loop starts when it is shown
    const html = deckHtml({
      ...HEAD,
      width: 800,
      slides: [0, 1].map((i) => ({ markup: `<div data-el-id="e${i}">x</div>`, height: 600 })),
      timelines: [
        { auto: [], clicks: [], loops: [loop('e0')] },
        { auto: [], clicks: [], loops: [loop('e1')] },
      ],
      pause: 'Pause',
    })
    const { window, started } = run(html)
    window.document.querySelector<HTMLButtonElement>('.artboard-pause')!.click()
    key(window, 'ArrowRight')
    const second = started.filter(
      (r) => r.infinite && !r.cancelled && r.target.getAttribute('data-el-id') === 'e1',
    )
    expect(second.length).toBeGreaterThan(0)
    expect(second.every((r) => r.paused)).toBe(true)
  })
})

describe('the exported app screen (review)', () => {
  it('a malformed query does not stop the screen from playing', () => {
    const html = pageHtml({
      ...HEAD,
      mode: 'app',
      width: 400,
      height: 800,
      markup: '<div data-el-id="e" style="position:absolute;top:0">x</div>',
      timeline: { auto: [fade('e')], clicks: [] },
    })
    const { started } = run(
      html,
      undefined,
      undefined,
      'http://localhost/?q=%E0%A4%A&tr=fade&ms=300',
    )
    expect(started.some((a) => a.target.getAttribute('data-el-id') === 'e')).toBe(true)
  })
})

describe('the motion policy of an exported website or app (docs/spec/motion.md, 9.27)', () => {
  /** a site page: an entrance in the first viewport, a loop, a pin and an in-page link */
  const site = (policy?: 'never' | 'system' | 'always') =>
    pageHtml({
      ...HEAD,
      mode: 'site',
      width: 1000,
      height: 3000,
      markup:
        '<div data-artboard-page style="height:3000px">' +
        '<a data-el-id="nav" href="#s-after" style="position:absolute;top:0px">Go</a>' +
        '<div data-el-id="hero" style="position:absolute;top:100px">h</div>' +
        '<div data-el-id="spin" style="position:absolute;top:300px">s</div>' +
        '<div data-el-id="stage" style="position:absolute;top:900px">p</div>' +
        '<div data-el-id="after" id="s-after" style="position:absolute;top:2000px">a</div></div>',
      timeline: {
        auto: [fade('hero')],
        clicks: [],
        loops: [fade('spin', { kind: 'loop', duration: 1000 })],
        pins: [{ id: 'stage', top: 900, height: 900, d: 0, dv: 2, below: ['after'] }],
      },
      reveal: [{ steps: [fade('hero')], top: 100, bottom: 160, section: 0, at: 0 }],
      pause: 'Pause',
      ...(policy ? { policy } : {}),
    })

  /** the page in a window whose system asks for reduced motion, or not */
  async function visit(html: string, reduce: boolean) {
    const scrolls: string[] = []
    const page = run(html, { width: 1000, height: 3000, scroll: 0 }, (w) => {
      w.matchMedia = ((q: string) => ({
        matches: reduce && q.includes('prefers-reduced-motion'),
        media: q,
      })) as unknown as typeof w.matchMedia
      w.scrollTo = ((o: ScrollToOptions) => scrolls.push(o.behavior ?? 'auto')) as typeof w.scrollTo
      w.Element.prototype.scrollIntoView = function (o?: boolean | ScrollIntoViewOptions) {
        scrolls.push((typeof o === 'object' && o.behavior) || 'auto')
      }
    })
    await new Promise((done) => page.window.setTimeout(done, 50))
    const on = (id: string) =>
      page.started.filter((a) => a.target.getAttribute('data-el-id') === id)
    const grown = page.window.document.querySelector<HTMLElement>('[data-artboard-page]')!
    const link = () => {
      page.window.document.querySelector<HTMLElement>('a[data-el-id="nav"]')!.click()
      return scrolls.at(-1)
    }
    return {
      ...page,
      looping: on('spin').some((a) => a.infinite),
      revealed: on('hero'),
      pinned: parseFloat(grown.style.height) > 3000,
      pause: !!page.window.document.querySelector('.artboard-pause'),
      link,
    }
  }

  it('never: an exported site shows everything at once, with no loops, scroll effects or smooth scrolling', async () => {
    for (const reduce of [false, true]) {
      const page = await visit(site('never'), reduce)
      expect(page.looping).toBe(false)
      // nothing waits to be revealed: no entrance plays, nothing is hidden
      expect(page.revealed).toEqual([])
      expect(page.window.document.querySelector('.artboard-anim-hidden')).toBeNull()
      expect(page.pinned).toBe(false)
      expect(page.pause).toBe(false)
      expect(page.link()).toBe('auto')
    }
  })

  it('hover only: an exported site shows everything at once and binds its hover effects', async () => {
    /** the site with a card that lifts on hover, in a window with a fine pointer */
    const html = (policy: 'never' | 'hover-only') =>
      pageHtml({
        ...HEAD,
        mode: 'site',
        width: 1000,
        height: 3000,
        markup:
          '<div data-artboard-page style="height:3000px">' +
          '<div data-el-id="hero" style="position:absolute;top:100px">h</div>' +
          '<div data-el-id="spin" style="position:absolute;top:300px">s</div>' +
          '<div data-el-id="card" style="position:absolute;top:500px">c</div>' +
          '<div data-el-id="stage" style="position:absolute;top:900px">p</div></div>',
        timeline: {
          auto: [fade('hero')],
          clicks: [],
          loops: [fade('spin', { kind: 'loop', duration: 1000 })],
          pins: [{ id: 'stage', top: 900, height: 900, d: 0, dv: 2, below: [] }],
          hover: [
            fade('card', {
              kind: 'hover',
              effect: 'hover-lift',
              duration: 160,
              kf: [
                { o: 0, y: 0 },
                { o: 1, y: -6 },
              ],
            }),
          ],
        },
        reveal: [{ steps: [fade('hero')], top: 100, bottom: 160, section: 0, at: 0 }],
        pause: 'Pause',
        policy,
      })
    const visit = async (policy: 'never' | 'hover-only', reduce: boolean) => {
      const page = run(html(policy), { width: 1000, height: 3000, scroll: 0 }, (w) => {
        w.matchMedia = ((q: string) => ({
          matches: q.includes('pointer: fine') || (reduce && q.includes('prefers-reduced-motion')),
          media: q,
        })) as unknown as typeof w.matchMedia
      })
      await new Promise((done) => page.window.setTimeout(done, 50))
      const on = (id: string) =>
        page.started.filter((a) => a.target.getAttribute('data-el-id') === id)
      const grown = page.window.document.querySelector<HTMLElement>('[data-artboard-page]')!
      return {
        hovers: on('card').length > 0,
        looping: on('spin').some((a) => a.infinite),
        revealed: on('hero'),
        hidden: !!page.window.document.querySelector('.artboard-anim-hidden'),
        pinned: parseFloat(grown.style.height) > 3000,
        pause: !!page.window.document.querySelector('.artboard-pause'),
      }
    }
    for (const reduce of [false, true]) {
      const page = await visit('hover-only', reduce)
      // as never: no entrance, loop, pin or pause toggle
      expect(page.looping).toBe(false)
      expect(page.revealed).toEqual([])
      expect(page.hidden).toBe(false)
      expect(page.pinned).toBe(false)
      expect(page.pause).toBe(false)
      // the card's own hover plays, unless the viewer asks for reduced motion
      expect(page.hovers).toBe(!reduce)
      // never binds no hover effect at all
      expect((await visit('never', reduce)).hovers).toBe(false)
    }
  })

  it('never: an exported page carries no scroll, shader or lens module', () => {
    const timeline = (): Timeline => ({
      auto: [fade('a', { lens: { axes: {} } as unknown as Step['lens'] })],
      clicks: [],
      loops: [fade('bg', { kind: 'loop', gl: { preset: 'aurora' } as unknown as Step['gl'] })],
      scrub: [fade('b', { kind: 'scroll' })],
    })
    const page = (policy: 'never' | 'system') =>
      pageHtml({
        ...HEAD,
        mode: 'site',
        width: 1000,
        height: 2000,
        markup: '',
        timeline: timeline(),
        policy,
      })
    for (const module of ['var artboardScroll', 'var motionShader', 'var motionLens']) {
      expect(page('system')).toContain(module)
      expect(page('never')).not.toContain(module)
    }
  })

  it('system: an exported site follows prefers-reduced-motion', async () => {
    for (const html of [site('system'), site()]) {
      const full = await visit(html, false)
      expect(full.looping).toBe(true)
      expect(full.revealed.length).toBeGreaterThan(0)
      expect(full.pinned).toBe(true)
      expect(full.link()).toBe('smooth')
      const reduced = await visit(html, true)
      expect(reduced.looping).toBe(false)
      // reduced motion shows everything (6.1)
      expect(reduced.revealed).toEqual([])
      expect(reduced.pinned).toBe(false)
      expect(reduced.link()).toBe('auto')
    }
  })

  it('always: an exported site plays loops, reveals and scroll effects although the visitor asks for reduced motion', async () => {
    const page = await visit(site('always'), true)
    expect(page.looping).toBe(true)
    // the full entrance, not the reduced 200 ms fade
    expect(page.revealed.some((a) => a.duration === 400)).toBe(true)
    expect(page.pinned).toBe(true)
    expect(page.link()).toBe('smooth')
    expect(page.window.document.documentElement.outerHTML).not.toContain('prefers-reduced-motion')
  })

  it('always keeps the pause toggle', async () => {
    const page = await visit(site('always'), true)
    expect(page.pause).toBe(true)
    page.window.document.querySelector<HTMLButtonElement>('.artboard-pause')!.click()
    const loops = page.started.filter((a) => a.infinite && !a.cancelled)
    expect(loops.length).toBeGreaterThan(0)
    expect(loops.every((a) => a.paused)).toBe(true)
  })

  it('never: an app screen arrives without a transition', async () => {
    const screen = (policy: 'never' | 'system' | 'always') =>
      pageHtml({
        ...HEAD,
        mode: 'app',
        width: 390,
        height: 844,
        markup: '<div data-artboard-page style="height:844px"></div>',
        timeline: { auto: [], clicks: [] },
        arrivals: ['shared-axis'],
        policy,
      }).replace('<html', '<html data-arrive="tr=shared-axis&amp;ms=300"')
    const arrival = async (policy: 'never' | 'system' | 'always', reduce: boolean) => {
      const { window } = await visit(screen(policy), reduce)
      const pg = window.document.querySelector<HTMLElement>('[data-artboard-page]')!
      return {
        animation: pg.style.animation,
        form: pg.classList.contains('artboard-arrive-shared-axis'),
      }
    }
    expect(await arrival('never', false)).toEqual({ animation: '', form: false })
    expect(await arrival('system', true)).toEqual({
      animation: 'artboard-tr-fade 200ms linear both',
      form: false,
    })
    expect((await arrival('system', false)).form).toBe(true)
    expect((await arrival('always', true)).form).toBe(true)
  })
})

describe('the motion policy of an exported deck (docs/spec/motion.md, 9.27)', () => {
  it('an exported deck plays by its motion policy', () => {
    const deck = (policy?: 'never' | 'system' | 'always') =>
      deckHtml({
        ...HEAD,
        width: 800,
        slides: [
          {
            markup: '<div data-el-id="e0">x</div>',
            height: 600,
            transition: 'artboard-tr-push 500ms ease both',
          },
        ],
        timelines: [
          { auto: [fade('e0')], clicks: [], loops: [fade('e0', { kind: 'loop', duration: 1000 })] },
        ],
        pause: 'Pause',
        ...(policy ? { policy } : {}),
      })
    const show = (html: string, reduce: boolean) => {
      const { window, started } = run(html, undefined, (w) => {
        w.matchMedia = ((q: string) => ({
          matches: reduce && q.includes('prefers-reduced-motion'),
        })) as unknown as typeof w.matchMedia
      })
      const slide = window.document.querySelector<HTMLElement>('.artboard-slide')!
      return {
        transition: slide.style.animation,
        looping: started.some((a) => a.infinite),
        entrance: started.find((a) => !a.infinite)?.duration,
      }
    }
    for (const reduce of [false, true]) {
      expect(show(deck('never'), reduce)).toEqual({
        transition: '',
        looping: false,
        entrance: undefined,
      })
      expect(show(deck('always'), reduce)).toMatchObject({
        transition: 'artboard-tr-push 500ms ease both',
        looping: true,
        entrance: 400,
      })
    }
    expect(show(deck('system'), true)).toMatchObject({
      transition: 'artboard-tr-fade 200ms linear both',
      looping: false,
    })
    expect(show(deck(), false)).toMatchObject({
      transition: 'artboard-tr-push 500ms ease both',
      looping: true,
    })
  })
})

it('F puts the exported slide show full screen by the letter of the layout, never with Ctrl', () => {
  const html = deckHtml({
    ...HEAD,
    width: 800,
    slides: [{ markup: '<p>One</p>', height: 600 }],
    timelines: [{ auto: [], clicks: [] }],
  })
  const full = vi.fn()
  const { window } = run(html, undefined, (window) => {
    window.HTMLHtmlElement.prototype.requestFullscreen = full
    window.matchMedia = (() => ({ matches: false })) as never
  })
  const press = (init: KeyboardEventInit) =>
    window.dispatchEvent(new window.KeyboardEvent('keydown', init))
  press({ key: 'f', code: 'KeyF' })
  press({ key: 'а', code: 'KeyF' })
  expect(full).toHaveBeenCalledTimes(2)
  press({ key: 'а', code: 'KeyF', ctrlKey: true })
  // Dvorak's U is on the F place
  press({ key: 'u', code: 'KeyF' })
  expect(full).toHaveBeenCalledTimes(2)
  window.close()
})
