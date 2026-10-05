import { describe, expect, it } from 'vitest'
import { buildTemplateSearch, foldDiacritics, tokenize } from './templateSearch'

describe('tokenize', () => {
  it('folds Latin/Greek/Cyrillic diacritics', () => {
    expect(tokenize('Café Crème Résumé')).toEqual(['cafe', 'creme', 'resume'])
    expect(foldDiacritics('Ελληνικά ёлка')).toBe('Ελληνικα елка')
  })
  it('keeps Indic vowel signs intact', () => {
    expect(tokenize('शादी कार्ड')).toEqual(['शादी', 'कार्ड'])
    expect(tokenize('বিবাহ')).toEqual(['বিবাহ'])
  })
  it('segments Thai into words', () => {
    const t = tokenize('งานแต่งงาน')
    expect(t).toContain('งาน')
    expect(t.join('')).toContain('แต่ง')
  })
  it('keeps the CJK unigram+bigram behaviour', () => {
    expect(tokenize('音乐海报')).toEqual(['音', '音乐', '乐', '乐海', '海', '海报', '报'])
  })
})

describe('buildTemplateSearch without options (embedder contract)', () => {
  it('still finds by name, tag, category and i18n', () => {
    const s = buildTemplateSearch([
      {
        id: 'a',
        name: 'Garden Party',
        category: 'invitation',
        tags: ['floral'],
        width: 1,
        height: 1,
        palette: [],
        i18n: { fr: { name: 'Fête au jardin', tags: ['fleurs', 'été', 'fête'] } },
      },
    ] as never)
    expect(s.search('garden')).toEqual(['a'])
    expect(s.search('fete')).toEqual(['a'])
    expect(s.search('invitation')).toEqual(['a'])
  })
})
