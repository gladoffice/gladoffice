// SPDX-License-Identifier: MIT
/**
 * Lets a Node tool import the editor's TypeScript modules: Node strips their types, and
 * this hook resolves their extensionless relative imports (`./effects`) to `.ts` files.
 * Import it before the modules that need it (a dynamic `import()` after this one).
 */
import Module from 'node:module'

Module.registerHooks({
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
  // a class that declares its fields in its constructor (the sound kits) has more than types to
  // strip, which Node refuses by itself
  load(url, context, next) {
    const loaded = next(url, context)
    if (loaded.format !== 'module-typescript') return loaded
    const source = String(loaded.source)
    try {
      Module.stripTypeScriptTypes(source)
      return loaded
    } catch {
      return {
        ...loaded,
        format: 'module',
        source: Module.stripTypeScriptTypes(source, { mode: 'transform' }),
      }
    }
  },
})
