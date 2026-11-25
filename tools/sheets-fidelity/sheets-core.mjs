// SPDX-License-Identifier: Apache-2.0
/**
 * `@gladoffice/sheets-core/display-text` as Node runs it. The package is TypeScript source whose
 * own relative imports carry no extension (`./number-format`), as the bundlers and `tsc` read them;
 * Node's type stripping needs the `.ts`, so a resolve hook adds it for a TypeScript importer, and
 * the module loads only after the hook is in (a static import would resolve first).
 */
import { registerHooks } from 'node:module'

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context)
    } catch (error) {
      if (!/^\.\.?\//.test(specifier) || !context.parentURL?.endsWith('.ts')) throw error
      return nextResolve(`${specifier}.ts`, context)
    }
  },
})

export const { displayText, formatKind } = await import('@gladoffice/sheets-core/display-text')
