// SPDX-License-Identifier: Apache-2.0
// The Docs core is shared by the React island, the Svelte UI (phase 6b) and the
// gladoffice CLI, so it must stay framework-free and self-contained.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const pkg = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(pkg, 'src')
const ui = resolve(pkg, '../ui')

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? walk(path) : [path]
  })
}

/** Every module specifier in a source file: static, re-export, side-effect and dynamic imports. */
function specifiers(code: string): string[] {
  const out: string[] = []
  const re =
    /(?:^|[^\w$.])(?:import|export)\s*(?:type\s+)?(?:[\w$*{}\s,]+\s+from\s*)?['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)|\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g
  for (const m of code.matchAll(re)) out.push(m[1] ?? m[2] ?? m[3]!)
  return out
}

const REACT = /^(?:react|react-dom|@tiptap\/react|preact|svelte)(?:\/|$)/
const files = walk(src).filter((f) => /\.(?:ts|tsx|js|jsx|mts)$/.test(f))

describe('docs-core boundary', () => {
  it('Docs core uses injected hosts without a desktop global', () => {
    const bad = files
      .filter((file) => /\b(?:window|globalThis)\.desktop\b/.test(readFileSync(file, 'utf8')))
      .map((file) => relative(pkg, file))
    expect(bad).toEqual([])
  })

  it('has sources to check', () => {
    expect(files.length).toBeGreaterThan(150)
  })

  it('contains no JSX modules', () => {
    expect(files.filter((f) => /\.[jt]sx$/.test(f)).map((f) => relative(pkg, f))).toEqual([])
  })

  it('imports no UI framework', () => {
    const bad = files.flatMap((f) =>
      specifiers(readFileSync(f, 'utf8'))
        .filter((s) => REACT.test(s))
        .map((s) => `${relative(pkg, f)} -> ${s}`),
    )
    expect(bad).toEqual([])
  })

  it('imports @gladoffice/ui only through its React-free subpaths', () => {
    const uiExports = JSON.parse(readFileSync(join(ui, 'package.json'), 'utf8')).exports as Record<
      string,
      string
    >
    const bad: string[] = []
    for (const f of files) {
      for (const s of specifiers(readFileSync(f, 'utf8'))) {
        if (s !== '@gladoffice/ui' && !s.startsWith('@gladoffice/ui/')) continue
        const target = uiExports[`.${s.slice('@gladoffice/ui'.length)}`]
        if (!target || !target.endsWith('.ts')) {
          bad.push(`${relative(pkg, f)} -> ${s}`)
          continue
        }
        // the subpath module itself must not reach React either (one hop is enough:
        // the allowed subpaths only import @gladoffice/i18n, pptx-render geometry and
        // neighbours that import nothing themselves)
        const file = join(ui, target)
        const deps = specifiers(readFileSync(file, 'utf8')).filter(
          (d) =>
            !d.startsWith('./') ||
            specifiers(readFileSync(join(file, '..', `${d}.ts`), 'utf8')).length,
        )
        if (deps.some((d) => REACT.test(d) || /\.tsx?$/.test(d) || d.startsWith('.')))
          bad.push(`${relative(pkg, f)} -> ${s} (reaches ${deps.join(', ')})`)
      }
    }
    expect(bad).toEqual([])
  })

  it('never reaches back into an app', () => {
    const bad: string[] = []
    for (const f of files) {
      for (const s of specifiers(readFileSync(f, 'utf8'))) {
        if (s.startsWith('.')) {
          const target = resolve(dirname(f), s)
          if (relative(src, target).startsWith('..')) bad.push(`${relative(pkg, f)} -> ${s}`)
          else if (!['', '.ts', '/index.ts'].some((e) => existsSync(target + e)))
            bad.push(`${relative(pkg, f)} -> ${s} (unresolved)`)
        } else if (/^@gladoffice\/(?:docs|sheets|slides|pdf|code|web)(?:\/|$)/.test(s)) {
          bad.push(`${relative(pkg, f)} -> ${s}`)
        }
      }
    }
    expect(bad).toEqual([])
  })
})
