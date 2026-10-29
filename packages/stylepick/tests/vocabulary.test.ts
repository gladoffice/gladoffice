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

  const NEW = [
    'ai-brainrot',
    'anime-digital-light',
    'anime-ova-80s',
    'anime-pastoral',
    'bada-shanren',
    'blind-box',
    'chibi',
    'child-drawing-color',
    'child-drawing-mono',
    'cursed-image',
    'cyber-temple',
    'deep-fried',
    'dopamine',
    'elder-meme',
    'gacha-art',
    'gaussian-splat',
    'haipai-jinshi',
    'jimo',
    'maillard',
    'photo-screen-moire',
    'photo-webcam',
    'photogrammetry-melt',
    'pocai',
    'quiet-luxury',
    'shonen-action',
    'soft-grunge',
    'y3k-acid',
  ]

  test('the committed vocabulary is exactly what the generator writes', () => {
    for (const [rel, text] of built) expect(text, rel).toBe(committed(rel))
  })

  test('has the 28 styles of 2026-10-19', () => {
    const ids = new Set(rows(built.get('styles.json')!).map((r) => r.id))
    expect(NEW.filter((id) => !ids.has(id))).toEqual([])
  })

  test('every style has a label in every names language', () => {
    const ids = rows(built.get('styles.json')!).map((r) => r.id)
    for (const [rel, text] of built) {
      // English labels are the catalogue's; i18n/en.json only adds search terms to some
      if (!rel.startsWith('i18n/') || rel === 'i18n/en.json') continue
      const names = JSON.parse(text) as Record<string, string[]>
      expect(
        ids.filter((id) => !names[id]?.[0]?.trim()),
        rel,
      ).toEqual([])
    }
  })

  test('English search terms start with the English name of a known style', () => {
    const en = new Map(
      (rows(built.get('styles.json')!) as unknown as { id: string; en: string }[]).map((r) => [
        r.id,
        r.en,
      ]),
    )
    const terms = JSON.parse(built.get('i18n/en.json')!) as Record<string, string[]>
    for (const [id, [label, ...rest]] of Object.entries(terms)) {
      expect(label, id).toBe(en.get(id))
      expect(rest.length, id).toBeGreaterThan(0)
    }
  })

  test('English names collide with no other style name or category id', () => {
    const all = rows(built.get('styles.json')!) as unknown as { id: string; en: string }[]
    const categories = readFileSync(join(ROOT, '../templates/src/categories.ts'), 'utf8')
    for (const r of all) {
      const en = r.en.toLowerCase()
      expect(
        all.filter((o) => o.id !== r.id && o.en.toLowerCase() === en),
        r.id,
      ).toEqual([])
      expect(categories.includes(`'${en}'`), r.id).toBe(false)
    }
  })

  test('holds only real styles: looks out, the six new styles in, old ids aliased', () => {
    const map = JSON.parse(readFileSync(join(ROOT, 'data/template-id-map.json'), 'utf8')) as Record<
      string,
      { kind: 'look' | 'alias' | 'style'; to?: string }
    >
    const ids = new Set(rows(built.get('styles.json')!).map((r) => r.id))
    const aliases = JSON.parse(built.get('aliases.json')!) as Record<string, string>
    const looks = JSON.parse(readFileSync(join(ROOT, 'data/look-aliases.json'), 'utf8')) as Record<
      string,
      string
    >
    for (const [id, m] of Object.entries(map)) {
      expect(ids.has(id), id).toBe(m.kind === 'style')
      if (m.kind === 'alias') expect(aliases[id], id).toBe(m.to)
    }
    expect(Object.values(looks).filter((t) => map[t]?.kind !== 'look')).toEqual([])
    expect(rows(built.get('styles.json')!).filter((r) => !('byeskills' in r))).toEqual([])
  })

  test('marks the novelty styles, and only those (owner, 2026-10-29)', () => {
    const novelty = rows(built.get('styles.json')!)
      .filter((r) => (r as { novelty?: true }).novelty === true)
      .map((r) => r.id)
    expect(novelty).toHaveLength(29)
    for (const id of [
      'gaudy-livestream',
      'elder-meme',
      'rage-comic',
      'round-face-meme',
      'ai-brainrot',
    ])
      expect(novelty, id).toContain(id)
    // playful but sincere styles can be an occasion's primary
    for (const id of ['rubberhose', 'tv-cartoon', 'sunday-strip', 'kidcore', 'bold-cartoon'])
      expect(novelty, id).not.toContain(id)
  })

  test('every alias points to a vocabulary id', () => {
    const ids = new Set(rows(built.get('styles.json')!).map((r) => r.id))
    const targets = Object.values(JSON.parse(built.get('aliases.json')!) as Record<string, string>)
    expect(targets.filter((t) => !ids.has(t))).toEqual([])
  })
})
