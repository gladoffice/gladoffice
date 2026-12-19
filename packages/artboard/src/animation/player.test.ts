// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { compileEffect, type Step, type Timeline } from './timeline'
import { artboardPlayer, PLAYER_SOURCE } from './player'
import { countUpFrames } from './countup'
import { buildTimeline } from './timeline'
import { sampleTimeline } from './sample'
import { easing } from './easing'
import { createPage, createText } from '../utils/factory'
import { frameCss } from './keyframes'
import { reduceTimeline } from './reduce'

const CTX = { width: 1920, height: 1080, seed: 'test' }
const BOX = { x: 0, y: 0, width: 200, height: 100, rotation: 0, type: 'text' as const }

/** a step as buildTimeline compiles it */
function step(id: string, effect: string, over: Partial<Step> & { text?: string } = {}): Step {
  const { text, ...rest } = over
  const duration = over.duration ?? 400
  return {
    id,
    effect: effect as Step['effect'],
    duration,
    delay: 0,
    ...compileEffect(
      { effect, duration, ...(over.path ? { path: over.path } : {}) },
      { ...BOX, id },
      CTX,
      {
        text,
      },
    ),
    ...rest,
  }
}

/** Web Animations as jsdom lacks them: each call recorded, each animation a stub */
type Stub = {
  keyframes: Keyframe[]
  options: KeyframeAnimationOptions
  cancel: ReturnType<typeof vi.fn>
  pause: ReturnType<typeof vi.fn>
  play: ReturnType<typeof vi.fn>
  currentTime: number | null
  playbackRate: number
  timeline: unknown
}
let animations: Stub[] = []
beforeEach(() => {
  animations = []
  Object.assign(HTMLElement.prototype, {
    animate(keyframes: Keyframe[], options: KeyframeAnimationOptions) {
      const a: Stub = {
        keyframes,
        options,
        cancel: vi.fn(),
        pause: vi.fn(),
        play: vi.fn(),
        currentTime: 0,
        playbackRate: 1,
        timeline: null,
      }
      animations.push(a)
      return a
    },
  })
})
afterEach(() => {
  delete (HTMLElement.prototype as { animate?: unknown }).animate
  vi.useRealTimers()
})

function setup() {
  const root = document.createElement('div')
  root.innerHTML = ['a', 'b', 'c', 'd'].map((id) => `<div data-el-id="${id}">${id}</div>`).join('')
  const timeline: Timeline = {
    auto: [step('a', 'fly-up', { duration: 600 })],
    clicks: [[step('b', 'fade')], [step('c', 'typewriter', { text: 'c' })]],
  }
  const el = (id: string) => root.querySelector(`[data-el-id="${id}"]`) as HTMLElement
  return { root, timeline, el }
}

