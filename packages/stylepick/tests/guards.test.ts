// SPDX-License-Identifier: Apache-2.0
/** The data guards fail loudly: real data passes the validator; missing files are errors. */
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { ROOT } from '../tools/lib/data'
import { loadFragments } from '../tools/lib/fragments'
import { checkKeywords } from '../tools/lib/keywords'
import { validateDesign } from '../tools/lib/validate-design'

let made: string[] = []
afterEach(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true })
  made = []
})

/** A copy of the package data as symlinks, without the paths in `omit` (relative to the package). */
function rootWithout(...omit: string[]): string {
  const root = mkdtempSync(join(tmpdir(), 'stylepick-'))
  made.push(root)
  const link = (rel: string) => {
    for (const name of readdirSync(join(ROOT, rel))) {
      const path = rel ? `${rel}/${name}` : name
      if (omit.includes(path)) continue
      if (omit.some((o) => o.startsWith(`${path}/`))) {
        mkdirSync(join(root, path))
        link(path)
      } else symlinkSync(join(ROOT, path), join(root, path))
    }
  }
  for (const top of ['data', 'ai', 'stimuli']) {
    if (omit.some((o) => o.startsWith(`${top}/`))) {
      mkdirSync(join(root, top))
      link(top)
    } else symlinkSync(join(ROOT, top), join(root, top))
  }
  return root
}

describe('data guards', () => {
  test('the shipped data passes the validator', () => {
    expect(validateDesign(ROOT).filter((i) => i.level === 'error')).toEqual([])
  })

  test('the validator fails when the taxonomy is missing', () => {
    expect(() => validateDesign(rootWithout('data/taxonomy.json'))).toThrow(/taxonomy\.json/)
  })

  test('keyword checks report a missing English list', () => {
    const errors: string[] = []
    checkKeywords(rootWithout('data/keywords/en.json'), ['a'], ['x'], (w, m) =>
      errors.push(`${w}: ${m}`),
    )
    expect(errors.join('\n')).toMatch(/en\.json/)
  })

  test('loading fragments fails when a language is missing', () => {
    expect(() => loadFragments(rootWithout('ai/prompts/ja'))).toThrow(/ja/)
  })
})
