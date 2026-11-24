// SPDX-License-Identifier: Apache-2.0
/**
 * The functions the editor's other formula engine knows (tools/sheets-fidelity/README.md): the
 * grid computes with Univer's engine, the CLI and the recalculation overlay with IronCalc, so a
 * function IronCalc lacks is a gap of the editor only if Univer lacks it too. Univer's function
 * lists (`functionMath`, `functionText`…: `[class, name]` pairs) are read from the package of
 * apps/sheets, which is where the editor takes it from.
 */
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../..')

/** Fonts, pictures, styles and Svelte components the editor's modules import for the screen; the engine never runs them. */
const STUB_ASSETS = {
  name: 'stub-assets',
  setup(b) {
    b.onResolve(
      { filter: /\.(svelte|woff2?|png|svg|css|webp|jpe?g|gif|wasm)(\?.*)?$/ },
      (args) => ({
        path: args.path,
        namespace: 'stub',
      }),
    )
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
      contents: 'export default {}',
      loader: 'js',
    }))
  },
}

/**
 * Bundles `univer-editor.mjs` (the editor's formula engine and display rules, with the editor's own
 * modules) into `file`, one ES module Node can import: Univer's packages need the bundler's
 * CommonJS interop (`opentype.js`), which Node's own ES module loader does not give them.
 */
export async function buildEditorBundle(file) {
  mkdirSync(dirname(file), { recursive: true })
  await build({
    entryPoints: [join(HERE, 'univer-editor.mjs')],
    outfile: file,
    bundle: true,
    platform: 'node',
    format: 'esm',
    banner: {
      js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url); const __noGlob = () => ({});',
    },
    plugins: [STUB_ASSETS],
    // Vite's glob imports load the editor's language files; the engine reads no text of them
    define: { 'import.meta.glob': '__noGlob' },
    logLevel: 'error',
  })
}

/** The names of every function Univer's formula engine registers, upper case; null when its package cannot be loaded. */
export async function univerFunctionNames() {
  try {
    const require = createRequire(join(ROOT, 'apps/sheets/package.json'))
    const engine = await import(pathToFileURL(require.resolve('@univerjs/engine-formula')).href)
    const names = new Set()
    for (const [key, list] of Object.entries(engine))
      if (/^function[A-Z]/.test(key) && Array.isArray(list))
        for (const entry of list)
          if (Array.isArray(entry) && typeof entry[1] === 'string')
            names.add(entry[1].toUpperCase())
    return names.size ? names : null
  } catch {
    return null
  }
}