function run(make: typeof artboardPlayer) {
  it('count-up plays in the show and the HTML export', () => {
    vi.useFakeTimers()
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="n"><p><span>$</span><span>1,900 t</span></p></div>'
    const span = root.querySelectorAll('span')[1]!
    const count = countUpFrames('$1,900 t', 1200)!
    const p = make(root, { auto: [step('n', 'count-up', { duration: 1200, count })], clicks: [] })
    p.reset()
    void p.playAuto()
    expect(span.textContent).toBe('0 t')
    vi.advanceTimersByTime(400)
    const middle = Number(span.textContent!.replace(/\D/g, ''))
    expect(middle).toBeGreaterThan(500)
    expect(middle).toBeLessThan(1900)
    vi.advanceTimersByTime(1000)
    expect(span.textContent).toBe('1,900 t')
    // finishing early shows the number as written
    p.reset()
    void p.playAuto()
    vi.advanceTimersByTime(100)
    p.finish()
    expect(span.textContent).toBe('1,900 t')
  })

  it("count-up follows its step's easing in the player, the HTML export and the video sampler alike", () => {
    // linear and ease-in (CSS's own curve)
    for (const curve of ['linear', 'cubic-bezier(0.42,0,1,1)'] as const) {
      const text = {
        ...createText({ id: 'n', text: '100 km' }),
        animation: {
          effect: 'count-up' as const,
          duration: 1000,
          delay: 0,
          trigger: 'auto' as const,
          order: 0,
          easing: curve,
        },
      }
      const timeline = buildTimeline({ ...createPage(), elements: [text] })
      const root = document.createElement('div')
      root.innerHTML = '<div data-el-id="n">100 km</div>'
      const p = make(root, timeline)
      p.reset()
      void p.playAuto()
      for (const t of [250, 500, 750]) {
        // the frames are 1/60 s apart: the one shown at t is the frame begun by then
        const want = `${Math.round(100 * easing(curve)(Math.floor((t / 1000) * 60) / 60))} km`
        p.seek(t)
        expect(root.textContent, `${curve} at ${t} ms in the player`).toBe(want)
        const texts = new Map([['n', '100 km']])
        expect(sampleTimeline(timeline, t, { texts }).get('n')!.text, `${curve} sampled`).toBe(want)
      }
      p.cancel()
    }
  })

  it('count-up shows the final number with reduced motion', () => {
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="n">48 ha</div>'
    const timeline = {
      auto: [step('n', 'count-up', { duration: 1200, count: countUpFrames('48 ha', 1200)! })],
      clicks: [],
    }
    const p = make(root, reduceTimeline(timeline, 'reduced'))
    p.reset()
    void p.playAuto()
    expect(root.textContent).toBe('48 ha')
  })

  it('reset hides every animated element and nothing else', () => {
    const { root, timeline, el } = setup()
    make(root, timeline).reset()
    for (const id of ['a', 'b', 'c'])
      expect(el(id).classList.contains('artboard-anim-hidden')).toBe(true)
    expect(el('d').classList.contains('artboard-anim-hidden')).toBe(false)
  })

  it("playAuto reveals auto steps with the sampler's keyframes, and resolves", async () => {
    vi.useFakeTimers()
    const { root, timeline, el } = setup()
    const p = make(root, timeline)
    p.reset()
    const done = p.playAuto()
    expect(el('a').classList.contains('artboard-anim-hidden')).toBe(false)
    expect(el('b').classList.contains('artboard-anim-hidden')).toBe(true)
    // the keyframes the browser plays are the compiled frames, as CSS
    const [fly] = animations
    const s = timeline.auto[0]!
    expect(fly!.keyframes).toEqual(
      s.kf!.map((f) => ({ offset: f.o, easing: s.ease, ...frameCss(f) })),
    )
    expect(fly!.options).toMatchObject({ duration: 600, fill: 'both', delay: -0 })
    vi.advanceTimersByTime(700)
    await done
  })

  it('an element id with quotes or brackets still animates', () => {
    const root = document.createElement('div')
    const id = 'a"] b\\[x'
    const node = document.createElement('div')
    node.setAttribute('data-el-id', id)
    root.append(node)
    const p = make(root, { auto: [], clicks: [[step(id, 'fade')]] })
    p.reset()
    expect(node.classList.contains('artboard-anim-hidden')).toBe(true)
    expect(p.next()).toBe(true)
    expect(node.classList.contains('artboard-anim-hidden')).toBe(false)
  })

  it('next reveals click steps one at a time, then returns false', () => {
    const { root, timeline, el } = setup()
    const p = make(root, timeline)
    p.reset()
    expect(p.next()).toBe(true)
    expect(el('b').classList.contains('artboard-anim-hidden')).toBe(false)
    expect(el('c').classList.contains('artboard-anim-hidden')).toBe(true)
    expect(p.next()).toBe(true)
    expect(el('c').classList.contains('artboard-anim-hidden')).toBe(false)
    expect(p.next()).toBe(false)
  })

  it('drops the animation once it has played, so wipes leave nothing clipped', () => {
    vi.useFakeTimers()
    const { root, timeline, el } = setup()
    const p = make(root, timeline)
    p.reset()
    p.next()
    p.next()
    const wipe = animations.at(-1)!
    expect(wipe.keyframes[0]).toMatchObject({ clipPath: 'inset(0% 100% 0% 0%)' })
    // typewriter: one step per character, at least four
    expect(wipe.keyframes[0]!.easing).toBe('steps(4,end)')
    vi.advanceTimersByTime(400)
    expect(wipe.cancel).toHaveBeenCalled()
    expect(el('c').classList.contains('artboard-anim-hidden')).toBe(false)
  })

  it('a Play step starts its clip on its click and never hides it', () => {
    vi.useFakeTimers()
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="m"><video></video></div>'
    const video = root.querySelector('video')!
    const play = vi.fn(() => Promise.resolve())
    Object.assign(video, { play, pause: vi.fn() })
    const player = make(root, { auto: [], clicks: [[step('m', 'play', { duration: 0 })]] })
    player.reset()
    expect(root.firstElementChild!.classList.contains('artboard-anim-hidden')).toBe(false)
    player.next()
    vi.runAllTimers()
    expect(play).toHaveBeenCalledOnce()
  })

  it('a Play step starts its clip while the clock moves on, and a seek past it does not again', () => {
    vi.useFakeTimers()
    // a cross-origin isolated page's clock ticks between the click and the step's mount
    let now = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => (now += 0.005))
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="m"><video></video></div>'
    const video = root.querySelector('video')!
    const play = vi.fn(() => Promise.resolve())
    Object.assign(video, { play, pause: vi.fn() })
    const player = make(root, { auto: [], clicks: [[step('m', 'play', { duration: 0 })]] })
    player.reset()
    player.next()
    vi.runAllTimers()
    expect(play).toHaveBeenCalledOnce()
    player.seek(player.time() + 500)
    player.resume()
    vi.runAllTimers()
    expect(play).toHaveBeenCalledOnce()
    vi.restoreAllMocks()
  })

  it('an emphasis plays on a shown element; an exit leaves it hidden', () => {
    vi.useFakeTimers()
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="e">e</div>'
    const e = root.firstElementChild as HTMLElement
    const player = make(root, {
      auto: [],
      clicks: [[step('e', 'pulse', { duration: 300 })], [step('e', 'fade-out', { duration: 300 })]],
    })
    // it starts with an emphasis: it is on the slide from the start
    player.reset()
    expect(e.classList.contains('artboard-anim-hidden')).toBe(false)
    player.next()
    expect(animations.at(-1)!.keyframes[1]).toMatchObject({ offset: 0.5, scale: '1.1' })
    vi.advanceTimersByTime(300)
    expect(e.classList.contains('artboard-anim-hidden')).toBe(false)
    player.next()
    expect(animations.at(-1)!.keyframes.at(-1)).toMatchObject({ opacity: '0' })
    vi.advanceTimersByTime(300)
    expect(e.classList.contains('artboard-anim-hidden')).toBe(true)
    // the end state after an exit: gone
    player.reset()
    player.finish()
    expect(e.classList.contains('artboard-anim-hidden')).toBe(true)
  })

  it('an element with an entrance is hidden until it, whatever effect starts before it', () => {
    vi.useFakeTimers()
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="e">e</div>'
    const e = root.firstElementChild as HTMLElement
    const player = make(root, {
      auto: [],
      clicks: [[step('e', 'pulse', { duration: 300 })], [step('e', 'fade', { duration: 300 })]],
    })
    player.reset()
    expect(e.classList.contains('artboard-anim-hidden')).toBe(true)
    player.next()
    vi.advanceTimersByTime(300)
    expect(e.classList.contains('artboard-anim-hidden')).toBe(true)
    player.next()
    expect(e.classList.contains('artboard-anim-hidden')).toBe(false)
  })

  it('finish shows the end state immediately', () => {
    const { root, timeline, el } = setup()
    const p = make(root, timeline)
    p.reset()
    p.finish()
    for (const id of ['a', 'b', 'c'])
      expect(el(id).classList.contains('artboard-anim-hidden')).toBe(false)
    expect(p.next()).toBe(false)
  })

  it('seek shows any moment again, paused, and resume plays on from there', () => {
    vi.useFakeTimers()
    const { root, timeline, el } = setup()
    const p = make(root, timeline)
    p.reset()
    void p.playAuto()
    vi.advanceTimersByTime(1000)
    p.seek(250)
    expect(p.time()).toBe(250)
    // the fly is mounted again, 250 ms into its run, and holds there
    const fly = animations.at(-1)!
    expect(fly.options.delay).toBe(-250)
    expect(fly.pause).toHaveBeenCalled()
    expect(el('a').classList.contains('artboard-anim-hidden')).toBe(false)
    // before the page started, the entrance holds its first frame
    p.seek(-10)
    expect(animations.at(-1)!.options.delay).toBe(10)
    p.resume()
    vi.advanceTimersByTime(20)
    expect(p.time()).toBeGreaterThanOrEqual(0)
  })

  it("colour keyframes animate fill, stroke, text colour and stops on the element's own nodes", () => {
    vi.useFakeTimers()
    const svgAnimate = Object.getOwnPropertyDescriptor(SVGElement.prototype, 'animate')
    Object.assign(SVGElement.prototype, { animate: HTMLElement.prototype.animate })
    try {
      const root = document.createElement('div')
      root.innerHTML =
        '<div data-el-id="k"><svg><defs><linearGradient id="g1"><stop stop-color="#000"></stop>' +
        '<stop stop-color="#fff"></stop></linearGradient></defs>' +
        '<path data-shape-d fill="url(#g1)" stroke="#101010"></path>' +
        '<path fill="#3A3F4C"></path><mask><path fill="#3a3f4c" stroke="#101010"></path></mask></svg></div>' +
        '<div data-el-id="t"><div style="font-size:20px;color:#222222">Hi ' +
        '<span data-run="{}" style="color:#222222">x</span></div></div>' +
        '<div data-el-id="l"><svg><line stroke="#f00"></line><path fill="#ff0000"></path></svg></div>'
      const kf = (c: number[]) => [
        { o: 0, fc: [58, 63, 76, 1], sc: [0, 0, 0, 1], gc: [0, 0, 0, 1, 255, 255, 255, 1] },
        { o: 1, fc: c, sc: c, gc: [...c, ...c] },
      ]
      const colour = (id: string, paint: Step['paint']): Step => ({
        id,
        effect: 'keyframes',
        duration: 200,
        delay: 0,
        kind: 'emphasis',
        hold: true,
        kf: kf([255, 176, 74, 1]),
        ease: 'linear',
        paint,
      })
      const p = make(root, {
        auto: [
          colour('k', { fill: '#3a3f4c', stroke: '#101010', stops: 2 }),
          colour('t', { fill: '#222222', text: true }),
          colour('l', { stroke: '#ff0000', line: true }),
        ],
        clicks: [],
      })
      p.reset()
      void p.playAuto()
      const props = animations
        .map((a) => Object.keys(a.keyframes[0]!).find((k) => k !== 'offset' && k !== 'easing'))
        .filter(Boolean)
      // the shape: its fill-coloured path, its outline and its two stops (not the mask's paths);
      // the text: its box, not the run with a colour of its own; the line and its cap
      expect(props.sort()).toEqual(
        ['fill', 'stroke', 'stopColor', 'stopColor', 'color', 'stroke', 'fill'].sort(),
      )
      const fill = animations.find((a) => 'fill' in a.keyframes[0]!)!
      expect(fill.keyframes.map((k) => k.fill)).toEqual(['rgba(58,63,76,1)', 'rgba(255,176,74,1)'])
      expect(fill.options).toMatchObject({ duration: 200, fill: 'both' })
      const stops = animations.filter((a) => 'stopColor' in a.keyframes[0]!)
      expect(stops.map((a) => a.keyframes[0]!.stopColor)).toEqual([
        'rgba(0,0,0,1)',
        'rgba(255,255,255,1)',
      ])
    } finally {
      if (svgAnimate) Object.defineProperty(SVGElement.prototype, 'animate', svgAnimate)
      else delete (SVGElement.prototype as { animate?: unknown }).animate
    }
  })
}

