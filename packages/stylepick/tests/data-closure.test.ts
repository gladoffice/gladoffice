// SPDX-License-Identifier: Apache-2.0
// The style data without artboard (docs/spec/stylepick.md 8.2, Data subpaths): the data
// subpaths and the bundle export reach no `@gladoffice/artboard` module, type imports included.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import type {
  AnimationEffect,
  SketchFillStyle as ArtboardSketchFillStyle,
  StateLook as ArtboardStateLook,
  StrokeKind as ArtboardStrokeKind,
  TransitionEffect,
} from '@gladoffice/artboard/model'
import {
  NEVER_ITEMS,
  type NeverFlag as ArtboardNeverFlag,
  type NeverHue as ArtboardNeverHue,
  type StyleNever as ArtboardStyleNever,
} from '@gladoffice/artboard/agent/style-never'
import { expect, expectTypeOf, it } from 'vitest'
import { EMPHASIS, ENTRANCE, TRANSITIONS, type StateLook } from '../src/items/motion'
import {
  ITEMS,
  type NeverFlag,
  type NeverHue,
  type SketchFillStyle,
  type StrokeKind,
} from '../src/items/types'
import type { StyleNever } from '../tools/lib/never-list'

const PKG = join(import.meta.dirname, '..')
/** the artboard-free entries: every subpath but the engine's, and the bundle export */
const ENTRIES = [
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

/** the `@gladoffice/*` subpaths the data closure may import; the scan follows them too */
const ALLOWED: readonly string[] = [
  '@gladoffice/fonts/face-rule',
  '@gladoffice/fonts/hosted',
  '@gladoffice/fonts/sites',
]

/** an allowed `@gladoffice/<pkg>/<sub>` as the file its package `exports` names */
function exportFile(spec: string): string | undefined {
  const [, name, ...sub] = spec.split('/')
  const dir = join(PKG, '..', name!)
  const exports = (
    JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
      exports?: Record<string, unknown>
    }
  ).exports
  const target = exports?.[['.', ...sub].join('/')]
  return typeof target === 'string' ? join(dir, target) : undefined
}

/**
 * each module the entry reaches, and what breaks the rule with the chain that reaches it: a
 * `@gladoffice/*` import off `ALLOWED` (artboard among them), a module inside artboard, or a
 * relative import the scan cannot resolve (docs/spec/stylepick.md 8.2, Data subpaths)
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
        const file = ALLOWED.includes(spec) ? exportFile(spec) : undefined
        if (file) visit(file, [...here, spec])
        else problems.push([...here, spec].join(' > '))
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

it("the data's stroke kinds, never hues and flags, and motion effects are artboard's", () => {
  expectTypeOf<StrokeKind>().toEqualTypeOf<ArtboardStrokeKind>()
  expectTypeOf<NeverHue>().toEqualTypeOf<ArtboardNeverHue>()
  expectTypeOf<NeverFlag>().toEqualTypeOf<ArtboardNeverFlag>()
  expectTypeOf<StyleNever>().toEqualTypeOf<ArtboardStyleNever>()
  // the prompt bundle lists a never list's items in stylepick's order, which is artboard's
  expect(ITEMS).toEqual(NEVER_ITEMS)
  expectTypeOf<StateLook>().toEqualTypeOf<ArtboardStateLook>()
  expectTypeOf<SketchFillStyle>().toEqualTypeOf<ArtboardSketchFillStyle>()
  expectTypeOf<(typeof ENTRANCE)[number]>().toExtend<AnimationEffect>()
  expectTypeOf<(typeof EMPHASIS)[number]>().toExtend<AnimationEffect>()
  expectTypeOf<(typeof TRANSITIONS)[number]>().toExtend<TransitionEffect>()
})
