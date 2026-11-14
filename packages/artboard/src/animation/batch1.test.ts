// SPDX-License-Identifier: Apache-2.0
// Batch 1, part 1 of the motion engine (docs/spec/motion.md, 9.7): springs and handmade
// entrances, drawing lines and their parts, loops, hover, the camera's push and 2.5D,
// sync and the new transitions.
import { describe, expect, it } from 'vitest'
import { createImage, createLine, createPage, createShape, createText } from '../utils/factory'
import type { CanvasElement, ElementAnimation, Page } from '../types'
import { buildTimeline, compileEffect } from './timeline'
import { samplePage } from './sample'
import { reduceTimeline } from './reduce'
import { isRest, withEnds } from './frame'
import { cameraFocus, cutoutDepths } from './depth'
import { EFFECTS } from './effects/index'
import { TRANSITIONS, PLAYED_TRANSITIONS } from './effects/transitions'
import { ANIMATION_CSS } from './keyframes'
import { marksAsRuns, textMark } from './parts'

const SIZE = { width: 1920, height: 1080 }
const CTX = { ...SIZE, seed: 'tmpl' }
const anim = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade',
  duration: 500,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})
const page = (elements: CanvasElement[], over: Partial<Page> = {}): Page => ({
  ...createPage(),
  elements,
  ...over,
})
const at = (p: Page, t: number, id: string, opts = {}) =>
  samplePage(p, t, { ...CTX, ...opts }).get(id)

describe('springs and handmade entrances', () => {
  const ENTRANCES = [
    'rise',
    'scale-in',
    'drop',
    'squash-pop',
    'stop-motion',
    'stamp',
    'tape',
    'cutout-drop',
  ] as const

  it('springs and handmade entrances end at rest', () => {
    for (const effect of ENTRANCES) {
      const e = EFFECTS[effect]!
      expect(e.kind, effect).toBe('entrance')
      expect(e.reduced, effect).toBe('fade')
      const el = {
        ...createShape({ x: 400, y: 300 }),
        animation: anim({ effect, duration: e.duration }),
      }
      const p = page([el])
      const start = at(p, 0, el.id)!
      expect(start.visible, effect).toBe(true)
      expect(start.opacity ?? 1, effect).toBeLessThan(0.5)
      expect(isRest(at(p, e.duration, el.id)!, 1e-3), effect).toBe(true)
      // reduced: a 200 ms fade
      const reduced = reduceTimeline(buildTimeline(p, CTX), 'reduced').auto[0]!
      expect(reduced.kf).toEqual([
        { o: 0, opacity: 0 },
        { o: 1, opacity: 1 },
      ])
    }
  })

  it('rise fades in while rising', () => {
    const el = { ...createText(), animation: anim({ effect: 'rise', duration: 560 }) }
    const p = page([el])
    expect(at(p, 0, el.id)).toMatchObject({ opacity: 0, y: 24 })
    const mid = at(p, 200, el.id)!
    expect(mid.y).toBeGreaterThan(0)
    expect(mid.y).toBeLessThan(24)
    // a story page (1080 × 1920) rises as far; a 2160 px page twice as far
    expect(samplePage(p, 0, { width: 2160, height: 3840 }).get(el.id)!.y).toBe(48)
  })

  it('drop bounces above its place and slides from the nearest edge with `edge`', () => {
    const el = {
      ...createShape({ x: 400, y: 300 }),
      animation: anim({ effect: 'drop', duration: 1530 }),
    }
    const p = page([el])
    for (let t = 0; t <= 1530; t += 30) expect(at(p, t, el.id)!.y ?? 0).toBeLessThanOrEqual(0)
    expect(at(p, 0, el.id)!.lift).toBeGreaterThan(0)
    const edge = {
      ...createShape({ x: 1800, y: 500, width: 100, height: 100 }),
      animation: anim({ effect: 'drop', duration: 1530, params: { from: 'edge' } }),
    }
    // the right edge is nearest: it starts just off the page there
    expect(at(page([edge]), 0, edge.id)).toMatchObject({ x: 120, y: 0 })
  })

  it('squash-pop stretches as it grows and squashes as it springs back, keeping volume', () => {
    const el = { ...createShape(), animation: anim({ effect: 'squash-pop', duration: 1530 }) }
    const p = page([el])
    const stretches = Array.from({ length: 50 }, (_, i) => at(p, i * 30, el.id)!.squash!)
    expect(Math.max(...stretches)).toBeGreaterThan(1.05)
    expect(Math.min(...stretches)).toBeLessThan(0.98)
    expect(isRest(at(p, 1529, el.id)!, 2e-3)).toBe(true)
  })

  it('stop-motion holds each frame for 1/12 s and jitters by seed', () => {
    const el = { ...createShape(), animation: anim({ effect: 'stop-motion', duration: 700 }) }
    const p = page([el])
    // one held frame: 0–83 ms
    expect(at(p, 10, el.id)).toEqual(at(p, 70, el.id))
    expect(at(p, 90, el.id)).not.toEqual(at(p, 70, el.id))
    expect(Math.abs(at(p, 200, el.id)!.rotate!)).toBeLessThanOrEqual(1.5)
    expect(at(p, 200, el.id, { seed: 'other' })!.rotate).not.toBe(at(p, 200, el.id)!.rotate)
    expect(isRest(at(p, 700, el.id)!, 1e-3)).toBe(true)
    // `of` picks the entrance it plays
    const zoomed = {
      ...el,
      animation: anim({ effect: 'stop-motion', duration: 700, params: { of: 'zoom' } }),
    }
    expect(at(page([zoomed]), 0, el.id)!.scale).toBeCloseTo(0.6, 3)
  })

  it('stamp lands hard at 120 ms from 130 % with a seeded turn', () => {
    const el = { ...createShape(), animation: anim({ effect: 'stamp', duration: 360 }) }
    const p = page([el])
    const first = at(p, 0, el.id)!
    expect(first.scale).toBe(1.3)
    expect(Math.abs(first.rotate!)).toBeGreaterThanOrEqual(4)
    expect(Math.abs(first.rotate!)).toBeLessThanOrEqual(8)
    const landed = at(p, 120, el.id)!
    expect(landed.scale).toBeCloseTo(1, 3)
    expect(landed.rotate).toBeCloseTo(0, 3)
  })
})

