// SPDX-License-Identifier: MIT
// Scenery stays level (docs/spec/motion/checker.md, Scenery stays level).
import { describe, expect, it } from 'vitest'
import { cameraProblems, isCamera, levelCameras } from './level-cameras.mjs'
import { levelCamerasText } from './level-cameras-text.mjs'

const cam = (id, kf, children) => ({
  id,
  type: 'group',
  x: 0,
  y: 0,
  width: 1920,
  height: 1080,
  animation: { effect: 'keyframes', duration: 3000, params: { kf: JSON.stringify(kf) } },
  ...(children ? { children } : {}),
})
const page = (...els) => ({ id: 't', pages: [{ elements: els }] })
const kfOf = (el) => JSON.parse(el.animation.params.kf)
const layer = (assetId) => ({ id: 'l', type: 'group', assetId, children: [] })

describe('scenery stays level', () => {
  it('a camera that turns a little at any moment is levelled and nothing else moves', () => {
    const c = cam('cam1', [
      { offset: 0, x: -705, y: -90, scale: 1.5, rotate: 1.5 },
      { offset: 0.2, x: -705, y: -90, scale: 1.5, rotate: 1.5, ease: 'glide' },
      { offset: 0.6, x: -729, y: -113, scale: 1.62, rotate: 0 },
      { offset: 1, x: -496, y: -217, scale: 1.55, rotate: 2 },
    ])
    const before = kfOf(c)
    expect(levelCameras(page(c))).toBe(1)
    const after = kfOf(c)
    expect(after.map((k) => k.rotate)).toEqual([0, 0, 0, 0])
    expect(after.map(({ rotate: _rotate, ...k }) => k)).toEqual(
      before.map(({ rotate: _rotate, ...k }) => k),
    )
  })

  it('a room that turns a little is levelled', () => {
    const room = cam(
      'rm4',
      [
        { offset: 0, rotate: 0 },
        { offset: 0.5, rotate: -2 },
        { offset: 1, rotate: -2.5 },
      ],
      [layer('buildings-kitchen-layer-back-flat-cut')],
    )
    expect(levelCameras(page(room))).toBe(1)
    expect(kfOf(room).map((k) => k.rotate)).toEqual([0, 0, 0])
  })

  it('a spin, a shake, a level camera and a group that is no scenery are kept', () => {
    const spin = cam('cam4', [
      { offset: 0, rotate: -90 },
      { offset: 0.5, rotate: 2 },
      { offset: 1, rotate: 0 },
    ])
    const shake = cam('cam5', [
      { offset: 0, rotate: 0 },
      { offset: 0.2, rotate: 2 },
      { offset: 0.4, rotate: -2 },
      { offset: 0.6, rotate: 2 },
      { offset: 0.8, rotate: -2 },
      { offset: 1, rotate: 0 },
    ])
    const level = cam('a-cam', [
      { offset: 0, rotate: 0, x: 10 },
      { offset: 1, rotate: 0, x: 0 },
    ])
    const other = cam(
      'crown',
      [
        { offset: 0, rotate: 2 },
        { offset: 1, rotate: 0 },
      ],
      [layer('people-chef-flat-cut')],
    )
    expect(levelCameras(page(spin, shake, level, other))).toBe(0)
  })

  it('a shake or a spin that ends turned a little ends level, the rest kept', () => {
    const shake = cam('s1-cam', [
      { offset: 0, x: 0, rotate: 0 },
      { offset: 0.2, x: 14, rotate: 0.6 },
      { offset: 0.4, x: -8, rotate: -0.4 },
      { offset: 0.6, x: 10, rotate: 0.3 },
      { offset: 0.8, x: -12, rotate: -0.5 },
      { offset: 1, x: 0, y: -66, scale: 2.2, rotate: 2.8 },
    ])
    const spin = cam('cam4', [
      { offset: 0, rotate: -90 },
      { offset: 1, rotate: -3 },
    ])
    const big = cam('cam6', [
      { offset: 0, rotate: 0 },
      { offset: 1, rotate: 360 },
    ])
    const before = kfOf(shake)
    expect(levelCameras(page(shake, spin, big))).toBe(2)
    expect(kfOf(shake).map((k) => k.rotate)).toEqual([0, 0.6, -0.4, 0.3, -0.5, 0])
    expect(kfOf(shake).map(({ rotate: _rotate, ...k }) => k)).toEqual(
      before.map(({ rotate: _rotate, ...k }) => k),
    )
    expect(kfOf(spin).map((k) => k.rotate)).toEqual([-90, 0])
    expect(kfOf(big).map((k) => k.rotate)).toEqual([0, 360])
  })

  it('the camera ids', () => {
    const ids = ['cam1', 'a-cam', 'p2-cam', 's4cam', 'c1cam', 'ecam', 'camE', 'cam5a']
    for (const id of ids) expect(isCamera({ type: 'group', id }), id).toBe(true)
    for (const id of ['webcam', 'camera-1', 'camp', 'camps', 'home-camera'])
      expect(isCamera({ type: 'group', id }), id).toBe(false)
  })

  it('the validator refuses a camera that turns a little', () => {
    const t = page(
      cam('p1-cam', [
        { offset: 0, rotate: 0 },
        { offset: 1, rotate: -2 },
      ]),
    )
    expect(cameraProblems(t)).toHaveLength(1)
    expect(cameraProblems(t)[0]).toContain('camera p1-cam')
  })
})

describe('the level-cameras writer', () => {
  it('the writer levels only the matched motions, by path, strings and arrays', () => {
    const kf = [
      { offset: 0, rotate: 2 },
      { offset: 1, rotate: 3 },
    ]
    const logo = { ...cam('logo', kf), children: [{ id: 'mark', type: 'text' }] }
    const arrayCam = cam('cam2', kf)
    arrayCam.animation = { effect: 'keyframes', duration: 3000, params: { kf } }
    const text = JSON.stringify(page(cam('cam1', kf), logo, arrayCam), null, 2)
    const { text: out, ids } = levelCamerasText(text)
    expect(ids).toEqual(['cam1', 'cam2'])
    const [c1, lg, c2] = JSON.parse(out).pages[0].elements
    expect(kfOf(c1).map((k) => k.rotate)).toEqual([0, 0])
    expect(kfOf(lg).map((k) => k.rotate)).toEqual([2, 3])
    expect(c2.animation.params.kf.map((k) => k.rotate)).toEqual([0, 0])
    expect(levelCamerasText(out)).toEqual({ text: out, ids: [] })
  })
})
