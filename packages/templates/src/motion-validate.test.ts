// SPDX-License-Identifier: MIT
// The validator knows the motion fields (docs/spec/motion.md, 1.9): triggers, parameters,
// easings, depth, the page camera, the document's motion record and the per-page limits.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { cutoutDepths } from '@gladoffice/artboard/model'
import { loadCatalog, validateDocument } from '../scripts/validate-core.mjs'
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
  schema: 3,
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

  it('at most three loops a page and three parallax layers a section', () => {
    const loop = (id: string) => shape(id, { animation: fx({ effect: 'pulse', trigger: 'loop' }) })
    expect(errorsOf(doc(['a', 'b', 'c', 'd'].map(loop)))).toEqual([
      'page 0: 4 looping elements, at most 3',
    ])
    const layer = (id: string, depth: number) =>
      shape(id, { depth, animation: fx({ effect: 'scroll-parallax', trigger: 'scroll' }) })
    expect(
      errorsOf(doc([layer('a', -1), layer('b', -0.5), layer('c', 0.2), layer('d', 0.4)])),
    ).toEqual(['page 0: 4 parallax layers in section "", at most 3'])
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

  it('hover and loop effects play only on their trigger', () => {
    expect(errorsOf(doc([shape('a', { animation: fx({ effect: 'hover-zoom' }) })]))).toHaveLength(1)
    expect(errorsOf(doc([shape('a', { animation: fx({ effect: 'heartbeat' }) })]))).toHaveLength(1)
    expect(
      errorsOf(doc([shape('a', { animation: fx({ effect: 'line-boil', trigger: 'loop' }) })])),
    ).toEqual([])
  })

  it('a synced effect follows an element of the same page', () => {
    const errors = errorsOf(doc([shape('a', { animation: fx({ sync: 'gone' }) })]))
    expect(errors).toEqual(['page 0: a syncs with "gone", which is not on the page'])
  })

  it('cut-outs from the picture library get their depths', () => {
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

describe('validator: batch 4 (docs/spec/motion.md, 9.11)', () => {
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

  it('shader-bg is a loop on shapes with a known preset; axis effects are on text', () => {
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
    const errors = errorsOf(
      doc([
        // a preset that is not ours, a shader on a text, a shader that is not a loop
        shape('a', {
          animation: fx({ effect: 'shader-bg', trigger: 'loop', params: { preset: 'lava' } }),
        }),
        text('b', { animation: fx({ effect: 'shader-bg', trigger: 'loop' }) }),
        shape('c', { animation: fx({ effect: 'shader-bg' }) }),
        // the axis effects on a shape; a lens on a click
        shape('d', { animation: fx({ effect: 'axis-morph' }) }),
        text('e', { animation: fx({ effect: 'axis-lens', trigger: 'click' }) }),
        shape('f', { animation: fx({ effect: 'turntable-3d' }) }),
      ]),
    )
    expect(errors.filter((e) => e.includes('invalid animation'))).toHaveLength(6)
  })

  it('the validator knows the presets the engine has', () => {
    const presets = readFileSync(
      new URL('../../artboard/src/animation/shader-presets.ts', import.meta.url),
      'utf8',
    )
    const listed = /SHADER_PRESETS = \[([^\]]+)\]/.exec(presets)![1]!.match(/'[\w-]+'/g)!
    const rules = readFileSync(new URL('../scripts/validate-rules.mjs', import.meta.url), 'utf8')
    const known = /const SHADER_PRESETS = new Set\(\[([^\]]+)\]\)/
      .exec(rules)![1]!
      .match(/'[\w-]+'/g)!
    expect(known).toEqual(listed)
  })
})
