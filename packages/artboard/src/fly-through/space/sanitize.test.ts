// SPDX-License-Identifier: Apache-2.0
// Reading space fly-throughs (docs/spec/fly-through.md, 9.1).
import { bytesToDataUrl } from '@gladoffice/platform/base64'
import { describe, expect, it } from 'vitest'
import { rekeyFlyThrough, sanitizeFlyThrough } from '../sanitize'
import type { SpaceFlyThrough } from '../../types-fly-through'

const pose = { at: [0, 0, 0] }
const longName = 'n'.repeat(300)

function glb(buffers: object[], binLength = 0): string {
  const json = JSON.stringify({ asset: { version: '2.0' }, buffers })
  const padded = json.padEnd(Math.ceil(json.length / 4) * 4, ' ')
  const binStart = 20 + padded.length
  const bytes = new Uint8Array(binStart + (binLength ? 8 + binLength : 0))
  const view = new DataView(bytes.buffer)
  for (const [i, n] of [0x46546c67, 2, bytes.length, padded.length, 0x4e4f534a].entries())
    view.setUint32(i * 4, n, true)
  bytes.set(new TextEncoder().encode(padded), 20)
  if (binLength) {
    view.setUint32(binStart, binLength, true)
    view.setUint32(binStart + 4, 0x004e4942, true)
  }
  return bytesToDataUrl(bytes, 'model/gltf-binary')
}

