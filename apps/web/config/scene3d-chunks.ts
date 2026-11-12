// SPDX-License-Identifier: Apache-2.0
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

/**
 * The 3D editor's first open in few requests (docs/spec/scene3d.md, Budgets). Left alone,
 * Rollup cuts what the editor shares with the 3D viewer and the 3D element into one chunk
 * per sharing pattern, and every Lucide icon the toolbar shares with another kind into a
 * chunk of its own: some 20 requests of a few hundred bytes each. Two groups instead:
 *
 * - `three`: three.js with the glTF loader, the orbit controls and core's `./io` and
 *   `./view` modules the editor and the viewer open with (never the decoders, the
 *   exporters, the gizmo or the edit overlay, which load on use);
 * - `scene3d-icons`: the icons of the editor's opening panels (the `.svelte` files at the
 *   top of `apps/scene3d/src`), read from their imports, so a new icon joins by itself.
 *   A kind that shares one of them loads the group, a few KiB, instead of single icons.
 */
const threeOpening = new RegExp(
  [
    /\/node_modules\/three\/build\//,
    /\/node_modules\/three\/examples\/jsm\/(?:loaders\/(?:GLTF|OBJ|STL)Loader|controls\/OrbitControls|utils\/(?:BufferGeometry|Skeleton)Utils)\.js$/,
    /\/packages\/scene3d-core\/src\/io\/(?:load|gltf|pictures|dispose|stats|save)\.ts$/,
    /\/packages\/scene3d-core\/src\/view\/(?:scene-view|pick|rig)\.ts$/,
  ]
    .map((pattern) => pattern.source)
    .join('|'),
)

/** Lucide's export names to its icon files, from its ES module index. */
export function lucideFiles(index: string): Map<string, string> {
  const files = new Map<string, string>()
  for (const [, names, file] of index.matchAll(
    /export \{([^}]*)\} from '\.\/icons\/([\w-]+)\.mjs'/g,
  ))
    for (const [, name] of names!.matchAll(/default as (\w+)/g)) files.set(name!, file!)
  return files
}

/** The icon names a Svelte or TS source imports from 'lucide'. */
export function lucideImports(source: string): string[] {
  return [...source.matchAll(/import\s*\{([^}]*)\}\s*from\s*'lucide'/g)].flatMap(([, list]) =>
    list!
      .split(',')
      .map((name) => name.trim().split(/\s+as\s+/)[0]!)
      .filter(Boolean),
  )
}

/** The chunk namer for the 3D groups; undefined leaves a module to Rollup. */
export function scene3dChunks(repoRoot: string): (id: string) => string | undefined {
  const lucide = lucideFiles(
    readFileSync(join(repoRoot, 'node_modules/lucide/dist/esm/lucide.mjs'), 'utf8'),
  )
  const app = join(repoRoot, 'apps/scene3d/src')
  const icons = new Set<string>()
  for (const file of readdirSync(app).filter((name) => name.endsWith('.svelte')))
    for (const name of lucideImports(readFileSync(join(app, file), 'utf8'))) {
      const icon = lucide.get(name)
      if (icon) icons.add(`/node_modules/lucide/dist/esm/icons/${icon}.mjs`)
    }
  return (id) => {
    const path = id.replaceAll('\\', '/')
    if (threeOpening.test(path)) return 'three'
    for (const icon of icons) if (path.endsWith(icon)) return 'scene3d-icons'
    return undefined
  }
}
