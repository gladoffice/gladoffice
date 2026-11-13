// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import {
  clampCamera as coreClamp,
  GLB_DATA_URL as core,
  glbBytes as coreBytes,
  modelMoves as coreMoves,
} from '@gladoffice/scene3d-core/embed'
import { clampCamera } from './glad'
import { GLB_DATA_URL } from './glb-url'
import { glbBytes, modelMoves } from './moves'

it("the .glad schema's GLB data URL pattern is the core's", () => {
  expect(GLB_DATA_URL.source).toBe(core.source)
  expect(GLB_DATA_URL.flags).toBe(core.flags)
})

it("the .glad reader's camera clamp is the core's", () => {
  for (const c of [
    { azimuth: 190, elevation: 95, distance: 0, fov: 1, target: [1, 2, 3] },
    { azimuth: -540, elevation: -100, distance: 1e9, fov: 200, target: [0, 0, 0] },
    { azimuth: 180, elevation: 10, distance: 5, fov: 45, target: [-1, 0, 1] },
    { azimuth: -180, elevation: 0, distance: 2, fov: 30, target: [0, 1, 0] },
  ] as const) {
    const camera = { ...c, target: [...c.target] as [number, number, number] }
    expect(clampCamera(camera)).toEqual(coreClamp(camera))
  }
})

/** a GLB of `json` as a data URL */
function glbUrl(json: string): string {
  const text = new TextEncoder().encode(json.padEnd(Math.ceil(json.length / 4) * 4, ' '))
  const bytes = new Uint8Array(20 + text.length)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, bytes.length, true)
  view.setUint32(12, text.length, true)
  view.setUint32(16, 0x4e4f534a, true)
  bytes.set(text, 20)
  return `data:model/gltf-binary;base64,${btoa(String.fromCharCode(...bytes))}`
}

const SPIN_12 = glbUrl('{"nodes":[{"extras":{"gdSpin":{"axis":"z","rpm":12,"rest":[0,0,0,1]}}}]}')
const SPIN_0 = glbUrl('{"nodes":[{"extras":{"gdSpin":{"axis":"z","rpm":0,"rest":[0,0,0,1]}}}]}')

it('a spinning group moves only when its speed is not 0', () => {
  expect(modelMoves(glbBytes(SPIN_12)!)).toBe(true)
  expect(modelMoves(glbBytes(SPIN_0)!)).toBe(false)
  expect(modelMoves(glbBytes(SPIN_0)!, 30)).toBe(true)
})

it("a video's at-rest test whether a 3D model moves is the core's", () => {
  for (const src of [
    glbUrl('{"asset":{"version":"2.0"}}'),
    glbUrl('{"asset":{"version":"2.0"},"animations":[{"channels":[]}]}'),
    glbUrl('{"animations":[]}'),
    // a spinning group moves at a speed other than 0 (scene3d.md, Spinning groups)
    SPIN_12,
    SPIN_0,
    glbUrl('{"nodes":[{"extras":{"gdSpin":{"axis":"z"}}}]}'),
    glbUrl(
      '{"nodes":[{"extras":{"gladoffice":{"kind":"recipe","recipe":{"parts":[{"group":[]}]}}}}]}',
    ),
    glbUrl('{"nodes":[null,{"extras":null}]}'),
    glbUrl('not json'),
    'data:model/gltf-binary;base64,AAAA',
    'data:image/png;base64,AAAA',
  ]) {
    expect(glbBytes(src)).toEqual(coreBytes(src))
    const bytes = glbBytes(src)
    if (!bytes) continue
    for (const turn of [undefined, 0, 30, -720, Number.NaN, Infinity])
      expect(modelMoves(bytes, turn), `${src.slice(-16)} ${turn}`).toBe(coreMoves(bytes, turn))
  }
})
