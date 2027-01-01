// SPDX-License-Identifier: Apache-2.0
// Batch 4 (docs/spec/motion.md, 9.14): shader backgrounds, the turntable and the variable-axis
// text effects.
// @vitest-environment jsdom
import { gzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDocument, createPage, createShape, createText } from '../utils/factory'
import type { CanvasElement, ElementAnimation, Page, ShapeElement } from '../types'
import { EFFECTS } from './effects/index'
import { parseAxes } from './effects/axis'
import { artboardLens } from './lens'
import { artboardPieces, piecesNeeded, type PieceStep } from './pieces'
import { artboardPlayer } from './player'
import { reduceTimeline } from './reduce'
import { samplePage } from './sample'
import { segmentText } from './segment'
import { artboardShader } from './shader'
import {
  fragmentSource,
  presetColors,
  presetGradient,
  PRESETS,
  SHADER_PRELUDE,
  SHADER_PRESETS,
} from './shader-presets'
import { shaderLook, withShaderStills } from './shader-still'
import { buildTimeline, compileEffect, type Step } from './timeline'

const SIZE = { width: 1920, height: 1080 }
const CTX = { ...SIZE, seed: 'b4' }
const anim = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade',
  duration: 1200,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})
const page = (elements: CanvasElement[]): Page => ({ ...createPage(), elements })
const backdrop = (params: Record<string, string | number | boolean> = {}, duration = 20000) =>
  ({
    ...createShape({ x: 0, y: 0, width: 1920, height: 1080 }),
    id: 'sky',
    animation: anim({ effect: 'shader-bg', trigger: 'loop', duration, params }),
  }) as ShapeElement

/**
 * A stand-in WebGL context: records the uniforms each draw sets. `fail` makes the shader
 * not compile.
 */
function fakeGl(opts: { fail?: boolean } = {}) {
  const draws: Record<string, number | number[]>[] = []
  let current: Record<string, number | number[]> = {}
  const gl = {
    VERTEX_SHADER: 1,
    FRAGMENT_SHADER: 2,
    COMPILE_STATUS: 3,
    LINK_STATUS: 4,
    ARRAY_BUFFER: 5,
    STATIC_DRAW: 6,
    FLOAT: 7,
    TRIANGLES: 8,
    sources: [] as string[],
    createShader: () => ({}),
    shaderSource: (_: unknown, src: string) => gl.sources.push(src),
    compileShader: () => undefined,
    getShaderParameter: () => !opts.fail,
    deleteShader: () => undefined,
    createProgram: () => ({}),
    attachShader: () => undefined,
    linkProgram: () => undefined,
    getProgramParameter: () => !opts.fail,
    useProgram: () => undefined,
    getUniformLocation: (_: unknown, name: string) => name,
    getAttribLocation: () => 0,
    createBuffer: () => ({}),
    bindBuffer: () => undefined,
    bufferData: () => undefined,
    enableVertexAttribArray: () => undefined,
    vertexAttribPointer: () => undefined,
    viewport: (_x: number, _y: number, w: number, h: number) => (current.viewport = [w, h]),
    uniform1f: (name: string, v: number) => (current[name] = v),
    uniform2f: (name: string, a: number, b: number) => (current[name] = [a, b]),
    uniform3fv: (name: string, v: number[]) => (current[name] = Array.from(v)),
    drawArrays: () => {
      draws.push(current)
      current = { ...current }
    },
    isContextLost: () => false,
  }
  return { gl, draws }
}