describe('drawing lines', () => {
  it('draw-on draws strokes along their length, then fills; other elements wipe', () => {
    const shape = { ...createShape(), id: 's' }
    const c = compileEffect({ effect: 'draw-on', duration: 1000 }, shape, CTX, {
      route: 'M0 0L10 0',
    })
    expect(c.kf).toBeUndefined()
    const [stroke, fill] = c.parts!
    expect(stroke).toMatchObject({ part: 'stroke' })
    expect(stroke!.kf).toEqual([
      { o: 0, draw: 0 },
      { o: 0.8, draw: 1 },
      { o: 1, draw: 1 },
    ])
    expect(fill!.kf.map((f) => [f.o, f.fill])).toEqual([
      [0, 0],
      [0.8, 0],
      [1, 1],
    ])
    // a drawn line kind is a filled outline: it wipes along its own axis
    const drawn = compileEffect(
      { effect: 'draw-on', duration: 1000 },
      { ...createLine(), id: 'l' },
      CTX,
      {
        drawn: true,
      },
    )
    expect(drawn.parts).toBeUndefined()
    expect(drawn.kf![0]!.inset).toEqual([0, 100, 0, 0])
    const text = compileEffect(
      { effect: 'draw-on', duration: 1000 },
      { ...createText(), id: 't' },
      CTX,
    )
    expect(text.kf![0]!.inset).toEqual([0, 100, 0, 0])
    // reduced: the finished line at once
    expect(EFFECTS['draw-on']!.reduced).toBe('final')
  })

  it("a part's first frame holds until its step plays", () => {
    const text = {
      ...createText({ text: 'Key words' }),
      animation: anim({ effect: 'underline-draw', duration: 500, trigger: 'click', order: 1 }),
    }
    const p = page([text])
    expect(at(p, 3000, `${text.id}@mark`)).toMatchObject({ mark: 0 })
    expect(at(p, 1250, `${text.id}@mark`, { clicks: [1000] })!.mark).toBeGreaterThan(0)
    // played: the underline stays as the renderer draws it
    expect(at(p, 3000, `${text.id}@mark`, { clicks: [1000] })?.mark ?? 1).toBe(1)
    // static exports and reduced motion: the final state
    expect(samplePage(p, 0, { ...CTX, final: true }).has(`${text.id}@mark`)).toBe(false)
    expect(reduceTimeline(buildTimeline(p, CTX), 'reduced').clicks[0]![0]!.parts).toBeUndefined()
  })

  it('the highlight, the underline and the tape stay in the final state', () => {
    const marked = (effect: ElementAnimation['effect']) =>
      textMark({ ...createText({ text: 'Hi' }), animation: anim({ effect }) })
    expect(marked('highlighter')).toMatch(/background-size:100% 100%/)
    expect(marked('underline-draw')).toMatch(/background-size:100% 100%/)
    // a hover underline is not there at rest
    expect(marked('hover-underline')).toMatch(/background-size:0% 100%/)
    expect(textMark(createText())).toBeNull()
    // PowerPoint: the runs' own highlight and underline
    const h = marksAsRuns({
      ...createText({ text: 'a\nb' }),
      animation: anim({ effect: 'highlighter' }),
    })
    expect(h.paragraphs!.flatMap((p) => p.runs.map((r) => r.highlight))).toEqual([
      '#fff5c1',
      '#fff5c1',
    ])
    expect(
      marksAsRuns({ ...createText(), animation: anim({ effect: 'underline-draw' }) }).underline,
    ).toBe(true)
  })

  it("route-draw's follower rides the head; synced nodes start when the head reaches them", () => {
    const route = {
      ...createLine({ x: 100, y: 500, width: 1000, height: 20 }),
      animation: anim({ effect: 'route-draw', duration: 1600 }),
    }
    const node = {
      ...createShape({ x: 575, y: 485, width: 50, height: 50 }),
      animation: anim({ effect: 'scale-in', duration: 1010, sync: route.id, order: 1, delay: 0 }),
    }
    const label = { ...createText(), animation: anim({ effect: 'rise', order: 2, delay: 300 }) }
    const p = page([route, node, label])
    const t = buildTimeline(p, CTX)
    // the head reaches the middle half way through its glide: 800 ms
    expect(t.auto.map((s) => [s.id, s.delay])).toEqual([
      [route.id, 0],
      [label.id, 300],
      [node.id, 500],
    ])
    const follower = at(p, 800, `${route.id}@follower`)!
    expect(follower.x).toBeCloseTo(500, 0)
    expect(follower.opacity).toBe(1)
    expect(at(p, 400, `${route.id}@stroke`)!.draw).toBeCloseTo(
      at(p, 400, `${route.id}@follower`)!.x! / 1000,
      2,
    )
    // gone at the end
    expect(at(p, 1599, `${route.id}@follower`)!.opacity).toBeLessThan(0.1)
    // without sync the node would have started with the label's group
    expect(at(p, 700, node.id)!.opacity).toBe(0)
  })

  it('line-boil steps through its seeded frames without easing', () => {
    const line = {
      ...createLine(),
      animation: anim({ effect: 'line-boil', trigger: 'loop', duration: 300 }),
    }
    const p = page([line])
    const t = buildTimeline(p, CTX)
    expect(t.loops![0]!.kind).toBe('loop')
    expect(at(p, 50, line.id)!.boil).toBe(0)
    expect(at(p, 150, line.id)!.boil).toBe(1)
    expect(at(p, 250, line.id)!.boil).toBe(2)
    expect(at(p, 350, line.id)!.boil).toBe(0)
  })
})

