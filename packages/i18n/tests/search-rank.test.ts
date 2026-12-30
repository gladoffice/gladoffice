// SPDX-License-Identifier: Apache-2.0
// One ranking for every search over named things (docs/spec/command-search.md, Ranking).
import { describe, expect, it } from 'vitest'
import {
  buildNamesIndex,
  namesFirst,
  namesIndex,
  namesQuery,
  normalize,
  queryWords,
  rank,
  rankScore,
  TIER,
} from '../src/search-rank'

interface Thing {
  name: string
  others?: string[]
  en?: string
  available?: boolean
}
const fields = (thing: Thing) => ({
  name: normalize(thing.name),
  others: (thing.others ?? []).map(normalize),
  ...(thing.en ? { en: normalize(thing.en) } : {}),
})
const names = (things: Thing[], query: string, lang = 'en') =>
  rank(things, query, fields, { lang, first: (thing) => thing.available !== false }).map(
    (thing) => thing.name,
  )
const score = (query: string, thing: Thing, lang = 'en') =>
  rankScore(normalize(query), queryWords(query, lang), fields(thing))

describe('search-rank', () => {
  it('normalizes case, diacritics, punctuation and full-width forms; Japanese voiced marks stay', () => {
    expect(normalize('Élément  Ü…')).toBe('element u')
    expect(normalize('ＡＢＣ')).toBe('abc')
    expect(normalize('が')).not.toBe(normalize('か'))
  })

  it('search finds Polish names without strokes and Hebrew names without points', () => {
    expect(names([{ name: 'Łódź' }], 'lodz', 'pl')).toEqual(['Łódź'])
    expect(names([{ name: 'דָּוִד' }], 'דוד', 'he')).toEqual(['דָּוִד'])
  })

  it('tier 1: the exact name, or an exact alias', () => {
    expect(score('rotate', { name: 'Rotate' })).toBe(TIER.EXACT)
    expect(score('tilt', { name: 'Rotate', others: ['turn', 'tilt'] })).toBe(TIER.EXACT_ALIAS)
    // an exact name before an exact alias, before any prefix
    expect(
      names(
        [{ name: 'Elements', others: ['insert table'] }, { name: 'Insert table' }],
        'insert table',
      ),
    ).toEqual(['Insert table', 'Elements'])
    expect(TIER.EXACT_ALIAS).toBeGreaterThan(TIER.PREFIX)
    expect(score('ROTATE', { name: 'rotate' })).toBe(TIER.EXACT)
  })

  it('tier 2: the name starts with the query', () => {
    expect(score('rot', { name: 'Rotate image' })).toBe(TIER.PREFIX)
    expect(score('rotate im', { name: 'Rotate image' })).toBe(TIER.PREFIX)
  })

  it('tier 3: every query word starts a word of the name, in any order', () => {
    expect(score('image rot', { name: 'Rotate image' })).toBe(TIER.WORD_STARTS)
    expect(score('ima', { name: 'Rotate image' })).toBe(TIER.WORD_STARTS)
  })

  it('tier 4: every query word appears, in the name before the other texts', () => {
    expect(score('tat', { name: 'Rotate' })).toBe(TIER.ALL_IN_NAME)
    expect(score('rotate bright', { name: 'Rotate', others: ['brightness'] })).toBe(TIER.ALL_WORDS)
    expect(score('levels', { name: 'Tonwerte', others: ['levels'] })).toBe(TIER.EXACT_ALIAS)
    expect(score('lev', { name: 'Tonwerte', others: ['levels'] })).toBe(TIER.ALL_WORDS)
    expect(TIER.ALL_IN_NAME).toBeGreaterThan(TIER.ALL_WORDS)
  })

  it('tier 3, a step lower: the English name starts with the query or with every query word', () => {
    const french = { name: 'Insérer un tableau', en: 'Insert table' }
    expect(score('insert tab', french, 'fr')).toBe(TIER.EN_WORD_STARTS)
    expect(score('table ins', { name: 'Grille', en: 'Insert table' }, 'fr')).toBe(
      TIER.EN_WORD_STARTS,
    )
    expect(TIER.EN_WORD_STARTS).toBeLessThan(TIER.WORD_STARTS)
    expect(TIER.EN_WORD_STARTS).toBeGreaterThan(TIER.ALL_IN_NAME)
    // the many commands whose menu path or aliases hold both words come after it
    const things = [
      { name: 'Propriétés', others: ['insert', 'table'] },
      { name: 'Insérer un tableau', en: 'Insert table' },
    ]
    expect(names(things, 'insert table', 'fr')).toEqual(['Insérer un tableau', 'Propriétés'])
  })

  it('tier 5: only when nothing matched 1–4, the partial matches, more words first', () => {
    const things = [{ name: 'Insert table' }, { name: 'Insert chart table' }, { name: 'Crop' }]
    expect(names(things, 'insert chart gauge')).toEqual(['Insert chart table', 'Insert table'])
    // a whole match hides the partial ones
    expect(names(things, 'insert table')).toEqual(['Insert table', 'Insert chart table'])
    // no fuzzy letter skipping
    expect(names([{ name: 'Crop to selection' }], 'crsel')).toEqual([])
  })

  it('stop words are not required words', () => {
    expect(queryWords('the color of text')).toEqual(['color', 'text'])
    expect(score('color of text', { name: 'Text color' })).toBe(TIER.WORD_STARTS)
    expect(queryWords('couleur de la page', 'fr')).toEqual(['couleur', 'page'])
    // a query of stop words only still searches for them
    expect(queryWords('the')).toEqual(['the'])
  })

  // the lists the translator wrote for the eight languages that had none (TR36), and zh-TW from zh
  it.each([
    ['zh', '的'],
    ['zh-TW', '與'],
    ['ja', 'の'],
    ['ko', '의'],
    ['th', 'ของ'],
    ['ar', 'في'],
    ['hi', 'की'],
    ['vi', 'của'],
    ['he', 'של'],
  ])('%s: a standalone particle between two words is not a required word', (lang, particle) => {
    expect(queryWords(`aaa ${particle} bbb`, lang)).toEqual(['aaa', 'bbb'])
    expect(score(`aaa ${particle} bbb`, { name: 'aaa bbb' }, lang)).toBe(TIER.WORD_STARTS)
    // in another language the same word still has to appear
    expect(queryWords(`aaa ${particle} bbb`, 'en')).toEqual(['aaa', normalize(particle), 'bbb'])
    // a word that merely holds it, or the word alone, stays searchable
    expect(queryWords(`aaa ${particle}x`, lang)).toEqual(['aaa', normalize(`${particle}x`)])
    expect(queryWords(particle, lang)).toEqual([normalize(particle)])
  })

  it('vietnamese content words that fold into stop words stay required; đ folds to d (review of 2026-12-17)', () => {
    // bảng "table" folds to bằng "by", trống "blank" to trong "in", cửa "door" to của "of"
    expect(queryWords('bảng chèn', 'vi')).toEqual(['bang', 'chen'])
    expect(queryWords('chèn trống', 'vi')).toEqual(['chen', 'trong'])
    expect(queryWords('cửa sổ', 'vi')).toEqual(['cua', 'so'])
    // the stop words themselves, written or typed without diacritics, are still dropped
    expect(queryWords('bảng của trang', 'vi')).toEqual(['bang', 'trang'])
    expect(queryWords('bang cua trang', 'vi')).toEqual(['trang'])
    expect(normalize('Đường kẻ')).toBe('duong ke')
    expect(score('duong', { name: 'Đường viền' }, 'vi')).toBe(TIER.PREFIX)
  })

  it('hindi "बीज की बही" names "बीज बही" (review of 2026-12-02)', () => {
    expect(score('बीज की बही', { name: 'बीज बही' }, 'hi')).toBe(TIER.WORD_STARTS)
  })

  it('ties: available first, then the shorter name, then the given order', () => {
    const things = [
      { name: 'Rotate left 90°', available: false },
      { name: 'Rotate right 90°' },
      { name: 'Rotate left 90° x' },
    ]
    expect(names(things, 'rotate')).toEqual([
      'Rotate right 90°',
      'Rotate left 90° x',
      'Rotate left 90°',
    ])
    expect(names([{ name: 'Ac' }, { name: 'Ab' }], 'a')).toEqual(['Ac', 'Ab'])
  })

  it('Chinese and Japanese match inside the name', () => {
    expect(names([{ name: '旋转图像' }, { name: '画像の回転' }], '图像')).toEqual(['旋转图像'])
    expect(names([{ name: '旋转图像' }, { name: '画像の回転' }], '回転')).toEqual(['画像の回転'])
  })
})

