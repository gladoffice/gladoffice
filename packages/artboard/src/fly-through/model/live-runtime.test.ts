// SPDX-License-Identifier: Apache-2.0
// The 3D object's live view is in the exported page's fly-through runtime (docs/spec/fly-through.md,
// 5 and 9.8): it is the space engine's WebGL part, which reads the GLB with three's plain
// GLTFLoader, as the website 3D viewer does, so the runtime carries no DRACO, KTX2 or meshopt
// decoder (their files are never written there); a compressed model shows its posters.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const importsOf = (text: string) =>
  [...text.matchAll(/^import\s[^;]*?from\s+'([^']+)'/gm)].map((m) => m[1])

it("the live view reads the model with three's plain GLTFLoader and no decoder", () => {
  const live = readFileSync(join(__dirname, 'live.ts'), 'utf8')
  expect(importsOf(live)).toContain('../space/webgl')
  const text = readFileSync(join(__dirname, '../space/webgl.ts'), 'utf8')
  const imports = importsOf(text)
  expect(imports).toContain('three/examples/jsm/loaders/GLTFLoader.js')
  // core's reader (`./io`) and the poster's drawing (`./embed/draw`, which holds that reader)
  // bring the decoders with them
  for (const t of [live, text])
    expect(importsOf(t).filter((i) => /scene3d-core\/(?:io|embed\/draw)$/.test(i!))).toEqual([])
  expect(text).not.toMatch(/DRACOLoader|KTX2Loader|MeshoptDecoder/)
})
