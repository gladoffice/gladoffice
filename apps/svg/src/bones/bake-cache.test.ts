// SPDX-License-Identifier: Apache-2.0
// The bake measures each part's box once unless the part's own drawing is animated
// (docs/spec/svg-bones.md, Save and export).
import { expect, it, vi } from 'vitest'
import { createPath } from '../model/factories'
import { boneAnimation } from './bake'
import { bone, boneTrack, makeProject, rect } from './testing'

const boxes = vi.hoisted(() => ({ count: 0 }))

vi.mock('../model/geometry', async (importOriginal) => {
  const original = await importOriginal<typeof import('../model/geometry')>()
  return {
    ...original,
    getNodeOwnBBox: (...args: Parameters<typeof original.getNodeOwnBBox>) => {
      boxes.count += 1
      return original.getNodeOwnBBox(...args)
    },
  }
})

it('an unrelated opacity track does not make the bake measure a still part every frame (review 2026-12-05)', () => {
  const path = {
    ...createPath({ id: 'still', name: 'still', d: 'M 0 0 L 10 0 L 10 10 Z' }),
    boneId: 'arm',
  }
  const project = {
    ...makeProject({
      bones: [bone('arm', null, 0, 0, 0, 100), bone('aim', null, 100, 0)],
      nodes: [path as ReturnType<typeof rect>, rect('other', { x: 300 })],
      tracks: [
        boneTrack('aim', 'y', [
          [0, 0],
          [10_000, 0],
        ]),
      ],
      ik: [{ id: 'ik', name: 'arm', boneIds: ['arm'], targetId: 'aim', bend: 1 }],
    }),
    fps: 30,
    duration: 10_000,
  }
  project.tracks.push({
    id: 'fade',
    nodeId: 'other',
    property: 'opacity',
    keyframes: [
      { id: 'f0', time: 0, value: 1, easing: { kind: 'linear' } },
      { id: 'f1', time: 10_000, value: 0, easing: { kind: 'linear' } },
    ],
  })
  boxes.count = 0
  expect(boneAnimation(project, 'arm', { fps: 30, durationMs: 10_000 }).kind).toBe('baked')
  expect(boxes.count).toBeLessThanOrEqual(2)
})
