// SPDX-License-Identifier: Apache-2.0
// The editor's static module graph, for the tests that keep parts out of its first chunk
// (test helper, never exported).
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** `apps/svg/src`, which the graph's paths are relative to. */
export const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

const STATIC_IMPORT = /^\s*(?:import|export)\s+(?!type\b)(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm

/**
 * The editor's modules a static import reaches from `entry` (dynamic imports are left out),
 * relative to `src`, with the package imports each of them makes (`packages`).
 */
export function staticGraph(entry: string): Set<string> & { packages: Set<string> } {
  const seen = new Set<string>()
  const packages = new Set<string>()
  const visit = (file: string) => {
    if (seen.has(file)) return
    seen.add(file)
    const source = readFileSync(file, 'utf8')
    for (const [, spec] of source.matchAll(STATIC_IMPORT)) {
      if (!spec!.startsWith('.')) {
        packages.add(spec!)
        continue
      }
      const base = resolve(dirname(file), spec!)
      const found = [base, `${base}.ts`, `${base}.svelte.ts`, join(base, 'index.ts')].find(
        (candidate) => existsSync(candidate) && !candidate.endsWith('/'),
      )
      if (found && /\.(ts|svelte)$/.test(found)) visit(found)
    }
  }
  visit(entry)
  return Object.assign(new Set([...seen].map((file) => relative(SRC, file))), { packages })
}
