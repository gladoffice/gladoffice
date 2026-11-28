// SPDX-License-Identifier: Apache-2.0
/** The data guards fail loudly: real data passes the validator; missing files are errors. */
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { parse as parseYaml } from 'yaml'
import { PROMPT_LANGS } from '../src/core/i18n'
import { splitFrontMatter } from '../tools/lib/content'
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

  // the prompts, briefs and the picker read these and nothing else of a fragment (the taste-test
  // engine's baseline rules, finishes, schemes, tones and voices went with it, 2026-11-28)
  test('the fragments keep only the dimensions and front matter the prompts read', () => {
    const base = join(ROOT, 'ai/prompts')
    const dimensions = (lang: string) => readdirSync(join(base, lang)).sort()
    expect(dimensions('en')).toEqual([
      'density',
      'layout',
      'motion',
      'shape',
      'style',
      'temperament',
    ])
    for (const lang of PROMPT_LANGS) expect(dimensions(lang), lang).toEqual(dimensions('en'))
    const known = ['dimension', 'id', 'name', 'source', 'summary', 'swatch', 'tier']
    for (const lang of PROMPT_LANGS) {
      const dir = join(base, lang, 'style')
      for (const file of readdirSync(dir)) {
        const { frontMatter } = splitFrontMatter(readFileSync(join(dir, file), 'utf8'))
        const keys = Object.keys((parseYaml(frontMatter) ?? {}) as object).filter(
          (k) => !known.includes(k),
        )
        expect(keys, `${lang}/style/${file}`).toEqual([])
      }
    }
  })
})
