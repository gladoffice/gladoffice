// SPDX-License-Identifier: MIT
// The validator knows the motion fields (docs/spec/motion.md, 1.9): triggers, parameters,
// easings, depth, the page camera, the document's motion record and the per-page limits.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { cutoutDepths } from '@gladoffice/artboard/model'
import { loadCatalog, validateDocument } from '../scripts/validate-core.mjs'
import { hoverMotionProblems } from '../scripts/validate-rules.mjs'
import { libraryCutout } from '../scripts/picture-records.mjs'

const cat = loadCatalog()

const shape = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: 'shape',
  shapeId: 'rect',
  stroke: '#000000',
  strokeWidth: 0,
  x: 100,
  y: 100,
  width: 400,
  height: 200,
  rotation: 0,
  opacity: 1,
  fill: '#336699',
  ...extra,
})
const fx = (extra: Record<string, unknown> = {}) => ({
  effect: 'fade',
  duration: 500,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...extra,
})
const doc = (
  elements: unknown[],
  page: Record<string, unknown> = {},
  top: Record<string, unknown> = {},
) => ({
  schema: 6,
  name: 'Motion',
  width: 1440,
  height: 900,
  pages: [{ id: 'p1', background: '#ffffff', elements, ...page }],
  ...top,
})
const errorsOf = (d: unknown) => validateDocument(d, cat).errors

describe('validator: motion fields', () => {
  it('a template with motion fields passes the validator and the new fields are typed', () => {
    expect(
      errorsOf(
        doc(
          [
            shape('a', {
              depth: -0.5,
              animation: fx({
                effect: 'scroll-parallax',
                trigger: 'scroll',
                params: { strength: 0.3 },
              }),
            }),
            shape('b', {
              depth: null,
              animation: fx({ effect: 'pulse', trigger: 'loop', easing: 'spring-gentle' }),
            }),
            shape('c', { animation: fx({ effect: 'zoom', trigger: 'hover', easing: 'on-twos' }) }),
          ],
          { camera: { move: 'drift', amount: 0.01, direction: 'up' } },
          { motion: { seed: 's', family: 'photo', palette: ['rise'], version: 1 } },
        ),
      ),
    ).toEqual([])
  })

  it("a step's easing may be a cubic-bezier, as a keyframe's", () => {
    const errors = errorsOf(
      doc([
        shape('a', { animation: fx({ easing: 'cubic-bezier(0.3, 0, 0.6, 1)' }) }),
        shape('b', { animation: fx({ easing: 'cubic-bezier(1.5, 0, 0.6, 1)' }) }),
      ]),
    )
    expect(errors.filter((e) => e.includes('invalid animation'))).toEqual([
      expect.stringMatching(/^.*\bb\b.*invalid animation/),
    ])
  })

  it('reports malformed motion fields', () => {
    const errors = errorsOf(
      doc(
        [
          shape('a', { depth: 3 }),
          shape('b', { animation: fx({ easing: 'wobbly' }) }),
          shape('c', { animation: fx({ trigger: 'whenever' }) }),
          shape('d', { animation: fx({ params: { from: { nested: true } } }) }),
          // scroll parallax only follows the scroll, and only it does
          shape('e', { animation: fx({ effect: 'scroll-parallax' }) }),
          shape('f', { animation: fx({ trigger: 'scroll' }) }),
        ],
        { camera: { move: 'orbit' } },
        { motion: { palette: 'rise' } },
      ),
    )
    expect(errors.some((e) => e.includes('depth must be'))).toBe(true)
    expect(errors.filter((e) => e.includes('invalid animation'))).toHaveLength(5)
    expect(errors.some((e) => e.includes('invalid camera'))).toBe(true)
    expect(errors.some((e) => e.startsWith('motion needs'))).toBe(true)
  })

  it('the validator reports a wrong motion policy (docs/spec/motion.md, 9.27)', () => {
    for (const policy of ['never', 'hover-only', 'system', 'always'])
      expect(errorsOf(doc([shape('a')], {}, { motion: { policy } }))).toEqual([])
    const errors = errorsOf(doc([shape('a')], {}, { motion: { policy: 'sometimes' } }))
    expect(errors.some((e) => e.startsWith('motion needs'))).toBe(true)
  })

  it('at most three loops a page and three parallax layers a section', () => {
    const loop = (id: string) => shape(id, { animation: fx({ effect: 'pulse', trigger: 'loop' }) })
    expect(errorsOf(doc(['a', 'b', 'c', 'd'].map(loop)))).toEqual([
      'page 0: 4 looping elements, at most 3',
    ])
    const layer = (id: string, depth: number) =>
      shape(id, { depth, animation: fx({ effect: 'scroll-parallax', trigger: 'scroll' }) })
    expect(
      errorsOf(doc([layer('a', -1), layer('b', -0.5), layer('c', 0.5), layer('d', 0.4)])),
    ).toEqual(['page 0: 4 parallax layers in section "", at most 3'])
  })

  it('a scroll parallax under 12 px per 100 px of scroll is rejected, and its strength is a fraction', () => {
    const layer = (depth: number, params?: Record<string, unknown>) =>
      shape('a', {
        depth,
        animation: fx({
          effect: 'scroll-parallax',
          trigger: 'scroll',
          ...(params ? { params } : {}),
        }),
      })
    // a cut-out (+0.4) at the default strength 0.3 moves 0.12 of the scroll: kept
    expect(errorsOf(doc([layer(0.4)]))).toEqual([])
    expect(errorsOf(doc([layer(0.4, { strength: 0.15 })]))).toEqual([
      'page 0: a: scroll-parallax moves 6 px per 100 px of scroll, under 12 (motion.md 6.3): remove it',
    ])
    expect(errorsOf(doc([layer(0.4, { strength: 18 })]))).toEqual([
      'page 0: a: scroll-parallax strength 18 is not a fraction in 0–1',
    ])
    // on the page plane nothing moves
    expect(errorsOf(doc([layer(0)]))[0]).toMatch(/moves 0 px per 100 px/)
  })

  it('the batch 1 effects and `split` are known (docs/spec/motion.md, 9.9)', () => {
    const ids = ['iris', 'text-rise', 'odometer', 'ink-roll', 'plate-register', 'block-slam']
    expect(
      errorsOf(
        doc([
          ...ids.map((effect, i) => shape(`e${i}`, { animation: fx({ effect, order: i }) })),
          shape('s', { animation: fx({ effect: 'text-blur', split: 'grapheme' }) }),
        ]),
      ),
    ).toEqual([])
    const errors = errorsOf(
      doc([shape('x', { animation: fx({ effect: 'text-rise', split: 'syllable' }) })]),
    )
    expect(errors.filter((e) => e.includes('invalid animation'))).toHaveLength(1)
  })
})