describe('shader-bg', () => {
  it('every shader preset is periodic in the phase and moves only the noise domain by seed', () => {
    expect([...SHADER_PRESETS].sort()).toEqual(
      [
        'aurora',
        'caustics',
        'film-grain',
        'flow-field',
        'grid-floor',
        'liquid-chrome',
        'mesh-gradient',
        'noise-clouds',
        'plasma-soft',
        'starfield',
        'sunset-bands',
      ].sort(),
    )
    for (const id of SHADER_PRESETS) {
      const body = PRESETS[id].body
      // time enters only through the prelude's periodic helpers, with whole cycles
      expect(body, id).not.toMatch(/uPhase|uTime/)
      for (const m of body.matchAll(/\b(orbit|cycle)\(([^()]*)\)/g)) {
        const k = m[2]!.split(',').at(-1)!.trim()
        expect(k, `${id}: ${m[0]}`).toMatch(/^(-?\d+\.|S)$/)
      }
      // randomness only from the seed's offset
      expect(body, id).not.toMatch(/random|gl_FragCoord\.x\s*\*\s*uPhase/)
    }
    expect(SHADER_PRELUDE).toMatch(/vec2 orbit\(float r, float k\)/)
    expect(SHADER_PRELUDE).toMatch(/float cycle\(float k\)/)
  })

  it("every preset's fragment source declares what it uses and fits 2 KB", () => {
    for (const id of SHADER_PRESETS) {
      const src = fragmentSource(id)
      expect(src, id).toMatch(/vec3 shade\(vec2 uv, float asp\)/)
      expect(src, id).toMatch(/void main\(\)/)
      // every uniform it reads is declared
      const used = new Set(src.match(/\bu[A-Z]\w*/g))
      for (const u of used) expect(src, `${id}: ${u}`).toMatch(new RegExp(`uniform \\w+ ${u}\\b`))
      // braces and parentheses balance
      expect(src.split('{').length, id).toBe(src.split('}').length)
      expect(src.split('(').length, id).toBe(src.split(')').length)
      // WebGL 1 (GLSL ES 1.0): no textures, no extensions, no later syntax
      expect(src, id).not.toMatch(/texture|#extension|#version|\bin |\bout /)
      expect(gzipSync(src).length, id).toBeLessThan(2048)
    }
  })

  it('a shader plan takes its colours from the palette and falls back to the preset’s', () => {
    expect(presetColors('aurora', '#102030, nope ,#ABCDEF')).toEqual([
      '#102030',
      PRESETS.aurora.colors[1],
      '#abcdef',
      PRESETS.aurora.colors[3],
    ])
    expect(presetColors('starfield', '')).toEqual(PRESETS.starfield.colors)
    const step = compileEffect(
      { effect: 'shader-bg', duration: 16000, trigger: 'loop', params: { colors: '#ff0000' } },
      backdrop(),
      CTX,
    )
    expect(step.gl!.c.slice(0, 3)).toEqual([1, 0, 0])
    expect(step.gl!.d).toBe(16000)
    expect(step.gl!.f).toBe(fragmentSource('aurora'))
    // the designed gradient uses the same colours
    const g = presetGradient('sunset-bands', ['#000000', '#111111', '#222222', '#333333'])
    expect(g.stops.map((s) => s.color)).toEqual(['#000000', '#111111', '#222222', '#333333'])
  })

  it('an unknown preset plays aurora', () => {
    const step = compileEffect(
      { effect: 'shader-bg', duration: 20000, trigger: 'loop', params: { preset: 'lava' } },
      backdrop(),
      CTX,
    )
    expect(step.gl!.p).toBe('aurora')
  })

  it('the noise offset comes from the element, the same in every renderer', () => {
    const a = compileEffect({ effect: 'shader-bg', duration: 20000 }, backdrop(), CTX)
    const b = compileEffect({ effect: 'shader-bg', duration: 20000 }, backdrop(), {
      ...CTX,
      seed: 'another document',
    })
    expect(a.gl!.sd).toEqual(b.gl!.sd)
    const other = compileEffect(
      { effect: 'shader-bg', duration: 20000 },
      { ...backdrop(), id: 'sea' },
      CTX,
    )
    expect(other.gl!.sd).not.toEqual(a.gl!.sd)
  })

  it('the shader loop reports its phase and starts at the still', () => {
    const p = page([backdrop({ still: 5000 })])
    const t = buildTimeline(p, CTX)
    expect(t.loops![0]!.gl!.st).toBe(5000)
    // loops start after the (empty) automatic sequence; the phase runs once a period
    expect(samplePage(p, 5000, CTX).get('sky')!.ph).toBeCloseTo(0.25)
    expect(samplePage(p, 25000, CTX).get('sky')!.ph).toBeCloseTo(0.25)
    const rt = artboardShader()
    const plan = t.loops![0]!.gl!
    expect(rt.phase(plan, 0)).toBeCloseTo(0.25)
    expect(rt.phase(plan, 20000)).toBeCloseTo(rt.phase(plan, 0))
    // static exports: the still, at rest
    expect(samplePage(p, 9000, { ...CTX, final: true }).get('sky')?.ph ?? 0).toBe(0)
  })

  it('without WebGL the shader mounts nothing and the shape keeps its designed gradient', () => {
    Object.assign(HTMLCanvasElement.prototype, { getContext: () => null })
    const plan = compileEffect({ effect: 'shader-bg', duration: 20000 }, backdrop(), CTX).gl!
    const el = document.createElement('div')
    expect(artboardShader().mount(el, plan, 0, false).a).toEqual([])
    expect(el.childNodes).toHaveLength(0)
    const look = shaderLook(backdrop({ preset: 'mesh-gradient' }))!
    expect(look.still).toBeNull()
    expect(look.fill).toEqual(presetGradient('mesh-gradient', PRESETS['mesh-gradient'].colors))
    const doc = createDocument({ width: 1920, height: 1080, name: 'Sky' })
    doc.pages[0]!.elements.push(backdrop())
    const sky = withShaderStills(doc).pages[0]!.elements[0] as ShapeElement
    expect(sky.fillImage).toBeUndefined()
    expect(sky.fill).toEqual(presetGradient('aurora', PRESETS.aurora.colors))
  })

  it('an export of some pages draws shader stills for those pages only', () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Skies' })
    doc.pages[0]!.elements.push(backdrop())
    doc.pages.push(page([backdrop()]), page([backdrop()]))
    const out = withShaderStills(doc, [1])
    expect(out.pages[0]).toBe(doc.pages[0])
    expect(out.pages[2]).toBe(doc.pages[2])
    expect(out.pages[1]).not.toBe(doc.pages[1])
  })

  describe('with a WebGL context', () => {
    let fake: ReturnType<typeof fakeGl>
    let frames: FrameRequestCallback[] = []
    beforeEach(() => {
      fake = fakeGl()
      frames = []
      vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
      vi.stubGlobal('cancelAnimationFrame', () => undefined)
      Object.assign(HTMLCanvasElement.prototype, {
        getContext: (kind: string) => (kind === 'webgl' ? fake.gl : null),
        toDataURL: () => 'data:image/jpeg;base64,STILL',
      })
      Object.assign(HTMLElement.prototype, {
        // the animation's own time: 0 when it starts (its delay puts it `local` into the step)
        animate() {
          const a = {
            currentTime: 0,
            playState: 'running',
            cancel: vi.fn(() => {
              a.playState = 'idle'
              a.currentTime = null as never
            }),
            pause: vi.fn(),
            play: vi.fn(),
          }
          return a
        },
      })
    })
    afterEach(() => {
      vi.unstubAllGlobals()
      delete (HTMLElement.prototype as { animate?: unknown }).animate
    })

    it('the shader runtime draws on the step’s clock and pauses with it', () => {
      const plan = compileEffect(
        { effect: 'shader-bg', duration: 20000, trigger: 'loop', params: { speed: 2 } },
        backdrop(),
        CTX,
      ).gl!
      const el = document.createElement('div')
      Object.defineProperty(el, 'getBoundingClientRect', {
        value: () => ({ width: 960, height: 540, left: 0, top: 0, right: 960, bottom: 540 }),
      })
      vi.stubGlobal('devicePixelRatio', 3)
      const rt = artboardShader()
      const m = rt.mount(el, plan, 5000, false)
      const canvas = el.querySelector('canvas')!
      expect(canvas.getAttribute('aria-hidden')).toBe('true')
      // the first frame at once, at the step's time; the pixel ratio capped at 2
      expect(fake.draws).toHaveLength(1)
      expect(fake.draws[0]!.uPhase).toBeCloseTo(0.25)
      expect(fake.draws[0]!.uSpeed).toBe(2)
      expect(fake.draws[0]!.viewport).toEqual([1920, 1080])
      expect(m.a).toHaveLength(1)
      // the clock moves: the next frame draws its time; a paused clock draws nothing new
      const clock = m.a[0] as unknown as { currentTime: number }
      clock.currentTime = 5000
      frames.shift()!(1000)
      expect(fake.draws.at(-1)!.uPhase).toBeCloseTo(0.5)
      const before = fake.draws.length
      frames.shift()!(1100)
      expect(fake.draws).toHaveLength(before)
      // cancelled: no more frames; the undo takes the canvas away
      m.a[0]!.cancel()
      frames.shift()?.(1200)
      expect(frames).toHaveLength(0)
      m.u()
      expect(el.querySelector('canvas')).toBeNull()
    })

    it('the shader runtime draws the colours of the scheme the page shows', () => {
      const plan = compileEffect({ effect: 'shader-bg', duration: 20000 }, backdrop(), CTX).gl!
      const other = Array.from({ length: 12 }, (_, i) => i / 12)
      const dark = { matches: false }
      vi.stubGlobal('matchMedia', () => dark)
      const el = document.createElement('div')
      const m = artboardShader().mount(el, { ...plan, o: other, od: true }, 0, false)
      // a light system: the shown colours
      expect(fake.draws.at(-1)!.uC0).toEqual(plan.c.slice(0, 3))
      // the visitor's toggle picks dark: the next frame draws the other set, even on the same time
      document.documentElement.setAttribute('data-theme', 'dark')
      frames.shift()!(1000)
      expect(fake.draws.at(-1)!.uC0).toEqual(other.slice(0, 3))
      // back to light by the toggle over a dark system
      dark.matches = true
      document.documentElement.setAttribute('data-theme', 'light')
      frames.shift()!(2000)
      expect(fake.draws.at(-1)!.uC0).toEqual(plan.c.slice(0, 3))
      // no choice: the system's dark
      document.documentElement.removeAttribute('data-theme')
      frames.shift()!(3000)
      expect(fake.draws.at(-1)!.uC0).toEqual(other.slice(0, 3))
      m.u()
    })

    it('a still frame is drawn once per preset, parameters, seed and size', () => {
      const plan = compileEffect({ effect: 'shader-bg', duration: 20000 }, backdrop(), CTX).gl!
      const rt = artboardShader()
      expect(rt.still(plan, 1920, 1080)).toBe('data:image/jpeg;base64,STILL')
      expect(rt.still(plan, 1920, 1080)).toBe('data:image/jpeg;base64,STILL')
      expect(fake.draws).toHaveLength(1)
      // 2048 px at most on the long side, in steps of 128 px
      expect(fake.draws[0]!.viewport).toEqual([1920, 1152])
      rt.still(plan, 4000, 1000)
      expect(fake.draws[1]!.viewport).toEqual([2048, 512])
    })

    it('static exports get the still frame as a picture fill, else the designed gradient', () => {
      const doc = createDocument({ width: 1920, height: 1080, name: 'Sky' })
      doc.pages[0]!.elements.push(backdrop({ preset: 'caustics' }))
      const copy = withShaderStills(doc)
      const sky = copy.pages[0]!.elements[0] as ShapeElement
      expect(sky.fillImage).toEqual({ src: 'data:image/jpeg;base64,STILL', mode: 'stretch' })
      expect(typeof sky.fill).toBe('object')
      // the document itself is unchanged
      expect((doc.pages[0]!.elements[0] as ShapeElement).fillImage).toBeUndefined()
      expect(shaderLook(sky)!.still).toBe('data:image/jpeg;base64,STILL')
    })

    it('a shader that does not compile mounts nothing', () => {
      fake = fakeGl({ fail: true })
      const plan = compileEffect(
        { effect: 'shader-bg', duration: 20000, params: { preset: 'starfield' } },
        backdrop(),
        CTX,
      ).gl!
      const lose = vi.fn()
      Object.assign(fake.gl, { getExtension: () => ({ loseContext: lose }) })
      const el = document.createElement('div')
      expect(artboardShader().mount(el, plan, 0, false).a).toEqual([])
      expect(el.querySelector('canvas')).toBeNull()
      // its context is let go at once: browsers keep few, and lose the oldest live one
      expect(lose).toHaveBeenCalledTimes(1)
    })
  })

  it('the exported page carries the shader runtime only when a page uses it', () => {
    const steps = (els: CanvasElement[]) => {
      const t = buildTimeline(page(els), CTX)
      return [...t.auto, ...(t.loops ?? []), ...(t.hover ?? [])]
    }
    expect(piecesNeeded(steps([backdrop()]))).toMatchObject({ pieces: true, gl: true, lens: false })
    const title = { ...createText({ text: 'Hi' }), animation: anim({ effect: 'rise' }) }
    expect(piecesNeeded(steps([title]))).toMatchObject({ gl: false, lens: false })
  })

  it("the player mounts a loop's shader and its drifting lens as pieces", () => {
    const text = {
      ...createText({ text: 'Letters' }),
      id: 't',
      animation: anim({ effect: 'axis-lens', trigger: 'loop', duration: 8000 }),
    }
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="sky"></div><div data-el-id="t"></div>'
    const mounted: { id: string | null; s: PieceStep }[] = []
    const player = artboardPlayer(root, buildTimeline(page([backdrop(), text]), CTX), () => ({
      mount: (el, s) => (mounted.push({ id: el.getAttribute('data-el-id'), s }), []),
      wrap: () => [],
      restore: () => undefined,
      restoreAll: () => undefined,
    }))
    player.reset()
    void player.playAuto()
    expect(mounted.find((m) => m.id === 'sky')?.s.gl).toBeDefined()
    expect(mounted.find((m) => m.id === 't')?.s.lens).toBeDefined()
    player.cancel()
  })
})

