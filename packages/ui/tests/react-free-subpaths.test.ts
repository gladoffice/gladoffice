// SPDX-License-Identifier: Apache-2.0
// Svelte editors and packages/docs-core import @gladoffice/ui through its React-free
// subpaths; the root barrel exports React components. Every exported .ts and
// .svelte subpath, and everything it imports inside this package, must stay
// clear of React and of the barrel.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const pkg = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const barrel = join(pkg, 'src/index.ts')

/** Module specifiers of a source file (or of the script blocks of a .svelte file). */
function specifiers(code: string): string[] {
  const out: string[] = []
  const re =
    /(?:^|[^\w$.])(?:import|export)\s*(?:type\s+)?(?:[\w$*{}\s,]+\s+from\s*)?['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g
  for (const m of code.matchAll(re)) out.push(m[1] ?? m[2]!)
  return out
}

/** A relative specifier to a file: TS sources are imported without their extension. */
function resolveLocal(from: string, spec: string): string {
  // a stylesheet imported as text (`?inline`) is the stylesheet file
  const base = resolve(dirname(from), spec.replace(/\?inline$/, ''))
  // a rune module (`./x.svelte` for x.svelte.ts)
  if (base.endsWith('.svelte') && existsSync(`${base}.ts`)) return `${base}.ts`
  return /\.(?:svelte|ts|css)$/.test(base) ? base : `${base}.ts`
}

const REACT = /^(?:react|react-dom)(?:\/|$)/
const exports = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8')).exports as Record<
  string,
  string
>
const entries = Object.entries(exports).filter(
  ([key, target]) => key !== '.' && /\.(?:ts|svelte)$/.test(target),
)

describe('@gladoffice/ui React-free subpaths', () => {
  it('exports every subpath the workspace imports', () => {
    const repo = resolve(pkg, '../..')
    const used = new Set<string>()
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
        const path = join(dir, entry.name)
        if (entry.isDirectory()) walk(path)
        else if (/\.(?:ts|tsx|svelte|mts)$/.test(entry.name))
          for (const spec of specifiers(readFileSync(path, 'utf8')))
            if (spec.startsWith('@gladoffice/ui/')) used.add(spec)
      }
    }
    for (const root of ['apps', 'packages']) walk(join(repo, root))
    expect(used.size).toBeGreaterThan(10)
    const missing = [...used].filter((spec) => {
      const key = `.${spec.slice('@gladoffice/ui'.length)}`
      if (key in exports) return false
      // wildcard subpaths ("./fonts/*")
      return !Object.keys(exports).some(
        (pattern) => pattern.endsWith('/*') && key.startsWith(pattern.slice(0, -1)),
      )
    })
    expect(missing).toEqual([])
    // it reads every source file of the workspace: several seconds on a loaded machine
  }, 60_000)

  it('never reach React or the root barrel', () => {
    const bad: string[] = []
    const seen = new Set<string>()
    const visit = (file: string, chain: string): void => {
      if (seen.has(file)) return
      seen.add(file)
      if (file === barrel || file.endsWith('.tsx')) {
        bad.push(chain)
        return
      }
      if (file.endsWith('.css')) return
      for (const spec of specifiers(readFileSync(file, 'utf8'))) {
        const next = `${chain} -> ${spec}`
        if (REACT.test(spec) || spec === '@gladoffice/ui') bad.push(next)
        else if (spec.startsWith('@gladoffice/ui/')) {
          const target = exports[`.${spec.slice('@gladoffice/ui'.length)}`]
          if (target) visit(join(pkg, target), next)
          else bad.push(`${next} (not exported)`)
        } else if (spec.startsWith('.')) visit(resolveLocal(file, spec), next)
      }
    }
    for (const [key, target] of entries) {
      // FileMenu.svelte and the older subpaths are held to the same rule
      visit(join(pkg, target), `${key} (${relative(pkg, join(pkg, target))})`)
    }
    expect(bad).toEqual([])
  })
})
