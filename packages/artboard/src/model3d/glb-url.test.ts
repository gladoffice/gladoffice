// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { clampCamera as coreClamp, GLB_DATA_URL as core } from '@gladoffice/scene3d-core/embed'
import { clampCamera } from './glad'
import { GLB_DATA_URL } from './glb-url'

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
