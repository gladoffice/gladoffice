// SPDX-License-Identifier: MIT
/**
 * Lets a Node tool import the editor's TypeScript modules: Node strips their types, and
 * this hook resolves their extensionless relative imports (`./effects`) to `.ts` files.
 * Import it before the modules that need it (a dynamic `import()` after this one).
 */
import { registerHooks } from 'node:module'

registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context)
    } catch (error) {
      const relative = /^\.\.?\//.test(specifier) && !/\.[cm]?[jt]s$/.test(specifier)
      if (!relative || !context.parentURL?.endsWith('.ts')) throw error
      for (const tail of ['.ts', '/index.ts'])
        try {
          return next(specifier + tail, context)
        } catch {
          // the next candidate
        }
      throw error
    }
  },
})
