// SPDX-License-Identifier: Apache-2.0
// The frame fields the video compositor draws (docs/spec/editors.md, Video and animated GIF
// export, Frames): filters, polygon clips, soft masks, pieces, squash, 3-D turns drawn flat,
// the page transitions, and the effects the player must show frame by frame.
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, CanvasElement, ElementAnimation, Page } from '../../types'
import {
  createDocument,
  createImage,
  createPage,
  createShape,
  createText,
} from '../../utils/factory'
import { documentSeed } from '../../animation/random'
import { samplePage } from '../../animation/sample'
import { buildTimeline, pageContext } from '../../animation/timeline'
import { TRANSITIONS } from '../../animation/effects/transitions'
import { transitionFrame, transitionOrigin } from '../../animation/transition-frame'
import { filterString } from './draw'
import { planVideo } from './plan'
import {
  IDENTITY,
  clipOf,
  filtersOf,
  motionMatrix,
  mul,
  parseOrigin,
  rotation,
  sampleAt,
  translate,
  type Mat,
  type TargetGeom,
} from './scene'
import { NATIVE_FIELDS, glyphStep, sampledStep, simplifiedEffects, splitLayers } from './split'
import { captureGroups } from './glyphs'

const noFrames = () => false

const fx = (effect: string, over: Partial<ElementAnimation> = {}): ElementAnimation =>
  ({ effect, duration: 1000, delay: 0, trigger: 'auto', order: 0, ...over }) as ElementAnimation

const geom = (w: number, h: number): TargetGeom => ({
  parent: IDENTITY,
  cx: w / 2,
  cy: h / 2,
  x: 0,
  y: 0,
  w,
  h,
  box: IDENTITY,
})
const apply = (m: Mat, x: number, y: number) => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
]
const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 6))

describe('frame fields', () => {
  it('squash and stretch scale each axis as the player does; 3-D turns are drawn flat', () => {
    const g = geom(100, 100)
    // squash q: width k / q, height k · q, about the centre
    close(apply(motionMatrix({ squash: 2 }, g), 100, 100), [75, 150])
    close(apply(motionMatrix({ sx: 0.5, sy: 3 }, g), 100, 100), [75, 200])
    // a half turn about y in perspective, flat: the width shrinks by cos 60° = 0.5
    close(apply(motionMatrix({ ry: 60 }, g), 100, 0), [75, 0])
    close(apply(motionMatrix({ rx: 60 }, g), 0, 100), [0, 75])
  })

  it("a skew is drawn in the layer's matrix after its move and its own rotation, as CSS composes it", () => {
    // a 100 × 50 element at (200, 100), turned 30° about its centre: CSS draws a point p of
    // its box at origin · translate · rotate · scale · (own rotation · skew) · origin⁻¹ · p
    const own = 30
    const o = translate(250, 125)
    const box = mul(mul(mul(o, rotation(own)), translate(-50, -25)), IDENTITY)
    const g: TargetGeom = { ...geom(100, 50), cx: 250, cy: 125, x: 200, y: 100, box }
    const f = { x: 12, y: -7, rotate: 10, scale: 1.2, skew: [20, -8] as [number, number] }
    const t = (d: number) => Math.tan((d * Math.PI) / 180)
    const css = [
      o,
      translate(f.x, f.y),
      rotation(f.rotate),
      [f.scale, 0, 0, f.scale, 0, 0] as Mat,
      rotation(own),
      [1, t(f.skew[1]), t(f.skew[0]), 1, 0, 0] as Mat,
      translate(-50, -25),
    ].reduce(mul)
    // the layer's picture is the element at rest (its own rotation in it), so the frame
    // draws motionMatrix · box over it
    const drawn = mul(motionMatrix(f, g), box)
    for (const [px, py] of [
      [0, 0],
      [100, 0],
      [0, 50],
      [100, 50],
    ])
      close(apply(drawn, px!, py!), apply(css, px!, py!))
    // the compositor draws it: a skewed step is no longer captured frame by frame
    expect(NATIVE_FIELDS.has('skew')).toBe(true)
  })

  it('filters follow the player: brightness, gray, sepia, blur, colour, lift, plates, glow', () => {
    expect(
      filtersOf({
        bright: 1.2,
        gray: 0.5,
        sepia: 0.3,
        blur: 4,
        saturate: 2,
        contrast: 1.1,
        hue: 30,
      }),
    ).toEqual([
      ['brightness', 1.2],
      ['grayscale', 0.5],
      ['sepia', 0.3],
      ['blur', 4],
      ['saturate', 2],
      ['contrast', 1.1],
      ['hue-rotate', 30],
    ])
    expect(filtersOf({ lift: 10 })).toEqual([['drop-shadow', 0, 6, 10, 'rgba(0,0,0,0.2)']])
    expect(filtersOf({ plates: [6, -8] })).toEqual([
      ['drop-shadow', 6, -8, 0, 'rgba(255,72,176,0.55)'],
      ['drop-shadow', -6, 8, 0, 'rgba(0,120,191,0.55)'],
    ])
    expect(filtersOf({ glow: 12 }, 'rgb(255, 0, 0)')).toEqual([
      ['drop-shadow', 0, 0, 12, 'rgb(255, 0, 0)'],
    ])
    expect(filtersOf({ blur: 0, bright: 1, saturate: 1 })).toEqual([])
    // lengths follow the frame's scale (canvas filters ignore the transform)
    expect(
      filterString(
        [
          ['blur', 4],
          ['drop-shadow', 1, 2, 3, '#000'],
          ['hue-rotate', 30],
        ],
        0.5,
      ),
    ).toBe('blur(2px) drop-shadow(0.5px 1px 1.5px #000) hue-rotate(30deg)')
  })

  it('a polygon clip is in % of the box', () => {
    expect(clipOf({ polygon: [0, 0, 100, 0, 50, 100] }, 200, 100)).toEqual({
      poly: [0, 0, 200, 0, 100, 100],
    })
  })

  it('reads CSS transform origins', () => {
    expect(parseOrigin('50% 100%', 200, 100)).toEqual([100, 100])
    expect(parseOrigin('bottom left', 200, 100)).toEqual([0, 100])
    expect(parseOrigin('0 0', 200, 100)).toEqual([0, 0])
    expect(parseOrigin('right', 200, 100)).toEqual([200, 50])
  })
})

