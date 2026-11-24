// SPDX-License-Identifier: Apache-2.0
/**
 * The functions the editor's other formula engine knows (tools/sheets-fidelity/README.md): the
 * grid computes with Univer's engine, the CLI and the recalculation overlay with IronCalc, so a
 * function IronCalc lacks is a gap of the editor only if Univer lacks it too. Univer's function
 * lists (`functionMath`, `functionText`…: `[class, name]` pairs) are read from the package of
 * apps/sheets, which is where the editor takes it from.
 */
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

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