describe('artboardPlayer', () => run(artboardPlayer))

describe('PLAYER_SOURCE (serialized, no closure)', () => {
  // biome-ignore lint/security/noGlobalEval: proves the player survives toString()
  const revived = new Function(`return ${PLAYER_SOURCE}`)() as typeof artboardPlayer
  run(revived)
})

describe('motion paths', () => {
  it('a motion path plays along its path and stays at its end', () => {
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="m">m</div>'
    const m = root.firstElementChild as HTMLElement
    const player = artboardPlayer(root, {
      auto: [],
      clicks: [[step('m', 'path', { duration: 500, path: 'M0 0 L300 0' })]],
    })
    player.reset()
    // a path does not hide the element before it plays
    expect(m.classList.contains('artboard-anim-hidden')).toBe(false)
    player.next()
    expect(animations).toHaveLength(1)
    expect(animations[0]!.keyframes.at(-1)!.translate).toBe('300px 0px')
    // eased over the whole run, as the browser's own path animation was
    expect(animations[0]!.options.easing).toBe('cubic-bezier(0.42,0,0.58,1)')
    // shown finished (going back to the slide): where the path ends
    player.finish()
    expect(m.style.translate).toBe('300px 0px')
    player.reset()
    expect(m.style.translate).toBe('')
  })
})

