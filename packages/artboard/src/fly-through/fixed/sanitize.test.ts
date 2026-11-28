// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { rekeyFlyThrough, sanitizeFlyThrough } from '../sanitize'
import { pruneFlyThrough } from '../edit'
import type { FixedFlyThrough } from '../../types-fly-through'

const rect = (id: string) => ({
  id,
  type: 'shape',
  shape: 'rect',
  x: 10,
  y: 20,
  width: 100,
  height: 50,
  rotation: 0,
})

describe('sanitizeFixed', () => {
  it('sanitizeFixed keeps unknown fields, clamps states and drops stray states and malformed objects', () => {
    const flyThrough = sanitizeFlyThrough(
      {
        kind: 'fixed',
        future: { keep: 1 },
        backdrop: 'red;}<',
        objects: [
          {
            element: rect('o1'),
            glow: 'kept',
            states: {
              a: { x: 5, opacity: 4, rotation: 9000, width: -3, fill: '#123456', later: true },
              gone: { x: 1 },
              b: { y: 'no', color: 'url(x)' },
            },
          },
          { element: rect('o1') },
          { element: { id: 'bad', type: 'shape' } },
          'junk',
        ],
      },
      [{ id: 'a' }, { id: 'b' }],
    ) as FixedFlyThrough
    expect(flyThrough).toEqual({
      kind: 'fixed',
      future: { keep: 1 },
      objects: [
        {
          element: rect('o1'),
          glow: 'kept',
          states: {
            a: { x: 5, opacity: 1, rotation: 3600, width: 0, fill: '#123456', later: true },
            b: {},
          },
        },
      ],
    })
  })

  it('a stop that leaves takes its states, and a copy rekeys them', () => {
    const flyThrough: FixedFlyThrough = {
      kind: 'fixed',
      objects: [{ element: rect('o1') as never, states: { a: { x: 1 }, b: { x: 2 } } }],
    }
    const copy = rekeyFlyThrough(flyThrough, new Map([['a', 'A']])) as FixedFlyThrough
    expect(copy.objects![0]!.states).toEqual({ A: { x: 1 } })
    pruneFlyThrough(flyThrough, [{ id: 'b' }])
    expect(flyThrough.objects![0]!.states).toEqual({ b: { x: 2 } })
  })
})
