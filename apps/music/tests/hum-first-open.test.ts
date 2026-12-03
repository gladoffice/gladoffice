// SPDX-License-Identifier: Apache-2.0
// Record melody costs Music's first open only its button (docs/spec/music/hum.md, Record
// melody): the toolbar's static imports never reach the hum code, which loads on first press.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { expect, it } from 'vitest'

const src = resolve(__dirname, '../src')

/** the specifiers a module imports statically (type-only imports are erased) */
function staticImports(code: string): string[] {
  const out: string[] = []
  const pattern = /^\s*(?:import|export)\s+(?!type\b)(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm
  for (const match of code.matchAll(pattern)) out.push(match[1]!)
  return out
}

function resolveLocal(from: string, specifier: string): string | undefined {
  const base = resolve(dirname(from), specifier)
  for (const candidate of [base, `${base}.ts`, `${base}.svelte.ts`, `${base}/index.ts`])
    if (existsSync(candidate) && /\.(ts|svelte)$/.test(candidate)) return candidate
  return undefined
}

it("Music's toolbar reaches no hum module statically", () => {
  const seen = new Set<string>()
  const outside: string[] = []
  const queue = [resolve(src, 'MusicToolbar.svelte')]
  while (queue.length) {
    const file = queue.pop()!
    if (seen.has(file)) continue
    seen.add(file)
    for (const specifier of staticImports(readFileSync(file, 'utf8'))) {
      if (specifier.startsWith('@gladoffice/music-core/hum'))
        outside.push(`${relative(src, file)} → ${specifier}`)
      if (!specifier.startsWith('.')) continue
      const next = resolveLocal(file, specifier)
      if (next) queue.push(next)
    }
  }
  const hum = [...seen].map((f) => relative(src, f)).filter((f) => f.startsWith('hum/'))
  expect(seen.size).toBeGreaterThan(3)
  expect(hum).toEqual([])
  expect(outside).toEqual([])
})
