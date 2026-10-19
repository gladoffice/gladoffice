// SPDX-License-Identifier: Apache-2.0
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { ROOT } from '../tools/lib/data'
import { buildVocabulary } from '../tools/lib/vocabulary'

const STYLES_DIR = join(ROOT, '../templates/styles')
const committed = (rel: string) => readFileSync(join(STYLES_DIR, rel), 'utf8')
const built = buildVocabulary(ROOT)
const rows = (text: string) => JSON.parse(text) as { id: string }[]

describe('the generated style vocabulary', () => {
  test('writes the same files the templates package has', () => {
    const files = [
      'styles.json',
      'aliases.json',
      ...readdirSync(join(STYLES_DIR, 'i18n')).map((f) => `i18n/${f}`),
    ]
    expect([...built.keys()].sort()).toEqual(files.sort())
  })

  test('is byte-identical to the committed vocabulary for every existing id', () => {
    const existing = new Set(rows(committed('styles.json')).map((r) => r.id))
    const keep = (text: string) =>
      text
        .split('\n')
        .filter((line) => {
          const id = /^\{"id":"([^"]+)"|^"([^"]+)":/.exec(line)
          return !id || existing.has(id[1] ?? id[2]!)
        })
        .join('\n')
    // aliases.json is keyed by old spellings, not style ids: it must match whole
    for (const [rel, text] of built)
      expect(rel === 'aliases.json' ? text : keep(text), rel).toBe(committed(rel))
  })

  test('sorts ids by code point', () => {
    const ids = rows(built.get('styles.json')!).map((r) => r.id)
    expect(ids).toEqual([...ids].sort())
  })

  test('no style id is also an alias, and no id appears twice', () => {
    const ids = rows(built.get('styles.json')!).map((r) => r.id)
    const aliases = Object.keys(JSON.parse(built.get('aliases.json')!) as Record<string, string>)
    expect(new Set(ids).size).toBe(ids.length)
    expect(aliases.filter((a) => ids.includes(a))).toEqual([])
  })

  test('every alias points to a vocabulary id', () => {
    const ids = new Set(rows(built.get('styles.json')!).map((r) => r.id))
    const targets = Object.values(JSON.parse(built.get('aliases.json')!) as Record<string, string>)
    expect(targets.filter((t) => !ids.has(t))).toEqual([])
  })
})
