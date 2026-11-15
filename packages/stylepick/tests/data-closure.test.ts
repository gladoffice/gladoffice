// SPDX-License-Identifier: Apache-2.0
// The style data without artboard (docs/spec/stylepick.md 8.2, Data subpaths): the data
// subpaths and the bundle export reach no `@gladoffice/artboard` module, type imports included.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import type {
  AnimationEffect,
  StrokeKind as ArtboardStrokeKind,
  TransitionEffect,
} from '@gladoffice/artboard/model'
import { expect, expectTypeOf, it } from 'vitest'
import { EMPHASIS, ENTRANCE, TRANSITIONS } from '../src/items/motion'
import type { StrokeKind } from '../src/items/types'

const PKG = join(import.meta.dirname, '..')
/** the artboard-free entries: every subpath but the engine's, and the bundle export */
const ENTRIES = [
  'src/core/index.ts',
  'src/prompt/index.ts',
  'src/designmd/index.ts',
  'src/picker/index.ts',
  'src/tokens/index.ts',
  'tools/export/bundles.ts',
]
const SPECIFIER =
  /(?:^|[\s;}])(?:import|export)\s(?:[^'"`;]*?\sfrom\s)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g

/** a relative specifier as a file: as written, or with `.ts`, or its `index.ts` */
function resolveFile(from: string, spec: string): string | undefined {
  const base = join(dirname(from), spec)
  return [base, `${base}.ts`, join(base, 'index.ts')].find(
    (p) => existsSync(p) && !p.endsWith(sep) && /\.(ts|mjs|js)$/.test(p),
  )
}

/** the `@gladoffice/*` packages the data closure may import (none today) */
const ALLOWED: readonly string[] = []

/**
 * each module the entry reaches, and what breaks the rule with the chain that reaches it: a
 * `@gladoffice/*` import off `ALLOWED` (artboard among them), a module inside artboard, or a
 * relative import the scan cannot resolve
 */
function closure(entry: string): { files: Set<string>; problems: string[] } {
  const files = new Set<string>()
  const problems: string[] = []
  const visit = (file: string, chain: string[]) => {
    if (files.has(file)) return
    files.add(file)
    const text = readFileSync(file, 'utf8').replace(/^\s*\/\/.*$/gm, '')
    for (const m of text.matchAll(SPECIFIER)) {
      const spec = (m[1] ?? m[2])!
      const here = [...chain, relative(PKG, file)]
      if (spec.startsWith('@gladoffice/')) {
        const name = spec.split('/').slice(0, 2).join('/')
        if (!ALLOWED.includes(name)) problems.push([...here, spec].join(' > '))
        continue
      }
      if (!spec.startsWith('.') || spec.endsWith('.json')) continue
      const next = resolveFile(file, spec)
      if (!next) {
        problems.push(`unresolved: ${[...here, spec].join(' > ')}`)
        continue
      }
      if (next.includes(`${sep}packages${sep}artboard${sep}`))
        problems.push([...here, next].join(' > '))
      visit(next, here)
    }
  }
  visit(join(PKG, entry), [])
  return { files, problems }
}

it('the style data subpath does not import artboard', () => {
  for (const entry of ENTRIES) {
    const { files, problems } = closure(entry)
    expect(files.size, entry).toBeGreaterThan(1)
    expect(problems, entry).toEqual([])
  }
})

it('the engine still reaches artboard, so the scan sees an import when there is one', () => {
  expect(
    closure('src/engine/index.ts').problems.some((p) => p.endsWith('@gladoffice/artboard/model')),
  ).toBe(true)
})

it("the data's stroke kinds and motion effects are artboard's", () => {
  expectTypeOf<StrokeKind>().toEqualTypeOf<ArtboardStrokeKind>()
  expectTypeOf<(typeof ENTRANCE)[number]>().toExtend<AnimationEffect>()
  expectTypeOf<(typeof EMPHASIS)[number]>().toExtend<AnimationEffect>()
  expectTypeOf<(typeof TRANSITIONS)[number]>().toExtend<TransitionEffect>()
})
