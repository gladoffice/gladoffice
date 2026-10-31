// SPDX-License-Identifier: MIT
// docs/spec/template-semantics.md, Translations › Metadata languages.
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { descriptionEdit, isLanguageSubject, scan, tagEdits } from '../tools/lang-mentions.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

const poster = () => ({
  id: 'poster-kites',
  name: 'Kite Festival Poster',
  tags: ['poster', 'kites', 'French', 'France', 'French toast', 'Arabic website', 'Muay Thai'],
  description: 'A French-language festival poster with a bold French headline.',
  i18n: {
    zh: {
      name: '风筝节海报',
      tags: ['海报', '风筝', '法语', '法国', '阿拉伯语网站', '每日语录'],
      description: '一张法语节庆海报，配有醒目的法文标题。',
    },
    fr: {
      name: 'Affiche du festival',
      tags: ['affiche', 'français', 'France', 'site en arabe'],
      description: 'Une affiche de festival en français avec un grand titre français.',
    },
  },
})

describe('language mentions in template metadata', () => {
  it('removes a language from tags and descriptions and keeps a language subject', () => {
    const t = poster()
    const result = (ml: 'en' | 'fr' | 'zh') =>
      tagEdits(t, ml, 'fr').map(({ tag, to }: { tag: string; to: string }) => [tag, to])
    expect(result('en')).toEqual([
      ['French', ''],
      ['Arabic website', 'website'],
    ])
    expect(result('fr')).toEqual([
      ['français', ''],
      ['site en arabe', 'site'],
    ])
    expect(result('zh')).toEqual([
      ['法语', ''],
      ['阿拉伯语网站', '网站'],
    ])
    expect(descriptionEdit(t, 'en')).toEqual({
      to: 'A festival poster with a bold headline.',
    })
    expect(descriptionEdit(t, 'fr')).toEqual({
      to: 'Une affiche de festival avec un grand titre.',
    })
    expect(descriptionEdit(t, 'zh')).toEqual({ to: '一张节庆海报，配有醒目的标题。' })
    // a sentence that needs rewording is left for a translator
    const bilingual = { ...t, description: 'A card in Hebrew and English with a tree.' }
    expect(descriptionEdit(bilingual, 'en')).toEqual({ to: 'A card with a tree.' })
    const zh = { ...t, i18n: { ...t.i18n, zh: { ...t.i18n.zh, description: '以法语呈现。' } } }
    expect(descriptionEdit(zh, 'zh')).toEqual({ to: null })
    // the Polish poster school is a design style, not a poster in Polish
    const school = { ...t, i18n: { ...t.i18n, fr: { ...t.i18n.fr, tags: ['affiche polonaise'] } } }
    expect(tagEdits(school, 'fr', 'en')).toEqual([])
    // a French lesson keeps its language
    const lesson = { ...t, tags: [...t.tags, 'language class'] }
    expect(isLanguageSubject(lesson)).toBe(true)
    expect(tagEdits(lesson, 'en', 'fr')).toEqual([])
    expect(descriptionEdit(lesson, 'zh')).toBeNull()
  })

  const report = scan()

  it('template tags never name the template’s language', () => {
    const left = report.flatMap((e: { id: string; tags: { ml: string; tag: string }[] }) =>
      e.tags.map((t) => `${e.id} [${t.ml}] ${t.tag}`),
    )
    expect(left).toEqual([])
  })

  it('descriptions never say Traditional or Simplified Chinese', () => {
    const SCRIPT = {
      en: /\b(?:Traditional|Simplified)[- ]Chinese\b/,
      fr: /\bchinois (?:traditionnel|simplifié)/i,
      zh: /繁体|简体|繁體|簡體/,
    }
    const left: string[] = []
    for (const file of readdirSync(join(root, 'templates')).filter((f) => f.endsWith('.json'))) {
      const t = JSON.parse(readFileSync(join(root, 'templates', file), 'utf8'))
      if (isLanguageSubject(t)) continue
      const texts = {
        en: [t.description, ...t.tags],
        fr: [t.i18n.fr.description, ...t.i18n.fr.tags],
        zh: [t.i18n.zh.description, ...t.i18n.zh.tags],
      }
      for (const [ml, re] of Object.entries(SCRIPT))
        for (const s of texts[ml as keyof typeof texts])
          if (re.test(String(s))) left.push(`${t.id} [${ml}] ${s}`)
    }
    expect(left).toEqual([])
  }, 120_000)
})
