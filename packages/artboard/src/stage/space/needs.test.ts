// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { stageRuntime } from './needs'

describe('space runtimes', () => {
  it('the space runtime is stage-space.js without WebGL and stage-space-3d.js with it', () => {
    expect(stageRuntime({ kind: 'space' })).toBe('space')
    expect(stageRuntime({ kind: 'space', environment: { theme: 'night' } })).toBe('space')
    expect(stageRuntime({ kind: 'space', environment: { stars: 0.5 } })).toBe('space-3d')
    expect(stageRuntime({ kind: 'space', environment: { sky: 'day' } })).toBe('space-3d')
    expect(
      stageRuntime({
        kind: 'space',
        objects: [{ id: 'm', body: 'moon', pose: { at: [0, 0, 0] } }],
      }),
    ).toBe('space-3d')
    expect(stageRuntime({ kind: 'road', theme: 'neon' })).toBe('road')
  })
})
