// SPDX-License-Identifier: MIT
// From artboard (MIT, same author as GladOffice); see NOTICE.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { buildTemplateSearch } from '../../artboard/src/search/templateSearch'
import { CATEGORY_SYNONYMS } from './category-synonyms'

const here = dirname(fileURLToPath(import.meta.url))
const read = (f: string) => JSON.parse(readFileSync(join(here, f), 'utf8'))
const index = read('index.json') as { id: string; category: string; tags: string[] }[]
const engine = buildTemplateSearch(index as never, {
  extras: read('search-data.json'),
  lexicon: read('search-lexicon.json'),
  categoryTerms: CATEGORY_SYNONYMS,
})
const byId = new Map(index.map((m) => [m.id, m]))
const top = (q: string, n = 20) =>
  engine
    .search(q)
    .slice(0, n)
    .map((id) => byId.get(id)!)
const tagged = (q: string, tag: string) =>
  expect(
    top(q).some((m) => m.tags.map((t) => t.toLowerCase()).includes(tag)),
    `${q} → ${tag}`,
  ).toBe(true)
const mostlyCategory = (q: string, cat: string) =>
  expect(
    top(q, 10).filter((m) => m.category === cat).length,
    `${q} → ${cat}`,
  ).toBeGreaterThanOrEqual(7)

describe('search in any language (real catalog)', () => {
  it('finds birthday designs in many languages', () => {
    for (const q of [
      'birthday',
      'cumpleaños',
      'anniversaire',
      '生日',
      '誕生日',
      '생일',
      'день рождения',
      'जन्मदिन',
      'วันเกิด',
      'doğum günü',
      'aniversário',
    ])
      tagged(q, 'birthday')
  })
  it('finds weddings', () => {
    for (const q of [
      'hochzeit',
      'boda',
      'matrimonio',
      '婚礼',
      '結婚式',
      '결혼식',
      'свадьба',
      'زفاف',
    ])
      tagged(q, 'wedding')
  })
  it("a template's subject is found from every UI language", () => {
    // one subject word per UI language (zh-TW typed in Traditional characters)
    for (const q of [
      'porcelain',
      '瓷器',
      '磁器',
      '도자기',
      'porcelaine',
      'porzellan',
      'porcelana',
      'เครื่องลายคราม',
      'porselen',
      'фарфор',
      'خزف',
      'porcellana',
      'porcelán',
      'porselein',
      'porselin',
      'פורצלן',
      'चीनी मिट्टी',
      'đồ sứ',
    ])
      tagged(q, 'porcelain')
    for (const q of ['sauna', 'サウナ', '사우나', 'сауна', 'ساونا', 'ซาวน่า', 'xông hơi', 'סאונה'])
      tagged(q, 'sauna')
    for (const q of ['倉庫', 'entrepôt', 'almacén', 'magazzino', 'sklad', 'gudang', 'nhà kho'])
      tagged(q, 'warehouse')
  })
  it('maps category words in any language', () => {
    for (const q of ['ppt', 'diapositivas', 'スライド', 'презентация', '幻灯片'])
      mostlyCategory(q, 'presentation')
    for (const q of ['currículum', 'lebenslauf', '履歴書', '이력서', '简历'])
      mostlyCategory(q, 'resume')
    for (const q of ['sitio web', 'ウェブサイト', '网站']) mostlyCategory(q, 'website')
  })
  it('keeps diacritic-insensitive results', () => {
    expect(engine.search('resume').slice(0, 10)).toEqual(engine.search('résumé').slice(0, 10))
  })
  it('indexes on-canvas text: a distinctive word from a design finds that design', () => {
    const data = read('search-data.json') as Record<string, { x?: string }>
    const sample = index.filter((_, i) => i % 170 === 0) // deterministic ~20
    let hits = 0
    for (const m of sample) {
      const word = (data[m.id].x ?? '')
        .split(/\s+/)
        .filter((w) => w.length >= 6)
        .sort((a, b) => b.length - a.length)[0]
      if (!word) continue
      if (engine.search(word).slice(0, 50).includes(m.id)) hits++
    }
    expect(hits).toBeGreaterThanOrEqual(15)
  })
  it('answers natural-language queries with a focused result set', () => {
    // function words are not required; with no exact match, results miss at most one word
    for (const [q, cat] of [
      ['flyer for a bakery', 'flyer'],
      ['resume for a teacher', 'resume'],
      ['poster for a concert', 'poster'],
    ] as const) {
      expect(engine.search(q).length, q).toBeLessThan(400)
      expect(
        top(q, 3).some((m) => m.category === cat),
        q,
      ).toBe(true)
    }
    tagged('flyer for a bakery', 'bakery')
    tagged('resume for a teacher', 'teacher')
  })
})