describe('loops and hover', () => {
  it('loops repeat; sheen sweeps once', () => {
    const float = {
      ...createShape(),
      animation: anim({ effect: 'float', trigger: 'loop', duration: 5000 }),
    }
    const beat = {
      ...createShape(),
      animation: anim({ effect: 'heartbeat', trigger: 'loop', duration: 1200 }),
    }
    const turn = {
      ...createShape(),
      animation: anim({ effect: 'rotate-loop', trigger: 'loop', duration: 24000 }),
    }
    const p = page([float, beat, turn])
    expect(at(p, 1250, float.id)!.y).toBeCloseTo(at(p, 6250, float.id)!.y!, 6)
    expect(Math.abs(at(p, 1250, float.id)!.y!)).toBeCloseTo(6, 1)
    expect(at(p, 120, beat.id)!.scale).toBeCloseTo(1.12, 3)
    expect(at(p, 1320, beat.id)!.scale).toBeCloseTo(1.12, 3)
    expect(at(p, 6000, turn.id)!.rotate).toBeCloseTo(90, 3)
    // stepped: twelve ticks a turn
    const ticking = { ...turn, animation: anim({ ...turn.animation, params: { steps: true } }) }
    expect(at(page([ticking]), 2500, turn.id)!.rotate).toBe(30)

    const shine = { ...createShape(), animation: anim({ effect: 'sheen', duration: 900 }) }
    const q = page([shine])
    expect(at(q, 0, `${shine.id}@sheen`)!.xp).toBe(-100)
    expect(at(q, 900, `${shine.id}@sheen`)?.xp ?? 100).toBe(100)
    // as a loop of 4 s: one sweep, then rest outside the element
    const looped = {
      ...shine,
      animation: anim({ effect: 'sheen', trigger: 'loop', duration: 4000 }),
    }
    expect(at(page([looped]), 2000, `${shine.id}@sheen`)!.xp).toBe(100)
  })

  it('hover effects are at rest until hovered', () => {
    const card = {
      ...createShape(),
      animation: anim({ effect: 'hover-lift', trigger: 'hover', duration: 160 }),
    }
    const pic = {
      ...createImage(),
      animation: anim({ effect: 'hover-zoom', trigger: 'hover', duration: 160 }),
    }
    const button = {
      ...createShape(),
      animation: anim({ effect: 'hover-fill', trigger: 'hover', duration: 160 }),
    }
    const p = page([card, pic, button])
    for (const id of [card.id, pic.id]) expect(isRest(at(p, 0, id)!)).toBe(true)
    expect(at(p, 0, `${button.id}@hover-fill`)!.inset).toEqual([0, 100, 0, 0])
    const on = { hover: [card.id, pic.id, button.id] }
    expect(at(p, 0, card.id, on)).toMatchObject({ y: -6, lift: 10 })
    // the picture grows inside its own frame, which clips it; its box stays
    expect(isRest(at(p, 0, pic.id, on)!)).toBe(true)
    const z = at(p, 0, `${pic.id}@picture`, on)!
    expect(z.scale).toBe(1.05)
    expect(z.inset).toBeUndefined()
    expect(at(p, 0, `${button.id}@hover-fill`, on)!.inset).toEqual([0, 0, 0, 0])
  })

  it('hover-lift rises at most 6 px (docs/spec/motion.md, 9.31)', () => {
    const card = {
      ...createShape(),
      animation: anim({ effect: 'hover-lift', trigger: 'hover', duration: 160 }),
    }
    const on = { hover: [card.id] }
    // a 1440-wide website's page unit is 4/3: 8 px before, 6 now
    expect(at(page([card]), 0, card.id, { ...on, width: 1440, height: 3000 })!.y).toBe(-6)
    // a smaller distance, and 0: the shadow alone, which does not move
    const lower = (distance: number) => ({
      ...card,
      animation: { ...card.animation, params: { distance } },
    })
    expect(at(page([lower(4)]), 0, card.id, on)!.y).toBe(-4)
    const still = at(page([lower(0)]), 0, card.id, on)!
    expect(still.y).toBe(0)
    expect(still.lift).toBe(10)
  })
})

