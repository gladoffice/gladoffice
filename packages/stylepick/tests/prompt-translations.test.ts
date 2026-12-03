// SPDX-License-Identifier: Apache-2.0
// Style prompt translations: stale sources, jobs and merge checks (docs/spec/stylepick.md 8.1,
// Style data translations).
import { describe, expect, it } from 'vitest'
import { DATA_LANGS } from '../src/core/i18n'
import type { Fragment } from '../src/core/fragments'
import { ROOT } from '../tools/lib/data'
import { loadFragments } from '../tools/lib/fragments'
import {
  checkTranslation,
  familyPattern,
  pendingUnits,
  sourceHash,
  staleFields,
} from '../tools/prompts/translate-core'

const RETRANSLATE =
  'run `bun tools/prompts/translate.ts stale` in packages/stylepick to list what to retranslate'

const fragment = (lang: string, f: Partial<Fragment>): Fragment => ({
  id: 'x',
  dimension: 'style',
  lang: lang as Fragment['lang'],
  name: '',
  summary: '',
  sections: [],
  ...f,
})

describe('style data translations', () => {
  it('no translation was made from English that has changed since', () => {
    const map = loadFragments(ROOT, DATA_LANGS)
    for (const lang of DATA_LANGS.filter((l) => l !== 'en'))
      expect(staleFields(map, lang), `${lang}: ${RETRANSLATE}`).toEqual([])
  })

  it('a field whose English changed is stale and goes back into the jobs', () => {
    const en = fragment('en', {
      summary: 'Bold shapes.',
      sections: [
        { key: 'prompt', heading: 'Image prompt template', body: '`A {subject} in bold shapes.`' },
      ],
    })
    const map = new Map<string, Fragment>([
      ['en/style/x', en],
      [
        'de/style/x',
        fragment('de', {
          summary: 'Kräftige Formen.',
          source: { summary: sourceHash('Bold shapes.'), how: sourceHash('Old text.') },
        }),
      ],
      [
        'zh/style/x',
        fragment('zh', {
          sections: [
            { key: 'prompt', heading: '生图提示词模板', body: '`A {subject} in bold shapes.`' },
          ],
        }),
      ],
    ])
    expect(staleFields(map, 'de')).toEqual(['style/x#how'])
    expect(staleFields(map, 'zh')).toEqual([])
    // de: summary is done; prompt is missing; zh translates only the pattern, without backticks
    expect(pendingUnits(map, 'de')).toEqual([
      {
        id: 'style/x',
        en: { prompt: 'A {subject} in bold shapes.' },
        source: { prompt: sourceHash('A {subject} in bold shapes.') },
      },
    ])
    expect(pendingUnits(map, 'zh').map((u) => Object.keys(u.en))).toEqual([['prompt']])
  })

  it('jobs cover what is left: the prose fields in a data-only language, the pattern elsewhere', () => {
    const map = loadFragments(ROOT, DATA_LANGS)
    const styles = [...map.keys()].filter((k) => k.startsWith('en/style/')).length
    expect(styles).toBe(1126)
    for (const unit of pendingUnits(map, 'fr'))
      expect(Object.keys(unit.en), unit.id).toEqual(['prompt'])
    // whatever is still untranslated (none, or fields a merge rejected) is a style's prose
    // field or a layout, density or temperament text
    const de = pendingUnits(map, 'de')
    for (const unit of de)
      expect(['density', 'layout', 'temperament', 'style']).toContain(unit.id.split('/')[0])
    for (const unit of de.filter((u) => u.id.startsWith('style/')))
      for (const field of Object.keys(unit.en))
        expect(['summary', 'how', 'accent', 'avoid', 'prompt']).toContain(field)
  })

  it('merge checks reject missing placeholders, English, changed colours, fonts and code', () => {
    const fonts = familyPattern(['Space Grotesk', 'Inter'])
    const pattern = 'A poster of {subject}, flat #FF0000 shapes, no text.'
    expect(
      checkTranslation(
        'de',
        'prompt',
        pattern,
        'Ein Plakat von {subject}, flache #ff0000 Formen, kein Text.',
      ),
    ).toEqual([])
    expect(checkTranslation('de', 'prompt', pattern, '')).toEqual(['empty'])
    expect(
      checkTranslation('de', 'prompt', pattern, 'Ein Plakat, flache #FF0000 Formen.').join(),
    ).toMatch(/exactly once/)
    expect(checkTranslation('de', 'prompt', pattern, '{subject} {subject} #FF0000').join()).toMatch(
      /exactly once/,
    )
    expect(checkTranslation('de', 'prompt', pattern, pattern)).toContain('left in English')
    expect(
      checkTranslation('de', 'prompt', pattern, 'Ein Plakat von {subject}, flache Formen.').join(),
    ).toMatch(/#FF0000/)
    expect(
      checkTranslation('ru', 'how', 'Bold flat shapes on paper.', 'Bold flache Formen.').join(),
    ).toMatch(/script/)
    const prose =
      'Use the heading with a strong voice and keep each line short, from the start, with care and without noise.'
    expect(
      checkTranslation(
        'fr',
        'how',
        prose,
        'Use the titre with a strong voix and keep each ligne courte, from the start, with care and without bruit.',
      ),
    ).toContain('reads as English')
    expect(
      checkTranslation(
        'de',
        'guide',
        'Avoid Space Grotesk and Inter.',
        'Vermeide Space-Grotesk und Inter.',
        fonts,
      ).join(),
    ).toMatch(/Space Grotesk/)
    expect(
      checkTranslation(
        'de',
        'guide',
        'Set `fontFamily` once.',
        'Setze `Schriftfamilie` einmal.',
      ).join(),
    ).toMatch(/fontFamily/)
    expect(checkTranslation('de', 'guide', 'One.\nTwo.', 'Eins. Zwei.').join()).toMatch(/2 lines/)
    expect(checkTranslation('de', 'how', 'Plain text.', 'Klarer\n## Text')).not.toEqual([])
  })
})
