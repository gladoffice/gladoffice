// SPDX-License-Identifier: Apache-2.0
// Record melody costs Music's first open only its button (docs/spec/music/hum.md, Record
// melody): the toolbar's static imports never reach the hum code, which loads on first press;
// nor do the editor's reach its other on-use parts (below).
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

// The agent surface and the ABC and MIDI converters load on first use too (quality.md,
// First-open time): the editor's static imports reach neither.
it("Music's editor reaches no agent surface and no ABC or MIDI converter statically", () => {
  const seen = new Set<string>()
  const converters: string[] = []
  const queue = [resolve(src, 'index.ts')]
  while (queue.length) {
    const file = queue.pop()!
    if (seen.has(file)) continue
    seen.add(file)
    const code = readFileSync(file, 'utf8')
    const fromCore = code.matchAll(
      /^\s*import\s+(?!type\b)\{([^}]*)\}\s*from\s+['"]@gladoffice\/music-core['"]/gm,
    )
    for (const [, names] of fromCore)
      for (const name of names!.split(',').map((n) => n.trim()))
        if (/^(?:import|export)(?:Abc|Midi)$|^abcTunes$/.test(name))
          converters.push(`${relative(src, file)} → ${name}`)
    for (const specifier of staticImports(code)) {
      if (!specifier.startsWith('.')) continue
      const next = resolveLocal(file, specifier)
      if (next) queue.push(next)
    }
  }
  const reached = [...seen].map((f) => relative(src, f))
  expect(reached).toContain('mount.svelte.ts')
  expect(reached).toContain('agent/lazy.ts')
  expect(reached.filter((f) => /^agent\/surface|^import-score/.test(f))).toEqual([])
  expect(converters).toEqual([])
})
