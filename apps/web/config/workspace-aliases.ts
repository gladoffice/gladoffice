// SPDX-License-Identifier: Apache-2.0
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Alias } from 'vite'
import { repoRoot } from './build-env'

// Resolve every workspace export against this checkout rather than following a
// shared node_modules symlink into another worktree. Preserve browser conditions.
export function workspaceAliases(): Alias[] {
  const aliases: Alias[] = []
  const packages = resolve(repoRoot, 'packages')
  for (const directory of readdirSync(packages)) {
    const manifest = resolve(packages, directory, 'package.json')
    if (!existsSync(manifest)) continue
    const pkg = JSON.parse(readFileSync(manifest, 'utf8')) as {
      name: string
      exports?: Record<string, unknown> | string
    }
    const select = (entry: unknown): string | undefined => {
      if (typeof entry === 'string') return entry
      if (!entry || typeof entry !== 'object') return undefined
      const conditions = entry as Record<string, unknown>
      return select(conditions.browser) ?? select(conditions.import) ?? select(conditions.default)
    }
    const entries =
      typeof pkg.exports === 'string'
        ? { '.': pkg.exports }
        : (pkg.exports ?? { '.': './src/index.ts' })
    for (const [subpath, entry] of Object.entries(entries)) {
      const destination = select(entry)
      if (!destination) continue
      const source = `${pkg.name}${subpath === '.' ? '' : subpath.slice(1)}`
      if (source.includes('*')) {
        const escaped = source
          .split('*')
          .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
          .join('(.*)')
        aliases.push({
          find: new RegExp(`^${escaped}$`),
          replacement: resolve(packages, directory, destination).replace('*', '$1'),
        })
      } else aliases.push({ find: source, replacement: resolve(packages, directory, destination) })
    }
  }
  // Specific exports precede package roots (Vite string aliases match subpaths).
  const sorted = aliases.sort((a, b) => String(b.find).length - String(a.find).length)
  return sorted
}
