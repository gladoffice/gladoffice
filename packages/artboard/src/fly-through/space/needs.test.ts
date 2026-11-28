// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { flyThroughRuntime } from './needs'

describe('space runtimes', () => {
  it('the space runtime is fly-through-space.js without WebGL and fly-through-space-3d.js with it', () => {
    expect(flyThroughRuntime({ kind: 'space' })).toBe('space')
    expect(flyThroughRuntime({ kind: 'space', environment: { theme: 'night' } })).toBe('space')
    expect(flyThroughRuntime({ kind: 'space', environment: { stars: 0.5 } })).toBe('space-3d')
    expect(flyThroughRuntime({ kind: 'space', environment: { sky: 'day' } })).toBe('space-3d')
    expect(
      flyThroughRuntime({
        kind: 'space',
        objects: [{ id: 'm', body: 'moon', pose: { at: [0, 0, 0] } }],
      }),
    ).toBe('space-3d')
    expect(flyThroughRuntime({ kind: 'road', theme: 'neon' })).toBe('road')
  })
})