// docs/spec/libraries.md, 10, Search order
describe('namesFirst', () => {
  const items: [string, string[]][] = [
    ['tag', ['Harbour night']],
    ['inside', ['Catalogue of lanterns below']],
    ['word', ['Lantern festival below deck']],
    ['exact', ['Il faro', 'The Lantern Below']],
    ['prefix', ['The Lantern Below: second dive']],
    ['french', ['Story', 'La lanterne d’en bas']],
    ['heart', ['可爱的小猫']],
    ['birthday', ['生日派对']],
  ]
  const index = namesIndex(items)
  const all = items.map(([id]) => id)
  const ids = (query: string, lang = 'en') => namesFirst(all, query, index, lang)

  it('the items the query names come first, by tier, the rest in their order', () => {
    expect(ids('the lantern  BELOW')).toEqual([
      'exact',
      'prefix',
      'word',
      ...all.filter((id) => !['exact', 'prefix', 'word'].includes(id)),
    ])
    // a name in another of its languages counts, diacritics and function words aside
    expect(ids('LANTERNE bas', 'fr')[0]).toBe('french')
  })

  it('a word inside another word never names an item', () => {
    // "lantern" is no whole word of "lanterns", "cat" none of "catalogue"
    const whole = ['word', 'exact', 'prefix']
    expect(ids('lantern')).toEqual([...whole, ...all.filter((id) => !whole.includes(id))])
    expect(ids('cat')).toEqual(all)
    // a script without spaces: anywhere, from two characters on
    expect(ids('小猫')[0]).toBe('heart')
    expect(ids('爱')).toEqual(all)
    expect(ids('生日')[0]).toBe('birthday')
  })

  it('every name is the exact match of itself, in any script', () => {
    const names = [
      'Café Résumé',
      'ＡＢＣ full width',
      'がぎぐ ゲーム',
      'ｶﾀｶﾅ',
      '生日・派对',
      '종이에 담은 약속',
      'Ünïcödé — test',
      'Larkveil初次观星',
      '小猫',
      'Tidechalk : première vague',
      'Ελληνικά ονόματα',
      'Привет, мир',
    ]
    const own = namesIndex(names.map((name) => [name, [name]] as const))
    for (const name of names) expect(own.tiers(name).get(name), name).toBe(TIER.EXACT)
  })

  it('a one-letter query or one of stop words alone keeps the order', () => {
    for (const query of ['a', 'l', 'the', 'of the', '', '  '])
      expect(ids(query), query).toEqual(all)
  })

  // reviews of 2026-12-02
  it('a Latin word next to CJK is a whole word', () => {
    const mixed = namesIndex([
      ['studio', ['Studio Forma 採用案内']],
      ['glued', ['Forma採用案内']],
      ['celadon', ['Pan Mueang 青磁']],
      ['branch', ['杭州 Branch Ledger 企业记录笔记']],
    ])
    expect(mixed.tiers('Forma 採用').get('studio')).toBe(TIER.ALL_IN_NAME)
    expect(mixed.tiers('forma').get('glued')).toBe(TIER.PREFIX)
    expect(mixed.tiers('Forma採用案内').get('glued')).toBe(TIER.EXACT)
    expect(mixed.tiers('Forma 採用案内').get('glued')).toBe(TIER.EXACT)
    expect(mixed.tiers('Pan Mueang 青磁').get('celadon')).toBe(TIER.EXACT)
    expect(mixed.tiers('青磁').get('celadon')).toBe(TIER.ALL_IN_NAME)
    expect(mixed.tiers('杭州 branch').get('branch')).toBe(TIER.PREFIX)
    // a Latin word ending the query still ends at a word boundary
    expect(mixed.tiers('杭州 bran').has('branch')).toBe(false)
  })

  it('a CJK prefix and a one-character CJK word follow the word rule', () => {
    const cjk = namesIndex([
      ['modern', ['简历 modern']],
      ['poster', ['红色海报']],
      ['lantern', ['地底的灯笼']],
    ])
    expect(cjk.tiers('简历 m').has('modern')).toBe(false)
    expect(cjk.tiers('简历 modern').get('modern')).toBe(TIER.EXACT)
    // a prefix inside a CJK run: every character is a boundary
    expect(cjk.tiers('红色').get('poster')).toBe(TIER.PREFIX)
    expect(cjk.tiers('红 海报').has('poster')).toBe(false)
    expect(cjk.tiers('红色 海报').get('poster')).toBe(TIER.ALL_IN_NAME)
    expect(cjk.tiers('灯 笼').has('lantern')).toBe(false)
  })

  it('Thai matches by whole words only', () => {
    const thai = namesIndex([['map', ['แผนที่เสียงหลังฝน']]])
    expect(thai.tiers('ผน').has('map')).toBe(false)
    expect(thai.tiers('แผนที่เสียงหลังฝน').get('map')).toBe(TIER.EXACT)
    // second review: a Thai name's words are its dictionary words, written without spaces
    expect(thai.tiers('แผนที่').get('map')).toBe(TIER.PREFIX)
    expect(thai.tiers('เสียง').get('map')).toBe(TIER.ALL_IN_NAME)
  })

  // third review: the words are found in the text as written, before normalizing
  it('Thai words are the dictionary words of the name as written', () => {
    const thai = namesIndex([
      ['police-car', ['รถตำรวจ']],
      ['speaker', ['ลำโพง']],
    ])
    expect(thai.tiers('รถ').get('police-car')).toBe(TIER.PREFIX)
    expect(thai.tiers('ตำรวจ').get('police-car')).toBe(TIER.ALL_IN_NAME)
    expect(thai.tiers('โพง').has('speaker')).toBe(false)
    expect(thai.tiers('ลำโพง').get('speaker')).toBe(TIER.EXACT)
  })

  it('a one-character CJK word can end a prefix of a name after a stop word', () => {
    const poster = namesIndex([['poster', ['The 海報']]])
    expect(poster.tiers('the 海').get('poster')).toBe(TIER.PREFIX)
    // and it is still no whole word of its own
    expect(poster.tiers('海').has('poster')).toBe(false)
  })

  it('the first slice reads no more entries than a slice holds', () => {
    let read = 0
    function* entries() {
      for (let i = 0; i < 100; i++) {
        read++
        yield [i, [`name ${i}`]] as const
      }
    }
    const steps = buildNamesIndex(entries(), 10)
    steps.next()
    expect(read).toBeLessThanOrEqual(10)
  })

  it('names the fast path keeps as written are exact matches of themselves', () => {
    const names = ['ヿ屋', 'ゟ屋', 'ゞゝ', 'ヾヽ']
    const own = namesIndex(names.map((name) => [name, [name]] as const))
    for (const name of names) expect(own.tiers(name).get(name), name).toBe(TIER.EXACT)
  })

  it('the names index builds in slices with the same answers', () => {
    const steps = buildNamesIndex(items, 2)
    let slices = 0
    let step = steps.next()
    for (; !step.done; step = steps.next()) slices++
    expect(slices).toBeGreaterThan(1)
    for (const query of ['the lantern below', 'lantern', '小猫', 'LANTERNE bas'])
      expect(namesFirst(all, query, step.value, 'fr'), query).toEqual(ids(query, 'fr'))
  })

  it('whether a query can name anything is known before an index is built', () => {
    for (const query of ['a', 'l', 'the', 'of the', '', ' ', '爱'])
      expect(namesQuery(query, 'en'), query).toBe(false)
    for (const query of ['cat', 'the lantern', '生日'])
      expect(namesQuery(query, 'en'), query).toBe(true)
  })

  it('names first changes only the order', () => {
    for (const query of ['lantern', 'harbour', 'zzz', 'below deck', '可爱'])
      expect([...ids(query)].sort(), query).toEqual([...all].sort())
    // items the index does not know stay where they are among the rest
    expect(namesFirst(['x', 'exact', 'y'], 'the lantern below', index)).toEqual(['exact', 'x', 'y'])
  })
})
