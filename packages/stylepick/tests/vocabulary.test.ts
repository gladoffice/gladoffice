// SPDX-License-Identifier: Apache-2.0
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { ROOT } from '../tools/lib/data'
import { buildVocabulary } from '../tools/lib/vocabulary'
import { definitionSwatch } from '../tools/lib/colour'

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

  // owner decision, 2026-11-09: real everyday English aliases, none where none is in use
  test('English aliases repeat no name or keyword and belong to one style', () => {
    const rowsOf = rows(built.get('styles.json')!) as unknown as { id: string; en: string }[]
    const names = new Set(rowsOf.map((r) => r.en.toLowerCase()))
    const keywords = JSON.parse(readFileSync(join(ROOT, 'data/keywords/en.json'), 'utf8')) as {
      styles: Record<string, string[]>
    }
    const terms = JSON.parse(built.get('i18n/en.json')!) as Record<string, string[]>
    // the ten entries from before 2026-11-09 may repeat a keyword (the site shows a word once)
    const earlier = new Set(
      'bento-grid dark-tech editorial glassmorphism immersive-3d naive-doodle neo-brutalism pixel web1 y2k'.split(
        ' ',
      ),
    )
    const owner = new Map<string, string>()
    for (const [id, [, ...aliases]] of Object.entries(terms))
      for (const alias of aliases) {
        if (earlier.has(id)) continue
        const key = alias.toLowerCase()
        expect(names.has(key), `${id}: ${alias} is a style name`).toBe(false)
        expect(
          keywords.styles[id]!.some((k) => k.toLowerCase() === key),
          `${id}: ${alias} is a keyword`,
        ).toBe(false)
        expect(owner.get(key) ?? id, `${alias} is an alias of two styles`).toBe(id)
        owner.set(key, id)
      }
    // about four in ten styles have a name English speakers use besides the official one
    expect(Object.keys(terms).length).toBeGreaterThan(400)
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
      .sort()
    expect(novelty).toEqual([
      'ai-brainrot',
      'anti-design',
      'caricature',
      'cyber-temple',
      'deep-fried',
      'earnest-bad-drawing',
      'elder-meme',
      'gaudy-livestream',
      'office-clipart-kitsch',
      'paint-program',
      'photo-screen-moire',
      'photogrammetry-melt',
      'rage-comic',
      'round-face-meme',
      'stick-figure-comic',
    ])
  })

  test('the pixel game family: two scene styles and the moss-4 swatch (owner, 2026-11-19)', () => {
    const catalogue = JSON.parse(readFileSync(join(ROOT, 'data/styles.json'), 'utf8')) as {
      id: string
      name: { en: string }
      category: string
      family: string
    }[]
    const of = (id: string) => catalogue.find((s) => s.id === id)
    for (const [id, en] of [
      ['pixel-platformer', 'Pixel platformer'],
      ['pixel-overworld', 'Top-down pixel RPG'],
    ] as const) {
      expect(of(id)?.name.en, id).toBe(en)
      expect(of(id)?.category, id).toBe('animation-comics-games/game-art')
      expect(of(id)?.family, id).toBe('animation')
    }
    const swatch = (id: string) => definitionSwatch(id, ROOT)
    expect(swatch('four-shade-handheld')).toEqual(['#1F2E1B', '#4D6A39', '#97AD60', '#DAE4AE'])
    expect(swatch('pixel-platformer')).toEqual([
      '#86CCF5',
      '#43A84B',
      '#9C5E36',
      '#C2553D',
      '#F2C24A',
    ])
    expect(swatch('pixel-overworld')).toEqual([
      '#4F9A48',
      '#E9C47C',
      '#4D93D0',
      '#C3473F',
      '#3D3654',
    ])
  })

  test('thirteen more styles, each with a family, a category and its swatch (owner, 2026-12-02)', () => {
    const catalogue = JSON.parse(readFileSync(join(ROOT, 'data/styles.json'), 'utf8')) as {
      id: string
      name: { en: string }
      category: string
      family: string
    }[]
    const of = (id: string) => catalogue.find((s) => s.id === id)
    const added = [
      [
        'korean-minimal',
        'Korean minimal',
        'graphic-design/contemporary-graphic',
        'world-contemporary',
      ],
      ['e-ink', 'E-ink screen', 'digital-internet/pixel-retro-computing', 'digital'],
      ['vhs', 'VHS home video', 'photography/film-analog', 'photo'],
      [
        'tokyo-night-street',
        'Tokyo night street',
        'aesthetics-subcultures/settings-moods',
        'east-asian',
      ],
      ['terminal-session', 'Terminal session', 'digital-internet/pixel-retro-computing', 'digital'],
      [
        'marble-gold',
        'White marble and gold',
        'architecture-interiors/interiors-furniture',
        'design',
      ],
      ['kinetic-type', 'Kinetic typography', 'graphic-design/contemporary-graphic', 'design'],
      ['soft-utility-ui', 'Soft utility UI', 'graphic-design/interface-styles', 'design'],
      ['monochrome-ui', 'Monochrome UI', 'graphic-design/interface-styles', 'design'],
      ['academic-paper', 'Typeset academic paper', 'printmaking/print-ephemera', 'print'],
      ['magic-circle', 'Magic circle geometry', 'aesthetics-subcultures/dark-gothic', 'genre'],
      [
        'mediterranean-terracotta',
        'Mediterranean terracotta',
        'aesthetics-subcultures/settings-moods',
        'world-contemporary',
      ],
      ['cutaway-diorama', 'Cut-away diorama', 'digital-internet/vector-3d', 'digital'],
    ] as const
    for (const [id, en, category, family] of added) {
      expect(of(id)?.name.en, id).toBe(en)
      expect(of(id)?.category, id).toBe(category)
      expect(of(id)?.family, id).toBe(family)
      expect(definitionSwatch(id, ROOT), id).toHaveLength(5)
    }
    expect(definitionSwatch('academic-paper', ROOT)?.[2]).toBe('#1F4E9C')
  })

  test('batch 7 showcase prompts keep to their style: abstract letters for kinetic type, no character pictures in a terminal', () => {
    const plan = JSON.parse(readFileSync(join(ROOT, 'stimuli/plan.json'), 'utf8')) as {
      id: string
      prompt?: string
    }[]
    const prompt = (id: string) => plan.find((p) => p.id === id)?.prompt ?? ''
    for (const theme of ['still', 'scene']) {
      const kinetic = prompt(`kinetic-type--${theme}`)
      expect(kinetic, theme).toContain('letter shapes')
      expect(kinetic, theme).not.toMatch(/\bNo text, letters\b/)
      const terminal = prompt(`terminal-session--${theme}`)
      expect(terminal, theme).toContain('box-drawn panel')
      expect(terminal, theme).not.toMatch(/block[- ]character/)
      // its output lines are blurred text: the closing rule forbids only readable text
      expect(terminal, theme).toContain('Text as blurred unreadable monospaced lines')
      expect(terminal, theme).not.toMatch(/\bNo text, letters\b/)
    }
  })

  test('eight more styles, each with a family, a category and its swatch (2026-12-30)', () => {
    const catalogue = JSON.parse(readFileSync(join(ROOT, 'data/styles.json'), 'utf8')) as {
      id: string
      name: { en: string }
      category: string
      family: string
    }[]
    const added = [
      ['silent-film', 'Silent film', 'photography/film-analog', 'photo'],
      ['inflatable-3d', 'Puffy inflatable', 'digital-internet/vector-3d', 'digital'],
      ['embroidered-frieze', 'Embroidered story frieze', 'crafts-folk/embroidery-lace', 'craft'],
      [
        'pencil-test',
        'Pencil animation test',
        'animation-comics-games/experimental-animation',
        'animation',
      ],
      ['knolling', 'Knolling flat lay', 'photography/light-and-genre', 'photo'],
      ['gyotaku', 'Gyotaku fish print', 'printmaking/relief-print', 'print'],
      ['microscopy', 'Light microscopy', 'photography/scientific-unusual', 'photo'],
      ['ink-in-water', 'Ink in water', 'photography/camera-technique', 'photo'],
    ] as const
    expect(catalogue).toHaveLength(1134)
    for (const [id, name, category, family] of added) {
      expect(
        catalogue.find((s) => s.id === id),
        id,
      ).toMatchObject({ name: { en: name }, category, family })
      expect(definitionSwatch(id, ROOT), id).toHaveLength(5)
    }
  })

  test('every alias points to a vocabulary id', () => {
    const ids = new Set(rows(built.get('styles.json')!).map((r) => r.id))
    const targets = Object.values(JSON.parse(built.get('aliases.json')!) as Record<string, string>)
    expect(targets.filter((t) => !ids.has(t))).toEqual([])
  })
})
