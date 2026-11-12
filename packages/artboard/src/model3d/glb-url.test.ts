// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { GLB_DATA_URL as core } from '@gladoffice/scene3d-core/embed'
import { GLB_DATA_URL } from './glb-url'

it("the .glad schema's GLB data URL pattern is the core's", () => {
  expect(GLB_DATA_URL.source).toBe(core.source)
  expect(GLB_DATA_URL.flags).toBe(core.flags)
})