describe('turntable-3d', () => {
  const card = (params: Record<string, number | boolean> = {}) =>
    ({
      ...createShape({ x: 600, y: 200, width: 600, height: 400 }),
      id: 'card',
      animation: anim({ effect: 'turntable-3d', trigger: 'loop', duration: 6000, params }),
    }) as ShapeElement

  it('turntable swings in perspective, starts and ends each period at rest', () => {
    const p = page([card()])
    const at = (ms: number) => samplePage(p, ms, CTX).get('card')!
    expect(at(0).ry ?? 0).toBeCloseTo(0)
    expect(Math.abs(at(1500).ry!)).toBeCloseTo(18, 0)
    expect(at(4500).ry! * at(1500).ry!).toBeLessThan(0)
    expect(at(6000).ry ?? 0).toBeCloseTo(0)
    expect(at(3000).rx!).toBeCloseTo(0, 0)
    expect(Math.abs(at(1500).rx!)).toBeGreaterThan(1)
    // a perspective four times its larger side
    expect(at(1500).pz).toBe(2400)
    expect(Math.abs(at(1500).bright! - 1)).toBeCloseTo(0.06, 2)
    expect(
      Math.abs(samplePage(page([card({ angle: 30 })]), 1500, CTX).get('card')!.ry!),
    ).toBeCloseTo(30, 0)
  })

  it("the glint is hidden at rest and brightest at the swing's ends", () => {
    const step = buildTimeline(page([card()]), CTX).loops![0]!
    const glint = step.parts!.find((x) => x.part === 'glint')!
    expect(glint.kf[0]!.opacity).toBe(0)
    const peak = Math.max(...glint.kf.map((k) => k.opacity ?? 0))
    expect(peak).toBeGreaterThan(0.8)
    expect(glint.kf.at(-1)!.opacity).toBe(0)
    expect(buildTimeline(page([card({ glint: false })]), CTX).loops![0]!.parts).toBeUndefined()
  })
})