describe('the camera: push and 2.5D', () => {
  const ground = createImage({ x: 0, y: 0, width: 1920, height: 1080 })
  const cutout = { ...createImage({ x: 800, y: 300, width: 400, height: 600 }), depth: 0.4 }
  const title = createText({ text: 'Title', x: 100, y: 100, width: 600, height: 120 })
  const footer = { ...createText({ text: '1' }), role: 'footer' as const }

  it('push-in scales the page about its focus within 6 %; pull-out ends at rest', () => {
    const p = page([ground, cutout, title, footer], { camera: { move: 'push-in', duration: 6000 } })
    // the focus: the cut-out's centre
    expect(cameraFocus(p, SIZE)).toEqual({ x: 1000, y: 600 })
    const end = (id: string) => at(p, 6000, id)!
    expect(end(title.id).scale).toBeCloseTo(1.05, 6)
    expect(end(ground.id).scale).toBeCloseTo(1.04, 6)
    expect(end(cutout.id).scale).toBeCloseTo(1.054, 6)
    // the title's centre (400, 160) moves away from the focus
    expect(end(title.id).x).toBeCloseTo((400 - 1000) * 0.05, 3)
    expect(end(title.id).y).toBeCloseTo((160 - 600) * 0.05, 3)
    expect(at(p, 6000, footer.id)?.scale).toBeUndefined()
    for (const id of [ground.id, cutout.id, title.id])
      expect(end(id).scale!).toBeLessThanOrEqual(1.06)
    const q = page([ground, title], { camera: { move: 'pull-out', duration: 6000 } })
    expect(at(q, 0, title.id)!.scale).toBeCloseTo(1.06, 6)
    expect(isRest(at(q, 6000, title.id)!, 1e-6)).toBe(true)
  })

  it('depth-parallax moves only pictures, a cut-out apart from its ground', () => {
    const ornament = {
      ...createShape(),
      deco: 'ornament' as const,
      ornamentKind: 'corner' as const,
    }
    const g = { ...ground, depth: -0.6 }
    const c = { ...cutout, depth: 0.5 }
    const p = page([g, c, ornament, title], {
      camera: { move: 'depth-parallax', direction: 'right', duration: 5000 },
    })
    const t = buildTimeline(p, CTX)
    expect(t.camera!.map((s) => s.id)).toEqual([g.id, c.id])
    const apart = at(p, 5000, g.id)!.x! - at(p, 5000, c.id)!.x!
    expect(apart / 1920).toBeCloseTo(0.011, 6)
  })

  it('depth parallax moves text whose depth is written (7.14)', () => {
    const near = { ...title, id: 'near-title', depth: 0.3 }
    const plain = { ...title, id: 'plain-title' }
    const g = { ...ground, depth: -1 }
    const p = page([g, near, plain], {
      camera: { move: 'depth-parallax', direction: 'right', duration: 5000 },
    })
    expect(buildTimeline(p, CTX).camera!.map((s) => s.id)).toEqual([g.id, near.id])
    // 0.3 % of the page width against the camera, the ground 1 % with it
    expect(at(p, 5000, near.id)!.x! / 1920).toBeCloseTo(-0.003, 6)
    expect(at(p, 5000, g.id)!.x! / 1920).toBeCloseTo(0.01, 6)
  })

  it('cut-outs from the picture library get their depths', () => {
    const photo = createImage({ x: 0, y: 0, width: 1920, height: 1080, src: 'asset:photo.webp' })
    const subject = createImage({
      x: 700,
      y: 200,
      width: 500,
      height: 800,
      src: 'asset:photo-cut.webp',
    })
    const sticker = createImage({ x: 0, y: 0, width: 50, height: 50, src: 'asset:sticker.webp' })
    const lone = page([sticker])
    const cut = (el: { src: string }) => el.src !== 'asset:photo.webp'
    expect(cutoutDepths(page([photo, subject]), cut)).toEqual(
      new Map([
        [subject.id, 0.5],
        [photo.id, -0.6],
      ]),
    )
    expect(cutoutDepths(lone, cut)).toEqual(new Map([[sticker.id, 0.4]]))
  })

  it('parallax-push moves each layer by its depth during the push', () => {
    const p = page([ground, cutout, title], {
      transition: { effect: 'parallax-push', duration: 1000 },
    })
    const t = buildTimeline(p, CTX)
    expect(t.camera!.map((s) => [s.id, s.effect, s.add])).toEqual([
      [ground.id, 'parallax-push', true],
      [cutout.id, 'parallax-push', true],
    ])
    // far 0.6× would lag 40 % of the width; a picture pans in its frame, at most a tenth of
    // its width (review2.test.ts); near 1.25 × 0.4 leads by 10 %
    expect(at(p, 0, ground.id)!.x).toBeCloseTo(-0.1 * 1920, 3)
    expect(at(p, 0, cutout.id)!.x).toBeCloseTo(0.1 * 1920, 3)
    expect(at(p, 0, title.id)?.x).toBeUndefined()
    expect(isRest(at(p, 1000, ground.id)!, 1e-6)).toBe(true)
    // reduced motion: no layers
    expect(reduceTimeline(t, 'reduced').camera ?? []).toEqual([])
  })
})