describe('By Paragraph builds', () => {
  it('a by-paragraph build plays paragraph by paragraph', () => {
    const root = document.createElement('div')
    root.innerHTML =
      '<div data-el-id="t"><div data-para-index="0">One</div><div data-para-index="1">Two</div></div>'
    const para = (i: number) => root.querySelector(`[data-para-index="${i}"]`) as HTMLElement
    const box = root.querySelector('[data-el-id="t"]') as HTMLElement
    const p = artboardPlayer(root, {
      auto: [],
      clicks: [
        [step('t', 'fade', { paragraph: 0 })],
        [step('t', 'fade', { paragraph: 1, more: true })],
      ],
    })
    p.reset()
    // the paragraphs hide, the box stays
    expect(box.classList.contains('artboard-anim-hidden')).toBe(false)
    expect(para(0).classList.contains('artboard-anim-hidden')).toBe(true)
    expect(para(1).classList.contains('artboard-anim-hidden')).toBe(true)
    p.next()
    expect(para(0).classList.contains('artboard-anim-hidden')).toBe(false)
    expect(animations.at(-1)!.keyframes[0]).toMatchObject({ opacity: '0' })
    expect(para(1).classList.contains('artboard-anim-hidden')).toBe(true)
    p.next()
    expect(para(1).classList.contains('artboard-anim-hidden')).toBe(false)
    p.reset()
    p.finish()
    expect(para(0).classList.contains('artboard-anim-hidden')).toBe(false)
    expect(para(1).classList.contains('artboard-anim-hidden')).toBe(false)
  })
})