/** a deck of one page holding `elements`, planned and split as the export does */
function planned(elements: CanvasElement[], extra: Partial<Page> = {}) {
  const page: Page = { ...createPage(), elements, ...extra }
  const doc: ArtboardDocument = {
    ...createDocument({ width: 1920, height: 1080 }),
    kind: 'deck',
    pages: [page],
  }
  const plan = planVideo(doc, { pages: [0], perPage: 5000 })
  const p = plan.pages[0]!
  const { meta } = splitLayers(page, 1920, 1080, p.timeline, p.clicks)
  const at = (local: number) => sampleAt(plan, 0, { meta }, local)
  const sampled = (local: number) =>
    samplePage(page, local, { width: 1920, height: 1080, seed: documentSeed(doc) })
  return { doc, page, plan, meta, at, sampled }
}

describe('a frame draws filters, polygon clips, soft masks, pieces and squash as the sampler says', () => {
  const el = (id: string, effect: string, x: number) =>
    createShape({ id, x, y: 100, width: 200, height: 200, animation: fx(effect) })
  const { meta, at, sampled } = planned([
    el('focus', 'focus-in', 0),
    el('annotate', 'annotate', 250),
    el('spot', 'spotlight', 500),
    el('pop', 'squash-pop', 750),
    el('chat', 'chat-pop', 1000),
    el('ink', 'ink-roll', 1250),
    el('plates', 'plate-register', 1500),
    createText({
      id: 'neon',
      text: 'Neon',
      x: 100,
      y: 600,
      width: 400,
      height: 100,
      animation: fx('neon-on'),
    }),
    createText({
      id: 'slam',
      text: 'Slam',
      x: 600,
      y: 600,
      width: 400,
      height: 100,
      animation: fx('caption-slam'),
    }),
  ])
  const op = (id: string, t: number) => {
    const i = meta.layers.findIndex((l) => l.chain.at(-1) === id)
    return at(t).ops.find((o) => o.layer === i)!
  }

  it('the filters are the sampler’s numbers', () => {
    const t = 300
    const s = sampled(t).get('focus')!
    expect(op('focus', t).filters).toEqual(filtersOf(s, meta.targets.focus!.color))
    expect(op('focus', t).filters!.some((f) => f[0] === 'blur')).toBe(true)
    expect(op('plates', t).filters!.filter((f) => f[0] === 'drop-shadow')).toHaveLength(2)
  })

  it('a polygon clip, a spotlight and a material mask', () => {
    const t = 400
    const poly = op('annotate', t).clips[0]!.shape as { poly: number[] }
    expect(poly).toEqual(clipOf(sampled(t).get('annotate')!, 200, 200))
    expect(op('spot', t).masks![0]!.spot).toEqual(sampled(t).get('spot')!.spot)
    const ink = op('ink', t).masks![0]!.mask!
    expect(ink.plan).toBe(meta.targets.ink!.mask)
    expect(ink.frame).toBe(Math.round(sampled(t).get('ink')!.mk! * (ink.plan.n - 1)))
  })

  it('squash, pieces and a shaking page', () => {
    const t = 200
    const s = sampled(t).get('pop')!
    expect(s.squash).toBeDefined()
    expect(op('pop', t).matrix).toEqual(motionMatrix(s, meta.targets.pop!))
    // the chat bubble's typing dots, each in its box beside the bubble
    const dots = sampled(t).get('chat')!.pieces ?? []
    expect(op('chat', t).pieces?.length ?? 0).toBe(
      dots.filter((d) => (d.frame.opacity ?? 0) > 0).length,
    )
    // a caption slam shakes the page while it lands
    const shaking = [100, 200, 300, 400, 500].some((t) => at(t).shake)
    expect(shaking).toBe(true)
  })

  it('a glow in the element’s colour', () => {
    const t = 500
    const glow = op('neon', t).filters?.find((f) => f[0] === 'drop-shadow')
    if (sampled(t).get('neon')!.glow) expect(glow?.[4]).toBe(meta.targets.neon!.color ?? '#ffffff')
  })
})

