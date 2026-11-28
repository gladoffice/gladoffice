// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { rekeyStage, sanitizeStage } from '../sanitize'
import { pruneStage } from '../edit'
import type { FixedStage } from '../../types-stage'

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
    const stage = sanitizeStage(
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
    ) as FixedStage
    expect(stage).toEqual({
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
    const stage: FixedStage = {
      kind: 'fixed',
      objects: [{ element: rect('o1') as never, states: { a: { x: 1 }, b: { x: 2 } } }],
    }
    const copy = rekeyStage(stage, new Map([['a', 'A']])) as FixedStage
    expect(copy.objects![0]!.states).toEqual({ A: { x: 1 } })
    pruneStage(stage, [{ id: 'b' }])
    expect(stage.objects![0]!.states).toEqual({ b: { x: 2 } })
  })
})