describe('the camera and loops', () => {
  it('the camera starts with the page, adds to other motion and never holds up the sequence', async () => {
    vi.useFakeTimers()
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="g">g</div><div data-el-id="t">t</div>'
    const camera: Step = {
      ...step('g', 'fade', { duration: 6000 }),
      effect: 'drift',
      kind: 'camera',
      kf: [
        { o: 0, x: 0, y: 0 },
        { o: 1, x: 19.2, y: 0 },
      ],
      ease: 'linear',
      add: true,
      hold: true,
    }
    const p = artboardPlayer(root, {
      auto: [step('t', 'fade', { duration: 500 })],
      clicks: [],
      camera: [camera],
    })
    p.reset()
    let resolved = false
    void p.playAuto().then(() => (resolved = true))
    const moving = animations.find((a) => a.options.composite === 'add')!
    expect(moving.keyframes.at(-1)).toMatchObject({ translate: '19.2px 0px' })
    vi.advanceTimersByTime(600)
    await Promise.resolve()
    expect(resolved).toBe(true)
    // the camera stays where it ended until the page leaves
    vi.advanceTimersByTime(6000)
    expect(moving.cancel).not.toHaveBeenCalled()
  })

  it("a video element's time hides it by replacing its opacity, which WebKit does not clamp", () => {
    vi.useFakeTimers()
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="t">t</div>'
    // as timeSteps makes them (timeline.ts): hidden before 500 ms, gone at 1200 ms
    const time = (at: number, duration: number, kf: Step['kf'], hold?: true): Step => ({
      id: 't',
      effect: 'time',
      kind: 'emphasis',
      duration,
      delay: at,
      kf,
      add: true,
      win: true,
      ...(hold ? { hold } : {}),
    })
    const p = artboardPlayer(root, {
      auto: [step('t', 'fade', { duration: 400 })],
      clicks: [],
      camera: [
        time(0, 500, [
          { o: 0, opacity: -1 },
          { o: 1, opacity: -1 },
        ]),
        time(
          699,
          1,
          [
            { o: 0, opacity: 0 },
            { o: 1, opacity: -1 },
          ],
          true,
        ),
      ],
    })
    p.reset()
    void p.playAuto()
    const hides = animations.slice(-2)
    // an added -1 is clamped to 0 by WebKit before it is added (the element stayed): a
    // hidden frame replaces the opacity with 0, an added 0 leaves the value underneath
    for (const a of hides) expect(a.options.composite).toBe('replace')
    expect(hides[0]!.keyframes.map((k) => k.opacity)).toEqual(['0', '0'])
    expect(hides[1]!.keyframes.map((k) => k.opacity)).toEqual([undefined, '0'])
  })

  it('a loop starts after the automatic sequence and repeats', () => {
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="h">h</div><div data-el-id="t">t</div>'
    const loop = { ...step('h', 'pulse', { duration: 1200 }), kind: 'loop' as const }
    const p = artboardPlayer(root, {
      auto: [step('t', 'fade', { duration: 500 })],
      clicks: [],
      loops: [loop],
    })
    p.reset()
    void p.playAuto()
    const repeating = animations.find((a) => a.options.iterations === Infinity)!
    expect(repeating.options.delay).toBeCloseTo(500, -1)
  })
})

