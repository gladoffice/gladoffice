// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { pathDataToCubicPaths } from './path'

describe('pathDataToCubicPaths', () => {
  it('a drawing command after Z starts a subpath at the closed one’s start', () => {
    const paths = pathDataToCubicPaths('M0 0H100V100H0V0Z L25 25H75V75H25V25L0 0Z')!
    expect(paths).toHaveLength(2)
    expect(paths[0]!.vertices).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
    ])
    expect(paths[1]!.vertices[0]).toEqual({ x: 0, y: 0 })
    expect(paths[1]!.vertices[1]).toEqual({ x: 25, y: 25 })
    expect(paths[1]!.closed).toBe(true)
  })

  it('M after Z still starts the next subpath where it says', () => {
    const paths = pathDataToCubicPaths('M0 0H10V10Z M20 20H30V30Z')!
    expect(paths.map((path) => path.vertices[0])).toEqual([
      { x: 0, y: 0 },
      { x: 20, y: 20 },
    ])
  })
})
