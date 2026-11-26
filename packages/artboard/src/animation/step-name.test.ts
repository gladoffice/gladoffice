// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import type { Keyframe } from './effects/keyframes'
import { stepName } from './step-name'

const custom = (...keys: Keyframe[]) =>
  stepName({
    effect: 'keyframes',
    params: { kf: JSON.stringify(keys) },
  })

it('a 3D turn step is named 3D turn, any other Custom motion', () => {
  expect(custom({ offset: 0, ry: -56 }).label).toBe('3D turn')
  expect(custom({ offset: 1, rx: 0, rotate: -22 }).label).toBe('Custom motion')
  expect(stepName({ effect: 'card-flip' })).toEqual({ kind: 'entrance', label: 'Card flip' })
})

it('its kind follows its opacity: Entrance, Exit or Emphasis', () => {
  const kind = (...opacity: number[]) =>
    custom(
      { offset: 0, rx: 20 },
      ...opacity.map((opacity, i) => ({ offset: (i + 1) / 5, opacity })),
      { offset: 1, rx: 0 },
    ).kind
  expect(kind(0.1, 1, 0.9)).toBe('entrance')
  expect(kind(0.9, 0.5, 0.1)).toBe('exit')
  expect(kind(0.2, 0.95)).toBe('emphasis')
  expect(kind(1)).toBe('emphasis')
  expect(kind()).toBe('emphasis')
  expect(custom({ offset: 0, opacity: 1 }, { offset: 1, opacity: 0 })).toEqual({
    kind: 'exit',
    label: 'Custom motion',
  })
})