describe('validator: text parameters and word swap (docs/spec/motion.md, 9.35)', () => {
  const text = (id: string, animation: Record<string, unknown>) => ({
    id,
    type: 'text',
    text: 'Stories',
    x: 100,
    y: 100,
    width: 600,
    height: 120,
    rotation: 0,
    opacity: 1,
    fontSize: 64,
    fontFamily: 'Inter',
    color: '#111111',
    animation,
  })
  const motionErrors = (els: unknown[]) =>
    errorsOf(doc(els)).filter((e) => /params|word-swap|invalid animation/.test(e))

  it('the text parameters pass within their ranges and fail outside', () => {
    expect(
      motionErrors([
        text('a', fx({ effect: 'text-rise', params: { stagger: 500, distance: 300, blur: 40 } })),
        text(
          'b',
          fx({ effect: 'text-blur', params: { stagger: 0, distance: 0, blur: 0 }, order: 1 }),
        ),
        text('c', fx({ effect: 'text-pop', params: { stagger: 120 }, order: 2 })),
      ]),
    ).toEqual([])
    expect(
      motionErrors([
        text('a', fx({ effect: 'text-rise', params: { stagger: 501 } })),
        text('b', fx({ effect: 'text-blur', params: { distance: -1 }, order: 1 })),
        text('c', fx({ effect: 'text-pop', params: { blur: 41 }, order: 2 })),
      ]),
    ).toHaveLength(3)
  })

  it('word swap is known and its words are checked', () => {
    const swap = (params: Record<string, unknown>) =>
      fx({ effect: 'word-swap', duration: 2400, params })
    expect(
      motionErrors([
        text('a', swap({ words: 'Ideas|Brands', swap: 300, split: 'grapheme', stagger: 24 })),
      ]),
    ).toEqual([])
    const many = Array.from({ length: 13 }, (_, i) => `w${i}`).join('|')
    for (const params of [
      { words: many },
      { words: 'x'.repeat(201) },
      { words: 'Ideas', swap: 50 },
      { words: 'Ideas', split: 'word' },
    ])
      expect(motionErrors([text('a', swap(params))]), JSON.stringify(params)).toHaveLength(1)
    expect(motionErrors([shape('s', { animation: swap({ words: 'Ideas' }) })])).toEqual([
      expect.stringContaining('word-swap is for text boxes'),
    ])
  })
})