describe('the new transitions', () => {
  const NEW = ['parallax-push', 'brush-wipe', 'plate-slide', 'eraser-wipe', 'grid-push']

  it('the new transitions end at rest', () => {
    for (const id of NEW) {
      const tr = TRANSITIONS[id]!
      const frames = withEnds(tr.keyframes!({} as never))
      expect(isRest(frames[0]!), id).toBe(false)
      expect(isRest(frames.at(-1)!), id).toBe(true)
      expect(ANIMATION_CSS).toContain(`@keyframes artboard-tr-${id}{`)
      expect(tr.pptx, id).toMatchObject({ lossy: true })
    }
    // `random` still picks PowerPoint's own
    expect(PLAYED_TRANSITIONS).not.toContain('brush-wipe')
  })

  it('grid-push raises six columns one after another', () => {
    const frames = TRANSITIONS['grid-push']!.keyframes!({} as never)
    const tops = (o: number) => {
      const poly = frames.find((f) => f.o === o)!.polygon!
      // each column's top: the second point of its four
      return Array.from({ length: 6 }, (_, i) => poly[2 + i * 8 + 3]!)
    }
    const mid = tops(0.25)
    for (let i = 1; i < 6; i++) expect(mid[i]!).toBeGreaterThanOrEqual(mid[i - 1]!)
    expect(mid[0]!).toBeLessThan(mid[5]!)
  })
})
