// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
// docs/spec/docs-model3d.md, Laziness and budgets: Docs' eager modules import nothing of
// three.js or the 3D core (its plain-number `./embed` included); those load when a document
// with a 3D picture is shown, or a model is inserted, turned or drawn.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const repo = fileURLToPath(new URL('../../../', import.meta.url))
/** what loads on use: three.js, core, the stale check, the 3D ops, passes, actions and tab group */
const LAZY =
  /^(three|@gladoffice\/scene3d-core|@gladoffice\/docs-core\/model3d\/(?:docx|poster|lazy))|model3d-actions|Model3dTurn|PictureTab3d|\/model3d\/(?:docx|poster|lazy)|^\.\/(?:docx|poster|model3d-ops|lazy)$/
/** Docs' 3D modules at rest: in its first open, with the Picture tab and the op catalog */
const AT_REST = [
  'packages/docs-core/src/model3d/picture.ts',
  'packages/docs-core/src/ai/model3d-op-catalog.ts',
  'packages/docs-core/src/ai/ops.ts',
  'packages/docs-core/src/ai/tools.ts',
  'packages/docs-core/src/editor/extensions.ts',
  'packages/docs-core/src/editor/extensions/pictures.ts',
  'packages/docs-core/src/editor/extensions/protected-node.ts',
  'apps/docs/src/renderer/model3d-open.ts',
  'apps/docs/src/renderer/document-controller.svelte.ts',
  'apps/docs/src/renderer/document-editor.svelte.ts',
  'apps/docs/src/web-svelte/model3d-pick.ts',
  'apps/docs/src/web-svelte/PictureTab.svelte',
  'apps/docs/src/web-svelte/Ribbon.svelte',
  'apps/docs/src/web-svelte/Insert.svelte',
  'apps/docs/src/web-svelte/model3d-load.ts',
]

/** the modules that are themselves loaded on use */
const ON_USE = new Set([
  'packages/docs-core/src/model3d/docx.ts',
  'packages/docs-core/src/model3d/poster.ts',
  'packages/docs-core/src/model3d/lazy.ts',
  'packages/docs-core/src/ai/model3d-ops.ts',
  'apps/docs/src/web-svelte/PictureTab3d.svelte',
  'apps/docs/src/web-svelte/model3d-actions.ts',
  'apps/docs/src/renderer/model3d-draw.ts',
  'apps/docs/src/web-svelte/Model3dTurn.svelte',
])

/** static imports and re-exports of `text`, without type-only ones: `import(…)` is on use */
const staticImports = (text: string) =>
  [
    ...text.matchAll(/^\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gm),
  ].map((m) => m[1]!)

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
      for (const from of staticImports(readFileSync(file, 'utf8')))
        if (LAZY.test(from)) offenders.push(`${rel} imports ${from}`)
    }
    expect(all.some((f) => f.endsWith(join('model3d', 'picture.ts')))).toBe(true)
    expect(offenders).toEqual([])
  })

  it("Docs' 3D picture at rest imports nothing of core", () => {
    const found: string[] = []
    for (const rel of AT_REST)
      for (const from of staticImports(readFileSync(join(repo, rel), 'utf8')))
        if (LAZY.test(from)) found.push(`${rel}: ${from}`)
    expect(found).toEqual([])
  })
})