describe('validator: batch 1 motion (docs/spec/motion.md, 9.7)', () => {
  it('the batch 1 effects, camera moves and transitions pass', () => {
    const effects = [
      'rise',
      'scale-in',
      'drop',
      'squash-pop',
      'stop-motion',
      'stamp',
      'tape',
      'cutout-drop',
      'draw-on',
      'underline-draw',
      'highlighter',
      'route-draw',
      'sheen',
    ]
    const els = effects.map((effect, i) => shape(`s${i}`, { animation: fx({ effect, order: i }) }))
    els.push(
      shape('loop', { animation: fx({ effect: 'float', trigger: 'loop' }) }),
      shape('hover', { animation: fx({ effect: 'hover-lift', trigger: 'hover' }) }),
      shape('node', { animation: fx({ effect: 'scale-in', sync: 's11', order: 20 }) }),
    )
    for (const move of ['push-in', 'pull-out', 'depth-parallax'])
      expect(errorsOf(doc(els, { camera: { move } })), move).toEqual([])
    for (const effect of ['parallax-push', 'brush-wipe', 'plate-slide', 'eraser-wipe', 'grid-push'])
      expect(errorsOf(doc(els, { transition: { effect, duration: 900 } })), effect).toEqual([])
  })

  describe('hovers that move (docs/spec/motion.md, 9.31)', () => {
    const hover = (effect: string, params?: Record<string, unknown>) =>
      fx({ effect, trigger: 'hover', ...(params ? { params } : {}) })
    const card = (id: string, w: number, h: number, extra: Record<string, unknown> = {}) => ({
      ...shape(id),
      type: 'group',
      width: w,
      height: h,
      children: [shape(`${id}-bg`, { width: w, height: h })],
      ...extra,
    })
    const problems = (els: unknown[]) => hoverMotionProblems(doc(els))

    it('validate rejects a moving hover on a link, a nav item or a button', () => {
      for (const el of [
        shape('link', { link: { url: 'https://example.com' }, animation: hover('hover-lift') }),
        shape('nav', { role: 'nav', animation: hover('hover-tilt') }),
        shape('cta', { role: 'cta', animations: [hover('hover-lift', { distance: 3 })] }),
      ])
        expect(problems([el]), el.id).toEqual([expect.stringContaining('never moves on hover')])
      // a document hears it as a warning
      const verdict = validateDocument(
        doc([shape('cta', { role: 'cta', animation: hover('hover-lift') })]),
        cat,
      )
      expect(verdict.errors).toEqual([])
      expect(verdict.warnings.map((w: { code: string }) => w.code)).toContain('motion')
    })

    it('validate rejects a moving hover on an element that is not a large card', () => {
      expect(problems([card('small', 180, 300, { animation: hover('hover-lift') })])).toEqual([
        expect.stringContaining('not a large card'),
      ])
      expect(problems([shape('rect', { animation: hover('hover-tilt') })])).toHaveLength(1)
      // inside a group too
      expect(
        problems([
          card('big', 400, 400, { children: [shape('x', { animation: hover('wiggle') })] }),
        ]),
      ).toHaveLength(1)
    })

    it('a large card lifts at most 6 px and tilts at most 4°; hovers that do not move pass', () => {
      expect(
        problems([
          card('a', 400, 300, { animation: hover('hover-lift') }),
          card('b', 400, 300, { link: { page: 'p1' }, animation: hover('hover-tilt') }),
          shape('c', { role: 'cta', animation: hover('hover-fill') }),
          shape('d', { link: { page: 'p1' }, animation: hover('hover-lift', { distance: 0 }) }),
          shape('e', { role: 'nav', animations: [hover('tap-press'), hover('hover-zoom')] }),
        ]),
      ).toEqual([])
      expect(
        problems([
          card('a', 400, 300, { animation: hover('hover-lift', { distance: 10 }) }),
          card('b', 400, 300, { animation: hover('hover-tilt', { angle: 12 }) }),
        ]),
      ).toEqual([expect.stringContaining('at most 6'), expect.stringContaining('at most 4')])
    })
  })

  it('hover and loop effects play only on their trigger', () => {
    expect(errorsOf(doc([shape('a', { animation: fx({ effect: 'hover-zoom' }) })]))).toHaveLength(1)
    expect(errorsOf(doc([shape('a', { animation: fx({ effect: 'heartbeat' }) })]))).toHaveLength(1)
    expect(
      errorsOf(doc([shape('a', { animation: fx({ effect: 'line-boil', trigger: 'loop' }) })])),
    ).toEqual([])
  })

  it('the gallery effects are known; their flicker loops play only as loops (9.13)', () => {
    for (const effect of ['radial-stagger', 'deal', 'explode', 'inscribe', 'pendulum', 'quake'])
      expect(errorsOf(doc([shape('a', { animation: fx({ effect }) })])), effect).toEqual([])
    expect(errorsOf(doc([shape('a', { animation: fx({ effect: 'fire-flicker' }) })]))).toHaveLength(
      1,
    )
    expect(
      errorsOf(doc([shape('a', { animation: fx({ effect: 'lamp-flicker', trigger: 'loop' }) })])),
    ).toEqual([])
  })

  it('the signature effects are known (9.17)', () => {
    for (const effect of [
      'stitch',
      'weave',
      'pull-print',
      'cut-unfold',
      'fold-unfold',
      'tile-flip',
      'lead-light',
      'pattern-grow',
      'backlight',
      'halftone-develop',
      'dab-in',
      'spray-in',
      'pixel-resolve',
      'paint-fill',
      'key-block',
      'iso-build',
      'glitch-in',
      'crt-on',
      'smear-in',
      'stomp',
      'scroll-unroll',
    ])
      expect(errorsOf(doc([shape('a', { animation: fx({ effect }) })])), effect).toEqual([])
  })

  it('a synced effect follows an element of the same page', () => {
    const errors = errorsOf(doc([shape('a', { animation: fx({ sync: 'gone' }) })]))
    expect(errors).toEqual(['page 0: a syncs with "gone", which is not on the page'])
  })

  it('cut-outs from the image library get their depths', () => {
    const library = JSON.parse(
      readFileSync(new URL('../assets/library.json', import.meta.url), 'utf8'),
    )
    const isCutout = libraryCutout(library)
    const [cut, plain] = ['b122-g8366-a-cut.webp', 'ablaq-masonry--scene.webp']
    expect(isCutout(`asset:${cut}`)).toBe(true)
    expect(isCutout(`asset:${plain}`)).toBe(false)
    const image = (id: string, src: string, box: number[]) => ({
      id,
      type: 'image' as const,
      src,
      x: box[0]!,
      y: box[1]!,
      width: box[2]!,
      height: box[3]!,
      rotation: 0,
      opacity: 1,
    })
    const page = {
      elements: [
        image('ground', `asset:${plain}`, [0, 0, 1920, 1080]),
        image('subject', `asset:${cut}`, [700, 200, 500, 700]),
      ],
    }
    expect(cutoutDepths(page as never, (el) => isCutout(el.src))).toEqual(
      new Map([
        ['subject', 0.5],
        ['ground', -0.6],
      ]),
    )
  })
})

describe('validator: the humour effects (docs/spec/motion.md, 9.8)', () => {
  it('humour effects and kitsch transitions are known; cursor trail is a hover effect', () => {
    expect(
      errorsOf(
        doc(
          [
            shape('a', { animation: fx({ effect: 'popup-slam' }) }),
            shape('b', {
              animation: fx({ effect: 'blink', trigger: 'loop', params: { stop: 0 } }),
            }),
            shape('c', { animation: fx({ effect: 'cursor-trail', trigger: 'hover' }) }),
          ],
          { transition: { effect: 'checkerboard', duration: 900 } },
        ),
      ),
    ).toEqual([])
    const errors = errorsOf(doc([shape('a', { animation: fx({ effect: 'cursor-trail' }) })]))
    expect(errors).toHaveLength(1)
    expect(errors[0]).toMatch(/invalid animation/)
  })
})

