// SPDX-License-Identifier: Apache-2.0
/**
 * Design SPEC section 15: at least ten typical profiles are locked by snapshots, so the same seed
 * and the same clicks always compile to byte-identical STYLE.md, DESIGN.md and tokens.css.
 */
import { describe, expect, test } from 'vitest'
import { compile } from '../src/core/compile'
import { buildProfile, type Profile } from '../src/core/profile'
import { play, type ImageLookup, type RoundId } from '../src/core/session'
import type { Opening } from '../src/core/session'
import { loadFragments, lookupFrom } from '../tools/lib/fragments'
import { ROOT } from '../tools/lib/data'
import { simulate } from '../tools/lib/simulate'

const map = loadFragments(ROOT)
const fragments = lookupFrom(map)
const finishOf = (id: string) => map.get(`en/style/${id}`)?.finish ?? null

// Stand-in image colours: fixed per style, so "colours from the image" is deterministic.
const SWATCH = ['#B8432F', '#2F6DB8', '#3F8F4A', '#C99A2E', '#6B3FA0']
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
const images: ImageLookup = (style) => ({ mainHex: SWATCH[hash(style) % SWATCH.length]! })
const imageSwatch = (style: string) => {
  const i = hash(style) % SWATCH.length
  return [SWATCH[i]!, SWATCH[(i + 2) % SWATCH.length]!, '#F2EDE4', '#1E1C1A']
}

interface Case {
  name: string
  seed: number
  user: number
  opening: Partial<Opening>
  skip?: RoundId[]
}

const CASES: Case[] = [
  // seeds are re-picked when the catalogue grows, so the cases keep covering every scheme kind
  { name: 'web-en-showcase', seed: 16 * 7919, user: 16, opening: {} },
  {
    name: 'app-zh',
    seed: 5 * 7919,
    user: 5,
    opening: { format: 'app', lang: 'zh', content: 'product' },
  },
  {
    name: 'slide-fr',
    seed: 51 * 7919,
    user: 51,
    opening: { format: 'slide', lang: 'fr', content: 'culture' },
  },
  { name: 'poster-en', seed: 9 * 7919, user: 9, opening: { format: 'poster' } },
  {
    name: 'doc-zh',
    seed: 11 * 7919,
    user: 11,
    opening: { format: 'doc', lang: 'zh', content: 'culture' },
  },
  {
    name: 'web-en-svelte',
    seed: 26 * 7919,
    user: 26,
    opening: { stack: 'svelte', industry: 'prof-craftsperson' },
  },
  { name: 'web-fr', seed: 42 * 7919, user: 42, opening: { lang: 'fr' } },
  { name: 'app-en', seed: 15 * 7919, user: 15, opening: { format: 'app' } },
  { name: 'poster-zh', seed: 13 * 7919, user: 13, opening: { format: 'poster', lang: 'zh' } },
  { name: 'web-en-no-preference', seed: 41 * 7919, user: 41, opening: {}, skip: ['7', '9', '10'] },
]

function profileOf(c: Case): Profile {
  const session = simulate(c.seed, c.user, c.opening, { skip: c.skip, images })
  return buildProfile(session, play(session, images), finishOf)
}

describe('typical profiles', () => {
  const profiles = CASES.map((c) => [c, profileOf(c)] as const)

  test('the cases cover every format, language and kind of colour scheme', () => {
    const ps = profiles.map(([, p]) => p)
    expect(new Set(ps.map((p) => p.format))).toEqual(
      new Set(['web', 'app', 'slide', 'poster', 'doc']),
    )
    expect(new Set(ps.map((p) => p.lang))).toEqual(new Set(['en', 'zh', 'fr']))
    // One harmony rule, inks on paper, a curated palette and colours taken from the image.
    const schemes = new Set(ps.map((p) => p.color.scheme.primary))
    for (const k of ['monochromatic', 'tri-ink', 'curated', 'from-image'])
      expect(schemes).toContain(k)
    expect(ps.some((p) => p.color.mode === 'dark')).toBe(true)
    expect(ps.some((p) => p.stack)).toBe(true)
    expect(ps.some((p) => p.motion.signatureTechnique)).toBe(true)
    expect(ps.some((p) => p.free.length)).toBe(true)
  })

  for (const [c, profile] of profiles) {
    test(c.name, async () => {
      const out = compile({ profile, fragments, imageSwatch })
      expect(compile({ profile, fragments, imageSwatch }).files).toEqual(out.files)
      for (const f of ['STYLE.md', 'DESIGN.md', 'tokens.css'] as const)
        await expect(out.files[f]).toMatchFileSnapshot(`./snapshots/i18n/${c.name}/${f}`)
    })
  }
})
