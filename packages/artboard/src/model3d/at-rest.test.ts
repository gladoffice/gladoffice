// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

/**
 * The 3D model element at rest (docs/spec/scene3d-embed.md, Budgets): the modules in
 * Design's and Slides' first open (the element's body and turn, its toolbar and Insert
 * entry, the `.glad` reader, the orbit state, the host) import nothing of core, the camera
 * maths, the GLB reader or the poster drawing; those load through `import()` on use.
 */
const atRest = [
  'Model3dBody.svelte',
  'Model3dOrbit.svelte',
  'Model3dControls.svelte',
  'InsertModel3d.svelte',
  'glad.ts',
  'glb-url.ts',
  'moves.ts',
  'host.ts',
  'ui.svelte.ts',
]
const onUse =
  /^(?:@gladoffice\/scene3d-core(?:\/.*)?|\.\/(?:camera|glb|poster|refresh|draw|live|insert|linked))$/

it('the 3D element at rest imports nothing of core', () => {
  const found: string[] = []
  for (const file of atRest) {
    const source = readFileSync(join(__dirname, file), 'utf8')
    for (const [, type, from] of source.matchAll(
      /\bimport\s+(type\s+)?(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    ))
      if (!type && onUse.test(from!)) found.push(`${file}: ${from}`)
    for (const [, from] of source.matchAll(
      /\bexport\s+(?:\*|\{[^}]*\})\s+from\s+['"]([^'"]+)['"]/g,
    ))
      if (onUse.test(from!)) found.push(`${file}: ${from}`)
  }
  expect(found).toEqual([])
})
