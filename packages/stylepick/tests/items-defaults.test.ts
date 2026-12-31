// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from 'vitest'
import { scoreOption } from '../src/items/score'
import { ITEMS, type Item, type ItemOption } from '../src/items/types'
import { buildDefaults } from '../tools/items/build-defaults'
import { ROOT, readJson } from '../tools/lib/data'
import { loadItem } from '../tools/lib/items'
import { readNever } from '../tools/lib/never'
import { NEVER_HUES } from '@gladoffice/artboard/agent/style-never'

type Face = { family: string; weight: number }
const styles = readJson<{ id: string }[]>('data/styles.json')
const defaults = readJson<Record<string, Partial<Record<Item, string[]>>>>('data/defaults.json')
/** the styles whose never list rules out every hue (4.5) */
const NEUTRAL = new Set(
  Object.entries(readNever(ROOT))
    .filter(([, n]) => NEVER_HUES.every((h) => n.hues?.includes(h)))
    .map(([id]) => id),
)
const present = ITEMS.filter((item) => loadItem(item, ROOT))

describe('style defaults', () => {
  test('every style has three to six options for every library that exists', () => {
    const bad: string[] = []
    for (const s of styles)
      for (const item of present) {
        const n = defaults[s.id]?.[item]?.length ?? 0
        if (n < 3 || n > 6) bad.push(`${s.id} ${item}: ${n}`)
      }
    expect(bad).toEqual([])
  })

  test('every option is a default or an alternative of at least one style', () => {
    const unused: string[] = []
    for (const item of present) {
      const used = new Set(Object.values(defaults).flatMap((d) => d[item] ?? []))
      for (const o of loadItem<unknown>(item, ROOT)!)
        if (!used.has(o.id)) unused.push(`${item} ${o.id}`)
    }
    expect(unused).toEqual([])
  })

  test('building twice gives the same result', () => {
    expect(JSON.stringify(buildDefaults(ROOT))).toBe(JSON.stringify(buildDefaults(ROOT)))
    expect(buildDefaults(ROOT)).toEqual(defaults)
  })

  test("a style's own colours are among its colour choices", () => {
    expect(defaults['ukiyo-e']?.colour).toContain('from-style:ukiyo-e')
  })

  test('scores follow temperament and category', () => {
    const style = {
      temperament: { luminance: 2, nature: -2 },
      category: 'painting/east-asian-painting',
    }
    const fits: ItemOption<unknown> = {
      id: 'a',
      name: {},
      suits: {
        temperament: { luminance: 1, nature: -1 },
        categories: ['painting/east-asian-painting'],
      },
      values: {},
    }
    const clashes: ItemOption<unknown> = {
      id: 'b',
      name: {},
      suits: { temperament: { luminance: -2, nature: 2 } },
      values: {},
    }
    expect(scoreOption(fits, style)).toBeGreaterThan(scoreOption(clashes, style))
  })

  test('an avoided category costs more than a missing category', () => {
    const style = { temperament: { nature: -2 }, category: 'photography/light-and-genre' }
    const option = (suits: ItemOption<unknown>['suits']): ItemOption<unknown> => ({
      id: 'x',
      name: {},
      suits,
      values: {},
    })
    const plain = scoreOption(option({ temperament: { nature: -1 } }), style)
    const avoided = scoreOption(
      option({ temperament: { nature: -1 }, avoid: ['photography'] }),
      style,
    )
    expect(plain - avoided).toBe(1)
  })

  test('no option is the default of more than a quarter of the styles', () => {
    const { overrides } = readJson<{ overrides: Record<string, Record<string, unknown>> }>(
      'data/default-overrides.json',
    )
    const crowded: string[] = []
    for (const item of present) {
      const counts = new Map<string, number>()
      // reviewed overrides are exempt: fidelity to the definition comes first (4.3)
      for (const [style, d] of Object.entries(defaults)) {
        const first = d[item]?.[0]
        if (first && !overrides[style]?.[item]) counts.set(first, (counts.get(first) ?? 0) + 1)
      }
      for (const [id, n] of counts) if (n > styles.length / 4) crowded.push(`${item} ${id}: ${n}`)
    }
    expect(crowded).toEqual([])
  })

  test("a style's own palette is its default colour", () => {
    const bad = styles.filter((st) => defaults[st.id]?.colour?.[0] !== `from-style:${st.id}`)
    expect(bad.map((st) => st.id)).toEqual([])
  })

  // another style's palette would make design_check read the document as that style (4.5)
  test("no style offers another style's own palette; a style that never uses a hue offers the greys", () => {
    const borrowed = Object.entries(defaults).flatMap(([id, d]) =>
      (d.colour ?? [])
        .filter((c) => c.startsWith('from-style:') && c !== `from-style:${id}`)
        .map((c) => `${id} ${c}`),
    )
    expect(borrowed).toEqual([])
    const greys = ['neutral-graphite', 'neutral-silver', 'neutral-stone']
    const offered = Object.keys(defaults).filter((id) =>
      defaults[id]!.colour!.some((c) => greys.includes(c)),
    )
    expect(offered.sort()).toEqual([...NEUTRAL].sort())
    for (const id of offered) {
      expect(defaults[id]!.colour![0]).toBe(`from-style:${id}`)
      expect(defaults[id]!.colour!.slice(1).sort()).toEqual(greys)
    }
  })

  // the obvious choices an art director expects (stylepick defaults review, 2026-10-21)
  test('obvious defaults win', () => {
    const first = (style: string, item: Item) => defaults[style]?.[item]?.[0]
    expect(first('chalkboard', 'lines')).toBe('chalk')
    expect(first('embroidery', 'lines')).toMatch(/^(stitch-|real-[a-z-]*stitch)/)
    expect(first('rubber-stamp', 'shapes')).toBe('stamp')
    expect(first('nautical', 'lines')).toBe('rope')
    expect(first('crayon-book', 'lines')).toBe('crayon')
  })

  test('themed options stay with their themes', () => {
    const organic = ['droplet', 'leaf', 'flower', 'blob', 'organic', 'cloud', 'heart', 'star']
    const drawn =
      /^(pencil|rope|neon|ink-wash|brush-|sketchy|crayon|chalk|yarn-|stitch-|marker|tape)/
    const bad: string[] = []
    for (const st of styles.filter((x) => x.id.startsWith('photo-'))) {
      const shape = defaults[st.id]?.shapes?.[0] ?? ''
      const line = defaults[st.id]?.lines?.[0] ?? ''
      if (organic.includes(shape)) bad.push(`${st.id} shapes ${shape}`)
      if (drawn.test(line)) bad.push(`${st.id} lines ${line}`)
    }
    for (const id of ['flat-vector', 'isometric', 'glassmorphism', 'generative', 'bauhaus']) {
      if (defaults[id]?.lines?.[0] === 'pixel') bad.push(`${id} lines pixel`)
      if (defaults[id]?.texture?.[0] === 'scanlines') bad.push(`${id} texture scanlines`)
      if (defaults[id]?.shapes?.[0] === 'glass' && id !== 'glassmorphism')
        bad.push(`${id} shapes glass`)
    }
    for (const id of [
      'oil-classical',
      'charcoal',
      'drypoint',
      'embroidery',
      'nautical',
      'shadow-puppet',
    ])
      if (defaults[id]?.lines?.[0] === 'deco-double') bad.push(`${id} lines deco-double`)
    for (const id of ['embroidery', 'iznik', 'mosaic', 'stained-glass'])
      if (defaults[id]?.motion?.[0] === 'stop-motion-type') bad.push(`${id} motion typewriter`)
    expect(bad).toEqual([])
  })

  test('every default and alternative exists in its library', () => {
    const own = readJson<{ id: string }[]>('data/items/style-colours.json')
    const missing: string[] = []
    for (const item of present) {
      const ids = new Set(loadItem<unknown>(item, ROOT)!.map((o) => o.id))
      if (item === 'colour') for (const o of own) ids.add(o.id)
      for (const [style, d] of Object.entries(defaults))
        for (const id of d[item] ?? []) if (!ids.has(id)) missing.push(`${style} ${item} ${id}`)
    }
    expect(missing).toEqual([])
  })
})

