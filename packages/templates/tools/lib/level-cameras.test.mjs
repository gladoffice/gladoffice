// SPDX-License-Identifier: MIT
// Cameras start level (docs/spec/motion/checker.md, Cameras start level).
import { describe, expect, it } from 'vitest'
import { cameraProblems, levelCameras } from './level-cameras.mjs'

const cam = (id, kf) => ({
  id,
  type: 'group',
  x: 0,
  y: 0,
  width: 1920,
  height: 1080,
  animation: { effect: 'keyframes', duration: 3000, params: { kf: JSON.stringify(kf) } },
})
const page = (...els) => ({ id: 't', pages: [{ elements: els }] })
const kfOf = (el) => JSON.parse(el.animation.params.kf)

describe('cameras start level', () => {
  it('a camera that opens tilted is levelled and nothing else moves', () => {
    const c = cam('cam1', [
      { offset: 0, x: -705, y: -90, scale: 1.5, rotate: 1.5 },
      { offset: 0.2, x: -705, y: -90, scale: 1.5, rotate: 1.5, ease: 'glide' },
      { offset: 0.6, x: -729, y: -113, scale: 1.62, rotate: 0 },
      { offset: 1, x: -496, y: -217, scale: 1.55, rotate: 2 },
    ])
    const before = kfOf(c)
    expect(levelCameras(page(c))).toBe(1)
    const after = kfOf(c)
    expect(after.map((k) => k.rotate)).toEqual([0, 0, 0, 2])
    expect(after.map(({ rotate, ...k }) => k)).toEqual(before.map(({ rotate, ...k }) => k))
  })

  it('a spin, a camera that opens level and a group that is no camera are kept', () => {
    const spin = cam('cam4', [
      { offset: 0, rotate: -90 },
      { offset: 1, rotate: 0 },
    ])
    const level = cam('a-cam', [
      { offset: 0, rotate: 0 },
      { offset: 1, rotate: 3 },
    ])
    const other = cam('crown', [
      { offset: 0, rotate: 2 },
      { offset: 1, rotate: 0 },
    ])
    expect(levelCameras(page(spin, level, other))).toBe(0)
  })

  it('the validator refuses a camera that opens tilted', () => {
    const t = page(
      cam('p1-cam', [
        { offset: 0, rotate: -2 },
        { offset: 1, rotate: 0 },
      ]),
    )
    expect(cameraProblems(t)).toHaveLength(1)
    expect(cameraProblems(t)[0]).toContain('camera p1-cam')
  })
})