describe('validator: batch 3, the scroll half (docs/spec/motion.md, 9.11)', () => {
  const group = (id: string, children: unknown[], extra: Record<string, unknown> = {}) => ({
    id,
    type: 'group',
    x: 0,
    y: 0,
    width: 1440,
    height: 900,
    rotation: 0,
    opacity: 1,
    role: 'section',
    section: 'hero',
    children,
    ...extra,
  })
  const scroll = (effect: string, extra: Record<string, unknown> = {}) =>
    fx({ effect, trigger: 'scroll', ...extra })

  it('scroll effects play only on scroll, marquee only as a loop, hover tilt only on hover', () => {
    const ok = doc(
      [
        group(
          'stage',
          [
            shape('a', {
              animation: scroll('scroll-scrub', { params: { of: 'draw-on', from: 0.2, to: 0.6 } }),
            }),
            shape('b', { animation: scroll('sticky-stack') }),
            shape('c', { animation: scroll('h-scroll') }),
            shape('d', { animation: scroll('scroll-fade') }),
            shape('e', { animation: scroll('fixed-backdrop', { params: { span: 'section' } }) }),
            shape('f', { animation: fx({ effect: 'marquee', trigger: 'loop' }) }),
            shape('g', { animation: fx({ effect: 'hover-tilt', trigger: 'hover' }) }),
            // a scrubbed motion path carries its path (a plane flying its course)
            shape('h', {
              animation: scroll('scroll-scrub', { params: { of: 'path' }, path: 'M0 0 L120 -40' }),
            }),
          ],
          {
            animation: scroll('pin-scrub', { params: { length: 2 } }),
            animations: [scroll('scroll-theme', { params: { color: '#336699' } })],
          },
        ),
      ],
      {},
      { palette: ['#336699', '#000000'] },
    )
    expect(errorsOf(ok)).toEqual([])
    for (const bad of [
      fx({ effect: 'scroll-scrub' }),
      fx({ effect: 'marquee' }),
      fx({ effect: 'hover-tilt' }),
      scroll('scroll-scrub', { params: { of: 'marquee' } }),
      scroll('scroll-scrub', { params: { of: 'sticky-stack' } }),
      // only a motion path, played or scrubbed, has a path
      scroll('scroll-scrub', { params: { of: 'fade' }, path: 'M0 0 L10 0' }),
      // a pin holds a group
      scroll('pin-scrub'),
      scroll('scroll-theme', { params: { color: 'red' } }),
    ])
      expect(errorsOf(doc([shape('a', { animation: bad })])), JSON.stringify(bad)).toHaveLength(1)
  })

  it('a link to an element is on the linked page', () => {
    const two = (link: unknown) => ({
      schema: 6,
      name: 'Links',
      width: 1440,
      height: 900,
      pages: [
        {
          id: 'p1',
          background: '#ffffff',
          elements: [shape('nav', { link }), group('contact', [shape('x')])],
        },
        { id: 'p2', background: '#ffffff', elements: [group('team', [shape('y')])] },
      ],
    })
    expect(errorsOf(two({ page: 'p1', element: 'contact' }))).toEqual([])
    expect(errorsOf(two({ page: 'p2', element: 'y' }))).toEqual([])
    expect(errorsOf(two({ page: 'p2', element: 'contact' }))).toEqual([
      'page0#nav: link points to missing element "contact" of page "p2"',
    ])
  })
})

describe('validator: batch 3, the app and material half (docs/spec/motion.md, 9.12)', () => {
  it('the new effects and transitions are known, with their params', () => {
    for (const transition of [
      { effect: 'shared-axis', duration: 300, params: { axis: 'z' } },
      { effect: 'container-transform', duration: 360 },
      { effect: 'fade-through', duration: 300 },
      { effect: 'film-burn', duration: 900 },
    ])
      expect(
        errorsOf(
          doc(
            [
              shape('a', { animation: fx({ effect: 'carve' }) }),
              shape('b', { animation: fx({ effect: 'drip', params: { drips: 6 } }) }),
              shape('c', { animation: fx({ effect: 'build-up' }) }),
              shape('d', { animation: fx({ effect: 'film-burn' }) }),
              shape('e', { animation: fx({ effect: 'infinite-zoom', trigger: 'loop' }) }),
              shape('f', { animation: fx({ effect: 'infinite-zoom' }) }),
              shape('g', { animation: fx({ effect: 'mesh-drift', trigger: 'loop' }) }),
              shape('h', { animation: fx({ effect: 'tap-press', trigger: 'hover' }) }),
            ],
            { transition },
          ),
        ),
        transition.effect,
      ).toEqual([])
    const bad = errorsOf(
      doc([], { transition: { effect: 'shared-axis', duration: 300, params: { axis: ['x'] } } }),
    )
    expect(bad).toHaveLength(1)
    expect(bad[0]).toMatch(/invalid transition/)
  })

  it('a link transition is validated (docs/spec/motion.md, 9.20)', () => {
    const page2 = { id: 'p2', background: '#ffffff', elements: [] }
    const linked = (link: unknown) => {
      const d = doc([shape('a', { link })])
      d.pages.push(page2 as never)
      return errorsOf(d)
    }
    expect(
      linked({ page: 'p2', transition: { effect: 'shared-axis', params: { axis: 'z' } } }),
    ).toEqual([])
    expect(linked({ page: 'p2', transition: { effect: 'fade-through', duration: 300 } })).toEqual(
      [],
    )
    for (const transition of [
      { effect: 'warp-speed' },
      { effect: 'fade', duration: 50 },
      { effect: 'push', params: { from: ['left'] } },
      'fade',
    ])
      expect(linked({ page: 'p2', transition }), JSON.stringify(transition)).toHaveLength(1)
    expect(linked({ url: 'https://example.com', transition: { effect: 'fade' } })).toEqual([
      expect.stringMatching(/web link has no transition/),
    ])
  })

  it('the catalogue effects named but not registered before are known (docs/spec/motion.md, 9.20)', () => {
    expect(
      errorsOf(
        doc([
          shape('a', { animation: fx({ effect: 'blur-in' }) }),
          shape('b', { animation: fx({ effect: 'wiggle', trigger: 'loop', duration: 2000 }) }),
          shape('c', { animation: fx({ effect: 'shake', params: { page: true } }) }),
          shape('d', { animation: fx({ effect: 'glow-up', params: { level: 3 } }) }),
        ]),
      ),
    ).toEqual([])
  })

  it('tap-press plays only on hover and mesh-drift only on loop', () => {
    expect(errorsOf(doc([shape('a', { animation: fx({ effect: 'tap-press' }) })]))).toHaveLength(1)
    expect(errorsOf(doc([shape('a', { animation: fx({ effect: 'mesh-drift' }) })]))).toHaveLength(1)
  })
})

