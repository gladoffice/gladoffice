// SPDX-License-Identifier: Apache-2.0
import { PROMPT_LANGS, PROMPT_ONLY_LANGS } from '../src/core/i18n'
import { STRINGS } from '../src/core/strings'
import { describe, expect, test } from 'vitest'
import { contrast } from '../src/core/color'
import { compile } from '../src/core/compile'
import { buildProfile, checkProfile, decodeProfile, encodeProfile } from '../src/core/profile'
import { play } from '../src/core/session'
import { simulate } from '../tools/lib/simulate'
import { loadFragments, lookupFrom } from '../tools/lib/fragments'
import { ROOT } from '../tools/lib/data'

const fragments = lookupFrom(loadFragments(ROOT))

describe('profile and compiler', () => {
  test('a simulated session compiles to all products, deterministically', () => {
    const session = simulate(418203, 2)
    const profile = buildProfile(session, play(session))
    expect(checkProfile(profile)).toEqual([])
    const a = compile({ profile, fragments })
    const b = compile({ profile, fragments })
    expect(a.files).toEqual(b.files)
    expect(Object.keys(a.files)).toEqual([
      'STYLE.md',
      'tokens.css',
      'tokens.json',
      'DESIGN.md',
      'profile.json',
    ])
    expect(a.files['STYLE.md']).toMatch(/^# Visual style\n\n## Direction\n/)
    expect(a.files['DESIGN.md']).toMatch(/^---\nname: /)
    expect(JSON.parse(a.files['tokens.json']).color.light.ground.$type).toBe('color')
    expect(a.copyText.startsWith(a.files['STYLE.md'])).toBe(true)
    expect(a.compact).not.toContain('## Copy voice')
  })

  test('every compiled colour pair is readable (SPEC 15)', () => {
    for (let s = 0; s < 25; s++) {
      const session = simulate(s * 104729, s)
      const { palette } = compile({ profile: buildProfile(session, play(session)), fragments })
      for (const r of [palette.light, palette.dark]) {
        expect(contrast(r.ink, r.ground)).toBeGreaterThanOrEqual(4.5)
        expect(contrast(r.ink2, r.ground)).toBeGreaterThanOrEqual(4.5)
        expect(contrast(r.accent, r.ground)).toBeGreaterThanOrEqual(3)
      }
    }
  })

  test('profiles compile in every registered language', () => {
    for (const lang of PROMPT_LANGS) {
      const session = simulate(99, 9, { lang })
      const { files } = compile({ profile: buildProfile(session, play(session)), fragments })
      expect(files['STYLE.md']).toContain(`# ${STRINGS[lang].title}\n`)
      expect(files['DESIGN.md']).toContain('## Overview')
    }
  })

  test.each(PROMPT_ONLY_LANGS)(
    '%s compiles translated fragments and rules without English fallback',
    (lang) => {
      const session = simulate(99, 9, { lang })
      const profile = buildProfile(session, play(session))
      const result = compile({ profile, fragments })
      const fragment = fragments(lang, 'style', profile.style.primary!)!
      expect(result.files['STYLE.md']).toContain(fragment.name)
      expect(result.files['STYLE.md']).toContain(fragment.sections[0]!.body)
      expect(result.compact).toContain(STRINGS[lang].mediumRule)
      expect(result.files['STYLE.md']).not.toContain('undefined')
      expect(result.files['STYLE.md']).not.toContain('Fake product screenshots')
      expect(() =>
        compile({
          profile,
          fragments: (l, dim, id) => (l === lang && dim === 'style' ? null : fragments(l, dim, id)),
        }),
      ).toThrow(`Missing ${lang}`)
    },
  )

  test('share code round-trips and rejects bad versions', async () => {
    const session = simulate(5, 5)
    const profile = { ...buildProfile(session, play(session)), note: '用户的原话 {{x}} keep' }
    expect(await decodeProfile(await encodeProfile(profile))).toEqual(profile)
    expect(checkProfile({ ...profile, version: 2 })[0]).toMatch(/version/)
  })
})