describe('the variable-axis text effects', () => {
  const title = (a: Partial<ElementAnimation>, extra: Partial<CanvasElement> = {}) =>
    ({
      ...createText({ text: 'Letters under tension', fontStretch: 110 }),
      fontVariation: { CASL: 1 },
      id: 't',
      animation: anim(a),
      ...extra,
    }) as CanvasElement

  it('parses axis lists', () => {
    expect(parseAxes('wght 200, wdth 75, CASL 0')).toEqual({ w: 200, s: 75, v: { CASL: 0 } })
    expect(parseAxes('wdth 10, wght 5000, bad 1, slnt -8')).toEqual({
      w: 1000,
      s: 50,
      v: { slnt: -8 },
    })
    expect(parseAxes('')).toEqual({ v: {} })
  })

  it("axis-morph moves the axes from from to the text's own while fading in", () => {
    const p = page([title({ effect: 'axis-morph', params: { from: 'wght 100, CASL 0' } })])
    const step = buildTimeline(p, CTX).auto[0]!
    expect(step.sty).toMatchObject({ p: 'axes', from: { w: 100, v: { CASL: 0 } } })
    expect(step.sty!.k).toEqual([
      [0, 0],
      [1, 1],
    ])
    const at = (ms: number) => samplePage(p, ms, CTX).get('t')!
    expect(at(0)).toMatchObject({ opacity: 0, ax: 0 })
    expect(at(600).ax!).toBeGreaterThan(0.5)
    // done: at rest, the text as designed
    expect(at(1200).opacity ?? 1).toBe(1)
    expect(at(1200).ax ?? 1).toBe(1)
    // the pieces play weight, width and axes from `from` to the text's own
    const root = document.createElement('div')
    root.innerHTML =
      '<div data-el-id="t"><div style="font-weight:700;font-stretch:110%;font-variation-settings:&quot;CASL&quot; 1">Letters</div></div>'
    const played: Keyframe[][] = []
    Object.assign(HTMLElement.prototype, {
      animate: (k: Keyframe[]) => (played.push(k), { cancel() {}, pause() {} }),
    })
    const host = { css: () => ({}) as Keyframe, paused: () => false }
    // the keyframes come from the lens module, which a page with an axis morph carries
    expect(piecesNeeded([step])).toMatchObject({ pieces: true, lens: true })
    artboardPieces(host, null, segmentText, null, artboardLens(segmentText)).mount(
      root.firstElementChild as HTMLElement,
      { ...step } as PieceStep,
      0,
    )
    delete (HTMLElement.prototype as { animate?: unknown }).animate
    expect(played[0]![0]).toMatchObject({ fontWeight: '100', fontVariationSettings: '"CASL" 0' })
    expect(played[0]!.at(-1)).toMatchObject({
      fontWeight: '700',
      fontStretch: '110%',
      fontVariationSettings: '"CASL" 1',
    })
  })

  it("axis-morph as a loop breathes and rests at the text's own", () => {
    const p = page([title({ effect: 'axis-morph', trigger: 'loop', duration: 4000 })])
    const step = buildTimeline(p, CTX).loops![0]!
    expect(step.sty!.k).toEqual([
      [0, 1],
      [0.5, 0],
      [1, 1],
    ])
    expect(samplePage(p, 0, CTX).get('t')!.ax).toBeCloseTo(1)
    expect(samplePage(p, 2000, CTX).get('t')!.ax).toBeCloseTo(0)
    expect(samplePage(p, 2000, CTX).get('t')!.opacity ?? 1).toBe(1)
  })

  it('axis-lens swells the letters near the lens by a Gaussian of their distance', () => {
    const lens = artboardLens(segmentText)
    const plan = compileEffect(
      { effect: 'axis-lens', duration: 160, trigger: 'hover', params: { radius: 0.1 } },
      title({ effect: 'axis-lens', trigger: 'hover' }),
      CTX,
    ).lens!
    expect(plan).toMatchObject({ w: 900, s: 125, r: 0.1 })
    // at the centre the full swell, one radius away e^(-1/2)
    expect(lens.falloff(0, plan.r)).toBe(1)
    expect(lens.falloff(0.1, plan.r)).toBeCloseTo(Math.exp(-0.5))
    expect(lens.falloff(0.5, plan.r)).toBeLessThan(1e-4)
  })

  it('the drifting lens is a pure function of time and seed', () => {
    const lens = artboardLens(segmentText)
    const plan = compileEffect(
      { effect: 'axis-lens', duration: 8000, trigger: 'loop' },
      title({ effect: 'axis-lens', trigger: 'loop' }),
      CTX,
    ).lens!
    expect(plan.loop).toBe(1)
    const a = lens.point(plan, 1234)
    expect(lens.point(plan, 1234)).toEqual(a)
    // periodic, and fading in over its first 600 ms only
    const later = lens.point(plan, 1234 + 8000)
    expect(later.x).toBeCloseTo(a.x)
    expect(later.y).toBeCloseTo(a.y)
    expect(lens.point(plan, 300).k).toBeCloseTo(0.5)
    expect(later.k).toBe(1)
    for (const t of [0, 2000, 4000, 6000]) {
      const q = lens.point(plan, t)
      expect(q.x).toBeGreaterThanOrEqual(0)
      expect(q.x).toBeLessThanOrEqual(1)
    }
    // another element drifts on another path
    const other = compileEffect(
      { effect: 'axis-lens', duration: 8000, trigger: 'loop' },
      { ...title({ effect: 'axis-lens', trigger: 'loop' }), id: 'u' },
      CTX,
    ).lens!
    expect(lens.point(other, 1234)).not.toEqual(a)
  })

  // docs/spec/motion/build-batches.md, axis-wave
  const wave = (params?: Record<string, string>, duration = 3000) =>
    compileEffect(
      { effect: 'axis-wave', duration, trigger: 'loop', ...(params ? { params } : {}) },
      title({ effect: 'axis-wave', trigger: 'loop' }),
      CTX,
    ).lens!

  it('axis-wave passes a crest through the letters in turn and rests between', () => {
    const lens = artboardLens(segmentText)
    const plan = wave()
    expect(plan).toMatchObject({ w: 900, loop: 1, wave: 1, d: 3000 })
    expect(wave({ axes: 'CASL 1' }).v).toEqual({ CASL: 1 })
    const peak = (at: number) =>
      Array.from({ length: 301 }, (_, i) => i * 10).reduce((a, b) =>
        lens.crest(plan, b, at) > lens.crest(plan, a, at) ? b : a,
      )
    expect(peak(0)).toBe(500)
    expect(peak(0.5)).toBe(1500)
    expect(peak(1)).toBe(2500)
    expect(lens.crest(plan, 1500, 0.5)).toBe(1)
    for (const t of [0, 3000, 6000])
      for (const at of [0, 0.3, 1]) expect(lens.crest(plan, t, at)).toBeCloseTo(0)
    expect(lens.crest(plan, 4200, 0.4)).toBeCloseTo(lens.crest(plan, 1200, 0.4))
    // at rest while its delay runs, and as fast as it is set
    expect(lens.crest(plan, -1500, 0.5)).toBeCloseTo(0)
    expect(lens.crest(wave(undefined, 500), 250, 0.5)).toBe(1)
  })

  it('axis-wave swells the letters at its crest only, and takes the spans away', () => {
    const lens = artboardLens(segmentText)
    const el = document.createElement('div')
    el.innerHTML = '<div>Glyph haus</div>'
    const before = el.innerHTML
    const m = lens.mount(el, wave(), 1500, true)
    const spans = [...el.querySelectorAll<HTMLElement>('span[data-lens]')]
    expect(spans).toHaveLength(9)
    expect(spans[4]!.style.fontWeight).toBe('900')
    expect(spans[0]!.style.fontWeight).toBe('')
    expect(spans[8]!.style.fontWeight).toBe('')
    m.u()
    expect(el.innerHTML).toBe(before)
  })

  it('the lens wraps the graphemes for its run and puts the text back', () => {
    const lens = artboardLens(segmentText)
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="t"><div>Glyph haus</div></div>'
    const el = root.firstElementChild as HTMLElement
    const before = el.innerHTML
    const plan = compileEffect(
      { effect: 'axis-lens', duration: 160, trigger: 'hover' },
      title({ effect: 'axis-lens', trigger: 'hover' }),
      CTX,
    ).lens!
    const m = lens.mount(el, plan, 0, false)
    expect(el.querySelectorAll('span[data-lens]')).toHaveLength(9)
    m.u()
    expect(el.innerHTML).toBe(before)
  })
})