describe('reviewed overrides', () => {
  test('come first in the defaults and name real options', () => {
    const { overrides } = readJson<{ overrides: Record<string, Record<string, { to: string }>> }>(
      'data/default-overrides.json',
    )
    const defaults = readJson<Record<string, Record<string, string[]>>>('data/defaults.json')
    for (const [style, items] of Object.entries(overrides))
      for (const [item, { to }] of Object.entries(items)) {
        expect(defaults[style]![item]![0], `${style} ${item}`).toBe(to)
        // a colour override may name the style's own colours, from-style:<id>
        const own = item === 'colour' && to === `from-style:${style}`
        expect(
          own || readJson<{ id: string }[]>(`data/items/${item}.json`).some((o) => o.id === to),
          `${style} ${item} ${to}`,
        ).toBe(true)
      }
  })

  test('put reviewed alternatives right after the default', () => {
    const built = buildDefaults(ROOT, {
      'de-stijl': { layout: { to: 'gallery', alts: ['type-led', 'airy-centred'], why: 'test' } },
    })
    expect(built['de-stijl']!.layout!.slice(0, 3)).toEqual(['gallery', 'type-led', 'airy-centred'])
  })

  test("soft-utility-ui's cards take a 2 to 6 % shadow, and no other style's shadow moves", () => {
    const shapes = loadItem<{ shadow?: { alpha: number } }>('shapes', ROOT)!
    const id = defaults['soft-utility-ui']!.shapes![0]
    const alpha = shapes.find((o) => o.id === id)!.values.shadow!.alpha
    expect(alpha).toBeGreaterThanOrEqual(0.02)
    expect(alpha).toBeLessThanOrEqual(0.06)
    const others = Object.entries(defaults).filter(
      ([style, d]) => style !== 'soft-utility-ui' && d.shapes?.includes(id!),
    )
    expect(others).toEqual([])
  })

  test('terminal-session writes Japanese in a fixed-width face, so padded columns line up', () => {
    const fonts = loadItem<{ scripts: Record<string, { heading: Face; body: Face }> }>(
      'fonts',
      ROOT,
    )!
    const pairing = fonts.find((o) => o.id === defaults['terminal-session']!.fonts![0])!
    const { heading, body } = pairing.values.scripts.ja!
    // BIZ UDGothic is the fixed-width one; BIZ UDPGothic is its proportional sibling
    expect([heading.family, body.family]).toEqual(['BIZ UDGothic', 'BIZ UDGothic'])
  })

  test('are applied by the builder', () => {
    const built = buildDefaults(ROOT, {
      'de-stijl': { fonts: { to: 'sora-figtree', why: 'test' } },
    })
    expect(built['de-stijl']!.fonts![0]).toBe('sora-figtree')
  })
})