describe('parts (docs/spec/motion.md, 9.7)', () => {
  const part = (id: string, effect: string, type: string, over: Partial<Step> = {}): Step => {
    const duration = over.duration ?? 500
    return {
      id,
      effect: effect as Step['effect'],
      duration,
      delay: 0,
      ...compileEffect({ effect, duration }, { ...BOX, type, id } as never, CTX, {
        route: 'M0 50L200 50',
      }),
      ...over,
    }
  }

  it("a part's first frame holds until its step plays", () => {
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="t"><span data-motion-part="mark">Key</span></div>'
    const mark = root.querySelector('span')!
    const timeline: Timeline = { auto: [], clicks: [[part('t', 'underline-draw', 'text')]] }
    const p = artboardPlayer(root, timeline)
    p.reset()
    // held at no underline while the click waits
    const held = animations.at(-1)!
    expect(held.keyframes[0]).toMatchObject({ backgroundSize: '0% 100%' })
    expect(held.keyframes.at(-1)).toMatchObject({ backgroundSize: '0% 100%' })
    expect(p.next()).toBe(true)
    const drawn = animations.at(-1)!
    expect(drawn.keyframes.at(-1)).toMatchObject({ backgroundSize: '100% 100%' })
    expect(drawn.options.duration).toBe(500)
    // no longer waiting: once the underline has drawn, the renderer's full one shows
    expect(held.cancel).toHaveBeenCalled()
    // finished: the renderer's own state (the underline in full)
    p.finish()
    expect(held.cancel).toHaveBeenCalled()
    expect(drawn.cancel).toHaveBeenCalled()
    void mark
  })

  it('a stroke draws along its own length; masks and definitions stay', () => {
    const own = (SVGElement.prototype as { animate?: unknown }).animate
    Object.assign(SVGElement.prototype, {
      animate: HTMLElement.prototype.animate,
      getTotalLength: () => 200,
    })
    try {
      const root = document.createElement('div')
      root.innerHTML =
        '<div data-el-id="s"><svg><mask><rect/></mask><path d="M0 0L200 0"/></svg></div>'
      const p = artboardPlayer(root, { auto: [part('s', 'draw-on', 'shape')], clicks: [] })
      p.reset()
      void p.playAuto()
      const strokes = animations.filter((a) => a.keyframes.some((k) => k.strokeDashoffset))
      // the path waits undrawn, then draws (and fills): the mask's rect does neither
      expect(strokes).toHaveLength(2)
      const [held, drawn] = strokes
      expect(held!.keyframes.at(-1)).toMatchObject({ strokeDashoffset: '202' })
      expect(drawn!.keyframes[0]).toMatchObject({
        strokeDasharray: '200 400',
        strokeDashoffset: '202',
      })
      expect(drawn!.keyframes.at(-1)).toMatchObject({ strokeDashoffset: '0' })
      expect(animations.filter((a) => a.keyframes.some((k) => k.fillOpacity))).toHaveLength(2)
    } finally {
      Object.assign(SVGElement.prototype, { animate: own })
      delete (SVGElement.prototype as { getTotalLength?: unknown }).getTotalLength
    }
  })
})