describe('batch 4 everywhere', () => {
  it('every batch 4 effect is registered with its kind', () => {
    expect(EFFECTS['shader-bg']!.kind).toBe('loop')
    expect(EFFECTS['turntable-3d']!.kind).toBe('loop')
    expect(EFFECTS['axis-morph']!.kind).toBe('entrance')
    expect(EFFECTS['axis-lens']!.kind).toBe('hover')
    expect(EFFECTS['axis-wave']!.kind).toBe('loop')
    expect(EFFECTS['axis-wave']!.pptx).toBeNull()
    expect(EFFECTS['shader-bg']!.pptx).toBeNull()
    expect(EFFECTS['turntable-3d']!.pptx).toBeNull()
    expect(EFFECTS['axis-lens']!.pptx).toBeNull()
    expect(EFFECTS['axis-morph']!.pptx).toEqual({ effect: 'fade', lossy: true })
  })

  it('reduced: the batch-4 loops and the lens do not play; axis-morph fades', () => {
    const t = buildTimeline(
      page([
        backdrop(),
        {
          ...createText({ text: 'Hi' }),
          id: 'm',
          animation: anim({ effect: 'axis-morph' }),
          animations: [anim({ effect: 'axis-lens', trigger: 'hover' })],
        },
      ]),
      CTX,
    )
    const r = reduceTimeline(t, 'reduced')
    expect(r.loops).toBeUndefined()
    expect(r.hover).toBeUndefined()
    expect(r.auto[0]!.duration).toBe(200)
    expect(r.auto[0]!.sty).toBeUndefined()
    // a stray shader on another trigger is dropped too
    const stray: Step = { ...t.loops![0]!, kind: 'entrance' }
    expect(reduceTimeline({ auto: [stray], clicks: [] }, 'reduced').auto[0]!.gl).toBeUndefined()
  })
})
