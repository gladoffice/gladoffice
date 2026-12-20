// SPDX-License-Identifier: Apache-2.0
// The CLI's office page (esbuild, split chunks) entered the editor's modules at the lazy
// run-picture modules, which reach pictures.ts before the extensions index; the index then ran
// before pictures.ts had finished and its list held an undefined extension.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it, vi } from 'vitest'

it('the editor extensions load when the run-picture modules are imported first', async () => {
  await import('../src/editor/extensions/run-picture-handles')
  await import('../src/editor/extensions/run-picture-move')
  const { editorExtensions } = await import('../src/editor/extensions')
  expect(editorExtensions.every(Boolean)).toBe(true)
})

// the text box list once held the run-picture extension itself, so entering at the plugin ran
// that list while the plugin's module was still loading ("reading 'extend'")
it('the editor and sub-editor extensions load when the run-picture plugin is imported first', async () => {
  vi.resetModules()
  await import('../src/editor/extensions/run-picture-plugin')
  const { editorExtensions, textboxSubExtensions } = await import('../src/editor/extensions')
  const { hfSubExtensions } = await import('../src/editor/hf-editor')
  expect([...editorExtensions, ...textboxSubExtensions, ...hfSubExtensions].every(Boolean)).toBe(
    true,
  )
})

// Docs' test helper loads every lazy part at once (apps/docs tests/helpers/lazy-parts.ts): on CI
// the find bar's path reached the index while another path was inside pictures.ts, and the list
// held an undefined extension. Vite's module runner hands a module that sits in an import cycle
// to a second, concurrent importer unfinished, so no module the index takes an extension from
// may sit in one, whichever path enters first.
const src = join(dirname(fileURLToPath(import.meta.url)), '../src')
const valueImport =
  /^(?:import|export)\s+(?!type\b)(?:([^'";]*?)\s+from\s+)?['"](\.{1,2}\/[^'"]+)['"]/gm
const resolveModule = (from: string, spec: string) =>
  [`${spec}.ts`, `${spec}/index.ts`, spec]
    .map((p) => join(dirname(from), p))
    .find((p) => p.endsWith('.ts') && existsSync(p))
const imports = (file: string) =>
  [...readFileSync(file, 'utf8').matchAll(valueImport)]
    // `import { type A, type B }` is erased
    .filter(
      ([, names]) => !names || !/^\{[^}]*\}$/.test(names) || /[{,]\s*(?!type\b)\w/.test(names),
    )
    .map(([, , spec]) => resolveModule(file, spec))
    .filter((p): p is string => !!p)
const reaches = (from: string, to: string, seen = new Set<string>()): boolean =>
  imports(from).some(
    (next) => next === to || (!seen.has(next) && (seen.add(next), reaches(next, to, seen))),
  )

it('no module the editor extensions come from sits in an import cycle', () => {
  // the index's list and the header and footer editor's list (hfSubExtensions)
  const lists = ['editor/extensions.ts', 'editor/hf-editor.ts'].map((file) => join(src, file))
  const inCycle = [...new Set(lists.flatMap(imports))]
    .filter((module) => reaches(module, module))
    .map((module) => relative(src, module))
  expect(inCycle).toEqual([])
})
