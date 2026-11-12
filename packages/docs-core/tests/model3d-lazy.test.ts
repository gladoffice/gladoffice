// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
// docs/spec/docs-model3d.md, Laziness and budgets: Docs' eager modules import nothing of
// three.js or the 3D core's drawing; those load when a model is inserted, turned or drawn.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const repo = fileURLToPath(new URL('../../../', import.meta.url))
/** what loads on use: three.js, core but its plain-number `./embed`, the 3D passes and actions */
const LAZY =
  /^(three|@gladoffice\/scene3d-core(?!\/embed$)|@gladoffice\/docs-core\/model3d\/docx)|model3d-actions|Model3dTurn|\/model3d\/docx/
/** the modules that are themselves loaded on use */
const ON_USE = new Set([
  'packages/docs-core/src/model3d/docx.ts',
  'apps/docs/src/web-svelte/model3d-actions.ts',
  'apps/docs/src/web-svelte/Model3dTurn.svelte',
])

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) files(path, out)
    else if (/\.(ts|svelte)$/.test(name) && !/\.test\.ts$/.test(name)) out.push(path)
  }
  return out
}

describe('3D pictures are lazy', () => {
  it('Docs loads no 3D code until a model is inserted or turned', () => {
    const offenders: string[] = []
    const roots = ['packages/docs-core/src', 'apps/docs/src']
    const all = roots.flatMap((root) => files(join(repo, root)))
    for (const file of all) {
      const rel = relative(repo, file).replaceAll('\\', '/')
      if (ON_USE.has(rel)) continue
      const text = readFileSync(file, 'utf8')
      // static imports and re-exports only: `import(…)` is on use
      for (const m of text.matchAll(
        /^\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gm,
      ))
        if (LAZY.test(m[1]!)) offenders.push(`${rel} imports ${m[1]}`)
    }
    expect(all.some((f) => f.endsWith(join('model3d', 'picture.ts')))).toBe(true)
    expect(offenders).toEqual([])
  })
})
