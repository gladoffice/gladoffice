// SPDX-License-Identifier: Apache-2.0
// Style prompt data in every site language (docs/spec/stylepick.md 8.1, Style data translations).
import { expect, it } from 'vitest'
import { LANGS } from '@gladoffice/i18n'
import { DATA_LANGS, DATA_ONLY_LANGS } from '../src/core/i18n'
import type { Fragment } from '../src/core/fragments'
import { BRIEF_BUCKETS, briefBucket } from '../src/picker/brief'
import { PROMPT_DATA_LANGS, promptDataLang, promptPath } from '../src/prompt'
import { staticFiles } from '../tools/engine/build-static'
import { ROOT, readJson } from '../tools/lib/data'
import { loadFragments, localField } from '../tools/lib/fragments'
import { toTraditional } from '../tools/picker/traditional'
import { promptData } from '../tools/prompts/data'

const fragment = (lang: string, f: Partial<Fragment>): Fragment => ({
  id: 'x',
  dimension: 'style',
  lang: lang as Fragment['lang'],
  name: '',
  summary: '',
  sections: [],
  ...f,
})

it('every site language is a prompt data language; an unknown code gets English', () => {
  expect([...PROMPT_DATA_LANGS].sort()).toEqual([...LANGS].sort())
  expect(DATA_LANGS).toHaveLength(20)
  for (const lang of LANGS) {
    expect(promptDataLang(lang)).toBe(lang)
    expect(promptPath('memphis', lang)).toMatch(
      new RegExp(`/prompt/${lang}/${String(briefBucket('memphis')).padStart(2, '0')}\\.json$`),
    )
  }
  for (const lang of ['xx', 'de-XX', 'zh-Hant']) expect(promptDataLang(lang)).toBe('en')
})

it('a partial translation falls back to English per field', () => {
  const map = new Map<string, Fragment>([
    [
      'en/style/x',
      fragment('en', {
        summary: 'English summary.',
        sections: [{ key: 'how', heading: 'How it works', body: 'English how.' }],
      }),
    ],
    ['de/style/x', fragment('de', { summary: 'Deutsche Zusammenfassung.', sections: [] })],
  ])
  expect(localField(map, 'de', 'style', 'x', 'summary')).toBe('Deutsche Zusammenfassung.')
  expect(localField(map, 'de', 'style', 'x', 'how')).toBe('English how.')
  expect(localField(map, 'it', 'style', 'x', 'summary')).toBe('English summary.')
})

it('a data-only language uses its own fields, English for the rest, and the site style names', () => {
  const map = loadFragments(ROOT, DATA_LANGS)
  for (const lang of DATA_ONLY_LANGS) {
    const d = promptData('memphis', lang)
    expect(d.name, lang).toBe(
      readJson<Record<string, string[]>>(`data/names/${lang}.json`).memphis![0],
    )
    expect(d.summary, lang).toBe(localField(map, lang, 'style', 'memphis', 'summary'))
    expect(d.look, lang).toBe(localField(map, lang, 'style', 'memphis', 'how'))
    expect(d.palette, lang).toEqual(promptData('memphis', 'en').palette)
    expect(d.fonts, lang).toEqual(promptData('memphis', 'en').fonts)
  }
})

it('zh-TW prompt data is the zh data, converted', () => {
  const zh = promptData('ink-wash', 'zh')
  const tw = promptData('ink-wash', 'zh-TW')
  expect(tw.summary).toBe(toTraditional(zh.summary))
  expect(tw.look).toBe(toTraditional(zh.look))
  expect(tw.palette).toEqual(zh.palette)
  expect(tw.fonts).toEqual(zh.fonts)
})

it('prompt data buckets: 32 per language in all 21 languages, each under 400 KB', () => {
  const files = [...staticFiles()].filter(([path]) => /\/prompt\//.test(path))
  expect(BRIEF_BUCKETS).toBe(32)
  expect(files).toHaveLength(21 * 32)
  for (const [path, text] of files)
    expect(Buffer.byteLength(text), path).toBeLessThan(
      // a translated bucket is up to about twice an English one (Hindi, Thai); the style's family
      // for a video's subject (2026-11-15) took the largest English bucket just past 200 KB
      path.includes('/prompt/en/') ? 210_000 : 400_000,
    )
})
