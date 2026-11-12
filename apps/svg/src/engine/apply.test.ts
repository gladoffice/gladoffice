// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { createPath, createRect } from '../model/factories'
import { nodeWithOverrides } from './apply'

describe('nodeWithOverrides', () => {
  it('purely merges transform, opacity, solid paint, and stroke fields', () => {
    const node = createRect({
      fill: { kind: 'solid', color: '#000000' },
      stroke: {
        paint: { kind: 'solid', color: '#111111' },
        width: 2,
        cap: 'round',
        join: 'round',
        dash: [4, 2],
        dashOffset: 0,
      },
    })
    const result = nodeWithOverrides(node, {
      x: 12,
      y: 14,
      rotation: 30,
      scaleX: 2,
      scaleY: 3,
      opacity: 0.4,
      fillColor: '#ff0000',
      strokeColor: '#00ff00',
      strokeWidth: 7,
      dashOffset: 5,
    })

    expect(result).toMatchObject({
      transform: { x: 12, y: 14, rotation: 30, scaleX: 2, scaleY: 3 },
      opacity: 0.4,
      fill: { kind: 'solid', color: '#ff0000' },
      stroke: { paint: { kind: 'solid', color: '#00ff00' }, width: 7, dashOffset: 5 },
    })
    expect(node.fill).toEqual({ kind: 'solid', color: '#000000' })
    expect(node.transform.x).toBe(0)
  })

  it('applies path data only to path nodes and ignores inapplicable values', () => {
    const path = createPath({ d: 'M0 0 L10 10' })
    expect(nodeWithOverrides(path, { pathD: 'M5 5 L15 15' })).toMatchObject({ d: 'M5 5 L15 15' })
    const rect = createRect({ fill: { kind: 'none' }, stroke: null })
    expect(nodeWithOverrides(rect, { pathD: 'M0 0', fillColor: '#fff', strokeWidth: 4 })).toBe(rect)
  })

  it('returns the original node without applicable overrides', () => {
    const node = createRect()
    expect(nodeWithOverrides(node, undefined)).toBe(node)
    expect(nodeWithOverrides(node, { x: 'wrong type' })).toBe(node)
  })
})
