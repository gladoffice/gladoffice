// SPDX-License-Identifier: Apache-2.0
// The 3D object's live view is in the exported page's stage runtime (docs/spec/slides-stage.md,
// 5): it reads the GLB with three's plain GLTFLoader, as the website 3D viewer does, so the
// runtime carries no DRACO, KTX2 or meshopt decoder (their files are never written there); a
// compressed model shows its posters.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

it("the live view reads the model with three's plain GLTFLoader and no decoder", () => {
  const text = readFileSync(join(__dirname, 'live.ts'), 'utf8')
  const imports = [...text.matchAll(/^import\s[^;]*?from\s+'([^']+)'/gm)].map((m) => m[1])
  expect(imports).toContain('three/examples/jsm/loaders/GLTFLoader.js')
  // core's reader (`./io`) and the poster's drawing (`./embed/draw`, which holds that reader)
  // bring the decoders with them
  expect(imports.filter((i) => /scene3d-core\/(?:io|embed\/draw)$/.test(i!))).toEqual([])
  expect(text).not.toMatch(/DRACOLoader|KTX2Loader|MeshoptDecoder/)
})