describe('the effects the player must show', () => {
  it('an effect one picture cannot carry is captured as the player shows it, while it plays', () => {
    const { meta, at } = planned([
      // turned text: its segments are not cut from pictures of it
      createText({
        id: 'title',
        text: 'A title that rises',
        rotation: 5,
        animation: fx('text-rise', { delay: 500 }),
      }),
      createShape({ id: 'still', x: 600 }),
      // a bevelled shape: its stroke is not one the compositor strokes (stroke-draw.test.ts)
      createShape({
        id: 'drawn',
        x: 900,
        bevel: { width: 4, height: 4, preset: 'circle' },
        animation: fx('draw-on', { delay: 200 }),
      }),
    ])
    const title = meta.layers.findIndex((l) => l.chain.at(-1) === 'title')
    expect(meta.layers[title]!.sampled).toEqual([
      { from: 0, to: 500, at: 500 },
      { from: 500, to: 1500 },
    ])
    expect(at(800).ops.find((o) => o.layer === title)!.sample).toBe(800)
    // before its first entrance nothing (the player hides it, motion.md 9.36); after it,
    // the layer's own picture
    expect(at(100).ops.find((o) => o.layer === title)).toBeUndefined()
    expect(at(1600).ops.find((o) => o.layer === title)!.sample).toBeUndefined()
    const drawn = meta.layers.findIndex((l) => l.chain.at(-1) === 'drawn')
    expect(meta.layers[drawn]!.sampled).toEqual([
      // delays add up within the automatic sequence: 500 + 200
      { from: 0, to: 700, at: 700 },
      { from: 700, to: 1700 },
    ])
  })

  it('which steps the compositor draws itself', () => {
    const steps = (effect: string, make: () => CanvasElement = () => createShape()) => {
      const el = make()
      el.animation = fx(effect)
      return buildTimeline({ ...createPage(), elements: [el] }).auto[0]!
    }
    for (const id of [
      'fade',
      'rise',
      'focus-in',
      'squash-pop',
      'iris',
      'ink-roll',
      'spotlight',
      'card-flip',
      'tape',
    ])
      expect(sampledStep(steps(id)), id).toBe(false)
    for (const id of ['text-rise', 'text-pop', 'track-in', 'light-sweep', 'draw-on'])
      expect(sampledStep(steps(id)), id).toBe(true)
    // unturned text: its segments and tracking are laid out from its glyphs
    const text = () => createText({ id: 'el', text: 'Some words' })
    const lettered = (id: string) => id === 'el'
    for (const id of ['text-rise', 'text-pop', 'track-in']) {
      expect(sampledStep(steps(id, text), noFrames, lettered), id).toBe(false)
      expect(glyphStep(steps(id, text)), id).toBe(true)
    }
    // where scaled text is not drawn from pictures (Gecko), a pop's segments stay captured
    expect(sampledStep(steps('text-pop', text), noFrames, lettered, false)).toBe(true)
    expect(sampledStep(steps('text-rise', text), noFrames, lettered, false)).toBe(false)
    // a light sweep is an overlay, a typewriter's caret a piece of its own
    const typed = createText({ id: 'el', text: 'Some words' })
    typed.animation = fx('typewriter', { params: { caret: true } } as Partial<ElementAnimation>)
    const caret = buildTimeline({ ...createPage(), elements: [typed] }).auto[0]!
    expect(caret.seg?.caret).toBe(true)
    for (const step of [steps('light-sweep', text), caret])
      expect(sampledStep(step, noFrames, lettered), step.effect).toBe(true)
  })

  it('a text effect is drawn from its glyphs while it plays, not captured frame by frame', () => {
    const { meta, at, sampled } = planned([
      createText({
        id: 'rise',
        text: 'Lines rise',
        animation: fx('text-rise', { delay: 300 }),
      }),
      createText({ id: 'track', text: 'Tracking', y: 300, animation: fx('track-in') }),
    ])
    const rise = meta.layers.findIndex((l) => l.chain.at(-1) === 'rise')
    const track = meta.layers.findIndex((l) => l.chain.at(-1) === 'track')
    expect(meta.layers[rise]!.sampled).toBeUndefined()
    expect(meta.layers[track]!.sampled).toBeUndefined()
    expect(meta.layers[rise]!.glyphs).toEqual([{ from: 300, to: 1300, step: expect.any(Number) }])
    expect(meta.layers[track]!.glyphs).toEqual([{ from: 300, to: 1300, step: expect.any(Number) }])
    // while they play the layers' pictures are their glyphs at that moment; the moves and
    // the opacity are the compositor's (tracking in fades in)
    const op = (layer: number, t: number) => at(t).ops.find((o) => o.layer === layer)
    expect(op(rise, 800)!.glyphs).toBe(800)
    expect(op(rise, 800)!.sample).toBeUndefined()
    expect(op(track, 500)!.glyphs).toBe(500)
    expect(op(track, 500)!.alpha).toBeCloseTo(sampled(500).get('track')!.opacity ?? 1, 6)
    // before an entrance nothing shows; after it, the layer's own picture
    expect(op(rise, 100)).toBeUndefined()
    expect(op(rise, 1400)!.glyphs).toBeUndefined()
  })

  it("a text's glyphs give way to the player's picture while a captured effect overlaps them", () => {
    // text rise with a sheen over it (an overlay: captured as the player shows it)
    const { meta, at } = planned([
      createText({
        id: 'title',
        text: 'Dashi, slowly',
        animations: [fx('text-rise'), fx('sheen', { delay: 100, duration: 850 })],
      }),
    ])
    const layer = meta.layers.findIndex((l) => l.chain.at(-1) === 'title')
    const { sampled = [], glyphs = [] } = meta.layers[layer]!
    expect(sampled.length).toBeGreaterThan(0)
    // no moment is both: the layer is the player's picture throughout
    for (const g of glyphs)
      for (const w of sampled)
        expect(g.from < w.to && w.from < g.to, JSON.stringify([g, w])).toBe(false)
    for (const t of [50, 400, 900]) {
      const op = at(t).ops.find((o) => o.layer === layer)!
      expect(op.sample, String(t)).toBe(t)
      expect(op.glyphs, String(t)).toBeUndefined()
    }
  })

  it('pieces of text are captured in groups whose pieces never meet', () => {
    const r = (x: number, y = 0, w = 10, h = 10) => ({ x, y, w, h })
    // neighbours overlap, every other one does not: two groups
    expect(captureGroups([r(0), r(8), r(16), r(24)])).toEqual([0, 1, 0, 1])
    // apart: one group
    expect(captureGroups([r(0), r(20), r(40)])).toEqual([0, 0, 0])
    // a wide one meets the two after it
    expect(captureGroups([r(0, 0, 30), r(8), r(16), r(40)])).toEqual([0, 1, 2, 0])
  })

  it('a picture moving inside a plain frame is drawn from one picture, clipped to its frame', () => {
    const picture = (over: Parameters<typeof createImage>[0] = {}) =>
      createImage({
        id: 'pic',
        x: 100,
        y: 200,
        width: 800,
        height: 450,
        radius: 0,
        borderWidth: 4,
        borderColor: '#000000',
        src: 'data:image/png;base64,AA==',
        animation: fx('ken-burns', { trigger: 'loop', duration: 4000 }),
        ...over,
      })
    const { meta, at, sampled, plan } = planned([picture()])
    const step = plan.pages[0]!.timeline.loops!.find((s) => s.effect === 'ken-burns')!
    // a Ken Burns step moves only its picture part: no frame-by-frame capture in a plain frame
    expect(sampledStep(step)).toBe(true)
    expect(sampledStep(step, (id) => id === 'pic')).toBe(false)
    const i = meta.layers.findIndex((l) => l.chain.at(-1) === 'pic@picture')
    expect(i).toBeGreaterThan(0)
    expect(meta.layers[i]!.sampled).toBeUndefined()
    // the part is the frame's inside: the element's box less its border, clipped there
    const g = meta.targets['pic@picture']!
    expect([g.x, g.y, g.w, g.h]).toEqual([4, 4, 792, 442])
    const op = at(1000).ops.find((o) => o.layer === i)!
    expect(op.sample).toBeUndefined()
    expect(op.clips).toEqual([
      { matrix: [1, 0, 0, 1, 104, 204], shape: { rect: [0, 0, 792, 442] } },
    ])
    // the picture moves as the sampler says, about the frame's centre; the clip stays put
    const st = sampled(1000).get('pic@picture')!
    expect(st.scale).toBeGreaterThan(1)
    close(op.matrix, motionMatrix(st, g))
    close(apply(op.matrix, 104 + 396, 204 + 221), apply(motionMatrix(st, g), 500, 425))
    // a rounded, circular or masked frame or a shadow: captured frame by frame as before
    for (const over of [
      { radius: 12 },
      { radius: 'circle' as const },
      { mask: 'heart' },
      {
        shadow: { x: 0, y: 4, blur: 8, color: '#00000055' },
      },
    ]) {
      const other = planned([picture(over as never)])
      const layer = other.meta.layers.find((l) => l.chain.includes('pic'))!
      expect(
        other.meta.layers.some((l) => l.chain.at(-1) === 'pic@picture'),
        JSON.stringify(over),
      ).toBe(false)
      expect(layer.sampled?.length, JSON.stringify(over)).toBeGreaterThan(0)
    }
  })

  it('a ghost is clipped and filtered in video (9.17)', () => {
    const { meta, at, sampled } = planned([
      createShape({
        id: 'fold',
        x: 100,
        y: 100,
        width: 400,
        height: 300,
        animation: fx('cut-unfold'),
      }),
    ])
    const t = 250
    const ghost = sampled(t).get('fold')!.pieces![0]!
    const i = meta.layers.findIndex((l) => l.chain.at(-1) === 'fold')
    const piece = at(t).ops.find((o) => o.layer === i)!.pieces![0]!
    expect(piece.ghost).toBeDefined()
    expect(piece.clip).toEqual(clipOf(ghost.frame, 400, 300))
    expect(piece.filters!.some((f) => f[0] === 'brightness')).toBe(true)
  })

  it('a boil is drawn from one picture per filter frame', () => {
    const { meta, at } = planned([
      createShape({ id: 'boil', animation: fx('line-boil', { trigger: 'loop' }) }),
    ])
    const layer = meta.layers.find((l) => l.chain.at(-1) === 'boil')!
    expect(layer.boil!.length).toBeGreaterThan(1)
    const shown = new Set(
      [0, 100, 200, 300, 400, 500].map((t) => at(t).ops.find((o) => o.boil !== undefined)?.boil),
    )
    expect([...shown].every((b) => b !== undefined && layer.boil!.includes(b))).toBe(true)
  })
})

