// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { flyThroughLooks } from './looks'

it('a template on a 2D canvas gets the canvas-foreground look', () => {
  expect(flyThroughLooks({ flyThrough: { kind: 'road', slides: 'canvas' }, pages: [] })).toEqual([
    'fly-through-road',
    'fly-through-canvas-foreground',
  ])
  expect(
    flyThroughLooks({
      pages: [
        { flyThrough: { kind: 'canvas', slides: 'canvas' } },
        { flyThrough: { kind: 'road', slides: 'flat' } },
      ],
    }),
  ).toEqual(['fly-through-canvas', 'fly-through-road'])
})
