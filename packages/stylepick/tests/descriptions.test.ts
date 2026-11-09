// SPDX-License-Identifier: Apache-2.0
// Style descriptions (docs/spec/stylepick.md 7.2): the data, its checks and its static files.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DESCRIPTION_LANGS, descriptionPath } from '../src/picker'
import { staticFiles } from '../tools/engine/build-static'
import { checkDescription } from '../tools/descriptions/check'
import { toTraditional } from '../tools/picker/traditional'
import { ROOT, readJson } from '../tools/lib/data'

const ids = readJson<{ id: string }[]>('data/styles.json').map((s) => s.id)
const data = (lang: string) =>
  JSON.parse(readFileSync(join(ROOT, `data/descriptions/${lang}.json`), 'utf8')) as Record<
    string,
    string
  >

describe('style descriptions', () => {
  it('every style has a description in the twenty languages and no unknown id', () => {
    expect(DESCRIPTION_LANGS).toEqual([
      'en',
      'fr',
      'zh',
      'de',
      'es',
      'ja',
      'ko',
      'pt',
      'it',
      'ru',
      'ar',
      'hi',
      'id',
      'vi',
      'th',
      'nl',
      'pl',
      'cs',
      'ms',
      'he',
    ])
    for (const lang of DESCRIPTION_LANGS) {
      const d = data(lang)
      expect(
        ids.filter((id) => !d[id]),
        lang,
      ).toEqual([])
      expect(
        Object.keys(d).filter((id) => !ids.includes(id)),
        lang,
      ).toEqual([])
    }
  })

  it('every description passes the mechanical checks', () => {
    const en = data('en')
    for (const lang of DESCRIPTION_LANGS) {
      const bad = Object.entries(data(lang)).flatMap(([id, text]) =>
        checkDescription(lang, text, en[id]).map((e) => `${id}: ${e}`),
      )
      expect(bad, lang).toEqual([])
    }
  })

  it('the checks reject wrong sentence counts, lengths, markup and CJK spacing', () => {
    const good =
      'Flat cut-cloth figures in red, yellow and green are sewn onto a black cotton ground with visible stitching. The appliqué hangings come from the Fon kingdom of Abomey in present-day Benin. It suits posters, banners and bold festive covers.'
    expect(checkDescription('en', good)).toEqual([])
    expect(checkDescription('en', 'Too short. Two.')).toContainEqual(
      expect.stringMatching(/characters/),
    )
    expect(
      checkDescription(
        'en',
        'One long sentence about woodcut prints with bold black marks and the grain of the wood showing through in every area of the picture that it has.',
      ),
    ).toContainEqual(expect.stringMatching(/sentence/))
    expect(checkDescription('en', `${good} You will love it.`)).toContainEqual('second person')
    expect(checkDescription('en', good.replace('red', '{red}'))).toContainEqual(
      'markup or placeholder characters',
    )
    expect(checkDescription('fr', good, good)).toContainEqual('same as English')
    expect(
      checkDescription('zh', '这是 Bauhaus 风格的说明，用于测试中文排版和长度是否合适。', good),
    ).toContainEqual('CJK typography (spacing or quotation marks)')
    expect(
      checkDescription(
        'fr',
        'Un style : des formes plates et nettes, des couleurs vives et franches, cousues sur un fond noir uni, avec des coutures visibles et légères. Il convient aux affiches festives, aux bannières et aux couvertures très colorées.',
        good,
      ),
    ).toContainEqual('French: no non-breaking space before : ; ! ?')
  })

  it('description buckets are written for the twenty languages and zh-TW, generated from zh', () => {
    const files = staticFiles()
    const paths = [...files.keys()].filter((p) => p.includes('/describe/'))
    expect(paths.length).toBe(21 * 32)
    const read = (id: string, lang: string) =>
      (JSON.parse(files.get(descriptionPath(id, lang)!)!) as Record<string, string>)[id]
    expect(read('bauhaus', 'en')).toBe(data('en').bauhaus)
    expect(read('bauhaus', 'ja')).toBe(data('ja').bauhaus)
    expect(read('bauhaus', 'zh-TW')).toBe(toTraditional(data('zh').bauhaus!))
  })

  it('a language without descriptions has no description path', () => {
    expect(descriptionPath('bauhaus', 'xx')).toBeUndefined()
    expect(descriptionPath('bauhaus', 'pt-PT')).toBeUndefined()
    expect(descriptionPath('bauhaus', 'ru')).toMatch(/\/describe\/ru\/\d\d\.json$/)
    expect(descriptionPath('bauhaus', 'pt')).toMatch(/\/describe\/pt\/\d\d\.json$/)
    expect(descriptionPath('bauhaus', 'zh-TW')).toMatch(/\/describe\/zh-TW\/\d\d\.json$/)
  })
})
