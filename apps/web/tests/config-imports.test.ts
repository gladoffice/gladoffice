// SPDX-License-Identifier: Apache-2.0
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const appRoot = resolve(__dirname, '..')

/** the relative module a specifier names, as a file on disk */
function fileOf(from: string, specifier: string): string | undefined {
  const base = resolve(dirname(from), specifier)
  const candidates = [base, ...['.ts', '.mts', '.mjs', '.js', '/index.ts'].map((x) => base + x)]
  return candidates.find((path) => existsSync(path) && !path.endsWith('/'))
}

/** the value imports (not `import type`) of a source, with their specifiers */
function valueImports(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  const found: string[] = []
  for (const [, type, specifier] of code.matchAll(
    /\bimport\s+(type\s+)?(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g,
  ))
    if (!type) found.push(specifier!)
  for (const [, specifier] of code.matchAll(
    /\bexport\s+(?:\*|\{[^}]*\})\s+from\s+['"]([^'"]+)['"]/g,
  ))
    found.push(specifier!)
  return found
}

/** the file a bare @gladoffice/* specifier resolves to through its package `exports` */
function packageFileOf(specifier: string): string | undefined {
  const [scope, name, ...rest] = specifier.split('/')
  const dir = resolve(appRoot, '../../node_modules', scope!, name!)
  if (!existsSync(resolve(dir, 'package.json'))) return undefined
  const exports = JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf8')).exports ?? {}
  const target = exports[rest.length ? `./${rest.join('/')}` : '.']
  return typeof target === 'string' ? resolve(dir, target) : undefined
}

describe('the build configuration', () => {
  // Vite bundles the config with its relative imports but leaves packages to Node, which
  // cannot load a workspace package's TypeScript source: a bare @gladoffice/* import
  // reached from the config breaks every build at config load.
  it('reaches no bare @gladoffice/* import through its relative imports', () => {
    const seen = new Set<string>()
    const bare: string[] = []
    /** files Node loads itself (a package's plain-JavaScript export and what it imports) */
    const nodeLoaded = new Set<string>()
    const queue = [resolve(appRoot, 'vite.config.ts')]
    while (queue.length) {
      const file = queue.pop()!
      if (seen.has(file)) continue
      seen.add(file)
      for (const specifier of valueImports(readFileSync(file, 'utf8'))) {
        if (specifier.startsWith('@gladoffice/')) {
          // Node loads a package export that is plain JavaScript or JSON; only TypeScript sources break
          const target = packageFileOf(specifier)
          if (target?.endsWith('.json')) continue
          if (target && /\.m?js$/.test(target)) {
            nodeLoaded.add(target)
            queue.push(target)
          } else bare.push(`${file}: ${specifier}`)
        } else if (specifier.startsWith('.')) {
          const next = fileOf(file, specifier)
          if (!next || !/\.(?:ts|mts|mjs|js)$/.test(next)) continue
          if (nodeLoaded.has(file)) {
            if (/\.m?ts$/.test(next)) bare.push(`${file}: ${specifier}`)
            else nodeLoaded.add(next)
          }
          queue.push(next)
        }
      }
    }
    expect(seen.size).toBeGreaterThan(10)
    expect(bare).toEqual([])
  })
})
