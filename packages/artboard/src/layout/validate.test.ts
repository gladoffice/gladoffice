// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { Page } from '../types'
import { relayoutPage } from './resolve'
import { layoutGeometryProblems } from './validate'

const measure = () => 20
const page = (): Page =>
  ({
    id: 'p',
    background: '#fff',
    height: 900,
    autoLayout: { direction: 'column', gap: 10, padding: { t: 0, r: 0, b: 0, l: 0 }, align: 'start', justify: 'start' },
    elements: [
      { id: 'a', type: 'shape', shapeId: 'rect', x: 0, y: 0, width: 100, height: 50, rotation: 0, opacity: 1 },
      { id: 'b', type: 'shape', shapeId: 'rect', x: 0, y: 60, width: 100, height: 50, rotation: 0, opacity: 1 },
    ],
  }) as unknown as Page

describe('layoutGeometryProblems', () => {
  it('flags stored boxes that differ from the resolved desktop layout', () => {
    expect(layoutGeometryProblems(relayoutPage(page(), 1440, measure), 1440, measure)).toEqual([])
    const moved = page()
    moved.elements[1]!.y = 90
    expect(layoutGeometryProblems(moved, 1440, measure)).toEqual(['b: stored box is 30 px from the resolved layout'])
  })
})
