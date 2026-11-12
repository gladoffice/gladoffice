// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

/**
 * PowerPoint 365 3D models load their code on use (docs/spec/scene3d-embed.md, Budgets):
 * the deck's import, export and save reach `./model3d`, `./model3d-element` and core's
 * `am3d` only through `import()`, for a deck that holds a 3D model, so Slides' first open
 * holds none of it.
 */
it('the deck code reaches the 3D model code only through import()', () => {
  const found: string[] = []
  for (const file of ['import.ts', 'export.ts', 'save.ts', 'index.ts']) {
    const source = readFileSync(join(__dirname, '../src', file), 'utf8')
    for (const [, type, from] of source.matchAll(
      /\bimport\s+(type\s+)?(?:[^'"(]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    ))
      if (
        !type &&
        /^(?:\.\/model3d(?:-element|-camera)?|@gladoffice\/scene3d-core(?:\/.*)?)$/.test(from!)
      )
        found.push(`${file}: ${from}`)
  }
  expect(found).toEqual([])
})