describe('space fly-throughs in the reader', () => {
  it('sanitizeSpace clamps numbers, drops stray poses and keeps unknown values', () => {
    const raw = {
      kind: 'space',
      seed: -7.2,
      follow: 90,
      show: '  behind  ',
      stops: {
        a: {
          duration: 20,
          board: { at: [1e8, -1e8, 2], turn: [-4000, 0, 4000], scale: -1 },
          view: { eye: [1, 2, 3], target: [0, 0, -1e8], fov: 1, roll: -4000 },
          globe: { lat: -100, lon: 190, alt: 1e8, name: longName },
        },
        b: {
          board: { at: [0, Infinity, 0] },
          view: { eye: [1, 2, 3], target: [0, 0] },
          globe: { lat: 20, lon: 'east' },
        },
        gone: { board: pose },
      },
      objects: [
        {
          id: 'one',
          body: 'planet-x',
          name: longName,
          pose: { ...pose, turn: [0, '0', 0], scale: 105 },
          spin: 4000,
          poses: { a: { ...pose, motion: 'orbit' }, b: { at: [NaN, 0, 0] }, gone: pose },
        },
        { id: 'one', body: 'sun', pose },
        { id: 'broken', body: 'moon', pose: { at: [undefined, 0, 0] } },
        { id: 'missing', pose },
      ],
      environment: {
        sky: 'aurora',
        theme: 'purple',
        stars: 2,
        field: { exposure: 100, layers: [{ kind: 'glow' }] },
        fog: { near: -2, far: 1e8, color: 'chartreuse' },
        clouds: [
          { kind: 'plumes', count: 9000, spread: [1e8, 2, 3], at: [0, 0], color: 'x'.repeat(65) },
          { kind: 'puffs', count: -1, at: [0, 0, 0], color: 'mintcream' },
          { kind: 4 },
        ],
        light: { sun: [0, -1e8, 1], intensity: 11 },
      },
    }
    const flyThrough = sanitizeFlyThrough(raw, [{ id: 'a' }, { id: 'b' }])
    expect(flyThrough).toStrictEqual({
      kind: 'space',
      seed: 7,
      follow: 30,
      show: '  behind  ',
      stops: {
        a: {
          duration: 300,
          board: { at: [1e7, -1e7, 2], turn: [-3600, 0, 3600], scale: 0.01 },
          view: { eye: [1, 2, 3], target: [0, 0, -1e7], fov: 10, roll: -3600 },
          globe: { lat: -90, lon: -170, alt: 1e7, name: longName.slice(0, 256) },
        },
        b: {},
      },
      objects: [
        {
          id: 'one',
          body: 'planet-x',
          name: longName.slice(0, 256),
          pose: { ...pose, scale: 100 },
          spin: 3600,
          poses: { a: { ...pose, motion: 'orbit' } },
        },
      ],
      environment: {
        sky: 'aurora',
        theme: 'purple',
        stars: 1,
        field: { exposure: 8, layers: [{ kind: 'glow' }] },
        fog: { near: 0, far: 1e7, color: 'chartreuse' },
        clouds: [
          { kind: 'plumes', count: 5000, spread: [1e7, 2, 3] },
          { kind: 'puffs', count: 1, at: [0, 0, 0], color: 'mintcream' },
        ],
        light: { sun: [0, -1e7, 1], intensity: 10 },
      },
    })
    const unbound = sanitizeFlyThrough(raw) as SpaceFlyThrough
    expect(unbound.objects![0]!.poses).toHaveProperty('gone', pose)
  })

  it("sanitizeSpace keeps an object's orbit flag", () => {
    const pose = { at: [0, 0, 0] }
    const flyThrough = sanitizeFlyThrough({
      kind: 'space',
      objects: [
        { id: 'mars', body: 'mars', pose, orbit: true },
        { id: 'venus', body: 'venus', pose, orbit: 'yes' },
        { id: 'sun', body: 'sun', pose, orbit: false },
      ],
    }) as SpaceFlyThrough
    expect(flyThrough.objects!.map((o) => o.orbit)).toEqual([true, undefined, undefined])
  })

  it('omits empty space fields, keeps null fog and caps clouds and objects', () => {
    expect(
      sanitizeFlyThrough({
        kind: 'space',
        objects: [],
        environment: { fog: { near: 20, far: 10 } },
      }),
    ).toStrictEqual({ kind: 'space' })
    expect(sanitizeFlyThrough({ kind: 'space', environment: { fog: null } })).toStrictEqual({
      kind: 'space',
      environment: { fog: null },
    })
    const objects = Array.from({ length: 25 }, (_, i) => ({ id: String(i), body: 'sun', pose }))
    const clouds = Array.from({ length: 9 }, (_, i) => ({ kind: 'puffs', count: i + 1 }))
    expect(sanitizeFlyThrough({ kind: 'space', objects, environment: { clouds } })).toStrictEqual({
      kind: 'space',
      objects: objects.slice(0, 24),
      environment: { clouds: clouds.slice(0, 8) },
    })
  })

  it('keeps self-contained GLB objects within the shared character limit', () => {
    const length = 12 * 1024 * 1024
    const src = glb([{ byteLength: length }], length)
    const flyThrough = sanitizeFlyThrough({
      kind: 'space',
      objects: [
        { id: 'remote', src: 'https://example.com/model.glb', body: 'earth', pose },
        { id: 'external', src: glb([{ byteLength: 8, uri: 'mesh.bin' }]), pose },
        { id: 'both', src, body: 'earth', pose },
        { id: 'first', src, pose, bounds: { center: [0, 0], radius: 2 } },
        { id: 'second', src, pose },
        { id: 'body', body: 'sun', pose },
      ],
    }) as SpaceFlyThrough | null
    expect(flyThrough?.objects?.map(({ id }) => id)).toEqual(['first', 'body'])
    expect(flyThrough!.objects![0]!.bounds).toEqual({ center: [0, 0, 0], radius: 1 })
  })

  it('rekeys space object poses with the stops and drops unmapped poses', () => {
    const flyThrough: SpaceFlyThrough = {
      kind: 'space',
      stops: { a: { board: { at: [1, 2, 3] } } },
      objects: [
        {
          id: 'moon',
          body: 'moon',
          pose: { at: [0, 0, 0] },
          poses: { a: { at: [1, 0, 0] }, b: { at: [2, 0, 0] } },
        },
      ],
    }
    const copy = rekeyFlyThrough(flyThrough, new Map([['a', 'c']])) as SpaceFlyThrough
    expect(copy.stops).toEqual({ c: flyThrough.stops!.a })
    expect(copy.objects![0]!.poses).toEqual({ c: { at: [1, 0, 0] } })
    expect(Object.keys(flyThrough.objects![0]!.poses!)).toEqual(['a', 'b'])
  })
})