describe('what an entrance animates (docs/spec/motion.md, 9.6)', () => {
  it('a simple entrance animates only the properties it moves', () => {
    // the compositor runs translate, scale and opacity; a filter, a transform or a clip an
    // effect does not use would only cost frames
    const moves: Record<string, string[]> = {
      'fly-up': ['opacity', 'translate'],
      'fly-left': ['opacity', 'translate'],
      fade: ['opacity'],
      rise: ['opacity', 'translate'],
      zoom: ['opacity', 'scale'],
      wipe: ['clipPath'],
    }
    for (const [effect, props] of Object.entries(moves)) {
      animations = []
      const root = document.createElement('div')
      root.innerHTML = '<div data-el-id="a">a</div>'
      const p = artboardPlayer(root, { auto: [step('a', effect, { duration: 1500 })], clicks: [] })
      p.reset()
      void p.playAuto()
      expect(animations, effect).toHaveLength(1)
      for (const k of animations[0]!.keyframes) {
        const { offset, easing, ...css } = k
        expect([offset, easing], effect).not.toContain(undefined)
        expect(Object.keys(css).sort(), effect).toEqual(props)
      }
      p.cancel()
    }
  })
})

// docs/spec/motion/custom-motion-extras.md, 12.3
describe('additive Custom motion', () => {
  it('an additive step is made after the others of its group', () => {
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="t">t</div>'
    const kf = (add: boolean): Step => ({
      id: 't',
      effect: 'keyframes',
      duration: 1000,
      delay: 0,
      ...compileEffect(
        {
          effect: 'keyframes',
          duration: 1000,
          params: { kf: '[{"offset":0,"x":3},{"offset":1,"x":3}]', ...(add ? { add } : {}) },
        },
        { ...BOX, id: 't' },
        CTX,
      ),
    })
    const extra = kf(true)
    expect(extra.add).toBe(true)
    const p = artboardPlayer(root, {
      auto: [extra, kf(false)],
      clicks: [[kf(true), kf(false)]],
    })
    p.reset()
    void p.playAuto()
    expect(animations.map((a) => a.options.composite)).toEqual(['replace', 'add'])
    p.next()
    expect(animations.slice(2).map((a) => a.options.composite)).toEqual(['replace', 'add'])
  })
})