describe('validator: batch 4 (docs/spec/motion.md, 9.14)', () => {
  const text = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    type: 'text',
    text: 'Letters under tension',
    fontFamily: 'Inter',
    fontSize: 64,
    fontWeight: 400,
    italic: false,
    underline: false,
    strike: false,
    align: 'left',
    lineHeight: 1.2,
    letterSpacing: 0,
    color: '#111111',
    x: 100,
    y: 400,
    width: 900,
    height: 100,
    rotation: 0,
    opacity: 1,
    ...extra,
  })

  it('shader-bg is a loop on shapes and pictures with a known preset; axis effects are on text', () => {
    expect(
      errorsOf(
        doc([
          shape('sky', {
            animation: fx({
              effect: 'shader-bg',
              trigger: 'loop',
              duration: 20000,
              params: { preset: 'caustics', colors: '#04314a,#bff6ff', speed: 2 },
            }),
          }),
          shape('card', { animation: fx({ effect: 'turntable-3d', trigger: 'loop' }) }),
          text('t', { animation: fx({ effect: 'axis-morph', params: { from: 'wght 100' } }) }),
          text('u', { animation: fx({ effect: 'axis-lens', trigger: 'hover' }) }),
          text('v', { animation: fx({ effect: 'axis-lens', trigger: 'loop' }) }),
        ]),
      ),
    ).toEqual([])
    // a page of its own: three loops are the most a page may have
    expect(
      errorsOf(doc([text('w', { animation: fx({ effect: 'axis-wave', trigger: 'loop' }) })])),
    ).toEqual([])
    // a picture with a shader: the shader live, the picture at rest (9.14, On a picture)
    expect(
      errorsOf(
        doc([
          {
            id: 'still',
            type: 'image',
            x: 0,
            y: 0,
            width: 400,
            height: 250,
            rotation: 0,
            opacity: 1,
            src: 'data:image/png;base64,iVBORw0KGgo=',
            cropX: 0.5,
            cropY: 0.5,
            cropScale: 1,
            radius: 0,
            flipH: false,
            flipV: false,
            filters: {
              brightness: 100,
              contrast: 100,
              saturate: 100,
              blur: 0,
              grayscale: 0,
              sepia: 0,
              hueRotate: 0,
            },
            animation: fx({ effect: 'shader-bg', trigger: 'loop', duration: 20000 }),
          },
        ]),
      ),
    ).toEqual([])
    const errors = errorsOf(
      doc([
        // a preset that is not ours, a shader on a text, a shader that is not a loop
        shape('a', {
          animation: fx({ effect: 'shader-bg', trigger: 'loop', params: { preset: 'lava' } }),
        }),
        text('b', { animation: fx({ effect: 'shader-bg', trigger: 'loop' }) }),
        shape('c', { animation: fx({ effect: 'shader-bg' }) }),
        // the axis effects on a shape; a lens or a wave on a click
        shape('d', { animation: fx({ effect: 'axis-morph' }) }),
        text('e', { animation: fx({ effect: 'axis-lens', trigger: 'click' }) }),
        text('g', { animation: fx({ effect: 'axis-wave', trigger: 'click' }) }),
        shape('f', { animation: fx({ effect: 'turntable-3d' }) }),
      ]),
    )
    expect(errors.filter((e) => e.includes('invalid animation'))).toHaveLength(7)
  })

  it('the validator knows the presets the engine has', () => {
    const presets = readFileSync(
      new URL('../../artboard/src/animation/shader-presets.ts', import.meta.url),
      'utf8',
    )
    const listed = /SHADER_PRESETS = \[([^\]]+)\]/.exec(presets)![1]!.match(/'[\w-]+'/g)!
    const rules = readFileSync(
      new URL('../../artboard/src/template-rules/validate-rules.mjs', import.meta.url),
      'utf8',
    )
    const known = /const SHADER_PRESETS = new Set\(\[([^\]]+)\]\)/
      .exec(rules)![1]!
      .match(/'[\w-]+'/g)!
    expect(known).toEqual(listed)
  })
})

