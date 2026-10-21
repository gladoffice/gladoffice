// SPDX-License-Identifier: MIT
// The validator knows the motion fields (docs/spec/motion.md, 1.9): triggers, parameters,
// easings, depth, the page camera, the document's motion record and the per-page limits.
import { describe, expect, it } from 'vitest'
import { loadCatalog, validateDocument } from '../scripts/validate-core.mjs'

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