describe('transitions', () => {
  it('every transition is drawn from its keyframes', () => {
    for (const [id, tr] of Object.entries(TRANSITIONS)) {
      const mid = transitionFrame(id, tr.duration, tr.duration / 2)
      for (const k of Object.keys(mid)) expect(NATIVE_FIELDS.has(k), `${id}: ${k}`).toBe(true)
      // it moves: its first frame is not its last
      expect(transitionFrame(id, tr.duration, 0), id).not.toEqual(
        transitionFrame(id, tr.duration, tr.duration),
      )
    }
    expect(transitionOrigin('cube')).toBe('0% 50%')
    expect(transitionOrigin('fade')).toBeUndefined()
  })

  it('3-D turns are drawn flat and named', () => {
    const doc: ArtboardDocument = {
      ...createDocument({ width: 1920, height: 1080 }),
      kind: 'deck',
      pages: [
        { ...createPage(), elements: [createShape({ animation: fx('card-flip') })] },
        { ...createPage(), elements: [], transition: { effect: 'cube', duration: 1000 } },
        { ...createPage(), elements: [], transition: { effect: 'push', duration: 600 } },
      ],
    }
    const plan = planVideo(doc, { pages: [0, 1, 2], perPage: 2000 })
    expect(simplifiedEffects(plan).sort()).toEqual(['card-flip', 'cube'])
    expect(pageContext(doc, doc.pages[0]).width).toBe(1920)
  })
})