describe('validator: custom motion and absolute starts (docs/spec/video.md, 1 and 5)', () => {
  const kf = (list: unknown) => fx({ effect: 'keyframes', params: { kf: JSON.stringify(list) } })
  const invalid = (d: unknown) => errorsOf(d).filter((e) => /keyframes|kf|\bat\b/.test(e))

  it('the validator accepts keyframes with a valid kf and rejects a malformed or long one', () => {
    const long = Array.from({ length: 64 }, (_, i) => ({
      offset: i / 63,
      x: -1234.5678,
      y: 99.25,
      scale: 1.05,
      rotate: -12,
      opacity: 0.5,
      blur: 8,
      skewX: -10,
      skewY: 4,
      inset: [0, 12.5, 0, 0],
      ease: 'reveal',
    }))
    expect(errorsOf(doc([shape('a', { animation: kf(long) })]))).toEqual([])
    expect(
      errorsOf(
        doc([
          shape('a', {
            animation: kf([
              { offset: 0, ease: 'cubic-bezier(0.2, 0, 0, 1)' },
              { offset: 1, x: 5 },
            ]),
          }),
        ]),
      ),
    ).toEqual([])
    const bad = [
      // not JSON, not a list, missing, empty, too many
      fx({ effect: 'keyframes', params: { kf: '[{' } }),
      fx({ effect: 'keyframes', params: { kf: '{}' } }),
      fx({ effect: 'keyframes' }),
      kf([]),
      kf([...long, long[0]]),
      // an offset out of range, an unknown field, a value out of range, an unknown easing,
      // an inset of three
      kf([{ offset: 1.5 }]),
      kf([{ offset: 0, colour: 1 }]),
      kf([{ offset: 0, blur: 500 }]),
      kf([{ offset: 0, ease: 'bounce' }]),
      kf([{ offset: 0, inset: [1, 2, 3] }]),
      // longer than the limit
      fx({ effect: 'keyframes', params: { kf: `[${' '.repeat(140000)}{"offset":0}]` } }),
    ]
    const errors = invalid(doc(bad.map((a, i) => shape(`k${i}`, { animation: a }))))
    expect(errors).toHaveLength(bad.length)
    // each names the keyframe and what is wrong
    expect(errors.find((e) => e.includes('k5'))).toMatch(/keyframe 0: offset/)
    expect(errors.find((e) => e.includes('k6'))).toMatch(/keyframe 0: unknown field "colour"/)
    expect(errors.find((e) => e.includes('k9'))).toMatch(/keyframe 0: inset/)
  })

  it('keyframes out of offset order are reported', () => {
    // they play sorted by offset, so a list out of order is not the motion it reads as
    const kf = (list: object[]) => fx({ effect: 'keyframes', params: { kf: JSON.stringify(list) } })
    const errors = errorsOf(
      doc([
        shape('a', {
          animation: kf([
            { offset: 0, x: 0 },
            { offset: 1, x: 100 },
            { offset: 0.5, x: 300 },
          ]),
        }),
        // equal offsets are a jump, in the order written
        shape('b', {
          animation: kf([
            { offset: 0, x: 0 },
            { offset: 0.5, x: 0 },
            { offset: 0.5, x: 100 },
            { offset: 1, x: 100 },
          ]),
        }),
      ]),
    )
    expect(errors).toEqual([
      expect.stringMatching(/\ba\b.*keyframe 2: offset 0\.5 comes before keyframe 1's 1/),
    ])
  })

  it('a property first named after the first keyframe is warned of: it slides from rest from offset 0', () => {
    const kf = (list: object[]) => fx({ effect: 'keyframes', params: { kf: JSON.stringify(list) } })
    const verdict = validateDocument(
      doc([
        // x and opacity are named only at the end: they slide from rest across the whole step
        shape('a', {
          animation: kf([
            { offset: 0, scale: 1 },
            { offset: 0.5, scale: 1.04 },
            { offset: 1, scale: 3, x: 400, opacity: 0 },
          ]),
        }),
        // named at the first keyframe: held, no warning
        shape('b', {
          animation: kf([
            { offset: 0, scale: 1, x: 0, opacity: 1 },
            { offset: 0.5, scale: 1.04, x: 0, opacity: 1 },
            { offset: 1, scale: 3, x: 400, opacity: 0 },
          ]),
        }),
      ]),
      cat,
    )
    // a warning, not an error: the motion is legal and plays as CSS plays it
    expect(verdict.errors).toEqual([])
    const slides = verdict.warnings.filter((w: { message: string }) => /slide/.test(w.message))
    expect(slides).toEqual([
      {
        code: 'motion',
        message: expect.stringMatching(
          /\ba\b.*x, opacity first named at keyframe 2 .*slide from rest/,
        ),
      },
    ])
  })

  it('the validator keeps the parser’s kf limit', async () => {
    const { KF_MAX_LENGTH } = await import('@gladoffice/artboard/animation/effects/keyframes')
    const rules = readFileSync(
      new URL('../../artboard/src/template-rules/motion-rules.mjs', import.meta.url),
      'utf8',
    )
    expect(Number(/const KF_MAX_LENGTH = ([\d_]+)/.exec(rules)![1]!.replace(/_/g, ''))).toBe(
      KF_MAX_LENGTH,
    )
  })

  it('the validator accepts at on auto steps', () => {
    expect(errorsOf(doc([shape('a', { animation: fx({ at: 1500 }) })]))).toEqual([])
    const errors = invalid(
      doc([
        shape('a', { animation: fx({ at: -1 }) }),
        shape('b', { animation: fx({ at: 1_800_001 }) }),
        shape('c', { animation: fx({ at: '100' }) }),
        shape('d', { animation: fx({ trigger: 'click', at: 100 }) }),
        shape('e', { animation: fx({ trigger: 'loop', effect: 'pulse', at: 100 }) }),
      ]),
    )
    expect(errors).toHaveLength(5)
  })
})

describe('validator: film post (docs/spec/motion/film-post.md, 11.5)', () => {
  const film = (errors: string[]) => errors.filter((e) => /film|motionBlur|keyframes/.test(e))

  it('the validator accepts film settings and rejects unknown or out-of-range ones', () => {
    const good = {
      motionBlur: true,
      shutter: 180,
      samples: 8,
      brightness: 1.05,
      contrast: 1.1,
      saturation: 0.9,
      temperature: 0.2,
      grain: 0.3,
      vignette: 0.3,
      bloom: {
        threshold: 0.6,
        radius: 12,
        gain: 0.2,
        keys: [{ at: 0, value: 0.3, ease: 'ease-out' }],
      },
    }
    expect(film(errorsOf(doc([shape('a')], {}, { kind: 'video', film: good })))).toEqual([])
    // a film's bloom (11.8)
    const bloom = (b: unknown) => film(errorsOf(doc([shape('a')], {}, { film: { bloom: b } })))
    expect(bloom({ threshold: 1, glow: 1, keys: [{ at: -1, value: 3 }, 'x'] })).toEqual([
      'film.bloom.threshold must be a number in 0–0.95',
      'film.bloom: unknown field "glow"',
      'film.bloom.keys 0 must be {at ≥ 0, value 0–2, ease?}',
      'film.bloom.keys 1 must be {at ≥ 0, value 0–2, ease?}',
    ])
    expect(bloom('on')).toEqual([
      'film.bloom must be an object {threshold?, radius?, gain?, keys?}',
    ])
    expect(
      film(
        errorsOf(
          doc([shape('a')], {}, { film: { grain: 2, samples: 3.5, glow: 1, motionBlur: 'no' } }),
        ),
      ),
    ).toEqual([
      'film.grain must be a number in 0–1',
      'film.samples must be a number in 2–16',
      'film: unknown field "glow"',
      'film.motionBlur must be true or false',
    ])
    expect(film(errorsOf(doc([shape('a')], {}, { film: 'grainy' })))).toHaveLength(1)
    // an element kept sharp takes only false
    expect(film(errorsOf(doc([shape('a', { motionBlur: false })])))).toEqual([])
    expect(film(errorsOf(doc([shape('a', { motionBlur: true })])))).toEqual([
      'page0#a: motionBlur takes only false (kept sharp)',
    ])
    // the keyframes' own grade
    const kf = (list: unknown) => fx({ effect: 'keyframes', params: { kf: JSON.stringify(list) } })
    const graded = kf([
      { offset: 0, brightness: 1 },
      { offset: 1, brightness: 0.3, saturate: 0 },
    ])
    expect(film(errorsOf(doc([shape('a', { animation: graded })])))).toEqual([])
    const over = kf([{ offset: 1, saturate: 5 }])
    expect(film(errorsOf(doc([shape('a', { animation: over })])))).toEqual([
      'page0#a: keyframes params.kf keyframe 0: saturate must be a number in 0–4',
    ])
  })
})

describe('validator: element masks and blends (docs/spec/motion/masks-blend.md, 10.6)', () => {
  const kf = (list: unknown) => fx({ effect: 'keyframes', params: { kf: JSON.stringify(list) } })
  const group = (id: string, children: unknown[], extra: Record<string, unknown> = {}) => ({
    id,
    type: 'group',
    x: 0,
    y: 0,
    width: 800,
    height: 400,
    rotation: 0,
    opacity: 1,
    children,
    ...extra,
  })

  it('the validator checks clipShape, blend and keyframe clip shapes', () => {
    const good = doc([
      shape('a', { clipShape: { circle: [40, 50, 50] }, blend: 'screen' }),
      shape('b', { clipShape: { inset: [0, 10, 0, 10], round: 24 }, blend: 'multiply' }),
      shape('c', { clipShape: { polygon: [0, 0, 60, 0, 40, 100, 0, 100] } }),
      group('g', [shape('g1')], {
        clipShape: { ellipse: [50, 40, 50, 50] },
        animation: kf([
          { offset: 0, ellipse: [0, 0, 20, 80] },
          { offset: 1, ellipse: [80, 80, 50, 50] },
        ]),
      }),
      shape('d', {
        animation: kf([
          { offset: 0, polygon: [0, 0, 50, 0, 50, 100, 0, 100], ease: 'glide' },
          { offset: 1, polygon: [0, 0, 100, 0, 100, 100, 0, 100] },
        ]),
      }),
      shape('e', {
        animation: kf([
          { offset: 0, inset: [40, 40, 40, 40], round: 400 },
          { offset: 1, inset: [0, 0, 0, 0], round: 0 },
        ]),
      }),
    ])
    expect(errorsOf(good)).toEqual([])
    const bad = doc([
      shape('k0', { clipShape: { circle: [40, 50] } }),
      shape('k1', { clipShape: { circle: [40, 50, 50], inset: [0, 0, 0, 0] } }),
      shape('k2', { clipShape: { polygon: [0, 0, 100, 0] } }),
      shape('k3', { clipShape: { ellipse: [10, 10, 50, 50], round: 4 } }),
      shape('k4', { blend: 'normal' }),
      group('k5', [shape('k5a')], { blend: 'screen' }),
      shape('k6', { animation: kf([{ offset: 0, circle: [300, 50, 50] }]) }),
      shape('k7', {
        animation: kf([
          { offset: 0, circle: [10, 50, 50] },
          { offset: 1, ellipse: [10, 10, 50, 50] },
        ]),
      }),
      shape('k8', {
        animation: kf([
          { offset: 0, polygon: [0, 0, 100, 0, 50, 100] },
          { offset: 1, polygon: [0, 0, 100, 0, 100, 100, 0, 100] },
        ]),
      }),
    ])
    const errors = errorsOf(bad)
    for (let i = 0; i <= 8; i++)
      expect(
        errors.some((e) => e.includes(`k${i}`)),
        `k${i}`,
      ).toBe(true)
    expect(errors.find((e) => e.includes('k5'))).toMatch(/group takes no blend/)
    expect(errors.find((e) => e.includes('k7'))).toMatch(/one clip shape/)
    expect(errors.find((e) => e.includes('k8'))).toMatch(/as many points/)
    // a blended element inside a clipped or animated group: a warning
    const warned = validateDocument(
      doc([
        group('w', [shape('w1', { blend: 'screen' })], { clipShape: { circle: [50, 50, 50] } }),
      ]),
      cat,
    )
    expect(warned.errors).toEqual([])
    expect(warned.warnings.some((w: { code: string }) => w.code === 'blend')).toBe(true)
  })
})

// docs/spec/motion/custom-motion-extras.md, 12.7
describe('validator: Custom motion extras', () => {
  it('the validator checks the Custom motion extras', () => {
    const kf = (list: object[], params: Record<string, unknown> = {}, extra = {}) =>
      fx({ effect: 'keyframes', params: { kf: JSON.stringify(list), ...params }, ...extra })
    const path = (params: Record<string, unknown>) =>
      fx({ effect: 'path', path: 'M0 0 L200 100', params })
    const good = [
      kf([{ offset: 0, rotate: -8, ease: 'spring(0.5,12)' }, { offset: 1 }], { origin: '0 100' }),
      kf([{ offset: 0 }], { add: true, noise: 6, noiseTurn: 0.6, noiseHz: 0.5, seed: 7 }),
      kf(
        [
          { offset: 0, x: 0, scale: 1 },
          { offset: 1, x: 20, rotate: 3, scale: 1.02 },
        ],
        {
          add: true,
        },
      ),
      kf([
        { offset: 0, rx: 0, ry: 0, sx: 1, sy: 1, ease: 'back(1.7)' },
        { offset: 0.5, ry: 180, sx: 1.2, sy: 0.8, ease: 'elastic(3)' },
        { offset: 1, rx: 0, ry: 0, sx: 1, sy: 1 },
      ]),
      kf([{ offset: 0 }], {}, { easing: 'back(2)' }),
      path({ orient: true, facing: -90 }),
    ]
    expect(errorsOf(doc(good.map((a, i) => shape(`g${i}`, { animation: a })))), 'good').toEqual([])
    const bad = [
      kf([{ offset: 0 }], { origin: '50' }),
      kf([{ offset: 0 }], { origin: '50 2000' }),
      kf([{ offset: 0 }], { noise: -1 }),
      kf([{ offset: 0 }], { noiseTurn: 'big' }),
      kf([{ offset: 0 }], { noiseHz: 50 }),
      kf([{ offset: 0 }], { seed: 1.5 }),
      kf([{ offset: 0 }], { add: 'yes' }),
      kf([{ offset: 0, opacity: 0.5 }], { add: true }),
      kf([{ offset: 0, ry: 5000 }]),
      kf([{ offset: 0, sx: -1 }]),
      kf([{ offset: 0, ease: 'spring(0,10)' }]),
      kf([{ offset: 0 }], {}, { easing: 'elastic(99)' }),
      path({ orient: 'yes' }),
      path({ orient: true, facing: 1000 }),
    ]
    const errors = errorsOf(doc(bad.map((a, i) => shape(`b${i}`, { animation: a }))))
    for (let i = 0; i < bad.length; i++)
      expect(
        errors.some((e) => new RegExp(`\\bb${i}\\b`).test(e)),
        `b${i}: ${JSON.stringify(bad[i])}`,
      ).toBe(true)
    expect(errors.find((e) => /\bb0\b/.test(e))).toMatch(/origin/)
    expect(errors.find((e) => /\bb7\b/.test(e))).toMatch(/opacity/)
  })

  it('the validator checks keyframe perspective', () => {
    const kf = (list: object[], params: Record<string, unknown> = {}) =>
      fx({ effect: 'keyframes', params: { kf: JSON.stringify(list), ...params } })
    const good = [
      kf([
        { offset: 0, ry: -80, perspective: 700 },
        { offset: 1, ry: 0, perspective: 1600 },
      ]),
    ]
    expect(errorsOf(doc(good.map((a, i) => shape(`g${i}`, { animation: a })))), 'good').toEqual([])
    const bad = [
      kf([{ offset: 0, rx: 10, perspective: 100 }]),
      kf([{ offset: 0, rx: 10, perspective: 30000 }]),
      kf([{ offset: 0, x: 3, perspective: 900 }], { add: true }),
    ]
    const errors = errorsOf(doc(bad.map((a, i) => shape(`b${i}`, { animation: a }))))
    for (let i = 0; i < bad.length; i++)
      expect(
        errors.find((e) => new RegExp(`\\bb${i}\\b`).test(e)),
        `b${i}: ${JSON.stringify(bad[i])}`,
      ).toMatch(/perspective/)
  })

  it('the validator checks colour keyframes and links', () => {
    const kf = (list: object[], params: Record<string, unknown> = {}) =>
      fx({ effect: 'keyframes', params: { kf: JSON.stringify(list), ...params } })
    const good = [
      kf([
        { offset: 0, fillColor: '#3a3f4c', strokeColor: '#fff' },
        { offset: 1, fillColor: '#ffb04a80', stopColors: ['#000', '#ffffff'] },
      ]),
    ]
    expect(errorsOf(doc(good.map((a, i) => shape(`g${i}`, { animation: a })))), 'good').toEqual([])
    const bad = [
      kf([{ offset: 0, fillColor: 'red' }]),
      kf([{ offset: 0, strokeColor: '#12345' }]),
      kf([{ offset: 0, stopColors: '#000' }]),
      kf([
        { offset: 0, stopColors: ['#000', '#fff'] },
        { offset: 1, stopColors: ['#000', '#fff', '#888'] },
      ]),
      kf([{ offset: 0, fillColor: '#000' }], { add: true }),
    ]
    const errors = errorsOf(doc(bad.map((a, i) => shape(`b${i}`, { animation: a }))))
    for (let i = 0; i < bad.length; i++)
      expect(
        errors.some((e) => new RegExp(`\\bb${i}\\b`).test(e)),
        `b${i}: ${JSON.stringify(bad[i])}`,
      ).toBe(true)
    expect(errors.find((e) => /\bb0\b/.test(e))).toMatch(/fillColor must be a hex colour/)
    expect(errors.find((e) => /\bb3\b/.test(e))).toMatch(/stopColors lists 3/)

    // links: a shape problem on the step, one level and sources on the page per page
    const link = (spec: unknown) => kf([{ offset: 0 }], { link: JSON.stringify(spec) })
    const spin = kf([
      { offset: 0, rotate: 0 },
      { offset: 1, rotate: 360 },
    ])
    const linked = [
      shape('gearA', { animation: spin }),
      shape('gearB', { animation: link({ rotate: { from: 'gearA.rotate', ratio: -2 } }) }),
    ]
    expect(errorsOf(doc(linked)), 'gears').toEqual([])
    const wrong = errorsOf(
      doc([
        ...linked,
        shape('l0', { animation: link({ colour: { from: 'gearA.rotate' } }) }),
        shape('l1', { animation: link({ rotate: { from: 'gearA' } }) }),
        shape('l2', { animation: link({ rotate: { from: 'gearA.rotate', ratio: 5000 } }) }),
        shape('l3', { animation: link({ rotate: { from: 'gearB.rotate' } }) }),
        shape('l4', { animation: link({ rotate: { from: 'l4.rotate' } }) }),
        shape('l5', { animation: link({ rotate: { from: 'nobody.rotate' } }) }),
      ]),
    )
    for (let i = 0; i < 6; i++)
      expect(
        wrong.some((e) => new RegExp(`\\bl${i}\\b`).test(e)),
        `l${i}`,
      ).toBe(true)
    expect(wrong.find((e) => /\bl3\b/.test(e))).toMatch(/one level/)
  })
})
